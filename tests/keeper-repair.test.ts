// PURPOSE: Test file that checks keeper repair.test for aave-keeper-base.
/**
 * Self-repair actions: restart the keeper when it is down, switch RPC after two
 * failures, pause swaps when sends are unsafe, and prune old log lines.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  ALERT_RESEND_ACTION,
  KEEPER_REPAIR_ACTION,
  LOG_PRUNE_ACTION,
  SWAP_PAUSE_ACTION,
  nextRpcHost,
  pauseSwapsWhenUnsafe,
  pruneKeeperLog,
  resendDeadAlertChannel,
  restartKeeperWhenDown,
} from '../src/keeper-repair.js';
import { SWAP_PAUSE_PATH, readSwapPause } from '../src/swap-pause.js';

test('when the keeper is down the repair action calls keeper start', () => {
  const calls: { command: string; args: readonly string[] }[] = [];
  const result = restartKeeperWhenDown(
    { keeperAlive: false },
    {
      run: (command, args) => {
        calls.push({ command, args });
        return { status: 0 };
      },
    },
  );

  assert.equal(result.acted, true, 'the restart action must fire when the keeper is down');
  assert.equal(result.action, KEEPER_REPAIR_ACTION);
  assert.equal(result.command, 'keeper start');
  assert.deepEqual(calls, [{ command: 'keeper', args: ['start'] }], 'the action must call keeper start');

  const aliveCalls: string[] = [];
  const alive = restartKeeperWhenDown(
    { keeperAlive: true },
    {
      run: (command, args) => {
        aliveCalls.push(`${command} ${args.join(' ')}`);
        return { status: 0 };
      },
    },
  );
  assert.equal(alive.acted, false);
  assert.equal(alive.reason, 'keeper_alive');
  assert.deepEqual(aliveCalls, [], 'a live keeper must not be restarted');

  const failed = restartKeeperWhenDown(
    { keeperAlive: false },
    { run: () => ({ status: 1, error: 'start refused' }) },
  );
  assert.equal(failed.acted, false);
  assert.equal(failed.reason, 'keeper start failed');
  assert.match(failed.message, /keeper start failed/);
});

test('a keeper that was running live restarts with keeper live', () => {
  const calls: { command: string; args: readonly string[] }[] = [];
  const result = restartKeeperWhenDown(
    { keeperAlive: false, mode: 'live' },
    {
      run: (command, args) => {
        calls.push({ command, args });
        return { status: 0 };
      },
    },
  );
  assert.equal(result.acted, true);
  assert.equal(result.command, 'keeper live');
  assert.deepEqual(calls, [{ command: 'keeper', args: ['live'] }], 'the repair must call keeper live');
});

test('when sends are unsafe the repair pauses swaps until a person clears it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-repair-pause-'));
  try {
    const pauseFile = join(dir, 'swap-pause.json');
    const cases = [
      {
        name: 'contract paused',
        safety: { contractPaused: true, operatorMatches: true, gasOverBudget: false },
        blocker: 'contract_paused',
      },
      {
        name: 'operator mismatch',
        safety: { contractPaused: false, operatorMatches: false, gasOverBudget: false },
        blocker: 'operator_mismatch',
      },
      {
        name: 'gas over budget',
        safety: { contractPaused: false, operatorMatches: true, gasOverBudget: true },
        blocker: 'gas_over_budget',
      },
    ];
    for (const row of cases) {
      rmSync(pauseFile, { force: true });
      const result = pauseSwapsWhenUnsafe(row.safety, { pauseFile, now: () => 1_700_000_000_000 });
      assert.equal(result.paused, true, `${row.name} must return paused true`);
      assert.ok(result.acted, `${row.name} must fire the pause action`);
      assert.equal(result.action, SWAP_PAUSE_ACTION);
      assert.deepEqual(result.blockers, [row.blocker]);
      const pause = readSwapPause(pauseFile);
      assert.equal(pause.paused, true, `${row.name} must block sends`);
      assert.equal(pause.reason, 'pause-file-present');
      assert.equal(pause.detail.why, 'sends_unsafe');
    }

    const safe = pauseSwapsWhenUnsafe(
      { contractPaused: false, operatorMatches: true, gasOverBudget: false },
      { pauseFile },
    );
    assert.equal(safe.paused, false);
    assert.equal(safe.acted, false);
    assert.equal(safe.reason, 'sends_safe');
    assert.equal(readSwapPause(pauseFile).paused, true, 'a safe check must not clear the pause');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a paused contract or a changed operator halts sends and reports the mismatch', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-repair-unsafe-'));
  try {
    const pauseFile = join(dir, 'swap-pause.json');
    const rows = [
      {
        safety: { contractPaused: true, operatorMatches: true, gasOverBudget: false },
        blocker: 'contract_paused',
        report: 'swaps paused: contract_paused',
      },
      {
        safety: { contractPaused: false, operatorMatches: false, gasOverBudget: false },
        blocker: 'operator_mismatch',
        report: 'swaps paused: operator_mismatch',
      },
    ];
    for (const row of rows) {
      rmSync(pauseFile, { force: true });
      const result = pauseSwapsWhenUnsafe(row.safety, { pauseFile, now: () => 1_700_000_000_000 });
      assert.equal(result.paused, true, `${row.blocker} must pause sends`);
      assert.ok(result.acted, `${row.blocker} must fire the pause action`);
      assert.equal(result.message, row.report, `${row.blocker} must be reported`);
      assert.deepEqual(result.blockers, [row.blocker]);

      const pause = readSwapPause(pauseFile);
      assert.equal(pause.paused, true, `${row.blocker} must block the keeper send path`);
      assert.equal(pause.reason, 'pause-file-present');
      assert.equal(pause.detail.why, 'sends_unsafe');

      const written = JSON.parse(readFileSync(pauseFile, 'utf8')) as {
        reason: string;
        blockers: string[];
      };
      assert.equal(written.reason, 'sends_unsafe');
      assert.deepEqual(written.blockers, [row.blocker]);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a safe check or keeper restart never clears the swap pause; only a person removes it', () => {
  const pauseFile = SWAP_PAUSE_PATH;
  const prior = existsSync(pauseFile) ? readFileSync(pauseFile) : undefined;
  try {
    rmSync(pauseFile, { force: true });
    const paused = pauseSwapsWhenUnsafe({
      contractPaused: false,
      operatorMatches: false,
      gasOverBudget: false,
    });
    assert.equal(paused.paused, true, 'the unsafe check must set the pause file');
    assert.equal(readSwapPause(pauseFile).paused, true, 'the pause file must block sends');

    const safe = pauseSwapsWhenUnsafe({
      contractPaused: false,
      operatorMatches: true,
      gasOverBudget: false,
    });
    assert.equal(safe.paused, false);
    assert.equal(readSwapPause(pauseFile).paused, true, 'a safe check must not clear the pause');

    const restarted = restartKeeperWhenDown({ keeperAlive: false }, { run: () => ({ status: 0 }) });
    assert.equal(restarted.acted, true, 'the restart action must run');
    assert.equal(readSwapPause(pauseFile).paused, true, 'a keeper restart must not clear the pause');
    assert.equal(existsSync(pauseFile), true, 'the pause file must stay on disk');
  } finally {
    if (prior !== undefined) writeFileSync(pauseFile, prior);
    else rmSync(pauseFile, { force: true });
  }
});

test('when the keeper log is over the limit the repair drops old lines and keeps the newest', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-repair-log-'));
  try {
    const logFile = join(dir, 'keeper.log');
    const lines = Array.from(
      { length: 200 },
      (_, index) => `line ${String(index + 1).padStart(3, '0')} payload text`,
    );
    const original = `${lines.join('\n')}\n`;
    writeFileSync(logFile, original);

    const result = pruneKeeperLog({ logFile, maxBytes: 500, keepBytes: 240 });
    assert.equal(result.pruned, true, 'a log over the limit must be pruned');
    assert.equal(result.action, LOG_PRUNE_ACTION);
    assert.ok(result.droppedLines > 0, 'old lines must be dropped');
    const after = readFileSync(logFile, 'utf8');
    assert.ok(after.length < original.length, 'pruning must shrink the log');
    assert.equal(after.trimEnd().split('\n').at(-1), lines.at(-1), 'the newest line must survive');
    assert.ok(after.includes(lines[199] ?? ''), 'the last line must still be present');
    assert.equal(after.includes(lines[0] ?? ''), false, 'the oldest line must be gone');
    assert.ok(Buffer.byteLength(after, 'utf8') <= 240, 'the kept log must fit the keep limit');

    const small = 'one\ntwo\nthree\n';
    writeFileSync(logFile, small);
    const noPrune = pruneKeeperLog({ logFile, maxBytes: 1_000, keepBytes: 100 });
    assert.equal(noPrune.pruned, false);
    assert.equal(readFileSync(logFile, 'utf8'), small, 'a small log must be untouched');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the RPC selector keeps the current host until two failures and then returns the next host in speed order', () => {
  assert.equal(nextRpcHost('base.drpc.org', 0), 'base.drpc.org');
  assert.equal(nextRpcHost('base.drpc.org', 1), 'base.drpc.org', 'one failure must not switch');
  assert.equal(
    nextRpcHost('base.drpc.org', 2),
    'gateway.tenderly.co',
    'two failures must return the next host in the configured speed order',
  );
  assert.equal(nextRpcHost('https://base.drpc.org', 2), 'gateway.tenderly.co');
  assert.equal(nextRpcHost('base-rpc.publicnode.com', 2), 'base-mainnet.gateway.tatum.io');
  assert.equal(nextRpcHost('base.daybreak-rpc.network', 2), 'rpc-base.blockmachine.io');
  assert.equal(nextRpcHost('rpc-base.blockmachine.io', 2), 'rpc-base.blockmachine.io');
});

test('when an alert send fails the repair retries once and logs the failure with the channel name', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-repair-alert-'));
  try {
    const logFile = join(dir, 'keeper.log');
    let recoverCalls = 0;
    const recovered = await resendDeadAlertChannel(
      'ntfy',
      async () => {
        recoverCalls += 1;
        return recoverCalls === 1 ? { ok: false, error: 'temporary 503' } : { ok: true };
      },
      { logFile, now: () => 1_700_000_000_000 },
    );
    assert.equal(recoverCalls, 2, 'a failed alert send must be retried once');
    assert.equal(recovered.resent, true, 'the retry must succeed');
    assert.equal(recovered.action, ALERT_RESEND_ACTION);
    assert.equal(recovered.attempts, 2);

    let deadCalls = 0;
    const dead = await resendDeadAlertChannel(
      'ntfy',
      async () => {
        deadCalls += 1;
        return { ok: false, error: 'channel is dead' };
      },
      { logFile, now: () => 1_700_000_000_000 },
    );
    assert.equal(deadCalls, 2, 'a dead channel must be retried once');
    assert.equal(dead.resent, false);
    assert.equal(dead.failureLogged, true);
    assert.equal(dead.channel, 'ntfy');
    const logged = readFileSync(logFile, 'utf8');
    assert.ok(logged.includes('ntfy'), 'the failure log must name the channel');
    assert.ok(logged.includes('alert_resend_failed'), 'the failure log must record the resend failure');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
