// PURPOSE: Test file that checks keeper supervisor death loop.test for aave-keeper-base.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DEFAULT_DEATH_LOOP_POLICY } from '../src/death-loop.js';

const SCRIPT = resolve('deploy/termux/keeper-supervisor.sh');

function withRoot(run: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), 'keeper-supervisor-loop-'));
  try {
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function runSupervisor(root: string): { status: number | null; output: string; called: boolean; report: string } {
  const cli = join(root, 'fake-keeper-cli.sh');
  const calledFile = join(root, 'called.txt');
  const reportFile = join(root, 'death-loop.txt');
  writeFileSync(cli, `#!/usr/bin/env bash\necho called >> "${calledFile}"\nexit 0\n`);
  chmodSync(cli, 0o755);
  const result = spawnSync('bash', [SCRIPT], {
    encoding: 'utf8',
    timeout: 60_000,
    env: {
      ...process.env,
      HOME: root,
      XDG_CONFIG_HOME: root,
      TERMUX_VERSION: '1',
      KEEPER_ROOT: root,
      KEEPER_LOCK_FILE: join(root, 'no-lock'),
      KEEPER_MODE_FILE: join(root, 'no-mode'),
      KEEPER_CLI: cli,
      KEEPER_SUPERVISOR_ONCE: '1',
      KEEPER_SUPERVISOR_MAX_RESTARTS: '3',
      KEEPER_SUPERVISOR_RESTART_WINDOW_SECONDS: '3600',
      KEEPER_SUPERVISOR_HISTORY_FILE: join(root, 'restarts'),
      KEEPER_SUPERVISOR_REPORT_FILE: reportFile,
      ALERT_WEBHOOK_URL: '',
      TELEGRAM_BOT_TOKEN: '',
      TELEGRAM_CHAT_ID: '',
      ALERT_NTFY_URL: '',
      ALERT_NTFY_TOPIC: '',
    },
  });
  return {
    status: result.status,
    output: `${result.stdout}${result.stderr}`,
    called: existsSync(calledFile),
    report: existsSync(reportFile) ? readFileSync(reportFile, 'utf8') : '',
  };
}

test('the supervisor stops on a death loop: more than max restarts inside the window', () => {
  withRoot((root) => {
    const now = Math.floor(Date.now() / 1000);
    writeFileSync(join(root, 'restarts'), `${now - 30}\n${now - 20}\n${now - 10}\n`);
    assert.equal(String(DEFAULT_DEATH_LOOP_POLICY.maxEvents), '3');
    assert.equal(String(DEFAULT_DEATH_LOOP_POLICY.windowMs / 1000), '3600');
    const out = runSupervisor(root);
    assert.equal(out.status, 2, out.output);
    assert.equal(out.called, false, 'the keeper must not be started again on a death loop');
    assert.match(out.report, /DEATH LOOP/);
    assert.match(out.report, /restarts=4 max=3 windowSeconds=3600/);
    assert.match(out.report, /stopped; no further start until a person clears the history file/);
    assert.match(out.report, /No transaction was sent and no funds moved\./);
  });
});

test('a normal restart below the limit still starts the keeper', () => {
  withRoot((root) => {
    const out = runSupervisor(root);
    assert.equal(out.status, 0, out.output);
    assert.equal(out.called, true);
    assert.equal(out.report, '');
  });
});

test('restart attempts older than the window are pruned and do not count', () => {
  withRoot((root) => {
    const now = Math.floor(Date.now() / 1000);
    writeFileSync(join(root, 'restarts'), `${now - 7200}\n${now - 7100}\n${now - 7000}\n`);
    const out = runSupervisor(root);
    assert.equal(out.status, 0, out.output);
    assert.equal(out.called, true);
    const history = readFileSync(join(root, 'restarts'), 'utf8').trim().split('\n');
    assert.equal(history.length, 1, 'old entries are pruned and only this attempt remains');
  });
});
