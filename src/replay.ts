/**
 * Replaying a route that has just won.
 *
 * A liquidation only partly closes a position: Aave's close factor repays a
 * slice, so a large position is often still liquidatable in the block after the
 * one we won. Waiting for the next discovery sweep to notice means the next
 * keeper takes it — the scoreboard is latency, and the sweep is seconds away.
 *
 * So a win promotes its route to a hot route, and the keeper keeps hitting that
 * route while it pays. The route is a claim about a position, never about a
 * price: every attempt re-reads the position and re-quotes the route, and
 * `replayVerdict` is given the numbers from that read. A stale quote is never
 * reused, because a quote is never stored — only the net the win was booked at,
 * and that is used for nothing but the record.
 *
 * There are exactly three ways a hot route stops, plus the position itself going
 * healthy or its best pair changing, which the caller handles:
 *
 * - **The fresh net is below the policy floor.** The trade no longer pays after
 *   gas, so there is nothing to hit.
 * - **A cap or hard limit is hit.** `checkCaps` runs on this attempt's numbers, so
 *   the daily repayment and gas budgets are charged per send and a breached cap
 *   names itself in the reason. `REPLAY_MAX_ATTEMPTS` is the second hard limit:
 *   a route that has fired that many times has already taken every slice the
 *   close factor offers, and a loop that keeps going is measuring its own gas.
 * - **Two reverts in a row on the route.** One revert pauses for 2 s (ten Base
 *   blocks: long enough for the state that caused it to change); the second
 *   retires the route rather than paying for a third.
 *
 * There is deliberately no time-to-live and no "the quote moved" stop. Both turned
 * a still-profitable route off while it was still profitable, which is the one
 * thing this module exists to prevent. The three stops above are each a fact about
 * whether the trade pays, not an assumption about how long a market state lasts.
 *
 * Nothing here writes to disk. Replay is an in-process decision inside the single
 * keeper that already holds `state/keeper.lock`, so it cannot become a second
 * process spending the same daily budget.
 */
import type { Address } from 'viem';
import { checkCaps } from './caps.js';
import type { Policy, PolicyState } from './policy.js';
import { profitFloorVerdict } from './profit-floor.js';

/** Bounded so a cascade cannot turn the hot list into a second sweep. */
export const REPLAY_MAX_ROUTES = 8;
/** One revert pauses the route for ten Base blocks. */
export const REPLAY_BACKOFF_MS = 2_000;
/** Two consecutive reverts retire the route; there is no third attempt. */
export const REPLAY_MAX_REVERTS = 2;
/**
 * The hard limit on one route's repeat count. Aave's close factor repays at most
 * half a position per call, so a route that has fired twenty-five times has
 * either taken the position apart or is being fed the same failing quote; in both
 * cases the sweep is the honest source again.
 */
export const REPLAY_MAX_ATTEMPTS = 25;
/** The replay loop must keep clearing 30 bps of the debt size after all costs. */
export const REPLAY_FLOOR_BPS = 30;
/** Mainnet is first; Base and Arbitrum follow only when mainnet is not eligible. */
export const REPLAY_CHAIN_PRIORITY = [1, 8453, 42161] as const;
export type ReplayChainId = (typeof REPLAY_CHAIN_PRIORITY)[number];

/** The position of a chain in the replay priority order; unknown chains are last. */
function replayChainRank(chainId: number): number {
  const index = REPLAY_CHAIN_PRIORITY.indexOf(chainId as ReplayChainId);
  return index < 0 ? Number.MAX_SAFE_INTEGER : index;
}

/** The first eligible replay chain: Ethereum mainnet, then Base, then Arbitrum. */
export function chooseReplayChain(eligible: readonly number[]): number | undefined {
  for (const chain of REPLAY_CHAIN_PRIORITY) {
    if (eligible.includes(chain)) return chain;
  }
  return undefined;
}

export interface HotRoute {
  /** `user:debt:collateral`, lowercased, so a changed pair is a different route. */
  key: string;
  user: Address;
  debtAsset: Address;
  collateralAsset: Address;
  /** The chain the win happened on; the replay stays on the same chain. */
  chainId: number;
  /** The venue (lender) that won; the replay stays on the same venue. */
  venue: string;
  /** Debt size in debt-asset base units; every replay keeps this exact size. */
  size: string;
  /** For logs and audit only. */
  label: string;
  /** When the win was booked; the oldest route is the first to make way. */
  wonAt: number;
  /** The net of the quote that won. For the record and the audit trail only. */
  wonNetUsd: number;
  attempts: number;
  reverts: number;
  backoffUntil: number;
  /** The last quote used for a replay, so it can never be reused. */
  lastQuoteId?: string;
  lastQuoteAt?: string;
}

export interface WonRoute {
  user: Address;
  debtAsset: Address;
  collateralAsset: Address;
  debtSymbol: string;
  collateralSymbol: string;
  netUsd: number;
  chainId: number;
  venue: string;
  size: string;
}

/** The numbers a replay decision is made from, all read for this attempt. */
export interface ReplayQuote {
  netUsd: number;
  /** The worst-case gas of the bid we would sign, not the estimate. */
  worstCaseGasUsd: number;
  debtUsd: number;
  /** Fresh quote identity and read time; a reused quote is refused. */
  quoteId?: string;
  readAt?: string;
  /** Operator balance, gas cost and reserve in wei; a short balance stops at reserve. */
  operatorBalanceWei?: bigint;
  gasCostWei?: bigint;
  reserveWei?: bigint;
}

export type ReplayVerdict = { replay: true } | { replay: false; rule: string; reason: string };

const lower = (value: string): string => value.toLowerCase();

export function routeKey(user: Address, debt: Address, collateral: Address): string {
  return `${lower(user)}:${lower(debt)}:${lower(collateral)}`;
}

/** The route a confirmed win promotes. `now` is the win's clock, kept for the log. */
export function hotRoute(won: WonRoute, now: number): HotRoute {
  return {
    key: routeKey(won.user, won.debtAsset, won.collateralAsset),
    user: won.user,
    debtAsset: won.debtAsset,
    collateralAsset: won.collateralAsset,
    chainId: won.chainId,
    venue: won.venue,
    size: won.size,
    label: `${won.debtSymbol}->${won.collateralSymbol}`,
    wonAt: now,
    wonNetUsd: won.netUsd,
    attempts: 0,
    reverts: 0,
    backoffUntil: 0,
  };
}

/**
 * The goal floor for a replay: positive net above the policy floor and at least
 * 30 bps of the debt size. A fresh quote below either floor stops the loop.
 */
export function replayFloor(
  netUsd: number,
  debtUsd: number,
  policy: Policy,
  gasCostUsd: number,
): { ok: true; netBps: number } | { ok: false; rule: 'floor' | 'floor30bps'; reason: string; netBps: number } {
  const netBps = Number.isFinite(netUsd) && Number.isFinite(debtUsd) && debtUsd > 0
    ? (netUsd / debtUsd) * 10_000
    : 0;
  const floor = profitFloorVerdict({
    netUsd,
    gasCostUsd,
    minProfitOverGasUsd: policy.minProfitOverGasUsd,
  });
  if (!floor.ok) {
    return {
      ok: false,
      rule: 'floor',
      netBps,
      reason: `re-quoted net $${netUsd.toFixed(2)} is below the profit floor $${floor.floorUsd.toFixed(2)} (${floor.reason})`,
    };
  }
  if (netBps < REPLAY_FLOOR_BPS) {
    return {
      ok: false,
      rule: 'floor30bps',
      netBps,
      reason: `re-quoted net $${netUsd.toFixed(2)} is ${netBps.toFixed(2)} bps of $${debtUsd.toFixed(2)} debt, below the ${REPLAY_FLOOR_BPS} bps replay floor`,
    };
  }
  return { ok: true, netBps };
}

/**
 * Whether this route may fire again, and why not when it may not.
 *
 * Ordered from the reasons that retire a route to the ones that only delay it, so
 * a caller can treat `revertedTwice`/`attemptLimit`/`floor`/`cap` as terminal and
 * `backoff` as a skip for this attempt.
 */
export function replayVerdict(input: {
  route: HotRoute;
  quote: ReplayQuote;
  policy: Policy;
  state: PolicyState;
  now: number;
}): ReplayVerdict {
  const { route, quote, policy, state, now } = input;

  if (route.reverts >= REPLAY_MAX_REVERTS) {
    return {
      replay: false,
      rule: 'revertedTwice',
      reason: `route reverted ${route.reverts} times in a row; retiring it rather than paying a third revert`,
    };
  }

  if (route.attempts >= REPLAY_MAX_ATTEMPTS) {
    return {
      replay: false,
      rule: 'attemptLimit',
      reason: `route has already fired ${route.attempts} times; the ${REPLAY_MAX_ATTEMPTS} attempt hard limit is spent`,
    };
  }

  if (now < route.backoffUntil) {
    return {
      replay: false,
      rule: 'backoff',
      reason: `pausing ${route.backoffUntil - now}ms after the last revert`,
    };
  }

  if (
    quote.quoteId !== undefined &&
    ((route.lastQuoteId !== undefined && route.lastQuoteId === quote.quoteId) ||
      (quote.readAt !== undefined &&
        route.lastQuoteAt !== undefined &&
        Date.parse(quote.readAt) < Date.parse(route.lastQuoteAt)))
  ) {
    return {
      replay: false,
      rule: 'staleQuote',
      reason: `quote ${quote.quoteId} at ${quote.readAt ?? 'unknown time'} reuses an earlier quote; every replay needs a fresh quote`,
    };
  }

  const floor = replayFloor(quote.netUsd, quote.debtUsd, policy, quote.worstCaseGasUsd);
  if (!floor.ok) {
    return { replay: false, rule: floor.rule, reason: floor.reason };
  }

  const spend = checkCaps(policy, { debtUsd: quote.debtUsd, gasUsd: quote.worstCaseGasUsd }, state);
  if (!spend.ok) {
    return { replay: false, rule: 'cap', reason: spend.reason };
  }

  if (
    quote.operatorBalanceWei !== undefined &&
    quote.gasCostWei !== undefined &&
    quote.reserveWei !== undefined &&
    quote.operatorBalanceWei < quote.gasCostWei + quote.reserveWei
  ) {
    return {
      replay: false,
      rule: 'reserve',
      reason:
        `operator balance ${quote.operatorBalanceWei} wei is below the ${quote.gasCostWei} wei gas cost ` +
        `plus the ${quote.reserveWei} wei reserve`,
    };
  }

  return { replay: true };
}

/**
 * The bounded set of routes a win promoted. In-process only: the keeper is
 * single-instance (see `src/lock.ts`), so this cannot race another writer.
 */
export class ReplayBook {
  private readonly routes = new Map<string, HotRoute>();
  private readonly max: number;

  constructor(max = REPLAY_MAX_ROUTES) {
    this.max = Math.max(1, Math.floor(max));
  }

  get size(): number {
    return this.routes.size;
  }

  get(key: string): HotRoute | undefined {
    return this.routes.get(key);
  }

  /**
   * Promotes a route, or refreshes one already hot. When the list is full the
   * oldest win makes way: a route's claim is about the state it won in, so the
   * one that has been hot longest is the least likely to still describe it.
   */
  remember(route: HotRoute): void {
    const existing = this.routes.get(route.key);
    if (existing === undefined && this.routes.size >= this.max) {
      let victim: HotRoute | undefined;
      for (const candidate of this.routes.values()) {
        if (victim === undefined || candidate.wonAt < victim.wonAt) victim = candidate;
      }
      if (victim !== undefined) this.routes.delete(victim.key);
    }
    if (existing === undefined) {
      this.routes.set(route.key, route);
      return;
    }
    // A win on the same route keeps the loop count and the last quote so a
    // success resets the revert streak without letting the next loop reuse a quote.
    this.routes.set(route.key, {
      ...route,
      attempts: existing.attempts,
      reverts: 0,
      backoffUntil: 0,
      ...(existing.lastQuoteId === undefined ? {} : { lastQuoteId: existing.lastQuoteId }),
      ...(existing.lastQuoteAt === undefined ? {} : { lastQuoteAt: existing.lastQuoteAt }),
    });
  }

  /** Records the quote a replay is about to use, so the next loop cannot reuse it. */
  markQuote(key: string, quoteId: string, readAt: string): void {
    const route = this.routes.get(key);
    if (route === undefined) return;
    route.lastQuoteId = quoteId;
    route.lastQuoteAt = readAt;
  }

  forget(key: string): void {
    this.routes.delete(key);
  }

  /** Counts an attempt; the caller has already decided to fire. */
  attempt(key: string): void {
    const route = this.routes.get(key);
    if (route !== undefined) route.attempts += 1;
  }

  /**
   * Records a revert: the first pauses the route, the second retires it. The
   * route is removed rather than kept at `REPLAY_MAX_REVERTS` so a later win on
   * the same pair starts a clean count instead of inheriting an old failure.
   */
  reverted(key: string, now: number): void {
    const route = this.routes.get(key);
    if (route === undefined) return;
    route.reverts += 1;
    if (route.reverts >= REPLAY_MAX_REVERTS) {
      this.routes.delete(key);
      return;
    }
    route.backoffUntil = now + REPLAY_BACKOFF_MS;
  }

  /**
   * The live routes, oldest win first. The clock is kept in the signature because
   * the caller already has one, but expiry is no longer a stop: a route is retired
   * by a verdict, not by the passage of time.
   */
  active(_now?: number): HotRoute[] {
    return [...this.routes.values()].sort(
      (a, b) => replayChainRank(a.chainId) - replayChainRank(b.chainId) || a.wonAt - b.wonAt,
    );
  }
}
