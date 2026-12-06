/**
 * Timing and location policy for the head-start measurement.
 *
 * Three clocks meet in this measurement and they are not interchangeable:
 *
 *   - the **wall clock** (`Date.now()`) labels when a line was written, and it
 *     can step under NTP. It is never used to measure a duration or to schedule
 *     the next sweep;
 *   - the **monotonic clock** (`performance.now()`) measures durations and
 *     intervals. It cannot jump, so an NTP correction cannot add a sweep or
 *     skip one;
 *   - **chain time** (a block's `timestamp`) locates the evidence: an
 *     observation is dated by the block that was head when its reads finished,
 *     a liquidation by its own block, and the head start in milliseconds is the
 *     difference between those two block timestamps.
 *
 * A position is only recorded as liquidatable if the block it is pinned to was
 * still fresh when the read finished (`maxObservationLagMs`). A stale read is
 * not evidence that the keeper knew anything at that block, so it is counted
 * as a stale observation instead of being graded.
 *
 * No chain access and no filesystem access: this module is pure, so the policy
 * is testable without a node.
 */

export const TIMING = {
  /** Base seals a block every 200 ms (docs.base.org); used only to sanity-check spans. */
  blockTimeMs: 200,
  /** A local clock this far from the newest block's seal time is suspect. */
  maxClockSkewMs: 2_500,
  /** A block older than this at read time is too stale to date an observation. */
  maxObservationLagMs: 4_000,
  /** How often the event log is polled, in milliseconds. */
  eventPollMs: 1_000,
  /** Cap on retained head-start samples in the checkpoint. */
  sampleCap: 5_000,
} as const;

/** The only clock durations are measured with: immune to NTP steps. */
export function monotonicNowMs(): number {
  return performance.now();
}

/**
 * Local clock minus the newest block's seal time.
 *
 * Positive means the local clock is ahead of the chain; negative means it is
 * behind. Either direction beyond `maxClockSkewMs` makes the wall-clock labels
 * of this chunk unreliable, even though durations (monotonic) stay correct.
 */
export function clockSkewMs(localNowMs: number, blockTimestampSec: number): number {
  return Math.round(localNowMs - blockTimestampSec * 1_000);
}

/**
 * Whether a block can still date an observation at the moment the read ended.
 *
 * `localNowMs` is sampled after the sweep, `blockTimestampSec` is the timestamp
 * of the block that was head then. The comparison is against an absolute
 * difference so a clock behind the chain is caught too.
 */
export function observationStaleness(input: {
  localNowMs: number;
  blockTimestampSec: number;
}): { stale: boolean; ageMs: number } {
  const ageMs = Math.round(input.localNowMs - input.blockTimestampSec * 1_000);
  return { stale: Math.abs(ageMs) > TIMING.maxObservationLagMs, ageMs };
}

/**
 * Head start in milliseconds between two block timestamps.
 *
 * Block timestamps are whole seconds, so the result is a multiple of 1 000 ms
 * even though Base seals every ~200 ms; `headStartBlocks` in the verdict is the
 * finer measure. `null` when either timestamp is missing or when the event appears to predate
 * the observation (a negative lead is a clock/ordering anomaly, not a head
 * start, and must not be reported as one).
 */
export function headStartMs(
  observedBlockTsSec: number | undefined,
  eventBlockTsSec: number | undefined,
): number | null {
  if (observedBlockTsSec === undefined || eventBlockTsSec === undefined) return null;
  const delta = Math.round((eventBlockTsSec - observedBlockTsSec) * 1_000);
  return delta >= 0 ? delta : null;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const high = sorted[mid] ?? 0;
  if (sorted.length % 2 === 1) return high;
  const low = sorted[mid - 1] ?? high;
  return Math.round((low + high) / 2);
}

/** The millisecond head-start distribution reported in the summary. */
export function leadStats(values: readonly number[]): { n: number; min: number; median: number; max: number } | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return {
    n: sorted.length,
    min: sorted[0] ?? 0,
    median: median(sorted),
    max: sorted[sorted.length - 1] ?? 0,
  };
}

/** Endpoint host only: a URL can carry a key in its path, a host cannot. */
export function hostOf(url: string | undefined): string | null {
  if (url === undefined) return null;
  try {
    return new URL(url).host;
  } catch {
    // strict: a string that is not a URL has no host; null is the answer, not a failure.
    return null;
  }
}
