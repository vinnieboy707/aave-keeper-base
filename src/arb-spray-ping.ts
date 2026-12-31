// PURPOSE: Repeat ping tracker for a real small-spray opportunity (read-only).
/**
 * Repeat ping tracker for a real small-spray opportunity (read-only).
 *
 * When a scanner finds a route whose gross gap is above the measured break-even
 * gap for that size and mode (and whose net after fees and gas is positive), it
 * becomes one tracked opportunity with a stable id. The tracker pings the same
 * chain, route and size on the named steady interval until the net closes below
 * break-even, then stops at that moment and records the gap-closed time.
 *
 * Every number in the opportunity and each ping carries its source, its
 * California read time and its sample count. A failed read is recorded as
 * FAILED with its reason and null numbers, never as zero. The first rate-limit
 * error backs off for the named backoff before one retry; a second failure
 * stops loudly as FAILED. The initial scan uses the same first rate-limit
 * backoff rule before any opportunity is tracked. Every RPC request asks the
 * shared host rate budget first (`REPEAT_PING_RATE_BUDGET_JOB`). The pure
 * tracker never signs, sends or reads a key.
 */
import { dualTime } from './clock.js';

/** Steady fixed interval between pings of the same tracked opportunity. */
export const REPEAT_PING_INTERVAL_MS = 60_000;
/** Plain-words label for the steady interval. */
export const REPEAT_PING_INTERVAL_LABEL = '60 seconds';
/** Backoff after the first rate-limit error. */
export const REPEAT_PING_RATE_LIMIT_BACKOFF_MS = 300_000;
/** Durable ping log under data/. */
export const REPEAT_PING_LOG_FILE = 'data/arb-spray-pings.json';
/** Default read-only scanner source named on every tracker number. */
export const REPEAT_PING_SOURCE = 'arb:scan (arbOpportunitySource) read-only fresh quote';
/** Shared rate-budget job id for the read-only scanner in config/rate-budget.json. */
export const REPEAT_PING_RATE_BUDGET_JOB = 'spray-ping';

export type PingMode = 'quote-only' | 'executable';

export interface BreakEvenThreshold {
  sizeUsd: number;
  mode: PingMode;
  /** Gross gap in USD that must be exceeded to clear every cost. */
  gapUsd: number;
  gapBps: number;
  source: string;
  readAtLosAngeles: string;
  sampleCount: number;
}

/**
 * Break-even gross gaps measured on 2026-12-27 01:57–01:58 PM PST and summarised
 * at 02:05 PM PST in data/arb-spray-measurement-2026-12-27.json (n=3 quote-only,
 * n=6 executable). A route is a real opportunity only when its gross gap is
 * strictly above the matching value and its net after fees and gas is above zero.
 */
export const MEASURED_BREAK_EVEN_THRESHOLDS: readonly BreakEvenThreshold[] = [
  {
    sizeUsd: 100,
    mode: 'quote-only',
    gapUsd: 0.41767935,
    gapBps: 41.767935,
    source: 'data/arb-spray-measurement-2026-12-27.json Base Slipstream->Uni500 required gross gap',
    readAtLosAngeles: '2026-12-27 02:05 PM PST',
    sampleCount: 3,
  },
  {
    sizeUsd: 100,
    mode: 'executable',
    gapUsd: 0.71448303,
    gapBps: 71.448303,
    source: 'data/arb-spray-measurement-2026-12-27.json Ethereum Uni3000->500 required gross gap',
    readAtLosAngeles: '2026-12-27 02:05 PM PST',
    sampleCount: 6,
  },
  {
    sizeUsd: 1000,
    mode: 'quote-only',
    gapUsd: 4.14044666,
    gapBps: 41.4044666,
    source: 'data/arb-spray-measurement-2026-12-27.json Base Uni500->Slipstream required gross gap',
    readAtLosAngeles: '2026-12-27 02:05 PM PST',
    sampleCount: 3,
  },
  {
    sizeUsd: 1000,
    mode: 'executable',
    gapUsd: 7.01215001,
    gapBps: 70.1215001,
    source: 'data/arb-spray-measurement-2026-12-27.json Ethereum Uni3000->500 required gross gap',
    readAtLosAngeles: '2026-12-27 02:05 PM PST',
    sampleCount: 6,
  },
];

/** True when the route is a same-router executable Uniswap V3 route. */
export function pingModeForDirection(direction: string): PingMode {
  const lower = direction.toLowerCase();
  if (lower.includes('slipstream') || lower.includes('pancake')) return 'quote-only';
  return 'executable';
}

export function breakEvenThresholdFor(sizeUsd: number, mode: PingMode): BreakEvenThreshold | undefined {
  return MEASURED_BREAK_EVEN_THRESHOLDS.find((row) => row.sizeUsd === sizeUsd && row.mode === mode);
}

export interface BreakEvenVerdict {
  ok: boolean;
  threshold: BreakEvenThreshold | null;
  reason: string;
}

/** Apply the measured break-even rule: gross gap above threshold and net above zero. */
export function aboveBreakEven(input: {
  sizeUsd: number;
  direction?: string;
  route?: string;
  grossGapUsd: number;
  netUsd: number;
}): BreakEvenVerdict {
  const mode = pingModeForDirection(input.direction ?? input.route ?? '');
  const threshold = breakEvenThresholdFor(input.sizeUsd, mode);
  if (threshold === undefined) {
    return {
      ok: false,
      threshold: null,
      reason: `FAILED no measured break-even threshold for $${input.sizeUsd} ${mode}`,
    };
  }
  if (!Number.isFinite(input.grossGapUsd) || !Number.isFinite(input.netUsd)) {
    return {
      ok: false,
      threshold,
      reason: 'FAILED gross gap or net is not finite; a failed read is never zero',
    };
  }
  const aboveGap = input.grossGapUsd > threshold.gapUsd;
  const aboveNet = input.netUsd > 0;
  return {
    ok: aboveGap && aboveNet,
    threshold,
    reason:
      aboveGap && aboveNet
        ? `above break-even: gross gap $${input.grossGapUsd} > $${threshold.gapUsd} and net $${input.netUsd} > $0`
        : `below break-even: gross gap $${input.grossGapUsd} must be above $${threshold.gapUsd} (${threshold.gapBps} bps) and net $${input.netUsd} must be above $0`,
  };
}

export interface OpportunitySampleOk {
  ok: true;
  chain: string;
  route: string;
  sizeUsd: number;
  grossGapUsd: number;
  netUsd: number;
  block: string;
  source: string;
  readAtUtc: string;
  readAtLosAngeles: string;
  sampleCount: number;
}

export interface OpportunitySampleFailed {
  ok: false;
  reason: string;
  source: string;
  readAtUtc: string;
  readAtLosAngeles: string;
  sampleCount: number;
  rateLimited?: boolean;
}

export type OpportunitySample = OpportunitySampleOk | OpportunitySampleFailed;

export type PingStatus = 'ABOVE_BREAK_EVEN' | 'CLOSED' | 'FAILED';

export interface OpportunityPing {
  ping: number;
  status: PingStatus;
  atUtc: string;
  atLosAngeles: string;
  block: string | null;
  grossGapUsd: number | null;
  netUsd: number | null;
  reason: string;
  source: string;
  readAtLosAngeles: string;
  sampleCount: number;
}

export type OpportunityStop = 'gap_closed' | 'read_failed' | 'cap_reached';

export interface TrackedOpportunity {
  id: string;
  chain: string;
  route: string;
  sizeUsd: number;
  grossGapUsd: number;
  netUsd: number;
  block: string;
  source: string;
  readAtLosAngeles: string;
  sampleCount: number;
  firstSeenAtUtc: string;
  firstSeenAtLosAngeles: string;
  threshold: BreakEvenThreshold;
  pingTimes: Array<{ atUtc: string; atLosAngeles: string }>;
  pings: OpportunityPing[];
  gapClosedAtUtc: string | null;
  gapClosedAtLosAngeles: string | null;
  stopped: OpportunityStop | null;
}

export interface PingLogFile {
  version: 1;
  readOnly: true;
  what: string;
  intervalMs: number;
  intervalLabel: string;
  rateLimitBackoffMs: number;
  logFile: string;
  opportunities: TrackedOpportunity[];
}

/** Stable opportunity id for one chain, route and size. */
export function opportunityId(chain: string, route: string, sizeUsd: number): string {
  let hash = 0x811c9dc5;
  const text = `${chain}|${route}|${sizeUsd}`;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `opp-${chain}-${sizeUsd}-${hash.toString(16).padStart(8, '0')}`;
}

export function createPingLog(): PingLogFile {
  return {
    version: 1,
    readOnly: true,
    what: 'Tracked small-spray opportunities with repeat pings until the net closes below the measured break-even gap; read-only, no send.',
    intervalMs: REPEAT_PING_INTERVAL_MS,
    intervalLabel: REPEAT_PING_INTERVAL_LABEL,
    rateLimitBackoffMs: REPEAT_PING_RATE_LIMIT_BACKOFF_MS,
    logFile: REPEAT_PING_LOG_FILE,
    opportunities: [],
  };
}

/** Insert or replace one tracked opportunity by id, never duplicating it. */
export function upsertPingLog(log: PingLogFile, opportunity: TrackedOpportunity): PingLogFile {
  const others = log.opportunities.filter((row) => row.id !== opportunity.id);
  return { ...log, opportunities: [...others, opportunity].sort((a, b) => a.id.localeCompare(b.id)) };
}

const REPEAT_PING_MAX_PINGS = 1_000;

export interface TrackOpportunityDeps {
  /** Fresh read-only sample of the same chain/route/size. A rejection is FAILED. */
  freshSample: (opportunity: TrackedOpportunity) => Promise<OpportunitySample>;
  /** Persist the whole log after every ping. */
  writeLog: (log: PingLogFile) => void | Promise<void>;
  /** Print one summary line per ping. */
  onLine: (line: string) => void;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  /** Optional safety cap for tests and manual runs. */
  maxPings?: number;
}

export interface TrackOpportunityResult {
  opportunity: TrackedOpportunity;
  log: PingLogFile;
  lines: string[];
  sleeps: number[];
}

function round8(value: number): number {
  return Math.round(value * 1e8) / 1e8;
}

/** True for a 429 or a rate-limit message, checked before anything treats a read as a market close. */
export function isRateLimitError(error: unknown): boolean {
  const text =
    error instanceof Error ? `${error.name} ${error.message}` : typeof error === 'string' ? error : String(error);
  return /\b429\b|too many requests|rate[\s-]*limit|limit exceeded|compute units? per second/i.test(text);
}

export function failedSample(input: {
  reason: string;
  source?: string;
  readAtMs?: number;
  sampleCount?: number;
  rateLimited?: boolean;
}): OpportunitySampleFailed {
  const stamp = dualTime(input.readAtMs ?? Date.now());
  return {
    ok: false,
    reason: input.reason,
    source: input.source ?? REPEAT_PING_SOURCE,
    readAtUtc: stamp.utc,
    readAtLosAngeles: stamp.losAngeles,
    sampleCount: input.sampleCount ?? 1,
    ...(input.rateLimited === true ? { rateLimited: true } : {}),
  };
}

export type InitialScanStep<T> = { ok: true; value: T } | { ok: false; sample: OpportunitySample };

export interface InitialScanRateLimitState {
  /** Shared across the whole initial scan so only the first rate-limit error backs off. */
  backoffUsed: boolean;
}

export interface InitialScanRateLimitResult<T> {
  step: InitialScanStep<T>;
  /** Sleeps made by this call (one 300,000 ms sleep after the first rate-limit error). */
  sleeps: number[];
  lines: string[];
  /** True when this call used the one allowed first-rate-limit backoff. */
  backedOff: boolean;
}

/**
 * Run one initial scan step with the same first rate-limit rule as a tracked
 * ping: the first rate-limit error prints FAILED (never zero), backs off for
 * the named backoff once and retries once; a second failure returns FAILED.
 * A shared state flag lets one initial scan back off only once across chains.
 */
export async function runInitialScanWithRateLimitBackoff<T>(
  scan: () => Promise<InitialScanStep<T>>,
  deps: { sleep: (ms: number) => Promise<void>; onLine?: (line: string) => void },
  state: InitialScanRateLimitState = { backoffUsed: false },
): Promise<InitialScanRateLimitResult<T>> {
  const sleeps: number[] = [];
  const lines: string[] = [];
  let step = await scan();
  let backedOff = false;
  if (!step.ok && !step.sample.ok && step.sample.rateLimited === true && !state.backoffUsed) {
    state.backoffUsed = true;
    backedOff = true;
    const line =
      `Initial scan hit a rate limit: FAILED — ${step.sample.reason}; no zero was assumed; ` +
      `read ${step.sample.readAtLosAngeles} (${step.sample.readAtUtc}) from ${step.sample.source} (n=${step.sample.sampleCount}); ` +
      `backing off ${REPEAT_PING_RATE_LIMIT_BACKOFF_MS} ms before one retry.`;
    lines.push(line);
    deps.onLine?.(line);
    sleeps.push(REPEAT_PING_RATE_LIMIT_BACKOFF_MS);
    await deps.sleep(REPEAT_PING_RATE_LIMIT_BACKOFF_MS);
    step = await scan();
  }
  return { step, sleeps, lines, backedOff };
}

/** Plain-words summary line for one ping, with the California time. */
export function formatOpportunityPing(id: string, ping: OpportunityPing, final = false): string {
  if (ping.status === 'FAILED') {
    return (
      `Ping ${ping.ping} for opportunity ${id}: FAILED — ${ping.reason}; no zero was assumed; ` +
      `read ${ping.readAtLosAngeles} (${ping.atUtc}) from ${ping.source} (n=${ping.sampleCount})` +
      `${final ? '; stopped on the failed read' : ''}.`
    );
  }
  const gap = ping.grossGapUsd === null ? 'FAILED' : `$${ping.grossGapUsd.toFixed(8)}`;
  const net = ping.netUsd === null ? 'FAILED' : `$${ping.netUsd.toFixed(8)}`;
  if (ping.status === 'CLOSED') {
    return (
      `Ping ${ping.ping} for opportunity ${id}: CLOSED — gross gap ${gap}, net after fees and gas ${net}; ` +
      `below break-even at block ${ping.block ?? 'FAILED'}; read ${ping.readAtLosAngeles} (${ping.atUtc}) from ${ping.source} (n=${ping.sampleCount}); ` +
      `gap closed at ${ping.atLosAngeles} (${ping.atUtc}). Stopped.`
    );
  }
  return (
    `Ping ${ping.ping} for opportunity ${id}: OPEN above break-even — gross gap ${gap}, net after fees and gas ${net}; ` +
    `block ${ping.block ?? 'FAILED'}; read ${ping.readAtLosAngeles} (${ping.atUtc}) from ${ping.source} (n=${ping.sampleCount}); ` +
    `next ping in ${REPEAT_PING_INTERVAL_LABEL}.`
  );
}

function pingFromSample(ping: number, sample: OpportunitySample, above: boolean): OpportunityPing {
  if (!sample.ok) {
    return {
      ping,
      status: 'FAILED',
      atUtc: sample.readAtUtc,
      atLosAngeles: sample.readAtLosAngeles,
      block: null,
      grossGapUsd: null,
      netUsd: null,
      reason: sample.reason,
      source: sample.source,
      readAtLosAngeles: sample.readAtLosAngeles,
      sampleCount: sample.sampleCount,
    };
  }
  return {
    ping,
    status: above ? 'ABOVE_BREAK_EVEN' : 'CLOSED',
    atUtc: sample.readAtUtc,
    atLosAngeles: sample.readAtLosAngeles,
    block: sample.block,
    grossGapUsd: sample.grossGapUsd,
    netUsd: sample.netUsd,
    reason: above ? 'gross gap above measured break-even and net above zero' : 'net closed below the break-even threshold',
    source: sample.source,
    readAtLosAngeles: sample.readAtLosAngeles,
    sampleCount: sample.sampleCount,
  };
}

async function writeAndRecord(
  deps: TrackOpportunityDeps,
  log: PingLogFile,
  opportunity: TrackedOpportunity,
): Promise<PingLogFile> {
  const nextLog = upsertPingLog(log, opportunity);
  await deps.writeLog(nextLog);
  return nextLog;
}

function appendPing(opportunity: TrackedOpportunity, ping: OpportunityPing): TrackedOpportunity {
  return {
    ...opportunity,
    pingTimes: [...opportunity.pingTimes, { atUtc: ping.atUtc, atLosAngeles: ping.atLosAngeles }],
    pings: [...opportunity.pings, ping],
  };
}

/**
 * Track one opportunity from its first real ping until its net closes below
 * break-even, or until a failed read stops it loudly. The initial sample must
 * already clear the measured break-even threshold.
 */
export async function trackArbSprayOpportunity(
  initial: OpportunitySampleOk,
  deps: TrackOpportunityDeps,
  existingLog: PingLogFile = createPingLog(),
): Promise<TrackOpportunityResult> {
  const verdict = aboveBreakEven(initial);
  if (!verdict.ok || verdict.threshold === null) {
    throw new Error(`cannot track an opportunity that is not above break-even: ${verdict.reason}`);
  }
  const id = opportunityId(initial.chain, initial.route, initial.sizeUsd);
  const initialStamp = dualTime(deps.now());
  const firstPing = pingFromSample(1, initial, true);
  let opportunity: TrackedOpportunity = {
    id,
    chain: initial.chain,
    route: initial.route,
    sizeUsd: initial.sizeUsd,
    grossGapUsd: round8(initial.grossGapUsd),
    netUsd: round8(initial.netUsd),
    block: initial.block,
    source: initial.source,
    readAtLosAngeles: initial.readAtLosAngeles,
    sampleCount: initial.sampleCount,
    firstSeenAtUtc: Number.isFinite(Date.parse(initial.readAtUtc)) ? initial.readAtUtc : initialStamp.utc,
    firstSeenAtLosAngeles: initial.readAtLosAngeles,
    threshold: verdict.threshold,
    pingTimes: [],
    pings: [],
    gapClosedAtUtc: null,
    gapClosedAtLosAngeles: null,
    stopped: null,
  };
  let log = existingLog;
  const lines: string[] = [];
  const sleeps: number[] = [];
  opportunity = appendPing(opportunity, { ...firstPing, atUtc: opportunity.firstSeenAtUtc, atLosAngeles: opportunity.firstSeenAtLosAngeles });
  const firstLine = formatOpportunityPing(id, opportunity.pings[0] as OpportunityPing);
  lines.push(firstLine);
  deps.onLine(firstLine);
  log = await writeAndRecord(deps, log, opportunity);

  const maxPings = deps.maxPings ?? REPEAT_PING_MAX_PINGS;
  let backoffUsed = false;
  const doSleep = async (ms: number): Promise<void> => {
    sleeps.push(ms);
    await deps.sleep(ms);
  };
  const readFresh = async (): Promise<OpportunitySample> => {
    try {
      return await deps.freshSample(opportunity);
    } catch (error) {
      const message = error instanceof Error ? (error.message.split(/\r?\n/)[0] ?? error.name) : String(error);
      return failedSample({ reason: message, rateLimited: isRateLimitError(error) });
    }
  };

  while (opportunity.pings.length < maxPings) {
    await doSleep(REPEAT_PING_INTERVAL_MS);
    let sample = await readFresh();
    if (!sample.ok && sample.rateLimited === true && !backoffUsed) {
      backoffUsed = true;
      const failedPing = pingFromSample(opportunity.pings.length + 1, sample, false);
      opportunity = appendPing(opportunity, failedPing);
      const line = formatOpportunityPing(id, failedPing, false);
      lines.push(line);
      deps.onLine(line);
      log = await writeAndRecord(deps, log, opportunity);
      await doSleep(REPEAT_PING_RATE_LIMIT_BACKOFF_MS);
      sample = await readFresh();
    }
    const pingNumber = opportunity.pings.length + 1;
    if (!sample.ok) {
      const failedPing = pingFromSample(pingNumber, sample, false);
      opportunity = appendPing(opportunity, failedPing);
      opportunity = { ...opportunity, stopped: 'read_failed' };
      const line = formatOpportunityPing(id, failedPing, true);
      lines.push(line);
      deps.onLine(line);
      log = await writeAndRecord(deps, log, opportunity);
      return { opportunity, log, lines, sleeps };
    }
    const check = aboveBreakEven(sample);
    const ping = pingFromSample(pingNumber, sample, check.ok);
    opportunity = appendPing(opportunity, ping);
    if (check.ok) {
      const line = formatOpportunityPing(id, ping, false);
      lines.push(line);
      deps.onLine(line);
      log = await writeAndRecord(deps, log, opportunity);
      continue;
    }
    opportunity = {
      ...opportunity,
      gapClosedAtUtc: ping.atUtc,
      gapClosedAtLosAngeles: ping.atLosAngeles,
      stopped: 'gap_closed',
    };
    const line = formatOpportunityPing(id, ping, true);
    lines.push(line);
    deps.onLine(line);
    log = await writeAndRecord(deps, log, opportunity);
    return { opportunity, log, lines, sleeps };
  }
  opportunity = { ...opportunity, stopped: 'cap_reached' };
  const last = opportunity.pings[opportunity.pings.length - 1];
  if (last !== undefined) {
    const line = `Ping cap reached for opportunity ${id}: ${opportunity.pings.length} pings; the opportunity has not closed; read ${last.readAtLosAngeles} (${last.atUtc}). Stopped.`;
    lines.push(line);
    deps.onLine(line);
    log = await writeAndRecord(deps, log, opportunity);
  }
  return { opportunity, log, lines, sleeps };
}
