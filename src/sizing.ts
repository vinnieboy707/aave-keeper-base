// PURPOSE: How big a liquidation should be, from measurements rather than a table.
/**
 * How big a liquidation should be, from measurements rather than a table.
 *
 * The keeper used to cap every trade at a per-asset ticket: 10,000 USD for
 * cbETH, 100,000 for cbBTC. That number was a fork quote at one size, so it
 * answered "is this size safe" and nothing else. It also read as a ceiling,
 * which it never was meant to be: the deepest exit on Base (cbBTC -> USDC) holds
 * 6.25M USD, and refusing to trade more than 100k of it leaves the bonus on the
 * table for whoever takes the rest of the position.
 *
 * So the ticket is now the floor of the size decision, not its ceiling. The
 * ceiling is the smallest of four measured limits, and the size is that limit:
 *
 * - **measured depth**: the route's final pool, on the side it must pay out,
 *   read on chain. A trade bigger than the liquidity behind the exit pays the
 *   bonus away as price impact. Half of that side is the most aggressive share
 *   the fork quotes proved: cbETH cleared its bonus at 51% of a 19,445 USD pool,
 *   and nothing measured above that.
 * - **hard cap**: the operator's number, so a size can be raised without a code
 *   change. It is the only limit that is a policy choice rather than a fact.
 * - **lender capacity**: what the flash lender can fill right now. A size the
 *   vault cannot lend is not a size.
 * - **protocol max**: what Aave lets this position repay, from the close factor.
 *
 * The dollar profit floor above zero is removed (m321, Chenzo, 2026-12-23):
 * net after gas must be above zero, and zero or below is refused. The
 * contract's `minProfitBps` still enters the rate subtraction as a cost until
 * the owner lowers it. A route whose rate is negative before gas is refused at
 * any size, because scaling it up only scales the loss.
 *
 * Nothing here reads the chain or the clock. The caller measures, this decides,
 * and a test can pin every branch.
 */
import { DEFAULT_MIN_PROFIT_OVER_GAS_USD, profitFloorVerdict } from './profit-floor.js';

/**
 * Share of the exit side the keeper will take. 5,000 bps is half: cbETH's fork
 * quote cleared a 750 bps bonus at 10,000 USD against a 19,445 USD pool, which
 * is 51%, and that is the largest share any measured asset used. Raising this
 * past what a pool was measured at buys size at the cost of the bonus.
 */
export const DEFAULT_DEPTH_SHARE_BPS = 5_000;

/**
 * The limit that decided the size. Named so the log can say which number bound
 * the trade: "depth allows X" is actionable, "size refused" is not.
 */
export type BindingLimit = 'protocol-max' | 'measured-depth' | 'slice-cap' | 'hard-cap' | 'lender-capacity';

/**
 * Depth-capped sizing (m341, Chenzo yes 2026-12-24): collateral units per pool
 * slice. WETH slices run 1,000 to 4,000 WETH, weETH slices 1,000 to 2,000.
 * The dollar cap is derived per pool from the collateral price and the bonus:
 * repaying `usd` seizes `usd * (1 + bonus)`, so `usd` is at most
 * `units * price / (1 + bonus)`. Other collateral keeps a high default cap.
 */
export interface SliceCaps {
  maxSliceWethUnits: number;
  maxSliceWeethUnits: number;
  maxSliceDefaultUnits: number;
}

export const DEFAULT_SLICE_CAPS: SliceCaps = {
  maxSliceWethUnits: 4_000,
  maxSliceWeethUnits: 2_000,
  maxSliceDefaultUnits: 1_000_000,
};

/** The slice cap in collateral units for one symbol. */
export function sliceCapUnits(symbol: string, caps: SliceCaps = DEFAULT_SLICE_CAPS): number {
  const name = symbol.trim().toUpperCase();
  if (name === 'WETH') return caps.maxSliceWethUnits;
  if (name === 'WEETH') return caps.maxSliceWeethUnits;
  return caps.maxSliceDefaultUnits;
}

/**
 * The debt-side USD ceiling for one pool slice. A bad price or bonus returns 0,
 * which sizes the trade at zero and refuses it: fail closed, never uncapped.
 */
export function sliceCapDebtUsd(input: {
  symbol: string;
  collateralPriceUsd: number;
  bonusBps: number;
  caps?: SliceCaps;
}): number {
  const units = sliceCapUnits(input.symbol, input.caps);
  if (!Number.isFinite(units) || units <= 0) return 0;
  if (!Number.isFinite(input.collateralPriceUsd) || input.collateralPriceUsd <= 0) return 0;
  const bonusBps = Number.isFinite(input.bonusBps) ? Math.max(0, input.bonusBps) : 0;
  return (units * input.collateralPriceUsd) / (1 + bonusBps / 10_000);
}

export interface SizeLimits {
  /** The most Aave lets this position repay: close factor x the debt side. */
  protocolMaxUsd: number;
  /** Measured safe size for this asset; the size we know clears the floor. */
  ticketUsd: number;
  /** Measured exit-side depth of the route's final pool, in USD. */
  depthUsd: number;
  /** Share of depth we are willing to take, in bps. */
  depthShareBps: number;
  /** min(policy per-trade cap, AUTO_MAX_TRADE_USD, what is left of the daily cap). */
  hardCapUsd: number;
  /** What the flash lender can fill now, in USD of the debt asset. */
  lenderUsd: number;
  /** Depth-capped slice ceiling in USD of debt; omitted leaves the cap off. */
  sliceCapUsd?: number;
}

/** Every rate here is in bps of the debt repaid, and every one of them is a cost except the bonus. */
/**
 * Price impact beyond the safe depth share, in bps of the debt repaid.
 *
 * The measured-depth rule trusts a trade up to `shareBps` of the exit side,
 * the largest share the fork quotes proved. A pool between the ticket and
 * twice the ticket still gets the ticket-sized trade, which can take far more
 * than that share. The excess share is charged as price impact: a thin pool's
 * bonus cannot be counted intact once the trade is most of the pool.
 */
export function excessDepthImpactBps(input: { tradeUsd: number; depthUsd: number; shareBps: number }): number {
  if (!Number.isFinite(input.tradeUsd) || input.tradeUsd <= 0) return 0;
  if (!Number.isFinite(input.depthUsd) || input.depthUsd <= 0) return 10_000;
  const safeShareBps = Number.isFinite(input.shareBps) ? Math.min(10_000, Math.max(0, input.shareBps)) : 0;
  const tradeShareBps = (input.tradeUsd / input.depthUsd) * 10_000;
  return Math.max(0, Math.round(tradeShareBps - safeShareBps));
}

export interface SizeCosts {
  bonusBps: number;
  poolFeeBps: number;
  flashFeeBps: number;
  slippageBps: number;
  /** Price impact beyond the safe depth share, in bps of debt; 0 when inside the share. */
  impactBps?: number;
  floorBps: number;
  gasUsd: number;
  /** L1 calldata fee in USD; gas for the dollar floor. */
  l1FeeUsd?: number;
  /** Accepted for callers; must be 0. The floor above zero is removed (m321). */
  minProfitOverGasUsd?: number;
}

export type SizeVerdict =
  | { ok: true; debtUsd: number; netUsd: number; marginBps: number; binding: BindingLimit }
  | { ok: false; reason: string; binding: BindingLimit | 'fee' | 'gas' };

/**
 * Whole dollars, grouped, because a refusal is read by a person at 3am. The sign
 * goes before the dollar sign: "net -$15" reads, "net $-15" does not.
 */
const usd = (value: number): string =>
  `${value < 0 ? '-' : ''}$${Math.round(Math.abs(value)).toLocaleString('en-US')}`;

/** The USD a measured exit side supports at the allowed share. */
export function depthLimitUsd(depthUsd: number, shareBps: number): number {
  if (!Number.isFinite(depthUsd) || !Number.isFinite(shareBps)) return 0;
  if (depthUsd <= 0 || shareBps <= 0) return 0;
  return (depthUsd * Math.min(shareBps, 10_000)) / 10_000;
}

/**
 * The size at which the fixed cost is paid for: gas / rate margin. Below it the
 * trade is a loss however well the pool is priced, so it is the smallest useful
 * size for a route, and a route whose margin is zero has none.
 */
export function peakUsd(gasUsd: number, marginBps: number): number {
  if (!Number.isFinite(gasUsd) || gasUsd <= 0) return 0;
  if (!Number.isFinite(marginBps) || marginBps <= 0) return Number.POSITIVE_INFINITY;
  return (gasUsd * 10_000) / marginBps;
}

/**
 * The one size decision. Ordered so the cheapest refusals come first: a route
 * that cannot pay its own costs is refused before any limit is compared, and the
 * limits are compared in a fixed order so a tie is never ambiguous.
 */
export function sizeTrade(input: { limits: SizeLimits; costs: SizeCosts }): SizeVerdict {
  const { limits, costs } = input;

  // A NaN or a negative rate would compare false against every bound and slip
  // through as "fine". Refuse the input before any arithmetic.
  const l1FeeUsd = costs.l1FeeUsd ?? 0;
  const minProfitOverGasUsd = costs.minProfitOverGasUsd ?? DEFAULT_MIN_PROFIT_OVER_GAS_USD;
  const impactBps = costs.impactBps ?? 0;
  const checks: [string, number][] = [
    ['protocolMaxUsd', limits.protocolMaxUsd],
    ['ticketUsd', limits.ticketUsd],
    ['depthUsd', limits.depthUsd],
    ['depthShareBps', limits.depthShareBps],
    ['hardCapUsd', limits.hardCapUsd],
    ['lenderUsd', limits.lenderUsd],
    ['bonusBps', costs.bonusBps],
    ['poolFeeBps', costs.poolFeeBps],
    ['flashFeeBps', costs.flashFeeBps],
    ['slippageBps', costs.slippageBps],
    ['impactBps', impactBps],
    ['floorBps', costs.floorBps],
    ['gasUsd', costs.gasUsd],
    ['l1FeeUsd', l1FeeUsd],
    ['minProfitOverGasUsd', minProfitOverGasUsd],
  ];
  if (limits.sliceCapUsd !== undefined) checks.push(['sliceCapUsd', limits.sliceCapUsd]);
  for (const [name, value] of checks) {
    if (!Number.isFinite(value) || value < 0) {
      return { ok: false, binding: 'fee', reason: `${name} must be a finite, non-negative number, got ${String(value)}` };
    }
  }

  if (limits.ticketUsd <= 0) {
    return { ok: false, binding: 'fee', reason: 'no measured ticket for this asset, so no size is safe to take' };
  }

  // The contract's floor is a share of the debt repaid. Everything else here is
  // too, so the margin is a subtraction rather than a model.
  const marginBps = costs.bonusBps - costs.poolFeeBps - costs.flashFeeBps - costs.slippageBps - impactBps - costs.floorBps;
  if (marginBps < 0) {
    return {
      ok: false,
      binding: 'fee',
      reason:
        `the route costs more than the bonus pays: bonus ${costs.bonusBps} - pool ${costs.poolFeeBps} - ` +
        `flash ${costs.flashFeeBps} - slippage ${costs.slippageBps}` +
        (impactBps > 0 ? ` - impact ${impactBps}` : '') +
        ` - floor ${costs.floorBps} = ${marginBps} bps`,
    };
  }

  // Fixed order, strict comparison: a tie goes to the earlier name, so the log
  // does not flap between two limits that are the same number.
  const ceilings: { binding: BindingLimit; usd: number }[] = [
    { binding: 'measured-depth', usd: depthLimitUsd(limits.depthUsd, limits.depthShareBps) },
    ...(limits.sliceCapUsd === undefined ? [] : [{ binding: 'slice-cap' as const, usd: limits.sliceCapUsd }]),
    { binding: 'hard-cap', usd: limits.hardCapUsd },
    { binding: 'lender-capacity', usd: limits.lenderUsd },
    { binding: 'protocol-max', usd: limits.protocolMaxUsd },
  ];
  let chosen = ceilings[0]!;
  for (const entry of ceilings.slice(1)) {
    if (entry.usd < chosen.usd) chosen = entry;
  }

  const size = chosen.usd;
  if (size <= 0) {
    return {
      ok: false,
      binding: chosen.binding,
      reason: `${chosen.binding} allows ${usd(size)}, so there is no size to take`,
    };
  }

  // The ticket is a floor on confidence, not a ceiling on size. A position
  // smaller than the ticket is still worth taking at its protocol max, because
  // asking Aave for more than it allows is impossible. Any other limit below the
  // ticket means the market or the operator has tightened under the measurement,
  // and that is a refusal with both numbers in it.
  if (size < limits.ticketUsd && chosen.binding !== 'protocol-max') {
    return {
      ok: false,
      binding: chosen.binding,
      reason: `${chosen.binding} allows ${usd(size)}, below the ${usd(limits.ticketUsd)} ticket that was measured safe`,
    };
  }

  const gasCostUsd = costs.gasUsd + l1FeeUsd;
  const netUsd = (size * marginBps) / 10_000 - gasCostUsd;
  const floor = profitFloorVerdict({ netUsd, gasCostUsd, minProfitOverGasUsd });
  if (!floor.ok) {
    return {
      ok: false,
      binding: 'gas',
      reason:
        `net ${usd(netUsd)} at ${usd(size)} is zero or below after ${usd(gasCostUsd)} of gas; ` +
        `a failed attempt must not be sent`,
    };
  }

  return { ok: true, debtUsd: size, netUsd, marginBps, binding: chosen.binding };
}

/** One log line per refusal, so the reason names the asset and the limit. */
export function sizeRefusalLine(symbol: string, verdict: SizeVerdict): string | undefined {
  if (verdict.ok) return undefined;
  return `skipping ${symbol}: ${verdict.reason}`;
}
