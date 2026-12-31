// PURPOSE: Pure rules for the read-only gap monitor (`scripts/gap-watch.ts`).
/**
 * Pure rules for the read-only gap monitor (`scripts/gap-watch.ts`).
 *
 * One row is one eyes scan row at one sample. Every sample is appended to a
 * JSONL file and the latest state is written to last.json. A row is a clear only
 * when it was measured OK at a block, carries finite net and floor values, and
 * its net is strictly above its floor. A FAILED or SKIPPED row has no number and
 * can never be a clear, never a zero and never a best net.
 *
 * This module never signs, sends or reads a key.
 */
import { dualTime } from './clock.js';
import type { EyesRow } from './eyes.js';

export type GapWatchStatus = 'OK' | 'FAILED' | 'SKIPPED';
export type GapWatchVerdict = 'CLEARS' | 'DOES NOT CLEAR' | 'FAILED' | 'SKIPPED';

/** One line in jobs/gap-watch/samples.jsonl. Numeric fields are null on FAILED/SKIPPED rows, never zero. */
export interface GapWatchRow {
  sample: number;
  chain: string;
  pair: string;
  direction: string;
  size: string;
  sizeUsd: number;
  status: GapWatchStatus;
  verdict: GapWatchVerdict;
  netUsd: number | null;
  gasUsd: number | null;
  block: string | null;
  host: string;
  readAt: string;
  readAtUtc: string;
  floorUsd: number | null;
  reason?: string;
}

export interface GapWatchBest {
  netUsd: number;
  pair: string;
  direction: string;
  sizeUsd: number;
  floorUsd: number;
  block: string;
  host: string;
  readAt: string;
  verdict: 'CLEARS' | 'DOES NOT CLEAR';
}

export interface GapWatchLastState {
  readOnly: true;
  updatedAt: string;
  updatedAtUtc: string;
  samplesTaken: Record<string, number>;
  bestNetPerChain: Record<string, GapWatchBest | null>;
  anyRowClears: boolean;
  clearCount: number;
  failedCount: number;
  skippedCount: number;
  clearLines: string[];
}

function splitRoute(row: EyesRow): { pair: string; direction: string } {
  if (row.status === 'SKIPPED') return { pair: row.route, direction: 'single venue' };
  const arrow = row.route.indexOf('->');
  if (arrow >= 0) {
    const space = row.route.lastIndexOf(' ', arrow);
    if (space > 0) return { pair: row.route.slice(0, space), direction: row.route.slice(space + 1) };
  }
  return { pair: row.route, direction: 'unknown' };
}

function cleanFailedReason(reason: string | undefined): string {
  const text = (reason ?? '').replace(/^FAILED:\s*/, '').trim();
  return text === '' ? 'read failed with no reason' : text;
}

/**
 * Convert eyes rows into gap-watch sample rows. A FAILED row keeps FAILED and a
 * reason, with null numbers (never zero). An OK row with a non-finite net or
 * gas value is downgraded to FAILED, never zero.
 */
export function gapWatchRowsFromEyes(input: {
  chain: string;
  host: string;
  sample: number;
  sizeUsd: number;
  rows: readonly EyesRow[];
}): GapWatchRow[] {
  const out: GapWatchRow[] = [];
  for (const row of input.rows) {
    const route = splitRoute(row);
    const base = {
      sample: input.sample,
      chain: input.chain,
      pair: route.pair,
      direction: route.direction,
      size: row.sizeProbed,
      sizeUsd: input.sizeUsd,
      block: row.block ?? null,
      host: input.host,
      readAt: row.readAtLosAngeles,
      readAtUtc: row.readAtUtc,
    };
    if (row.status === 'SKIPPED') {
      out.push({
        ...base,
        status: 'SKIPPED',
        verdict: 'SKIPPED',
        netUsd: null,
        gasUsd: null,
        floorUsd: null,
        reason: row.reason ?? 'SKIPPED',
      });
      continue;
    }
    if (row.status === 'FAILED') {
      out.push({
        ...base,
        status: 'FAILED',
        verdict: 'FAILED',
        netUsd: null,
        gasUsd: null,
        floorUsd: null,
        reason: cleanFailedReason(row.reason),
      });
      continue;
    }
    if (
      row.netUsd === undefined ||
      row.gasUsd === undefined ||
      row.floorUsd === undefined ||
      !Number.isFinite(row.netUsd) ||
      !Number.isFinite(row.gasUsd) ||
      !Number.isFinite(row.floorUsd) ||
      row.block === undefined ||
      row.block.trim() === ''
    ) {
      out.push({
        ...base,
        status: 'FAILED',
        verdict: 'FAILED',
        netUsd: null,
        gasUsd: null,
        floorUsd: null,
        reason: 'OK row has a missing or non-finite net, gas, floor or block; recorded FAILED, never zero',
      });
      continue;
    }
    out.push({
      ...base,
      block: row.block,
      status: 'OK',
      verdict: row.verdict === 'CLEARS' ? 'CLEARS' : 'DOES NOT CLEAR',
      netUsd: row.netUsd,
      gasUsd: row.gasUsd,
      floorUsd: row.floorUsd,
    });
  }
  return out;
}

/** The one clear rule: net must be strictly above the floor. At equal, after any slippage the trade earns nothing. */
function gapWatchNetClearsFloor(netUsd: number, floorUsd: number): boolean {
  return netUsd > floorUsd;
}

/** A clear is an OK row read at a block with finite net and floor, and net strictly above the floor. FAILED is never clear. */
export function gapWatchIsClear(row: GapWatchRow): boolean {
  return (
    row.status === 'OK' &&
    row.verdict === 'CLEARS' &&
    typeof row.block === 'string' &&
    row.block.trim() !== '' &&
    typeof row.netUsd === 'number' &&
    Number.isFinite(row.netUsd) &&
    typeof row.floorUsd === 'number' &&
    Number.isFinite(row.floorUsd) &&
    gapWatchNetClearsFloor(row.netUsd, row.floorUsd)
  );
}

/** The one loud alert line for a clear row; null for any other row. */
export function gapWatchAlertLine(row: GapWatchRow): string | null {
  if (!gapWatchIsClear(row) || row.netUsd === null || row.floorUsd === null || row.block === null) return null;
  return `GAP CLEARS chain=${row.chain} pair=${row.pair} direction=${row.direction} size=$${row.sizeUsd} netUsd=${row.netUsd.toFixed(8)} block=${row.block} floorUsd=${row.floorUsd.toFixed(8)} host=${row.host} readAt=${row.readAt}`;
}

export function gapWatchAlertLines(rows: readonly GapWatchRow[]): string[] {
  const lines: string[] = [];
  for (const row of rows) {
    const line = gapWatchAlertLine(row);
    if (line !== null) lines.push(line);
  }
  return lines;
}

/** Exit 0 when any row clears; 1 when no clear and any row FAILED or no rows; 0 for a completed scan with no FAILED rows. */
export function gapWatchExitCode(rows: readonly GapWatchRow[]): number {
  if (rows.length === 0) return 1;
  if (rows.some((row) => gapWatchIsClear(row))) return 0;
  return rows.some((row) => row.status === 'FAILED') ? 1 : 0;
}

/** First 429 or rate-limit style error means the host must back off for 5 minutes. */
export function gapWatchRateLimitError(reason: string): boolean {
  return /(?:\b429\b|too many requests|rate[- ]?limit|request limit|exceeded[^.]*limit|limit exceeded|compute units)/i.test(reason);
}

/** Minimum gap between sample starts on the same host. Live default: 60 seconds. */
export const GAP_WATCH_HOST_SPACING_MS = 60_000;
/** Backoff after the first 429 or rate-limit error on a host. Live default: 5 minutes. */
export const GAP_WATCH_RATE_LIMIT_BACKOFF_MS = 300_000;

export interface GapWatchHostPick {
  url: string;
  host: string;
}

export interface GapWatchHostScheduler<Chain extends string = string> {
  pickHost(chain: Chain): Promise<GapWatchHostPick>;
  markRateLimited(chain: Chain, url: string, reason: string): boolean;
}

export interface GapWatchHostSchedulerInput<Chain extends string = string> {
  pools: Record<Chain, readonly string[]>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
}

interface GapWatchHostState {
  nextIndex: number;
  lastUsedMs: Map<string, number>;
  backoffUntilMs: Map<string, number>;
}

/**
 * Host rotation, 60-second per-host spacing and 5-minute rate-limit backoff.
 * The clock, sleep and log are injectable so tests run offline with a fake
 * clock. No network call is made here; the caller does the RPC read.
 */
export function createGapWatchHostScheduler<Chain extends string = string>(
  input: GapWatchHostSchedulerInput<Chain>,
): GapWatchHostScheduler<Chain> {
  const now = input.now ?? (() => Date.now());
  const sleep = input.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const log = input.log ?? ((line: string) => console.log(line));
  const states = new Map<Chain, GapWatchHostState>();
  const stateFor = (chain: Chain): GapWatchHostState => {
    let state = states.get(chain);
    if (state === undefined) {
      state = { nextIndex: 0, lastUsedMs: new Map(), backoffUntilMs: new Map() };
      states.set(chain, state);
    }
    return state;
  };
  return {
    markRateLimited(chain: Chain, url: string, reason: string): boolean {
      if (!gapWatchRateLimitError(reason)) return false;
      const state = stateFor(chain);
      state.backoffUntilMs.set(url, now() + GAP_WATCH_RATE_LIMIT_BACKOFF_MS);
      return true;
    },
    async pickHost(chain: Chain): Promise<GapWatchHostPick> {
      const pool = input.pools[chain];
      if (pool === undefined || pool.length === 0) throw new Error(`no hosts configured for chain ${chain}`);
      const state = stateFor(chain);
      for (;;) {
        const current = now();
        let earliestReady = Number.POSITIVE_INFINITY;
        for (let offset = 0; offset < pool.length; offset += 1) {
          const index = (state.nextIndex + offset) % pool.length;
          const url = pool[index] as string;
          const lastUsed = state.lastUsedMs.get(url) ?? 0;
          const backedOffUntil = state.backoffUntilMs.get(url) ?? 0;
          const readyAt = Math.max(lastUsed + GAP_WATCH_HOST_SPACING_MS, backedOffUntil);
          if (readyAt <= current) {
            state.nextIndex = (index + 1) % pool.length;
            state.lastUsedMs.set(url, current);
            return { url, host: new URL(url).host };
          }
          if (readyAt < earliestReady) earliestReady = readyAt;
        }
        const waitMs = Math.max(1, earliestReady - now());
        log(`GAP WATCH wait chain=${chain} seconds=${Math.ceil(waitMs / 1000)} reason=per-host-60s-spacing-or-backoff`);
        await sleep(waitMs);
      }
    },
  };
}

/** Best net per chain from measured OK rows only; FAILED and SKIPPED rows are never candidates. */
export function gapWatchBestByChain(rows: readonly GapWatchRow[], chains: readonly string[]): Record<string, GapWatchBest | null> {
  const best: Record<string, GapWatchBest | null> = {};
  for (const chain of chains) {
    best[chain] = null;
    for (const row of rows) {
      if (row.chain !== chain || row.status !== 'OK') continue;
      if (row.netUsd === null || row.floorUsd === null || row.block === null || !Number.isFinite(row.netUsd)) continue;
      const current = best[chain];
      if (current !== null && current.netUsd >= row.netUsd) continue;
      best[chain] = {
        netUsd: row.netUsd,
        pair: row.pair,
        direction: row.direction,
        sizeUsd: row.sizeUsd,
        floorUsd: row.floorUsd,
        block: row.block,
        host: row.host,
        readAt: row.readAt,
        verdict: row.verdict === 'CLEARS' ? 'CLEARS' : 'DOES NOT CLEAR',
      };
    }
  }
  return best;
}

/** Build jobs/gap-watch/last.json: best net per chain and whether any row clears its floor. */
export function gapWatchLastState(input: {
  rows: readonly GapWatchRow[];
  chains: readonly string[];
  samplesTaken: Record<string, number>;
  nowMs?: number;
}): GapWatchLastState {
  const stamp = dualTime(input.nowMs ?? Date.now());
  const clearRows = input.rows.filter((row) => gapWatchIsClear(row));
  const clearLines = clearRows.map((row) => gapWatchAlertLine(row)).filter((line): line is string => line !== null);
  return {
    readOnly: true,
    updatedAt: stamp.losAngeles,
    updatedAtUtc: stamp.utc,
    samplesTaken: { ...input.samplesTaken },
    bestNetPerChain: gapWatchBestByChain(input.rows, input.chains),
    anyRowClears: clearRows.length > 0,
    clearCount: clearRows.length,
    failedCount: input.rows.filter((row) => row.status === 'FAILED').length,
    skippedCount: input.rows.filter((row) => row.status === 'SKIPPED').length,
    clearLines,
  };
}
