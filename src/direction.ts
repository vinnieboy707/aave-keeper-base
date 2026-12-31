// PURPOSE: Which way round a liquidation actually pays.
/**
 * Which way round a liquidation actually pays.
 *
 * A position can offer more than one direction: repay the debt asset and seize
 * the collateral, or — when the borrower holds both sides — repay the other
 * asset and seize this one. The two are not symmetric. The bonus depends on the
 * collateral's reserve configuration, the swap leg runs the other way through a
 * different pool, and the premium is the same. So the scanner has to price both
 * by net after costs, and it has to remember which one keeps winning: a direction
 * that has been tried repeatedly and never paid is burning a send each time.
 *
 * The record is deliberately small and self-pruning:
 *
 * - **Where it lives:** `state/directions.json`, next to `policy-state.json` and
 *   behind the keeper's own lock, so one process owns it. It is runtime state,
 *   like the daily budget, and is never committed.
 * - **What it holds:** per direction key, attempts, wins, misses, and the last
 *   twenty nets. A median over the recent samples, not a lifetime total, so a
 *   route that used to pay and stopped is visible within a day.
 * - **How it is pruned:** entries untouched for seven days are dropped, the book
 *   is capped at 200 directions (oldest dropped), and each entry keeps only the
 *   last twenty nets. A direction is suppressed only after three misses and no
 *   win — one loss is a race, three are a pattern.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Address } from 'viem';

export const DIRECTIONS_PATH = process.env.DIRECTION_STATE_FILE ?? 'state/directions.json';
/** A direction untouched for a week is no longer evidence about today's market. */
export const DIRECTION_TTL_MS = 7 * 24 * 60 * 60_000;
export const DIRECTION_MAX_ROUTES = 200;
export const DIRECTION_MAX_SAMPLES = 20;
/** Three misses with no win is a pattern; one is a race. */
export const DIRECTION_MIN_MISSES = 3;

export interface DirectionStat {
  key: string;
  attempts: number;
  wins: number;
  misses: number;
  /** Recent nets, oldest first, capped at `DIRECTION_MAX_SAMPLES`. */
  netSamples: number[];
  lastAt: number;
}

export interface DirectionBook {
  version: 1;
  routes: Record<string, DirectionStat>;
}

/** `debt->collateral`, lowercased: the arrow is the direction of the trade. */
export function directionKey(debt: Address, collateral: Address): string {
  return `${debt.toLowerCase()}->${collateral.toLowerCase()}`;
}

export function emptyBook(): DirectionBook {
  return { version: 1, routes: {} };
}

/** Median of the recorded nets; 0 when nothing was recorded. Deterministic. */
export function medianNetUsd(stat: DirectionStat): number {
  if (stat.netSamples.length === 0) return 0;
  const sorted = [...stat.netSamples].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const value = sorted[middle] ?? 0;
  return sorted.length % 2 === 0 ? ((sorted[middle - 1] ?? value) + value) / 2 : value;
}

/**
 * Records one observation. Pure: returns a new book, so a caller can decide when
 * to persist and a test needs no filesystem.
 */
export function observe(
  book: DirectionBook,
  key: string,
  outcome: { won: boolean; netUsd: number },
  now: number,
  maxSamples = DIRECTION_MAX_SAMPLES,
): DirectionBook {
  const previous = book.routes[key];
  const stat: DirectionStat =
    previous === undefined
      ? { key, attempts: 0, wins: 0, misses: 0, netSamples: [], lastAt: now }
      : { ...previous, netSamples: [...previous.netSamples] };

  stat.attempts += 1;
  if (outcome.won) stat.wins += 1;
  else stat.misses += 1;
  if (Number.isFinite(outcome.netUsd)) {
    stat.netSamples.push(outcome.netUsd);
    if (stat.netSamples.length > maxSamples) stat.netSamples = stat.netSamples.slice(-maxSamples);
  }
  stat.lastAt = now;

  return { ...book, routes: { ...book.routes, [key]: stat } };
}

/**
 * Whether a direction is still worth trying.
 *
 * Suppression needs both a pattern (three misses) and the absence of any win. A
 * direction that has won once is always tried again: the market moves, and one
 * old loss is not evidence about this block.
 */
export function shouldTry(book: DirectionBook, key: string): { try: boolean; reason?: string } {
  const stat = book.routes[key];
  if (stat === undefined) return { try: true };
  if (stat.wins > 0) return { try: true };
  if (stat.misses >= DIRECTION_MIN_MISSES) {
    return {
      try: false,
      reason: `${key} has ${stat.misses} misses and no win; the other direction is the one that pays`,
    };
  }
  return { try: true };
}

export interface DirectionCandidate {
  key: string;
  /** Net after the bonus, the gas and the slippage — never the gross bonus. */
  netUsd: number;
}

/**
 * Ranks directions by net after costs and drops the suppressed ones. Ranking on
 * gross is the classic error: the largest bonus is often the thinnest pool.
 */
export function rankDirections<T extends DirectionCandidate>(
  book: DirectionBook,
  candidates: readonly T[],
): T[] {
  return candidates
    .filter((candidate) => shouldTry(book, candidate.key).try)
    .sort((a, b) => b.netUsd - a.netUsd);
}

/** Drops stale entries, trims the sample window and caps the book. Pure. */
export function pruneDirections(
  book: DirectionBook,
  now: number,
  ttlMs = DIRECTION_TTL_MS,
  maxRoutes = DIRECTION_MAX_ROUTES,
  maxSamples = DIRECTION_MAX_SAMPLES,
): DirectionBook {
  const kept = Object.values(book.routes)
    .filter((stat) => now - stat.lastAt < ttlMs)
    .sort((a, b) => b.lastAt - a.lastAt)
    .slice(0, Math.max(0, maxRoutes))
    .map((stat) => ({
      ...stat,
      netSamples: stat.netSamples.slice(-maxSamples),
    }));

  const routes: Record<string, DirectionStat> = {};
  for (const stat of kept) routes[stat.key] = stat;
  return { version: 1, routes };
}

function asStat(value: unknown): DirectionStat | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as Record<string, unknown>;
  if (typeof record.key !== 'string') return undefined;
  const numbers = (candidate: unknown): number => (typeof candidate === 'number' && Number.isFinite(candidate) ? candidate : 0);
  const samples = Array.isArray(record.netSamples)
    ? record.netSamples.filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
    : [];
  return {
    key: record.key,
    attempts: numbers(record.attempts),
    wins: numbers(record.wins),
    misses: numbers(record.misses),
    netSamples: samples,
    lastAt: numbers(record.lastAt),
  };
}

/**
 * Reads the book. A missing file is an empty book — the normal first run. A file
 * that cannot be parsed is also empty, and the caller logs it: guessing at a
 * corrupt record would be worse than forgetting it, and the learnable state is
 * cheap to rebuild.
 */
export function loadDirections(file = DIRECTIONS_PATH): DirectionBook {
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  // strict: a missing directions file is the normal first run; the caller reports the absence and the book rebuilds
  } catch {
    return emptyBook();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  // strict: a damaged directions file is reported by the caller and the book rebuilds from the next sends
  } catch {
    return emptyBook();
  }
  if (typeof parsed !== 'object' || parsed === null) return emptyBook();
  const routes = (parsed as Record<string, unknown>).routes;
  if (typeof routes !== 'object' || routes === null) return emptyBook();

  const book: DirectionBook = emptyBook();
  for (const [key, value] of Object.entries(routes as Record<string, unknown>)) {
    const stat = asStat(value);
    if (stat !== undefined) book.routes[key] = stat;
  }
  return book;
}

/** Writes the book atomically, so a crash cannot leave a half-written record. */
export function saveDirections(book: DirectionBook, file = DIRECTIONS_PATH): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(book, null, 2)}\n`, 'utf8');
  renameSync(tmp, file);
}
