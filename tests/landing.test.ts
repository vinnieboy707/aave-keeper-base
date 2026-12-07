import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LANDING_BLOCK_LIMIT, landingVerdict } from '../src/landing.js';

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
