import assert from 'node:assert/strict';
import test from 'node:test';
import type { Address } from 'viem';
import { DEFAULT_MAX_FLASH_FEE_BPS } from '../src/flash-fee.js';
import {
  AAVE_V3_PREMIUM_TOTAL,
  chooseLoanSource,
  describeLoanChoice,
  liveLoanSources,
  loanFeeUsd,
  rankLoanSources,
  type LoanSource,
} from '../src/loan-source.js';

const balancer: LoanSource = {
  id: 'balancer-v2',
  name: 'balancer-v2',
  address: '0xBA12222222228d8Ba445958a75a0704d566BF2C8' as Address,
  feeBps: 0,
  contractSupport: true,
};
const aave: LoanSource = {
  id: 'aave-v3',
  name: 'aave-v3',
  address: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5' as Address,
  feeBps: AAVE_V3_PREMIUM_TOTAL,
  contractSupport: true,
};

test('the free lender wins over the paid one when both can fill', () => {
  const choice = chooseLoanSource({
    amountUsd: 40_000,
    quotes: [
      { source: aave, capacityUsd: 5_000_000 },
      { source: balancer, capacityUsd: 5_000_000 },
    ],
  });
  assert.equal(choice.ok, true);
  if (!choice.ok) return;
  assert.equal(choice.candidate.source.name, 'balancer-v2');
  assert.equal(choice.candidate.feeUsd, 0);
  // The paid lender's fee is a real number, so the ranking is by cost and not by
  // the order the quotes arrived in.
  assert.equal(loanFeeUsd(aave, 40_000), 20);
  assert.equal(loanFeeUsd(balancer, 40_000), 0);
});

test('a lender that cannot fill the amount is rejected with both numbers, and the fallback wins', () => {
  const choice = chooseLoanSource({
    amountUsd: 40_000,
    quotes: [
      { source: balancer, capacityUsd: 8_000 },
      { source: aave, capacityUsd: 5_000_000 },
    ],
  });
  assert.equal(choice.ok, true);
  if (!choice.ok) return;
  assert.equal(choice.candidate.source.name, 'aave-v3');
  assert.equal(choice.candidate.feeUsd, 20);
  const rejected = choice.rejected.find((entry) => entry.name === 'balancer-v2');
  assert.equal(rejected?.reason, 'insufficient-capacity');
  assert.match(rejected?.detail ?? '', /\$8000/);
  assert.match(rejected?.detail ?? '', /\$40000/);
});

test('an unsupported lender is dropped by name, so the keeper never prices a branch the contract lacks', () => {
  const [live, paid] = liveLoanSources();
  assert.equal(live?.contractSupport, true);
  assert.equal(paid?.contractSupport, false);

  const choice = chooseLoanSource({
    amountUsd: 40_000,
    quotes: [
      { source: live!, capacityUsd: 1_000_000 },
      { source: paid!, capacityUsd: 90_000_000 },
    ],
  });
  assert.equal(choice.ok, true);
  if (!choice.ok) return;
  // Balancer fills it, so the question does not arise. Now make it not fill.
  const refused = chooseLoanSource({
    amountUsd: 40_000,
    quotes: [
      { source: live!, capacityUsd: 1_000 },
      { source: paid!, capacityUsd: 90_000_000 },
    ],
  });
  assert.equal(refused.ok, false);
  if (refused.ok) return;
  assert.equal(refused.reason, 'no-supported-lender');
  const aaveRejection = refused.rejected.find((entry) => entry.name === 'aave-v3');
  assert.equal(aaveRejection?.reason, 'no-contract-branch');
  assert.match(aaveRejection?.detail ?? '', /cannot borrow from aave-v3/);
});

test('an unmeasured Balancer fee falls back to the 10 bps stop, never to free (audit gap modules-0416)', () => {
  const unmeasured = liveLoanSources().find((source) => source.id === 'balancer-v2');
  assert.equal(unmeasured?.feeBps, DEFAULT_MAX_FLASH_FEE_BPS, 'no reading must not price the borrow at 0 bps');
  assert.equal(DEFAULT_MAX_FLASH_FEE_BPS, 10);

  const measuredZero = liveLoanSources({ balancerFlashFeeBps: 0 }).find((source) => source.id === 'balancer-v2');
  assert.equal(measuredZero?.feeBps, 0, 'a measured 0 is a real reading and stays 0');
  const measuredFive = liveLoanSources({ balancerFlashFeeBps: 5 }).find((source) => source.id === 'balancer-v2');
  assert.equal(measuredFive?.feeBps, 5);
  const nonsense = liveLoanSources({ balancerFlashFeeBps: Number.NaN }).find((source) => source.id === 'balancer-v2');
  assert.equal(nonsense?.feeBps, DEFAULT_MAX_FLASH_FEE_BPS);
});

test('the measured Aave premium moves the ranking instead of a constant overruling it', () => {
  const defaultAave = liveLoanSources().find((source) => source.id === 'aave-v3');
  assert.equal(defaultAave?.feeBps, 5);

  // The pool's own number is in bps, so a governance raise moves the cost exactly.
  const measured = liveLoanSources({ aavePremiumBps: 500 }).find((source) => source.id === 'aave-v3');
  assert.equal(measured?.feeBps, 500);

  // A pool that waives the premium is a real reading, not a missing one.
  const free = liveLoanSources({ aavePremiumBps: 0 }).find((source) => source.id === 'aave-v3');
  assert.equal(free?.feeBps, 0);

  // A nonsense reading falls back to the documented default rather than guessing.
  const fallback = liveLoanSources({ aavePremiumBps: Number.NaN }).find((source) => source.id === 'aave-v3');
  assert.equal(fallback?.feeBps, AAVE_V3_PREMIUM_TOTAL);
});

test('rankLoanSources keeps the cheapest real cost first and reports every rejection', () => {
  const { candidates, rejected } = rankLoanSources({
    amountUsd: 10_000,
    quotes: [
      { source: { ...aave, feeBps: 3 }, capacityUsd: 20_000 },
      { source: balancer, capacityUsd: 20_000 },
      { source: { ...aave, name: 'aave-tiny', feeBps: 1 }, capacityUsd: 500 },
    ],
  });
  assert.deepEqual(candidates.map((entry) => entry.source.name), ['balancer-v2', 'aave-v3']);
  assert.deepEqual(candidates.map((entry) => entry.feeUsd), [0, 3]);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0]?.reason, 'insufficient-capacity');
});

test('the description says which lender, at what fee, and why a refusal refused', () => {
  const chosen = chooseLoanSource({ amountUsd: 40_000, quotes: [{ source: balancer, capacityUsd: 90_000 }] });
  assert.equal(describeLoanChoice(chosen, 40_000), 'loan balancer-v2 0 bps, $0.00 on $40000');

  const paid = chooseLoanSource({ amountUsd: 40_000, quotes: [{ source: aave, capacityUsd: 90_000 }] });
  assert.equal(describeLoanChoice(paid, 40_000), 'loan aave-v3 5 bps, $20.00 on $40000');

  const refused = chooseLoanSource({ amountUsd: 40_000, quotes: [{ source: balancer, capacityUsd: 1_000 }] });
  const line = describeLoanChoice(refused, 40_000);
  assert.match(line, /^loan refused: /);
  assert.match(line, /balancer-v2 insufficient-capacity/);
});

test('a non-positive or NaN amount is refused before any comparison', () => {
  for (const amount of [Number.NaN, 0, -1]) {
    const choice = chooseLoanSource({ amountUsd: amount, quotes: [{ source: balancer, capacityUsd: 1_000_000 }] });
    assert.equal(choice.ok, false, String(amount));
    if (choice.ok) return;
    assert.equal(choice.reason, 'invalid-amount');
  }
});
