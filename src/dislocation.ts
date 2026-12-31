// PURPOSE: Is a gap a dislocation, or is it just what this pair does?.
/**
 * Is a gap a dislocation, or is it just what this pair does?
 *
 * A 10 bps spread between two venues means nothing on its own. If the pair has
 * sat 10 bps apart all day, the gap is the market; if it normally sits at 1 bps
 * with a 0.3 bps standard deviation, 10 bps is a three-sigma event worth acting
 * on. So the signal is a **z-score against the pair's own recent distribution**,
 * and it is gated twice: once by its own statistics (enough samples, a real
 * standard deviation, a fresh last observation) and once by money (the edge must
 * exceed the cost gate in bps).
 *
 * The failure modes are all named, because each one otherwise looks like a
 * signal:
 *
 * - **warming** — fewer samples than the minimum; a book that just started has
 *   no "usual", and a z-score against two points is noise with a decimal.
 * - **stale-venue** — the spread has not updated recently. One venue going quiet
 *   narrows or widens the spread for reasons that have nothing to do with price.
 * - **noise** — the standard deviation is below the floor (a pair that never
 *   moves has no meaningful z), or the z is inside the threshold.
 * - **edge-below-cost** — a three-sigma dislocation that is smaller than the fees
 *   and gas it takes to capture.
 *
 * Memory: a fixed ring of at most `MAX_SPREAD_SAMPLES` points per pair. At 240
 * points and 128 pairs that is ~31k points, under 3 MB of heap.
 */
import { WINDOW_MS, type PoolSnapshot, type WindowStats } from './pool-book.js';

/** |z| at or above this is a dislocation. Three is the usual starting point. */
export const DISLOCATION_Z = 3;

/** Below this many observations there is no distribution to compare against. */
export const MIN_SPREAD_SAMPLES = 30;

/** A standard deviation under this (bps) cannot produce a meaningful z-score. */
export const MIN_SPREAD_STD_BPS = 2;

/** A spread older than this is not a live signal, whatever its z. */
export const SPREAD_STALE_MS = 5 * 60_000;

export const MAX_SPREAD_SAMPLES = 240;
export const MAX_SPREAD_PAIRS = 128;

/** Observations kept per pair, spanning at most 24 h. */
export interface SpreadPoint {
  at: number;
  spreadBps: number;
}

export type SpreadState = 'warming' | 'stale-venue' | 'noise' | 'dislocated';

export interface SpreadStats {
  state: SpreadState;
  samples: number;
  meanBps: number;
  stdBps: number;
  /** Undefined while warming. */
  z?: number;
  lastAt?: number;
  gapMs?: number;
  reason: string;
}

export class SpreadBook {
  private readonly pairs = new Map<string, SpreadPoint[]>();

  observe(pair: string, point: SpreadPoint): void {
    if (!Number.isFinite(point.spreadBps) || !Number.isFinite(point.at)) return;
    let points = this.pairs.get(pair);
    if (points === undefined) {
      if (this.pairs.size >= MAX_SPREAD_PAIRS) {
        // Evict the pair with the oldest observation: the least likely to be live.
        let oldest: string | undefined;
        let oldestAt = Number.POSITIVE_INFINITY;
        for (const [id, series] of this.pairs) {
          const at = series[series.length - 1]?.at ?? 0;
          if (at < oldestAt) {
            oldestAt = at;
            oldest = id;
          }
        }
        if (oldest !== undefined) this.pairs.delete(oldest);
      }
      points = [];
      this.pairs.set(pair, points);
    }
    points.push(point);
    if (points.length > MAX_SPREAD_SAMPLES) points.splice(0, points.length - MAX_SPREAD_SAMPLES);
  }

  prune(now: number): void {
    const cutoff = now - WINDOW_MS['24h'];
    for (const [pair, points] of this.pairs) {
      const kept = points.filter((point) => point.at >= cutoff);
      if (kept.length === 0) this.pairs.delete(pair);
      else if (kept.length !== points.length) this.pairs.set(pair, kept);
    }
  }

  stats(pair: string, now: number, options: { zThreshold?: number; maxAgeMs?: number } = {}): SpreadStats {
    const points = this.pairs.get(pair) ?? [];
    const last = points[points.length - 1];
    if (last === undefined) {
      return { state: 'warming', samples: 0, meanBps: 0, stdBps: 0, reason: 'no observations for this pair' };
    }
    const maxAgeMs = options.maxAgeMs ?? SPREAD_STALE_MS;
    const gapMs = Math.max(0, now - last.at);
    if (gapMs > maxAgeMs) {
      return {
        state: 'stale-venue',
        samples: points.length,
        meanBps: 0,
        stdBps: 0,
        lastAt: last.at,
        gapMs,
        reason: `last spread observation is ${Math.round(gapMs / 1000)}s old; a quiet venue is not a dislocation`,
      };
    }
    if (points.length < MIN_SPREAD_SAMPLES) {
      return {
        state: 'warming',
        samples: points.length,
        meanBps: 0,
        stdBps: 0,
        lastAt: last.at,
        gapMs,
        reason: `${points.length} observations, need ${MIN_SPREAD_SAMPLES} before a z-score means anything`,
      };
    }

    const values = points.map((point) => point.spreadBps);
    const meanBps = values.reduce((sum, value) => sum + value, 0) / values.length;
    const variance = values.reduce((sum, value) => sum + (value - meanBps) ** 2, 0) / (values.length - 1);
    const stdBps = Math.sqrt(Math.max(0, variance));
    const zThreshold = options.zThreshold ?? DISLOCATION_Z;

    if (stdBps < MIN_SPREAD_STD_BPS) {
      return {
        state: 'noise',
        samples: points.length,
        meanBps: Number(meanBps.toFixed(2)),
        stdBps: Number(stdBps.toFixed(2)),
        lastAt: last.at,
        gapMs,
        reason: `spread standard deviation ${stdBps.toFixed(2)} bps is below the ${MIN_SPREAD_STD_BPS} bps floor`,
      };
    }

    const z = (last.spreadBps - meanBps) / stdBps;
    if (Math.abs(z) < zThreshold) {
      return {
        state: 'noise',
        samples: points.length,
        meanBps: Number(meanBps.toFixed(2)),
        stdBps: Number(stdBps.toFixed(2)),
        z: Number(z.toFixed(2)),
        lastAt: last.at,
        gapMs,
        reason: `z ${z.toFixed(2)} is inside the ±${zThreshold} threshold`,
      };
    }

    return {
      state: 'dislocated',
      samples: points.length,
      meanBps: Number(meanBps.toFixed(2)),
      stdBps: Number(stdBps.toFixed(2)),
      z: Number(z.toFixed(2)),
      lastAt: last.at,
      gapMs,
      reason: `spread ${last.spreadBps.toFixed(2)} bps is ${z.toFixed(2)}σ from a ${meanBps.toFixed(2)} bps mean`,
    };
  }

  get size(): number {
    let total = 0;
    for (const points of this.pairs.values()) total += points.length;
    return total;
  }
}

export interface SignalVerdict {
  /** The signal fired. */
  fire: boolean;
  rule: string;
  reason: string;
  /** Expected edge after the cost gate, in bps. */
  edgeBps?: number;
}

/**
 * The dislocation signal, gated by money. `spreadBps` is the current signed
 * spread of the pair; the cost is what it takes to capture it (flash fee, pool
 * fee, slippage, gas), all in bps of the notional.
 */
export function dislocationSignal(input: {
  stats: SpreadStats;
  currentSpreadBps: number;
  costBps: number;
}): SignalVerdict {
  if (input.stats.state !== 'dislocated') {
    return { fire: false, rule: input.stats.state, reason: input.stats.reason };
  }
  const edgeBps = Math.abs(input.currentSpreadBps) - input.costBps;
  if (edgeBps <= 0) {
    return {
      fire: false,
      rule: 'edge-below-cost',
      reason: `dislocation ${Math.abs(input.currentSpreadBps).toFixed(2)} bps does not cover ${input.costBps.toFixed(2)} bps of cost`,
      edgeBps,
    };
  }
  return {
    fire: true,
    rule: 'dislocated',
    reason: input.stats.reason,
    edgeBps,
  };
}

/**
 * The pool book signal: a pool is worth routing through when it is **busy enough
 * to price a trade and quiet enough that nobody else is mining it**. Concretely,
 * over the 5 m window: at least three swaps, at least ten large trades' worth of
 * volume, two-sided flow (imbalance at most 0.8), and a live feed (last swap
 * within a minute). The 24 h window supplies the "quiet enough": at most 20
 * swaps an hour on average.
 */
export function bookSignal(snapshot: PoolSnapshot, now: number): SignalVerdict {
  const short: WindowStats | undefined = snapshot.windows['5m'];
  const day: WindowStats | undefined = snapshot.windows['24h'];
  if (short === undefined || day === undefined) {
    return { fire: false, rule: 'no-window', reason: 'book has no 5m/24h window' };
  }
  // Checked before activity: a feed that stopped looks exactly like a pool that
  // went quiet, and only the timestamp distinguishes them.
  const age = snapshot.lastEventAt === undefined ? Number.POSITIVE_INFINITY : Math.max(0, now - snapshot.lastEventAt);
  if (age > 60_000) {
    return { fire: false, rule: 'stale-feed', reason: `last swap ${Math.round(age / 1000)}s ago` };
  }
  if (short.swaps < 3) {
    return { fire: false, rule: 'too-few-swaps', reason: `${short.swaps} swaps in 5m` };
  }
  if (short.volumeUsd < 1_000) {
    return { fire: false, rule: 'thin-volume', reason: `$${Math.round(short.volumeUsd)} in 5m` };
  }
  if (short.imbalance > 0.8) {
    return {
      fire: false,
      rule: 'one-sided',
      reason: `imbalance ${short.imbalance.toFixed(2)}: one taker is moving this pool`,
    };
  }
  const dayRate = Math.max(0, day.swaps) / (WINDOW_MS['24h'] / 3_600_000);
  if (dayRate > 20) {
    return { fire: false, rule: 'pool-contested', reason: `${dayRate.toFixed(1)} swaps/hour over 24h` };
  }
  return {
    fire: true,
    rule: 'quiet-and-liquid',
    reason: `${short.swaps} swaps and $${Math.round(short.volumeUsd)} in 5m, ${dayRate.toFixed(1)} swaps/hour over 24h`,
  };
}
