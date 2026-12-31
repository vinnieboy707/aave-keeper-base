// PURPOSE: A rolling book per pool, updated from the swap stream instead of re-scanned.
/**
 * A rolling book per pool, updated from the swap stream instead of re-scanned.
 *
 * A snapshot answers "what did this pool do today". The keeper needs "what is it
 * doing now, compared with what it usually does", and that is a different shape:
 * a bounded event ring per pool, and four windows computed from it — 1 m, 5 m,
 * 1 h and 24 h. Every window reports the same seven numbers so they can be read
 * side by side:
 *
 * - swaps, volume and buy/sell imbalance;
 * - price velocity in bps per minute, and realised volatility in bps (the
 *   standard deviation of per-swap log returns, not of prices — prices trend,
 *   returns do not);
 * - how long since the last swap above the large-trade threshold, in blocks and
 *   in milliseconds.
 *
 * Two failure modes are first-class, because both would otherwise look like a
 * quiet pool:
 *
 * - **A gap in the stream.** If the newest event for a pool is older than a
 *   window, that window reports `swaps: 0` *and* a `gapMs`, so a silent RPC is
 *   not mistaken for a silent pool.
 * - **A venue that stopped.** `lastEventAt` and `gapMs` are reported even when a
 *   window has data, so a feed that stops mid-window shows as a growing gap
 *   rather than as falling activity.
 *
 * Memory is bounded on purpose: at most `MAX_EVENTS_PER_POOL` events per pool and
 * `MAX_POOLS` pools, oldest pruned first. At the defaults (512 events, 128 pools,
 * ~120 bytes per serialized event) the book is at most ~65k events, roughly 8 MB
 * of heap and a state file of the same order. A book that grows with traffic is a
 * memory leak with good manners.
 */
export const WINDOW_MS = {
  '1m': 60_000,
  '5m': 300_000,
  '1h': 3_600_000,
  '24h': 86_400_000,
} as const;

export type WindowKey = keyof typeof WINDOW_MS;

export const WINDOW_KEYS: readonly WindowKey[] = ['1m', '5m', '1h', '24h'];

export const MAX_EVENTS_PER_POOL = 512;
export const MAX_POOLS = 128;

/** A swap is "large" at or above this notional, in USD. */
export const LARGE_SWAP_USD = 100;

export interface PoolEvent {
  /** Milliseconds. */
  at: number;
  /** Block the swap landed in, for "blocks since the last large swap". */
  block: number;
  /** Price of the pair in a WAD-scaled number, comparable across pools on the pair. */
  priceWad: number;
  /** Notional in USD. */
  amountUsd: number;
  /** +1 when the taker bought the base asset, −1 when it sold. */
  side: 1 | -1;
  /** `tx.from`, when known; used to spot the addresses that win these races. */
  trader?: string;
}

export interface WindowStats {
  windowMs: number;
  swaps: number;
  volumeUsd: number;
  /** |buy − sell| / volume, 0 = perfectly two-sided. */
  imbalance: number;
  /** Signed bps per minute across the window, from the first to the last trade. */
  priceVelocityBpsPerMin: number;
  /** Standard deviation of per-swap log returns, in bps. */
  volatilityBps: number;
  /** Blocks since the last swap at or above LARGE_SWAP_USD, within this window. */
  blocksSinceLargeSwap?: number;
  /** Milliseconds since the newest event in this window, or undefined when empty. */
  gapMs?: number;
}

export interface PoolSnapshot {
  poolId: string;
  lastEventAt?: number;
  lastBlock?: number;
  events: number;
  windows: Record<WindowKey, WindowStats>;
}

export interface SerializedBook {
  version: 1;
  pools: Record<string, PoolEvent[]>;
}

function emptyWindow(windowMs: number): WindowStats {
  return { windowMs, swaps: 0, volumeUsd: 0, imbalance: 0, priceVelocityBpsPerMin: 0, volatilityBps: 0 };
}

export class PoolBook {
  private readonly pools = new Map<string, PoolEvent[]>();

  observe(poolId: string, event: PoolEvent): void {
    if (!Number.isFinite(event.at) || !Number.isFinite(event.priceWad) || event.priceWad <= 0) return;
    if (!(event.amountUsd >= 0)) return;

    let events = this.pools.get(poolId);
    if (events === undefined) {
      if (this.pools.size >= MAX_POOLS) this.evictOldestPool();
      events = [];
      this.pools.set(poolId, events);
    }
    // Out-of-order arrivals are placed by time so every window sees a sorted
    // stream; duplicates (a replayed block) are dropped rather than counted twice.
    const last = events[events.length - 1];
    if (last !== undefined && (event.at < last.at || (event.at === last.at && event.block === last.block))) {
      const duplicate = events.some((existing) => existing.at === event.at && existing.block === event.block);
      if (duplicate) return;
      events.push(event);
      events.sort((a, b) => a.at - b.at || a.block - b.block);
    } else {
      events.push(event);
    }
    if (events.length > MAX_EVENTS_PER_POOL) events.splice(0, events.length - MAX_EVENTS_PER_POOL);
  }

  private evictOldestPool(): void {
    let oldestId: string | undefined;
    let oldestAt = Number.POSITIVE_INFINITY;
    for (const [id, events] of this.pools) {
      const last = events[events.length - 1];
      const at = last?.at ?? 0;
      if (at < oldestAt) {
        oldestAt = at;
        oldestId = id;
      }
    }
    if (oldestId !== undefined) this.pools.delete(oldestId);
  }

  /** Drops events older than `now − 24 h`, so a quiet pool does not pin memory. */
  prune(now: number): void {
    const cutoff = now - WINDOW_MS['24h'];
    for (const [id, events] of this.pools) {
      const kept = events.filter((event) => event.at >= cutoff);
      if (kept.length === 0) this.pools.delete(id);
      else if (kept.length !== events.length) this.pools.set(id, kept);
    }
  }

  snapshot(poolId: string, now: number, currentBlock?: number): PoolSnapshot {
    const events = this.pools.get(poolId) ?? [];
    const windows = {} as Record<WindowKey, WindowStats>;
    for (const key of WINDOW_KEYS) windows[key] = this.window(events, now, WINDOW_MS[key], currentBlock);
    const last = events[events.length - 1];
    return {
      poolId,
      lastEventAt: last?.at,
      lastBlock: last?.block,
      events: events.length,
      windows,
    };
  }

  private window(events: readonly PoolEvent[], now: number, windowMs: number, currentBlock?: number): WindowStats {
    const start = now - windowMs;
    const inWindow = events.filter((event) => event.at >= start);
    if (inWindow.length === 0) {
      const last = events[events.length - 1];
      const empty = emptyWindow(windowMs);
      if (last !== undefined) empty.gapMs = Math.max(0, now - last.at);
      return empty;
    }

    const first = inWindow[0];
    const last = inWindow[inWindow.length - 1];
    if (first === undefined || last === undefined) return emptyWindow(windowMs);

    let buy = 0;
    let sell = 0;
    let volume = 0;
    let largeBlock: number | undefined;
    for (const event of inWindow) {
      volume += event.amountUsd;
      if (event.side > 0) buy += event.amountUsd;
      else sell += event.amountUsd;
      if (event.amountUsd >= LARGE_SWAP_USD) largeBlock = event.block;
    }

    const returns: number[] = [];
    for (let index = 1; index < inWindow.length; index += 1) {
      const previous = inWindow[index - 1];
      const current = inWindow[index];
      if (previous === undefined || current === undefined) continue;
      if (previous.priceWad <= 0 || current.priceWad <= 0) continue;
      returns.push(Math.log(current.priceWad / previous.priceWad));
    }
    const mean = returns.length === 0 ? 0 : returns.reduce((sum, value) => sum + value, 0) / returns.length;
    const variance =
      returns.length < 2 ? 0 : returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (returns.length - 1);
    const volatilityBps = Math.sqrt(Math.max(0, variance)) * 10_000;

    const minutes = (last.at - first.at) / 60_000;
    const priceVelocityBpsPerMin =
      minutes > 0 && first.priceWad > 0 ? (Math.log(last.priceWad / first.priceWad) * 10_000) / minutes : 0;

    return {
      windowMs,
      swaps: inWindow.length,
      volumeUsd: volume,
      imbalance: volume > 0 ? Math.abs(buy - sell) / volume : 0,
      priceVelocityBpsPerMin: Number(priceVelocityBpsPerMin.toFixed(2)),
      volatilityBps: Number(volatilityBps.toFixed(2)),
      blocksSinceLargeSwap: largeBlock === undefined ? undefined : currentBlock === undefined ? undefined : Math.max(0, currentBlock - largeBlock),
      gapMs: Math.max(0, now - last.at),
    };
  }

  poolIds(): string[] {
    return [...this.pools.keys()];
  }

  get size(): number {
    let total = 0;
    for (const events of this.pools.values()) total += events.length;
    return total;
  }

  toJSON(now: number): SerializedBook {
    this.prune(now);
    const pools: Record<string, PoolEvent[]> = {};
    for (const [id, events] of this.pools) pools[id] = events;
    return { version: 1, pools };
  }

  static fromJSON(stored: unknown): PoolBook {
    if (stored === null || typeof stored !== 'object') throw new Error('pool book is not an object');
    const raw = stored as SerializedBook;
    if (raw.version !== 1) throw new Error(`unsupported pool book version: ${String(raw.version)}`);
    const book = new PoolBook();
    for (const [id, events] of Object.entries(raw.pools ?? {})) {
      for (const event of events) {
        book.observe(id, {
          at: event.at,
          block: event.block,
          priceWad: event.priceWad,
          amountUsd: event.amountUsd,
          side: event.side === -1 ? -1 : 1,
          ...(event.trader === undefined ? {} : { trader: event.trader }),
        });
      }
    }
    return book;
  }
}
