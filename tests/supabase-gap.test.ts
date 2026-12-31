// PURPOSE: Test file that checks supabase gap.test for aave-keeper-base.
/**
 * Supabase gap survey guard (2026-12-20).
 *
 * The survey was a read-only Part 1 stopped by the missing Supabase service
 * key. These tests guard the three things that would make it lie:
 *
 * 1. It must say plainly that the key is missing and name the exact checks.
 * 2. Every expected table row must say NOT QUERIED, never zero or missing,
 *    because a failed read is not evidence that a table does not exist.
 * 3. Every repo table and edge function must be listed, including the tables
 *    that have no writer in either repo's code.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DOC = 'docs/supabase-gap-2026-12-20.md';
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');
const readDoc = (): string => readFileSync(new URL('../docs/supabase-gap-2026-12-20.md', import.meta.url), 'utf8');

const AAVE_SQL_SOURCES = [
  'db/schema.sql',
  'db/public-fee-ledger.sql',
  'db/terminal_pickup_v1.sql',
  'cloud-brain/schema/brain_memory.sql',
] as const;

function expectedAaveTables(): string[] {
  const names = new Set<string>();
  for (const source of AAVE_SQL_SOURCES) {
    const sql = read(source);
    for (const match of sql.matchAll(/^\s*create table(?: if not exists)?\s+([a-z_]+\.[a-z_]+)\b/gim)) {
      const name = match[1];
      if (name !== undefined) names.add(name);
    }
  }
  return [...names].sort();
}

const READ_ONLY_AAVE_TABLES = [
  'public.chain_trade_intents',
  'public.council_proposals',
  'public.queue_rows',
] as const;

const CHRONOS_TABLES = [
  'public.agent_events',
  'public.approvals',
  'public.balances_verified',
  'public.devices',
  'public.executions',
  'public.heartbeats',
  'public.mode_events',
  'public.opportunities',
  'public.payouts',
  'public.releases',
  'public.reports',
  'public.revenue_entries',
  'public.shadow_runs',
  'public.route_stats',
  'public.watchdog_state',
  'public.email_log',
  'public.chain_trades',
  'public.pool_moves',
  'public.genie_threads',
  'public.genie_messages',
  'public.ai_findings',
  'public.owner_email_allowlist',
  'public.owner_login_attempts',
  'public.owner_device_sessions',
  'public.loop_projects',
  'public.project_events',
  'public.project_instructions',
  'public.delivery_keys',
  'public.income_ledger',
] as const;

const CHRONOS_FUNCTIONS = [
  'alerts',
  'decisions',
  'ingest',
  'insights',
  'release',
  'vault',
  'relay-agent',
] as const;

const NO_WRITER_TABLES = [
  'public.owner_email_allowlist',
  'public.revenue_entries',
  'public.ai_findings',
  'public.project_instructions',
  'public.chain_trade_intents',
  'public.council_proposals',
  'public.queue_rows',
] as const;

function tableRow(doc: string, table: string): string {
  const line = doc
    .split('\n')
    .find((candidate) => candidate.trimStart().startsWith('|') && candidate.includes(`\`${table}\``));
  assert.ok(line !== undefined, `${DOC} has no row for ${table}`);
  return line;
}

test('the survey stops after Part 1 and names the missing Supabase key and exact checks', () => {
  const doc = readDoc();
  assert.match(doc, /^# Supabase gap survey/m);
  assert.match(doc, /No Supabase service key is in this workspace/);
  assert.match(doc, /America\/Los_Angeles/);
  assert.match(doc, /2026-12-20 \d\d:\d\d:\d\d PST/);
  assert.match(doc, /exact query used/i);
  assert.match(doc, /curl .*\/rest\/v1\//);
  assert.match(doc, /HTTP 401/);
  assert.match(doc, /Part 2.*not started/is);
  assert.match(doc, /Part 3.*not started/is);
});

test('every expected keeper and chronos table is surveyed and every live cell is NOT QUERIED, never zero', () => {
  const doc = readDoc();
  for (const table of [...expectedAaveTables(), ...READ_ONLY_AAVE_TABLES]) {
    const row = tableRow(doc, table);
    assert.match(row, /NOT QUERIED/, `${table} must not claim a live existence result without a key`);
    assert.doesNotMatch(row, /\b0 tables\b|\bzero tables\b/i);
  }
  for (const table of CHRONOS_TABLES) {
    const row = tableRow(doc, table);
    assert.match(row, /NOT QUERIED/, `chronos ${table} must not claim a live existence result without a key`);
  }
  assert.match(doc, /a failed read is never reported as zero/i);
  assert.match(doc, /recorded deployment state/i);
  assert.match(doc, /not a live check today/i);
  assert.doesNotMatch(doc, /(?:^|\n)\s*0 tables\b/i);
});

test('the survey lists every edge function and the repo tables with no writer in code', () => {
  const doc = readDoc();
  for (const fn of CHRONOS_FUNCTIONS) {
    assert.ok(doc.includes(`\`${fn}\``), `${DOC} is missing edge function ${fn}`);
  }
  for (const table of NO_WRITER_TABLES) {
    assert.ok(doc.includes(table), `${DOC} is missing no-writer table ${table}`);
  }
  assert.match(doc, /tables with no writer in code/i);
});
