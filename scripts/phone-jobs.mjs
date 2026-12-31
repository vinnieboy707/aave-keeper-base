#!/usr/bin/env node
// PURPOSE: Operator script that runs phone jobs for aave-keeper-base.
/**
 * PHONE line 2: sync the runbook, then run the accountability and profit-report
 * jobs once. A missing URL or key name prints FAILED and stops before any job.
 * A failed job prints FAILED and stops. No secret value is printed.
 */
import { spawnSync } from 'node:child_process';
const URL_NAMES = ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'];
const KEY_NAMES = ['SUPABASE_SERVICE_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY', 'SUPABASE_KEY'];
export function missingJobsEnv(env = process.env) {
  if (!URL_NAMES.some((name) => (env[name] ?? '').trim() !== '')) return 'SUPABASE_URL';
  if (!KEY_NAMES.some((name) => (env[name] ?? '').trim() !== '')) return 'SUPABASE_SERVICE_KEY';
  return undefined;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const missing = missingJobsEnv();
  if (missing !== undefined) { console.error(`FAILED phone jobs: missing ${missing}`); process.exit(1); }
  const steps = [['runbook:sync', ['run', '-s', 'runbook:sync']], ['job:accountability', ['run', '-s', 'job:accountability']], ['job:profit-report', ['run', '-s', 'job:profit-report']]];
  for (const [name, args] of steps) {
    console.log(`phone jobs: run ${name}`);
    const result = spawnSync('npm', args, { stdio: 'inherit', env: process.env });
    if (result.status !== 0) { console.error(`FAILED phone jobs: ${name} exited with status ${result.status ?? 'null'}; stopped.`); process.exit(result.status === null ? 1 : result.status || 1); }
  }
  console.log('phone jobs OK: runbook sync, accountability pass and profit report done');
}
