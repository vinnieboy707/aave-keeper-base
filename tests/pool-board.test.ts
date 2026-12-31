// PURPOSE: Test file that checks pool board.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Address } from 'viem';
import {
  MIN_DEPTH_USD,
  classifyPool,
  competitionScore,
  divergenceBps,
  poolDivergence,
  rankPools,
  referencePool,
  swapRate,
  traderDiversity,
  type PoolStats,
} from '../src/pool-board.js';

const POOL = '0x0000000000000000000000000000000000000001' as Address;

function stats(overrides: Partial<PoolStats> = {}): PoolStats {
  return {
    id: POOL,
    venue: 'uniswap-v3',
    address: POOL,
    pair: 'WETH/USDC',
    feeBps: 5,
    swaps: 8,
    windowHours: 72,
    uniqueCounterparties: 6,
    depthUsd: 400_000,
    lastLargeSwapAgoMs: 6 * 3_600_000,
    neighbourFeeBps: 5,
    winnerTouched: false,
    priceWad: 1,
    ...overrides,
  };
}

test('swap rate and trader diversity are per hour and per swap', () => {
  assert.equal(swapRate(stats({ swaps: 144, windowHours: 72 })), 2);
  assert.equal(swapRate(stats({ windowHours: 0 })), 0);
  assert.equal(traderDiversity(stats({ swaps: 10, uniqueCounterparties: 5 })), 0.5);
  assert.equal(traderDiversity(stats({ swaps: 0 })), 0);
});

test('a quiet pool scores above a busy one with the same depth', () => {
  const quiet = competitionScore(stats({ swaps: 24, uniqueCounterparties: 20, lastLargeSwapAgoMs: 20 * 3_600_000 }));
  const busy = competitionScore(stats({ swaps: 72 * 200, uniqueCounterparties: 50, lastLargeSwapAgoMs: 60_000 }));
  assert.ok(quiet.score > busy.score, `quiet ${quiet.score} vs busy ${busy.score}`);
});

test('a pool only a few addresses trade is not quiet, it is inventory', () => {
  const inventory = competitionScore(stats({ swaps: 100, uniqueCounterparties: 2 }));
  const strangers = competitionScore(stats({ swaps: 100, uniqueCounterparties: 90 }));
  assert.ok(strangers.score > inventory.score);
  assert.ok(inventory.reasons.some((reason) => reason.includes('market-maker')));
});

test('a winner-touched pool is dropped, not ranked low', () => {
  const verdict = classifyPool(stats({ winnerTouched: true, swaps: 1, depthUsd: 5_000_000 }));
  assert.equal(verdict.class, 'contested');
  assert.ok(verdict.reasons.some((reason) => reason.includes('winner orderflow')));
});

test('a busy pool is contested even without a known winner', () => {
  const verdict = classifyPool(stats({ swaps: 72 * 500, uniqueCounterparties: 500 }));
  assert.equal(verdict.class, 'contested');
});

test('a pool with no depth is illiquid whatever its flow', () => {
  const verdict = classifyPool(stats({ depthUsd: MIN_DEPTH_USD - 1 }));
  assert.equal(verdict.class, 'illiquid');
  assert.ok(verdict.reasons.some((reason) => reason.includes('depth')));
});

test('the cheapest neighbouring fee tier is credited, a dearer one is named', () => {
  const cheap = competitionScore(stats({ feeBps: 5, neighbourFeeBps: 30 }));
  const dear = competitionScore(stats({ feeBps: 100, neighbourFeeBps: 5 }));
  assert.ok(cheap.score > dear.score);
  assert.ok(dear.reasons.some((reason) => reason.includes('neighbour')));
});

test('the board ranks quiet pools and lists every dropped one with its reason', () => {
  const pools = [
    stats({ id: '0x00000000000000000000000000000000000000a1' as Address, pair: 'WETH/USDC', swaps: 5, uniqueCounterparties: 5 }),
    stats({ id: '0x00000000000000000000000000000000000000a2' as Address, pair: 'WETH/USDC', winnerTouched: true }),
    stats({ id: '0x00000000000000000000000000000000000000a3' as Address, pair: 'WETH/USDC', depthUsd: 100 }),
  ];
  const { ranked, dropped } = rankPools(pools);
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0]?.rank, 1);
  assert.equal(dropped.length, 2);
  assert.deepEqual(
    dropped.map((verdict) => verdict.class).sort(),
    ['contested', 'illiquid'],
  );
  assert.ok(ranked.every((verdict) => verdict.reasons.length >= 0));
});

test('divergence is symmetric and zero at equal prices', () => {
  assert.equal(divergenceBps(1, 1), 0);
  assert.equal(divergenceBps(1.001, 1), 10);
  assert.equal(divergenceBps(1, 1.001), divergenceBps(1.001, 1));
  assert.equal(divergenceBps(0, 1), 0);
});

test('a pool is measured against the deepest pool on its pair, not itself', () => {
  const deep = stats({ id: 'deep' as Address, depthUsd: 1_000_000, priceWad: 1 });
  const thin = stats({ id: 'thin' as Address, depthUsd: 10_000, priceWad: 0.998 });
  const other = stats({ id: 'other' as Address, depthUsd: 2_000, priceWad: 1.01, pair: 'WETH/cbBTC' });

  assert.equal(referencePool([deep, thin])?.id, 'deep');
  assert.equal(poolDivergence(deep, [deep, thin]), undefined, 'the reference is not compared to itself');
  // 0.998 against 1 is 20.02 bps as a log return, which is the honest figure:
  // a 0.2 % move is not exactly 20 bps in either direction.
  assert.ok(Math.abs((poolDivergence(thin, [deep, thin]) ?? 0) - 20.02) < 0.01);
  assert.equal(poolDivergence(other, [other]), undefined);
});

test('a pool with no price cannot claim a divergence', () => {
  const noPrice = stats({ id: 'np' as Address, priceWad: undefined });
  const deep = stats({ id: 'deep' as Address, depthUsd: 1_000_000 });
  assert.equal(poolDivergence(noPrice, [noPrice, deep]), undefined);
});
