#!/usr/bin/env node
/**
 * Mirrors the locked runbook into public.shared_runbook. Needs SUPABASE_URL and
 * one key from SUPABASE_SERVICE_KEY, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_SECRET_KEY
 * or SUPABASE_KEY. A missing secret or a failed write is FAILED loudly, never
 * reported as synced.
 *
 *   node scripts/runbook-sync.mjs                 old v1.0 docs/runbook sections
 *   node scripts/runbook-sync.mjs --living        living runbook under version living-v1
 *   node scripts/runbook-sync.mjs --check-living  compare Supabase copy with local living docs; fail on drift
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const URL_NAMES = ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'];
const KEY_NAMES = ['SUPABASE_SERVICE_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY', 'SUPABASE_KEY'];
const PROJECT = 'aave-keeper-base';
const LIVING_VERSION = 'living-v1';

export function syncConfig(env = process.env) {
  const url = URL_NAMES.map((name) => env[name]?.trim()).find((value) => value);
  const keyName = KEY_NAMES.find((name) => env[name]?.trim());
  if (!url) return { ok: false, reason: 'FAILED no-url: set SUPABASE_URL' };
  if (!keyName) return { ok: false, reason: `FAILED no-key: set ${KEY_NAMES.join(', ')}` };
  return { ok: true, url: new URL(url).origin, key: env[keyName].trim() };
}

function redact(value, key) {
  return String(value ?? '').split(key).join('[redacted]').slice(0, 200);
}

function headers(key) {
  return {
    apikey: key,
    authorization: `Bearer ${key}`,
    'content-type': 'application/json',
    accept: 'application/json',
  };
}

export function runbookRows(dir = 'docs/runbook', readAtPt = '2026-12-21 PT') {
  const lock = JSON.parse(readFileSync(`${dir}/lock.json`, 'utf8'));
  return lock.sections.map((section) => {
    const content = readFileSync(`${dir}/${section.file}`, 'utf8');
    return {
      project: PROJECT,
      version: lock.version,
      section: section.id,
      content,
      hash: createHash('sha256').update(content).digest('hex'),
      source: `docs/runbook/${section.file}`,
      read_at_pt: readAtPt,
    };
  });
}

export function livingRunbookRows(dir = 'docs/living') {
  const lock = JSON.parse(readFileSync(`${dir}/runbook.lock.json`, 'utf8'));
  if (!Array.isArray(lock.sections) || lock.sections.length === 0) {
    throw new Error('FAILED living runbook lock has no sections');
  }
  if (typeof lock.datePt !== 'string' || lock.datePt.trim() === '') {
    throw new Error('FAILED living runbook lock has no California date');
  }
  const version = lock.mirror?.version ?? LIVING_VERSION;
  return lock.sections.map((section) => {
    const content = readFileSync(`${dir}/${section}.md`, 'utf8');
    return {
      project: PROJECT,
      version,
      section,
      content,
      hash: createHash('sha256').update(content).digest('hex'),
      source: `docs/living/${section}.md`,
      read_at_pt: lock.datePt,
    };
  });
}

async function upsertRows(rows, options = {}) {
  const env = options.env ?? process.env;
  const cfg = syncConfig(env);
  if (!cfg.ok) return cfg;
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(`${cfg.url}/rest/v1/shared_runbook?on_conflict=project,version,section`, {
      method: 'POST',
      headers: { ...headers(cfg.key), prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(rows),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status < 200 || response.status >= 300) {
      return { ok: false, reason: `FAILED shared_runbook write http ${response.status}: ${redact(await response.text(), cfg.key)}` };
    }
    return { ok: true, rows: rows.length };
  } catch (error) {
    return { ok: false, reason: `FAILED shared_runbook unreachable: ${redact(error instanceof Error ? error.message : String(error), cfg.key)}` };
  }
}

export async function syncRunbook(options = {}) {
  const rows = runbookRows(options.dir, options.readAtPt);
  return upsertRows(rows, options);
}

export async function syncLivingRunbook(options = {}) {
  let rows;
  try {
    rows = livingRunbookRows(options.dir ?? 'docs/living');
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
  return upsertRows(rows, options);
}

export async function checkLivingDrift(options = {}) {
  const env = options.env ?? process.env;
  const cfg = syncConfig(env);
  if (!cfg.ok) return cfg;
  let local;
  try {
    local = livingRunbookRows(options.dir ?? 'docs/living');
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
  const version = local[0]?.version ?? LIVING_VERSION;
  const fetchImpl = options.fetchImpl ?? fetch;
  const query = `project=eq.${PROJECT}&version=eq.${encodeURIComponent(version)}&select=section,hash,source`;
  try {
    const response = await fetchImpl(`${cfg.url}/rest/v1/shared_runbook?${query}`, {
      method: 'GET',
      headers: headers(cfg.key),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status < 200 || response.status >= 300) {
      return { ok: false, reason: `FAILED drift check http ${response.status}: ${redact(await response.text(), cfg.key)}` };
    }
    const remote = await response.json();
    if (!Array.isArray(remote)) return { ok: false, reason: 'FAILED drift check: shared_runbook response is not a list' };
    const remoteBySection = new Map(remote.map((row) => [row.section, row]));
    const localSections = new Set(local.map((row) => row.section));
    const problems = [];
    for (const row of local) {
      const mirrored = remoteBySection.get(row.section);
      if (mirrored === undefined) problems.push(`${row.section}: missing in Supabase`);
      else if (mirrored.hash !== row.hash) problems.push(`${row.section}: hash differs (local ${row.hash.slice(0, 12)} remote ${String(mirrored.hash ?? '').slice(0, 12)})`);
      else if (mirrored.source !== row.source) problems.push(`${row.section}: source differs`);
    }
    for (const section of remoteBySection.keys()) {
      if (!localSections.has(section)) problems.push(`${String(section)}: extra section in Supabase not in local runbook`);
    }
    if (problems.length > 0) {
      return { ok: false, reason: `FAILED DRIFT: shared_runbook differs from docs/living — ${problems.join('; ')}` };
    }
    return { ok: true, sections: local.length, version };
  } catch (error) {
    return { ok: false, reason: `FAILED drift check unreachable: ${redact(error instanceof Error ? error.message : String(error), cfg.key)}` };
  }
}

async function main(argv) {
  const dirIndex = argv.indexOf('--dir');
  const dir = dirIndex === -1 ? undefined : argv[dirIndex + 1];
  if (argv.includes('--check-living')) {
    const result = await checkLivingDrift(dir === undefined ? {} : { dir });
    if (!result.ok) {
      console.error(result.reason);
      process.exit(1);
    }
    console.log(`shared_runbook drift check OK: ${result.sections} sections at version ${result.version}`);
    return;
  }
  if (argv.includes('--living')) {
    const result = await syncLivingRunbook(dir === undefined ? {} : { dir });
    if (!result.ok) {
      console.error(result.reason);
      process.exit(1);
    }
    console.log(`shared_runbook living sync OK: ${result.rows} sections`);
    return;
  }
  const result = await syncRunbook();
  if (!result.ok) {
    console.error(result.reason);
    process.exit(1);
  }
  console.log(`shared_runbook sync OK: ${result.rows} sections`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main(process.argv.slice(2));
}
