// PURPOSE: Shared Supabase memory table `brain_memory` (ref cgahfflzotplqsanetbb).
/**
 * Shared Supabase memory table `brain_memory` (ref cgahfflzotplqsanetbb).
 *
 * Only this table may be written. Money tables are refused in code, not by
 * convention. Every row is de-duplicated by dedupe_key.
 */
import { redactText, redactValue } from './redact.js';
import type { MemoryRow, Storage } from './types.js';

export const SUPABASE_REF = 'cgahfflzotplqsanetbb';
export const DEFAULT_SUPABASE_URL = `https://${SUPABASE_REF}.supabase.co`;
export const MEMORY_TABLE = 'brain_memory';

/** Tables the brain may write. Money tables are deliberately absent. */
export const WRITABLE_TABLES: ReadonlySet<string> = new Set([MEMORY_TABLE]);

/** Money tables the brain may read but must never write. */
export const MONEY_TABLES: ReadonlySet<string> = new Set([
  'chain_trade_intents',
  'fee_ledger',
  'council_proposals',
  'queue_rows',
]);

export class BrainRefusal extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'BrainRefusal';
  }
}

export function assertWritableTable(table: string): void {
  if (MONEY_TABLES.has(table)) {
    throw new BrainRefusal(403, 'MONEY_TABLE_WRITE_REFUSED', `REFUSED: ${table} is a money table and must never be written by the brain.`);
  }
  if (!WRITABLE_TABLES.has(table)) {
    throw new BrainRefusal(403, 'TABLE_WRITE_REFUSED', `REFUSED: ${table} is not in the brain write allowlist (${[...WRITABLE_TABLES].join(', ')}).`);
  }
}

export interface SupabaseKeyEnv {
  SUPABASE_SECRET_KEY?: string;
  SERVICE_ROLE_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_SERVICE_KEY?: string;
  SUPABASE_KEY?: string;
}

export function supabaseKey(env: SupabaseKeyEnv): string | undefined {
  return (
    env.SUPABASE_SECRET_KEY?.trim() ||
    env.SERVICE_ROLE_KEY?.trim() ||
    env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    env.SUPABASE_SERVICE_KEY?.trim() ||
    env.SUPABASE_KEY?.trim() ||
    undefined
  );
}

/** Canonical JSON so two equivalent payloads produce the same dedupe key. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function dedupeKey(kind: MemoryRow['kind'], payload: unknown): Promise<string> {
  return `${kind}:${await sha256Hex(canonicalJson(payload))}`;
}

export interface MemoryWriteResult {
  ok: boolean;
  status: 'ok' | 'duplicate' | 'FAILED';
  dedupeKey: string;
  error?: string;
}

/**
 * Local de-duplicated memory backed by the Durable Object storage. Always
 * available; the Supabase mirror is what makes it shared across pieces.
 */
export class LocalMemory {
  constructor(private readonly storage: Storage, private readonly maxRows = 1000) {}

  private key(kind: string): string {
    return `memory:${kind}`;
  }

  async list(): Promise<MemoryRow[]> {
    const kinds: MemoryRow['kind'][] = ['decision', 'prediction', 'outcome', 'lesson'];
    const out: MemoryRow[] = [];
    for (const kind of kinds) {
      const rows = (await this.storage.get<MemoryRow[]>(this.key(kind))) ?? [];
      out.push(...rows);
    }
    return out;
  }

  async write(kind: MemoryRow['kind'], payload: unknown): Promise<MemoryWriteResult> {
    const key = await dedupeKey(kind, payload);
    const rows = (await this.storage.get<MemoryRow[]>(this.key(kind))) ?? [];
    if (rows.some((r) => r.dedupe_key === key)) {
      return { ok: true, status: 'duplicate', dedupeKey: key };
    }
    rows.push({ dedupe_key: key, kind, payload });
    if (rows.length > this.maxRows) rows.splice(0, rows.length - this.maxRows);
    await this.storage.put(this.key(kind), rows);
    return { ok: true, status: 'ok', dedupeKey: key };
  }
}

export interface SupabaseMemoryOptions {
  url?: string;
  key?: string;
  fetchImpl?: typeof fetch;
}

export interface MemoryClient {
  url: string;
  key: string | undefined;
  write(row: { kind: MemoryRow['kind']; payload: unknown; dedupeKey?: string }): Promise<MemoryWriteResult>;
  readTable(table: string, limit?: number): Promise<{ ok: true; rows: unknown[] } | { ok: false; status: 'FAILED'; error: string }>;
}

export function createSupabaseMemory(env: SupabaseKeyEnv & { SUPABASE_URL?: string }, opts: SupabaseMemoryOptions = {}): MemoryClient {
  const url = (opts.url ?? env.SUPABASE_URL ?? DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const key = opts.key ?? supabaseKey(env);
  const fetchImpl = opts.fetchImpl ?? fetch;

  const headers = (): Record<string, string> => ({
    apikey: key ?? '',
    Authorization: `Bearer ${key ?? ''}`,
    'Content-Type': 'application/json',
  });
  const redactEnv = {
    ...env,
    ...(key
      ? {
          SUPABASE_SECRET_KEY: key,
          SUPABASE_SERVICE_ROLE_KEY: key,
          SUPABASE_SERVICE_KEY: key,
          SUPABASE_KEY: key,
        }
      : {}),
  };

  return {
    url,
    key,
    async write(row) {
      const safePayload = redactValue(row.payload, redactEnv);
      const k = row.dedupeKey ?? (await dedupeKey(row.kind, safePayload));
      if (!key) {
        return {
          ok: false,
          status: 'FAILED',
          dedupeKey: k,
          error: 'REFUSED: SUPABASE_SERVICE_ROLE_KEY is not configured. Accepted names: SUPABASE_SECRET_KEY, SERVICE_ROLE_KEY, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_SERVICE_KEY, SUPABASE_KEY. Shared memory write did not happen.',
        };
      }
      try {
        assertWritableTable(MEMORY_TABLE);
        const res = await fetchImpl(`${url}/rest/v1/${MEMORY_TABLE}?on_conflict=dedupe_key`, {
          method: 'POST',
          headers: { ...headers(), Prefer: 'resolution=ignore-duplicates,return=minimal' },
          body: JSON.stringify({ dedupe_key: k, kind: row.kind, payload: safePayload }),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          const error = redactText(`FAILED: Supabase brain_memory write returned HTTP ${res.status} ${text.slice(0, 300)}`, redactEnv).trim();
          return { ok: false, status: 'FAILED', dedupeKey: k, error };
        }
        return { ok: true, status: 'ok', dedupeKey: k };
      } catch (err) {
        return { ok: false, status: 'FAILED', dedupeKey: k, error: redactText(`FAILED: ${err instanceof Error ? err.message : String(err)}`, redactEnv) };
      }
    },
    async readTable(table, limit = 50) {
      if (!key) {
        return { ok: false, status: 'FAILED', error: 'REFUSED: SUPABASE_SERVICE_ROLE_KEY is not configured. Accepted names: SUPABASE_SECRET_KEY, SERVICE_ROLE_KEY, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_SERVICE_KEY, SUPABASE_KEY. Read did not happen.' };
      }
      if (!WRITABLE_TABLES.has(table) && !MONEY_TABLES.has(table)) {
        return { ok: false, status: 'FAILED', error: `REFUSED: ${table} is not a known read table.` };
      }
      try {
        const res = await fetchImpl(`${url}/rest/v1/${table}?select=*&limit=${limit}`, { headers: headers() });
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          return { ok: false, status: 'FAILED', error: redactText(`FAILED: Supabase ${table} read returned HTTP ${res.status} ${text.slice(0, 300)}`, redactEnv).trim() };
        }
        const rows = (await res.json()) as unknown[];
        return { ok: true, rows };
      } catch (err) {
        return { ok: false, status: 'FAILED', error: redactText(`FAILED: ${err instanceof Error ? err.message : String(err)}`, redactEnv) };
      }
    },
  };
}
