// PURPOSE: Test file that checks payout outcome.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Address } from 'viem';
import { payoutOutcome, verifyPayout, type Payout } from '../src/payout.js';
import { freshState, loadPolicy, recordFailure } from '../src/policy.js';

// What a failed payout verification means.
//
// A shortfall is money that is already earned or lost: the transaction is final,
// and halting over it forfeits the next liquidation — three successful trades in
// a row ended the run. A *structural* failure means the receipt does not describe
// the transaction that was sent, which is a fault and does trip the breaker.
//
// The keeper reads the payee from the contract's own `owner()`, because policy
// requires the owner and the keeper to be different addresses: comparing the
// signer's balance with profit paid to the owner reads a delta of zero on every
// success.

const policy = loadPolicy('policy.json');

const payout: Payout = {
  user: '0x10dB61129e4F3D173Ad9212295C73B6940493b24' as Address,
  debtAsset: '0x4200000000000000000000000000000000000006' as Address,
  collateralAsset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as Address,
  debtCovered: 1_000n,
  collateralSeized: 1_050n,
  flashFee: 0n,
  profit: 50n,
};

const base = {
  requestedDebt: 1_000n,
  minProfit: 40n,
  balanceBefore: 10n,
  balanceAfter: 60n,
  maxFlashFeeBps: 10,
};

/** Profit reported, but the payee's balance grew by nothing. */
const shortfall = () => verifyPayout({ ...base, payout, balanceBefore: 10n, balanceAfter: 10n });
/** A successful receipt that covered no debt: final, but no money moved. */
const zeroCover = () => verifyPayout({ ...base, payout: { ...payout, debtCovered: 0n } });
/** No event at all: the receipt does not describe the transaction we sent. */
const structural = () => verifyPayout({ ...base, payout: undefined });
const clean = () => verifyPayout({ ...base, payout });
const wrongOwner = () => verifyPayout({
  ...base,
  payout,
  payee: '0x0000000000000000000000000000000000000009' as Address,
  expectedOwner: '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a' as Address,
});

test('a shortfall alerts but is not an execution fault', () => {
  const verdict = shortfall();
  assert.equal(verdict.ok, false);
  const outcome = payoutOutcome(verdict);
  assert.equal(outcome.alert, true);
  assert.equal(outcome.fault, false);
  assert.deepEqual(outcome.failed, ['paidToOwner']);
});

test('three shortfalls in a row do not halt the keeper', () => {
  let state = freshState(0);
  for (let i = 0; i < 3; i += 1) {
    const outcome = payoutOutcome(shortfall());
    if (outcome.fault) state = recordFailure(policy, state);
  }
  assert.equal(state.halted, false);
  assert.equal(state.consecutiveFailures, 0);
});

test('a zero-cover receipt alerts but is not an execution fault', () => {
  const verdict = zeroCover();
  assert.equal(verdict.ok, false);
  const outcome = payoutOutcome(verdict);
  assert.equal(outcome.alert, true);
  assert.equal(outcome.fault, false);
  assert.deepEqual(outcome.failed, ['debtCovered']);
});

test('three zero-cover receipts in a row do not halt the keeper', () => {
  let state = freshState(0);
  for (let i = 0; i < 3; i += 1) {
    const outcome = payoutOutcome(zeroCover());
    if (outcome.fault) state = recordFailure(policy, state);
  }
  assert.equal(state.halted, false);
  assert.equal(state.consecutiveFailures, 0);
});

test('a structural anomaly is still a fault, and still halts', () => {
  const outcome = payoutOutcome(structural());
  assert.equal(outcome.alert, true);
  assert.equal(outcome.fault, true);
  assert.deepEqual(outcome.failed, ['event']);

  // The breaker itself is unchanged: a real fault still stops the keeper.
  let state = freshState(0);
  for (let i = 0; i < policy.maxConsecutiveFailures; i += 1) state = recordFailure(policy, state);
  assert.equal(state.halted, true);
});

test('a profit below the signed floor is a shortfall, not a fault', () => {
  const outcome = payoutOutcome(verifyPayout({ ...base, payout: { ...payout, profit: 39n } }));
  assert.equal(outcome.alert, true);
  assert.equal(outcome.fault, false);
  assert.ok(outcome.failed.includes('profitAboveMin'));
});

test('a verified payout needs no action', () => {
  assert.deepEqual(payoutOutcome(clean()), { alert: false, fault: false, failed: [] });
});

test('a payee that is not the configured owner is a structural fault', () => {
  const verdict = wrongOwner();
  assert.equal(verdict.ok, false);
  const outcome = payoutOutcome(verdict);
  assert.equal(outcome.alert, true);
  assert.equal(outcome.fault, true);
  assert.deepEqual(outcome.failed, ['ownerIsExpected']);
});
