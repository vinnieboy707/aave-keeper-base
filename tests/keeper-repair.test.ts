/**
 * Self-repair actions: restart the keeper when it is down, and pause swaps when
 * sends are unsafe.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  KEEPER_REPAIR_ACTION,
  SWAP_PAUSE_ACTION,
  pauseSwapsWhenUnsafe,
  restartKeeperWhenDown,
} from '../src/keeper-repair.js';
import { readSwapPause } from '../src/swap-pause.js';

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
