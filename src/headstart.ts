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

// --- Log backfill -----------------------------------------------------------
//
// The event feed is read with `eth_getLogs`. One call covering `cursor → head`
// works while the keeper is current and fails permanently the moment it falls
// behind: the range grows until the endpoint refuses it, every retry reuses the
// same `from` block, and the gap can never close. That is a design fault, not a
// flaky endpoint, so the range is never unbounded here.
//
// The rules this enforces:
//
//   1. Every request is at most `maxWindow` blocks.
//   2. The cursor advances only over blocks a request actually returned. A
//      refused window is split in half and retried, down to a single block.
//   3. A single block that still fails is recorded as unread and the cursor is
//      parked **at** it, never past it, so it is retried on the next pass.
//   4. One pass is bounded by `maxWindows` calls, so a long backlog cannot
//      starve the sweep that produces the observations.
//   5. `servedWidth` reports the widest window the endpoint actually served, so
//      the caller can adopt the endpoint's answer instead of assuming one.

export interface BlockWindow {
  from: bigint;
  to: bigint;
}

export interface CatchUpOptions<T> {
  from: bigint;
  to: bigint;
  /** Largest window to ask for, in blocks. Never unbounded, never zero. */
  maxWindow: bigint;
  /** Most endpoint calls this pass may make. */
  maxWindows: number;
  /** One endpoint call. Throwing means "refused or failed", never "no logs". */
  fetch: (window: BlockWindow) => Promise<readonly T[]>;
}

export interface UnreadRange {
  /** Decimal block number: JSON numbers do not hold block heights exactly. */
  from: string;
  to: string;
}

export interface CatchUpResult<T> {
  logs: T[];
  /** First block not proven read. Never past an unread block. */
  cursor: bigint;
  /** Endpoint calls made, including the halves of a split window. */
  calls: number;
  /** Calls that threw. */
  errors: number;
  /** Blocks that were isolated and could not be read, parked for a retry. */
  unread: UnreadRange[];
  /** Narrowest window the endpoint served, for the next pass to adopt. */
  servedWidth: bigint | null;
  /** The pass stopped on its call budget rather than at the head. */
  truncated: boolean;
}

/**
 * Reads `from..to` in bounded windows, never advancing past unfetched history.
 *
 * Pure apart from the caller's `fetch`: the whole algorithm is testable with a
 * fake endpoint that refuses ranges, which is the point.
 */
export async function catchUpRange<T>(input: CatchUpOptions<T>): Promise<CatchUpResult<T>> {
  const maxWindow = input.maxWindow > 0n ? input.maxWindow : 1n;
  const logs: T[] = [];
  const unread: UnreadRange[] = [];
  let cursor = input.from;
  let calls = 0;
  let errors = 0;
  let servedWidth: bigint | null = null;
  let truncated = false;

  const call = async (window: BlockWindow): Promise<readonly T[] | undefined> => {
    if (calls >= input.maxWindows) return undefined;
    calls += 1;
    try {
      const got = await input.fetch(window);
      const width = window.to - window.from + 1n;
      if (servedWidth === null || width < servedWidth) servedWidth = width;
      return got;
    } catch {
      // strict: a refusal is the signal to split, not an error to hide
      errors += 1;
      return undefined;
    }
  };

  /** Reads one window, halving it on refusal. `proven` is the last contiguous block read. */
  const readWindow = async (
    from: bigint,
    to: bigint,
  ): Promise<{ proven: bigint; got: T[]; failed?: bigint }> => {
    const got = await call({ from, to });
    if (got !== undefined) return { proven: to, got: [...got] };
    if (from === to) return { proven: from - 1n, got: [], failed: from };
    if (calls >= input.maxWindows) {
      truncated = true;
      return { proven: from - 1n, got: [] };
    }
    const mid = from + (to - from) / 2n;
    const left = await readWindow(from, mid);
    if (left.failed !== undefined) return left;
    if (left.proven < mid) return left;
    const right = await readWindow(mid + 1n, to);
    return {
      proven: right.proven,
      got: [...left.got, ...right.got],
      ...(right.failed === undefined ? {} : { failed: right.failed }),
    };
  };

  while (cursor <= input.to) {
    if (calls >= input.maxWindows) {
      truncated = true;
      break;
    }
    const candidate = cursor + maxWindow - 1n;
    const end = candidate > input.to ? input.to : candidate;
    const outcome = await readWindow(cursor, end);
    logs.push(...outcome.got);

    if (outcome.failed !== undefined) {
      // Parked at the unread block: it is retried next pass, never skipped.
      unread.push({ from: outcome.failed.toString(), to: outcome.failed.toString() });
      cursor = outcome.failed;
      break;
    }
    if (outcome.proven >= cursor) cursor = outcome.proven + 1n;
    if (outcome.proven < end) break;
  }

  return { logs, cursor, calls, errors, unread, servedWidth, truncated };
}

/**
 * Adds a parked block, drops any range the cursor has since proven, and caps the
 * list. A range below the cursor was read, so it is no longer unread.
 */
export function parkUnread(
  ranges: readonly UnreadRange[],
  range: UnreadRange,
  cursor: bigint,
  cap = 20,
): UnreadRange[] {
  const kept = ranges.filter((entry) => BigInt(entry.from) >= cursor);
  // A range below the cursor was read this pass, so parking it again would
  // resurrect a block that is no longer unread.
  if (BigInt(range.from) >= cursor) {
    if (!kept.some((entry) => entry.from === range.from && entry.to === range.to)) kept.push(range);
  }
  return kept.slice(-cap);
}

/** Blocks currently parked as unread. Zero means nothing was given up on. */
export function unreadBlocksOf(ranges: readonly UnreadRange[]): number {
  return ranges.reduce((total, range) => total + Number(BigInt(range.to) - BigInt(range.from) + 1n), 0);
}

/**
 * Whether the unread span can still be read before the window ends.
 *
 * Chain-time is the yardstick: a backlog longer than the time left cannot be
 * read even at chain speed, so the window is already doomed and must say so
 * loudly instead of sweeping quietly.
 */
export function catchUpVerdict(input: {
  backlogBlocks: number;
  remainingMs: number;
  blockTimeMs: number;
}): { behind: boolean; backlogMs: number; reason?: string } {
  const backlogMs = Math.max(0, input.backlogBlocks) * input.blockTimeMs;
  if (backlogMs <= input.remainingMs) return { behind: false, backlogMs };
  return {
    behind: true,
    backlogMs,
    reason:
      `the unread span is ${(backlogMs / 3_600_000).toFixed(1)} h of chain and only ` +
      `${(input.remainingMs / 3_600_000).toFixed(1)} h of window remain: this window cannot be complete`,
  };
}

/**
 * `unknown` is a real state, not a missing one: a checkpoint written before the
 * windowed reader existed has zeros where a backlog would be, and zeros must not
 * be read as "current". Nothing is claimed until a pass has measured the feed.
 */
export type Coverage = 'unknown' | 'current' | 'catching-up' | 'blind' | 'complete';

/** Whether the window so far counts as evidence. */
export function coverageOf(input: {
  unreadBlocks: number;
  backlogBlocks: number;
  blindAtFinish: number;
  finished: boolean;
  coverageKnown: boolean;
}): Coverage {
  if (!input.coverageKnown) return 'unknown';
  if (input.unreadBlocks > 0) return 'blind';
  if (input.finished) return input.blindAtFinish > 0 ? 'blind' : 'complete';
  return input.backlogBlocks > 0 ? 'catching-up' : 'current';
}

/** The sentence the summary and the finish line print, so neither can spin a blind window. */
export function coverageNote(
  coverage: Coverage,
  blind: { unreadBlocks: number; backlogBlocks: number; blindAtFinish: number; blockTimeMs: number },
): string {
  const hours = (blocks: number): string => `${((blocks * blind.blockTimeMs) / 3_600_000).toFixed(1)} h`;
  switch (coverage) {
    case 'unknown':
      return (
        'unmeasured: this checkpoint predates the windowed reader, so its backlog was never ' +
        'counted and nothing here says whether the window is current — resume the unit on this ' +
        'code and read the backlog after one sweep'
      );
    case 'complete':
      return 'every block in the window was read';
    case 'current':
      return 'current: every block up to head has been read';
    case 'catching-up':
      return (
        `${blind.backlogBlocks} blocks (${hours(blind.backlogBlocks)}) are not read yet; ` +
        'the backfill is closing them and the window is not evidence until they are'
      );
    case 'blind': {
      const blocks = blind.unreadBlocks > 0 ? blind.unreadBlocks : blind.blindAtFinish;
      return (
        `${blocks} blocks (${hours(blocks)}) were never read: this window is not evidence about ` +
        'opportunities, whatever the event count says'
      );
    }
  }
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
  /** Blocks currently parked as unreadable. Retried, never skipped. */
  unreadBlocks: number;
  /** The ranges those blocks were parked at. */
  unreadRanges: UnreadRange[];
  /** head − cursor + 1 at the last pass: history behind the event feed. */
  backlogBlocks: number;
  /** High-water mark of backlogBlocks, so a gap that closed is not forgotten. */
  maxBacklogBlocks: number;
  /** Blocks never read when the window ended. Non-zero means blind. */
  blindAtFinish: number;
  /** True once a pass has measured the event feed; before that, the backlog is unknown, not 0. */
  coverageKnown: boolean;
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
    unreadBlocks: 0,
    unreadRanges: [],
    backlogBlocks: 0,
    maxBacklogBlocks: 0,
    blindAtFinish: 0,
    coverageKnown: false,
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

  // Backfill counters are optional so a checkpoint written before the windowed
  // fetch still resumes: a missing coverage counter is zero, never a reason to
  // throw away three days of measurement.
  const unreadRanges = storedRanges(record.unreadRanges) ?? [];
  const unreadBlocks = number(record.unreadBlocks) ?? unreadBlocksOf(unreadRanges);
  const backlogBlocks = number(record.backlogBlocks) ?? 0;
  const maxBacklogBlocks = number(record.maxBacklogBlocks) ?? backlogBlocks;
  const blindAtFinish = number(record.blindAtFinish) ?? 0;
  // An old checkpoint has no such flag: its zeros are unmeasured, not current.
  const coverageKnown = record.coverageKnown === true;

  return {
    watched,
    sweeps,
    observations,
    staleObservations,
    events,
    smallEvents,
    byVerdict,
    byVerdictSmall,
    readErrors,
    unreadBlocks,
    unreadRanges,
    backlogBlocks,
    maxBacklogBlocks,
    blindAtFinish,
    coverageKnown,
  };
}

function storedRanges(value: unknown): UnreadRange[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return undefined;
  const out: UnreadRange[] = [];
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) return undefined;
    const range = entry as Record<string, unknown>;
    if (typeof range.from !== 'string' || !/^\d+$/.test(range.from)) return undefined;
    if (typeof range.to !== 'string' || !/^\d+$/.test(range.to)) return undefined;
    out.push({ from: range.from, to: range.to });
  }
  return out;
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
