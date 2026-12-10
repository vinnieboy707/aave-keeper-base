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

export interface HotRoute {
  /** `user:debt:collateral`, lowercased, so a changed pair is a different route. */
  key: string;
  user: Address;
  debtAsset: Address;
  collateralAsset: Address;
  /** For logs and audit only. */
  label: string;
  /** When the win was booked; the oldest route is the first to make way. */
  wonAt: number;
  /** The net of the quote that won. For the record and the audit trail only. */
  wonNetUsd: number;
  attempts: number;
  reverts: number;
  backoffUntil: number;
}

export interface WonRoute {
  user: Address;
  debtAsset: Address;
  collateralAsset: Address;
  debtSymbol: string;
  collateralSymbol: string;
  netUsd: number;
}

/** The numbers a replay decision is made from, all read for this attempt. */
export interface ReplayQuote {
  netUsd: number;
  /** The worst-case gas of the bid we would sign, not the estimate. */
  worstCaseGasUsd: number;
  debtUsd: number;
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
    label: `${won.debtSymbol}->${won.collateralSymbol}`,
    wonAt: now,
    wonNetUsd: won.netUsd,
    attempts: 0,
    reverts: 0,
    backoffUntil: 0,
  };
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

  if (!Number.isFinite(quote.netUsd) || quote.netUsd < policy.minNetProfitUsd) {
    return {
      replay: false,
      rule: 'floor',
      reason: `re-quoted net $${quote.netUsd.toFixed(2)} is below the policy floor $${policy.minNetProfitUsd.toFixed(2)}`,
    };
  }

  const spend = checkCaps(policy, { debtUsd: quote.debtUsd, gasUsd: quote.worstCaseGasUsd }, state);
  if (!spend.ok) {
    return { replay: false, rule: 'cap', reason: spend.reason };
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
    if (!this.routes.has(route.key) && this.routes.size >= this.max) {
      let victim: HotRoute | undefined;
      for (const candidate of this.routes.values()) {
        if (victim === undefined || candidate.wonAt < victim.wonAt) victim = candidate;
      }
      if (victim !== undefined) this.routes.delete(victim.key);
    }
    this.routes.set(route.key, route);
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
    return [...this.routes.values()].sort((a, b) => a.wonAt - b.wonAt);
  }
}
