/**
 * Checkpoint for the head-start measurement.
 *
 * The 72 hours are the measurement, not a process lifetime: the host it runs on
 * has to be able to go away between chunks without silently starting the clock
 * over. Everything needed to continue belongs in one JSON file — when the clock
 * started, how long it runs, how far the log cursor got, who was being watched,
 * which borrowers are indexed, what was already observed, and the counters.
 *
 * The decisions live here rather than in the runner so they can be tested
 * without a filesystem or an RPC: a resumed run continues the original clock, a
 * finished run refuses to restart, and a missing or unreadable file starts
 * clean *and says so* instead of pretending it continued.
 */
import type { Address } from 'viem';
import type { Observation, Verdict } from './headstart.js';

export interface HeadstartCounters {
  watched: number;
  sweeps: number;
  observations: number;
  events: number;
  smallEvents: number;
  byVerdict: Record<Verdict, number>;
  byVerdictSmall: Record<Verdict, number>;
  readErrors: number;
}

export interface StoredObservation {
  /** Decimal string: block numbers exceed what JSON numbers represent exactly. */
  block: string;
  healthFactor: number;
  debtUsd: number;
}

export interface HeadstartState {
  version: 1;
  /** Epoch ms. The clock is measured from here on every resume. */
  startedAt: number;
  durationMs: number;
  updatedAt: number;
  finishedAt: number | null;
  /** Next block to read `Liquidated` logs from, as a decimal string. */
  cursor: string;
  watchlist: Address[];
  borrowers: Address[];
  observations: Record<string, StoredObservation>;
  counters: HeadstartCounters;
}

export function emptyVerdicts(): Record<Verdict, number> {
  return { early: 0, 'same-block': 0, missed: 0, 'not-watched': 0 };
}

export function emptyCounters(): HeadstartCounters {
  return {
    watched: 0,
    sweeps: 0,
    observations: 0,
    events: 0,
    smallEvents: 0,
    byVerdict: emptyVerdicts(),
    byVerdictSmall: emptyVerdicts(),
    readErrors: 0,
  };
}

export function newState(now: number, durationMs: number): HeadstartState {
  return {
    version: 1,
    startedAt: now,
    durationMs,
    updatedAt: now,
    finishedAt: null,
    cursor: '0',
    watchlist: [],
    borrowers: [],
    observations: {},
    counters: emptyCounters(),
  };
}

export function endsAtOf(state: HeadstartState): number {
  return state.startedAt + state.durationMs;
}

export function encodeObservations(map: ReadonlyMap<string, Observation>): Record<string, StoredObservation> {
  const out: Record<string, StoredObservation> = {};
  for (const [user, observation] of map) {
    out[user] = {
      block: observation.block.toString(),
      healthFactor: observation.healthFactor,
      debtUsd: observation.debtUsd,
    };
  }
  return out;
}

export function decodeObservations(stored: Record<string, StoredObservation>): Map<string, Observation> {
  const out = new Map<string, Observation>();
  for (const [user, observation] of Object.entries(stored)) {
    out.set(user, {
      block: BigInt(observation.block),
      healthFactor: observation.healthFactor,
      debtUsd: observation.debtUsd,
    });
  }
  return out;
}

export function serializeState(state: HeadstartState): string {
  return `${JSON.stringify(state)}\n`;
}

export type ParsedState = { ok: true; state: HeadstartState } | { ok: false; reason: string };

/** Strict enough that a half-written file is rejected rather than half-used. */
export function parseState(raw: string): ParsedState {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { ok: false, reason: 'not valid JSON' };
  }
  if (typeof value !== 'object' || value === null) return { ok: false, reason: 'not an object' };
  const record = value as Record<string, unknown>;

  if (record.version !== 1) return { ok: false, reason: `unsupported version ${String(record.version)}` };
  const startedAt = number(record.startedAt);
  if (startedAt === undefined || startedAt <= 0) return { ok: false, reason: 'startedAt is not a timestamp' };
  const durationMs = number(record.durationMs);
  if (durationMs === undefined || durationMs <= 0) return { ok: false, reason: 'durationMs is not a duration' };
  if (typeof record.cursor !== 'string' || !/^\d+$/.test(record.cursor)) return { ok: false, reason: 'cursor is not a block number' };

  const watchlist = addresses(record.watchlist);
  if (watchlist === undefined) return { ok: false, reason: 'watchlist is not an address list' };
  const borrowers = addresses(record.borrowers);
  if (borrowers === undefined) return { ok: false, reason: 'borrowers is not an address list' };

  const observations = storedObservations(record.observations);
  if (observations === undefined) return { ok: false, reason: 'observations are malformed' };

  const counters = storedCounters(record.counters);
  if (counters === undefined) return { ok: false, reason: 'counters are malformed' };

  const finishedAt = record.finishedAt === null ? null : number(record.finishedAt);
  if (finishedAt === undefined) return { ok: false, reason: 'finishedAt is neither null nor a timestamp' };
  const updatedAt = number(record.updatedAt) ?? startedAt;

  return {
    ok: true,
    state: { version: 1, startedAt, durationMs, updatedAt, finishedAt, cursor: record.cursor, watchlist, borrowers, observations, counters },
  };
}

export type StartPlan =
  | { kind: 'start'; state: HeadstartState; note: string }
  | { kind: 'resume'; state: HeadstartState; endsAt: number; remainingMs: number }
  | { kind: 'completed'; endsAt: number; finishedAt: number | null };

/**
 * What this invocation should do.
 *
 * `durationGiven` is whether the operator passed `--hours`/`--minutes` this
 * time. On resume the end is always anchored to the *saved* start: a run that
 * began five hours ago with `--hours 72 --resume` has 67 hours left, not 72.
 * A saved `durationMs` is used when no flag is given, so a resumed 72-hour run
 * keeps its original window.
 */
export function planStart(input: {
  resume: boolean;
  raw: string | undefined;
  now: number;
  durationMs: number;
  durationGiven: boolean;
}): StartPlan {
  const { resume, raw, now, durationMs, durationGiven } = input;

  if (!resume) {
    const note =
      raw === undefined
        ? 'no saved state: starting a clean measurement'
        : 'starting a new measurement; the saved state will be replaced (pass --resume to continue it)';
    return { kind: 'start', state: newState(now, durationMs), note };
  }

  if (raw === undefined) {
    return {
      kind: 'start',
      state: newState(now, durationMs),
      note: `no saved state to resume: starting a clean ${formatDuration(durationMs)} measurement`,
    };
  }

  const parsed = parseState(raw);
  if (!parsed.ok) {
    return {
      kind: 'start',
      state: newState(now, durationMs),
      note: `saved state is unusable (${parsed.reason}): starting a clean ${formatDuration(durationMs)} measurement`,
    };
  }

  const saved = parsed.state;
  const endsAt = saved.startedAt + (durationGiven ? durationMs : saved.durationMs);
  if (saved.finishedAt !== null) return { kind: 'completed', endsAt, finishedAt: saved.finishedAt };

  const remainingMs = endsAt - now;
  if (remainingMs <= 0) return { kind: 'completed', endsAt, finishedAt: null };

  return {
    kind: 'resume',
    state: { ...saved, durationMs: endsAt - saved.startedAt, updatedAt: now },
    endsAt,
    remainingMs,
  };
}

/** "72.0 h" / "45 min" for the operator-facing lines. */
export function formatDuration(ms: number): string {
  if (ms >= 3_600_000) return `${(ms / 3_600_000).toFixed(1)} h`;
  return `${Math.max(0, Math.round(ms / 60_000))} min`;
}

function number(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function addresses(value: unknown): Address[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: Address[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(entry)) return undefined;
    out.push(entry as Address);
  }
  return out;
}

function storedObservations(value: unknown): Record<string, StoredObservation> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const out: Record<string, StoredObservation> = {};
  for (const [user, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry !== 'object' || entry === null) return undefined;
    const observation = entry as Record<string, unknown>;
    if (typeof observation.block !== 'string' || !/^\d+$/.test(observation.block)) return undefined;
    const healthFactor = number(observation.healthFactor);
    const debtUsd = number(observation.debtUsd);
    if (healthFactor === undefined || debtUsd === undefined) return undefined;
    out[user] = { block: observation.block, healthFactor, debtUsd };
  }
  return out;
}

function storedCounters(value: unknown): HeadstartCounters | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as Record<string, unknown>;
  const watched = number(record.watched);
  const sweeps = number(record.sweeps);
  const observations = number(record.observations);
  const events = number(record.events);
  const smallEvents = number(record.smallEvents);
  const readErrors = number(record.readErrors);
  if (
    watched === undefined ||
    sweeps === undefined ||
    observations === undefined ||
    events === undefined ||
    smallEvents === undefined ||
    readErrors === undefined
  ) {
    return undefined;
  }
  const byVerdict = storedVerdicts(record.byVerdict);
  const byVerdictSmall = storedVerdicts(record.byVerdictSmall);
  if (byVerdict === undefined || byVerdictSmall === undefined) return undefined;
  return { watched, sweeps, observations, events, smallEvents, byVerdict, byVerdictSmall, readErrors };
}

function storedVerdicts(value: unknown): Record<Verdict, number> | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as Record<string, unknown>;
  const early = number(record.early);
  const sameBlock = number(record['same-block']);
  const missed = number(record.missed);
  const notWatched = number(record['not-watched']);
  if (early === undefined || sameBlock === undefined || missed === undefined || notWatched === undefined) return undefined;
  return { early, 'same-block': sameBlock, missed, 'not-watched': notWatched };
}
