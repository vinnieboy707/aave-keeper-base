// PURPOSE: Read-only preflight for the Honeycomb Cloud Brain deploy.
/**
 * Read-only preflight for the Honeycomb Cloud Brain deploy.
 *
 * Two checks:
 * 1. The Supabase `brain_memory` table exists (one read-only GET, limit 1).
 * 2. Every required secret name and the watch source are set.
 *
 * It never prints a value. Missing names are listed by name only. A failed
 * table read is reported as FAILED, never as missing or as empty.
 */
import {
  checkDeployInputs,
  CLOUDFLARE_TOKEN_VAR,
  redactSecrets,
  SUPABASE_KEY_NAMES,
} from './deploy-check.js';
import { DEFAULT_SUPABASE_URL, MEMORY_TABLE } from './memory.js';
import { redactText } from './redact.js';

export type TableStatus = 'exists' | 'missing' | 'FAILED';

export interface TableCheckResult {
  status: TableStatus;
  /** One line with names only; never a secret value. */
  detail: string;
}

export interface PreflightResult {
  ok: boolean;
  exitCode: number;
  table: TableCheckResult;
  missingNames: string[];
  watchSourceMissing: boolean;
  lines: string[];
}

function nonEmpty(value: string | undefined): boolean {
  return typeof value === 'string' && value.trim() !== '';
}

/** Every required secret name that is unset, in a fixed order. Names only. */
export function missingSecretNames(env: Record<string, string | undefined>): string[] {
  const check = checkDeployInputs({ token: env[CLOUDFLARE_TOKEN_VAR] ?? '', env, remoteSecrets: [] });
  const names: string[] = [];
  if (check.missingToken) names.push(CLOUDFLARE_TOKEN_VAR);
  names.push(...check.missingSecrets);
  return names;
}

/** True when neither WATCH_SOURCE_URL nor WATCH_ACCOUNTS is set. */
export function missingWatchSource(env: Record<string, string | undefined>): boolean {
  return checkDeployInputs({ token: env[CLOUDFLARE_TOKEN_VAR] ?? '', env, remoteSecrets: [] }).missingWatchSource;
}

function errorCode(text: string): string {
  let body: { code?: unknown; error_code?: unknown } | null = null;
  try {
    body = JSON.parse(text) as { code?: unknown; error_code?: unknown };
  } catch {
    body = null;
  }
  if (body === null) return '';
  if (typeof body.code === 'string') return body.code;
  if (typeof body.error_code === 'string') return body.error_code;
  return '';
}

function scrub(text: string, env: Record<string, string | undefined>, key: string): string {
  return redactSecrets(redactText(text, env), [key]).trim().slice(0, 300);
}

export interface TableCheckOptions {
  env: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}

/** Read-only check that public.brain_memory exists. One GET, no write. */
export async function checkBrainMemoryTable(opts: TableCheckOptions): Promise<TableCheckResult> {
  const env = opts.env;
  const key = (SUPABASE_KEY_NAMES.map((name) => env[name]?.trim() ?? '').find((value) => value !== '') ?? '');
  if (!nonEmpty(key)) {
    return {
      status: 'FAILED',
      detail: 'FAILED: cannot check Supabase brain_memory because SUPABASE_SERVICE_ROLE_KEY is not set.',
    };
  }
  const base = (nonEmpty(env.SUPABASE_URL) ? String(env.SUPABASE_URL).trim() : DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const endpoint = `${base}/rest/v1/${MEMORY_TABLE}?select=id&limit=1`;
  const fetchImpl = opts.fetchImpl ?? fetch;
  try {
    const res = await fetchImpl(endpoint, {
      method: 'GET',
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    });
    let text = '';
    try {
      text = await res.text();
    } catch {
      text = '';
    }
    if (res.ok) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text === '' ? 'null' : text);
      } catch {
        parsed = undefined;
      }
      if (!Array.isArray(parsed)) {
        return {
          status: 'FAILED',
          detail: `FAILED: Supabase brain_memory check did not return a row list (HTTP ${res.status}).`,
        };
      }
      return {
        status: 'exists',
        detail: `OK: Supabase table public.${MEMORY_TABLE} exists (read-only GET, HTTP ${res.status}).`,
      };
    }
    const code = errorCode(text);
    const safe = scrub(text, env, key);
    if (res.status === 404 || code === 'PGRST205' || code === '42P01') {
      return {
        status: 'missing',
        detail: `MISSING: Supabase table public.${MEMORY_TABLE} does not exist (HTTP ${res.status}${code ? `, ${code}` : ''}). Run cloud-brain/schema/brain_memory.sql in the Supabase SQL editor for project cgahfflzotplqsanetbb.`,
      };
    }
    return {
      status: 'FAILED',
      detail: `FAILED: Supabase brain_memory check returned HTTP ${res.status}${code ? ` (${code})` : ''}${safe ? `: ${safe}` : ''}.`,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      status: 'FAILED',
      detail: `FAILED: Supabase brain_memory check could not be read: ${scrub(message, env, key)}`,
    };
  }
}

export interface PreflightOptions {
  fetchImpl?: typeof fetch;
}

/** Run both read-only checks. No write is made and no value is printed. */
export async function runPreflight(
  env: Record<string, string | undefined>,
  opts: PreflightOptions = {},
): Promise<PreflightResult> {
  const missingNames = missingSecretNames(env);
  const watchSourceMissing = missingWatchSource(env);
  const table = await checkBrainMemoryTable({ env, fetchImpl: opts.fetchImpl });

  const lines: string[] = [table.detail];
  for (const name of missingNames) {
    lines.push(`MISSING: ${name} is not set.`);
  }
  if (watchSourceMissing) {
    lines.push('MISSING: WATCH_SOURCE_URL or WATCH_ACCOUNTS is not set.');
  }

  const ok = table.status === 'exists' && missingNames.length === 0 && !watchSourceMissing;
  if (ok) {
    lines.push(
      'PREFLIGHT OK: public.brain_memory exists and every required secret name and the watch source are set. No value was printed. No write was made.',
    );
  } else {
    lines.push(
      'PREFLIGHT FAILED: fix every line above, then run npm run brain:preflight again. No write was made and no value was printed.',
    );
  }

  return {
    ok,
    exitCode: ok ? 0 : 1,
    table,
    missingNames,
    watchSourceMissing,
    lines,
  };
}
