// PURPOSE: A per-pool swap feed for the pools the ranking surfaced, instead of a scan.
/**
 * A per-pool swap feed for the pools the ranking surfaced, instead of a scan.
 *
 * The scan is a measurement taken at intervals; this is the same measurement
 * taken continuously, from the pool's own event stream, and it is what the
 * rolling book (`PoolBook`) and the spread z-score (`SpreadBook`) were built to
 * consume. The transport is injected, so the reconnect logic, the staleness
 * arithmetic and the health line are testable offline with no network.
 *
 * Reconnection is per pool and exponential: a subscription that throws is not
 * dropped, it is retried on a backoff that doubles to a ceiling, and the pool is
 * reported as `degraded` until an event arrives. A pool that simply stops
 * producing events is `stale` after `staleMs` — a silent venue and a quiet one
 * look identical, so the health line says how long the silence has lasted.
 */
import { bookSignal, dislocationSignal, SpreadBook, type SignalVerdict } from './dislocation.js';
import { PoolBook, type PoolSnapshot } from './pool-book.js';

export interface FeedToken {
  address: string;
  decimals: number;
}

export interface FeedPool {
  id: string;
  address: string;
  venue: 'uniswap-v3' | 'uniswap-v4';
  /** The pair's two tokens, in the venue's own order. */
  token0: FeedToken;
  token1: FeedToken;
}

export interface DecodedSwap {
  poolId: string;
  block: number;
  txHash: string;
  amount0: bigint;
  amount1: bigint;
  sqrtPriceX96: bigint;
}

export interface FeedHandlers {
  onSwap(swap: DecodedSwap): void;
  onError?(error: Error): void;
}

export type Subscribe = (pool: FeedPool, handlers: FeedHandlers) => () => void;

export interface FeedOptions {
  pools: FeedPool[];
  subscribe: Subscribe;
  now?: () => number;
  backoffMs?: readonly number[];
  staleMs?: number;
  onHealth?: (health: FeedHealth) => void;
}

export interface FeedHealth {
  pools: number;
  events: number;
  spreadPoints: number;
  stalestMs: number;
  stalePools: string[];
  degradedPools: string[];
  state: 'ok' | 'degraded' | 'stale';
  line: string;
}

interface PoolState {
  pool: FeedPool;
  unsubscribe?: () => void;
  attempts: number;
  reconnects: number;
  lastEventAt?: number;
  lastError?: string;
  timer?: ReturnType<typeof setTimeout>;
  stopped: boolean;
}

export const DEFAULT_BACKOFF_MS = [250, 500, 1_000, 2_000, 4_000, 8_000, 30_000] as const;
export const DEFAULT_STALE_MS = 60_000;

/** sqrtPriceX96 to a WAD price of token0 in token1. */
function feedPriceWad(sqrtPriceX96: bigint, decimals0: number, decimals1: number): number {
  if (sqrtPriceX96 === 0n) return 0;
  const ratio = Number(sqrtPriceX96) / 2 ** 96;
  return ratio * ratio * 10 ** (decimals0 - decimals1);
}

function short(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export class EventFeed {
  private readonly states = new Map<string, PoolState>();
  private readonly book = new PoolBook();
  private readonly spreads = new SpreadBook();
  private readonly now: () => number;
  private readonly backoff: readonly number[];
  private readonly staleMs: number;
  private readonly onHealth?: (health: FeedHealth) => void;
  private events = 0;
  private running = false;

  constructor(private readonly options: FeedOptions) {
    const now = options.now ?? Date.now;
    this.now = now;
    this.backoff = options.backoffMs ?? DEFAULT_BACKOFF_MS;
    this.staleMs = options.staleMs ?? DEFAULT_STALE_MS;
    this.onHealth = options.onHealth;
    for (const pool of options.pools) this.states.set(pool.id, { pool, attempts: 0, reconnects: 0, stopped: false });
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    for (const state of this.states.values()) this.connect(state);
    this.emitHealth();
  }

  stop(): void {
    this.running = false;
    for (const state of this.states.values()) {
      state.stopped = true;
      if (state.timer !== undefined) clearTimeout(state.timer);
      state.unsubscribe?.();
    }
  }

  private connect(state: PoolState): void {
    if (!this.running || state.stopped) return;
    try {
      state.unsubscribe = this.options.subscribe(state.pool, {
        onSwap: (swap) => this.ingest(swap),
        onError: (error) => this.fail(state, error),
      });
      state.attempts = 0;
      state.lastError = undefined;
    } catch (error) {
      this.fail(state, error instanceof Error ? error : new Error(String(error)));
    }
  }

  private fail(state: PoolState, error: Error): void {
    if (!this.running || state.stopped) return;
    state.lastError = error.message;
    state.reconnects += 1;
    const delay = this.backoff[Math.min(state.attempts, this.backoff.length - 1)] ?? 30_000;
    state.attempts += 1;
    state.unsubscribe?.();
    state.unsubscribe = undefined;
    state.timer = setTimeout(() => {
      state.timer = undefined;
      this.connect(state);
    }, delay);
    state.timer.unref?.();
    this.emitHealth();
  }

  private ingest(swap: DecodedSwap): void {
    const state = this.states.get(swap.poolId);
    if (state === undefined) return;
    const priceWad = feedPriceWad(swap.sqrtPriceX96, state.pool.token0.decimals, state.pool.token1.decimals);
    if (!(priceWad > 0)) return;
    const at = this.now();
    this.book.observe(swap.poolId, {
      at,
      block: swap.block,
      priceWad,
      amountUsd: 0, // the feed carries prices, not a price oracle; the book weights by count
      side: swap.amount0 > 0n ? -1 : 1,
    });
    state.lastEventAt = at;
    state.lastError = undefined;
    state.attempts = 0;
    this.events += 1;
    this.emitHealth();
  }

  snapshot(poolId: string): PoolSnapshot {
    return this.book.snapshot(poolId, this.now());
  }

  signalFor(poolId: string): SignalVerdict {
    return bookSignal(this.snapshot(poolId), this.now());
  }

  dislocation(pair: string, costBps = 0): SignalVerdict {
    const stats = this.spreads.stats(pair, this.now());
    const last = stats.meanBps;
    return dislocationSignal({ stats, currentSpreadBps: last, costBps });
  }

  health(now = this.now()): FeedHealth {
    let stalest = 0;
    const stale: string[] = [];
    const degraded: string[] = [];
    for (const state of this.states.values()) {
      if (state.lastError !== undefined) degraded.push(state.pool.id);
      const silence = state.lastEventAt === undefined ? now : now - state.lastEventAt;
      if (state.lastEventAt !== undefined && silence > stalest) stalest = silence;
      if (state.lastEventAt !== undefined && silence > this.staleMs) stale.push(short(state.pool.address));
    }
    const state: FeedHealth['state'] = stale.length > 0 ? 'stale' : degraded.length > 0 ? 'degraded' : 'ok';
    const parts = [
      `feed ${state}: ${this.states.size} pools, ${this.events} events, stalest ${formatMs(stalest)}`,
    ];
    if (stale.length > 0) parts.push(`${stale.length} silent > ${Math.round(this.staleMs / 1000)}s (${stale.join(', ')})`);
    if (degraded.length > 0) parts.push(`${degraded.length} reconnecting`);
    return {
      pools: this.states.size,
      events: this.events,
      spreadPoints: this.spreads.size,
      stalestMs: stalest,
      stalePools: stale,
      degradedPools: degraded,
      state,
      line: parts.join('; '),
    };
  }

  private emitHealth(): void {
    this.onHealth?.(this.health());
  }
}

function formatMs(ms: number): string {
  if (ms < 1_000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1_000).toFixed(1)}s`;
  return `${(ms / 60_000).toFixed(1)}m`;
}
