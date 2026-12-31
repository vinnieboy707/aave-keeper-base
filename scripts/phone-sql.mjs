#!/usr/bin/env node
// PURPOSE: Operator script that runs phone sql for aave-keeper-base.
/**
 * PHONE line 1: apply the four SQL files to Supabase project cgahfflzotplqsanetbb
 * through the Management API. Needs SUPABASE_ACCESS_TOKEN. A missing name or a
 * failed HTTP call prints FAILED and stops. The token is never printed.
 */
import { readFileSync } from 'node:fs';
export const PROJECT_REF = 'cgahfflzotplqsanetbb';
export const SQL_FILES = ['log_accountability_v1.sql', 'outcome_logs_v1.sql', 'shared_runbook_v1.sql', 'shared_ledger_v1.sql'];
export function missingSqlEnv(env = process.env) {
  return (env.SUPABASE_ACCESS_TOKEN ?? '').trim() === '' ? 'SUPABASE_ACCESS_TOKEN' : undefined;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const missing = missingSqlEnv();
  if (missing !== undefined) { console.error(`FAILED phone sql: missing ${missing}`); process.exit(1); }
  const token = process.env.SUPABASE_ACCESS_TOKEN.trim();
  const base = (process.env.SUPABASE_MANAGEMENT_URL ?? 'https://api.supabase.com').replace(/\/$/, '');
  for (const name of SQL_FILES) {
    let query;
    try { query = readFileSync(`db/${name}`, 'utf8'); }
    catch (error) { console.error(`FAILED phone sql: cannot read db/${name}: ${error instanceof Error ? error.message : String(error)}`); process.exit(1); }
    let response;
    try {
      response = await fetch(`${base}/v1/projects/${PROJECT_REF}/database/query`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ query }),
        signal: AbortSignal.timeout(60000),
      });
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      console.error(`FAILED phone sql: db/${name} unreachable: ${text.split(token).join('[redacted]').slice(0, 160)}`);
      process.exit(1);
    }
    if (!response.ok) {
      const text = (await response.text()).split(token).join('[redacted]').slice(0, 200);
      console.error(`FAILED phone sql: db/${name} http ${response.status}: ${text}`);
      process.exit(1);
    }
    console.log(`SQL applied: db/${name} to ${PROJECT_REF}`);
  }
  console.log(`SQL OK: ${SQL_FILES.length} files applied to ${PROJECT_REF}`);
}
