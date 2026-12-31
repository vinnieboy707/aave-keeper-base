// PURPOSE: Test file that checks caps.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authorizedLiquidation, CapRefusal, checkCaps, requireCaps } from '../src/caps.js';
import type { Opportunity } from '../src/market.js';
import { evaluate, freshState, loadPolicy } from '../src/policy.js';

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

test('bank-level send refuses over the daily repay cap, over maxDebtToCoverUsd, and above the send gate', () => {
  const now = 1_700_000_000_000;
  const context = {
    gwei: 1,
    now,
    funding: 'flash' as const,
    dryRun: false,
    sanctioned: () => false,
  };
  const isRule = (rule: string) => (err: unknown) => err instanceof CapRefusal && err.rule === rule;

  // The daily repay cap is a hard stop, including when an override is present.
  const spent = freshState(now);
  spent.repaidUsdToday = policy.maxDailyRepayUsd;
  const dailyVerdict = checkCaps(policy, { debtUsd: 1, gasUsd: 1 }, spent, true);
  assert.equal(dailyVerdict.ok, false);
  if (!dailyVerdict.ok) assert.equal(dailyVerdict.rule, 'maxDailyRepayUsd');
  assert.throws(
    () => authorizedLiquidation({ policy, state: spent, override: true }, opportunity({ debtToCoverUsd: 1 })),
    isRule('maxDailyRepayUsd'),
  );
  const overDaily = evaluate(policy, opportunity({ debtToCoverUsd: 1 }), spent, context);
  assert.equal(overDaily.allowed, false);
  assert.equal(overDaily.rule, 'maxDailyRepayUsd');

  // The per-trade cap refuses a repayment one cent above maxDebtToCoverUsd at
  // the signing boundary and in the send gate.
  const overDebtVerdict = checkCaps(policy, { debtUsd: policy.maxDebtToCoverUsd + 0.01, gasUsd: 1 }, freshState(now));
  assert.equal(overDebtVerdict.ok, false);
  if (!overDebtVerdict.ok) assert.equal(overDebtVerdict.rule, 'maxDebtToCoverUsd');
  const overDebtOpp = opportunity({ debtToCoverUsd: policy.maxDebtToCoverUsd + 1 });
  assert.throws(
    () => authorizedLiquidation({ policy, state: freshState(now) }, overDebtOpp),
    isRule('maxDebtToCoverUsd'),
  );
  const overDebt = evaluate(policy, overDebtOpp, freshState(now), context);
  assert.equal(overDebt.allowed, false);
  assert.equal(overDebt.rule, 'maxDebtToCoverUsd');

  // A send gate set below 1.00 refuses a health factor in the price-hook band,
  // and the shipped gate at 1.00 still refuses a position above 1.00.
  const lowGate = { ...policy, maxHealthFactor: 0.999 };
  const belowGate = evaluate(lowGate, opportunity({ healthFactor: 0.9995 }), freshState(now), context);
  assert.equal(belowGate.allowed, false, 'a send gate below 1.00 must refuse 0.9995');
  assert.equal(belowGate.rule, 'maxHealthFactor');
  const aboveGate = evaluate(policy, opportunity({ healthFactor: 1.0001 }), freshState(now), context);
  assert.equal(aboveGate.allowed, false, 'the 1.00 send gate must refuse 1.0001');
  assert.equal(aboveGate.rule, 'maxHealthFactor');

  // A clean send inside every cap and at or below the gate is still allowed.
  const inside = evaluate(policy, opportunity({ healthFactor: 0.99 }), freshState(now), context);
  assert.equal(inside.allowed, true, inside.reason);
  assert.equal(authorizedLiquidation({ policy, state: freshState(now) }, opportunity({ healthFactor: 0.99 })).authority.override, undefined);
});

test('a gas read failure or a spike above maxGasUsd refuses that send while scanning continues', () => {
  const now = 1_700_000_000_000;
  const context = {
    gwei: 1,
    now,
    funding: 'flash' as const,
    dryRun: false,
    sanctioned: () => false,
  };
  const isRule = (rule: string) => (err: unknown) => err instanceof CapRefusal && err.rule === rule;
  const untouched = freshState(now);

  // A failed gas price read is not zero gas: NaN or Infinity must refuse that send.
  for (const gasUsd of [Number.NaN, Number.POSITIVE_INFINITY]) {
    const verdict = checkCaps(policy, { debtUsd: 100, gasUsd }, untouched);
    assert.equal(verdict.ok, false, `gas ${String(gasUsd)} must refuse the send`);
    if (!verdict.ok) assert.equal(verdict.rule, 'invalidProposal');
    assert.throws(
      () => authorizedLiquidation({ policy, state: untouched }, opportunity({ gasUsd })),
      isRule('invalidProposal'),
    );
  }

  // A spike above the per-trade gas ceiling refuses that send at the bank gate
  // and in the scan gate, without touching the day state or halting the keeper.
  const spike = policy.maxGasUsd + 0.01;
  const refused = checkCaps(policy, { debtUsd: 100, gasUsd: spike }, untouched);
  assert.equal(refused.ok, false);
  if (!refused.ok) assert.equal(refused.rule, 'maxGasUsd');
  assert.throws(
    () => requireCaps(policy, { debtUsd: 100, gasUsd: spike }, untouched),
    isRule('maxGasUsd'),
  );
  assert.throws(
    () => authorizedLiquidation({ policy, state: untouched }, opportunity({ gasUsd: spike })),
    isRule('maxGasUsd'),
  );
  const scanned = evaluate(policy, opportunity({ gasUsd: spike }), untouched, context);
  assert.equal(scanned.allowed, false);
  assert.equal(scanned.rule, 'maxGasUsd');
  assert.equal(untouched.halted, false, 'a gas refusal must not halt the keeper');
  assert.equal(untouched.gasUsdToday, 0, 'a refused send spends no gas budget');

  // Scanning continues: the next in-budget send is still allowed.
  const next = checkCaps(policy, { debtUsd: 100, gasUsd: 1 }, untouched);
  assert.equal(next.ok, true);
  const nextScan = evaluate(policy, opportunity({ gasUsd: 1 }), untouched, context);
  assert.equal(nextScan.allowed, true, nextScan.reason);
});

test('bank-level send refuses a gas-budget breach, either daily cap breach, or a send above the health-factor gate', () => {
  const now = 1_700_000_000_000;
  const context = {
    gwei: 1,
    now,
    funding: 'flash' as const,
    dryRun: false,
    sanctioned: () => false,
  };
  const isRule = (rule: string) => (err: unknown) => err instanceof CapRefusal && err.rule === rule;
  const room = freshState(now);
  room.gasUsdToday = policy.maxDailyGasUsd - 5;
  room.repaidUsdToday = policy.maxDailyRepayUsd - 100;

  // The daily gas budget refuses a send that crosses the remaining allowance,
  // at the signing boundary and in the scan gate, even with an override.
  const gasSpend = { debtUsd: 10, gasUsd: 6 };
  const overGas = checkCaps(policy, gasSpend, room, true);
  assert.equal(overGas.ok, false, 'a send over the remaining gas budget must be refused');
  if (!overGas.ok) {
    assert.equal(overGas.rule, 'maxDailyGasUsd');
    assert.equal(overGas.overridable, false);
  }
  assert.throws(
    () => authorizedLiquidation({ policy, state: room, override: true }, opportunity({ debtToCoverUsd: 10, gasUsd: 6 })),
    isRule('maxDailyGasUsd'),
  );
  const scannedGas = evaluate(policy, opportunity({ debtToCoverUsd: 10, gasUsd: 6 }), room, context);
  assert.equal(scannedGas.allowed, false, 'the scan gate must also refuse the daily gas breach');
  assert.equal(scannedGas.rule, 'maxDailyGasUsd');
  assert.equal(checkCaps(policy, { debtUsd: 10, gasUsd: 5 }, room, true).ok, true, 'a send at the remaining gas allowance is allowed');

  // The daily repayment cap refuses a send that crosses the remaining allowance,
  // at the signing boundary and in the scan gate, even with an override.
  const repaySpend = { debtUsd: 100.01, gasUsd: 1 };
  const overRepay = checkCaps(policy, repaySpend, room, true);
  assert.equal(overRepay.ok, false, 'a send over the remaining repayment budget must be refused');
  if (!overRepay.ok) {
    assert.equal(overRepay.rule, 'maxDailyRepayUsd');
    assert.equal(overRepay.overridable, false);
  }
  assert.throws(
    () => authorizedLiquidation({ policy, state: room, override: true }, opportunity({ debtToCoverUsd: 100.01, gasUsd: 1 })),
    isRule('maxDailyRepayUsd'),
  );
  const scannedRepay = evaluate(policy, opportunity({ debtToCoverUsd: 100.01, gasUsd: 1 }), room, context);
  assert.equal(scannedRepay.allowed, false, 'the scan gate must also refuse the daily repayment breach');
  assert.equal(scannedRepay.rule, 'maxDailyRepayUsd');
  assert.equal(checkCaps(policy, { debtUsd: 100, gasUsd: 1 }, room, true).ok, true, 'a send at the remaining repayment allowance is allowed');

  // The health-factor send gate refuses a position just above its limit and
  // allows one exactly at the limit.
  const aboveGate = evaluate(policy, opportunity({ healthFactor: policy.maxHealthFactor + 0.0001 }), freshState(now), context);
  assert.equal(aboveGate.allowed, false, 'a send above the health-factor gate must be refused');
  assert.equal(aboveGate.rule, 'maxHealthFactor');
  const atGate = evaluate(policy, opportunity({ healthFactor: policy.maxHealthFactor }), freshState(now), context);
  assert.equal(atGate.allowed, true, atGate.reason);
});
