// PURPOSE: The latency of a send, as a number rather than an adjective.
/**
 * The latency of a send, as a number rather than an adjective.
 *
 * "Fast" is not a measurement. The keeper records one sample per send attempt:
 * the moment the block that carried the trigger arrived, and the moment the
 * endpoint accepted the raw transaction. The difference is the number that
 * decides whether a 125 ms Arbitrum round is winnable.
 *
 * Two rules keep the sample honest:
 *
 * - **Both ends are wall clock.** `Date.now()` can step under NTP, so a sample
 *   whose end precedes its start is refused by name instead of being recorded as
 *   a negative latency.
 * - **Percentiles, not averages.** A mean hides the tail, and the tail is what
 *   loses a round: one 300 ms send among twenty fast ones is the one that lands
 *   second.
 *
 * This module is pure. The recording and the printing live in `scripts/latency.ts`.
 */
import type { Chain } from './rounds.js';

export type LatencyRefusal = 'missing_timestamp' | 'clock_went_backwards';

export interface SendTiming {
  readonly chain: Chain;
  /** When the block that carried the trigger was received, wall clock ms. */
  readonly blockReceivedAtMs: number;
  /** When the endpoint accepted the raw transaction, wall clock ms. */
  readonly acceptedAtMs: number;
}

export interface LatencySample {
  readonly chain: Chain;
  readonly blockReceivedAtMs: number;
  readonly acceptedAtMs: number;
  readonly ms: number;
}

export type LatencyResult = { ok: true; sample: LatencySample } | { ok: false; refusal: LatencyRefusal; reason: string };

/** One sample, or the reason it cannot be one. */
export function recordSendTiming(timing: SendTiming): LatencyResult {
  for (const value of [timing.blockReceivedAtMs, timing.acceptedAtMs]) {
    if (!Number.isFinite(value) || value <= 0) {
      return { ok: false, refusal: 'missing_timestamp', reason: `a wall-clock timestamp is missing or not finite (${value})` };
    }
  }
  const ms = timing.acceptedAtMs - timing.blockReceivedAtMs;
  if (ms < 0) {
    return {
      ok: false,
      refusal: 'clock_went_backwards',
      reason: `the transaction was accepted ${-ms} ms before its block arrived; the clock stepped, so this is not a latency`,
    };
  }
  return {
    ok: true,
    sample: {
      chain: timing.chain,
      blockReceivedAtMs: timing.blockReceivedAtMs,
      acceptedAtMs: timing.acceptedAtMs,
      ms,
    },
  };
}

export interface Percentiles {
  readonly n: number;
  readonly p50: number | null;
  readonly p95: number | null;
  readonly min: number | null;
  readonly max: number | null;
}

/** Nearest-rank percentile with linear interpolation, on a copy. */
export function percentiles(values: readonly number[]): Percentiles {
  const sorted = values.filter((value) => Number.isFinite(value)).slice().sort((a, b) => a - b);
  if (sorted.length === 0) return { n: 0, p50: null, p95: null, min: null, max: null };
  const at = (fraction: number): number => {
    const position = (sorted.length - 1) * fraction;
    const lower = Math.floor(position);
    const upper = Math.ceil(position);
    const low = sorted[lower] ?? 0;
    const high = sorted[upper] ?? low;
    return low + (high - low) * (position - lower);
  };
  return {
    n: sorted.length,
    p50: at(0.5),
    p95: at(0.95),
    min: sorted[0] ?? null,
    max: sorted[sorted.length - 1] ?? null,
  };
}

/**
 * The threshold a send must meet to be inside one ordering unit: 125 ms on
 * Arbitrum, one Base block on Base. The p95 is compared, not the p50: the slow
 * fifth is the round that is lost.
 */
export function latencyVerdict(samples: readonly number[], thresholdMs: number): {
  ok: boolean;
  stats: Percentiles;
  thresholdMs: number;
  reason: string;
} {
  const stats = percentiles(samples);
  if (stats.p95 === null) {
    return { ok: false, stats, thresholdMs, reason: 'no samples, so nothing is measured yet' };
  }
  const ok = stats.p95 <= thresholdMs;
  return {
    ok,
    stats,
    thresholdMs,
    reason: ok
      ? `p95 ${stats.p95.toFixed(1)} ms is inside the ${thresholdMs} ms unit`
      : `p95 ${stats.p95.toFixed(1)} ms exceeds the ${thresholdMs} ms unit, so one send in twenty arrives late`,
  };
}
