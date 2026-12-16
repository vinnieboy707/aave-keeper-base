import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { handleFatal, installFatalHandlers, socketSendBeforeOpen, type FatalSink } from '../src/fatal.js';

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
