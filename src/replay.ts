/**
 * Replaying a route that has just won.
 *
 * A liquidation only partly closes a position: Aave's close factor repays a
 * slice, so a large position is often still liquidatable in the block after the
 * one we won. Waiting for the next discovery sweep to notice means the next
 * keeper takes it — the scoreboard is latency, and the sweep is seconds away.
 *
 * So a win promotes its route to a hot route, and each tick re-reads that one
 * position and fires again if it still pays. What keeps that from becoming a
 * loop that hammers the chain:
 *
 * - **Every repeat is a fresh quote and a fresh cap check.** The route stores the
 *   net it won at, never an amount: `replayVerdict` is given the numbers from a
 *   read taken this tick, and `bidFor`/`broadcast` in the keeper check the caps
 *   again at the signing boundary, so the daily gas budget is charged per send.
 * - **One revert buys a 2 s pause, a second retires the route.** 2 s is ten Base
 *   blocks: long enough for the state that caused the revert (a moved price, a
 *   raced position) to change, short enough to matter. There is deliberately no
 *   third attempt — a route that reverts twice is either mispriced or refused by
 *   the contract's profit floor, and every attempt is a signed transaction that
 *   burns gas whether it lands or not.
 * - **A quote that moves against us stops the route, it does not retry it.** The
 *   win's net is the reference; a re-quote more than 5% worse means the premium
 *   or the price moved under the trade. 5% is above the noise a fresh base-fee
 *   read produces on Base (fractions of a percent) and well below the 20%+ swing
 *   that makes a thin route unprofitable, so it separates the two.
 * - **The list is bounded and it expires.** At most eight routes, each for five
 *   minutes: a hot route is a claim about the next few blocks, not about the
 *   position in general. Beyond that the sweep is the honest source.
 *
 * Nothing here writes to disk. Replay is an in-process decision inside the single
 * keeper that already holds `state/keeper.lock`, so it cannot become a second
 * process spending the same daily budget.
 */
import type { Address } from 'viem';
import { checkCaps } from './caps.js';
import type { Policy, PolicyState } from './policy.js';

/** How long a win keeps its route hot. */
export const REPLAY_TTL_MS = 5 * 60_000;
/** Bounded so a cascade cannot turn the hot list into a second sweep. */
export const REPLAY_MAX_ROUTES = 8;
/** One revert pauses the route for ten Base blocks. */
export const REPLAY_BACKOFF_MS = 2_000;
/** Two consecutive reverts retire the route; there is no third attempt. */
export const REPLAY_MAX_REVERTS = 2;
/** A re-quote this much worse than the winning quote stops the route. */
export const REPLAY_QUOTE_DROP_BPS = 500;

export interface HotRoute {
  /** `user:debt:collateral`, lowercased, so a changed pair is a different route. */
  key: string;
  user: Address;
  debtAsset: Address;
  collateralAsset: Address;
  /** For logs and audit only. */
  label: string;
  wonAt: number;
  /** The net of the quote that won. The reference for a regression. */
  wonNetUsd: number;
  expiresAt: number;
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

/** The numbers a replay decision is made from, all read this tick. */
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

/** The route a confirmed win promotes, with its own clock started at `now`. */
export function hotRoute(won: WonRoute, now: number): HotRoute {
  return {
    key: routeKey(won.user, won.debtAsset, won.collateralAsset),
    user: won.user,
    debtAsset: won.debtAsset,
    collateralAsset: won.collateralAsset,
    label: `${won.debtSymbol}->${won.collateralSymbol}`,
    wonAt: now,
    wonNetUsd: won.netUsd,
    expiresAt: now + REPLAY_TTL_MS,
    attempts: 0,
    reverts: 0,
    backoffUntil: 0,
  };
}

/**
 * Whether this route may fire again, and why not when it may not.
 *
 * Ordered from the reasons that retire a route to the ones that only delay it, so
 * a caller can treat `expired`/`revertedTwice`/`floor`/`quoteMoved`/`cap` as
 * terminal and `backoff` as a skip for this tick.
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

  if (now >= route.expiresAt) {
    return { replay: false, rule: 'expired', reason: `route expired ${now - route.expiresAt}ms ago` };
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

  // A quote that has moved against us is a different trade from the one that won.
  const reference = route.wonNetUsd;
  if (reference > 0 && quote.netUsd < reference * (1 - REPLAY_QUOTE_DROP_BPS / 10_000)) {
    return {
      replay: false,
      rule: 'quoteMoved',
      reason: `net fell from $${reference.toFixed(2)} to $${quote.netUsd.toFixed(2)}, more than ${(REPLAY_QUOTE_DROP_BPS / 100).toFixed(1)}%`,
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
   * soonest-expiring route makes way: every route expires on the same clock, so
   * that is the oldest win and the least likely to still describe the market.
   */
  remember(route: HotRoute): void {
    if (!this.routes.has(route.key) && this.routes.size >= this.max) {
      let victim: HotRoute | undefined;
      for (const candidate of this.routes.values()) {
        if (victim === undefined || candidate.expiresAt < victim.expiresAt) victim = candidate;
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

  /** Live routes, soonest expiring first, expired ones dropped as they are seen. */
  active(now: number): HotRoute[] {
    const live: HotRoute[] = [];
    for (const route of this.routes.values()) {
      if (now >= route.expiresAt) this.routes.delete(route.key);
      else live.push(route);
    }
    return live.sort((a, b) => a.expiresAt - b.expiresAt);
  }
}
