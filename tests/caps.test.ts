import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authorizedLiquidation, CapRefusal, checkCaps, requireCaps } from '../src/caps.js';
import type { Opportunity } from '../src/market.js';
import { freshState, loadPolicy } from '../src/policy.js';

const policy = loadPolicy('policy.json');
const state = freshState(0);

function opportunity(overrides: Partial<Opportunity> = {}): Opportunity {
  return {
    user: '0x10dB61129e4F3D173Ad9212295C73B6940493b24',
    healthFactor: 0.98,
    debtAsset: { symbol: 'WETH', address: '0x4200000000000000000000000000000000000006' },
    collateralAsset: { symbol: 'USDC', address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' },
    debtToCover: 10n ** 18n,
    debtToCoverUsd: 2500,
    bonusBps: 500,
    grossBonusUsd: 125,
    gasUsd: 1,
    slippageUsd: 5,
    netUsd: 119,
    walletBalance: 0n,
    affordable: false,
    ...overrides,
  };
}

test('a proposal at the per-transaction cap is allowed', () => {
  const verdict = checkCaps(policy, { debtUsd: policy.maxDebtToCoverUsd, gasUsd: policy.maxGasUsd }, state);
  assert.equal(verdict.ok, true);
});

test('one cent over the per-transaction cap is refused, and the refusal is overridable', () => {
  const verdict = checkCaps(policy, { debtUsd: policy.maxDebtToCoverUsd + 0.01, gasUsd: 1 }, state);
  assert.equal(verdict.ok, false);
  if (!verdict.ok) {
    assert.equal(verdict.rule, 'maxDebtToCoverUsd');
    assert.equal(verdict.overridable, true);
  }
});

test('the explicit override authorises a per-transaction breach', () => {
  const verdict = checkCaps(policy, { debtUsd: policy.maxDebtToCoverUsd + 0.01, gasUsd: 1 }, state, true);
  assert.equal(verdict.ok, true);
});

test('gas above the per-transaction ceiling is refused, and the override lifts it', () => {
  const over = { debtUsd: 100, gasUsd: policy.maxGasUsd + 1 };
  const refused = checkCaps(policy, over, state);
  assert.equal(refused.ok, false);
  if (!refused.ok) assert.equal(refused.rule, 'maxGasUsd');
  assert.equal(checkCaps(policy, over, state, true).ok, true);
});

test('no override lifts the daily repayment cap', () => {
  const spent = freshState(0);
  spent.repaidUsdToday = policy.maxDailyRepayUsd;
  const verdict = checkCaps(policy, { debtUsd: 1, gasUsd: 1 }, spent, true);
  assert.equal(verdict.ok, false);
  if (!verdict.ok) {
    assert.equal(verdict.rule, 'maxDailyRepayUsd');
    assert.equal(verdict.overridable, false);
  }
});

test('no override lifts the daily gas cap', () => {
  const spent = freshState(0);
  spent.gasUsdToday = policy.maxDailyGasUsd;
  const verdict = checkCaps(policy, { debtUsd: 1, gasUsd: 1 }, spent, true);
  assert.equal(verdict.ok, false);
  if (!verdict.ok) {
    assert.equal(verdict.rule, 'maxDailyGasUsd');
    assert.equal(verdict.overridable, false);
  }
});

test('a NaN or negative amount is refused rather than compared as small', () => {
  for (const spend of [
    { debtUsd: Number.NaN, gasUsd: 1 },
    { debtUsd: -1, gasUsd: 1 },
    { debtUsd: 1, gasUsd: Number.POSITIVE_INFINITY },
  ]) {
    const verdict = checkCaps(policy, spend, state);
    assert.equal(verdict.ok, false);
    if (!verdict.ok) assert.equal(verdict.rule, 'invalidProposal');
  }
});

test('requireCaps throws the rule that refused', () => {
  assert.throws(
    () => requireCaps(policy, { debtUsd: policy.maxDebtToCoverUsd + 1, gasUsd: 1 }, state),
    (err: unknown) => err instanceof CapRefusal && err.rule === 'maxDebtToCoverUsd',
  );
});

test('an over-cap opportunity produces no authorised liquidation', () => {
  assert.throws(
    () =>
      authorizedLiquidation(
        { policy, state },
        opportunity({ debtToCoverUsd: policy.maxDebtToCoverUsd + 1 }),
      ),
    CapRefusal,
  );
});

test('an over-cap opportunity is authorised only with the explicit flag', () => {
  const opp = opportunity({ debtToCoverUsd: policy.maxDebtToCoverUsd + 1 });
  const authorised = authorizedLiquidation({ policy, state, override: true }, opp);
  assert.equal(authorised.opportunity, opp);
  assert.equal(authorised.authority.override, true);
});

test('an opportunity inside every cap is authorised without a flag', () => {
  const authorised = authorizedLiquidation({ policy, state }, opportunity());
  assert.equal(authorised.authority.override, undefined);
});
