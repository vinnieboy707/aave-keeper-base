// PURPOSE: Durable Object send lock: only one send decision may run at a time.
/**
 * Durable Object send lock: only one send decision may run at a time.
 *
 * The lock lives in the BrainState Durable Object storage under `lock:send`.
 * Every acquire calls setAlarm(expiresAt), so a crashed or silent holder is
 * released by alarm() once the lock is stale. An early alarm only reschedules.
 * A caller that no longer holds a live lock gets a loud LOCK_LOST refusal.
 * All state changes are serialized by BrainState.
 */
import type { Storage } from './types.js';

export const SEND_LOCK_KEY = 'lock:send';
export const SEND_LOCK_ALARM_KEY = 'lock:send:last-alarm';
export const SEND_LOCK_TTL_MS = 120_000;
export const SEND_LOCK_MIN_TTL_MS = 1_000;
export const SEND_LOCK_MAX_TTL_MS = 600_000;

export interface AlarmStorage extends Storage {
  getAlarm?(): Promise<number | null>;
  setAlarm?(scheduledTime: number | Date): Promise<void>;
  deleteAlarm?(): Promise<void>;
}

export interface SendLockRecord {
  owner: string;
  acquiredAt: string;
  expiresAt: string;
  ttlMs: number;
}

export type SendLockResult =
  | {
      ok: true;
      status: 'acquired' | 'renewed' | 'held';
      owner: string;
      lock: SendLockRecord;
      releasedStale: boolean;
      message: string;
      readAt: string;
    }
  | {
      ok: true;
      status: 'released';
      owner: string;
      lock: null;
      releasedStale: false;
      message: string;
      readAt: string;
    }
  | {
      ok: false;
      status: 'LOCKED' | 'LOCK_LOST';
      code: 'SEND_LOCK_HELD' | 'SEND_LOCK_LOST';
      owner: string;
      heldBy: string | null;
      expiresAt: string | null;
      error: string;
      readAt: string;
    }
  | {
      ok: false;
      status: 'STORAGE_FAILED' | 'ALARM_FAILED';
      code: 'SEND_LOCK_STORAGE_FAILED' | 'SEND_LOCK_ALARM_FAILED';
      owner: string;
      heldBy: string | null;
      expiresAt: string | null;
      error: string;
      readAt: string;
    };

export interface SendLockAlarmResult {
  ok: boolean;
  action: 'released-stale' | 'rescheduled' | 'free' | 'FAILED';
  owner: string | null;
  expiresAt: string | null;
  at: string;
  message: string;
  error?: string;
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function expiryMs(lock: SendLockRecord): number {
  return Date.parse(lock.expiresAt);
}

function isLive(lock: SendLockRecord, nowMs: number): boolean {
  const ms = expiryMs(lock);
  return Number.isFinite(ms) && ms > nowMs;
}

function readLock(storage: AlarmStorage): Promise<SendLockRecord | undefined> {
  return storage.get<SendLockRecord>(SEND_LOCK_KEY);
}

async function saveLockWithAlarm(
  storage: AlarmStorage,
  lock: SendLockRecord,
  previous: SendLockRecord | null,
): Promise<SendLockAlarmResult | null> {
  try {
    await storage.setAlarm!(expiryMs(lock));
    return null;
  } catch (err) {
    const detail = `FAILED: send lock alarm could not be set: ${errText(err)}`;
    try {
      if (previous === null) await storage.delete(SEND_LOCK_KEY);
      else await storage.put(SEND_LOCK_KEY, previous);
    } catch (rollbackErr) {
      return {
        ok: false,
        action: 'FAILED',
        owner: lock.owner,
        expiresAt: lock.expiresAt,
        at: lock.acquiredAt,
        message: `${detail}; rollback also failed: ${errText(rollbackErr)}`,
        error: `${detail}; rollback also failed: ${errText(rollbackErr)}`,
      };
    }
    const error = `${detail}; acquire rolled back.`;
    return { ok: false, action: 'FAILED', owner: lock.owner, expiresAt: lock.expiresAt, at: lock.acquiredAt, message: error, error };
  }
}

export async function acquireSendLock(
  storage: AlarmStorage,
  owner: string,
  now: () => Date,
  ttlMs: number = SEND_LOCK_TTL_MS,
): Promise<SendLockResult> {
  const nowMs = now().getTime();
  const readAt = new Date(nowMs).toISOString();
  if (typeof storage.setAlarm !== 'function') {
    return {
      ok: false,
      status: 'ALARM_FAILED',
      code: 'SEND_LOCK_ALARM_FAILED',
      owner,
      heldBy: null,
      expiresAt: null,
      error: 'FAILED: send lock alarm could not be set: Durable Object storage has no setAlarm(); acquire rolled back.',
      readAt,
    };
  }

  let existing: SendLockRecord | undefined;
  try {
    existing = await readLock(storage);
  } catch (err) {
    return {
      ok: false,
      status: 'STORAGE_FAILED',
      code: 'SEND_LOCK_STORAGE_FAILED',
      owner,
      heldBy: null,
      expiresAt: null,
      error: `FAILED: send lock storage failed: ${errText(err)}`,
      readAt,
    };
  }

  const current = existing ?? null;
  if (current !== null && isLive(current, nowMs)) {
    if (current.owner !== owner) {
      return {
        ok: false,
        status: 'LOCKED',
        code: 'SEND_LOCK_HELD',
        owner,
        heldBy: current.owner,
        expiresAt: current.expiresAt,
        error: `REFUSED: send lock is held by "${current.owner}" until ${current.expiresAt}; caller "${owner}" refused.`,
        readAt,
      };
    }
    const renewed: SendLockRecord = {
      owner,
      acquiredAt: current.acquiredAt,
      expiresAt: new Date(nowMs + ttlMs).toISOString(),
      ttlMs,
    };
    try {
      await storage.put(SEND_LOCK_KEY, renewed);
    } catch (err) {
      return {
        ok: false,
        status: 'STORAGE_FAILED',
        code: 'SEND_LOCK_STORAGE_FAILED',
        owner,
        heldBy: current.owner,
        expiresAt: current.expiresAt,
        error: `FAILED: send lock storage failed: ${errText(err)}`,
        readAt,
      };
    }
    const alarmFailure = await saveLockWithAlarm(storage, renewed, current);
    if (alarmFailure !== null) {
      return {
        ok: false,
        status: 'ALARM_FAILED',
        code: 'SEND_LOCK_ALARM_FAILED',
        owner,
        heldBy: current.owner,
        expiresAt: current.expiresAt,
        error: alarmFailure.error ?? alarmFailure.message,
        readAt,
      };
    }
    return {
      ok: true,
      status: 'renewed',
      owner,
      lock: renewed,
      releasedStale: false,
      message: `send lock renewed by "${owner}" until ${renewed.expiresAt}`,
      readAt,
    };
  }

  const releasedStale = current !== null;
  const lock: SendLockRecord = {
    owner,
    acquiredAt: readAt,
    expiresAt: new Date(nowMs + ttlMs).toISOString(),
    ttlMs,
  };
  try {
    await storage.put(SEND_LOCK_KEY, lock);
  } catch (err) {
    return {
      ok: false,
      status: 'STORAGE_FAILED',
      code: 'SEND_LOCK_STORAGE_FAILED',
      owner,
      heldBy: current?.owner ?? null,
      expiresAt: current?.expiresAt ?? null,
      error: `FAILED: send lock storage failed: ${errText(err)}`,
      readAt,
    };
  }
  const alarmFailure = await saveLockWithAlarm(storage, lock, current);
  if (alarmFailure !== null) {
    return {
      ok: false,
      status: 'ALARM_FAILED',
      code: 'SEND_LOCK_ALARM_FAILED',
      owner,
      heldBy: current?.owner ?? null,
      expiresAt: current?.expiresAt ?? null,
      error: alarmFailure.error ?? alarmFailure.message,
      readAt,
    };
  }
  return {
    ok: true,
    status: 'acquired',
    owner,
    lock,
    releasedStale,
    message: releasedStale
      ? `send lock acquired by "${owner}" until ${lock.expiresAt}; took over stale lock from "${current?.owner ?? 'unknown'}"`
      : `send lock acquired by "${owner}" until ${lock.expiresAt}`,
    readAt,
  };
}

export async function checkSendLock(storage: AlarmStorage, owner: string, now: () => Date): Promise<SendLockResult> {
  const nowMs = now().getTime();
  const readAt = new Date(nowMs).toISOString();
  let lock: SendLockRecord | undefined;
  try {
    lock = await readLock(storage);
  } catch (err) {
    return {
      ok: false,
      status: 'STORAGE_FAILED',
      code: 'SEND_LOCK_STORAGE_FAILED',
      owner,
      heldBy: null,
      expiresAt: null,
      error: `FAILED: send lock storage failed: ${errText(err)}`,
      readAt,
    };
  }
  if (lock === undefined) {
    return {
      ok: false,
      status: 'LOCK_LOST',
      code: 'SEND_LOCK_LOST',
      owner,
      heldBy: null,
      expiresAt: null,
      error: `FAILED: send lock lost: no lock is held; caller "${owner}" may not run a send decision.`,
      readAt,
    };
  }
  if (lock.owner !== owner) {
    return {
      ok: false,
      status: 'LOCK_LOST',
      code: 'SEND_LOCK_LOST',
      owner,
      heldBy: lock.owner,
      expiresAt: lock.expiresAt,
      error: `FAILED: send lock lost: held by "${lock.owner}" until ${lock.expiresAt}; caller "${owner}" cannot use it.`,
      readAt,
    };
  }
  if (!isLive(lock, nowMs)) {
    return {
      ok: false,
      status: 'LOCK_LOST',
      code: 'SEND_LOCK_LOST',
      owner,
      heldBy: lock.owner,
      expiresAt: lock.expiresAt,
      error: `FAILED: send lock lost: expired at ${lock.expiresAt}; caller "${owner}" may not run a send decision.`,
      readAt,
    };
  }
  return {
    ok: true,
    status: 'held',
    owner,
    lock,
    releasedStale: false,
    message: `send lock held by "${owner}" until ${lock.expiresAt}`,
    readAt,
  };
}

export async function releaseSendLock(storage: AlarmStorage, owner: string, now: () => Date): Promise<SendLockResult> {
  const nowMs = now().getTime();
  const readAt = new Date(nowMs).toISOString();
  let lock: SendLockRecord | undefined;
  try {
    lock = await readLock(storage);
  } catch (err) {
    return {
      ok: false,
      status: 'STORAGE_FAILED',
      code: 'SEND_LOCK_STORAGE_FAILED',
      owner,
      heldBy: null,
      expiresAt: null,
      error: `FAILED: send lock storage failed: ${errText(err)}`,
      readAt,
    };
  }
  if (lock === undefined) {
    return {
      ok: false,
      status: 'LOCK_LOST',
      code: 'SEND_LOCK_LOST',
      owner,
      heldBy: null,
      expiresAt: null,
      error: `FAILED: send lock lost: no lock is held; caller "${owner}" cannot release it.`,
      readAt,
    };
  }
  if (lock.owner !== owner) {
    return {
      ok: false,
      status: 'LOCK_LOST',
      code: 'SEND_LOCK_LOST',
      owner,
      heldBy: lock.owner,
      expiresAt: lock.expiresAt,
      error: `FAILED: send lock lost: held by "${lock.owner}" until ${lock.expiresAt}; caller "${owner}" cannot release it.`,
      readAt,
    };
  }
  if (!isLive(lock, nowMs)) {
    return {
      ok: false,
      status: 'LOCK_LOST',
      code: 'SEND_LOCK_LOST',
      owner,
      heldBy: lock.owner,
      expiresAt: lock.expiresAt,
      error: `FAILED: send lock lost: expired at ${lock.expiresAt}; caller "${owner}" can no longer release it.`,
      readAt,
    };
  }
  try {
    await storage.delete(SEND_LOCK_KEY);
  } catch (err) {
    return {
      ok: false,
      status: 'STORAGE_FAILED',
      code: 'SEND_LOCK_STORAGE_FAILED',
      owner,
      heldBy: lock.owner,
      expiresAt: lock.expiresAt,
      error: `FAILED: send lock storage failed: ${errText(err)}`,
      readAt,
    };
  }
  if (typeof storage.deleteAlarm === 'function') {
    try {
      await storage.deleteAlarm();
    } catch (err) {
      return {
        ok: false,
        status: 'ALARM_FAILED',
        code: 'SEND_LOCK_ALARM_FAILED',
        owner,
        heldBy: null,
        expiresAt: null,
        error: `FAILED: send lock released but the alarm could not be cleared: ${errText(err)}`,
        readAt,
      };
    }
  }
  return {
    ok: true,
    status: 'released',
    owner,
    lock: null,
    releasedStale: false,
    message: `send lock released by "${owner}"`,
    readAt,
  };
}

/**
 * Alarm handler work: release the send lock only if it is stale (expired or
 * corrupt), reschedule if the alarm fired early, and record the outcome.
 * A failure is returned as ok:false so BrainState.alarm() can throw loudly.
 */
export async function releaseStaleOnAlarm(storage: AlarmStorage, now: () => Date): Promise<SendLockAlarmResult> {
  const nowMs = now().getTime();
  const at = new Date(nowMs).toISOString();
  let lock: SendLockRecord | undefined;
  try {
    lock = await readLock(storage);
  } catch (err) {
    return {
      ok: false,
      action: 'FAILED',
      owner: null,
      expiresAt: null,
      at,
      message: `FAILED: send lock alarm could not read the lock: ${errText(err)}`,
      error: `FAILED: send lock alarm could not read the lock: ${errText(err)}`,
    };
  }

  const record = async (result: SendLockAlarmResult): Promise<SendLockAlarmResult> => {
    try {
      await storage.put(SEND_LOCK_ALARM_KEY, result);
    } catch (err) {
      const error = `${result.ok ? '' : 'FAILED: '}send lock alarm result could not be stored: ${errText(err)}`;
      return { ...result, ok: false, action: result.ok ? result.action : 'FAILED', error: result.ok ? error : `${result.error}; ${error}` };
    }
    return result;
  };

  if (lock === undefined) {
    return record({ ok: true, action: 'free', owner: null, expiresAt: null, at, message: 'send lock alarm fired; no lock is held' });
  }

  if (isLive(lock, nowMs)) {
    if (typeof storage.setAlarm !== 'function') {
      return record({
        ok: false,
        action: 'FAILED',
        owner: lock.owner,
        expiresAt: lock.expiresAt,
        at,
        message: `FAILED: send lock alarm fired early but storage has no setAlarm(); lock held by "${lock.owner}" stays live until ${lock.expiresAt}`,
        error: `FAILED: send lock alarm fired early but storage has no setAlarm(); lock held by "${lock.owner}" stays live until ${lock.expiresAt}`,
      });
    }
    try {
      await storage.setAlarm(expiryMs(lock));
    } catch (err) {
      return record({
        ok: false,
        action: 'FAILED',
        owner: lock.owner,
        expiresAt: lock.expiresAt,
        at,
        message: `FAILED: send lock alarm could not be rescheduled: ${errText(err)}`,
        error: `FAILED: send lock alarm could not be rescheduled: ${errText(err)}`,
      });
    }
    return record({
      ok: true,
      action: 'rescheduled',
      owner: lock.owner,
      expiresAt: lock.expiresAt,
      at,
      message: `send lock still live until ${lock.expiresAt}; alarm rescheduled`,
    });
  }

  try {
    await storage.delete(SEND_LOCK_KEY);
  } catch (err) {
    return record({
      ok: false,
      action: 'FAILED',
      owner: lock.owner,
      expiresAt: lock.expiresAt,
      at,
      message: `FAILED: send lock stale release failed: ${errText(err)}`,
      error: `FAILED: send lock stale release failed: ${errText(err)}`,
    });
  }
  let alarmNote = '';
  if (typeof storage.deleteAlarm === 'function') {
    try {
      await storage.deleteAlarm();
    } catch (err) {
      alarmNote = `; alarm clear failed: ${errText(err)}`;
    }
  }
  return record({
    ok: true,
    action: 'released-stale',
    owner: lock.owner,
    expiresAt: lock.expiresAt,
    at,
    message: `released stale send lock held by "${lock.owner}" (expired at ${lock.expiresAt})${alarmNote}`,
  });
}
