// PURPOSE: Webhook-first rate monitor: rank call-log traffic, seed one baseline read, apply provider webhook updates with zero calls, and verify on a widening 1m-to-24h schedule.
/**
 * Webhook-first rate monitor.
 *
 * Rank the call log by host and endpoint, seed one reading per host from a
 * provider call, then let provider webhook events update the stored number with
 * no call. Direct calls only verify, on a widening schedule: 1 minute, then
 * double after each success, capped at 24 hours. A webhook that changes the
 * number, a mismatch and any 429 reset the wait to 1 minute and alert the
 * agents through the single Cloudflare relay receiver.
 *
 * A failed read is FAILED and never zero. A number with no source stays
 * UNKNOWN. No key is printed.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  RATE_CALL_LOG_PATH,
  type RateBudgetSnapshot,
  type RateCallLogRecord,
  type RateHostSnapshot,
} from './rate-budget.js';

export const RATE_MONITOR_PATH = 'state/rate-monitor.json';
export const RATE_LIMIT_RECEIVER_URL = 'https://honeycomb-relay.chronos707.workers.dev/rate-limit';
export const VERIFY_START_MS = 60_000;
export const VERIFY_MAX_MS = 86_400_000;
export const RATE_LIMIT_ALERT_TIMEOUT_MS = 2_500;

export interface CallLogRead {
  status: 'OK' | 'FAILED';
  path: string;
  records: RateCallLogRecord[];
  skipped: number;
  reason?: string;
}

export interface RankedHost {
  hostId: string;
  host: string;
  calls: number;
}

export interface RankedEndpoint {
  endpoint: string;
  calls: number;
  hosts: string[];
}

export interface CallRanking {
  totalCalls: number;
  topHosts: RankedHost[];
  topEndpoints: RankedEndpoint[];
}

function californiaTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'UNKNOWN';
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

/** Read the append-only call log. A missing or unreadable file is FAILED, never a quiet zero. */
export function readRateCallLog(root: string = process.cwd()): CallLogRead {
  const full = join(root, RATE_CALL_LOG_PATH);
  if (!existsSync(full)) {
    return { status: 'FAILED', path: RATE_CALL_LOG_PATH, records: [], skipped: 0, reason: `call log is missing: ${RATE_CALL_LOG_PATH}` };
  }
  let body: string;
  try {
    body = readFileSync(full, 'utf8');
  } catch (error) {
    return { status: 'FAILED', path: RATE_CALL_LOG_PATH, records: [], skipped: 0, reason: `call log cannot be read: ${error instanceof Error ? error.message : String(error)}` };
  }
  const records: RateCallLogRecord[] = [];
  let skipped = 0;
  for (const line of body.split('\n')) {
    if (line.trim() === '') continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      skipped += 1;
      continue;
    }
    if (typeof parsed !== 'object' || parsed === null) {
      skipped += 1;
      continue;
    }
    const row = parsed as Partial<RateCallLogRecord>;
    if (
      row.schema !== 'rate-call/v1' ||
      typeof row.hostId !== 'string' || row.hostId.trim() === '' ||
      typeof row.endpoint !== 'string' || row.endpoint.trim() === '' ||
      typeof row.atUtc !== 'string' || Number.isNaN(Date.parse(row.atUtc))
    ) {
      skipped += 1;
      continue;
    }
    records.push({
      schema: 'rate-call/v1',
      atUtc: row.atUtc,
      atPt: typeof row.atPt === 'string' ? row.atPt : californiaTime(row.atUtc),
      jobId: typeof row.jobId === 'string' ? row.jobId : 'unknown',
      hostId: row.hostId,
      host: typeof row.host === 'string' && row.host.trim() !== '' ? row.host : row.hostId,
      endpoint: row.endpoint,
      status: typeof row.status === 'number' && Number.isFinite(row.status) ? row.status : null,
      ok: row.ok === true,
      limitError: row.limitError === true,
    });
  }
  return { status: 'OK', path: RATE_CALL_LOG_PATH, records, skipped };
}

/** Count calls per host and per endpoint from the call log; busiest first. */
export function rankRateCalls(records: readonly RateCallLogRecord[]): CallRanking {
  const hosts = new Map<string, RankedHost>();
  const endpoints = new Map<string, { calls: number; hosts: Set<string> }>();
  for (const record of records) {
    const hostRow = hosts.get(record.hostId) ?? { hostId: record.hostId, host: record.host, calls: 0 };
    hostRow.calls += 1;
    hosts.set(record.hostId, hostRow);
    const endpointRow = endpoints.get(record.endpoint) ?? { calls: 0, hosts: new Set<string>() };
    endpointRow.calls += 1;
    endpointRow.hosts.add(record.hostId);
    endpoints.set(record.endpoint, endpointRow);
  }
  const topHosts = [...hosts.values()].sort((left, right) => right.calls - left.calls || left.hostId.localeCompare(right.hostId));
  const topEndpoints = [...endpoints.entries()]
    .map(([endpoint, row]) => ({ endpoint, calls: row.calls, hosts: [...row.hosts].sort() }))
    .sort((left, right) => right.calls - left.calls || left.endpoint.localeCompare(right.endpoint));
  return { totalCalls: records.length, topHosts, topEndpoints };
}

export interface HostMonitorRecord {
  hostId: string;
  host: string;
  status: 'OK' | 'FAILED' | 'UNKNOWN';
  callsUsed: number | null;
  limit: number | null;
  callsLeft: number | null;
  resetAtUtc: string | null;
  resetAtPt: string;
  source: 'webhook' | 'call' | 'none';
  lastEventAtUtc: string | null;
  lastEventAtPt: string;
  lastVerifiedAtUtc: string | null;
  nextVerifyAtUtc: string | null;
  nextVerifyAtPt: string;
  verifyIntervalMs: number;
  skippedByWebhook: number;
  lastError: string | null;
}

export interface RateMonitorAlertRecord {
  kind: 'webhook-change' | 'webhook-same' | 'mismatch' | 'limit-429' | 'verify-failed';
  hostId: string;
  host: string;
  callsUsed: number | null;
  limit: number | null;
  callsLeft: number | null;
  resetAtPt: string;
  source: 'webhook' | 'call';
  lastEventAtPt: string;
  action: string;
  sent: boolean;
  detail: string;
}

export interface RateMonitorState {
  schema: 'rate-monitor/v1';
  updatedAtUtc: string;
  hosts: Record<string, HostMonitorRecord>;
  alerts: RateMonitorAlertRecord[];
}

function freshState(now: number): RateMonitorState {
  return { schema: 'rate-monitor/v1', updatedAtUtc: new Date(now).toISOString(), hosts: {}, alerts: [] };
}

function finiteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function finitePositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function callsLeftOf(callsUsed: number | null, limit: number | null): number | null {
  if (callsUsed === null || limit === null) return null;
  return Math.max(0, limit - callsUsed);
}

function emptyHost(hostId: string, host: string, limit: number | null = null): HostMonitorRecord {
  return {
    hostId,
    host,
    status: 'UNKNOWN',
    callsUsed: null,
    limit,
    callsLeft: null,
    resetAtUtc: null,
    resetAtPt: 'UNKNOWN',
    source: 'none',
    lastEventAtUtc: null,
    lastEventAtPt: 'none',
    lastVerifiedAtUtc: null,
    nextVerifyAtUtc: null,
    nextVerifyAtPt: 'UNKNOWN',
    verifyIntervalMs: VERIFY_START_MS,
    skippedByWebhook: 0,
    lastError: null,
  };
}

export type HostMonitorRead =
  | { ok: true; state: RateMonitorState; path: string; exists: boolean }
  | { ok: false; path: string; reason: string };

/** Load the per-host monitor store. A malformed store is FAILED, never an empty zero table. */
export function loadRateMonitorState(root: string = process.cwd(), now: number = Date.now()): HostMonitorRead {
  const full = join(root, RATE_MONITOR_PATH);
  if (!existsSync(full)) return { ok: true, state: freshState(now), path: RATE_MONITOR_PATH, exists: false };
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(full, 'utf8'));
  } catch (error) {
    return { ok: false, path: RATE_MONITOR_PATH, reason: `monitor store cannot be read: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return { ok: false, path: RATE_MONITOR_PATH, reason: 'monitor store is not a JSON object' };
  }
  const raw = parsed as Partial<RateMonitorState>;
  if (raw.schema !== 'rate-monitor/v1' || typeof raw.hosts !== 'object' || raw.hosts === null || Array.isArray(raw.hosts)) {
    return { ok: false, path: RATE_MONITOR_PATH, reason: 'monitor store has an unknown shape' };
  }
  return {
    ok: true,
    path: RATE_MONITOR_PATH,
    exists: true,
    state: {
      schema: 'rate-monitor/v1',
      updatedAtUtc: typeof raw.updatedAtUtc === 'string' ? raw.updatedAtUtc : new Date(now).toISOString(),
      hosts: raw.hosts as Record<string, HostMonitorRecord>,
      alerts: Array.isArray(raw.alerts) ? raw.alerts : [],
    },
  };
}

/** Write the monitor store atomically. A write failure throws so the caller reports FAILED. */
export function saveRateMonitorState(root: string, state: RateMonitorState): string {
  const full = join(root, RATE_MONITOR_PATH);
  mkdirSync(dirname(full), { recursive: true });
  const tmp = `${full}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  renameSync(tmp, full);
  return RATE_MONITOR_PATH;
}

/** Baseline from one tracker snapshot where every host already made one governed call. */
export function seedFromTrackerSnapshot(snapshot: RateBudgetSnapshot): RateMonitorState {
  const state = freshState(Date.parse(snapshot.generatedAtUtc) || Date.now());
  state.updatedAtUtc = snapshot.generatedAtUtc;
  for (const host of snapshot.hosts) {
    const limit = host.limit;
    if (host.limitStatus !== 'OK' && host.limitStatus !== 'OPERATOR_BUDGET') {
      const row = emptyHost(host.id, host.host, null);
      row.status = host.limitStatus === 'FAILED' ? 'FAILED' : 'UNKNOWN';
      row.lastError = host.limitStatus === 'FAILED' ? host.limitNote : 'NOT_CALLED: no request sent';
      state.hosts[host.id] = row;
      continue;
    }
    const row = emptyHost(host.id, host.host, limit);
    row.status = 'OK';
    row.callsUsed = host.callsInWindow;
    row.callsLeft = host.callsLeftWindow;
    row.resetAtUtc = host.resetAtUtc;
    row.resetAtPt = californiaTime(host.resetAtUtc);
    row.source = 'call';
    row.lastEventAtUtc = snapshot.generatedAtUtc;
    row.lastEventAtPt = snapshot.generatedAtPt;
    row.lastVerifiedAtUtc = snapshot.generatedAtUtc;
    row.nextVerifyAtUtc = new Date(Date.parse(snapshot.generatedAtUtc) + VERIFY_START_MS).toISOString();
    row.nextVerifyAtPt = californiaTime(row.nextVerifyAtUtc);
    row.verifyIntervalMs = VERIFY_START_MS;
    state.hosts[host.id] = row;
  }
  return state;
}

export type UsageReading =
  | { ok: true; callsUsed: number; limit: number; resetAtUtc: string | null }
  | { ok: false; reason: string; limitError?: boolean; status?: number; resetAtUtc?: string | null };

function setHostFromReading(row: HostMonitorRecord, reading: UsageReading, now: number, source: 'webhook' | 'call'): void {
  if (reading.ok) {
    row.status = 'OK';
    row.callsUsed = reading.callsUsed;
    row.limit = reading.limit;
    row.callsLeft = callsLeftOf(reading.callsUsed, reading.limit);
    row.resetAtUtc = reading.resetAtUtc;
    row.resetAtPt = reading.resetAtUtc === null ? 'UNKNOWN' : californiaTime(reading.resetAtUtc);
    row.source = source;
    row.lastError = null;
    return;
  }
  row.status = 'FAILED';
  row.callsUsed = null;
  row.callsLeft = null;
  row.source = source;
  row.resetAtUtc = reading.resetAtUtc ?? null;
  row.resetAtPt = row.resetAtUtc === null ? 'UNKNOWN' : californiaTime(row.resetAtUtc);
  row.lastError = `FAILED: ${reading.reason}`;
  row.lastEventAtUtc = new Date(now).toISOString();
  row.lastEventAtPt = californiaTime(row.lastEventAtUtc);
}

/** Record one seeded read: the baseline number, source and the first 1-minute verification wait. */
export function seedHostReading(
  state: RateMonitorState,
  input: { hostId: string; host: string; reading: UsageReading },
  now: number,
): HostMonitorRecord {
  const row = state.hosts[input.hostId] ?? emptyHost(input.hostId, input.host);
  setHostFromReading(row, input.reading, now, 'call');
  row.lastVerifiedAtUtc = new Date(now).toISOString();
  row.verifyIntervalMs = VERIFY_START_MS;
  row.nextVerifyAtUtc = new Date(now + VERIFY_START_MS).toISOString();
  row.nextVerifyAtPt = californiaTime(row.nextVerifyAtUtc);
  if (!input.reading.ok && input.reading.limitError === true) {
    row.nextVerifyAtUtc = new Date(now).toISOString();
    row.nextVerifyAtPt = californiaTime(row.nextVerifyAtUtc);
  }
  state.hosts[input.hostId] = row;
  state.updatedAtUtc = new Date(now).toISOString();
  return row;
}

export interface ProviderWebhookInput {
  hostId: string;
  host?: string;
  callsUsed: number;
  limit?: number | null;
  resetAtUtc?: string | null;
  eventAtUtc?: string;
}

/** Apply a provider webhook event: update the number with no call and alert the agents. */
export function applyProviderWebhookEvent(
  state: RateMonitorState,
  input: ProviderWebhookInput,
  now: number,
): { ok: true; changed: boolean; host: HostMonitorRecord } | { ok: false; reason: string } {
  if (typeof input.hostId !== 'string' || input.hostId.trim() === '') return { ok: false, reason: 'hostId is required' };
  if (!finiteNonNegative(input.callsUsed)) return { ok: false, reason: 'callsUsed must be a finite number at or above zero' };
  if (input.limit !== undefined && input.limit !== null && !finitePositive(input.limit)) return { ok: false, reason: 'limit must be positive when given' };
  if (input.resetAtUtc !== undefined && input.resetAtUtc !== null && Number.isNaN(Date.parse(input.resetAtUtc))) {
    return { ok: false, reason: 'resetAtUtc must be an ISO time when given' };
  }
  const at = input.eventAtUtc !== undefined && !Number.isNaN(Date.parse(input.eventAtUtc)) ? input.eventAtUtc : new Date(now).toISOString();
  const row = state.hosts[input.hostId] ?? emptyHost(input.hostId, input.host ?? input.hostId);
  if (input.host !== undefined && input.host.trim() !== '') row.host = input.host;
  const nextLimit = input.limit === undefined ? row.limit : input.limit;
  const changed = row.callsUsed !== input.callsUsed || row.limit !== nextLimit || (input.resetAtUtc !== undefined && row.resetAtUtc !== input.resetAtUtc);
  row.status = 'OK';
  row.callsUsed = input.callsUsed;
  row.limit = nextLimit;
  row.callsLeft = callsLeftOf(input.callsUsed, nextLimit);
  row.resetAtUtc = input.resetAtUtc ?? row.resetAtUtc;
  row.resetAtPt = row.resetAtUtc === null ? 'UNKNOWN' : californiaTime(row.resetAtUtc);
  row.source = 'webhook';
  row.lastError = null;
  row.lastEventAtUtc = at;
  row.lastEventAtPt = californiaTime(at);
  row.skippedByWebhook += 1;
  if (changed) {
    row.verifyIntervalMs = VERIFY_START_MS;
    row.nextVerifyAtUtc = new Date(now).toISOString();
    row.nextVerifyAtPt = californiaTime(row.nextVerifyAtUtc);
  }
  state.hosts[input.hostId] = row;
  state.updatedAtUtc = new Date(now).toISOString();
  return { ok: true, changed, host: row };
}

/** After a success the wait doubles; a mismatch or 429 resets it to 1 minute and verifies at once. */
export function recordVerificationResult(
  state: RateMonitorState,
  input: { hostId: string; host?: string; reading: UsageReading },
  now: number,
): { host: HostMonitorRecord; changed: boolean; mismatch: boolean; alertKind: RateMonitorAlertRecord['kind'] | null } {
  const prev = state.hosts[input.hostId] ?? emptyHost(input.hostId, input.host ?? input.hostId);
  const hostName = input.host ?? prev.host;
  if (!input.reading.ok) {
    setHostFromReading(prev, input.reading, now, 'call');
    prev.lastVerifiedAtUtc = new Date(now).toISOString();
    prev.verifyIntervalMs = VERIFY_START_MS;
    if (input.reading.limitError === true || input.reading.status === 429) {
      prev.nextVerifyAtUtc = new Date(now).toISOString();
      prev.nextVerifyAtPt = californiaTime(prev.nextVerifyAtUtc);
      state.hosts[input.hostId] = prev;
      state.updatedAtUtc = new Date(now).toISOString();
      return { host: prev, changed: false, mismatch: false, alertKind: 'limit-429' };
    }
    prev.nextVerifyAtUtc = new Date(now + VERIFY_START_MS).toISOString();
    prev.nextVerifyAtPt = californiaTime(prev.nextVerifyAtUtc);
    state.hosts[input.hostId] = prev;
    state.updatedAtUtc = new Date(now).toISOString();
    return { host: prev, changed: false, mismatch: false, alertKind: 'verify-failed' };
  }
  if (!finiteNonNegative(input.reading.callsUsed) || !finitePositive(input.reading.limit)) {
    return recordVerificationResult(state, { hostId: input.hostId, host: hostName, reading: { ok: false, reason: 'provider returned an invalid number' } }, now);
  }
  if (input.reading.resetAtUtc !== null && Number.isNaN(Date.parse(input.reading.resetAtUtc))) {
    return recordVerificationResult(state, { hostId: input.hostId, host: hostName, reading: { ok: false, reason: 'provider returned an invalid reset time' } }, now);
  }
  const hadBaseline = prev.status === 'OK' && prev.callsUsed !== null;
  const changed =
    hadBaseline &&
    (prev.callsUsed !== input.reading.callsUsed ||
      prev.limit !== input.reading.limit ||
      (input.reading.resetAtUtc !== null && prev.resetAtUtc !== null && prev.resetAtUtc !== input.reading.resetAtUtc));
  setHostFromReading(prev, input.reading, now, 'call');
  prev.lastVerifiedAtUtc = new Date(now).toISOString();
  if (changed) {
    prev.verifyIntervalMs = VERIFY_START_MS;
    prev.nextVerifyAtUtc = new Date(now).toISOString();
    prev.nextVerifyAtPt = californiaTime(prev.nextVerifyAtUtc);
    state.hosts[input.hostId] = prev;
    state.updatedAtUtc = new Date(now).toISOString();
    return { host: prev, changed: true, mismatch: true, alertKind: 'mismatch' };
  }
  prev.verifyIntervalMs = Math.min(VERIFY_MAX_MS, Math.max(VERIFY_START_MS, prev.verifyIntervalMs) * 2);
  prev.nextVerifyAtUtc = new Date(now + prev.verifyIntervalMs).toISOString();
  prev.nextVerifyAtPt = californiaTime(prev.nextVerifyAtUtc);
  state.hosts[input.hostId] = prev;
  state.updatedAtUtc = new Date(now).toISOString();
  return { host: prev, changed: false, mismatch: false, alertKind: null };
}

/** Hosts whose next verification is due now or sooner; UNKNOWN hosts are not polled without a baseline. */
export function dueVerifications(state: RateMonitorState, now: number): HostMonitorRecord[] {
  return Object.values(state.hosts)
    .filter((row) => row.status !== 'UNKNOWN' && row.nextVerifyAtUtc !== null && Date.parse(row.nextVerifyAtUtc) <= now)
    .sort((left, right) => left.hostId.localeCompare(right.hostId));
}

/** Planned verification calls per day at the current widening interval. */
export function verificationsPerDay(intervalMs: number): number {
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) return 0;
  return Math.floor(VERIFY_MAX_MS / intervalMs);
}

export interface RateLimitAlertConfig {
  url?: string;
  token?: string;
  absentNames: string[];
  reason?: string;
}

/** Read webhook configuration by env name only; values are never printed. */
export function rateLimitAlertConfigFromEnv(env: NodeJS.ProcessEnv = process.env): RateLimitAlertConfig {
  const names = ['ALERT_WEBHOOK_URL', 'KEEPER_WEBHOOK_URL', 'RELAY_KEEPER_TOKEN'] as const;
  const absentNames = names.filter((name) => (env[name] ?? '').trim() === '');
  const alertUrl = env.ALERT_WEBHOOK_URL?.trim();
  const keeperUrl = env.KEEPER_WEBHOOK_URL?.trim();
  const token = env.RELAY_KEEPER_TOKEN?.trim() || env.KEEPER_WEBHOOK_TOKEN?.trim() || undefined;
  let url: string | undefined;
  if (keeperUrl !== undefined && keeperUrl !== '') {
    try {
      const parsed = new URL(keeperUrl);
      parsed.pathname = '/rate-limit';
      parsed.search = '';
      parsed.hash = '';
      url = parsed.toString();
    } catch {
      // strict: an unparseable KEEPER_WEBHOOK_URL is reported as an unconfigured receiver, never guessed
      url = undefined;
    }
  } else if (token !== undefined) {
    url = RATE_LIMIT_RECEIVER_URL;
  } else if (alertUrl !== undefined && alertUrl !== '') {
    url = alertUrl;
  }
  if (url === undefined) {
    return { absentNames, reason: `no receiver URL: ${absentNames.join(', ')} missing` };
  }
  return { url, ...(token === undefined ? {} : { token }), absentNames };
}

export interface MonitorAlertPayload {
  event: 'rate.monitor';
  kind: RateMonitorAlertRecord['kind'];
  hostId: string;
  host: string;
  callsUsed: number | null;
  limit: number | null;
  callsLeft: number | null;
  resetAtPt: string;
  source: 'webhook' | 'call';
  lastEventAtPt: string;
  callerFile: string;
  action: string;
  detail: string;
}

/** One action for the agent: verify at once, wait for reset, or switch to a fallback host. */
export function alertActionFor(
  kind: RateMonitorAlertRecord['kind'],
  resetAtPt: string,
  fallbackHostId: string | undefined,
): string {
  if (kind === 'webhook-change' || kind === 'mismatch' || kind === 'limit-429') return 'verify at once';
  if (fallbackHostId !== undefined && fallbackHostId !== '') return `switch to fallback host ${fallbackHostId}`;
  return `wait until reset ${resetAtPt}`;
}

export interface SendMonitorAlertResult {
  sent: boolean;
  detail: string;
}

/** Send one alert to the single receiver endpoint. The payload holds no key or full keyed URL. */
export async function sendRateMonitorAlert(
  config: RateLimitAlertConfig,
  payload: MonitorAlertPayload,
  options: { fetchImpl?: typeof fetch } = {},
): Promise<SendMonitorAlertResult> {
  if (config.url === undefined) return { sent: false, detail: `UNCONFIGURED: ${config.reason ?? 'receiver URL is missing'}` };
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (config.token !== undefined) headers.authorization = `Bearer ${config.token}`;
  try {
    const response = await (options.fetchImpl !== undefined
      ? options.fetchImpl(config.url, { method: 'POST', headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(RATE_LIMIT_ALERT_TIMEOUT_MS) })
      : fetch(config.url, { method: 'POST', headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(RATE_LIMIT_ALERT_TIMEOUT_MS) }));
    if (!response.ok) return { sent: false, detail: `receiver answered HTTP ${response.status}` };
    return { sent: true, detail: `sent to ${config.url}` };
  } catch (error) {
    // strict: alert delivery failure is returned in the result and recorded in the alert row; it never hides the stored number
    return { sent: false, detail: `alert failed: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/** Find the caller file for a host from the existing tracker location table. */
export function callerFileFor(host: RateHostSnapshot): string {
  const location = (host.locations ?? []).find((entry) => !entry.startsWith('config/') && !entry.startsWith('.env'));
  if (location !== undefined) return location.replace(/:\d+$/, '');
  const fallback = (host.locations ?? [])[0];
  return fallback === undefined ? 'UNKNOWN' : fallback.replace(/:\d+$/, '');
}

/** Default provider usage adapter names. A host without a documented endpoint returns FAILED, not a guess. */
export const PROVIDER_USAGE_ADAPTERS: Readonly<Record<string, { provider: string; url: string; envNames: string[] }>> = {
  'github-api': { provider: 'github', url: 'https://api.github.com/rate_limit', envNames: ['GITHUB_TOKEN'] },
  'supabase-management': { provider: 'supabase', url: 'https://api.supabase.com/v1/projects', envNames: ['SUPABASE_ACCESS_TOKEN'] },
  'cloudflare-api': { provider: 'cloudflare', url: 'https://api.cloudflare.com/client/v4/user/tokens/verify', envNames: ['CLOUDFLARE_API_TOKEN'] },
};

function headerNumber(headers: Headers, names: readonly string[]): number | null {
  for (const name of names) {
    const raw = headers.get(name);
    if (raw === null || raw.trim() === '') continue;
    const value = Number(raw);
    if (Number.isFinite(value) && value >= 0) return value;
  }
  return null;
}

/** Parse rate-limit style headers from a provider response. Missing headers are UNKNOWN, never zero. */
export function readingFromRateHeaders(headers: Headers, configuredLimit: number, now: number): UsageReading {
  const limit = headerNumber(headers, ['x-ratelimit-limit', 'ratelimit-limit']) ?? configuredLimit;
  const remaining = headerNumber(headers, ['x-ratelimit-remaining', 'ratelimit-remaining']);
  if (!finitePositive(limit) || remaining === null) {
    return { ok: false, reason: 'provider returned no rate-limit remaining header; value is UNKNOWN, not zero' };
  }
  const resetRaw = headerNumber(headers, ['x-ratelimit-reset', 'ratelimit-reset']);
  let resetAtUtc: string | null = null;
  if (resetRaw !== null) {
    const ms = resetRaw > 1_000_000_000_000 ? resetRaw : resetRaw * 1000;
    const date = new Date(ms > now ? ms : now + 60_000);
    resetAtUtc = date.toISOString();
  }
  const used = Math.max(0, limit - remaining);
  return { ok: true, callsUsed: used, limit, resetAtUtc };
}

export interface SeedCallOptions {
  fetchImpl: typeof fetch;
  env: NodeJS.ProcessEnv;
  configuredLimit: number;
  now: number;
}

/** One provider call that records the current number (used, limit, reset time). */
export async function seedUsageFromProvider(hostId: string, options: SeedCallOptions): Promise<UsageReading> {
  const adapter = PROVIDER_USAGE_ADAPTERS[hostId];
  if (adapter === undefined) {
    return { ok: false, reason: 'NO_USAGE_ENDPOINT: no documented provider usage endpoint; seed from a governed tracker call instead' };
  }
  const keyName = adapter.envNames[0] ?? '';
  const token = (options.env[keyName] ?? '').trim();
  if (token === '') return { ok: false, reason: `NEEDS_KEY: ${keyName} is not set` };
  const headers: Record<string, string> = { accept: 'application/json', authorization: `Bearer ${token}` };
  if (adapter.provider === 'github') headers['user-agent'] = 'aave-keeper-base-rate-monitor';
  let response: Response;
  try {
    response = await options.fetchImpl(adapter.url, { method: 'GET', headers, signal: AbortSignal.timeout(8_000) });
  } catch (error) {
    return { ok: false, reason: `seed call failed: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (!response.ok) {
    const limitError = response.status === 429;
    const retryAfter = headerNumber(response.headers, ['retry-after']);
    return {
      ok: false,
      reason: `seed call HTTP ${response.status}`,
      status: response.status,
      limitError,
      ...(limitError && retryAfter !== null ? { resetAtUtc: new Date(options.now + retryAfter * 1000).toISOString() } : {}),
    };
  }
  if (adapter.provider === 'github') {
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return { ok: false, reason: 'GitHub rate_limit body is not JSON' };
    }
    const core = (body as { resources?: { core?: { limit?: unknown; remaining?: unknown; reset?: unknown } } })?.resources?.core;
    if (
      core === undefined ||
      typeof core.limit !== 'number' || !Number.isFinite(core.limit) || core.limit <= 0 ||
      typeof core.remaining !== 'number' || !Number.isFinite(core.remaining) || core.remaining < 0 ||
      typeof core.reset !== 'number' || !Number.isFinite(core.reset)
    ) {
      return { ok: false, reason: 'GitHub rate_limit response has no usable core numbers' };
    }
    const resetAtUtc = new Date(core.reset > 1_000_000_000_000 ? core.reset : core.reset * 1000).toISOString();
    return { ok: true, callsUsed: Math.max(0, core.limit - core.remaining), limit: core.limit, resetAtUtc };
  }
  return readingFromRateHeaders(response.headers, options.configuredLimit, options.now);
}

/** Build an alert row and payload from a state change, then send it. */
export async function appendMonitorAlert(
  root: string,
  state: RateMonitorState,
  input: {
    kind: RateMonitorAlertRecord['kind'];
    hostId: string;
    host: string;
    resetAtPt: string;
    callerFile: string;
    fallbackHostId?: string;
    detail: string;
  },
  options: { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch } = {},
): Promise<RateMonitorAlertRecord> {
  const row = state.hosts[input.hostId];
  const payload: MonitorAlertPayload = {
    event: 'rate.monitor',
    kind: input.kind,
    hostId: input.hostId,
    host: input.host,
    callsUsed: row?.callsUsed ?? null,
    limit: row?.limit ?? null,
    callsLeft: row?.callsLeft ?? null,
    resetAtPt: input.resetAtPt,
    source: row?.source === 'webhook' ? 'webhook' : 'call',
    lastEventAtPt: row?.lastEventAtPt ?? 'UNKNOWN',
    callerFile: input.callerFile,
    action: alertActionFor(input.kind, input.resetAtPt, input.fallbackHostId),
    detail: input.detail,
  };
  const config = rateLimitAlertConfigFromEnv(options.env ?? process.env);
  const sent = await sendRateMonitorAlert(config, payload, options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl });
  const alert: RateMonitorAlertRecord = {
    kind: input.kind,
    hostId: input.hostId,
    host: input.host,
    callsUsed: payload.callsUsed,
    limit: payload.limit,
    callsLeft: payload.callsLeft,
    resetAtPt: payload.resetAtPt,
    source: payload.source,
    lastEventAtPt: payload.lastEventAtPt,
    action: payload.action,
    sent: sent.sent,
    detail: sent.sent ? input.detail : `${input.detail}; NOT SENT: ${sent.detail}`,
  };
  state.alerts.push(alert);
  if (state.alerts.length > 200) state.alerts.splice(0, state.alerts.length - 200);
  state.updatedAtUtc = new Date().toISOString();
  saveRateMonitorState(root, state);
  return alert;
}

/** One-line status row for the CLI table; missing values print FAILED/UNKNOWN, never zero. */
export function formatMonitorRow(host: HostMonitorRecord): string {
  const used = host.callsUsed === null ? (host.status === 'FAILED' ? 'FAILED' : 'UNKNOWN') : String(host.callsUsed);
  const limit = host.limit === null ? 'UNKNOWN' : String(host.limit);
  const left = host.callsLeft === null ? (host.status === 'FAILED' ? 'FAILED' : 'UNKNOWN') : String(host.callsLeft);
  return [
    host.hostId,
    host.host,
    host.status,
    used,
    limit,
    left,
    host.resetAtPt,
    host.source,
    host.lastEventAtPt,
    host.nextVerifyAtPt,
    String(host.skippedByWebhook),
    `${Math.round(host.verifyIntervalMs / 1000)}s`,
    `${verificationsPerDay(host.verifyIntervalMs)}/day`,
    host.lastError ?? 'none',
  ].join(' | ');
}

export function monitorHeader(): string {
  return 'host id | host | state | calls used | limit | calls left | reset (PT) | source | last event (PT) | next verify (PT) | skipped by webhooks | interval | planned calls | last error';
}
