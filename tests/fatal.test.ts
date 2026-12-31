// PURPOSE: Test file that checks fatal.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { handleFatal, installFatalHandlers, socketSendBeforeOpen, type FatalSink } from '../src/fatal.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function sink(overrides: Partial<FatalSink> = {}): FatalSink & {
  audits: Record<string, unknown>[];
  halts: string[];
  alerts: { level: string; message: string }[];
  logs: string[];
  exits: number[];
} {
  const audits: Record<string, unknown>[] = [];
  const halts: string[] = [];
  const alerts: { level: string; message: string }[] = [];
  const logs: string[] = [];
  const exits: number[] = [];
  return {
    audits,
    halts,
    alerts,
    logs,
    exits,
    audit: (event) => audits.push(event),
    halt: (reason) => halts.push(reason),
    alert: async (event) => {
      alerts.push(event);
    },
    log: (message) => logs.push(message),
    exit: (code) => exits.push(code),
    ...overrides,
  };
}

test('a fatal error is logged, audited, halted, alerted and exits 1', async () => {
  const s = sink();
  await handleFatal(s, 'uncaughtException', new Error('rpc socket hang up'));
  assert.equal(s.exits.length, 1);
  assert.equal(s.exits[0], 1);
  assert.deepEqual(s.halts, ['uncaughtException: rpc socket hang up']);
  assert.equal(s.audits[0]?.event, 'fatal');
  assert.equal(s.audits[0]?.kind, 'uncaughtException');
  assert.equal(s.alerts[0]?.level, 'error');
  assert.match(String(s.alerts[0]?.message), /rpc socket hang up/);
  assert.equal(s.logs.length, 1);
});

test('only the first line of a stack-bearing error reaches the record', async () => {
  const s = sink();
  const err = new Error('first line\n    at somewhere');
  await handleFatal(s, 'unhandledRejection', err);
  assert.equal(s.audits[0]?.error, 'unhandledRejection: first line');
  assert.equal(s.halts[0], 'unhandledRejection: first line');
});

test('a failing audit write still halts, alerts and exits', async () => {
  const s = sink({
    audit: () => {
      throw new Error('disk full');
    },
  });
  await handleFatal(s, 'uncaughtException', new Error('boom'));
  assert.equal(s.halts.length, 1);
  assert.equal(s.alerts.length, 1);
  assert.deepEqual(s.exits, [1]);
});

test('a dead alert channel cannot hold the process open', async () => {
  const s = sink({ alert: () => new Promise<void>(() => {}) });
  const started = Date.now();
  await handleFatal(s, 'uncaughtException', new Error('boom'), { timeoutMs: 20 });
  assert.deepEqual(s.exits, [1]);
  assert.ok(Date.now() - started < 2000, 'exit was not held by an unresolved alert');
});

test('a failure during startup can report without persisting a halt', async () => {
  const s = sink();
  await handleFatal(s, 'main', new Error('bug in config'), { halt: false });
  assert.equal(s.halts.length, 0);
  assert.equal(s.audits.length, 1);
  assert.deepEqual(s.exits, [1]);
});

test('the WebSocket send-before-open race never halts or exits the keeper', async () => {
  assert.equal(socketSendBeforeOpen(new Error('Sent before connected.')), true);
  const wrapped = new Error('wrapper', { cause: new Error('Sent before connected.') });
  assert.equal(socketSendBeforeOpen(wrapped), true);
  assert.equal(socketSendBeforeOpen(new Error('rpc socket hang up')), false);

  const s = sink();
  await handleFatal(s, 'uncaughtException', new Error('Sent before connected.'));
  assert.equal(s.halts.length, 0, 'the race must not persist a halt');
  assert.deepEqual(s.exits, [], 'the race must not exit the keeper');
  assert.equal(s.alerts.length, 0, 'the race is recorded, not sent as a crash alert');
  assert.equal(s.audits[0]?.event, 'socket-race');
  assert.match(s.logs[0] ?? '', /recoverable WebSocket race/);
});

test('the installed handlers subscribe to both fatal process events', () => {
  const emitter = new EventEmitter();
  installFatalHandlers(sink(), emitter);
  assert.ok(emitter.eventNames().includes('uncaughtException'), 'uncaughtException listener is missing');
  assert.ok(emitter.eventNames().includes('unhandledRejection'), 'unhandledRejection listener is missing');
});

test('a real process records the audit row, halts and exits 1 for an unhandled rejection', () => {
  for (const mode of ['rejection', 'uncaught'] as const) {
    const dir = mkdtempSync(join(tmpdir(), 'fatal-child-'));
    const audit = join(dir, 'audit.jsonl');
    const halt = join(dir, 'halt.txt');
    const logs = join(dir, 'logs.txt');
    const code = [
      "import { appendFileSync, writeFileSync } from 'node:fs';",
      "import { installFatalHandlers } from './src/fatal.ts';",
      'const audit = process.env.FATAL_TEST_AUDIT;',
      'const halt = process.env.FATAL_TEST_HALT;',
      'const logs = process.env.FATAL_TEST_LOGS;',
      "if (audit === undefined || halt === undefined || logs === undefined) throw new Error('missing test paths');",
      'installFatalHandlers({',
      "  audit: (event) => appendFileSync(audit, JSON.stringify(event) + '\\n'),",
      '  halt: (reason) => writeFileSync(halt, reason),',
      '  alert: async () => {},',
      "  log: (message) => appendFileSync(logs, message + '\\n'),",
      '  exit: (code) => process.exit(code),',
      '});',
      "if (process.env.FATAL_TEST_MODE === 'rejection') Promise.reject(new Error('real rejection in child'));",
      "else setTimeout(() => { throw new Error('real uncaught in child'); }, 10);",
      'setInterval(() => {}, 1000);',
    ].join('\n');
    try {
      const result = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code], {
        cwd: ROOT,
        encoding: 'utf8',
        timeout: 60_000,
        env: {
          ...process.env,
          FATAL_TEST_MODE: mode,
          FATAL_TEST_AUDIT: audit,
          FATAL_TEST_HALT: halt,
          FATAL_TEST_LOGS: logs,
        },
      });
      assert.equal(result.status, 1, `child exit for ${mode}: ${result.stdout}${result.stderr}`);
      assert.ok(existsSync(audit), `the ${mode} audit row is missing`);
      const rows = readFileSync(audit, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as { event?: unknown; kind?: unknown; error?: unknown });
      assert.equal(rows.length, 1, `one audit row for ${mode}`);
      assert.equal(rows[0]?.event, 'fatal');
      assert.equal(rows[0]?.kind, mode === 'rejection' ? 'unhandledRejection' : 'uncaughtException');
      assert.match(String(rows[0]?.error), mode === 'rejection' ? /real rejection in child/ : /real uncaught in child/);
      assert.ok(existsSync(halt), `the ${mode} halt is missing`);
      assert.match(readFileSync(halt, 'utf8'), mode === 'rejection' ? /real rejection in child/ : /real uncaught in child/);
      assert.match(readFileSync(logs, 'utf8'), mode === 'rejection' ? /real rejection in child/ : /real uncaught in child/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('every sink failing still exits non-zero, never quiet', async () => {
  const calls: string[] = [];
  const s = sink({
    log: () => {
      calls.push('log');
      throw new Error('log failed');
    },
    audit: () => {
      calls.push('audit');
      throw new Error('audit failed');
    },
    halt: () => {
      calls.push('halt');
      throw new Error('halt failed');
    },
    alert: async () => {
      calls.push('alert');
      throw new Error('alert failed');
    },
  });
  await handleFatal(s, 'uncaughtException', new Error('everything broke'));
  assert.deepEqual(calls, ['log', 'audit', 'halt', 'alert']);
  assert.deepEqual(s.exits, [1], 'a fatal error must exit 1 even when every sink fails');
});

test('the fatal steps run in record-first order and the real sink wires audit, halt and exit', async () => {
  const order: string[] = [];
  const s = sink({
    log: () => order.push('log'),
    audit: () => order.push('audit'),
    halt: () => order.push('halt'),
    alert: async () => {
      order.push('alert');
    },
    exit: () => order.push('exit'),
  });
  await handleFatal(s, 'uncaughtException', new Error('order check'));
  assert.deepEqual(order, ['log', 'audit', 'halt', 'alert', 'exit']);

  const index = readFileSync(join(ROOT, 'src', 'index.ts'), 'utf8');
  assert.match(index, /installFatalHandlers\(fatalSink\)/);
  assert.match(index, /audit: \(event\) => appendAudit\(event\)/);
  assert.match(index, /halted: true, haltReason: reason/);
  assert.match(index, /exit: \(code\) => process\.exit\(code\)/);
});

test('a real fatal error after an ignored socket race still halts and exits', async () => {
  const emitter = new EventEmitter();
  const s = sink();
  installFatalHandlers(s, emitter);
  emitter.emit('uncaughtException', new Error('Sent before connected.'));
  assert.equal(s.halts.length, 0);
  assert.deepEqual(s.exits, []);
  emitter.emit('uncaughtException', new Error('rpc socket hang up'));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(s.halts.length, 1, 'the next real fatal still halts');
  assert.deepEqual(s.exits, [1], 'the next real fatal still exits');
});

test('installation subscribes both events and exits on a second concurrent failure', async () => {
  const emitter = new EventEmitter();
  const s = sink({ alert: () => new Promise<void>(() => {}) });
  installFatalHandlers(s, emitter);

  emitter.emit('unhandledRejection', new Error('first'));
  assert.equal(s.exits.length, 0, 'the first failure waits for the alert timeout');

  emitter.emit('uncaughtException', new Error('second'));
  assert.deepEqual(s.exits, [1], 'the second failure exits at once');

  // The first handler is still pending; give it its own exit path a moment.
  const firstExit = await new Promise<boolean>((resolve) => {
    const timer = setInterval(() => {
      if (s.exits.length >= 2) {
        clearInterval(timer);
        resolve(true);
      }
    }, 5);
    setTimeout(() => {
      clearInterval(timer);
      resolve(false);
    }, 200);
  });
  assert.equal(firstExit, false, 'a second failure short-circuits the pending handler');
});
