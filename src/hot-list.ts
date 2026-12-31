// PURPOSE: Hot-list — keeper module. Its exported behavior is guarded by tests and by callers in src/.
/**
 * hot-list — keeper module. Its exported behavior is guarded by tests and by callers in src/.
 */
import { formatScaled, scaleThreshold } from './health-exact.js';
/**
 * One hot list, owned in one place.
 *
 * The keeper used to keep its own `Map` and publish a copy to the head trigger.
 * The trigger could read that list but could not add to it, so an account it saw
 * cross waited for the poller's next tick. This class is the single
 * writer-of-record: a sweep, a head read and an oracle read all push here, and
 * the keeper's fast pass reads exactly what they pushed.
 *
 * Every entry carries the block it was read at and the millisecond this host saw
 * it, because "hot" without a time is a guess about when it was true.
 *
 * Freshness is per source. A trigger entry is usable for the arm TTL: that is the
 * window in which a pre-signed payload is still worth sending. A sweep entry is
 * usable for one sweep interval, since the sweep is what refreshes it. An entry
 * past its window is never used, and says so in `stale`.
 *
 * An account a rival took at block N is never pushed by a read at block N or
 * earlier: the pool has already paid that debt, so a re-read of the same block is
 * re-reading a position that is gone.
 */
import type { Address } from 'viem';

export type HotSource = 'sweep' | 'head' | 'oracle' | 'pool' | 'price';

export interface HotEntry {
  user: Address;
  /** Health factor from the read that put it here; 0 when the read did not say. */
  healthFactor: number;
  /** The block the read was made at. */
  block: number;
  /** When this host saw it, milliseconds since the epoch. */
  at: number;
  source: HotSource;
}

/** How long an entry from each source stays usable. */
export interface HotFreshness {
  /** Trigger entries: the arm TTL, the life of a pre-signed payload. */
  armTtlMs: number;
  /** Sweep entries: refreshed by the next sweep, so one interval. */
  sweepMs: number;
}

function lower(user: Address): Address {
  return user.toLowerCase() as Address;
}

export class HotList {
  private readonly held = new Map<string, HotEntry>();
  private readonly takenAtBlock = new Map<string, number>();

  /** Adds or refreshes one entry. False when a rival already had it at this block. */
  push(entry: HotEntry): boolean {
    const user = lower(entry.user);
    const taken = this.takenAtBlock.get(user);
    if (taken !== undefined && taken >= entry.block) return false;
    const current = this.held.get(user);
    // Older news never overwrites newer news: a slow oracle read must not
    // replace a fresh head read with its own older health factor.
    if (current !== undefined && current.at > entry.at) return false;
    this.held.set(user, { ...entry, user });
    return true;
  }

  /** A read at `block` found `healthFactor`; the keeper's own pass says 'sweep'. */
  note(input: {
    user: Address;
    healthFactor: number;
    block: number;
    at: number;
    source: HotSource;
  }): boolean {
    return this.push(input);
  }

  /** A rival's `LiquidationCall` at `block`: the account is gone, not hot. */
  markTaken(user: Address, block: number): void {
    const key = lower(user);
    const seen = this.takenAtBlock.get(key);
    if (seen === undefined || block > seen) this.takenAtBlock.set(key, block);
    this.held.delete(key);
  }

  takenAt(user: Address): number | undefined {
    return this.takenAtBlock.get(lower(user));
  }

  /** True when a rival took this account at `block` or later. */
  taken(user: Address, block: number): boolean {
    const seen = this.takenAtBlock.get(lower(user));
    return seen !== undefined && seen >= block;
  }

  remove(user: Address): void {
    this.held.delete(lower(user));
  }

  /** Fresh entries only, closest to liquidation first. */
  entries(now: number, freshness: HotFreshness): HotEntry[] {
    const out: HotEntry[] = [];
    for (const entry of this.held.values()) {
      const ttl = entry.source === 'sweep' ? freshness.sweepMs : freshness.armTtlMs;
      if (now - entry.at > ttl) continue;
      out.push(entry);
    }
    return out.sort((a, b) => a.healthFactor - b.healthFactor || b.at - a.at);
  }

  users(now: number, freshness: HotFreshness): Address[] {
    return this.entries(now, freshness).map((entry) => entry.user);
  }

  /** Drops every entry past its window. Returns how many went. */
  prune(now: number, freshness: HotFreshness): number {
    const stale = [...this.held.values()].filter((entry) => {
      const ttl = entry.source === 'sweep' ? freshness.sweepMs : freshness.armTtlMs;
      return now - entry.at > ttl;
    });
    for (const entry of stale) this.held.delete(lower(entry.user));
    return stale.length;
  }

  get size(): number {
    return this.held.size;
  }

  /** For the tick log: held, usable now, and how many are stale right now. */
  stats(now: number, freshness: HotFreshness): { held: number; fresh: number; stale: number } {
    const fresh = this.entries(now, freshness).length;
    return { held: this.held.size, fresh, stale: this.held.size - fresh };
  }
}

/**
 * The accounts a head read says are at or below the arm threshold.
 *
 * Pure, and aligned by index with the users the read asked about: a failed row
 * is never a crossing, because a failed read is not a health factor of zero.
 */
export function crossedFromHead(input: {
  users: readonly Address[];
  rows: readonly { success: boolean; healthFactor: bigint }[];
  armHealthFactor: number;
}): { user: Address; healthFactor: number }[] {
  const out: { user: Address; healthFactor: number }[] = [];
  for (const [index, row] of input.rows.entries()) {
    const user = input.users[index];
    if (user === undefined) continue;
    if (!row.success) continue;
    const armRaw18 = scaleThreshold(String(input.armHealthFactor), 18);
    if (row.healthFactor <= armRaw18) {
      out.push({ user, healthFactor: parseFloat(formatScaled(row.healthFactor, 18)) });
    }
  }
  return out;
}

/**
 * A one-shot wake for the keeper's loop.
 *
 * The poller sleeps between passes. A trigger that pushes an account must not
 * wait out that sleep, so it wakes the loop and the loop reads the new entry at
 * once. A wake with no waiter is remembered, not lost.
 *
 * A wake carries its reason, because the loop does different work for each one:
 * a `head` was already read by the batched head multicall, so the loop only
 * needs the price read; a `cross` or a `pool` event means an account is waiting
 * to be read.
 */
export type PokeReason = 'head' | 'cross' | 'oracle' | 'pool' | 'timer';

export class Poke {
  private waiter: (() => void) | undefined;
  private pending = false;
  private wakes = 0;
  private lastReason: PokeReason = 'timer';

  wake(reason: PokeReason = 'timer'): void {
    this.wakes += 1;
    this.lastReason = reason;
    if (this.waiter !== undefined) {
      const waiter = this.waiter;
      this.waiter = undefined;
      waiter();
      return;
    }
    this.pending = true;
  }

  /** The reason for the most recent wake. */
  get reason(): PokeReason {
    return this.lastReason;
  }

  /** Resolves on a wake, or after `ms`. A pending wake resolves at once. */
  async wait(ms: number): Promise<'wake' | 'timeout'> {
    if (this.pending) {
      this.pending = false;
      return 'wake';
    }
    return new Promise<'wake' | 'timeout'>((resolve) => {
      const timer = setTimeout(() => {
        this.waiter = undefined;
        resolve('timeout');
      }, ms);
      this.waiter = () => {
        clearTimeout(timer);
        resolve('wake');
      };
    });
  }

  /** How many times a trigger woke the loop; the report prints it. */
  get count(): number {
    return this.wakes;
  }
}
