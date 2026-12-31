// PURPOSE: Test file that checks landing.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LANDING_BLOCK_LIMIT, autoReplaceVerdict, landingVerdict } from '../src/landing.js';

test('a bid in its first two blocks is still pending', () => {
  const first = landingVerdict({ submittedBlock: 100n, headBlock: 100n });
  assert.equal(first.state, 'pending');
  assert.equal(first.ageBlocks, 0n);

  const second = landingVerdict({ submittedBlock: 100n, headBlock: 101n });
  assert.equal(second.state, 'pending');
  assert.equal(second.ageBlocks, 1n);
});

test('two blocks without a receipt is stale, and the reason says what happens next', () => {
  const verdict = landingVerdict({ submittedBlock: 100n, headBlock: 102n });
  assert.equal(verdict.state, 'stale');
  assert.equal(verdict.ageBlocks, 2n);
  assert.match(verdict.reason, /abandoning/);
  assert.equal(LANDING_BLOCK_LIMIT, 2);

  assert.equal(landingVerdict({ submittedBlock: 100n, headBlock: 130n }).state, 'stale');
});

test('a head behind the priced block is a lagging read, not a lost bid', () => {
  const verdict = landingVerdict({ submittedBlock: 100n, headBlock: 97n });
  assert.equal(verdict.state, 'pending');
  assert.equal(verdict.ageBlocks, 0n);
  assert.match(verdict.reason, /behind/);
});

test('the limit is a parameter so a test can pin both sides of it', () => {
  assert.equal(landingVerdict({ submittedBlock: 0n, headBlock: 2n, limit: 3 }).state, 'pending');
  assert.equal(landingVerdict({ submittedBlock: 0n, headBlock: 3n, limit: 3 }).state, 'stale');
});

test('a stuck or already-used nonce refuses an unsafe auto-replace', () => {
  const stuck = { nonce: 7, chainNonce: 7, pendingBlocks: 2, policyAllowsReplace: false };
  const refusedStuck = autoReplaceVerdict(stuck);
  assert.equal(refusedStuck.allowed, false, 'policy-off must refuse a stuck-nonce auto-replace');
  assert.equal(refusedStuck.reason, 'replace_not_allowed');

  const allowedStuck = autoReplaceVerdict({ ...stuck, policyAllowsReplace: true });
  assert.equal(allowedStuck.allowed, true, 'policy-on must allow a stuck current nonce');
  assert.equal(allowedStuck.reason, 'stuck_nonce_replace');

  const used = { nonce: 7, chainNonce: 8, pendingBlocks: 5, policyAllowsReplace: true };
  const refusedUsed = autoReplaceVerdict(used);
  assert.equal(refusedUsed.allowed, false, 'an already-used nonce must never auto-replace');
  assert.equal(refusedUsed.reason, 'nonce_already_used');

  const pending = autoReplaceVerdict({ ...stuck, pendingBlocks: 1, policyAllowsReplace: true });
  assert.equal(pending.allowed, false, 'a nonce that is not stuck must not auto-replace');
  assert.equal(pending.reason, 'not_stuck');
});
