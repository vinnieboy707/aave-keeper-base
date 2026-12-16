/**
 * The first self-repair action: restart the keeper when it is down.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KEEPER_REPAIR_ACTION, restartKeeperWhenDown } from '../src/keeper-repair.js';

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
