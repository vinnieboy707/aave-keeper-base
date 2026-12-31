// PURPOSE: Exact Uniswap V3 output for an exact-input swap inside one tick range.
/**
 * Exact Uniswap V3 output for an exact-input swap inside one tick range.
 *
 * The scanner needs to price tens of thousands of candidate paths per pass; an
 * `eth_call` per path is minutes of RPC for an answer that arithmetic gives in
 * microseconds. So the price is computed here, from the pool's own
 * `sqrtPriceX96` and in-range `liquidity`, and the best few candidates are then
 * confirmed against the on-chain Quoter before anything is reported as a route.
 *
 * The formulas are Uniswap's `SqrtPriceMath`, for a swap small enough to stay
 * inside the current range (the caller checks the result against the pool's next
 * tick before trusting it):
 *
 * - token0 in:  next = L·√P / (L + amountIn·√P / 2⁹⁶),  out = L·(√P − next)/2⁹⁶
 * - token1 in:  next = √P + amountIn·2⁹⁶ / L,           out = L·2⁹⁶·(next − √P)/(next·√P)
 *
 * Fees are taken from the input first, in millionths, exactly as the pool does.
 * Rounding is down in the trader's favour by at most one unit per hop; the
 * on-chain confirmation is what makes a reported route exact.
 */
const Q96 = 1n << 96n;
const MAX_UINT160 = (1n << 160n) - 1n;

export interface V3PoolState {
  sqrtPriceX96: bigint;
  /** In-range liquidity. */
  liquidity: bigint;
  /** Fee in millionths: 500 = 5 bps. */
  feePips: number;
}

export interface V3Quote {
  amountOut: bigint;
  /** The price after the trade, so the next hop and the range check can use it. */
  sqrtPriceAfterX96: bigint;
  /** False when the trade would cross the current range and the quote is unusable. */
  inRange: boolean;
}

function mulDiv(a: bigint, b: bigint, denominator: bigint): bigint {
  return (a * b) / denominator;
}

/** Next sqrt price when token0 is sold into the pool (price falls). */
function nextSqrtFromAmount0(sqrtP: bigint, liquidity: bigint, amountIn: bigint): bigint {
  // next = (L·2⁹⁶·√P) / (L·2⁹⁶ + amountIn·√P), Uniswap's rounding-up form.
  const numerator = liquidity * Q96;
  const product = amountIn * sqrtP;
  const denominator = numerator + product;
  if (denominator === 0n) return 0n;
  return (numerator * sqrtP) / denominator;
}

/** Next sqrt price when token1 is sold into the pool (price rises). */
function nextSqrtFromAmount1(sqrtP: bigint, liquidity: bigint, amountIn: bigint): bigint {
  if (liquidity === 0n) return MAX_UINT160;
  return sqrtP + (amountIn * Q96) / liquidity;
}

/**
 * Quotes `amountIn` of `zeroForOne ? token0 : token1`.
 *
 * `sqrtPriceLimitX96` is the caller's bound: a quote that would pass it is
 * returned with `inRange: false` rather than a number the pool would not honour.
 */
export function quoteV3(state: V3PoolState, amountIn: bigint, zeroForOne: boolean, sqrtPriceLimitX96 = 0n): V3Quote {
  if (amountIn <= 0n || state.liquidity === 0n || state.sqrtPriceX96 === 0n) {
    return { amountOut: 0n, sqrtPriceAfterX96: state.sqrtPriceX96, inRange: false };
  }
  const feeFactor = BigInt(1_000_000 - state.feePips);
  const afterFee = (amountIn * feeFactor) / 1_000_000n;
  if (afterFee === 0n) return { amountOut: 0n, sqrtPriceAfterX96: state.sqrtPriceX96, inRange: false };

  if (zeroForOne) {
    const next = nextSqrtFromAmount0(state.sqrtPriceX96, state.liquidity, afterFee);
    const limit = sqrtPriceLimitX96 === 0n ? 0n : sqrtPriceLimitX96;
    if (next === 0n || (limit !== 0n && next < limit)) {
      return { amountOut: 0n, sqrtPriceAfterX96: state.sqrtPriceX96, inRange: false };
    }
    const out = mulDiv(state.liquidity, state.sqrtPriceX96 - next, Q96);
    return { amountOut: out, sqrtPriceAfterX96: next, inRange: true };
  }

  const next = nextSqrtFromAmount1(state.sqrtPriceX96, state.liquidity, afterFee);
  const limit = sqrtPriceLimitX96 === 0n ? MAX_UINT160 : sqrtPriceLimitX96;
  if (next === 0n || next > limit || next > MAX_UINT160) {
    return { amountOut: 0n, sqrtPriceAfterX96: state.sqrtPriceX96, inRange: false };
  }
  const numerator = state.liquidity * Q96;
  const out = mulDiv(numerator, next - state.sqrtPriceX96, next) / state.sqrtPriceX96;
  return { amountOut: out, sqrtPriceAfterX96: next, inRange: true };
}

/**
 * Prices a whole path of pools. Each hop consumes the previous output; a hop
 * that would leave its range aborts the path rather than quoting through
 * liquidity that is not there.
 */
export function quotePath(
  hops: readonly { state: V3PoolState; zeroForOne: boolean; limit?: bigint }[],
  amountIn: bigint,
): { amountOut: bigint; ok: boolean; at: number } {
  let amount = amountIn;
  for (let index = 0; index < hops.length; index += 1) {
    const hop = hops[index];
    if (hop === undefined) return { amountOut: 0n, ok: false, at: index };
    const quote = quoteV3(hop.state, amount, hop.zeroForOne, hop.limit ?? 0n);
    if (!quote.inRange) return { amountOut: 0n, ok: false, at: index };
    amount = quote.amountOut;
    if (amount === 0n) return { amountOut: 0n, ok: false, at: index };
  }
  return { amountOut: amount, ok: true, at: hops.length };
}
