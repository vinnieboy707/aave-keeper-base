// PURPOSE: Test file that checks outcomes.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isOurFault } from '../src/outcomes.js';
import { freshState, loadPolicy, recordFailure, recordRaceLoss } from '../src/policy.js';

const policy = loadPolicy('policy.json');

test('a position another keeper already liquidated is not our fault', () => {
  // Someone landed first: the position is healthy again.
  assert.equal(isOurFault({ healthFactor: 1.02, debtUsd: 0 }), false);
});

test('a repaid position is not our fault', () => {
  assert.equal(isOurFault({ healthFactor: 3.5, debtUsd: 0 }), false);
});

test('a position still below 1.0 after our failure is our fault', () => {
  // The opportunity is still there and we could not take it.
  assert.equal(isOurFault({ healthFactor: 0.995, debtUsd: 1200 }), true);
});

test('an unreadable position is not our fault', () => {
  assert.equal(isOurFault(undefined), false);
});

test('three lost races in a row do not halt the keeper', () => {
  let state = freshState(0);
  for (let i = 0; i < 3; i += 1) state = recordRaceLoss(state);

  assert.equal(state.halted, false);
  assert.equal(state.consecutiveFailures, 0);
  assert.equal(state.raceLosses, 3);
});

test('twenty lost races still leave the keeper running', () => {
  let state = freshState(0);
  for (let i = 0; i < 20; i += 1) state = recordRaceLoss(state);

  assert.equal(state.halted, false);
  assert.equal(state.raceLosses, 20);
});

test('races do not reset a genuine failure streak, and three faults still halt', () => {
  let state = freshState(0);
  state = recordFailure(policy, state);
  state = recordFailure(policy, state);
  state = recordRaceLoss(state);

  assert.equal(state.consecutiveFailures, 2);
  assert.equal(state.halted, false);

  state = recordFailure(policy, state);
  assert.equal(state.consecutiveFailures, 3);
  assert.equal(state.halted, true, 'three genuine faults must still stop the keeper');
});

test('races between faults do not extend the wait for a halt', () => {
  // The old behaviour: every lost race counted, so a busy block halted the
  // keeper within seconds. Faults must still be counted exactly.
  let state = freshState(0);
  for (let i = 0; i < 2; i += 1) {
    state = recordRaceLoss(state);
    state = recordRaceLoss(state);
    state = recordFailure(policy, state);
  }
  assert.equal(state.consecutiveFailures, 2);
  assert.equal(state.halted, false);

  state = recordRaceLoss(state);
  assert.equal(state.halted, false);
  state = recordFailure(policy, state);
  assert.equal(state.halted, true);
});
