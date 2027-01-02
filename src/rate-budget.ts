// PURPOSE: One shared rate budget for every host the repository calls.
/**
 * One shared rate budget for every host the repository calls.
 *
 * Chenzo's rule (2026-12-26): never hit any rate limit. Pace every request
 * under the host limit with headroom, count quota before sending, spread load
 * across hosts and, on the first limit error, cut the rate and back off.
 *
 * The table lives in `config/rate-budget.json`. A host with no documented
 * numeric limit is FAILED and is never sent a request by this module. Every
 * caller asks this module before a network call; no caller counts its own
 * quota. The live record is written by `writeRateBudgetRecord` and shown on
 * the site live telemetry page.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const RATE_BUDGET_PATH = 'config/rate-budget.json';
export const RATE_LOCATIONS_PATH = 'config/rate-budget-locations.json';
export const RATE_BYPASS_PATH = 'config/rate-budget-bypass.json';
export const RATE_CALL_LOG_PATH = 'logs/call-log.jsonl';

/** One outbound call in the append-only call log used to rank the busiest hosts and endpoints. */
export interface RateCallLogRecord {
  schema: 'rate-call/v1';
  atUtc: string;
  atPt: string;
  jobId: string;
  hostId: string;
  host: string;
  endpoint: string;
  status: number | null;
  ok: boolean;
  limitError: boolean;
}

/** Hide key-shaped path segments and never write a query string into the call log. */
export function callEndpointLabel(url: string): string {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname
      .split('/')
      .map((part) => (part.length >= 16 || /^[A-Za-z0-9_-]{24,}$/.test(part) ? '[redacted]' : part))
      .join('/');
    return `${parsed.origin}${path === '/' ? '' : path}`;
  } catch {
    // strict: an unparseable URL has no endpoint label; callers already refused it before fetch
    return '[unparseable]';
  }
}

/** Append one call to the call log. A failed write is loud in the result, never a throw for the caller. */
export function appendRateCallLog(root: string, record: RateCallLogRecord): { ok: boolean; detail: string } {
  try {
    const full = join(root, RATE_CALL_LOG_PATH);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, `${JSON.stringify(record)}\n`, { encoding: 'utf8', flag: 'a' });
    return { ok: true, detail: RATE_CALL_LOG_PATH };
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) };
  }
}

export interface RateQuota {
  amount: number;
  unit: string;
  windowSeconds: number;
  costPerCall: number;
}

/** One vendor documentation check: the page looked at, the California read time and what it says. */
export interface DocCheckEntry {
  url: string;
  readAtPt: string;
  says: string;
}

export type LimitStatus = 'OK' | 'OPERATOR_BUDGET' | 'NOT_CALLED' | 'FAILED';

export interface RateHost {
  id: string;
  host: string;
  calledFor: string;
  kind: string;
  limit: number | null;
  unit: string;
  windowSeconds: number;
  limitStatus: LimitStatus;
  limitNote: string;
  sourceUrl: string;
  sourceReadAt: string;
  docCheck?: DocCheckEntry[];
  headroomPct: number;
  budgetPerMinute: number;
  callCost: number;
  costUnit: string;
  liveState: string;
  fallbacks: string[];
  quota?: RateQuota;
  dailyLimit?: number;
  burst?: number;
  margin?: number;
  keyEnv?: string;
  paidDecision?: string;
  needsChenzo?: string;
  /** Every file and line in the codebase that calls or lists this host. Filled from RATE_LOCATIONS_PATH. */
  locations?: string[];
}

export interface RateJob {
  id: string;
  description: string;
  hosts: string[];
  callsPerMinute?: Record<string, number>;
  callsPerRun?: Record<string, number>;
  cadenceMinutes?: number;
}

export interface RateBudgetConfig {
  schema: string;
  readAt: string;
  readAtPt?: string;
  what?: string;
  defaults: {
    headroomPct: number;
    limitErrorBackoffMs: number;
    downBackoffMs: number;
    minRateMultiplier: number;
    maxRateMultiplier?: number;
    maxWaitMs: number;
  };
  hosts: RateHost[];
  jobs: RateJob[];
  radarBefore?: {
    source?: string;
    plannedCalls?: Record<string, number>;
    fixedPaceMs?: number;
    sharedQuotaTracking?: boolean;
    headroomPct?: number;
  };
}

export interface RateBudgetEvent {
  at: number;
  kind: 'rate-limit' | 'down' | 'fallback' | 'wait' | 'limit-failed' | 'refused';
  hostId: string;
  jobId: string;
  message: string;
}

export interface RateBudgetLease {
  jobId: string;
  hostId: string;
  host: string;
  at: number;
  costCalls: number;
  costUnits: number;
  recorded: boolean;
}

export class RateBudgetRefusal extends Error {
  readonly code: 'unknown_job' | 'unlisted_host' | 'unsupported_scheme' | 'all_hosts_unavailable' | 'wait_too_long';
  readonly details: string[];
  constructor(code: RateBudgetRefusal['code'], message: string, details: readonly string[] = []) {
    super(message);
    this.name = 'RateBudgetRefusal';
    this.code = code;
    this.details = [...details];
  }
}

interface HostState {
  spec: RateHost;
  windowStart: number;
  windowUsed: number;
  windowUnits: number;
  minuteStart: number;
  minuteUsed: number;
  dayStart: number;
  dayUsed: number;
  quotaStart: number;
  quotaUsed: number;
  tokens: number;
  capacity: number;
  lastRefill: number;
  rateMultiplier: number;
  limitErrors: number;
  blockedUntil: number;
  state: 'OK' | 'COOLDOWN' | 'FAILED';
  reason?: string;
  lastError: string | null;
  totalCalls: number;
  lastUsedAt: number;
}

interface Availability {
  ok: boolean;
  waitMs: number | null;
  reason: string;
  skipped: boolean;
}

export interface RateHostSnapshot {
  id: string;
  host: string;
  calledFor: string;
  limit: number | null;
  unit: string;
  limitStatus: LimitStatus;
  budgetPerMinute: number;
  plannedPerMinute: number;
  headroomPct: number;
  callCost: number;
  costUnit: string;
  callsMade: number;
  callsInWindow: number;
  callsLeftWindow: number;
  callsInMinute: number;
  callsLeftMinute: number;
  timeToResetSeconds: number;
  minuteResetSeconds: number;
  rateMultiplier: number;
  state: string;
  active: boolean;
  liveState: string;
  fallbacks: string[];
  sourceUrl: string;
  sourceReadAt: string;
  windowSeconds: number;
  limitNote: string;
  resetAtUtc: string;
  lastError: string | null;
  locations: string[];
  keyEnv?: string;
  needsChenzo?: string;
}

export interface RateBudgetSnapshot {
  schema: 'rate-budget-live/v1';
  generatedAtUtc: string;
  generatedAtPt: string;
  activeHostId: string | null;
  activeHost: string | null;
  totalSafeCallsPerHour: number;
  hosts: RateHostSnapshot[];
  jobs: Array<{ id: string; description: string; hosts: string[] }>;
  events: RateBudgetEvent[];
  radarScan: RadarScanCost;
  selectedJobId?: string;
}

export interface RadarScanCost {
  before: { totalCalls: number; callsByHost: Record<string, number>; fixedPaceMs: number; sharedQuotaTracking: boolean; headroomPct: number };
  after: {
    plannedCalls: number;
    sentCalls: number;
    skippedCalls: number;
    callsByHost: Record<string, number>;
    skippedHosts: string[];
  };
}

export function loadRateBudgetConfig(root: string = process.cwd()): RateBudgetConfig {
  const path = join(root, RATE_BUDGET_PATH);
  if (!existsSync(path)) throw new Error(`rate budget config is missing: ${RATE_BUDGET_PATH}`);
  const config = JSON.parse(readFileSync(path, 'utf8')) as RateBudgetConfig;
  const locationsPath = join(root, RATE_LOCATIONS_PATH);
  if (existsSync(locationsPath)) {
    try {
      const parsed = JSON.parse(readFileSync(locationsPath, 'utf8')) as PhaseLocationsFile;
      for (const row of config.hosts) {
        const locations = parsed.hosts?.[row.id];
        if (Array.isArray(locations)) row.locations = [...locations];
      }
    } catch {
      // strict: a malformed locations file is reported by checkRateBudgetLocations; the table still loads
    }
  }
  return config;
}

function finitePositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function nonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/** True when a row carries a usable number: a vendor limit (OK) or a clearly labelled operator budget. */
export function hasUsableLimit(spec: RateHost): boolean {
  return spec.limitStatus === 'OK' || spec.limitStatus === 'OPERATOR_BUDGET';
}

function unusableReason(spec: RateHost): string {
  return spec.limitStatus === 'NOT_CALLED'
    ? 'NOT CALLED: link or reference row; no request sent'
    : 'LIMIT FAILED: no documented numeric limit';
}

function isComputeLimit(spec: RateHost): boolean {
  return /compute unit/i.test(spec.unit) || /compute unit/i.test(spec.costUnit);
}

/** Allowed calls in the host's own limit window after keeping headroom unused. */
export function allowedWindowCalls(spec: RateHost): number {
  if (!hasUsableLimit(spec) || spec.limit === null) return 0;
  const base = spec.limit * (1 - spec.headroomPct / 100);
  if (isComputeLimit(spec)) {
    const perCall = spec.callCost > 0 ? spec.callCost : 1;
    return Math.floor(base / perCall);
  }
  return Math.max(1, Math.floor(base));
}

/** Allowed units in the host's own limit window (compute units or calls). */
export function allowedWindowUnits(spec: RateHost): number {
  if (!hasUsableLimit(spec) || spec.limit === null) return 0;
  const base = spec.limit * (1 - spec.headroomPct / 100);
  return isComputeLimit(spec) ? Math.floor(base) : Math.max(1, Math.floor(base));
}

export function allowedCallsPerMinute(spec: RateHost): number {
  if (!hasUsableLimit(spec) || spec.limit === null || spec.windowSeconds <= 0) return 0;
  const perMinute = (spec.limit * 60 * (1 - spec.headroomPct / 100)) / spec.windowSeconds;
  return Math.floor(isComputeLimit(spec) ? perMinute / Math.max(1, spec.callCost) : perMinute);
}

/** Validate every rule in the table. Returns an empty list when the table is sound. */
export function validateRateBudgetConfig(config: RateBudgetConfig): string[] {
  const errors: string[] = [];
  if (config.schema !== 'rate-budget/v1') errors.push('schema must be rate-budget/v1');
  if (!Array.isArray(config.hosts) || config.hosts.length === 0) errors.push('hosts must be a non-empty list');
  if (!Array.isArray(config.jobs) || config.jobs.length === 0) errors.push('jobs must be a non-empty list');
  const ids = new Set<string>();
  const hostNames = new Map<string, string>();
  for (const spec of config.hosts) {
    const label = `host ${spec.id || '(no id)'}`;
    if (typeof spec.id !== 'string' || spec.id.trim() === '') errors.push('a host row has no id');
    else if (ids.has(spec.id)) errors.push(`duplicate host id: ${spec.id}`);
    else ids.add(spec.id);
    if (typeof spec.host !== 'string' || spec.host.trim() === '') errors.push(`${label}: host is blank`);
    else if (hostNames.has(spec.host) && spec.kind !== 'explorer-link') errors.push(`${label}: host ${spec.host} is also row ${hostNames.get(spec.host)}`);
    else hostNames.set(spec.host, spec.id);
    if (typeof spec.calledFor !== 'string' || spec.calledFor.trim() === '') errors.push(`${label}: what it is called for is blank`);
    if (typeof spec.sourceUrl !== 'string' || !/^https?:\/\//.test(spec.sourceUrl)) errors.push(`${label}: limit source URL is missing`);
    if (typeof spec.sourceReadAt !== 'string' || spec.sourceReadAt.trim() === '') errors.push(`${label}: limit source read time is missing`);
    if (Array.isArray(spec.docCheck)) {
      for (const entry of spec.docCheck) {
        if (typeof entry.url !== 'string' || !/^https?:\/\//.test(entry.url)) errors.push(`${label}: a doc check entry is missing its source URL`);
        if (typeof entry.readAtPt !== 'string' || entry.readAtPt.trim() === '') errors.push(`${label}: a doc check entry is missing its California read time`);
        if (typeof entry.says !== 'string' || entry.says.trim() === '') errors.push(`${label}: a doc check entry is missing what the page says`);
      }
    } else if (spec.docCheck !== undefined) {
      errors.push(`${label}: docCheck must be a list when present`);
    }
    if ((spec.limitStatus === 'OPERATOR_BUDGET' || spec.limitStatus === 'NOT_CALLED') && (!Array.isArray(spec.docCheck) || spec.docCheck.length === 0)) {
      errors.push(`${label}: ${spec.limitStatus} row needs at least one doc check entry as proof`);
    }
    if (spec.limitStatus === 'FAILED') {
      if (spec.limit !== null) errors.push(`${label}: FAILED limit must be null, never guessed`);
      if (spec.budgetPerMinute !== 0) errors.push(`${label}: FAILED limit must have budget 0`);
    } else if (spec.limitStatus === 'NOT_CALLED') {
      if (spec.limit !== null) errors.push(`${label}: NOT_CALLED row must have limit null`);
      if (spec.budgetPerMinute !== 0) errors.push(`${label}: NOT_CALLED row must have budget 0`);
      if (Array.isArray(spec.fallbacks) && spec.fallbacks.length > 0) errors.push(`${label}: NOT_CALLED row must have no fallbacks`);
    } else if (spec.limitStatus === 'OK' || spec.limitStatus === 'OPERATOR_BUDGET') {
      if (spec.limitStatus === 'OPERATOR_BUDGET' && !/operator/i.test(spec.limitNote)) {
        errors.push(`${label}: OPERATOR_BUDGET limitNote must name it as an operator budget, not a vendor limit`);
      }
      if (!finitePositive(spec.limit)) errors.push(`${label}: ${spec.limitStatus} limit must be a positive number`);
      if (!finitePositive(spec.windowSeconds)) errors.push(`${label}: windowSeconds must be positive`);
      if (!nonNegative(spec.headroomPct) || spec.headroomPct >= 100) errors.push(`${label}: headroomPct must be 0 to below 100`);
      if (!finitePositive(spec.budgetPerMinute)) errors.push(`${label}: budgetPerMinute must be positive`);
      else if (finitePositive(spec.limit) && finitePositive(spec.windowSeconds)) {
        const cap = allowedCallsPerMinute(spec);
        // A long-window row (for example 200 calls per day) has a sub-1 per-minute cap;
        // the window cap governs, so a positive integer minute throttle of 1 is allowed.
        const effectiveCap = Math.max(cap, allowedWindowCalls(spec) >= 1 ? 1 : 0);
        if (spec.budgetPerMinute > effectiveCap + 1e-9) errors.push(`${label}: budgetPerMinute ${spec.budgetPerMinute} crosses the headroom cap ${cap}`);
      }
      if (spec.dailyLimit !== undefined) {
        if (!finitePositive(spec.dailyLimit)) errors.push(`${label}: dailyLimit must be positive`);
        else if (spec.headroomPct >= 100) errors.push(`${label}: daily headroom is invalid`);
      }
    } else errors.push(`${label}: limitStatus must be OK, OPERATOR_BUDGET, NOT_CALLED or FAILED`);
    if (!finitePositive(spec.callCost)) errors.push(`${label}: callCost must be positive`);
    if (!Array.isArray(spec.fallbacks)) errors.push(`${label}: fallbacks must be a list`);
    if (spec.quota !== undefined) {
      if (!finitePositive(spec.quota.amount) || !finitePositive(spec.quota.windowSeconds) || !finitePositive(spec.quota.costPerCall)) {
        errors.push(`${label}: quota needs a positive amount, windowSeconds and costPerCall`);
      }
    }
  }
  for (const spec of config.hosts) {
    for (const fallback of spec.fallbacks) if (!ids.has(fallback)) errors.push(`host ${spec.id}: fallback ${fallback} is not in the host table`);
  }
  const jobIds = new Set<string>();
  for (const job of config.jobs) {
    if (typeof job.id !== 'string' || job.id.trim() === '') errors.push('a job has no id');
    else if (jobIds.has(job.id)) errors.push(`duplicate job id: ${job.id}`);
    else jobIds.add(job.id);
    if (!Array.isArray(job.hosts) || job.hosts.length === 0) errors.push(`job ${job.id}: hosts must not be empty`);
    for (const hostId of job.hosts ?? []) {
      if (!ids.has(hostId)) errors.push(`job ${job.id}: host ${hostId} is not in the host table`);
      else if (config.hosts.find((host) => host.id === hostId)?.limitStatus === 'NOT_CALLED') {
        errors.push(`job ${job.id}: host ${hostId} is marked NOT_CALLED and cannot be in a job`);
      }
    }
    for (const hostId of Object.keys(job.callsPerMinute ?? {})) if (!ids.has(hostId)) errors.push(`job ${job.id}: callsPerMinute host ${hostId} is not in the host table`);
    for (const hostId of Object.keys(job.callsPerRun ?? {})) if (!ids.has(hostId)) errors.push(`job ${job.id}: callsPerRun host ${hostId} is not in the host table`);
    if (job.callsPerRun !== undefined && !finitePositive(job.cadenceMinutes)) errors.push(`job ${job.id}: callsPerRun needs cadenceMinutes`);
    for (const [hostId, calls] of Object.entries(job.callsPerMinute ?? {})) {
      if (!nonNegative(calls)) errors.push(`job ${job.id}: callsPerMinute ${hostId} must not be negative`);
    }
    for (const [hostId, calls] of Object.entries(job.callsPerRun ?? {})) {
      if (!nonNegative(calls)) errors.push(`job ${job.id}: callsPerRun ${hostId} must not be negative`);
    }
  }
  const scheduled = schedulePerMinute(config);
  for (const spec of config.hosts) {
    const planned = scheduled[spec.id] ?? 0;
    if (!hasUsableLimit(spec)) continue;
    if (planned > spec.budgetPerMinute + 1e-9) {
      errors.push(`host ${spec.id}: scheduled ${planned.toFixed(4)} calls/min crosses our budget ${spec.budgetPerMinute}/min`);
    }
    const plannedWindow = planned * (spec.windowSeconds / 60);
    if (plannedWindow > allowedWindowCalls(spec) + 1e-9) {
      errors.push(`host ${spec.id}: scheduled ${plannedWindow.toFixed(4)} calls per ${spec.windowSeconds}s window crosses the window headroom cap ${allowedWindowCalls(spec)}`);
    }
    if (spec.dailyLimit !== undefined) {
      const allowedDay = spec.dailyLimit * (1 - spec.headroomPct / 100);
      const plannedDay = planned * 1440;
      if (plannedDay > allowedDay + 1e-6) {
        errors.push(`host ${spec.id}: scheduled ${plannedDay.toFixed(1)} calls/day crosses the daily headroom cap ${allowedDay}`);
      }
    }
    if (spec.quota !== undefined) {
      const allowedQuota = spec.quota.amount * (1 - spec.headroomPct / 100);
      const plannedQuota = planned * (spec.quota.windowSeconds / 60) * spec.quota.costPerCall;
      if (plannedQuota > allowedQuota + 1e-6) {
        errors.push(`host ${spec.id}: scheduled ${plannedQuota.toFixed(1)} ${spec.quota.unit} crosses the quota headroom cap ${allowedQuota}`);
      }
    }
  }
  return errors;
}

/** Calls per minute the one planned schedule adds up to for each host. */
export function schedulePerMinute(config: RateBudgetConfig): Record<string, number> {
  const out: Record<string, number> = {};
  for (const job of config.jobs) {
    for (const [hostId, calls] of Object.entries(job.callsPerMinute ?? {})) {
      out[hostId] = (out[hostId] ?? 0) + calls;
    }
    if (job.callsPerRun !== undefined && finitePositive(job.cadenceMinutes)) {
      for (const [hostId, calls] of Object.entries(job.callsPerRun)) {
        out[hostId] = (out[hostId] ?? 0) + calls / job.cadenceMinutes;
      }
    }
  }
  return out;
}

/** Safe calls per hour the whole system may make, summed over hosts with a documented limit. */
export function safeCallsPerHour(config: RateBudgetConfig): number {
  let total = 0;
  for (const spec of config.hosts) {
    if (!hasUsableLimit(spec)) continue;
    let perMinute = spec.budgetPerMinute;
    if (spec.dailyLimit !== undefined) perMinute = Math.min(perMinute, (spec.dailyLimit * (1 - spec.headroomPct / 100)) / 1440);
    if (spec.quota !== undefined) {
      const quotaMinutes = (spec.quota.windowSeconds * (1 - spec.headroomPct / 100)) / 60;
      const quotaCallsPerMinute = spec.quota.amount / quotaMinutes / spec.quota.costPerCall;
      perMinute = Math.min(perMinute, quotaCallsPerMinute);
    }
    total += perMinute * 60;
  }
  return Math.round(total);
}

export function radarScanCost(config: RateBudgetConfig): RadarScanCost {
  const beforeCalls = config.radarBefore?.plannedCalls ?? {};
  const beforeTotal = Object.values(beforeCalls).reduce((sum, value) => sum + value, 0);
  const job = config.jobs.find((item) => item.id === 'radar-scan');
  const planned = job?.callsPerRun ?? {};
  const byId = new Map(config.hosts.map((spec) => [spec.id, spec]));
  const callsByHost: Record<string, number> = {};
  const skippedHosts: string[] = [];
  let sent = 0;
  let plannedTotal = 0;
  for (const [hostId, calls] of Object.entries(planned)) {
    const hostLabel = byId.get(hostId)?.host ?? hostId;
    plannedTotal += calls;
    const spec = byId.get(hostId);
    if (spec !== undefined && hasUsableLimit(spec)) {
      callsByHost[hostLabel] = calls;
      sent += calls;
    } else {
      skippedHosts.push(hostLabel);
    }
  }
  const beforeByHost: Record<string, number> = {};
  for (const [hostId, calls] of Object.entries(beforeCalls)) {
    const label = byId.get(hostId)?.host ?? hostId;
    beforeByHost[label] = calls;
  }
  return {
    before: {
      totalCalls: beforeTotal,
      callsByHost: beforeByHost,
      fixedPaceMs: config.radarBefore?.fixedPaceMs ?? 400,
      sharedQuotaTracking: config.radarBefore?.sharedQuotaTracking ?? false,
      headroomPct: config.radarBefore?.headroomPct ?? 0,
    },
    after: { plannedCalls: plannedTotal, sentCalls: sent, skippedCalls: plannedTotal - sent, callsByHost, skippedHosts },
  };
}

function windowResetAt(start: number, now: number, windowMs: number): number {
  if (start <= 0) return now + windowMs;
  const elapsed = now - start;
  if (elapsed < windowMs) return start + windowMs;
  // Ordered fixed windows from the first call in each window.
  const buckets = Math.floor(elapsed / windowMs);
  return start + buckets * windowMs + windowMs;
}

function ptString(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  }).formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes): string => parts.find((part) => part.type === type)?.value ?? '';
  return `${pick('year')}-${pick('month')}-${pick('day')} ${pick('hour')}:${pick('minute')}:${pick('second')} ${pick('timeZoneName')}`;
}

export interface RateBudgetOptions {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  onEvent?: (event: RateBudgetEvent) => void;
  onCall?: (record: RateCallLogRecord) => void;
  callLogRoot?: string;
  maxWaitMs?: number;
  limitErrorBackoffMs?: number;
  downBackoffMs?: number;
  minRateMultiplier?: number;
}

/**
 * The one controller. Every acquire reserves one call before the request is
 * sent. It refuses a FAILED-limit host, a host with no calls left in its
 * window, a host with no minute budget left, a host whose headroom is crossed,
 * a host with no compute-unit quota left, and a host that is cooling down.
 * When the first host cannot take the call it moves to the next host in the
 * job order before any limit is reached.
 */
export class RateBudgetController {
  readonly config: RateBudgetConfig;
  private readonly states = new Map<string, HostState>();
  private readonly byHost = new Map<string, string>();
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly onEvent: ((event: RateBudgetEvent) => void) | undefined;
  private readonly maxWaitMs: number;
  private readonly limitErrorBackoffMs: number;
  private readonly downBackoffMs: number;
  private readonly minRateMultiplier: number;
  private readonly onCall: ((record: RateCallLogRecord) => void) | undefined;
  private readonly callLogRoot: string | undefined;
  private readonly scheduled: Record<string, number>;
  private readonly recorded: RateBudgetEvent[] = [];
  private activeHostId: string | null = null;

  constructor(config: RateBudgetConfig, options: RateBudgetOptions = {}) {
    const errors = validateRateBudgetConfig(config);
    if (errors.length > 0) throw new Error(`rate budget config FAILED: ${errors.join('; ')}`);
    this.config = config;
    this.now = options.now ?? (() => Date.now());
    this.sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    this.onEvent = options.onEvent;
    this.maxWaitMs = Math.max(0, options.maxWaitMs ?? config.defaults.maxWaitMs);
    this.limitErrorBackoffMs = Math.max(0, options.limitErrorBackoffMs ?? config.defaults.limitErrorBackoffMs);
    this.downBackoffMs = Math.max(0, options.downBackoffMs ?? config.defaults.downBackoffMs);
    this.minRateMultiplier = Math.min(1, Math.max(0.01, options.minRateMultiplier ?? config.defaults.minRateMultiplier));
    this.onCall = options.onCall;
    this.callLogRoot = options.callLogRoot;
    this.scheduled = schedulePerMinute(config);
    const started = this.now();
    for (const spec of config.hosts) {
      const capacity = Math.max(1, spec.burst ?? spec.budgetPerMinute);
      this.states.set(spec.id, {
        spec,
        windowStart: 0,
        windowUsed: 0,
        windowUnits: 0,
        minuteStart: 0,
        minuteUsed: 0,
        dayStart: 0,
        dayUsed: 0,
        quotaStart: 0,
        quotaUsed: 0,
        tokens: hasUsableLimit(spec) ? capacity : 0,
        capacity,
        lastRefill: started,
        rateMultiplier: 1,
        limitErrors: 0,
        blockedUntil: 0,
        state: hasUsableLimit(spec) ? 'OK' : 'FAILED',
        reason: hasUsableLimit(spec) ? undefined : unusableReason(spec),
        lastError: null,
        totalCalls: 0,
        lastUsedAt: 0,
      });
      this.byHost.set(spec.host.toLowerCase(), spec.id);
    }
  }

  /** The row for a host name or URL, when one exists. */
  hostIdFor(urlOrHost: string): string | undefined {
    const raw = urlOrHost.trim().toLowerCase();
    if (/^[a-z][a-z0-9+.-]*:\/\//.test(raw)) {
      let parsed: URL;
      try {
        parsed = new URL(urlOrHost);
      } catch {
        // strict: unparseable URL has no row; caller gets the unlisted-host refusal
        return undefined;
      }
      const host = parsed.host.toLowerCase();
      const path = parsed.pathname.replace(/\/+$/, '').toLowerCase();
      if (path !== '') {
        const withPath = this.byHost.get(`${host}${path}`);
        if (withPath !== undefined) return withPath;
      }
      return this.byHost.get(host);
    }
    return this.byHost.get(raw.replace(/\/+$/, ''));
  }

  hostSpec(hostId: string): RateHost | undefined {
    return this.states.get(hostId)?.spec;
  }

  /** Record a live probe result in this run's snapshot without changing the limit table. */
  setLiveState(hostId: string, liveState: string): void {
    const spec = this.states.get(hostId)?.spec;
    if (spec !== undefined) spec.liveState = liveState;
  }

  hostOrder(jobId: string): string[] {
    const job = this.config.jobs.find((item) => item.id === jobId);
    if (job === undefined) throw new RateBudgetRefusal('unknown_job', `rate budget job ${jobId} is not in ${RATE_BUDGET_PATH}`);
    return [...job.hosts];
  }

  /** True when this host has a documented limit and is not failed or cooling. */
  isAvailable(hostId: string): boolean {
    const state = this.states.get(hostId);
    if (state === undefined) return false;
    const now = this.now();
    this.expire(state, now);
    return this.evaluate(state, now).ok;
  }

  private emit(kind: RateBudgetEvent['kind'], hostId: string, jobId: string, message: string, at: number): void {
    const event: RateBudgetEvent = { at, kind, hostId, jobId, message };
    this.recorded.push(event);
    if (this.recorded.length > 500) this.recorded.shift();
    this.onEvent?.(event);
  }

  private expire(state: HostState, now: number): void {
    if (!hasUsableLimit(state.spec)) {
      state.state = 'FAILED';
      return;
    }
    if (state.blockedUntil > 0 && now >= state.blockedUntil) {
      state.blockedUntil = 0;
      if (state.state === 'COOLDOWN' || state.state === 'FAILED') {
        state.state = 'OK';
        state.reason = undefined;
      }
    }
  }

  private refill(state: HostState, now: number): void {
    const elapsedMs = Math.max(0, now - state.lastRefill);
    if (elapsedMs <= 0) return;
    const rate = (state.spec.budgetPerMinute / 60) * state.rateMultiplier;
    state.tokens = Math.min(state.capacity, state.tokens + (elapsedMs / 1000) * rate);
    state.lastRefill = now;
  }

  private rollWindows(state: HostState, now: number): void {
    const windowMs = state.spec.windowSeconds * 1000;
    if (state.windowStart === 0) state.windowStart = now;
    if (now - state.windowStart >= windowMs) {
      const buckets = Math.floor((now - state.windowStart) / windowMs);
      state.windowStart += buckets * windowMs;
      state.windowUsed = 0;
      state.windowUnits = 0;
    }
    if (state.minuteStart === 0) state.minuteStart = now;
    if (now - state.minuteStart >= 60_000) {
      const buckets = Math.floor((now - state.minuteStart) / 60_000);
      state.minuteStart += buckets * 60_000;
      state.minuteUsed = 0;
    }
    if (state.spec.dailyLimit !== undefined) {
      if (state.dayStart === 0) state.dayStart = now;
      if (now - state.dayStart >= 86_400_000) {
        const buckets = Math.floor((now - state.dayStart) / 86_400_000);
        state.dayStart += buckets * 86_400_000;
        state.dayUsed = 0;
      }
    }
    if (state.spec.quota !== undefined) {
      const quotaMs = state.spec.quota.windowSeconds * 1000;
      if (state.quotaStart === 0) state.quotaStart = now;
      if (now - state.quotaStart >= quotaMs) {
        const buckets = Math.floor((now - state.quotaStart) / quotaMs);
        state.quotaStart += buckets * quotaMs;
        state.quotaUsed = 0;
      }
    }
  }

  private evaluate(state: HostState, now: number): Availability {
    const spec = state.spec;
    if (!hasUsableLimit(spec) || spec.limit === null) {
      return { ok: false, waitMs: null, reason: unusableReason(spec), skipped: true };
    }
    if (state.state === 'FAILED') {
      return { ok: false, waitMs: null, reason: state.reason ?? 'host is marked FAILED', skipped: true };
    }
    if (now < state.blockedUntil) {
      return {
        ok: false,
        waitMs: state.blockedUntil - now,
        reason: `${state.state === 'COOLDOWN' ? 'cooling down' : 'host down'} for ${state.blockedUntil - now} ms`,
        skipped: false,
      };
    }
    this.refill(state, now);
    this.rollWindows(state, now);
    const costUnits = isComputeLimit(spec) ? spec.callCost : 1;
    if (state.windowUsed + 1 > allowedWindowCalls(spec)) {
      const reset = windowResetAt(state.windowStart, now, spec.windowSeconds * 1000);
      return { ok: false, waitMs: Math.max(1, reset - now), reason: `limit window budget reached (${allowedWindowCalls(spec)} calls with ${spec.headroomPct}% headroom)`, skipped: false };
    }
    if (state.windowUnits + costUnits > allowedWindowUnits(spec)) {
      const reset = windowResetAt(state.windowStart, now, spec.windowSeconds * 1000);
      return { ok: false, waitMs: Math.max(1, reset - now), reason: `limit window headroom crossed (${state.windowUnits + costUnits} > ${allowedWindowUnits(spec)} ${spec.unit})`, skipped: false };
    }
    const minuteCap = Math.max(1, Math.floor(spec.budgetPerMinute * state.rateMultiplier));
    if (state.minuteUsed + 1 > minuteCap) {
      const reset = windowResetAt(state.minuteStart, now, 60_000);
      return { ok: false, waitMs: Math.max(1, reset - now), reason: `planned minute budget reached (${minuteCap}/min)`, skipped: false };
    }
    if (spec.dailyLimit !== undefined) {
      const dailyCap = Math.floor(spec.dailyLimit * (1 - spec.headroomPct / 100));
      if (state.dayUsed + 1 > dailyCap) {
        return { ok: false, waitMs: null, reason: `daily headroom cap reached (${dailyCap} calls/day)`, skipped: true };
      }
    }
    if (spec.quota !== undefined) {
      const quotaCap = Math.floor(spec.quota.amount * (1 - spec.headroomPct / 100));
      if (state.quotaUsed + spec.quota.costPerCall > quotaCap) {
        return { ok: false, waitMs: null, reason: `quota headroom cap reached (${quotaCap} ${spec.quota.unit})`, skipped: true };
      }
    }
    if (state.tokens < 1) {
      const rate = (spec.budgetPerMinute / 60) * state.rateMultiplier;
      if (rate <= 0) return { ok: false, waitMs: null, reason: 'rate is zero', skipped: true };
      return { ok: false, waitMs: Math.ceil(((1 - state.tokens) / rate) * 1000), reason: 'pacing token bucket wait', skipped: false };
    }
    return { ok: true, waitMs: 0, reason: 'ready', skipped: false };
  }

  private consume(state: HostState, now: number): void {
    const spec = state.spec;
    state.tokens -= 1;
    state.windowUsed += 1;
    state.windowUnits += isComputeLimit(spec) ? spec.callCost : 1;
    state.minuteUsed += 1;
    if (spec.dailyLimit !== undefined) state.dayUsed += 1;
    if (spec.quota !== undefined) state.quotaUsed += spec.quota.costPerCall;
    state.totalCalls += 1;
    state.lastUsedAt = now;
  }

  /** Reserve one call on one named host now, for a caller with its own ordered loop. */
  tryLease(hostId: string, jobId: string): { ok: true; lease: RateBudgetLease } | { ok: false; waitMs: number | null; reason: string } {
    const state = this.states.get(hostId);
    if (state === undefined) return { ok: false, waitMs: null, reason: `host ${hostId} is not in the rate table` };
    const now = this.now();
    this.expire(state, now);
    const availability = this.evaluate(state, now);
    if (!availability.ok) return { ok: false, waitMs: availability.waitMs, reason: availability.reason };
    this.consume(state, now);
    this.activeHostId = hostId;
    return {
      ok: true,
      lease: {
        jobId,
        hostId,
        host: state.spec.host,
        at: now,
        costCalls: 1,
        costUnits: state.spec.quota?.costPerCall ?? state.spec.callCost,
        recorded: false,
      },
    };
  }

  /** Reserve one call, waiting or moving to a fallback host before any limit is reached. */
  async acquire(jobId: string, options: { hostIds?: readonly string[] } = {}): Promise<RateBudgetLease> {
    const job = this.config.jobs.find((item) => item.id === jobId);
    const hosts = options.hostIds ?? job?.hosts;
    if (hosts === undefined || hosts.length === 0) {
      throw new RateBudgetRefusal('unknown_job', `rate budget job ${jobId} is not in ${RATE_BUDGET_PATH}`);
    }
    const seen = new Set<string>();
    const order = hosts.filter((hostId) => {
      if (seen.has(hostId) || !this.states.has(hostId)) return false;
      seen.add(hostId);
      return true;
    });
    if (order.length === 0) throw new RateBudgetRefusal('unknown_job', `rate budget job ${jobId} names no known host`);
    for (let guard = 0; guard < 10_000; guard += 1) {
      const now = this.now();
      const waits: number[] = [];
      const reasons: string[] = [];
      let firstReason: { hostId: string; reason: string } | undefined;
      for (const hostId of order) {
        const state = this.states.get(hostId);
        if (state === undefined) continue;
        this.expire(state, now);
        const availability = this.evaluate(state, now);
        if (availability.ok) {
          this.consume(state, now);
          this.activeHostId = hostId;
          if (firstReason !== undefined && firstReason.hostId !== hostId) {
            this.emit('fallback', hostId, jobId, `RATE FALLBACK: job=${jobId} from=${firstReason.hostId} to=${hostId} reason=${firstReason.reason}`, now);
          } else if (firstReason !== undefined) {
            this.emit('fallback', hostId, jobId, `RATE FALLBACK: job=${jobId} stays=${hostId}; first choice refused: ${firstReason.reason}`, now);
          }
          return {
            jobId,
            hostId,
            host: state.spec.host,
            at: now,
            costCalls: 1,
            costUnits: state.spec.quota?.costPerCall ?? state.spec.callCost,
            recorded: false,
          };
        }
        if (availability.waitMs !== null) waits.push(availability.waitMs);
        reasons.push(`${hostId}: ${availability.reason}`);
        if (firstReason === undefined) firstReason = { hostId, reason: availability.reason };
        if (availability.reason.startsWith('LIMIT FAILED') && firstReason === undefined) {
          this.emit('limit-failed', hostId, jobId, `RATE SKIP: job=${jobId} host=${hostId} ${availability.reason}`, now);
        }
      }
      if (waits.length > 0) {
        const wait = Math.max(1, Math.min(...waits));
        if (wait <= this.maxWaitMs) {
          this.emit('wait', order[0] ?? 'none', jobId, `RATE WAIT: job=${jobId} wait=${wait}ms; no host is available yet`, now);
          await this.sleep(wait);
          continue;
        }
        const message = `rate budget REFUSED: job=${jobId} needs a wait of ${wait} ms, above the ${this.maxWaitMs} ms limit; no request was sent; ${reasons.join('; ')}`;
        this.emit('refused', order[0] ?? 'none', jobId, message, now);
        throw new RateBudgetRefusal('wait_too_long', message, reasons);
      }
      const message = `rate budget REFUSED: job=${jobId} has no host with a usable documented budget; no request was sent; ${reasons.join('; ')}`;
      this.emit('refused', order[0] ?? 'none', jobId, message, now);
      throw new RateBudgetRefusal('all_hosts_unavailable', message, reasons);
    }
    throw new RateBudgetRefusal('all_hosts_unavailable', `rate budget job ${jobId} did not finish its acquire loop`);
  }

  /** Record what happened to a reserved call. A limit error cuts rate and backs off. */
  recordOutcome(
    lease: RateBudgetLease,
    outcome: { limitError?: boolean; down?: boolean; status?: number; backoffMs?: number; detail?: string } = {},
  ): void {
    if (lease.recorded) return;
    lease.recorded = true;
    const state = this.states.get(lease.hostId);
    if (state === undefined) return;
    const now = this.now();
    if (outcome.limitError === true || outcome.status === 429) {
      state.limitErrors += 1;
      state.rateMultiplier = Math.max(this.minRateMultiplier, state.rateMultiplier * 0.5);
      const backoff = Math.max(0, outcome.backoffMs ?? this.limitErrorBackoffMs);
      state.blockedUntil = now + backoff;
      state.state = 'COOLDOWN';
      state.reason = `limit error backoff ${backoff} ms`;
      state.lastError = `HTTP ${outcome.status ?? 429}: ${outcome.detail ?? 'rate limit'}`;
      const next = state.spec.fallbacks[0] ?? 'none';
      const message =
        `RATE LIMIT: host=${lease.hostId} job=${lease.jobId} status=${outcome.status ?? 429} ` +
        `backed off ${backoff}ms; rate cut to ${(state.rateMultiplier * 100).toFixed(0)}% ` +
        `(${Math.max(1, Math.floor(state.spec.budgetPerMinute * state.rateMultiplier))}/min); next host=${next}` +
        `${outcome.detail ? `; detail=${outcome.detail.slice(0, 160)}` : ''}`;
      this.emit('rate-limit', lease.hostId, lease.jobId, message, now);
      return;
    }
    if (outcome.down === true) {
      const backoff = Math.max(0, outcome.backoffMs ?? this.downBackoffMs);
      state.blockedUntil = now + backoff;
      state.state = 'FAILED';
      state.reason = `host down ${backoff} ms`;
      state.lastError = `down: ${outcome.detail ?? 'host down'}`;
      const next = state.spec.fallbacks[0] ?? 'none';
      this.emit(
        'down',
        lease.hostId,
        lease.jobId,
        `HOST FAILED: host=${lease.hostId} job=${lease.jobId} marked FAILED and skipped for ${backoff}ms; next host=${next}${outcome.detail ? `; detail=${outcome.detail.slice(0, 160)}` : ''}`,
        now,
      );
      return;
    }
    if (state.state === 'COOLDOWN') state.state = 'OK';
  }

  recordLimitError(lease: RateBudgetLease, status = 429, detail?: string): void {
    this.recordOutcome(lease, { limitError: true, status, detail });
  }

  recordDown(lease: RateBudgetLease, detail?: string): void {
    this.recordOutcome(lease, { down: true, detail });
  }

  recordSuccess(lease: RateBudgetLease): void {
    this.recordOutcome(lease, {});
  }

  private recordCall(jobId: string, hostId: string, host: string, target: string, status: number | null, ok: boolean, limitError: boolean, at: number): void {
    const record: RateCallLogRecord = {
      schema: 'rate-call/v1',
      atUtc: new Date(at).toISOString(),
      atPt: ptString(new Date(at)),
      jobId,
      hostId,
      host,
      endpoint: callEndpointLabel(target),
      status,
      ok,
      limitError,
    };
    if (this.callLogRoot !== undefined) appendRateCallLog(this.callLogRoot, record);
    this.onCall?.(record);
  }

  /**
   * Fetch through the budget: reserve the host, send, classify a limit answer,
   * back off and cut the rate, then move to the next compatible host.
   * Non-RPC fallback hosts are only tried when they can serve the same path;
   * logical API fallbacks (for example price providers) call fetch separately.
   */
  async fetch(
    jobId: string,
    url: string,
    init?: RequestInit,
    options: { fetchImpl?: typeof fetch; hostIds?: readonly string[]; maxAttempts?: number } = {},
  ): Promise<Response> {
    const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url.trim())?.[1]?.toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') {
      const message = `rate budget REFUSED: job=${jobId} scheme ${scheme ?? 'none'} is not http(s); a websocket URL cannot be fetched; no request was sent`;
      this.emit('refused', 'scheme', jobId, message, this.now());
      throw new RateBudgetRefusal('unsupported_scheme', message);
    }
    const matched = this.hostIdFor(url);
    if (matched === undefined) {
      this.emit('refused', 'unlisted', jobId, `rate budget REFUSED: job=${jobId} host is not in ${RATE_BUDGET_PATH}; URL not printed`, this.now());
      throw new RateBudgetRefusal('unlisted_host', `rate budget REFUSED: job=${jobId} host is not in the rate table; no request was sent`);
    }
    const spec = this.states.get(matched)?.spec;
    if (spec === undefined) throw new RateBudgetRefusal('unlisted_host', `rate budget REFUSED: host ${matched} is unknown`);
    const candidates: string[] = [];
    if (options.hostIds !== undefined) candidates.push(...options.hostIds);
    else {
      const job = this.config.jobs.find((item) => item.id === jobId);
      if (job !== undefined && job.hosts.includes(matched)) candidates.push(...job.hosts.slice(job.hosts.indexOf(matched)));
      candidates.push(matched, ...spec.fallbacks);
    }
    const doFetch = options.fetchImpl ?? fetch;
    const maxAttempts = Math.max(1, options.maxAttempts ?? 4);
    let attempts = 0;
    let lastReason = 'no host attempted';
    while (attempts < maxAttempts) {
      attempts += 1;
      const lease = await this.acquire(jobId, { hostIds: candidates });
      const leaseSpec = this.states.get(lease.hostId)?.spec;
      if (leaseSpec === undefined) throw new RateBudgetRefusal('unlisted_host', `rate budget REFUSED: ${lease.hostId} is unknown`);
      let target = url;
      if (lease.hostId !== matched) {
        if (/^https?:\/\//i.test(url) && leaseSpec.kind === 'rpc') {
          const parsed = new URL(url);
          target = `${parsed.protocol}//${leaseSpec.host}${parsed.pathname}${parsed.search}`;
        } else {
          lastReason = `${lease.hostId} cannot serve the ${spec.host} path`;
          this.recordOutcome(lease, { down: false });
          continue;
        }
      }
      try {
        const response = await doFetch(target, init);
        let limitText = '';
        if (response.status === 429) limitText = 'HTTP 429 rate limit';
        else {
          const text = await response.clone().text();
          if (/rate.?limit|too many requests|quota exceeded|compute units.*exceed/i.test(text)) limitText = text.slice(0, 160);
        }
        if (limitText !== '') {
          this.recordLimitError(lease, response.status === 429 ? 429 : 200, limitText);
          this.recordCall(jobId, lease.hostId, leaseSpec.host, target, response.status, false, true, this.now());
          lastReason = `${lease.hostId}: ${limitText}`;
          if (attempts < maxAttempts && candidates.length > 1) {
            const current = this.states.get(lease.hostId)?.spec;
            if (current !== undefined) candidates.splice(candidates.indexOf(lease.hostId), 1, ...current.fallbacks);
            candidates.splice(candidates.indexOf(lease.hostId), 1);
            continue;
          }
          return response;
        }
        this.recordSuccess(lease);
        this.recordCall(jobId, lease.hostId, leaseSpec.host, target, response.status, response.ok, false, this.now());
        return response;
      } catch (error) {
        // strict: network or fetch failure is recorded as a down host and rethrown after the candidate loop
        const detail = error instanceof Error ? error.message : String(error);
        this.recordDown(lease, detail);
        this.recordCall(jobId, lease.hostId, leaseSpec.host, target, null, false, false, this.now());
        lastReason = `${lease.hostId}: ${detail}`;
      }
    }
    throw new RateBudgetRefusal('all_hosts_unavailable', `rate budget fetch REFUSED: job=${jobId} every compatible host failed or was skipped; ${lastReason}`);
  }

  /** One snapshot row for every host, with calls planned, calls made, calls left, reset and active host. */
  snapshot(jobId?: string): RateBudgetSnapshot {
    const now = this.now();
    const active = this.activeHostId;
    const hosts: RateHostSnapshot[] = [];
    for (const state of this.states.values()) {
      this.expire(state, now);
      this.refill(state, now);
      this.rollWindows(state, now);
      const spec = state.spec;
      const windowMs = spec.windowSeconds * 1000;
      const windowLeft = hasUsableLimit(spec) ? Math.max(0, allowedWindowCalls(spec) - state.windowUsed) : 0;
      const minuteCap = hasUsableLimit(spec) ? Math.max(1, Math.floor(spec.budgetPerMinute * state.rateMultiplier)) : 0;
      const minuteLeft = hasUsableLimit(spec) ? Math.max(0, minuteCap - state.minuteUsed) : 0;
      hosts.push({
        id: spec.id,
        host: spec.host,
        calledFor: spec.calledFor,
        limit: spec.limit,
        unit: spec.unit,
        limitStatus: spec.limitStatus,
        budgetPerMinute: spec.budgetPerMinute,
        plannedPerMinute: Math.round((this.scheduled[spec.id] ?? 0) * 10000) / 10000,
        headroomPct: spec.headroomPct,
        callCost: spec.callCost,
        costUnit: spec.costUnit,
        callsMade: state.totalCalls,
        callsInWindow: state.windowUsed,
        callsLeftWindow: windowLeft,
        callsInMinute: state.minuteUsed,
        callsLeftMinute: minuteLeft,
        timeToResetSeconds: Math.max(0, Math.round((windowResetAt(state.windowStart || now, now, windowMs) - now) / 1000)),
        minuteResetSeconds: Math.max(0, Math.round((windowResetAt(state.minuteStart || now, now, 60_000) - now) / 1000)),
        windowSeconds: spec.windowSeconds,
        limitNote: spec.limitNote,
        resetAtUtc: new Date(now + Math.max(0, (windowResetAt(state.windowStart || now, now, windowMs) - now))).toISOString(),
        lastError: state.lastError,
        locations: [...(spec.locations ?? [])],
        rateMultiplier: state.rateMultiplier,
        state: state.blockedUntil > now ? (state.state === 'COOLDOWN' ? 'COOLDOWN' : 'FAILED') : hasUsableLimit(spec) ? 'OK' : 'FAILED',
        active: spec.id === active,
        liveState: spec.liveState,
        fallbacks: [...spec.fallbacks],
        sourceUrl: spec.sourceUrl,
        sourceReadAt: spec.sourceReadAt,
        ...(spec.keyEnv === undefined ? {} : { keyEnv: spec.keyEnv }),
        ...(spec.needsChenzo === undefined ? {} : { needsChenzo: spec.needsChenzo }),
      });
    }
    const activeSpec = active === null ? undefined : this.states.get(active)?.spec;
    return {
      schema: 'rate-budget-live/v1',
      generatedAtUtc: new Date(now).toISOString(),
      generatedAtPt: ptString(new Date(now)),
      activeHostId: active,
      activeHost: activeSpec?.host ?? null,
      totalSafeCallsPerHour: safeCallsPerHour(this.config),
      hosts,
      jobs: this.config.jobs.map((job) => ({ id: job.id, description: job.description, hosts: [...job.hosts] })),
      events: [...this.recorded],
      radarScan: radarScanCost(this.config),
      ...(jobId === undefined ? {} : { selectedJobId: jobId }),
    };
  }

  /** Events recorded by this controller, for tests and logs. */
  get events(): readonly RateBudgetEvent[] {
    return this.recorded;
  }

  get activeHost(): string | null {
    return this.activeHostId === null ? null : this.states.get(this.activeHostId)?.spec.host ?? null;
  }
}

let singleton: RateBudgetController | undefined;

/** The one process-wide controller. Every default caller shares its counters. */
export function sharedRateBudget(): RateBudgetController {
  if (singleton === undefined) singleton = new RateBudgetController(loadRateBudgetConfig(), { callLogRoot: process.cwd() });
  return singleton;
}

/** Reset the process-wide controller; only for tests and after a config change. */
export function resetSharedRateBudget(): void {
  singleton = undefined;
}

/** Fetch through the process-wide controller. */
export async function budgetedFetch(jobId: string, url: string, init?: RequestInit): Promise<Response> {
  return sharedRateBudget().fetch(jobId, url, init);
}

/** Write the one live record on every run. Returns the two paths written. */
export function writeRateBudgetRecord(root: string = process.cwd(), controller: RateBudgetController = sharedRateBudget()): { state: string; job: string; telemetry: string } {
  const snapshot = controller.snapshot();
  const stateRel = 'state/rate-budget.json';
  const jobRel = 'jobs/rate-budget/last.json';
  const telemetryRel = 'logs/telemetry.jsonl';
  for (const [rel, body] of [
    [stateRel, JSON.stringify(snapshot, null, 2)],
    [jobRel, JSON.stringify({ ...snapshot, writtenAtUtc: new Date().toISOString() }, null, 2)],
  ] as const) {
    const full = join(root, rel);
    mkdirSync(dirname(full), { recursive: true });
    const tmp = `${full}.tmp-${process.pid}`;
    writeFileSync(tmp, body, 'utf8');
    renameSync(tmp, full);
  }
  const telemetryFull = join(root, telemetryRel);
  mkdirSync(dirname(telemetryFull), { recursive: true });
  const line = JSON.stringify({
    kind: 'rate-budget',
    at: snapshot.generatedAtUtc,
    atPt: snapshot.generatedAtPt,
    activeHost: snapshot.activeHost,
    totalSafeCallsPerHour: snapshot.totalSafeCallsPerHour,
    hosts: snapshot.hosts.length,
    callsMade: snapshot.hosts.reduce((sum, host) => sum + host.callsMade, 0),
  });
  writeFileSync(telemetryFull, `${line}\n`, { encoding: 'utf8', flag: 'a' });
  return { state: stateRel, job: jobRel, telemetry: telemetryRel };
}

/** Read the newest live rate-budget record from a job or state file. */
export interface PhaseLocationsFile {
  schema: 'rate-budget-locations/v1';
  generatedAt: string;
  hosts: Record<string, string[]>;
}

export interface RateBypassFileEntry {
  reason: string;
  lines: string[];
}

export interface RateBypassRegister {
  schema: 'rate-budget-bypass/v1';
  what: string;
  files: Record<string, RateBypassFileEntry>;
}

export interface OutboundCallSite {
  file: string;
  line: number;
  text: string;
}

function walkFiles(root: string, dir: string, out: string[] = []): string[] {
  const full = join(root, dir);
  if (!existsSync(full)) return out;
  for (const entry of readdirSync(full, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.git')) continue;
    const rel = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(root, rel, out);
    else if (/\.(?:ts|tsx|mjs|cjs|js|json)$/.test(entry.name) && !/\.test\.(?:ts|mjs|js)$/.test(entry.name)) out.push(rel.split('\\').join('/'));
  }
  return out;
}

/** Every code and config file a host can be called from or listed in. */
export function listRateCodebaseFiles(root: string = process.cwd()): string[] {
  const files = new Set<string>();
  for (const dir of ['src', 'scripts', 'deploy/relay', 'cloud-brain/src', 'config']) {
    for (const file of walkFiles(root, dir)) files.add(file);
  }
  if (existsSync(join(root, '.env.example'))) files.add('.env.example');
  return [...files].sort();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hostPattern(host: string): RegExp {
  return new RegExp(`(?<![A-Za-z0-9.-])${escapeRegExp(host)}(?![A-Za-z0-9-])`, 'i');
}

/** Scan the code and config for every line that names each host. */
export function scanHostLocations(root: string, config: RateBudgetConfig): Record<string, string[]> {
  const files = listRateCodebaseFiles(root);
  const linesByFile = new Map<string, string[]>();
  for (const file of files) {
    try {
      linesByFile.set(file, readFileSync(join(root, file), 'utf8').split('\n'));
    } catch {
      // strict: unreadable file is skipped here; checkRateBudgetLocations reports missing files from the stored list
    }
  }
  const out: Record<string, string[]> = {};
  for (const row of config.hosts) {
    const pattern = hostPattern(row.host);
    const found: string[] = [];
    for (const [file, lines] of linesByFile) {
      for (let index = 0; index < lines.length; index += 1) {
        if (pattern.test(lines[index] ?? '')) found.push(`${file}:${index + 1}`);
      }
    }
    out[row.id] = found;
  }
  return out;
}

/** Regenerate `config/rate-budget-locations.json` from the codebase. */
export function syncRateBudgetLocations(root: string = process.cwd(), config: RateBudgetConfig = loadRateBudgetConfig(root)): PhaseLocationsFile {
  const file: PhaseLocationsFile = {
    schema: 'rate-budget-locations/v1',
    generatedAt: new Date().toISOString(),
    hosts: scanHostLocations(root, config),
  };
  const full = join(root, RATE_LOCATIONS_PATH);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, `${JSON.stringify(file, null, 2)}\n`, 'utf8');
  return file;
}

/** Read the stored host location list; a missing or malformed file returns an empty map. */
export function loadRateBudgetLocations(root: string = process.cwd()): Record<string, string[]> {
  const full = join(root, RATE_LOCATIONS_PATH);
  if (!existsSync(full)) return {};
  try {
    const parsed = JSON.parse(readFileSync(full, 'utf8')) as Partial<PhaseLocationsFile>;
    return parsed.hosts ?? {};
  } catch {
    // strict: malformed locations file is reported by checkRateBudgetLocations
    return {};
  }
}

/**
 * Check every row names its files and lines, those locations exist, and no
 * discovered caller is missing from a row.
 */
export function checkRateBudgetLocations(
  root: string = process.cwd(),
  config: RateBudgetConfig = loadRateBudgetConfig(root),
  stored: Record<string, string[]> = loadRateBudgetLocations(root),
): string[] {
  const errors: string[] = [];
  const discovered = scanHostLocations(root, config);
  for (const row of config.hosts) {
    const listed = stored[row.id] ?? [];
    if (!Array.isArray(listed) || listed.length === 0) {
      errors.push(`host ${row.id}: no file location is listed for this row`);
      continue;
    }
    for (const entry of listed) {
      const match = /^(.+):(\d+)$/.exec(entry);
      if (match === null) {
        errors.push(`host ${row.id}: location ${JSON.stringify(entry)} is not file:line`);
        continue;
      }
      const rel = match[1] as string;
      const lineNo = Number(match[2]);
      const full = join(root, rel);
      if (!existsSync(full) || !statSync(full).isFile()) {
        errors.push(`host ${row.id}: listed file does not exist: ${rel}`);
        continue;
      }
      const lineCount = readFileSync(full, 'utf8').split('\n').length;
      if (!Number.isInteger(lineNo) || lineNo < 1 || lineNo > lineCount) {
        errors.push(`host ${row.id}: listed line is out of range: ${entry}`);
      }
    }
    if (row.limitStatus !== 'NOT_CALLED' && !listed.some((entry) => !entry.startsWith(RATE_BUDGET_PATH))) {
      errors.push(`host ${row.id}: no caller or listing outside ${RATE_BUDGET_PATH}`);
    }
    const expected = discovered[row.id] ?? [];
    const storedSet = new Set(listed);
    for (const entry of expected) {
      if (!storedSet.has(entry)) errors.push(`host ${row.id}: caller missing from locations: ${entry}`);
    }
    const expectedSet = new Set(expected);
    for (const entry of listed) {
      if (!expectedSet.has(entry)) errors.push(`host ${row.id}: listed location no longer matches the code: ${entry}`);
    }
  }
  const ids = new Set(config.hosts.map((row) => row.id));
  for (const id of Object.keys(stored)) {
    if (!ids.has(id)) errors.push(`locations file names unknown host row: ${id}`);
  }
  return errors;
}

function directCallKind(line: string): string | null {
  const trimmed = line.trim();
  if (trimmed === '' || trimmed.startsWith('*') || trimmed.startsWith('//') || trimmed.startsWith('/*')) return null;
  if (/budgetedFetch\b/.test(line)) return null;
  if (/sharedRateBudget\(\)\.fetch\s*\(/.test(line)) return null;
  if (/RpcHostRouter|budgetedTransport/.test(line)) return null;
  if (/(?<![A-Za-z0-9_.'"])async\s+fetch\s*\(/.test(line)) return null;
  if (/(?<![A-Za-z0-9_.'"])fetch\s*\(\s*(?:request\b|input\b[^)]*:)/.test(line)) return null;
  if (/(?<![A-Za-z0-9_.'"])fetch\s*\(/.test(line)) return 'fetch';
  if (/\?\?\s*fetch\b/.test(line)) return 'fetch-default';
  if (/globalThis\.fetch\b/.test(line)) return 'fetch';
  if (/(?<![A-Za-z0-9_.'"])http\((?![s]\))/.test(line)) return 'viem-http';
  if (/new\s+WebSocket\s*\(/.test(line)) return 'websocket';
  if (/\bhttps?\.(?:get|request)\s*\(/.test(line)) return 'node-http';
  return null;
}

/** Direct outbound call sites outside the shared rate budget module. */
export function scanDirectOutboundCallSites(root: string = process.cwd()): OutboundCallSite[] {
  const out: OutboundCallSite[] = [];
  for (const file of listRateCodebaseFiles(root)) {
    if (file === 'src/rate-budget.ts') continue;
    if (!/\.(?:ts|tsx|mjs|cjs|js)$/.test(file)) continue;
    let lines: string[];
    try {
      lines = readFileSync(join(root, file), 'utf8').split('\n');
    } catch {
      // strict: an unreadable file is skipped here; checkRateBudgetLocations reports missing listed files
      continue;
    }
    for (let index = 0; index < lines.length; index += 1) {
      const text = lines[index] ?? '';
      if (directCallKind(text) !== null) out.push({ file, line: index + 1, text: text.trim() });
    }
  }
  return out;
}

/** Read the reviewed bypass register. */
export function loadRateBypassRegister(root: string = process.cwd()): RateBypassRegister {
  const full = join(root, RATE_BYPASS_PATH);
  if (!existsSync(full)) return { schema: 'rate-budget-bypass/v1', what: '', files: {} };
  try {
    const parsed = JSON.parse(readFileSync(full, 'utf8')) as Partial<RateBypassRegister>;
    return { schema: 'rate-budget-bypass/v1', what: parsed.what ?? '', files: parsed.files ?? {} };
  } catch {
    // strict: malformed bypass register is reported by checkRateBudgetBypass as every site missing
    return { schema: 'rate-budget-bypass/v1', what: '', files: {} };
  }
}

/**
 * Fail when any direct outbound call site bypasses the shared budget module and
 * is not in the reviewed bypass register, or when a register entry is stale.
 */
export function checkRateBudgetBypass(root: string = process.cwd(), register: RateBypassRegister = loadRateBypassRegister(root)): string[] {
  const errors: string[] = [];
  const sites = scanDirectOutboundCallSites(root);
  const byFile = new Map<string, OutboundCallSite[]>();
  for (const site of sites) byFile.set(site.file, [...(byFile.get(site.file) ?? []), site]);
  const registerFiles = new Set(Object.keys(register.files));
  for (const file of new Set([...byFile.keys(), ...registerFiles])) {
    const entry = register.files[file];
    const found = byFile.get(file) ?? [];
    if (entry === undefined) {
      for (const site of found) {
        errors.push(`bypass: ${site.file}:${site.line} direct outbound call is not routed through src/rate-budget.ts: ${site.text.slice(0, 120)}`);
      }
      continue;
    }
    if (typeof entry.reason !== 'string' || entry.reason.trim() === '') errors.push(`bypass register ${file}: reason is missing`);
    const wanted = [...(entry.lines ?? [])];
    for (const site of found) {
      const index = wanted.indexOf(site.text);
      if (index === -1) {
        errors.push(`bypass: ${site.file}:${site.line} direct outbound call is not in ${RATE_BYPASS_PATH}: ${site.text.slice(0, 120)}`);
      } else {
        wanted.splice(index, 1);
      }
    }
    if (wanted.length > 0) {
      for (const stale of wanted) errors.push(`bypass register ${file}: listed call no longer exists: ${stale.slice(0, 120)}`);
    }
  }
  return errors;
}

/** Build a bypass register from the current code; every file needs an explicit reason. */
export function buildRateBypassRegister(root: string, reasons: Record<string, string>): RateBypassRegister {
  const sites = scanDirectOutboundCallSites(root);
  const files: Record<string, RateBypassFileEntry> = {};
  for (const site of sites) {
    const reason = reasons[site.file];
    if (reason === undefined || reason.trim() === '') throw new Error(`no bypass reason given for ${site.file}`);
    const entry = (files[site.file] ??= { reason, lines: [] });
    entry.lines.push(site.text);
  }
  return {
    schema: 'rate-budget-bypass/v1',
    what: 'Every reviewed direct outbound call site outside src/rate-budget.ts. A new or changed direct call fails npm run check:rate-budget until it is either routed through the shared budget or this file is updated with a reason. Separate Worker and relay runtimes and operator-only scripts are listed here; shared src/ modules are budgeted.',
    files,
  };
}

export interface RateBudgetUsageRow {
  host_id: string;
  host: string;
  window_seconds: number;
  limit_value: number | null;
  limit_unit: string;
  limit_status: string;
  calls_used: number;
  calls_left: number;
  reset_at: string;
  last_error: string | null;
  read_at: string;
  headroom_pct: number;
  state: string;
  live_state: string;
  budget_per_minute: number;
  planned_per_minute: number;
  source_url: string;
  source_read_at: string;
  locations: string[];
  key_env?: string;
  needs_chenzo?: string;
}

/** One Supabase usage row per host: host, window, calls used, calls left, reset time, last error and read time. */
export function rateBudgetUsageRows(snapshot: RateBudgetSnapshot): RateBudgetUsageRow[] {
  return snapshot.hosts.map((host) => ({
    host_id: host.id,
    host: host.host,
    window_seconds: host.windowSeconds,
    limit_value: host.limit,
    limit_unit: host.unit,
    limit_status: host.limitStatus,
    calls_used: host.callsInWindow,
    calls_left: host.callsLeftWindow,
    reset_at: host.resetAtUtc,
    last_error: host.lastError,
    read_at: snapshot.generatedAtUtc,
    headroom_pct: host.headroomPct,
    state: host.state,
    live_state: host.liveState,
    budget_per_minute: host.budgetPerMinute,
    planned_per_minute: host.plannedPerMinute,
    source_url: host.sourceUrl,
    source_read_at: host.sourceReadAt,
    locations: host.locations,
    ...(host.keyEnv === undefined ? {} : { key_env: host.keyEnv }),
    ...(host.needsChenzo === undefined ? {} : { needs_chenzo: host.needsChenzo }),
  }));
}

export interface SupabaseUsageEnv {
  [name: string]: string | undefined;
}

export interface SupabaseUsageOptions {
  fetchImpl?: (input: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{ status: number; text: () => Promise<string> }>;
}

/**
 * Store one snapshot in Supabase `public.rate_budget_usage`. A missing key is a
 * loud NOT WRITTEN result, never a silent success; a failed insert is reported
 * with its HTTP status.
 */
export async function writeRateBudgetUsageToSupabase(
  env: SupabaseUsageEnv,
  snapshot: RateBudgetSnapshot,
  options: SupabaseUsageOptions = {},
): Promise<{ ok: true; inserted: number; table: string; readAt: string } | { ok: false; inserted: number; table: string; reason: string }> {
  const table = 'rate_budget_usage';
  const rows = rateBudgetUsageRows(snapshot);
  try {
    const { supabaseConfig, postRows } = await import('./supabase.js');
    const cfg = supabaseConfig(env as NodeJS.ProcessEnv);
    const result = await postRows({ ...cfg, profile: 'public' }, table, rows, {
      ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
    });
    if (!result.ok) {
      return { ok: false, inserted: result.inserted, table, reason: `insert failed (${result.inserted}/${rows.length}, http ${result.status}): ${result.error ?? 'unknown'}` };
    }
    return { ok: true, inserted: result.inserted, table, readAt: snapshot.generatedAtUtc };
  } catch (error) {
    return { ok: false, inserted: 0, table, reason: error instanceof Error ? error.message : String(error) };
  }
}

export function readRateBudgetRecord(root: string = process.cwd()): { ok: true; record: RateBudgetSnapshot; path: string; mtimeMs: number } | { ok: false; reason: string } {
  const candidates = ['jobs/rate-budget/last.json', 'state/rate-budget.json'];
  const present = candidates.filter((rel) => existsSync(join(root, rel)));
  if (present.length === 0) return { ok: false, reason: 'no rate budget record exists yet; run npm run rate:budget' };
  const path = present[0] as string;
  try {
    const full = join(root, path);
    const record = JSON.parse(readFileSync(full, 'utf8')) as RateBudgetSnapshot;
    if (record.schema !== 'rate-budget-live/v1' || !Array.isArray(record.hosts)) {
      return { ok: false, reason: `${path} has an unknown rate budget record shape` };
    }
    return { ok: true, record, path, mtimeMs: 0 };
  } catch (error) {
    return { ok: false, reason: `${path} cannot be read: ${error instanceof Error ? error.message : String(error)}` };
  }
}
