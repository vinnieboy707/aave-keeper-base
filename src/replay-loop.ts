// PURPOSE: The continuous replay loop for a successful flash-loan opportunity.
/**
 * The continuous replay loop for a successful flash-loan opportunity.
 *
 * A win promotes one exact chain, venue, route and size. The loop then prepares
 * the same trade again and again with a fresh quote every time, checking every
 * policy gate on every pass. It stops at the first fact that says the trade no
 * longer pays or may not be sent:
 *
 * - the fresh quote fails, is stale or changes the chain, venue, route or size;
 * - net profit clears neither the policy floor (the zero line);
 * - a cap is hit: trade cap, gas cap, daily gas cap, daily repayment cap or the
 *   operator gas reserve;
 * - two reverts happen in a row;
 * - the hard attempt limit is spent.
 *
 * Every stop is recorded with its reason and the dual UTC / Los Angeles time.
 * A successful attempt resets the consecutive revert count. The loop never uses
 * an older quote: each pass must return a new quote id and a read time that is
 * not older than the previous one.
 */
import { dualTime } from './clock.js';
import type { FeeBid } from './gas-bid.js';
import type { Opportunity } from './market.js';
import type { Policy, PolicyState } from './policy.js';
import {
  REPLAY_BACKOFF_MS,
  REPLAY_MAX_ATTEMPTS,
  REPLAY_MAX_REVERTS,
  replayVerdict,
  type HotRoute,
} from './replay.js';

export type ReplayStopReason =
  | 'policy_floor'
  | 'trade_cap'
  | 'gas_cap'
  | 'daily_gas_cap'
  | 'daily_repay_cap'
  | 'cap'
  | 'reserve'
  | 'two_reverts'
  | 'quote_failed'
  | 'stale_quote'
  | 'chain_changed'
  | 'venue_changed'
  | 'route_changed'
  | 'size_changed'
  | 'attempt_limit'
  | 'attempt_failed'
  | 'policy_gate';

export interface ReplayStopRecord {
  route: HotRoute;
  chainId: number;
  venue: string;
  size: string;
  loop: number;
  reason: ReplayStopReason;
  detail: string;
  netUsd?: number;
  netBps?: number;
  quoteId?: string;
  /** Successful attempts in a row when the loop stopped. A revert or failed attempt resets it to 0. */
  consecutiveHits: number;
  /** Successful attempts in total when the loop stopped. */
  totalHits: number;
  /** UTC ISO time the loop stopped. */
  atUtc: string;
  /** Same moment in America/Los_Angeles. */
  atLosAngeles: string;
}

/** One fresh quote for one loop pass. */
export interface ReplayLoopQuote {
  /** Unique id of this quote; a repeated id is a stale quote. */
  id: string;
  /** UTC ISO read time. */
  readAt: string;
  chainId: number;
  routeKey: string;
  venue: string;
  size: string;
  debtUsd: number;
  netUsd: number;
  worstCaseGasUsd: number;
  operatorBalanceWei: bigint;
  gasCostWei: bigint;
  reserveWei: bigint;
  opp: Opportunity;
  bid: FeeBid;
}

export type FreshReplayQuote =
  | { ok: true; quote: ReplayLoopQuote }
  | { ok: false; reason: string };

export interface ReplayAttemptResult {
  kind: 'success' | 'revert' | 'failed';
  /** Net USD after all costs; required on success and must be above zero. */
  netUsd?: number;
  txHash?: string;
  reason?: string;
}

export interface ReplayLoopAttempt {
  loop: number;
  route: HotRoute;
  quote: ReplayLoopQuote;
  result: ReplayAttemptResult;
  /** Successful attempts in a row after this attempt; 0 after a revert or failure. */
  consecutiveHits: number;
  /** Successful attempts in total after this attempt. */
  totalHits: number;
  atUtc: string;
  atLosAngeles: string;
}

export interface ReplayLoopDeps {
  route: HotRoute;
  policy: Policy;
  /** Read state again for every pass so caps see the charges already booked. */
  state: () => PolicyState;
  /** Prepare a fresh quote, or fail with a reason. */
  freshQuote: () => Promise<FreshReplayQuote>;
  /** Send one attempt and return its confirmed outcome. */
  send: (quote: ReplayLoopQuote) => Promise<ReplayAttemptResult>;
  /** Wait after one revert. Injected so a test does not sleep. */
  wait?: (ms: number) => Promise<void>;
  /** Called once for the final stop, with a reason for every loop. */
  onStop: (record: ReplayStopRecord) => void;
  /** Called for every attempted send so the caller can write its attempt record. */
  onAttempt?: (attempt: ReplayLoopAttempt) => void;
  now?: () => number;
  maxAttempts?: number;
}

/** Maps a replay verdict to the recorded stop reason. */
export function replayStopReasonFromVerdict(rule: string, reason: string): ReplayStopReason {
  if (rule === 'floor') return 'policy_floor';
  if (rule === 'reserve') return 'reserve';
  if (rule === 'revertedTwice') return 'two_reverts';
  if (rule === 'attemptLimit') return 'attempt_limit';
  if (rule === 'staleQuote') return 'stale_quote';
  if (rule === 'cap') {
    if (reason.includes('maxDebtToCoverUsd')) return 'trade_cap';
    if (reason.includes('maxGasUsd')) return 'gas_cap';
    if (reason.includes('maxDailyGasUsd') || reason.includes('daily gas budget')) return 'daily_gas_cap';
    if (reason.includes('maxDailyRepayUsd') || reason.includes('daily repayment budget')) return 'daily_repay_cap';
    return 'cap';
  }
  return 'quote_failed';
}

/** Maps a bid refusal from `bidFor` to the recorded stop reason. */
export function replayStopReasonFromRefusal(rule: string, reason: string): ReplayStopReason {
  if (rule === 'maxDebtToCoverUsd') return 'trade_cap';
  if (rule === 'maxGasUsd') return 'gas_cap';
  if (rule === 'maxDailyGasUsd') return 'daily_gas_cap';
  if (rule === 'maxDailyRepayUsd') return 'daily_repay_cap';
  if (rule === 'profitFloor') return 'policy_floor';
  if (rule === 'minNetProfitUsd' || rule === 'minProfitOverGasUsd') return 'policy_floor';
  if (rule === 'feeBudget' && /reserve/i.test(reason)) return 'reserve';
  if (rule === 'feeBudget' && /minNetProfitUsd|minProfitOverGasUsd|profit floor|net \$\d/i.test(reason)) return 'policy_floor';
  return 'quote_failed';
}

/** Maps a policy gate refusal from `actOn` to the recorded stop reason. */
export function replayStopReasonFromPolicy(rule: string, reason: string): ReplayStopReason {
  if (rule === 'maxDebtToCoverUsd') return 'trade_cap';
  if (rule === 'maxGasUsd') return 'gas_cap';
  if (rule === 'maxDailyGasUsd') return 'daily_gas_cap';
  if (rule === 'maxDailyRepayUsd') return 'daily_repay_cap';
  if (rule === 'minNetProfitUsd' || rule === 'minProfitOverGasUsd') return 'policy_floor';
  if (rule === 'gas_unavailable' || rule === 'balance' || rule === 'base_fee' || rule === 'eth_usd_unavailable') {
    return 'quote_failed';
  }
  if (reason.trim() === '') return 'policy_gate';
  return 'policy_gate';
}

/** Maps any gate refusal from the send path to the recorded stop reason. */
export function replayStopReasonFromGate(rule: string, reason: string): ReplayStopReason {
  if (rule === 'send_failed') return 'attempt_failed';
  if (
    rule === 'profitFloor' ||
    rule === 'feeBudget' ||
    rule === 'feeCapBelowBaseFee' ||
    rule === 'contest' ||
    rule === 'wallet' ||
    rule === 'balance' ||
    rule === 'base_fee' ||
    rule === 'eth_usd_unavailable' ||
    rule === 'maxDebtToCoverUsd' ||
    rule === 'maxGasUsd' ||
    rule === 'maxDailyGasUsd' ||
    rule === 'maxDailyRepayUsd' ||
    (rule === 'minNetProfitUsd' || rule === 'minProfitOverGasUsd')
  ) {
    return replayStopReasonFromRefusal(rule, reason);
  }
  return replayStopReasonFromPolicy(rule, reason);
}

const UTC_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

/**
 * Runs the replay loop until a stop condition fires. Returns the stop record
 * and also passes it to `onStop`.
 */
export async function runReplayLoop(deps: ReplayLoopDeps): Promise<ReplayStopRecord> {
  const now = deps.now ?? (() => Date.now());
  const wait = deps.wait ?? (async () => undefined);
  const maxAttempts = deps.maxAttempts ?? REPLAY_MAX_ATTEMPTS;
  const route: HotRoute = { ...deps.route };
  let loop = 0;
  let previousQuoteId: string | undefined;
  let previousQuoteAt: number | undefined;
  let consecutiveHits = 0;
  let totalHits = 0;

  const stop = (
    reason: ReplayStopReason,
    detail: string,
    quote?: ReplayLoopQuote,
    loopNumber = loop,
  ): ReplayStopRecord => {
    const stamp = dualTime(now());
    const netBps =
      quote !== undefined && quote.debtUsd > 0 ? (quote.netUsd / quote.debtUsd) * 10_000 : undefined;
    const record: ReplayStopRecord = {
      route,
      chainId: route.chainId,
      venue: route.venue,
      size: route.size,
      loop: loopNumber,
      reason,
      detail,
      consecutiveHits,
      totalHits,
      atUtc: stamp.utc,
      atLosAngeles: stamp.losAngeles,
      ...(quote === undefined
        ? {}
        : { netUsd: quote.netUsd, ...(netBps === undefined ? {} : { netBps }), quoteId: quote.id }),
    };
    deps.onStop(record);
    return record;
  };

  for (let step = 0; step < maxAttempts; step += 1) {
    loop += 1;
    const fresh = await deps.freshQuote();
    if (!fresh.ok) return stop('quote_failed', fresh.reason);

    const quote = fresh.quote;
    if (typeof quote.id !== 'string' || quote.id.trim() === '') {
      return stop('quote_failed', 'fresh quote has no id');
    }
    if (!UTC_ISO.test(quote.readAt) || !Number.isFinite(Date.parse(quote.readAt))) {
      return stop('quote_failed', `fresh quote has no UTC read time (${JSON.stringify(quote.readAt)})`, quote);
    }
    const quoteAt = Date.parse(quote.readAt);
    if (
      (previousQuoteId !== undefined && quote.id === previousQuoteId) ||
      (previousQuoteAt !== undefined && quoteAt < previousQuoteAt)
    ) {
      return stop(
        'stale_quote',
        `quote ${quote.id} at ${quote.readAt} reuses an earlier quote; every loop needs a fresh quote`,
        quote,
      );
    }
    previousQuoteId = quote.id;
    previousQuoteAt = quoteAt;

    if (quote.chainId !== route.chainId) {
      return stop('chain_changed', `fresh quote is for chain ${quote.chainId}, not ${route.chainId}`, quote);
    }
    if (quote.routeKey !== route.key) {
      return stop('route_changed', `fresh quote route ${quote.routeKey} is not the won route ${route.key}`, quote);
    }
    if (quote.venue !== route.venue) {
      return stop('venue_changed', `fresh quote venue ${quote.venue} is not the won venue ${route.venue}`, quote);
    }
    if (quote.size !== route.size) {
      return stop('size_changed', `fresh quote size ${quote.size} is not the won size ${route.size}`, quote);
    }

    const verdict = replayVerdict({
      route,
      quote: {
        netUsd: quote.netUsd,
        worstCaseGasUsd: quote.worstCaseGasUsd,
        debtUsd: quote.debtUsd,
        quoteId: quote.id,
        readAt: quote.readAt,
        operatorBalanceWei: quote.operatorBalanceWei,
        gasCostWei: quote.gasCostWei,
        reserveWei: quote.reserveWei,
      },
      policy: deps.policy,
      state: deps.state(),
      // The loop waits out a one-revert backoff explicitly; the verdict sees a
      // clock at or after the backoff end so it does not double-stop.
      now: Math.max(now(), route.backoffUntil),
    });
    if (!verdict.replay) {
      return stop(replayStopReasonFromVerdict(verdict.rule, verdict.reason), verdict.reason, quote);
    }

    const result = await deps.send(quote);
    const hit =
      result.kind === 'success' &&
      typeof result.netUsd === 'number' &&
      Number.isFinite(result.netUsd) &&
      result.netUsd > 0;
    if (hit) {
      consecutiveHits += 1;
      totalHits += 1;
    } else {
      consecutiveHits = 0;
    }
    const stamp = dualTime(now());
    deps.onAttempt?.({
      loop,
      route,
      quote,
      result,
      consecutiveHits,
      totalHits,
      atUtc: stamp.utc,
      atLosAngeles: stamp.losAngeles,
    });

    if (result.kind === 'success') {
      if (!hit) {
        return stop(
          'attempt_failed',
          `attempt reported success with net USD ${String(result.netUsd)}; a zero or losing attempt is FAILED`,
          quote,
        );
      }
      route.attempts += 1;
      route.reverts = 0;
      route.backoffUntil = 0;
      if (route.attempts >= maxAttempts) {
        return stop(
          'attempt_limit',
          `route has fired ${route.attempts} times; the ${maxAttempts} attempt hard limit is spent`,
          quote,
        );
      }
      continue;
    }

    if (result.kind === 'revert') {
      route.attempts += 1;
      route.reverts += 1;
      if (route.reverts >= REPLAY_MAX_REVERTS) {
        return stop(
          'two_reverts',
          `route reverted ${route.reverts} times in a row; retiring it rather than paying for a third`,
          quote,
        );
      }
      route.backoffUntil = now() + REPLAY_BACKOFF_MS;
      await wait(REPLAY_BACKOFF_MS);
      continue;
    }

    return stop('attempt_failed', result.reason ?? 'attempt failed', quote);
  }

  return stop('attempt_limit', `route has fired ${route.attempts} times; the ${maxAttempts} attempt hard limit is spent`);
}
