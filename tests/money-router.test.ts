// PURPOSE: Test file that checks money router.test for aave-keeper-base.
/**
 * Money route ranking (m335): liquidation score, replay verdict, arbitrage
 * optimal size and the price gate feed one ranked READY list.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Address } from 'viem';
import type { Policy, PolicyState } from '../src/policy.js';
import { hotRoute, type HotRoute, type ReplayQuote } from '../src/replay.js';
import { scoreLiquidationTarget, type LiquidationScoreInput } from '../src/liquidation-score.js';
import {
  arbitrageRoute,
  liquidationRoute,
  priceGateFromEthUsd,
  rankReadyRoutes,
  replayRoute,
  selectBestRoute,
  type ArbRouteSize,
  type MoneyRoute,
  type PriceGate,
} from '../src/money-router.js';

const USER = '0x00000000000000000000000000000000000000a1' as Address;
const DEBT = '0x00000000000000000000000000000000000000b1' as Address;
const COLLATERAL = '0x00000000000000000000000000000000000000c1' as Address;
const NOW = 1_800_000_000_000;

function policy(overrides: Partial<Policy> = {}): Policy {
  return {
    version: 2,
    maxDebtToCoverUsd: 2500,
    maxDailyRepayUsd: 10_000,
    maxDailyGasUsd: 100,
    minProfitOverGasUsd: 0,
    maxGasPriceGwei: 50,
    maxPriorityFeeGwei: 1.5,
    maxHealthFactor: 1.0,
    minHealthFactor: 0.5,
    maxSlippageBps: 100,
    minBonusBps: 300,
    maxGasUsd: 60,
    tipShareBps: 2000,
    maxTipShareBps: 8000,
    tipEscalationStepBps: 2000,
    maxFlashFeeBps: 10,
    requirePayoutVerification: true,
    blockSanctionedBorrowers: true,
    maxConsecutiveFailures: 3,
    cooldownMs: 1000,
    allowedDebtAssets: [],
    allowedCollateralAssets: [],
    requireFlashFunding: true,
    requireOperatorSeparation: true,
    maxSliceWethUnits: 4000,
    maxSliceWeethUnits: 2000,
    maxSliceDefaultUnits: 1000000,
    bundleAboveNetUsd: 1000,
    ...overrides,
  };
}

const freshState = (): PolicyState => ({
  day: '2026-12-24',
  repaidUsdToday: 0,
  gasUsdToday: 0,
  consecutiveFailures: 0,
  raceLosses: 0,
  lastSendAt: 0,
  halted: false,
});

function hot(overrides: Partial<HotRoute> = {}): HotRoute {
  return {
    ...hotRoute(
      {
        user: USER,
        debtAsset: DEBT,
        collateralAsset: COLLATERAL,
        debtSymbol: 'USDC',
        collateralSymbol: 'WETH',
        netUsd: 40,
        chainId: 1,
        venue: 'Balancer',
        size: '500000000',
      },
      NOW,
    ),
    ...overrides,
  };
}

function quote(netUsd: number, worstCaseGasUsd = 5, debtUsd = 500): ReplayQuote {
  return { netUsd, worstCaseGasUsd, debtUsd };
}

const READY_PRICE: PriceGate = priceGateFromEthUsd({
  ok: true,
  reading: { usd: 3000, source: 'coinmarketcap', at: Date.UTC(2026, 11, 24, 14, 50, 0), code: 'ok' },
});

const FAILED_PRICE: PriceGate = priceGateFromEthUsd({
  ok: false,
  code: 'unavailable',
  detail: 'all three sources failed: coinmarketcap OFF, cryptocompare OFF, aave oracle FAILED',
  failures: ['coinmarketcap OFF', 'cryptocompare OFF', 'aave oracle FAILED'],
});

function scoreInput(overrides: Partial<LiquidationScoreInput> = {}): LiquidationScoreInput {
  return {
    netRatePct: 4.0,
    swapShortfallPct: 1.06,
    moveGroup: 'ETH',
    requiredMovePct: 7.03,
    oracle: { status: 'OK', ageSeconds: 45, ageBelowHeartbeat: true, adapterSource: false, midGapBps: 2 },
    eModeCutsBonus: false,
    chosenCollateralFrozen: false,
    reservePaused: false,
    sameAsset: false,
    debtStable: true,
    collateralVolMeasured: true,
    bothEthCorrelated: false,
    basisVolMeasured: false,
    triggeredAccounts: 5,
    plannedNetUsd: 1500,
    sameBlockBundleArmed: true,
    debtChangePct: 17.47,
    lastActivityDays: null,
    positiveAtLiveGas: true,
    positiveAt30Gwei: true,
    governance: 'none',
    ...overrides,
  };
}

function optimal(overrides: Partial<Extract<ArbRouteSize, { ok: true }>> = {}): ArbRouteSize {
  return {
    ok: true,
    status: 'OK',
    verdict: 'optimal',
    capUsd: 2500,
    loanRaw: 100_000_000n,
    loanUsd: 100,
    netUsd: 2.5,
    isArbitrage: true,
    ...overrides,
  };
}

function route(overrides: Partial<MoneyRoute> = {}): MoneyRoute {
  return {
    kind: 'liquidation',
    id: 'route-a',
    label: 'route A',
    chainId: 1,
    status: 'READY',
    expectedPayoutUsd: 10,
    score: 50,
    reason: 'ready',
    priceSource: 'coinmarketcap',
    rule: null,
    reads: [],
    ...overrides,
  };
}

test('priceGateFromEthUsd maps a working API price to READY and a failure to FAILED', () => {
  assert.equal(READY_PRICE.status, 'READY');
  assert.equal(READY_PRICE.source, 'coinmarketcap');
  assert.equal(READY_PRICE.usd, 3000);
  assert.match(READY_PRICE.detail, /ETH\/USD \$3000\.00 from coinmarketcap at 2026-12-24T14:50:00\.000Z/);
  assert.equal(FAILED_PRICE.status, 'FAILED');
  assert.equal(FAILED_PRICE.usd, null);
  assert.match(FAILED_PRICE.detail, /unavailable/);
  const nonPositive = priceGateFromEthUsd({
    ok: true,
    reading: { usd: 0, source: 'aave-oracle', at: 1, code: 'ok' },
  });
  assert.equal(nonPositive.status, 'FAILED');
  assert.match(nonPositive.detail, /non-positive/);
  const oracleFallback = priceGateFromEthUsd({
    ok: true,
    reading: { usd: 2999, source: 'aave-oracle', at: 2, code: 'ok' },
  });
  assert.equal(oracleFallback.source, 'aave-oracle');
  assert.equal(oracleFallback.status, 'READY');
});

test('liquidationRoute is READY on a scored positive net and follows the zero line', () => {
  const score = scoreLiquidationTarget(scoreInput());
  const ready = liquidationRoute({ id: '0xc70ad21c', label: 'WETH/USDT', chainId: 1, score, plannedNetUsd: 43536.4, price: READY_PRICE });
  assert.equal(ready.status, 'READY');
  assert.equal(ready.expectedPayoutUsd, 43536.4);
  assert.equal(ready.score, 77.2);
  assert.equal(ready.rule, null);
  assert.match(ready.reason, /no send/);
  assert.equal(ready.priceSource, 'coinmarketcap');

  const zero = liquidationRoute({ id: 'z', label: 'zero', chainId: 1, score, plannedNetUsd: 0, price: READY_PRICE });
  assert.equal(zero.status, 'BLOCKED');
  assert.equal(zero.expectedPayoutUsd, null);
  assert.equal(zero.rule, 'zero-line');
  const negative = liquidationRoute({ id: 'n', label: 'negative', chainId: 1, score, plannedNetUsd: -3, price: READY_PRICE });
  assert.equal(negative.status, 'BLOCKED');
  const failedNet = liquidationRoute({ id: 'f', label: 'failed net', chainId: 1, score, plannedNetUsd: null, price: READY_PRICE });
  assert.equal(failedNet.status, 'FAILED');
  assert.equal(failedNet.rule, 'net.not_read');
});

test('liquidationRoute is UNSCORED on any missing read and FAILED when the price gate fails', () => {
  const unscored = scoreLiquidationTarget(scoreInput({ swapShortfallPct: null }));
  const result = liquidationRoute({ id: 'u', label: 'unscored', chainId: 1, score: unscored, plannedNetUsd: 500, price: READY_PRICE });
  assert.equal(result.status, 'UNSCORED');
  assert.equal(result.score, null);
  assert.match(result.reason, /swapShortfallPct \(NOT_READ\)/);

  const score = scoreLiquidationTarget(scoreInput());
  const failed = liquidationRoute({ id: 'p', label: 'price failed', chainId: 1, score, plannedNetUsd: 500, price: FAILED_PRICE });
  assert.equal(failed.status, 'FAILED');
  assert.equal(failed.rule, 'price');
  assert.equal(failed.expectedPayoutUsd, null);
  assert.match(failed.reason, /gas USD cannot be valued/);
});

test('replayRoute uses replayVerdict: fresh quote READY, reused quote and reverts BLOCKED', () => {
  const ready = replayRoute({
    id: 'r1',
    route: hot(),
    quote: quote(39),
    policy: policy(),
    state: freshState(),
    now: NOW + 1000,
    price: READY_PRICE,
  });
  assert.equal(ready.status, 'READY');
  assert.equal(ready.expectedPayoutUsd, 39);
  assert.equal(ready.kind, 'replay');
  assert.equal(ready.score, null);
  assert.match(ready.reason, /re-read the position and quote/);

  const stale = replayRoute({
    id: 'r2',
    route: hot({ lastQuoteId: 'q1' }),
    quote: { ...quote(39), quoteId: 'q1', readAt: '2026-12-24T14:50:00Z' },
    policy: policy(),
    state: freshState(),
    now: NOW + 1000,
    price: READY_PRICE,
  });
  assert.equal(stale.status, 'BLOCKED');
  assert.equal(stale.rule, 'staleQuote');

  const reverted = replayRoute({
    id: 'r3',
    route: hot({ reverts: 2 }),
    quote: quote(39),
    policy: policy(),
    state: freshState(),
    now: NOW + 1000,
    price: READY_PRICE,
  });
  assert.equal(reverted.status, 'BLOCKED');
  assert.equal(reverted.rule, 'revertedTwice');

  const floor = replayRoute({
    id: 'r4',
    route: hot(),
    quote: quote(0),
    policy: policy(),
    state: freshState(),
    now: NOW + 1000,
    price: READY_PRICE,
  });
  assert.equal(floor.status, 'BLOCKED');
  assert.equal(floor.rule, 'floor');

  const cap = replayRoute({
    id: 'r5',
    route: hot(),
    quote: quote(40, 60.01),
    policy: policy(),
    state: freshState(),
    now: NOW + 1000,
    price: READY_PRICE,
  });
  assert.equal(cap.status, 'BLOCKED');
  assert.equal(cap.rule, 'cap');

  const noPrice = replayRoute({
    id: 'r6',
    route: hot(),
    quote: quote(39),
    policy: policy(),
    state: freshState(),
    now: NOW + 1000,
    price: FAILED_PRICE,
  });
  assert.equal(noPrice.status, 'FAILED');
  assert.equal(noPrice.rule, 'price');
});

test('arbitrageRoute is READY only for an uncapped optimal positive net', () => {
  const ready = arbitrageRoute({ id: 'a1', label: 'WETH/USDC', chainId: 1, optimalSize: optimal(), price: READY_PRICE });
  assert.equal(ready.status, 'READY');
  assert.equal(ready.expectedPayoutUsd, 2.5);
  assert.equal(ready.kind, 'arbitrage');
  assert.match(ready.reason, /optimal L\* \$100\.00/);

  const negative = arbitrageRoute({
    id: 'a2',
    label: 'negative',
    chainId: 1,
    optimalSize: optimal({ netUsd: -0.86421467, isArbitrage: false }),
    price: READY_PRICE,
  });
  assert.equal(negative.status, 'BLOCKED');
  assert.equal(negative.rule, 'arb.zero-line');
  assert.match(negative.reason, /DOES NOT CLEAR/);
  assert.equal(negative.expectedPayoutUsd, null);

  const capped = arbitrageRoute({
    id: 'a3',
    label: 'capped',
    chainId: 1,
    optimalSize: optimal({ verdict: 'capped', capUsd: 2500, loanUsd: 2500, netUsd: 40 }),
    price: READY_PRICE,
  });
  assert.equal(capped.status, 'BLOCKED');
  assert.equal(capped.rule, 'arb.capped');
  assert.match(capped.reason, /capped at \$2500\.00/);

  const failed = arbitrageRoute({
    id: 'a4',
    label: 'failed',
    chainId: 1,
    optimalSize: { ok: false, status: 'FAILED', reason: 'zero pool liquidity' },
    price: READY_PRICE,
  });
  assert.equal(failed.status, 'FAILED');
  assert.equal(failed.rule, 'arb.failed');

  const noPrice = arbitrageRoute({ id: 'a5', label: 'no price', chainId: 1, optimalSize: optimal(), price: FAILED_PRICE });
  assert.equal(noPrice.status, 'FAILED');
  assert.equal(noPrice.rule, 'price');
});

test('rankReadyRoutes orders READY routes by expected payout, score tie-break, then id', () => {
  const routes: MoneyRoute[] = [
    route({ id: 'small', expectedPayoutUsd: 10, score: 90 }),
    route({ id: 'large', expectedPayoutUsd: 500, score: 40 }),
    route({ id: 'mid-b', expectedPayoutUsd: 200, score: 50 }),
    route({ id: 'mid-a', expectedPayoutUsd: 200, score: 50 }),
    route({ id: 'mid-high', expectedPayoutUsd: 200, score: 70 }),
    route({ id: 'blocked', status: 'BLOCKED', expectedPayoutUsd: 9999 }),
    route({ id: 'failed', status: 'FAILED', expectedPayoutUsd: null }),
    route({ id: 'unscored', status: 'UNSCORED', expectedPayoutUsd: null }),
    route({ id: 'ready-zero', status: 'READY', expectedPayoutUsd: 0 }),
  ];
  const ranked = rankReadyRoutes(routes);
  assert.deepEqual(
    ranked.map((item) => item.id),
    ['large', 'mid-high', 'mid-a', 'mid-b', 'small'],
  );
  assert.equal(selectBestRoute(routes)?.id, 'large');
  assert.equal(selectBestRoute([route({ status: 'BLOCKED', expectedPayoutUsd: null })]), null);
});

test('one ranked list mixes liquidation, replay and arbitrage by expected payout', () => {
  const score = scoreLiquidationTarget(scoreInput());
  const liquidation = liquidationRoute({ id: 'liq', label: 'WETH/USDT', chainId: 1, score, plannedNetUsd: 1500, price: READY_PRICE });
  const replay = replayRoute({ id: 'rep', route: hot(), quote: quote(39), policy: policy(), state: freshState(), now: NOW + 1000, price: READY_PRICE });
  const arbitrage = arbitrageRoute({
    id: 'arb',
    label: 'WETH/USDC',
    chainId: 1,
    optimalSize: optimal({ netUsd: 2500 }),
    price: READY_PRICE,
  });
  const ranked = rankReadyRoutes([replay, liquidation, arbitrage]);
  assert.deepEqual(
    ranked.map((item) => `${item.kind}:${item.id}:${item.expectedPayoutUsd}`),
    ['arbitrage:arb:2500', 'liquidation:liq:1500', 'replay:rep:39'],
  );
  assert.equal(selectBestRoute([replay, liquidation, arbitrage])?.id, 'arb');
});
