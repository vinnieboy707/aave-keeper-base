// PURPOSE: Read-only money route ranking (m335).
/**
 * Read-only money route ranking (m335).
 *
 * One router for the three read-only candidates the keeper can earn from:
 * a scored liquidation target, a replayed route that just won, and an
 * arbitrage size from the optimal-size solver. Every route passes the same
 * zero line and the same ETH/USD price gate; no route signs, sends or writes.
 *
 *  - Liquidation: the m330 score plus the planned net USD after all costs.
 *  - Replay: src/replay.ts `replayVerdict` on a fresh quote, never a reused one.
 *  - Arbitrage: src/arb-size.ts `optimiseArbSize` result; only an uncapped
 *    optimal positive net can be READY. A capped argmax is BLOCKED, not optimal.
 */
import type { ArbOptimalSizeFailed, ArbOptimalSizeOk } from './arb-size.js';
import type { Policy, PolicyState } from './policy.js';
import type { EthUsdResult } from './price-usd.js';
import { replayVerdict, type HotRoute, type ReplayQuote } from './replay.js';
import type { LiquidationScoreResult } from './liquidation-score.js';

export type RouteKind = 'liquidation' | 'replay' | 'arbitrage';
export type RouteStatus = 'READY' | 'BLOCKED' | 'FAILED' | 'UNSCORED';

export interface PriceGate {
  status: 'READY' | 'FAILED';
  source: string;
  usd: number | null;
  detail: string;
}

export interface MoneyRoute {
  kind: RouteKind;
  id: string;
  label: string;
  chainId: number;
  status: RouteStatus;
  /** Net USD after gas, flash and swap for a READY route; null otherwise. */
  expectedPayoutUsd: number | null;
  /** Liquidation indicator score 0-100; null for replay and arbitrage. */
  score: number | null;
  reason: string;
  priceSource: string;
  rule: string | null;
  reads: readonly string[];
}

export interface LiquidationRouteInput {
  id: string;
  label: string;
  chainId: number;
  score: LiquidationScoreResult;
  plannedNetUsd: number | null;
  price: PriceGate;
}

export interface ReplayRouteInput {
  id: string;
  label?: string;
  route: HotRoute;
  quote: ReplayQuote;
  policy: Policy;
  state: PolicyState;
  now: number;
  price: PriceGate;
}

/** The fields the router reads from an `optimiseArbSize` result. */
export type ArbRouteSize =
  | Pick<ArbOptimalSizeOk, 'ok' | 'status' | 'verdict' | 'capUsd' | 'loanRaw' | 'loanUsd' | 'netUsd' | 'isArbitrage'>
  | ArbOptimalSizeFailed;

export interface ArbitrageRouteInput {
  id: string;
  label: string;
  chainId: number;
  optimalSize: ArbRouteSize;
  price: PriceGate;
}

const PAYOUT_SCALE = 1_000_000;

function roundPayout(value: number): number {
  return Math.round(value * PAYOUT_SCALE) / PAYOUT_SCALE;
}

function isPositiveFinite(value: number | null | undefined): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** Turn the m334 price reader result into the router's price gate. */
export function priceGateFromEthUsd(result: EthUsdResult): PriceGate {
  if (result.ok) {
    const { usd, source, at } = result.reading;
    if (!isPositiveFinite(usd)) {
      return {
        status: 'FAILED',
        source,
        usd: null,
        detail: `price reader returned a non-positive ETH/USD value (${String(usd)})`,
      };
    }
    return {
      status: 'READY',
      source,
      usd,
      detail: `ETH/USD $${usd.toFixed(2)} from ${source} at ${new Date(at).toISOString()}`,
    };
  }
  return {
    status: 'FAILED',
    source: 'none',
    usd: null,
    detail: `${result.code}: ${result.detail}`,
  };
}

function priceGateFailure(
  kind: RouteKind,
  id: string,
  label: string,
  chainId: number,
  price: PriceGate,
): MoneyRoute | null {
  if (price.status === 'READY' && isPositiveFinite(price.usd)) return null;
  return {
    kind,
    id,
    label,
    chainId,
    status: 'FAILED',
    expectedPayoutUsd: null,
    score: null,
    reason: `ETH/USD is ${price.status} (${price.detail}); gas USD cannot be valued, so the route is not ranked`,
    priceSource: price.source,
    rule: 'price',
    reads: [`price:${price.source} ${price.detail}`],
  };
}

/** A scored liquidation target: READY only when scored, priced and net positive. */
export function liquidationRoute(input: LiquidationRouteInput): MoneyRoute {
  const failed = priceGateFailure('liquidation', input.id, input.label, input.chainId, input.price);
  if (failed !== null) return failed;
  if (input.score.status !== 'SCORED') {
    const fields = input.score.missing.map((item) => `${item.field} (${item.status})`).join(', ');
    return {
      kind: 'liquidation',
      id: input.id,
      label: input.label,
      chainId: input.chainId,
      status: 'UNSCORED',
      expectedPayoutUsd: null,
      score: null,
      reason: `UNSCORED: ${input.score.missing.length} read(s) missing or failed: ${fields}`,
      priceSource: input.price.source,
      rule: 'score.unscored',
      reads: [input.score.missing.map((item) => `${item.field}:${item.status}`).join(',')],
    };
  }
  if (typeof input.plannedNetUsd !== 'number' || !Number.isFinite(input.plannedNetUsd)) {
    return {
      kind: 'liquidation',
      id: input.id,
      label: input.label,
      chainId: input.chainId,
      status: 'FAILED',
      expectedPayoutUsd: null,
      score: input.score.score,
      reason: 'planned net USD is not a read number; refusing to rank on a failed net read',
      priceSource: input.price.source,
      rule: 'net.not_read',
      reads: [`score:${input.score.score}`, `price:${input.price.source}`],
    };
  }
  if (input.plannedNetUsd <= 0) {
    return {
      kind: 'liquidation',
      id: input.id,
      label: input.label,
      chainId: input.chainId,
      status: 'BLOCKED',
      expectedPayoutUsd: null,
      score: input.score.score,
      reason: `net $${input.plannedNetUsd.toFixed(2)} USD after gas, flash and swap is zero or below the zero line`,
      priceSource: input.price.source,
      rule: 'zero-line',
      reads: [`score:${input.score.score}`, `price:${input.price.source}`],
    };
  }
  return {
    kind: 'liquidation',
    id: input.id,
    label: input.label,
    chainId: input.chainId,
    status: 'READY',
    expectedPayoutUsd: roundPayout(input.plannedNetUsd),
    score: input.score.score,
    reason: `net $${input.plannedNetUsd.toFixed(2)} USD at score ${input.score.score.toFixed(1)}; read-only candidate, no send`,
    priceSource: input.price.source,
    rule: null,
    reads: [`score:${input.score.score}`, `price:${input.price.source}:${input.price.usd}`],
  };
}

/** A replayed route: READY only when replayVerdict allows it and the fresh net is positive. */
export function replayRoute(input: ReplayRouteInput): MoneyRoute {
  const label = input.label ?? (input.route.label || input.route.key);
  const failed = priceGateFailure('replay', input.id, label, input.route.chainId, input.price);
  if (failed !== null) return failed;
  const verdict = replayVerdict({
    route: input.route,
    quote: input.quote,
    policy: input.policy,
    state: input.state,
    now: input.now,
  });
  const reads = [
    `replay:${verdict.replay ? 'allowed' : verdict.rule}`,
    `price:${input.price.source}:${input.price.usd}`,
    `quote:${input.quote.quoteId ?? 'no id'} at ${input.quote.readAt ?? 'no readAt'}`,
  ];
  if (!verdict.replay) {
    return {
      kind: 'replay',
      id: input.id,
      label,
      chainId: input.route.chainId,
      status: 'BLOCKED',
      expectedPayoutUsd: null,
      score: null,
      reason: `replay refused by ${verdict.rule}: ${verdict.reason}`,
      priceSource: input.price.source,
      rule: verdict.rule,
      reads,
    };
  }
  if (!isPositiveFinite(input.quote.netUsd)) {
    return {
      kind: 'replay',
      id: input.id,
      label,
      chainId: input.route.chainId,
      status: 'BLOCKED',
      expectedPayoutUsd: null,
      score: null,
      reason: `fresh quote net $${input.quote.netUsd.toFixed(2)} USD is zero or below the zero line`,
      priceSource: input.price.source,
      rule: 'zero-line',
      reads,
    };
  }
  return {
    kind: 'replay',
    id: input.id,
    label,
    chainId: input.route.chainId,
    status: 'READY',
    expectedPayoutUsd: roundPayout(input.quote.netUsd),
    score: null,
    reason: `replay fresh net $${input.quote.netUsd.toFixed(2)} USD passes the policy; re-read the position and quote before every replay`,
    priceSource: input.price.source,
    rule: null,
    reads,
  };
}

/** An arbitrage candidate: READY only when the optimal size is uncapped, positive and priced. */
export function arbitrageRoute(input: ArbitrageRouteInput): MoneyRoute {
  const failed = priceGateFailure('arbitrage', input.id, input.label, input.chainId, input.price);
  if (failed !== null) return failed;
  const size = input.optimalSize;
  if (!size.ok) {
    return {
      kind: 'arbitrage',
      id: input.id,
      label: input.label,
      chainId: input.chainId,
      status: 'FAILED',
      expectedPayoutUsd: null,
      score: null,
      reason: `optimal size FAILED: ${size.reason}`,
      priceSource: input.price.source,
      rule: 'arb.failed',
      reads: [`price:${input.price.source}:${input.price.usd}`],
    };
  }
  const reads = [
    `arb:${size.verdict} loanUsd=${size.loanUsd} loanRaw=${size.loanRaw.toString()} capUsd=${size.capUsd === null ? 'none' : String(size.capUsd)}`,
    `price:${input.price.source}:${input.price.usd}`,
  ];
  if (size.verdict !== 'optimal') {
    return {
      kind: 'arbitrage',
      id: input.id,
      label: input.label,
      chainId: input.chainId,
      status: 'BLOCKED',
      expectedPayoutUsd: null,
      score: null,
      reason: `capped at $${size.capUsd === null ? 'unknown' : size.capUsd.toFixed(2)}: the argmax is at or above a safety cap, so it is not reported optimal`,
      priceSource: input.price.source,
      rule: 'arb.capped',
      reads,
    };
  }
  if (!size.isArbitrage || !isPositiveFinite(size.netUsd)) {
    return {
      kind: 'arbitrage',
      id: input.id,
      label: input.label,
      chainId: input.chainId,
      status: 'BLOCKED',
      expectedPayoutUsd: null,
      score: null,
      reason: `DOES NOT CLEAR: net $${Number.isFinite(size.netUsd) ? size.netUsd.toFixed(2) : 'invalid'} USD at L* $${size.loanUsd.toFixed(2)} is zero or below`,
      priceSource: input.price.source,
      rule: 'arb.zero-line',
      reads,
    };
  }
  return {
    kind: 'arbitrage',
    id: input.id,
    label: input.label,
    chainId: input.chainId,
    status: 'READY',
    expectedPayoutUsd: roundPayout(size.netUsd),
    score: null,
    reason: `arbitrage net $${size.netUsd.toFixed(2)} USD at optimal L* $${size.loanUsd.toFixed(2)}; read-only candidate, no send`,
    priceSource: input.price.source,
    rule: null,
    reads,
  };
}

/** READY routes with a positive payout, highest expected payout first; score breaks ties. */
export function rankReadyRoutes(routes: readonly MoneyRoute[]): MoneyRoute[] {
  return routes
    .filter((route) => route.status === 'READY' && isPositiveFinite(route.expectedPayoutUsd))
    .slice()
    .sort((a, b) => {
      const payoutDiff = (b.expectedPayoutUsd ?? 0) - (a.expectedPayoutUsd ?? 0);
      if (payoutDiff !== 0) return payoutDiff;
      const scoreDiff = (b.score ?? -1) - (a.score ?? -1);
      if (scoreDiff !== 0) return scoreDiff;
      return a.id.localeCompare(b.id);
    });
}

export function selectBestRoute(routes: readonly MoneyRoute[]): MoneyRoute | null {
  return rankReadyRoutes(routes)[0] ?? null;
}
