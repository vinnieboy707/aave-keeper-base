import { ApiError } from "./http";

export type StoredPlan = "free" | "paid";
export type Plan = StoredPlan | "marketplace";

export interface KeyRecord {
  readonly id: string;
  readonly plan: StoredPlan;
  readonly dailyLimit: number;
  readonly active: boolean;
  readonly note: string;
}

export interface IssuedKey {
  readonly id: string;
  readonly key: string;
  readonly plan: StoredPlan;
  readonly dailyLimit: number;
  readonly note: string;
  readonly createdAt: string;
}

const encoder = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return toHex(new Uint8Array(digest));
}

/** Constant-time compare of two strings through fixed-size SHA-256 digests. */
export async function secretsEqual(provided: string, expected: string): Promise<boolean> {
  // Hash both values to a fixed 32 bytes first, so length never leaks and the
  // byte loop below always runs the same number of steps.
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  const left = new Uint8Array(a);
  const right = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  return diff === 0;
}

export function keyIdFromHash(hashHex: string): string {
  return `key_${hashHex.slice(0, 12)}`;
}

/** A key is 32 random bytes, prefixed so it is easy to spot in logs and leak checks. */
export function generateApiKey(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return `ahk_${toBase64Url(bytes)}`;
}

export function isPlausibleKey(value: string): boolean {
  return /^ahk_[A-Za-z0-9_-]{40,64}$/.test(value);
}

export async function issueKey(
  db: D1Database,
  plan: StoredPlan,
  dailyLimit: number,
  note: string,
  now: Date,
): Promise<IssuedKey> {
  if (!Number.isSafeInteger(dailyLimit) || dailyLimit < 1) {
    throw new ApiError(500, "CONFIG_INVALID", "Daily limit for a new key must be a positive whole number.");
  }
  const rawKey = generateApiKey();
  const hash = await sha256Hex(rawKey);
  const id = keyIdFromHash(hash);
  const createdAt = now.toISOString();
  try {
    await db
      .prepare(
        "INSERT INTO api_keys (id, key_hash, plan, daily_limit, active, note, created_at) VALUES (?1, ?2, ?3, ?4, 1, ?5, ?6)",
      )
      .bind(id, hash, plan, dailyLimit, note.slice(0, 200), createdAt)
      .run();
  } catch (error) {
    throw new ApiError(
      503,
      "KEY_STORE_UNAVAILABLE",
      `Could not save the new key. Refusing to issue an unmetered key. ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
  return { id, key: rawKey, plan, dailyLimit, note, createdAt };
}

export async function lookupKey(db: D1Database, rawKey: string): Promise<KeyRecord | null> {
  const hash = await sha256Hex(rawKey);
  let row: { id: string; plan: string; daily_limit: number; active: number; note: string } | null;
  try {
    row = await db
      .prepare("SELECT id, plan, daily_limit, active, note FROM api_keys WHERE key_hash = ?1")
      .bind(hash)
      .first<{ id: string; plan: string; daily_limit: number; active: number; note: string }>();
  } catch (error) {
    throw new ApiError(
      503,
      "KEY_STORE_UNAVAILABLE",
      `Could not read the key record. Refusing the request. ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
  if (row === null) return null;
  if (row.plan !== "free" && row.plan !== "paid") return null;
  return {
    id: row.id,
    plan: row.plan,
    dailyLimit: row.daily_limit,
    active: row.active === 1,
    note: row.note,
  };
}

export async function revokeKey(db: D1Database, id: string, now: Date): Promise<boolean> {
  let changed = 0;
  try {
    const result = await db
      .prepare("UPDATE api_keys SET active = 0, revoked_at = ?2 WHERE id = ?1 AND active = 1")
      .bind(id, now.toISOString())
      .run();
    changed = result.meta.changes;
  } catch (error) {
    throw new ApiError(
      503,
      "KEY_STORE_UNAVAILABLE",
      `Could not revoke the key. ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
  return changed === 1;
}
