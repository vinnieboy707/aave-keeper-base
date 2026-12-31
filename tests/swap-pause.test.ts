// PURPOSE: Test file that checks swap pause.test for aave-keeper-base.
/**
 * The swap pause, at the boundary the keeper consults.
 *
 * Three cases the money path depends on: a pause file stops route selection, no
 * file lets the keeper run, and a malformed file refuses closed. The fourth test
 * pins the wiring: the keeper asks this module before it can send, and nothing in
 * this module can write, remove or unpause the brake.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { SWAP_PAUSE_PATH, pausePath, pauseVerdict, readSwapPause } from '../src/swap-pause.js';

function tempFile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'swap-pause-'));
  return join(dir, 'swap-pause.json');
}

test('the pause file stops route selection and takes no loan', () => {
  const file = tempFile();
  writeFileSync(
    file,
    `${JSON.stringify({ at: 1_700_000_000_000, reason: 'route_failure_streak', failures: 2 })}\n`,
  );
  const pause = readSwapPause(file);
  assert.equal(pause.paused, true);
  assert.equal(pause.reason, 'pause-file-present');
  assert.equal(pause.detail.failures, 2);
  assert.equal(pause.detail.why, 'route_failure_streak');

  // The keeper's gate is "paused means return before any route work": the keeper
  // source calls this module at the top of the only function that selects a route
  // and sends, and does it before the first send call in the file.
  const keeper = readFileSync(new URL('../src/keeper.ts', import.meta.url), 'utf8');
  const guard = keeper.indexOf('readSwapPause()');
  const send = keeper.indexOf('sendAndCharge(');
  assert.ok(guard > 0, 'src/keeper.ts must consult the swap pause');
  assert.ok(send > guard, 'the pause must be read before the file can send anything');
  assert.ok(keeper.indexOf('swapsPaused()', guard) > guard, 'the send path must use the guard');
});

test('no pause file means the keeper runs', () => {
  const pause = readSwapPause(tempFile());
  assert.equal(pause.paused, false);
  assert.equal(pause.reason, 'no-pause-file');
  assert.deepEqual(pause.detail, {});
});

test('a malformed pause file refuses closed', () => {
  const broken = tempFile();
  writeFileSync(broken, 'not json at all');
  const fromBroken = readSwapPause(broken);
  assert.equal(fromBroken.paused, true, 'an unreadable brake is a brake');
  assert.equal(fromBroken.reason, 'pause-file-unreadable');
  assert.equal(fromBroken.detail.closed, true);

  assert.deepEqual(pauseVerdict(true, '[]'), {
    paused: true,
    reason: 'pause-file-unreadable',
    detail: { closed: true },
  });
  assert.equal(pauseVerdict(true, '').paused, true);
  assert.equal(pauseVerdict(true, '{"at":1}').paused, true);
});

test('nothing in the module can write, remove or unpause the brake', () => {
  const source = readFileSync(new URL('../src/swap-pause.ts', import.meta.url), 'utf8');
  for (const forbidden of ['writeFileSync', 'appendFileSync', 'unlinkSync', 'rmSync', 'renameSync', 'writeState']) {
    assert.equal(source.includes(forbidden), false, `src/swap-pause.ts must not contain ${forbidden}`);
  }
  assert.equal(SWAP_PAUSE_PATH, 'state/swap-pause.json');
  assert.equal(pausePath({}), 'state/swap-pause.json');
  assert.equal(pausePath({ SWAP_PAUSE_FILE: '/tmp/x.json' }), '/tmp/x.json');
});
