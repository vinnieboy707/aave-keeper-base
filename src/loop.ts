/**
 * The loop: one shared event log, one shared instruction feed.
 *
 * Three projects write to the same two tables in the live database. This module
 * is block_recovery's client: it posts one row per thing that happened, and it
 * reads back the rows that say what to do next. It is reporting only — nothing
 * here can sign, send or touch the contract.
 *
 * Four rules make it safe next to a money loop:
 *
 * 1. **It never throws into the keeper.** Every failure is a named result, so a
 *    database outage costs an event, never a liquidation.
 * 2. **It never prints the key.** The key lives in the request headers, and a
 *    response body is scrubbed before it becomes an error string.
 * 3. **It writes five columns and nothing else.** `id` and `ts` belong to the
 *    table's defaults: a row that carries its own `ts` is a claim about the
 *    clock rather than a record of it.
 * 4. **Standard library only.** No SDK, no new dependency. The tables are in
 *    `public`, so PostgREST's default profile is the right one.
 */
import { readFileSync } from 'node:fs';

export type LoopSeverity = 'debug' | 'info' | 'warn' | 'error' | 'fatal';

/** The name this keeper writes under in the shared tables. */
export const LOOP_PROJECT = 'block_recovery';

/** One row of `public.project_instructions`, as the endpoint returned it. */
export interface LoopInstruction {
  readonly [column: string]: unknown;
}

/** A named failure. It is a value, never an exception. */
export interface LoopFailure {
  ok: false;
  reason: string;
}

export type EmitResult = { ok: true; status: number } | LoopFailure;
export type ReadResult = { ok: true; rows: LoopInstruction[] } | LoopFailure;

export type LoopFetch = (input: string, init: RequestInit) => Promise<Pick<Response, 'status' | 'text'>>;

export interface LoopOptions {
  env?: NodeJS.ProcessEnv;
  fetchImpl?: LoopFetch;
  /** A slow endpoint must not hold a stopping keeper open. */
  timeoutMs?: number;
}

const SEVERITIES: readonly LoopSeverity[] = ['debug', 'info', 'warn', 'error', 'fatal'];
/** First wins, in the order `docs/LOOP.md` documents. */
const URL_NAMES = ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'] as const;
const KEY_NAMES = ['SUPABASE_SECRET_KEY', 'SERVICE_ROLE_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SERVICE_KEY', 'SUPABASE_KEY'] as const;
/** A project and a kind are plain identifiers: they become a column value. */
const IDENTIFIER = /^[a-z][a-z0-9_]{0,62}$/;
const DEFAULT_TIMEOUT_MS = 5_000;
const MAX_SUBJECT = 500;

interface LoopTarget {
  url: string;
  key: string;
}

function firstSet(env: NodeJS.ProcessEnv, names: readonly string[]): string | undefined {
  for (const name of names) {
    const value = env[name]?.trim();
    if (value !== undefined && value !== '') return value;
  }
  return undefined;
}

/** The URL and key, in the documented order. A value is never echoed. */
function target(env: NodeJS.ProcessEnv): { ok: true; target: LoopTarget } | LoopFailure {
  const rawUrl = firstSet(env, URL_NAMES);
  if (rawUrl === undefined) {
    return { ok: false, reason: `no-url: set ${URL_NAMES[0]} or ${URL_NAMES[1]}` };
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    // strict: the malformed value is not echoed; a key can sit inside it
    return { ok: false, reason: 'bad-url: the Supabase URL is not a URL' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, reason: 'bad-url: the Supabase URL must be https' };
  }
  const key = firstSet(env, KEY_NAMES);
  if (key === undefined) {
    return { ok: false, reason: `no-key: set ${KEY_NAMES.join(', ')}` };
  }
  return { ok: true, target: { url: parsed.origin, key } };
}

/** A body can quote the request; the key is removed before it becomes a reason. */
function summarise(status: number, body: string, key: string): string {
  const text = (body.length > 200 ? `${body.slice(0, 200)}...` : body)
    .split(key)
    .join('[redacted]')
    .trim();
  return `http-${status}: ${text === '' ? 'no message' : text}`;
}

function describe(err: unknown, key: string): string {
  const text = err instanceof Error ? err.message.split('\n')[0] ?? err.name : String(err);
  return text.split(key).join('[redacted]');
}

const defaultFetch: LoopFetch = (input, init) => fetch(input, init);

/**
 * Writes one event to `public.project_events`.
 *
 * Never throws: a missing URL, a missing key, an unreachable host or a rejected
 * row all come back as `{ ok: false, reason }`. The reason names the variable or
 * the HTTP status and never carries the key.
 */
export async function emit(
  project: string,
  kind: string,
  severity: LoopSeverity,
  subject: string,
  detail: Record<string, unknown>,
  options: LoopOptions = {},
): Promise<EmitResult> {
  if (!IDENTIFIER.test(project)) {
    return { ok: false, reason: `bad-project: ${JSON.stringify(project)} is not a plain identifier` };
  }
  if (!IDENTIFIER.test(kind)) {
    return { ok: false, reason: `bad-kind: ${JSON.stringify(kind)} is not a plain identifier` };
  }
  if (!SEVERITIES.includes(severity)) {
    return { ok: false, reason: `bad-severity: ${String(severity)} is not one of ${SEVERITIES.join(', ')}` };
  }
  const cleanSubject = subject.trim();
  if (cleanSubject === '') return { ok: false, reason: 'bad-subject: the subject is empty' };

  const resolved = target(options.env ?? process.env);
  if (!resolved.ok) return resolved;

  // Exactly the six columns. `id` and `ts` are the table's.
  const row = { project, kind, severity, subject: cleanSubject.slice(0, MAX_SUBJECT), detail };
  let body: string;
  try {
    body = JSON.stringify(row);
  } catch (err) {
    // strict: a detail with a bigint or a cycle is refused, not thrown at the caller
    return { ok: false, reason: `bad-detail: ${describe(err, resolved.target.key)}` };
  }

  try {
    const response = await (options.fetchImpl ?? defaultFetch)(`${resolved.target.url}/rest/v1/project_events`, {
      method: 'POST',
      headers: {
        apikey: resolved.target.key,
        authorization: `Bearer ${resolved.target.key}`,
        'content-type': 'application/json',
        prefer: 'return=minimal',
      },
      body,
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
    if (response.status < 200 || response.status >= 300) {
      return { ok: false, reason: summarise(response.status, await response.text(), resolved.target.key) };
    }
    return { ok: true, status: response.status };
  } catch (err) {
    // strict: the failure is returned to the caller; the keeper must keep running
    return { ok: false, reason: `unreachable: ${describe(err, resolved.target.key)}` };
  }
}

/**
 * Whether an instruction row is still open.
 *
 * The spine's schema is not repeated here. A `status` or `state` column decides
 * it when one exists, a boolean `open`/`closed` decides it when one exists, and a
 * row with neither is treated as open — an instruction nobody closed is open.
 */
export function isOpenInstruction(row: LoopInstruction): boolean {
  const status = row.status ?? row.state;
  if (typeof status === 'string') {
    const value = status.trim().toLowerCase();
    return value === 'open' || value === 'pending' || value === 'active';
  }
  if (typeof row.open === 'boolean') return row.open;
  if (typeof row.closed === 'boolean') return !row.closed;
  return true;
}

/**
 * Reads `public.project_instructions` for one project and returns the open rows.
 *
 * Never throws. It does not act on a row: the caller decides, and this turn only
 * proves the read.
 */
export async function readInstructions(project: string, options: LoopOptions = {}): Promise<ReadResult> {
  if (!IDENTIFIER.test(project)) {
    return { ok: false, reason: `bad-project: ${JSON.stringify(project)} is not a plain identifier` };
  }
  const resolved = target(options.env ?? process.env);
  if (!resolved.ok) return resolved;

  const query = `select=*&project=eq.${encodeURIComponent(project)}`;
  let body: string;
  try {
    const response = await (options.fetchImpl ?? defaultFetch)(
      `${resolved.target.url}/rest/v1/project_instructions?${query}`,
      {
        method: 'GET',
        headers: {
          apikey: resolved.target.key,
          authorization: `Bearer ${resolved.target.key}`,
          accept: 'application/json',
        },
        signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      },
    );
    body = await response.text();
    if (response.status < 200 || response.status >= 300) {
      return { ok: false, reason: summarise(response.status, body, resolved.target.key) };
    }
  } catch (err) {
    // strict: the failure is returned to the caller; a read must not stop the keeper
    return { ok: false, reason: `unreachable: ${describe(err, resolved.target.key)}` };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    // strict: the body is not JSON; the reason says so rather than guessing
    return { ok: false, reason: 'bad-json: the instruction endpoint did not return JSON' };
  }
  if (!Array.isArray(parsed)) {
    return { ok: false, reason: 'bad-json: the instruction endpoint did not return a list' };
  }
  const rows: LoopInstruction[] = [];
  for (const row of parsed) {
    if (typeof row === 'object' && row !== null) rows.push(row as LoopInstruction);
  }
  return { ok: true, rows: rows.filter(isOpenInstruction) };
}

/** The package version, or `unknown`. Read-only and never throws. */
export function keeperVersion(): string {
  try {
    const raw: unknown = JSON.parse(readFileSync('package.json', 'utf8'));
    if (typeof raw === 'object' && raw !== null) {
      const version = (raw as { version?: unknown }).version;
      if (typeof version === 'string' && version !== '') return version;
    }
  } catch {
    // strict: the version is decoration on a heartbeat; the event still goes out
    return 'unknown';
  }
  return 'unknown';
}
