/**
 * The head-start measurement: its rules and its checkpoint.
 *
 * Ranking decides who is watched (closest to liquidation by health factor) and
 * `classifyLiquidation` grades each on-chain liquidation against the earliest
 * observation. The checkpoint half — the saved state schema, its validation, and
 * what `--resume` should do — lives here as well, so the measurement has one
 * owner rather than two files that must agree.
 *
 * No filesystem access, no chain access, no money path.
 */
import type { Address } from 'viem';
import { TIMING } from './timing.js';

export type Verdict = 'early' | 'same-block' | 'missed' | 'not-watched';

export interface Observation {
  /** Block at which this position was first priced as liquidatable. */
  block: bigint;
  /** That block's seal time, seconds. The millisecond head start is measured from it. */
  blockTs?: number;
  healthFactor: number;
  debtUsd: number;
}

export interface AccountRow {
  user: Address;
  debtUsd: number;
  /** Aave health factor, 1e18 fixed point. */
  healthFactor: bigint;
}

/**
 * Grades one liquidation against the earliest observation of that position.
 *
 * `early` is the only verdict that pays: it means the position was priced as
 * liquidatable at a block strictly before the transaction that took it.
 * `not-watched` is a coverage miss, not a speed miss, and is counted separately
 * for that reason. A sweep that first saw the position after the liquidation is
 * `missed` — the observation exists, but it was too late to act on.
 */
export function classifyLiquidation(input: {
  watched: boolean;
  observed: Observation | undefined;
  eventBlock: bigint;
}): { verdict: Verdict; headStartBlocks: number | null } {
  if (!input.watched) return { verdict: 'not-watched', headStartBlocks: null };
  if (input.observed === undefined) return { verdict: 'missed', headStartBlocks: null };

  const lead = input.eventBlock - input.observed.block;
  if (lead > 0n) return { verdict: 'early', headStartBlocks: Number(lead) };
  if (lead === 0n) return { verdict: 'same-block', headStartBlocks: 0 };
  return { verdict: 'missed', headStartBlocks: null };
}

/**
 * The measured set: the borrowers closest to liquidation, not the biggest.
 *
 * Ranking by debt watched the largest positions, which are exactly the ones the
 * $2,500 cap cannot take — so the events the memo cares about (small
 * liquidations) were mostly `not-watched`. Health factor is the right order:
 * a position at 1.01 with $300 of debt is the next liquidation, a position at
 * 2.5 with $1M of debt is not liquidatable at all.
 */
export function rankWatchlist(rows: readonly AccountRow[], limit: number): Address[] {
  return rows
    .filter((row) => row.debtUsd > 0 && row.healthFactor > 0n)
    .sort((a, b) => {
      if (a.healthFactor !== b.healthFactor) return a.healthFactor < b.healthFactor ? -1 : 1;
      // Same health factor: the larger debt is the larger liquidation.
      return b.debtUsd - a.debtUsd;
    })
    .slice(0, Math.max(0, limit))
    .map((row) => row.user);
}

// --- Checkpoint -------------------------------------------------------------

export interface HeadstartCounters {
  watched: number;
  sweeps: number;
  observations: number;
  /** Liquidatable reads whose block was too old to date an observation. */
  staleObservations: number;
  events: number;
  smallEvents: number;
  byVerdict: Record<Verdict, number>;
  byVerdictSmall: Record<Verdict, number>;
  readErrors: number;
}

export interface StoredObservation {
  /** Decimal string: block numbers exceed what JSON numbers represent exactly. */
  block: string;
  blockTs?: number;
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
  /** Local clock minus the newest block's seal time at the last sample, ms. */
  clockSkewMs: number | null;
  /** Endpoint host only (never a key-bearing URL), so latency has a location. */
  rpcHost: string | null;
  /** Millisecond head starts, capped by TIMING.sampleCap. */
  leadSamples: number[];
}

export function emptyVerdicts(): Record<Verdict, number> {
  return { early: 0, 'same-block': 0, missed: 0, 'not-watched': 0 };
}

export function emptyCounters(): HeadstartCounters {
  return {
    watched: 0,
    sweeps: 0,
    observations: 0,
    staleObservations: 0,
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
    clockSkewMs: null,
    rpcHost: null,
    leadSamples: [],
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
      ...(observation.blockTs === undefined ? {} : { blockTs: observation.blockTs }),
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
      ...(observation.blockTs === undefined ? {} : { blockTs: observation.blockTs }),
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

  // Timing and location fields are optional so a checkpoint written before they
  // existed still resumes; a present but invalid value is still rejected.
  const clockSkewMs =
    record.clockSkewMs === undefined || record.clockSkewMs === null ? null : number(record.clockSkewMs);
  if (clockSkewMs === undefined) return { ok: false, reason: 'clockSkewMs is neither a number nor null' };
  if (record.rpcHost !== undefined && record.rpcHost !== null && typeof record.rpcHost !== 'string') {
    return { ok: false, reason: 'rpcHost is not a string' };
  }
  const rpcHost = typeof record.rpcHost === 'string' ? record.rpcHost : null;
  const leadSamples = samples(record.leadSamples);
  if (leadSamples === undefined) return { ok: false, reason: 'leadSamples are not millisecond numbers' };

  return {
    ok: true,
    state: {
      version: 1,
      startedAt,
      durationMs,
      updatedAt,
      finishedAt,
      cursor: record.cursor,
      watchlist,
      borrowers,
      observations,
      counters,
      clockSkewMs,
      rpcHost,
      leadSamples,
    },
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
    if (observation.blockTs !== undefined && number(observation.blockTs) === undefined) return undefined;
    const blockTs = number(observation.blockTs);
    out[user] = { block: observation.block, ...(blockTs === undefined ? {} : { blockTs }), healthFactor, debtUsd };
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
  const staleObservations = number(record.staleObservations) ?? 0;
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
  return { watched, sweeps, observations, staleObservations, events, smallEvents, byVerdict, byVerdictSmall, readErrors };
}

function samples(value: unknown): number[] | undefined {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return undefined;
  const out: number[] = [];
  for (const entry of value) {
    const ms = number(entry);
    if (ms === undefined || ms < 0) return undefined;
    out.push(ms);
  }
  return out.slice(0, TIMING.sampleCap);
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
