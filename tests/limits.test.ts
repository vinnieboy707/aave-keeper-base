// PURPOSE: Test file that checks limits.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkCaps } from '../src/caps.js';
import { computeFeeBid, gweiToWei } from '../src/gas-bid.js';
import type { Opportunity } from '../src/market.js';
import { freshState, loadPolicy, recordSend, type PolicyState } from '../src/policy.js';

/**
 * The gate with the raised caps, proved offline.
 *
 * The caps were raised on 7 December 2026 so the keeper can bid at the observed
 * clearing price. These tests pin what did *not* get looser: the day still ends
 * at `maxDailyGasUsd`, one trade still cannot exceed `maxGasUsd` when it is
 * signed, and a tip — however high the ceiling is — is still cut by the profit
 * floor before it can be paid.
 */
const policy = loadPolicy('policy.json');
const now = 1_700_000_000_000;

function opportunity(gasUsd: number): Opportunity {
  return {
    user: '0x10dB61129e4F3D173Ad9212295C73B6940493b24',
    healthFactor: 0.98,
    debtAsset: { symbol: 'WETH', address: '0x4200000000000000000000000000000000000006' },
    collateralAsset: { symbol: 'USDC', address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' },
    debtToCover: 1_000n,
    debtToCoverUsd: 1_000,
    bonusBps: 600,
    grossBonusUsd: 60,
    gasUsd,
    slippageUsd: 1,
    netUsd: 59,
    walletBalance: 0n,
    affordable: false,
  };
}

test('the shipped caps are the reviewed numbers', () => {
  // Raised deliberately, in a reviewed diff: 1.5 → 15 gwei is the observed
  // clearing cluster; 60 → 300 covers a full-limit 2.5M-gas send at 50 gwei and
  // ETH $1,900 ($237.50); 300 → 1000 allows three of those sends in one day.
  assert.equal(policy.maxPriorityFeeGwei, 15);
  assert.equal(policy.maxGasUsd, 300);
  assert.equal(policy.maxDailyGasUsd, 1000);
});

test('consecutive maximum-cost trades stop at exactly the daily gas ceiling', () => {
  let state: PolicyState = freshState(now);
  let allowed = 0;

  for (let attempt = 0; attempt < 100; attempt += 1) {
    const verdict = checkCaps(policy, { debtUsd: 100, gasUsd: policy.maxGasUsd }, state);
    if (!verdict.ok) {
      assert.equal(verdict.rule, 'maxDailyGasUsd');
      break;
    }
    allowed += 1;
    // Charge the worst case actually signed, exactly as the send path does.
    state = recordSend(state, opportunity(policy.maxGasUsd), now, policy.maxGasUsd);
  }

  // $1000 / $300 = three full-cost trades, then the remaining $100 fits once.
  assert.equal(allowed, 3);
  assert.equal(state.gasUsdToday, 900);

  const remaining = checkCaps(policy, { debtUsd: 100, gasUsd: 100 }, state);
  assert.equal(remaining.ok, true);
  state = recordSend(state, opportunity(100), now, 100);
  assert.equal(state.gasUsdToday, policy.maxDailyGasUsd);

  const nextCent = checkCaps(policy, { debtUsd: 100, gasUsd: 0.01 }, state);
  assert.equal(nextCent.ok, false);
  if (!nextCent.ok) assert.equal(nextCent.rule, 'maxDailyGasUsd');
});

test('a $1M+ liquidation at 50 gwei and ETH $1,900 passes the per-trade gas cap', () => {
  const bid = computeFeeBid({
    netUsd: 60_000,
    minProfitOverGasUsd: policy.minProfitOverGasUsd,
    gasLimit: 2_500_000n,
    ethUsd: 1_900,
    baseFeeWei: gweiToWei(35),
    desiredTipWei: gweiToWei(policy.maxPriorityFeeGwei),
    policyMaxTipWei: gweiToWei(policy.maxPriorityFeeGwei),
    policyMaxFeeWei: gweiToWei(policy.maxGasPriceGwei),
    operatorBalanceWei: 10n ** 18n,
    operatorReserveWei: 0n,
  });
  assert.equal(bid.ok, true);
  if (!bid.ok) return;
  assert.ok(Math.abs(bid.bid.worstCaseGasUsd - 237.5) < 0.01, `worst-case gas was ${bid.bid.worstCaseGasUsd}`);
  const verdict = checkCaps(
    policy,
    { debtUsd: 1_000_000, gasUsd: bid.bid.worstCaseGasUsd },
    freshState(now),
  );
  assert.equal(verdict.ok, true, verdict.ok ? '' : `refused by ${verdict.rule}: ${verdict.reason}`);
});

test('the daily gas cap allows the first $1M liquidation and refuses one that crosses $1000', () => {
  // 2,500,000 gas × 50 gwei × ETH $1,900 / 1e18 = $237.50 worst-case gas.
  const gasUsd = 237.5;
  let state = freshState(now);
  const first = checkCaps(policy, { debtUsd: 1_000_000, gasUsd }, state);
  assert.equal(first.ok, true, first.ok ? '' : `first send refused by ${first.rule}: ${first.reason}`);
  state = recordSend(state, opportunity(gasUsd), now, gasUsd);
  assert.equal(state.gasUsdToday, gasUsd);

  const nearCap = { ...state, gasUsdToday: 800 };
  const over = checkCaps(policy, { debtUsd: 1_000_000, gasUsd }, nearCap);
  assert.equal(over.ok, false, 'a send past the daily gas cap must be refused');
  if (!over.ok) assert.equal(over.rule, 'maxDailyGasUsd');
});

test('a single trade can never exceed the per-trade cap at signing', () => {
  const state = freshState(now);

  const atCap = checkCaps(policy, { debtUsd: 100, gasUsd: policy.maxGasUsd }, state);
  assert.equal(atCap.ok, true);

  const over = checkCaps(policy, { debtUsd: 100, gasUsd: policy.maxGasUsd + 0.01 }, state);
  assert.equal(over.ok, false);
  if (!over.ok) assert.equal(over.rule, 'maxGasUsd');

  // An explicit override authorises the one trade — and still cannot lift the day.
  const nearDay = { ...state, gasUsdToday: policy.maxDailyGasUsd - 10 };
  const lifted = checkCaps(policy, { debtUsd: 100, gasUsd: policy.maxGasUsd + 0.01 }, nearDay, true);
  assert.equal(lifted.ok, false);
  if (!lifted.ok) assert.equal(lifted.rule, 'maxDailyGasUsd');
});

test('the raised tip is cut to the profit floor rather than paid through it', () => {
  const bidInput = {
    minProfitOverGasUsd: policy.minProfitOverGasUsd,
    gasLimit: 2_500_000n,
    ethUsd: 1_487.68,
    baseFeeWei: gweiToWei(0.01),
    desiredTipWei: gweiToWei(policy.maxPriorityFeeGwei),
    policyMaxTipWei: gweiToWei(policy.maxPriorityFeeGwei),
    policyMaxFeeWei: gweiToWei(policy.maxGasPriceGwei),
    operatorBalanceWei: 10n ** 18n,
    operatorReserveWei: 0n,
  };

  // A $20 net leaves $15 of headroom at $1,487.68 ETH over 2.5M gas — about
  // 4 gwei of fee, so the 15 gwei tip is unreachable and the bid is clamped.
  const clamped = computeFeeBid({ ...bidInput, netUsd: 20 });
  assert.equal(clamped.ok, true);
  if (!clamped.ok) return;
  assert.ok(
    clamped.bid.maxPriorityFeePerGas < gweiToWei(policy.maxPriorityFeeGwei),
    'the raised tip was paid in full on a trade that could not afford it',
  );
  assert.equal(clamped.bid.clampedBy, 'profit');
  assert.ok(
    clamped.bid.worstCaseNetUsd >= clamped.bid.worstCaseGasUsd + policy.minProfitOverGasUsd - 1e-9,
    `worst-case net ${clamped.bid.worstCaseNetUsd} dropped below the floor`,
  );

  // A net that leaves less than the base fee is refused outright: there is no
  // bid that both lands and keeps the floor.
  const impossible = computeFeeBid({ ...bidInput, netUsd: policy.minProfitOverGasUsd + 0.01 });
  assert.equal(impossible.ok, false);
});

test('the policy cap still binds above the shelf, so the shelf cannot set the price', () => {
  const result = computeFeeBid({
    netUsd: 500,
    minProfitOverGasUsd: policy.minProfitOverGasUsd,
    gasLimit: 2_500_000n,
    ethUsd: 1_487.68,
    baseFeeWei: gweiToWei(0.01),
    // A stale or hostile shelf reading, twice the policy cap.
    desiredTipWei: gweiToWei(policy.maxPriorityFeeGwei * 2),
    policyMaxTipWei: gweiToWei(policy.maxPriorityFeeGwei),
    policyMaxFeeWei: gweiToWei(policy.maxGasPriceGwei),
    operatorBalanceWei: 10n ** 18n,
    operatorReserveWei: 0n,
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.bid.maxPriorityFeePerGas, gweiToWei(policy.maxPriorityFeeGwei));
  assert.equal(result.bid.clampedBy, 'policy');
});

test('the worst-case invariant holds across the raised tip and the floor', () => {
  for (const netUsd of [5.01, 6, 10, 20, 40, 60, 80, 150]) {
    for (const baseFeeGwei of [0.001, 0.01, 0.5, 5]) {
      const result = computeFeeBid({
        netUsd,
        minProfitOverGasUsd: policy.minProfitOverGasUsd,
        gasLimit: 2_500_000n,
        ethUsd: 1_487.68,
        baseFeeWei: gweiToWei(baseFeeGwei),
        desiredTipWei: gweiToWei(policy.maxPriorityFeeGwei),
        policyMaxTipWei: gweiToWei(policy.maxPriorityFeeGwei),
        policyMaxFeeWei: gweiToWei(policy.maxGasPriceGwei),
        operatorBalanceWei: 10n ** 18n,
        operatorReserveWei: 0n,
      });
      if (!result.ok) continue;
      assert.ok(
        result.bid.worstCaseNetUsd >= result.bid.worstCaseGasUsd + policy.minProfitOverGasUsd - 1e-9,
        `net ${netUsd} at base ${baseFeeGwei} gwei left ${result.bid.worstCaseNetUsd}`,
      );
      assert.ok(result.bid.maxPriorityFeePerGas <= gweiToWei(policy.maxPriorityFeeGwei));
    }
  }
});
