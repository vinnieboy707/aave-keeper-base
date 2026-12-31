// PURPOSE: Optimal arbitrage size: the argmax from section 6 of the arbitrage definition.
/**
 * Optimal arbitrage size: the argmax from section 6 of the arbitrage definition
 * (`docs/definitions/arbitrage.md`, machine data `data/canon/arbitrage.json`).
 *
 * Rule: choose the loan amount L > 0 to maximise net after the flash-lender fee
 * and price impact from measured pool depth, over the feasible range set by the
 * lender's measured liquidity and each leg's measured pool depth. No fixed cap
 * is the optimum. Policy and contract caps are safety limits, not the optimum:
 * when the argmax is at or above a cap the route is reported as capped, not as
 * optimal, and the search is never truncated at the cap.
 *
 * Net at one size, every term explicit:
 *
 *   net_usd(L) = gross_output_usd - input_usd - flash_lender_fee_usd
 *                - swap_fee_leg_1_usd - swap_fee_leg_2_usd - price_impact_usd
 *                - l2_l1_data_fee_usd - base_fee_usd - priority_fee_bid_usd
 *
 * The two legs are simulated with the pool's own measured state through
 * `quoteV3` (`src/v3-math.ts`): `slot0().sqrtPriceX96`, `liquidity()`,
 * `fee()`, `token0()`, `token1()` and each token's `decimals()`. The spot gap
 * is the zero-fee, zero-impact round trip; price impact is the difference
 * between that spot output after fees and the actual two-leg output from the
 * measured curve. The flash fee is ceil(L x bps / 10 000) in raw loan units,
 * the same ceiling rounding the Chronos engine used (recorded in
 * `docs/ARBITRAGE.md`).
 *
 * What is NOT in a pool read: the USD prices of the loan token and the
 * intermediate token (oracle or market, each with source and PT read time) and
 * the fixed per-transaction costs (L2/L1 data fee, base fee, priority fee bid).
 * The caller measures those and passes them in; an unpriced token or an
 * unmeasured cost is refused, never treated as zero.
 *
 * Pool depth used here is the input-side virtual reserve of the active tick
 * range: token0 reserve = liquidity / sqrtPrice, token1 reserve = liquidity x
 * sqrtPrice. That is the measured depth for the current range. A swap that
 * crosses an initialized tick needs the tick list as well (`tickSpacing()`,
 * `tickBitmap(int16)`, `ticks(int24)` at `slot0().tick`) to bound the loan to
 * the next initialized tick or model the liquidity change; those reads are
 * listed in `ARB_POOL_DEPTH_READS_TICK_CROSSING` and read by `readArbTickBound`;
 * a size that would cross the next initialized tick is refused, never used.
 */
import { parseAbi, type PublicClient } from 'viem';
import { quoteV3 } from './v3-math.js';

/** The eight cost terms of the arbitrage definition. */
export const ARB_DEFINITION_TERMS = [
  'gross_output_usd',
  'input_usd',
  'flash_lender_fee_usd',
  'swap_fee_leg_1_usd',
  'swap_fee_leg_2_usd',
  'l2_l1_data_fee_usd',
  'base_fee_usd',
  'priority_fee_bid_usd',
] as const;

/**
 * The terms the optimal-size search subtracts. `price_impact_usd` is the
 * section 6 term computed from measured pool state; in a live single-size
 * quote the impact sits inside `gross_output_usd`.
 */
export const ARB_SIZE_TERMS = [
  'gross_output_usd',
  'input_usd',
  'flash_lender_fee_usd',
  'swap_fee_leg_1_usd',
  'swap_fee_leg_2_usd',
  'price_impact_usd',
  'l2_l1_data_fee_usd',
  'base_fee_usd',
  'priority_fee_bid_usd',
] as const;

export type ArbSizeTermId = (typeof ARB_SIZE_TERMS)[number];

/** Sign of each term in net_usd. */
export const ARB_SIZE_TERM_SIGNS: Readonly<Record<ArbSizeTermId, 1 | -1>> = {
  gross_output_usd: 1,
  input_usd: -1,
  flash_lender_fee_usd: -1,
  swap_fee_leg_1_usd: -1,
  swap_fee_leg_2_usd: -1,
  price_impact_usd: -1,
  l2_l1_data_fee_usd: -1,
  base_fee_usd: -1,
  priority_fee_bid_usd: -1,
};

/** One measured pool depth record, from the pool's own state reads. */
export interface ArbPoolDepth {
  address: string;
  /** slot0().sqrtPriceX96: Q64.96 square-root of the raw token1/token0 price. */
  sqrtPriceX96: bigint;
  /** liquidity(): in-range active liquidity. */
  liquidity: bigint;
  /** fee(): LP fee in millionths (500 = 5 bps). */
  feePips: number;
  token0: { address: string; decimals: number; usd: number };
  token1: { address: string; decimals: number; usd: number };
}

/** One leg: swap tokenIn -> tokenOut through one measured pool. */
export interface ArbSizeLeg {
  pool: ArbPoolDepth;
  tokenIn: string;
  tokenOut: string;
}

/** Measured inputs to the argmax. Every pool and fee value is a live read. */
export interface ArbOptimalSizeInput {
  leg1: ArbSizeLeg;
  leg2: ArbSizeLeg;
  /** Flash-lender fee in bps (integer or fractional; e.g. 5 for Aave V3). */
  flashFeeBps: number;
  /** Lender's measured available liquidity for the loan asset, in raw units. */
  lenderAvailableRaw: bigint;
  /** Measured L2/L1 data fee in USD (measured zero is allowed). */
  l2L1DataFeeUsd: number;
  /** Measured base-fee gas cost in USD. */
  baseFeeUsd: number;
  /** Measured priority-fee bid in USD. */
  priorityFeeBidUsd: number;
  /** Safety caps in USD (policy/contract caps). Never used to truncate the search. */
  safetyCapsUsd?: readonly number[];
}

/** Feasibility bounds, all from measured lender capacity and measured pool depth. */
export interface ArbSizeBounds {
  lenderAvailableRaw: bigint;
  lenderAvailableUsd: number;
  leg1DepthRaw: bigint;
  leg1DepthUsd: number;
  leg2DepthRaw: bigint;
  leg2DepthUsd: number;
  minFeasibleRaw: bigint;
  feasibleMaxRaw: bigint;
  feasibleMaxUsd: number;
  binding: 'lender' | 'leg1-depth' | 'leg2-depth';
}

/** One successful argmax result. `loanRaw` is the size L_star. */
export interface ArbOptimalSizeOk {
  ok: true;
  status: 'OK';
  /** `capped` means L_star is at or above a safety cap; it is not reported optimal. */
  verdict: 'optimal' | 'capped';
  capUsd: number | null;
  loanRaw: bigint;
  loanUsd: number;
  netUsd: number;
  /** Strictly above zero after every cost; dust counts as profit. */
  isArbitrage: boolean;
  terms: Record<ArbSizeTermId, number>;
  leg1OutRaw: bigint;
  leg2OutRaw: bigint;
  flashFeeRaw: bigint;
  bounds: ArbSizeBounds;
  evaluations: number;
}

/** A refusal: zero liquidity, no feasible size, or a failed input. Never a zero net. */
export interface ArbOptimalSizeFailed {
  ok: false;
  status: 'FAILED';
  reason: string;
}

export type ArbOptimalSizeResult = ArbOptimalSizeOk | ArbOptimalSizeFailed;

const Q96 = 1n << 96n;
const FEE_DENOMINATOR = 1_000_000;
const BPS_SCALE = 1_000_000; // micro-bps so a fractional bps stays exact in integer math
const BPS_DENOMINATOR = 10_000n * BigInt(BPS_SCALE);

function lower(value: string): string {
  return value.trim().toLowerCase();
}

function assertPositiveNumber(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`arbitrage optimal size: ${name} must be a positive finite number, got ${String(value)}`);
  }
}

function assertNonNegativeNumber(value: number, name: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`arbitrage optimal size: ${name} must be a finite, non-negative number, got ${String(value)}`);
  }
}

function assertPool(pool: ArbPoolDepth, label: string): void {
  if (typeof pool.address !== 'string' || pool.address.length === 0) {
    throw new Error(`arbitrage optimal size: ${label} pool needs an address`);
  }
  if (typeof pool.sqrtPriceX96 !== 'bigint' || pool.sqrtPriceX96 <= 0n) {
    throw new Error(`arbitrage optimal size: ${label} sqrtPriceX96 must be a positive bigint, got ${String(pool.sqrtPriceX96)}`);
  }
  if (typeof pool.liquidity !== 'bigint' || pool.liquidity < 0n) {
    throw new Error(`arbitrage optimal size: ${label} liquidity must be a non-negative bigint, got ${String(pool.liquidity)}`);
  }
  if (!Number.isInteger(pool.feePips) || pool.feePips < 0 || pool.feePips >= FEE_DENOMINATOR) {
    throw new Error(`arbitrage optimal size: ${label} feePips must be an integer in [0, 1000000), got ${String(pool.feePips)}`);
  }
  for (const [side, token] of [['token0', pool.token0], ['token1', pool.token1]] as const) {
    if (typeof token.address !== 'string' || token.address.length === 0) {
      throw new Error(`arbitrage optimal size: ${label} ${side} needs an address`);
    }
    if (!Number.isInteger(token.decimals) || token.decimals < 0 || token.decimals > 255) {
      throw new Error(`arbitrage optimal size: ${label} ${side} decimals must be an integer in [0, 255], got ${String(token.decimals)}`);
    }
    assertPositiveNumber(token.usd, `${label} ${side} usd`);
  }
  if (lower(pool.token0.address) === lower(pool.token1.address)) {
    throw new Error(`arbitrage optimal size: ${label} token0 and token1 are the same address`);
  }
}

function poolToken(pool: ArbPoolDepth, address: string, label: string): ArbPoolDepth['token0'] {
  const wanted = lower(address);
  if (lower(pool.token0.address) === wanted) return pool.token0;
  if (lower(pool.token1.address) === wanted) return pool.token1;
  throw new Error(`arbitrage optimal size: ${label} token ${address} is not in pool ${pool.address}`);
}

interface RouteContext {
  loanRef: ArbPoolDepth['token0'];
  intermediateRef: ArbPoolDepth['token0'];
  zeroForOne1: boolean;
  zeroForOne2: boolean;
  spot1: number; // raw intermediate per raw loan
  spot2: number; // raw loan per raw intermediate
  feeFrac1: number;
  feeFrac2: number;
  loanUsdPerRaw: number;
}

function buildContext(input: ArbOptimalSizeInput): RouteContext {
  const { leg1, leg2 } = input;
  assertPool(leg1.pool, 'leg 1');
  assertPool(leg2.pool, 'leg 2');
  assertNonNegativeNumber(input.flashFeeBps, 'flashFeeBps');
  assertNonNegativeNumber(input.l2L1DataFeeUsd, 'l2L1DataFeeUsd');
  assertNonNegativeNumber(input.baseFeeUsd, 'baseFeeUsd');
  assertNonNegativeNumber(input.priorityFeeBidUsd, 'priorityFeeBidUsd');
  if (typeof input.lenderAvailableRaw !== 'bigint' || input.lenderAvailableRaw < 0n) {
    throw new Error(`arbitrage optimal size: lenderAvailableRaw must be a non-negative bigint, got ${String(input.lenderAvailableRaw)}`);
  }
  for (const cap of input.safetyCapsUsd ?? []) assertNonNegativeNumber(cap, 'safetyCapsUsd entry');

  if (lower(leg1.tokenIn) === lower(leg1.tokenOut)) {
    throw new Error('arbitrage optimal size: leg 1 tokenIn and tokenOut are the same token');
  }
  if (lower(leg2.tokenIn) === lower(leg2.tokenOut)) {
    throw new Error('arbitrage optimal size: leg 2 tokenIn and tokenOut are the same token');
  }
  const loanRef = poolToken(leg1.pool, leg1.tokenIn, 'leg 1');
  const intermediateRef = poolToken(leg1.pool, leg1.tokenOut, 'leg 1');
  const loanRef2 = poolToken(leg2.pool, leg2.tokenOut, 'leg 2');
  const intermediateRef2 = poolToken(leg2.pool, leg2.tokenIn, 'leg 2');
  if (lower(leg1.tokenOut) !== lower(leg2.tokenIn)) {
    throw new Error(
      `arbitrage optimal size: leg 2 tokenIn ${leg2.tokenIn} must equal leg 1 tokenOut ${leg1.tokenOut} (one-tx round trip, no bridge)`,
    );
  }
  if (lower(leg2.tokenOut) !== lower(leg1.tokenIn)) {
    throw new Error(
      `arbitrage optimal size: leg 2 tokenOut ${leg2.tokenOut} must repay the loan asset ${leg1.tokenIn}`,
    );
  }
  if (loanRef2.decimals !== loanRef.decimals || loanRef2.usd !== loanRef.usd) {
    throw new Error('arbitrage optimal size: the loan token has different decimals or USD price in the two pools');
  }
  if (intermediateRef2.decimals !== intermediateRef.decimals) {
    throw new Error('arbitrage optimal size: the intermediate token has different decimals in the two pools');
  }

  const sqrt1 = Number(leg1.pool.sqrtPriceX96) / 2 ** 96;
  const sqrt2 = Number(leg2.pool.sqrtPriceX96) / 2 ** 96;
  if (!Number.isFinite(sqrt1) || sqrt1 <= 0 || !Number.isFinite(sqrt2) || sqrt2 <= 0) {
    throw new Error('arbitrage optimal size: sqrtPriceX96 did not convert to a positive finite number');
  }
  const rawPrice1 = sqrt1 * sqrt1; // raw token1 per raw token0
  const rawPrice2 = sqrt2 * sqrt2;
  const zeroForOne1 = lower(leg1.tokenIn) === lower(leg1.pool.token0.address);
  const zeroForOne2 = lower(leg2.tokenIn) === lower(leg2.pool.token0.address);
  return {
    loanRef,
    intermediateRef,
    zeroForOne1,
    zeroForOne2,
    spot1: zeroForOne1 ? rawPrice1 : 1 / rawPrice1,
    spot2: zeroForOne2 ? rawPrice2 : 1 / rawPrice2,
    feeFrac1: leg1.pool.feePips / FEE_DENOMINATOR,
    feeFrac2: leg2.pool.feePips / FEE_DENOMINATOR,
    loanUsdPerRaw: loanRef.usd / 10 ** loanRef.decimals,
  };
}

/** Virtual reserve of the input side of a pool, in raw input-token units. */
export function poolInputDepthRaw(pool: ArbPoolDepth, tokenIn: string): bigint {
  const sqrt = Number(pool.sqrtPriceX96) / 2 ** 96;
  if (!Number.isFinite(sqrt) || sqrt <= 0) return 0n;
  const liquidity = Number(pool.liquidity);
  if (!Number.isFinite(liquidity) || liquidity <= 0) return 0n;
  const zeroForOne = lower(tokenIn) === lower(pool.token0.address);
  const virtual = zeroForOne ? liquidity / sqrt : liquidity * sqrt;
  if (!Number.isFinite(virtual) || virtual <= 0) return 0n;
  return BigInt(Math.floor(virtual));
}

/** The flash fee on `loanRaw` at `feeBps`, rounded up in raw loan units. */
export function flashFeeRaw(loanRaw: bigint, feeBps: number): bigint {
  if (typeof loanRaw !== 'bigint' || loanRaw < 0n) {
    throw new Error(`arbitrage optimal size: loanRaw must be a non-negative bigint, got ${String(loanRaw)}`);
  }
  assertNonNegativeNumber(feeBps, 'feeBps');
  if (loanRaw === 0n || feeBps === 0) return 0n;
  const microBps = BigInt(Math.round(feeBps * BPS_SCALE));
  return (loanRaw * microBps + BPS_DENOMINATOR - 1n) / BPS_DENOMINATOR;
}

interface InternalEvaluation {
  leg1OutRaw: bigint;
  leg2OutRaw: bigint;
  flashFeeRaw: bigint;
  terms: Record<ArbSizeTermId, number>;
  netUsd: number;
  loanUsd: number;
}

function evaluateAt(
  input: ArbOptimalSizeInput,
  ctx: RouteContext,
  loanRaw: bigint,
): InternalEvaluation | undefined {
  if (loanRaw <= 0n) return undefined;
  const leg1Quote = quoteV3(
    { sqrtPriceX96: input.leg1.pool.sqrtPriceX96, liquidity: input.leg1.pool.liquidity, feePips: input.leg1.pool.feePips },
    loanRaw,
    ctx.zeroForOne1,
  );
  if (!leg1Quote.inRange || leg1Quote.amountOut <= 0n) return undefined;
  const leg2Quote = quoteV3(
    { sqrtPriceX96: input.leg2.pool.sqrtPriceX96, liquidity: input.leg2.pool.liquidity, feePips: input.leg2.pool.feePips },
    leg1Quote.amountOut,
    ctx.zeroForOne2,
  );
  if (!leg2Quote.inRange || leg2Quote.amountOut <= 0n) return undefined;

  const loanRawNum = Number(loanRaw);
  const leg1OutRawNum = Number(leg1Quote.amountOut);
  const leg2OutRawNum = Number(leg2Quote.amountOut);
  const leg1SpotOutRaw = loanRawNum * ctx.spot1;
  const leg1SpotOutAfterFeeRaw = leg1SpotOutRaw * (1 - ctx.feeFrac1);
  const grossOutputUsd = leg1SpotOutRaw * ctx.spot2 * ctx.loanUsdPerRaw;
  const inputUsd = loanRawNum * ctx.loanUsdPerRaw;
  const swapFeeLeg1Usd = grossOutputUsd * ctx.feeFrac1;
  const swapFeeLeg2Usd = leg1OutRawNum * ctx.feeFrac2 * ctx.spot2 * ctx.loanUsdPerRaw;
  const leg1ImpactRaw = leg1SpotOutAfterFeeRaw - leg1OutRawNum; // in intermediate raw units
  const leg2IdealOutRaw = leg1OutRawNum * (1 - ctx.feeFrac2) * ctx.spot2;
  const leg2ImpactRaw = leg2IdealOutRaw - leg2OutRawNum; // in loan raw units
  const priceImpactUsd = (leg1ImpactRaw * ctx.spot2 + leg2ImpactRaw) * ctx.loanUsdPerRaw;
  const feeRaw = flashFeeRaw(loanRaw, input.flashFeeBps);
  const flashLenderFeeUsd = Number(feeRaw) * ctx.loanUsdPerRaw;

  const terms: Record<ArbSizeTermId, number> = {
    gross_output_usd: grossOutputUsd,
    input_usd: inputUsd,
    flash_lender_fee_usd: flashLenderFeeUsd,
    swap_fee_leg_1_usd: swapFeeLeg1Usd,
    swap_fee_leg_2_usd: swapFeeLeg2Usd,
    price_impact_usd: priceImpactUsd,
    l2_l1_data_fee_usd: input.l2L1DataFeeUsd,
    base_fee_usd: input.baseFeeUsd,
    priority_fee_bid_usd: input.priorityFeeBidUsd,
  };
  // The exact raw repayment difference for the search and the profit rule:
  // net = (leg2 out - loan - flash fee) in USD - fixed costs. The signed term
  // sum above is the same number within double rounding.
  const netRaw = leg2Quote.amountOut - loanRaw - feeRaw;
  const netUsd =
    Number(netRaw) * ctx.loanUsdPerRaw - input.l2L1DataFeeUsd - input.baseFeeUsd - input.priorityFeeBidUsd;
  return {
    leg1OutRaw: leg1Quote.amountOut,
    leg2OutRaw: leg2Quote.amountOut,
    flashFeeRaw: feeRaw,
    terms,
    netUsd,
    loanUsd: loanRawNum * ctx.loanUsdPerRaw,
  };
}

/** True when leg 1's output at `loanRaw` stays within leg 2's measured input depth. */
function leg2DepthAllows(input: ArbOptimalSizeInput, loanRaw: bigint, depth2Raw: bigint): boolean {
  const afterFee = (loanRaw * BigInt(FEE_DENOMINATOR - input.leg1.pool.feePips)) / BigInt(FEE_DENOMINATOR);
  if (afterFee === 0n) return true; // dust input rounds to zero out; it cannot exceed depth 2
  const quote = quoteV3(
    { sqrtPriceX96: input.leg1.pool.sqrtPriceX96, liquidity: input.leg1.pool.liquidity, feePips: input.leg1.pool.feePips },
    loanRaw,
    lower(input.leg1.tokenIn) === lower(input.leg1.pool.token0.address),
  );
  if (!quote.inRange) return false;
  return quote.amountOut <= depth2Raw;
}

function positiveTwoLegOut(input: ArbOptimalSizeInput, ctx: RouteContext, loanRaw: bigint): boolean {
  const leg1Quote = quoteV3(
    { sqrtPriceX96: input.leg1.pool.sqrtPriceX96, liquidity: input.leg1.pool.liquidity, feePips: input.leg1.pool.feePips },
    loanRaw,
    ctx.zeroForOne1,
  );
  if (!leg1Quote.inRange || leg1Quote.amountOut <= 0n) return false;
  const leg2Quote = quoteV3(
    { sqrtPriceX96: input.leg2.pool.sqrtPriceX96, liquidity: input.leg2.pool.liquidity, feePips: input.leg2.pool.feePips },
    leg1Quote.amountOut,
    ctx.zeroForOne2,
  );
  return leg2Quote.inRange && leg2Quote.amountOut > 0n;
}

/**
 * The section 6 argmax: choose L > 0 over the feasible range to maximise net
 * after the flash fee, both swap fees, price impact from measured pool depth
 * and the fixed costs. The range is bounded only by measurements: the lender's
 * available liquidity, leg 1's input-side depth and leg 2's input-side depth.
 * Safety caps never truncate the search; a size at or above a cap is reported
 * as `capped`, not `optimal`.
 */
export function optimiseArbSize(input: ArbOptimalSizeInput): ArbOptimalSizeResult {
  const ctx = buildContext(input);
  if (input.leg1.pool.liquidity === 0n) {
    return { ok: false, status: 'FAILED', reason: `zero active liquidity in leg 1 pool ${input.leg1.pool.address}; refused before sizing` };
  }
  if (input.leg2.pool.liquidity === 0n) {
    return { ok: false, status: 'FAILED', reason: `zero active liquidity in leg 2 pool ${input.leg2.pool.address}; refused before sizing` };
  }
  if (input.lenderAvailableRaw === 0n) {
    return { ok: false, status: 'FAILED', reason: 'lender measured available liquidity is 0 for the loan asset; no size is feasible' };
  }

  const depth1Raw = poolInputDepthRaw(input.leg1.pool, input.leg1.tokenIn);
  const depth2Raw = poolInputDepthRaw(input.leg2.pool, input.leg2.tokenIn);
  if (depth1Raw <= 0n) return { ok: false, status: 'FAILED', reason: 'leg 1 measured pool depth is 0; no size is feasible' };
  if (depth2Raw <= 0n) return { ok: false, status: 'FAILED', reason: 'leg 2 measured pool depth is 0; no size is feasible' };

  const lender = input.lenderAvailableRaw;
  const upper = lender <= depth1Raw ? lender : depth1Raw;
  const primaryBinding: 'lender' | 'leg1-depth' = lender <= depth1Raw ? 'lender' : 'leg1-depth';

  // Largest L whose leg 1 output stays within leg 2's measured input depth.
  let lo = 0n;
  let hi = upper + 1n;
  while (hi - lo > 1n) {
    const mid = lo + (hi - lo) / 2n;
    if (leg2DepthAllows(input, mid, depth2Raw)) lo = mid;
    else hi = mid;
  }
  const feasibleMaxRaw = lo;
  let binding: ArbSizeBounds['binding'] = primaryBinding;
  if (feasibleMaxRaw < upper) binding = 'leg2-depth';
  if (feasibleMaxRaw <= 0n) {
    return {
      ok: false,
      status: 'FAILED',
      reason: `no feasible loan size: leg 2 depth ${depth2Raw} intermediate raw units at ${input.leg2.pool.address} cannot receive any leg 1 output`,
    };
  }

  // Smallest L with a positive output on both legs, so every search point is finite.
  if (!positiveTwoLegOut(input, ctx, feasibleMaxRaw)) {
    return {
      ok: false,
      status: 'FAILED',
      reason: `no feasible loan size with a positive two-leg output within depth ${feasibleMaxRaw} raw loan units`,
    };
  }
  let lowBad = 0n;
  let highGood = feasibleMaxRaw;
  while (highGood - lowBad > 1n) {
    const mid = lowBad + (highGood - lowBad) / 2n;
    if (mid > 0n && positiveTwoLegOut(input, ctx, mid)) highGood = mid;
    else lowBad = mid;
  }
  const minFeasibleRaw = highGood;

  let evaluations = 0;
  const netCache = new Map<bigint, InternalEvaluation | undefined>();
  const evaluate = (size: bigint): InternalEvaluation | undefined => {
    if (netCache.has(size)) return netCache.get(size);
    evaluations += 1;
    const result = evaluateAt(input, ctx, size);
    netCache.set(size, result);
    return result;
  };

  // Net is concave in L on constant-product / in-range V3 state (output is
  // concave, costs are linear), so ternary search finds the unique peak.
  let left = minFeasibleRaw;
  let right = feasibleMaxRaw;
  while (right - left > 4n && evaluations < 400) {
    const third = (right - left) / 3n;
    const m1 = left + third;
    const m2 = right - third;
    const e1 = evaluate(m1);
    const e2 = evaluate(m2);
    const n1 = e1 === undefined ? Number.NEGATIVE_INFINITY : e1.netUsd;
    const n2 = e2 === undefined ? Number.NEGATIVE_INFINITY : e2.netUsd;
    if (n1 < n2) left = m1 + 1n;
    else right = m2 - 1n;
  }

  const candidates = new Set<bigint>([minFeasibleRaw, feasibleMaxRaw, left, right, (left + right) / 2n]);
  for (const base of [left, right, (left + right) / 2n]) {
    for (let delta = -3n; delta <= 3n; delta += 1n) {
      const size = base + delta;
      if (size >= minFeasibleRaw && size <= feasibleMaxRaw) candidates.add(size);
    }
  }

  let bestSize: bigint | undefined;
  let bestEval: InternalEvaluation | undefined;
  for (const size of [...candidates].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    const result = evaluate(size);
    if (result === undefined) continue;
    if (bestEval === undefined || result.netUsd > bestEval.netUsd) {
      bestSize = size;
      bestEval = result;
    }
  }
  if (bestSize === undefined || bestEval === undefined) {
    return { ok: false, status: 'FAILED', reason: 'no feasible loan size produced a two-leg output' };
  }

  const caps = (input.safetyCapsUsd ?? []).filter((cap) => Number.isFinite(cap));
  const capUsd = caps.length === 0 ? null : Math.min(...caps);
  const verdict: ArbOptimalSizeOk['verdict'] = capUsd !== null && bestEval.loanUsd >= capUsd ? 'capped' : 'optimal';

  return {
    ok: true,
    status: 'OK',
    verdict,
    capUsd,
    loanRaw: bestSize,
    loanUsd: bestEval.loanUsd,
    netUsd: bestEval.netUsd,
    isArbitrage: bestEval.netUsd > 0,
    terms: bestEval.terms,
    leg1OutRaw: bestEval.leg1OutRaw,
    leg2OutRaw: bestEval.leg2OutRaw,
    flashFeeRaw: bestEval.flashFeeRaw,
    bounds: {
      lenderAvailableRaw: lender,
      lenderAvailableUsd: Number(lender) * ctx.loanUsdPerRaw,
      leg1DepthRaw: depth1Raw,
      leg1DepthUsd: Number(depth1Raw) * ctx.loanUsdPerRaw,
      leg2DepthRaw: depth2Raw,
      leg2DepthUsd: Number(depth2Raw) * (ctx.intermediateRef.usd / 10 ** ctx.intermediateRef.decimals),
      minFeasibleRaw,
      feasibleMaxRaw,
      feasibleMaxUsd: Number(feasibleMaxRaw) * ctx.loanUsdPerRaw,
      binding,
    },
    evaluations,
  };
}

/** One pool read the optimiser needs, with what it supplies. */
export interface ArbPoolReadSpec {
  method: string;
  returns: string;
  on: string;
  usedFor: string;
}

/**
 * Pool reads needed for the argmax at one pinned block. USD token prices are
 * not pool reads: they come from the oracle or a market price with a source
 * and PT read time.
 */
export const ARB_POOL_DEPTH_READS: readonly ArbPoolReadSpec[] = [
  {
    method: 'slot0()',
    returns: 'sqrtPriceX96 (and tick)',
    on: 'each leg pool',
    usedFor: 'spot price of the pair and the virtual reserve of each side; tick is the start of any tick-crossing check',
  },
  {
    method: 'liquidity()',
    returns: 'uint128 in-range liquidity',
    on: 'each leg pool',
    usedFor: 'measured pool depth (virtual reserves) and the price-impact curve; zero is refused',
  },
  {
    method: 'fee()',
    returns: 'uint24 fee in millionths',
    on: 'each leg pool',
    usedFor: 'swap fee on each leg',
  },
  {
    method: 'token0()',
    returns: 'address',
    on: 'each leg pool',
    usedFor: 'token order to set zeroForOne for each leg',
  },
  {
    method: 'token1()',
    returns: 'address',
    on: 'each leg pool',
    usedFor: 'token order to set zeroForOne for each leg',
  },
  {
    method: 'decimals()',
    returns: 'uint8',
    on: 'token0 and token1 of each leg pool (ERC20)',
    usedFor: 'raw-unit to USD conversion and raw-unit depth comparison',
  },
] as const;

/**
 * Extra reads needed only when the swap would cross an initialized tick:
 * within the active range the virtual reserve is the exact depth; across ticks
 * the liquidity changes and the bound must use the next initialized tick.
 */
export const ARB_POOL_DEPTH_READS_TICK_CROSSING: readonly ArbPoolReadSpec[] = [
  {
    method: 'slot0()',
    returns: 'tick',
    on: 'each leg pool',
    usedFor: 'current tick, start of the next-initialized-tick search',
  },
  {
    method: 'tickSpacing()',
    returns: 'int24',
    on: 'each leg pool (or the factory fee-tier mapping)',
    usedFor: 'bitmap word and tick spacing for the next initialized tick',
  },
  {
    method: 'tickBitmap(int16)',
    returns: 'uint256',
    on: 'each leg pool',
    usedFor: 'find the next initialized tick in each direction',
  },
  {
    method: 'ticks(int24)',
    returns: 'liquidityGross, liquidityNet, ...',
    on: 'each leg pool',
    usedFor: 'exact liquidity after crossing; bound L to the next tick or model the change',
  },
] as const;

/** Which measured read bounds the loan for each repo flash-lender provider id. */
export interface ArbLenderCapacityReadSpec {
  providerIds: readonly number[];
  lender: string;
  read: string;
  unavailable?: boolean;
}

/**
 * Lender capacity reads for the 18 wired provider ids. The value returned is
 * the lender's measured available liquidity for the loan asset, in raw units,
 * passed as `lenderAvailableRaw`. A failed read or an unavailable lender is
 * refused, never zero.
 */
export const ARB_LENDER_CAPACITY_READS: readonly ArbLenderCapacityReadSpec[] = [
  {
    providerIds: [1, 12],
    lender: 'Aave V3 Pool (single and batch flash loan)',
    read: 'Pool.getReserveData(asset).aTokenAddress, then IERC20(asset).balanceOf(aToken)',
  },
  {
    providerIds: [7],
    lender: 'Spark Pool',
    read: 'Pool.getReserveData(asset).aTokenAddress (or Spark reserve data), then IERC20(asset).balanceOf(aToken)',
  },
  {
    providerIds: [11],
    lender: 'Maker DssFlash (ERC-3156)',
    read: 'ERC-3156 maxFlashLoan(asset) on DssFlash',
  },
  {
    providerIds: [2, 6, 13, 17, 18],
    lender: 'Balancer V2 Vault, Euler EVault, Balancer V3 Vault, DODO pool, Fluid',
    read: 'IERC20(asset).balanceOf(lenderAddress); the vault or pool pays from its token balance in the callback',
  },
  {
    providerIds: [3],
    lender: 'Morpho Blue',
    read: 'IERC20(asset).balanceOf(Morpho Blue address)',
  },
  {
    providerIds: [4, 16],
    lender: 'Uniswap V3 pool flash, PancakeSwap V3 pool flash',
    read: 'IERC20(asset).balanceOf(pool) and pool.liquidity() (pool depth on both sides)',
  },
  {
    providerIds: [8, 15],
    lender: 'Uniswap V2 pair flash swap, PancakeSwap V2 pair flash swap',
    read: 'IERC20(asset).balanceOf(pair) and pair.getReserves() for the borrowed side',
  },
  {
    providerIds: [14],
    lender: 'Uniswap V4 PoolManager',
    read: 'IERC20(asset).balanceOf(PoolManager); V4 flash accounting settles by transfer inside unlock',
  },
  {
    providerIds: [5, 9, 10],
    lender: 'Compound V3 Comet, Equalizer, dYdX Solo Margin',
    read: 'NONE: no flash lender available today (comet has no flashLoan; Equalizer has no deployment; Solo markets are closing)',
    unavailable: true,
  },
] as const;

export const ARB_POOL_DEPTH_ABI = parseAbi([
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
  'function liquidity() view returns (uint128)',
  'function fee() view returns (uint24)',
  'function token0() view returns (address)',
  'function token1() view returns (address)',
]);

export const ARB_ERC20_DECIMALS_ABI = parseAbi(['function decimals() view returns (uint8)']);

export const ARB_POOL_TICK_ABI = parseAbi([
  'function tickSpacing() view returns (int24)',
  'function tickBitmap(int16) view returns (uint256)',
  'function ticks(int24) view returns (uint128 liquidityGross, int128 liquidityNet, uint256 feeGrowthOutside0X128, uint256 feeGrowthOutside1X128, int56 tickCumulativeOutside, uint160 secondsPerLiquidityOutsideX128, uint32 secondsOutside, bool initialized)',
]);

export const ARB_AAVE_RESERVE_ABI = parseAbi([
  'function getReserveData(address asset) view returns (uint256, uint128, uint128, uint128, uint128, uint128, uint40, uint16, address, address, address, address, uint128, uint128, uint128)',
]);

export const ARB_ERC20_BALANCE_ABI = parseAbi(['function balanceOf(address owner) view returns (uint256)']);

export interface ArbTickBound {
  tick: number;
  tickSpacing: number;
  nextTick: number;
  nextSqrtPriceX96: bigint;
  zeroForOne: boolean;
  /** Largest input in raw tokenIn units that stays inside the active tick range. */
  maxInputRaw: bigint;
}

export interface ArbTickBoundReadEnv {
  client: Pick<PublicClient, 'readContract'>;
  pool: `0x${string}`;
  blockNumber: bigint;
  sqrtPriceX96: bigint;
  liquidity: bigint;
  feePips: number;
  zeroForOne: boolean;
}

export type ArbTickBoundReadResult =
  | { ok: true; bound: ArbTickBound }
  | { ok: false; status: 'FAILED'; reason: string };

function trailingZeroBits(value: bigint): number {
  let bits = 0;
  let v = value;
  while (v > 0n && (v & 1n) === 0n) {
    v >>= 1n;
    bits += 1;
  }
  return bits;
}

/** Approximate Q64.96 sqrt price at a tick; used only to locate the next-tick bound. */
function sqrtPriceX96AtTick(tick: number): bigint | undefined {
  const price = Math.sqrt(1.0001 ** tick) * 2 ** 96;
  if (!Number.isFinite(price) || price <= 0) return undefined;
  return BigInt(Math.floor(price));
}

/**
 * Reads the next initialized tick in the swap direction and bounds the input so
 * the swap cannot cross it. Uses the four listed tick-crossing reads:
 * slot0() for the current tick, tickSpacing(), tickBitmap(int16) to find the
 * next set bit, and ticks(int24) to confirm it is initialized. A failed read or
 * a missing initialized tick is FAILED, never an unbounded size.
 */
export async function readArbTickBound(env: ArbTickBoundReadEnv): Promise<ArbTickBoundReadResult> {
  try {
    const [slot0, spacingRaw] = await Promise.all([
      env.client.readContract({ address: env.pool, abi: ARB_POOL_DEPTH_ABI, functionName: 'slot0', blockNumber: env.blockNumber }),
      env.client.readContract({ address: env.pool, abi: ARB_POOL_TICK_ABI, functionName: 'tickSpacing', blockNumber: env.blockNumber }),
    ]);
    if (!Array.isArray(slot0) || typeof slot0[1] !== 'number' && typeof slot0[1] !== 'bigint') {
      return { ok: false, status: 'FAILED', reason: `slot0() at ${env.pool} block ${env.blockNumber} returned no tick` };
    }
    const tick = Number(slot0[1]);
    const tickSpacing = typeof spacingRaw === 'bigint' ? Number(spacingRaw) : spacingRaw;
    if (!Number.isInteger(tick)) {
      return { ok: false, status: 'FAILED', reason: `slot0() at ${env.pool} block ${env.blockNumber} returned tick ${String(slot0[1])}` };
    }
    if (typeof tickSpacing !== 'number' || !Number.isInteger(tickSpacing) || tickSpacing <= 0 || tickSpacing > 16_384) {
      return { ok: false, status: 'FAILED', reason: `tickSpacing() at ${env.pool} block ${env.blockNumber} returned ${String(spacingRaw)}` };
    }
    const compressed = Math.floor(tick / tickSpacing);
    let wordPos = compressed >> 8;
    const bitPos = compressed - wordPos * 256;
    let nextCompressed: number | undefined;
    const maxWords = 64;
    for (let step = 0; step < maxWords && nextCompressed === undefined; step += 1) {
      if (wordPos < -32_768 || wordPos > 32_767) break;
      const wordRaw = await env.client.readContract({ address: env.pool, abi: ARB_POOL_TICK_ABI, functionName: 'tickBitmap', args: [wordPos], blockNumber: env.blockNumber });
      if (typeof wordRaw !== 'bigint' || wordRaw < 0n || wordRaw >= 1n << 256n) {
        return { ok: false, status: 'FAILED', reason: `tickBitmap(${wordPos}) at ${env.pool} block ${env.blockNumber} returned ${String(wordRaw)}` };
      }
      let bits = wordRaw;
      if (step === 0) {
        if (env.zeroForOne) {
          bits &= (1n << BigInt(bitPos)) - 1n;
        } else {
          const below = (1n << BigInt(bitPos + 1)) - 1n;
          bits &= ((1n << 256n) - 1n) ^ below;
        }
      }
      if (bits !== 0n) {
        if (env.zeroForOne) {
          const msb = bits.toString(2).length - 1;
          nextCompressed = wordPos * 256 + msb;
        } else {
          nextCompressed = wordPos * 256 + trailingZeroBits(bits);
        }
      } else {
        wordPos += env.zeroForOne ? -1 : 1;
      }
    }
    if (nextCompressed === undefined) {
      return { ok: false, status: 'FAILED', reason: `no initialized tick found within ${maxWords} bitmap words of tick ${tick} in pool ${env.pool} block ${env.blockNumber}` };
    }
    const nextTick = nextCompressed * tickSpacing;
    const tickInfo = await env.client.readContract({ address: env.pool, abi: ARB_POOL_TICK_ABI, functionName: 'ticks', args: [nextTick], blockNumber: env.blockNumber });
    const initialized = Array.isArray(tickInfo)
      ? tickInfo[7] === true
      : typeof tickInfo === 'object' && tickInfo !== null && (tickInfo as { initialized?: unknown }).initialized === true;
    if (!initialized) {
      return { ok: false, status: 'FAILED', reason: `ticks(${nextTick}) at ${env.pool} block ${env.blockNumber} is not initialized` };
    }
    const nextSqrtPriceX96 = sqrtPriceX96AtTick(nextTick);
    if (nextSqrtPriceX96 === undefined || nextSqrtPriceX96 <= 0n) {
      return { ok: false, status: 'FAILED', reason: `sqrt price at tick ${nextTick} is out of range` };
    }
    const sqrtP = env.sqrtPriceX96;
    if (sqrtP <= 0n || env.liquidity <= 0n) {
      return { ok: false, status: 'FAILED', reason: 'tick-crossing bound needs positive sqrtPriceX96 and liquidity' };
    }
    const feeKeep = 1_000_000n - BigInt(env.feePips);
    if (feeKeep <= 0n) {
      return { ok: false, status: 'FAILED', reason: `fee ${env.feePips} leaves no input after the fee` };
    }
    let afterFee: bigint;
    if (env.zeroForOne) {
      if (sqrtP <= nextSqrtPriceX96) {
        return { ok: false, status: 'FAILED', reason: `next tick ${nextTick} is not below the current price for a zeroForOne swap` };
      }
      afterFee = (env.liquidity * Q96 * (sqrtP - nextSqrtPriceX96)) / (nextSqrtPriceX96 * sqrtP);
    } else {
      if (nextSqrtPriceX96 <= sqrtP) {
        return { ok: false, status: 'FAILED', reason: `next tick ${nextTick} is not above the current price for a oneForZero swap` };
      }
      afterFee = (env.liquidity * (nextSqrtPriceX96 - sqrtP)) / Q96;
    }
    const maxInputRaw = (afterFee * 1_000_000n) / feeKeep;
    if (maxInputRaw <= 0n) {
      return { ok: false, status: 'FAILED', reason: `zero input fits before tick ${nextTick} in pool ${env.pool} block ${env.blockNumber}` };
    }
    return {
      ok: true,
      bound: { tick, tickSpacing, nextTick, nextSqrtPriceX96, zeroForOne: env.zeroForOne, maxInputRaw },
    };
  } catch (err) {
    return { ok: false, status: 'FAILED', reason: `tick-crossing read FAILED at ${env.pool} block ${env.blockNumber}: ${readError(err)}` };
  }
}

export interface ArbAaveLiquidityReadEnv {
  client: Pick<PublicClient, 'readContract'>;
  pool: `0x${string}`;
  asset: `0x${string}`;
  blockNumber: bigint;
}

export type ArbAaveLiquidityReadResult =
  | { ok: true; aToken: `0x${string}`; availableRaw: bigint }
  | { ok: false; status: 'FAILED'; reason: string };

/**
 * Reads the Aave V3 lender capacity the definition lists: getReserveData(asset)
 * for the aTokenAddress, then balanceOf(aToken) for the loan asset at the pinned
 * block. A failed read or a missing aToken is FAILED, never zero.
 */
export async function readAaveAvailableLiquidity(env: ArbAaveLiquidityReadEnv): Promise<ArbAaveLiquidityReadResult> {
  try {
    const reserve = (await env.client.readContract({
      address: env.pool,
      abi: ARB_AAVE_RESERVE_ABI,
      functionName: 'getReserveData',
      args: [env.asset],
      blockNumber: env.blockNumber,
    })) as unknown;
    const rawAToken = Array.isArray(reserve) ? reserve[8] : typeof reserve === 'object' && reserve !== null ? (reserve as { aTokenAddress?: unknown }).aTokenAddress : undefined;
    if (typeof rawAToken !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(rawAToken)) {
      return { ok: false, status: 'FAILED', reason: `getReserveData(${env.asset}) at ${env.pool} block ${env.blockNumber} returned no aTokenAddress` };
    }
    const aToken = rawAToken as `0x${string}`;
    const balance = await env.client.readContract({
      address: aToken,
      abi: ARB_ERC20_BALANCE_ABI,
      functionName: 'balanceOf',
      args: [env.pool],
      blockNumber: env.blockNumber,
    });
    if (typeof balance !== 'bigint' || balance < 0n) {
      return { ok: false, status: 'FAILED', reason: `balanceOf(${env.pool}) at aToken ${aToken} block ${env.blockNumber} returned ${String(balance)}` };
    }
    return { ok: true, aToken, availableRaw: balance };
  } catch (err) {
    return { ok: false, status: 'FAILED', reason: `Aave available liquidity read FAILED at ${env.pool} block ${env.blockNumber}: ${readError(err)}` };
  }
}

export interface ArbPoolDepthReadEnv {
  client: Pick<PublicClient, 'readContract'>;
  pool: `0x${string}`;
  blockNumber: bigint;
  /** USD price of a token address; undefined means UNKNOWN and the read is refused. */
  tokenUsd: (address: string) => number | undefined;
}

export type ArbPoolDepthReadResult =
  | { ok: true; depth: ArbPoolDepth }
  | { ok: false; status: 'FAILED'; reason: string };

function readError(err: unknown): string {
  return err instanceof Error ? (err.message.split('\n')[0] ?? err.name) : String(err);
}

/**
 * Reads the pool depth for the optimiser at one pinned block: slot0(),
 * liquidity(), fee(), token0(), token1() and decimals() for both tokens. Any
 * failed read, zero liquidity, zero price or missing USD price is FAILED, never
 * zero and never permission.
 */
export async function readArbPoolDepth(env: ArbPoolDepthReadEnv): Promise<ArbPoolDepthReadResult> {
  try {
    const [slot0, liquidityRaw, feeRaw, token0Raw, token1Raw] = await Promise.all([
      env.client.readContract({ address: env.pool, abi: ARB_POOL_DEPTH_ABI, functionName: 'slot0', blockNumber: env.blockNumber }),
      env.client.readContract({ address: env.pool, abi: ARB_POOL_DEPTH_ABI, functionName: 'liquidity', blockNumber: env.blockNumber }),
      env.client.readContract({ address: env.pool, abi: ARB_POOL_DEPTH_ABI, functionName: 'fee', blockNumber: env.blockNumber }),
      env.client.readContract({ address: env.pool, abi: ARB_POOL_DEPTH_ABI, functionName: 'token0', blockNumber: env.blockNumber }),
      env.client.readContract({ address: env.pool, abi: ARB_POOL_DEPTH_ABI, functionName: 'token1', blockNumber: env.blockNumber }),
    ]);
    if (!Array.isArray(slot0) || typeof slot0[0] !== 'bigint' || slot0[0] <= 0n) {
      return { ok: false, status: 'FAILED', reason: `slot0() at ${env.pool} block ${env.blockNumber} returned no positive sqrtPriceX96` };
    }
    if (typeof liquidityRaw !== 'bigint' || liquidityRaw < 0n) {
      return { ok: false, status: 'FAILED', reason: `liquidity() at ${env.pool} block ${env.blockNumber} returned ${String(liquidityRaw)}, not a non-negative integer` };
    }
    if (liquidityRaw === 0n) {
      return { ok: false, status: 'FAILED', reason: `zero active liquidity in pool ${env.pool} at block ${env.blockNumber}; refused before sizing` };
    }
    if ((typeof feeRaw !== 'number' && typeof feeRaw !== 'bigint') || Number(feeRaw) < 0 || Number(feeRaw) >= FEE_DENOMINATOR) {
      return { ok: false, status: 'FAILED', reason: `fee() at ${env.pool} block ${env.blockNumber} returned ${String(feeRaw)}, not a valid fee in millionths` };
    }
    if (typeof token0Raw !== 'string' || typeof token1Raw !== 'string' || lower(token0Raw) === lower(token1Raw)) {
      return { ok: false, status: 'FAILED', reason: `token0()/token1() at ${env.pool} block ${env.blockNumber} returned an invalid token pair` };
    }
    const [dec0, dec1] = await Promise.all([
      env.client.readContract({ address: token0Raw as `0x${string}`, abi: ARB_ERC20_DECIMALS_ABI, functionName: 'decimals', blockNumber: env.blockNumber }),
      env.client.readContract({ address: token1Raw as `0x${string}`, abi: ARB_ERC20_DECIMALS_ABI, functionName: 'decimals', blockNumber: env.blockNumber }),
    ]);
    const decimals0 = typeof dec0 === 'bigint' ? Number(dec0) : typeof dec0 === 'number' ? dec0 : Number.NaN;
    const decimals1 = typeof dec1 === 'bigint' ? Number(dec1) : typeof dec1 === 'number' ? dec1 : Number.NaN;
    if (!Number.isInteger(decimals0) || decimals0 < 0 || decimals0 > 255 || !Number.isInteger(decimals1) || decimals1 < 0 || decimals1 > 255) {
      return { ok: false, status: 'FAILED', reason: `decimals() for pool ${env.pool} tokens returned ${String(dec0)} and ${String(dec1)}` };
    }
    const usd0 = env.tokenUsd(token0Raw);
    const usd1 = env.tokenUsd(token1Raw);
    if (usd0 === undefined || !Number.isFinite(usd0) || usd0 <= 0) {
      return { ok: false, status: 'FAILED', reason: `UNKNOWN USD price for token0 ${token0Raw} of pool ${env.pool}; an unpriced leg is refused` };
    }
    if (usd1 === undefined || !Number.isFinite(usd1) || usd1 <= 0) {
      return { ok: false, status: 'FAILED', reason: `UNKNOWN USD price for token1 ${token1Raw} of pool ${env.pool}; an unpriced leg is refused` };
    }
    return {
      ok: true,
      depth: {
        address: env.pool,
        sqrtPriceX96: slot0[0],
        liquidity: liquidityRaw,
        feePips: Number(feeRaw),
        token0: { address: token0Raw, decimals: decimals0, usd: usd0 },
        token1: { address: token1Raw, decimals: decimals1, usd: usd1 },
      },
    };
  } catch (err) {
    return { ok: false, status: 'FAILED', reason: `pool depth read FAILED at ${env.pool} block ${env.blockNumber}: ${readError(err)}` };
  }
}

/** Square-root price for a raw token1/token0 price, rounded to Q64.96 (test and fixture helper). */
export function sqrtPriceX96ForRawPrice(rawPrice: number): bigint {
  assertPositiveNumber(rawPrice, 'rawPrice');
  const scaled = Math.round(Math.sqrt(rawPrice) * 2 ** 48);
  if (!Number.isFinite(scaled) || scaled <= 0) throw new Error(`arbitrage optimal size: rawPrice ${rawPrice} is out of range`);
  return BigInt(scaled) * (1n << 48n);
}

/** One evaluation at a caller-supplied size; exported so a scan can check a chosen L. */
export function evaluateArbSizeAt(input: ArbOptimalSizeInput, loanRaw: bigint): ArbOptimalSizeOk | ArbOptimalSizeFailed {
  const ctx = buildContext(input);
  if (input.leg1.pool.liquidity === 0n || input.leg2.pool.liquidity === 0n) {
    return { ok: false, status: 'FAILED', reason: 'zero active liquidity in a leg pool; refused before evaluation' };
  }
  if (loanRaw <= 0n) return { ok: false, status: 'FAILED', reason: 'loan size must be a positive integer in raw loan units' };
  const result = evaluateAt(input, ctx, loanRaw);
  if (result === undefined) {
    return { ok: false, status: 'FAILED', reason: `no two-leg output at loan size ${loanRaw} raw units (quote out of range or zero output)` };
  }
  const depth1Raw = poolInputDepthRaw(input.leg1.pool, input.leg1.tokenIn);
  const depth2Raw = poolInputDepthRaw(input.leg2.pool, input.leg2.tokenIn);
  if (loanRaw > input.lenderAvailableRaw) {
    return { ok: false, status: 'FAILED', reason: `loan size ${loanRaw} exceeds lender measured available liquidity ${input.lenderAvailableRaw}` };
  }
  if (loanRaw > depth1Raw) {
    return { ok: false, status: 'FAILED', reason: `loan size ${loanRaw} exceeds leg 1 measured depth ${depth1Raw}` };
  }
  if (result.leg1OutRaw > depth2Raw) {
    return { ok: false, status: 'FAILED', reason: `leg 1 output ${result.leg1OutRaw} exceeds leg 2 measured depth ${depth2Raw}` };
  }
  const upper = input.lenderAvailableRaw <= depth1Raw ? input.lenderAvailableRaw : depth1Raw;
  const caps = (input.safetyCapsUsd ?? []).filter((cap) => Number.isFinite(cap));
  const capUsd = caps.length === 0 ? null : Math.min(...caps);
  return {
    ok: true,
    status: 'OK',
    verdict: capUsd !== null && result.loanUsd >= capUsd ? 'capped' : 'optimal',
    capUsd,
    loanRaw,
    loanUsd: result.loanUsd,
    netUsd: result.netUsd,
    isArbitrage: result.netUsd > 0,
    terms: result.terms,
    leg1OutRaw: result.leg1OutRaw,
    leg2OutRaw: result.leg2OutRaw,
    flashFeeRaw: result.flashFeeRaw,
    bounds: {
      lenderAvailableRaw: input.lenderAvailableRaw,
      lenderAvailableUsd: Number(input.lenderAvailableRaw) * ctx.loanUsdPerRaw,
      leg1DepthRaw: depth1Raw,
      leg1DepthUsd: Number(depth1Raw) * ctx.loanUsdPerRaw,
      leg2DepthRaw: depth2Raw,
      leg2DepthUsd: Number(depth2Raw) * (ctx.intermediateRef.usd / 10 ** ctx.intermediateRef.decimals),
      minFeasibleRaw: 1n,
      feasibleMaxRaw: upper,
      feasibleMaxUsd: Number(upper) * ctx.loanUsdPerRaw,
      binding: input.lenderAvailableRaw <= depth1Raw ? 'lender' : 'leg1-depth',
    },
    evaluations: 1,
  };
}
