/**
 * D1 metering. One row per UTC day holds the global call count and a JSON
 * object of per-key counts. One atomic UPSERT both checks and increments, so
 * a refused call never increments a counter and no buyer can pass a cap.
 *
 * Free plan limit (Cloudflare docs, read 2026-12-30): 100,000 rows written per
 * day. This design writes one row per metered call, so a full 100,000-call day
 * stays inside the free tier with no billing.
 */

export type MeterRefusal = "GLOBAL_DAILY_CAP" | "PLAN_DAILY_LIMIT";

export type MeterResult =
  | { readonly allowed: true; readonly globalCalls: number; readonly keyCalls: number }
  | {
      readonly allowed: false;
      readonly reason: MeterRefusal;
      readonly globalCalls: number | null;
      readonly keyCalls: number | null;
    };

export class MeteringError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MeteringError";
  }
}

const METER_SQL = `
INSERT INTO usage_day (day, calls, keys)
VALUES (?1, 1, json_object(?2, 1))
ON CONFLICT(day) DO UPDATE SET
  calls = usage_day.calls + 1,
  keys = json_set(
    usage_day.keys,
    '$."' || ?2 || '"',
    COALESCE(json_extract(usage_day.keys, '$."' || ?2 || '"'), 0) + 1
  )
WHERE usage_day.calls < ?3
  AND COALESCE(json_extract(usage_day.keys, '$."' || ?2 || '"'), 0) < ?4
RETURNING calls AS global_calls,
  COALESCE(json_extract(keys, '$."' || ?2 || '"'), 0) AS key_calls
`;

const READ_DAY_SQL = `
SELECT calls,
  COALESCE(json_extract(keys, '$."' || ?2 || '"'), 0) AS key_calls
FROM usage_day
WHERE day = ?1
`;

export async function meterCall(
  db: D1Database,
  day: string,
  keyId: string,
  dailyLimit: number,
  globalCap: number,
): Promise<MeterResult> {
  if (!Number.isSafeInteger(dailyLimit) || dailyLimit < 1) {
    throw new MeteringError(`daily limit must be a positive whole number, got ${String(dailyLimit)}`);
  }
  if (!Number.isSafeInteger(globalCap) || globalCap < 1) {
    throw new MeteringError(`global cap must be a positive whole number, got ${String(globalCap)}`);
  }
  let row: { global_calls: number; key_calls: number } | null;
  try {
    row = await db.prepare(METER_SQL).bind(day, keyId, globalCap, dailyLimit).first<{
      global_calls: number;
      key_calls: number;
    }>();
  } catch (error) {
    throw new MeteringError(
      `usage store write failed; refusing to serve to avoid an unmetered call. ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
  if (row !== null) {
    return { allowed: true, globalCalls: row.global_calls, keyCalls: row.key_calls };
  }

  let current: { calls: number; key_calls: number } | null;
  try {
    current = await db.prepare(READ_DAY_SQL).bind(day, keyId).first<{ calls: number; key_calls: number }>();
  } catch (error) {
    throw new MeteringError(
      `usage store read failed after a refusal; refusing to serve. ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
  if (current === null) {
    throw new MeteringError("usage counter row is missing after a refused increment; refusing to serve");
  }
  const reason: MeterRefusal = current.calls >= globalCap ? "GLOBAL_DAILY_CAP" : "PLAN_DAILY_LIMIT";
  return {
    allowed: false,
    reason,
    globalCalls: current.calls,
    keyCalls: current.key_calls,
  };
}

export interface DayUsage {
  readonly calls: number;
  readonly keyCalls: Record<string, number>;
}

export async function readDayUsage(db: D1Database, day: string): Promise<DayUsage> {
  let row: { calls: number; keys: string } | null;
  try {
    row = await db.prepare("SELECT calls, keys FROM usage_day WHERE day = ?1").bind(day).first<{
      calls: number;
      keys: string;
    }>();
  } catch (error) {
    throw new MeteringError(
      `usage store read failed. ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
  if (row === null) return { calls: 0, keyCalls: {} };
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.keys);
  } catch {
    throw new MeteringError("usage counter JSON is unreadable; refusing to report it as zero");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new MeteringError("usage counter JSON is not an object; refusing to report it as zero");
  }
  const keyCalls: Record<string, number> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new MeteringError(`usage counter for ${key} is not a number; refusing to report it`);
    }
    keyCalls[key] = value;
  }
  return { calls: row.calls, keyCalls };
}
