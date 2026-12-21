/**
 * Supabase over its HTTP endpoints, without the SDK.
 *
 * The records mirror already writes through `pg` (`scripts/db-sync.ts`). This is
 * the same mirror over PostgREST, which is the only path that works where a raw
 * Postgres connection does not: a scheduled job, a Worker, a box that can reach
 * 443 and nothing else. It speaks the endpoints directly so the keeper gains no
 * dependency and no client library has an opinion about retries.
 *
 * Three things are load-bearing:
 *
 * 1. **The `keeper` schema is not public.** Every request carries
 *    `Content-Profile: keeper` (writes) or `Accept-Profile: keeper` (reads).
 *    Without it PostgREST resolves to `public` and writes the row into somebody
 *    else's table, or 404s on a table that plainly exists.
 * 2. **The mirror is append-only.** Inserts ask for
 *    `resolution=ignore-duplicates`, the endpoint's equivalent of
 *    `on conflict do nothing`, so re-running a sync cannot rewrite history.
 * 3. **The key is never in an error.** Responses are summarised by status and
 *    message; the Authorization header is never echoed, logged or thrown.
 */
import type { AttemptFeeLedgerRow, PublicFeeLedgerRow } from './roll.js';

export interface SupabaseConfig {
  /** `https://<ref>.supabase.co`, no trailing slash. */
  url: string;
  /** The service-role key. Never printed, never persisted by this module. */
  key: string;
  /** The PostgREST schema the keeper's tables live in. */
  profile: string;
}

export type FetchLike = (
  input: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{ status: number; text: () => Promise<string> }>;

const SECRET_NAMES = ['SUPABASE_SECRET_KEY', 'SERVICE_ROLE_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SERVICE_KEY', 'SUPABASE_KEY'] as const;

/**
 * Reads the configuration. The missing variable is named; its value never is.
 * `SUPABASE_URL` must be https: sending a service key over plain http would
 * publish it to every hop.
 */
export function supabaseConfig(env: NodeJS.ProcessEnv = process.env): SupabaseConfig {
  const rawUrl = env.SUPABASE_URL?.trim();
  if (rawUrl === undefined || rawUrl === '') {
    throw new Error(
      'SUPABASE_URL is not set; use https://<project-ref>.supabase.co (Settings -> Project settings -> Secrets)',
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`SUPABASE_URL is not a URL (got ${rawUrl.length} characters)`);
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('SUPABASE_URL must be https: a service key must never travel over http');
  }

  let key = '';
  for (const name of SECRET_NAMES) {
    const value = env[name]?.trim();
    if (value !== undefined && value !== '') {
      key = value;
      break;
    }
  }
  if (key === '') {
    throw new Error(
      `no Supabase key: set ${SECRET_NAMES.join(' or ')} to the service-role key (Settings -> Project settings -> Secrets)`,
    );
  }

  return { url: parsed.origin, key, profile: env.SUPABASE_KEEPER_SCHEMA?.trim() || 'keeper' };
}

export interface PostOptions {
  fetchImpl?: FetchLike;
  /** Rows per request. PostgREST accepts large bodies; 500 keeps each one small. */
  batch?: number;
  /** Attempts per batch, including the first. */
  attempts?: number;
  /** Base of the exponential backoff between attempts, in ms. */
  retryMs?: number;
  /**
   * `ignore` leaves an existing row alone (append-only mirror tables); `merge`
   * updates it (a single-row cursor, where the newest value is the truth).
   */
  resolution?: 'ignore' | 'merge';
}

export interface PostResult {
  ok: boolean;
  /** Rows the endpoint accepted. A batch that failed contributes nothing. */
  inserted: number;
  status: number;
  error?: string;
}

const defaultFetch: FetchLike = (input, init) => fetch(input, init);
const READ_TIMEOUT_MS = 10_000;
const POST_TIMEOUT_MS = 10_000;

function headers(
  cfg: SupabaseConfig,
  profile: 'write' | 'read',
  resolution: 'ignore' | 'merge' = 'ignore',
): Record<string, string> {
  const base: Record<string, string> = {
    apikey: cfg.key,
    authorization: `Bearer ${cfg.key}`,
    'content-type': 'application/json',
  };
  if (profile === 'write') {
    base['content-profile'] = cfg.profile;
    base.prefer = `resolution=${resolution === 'merge' ? 'merge-duplicates' : 'ignore-duplicates'},return=minimal`;
  } else {
    base['accept-profile'] = cfg.profile;
  }
  return base;
}

/**
 * A response body can quote the request. Truncated and scrubbed so a key echoed
 * by a proxy never reaches a log line.
 */
function summarise(status: number, body: string, key: string): string {
  const text = body.length > 300 ? `${body.slice(0, 300)}...` : body;
  return (key === '' ? text : text.split(key).join('[redacted]')).trim() || `http ${status}`;
}

/**
 * Inserts rows into one table in batches. Returns the count actually accepted:
 * a partial success is reported as a partial count and `ok: false`, because a
 * mirror that reports success while a batch failed is the failure mode this
 * whole module exists to avoid.
 */
export async function postRows(
  cfg: SupabaseConfig,
  table: string,
  rows: readonly object[],
  options: PostOptions = {},
): Promise<PostResult> {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(table)) throw new Error(`table name is not a plain identifier: ${table}`);
  if (rows.length === 0) return { ok: true, inserted: 0, status: 0 };

  const doFetch = options.fetchImpl ?? defaultFetch;
  const batch = Math.max(1, Math.floor(options.batch ?? 500));
  const attempts = Math.max(1, Math.floor(options.attempts ?? 3));
  const retryMs = Math.max(0, options.retryMs ?? 250);

  let inserted = 0;
  let status = 0;
  let error: string | undefined;

  for (let start = 0; start < rows.length; start += batch) {
    const chunk = rows.slice(start, start + batch);
    let accepted = false;

    for (let attempt = 1; attempt <= attempts && !accepted; attempt += 1) {
      let response: { status: number; text: () => Promise<string> };
      let body: string;
      try {
        response = await doFetch(`${cfg.url}/rest/v1/${table}`, {
          method: 'POST',
          headers: headers(cfg, 'write', options.resolution),
          body: JSON.stringify(chunk),
          signal: AbortSignal.timeout(POST_TIMEOUT_MS),
        });
        body = await response.text();
      } catch (err) {
        const reason = err instanceof Error ? (err.message.split('\n')[0] ?? err.name) : String(err);
        const failure = { status: 0, error: summarise(0, `supabase POST failed: ${reason}`, cfg.key) };
        status = failure.status;
        error = failure.error;
        if (attempt < attempts) await new Promise<void>((resolve) => setTimeout(resolve, retryMs * attempt));
        continue;
      }
      status = response.status;

      if (response.status >= 200 && response.status < 300) {
        inserted += chunk.length;
        accepted = true;
        continue;
      }

      error = summarise(response.status, body, cfg.key);
      // 4xx other than rate limiting will not improve on a retry.
      if (response.status < 500 && response.status !== 429) break;
      if (attempt < attempts) await new Promise<void>((resolve) => setTimeout(resolve, retryMs * attempt));
    }

    // A failed batch ends the run: later batches would apply out of order.
    if (!accepted) return { ok: false, inserted, status, error: error ?? `http ${status}` };
  }

  return { ok: true, inserted, status };
}

const FEE_LEDGER_TABLE = 'fee_ledger';

/** Either row shape the fee ledger accepts: trade fee rows or an attempt row. */
export type FeeLedgerWriteRow = PublicFeeLedgerRow | AttemptFeeLedgerRow;

/**
 * Writes fee-ledger rows to `public.fee_ledger` (project cgahfflzotplqsanetbb).
 *
 * A failed or short insert throws with the row count and HTTP status; there is
 * no catch here and no zero/empty return that a caller could mistake for success.
 */
export async function writePublicFeeLedger(
  cfg: SupabaseConfig,
  rows: readonly FeeLedgerWriteRow[],
  options: PostOptions = {},
): Promise<PostResult> {
  if (rows.length === 0) return { ok: true, inserted: 0, status: 0 };
  const result = await postRows({ ...cfg, profile: 'public' }, FEE_LEDGER_TABLE, rows, options);
  if (!result.ok) {
    throw new Error(
      `fee_ledger insert failed (${result.inserted}/${rows.length}, http ${result.status}): ${result.error ?? 'unknown'}`,
    );
  }
  if (result.inserted !== rows.length) {
    throw new Error(`fee_ledger insert failed: wrote ${result.inserted}/${rows.length} rows`);
  }
  return result;
}

/** Reads a PostgREST query, e.g. `ingest_cursor?select=last_seq,last_hash&id=eq.1`. */
export async function getRows<T>(
  cfg: SupabaseConfig,
  path: string,
  options: { fetchImpl?: FetchLike } = {},
): Promise<{ ok: true; rows: T[] } | { ok: false; status: number; error: string }> {
  const doFetch = options.fetchImpl ?? defaultFetch;
  const response = await doFetch(`${cfg.url}/rest/v1/${path}`, {
    method: 'GET',
    headers: { ...headers(cfg, 'read'), accept: 'application/json' },
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  });
  const body = await response.text();
  if (response.status < 200 || response.status >= 300) {
    return { ok: false, status: response.status, error: summarise(response.status, body, cfg.key) };
  }
  const parsed: unknown = JSON.parse(body);
  return Array.isArray(parsed) ? { ok: true, rows: parsed as T[] } : { ok: false, status: response.status, error: 'response was not a JSON array' };
}

/**
 * Uploads one object to Storage. The archive is the byte-exact audit file, so the
 * content type is fixed and the object is never overwritten: a second upload of
 * the same name is a conflict, not a silent replacement.
 */
export async function putObject(
  cfg: SupabaseConfig,
  bucket: string,
  objectName: string,
  body: string | Uint8Array,
  options: { fetchImpl?: FetchLike; upsert?: boolean } = {},
): Promise<{ ok: boolean; status: number; error?: string }> {
  if (!/^[a-z0-9][a-z0-9-]{1,62}$/.test(bucket)) throw new Error(`bucket name is not a plain identifier: ${bucket}`);
  const doFetch = options.fetchImpl ?? defaultFetch;
  let response: { status: number; text: () => Promise<string> };
  let text: string;
  try {
    response = await doFetch(`${cfg.url}/storage/v1/object/${bucket}/${objectName}`, {
      method: 'POST',
      headers: {
        apikey: cfg.key,
        authorization: `Bearer ${cfg.key}`,
        'content-type': 'application/octet-stream',
        'x-upsert': options.upsert === true ? 'true' : 'false',
      },
      body: typeof body === 'string' ? body : Buffer.from(body).toString('base64'),
      signal: AbortSignal.timeout(POST_TIMEOUT_MS),
    });
    text = await response.text();
  } catch (err) {
    const reason = err instanceof Error ? (err.message.split('\n')[0] ?? err.name) : String(err);
    return { ok: false, status: 0, error: summarise(0, `supabase storage POST failed: ${reason}`, cfg.key) };
  }
  if (response.status >= 200 && response.status < 300) return { ok: true, status: response.status };
  return { ok: false, status: response.status, error: summarise(response.status, text, cfg.key) };
}
