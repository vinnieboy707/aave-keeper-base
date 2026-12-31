// PURPOSE: Test file that checks rounds.test for aave-keeper-base.
/**
 * Round awareness: 125 ms rounds on Arbitrum, one block on Base, and no
 * signature survives a boundary.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ARBITRUM_BLOCK_MS,
  ARBITRUM_ROUND_MS,
  ARBITRUM_ROUNDS_PER_BLOCK,
  BASE_BLOCK_MS,
  SIGN_BUDGET_MS,
  crossesBoundary,
  roundAt,
  sendWindow,
  signedTtlMs,
  unitMs,
} from '../src/rounds.js';

describe('the Arbitrum block', () => {
  it('is 250 ms of two 125 ms rounds', () => {
    assert.equal(ARBITRUM_BLOCK_MS, 250);
    assert.equal(ARBITRUM_ROUNDS_PER_BLOCK, 2);
    assert.equal(ARBITRUM_ROUND_MS, 125);
    assert.equal(unitMs('arbitrum'), 125);
  });

  it('names the round that contains an instant', () => {
    const first = roundAt('arbitrum', 0);
    assert.deepEqual([first.round, first.startsAtMs, first.endsAtMs, first.remainingMs], [0, 0, 125, 125]);

    const second = roundAt('arbitrum', 130);
    assert.deepEqual([second.round, second.startsAtMs, second.endsAtMs, second.remainingMs], [1, 125, 250, 120]);

    const nextBlock = roundAt('arbitrum', 250);
    assert.deepEqual([nextBlock.round, nextBlock.startsAtMs, nextBlock.endsAtMs], [0, 250, 375]);
  });

  it('refuses a time that is not a time', () => {
    assert.throws(() => roundAt('arbitrum', -1), /finite non-negative/);
    assert.throws(() => roundAt('arbitrum', Number.NaN), /finite non-negative/);
  });
});

describe('the Base block', () => {
  it('uses the block cadence, not a round', () => {
    assert.equal(unitMs('base'), BASE_BLOCK_MS);
    const block = roundAt('base', 4_500);
    assert.equal(block.round, 0);
    assert.equal(block.startsAtMs, 4_000);
    assert.equal(block.endsAtMs, 6_000);
  });
});

describe('the send window', () => {
  it('opens with enough of the unit left for a signature', () => {
    const gate = sendWindow('arbitrum', 10);
    assert.equal(gate.open, true);
    assert.equal(gate.window.remainingMs, 115);
  });

  it('refuses a round that is about to close', () => {
    const gate = sendWindow('arbitrum', 100);
    assert.equal(gate.open, false);
    assert.match(gate.reason, /25 ms left, under the 40 ms/);
  });

  it('uses the same rule against the 2 s Base block', () => {
    assert.equal(sendWindow('base', 1_000).open, true);
    assert.equal(sendWindow('base', 1_980).open, false);
  });

  it('publishes the budget it used', () => {
    assert.equal(SIGN_BUDGET_MS, 40);
  });
});

describe('signatures across a boundary', () => {
  it('drops a signature whose round has changed', () => {
    assert.equal(crossesBoundary('arbitrum', 10, 120), false);
    assert.equal(crossesBoundary('arbitrum', 10, 130), true);
  });

  it('drops a signature that would land in a later Base block', () => {
    assert.equal(crossesBoundary('base', 1_000, 1_500), false);
    assert.equal(crossesBoundary('base', 1_000, 2_500), true);
  });

  it('drops a signature whose send time is before it was signed', () => {
    assert.equal(crossesBoundary('arbitrum', 120, 10), true);
  });

  it('lives one unit minus the sign budget', () => {
    assert.equal(signedTtlMs('arbitrum'), 85);
    assert.equal(signedTtlMs('base'), BASE_BLOCK_MS - SIGN_BUDGET_MS);
  });
});
