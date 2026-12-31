// PURPOSE: Test file that checks arb size.test for aave-keeper-base.
/**
 * Pins the optimal-size argmax from section 6 of the arbitrage definition.
 *
 * The optimiser takes measured Uniswap V3 pool state (sqrtPriceX96, in-range
 * liquidity, fee) and the flash-lender fee, and returns L_star = argmax net(L)
 * over the feasible range set by measured lender liquidity and measured pool
 * depth. There is no fixed cap: a larger measured pool gives a larger optimum,
 * and a safety cap marks the result capped without truncating the search.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  ARB_DEFINITION_TERMS,
  ARB_LENDER_CAPACITY_READS,
  ARB_POOL_DEPTH_READS,
  ARB_POOL_DEPTH_READS_TICK_CROSSING,
  ARB_SIZE_TERMS,
  ARB_SIZE_TERM_SIGNS,
  evaluateArbSizeAt,
  flashFeeRaw,
  optimiseArbSize,
  poolInputDepthRaw,
  readAaveAvailableLiquidity,
  readArbPoolDepth,
  readArbTickBound,
  sqrtPriceX96ForRawPrice,
  type ArbOptimalSizeInput,
  type ArbPoolDepth,
} from '../src/arb-size.js';
import { quoteV3 } from '../src/v3-math.js';
import { realClient, withOverrides } from './helpers/chain-double.js';

const ROOT = process.cwd();
const Q96 = 1n << 96n;
const TOKEN_A = '0x000000000000000000000000000000000000000A';
const TOKEN_B = '0x000000000000000000000000000000000000000b';
const POOL_1 = '0x1000000000000000000000000000000000000001' as const;
const POOL_2 = '0x2000000000000000000000000000000000000002' as const;
const E18 = 10n ** 18n;

/** One typed stand-in for viem's readContract; the only test double in this file. */
function readClient(readContract: (args: { address: string; functionName: string }) => Promise<unknown>): Parameters<typeof readArbPoolDepth>[0]['client'] {
  return withOverrides(realClient(), { readContract });
}

/** Both pools hold token0 = loan asset A, token1 = intermediate asset B, 18 decimals, $1 each. */
function pool(address: string, rawPrice: number, liquidity: bigint, feePips = 500): ArbPoolDepth {
  return {
    address,
    sqrtPriceX96: sqrtPriceX96ForRawPrice(rawPrice),
    liquidity,
    feePips,
    token0: { address: TOKEN_A, decimals: 18, usd: 1 },
    token1: { address: TOKEN_B, decimals: 18, usd: 1 },
  };
}

/**
 * Leg 1 buys B with A on pool 1 at 1.0 B per A; leg 2 sells B for A on pool 2
 * at 1.02 A per B (pool 2 raw price 1 / 1.02), so the spot round trip is +2 %.
 */
function route(overrides: Partial<ArbOptimalSizeInput> = {}): ArbOptimalSizeInput {
  return {
    leg1: { pool: pool(POOL_1, 1, 1_000_000n * E18), tokenIn: TOKEN_A, tokenOut: TOKEN_B },
    leg2: { pool: pool(POOL_2, 1 / 1.02, 1_000_000n * E18), tokenIn: TOKEN_B, tokenOut: TOKEN_A },
    flashFeeBps: 5,
    lenderAvailableRaw: 10_000_000n * E18,
    l2L1DataFeeUsd: 0.01,
    baseFeeUsd: 0.02,
    priorityFeeBidUsd: 0.01,
    ...overrides,
  };
}

test('net at L* is the signed sum of every section 6 term and matches the raw repayment identity', () => {
  const input = route();
  const result = optimiseArbSize(input);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.verdict, 'optimal');
  assert.equal(result.capUsd, null);
  assert.equal(result.status, 'OK');
  assert.deepEqual(Object.keys(result.terms).sort(), [...ARB_SIZE_TERMS].sort());
  // Every definition term is a size term; price_impact_usd is the extra section 6 term.
  for (const id of ARB_DEFINITION_TERMS) assert.ok(ARB_SIZE_TERMS.includes(id), `size terms drop definition term ${id}`);
  let summed = 0;
  for (const id of ARB_SIZE_TERMS) summed += ARB_SIZE_TERM_SIGNS[id] * result.terms[id];
  assert.ok(Math.abs(result.netUsd - summed) <= 1e-6 * Math.max(1, Math.abs(summed)), 'net must equal the signed sum of the terms');
  // Raw identity: net = (leg2 out - loan - flash fee) in USD - fixed costs.
  const loanUsd = Number(result.loanRaw) / 1e18;
  const leg2OutUsd = Number(result.leg2OutRaw) / 1e18;
  const flashUsd = Number(result.flashFeeRaw) / 1e18;
  const expected = leg2OutUsd - loanUsd - flashUsd - input.l2L1DataFeeUsd - input.baseFeeUsd - input.priorityFeeBidUsd;
  assert.ok(
    Math.abs(result.netUsd - expected) <= 1e-6 * Math.max(1, Math.abs(expected)),
    `net ${result.netUsd} must match the raw repayment identity ${expected}`,
  );
  assert.ok(Math.abs(result.loanUsd - loanUsd) < 1e-9);
  assert.equal(result.flashFeeRaw, (result.loanRaw * 5n + 9_999n) / 10_000n, 'flash fee is ceil(L x bps / 10 000) in raw units');
  assert.ok(result.terms.flash_lender_fee_usd > 0);
  assert.ok(result.terms.swap_fee_leg_1_usd > 0);
  assert.ok(result.terms.swap_fee_leg_2_usd > 0);
  assert.ok(result.terms.price_impact_usd > 0, 'price impact must come from measured pool depth, not assumed zero');
  assert.equal(result.netUsd > 0, true);
  assert.equal(result.isArbitrage, result.netUsd > 0);
  // Term signs: gap positive, every cost subtracted.
  assert.ok(result.terms.gross_output_usd > result.terms.input_usd);
  assert.equal(result.terms.l2_l1_data_fee_usd, 0.01);
  assert.equal(result.terms.base_fee_usd, 0.02);
  assert.equal(result.terms.priority_fee_bid_usd, 0.01);
});

test('L* beats smaller and larger feasible sizes and both measured bounds', () => {
  const input = route();
  const result = optimiseArbSize(input);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const lStar = result.loanRaw;
  assert.ok(lStar > 0n);
  assert.ok(lStar >= result.bounds.minFeasibleRaw && lStar <= result.bounds.feasibleMaxRaw);
  // Leg 1 output at L* comes from the measured pool curve.
  const leg1 = quoteV3(
    { sqrtPriceX96: input.leg1.pool.sqrtPriceX96, liquidity: input.leg1.pool.liquidity, feePips: input.leg1.pool.feePips },
    lStar,
    true,
  );
  assert.equal(result.leg1OutRaw, leg1.amountOut);
  const probes = [
    lStar / 2n,
    (lStar * 9n) / 10n,
    (lStar * 11n) / 10n,
    lStar * 2n,
    result.bounds.feasibleMaxRaw,
    result.bounds.minFeasibleRaw,
  ];
  for (const probe of probes) {
    if (probe === lStar || probe < 1n) continue;
    const other = evaluateArbSizeAt(input, probe);
    if (!other.ok) continue;
    assert.ok(
      result.netUsd >= other.netUsd - 1e-6,
      `L* ${lStar} net ${result.netUsd} must be at least net ${other.netUsd} at size ${probe}`,
    );
  }
  // A probe just below and just above L* must not beat it either.
  for (const delta of [-(lStar / 1000n + 1n), lStar / 1000n + 1n]) {
    const other = evaluateArbSizeAt(input, lStar + delta);
    if (other.ok) assert.ok(result.netUsd >= other.netUsd - 1e-6, `neighbour ${lStar + delta} beats L*`);
  }
  // The peak is interior: neither measured bound is the optimum.
  assert.ok(lStar > result.bounds.minFeasibleRaw);
  assert.ok(lStar < result.bounds.feasibleMaxRaw);
  assert.ok(result.evaluations > 10, 'search must actually evaluate sizes');
});

test('the flash fee shifts the optimum down and lowers the net', () => {
  const zero = optimiseArbSize(route({ flashFeeBps: 0 }));
  const five = optimiseArbSize(route({ flashFeeBps: 5 }));
  const fifty = optimiseArbSize(route({ flashFeeBps: 50 }));
  assert.equal(zero.ok && five.ok && fifty.ok, true);
  if (!zero.ok || !five.ok || !fifty.ok) return;
  assert.ok(zero.loanRaw > five.loanRaw && five.loanRaw > fifty.loanRaw, 'higher flash fee must shrink L*');
  assert.ok(zero.netUsd > five.netUsd && five.netUsd > fifty.netUsd, 'higher flash fee must lower net');
  assert.equal(five.terms.flash_lender_fee_usd > 0, true);
  assert.equal(zero.terms.flash_lender_fee_usd, 0);
  assert.ok(fifty.terms.flash_lender_fee_usd > five.terms.flash_lender_fee_usd);
  // Fractional bps stays exact: 1.07 bps on 1000 raw units is ceil(0.107) = 1 raw unit.
  assert.equal(flashFeeRaw(1000n, 1.07), 1n);
  assert.equal(flashFeeRaw(10_000n, 5), 5n);
  assert.equal(flashFeeRaw(10_000n, 0), 0n);
});

test('measured pool depth sets the size with no fixed cap; safety caps only mark the result capped', () => {
  const shallow = optimiseArbSize(route({ leg1: { pool: pool(POOL_1, 1, 100_000n * E18), tokenIn: TOKEN_A, tokenOut: TOKEN_B }, leg2: { pool: pool(POOL_2, 1 / 1.02, 100_000n * E18), tokenIn: TOKEN_B, tokenOut: TOKEN_A } }));
  const base = optimiseArbSize(route());
  const deep = optimiseArbSize(route({ lenderAvailableRaw: 10_000_000_000n * E18, leg1: { pool: pool(POOL_1, 1, 10_000_000_000n * E18), tokenIn: TOKEN_A, tokenOut: TOKEN_B }, leg2: { pool: pool(POOL_2, 1 / 1.02, 10_000_000_000n * E18), tokenIn: TOKEN_B, tokenOut: TOKEN_A } }));
  assert.equal(shallow.ok && base.ok && deep.ok, true);
  if (!shallow.ok || !base.ok || !deep.ok) return;
  assert.ok(shallow.loanRaw < base.loanRaw && base.loanRaw < deep.loanRaw, 'deeper pools must allow larger optimal sizes');
  assert.ok(shallow.netUsd < base.netUsd && base.netUsd < deep.netUsd, 'deeper pools must earn more net');
  // No fixed cap: the deep pool optimum is far above any default ticket or cap.
  assert.ok(deep.loanUsd > 1_000_000, `deep pool optimum ${deep.loanUsd} must not be capped by a fixed limit`);
  assert.ok(deep.terms.price_impact_usd > 0);

  // A safety cap below the optimum does not truncate the search: same L*, marked capped.
  const capped = optimiseArbSize(route({ safetyCapsUsd: [100] }));
  assert.equal(capped.ok, true);
  if (!capped.ok || !base.ok) return;
  assert.equal(capped.verdict, 'capped');
  assert.equal(capped.capUsd, 100);
  assert.equal(capped.loanRaw, base.loanRaw, 'a safety cap must not truncate L*');
  assert.ok(capped.loanUsd >= 100);
  // Cap at or below L* counts as capped: equality is at the cap.
  const atCap = optimiseArbSize(route({ safetyCapsUsd: [base.loanUsd, 1_000_000_000] }));
  assert.equal(atCap.ok, true);
  if (atCap.ok) {
    assert.equal(atCap.capUsd, base.loanUsd);
    assert.equal(atCap.verdict, 'capped');
  }
  const above = optimiseArbSize(route({ safetyCapsUsd: [base.loanUsd * 2] }));
  assert.equal(above.ok, true);
  if (above.ok) assert.equal(above.verdict, 'optimal');
});

test('measured lender capacity and leg 2 depth bind the feasible range', () => {
  const limited = optimiseArbSize(route({ lenderAvailableRaw: 1_000n * E18 }));
  assert.equal(limited.ok, true);
  if (limited.ok) {
    assert.equal(limited.bounds.binding, 'lender');
    assert.equal(limited.loanRaw, 1_000n * E18, 'a lender smaller than the optimum binds L to its measured liquidity');
    assert.ok(limited.loanUsd <= limited.bounds.lenderAvailableUsd);
  }
  const smallLender = optimiseArbSize(route({ lenderAvailableRaw: 1n * E18 }));
  assert.equal(smallLender.ok, true);
  if (smallLender.ok && limited.ok) assert.ok(smallLender.loanRaw < limited.loanRaw);

  // Leg 2 depth in intermediate tokens caps leg 1's output when pool 2 is thinner.
  const leg2 = pool(POOL_2, 1 / 1.02, 100_000n * E18);
  const leg2Depth = poolInputDepthRaw(leg2, TOKEN_B);
  assert.ok(leg2Depth > 0n);
  const depthBound = optimiseArbSize(route({ leg2: { pool: leg2, tokenIn: TOKEN_B, tokenOut: TOKEN_A } }));
  assert.equal(depthBound.ok, true);
  if (depthBound.ok) {
    assert.equal(depthBound.bounds.binding, 'leg2-depth');
    const leg1AtMax = quoteV3(
      { sqrtPriceX96: Q96, liquidity: 1_000_000n * E18, feePips: 500 },
      depthBound.bounds.feasibleMaxRaw,
      true,
    );
    assert.ok(leg1AtMax.amountOut <= leg2Depth, 'feasible max keeps leg 1 output inside leg 2 depth');
  }
  const tinyLender = optimiseArbSize(route({ lenderAvailableRaw: 0n }));
  assert.equal(tinyLender.ok, false);
  if (!tinyLender.ok) assert.match(tinyLender.reason, /available liquidity is 0/);
});

test('failures are refused, never returned as a zero net', async () => {
  const zeroPool = optimiseArbSize(route({ leg1: { pool: pool(POOL_1, 1, 0n), tokenIn: TOKEN_A, tokenOut: TOKEN_B } }));
  assert.equal(zeroPool.ok, false);
  if (!zeroPool.ok) {
    assert.equal(zeroPool.status, 'FAILED');
    assert.match(zeroPool.reason, /zero active liquidity/);
    assert.equal('netUsd' in zeroPool, false);
  }
  const leg2Zero = optimiseArbSize(route({ leg2: { pool: pool(POOL_2, 1 / 1.02, 0n), tokenIn: TOKEN_B, tokenOut: TOKEN_A } }));
  assert.equal(leg2Zero.ok, false);

  // A pool too thin for a positive two-leg output is refused.
  const dustPool2 = optimiseArbSize(route({ leg2: { pool: pool(POOL_2, 1 / 1.02, 1n), tokenIn: TOKEN_B, tokenOut: TOKEN_A } }));
  assert.equal(dustPool2.ok, false);

  // A route that does not repay the same loan asset throws.
  const tokenC = '0x000000000000000000000000000000000000000c';
  const wrongRepayPool: ArbPoolDepth = {
    address: POOL_2,
    sqrtPriceX96: sqrtPriceX96ForRawPrice(1),
    liquidity: 1_000_000n * E18,
    feePips: 500,
    token0: { address: TOKEN_B, decimals: 18, usd: 1 },
    token1: { address: tokenC, decimals: 18, usd: 1 },
  };
  assert.throws(
    () => optimiseArbSize(route({ leg2: { pool: wrongRepayPool, tokenIn: TOKEN_B, tokenOut: tokenC } })),
    /must repay the loan asset/,
  );
  assert.throws(() => optimiseArbSize(route({ flashFeeBps: Number.NaN })), /flashFeeBps must be a finite/);
  assert.throws(() => optimiseArbSize(route({ baseFeeUsd: -1 })), /baseFeeUsd must be a finite/);
  // evaluateArbSizeAt refuses a size above measured lender liquidity or pool depth.
  const input = route({ lenderAvailableRaw: 10n * E18 });
  const tooBig = evaluateArbSizeAt(input, 11n * E18);
  assert.equal(tooBig.ok, false);
  if (!tooBig.ok) assert.match(tooBig.reason, /exceeds lender measured available liquidity/);
  const atSmall = evaluateArbSizeAt(route(), 1_000_000n);
  assert.equal(atSmall.ok, true);
  if (atSmall.ok) assert.equal(atSmall.isArbitrage, atSmall.netUsd > 0);
});

test('dust profit counts: a tiny positive net is arbitrage, zero fixed costs', () => {
  const dust = evaluateArbSizeAt(route({ l2L1DataFeeUsd: 0, baseFeeUsd: 0, priorityFeeBidUsd: 0 }), 1_000_000n);
  assert.equal(dust.ok, true);
  if (!dust.ok) return;
  assert.ok(dust.netUsd > 0);
  assert.ok(dust.netUsd < 1e-10, `net ${dust.netUsd} should be dust`);
  assert.equal(dust.isArbitrage, true, 'any positive net counts, however small');
});

test('the optimiser reads the listed pool state and the reader refuses failed or unpriced reads', async () => {
  const methods = ARB_POOL_DEPTH_READS.map((r) => r.method).sort();
  assert.deepEqual(methods, ['decimals()', 'fee()', 'liquidity()', 'slot0()', 'token0()', 'token1()']);
  assert.deepEqual(
    ARB_POOL_DEPTH_READS_TICK_CROSSING.map((r) => r.method).sort(),
    ['slot0()', 'tickBitmap(int16)', 'tickSpacing()', 'ticks(int24)'],
  );
  const providerIds = ARB_LENDER_CAPACITY_READS.flatMap((r) => [...r.providerIds]).sort((a, b) => a - b);
  assert.deepEqual(providerIds, Array.from({ length: 18 }, (_, i) => i + 1));

  const calls: string[] = [];
  const client = {
    readContract: async (args: { address: string; functionName: string; abi?: unknown }): Promise<unknown> => {
      calls.push(`${args.functionName}:${args.address}`);
      switch (args.functionName) {
        case 'slot0':
          return [Q96, 0n, 0, 0, 0, 0, true];
        case 'liquidity':
          return 1_000_000n * E18;
        case 'fee':
          return 500;
        case 'token0':
          return TOKEN_A;
        case 'token1':
          return TOKEN_B;
        case 'decimals':
          return args.address === TOKEN_A ? 6 : 18n;
        default:
          throw new Error(`unexpected read ${args.functionName}`);
      }
    },
  };
  const read = await readArbPoolDepth({
    client: readClient(client.readContract),
    pool: POOL_1,
    blockNumber: 123n,
    tokenUsd: (address) => (address === TOKEN_A || address === TOKEN_B ? 1 : undefined),
  });
  assert.equal(read.ok, true);
  if (read.ok) {
    assert.equal(read.depth.address, POOL_1);
    assert.equal(read.depth.sqrtPriceX96, Q96);
    assert.equal(read.depth.liquidity, 1_000_000n * E18);
    assert.equal(read.depth.feePips, 500);
    assert.equal(read.depth.token0.decimals, 6);
    assert.equal(read.depth.token1.decimals, 18);
  }
  for (const method of ['slot0', 'liquidity', 'fee', 'token0', 'token1', 'decimals']) {
    assert.ok(calls.some((c) => c.startsWith(`${method}:`)), `reader must call ${method}()`);
  }

  const failing = await readArbPoolDepth({
    client: readClient(async () => { throw new Error('HTTP 503 from RPC'); }),
    pool: POOL_1,
    blockNumber: 123n,
    tokenUsd: () => 1,
  });
  assert.equal(failing.ok, false);
  if (!failing.ok) {
    assert.equal(failing.status, 'FAILED');
    assert.match(failing.reason, /HTTP 503 from RPC/);
  }

  const unpriced = await readArbPoolDepth({
    client: readClient(client.readContract),
    pool: POOL_1,
    blockNumber: 123n,
    tokenUsd: () => undefined,
  });
  assert.equal(unpriced.ok, false);
  if (!unpriced.ok) assert.match(unpriced.reason, /UNKNOWN USD price/);

  const zeroLiqClient = {
    readContract: async (args: { functionName: string }): Promise<unknown> => {
      if (args.functionName === 'slot0') return [Q96, 0n, 0, 0, 0, 0, true];
      if (args.functionName === 'liquidity') return 0n;
      if (args.functionName === 'fee') return 500;
      if (args.functionName === 'token0') return TOKEN_A;
      if (args.functionName === 'token1') return TOKEN_B;
      return 18;
    },
  };
  const zero = await readArbPoolDepth({
    client: readClient(zeroLiqClient.readContract),
    pool: POOL_1,
    blockNumber: 123n,
    tokenUsd: () => 1,
  });
  assert.equal(zero.ok, false);
  if (!zero.ok) assert.match(zero.reason, /zero active liquidity/);
});

test('readArbTickBound uses slot0, tickSpacing, tickBitmap and ticks and bounds a size inside the active range', async () => {
  const poolState = { sqrtPriceX96: Q96, liquidity: 1_000_000n * E18, feePips: 500 };
  const calls: string[] = [];
  const client = {
    readContract: async (args: { functionName: string; args?: readonly unknown[] }): Promise<unknown> => {
      calls.push(args.functionName);
      switch (args.functionName) {
        case 'slot0':
          return [Q96, 0, 0, 0, 0, 0, true];
        case 'tickSpacing':
          return 60;
        case 'tickBitmap': {
          const word = Number(args.args?.[0]);
          if (word === 0) return 2n; // bit 1 -> compressed tick 1 -> tick 60
          if (word === -1) return 1n << 255n; // bit 255 -> compressed tick -1 -> tick -60
          return 0n;
        }
        case 'ticks':
          return [1n, 0n, 0n, 0n, 0n, 0n, 0, true];
        default:
          throw new Error(`unexpected read ${args.functionName}`);
      }
    },
  };
  const base = {
    client: readClient(client.readContract),
    pool: POOL_1,
    blockNumber: 123n,
    sqrtPriceX96: Q96,
    liquidity: 1_000_000n * E18,
    feePips: 500,
  };
  const down = await readArbTickBound({ ...base, zeroForOne: true });
  assert.equal(down.ok, true);
  if (down.ok) {
    assert.equal(down.bound.tick, 0);
    assert.equal(down.bound.tickSpacing, 60);
    assert.equal(down.bound.nextTick, -60);
    assert.ok(down.bound.maxInputRaw > 0n);
    assert.equal(quoteV3(poolState, down.bound.maxInputRaw, true, down.bound.nextSqrtPriceX96).inRange, true, 'the bound stays inside the range');
    assert.equal(quoteV3(poolState, down.bound.maxInputRaw * 2n + 1_000n, true, down.bound.nextSqrtPriceX96).inRange, false, 'twice the bound crosses the tick');
  }
  const up = await readArbTickBound({ ...base, zeroForOne: false });
  assert.equal(up.ok, true);
  if (up.ok) {
    assert.equal(up.bound.nextTick, 60);
    assert.equal(quoteV3(poolState, up.bound.maxInputRaw, false, up.bound.nextSqrtPriceX96).inRange, true, 'the bound stays inside the range upward');
    assert.equal(quoteV3(poolState, up.bound.maxInputRaw * 2n + 1_000n, false, up.bound.nextSqrtPriceX96).inRange, false, 'twice the bound crosses the tick upward');
  }
  for (const method of ['slot0', 'tickSpacing', 'tickBitmap', 'ticks']) {
    assert.ok(calls.includes(method), `tick bound must call ${method}()`);
  }

  const failed = await readArbTickBound({ ...base, client: readClient(async () => { throw new Error('HTTP 503 from RPC'); }), zeroForOne: true });
  assert.equal(failed.ok, false);
  if (!failed.ok) assert.match(failed.reason, /HTTP 503 from RPC/);
  const uninitialized = await readArbTickBound({
    ...base,
    zeroForOne: false,
    client: readClient(async (args) => {
      if (args.functionName === 'slot0') return [Q96, 0, 0, 0, 0, 0, true];
      if (args.functionName === 'tickSpacing') return 60;
      if (args.functionName === 'tickBitmap') return 2n;
      return [0n, 0n, 0n, 0n, 0n, 0n, 0, false];
    }),
  });
  assert.equal(uninitialized.ok, false);
  if (!uninitialized.ok) assert.match(uninitialized.reason, /not initialized/);
  const noTick = await readArbTickBound({
    ...base,
    zeroForOne: false,
    client: readClient(async (args) => {
      if (args.functionName === 'slot0') return [Q96, 0, 0, 0, 0, 0, true];
      if (args.functionName === 'tickSpacing') return 60;
      return 0n;
    }),
  });
  assert.equal(noTick.ok, false);
  if (!noTick.ok) assert.match(noTick.reason, /no initialized tick found/);
});

test('readAaveAvailableLiquidity reads the aToken and its balance at the pinned block and refuses failure', async () => {
  const calls: string[] = [];
  const ok = await readAaveAvailableLiquidity({
    client: readClient(async (args) => {
      calls.push(`${args.functionName}:${args.address}`);
      if (args.functionName === 'getReserveData') {
        const reserve: unknown[] = new Array(15).fill(0n);
        reserve[8] = TOKEN_A;
        return reserve;
      }
      if (args.functionName === 'balanceOf') return 777n;
      throw new Error(`unexpected read ${args.functionName}`);
    }),
    pool: POOL_1,
    asset: TOKEN_B,
    blockNumber: 123n,
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.aToken, TOKEN_A);
    assert.equal(ok.availableRaw, 777n);
  }
  assert.ok(calls.some((call) => call.startsWith('getReserveData:')));
  assert.ok(calls.some((call) => call === `balanceOf:${TOKEN_A}`));
  const failed = await readAaveAvailableLiquidity({
    client: readClient(async () => { throw new Error('HTTP 503 from RPC'); }),
    pool: POOL_1,
    asset: TOKEN_B,
    blockNumber: 123n,
  });
  assert.equal(failed.ok, false);
  if (!failed.ok) assert.match(failed.reason, /HTTP 503 from RPC/);
});

test('arbitrage scan wires the optimiser at the pinned block and refuses a size that crosses an initialized tick', () => {
  const scan = readFileSync(join(ROOT, 'scripts/arbitrage-scan.ts'), 'utf8');
  for (const token of ['optimiseArbSize', 'readArbPoolDepth', 'readArbTickBound', 'readAaveAvailableLiquidity', 'blockNumber', 'REFUSED_TICK_CROSSING', 'optimalSize']) {
    assert.ok(scan.includes(token), `arbitrage scan drops ${token}`);
  }
  assert.match(scan, /readArbPoolDepth\(\{ client, pool: pair\.venueA\.pool, blockNumber/, 'pool depth reads must pin the block');
  assert.match(scan, /crossesLeg1 \|\| crossesLeg2/, 'a crossing size must be refused');
  const doc = readFileSync(join(ROOT, 'docs/ARBITRAGE.md'), 'utf8');
  assert.ok(!doc.includes('not yet used'), 'ARBITRAGE.md must not say the tick-crossing reads are unused');
  assert.ok(doc.includes('readArbTickBound'), 'ARBITRAGE.md must name the tick-crossing reader');
  assert.ok(doc.includes('optimiseArbSize') && doc.includes('arbitrage-scan'), 'ARBITRAGE.md must name the optimiser and scan');
});

test('the definition doc and machine file record the optimiser and its pool reads', () => {
  const doc = readFileSync(join(ROOT, 'docs/definitions/arbitrage.md'), 'utf8');
  const canon = JSON.parse(readFileSync(join(ROOT, 'data/canon/arbitrage.json'), 'utf8')) as {
    optimal_size: { status: string; implementation?: { file: string; function: string; test: string; pool_reads: string[] } };
  };
  assert.ok(canon.optimal_size.status.includes('src/arb-size.ts'), 'machine status must name the implementation file');
  assert.ok(canon.optimal_size.status.includes('optimiseArbSize'), 'machine status must name the function');
  assert.ok(!/no argmax optimiser is implemented yet/i.test(canon.optimal_size.status));
  const impl = canon.optimal_size.implementation;
  assert.ok(impl, 'machine optimal_size implementation block is missing');
  assert.equal(impl?.file, 'src/arb-size.ts');
  assert.equal(impl?.function, 'optimiseArbSize');
  assert.equal(impl?.test, 'tests/arb-size.test.ts');
  for (const read of ARB_POOL_DEPTH_READS) {
    assert.ok(doc.includes(read.method), `doc drops pool read ${read.method}`);
    assert.ok(impl?.pool_reads.includes(read.method), `machine pool_reads drops ${read.method}`);
  }
  assert.ok(doc.includes('src/arb-size.ts'), 'doc section 6 must name the optimiser');
  assert.ok(doc.includes('optimiseArbSize'), 'doc section 6 must name the function');
  assert.ok(doc.includes('tests/arb-size.test.ts'), 'doc section 6 must name the pinned test');
  for (const method of ARB_POOL_DEPTH_READS_TICK_CROSSING.map((r) => r.method)) {
    assert.ok(doc.includes(method), `doc drops tick-crossing read ${method}`);
  }
  const source = readFileSync(join(ROOT, 'src/arb-size.ts'), 'utf8');
  for (const term of ARB_SIZE_TERMS) assert.ok(source.includes(term), `src/arb-size.ts drops term ${term}`);
  assert.match(source, /argmax/i);
  assert.match(source, /no fixed cap/i);
});
