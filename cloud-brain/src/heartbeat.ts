// PURPOSE: Keeper heartbeat checks in Workers KV.
/**
 * Keeper heartbeat checks in Workers KV.
 *
 * Read path, heartbeat freshness check and the hourly relay check. The KV
 * write path with the 2-minute throttle lives in this module too (piece 2).
 * Every dependency failure is FAILED loudly and alerts; a missing beat is
 * never reported as OK or as zero.
 */
import { sendNtfy } from './alerts.js';
import { redactText, redactValue } from './redact.js';
import type { Env, Storage } from './types.js';

/** KV key holding the last keeper beat and last state. */
export const HEARTBEAT_KEY = 'keeper:heartbeat';
/** Minimum gap between KV writes: 2 minutes -> at most 720 writes per UTC day. */
export const KV_MIN_WRITE_INTERVAL_MS = 120_000;
/** Hard cap of KV heartbeat writes in one UTC day (free plan allows 1,000). */
export const KV_MAX_WRITES_PER_DAY = 720;
/** A beat older than 5 minutes is stale. */
export const HEARTBEAT_STALE_MS = 300_000;
/** A beat more than 1 minute in the future is refused as FAILED. */
export const HEARTBEAT_FUTURE_TOLERANCE_MS = 60_000;
export const DEFAULT_RELAY_URL = 'https://honeycomb-relay.chronos707.workers.dev';
export const RELAY_CHECK_PATH = '/keeper';

export const LAST_WRITE_KEY = 'kv:heartbeat:last-write';
export const DAY_COUNT_KEY = 'kv:heartbeat:day-count';
export const HEARTBEAT_CHECK_KEY = 'keeper:heartbeat:check';
export const RELAY_CHECK_KEY = 'keeper:relay:check';

export interface KeeperHeartbeatRecord {
  /** Keeper beat time, ISO 8601. */
  at: string;
  /** Last keeper state, already redacted before storage. */
  state: unknown;
  /** Time Cloud Brain wrote this record to KV, ISO 8601. */
  writtenAt: string;
}

export type HeartbeatWriteResult =
  | {
      ok: true;
      status: 'written';
      wrote: true;
      record: KeeperHeartbeatRecord;
      writesToday: number;
      nextAllowedAt: string;
      message: string;
      readAt: string;
    }
  | {
      ok: true;
      status: 'skipped';
      wrote: false;
      reason: 'throttled' | 'daily-cap';
      nextAllowedAt: string;
      writesToday: number;
      message: string;
      readAt: string;
    }
  | {
      ok: false;
      status: 'REFUSED' | 'FAILED';
      wrote: false;
      code: 'BAD_HEARTBEAT' | 'KEEPER_KV_MISSING' | 'KV_WRITE_FAILED' | 'KV_GUARD_STATE_FAILED';
      error: string;
      readAt: string;
    };

export type HeartbeatReadResult =
  | { ok: true; present: true; record: KeeperHeartbeatRecord; source: string; readAt: string }
  | { ok: true; present: false; record: null; source: string; readAt: string }
  | { ok: false; status: 'FAILED'; code: string; error: string; source: string; readAt: string };

export interface KeeperHeartbeatCheck {
  ok: boolean;
  status: 'OK' | 'FAILED';
  code: string | null;
  message: string;
  ageMs: number | null;
  lastBeatAt: string | null;
  checkedAt: string;
  read: HeartbeatReadResult;
  alert?: { ok: boolean; message: string };
}

export interface RelayCheck {
  ok: boolean;
  status: 'OK' | 'FAILED';
  code: string | null;
  httpStatus: number | null;
  message: string;
  url: string;
  checkedAt: string;
  readAt: string;
  alert?: { ok: boolean; message: string };
}

function parseHeartbeat(raw: string): KeeperHeartbeatRecord | string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch (err) {
    return `FAILED: KV heartbeat value is not valid JSON: ${err instanceof Error ? err.message : String(err)}`;
  }
  if (typeof parsed !== 'object' || parsed === null) return 'FAILED: KV heartbeat value is not an object';
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.at !== 'string' || Number.isNaN(Date.parse(obj.at))) return 'FAILED: KV heartbeat has no valid "at" time';
  if (!('state' in obj)) return 'FAILED: KV heartbeat has no "state" field';
  return {
    at: obj.at,
    state: obj.state,
    writtenAt: typeof obj.writtenAt === 'string' ? obj.writtenAt : obj.at,
  };
}

function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function nextUtcMidnightMs(ms: number): number {
  const day = utcDay(ms);
  return Date.parse(`${day}T00:00:00.000Z`) + 86_400_000;
}

/**
 * Write the keeper heartbeat and last state to KV.
 *
 * The goal is the free plan KV limits: 1,000 writes/day. Two guards keep the
 * plan's hard ceiling: no write less than 2 minutes after the last successful
 * one (at most 720 per UTC day), and a 720-write cap per UTC day. A throttled
 * write is skipped without calling KV. A KV error is FAILED loudly and does not
 * advance the guard, so the next attempt can retry at once.
 */
export async function writeKeeperHeartbeat(args: {
  storage: Storage;
  env: Env;
  input: unknown;
  now?: () => Date;
}): Promise<HeartbeatWriteResult> {
  const now = args.now ?? (() => new Date());
  const readAt = now().toISOString();
  const refuse = (code: 'BAD_HEARTBEAT', error: string): HeartbeatWriteResult => ({
    ok: false,
    status: 'REFUSED',
    wrote: false,
    code,
    error: redactText(error, args.env),
    readAt,
  });

  if (typeof args.input !== 'object' || args.input === null || Array.isArray(args.input)) {
    return refuse('BAD_HEARTBEAT', 'REFUSED: heartbeat body must be a JSON object with "at" and "state".');
  }
  const body = args.input as Record<string, unknown>;
  if (typeof body.at !== 'string' || Number.isNaN(Date.parse(body.at))) {
    return refuse('BAD_HEARTBEAT', 'REFUSED: heartbeat "at" must be an ISO date string.');
  }
  if (!('state' in body) || body.state === undefined) {
    return refuse('BAD_HEARTBEAT', 'REFUSED: heartbeat "state" is required.');
  }

  const kv = args.env.KEEPER_KV;
  if (!kv) {
    return {
      ok: false,
      status: 'FAILED',
      wrote: false,
      code: 'KEEPER_KV_MISSING',
      error: 'FAILED: KEEPER_KV binding is not configured; no heartbeat was written to KV.',
      readAt,
    };
  }

  const nowMs = now().getTime();
  let lastWrite: { atMs: number } | undefined;
  let dayCount: { day: string; count: number } | undefined;
  try {
    lastWrite = await args.storage.get<{ atMs: number }>(LAST_WRITE_KEY);
    dayCount = await args.storage.get<{ day: string; count: number }>(DAY_COUNT_KEY);
  } catch (err) {
    return {
      ok: false,
      status: 'FAILED',
      wrote: false,
      code: 'KV_GUARD_STATE_FAILED',
      error: redactText(`FAILED: heartbeat throttle guard state could not be read: ${err instanceof Error ? err.message : String(err)}`, args.env),
      readAt,
    };
  }

  const today = utcDay(nowMs);
  const writesToday = dayCount !== undefined && dayCount.day === today ? dayCount.count : 0;

  if (lastWrite !== undefined) {
    const elapsedMs = nowMs - lastWrite.atMs;
    if (elapsedMs < KV_MIN_WRITE_INTERVAL_MS) {
      const nextAllowedAt = new Date(lastWrite.atMs + KV_MIN_WRITE_INTERVAL_MS).toISOString();
      return {
        ok: true,
        status: 'skipped',
        wrote: false,
        reason: 'throttled',
        nextAllowedAt,
        writesToday,
        message: `skipped: KV heartbeat throttle; minimum ${KV_MIN_WRITE_INTERVAL_MS} ms between writes; next write allowed at ${nextAllowedAt}`,
        readAt,
      };
    }
  }

  if (writesToday >= KV_MAX_WRITES_PER_DAY) {
    const nextAllowedAt = new Date(nextUtcMidnightMs(nowMs)).toISOString();
    return {
      ok: true,
      status: 'skipped',
      wrote: false,
      reason: 'daily-cap',
      nextAllowedAt,
      writesToday,
      message: `skipped: KV heartbeat daily cap of ${KV_MAX_WRITES_PER_DAY} writes reached for ${today}; next write allowed at ${nextAllowedAt}`,
      readAt,
    };
  }

  const record: KeeperHeartbeatRecord = {
    at: new Date(Date.parse(body.at)).toISOString(),
    state: redactValue(body.state, args.env),
    writtenAt: readAt,
  };
  try {
    await kv.put(HEARTBEAT_KEY, JSON.stringify(record));
  } catch (err) {
    return {
      ok: false,
      status: 'FAILED',
      wrote: false,
      code: 'KV_WRITE_FAILED',
      error: redactText(`FAILED: KV heartbeat write failed: ${err instanceof Error ? err.message : String(err)}`, args.env),
      readAt,
    };
  }

  try {
    await args.storage.put(LAST_WRITE_KEY, { atMs: nowMs });
    await args.storage.put(DAY_COUNT_KEY, { day: today, count: writesToday + 1 });
  } catch (err) {
    return {
      ok: false,
      status: 'FAILED',
      wrote: false,
      code: 'KV_GUARD_STATE_FAILED',
      error: redactText(
        `FAILED: KV heartbeat was written but the throttle guard state could not be stored: ${err instanceof Error ? err.message : String(err)}`,
        args.env,
      ),
      readAt,
    };
  }

  return {
    ok: true,
    status: 'written',
    wrote: true,
    record,
    writesToday: writesToday + 1,
    nextAllowedAt: new Date(nowMs + KV_MIN_WRITE_INTERVAL_MS).toISOString(),
    message: `written: keeper heartbeat stored in KV (${writesToday + 1}/${KV_MAX_WRITES_PER_DAY} writes today); next allowed at ${new Date(nowMs + KV_MIN_WRITE_INTERVAL_MS).toISOString()}`,
    readAt,
  };
}

/** Read the keeper heartbeat from KV. A missing key is present:false; a KV error is FAILED. */
export async function readKeeperHeartbeat(env: Env, now: () => Date = () => new Date()): Promise<HeartbeatReadResult> {
  const readAt = now().toISOString();
  const source = `kv:${HEARTBEAT_KEY}`;
  const kv = env.KEEPER_KV;
  if (!kv) {
    return {
      ok: false,
      status: 'FAILED',
      code: 'KEEPER_KV_MISSING',
      error: 'FAILED: KEEPER_KV binding is not configured; no heartbeat could be read from KV.',
      source,
      readAt,
    };
  }
  let raw: unknown;
  try {
    raw = await kv.get(HEARTBEAT_KEY, 'text');
  } catch (err) {
    return {
      ok: false,
      status: 'FAILED',
      code: 'HEARTBEAT_READ_FAILED',
      error: redactText(`FAILED: KV heartbeat read failed: ${err instanceof Error ? err.message : String(err)}`, env),
      source,
      readAt,
    };
  }
  if (raw === null || raw === undefined || raw === '') {
    return { ok: true, present: false, record: null, source, readAt };
  }
  if (typeof raw !== 'string') {
    return {
      ok: false,
      status: 'FAILED',
      code: 'HEARTBEAT_CORRUPT',
      error: 'FAILED: KV heartbeat value is not text.',
      source,
      readAt,
    };
  }
  const parsed = parseHeartbeat(raw);
  if (typeof parsed === 'string') {
    return { ok: false, status: 'FAILED', code: 'HEARTBEAT_CORRUPT', error: redactText(parsed, env), source, readAt };
  }
  return { ok: true, present: true, record: parsed, source, readAt };
}

export async function lastHeartbeatCheck(storage: Storage): Promise<KeeperHeartbeatCheck | null> {
  return (await storage.get<KeeperHeartbeatCheck>(HEARTBEAT_CHECK_KEY)) ?? null;
}

export async function lastRelayCheck(storage: Storage): Promise<RelayCheck | null> {
  return (await storage.get<RelayCheck>(RELAY_CHECK_KEY)) ?? null;
}

async function recordCheck(storage: Storage, key: string, value: unknown): Promise<string | null> {
  try {
    await storage.put(key, value);
    return null;
  } catch (err) {
    return `FAILED: could not store check state under ${key}: ${err instanceof Error ? err.message : String(err)}`;
  }
}

/**
 * Check the keeper heartbeat against the clock. Stale, missing, future, corrupt
 * and unreadable beats are FAILED and alert. The stored result is shown on the
 * status page.
 */
export async function checkKeeperHeartbeat(args: {
  storage: Storage;
  env: Env;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  alert?: boolean;
}): Promise<KeeperHeartbeatCheck> {
  const now = args.now ?? (() => new Date());
  const fetchImpl = args.fetchImpl ?? fetch;
  const checkedAt = now().toISOString();
  const read = await readKeeperHeartbeat(args.env, now);
  let ok = false;
  let code: string | null = null;
  let message = '';
  let ageMs: number | null = null;
  let lastBeatAt: string | null = null;

  if (!read.ok) {
    code = read.code;
    message = read.error;
  } else if (!read.present) {
    code = 'HEARTBEAT_MISSING';
    message = 'FAILED: no keeper heartbeat stored in KV; the keeper beat was never written (not zero, not OK).';
  } else {
    lastBeatAt = read.record.at;
    ageMs = now().getTime() - Date.parse(read.record.at);
    if (ageMs > HEARTBEAT_STALE_MS) {
      code = 'HEARTBEAT_STALE';
      message = redactText(
        `FAILED: keeper heartbeat is stale: age ${ageMs} ms > ${HEARTBEAT_STALE_MS} ms (last beat ${lastBeatAt})`,
        args.env,
      );
    } else if (ageMs < -HEARTBEAT_FUTURE_TOLERANCE_MS) {
      code = 'HEARTBEAT_FUTURE';
      message = redactText(
        `FAILED: keeper heartbeat time is in the future: ${-ageMs} ms ahead of the check clock (last beat ${lastBeatAt})`,
        args.env,
      );
    } else {
      ok = true;
      message = `OK: keeper heartbeat age ${ageMs} ms (last beat ${lastBeatAt})`;
    }
  }

  const check: KeeperHeartbeatCheck = {
    ok,
    status: ok ? 'OK' : 'FAILED',
    code,
    message,
    ageMs,
    lastBeatAt,
    checkedAt,
    read,
  };

  if (!ok && args.alert !== false) {
    const alert = await sendNtfy(
      args.env,
      {
        title: 'Honeycomb Brain: keeper heartbeat check FAILED',
        message: redactText(`${message}\nSource: ${read.source}\nRead at: ${read.readAt}\nChecked at: ${checkedAt}`, args.env),
        priority: 4,
        tags: 'warning',
      },
      fetchImpl,
      now,
    );
    check.alert = { ok: alert.ok, message: alert.message };
    if (!alert.ok) check.message = redactText(`${check.message}; alert FAILED: ${alert.message}`, args.env);
  }

  const storeError = await recordCheck(args.storage, HEARTBEAT_CHECK_KEY, check);
  if (storeError !== null) {
    check.ok = false;
    check.status = 'FAILED';
    check.code = 'HEARTBEAT_CHECK_STATE_FAILED';
    check.message = redactText(`${check.message}; ${storeError}`, args.env);
  }
  return check;
}

/**
 * Hourly relay check: the live relay must answer GET /keeper without a token
 * with HTTP 401 and the known "bad or missing token" refusal. Any other answer
 * is FAILED loudly and alerts. Read-only; no token is sent.
 */
export async function checkRelay(args: {
  storage: Storage;
  env: Env;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  alert?: boolean;
}): Promise<RelayCheck> {
  const now = args.now ?? (() => new Date());
  const fetchImpl = args.fetchImpl ?? fetch;
  const checkedAt = now().toISOString();
  const base = (args.env.RELAY_URL?.trim() || DEFAULT_RELAY_URL).replace(/\/+$/, '');
  const url = `${base}${RELAY_CHECK_PATH}`;
  let ok = false;
  let code: string | null = null;
  let httpStatus: number | null = null;
  let message = '';

  try {
    const res = await fetchImpl(url, { method: 'GET', headers: { Accept: 'application/json' } });
    httpStatus = res.status;
    const text = await res.text().catch((err: unknown) => {
      // strict: an unreadable response body is reported below as an unexpected answer.
      return `[unreadable body: ${err instanceof Error ? err.message : String(err)}]`;
    });
    let bodyError = '';
    try {
      const json = JSON.parse(text === '' ? 'null' : text) as unknown;
      if (typeof json === 'object' && json !== null && typeof (json as Record<string, unknown>).error === 'string') {
        bodyError = String((json as Record<string, unknown>).error);
      }
    } catch {
      // strict: a non-JSON body is reported as an unexpected relay answer.
      bodyError = '';
    }
    if (res.status === 401 && bodyError === 'bad or missing token') {
      ok = true;
      message = 'OK: relay answered HTTP 401 with the expected bad or missing token refusal';
    } else {
      code = 'RELAY_UNEXPECTED';
      message = redactText(
        `FAILED: relay check expected HTTP 401 auth refusal, got HTTP ${res.status}${bodyError ? ` (${bodyError})` : ''}`,
        args.env,
      );
    }
  } catch (err) {
    code = 'RELAY_UNREACHABLE';
    message = redactText(`FAILED: relay check could not be reached: ${err instanceof Error ? err.message : String(err)}`, args.env);
  }

  const check: RelayCheck = {
    ok,
    status: ok ? 'OK' : 'FAILED',
    code,
    httpStatus,
    message,
    url,
    checkedAt,
    readAt: now().toISOString(),
  };

  if (!ok && args.alert !== false) {
    const alert = await sendNtfy(
      args.env,
      {
        title: 'Honeycomb Brain: relay check FAILED',
        message: redactText(`${message}\nURL: ${url}\nChecked at: ${checkedAt}`, args.env),
        priority: 4,
        tags: 'warning',
      },
      fetchImpl,
      now,
    );
    check.alert = { ok: alert.ok, message: alert.message };
    if (!alert.ok) check.message = redactText(`${check.message}; alert FAILED: ${alert.message}`, args.env);
  }

  const storeError = await recordCheck(args.storage, RELAY_CHECK_KEY, check);
  if (storeError !== null) {
    check.ok = false;
    check.status = 'FAILED';
    check.code = 'RELAY_CHECK_STATE_FAILED';
    check.message = redactText(`${check.message}; ${storeError}`, args.env);
  }
  return check;
}
