// PURPOSE: Test file that checks terminal dashboard.test for aave-keeper-base.
/**
 * Universal terminal dashboard tests.
 *
 * Every test spawns the real scripts/dashboard.sh with a temporary repo root,
 * home, shared folder and fake tools on PATH. Nothing touches the network, a
 * real key, or the real home directory. A broken helper or policy must fail here.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, it } from 'node:test';
import { ENV_CANON_PATH } from '../src/env-canon.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SCRIPT = join(ROOT, 'scripts/dashboard.sh');

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true });
  temps.length = 0;
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

function addTool(bin: string, name: string, body: string): void {
  const path = join(bin, name);
  writeFileSync(path, body, 'utf8');
  chmodSync(path, 0o755);
}

interface Harness {
  root: string;
  home: string;
  shared: string;
  bin: string;
  log: string;
  env: NodeJS.ProcessEnv;
}

interface RunResult {
  status: number | null;
  output: string;
}

function makeHarness(): Harness {
  const root = tempDir('dash-root-');
  const home = tempDir('dash-home-');
  const shared = tempDir('dash-shared-');
  const bin = tempDir('dash-bin-');
  const log = join(root, 'tool.log');
  mkdirSync(join(root, 'state'), { recursive: true });
  mkdirSync(join(root, 'logs'), { recursive: true });
  mkdirSync(join(root, 'reports'), { recursive: true });
  writeFileSync(join(root, 'package.json'), '{"name":"dash-test"}\n', 'utf8');
  writeFileSync(log, '', 'utf8');

  addTool(
    bin,
    'git',
    [
      '#!/usr/bin/env bash',
      'printf "git %s\\n" "$*" >> "$DASH_TEST_LOG"',
      'if [ "${DASH_FAKE_GIT_SLEEP:-0}" = "1" ]; then sleep 10; fi',
      'if [ "${DASH_FAKE_GIT_FAIL:-0}" = "1" ]; then exit 2; fi',
      'case "$*" in',
      '  *"rev-parse --abbrev-ref HEAD"*) echo "main" ;;',
      '  *"log -1 --format="*) echo "abc1234 test commit" ;;',
      '  *) echo "main" ;;',
      'esac',
      'exit 0',
    ].join('\n'),
  );

  addTool(
    bin,
    'npm',
    [
      '#!/usr/bin/env bash',
      'printf "npm %s\\n" "$*" >> "$DASH_TEST_LOG"',
      'case "$*" in',
      '  *"run --silent status"*)',
      '    echo "status read-only; nothing is signed or sent"',
      '    echo "Signer 0x1111111111111111111111111111111111111111"',
      '    echo "DRY_RUN true"',
      '    if [ "${DASH_FAKE_STATUS_SECRET:-0}" = "1" ]; then',
      '      echo "RPC https://rpc.example/secret-token-abc key $(printf "a%.0s" {1..64})"',
      '    fi',
      '    exit 0 ;;',
      '  *"run --silent balance"*)',
      '    if [ "${DASH_FAKE_BALANCE:-ok}" = "fail-output" ]; then',
      '      echo "balance check failed: URL: https://rpc.example/secret-token-abc"',
      '      exit 0',
      '    fi',
      '    if [ "${DASH_FAKE_BALANCE:-ok}" = "exit7" ]; then echo "balance error"; exit 7; fi',
      '    echo "base head 123"',
      '    echo "0x1111111111111111111111111111111111111111 0.02 ETH"',
      '    echo "rpc https://rpc.example/secret-token-abc key $(printf "a%.0s" {1..64})"',
      '    exit 0 ;;',
      '  *) echo "NPM $*"; exit 0 ;;',
      'esac',
    ].join('\n'),
  );

  addTool(
    bin,
    'pgrep',
    [
      '#!/usr/bin/env bash',
      'printf "pgrep %s\\n" "$*" >> "$DASH_TEST_LOG"',
      'case "${DASH_FAKE_PGREP:-match}" in',
      '  match) echo "123 node liquidation-watch.mjs"; exit 0 ;;',
      '  none) exit 1 ;;',
      '  *) exit 2 ;;',
      'esac',
    ].join('\n'),
  );

  addTool(
    bin,
    'xdg-open',
    ['#!/usr/bin/env bash', 'printf "xdg-open %s\\n" "$*" >> "$DASH_TEST_LOG"', 'exit 0'].join('\n'),
  );

  addTool(
    bin,
    'ssh',
    [
      '#!/usr/bin/env bash',
      'printf "ssh %s\\n" "$*" >> "$DASH_TEST_LOG"',
      'if [ "${DASH_FAKE_SSH_FAIL:-0}" = "1" ]; then echo "ssh: connect failed" >&2; exit 255; fi',
      'case "$*" in',
      '  *"ls -1At"*) echo "remote-shared.txt" ;;',
      '  *"ls -1A"*) echo "Documents" ;;',
      '  *) echo "ssh ok" ;;',
      'esac',
      'exit 0',
    ].join('\n'),
  );

  addTool(
    bin,
    'scp',
    [
      '#!/usr/bin/env bash',
      'printf "scp %s\\n" "$*" >> "$DASH_TEST_LOG"',
      'if [ "${DASH_FAKE_SCP_FAIL:-0}" = "1" ]; then exit 1; fi',
      'exit 0',
    ].join('\n'),
  );

  addTool(
    bin,
    'sftp',
    ['#!/usr/bin/env bash', 'printf "sftp %s\\n" "$*" >> "$DASH_TEST_LOG"', 'exit 0'].join('\n'),
  );

  addTool(
    bin,
    'tailscale',
    ['#!/usr/bin/env bash', 'printf "tailscale %s\\n" "$*" >> "$DASH_TEST_LOG"', 'echo "100.64.0.5"', 'exit 0'].join('\n'),
  );

  addTool(
    bin,
    'systemctl',
    ['#!/usr/bin/env bash', 'printf "systemctl %s\\n" "$*" >> "$DASH_TEST_LOG"', 'echo "active"', 'exit 0'].join('\n'),
  );

  return {
    root,
    home,
    shared,
    bin,
    log,
    env: {
      ...process.env,
      PATH: `${bin}:/usr/bin:/bin`,
      DASH_TEST_LOG: log,
      DASH_REPO_ROOT: root,
      DASH_HOME: home,
      DASH_SHARED_DIR: shared,
      DASH_WORKSPACES_ROOT: home,
      DASH_BASHRC: join(home, '.bashrc'),
      DASH_REMOTE_HOST: 'laptop',
      DASH_REMOTE_USER: 'chenzo',
      DASH_REMOTE_PORT: '8022',
      DASH_KEEPER_SITE_URL: 'https://keeper.example.test',
      DASH_CHRONOS_URL: 'https://chronos.example.test',
    },
  };
}

function run(h: Harness, args: readonly string[], options: { input?: string; env?: Record<string, string | undefined> } = {}): RunResult {
  const env: NodeJS.ProcessEnv = { ...h.env };
  delete env.TERMUX_VERSION;
  delete env.PREFIX;
  for (const [key, value] of Object.entries(options.env ?? {})) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  const result = spawnSync('bash', [SCRIPT, ...args], {
    cwd: ROOT,
    env,
    input: options.input ?? '',
    encoding: 'utf8',
    timeout: 30_000,
  });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

function toolLog(h: Harness): string {
  return readFileSync(h.log, 'utf8');
}

function addKeeper(h: Harness): void {
  addTool(
    h.bin,
    'keeper',
    [
      '#!/usr/bin/env bash',
      'printf "keeper %s\\n" "$*" >> "$DASH_TEST_LOG"',
      'if [ "${DASH_FAKE_KEEPER_FAIL:-0}" = "1" ]; then exit 1; fi',
      'echo "keeper $* ok"',
      'exit 0',
    ].join('\n'),
  );
}

function addPm2(h: Harness): void {
  addTool(
    h.bin,
    'pm2',
    [
      '#!/usr/bin/env bash',
      'printf "pm2 %s\\n" "$*" >> "$DASH_TEST_LOG"',
      'if [ "$1" = "pid" ]; then echo "${DASH_FAKE_PM2_PID:-4242}"; exit 0; fi',
      'exit 0',
    ].join('\n'),
  );
}

describe('universal terminal dashboard', () => {
  it('screen shows title, California time, laptop machine, keeper, repo and links', () => {
    const h = makeHarness();
    const result = run(h, ['--screen']);
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /CHENZO UNIVERSAL TERMINAL DASHBOARD/);
    assert.match(result.output, /Time \(California\)/);
    assert.match(result.output, /(PST|PDT)/);
    assert.match(result.output, /LAPTOP \(Ubuntu bash\)/);
    assert.match(result.output, /Keeper\s+stopped \(mode none\)/);
    assert.match(result.output, /pm2 not installed \(laptop ok\)/);
    assert.match(result.output, /main · last commit abc1234 test commit/);
    assert.match(result.output, /Keeper site\s+https:\/\/keeper\.example\.test/);
    assert.match(result.output, /Chronos\s+https:\/\/chronos\.example\.test/);
    assert.match(result.output, /Shared folder\s+file:\/\//);
    assert.match(result.output, /not read on startup/);
    assert.match(toolLog(h), /git -C .* rev-parse --abbrev-ref HEAD/);
    assert.match(readFileSync(join(ROOT, ENV_CANON_PATH), 'utf8'), /"name": "DASH_REMOTE_PORT"/);
  });

  it('screen detects PHONE Termux and displays the cached wallet line', () => {
    const h = makeHarness();
    writeFileSync(join(h.root, 'state', 'dashboard-wallet.txt'), 'base head 123 · 0.02 ETH\n', 'utf8');
    const result = run(h, ['--screen'], {
      env: { PREFIX: '/data/data/com.termux/files/usr', TERMUX_VERSION: '0.118', DASH_REMOTE_PORT: '' },
    });
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /PHONE \(Termux\)/);
    assert.match(result.output, /Wallet\s+base head 123 · 0\.02 ETH/);
    assert.match(result.output, /Remote helper\s+ssh:\/\/chenzo@laptop:22/);
  });

  it('screen reports FAILED and exits 1 when the git branch read fails', () => {
    const h = makeHarness();
    const result = run(h, ['--screen'], { env: { DASH_FAKE_GIT_FAIL: '1' } });
    assert.equal(result.status, 1);
    assert.match(result.output, /FAILED git branch read/);
    assert.doesNotMatch(result.output, /Branch\s+main/);
  });

  it('screen times out a slow git read instead of hanging the shell', () => {
    const h = makeHarness();
    const started = Date.now();
    const result = run(h, ['--screen'], { env: { DASH_FAKE_GIT_SLEEP: '1' } });
    const elapsed = Date.now() - started;
    assert.equal(result.status, 1);
    assert.match(result.output, /FAILED git branch read/);
    assert.ok(elapsed < 9_000, `slow git should be cut by timeout 2, took ${elapsed} ms`);
  });

  it('keeper state reads a live lock, a stale lock and a pm2 process', () => {
    const h = makeHarness();
    writeFileSync(join(h.root, 'state', 'keeper.lock'), `${process.pid}\n`, 'utf8');
    writeFileSync(join(h.root, 'state', 'keeper-mode'), 'live\n', 'utf8');
    let result = run(h, ['--screen']);
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, new RegExp(`running \\(lock pid ${process.pid}, mode live\\)`));

    writeFileSync(join(h.root, 'state', 'keeper.lock'), '999999\n', 'utf8');
    result = run(h, ['--screen']);
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /stopped \(stale lock pid 999999, mode live\)/);

    rmSync(join(h.root, 'state', 'keeper.lock'));
    writeFileSync(join(h.root, 'state', 'keeper-mode'), 'dry\n', 'utf8');
    addPm2(h);
    result = run(h, ['--screen'], { env: { DASH_FAKE_PM2_PID: '4242' } });
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /running \(pm2 aave-keeper-supervisor pid 4242, mode dry\)/);
  });

  it('keeper status action runs npm run status and redacts secrets', () => {
    const h = makeHarness();
    const result = run(h, ['--action', 'keeper-status'], { env: { DASH_FAKE_STATUS_SECRET: '1' } });
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /status read-only; nothing is signed or sent/);
    assert.match(result.output, /<rpc-redacted>/);
    assert.match(result.output, /<redacted-key>/);
    assert.doesNotMatch(result.output, /secret-token-abc/);
    assert.match(toolLog(h), /npm run --silent status/);
  });

  it('keeper start uses keeper, then the pm2 fallback, then refuses cleanly', () => {
    const h = makeHarness();
    addKeeper(h);
    let result = run(h, ['--action', 'start']);
    assert.equal(result.status, 0, result.output);
    assert.match(toolLog(h), /keeper start/);
    assert.match(result.output, /keeper start ok/);

    const onlyPm2 = tempDir('dash-pm2-bin-');
    addTool(onlyPm2, 'pm2', ['#!/usr/bin/env bash', 'printf "pm2 %s\\n" "$*" >> "$DASH_TEST_LOG"', 'exit 0'].join('\n'));
    result = run(h, ['--action', 'start'], { env: { PATH: `${onlyPm2}:/usr/bin:/bin` } });
    assert.equal(result.status, 0, result.output);
    assert.match(toolLog(h), /pm2 start npm --name aave-keeper-supervisor -- run keeper/);

    result = run(h, ['--action', 'start'], { env: { PATH: '/usr/bin:/bin' } });
    assert.equal(result.status, 1);
    assert.match(result.output, /FAILED no keeper or pm2/);
  });

  it('keeper stop uses keeper, then the pm2 fallback, then refuses cleanly', () => {
    const h = makeHarness();
    addKeeper(h);
    let result = run(h, ['--action', 'stop']);
    assert.equal(result.status, 0, result.output);
    assert.match(toolLog(h), /keeper stop/);

    const onlyPm2 = tempDir('dash-pm2-stop-bin-');
    addTool(onlyPm2, 'pm2', ['#!/usr/bin/env bash', 'printf "pm2 %s\\n" "$*" >> "$DASH_TEST_LOG"', 'exit 0'].join('\n'));
    result = run(h, ['--action', 'stop'], { env: { PATH: `${onlyPm2}:/usr/bin:/bin` } });
    assert.equal(result.status, 0, result.output);
    assert.match(toolLog(h), /pm2 stop aave-keeper-supervisor/);

    result = run(h, ['--action', 'stop'], { env: { PATH: '/usr/bin:/bin' } });
    assert.equal(result.status, 1);
    assert.match(result.output, /FAILED no keeper or pm2/);
  });

  it('scan now runs the read-only arbitrage scan at 100 across all chains', () => {
    const h = makeHarness();
    const result = run(h, ['--action', 'scan-now']);
    assert.equal(result.status, 0, result.output);
    assert.match(toolLog(h), /npm run --silent arb:scan -- --executable --chain all --size-usd 100(?:\s|$)/);
    assert.match(result.output, /Scan now: read-only/);
  });

  it('watchers lists matches, reports none, and turns a pgrep read failure into FAILED', () => {
    const h = makeHarness();
    let result = run(h, ['--action', 'watchers']);
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /node liquidation-watch\.mjs/);

    result = run(h, ['--action', 'watchers'], { env: { DASH_FAKE_PGREP: 'none' } });
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /none running/);

    result = run(h, ['--action', 'watchers'], { env: { DASH_FAKE_PGREP: 'error' } });
    assert.equal(result.status, 1);
    assert.match(result.output, /FAILED watcher read/);
  });

  it('logs tails the keeper log and says plainly when no log exists', () => {
    const h = makeHarness();
    let result = run(h, ['--action', 'logs']);
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /No keeper log found/);
    assert.match(result.output, /not zero activity/);

    writeFileSync(join(h.root, 'logs', 'keeper-dry.log'), 'line one\nline two\n', 'utf8');
    result = run(h, ['--action', 'logs']);
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /last 60 lines of .*keeper-dry\.log/);
    assert.match(result.output, /line two/);
  });

  it('wallets redacts secrets, caches a summary, and never accepts a failed read as zero', () => {
    const h = makeHarness();
    let result = run(h, ['--action', 'wallets']);
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /<rpc-redacted>/);
    assert.match(result.output, /<redacted-key>/);
    assert.doesNotMatch(result.output, /secret-token-abc/);
    assert.doesNotMatch(result.output, /aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/);
    const cache = join(h.root, 'state', 'dashboard-wallet.txt');
    assert.ok(existsSync(cache));
    assert.match(readFileSync(cache, 'utf8'), /<redacted-key>/);
    assert.doesNotMatch(readFileSync(cache, 'utf8'), /secret-token-abc/);
    const cachedBefore = readFileSync(cache, 'utf8');

    result = run(h, ['--action', 'wallets'], { env: { DASH_FAKE_BALANCE: 'fail-output' } });
    assert.equal(result.status, 1);
    assert.match(result.output, /FAILED wallet read/);
    assert.match(result.output, /no balance reported as zero/);
    assert.equal(readFileSync(cache, 'utf8'), cachedBefore, 'a failed read must not overwrite the cache');

    result = run(h, ['--action', 'wallets'], { env: { DASH_FAKE_BALANCE: 'exit7' } });
    assert.equal(result.status, 1);
    assert.match(result.output, /FAILED wallet read \(exit 7\)/);
  });

  it('reports lists markdown reports and handles a missing folder without zero', () => {
    const h = makeHarness();
    const report = join(h.root, 'reports', 'REPORT-2026-12-27.md');
    writeFileSync(report, '# report\n', 'utf8');
    let result = run(h, ['--action', 'reports']);
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, new RegExp(`file://${report.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));

    rmSync(join(h.root, 'reports'), { recursive: true, force: true });
    result = run(h, ['--action', 'reports']);
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /No reports folder/);
    assert.match(result.output, /not zero reports/);
  });

  it('site and Chronos actions call the opener with configured URLs', () => {
    const h = makeHarness();
    let result = run(h, ['--action', 'site']);
    assert.equal(result.status, 0, result.output);
    result = run(h, ['--action', 'chronos']);
    assert.equal(result.status, 0, result.output);
    const log = toolLog(h);
    assert.match(log, /xdg-open https:\/\/keeper\.example\.test/);
    assert.match(log, /xdg-open https:\/\/chronos\.example\.test/);
  });

  it('run a scan submenu dispatches choices and refuses an unknown choice', () => {
    const h = makeHarness();
    let result = run(h, ['--action', 'scan'], { input: '1\n' });
    assert.equal(result.status, 0, result.output);
    assert.match(toolLog(h), /npm run --silent arb:scan -- --executable --chain all --size-usd 100(?:\s|$)/);

    result = run(h, ['--action', 'scan'], { input: '2\n' });
    assert.equal(result.status, 0, result.output);
    assert.match(toolLog(h), /npm run --silent eyes:scan -- --chain all/);

    result = run(h, ['--action', 'scan'], { input: '9\n' });
    assert.equal(result.status, 2);
    assert.match(result.output, /Unknown scan choice/);
  });

  it('file browser lists folders and views a file in one step', () => {
    const h = makeHarness();
    writeFileSync(join(h.home, 'hello.txt'), 'hello from the file browser\n', 'utf8');
    mkdirSync(join(h.home, 'folder'));
    let result = run(h, ['--action', 'files'], { input: '2\nq\n' });
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /File browser:/);
    assert.match(result.output, /\[DIR\]\s+folder/);
    assert.match(result.output, /hello from the file browser/);

    result = run(h, ['--action', 'files', join(h.home, 'nope')]);
    assert.equal(result.status, 1);
    assert.match(result.output, /FAILED directory not found/);
  });

  it('file append asks YES before writing', () => {
    const h = makeHarness();
    const file = join(h.home, 'note.txt');
    writeFileSync(file, 'start\n', 'utf8');
    let result = run(h, ['--file-append', file], { input: 'no\nnew line\n' });
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /cancelled \(no change\)/);
    assert.equal(readFileSync(file, 'utf8'), 'start\n');

    result = run(h, ['--file-append', file], { input: 'YES\nnew line\n' });
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /appended to/);
    assert.equal(readFileSync(file, 'utf8'), 'start\nnew line\n');
  });

  it('file move asks YES before moving', () => {
    const h = makeHarness();
    const src = join(h.home, 'a.txt');
    const dest = join(h.home, 'b.txt');
    writeFileSync(src, 'move me\n', 'utf8');
    let result = run(h, ['--file-move', src, dest], { input: 'no\n' });
    assert.equal(result.status, 0, result.output);
    assert.ok(existsSync(src));
    assert.ok(!existsSync(dest));

    result = run(h, ['--file-move', src, dest], { input: 'YES\n' });
    assert.equal(result.status, 0, result.output);
    assert.ok(!existsSync(src));
    assert.ok(existsSync(dest));
    assert.equal(readFileSync(dest, 'utf8'), 'move me\n');
  });

  it('file delete asks YES before deleting', () => {
    const h = makeHarness();
    const file = join(h.home, 'bye.txt');
    writeFileSync(file, 'delete me\n', 'utf8');
    let result = run(h, ['--file-delete', file], { input: 'no\n' });
    assert.equal(result.status, 0, result.output);
    assert.ok(existsSync(file));

    result = run(h, ['--file-delete', file], { input: 'YES\n' });
    assert.equal(result.status, 0, result.output);
    assert.ok(!existsSync(file));
  });

  it('shared send refuses secret-looking names and secret content', () => {
    const h = makeHarness();
    const envFile = join(h.home, '.env');
    writeFileSync(envFile, 'DRY_RUN=true\n', 'utf8');
    let result = run(h, ['--send-file', envFile]);
    assert.equal(result.status, 1);
    assert.match(result.output, /REFUSED: .*looks like a secret/);
    assert.match(result.output, /secret-looking name/);
    assert.ok(!existsSync(join(h.shared, '.env')));

    const note = join(h.home, 'notes.txt');
    writeFileSync(note, `some text\nkey=0x${'a'.repeat(64)}\n`, 'utf8');
    result = run(h, ['--send-file', note]);
    assert.equal(result.status, 1);
    assert.match(result.output, /REFUSED: .*looks like a secret/);
    assert.match(result.output, /64-hex key pattern/);
    assert.ok(!existsSync(join(h.shared, 'notes.txt')));

    const assign = join(h.home, 'config.txt');
    writeFileSync(assign, 'PRIVATE_KEY=not-a-real-key\n', 'utf8');
    result = run(h, ['--send-file', assign]);
    assert.equal(result.status, 1);
    assert.match(result.output, /secret assignment pattern/);
  });

  it('shared send copies a normal file and scp sends it to the other machine', () => {
    const h = makeHarness();
    const file = join(h.home, 'hello.txt');
    writeFileSync(file, 'share me\n', 'utf8');
    const result = run(h, ['--send-file', file]);
    assert.equal(result.status, 0, result.output);
    assert.ok(existsSync(join(h.shared, 'hello.txt')));
    assert.equal(readFileSync(join(h.shared, 'hello.txt'), 'utf8'), 'share me\n');
    assert.match(result.output, /Local shared copy:/);
    assert.match(result.output, /Sent to laptop on port 8022/);
    const log = toolLog(h);
    assert.match(log, /scp -P 8022 -o ConnectTimeout=3 -o BatchMode=yes/);
    assert.match(log, /chenzo@laptop:/);
    assert.match(log, /hello\.txt/);
  });

  it('shared list shows local and remote files and turns a remote failure into FAILED', () => {
    const h = makeHarness();
    writeFileSync(join(h.shared, 'local.txt'), 'local\n', 'utf8');
    let result = run(h, ['--shared-list']);
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /local\.txt/);
    assert.match(result.output, /remote-shared\.txt/);
    assert.match(toolLog(h), /ssh -p 8022 .*chenzo@laptop/);

    result = run(h, ['--shared-list'], { env: { DASH_FAKE_SSH_FAIL: '1' } });
    assert.equal(result.status, 1);
    assert.match(result.output, /FAILED remote shared list from laptop on port 8022/);
    assert.match(result.output, /local\.txt/);
  });

  it('install-shell writes one idempotent startup block with dash', () => {
    const h = makeHarness();
    const rc = join(h.home, '.bashrc');
    writeFileSync(rc, '# existing line\n', 'utf8');
    let result = run(h, ['--install-shell']);
    assert.equal(result.status, 0, result.output);
    result = run(h, ['--install-shell']);
    assert.equal(result.status, 0, result.output);
    const text = readFileSync(rc, 'utf8');
    assert.equal((text.match(/# >>> aave-keeper universal dashboard >>>/g) ?? []).length, 1);
    assert.equal((text.match(/# <<< aave-keeper universal dashboard <<</g) ?? []).length, 1);
    assert.match(text, /# existing line/);
    assert.match(text, /dash\(\) \{ bash ".*scripts\/dashboard\.sh" "\$@"; \}/);
    assert.match(text, /dashboard\(\) \{ dash "\$@"; \}/);
    assert.match(text, /bash ".*scripts\/dashboard\.sh" --screen/);
    assert.match(text, /DASH_STARTUP_SCREEN/);
    const backups = readdirSync(h.home).filter((name) => name.startsWith('.bashrc.bak.'));
    assert.ok(backups.length >= 1, 'existing bashrc is backed up');
  });

  it('menu dispatches plain words and numbers and quits cleanly', () => {
    const h = makeHarness();
    writeFileSync(join(h.root, 'logs', 'keeper.log'), 'menu log line\n', 'utf8');
    const result = run(h, ['--menu'], { input: 'logs\n6\nquit\n' });
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /CHENZO UNIVERSAL TERMINAL DASHBOARD/);
    assert.match(result.output, /menu log line/);
    assert.match(result.output, /Bye\./);
  });

  it('remote access shows state and opens sftp and ssh with the right port', () => {
    const h = makeHarness();
    let result = run(h, ['--action', 'remote'], { input: '1\n' });
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /Tailscale IP: 100\.64\.0\.5/);
    assert.match(result.output, /SSH server: active \(port 22\)/);
    assert.match(result.output, /Other machine: laptop port 8022/);
    assert.match(toolLog(h), /sftp -P 8022 .*chenzo@laptop/);

    result = run(h, ['--action', 'remote'], { input: '2\n' });
    assert.equal(result.status, 0, result.output);
    assert.match(toolLog(h), /ssh -t -p 8022 .*chenzo@laptop/);

    result = run(h, ['--action', 'remote'], { input: '2\n', env: { PREFIX: '/data/data/com.termux/files/usr', TERMUX_VERSION: '0.118', DASH_REMOTE_PORT: '' } });
    assert.equal(result.status, 0, result.output);
    assert.match(toolLog(h), /ssh -t -p 22 .*chenzo@laptop/);
  });

  it('remote ls lists remote files and turns an ssh failure into FAILED', () => {
    const h = makeHarness();
    let result = run(h, ['--remote-ls', '~']);
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /Documents/);
    assert.match(toolLog(h), /ssh -p 8022 .*chenzo@laptop/);

    result = run(h, ['--remote-ls', '~'], { env: { DASH_FAKE_SSH_FAIL: '1' } });
    assert.equal(result.status, 1);
    assert.match(result.output, /FAILED remote list on laptop/);
    assert.match(result.output, /ssh: connect failed/);
  });
});
