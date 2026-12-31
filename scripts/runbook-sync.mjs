#!/usr/bin/env node
// PURPOSE: Operator script that runs runbook sync for aave-keeper-base.
/**
 * Mirrors docs/runbook/*.md into public.shared_runbook. Needs SUPABASE_URL and
 * one key from SUPABASE_SERVICE_KEY, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_SECRET_KEY
 * or SUPABASE_KEY. A missing secret or a failed write is FAILED loudly, never
 * reported as synced.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const URL_NAMES = ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'];
const KEY_NAMES = ['SUPABASE_SERVICE_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY', 'SUPABASE_KEY'];

export function syncConfig(env = process.env) {
  const url = URL_NAMES.map((name) => env[name]?.trim()).find((value) => value);
  const keyName = KEY_NAMES.find((name) => env[name]?.trim());
  if (!url) return { ok: false, reason: 'FAILED no-url: set SUPABASE_URL' };
  if (!keyName) return { ok: false, reason: `FAILED no-key: set ${KEY_NAMES.join(', ')}` };
  return { ok: true, url: new URL(url).origin, key: env[keyName].trim() };
}

export function runbookRows(dir = 'docs/runbook', readAtPt = '2026-12-21 PT') {
  const lock = JSON.parse(readFileSync(`${dir}/lock.json`, 'utf8'));
  return lock.sections.map((section) => {
    const content = readFileSync(`${dir}/${section.file}`, 'utf8');
    return {
      project: 'aave-keeper-base',
      version: lock.version,
      section: section.id,
      content,
      hash: createHash('sha256').update(content).digest('hex'),
      source: `docs/runbook/${section.file}`,
      read_at_pt: readAtPt,
    };
  });
}

export async function syncRunbook(options = {}) {
  const env = options.env ?? process.env;
  const cfg = syncConfig(env);
  if (!cfg.ok) return cfg;
  const rows = runbookRows(options.dir, options.readAtPt);
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(`${cfg.url}/rest/v1/shared_runbook?on_conflict=project,version,section`, {
      method: 'POST',
      headers: {
        apikey: cfg.key, authorization: `Bearer ${cfg.key}`,
        'content-type': 'application/json', accept: 'application/json',
        prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify(rows),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status < 200 || response.status >= 300) {
      return { ok: false, reason: `FAILED shared_runbook write http ${response.status}: ${(await response.text()).split(cfg.key).join('[redacted]').slice(0, 160)}` };
    }
    return { ok: true, rows: rows.length };
  } catch (error) {
    return { ok: false, reason: `FAILED shared_runbook unreachable: ${(error instanceof Error ? error.message : String(error)).split(cfg.key).join('[redacted]').slice(0, 160)}` };
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = await syncRunbook();
  if (!result.ok) {
    console.error(result.reason);
    process.exit(1);
  }
  console.log(`shared_runbook sync OK: ${result.rows} sections`);
}
