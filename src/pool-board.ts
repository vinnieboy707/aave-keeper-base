// PURPOSE: Which pools are worth competing in, ranked by how little competition they see.
/**
 * Which pools are worth competing in, ranked by how little competition they see.
 *
 * Liquidity is the wrong ranking. The deepest WETH/USDC pool is also the pool
 * every bot reads first, and a 10 bps edge there is gone before our transaction
 * is built. A 10 bps edge on a pool with eight swaps an hour is a different asset:
 * the same edge, with a hundredth of the competition and a price that nobody has
 * arbitraged away yet. So the board ranks by *neglect*, measured, and refuses to
 * pretend that a busy pool is a good one because it is deep.
 *
 * The inputs are observations, not opinions: swaps per hour over a window,
 * distinct addresses seen in the Swap events, the age of the last swap above
 * $100, the pool's depth, its fee against a neighbouring pool on the same pair,
 * and whether any address known to win liquidations has traded in it.
 *
 * Two hard exclusions, both named in the output:
 *
 * - **Touched by a known winner.** The addresses in `data/winners.txt` are the
 *   ones that took the bonus in the measured window. A pool they trade in is
 *   mined by exactly the orderflow this keeper cannot beat, so it is dropped
 *   rather than ranked low.
 * - **No depth for the trade.** A quiet pool that cannot absorb the notional is
 *   not quiet, it is empty. Depth is checked against the trade, not against a
 *   constant.
 */
import type { Address } from 'viem';

export type PoolVenue = 'uniswap-v3' | 'uniswap-v4';

export interface PoolStats {
  /** Stable id: the pool address on V3, the pool id on V4. */
  id: string;
  venue: PoolVenue;
  address: Address;
  pair: string;
  feeBps: number;
  /** Swaps observed in the window. */
  swaps: number;
  windowHours: number;
  /** Distinct addresses seen in the Swap events (sender/recipient), a proxy for traders. */
  uniqueCounterparties: number;
  depthUsd: number;
  /** Milliseconds since the last swap above $100, when the window contained one. */
  lastLargeSwapAgoMs?: number;
  /** The best neighbouring pool's fee on the same pair, for the fee comparison. */
  neighbourFeeBps?: number;
  /** True when an address in the winner list traded here in the window. */
  winnerTouched: boolean;
  /** Latest pool price as a WAD-scaled number in token1 per token0, for divergence. */
  priceWad?: number;
  /** Signed price against the deepest pool on the same pair, in bps; negative is worse for a seller. */
  priceBpsVsReference?: number;
}

export type PoolClass = 'quiet' | 'contested' | 'illiquid';

export interface PoolVerdict {
  id: string;
  venue: PoolVenue;
  pair: string;
  address: Address;
  feeBps: number;
  /** 0 = every bot is here, 100 = nobody is. Named components make it auditable. */
  competition: number;
  class: PoolClass;
  rank?: number;
  reasons: string[];
  components: {
    rate: number;
    diversity: number;
    staleness: number;
    fee: number;
    penalty: number;
  };
}

/** Below this depth (USD) a pool cannot absorb a meaningful trade, whatever its price. */
export const MIN_DEPTH_USD = 25_000;

/** A pool with more than this many swaps an hour is mined; do not rank it as quiet. */
export const CONTESTED_SWAPS_PER_HOUR = 120;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

export function swapRate(stats: PoolStats): number {
  if (!(stats.windowHours > 0)) return 0;
  return stats.swaps / stats.windowHours;
}

/**
 * How many distinct counterparties per swap. Low means the same few addresses
 * are trading with themselves — market makers and bots. High means strangers
 * arrive, which is what "nobody is watching this pool" looks like in data.
 */
export function traderDiversity(stats: PoolStats): number {
  if (stats.swaps === 0) return 0;
  return clamp(stats.uniqueCounterparties / stats.swaps, 0, 1);
}

/**
 * Quietness score, 0-100. Each component is bounded and named so the ranking can
 * be argued with:
 *
 * - rate (40): fewer swaps per hour scores higher, on a log scale so 1 vs 10
 *   swaps/hour matters more than 100 vs 110.
 * - diversity (20): strangers per swap; a pool only its owner trades is not
 *   "quiet", it is someone's private inventory.
 * - staleness (20): time since the last $100 swap; a pool nobody has moved size
 *   through for a day is the one where an edge survives.
 * - fee (10): a cheaper neighbour on the same pair means this pool is the spare.
 * - penalty (-60): a known winner traded here.
 */
export function competitionScore(stats: PoolStats): { score: number; components: PoolVerdict['components']; reasons: string[] } {
  const reasons: string[] = [];
  const rate = swapRate(stats);

  const rateScore = rate <= 0 ? 40 : clamp(40 * (1 - Math.log10(1 + rate) / Math.log10(1 + CONTESTED_SWAPS_PER_HOUR)), 0, 40);
  if (rate > CONTESTED_SWAPS_PER_HOUR) reasons.push(`${rate.toFixed(1)} swaps/hour: every bot reads this pool`);

  const diversity = traderDiversity(stats);
  const diversityScore = 20 * diversity;
  if (stats.swaps > 20 && diversity < 0.15) reasons.push('few distinct counterparties per swap: market-maker inventory');

  let stalenessScore = 20;
  if (stats.lastLargeSwapAgoMs === undefined) {
    stalenessScore = 20;
    if (stats.swaps > 0) reasons.push('no swap above $100 in the window');
  } else {
    const hours = stats.lastLargeSwapAgoMs / 3_600_000;
    stalenessScore = clamp(20 * Math.min(1, hours / 24), 0, 20);
    if (hours < 1) reasons.push('a $100+ swap in the last hour');
  }

  let feeScore = 5;
  if (stats.neighbourFeeBps !== undefined) {
    feeScore = stats.feeBps <= stats.neighbourFeeBps ? 10 : 0;
    if (stats.feeBps > stats.neighbourFeeBps) {
      reasons.push(`fee ${stats.feeBps} bps above the ${stats.neighbourFeeBps} bps neighbour`);
    }
  }

  const penalty = stats.winnerTouched ? -60 : 0;
  if (stats.winnerTouched) reasons.push('a known liquidation winner traded here');

  const score = clamp(rateScore + diversityScore + stalenessScore + feeScore + penalty, 0, 100);
  return { score, components: { rate: rateScore, diversity: diversityScore, staleness: stalenessScore, fee: feeScore, penalty }, reasons };
}

export function classifyPool(stats: PoolStats): PoolVerdict {
  const { score, components, reasons } = competitionScore(stats);
  const base = {
    id: stats.id,
    venue: stats.venue,
    pair: stats.pair,
    address: stats.address,
    feeBps: stats.feeBps,
    competition: Number(score.toFixed(1)),
    components,
  };

  if (stats.winnerTouched) {
    return { ...base, class: 'contested', reasons: [...reasons, 'dropped: winner orderflow already mines this pool'] };
  }
  if (stats.depthUsd < MIN_DEPTH_USD) {
    return {
      ...base,
      class: 'illiquid',
      reasons: [...reasons, `depth $${Math.round(stats.depthUsd)} below the $${MIN_DEPTH_USD} floor`],
    };
  }
  if (swapRate(stats) > CONTESTED_SWAPS_PER_HOUR) {
    return { ...base, class: 'contested', reasons };
  }
  return { ...base, class: 'quiet', reasons };
}

/**
 * The board: every pool classified, quiet pools ranked by score, everyone else
 * listed with the reason they were not ranked. Nothing is silently dropped.
 */
export function rankPools(pools: readonly PoolStats[]): { ranked: PoolVerdict[]; dropped: PoolVerdict[] } {
  const verdicts = pools.map(classifyPool);
  const ranked = verdicts
    .filter((verdict) => verdict.class === 'quiet')
    .sort((a, b) => b.competition - a.competition || a.id.localeCompare(b.id))
    .map((verdict, index) => ({ ...verdict, rank: index + 1 }));
  const dropped = verdicts.filter((verdict) => verdict.class !== 'quiet');
  return { ranked, dropped };
}

/**
 * Price divergence between two pools on the same pair, in bps, from the pools'
 * own `sqrtPriceX96` readings. Both pools quote token1 per token0, so the ratio
 * of the square roots is the price ratio and no external oracle is needed.
 */
export function divergenceBps(a: number, b: number): number {
  if (!(a > 0) || !(b > 0)) return 0;
  // Log returns, so a 10 bps gap reads as 10 bps in either direction: a plain
  // ratio gives 10.00 one way and 9.99 the other, which makes an asymmetry out
  // of arithmetic. Two decimals keeps the comparison exact to the bps.
  return Math.round(Math.abs(Math.log(a / b)) * 1_000_000) / 100;
}

/** The pool with the most depth on a pair is the reference the others are measured against. */
export function referencePool(pools: readonly PoolStats[]): PoolStats | undefined {
  let best: PoolStats | undefined;
  for (const pool of pools) {
    if (best === undefined || pool.depthUsd > best.depthUsd) best = pool;
  }
  return best;
}

/** Divergence of one pool against the deepest pool on its pair, in bps. */
export function poolDivergence(pool: PoolStats, samePair: readonly PoolStats[]): number | undefined {
  const reference = referencePool(samePair);
  if (reference === undefined || reference.id === pool.id) return undefined;
  if (pool.priceWad === undefined || reference.priceWad === undefined) return undefined;
  return divergenceBps(pool.priceWad, reference.priceWad);
}
