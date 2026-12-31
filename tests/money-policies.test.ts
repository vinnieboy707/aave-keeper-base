// PURPOSE: Test file that checks money policies.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  checkCaps, checkFailedAttempt, checkFreshQuote, checkMoneyNumber, checkPayoutPath, checkProfitFloor,
  classifyScope, countProfit, pickLender, rankQuotes, replayDecision,
} from '../src/money-policies.js';

describe('money policies M1 to M10', () => {
  it('M1 profit floor refuses negative, unknown, or net not above gas; no extra cent is required', () => {
    assert.equal(checkProfitFloor({ netUsd: '-0.01', gasUsd: '0.20' }).ok, false);
    assert.equal(checkProfitFloor({ netUsd: null, gasUsd: '0.20' }).ok, false);
    assert.equal(checkProfitFloor({ netUsd: '0.20', gasUsd: '0.20' }).ok, false);
    assert.equal(checkProfitFloor({ netUsd: '0.19', gasUsd: '0.20' }).ok, false);
    const oneMicroAbove = checkProfitFloor({ netUsd: '0.200001', gasUsd: '0.20' });
    assert.equal(oneMicroAbove.ok, true, 'net one micro-dollar above gas clears the zero line; no 0.01 floor is added');
    const belowOldFloor = checkProfitFloor({ netUsd: '0.205', gasUsd: '0.20' });
    assert.equal(belowOldFloor.ok, true, 'the removed 0.01 USD floor must not refuse 0.005 USD over gas');
    const rejected = checkProfitFloor({ netUsd: '0.20', gasUsd: '0.20' });
    assert.match(rejected.ok ? '' : `${rejected.code} ${rejected.reason}`, /M1_BELOW_ZERO_LINE.*minProfitOverGasUsd is 0/);
  });

  it('M2 fresh quote skips and logs a stale quote', () => {
    const stale = checkFreshQuote({ quoteReadAtMs: 1_000, nowMs: 10_000, maxAgeMs: 5_000 });
    assert.equal(stale.ok, false);
    assert.match(stale.ok ? '' : `${stale.code} ${stale.reason}`, /M2_STALE_QUOTE.*skip and log/);
    assert.equal(checkFreshQuote({ quoteReadAtMs: 6_000, nowMs: 10_000, maxAgeMs: 5_000 }).ok, true);
  });

  it('M3 no attempt without a proven payout path to the owner', () => {
    const base = { proven: true, ownerAddress: '0xOwner', recipient: '0xOwner', source: 'chain', readAt: '2026-12-21T21:00:00Z' };
    assert.equal(checkPayoutPath(base).ok, true);
    assert.equal(checkPayoutPath({ ...base, proven: false }).ok, false);
    assert.equal(checkPayoutPath({ ...base, recipient: '0xOther' }).ok, false);
    assert.equal(checkPayoutPath({ ...base, source: '' }).ok, false);
  });

  it('M4 ranks by highest real net and uses speed only inside one cent', () => {
    const ranked = rankQuotes([
      { lender: 'slow', netUsd: '10.00', speedMs: 900, readAtMs: 1, feeUsd: '0' },
      { lender: 'fast', netUsd: '9.995', speedMs: 100, readAtMs: 1, feeUsd: '0' },
      { lender: 'best', netUsd: '10.02', speedMs: 800, readAtMs: 1, feeUsd: '0' },
    ]);
    assert.deepEqual(ranked.map((row) => row.lender), ['best', 'fast', 'slow']);
    assert.throws(() => rankQuotes([{ lender: 'x', netUsd: 'unknown', speedMs: 1, readAtMs: 1, feeUsd: '0' }]), /not a known number/);
  });

  it('M4 picks the lender with the highest real net and keeps the backup next', () => {
    const picked = pickLender('weETH/WETH', ['balancer-v2', 'aave-v3', 'uniswap-v3'], [
      { lender: 'balancer-v2', netUsd: '1.00', readAtMs: 1, feeUsd: '0' },
      { lender: 'aave-v3', netUsd: '1.05', readAtMs: 1, feeUsd: '0' },
      { lender: 'uniswap-v3', netUsd: '1.02', readAtMs: 1, feeUsd: '0' },
    ]);
    assert.deepEqual(picked, { lender: 'aave-v3', backup: 'uniswap-v3' });
  });

  it('M5 replay stops on under-floor net, cap hit or two reverts', () => {
    const base = { netUsd: '1.00', floorUsd: '0.50', capHit: false, reverts: 0, freshQuote: true };
    assert.equal(replayDecision(base).action, 'replay');
    assert.match(replayDecision({ ...base, netUsd: '0.40' }).reason, /under the floor/);
    assert.match(replayDecision({ ...base, capHit: true }).reason, /cap hit/);
    assert.match(replayDecision({ ...base, reverts: 2 }).reason, /two reverts/);
    assert.match(replayDecision({ ...base, freshQuote: false }).reason, /not fresh/);
  });

  it('M6 every failed or missed attempt needs cause, cost, log and code change', () => {
    const base = { cause: 'stale quote', costUsd: '0.31', logged: true, codeChange: 'PR 12 adds fresh quote gate' };
    assert.equal(checkFailedAttempt(base).ok, true);
    assert.equal(checkFailedAttempt({ ...base, cause: '' }).ok, false);
    assert.equal(checkFailedAttempt({ ...base, costUsd: '' }).ok, false);
    assert.equal(checkFailedAttempt({ ...base, logged: false }).ok, false);
    assert.equal(checkFailedAttempt({ ...base, codeChange: '' }).ok, false);
  });

  it('M7 money number needs source and read time and never turns a failed read into a number', () => {
    assert.equal(checkMoneyNumber({ value: 1, status: 'OK', source: 'chain', readAt: 't' }).ok, true);
    assert.equal(checkMoneyNumber({ value: 0, status: 'FAILED', source: 'chain', readAt: 't' }).ok, false);
    assert.equal(checkMoneyNumber({ value: 1, status: 'OK', source: '', readAt: 't' }).ok, false);
    assert.equal(checkMoneyNumber({ value: 1, status: 'OK', source: 'chain', readAt: '' }).ok, false);
  });

  it('M8 only a money journey stage is in scope and the rest is listed out of scope', () => {
    assert.equal(classifyScope({ name: 'keeper', stage: 'S2' }).status, 'IN SCOPE');
    assert.equal(classifyScope({ name: 'mascot banner' }).status, 'OUT OF SCOPE');
    assert.equal(classifyScope({ name: 'unknown', stage: 'S9' }).status, 'OUT OF SCOPE');
  });

  it('M9 caps stop on loan, gas and daily spend breach', () => {
    const limits = { maxLoanPerAssetUsd: 500, maxGasUsd: 5, maxDailySpendUsd: 20 };
    assert.equal(checkCaps({ state: { loanUsd: 0, gasUsd: 0, spentTodayUsd: 0 }, limits, projected: { loanUsd: 500, gasUsd: 1 } }).ok, true);
    assert.equal(checkCaps({ state: { loanUsd: 0, gasUsd: 0, spentTodayUsd: 0 }, limits, projected: { loanUsd: 501, gasUsd: 1 } }).ok, false);
    assert.equal(checkCaps({ state: { loanUsd: 0, gasUsd: 0, spentTodayUsd: 0 }, limits, projected: { loanUsd: 100, gasUsd: 6 } }).ok, false);
    assert.equal(checkCaps({ state: { loanUsd: 0, gasUsd: 0, spentTodayUsd: 20 }, limits, projected: { loanUsd: 100, gasUsd: 1 } }).ok, false);
  });

  it('M10 profit counts only after S6 passes with an owner balance delta', () => {
    assert.equal(countProfit({ netUsd: '10.00', s6Passed: false, ownerBalanceDeltaUsd: '10.00' }).ok, false);
    assert.equal(countProfit({ netUsd: '10.00', s6Passed: true }).ok, false);
    assert.equal(countProfit({ netUsd: '10.00', s6Passed: true, ownerBalanceDeltaUsd: '10.00' }).ok, true);
  });
});
