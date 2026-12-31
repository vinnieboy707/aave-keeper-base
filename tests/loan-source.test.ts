// PURPOSE: Test file that checks loan source.test for aave-keeper-base.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Address } from 'viem';
import {
  AAVE_V3_PREMIUM_TOTAL,
  chooseLoanSource,
  describeLoanChoice,
  lenderCapacityRefusal,
  lenderChainFor,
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

test('every chain gets its own live lender set, not the Base default', () => {
  assert.equal(lenderChainFor(1), 'ethereum');
  assert.equal(lenderChainFor(8453), 'base');
  assert.equal(lenderChainFor(42161), 'arbitrum');
  assert.equal(lenderChainFor(10), undefined);
  const ethereum = liveLoanSources({ chain: 'ethereum' });
  const arbitrum = liveLoanSources({ chain: 'arbitrum' });
  assert.equal(ethereum.length, 14);
  assert.equal(arbitrum.length, 5);
  assert.equal(ethereum.find((source) => source.id === 'aave-v3')?.address, '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2');
  assert.equal(arbitrum.find((source) => source.id === 'aave-v3')?.address, '0x794a61358D6845594F94dc1DB02A252b5b4814aD');
  assert.ok(ethereum.some((source) => source.id === 'spark'));
  assert.ok(!ethereum.some((source) => source.id === 'euler-v2' && source.address === '0xC64FD6138f980a5587412dAC75E04363046aE32E'));
});

test('every supported Base lender is live and an unsupported lender is dropped by name', () => {
  const live = liveLoanSources();
  assert.equal(live.length, 9);
  assert.deepEqual(
    live.map((source) => source.id),
    ['aave-v3', 'balancer-v2', 'morpho-blue', 'uniswap-v3', 'euler-v2', 'uniswap-v2', 'aave-v3-batch', 'balancer-v3', 'uniswap-v4'],
  );
  assert.ok(live.every((source) => source.contractSupport));
  // Refused/non-lender/unknown-fee providers never enter the ranking.
  for (const absent of ['compound-v3', 'equalizer', 'solo-margin', 'dodo']) {
    assert.ok(!live.some((source) => source.id === (absent as never)), absent);
  }
  const unsupported: LoanSource = { ...live[0]!, id: 'aave-v3', name: 'unsupported-test', contractSupport: false };

  const choice = chooseLoanSource({
    amountUsd: 40_000,
    quotes: [
      { source: live[0]!, capacityUsd: 1_000_000 },
      { source: unsupported, capacityUsd: 90_000_000 },
    ],
  });
  assert.equal(choice.ok, true);
  if (!choice.ok) return;
  // Aave fills it, so the question does not arise. Now make it not fill.
  const refused = chooseLoanSource({
    amountUsd: 40_000,
    quotes: [
      { source: live[0]!, capacityUsd: 1_000 },
      { source: unsupported, capacityUsd: 90_000_000 },
    ],
  });
  assert.equal(refused.ok, false);
  if (refused.ok) return;
  assert.equal(refused.reason, 'no-supported-lender');
  const aaveRejection = refused.rejected.find((entry) => entry.name === 'unsupported-test');
  assert.equal(aaveRejection?.reason, 'no-contract-branch');
  assert.match(aaveRejection?.detail ?? '', /cannot borrow from unsupported-test/);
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

test('a live lender balance below the trade size is refused with both raw amounts', () => {
  assert.equal(lenderCapacityRefusal({ name: 'balancer-v2', symbol: 'WETH', held: 10n, amount: 10n }), undefined);
  assert.match(
    lenderCapacityRefusal({ name: 'balancer-v2', symbol: 'WETH', held: 9n, amount: 10n }) ?? '',
    /the chosen lender balancer-v2 holds 9 WETH, below the 10 WETH this trade needs/,
  );
});
