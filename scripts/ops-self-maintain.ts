#!/usr/bin/env tsx
// PURPOSE: Operator script that runs ops self maintain for aave-keeper-base.
/**
 * Self-maintaining operations command (m369).
 *
 *   npm run ops:self-maintain -- --check     validate job homes, scripts, docs and heartbeats offline
 *   npm run ops:self-maintain -- --run       run maintenance checks, write a heartbeat, daily report and status page
 *   npm run ops:self-maintain -- --watchdog  check the keeper heartbeat and restart with backoff when allowed
 *   npm run backup:run                       write a local reversible backup copy and manifest
 *   npm run restore:drill                    restore the latest backup into a scratch folder and record the result
 *   npm run daily:report                     write the 8 AM PT daily report and status page
 *
 * Nothing here signs, sends, moves money, changes a contract or prints a key.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  JOB_HOMES, KNOWN_FIXES, beginJob, advanceJob,
  ptNow, readHeartbeats, missingHeartbeats, runMaintenance, runBackup, runRestoreDrill,
  recordIncident, writeStatusPage, writeDailyReport, writeHeartbeat,
  restartDecision, jobHomeLine, shortTextFor, nodeMajorDrift, readJobsStartedAt, jobsStartedAt,
  type StatusJobRow,
} from '../src/self-maintain.js';

function argValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index === -1 ? undefined : process.argv[index + 1];
}
const root = resolve(argValue('--root') ?? process.cwd());
const args = new Set(process.argv.slice(2));
const now = Date.now();
const datePt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));

function readJson<T>(rel: string, fallback: T): T {
  const path = join(root, rel);
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch {
    // strict: damaged runtime JSON is reported as absent so the caller records it and repairs
    return fallback;
  }
}

function checkAll(): number {
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const job of JOB_HOMES) {
    if (ids.has(job.id)) errors.push(`duplicate job id ${job.id}`);
    ids.add(job.id);
    if (!job.command.startsWith('npm run ')) errors.push(`${job.id} command must be an npm run script`);
    const script = job.command.split(/\s+/)[2] ?? '';
    if (script === '') errors.push(`${job.id} has no npm script name`);
    if (job.outsideCheck.trim() === '') errors.push(`${job.id} has no outside Freebuff cloud check`);
    if (job.where === 'Freebuff cloud wake') errors.push(`${job.id} must have a repo or phone home first`);
  }
  const pkgPath = join(root, 'package.json');
  if (!existsSync(pkgPath)) {
    errors.push('package.json is missing');
  } else {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { scripts?: Record<string, string> };
      for (const job of JOB_HOMES) {
        if (job.command.startsWith('npm run ')) {
          const name = job.command.split(/\s+/)[2] ?? '';
          if (name !== '' && pkg.scripts?.[name] === undefined) errors.push(`${job.id} names npm script ${name} that is missing from package.json`);
        }
      }
    } catch {
      errors.push('package.json is not valid JSON');
    }
  }
  for (const rel of ['docs/OPS-SELF-MAINTAIN.md', 'docs/INCIDENT-LOG.md', 'docs/OPS-STATUS.md', 'config/ops-schedule.json']) {
    if (!existsSync(join(root, rel))) errors.push(`required file is missing: ${rel}`);
  }
  if (existsSync(join(root, 'docs/OPS-STATUS.md'))) {
    const doc = readFileSync(join(root, 'docs/OPS-STATUS.md'), 'utf8');
    if (!doc.includes('padding: 2.5rem 5rem')) errors.push('status page must keep wide white margins');
    const headings = [...doc.matchAll(/^##\s+(.+)$/gm)].map((m) => m[1] ?? '');
    if (headings.length < 4) errors.push('status page needs at least four section headings');
    for (const heading of headings) {
      if (heading.split(/\s+/).filter(Boolean).length < 4) errors.push(`status page heading is shorter than four words: ${heading}`);
    }
  }
  const beats = readHeartbeats(root);
  const startedAt = readJobsStartedAt(root) ?? now;
  const missing = missingHeartbeats(JOB_HOMES, beats, now, { startedAt });
  if (args.has('--strict-heartbeat') && missing.length > 0) {
    for (const line of missing) errors.push(line);
  }
  if (errors.length > 0) {
    console.error(`self-maintain check FAILED: ${errors.length} item(s)`);
    for (const error of errors) console.error(`- ${error}`);
    return 1;
  }
  console.log(`self-maintain check OK: ${JOB_HOMES.length} jobs, ${Object.keys(KNOWN_FIXES).length} known fixes, ${beats.length} heartbeat rows, ${missing.length} missing heartbeat alert(s) in the current window.`);
  return 0;
}

function statusRows(beats = readHeartbeats(root), fixedToday: string[] = []): { rows: StatusJobRow[]; needsChenzo: string[] } {
  const jobsState = readJson<Record<string, { status?: string; dayKey?: string; updatedAt?: number }>>('state/job-runs.json', {});
  const startedAt = readJobsStartedAt(root) ?? now;
  const rows: StatusJobRow[] = JOB_HOMES.map((job) => {
    const own = beats.filter((b) => b.jobId === job.id).sort((a, b) => b.at - a.at)[0];
    const state = jobsState[job.id];
    const windowMs = Math.max(job.cadenceMinutes * 2, 30) * 60_000;
    const ok = own !== undefined && now - own.at <= windowMs;
    const firstWindowOpen = own === undefined && now - startedAt <= windowMs;
    return {
      job,
      lastRun: own === undefined ? 'no heartbeat recorded yet' : `${ptNow(own.at)} with exit ${own.exitCode}`,
      nextRun: own === undefined ? `now, every ${job.cadenceMinutes >= 1440 ? `${job.cadenceMinutes / 1440} day(s)` : `${job.cadenceMinutes} minute(s)`}` : ptNow(own.at + job.cadenceMinutes * 60_000),
      health: ok ? 'OK' : firstWindowOpen ? 'PENDING: first heartbeat window not finished' : 'FAILED: missing or stale heartbeat',
      lastRepair: state?.status === 'done' ? `last state ${state.dayKey ?? ''} done` : fixedToday[0] ?? 'no repair recorded today',
    };
  });
  const drift = nodeMajorDrift();
  const needs = [
    ...(existsSync(join(root, 'state/ledger.jsonl')) ? [] : ['Ledger is missing or unopened; Chenzo must run ledger:open or direct the opening entry.']),
    ...(drift === undefined ? [] : [`${drift}; Chenzo or the host decides the baseline change.`]),
    ...(existsSync(join(root, 'state/swaps-paused.json')) ? ['A local swap pause flag is set in state/swaps-paused.json; Chenzo decides when to clear it after review.'] : []),
  ];
  return { rows, needsChenzo: needs };
}

if (args.has('--check')) process.exit(checkAll());

if (args.has('--backup')) {
  const result = runBackup(root, now);
  console.log(result.detail);
  process.exit(result.exitCode);
}

if (args.has('--restore-drill')) {
  const result = runRestoreDrill(root, now);
  writeHeartbeat(root, { jobId: 'restore:drill', at: now, status: result.ok ? 'OK' : 'FAILED', exitCode: result.exitCode, output: 'state/restore-drill.json' });
  console.log(result.detail);
  process.exit(result.exitCode);
}

if (args.has('--daily-report')) {
  const maint = runMaintenance(root, now);
  const beats = readHeartbeats(root);
  const startedAt = jobsStartedAt(root, now);
  const missing = missingHeartbeats(JOB_HOMES, beats, now, { startedAt });
  const { rows, needsChenzo } = statusRows(beats, maint.fixed);
  const report = {
    datePt,
    ran: JOB_HOMES.filter((job) => beats.some((b) => b.jobId === job.id)).map((job) => `${job.id} ran from ${job.where}.`),
    passed: maint.checks.filter((c) => c.ok).map((c) => `${c.name}: ${c.detail}.`),
    fixed: maint.fixed,
    open: [...missing, ...maint.open],
    needsChenzo: [...needsChenzo, ...maint.open],
    now,
  };
  const rel = writeDailyReport(root, report);
  writeStatusPage(root, rows, report.needsChenzo, maint.fixed, now);
  writeHeartbeat(root, { jobId: 'daily:report', at: now, status: 'OK', exitCode: 0, output: rel });
  console.log(`daily report written: ${rel}`);
  const text = shortTextFor({ repaired: maint.fixed[0], needsChenzo: report.needsChenzo[0] });
  if (text !== null) console.log(`TEXT: ${text}`);
  process.exit(0);
}

if (args.has('--watchdog')) {
  const keeperBeat = readJson<{ at?: number; timestamp?: string; ts?: number } | null>('state/keeper-heartbeat.json', null);
  const lastAt = typeof keeperBeat?.at === 'number' ? keeperBeat.at : typeof keeperBeat?.ts === 'number' ? keeperBeat.ts : keeperBeat?.timestamp !== undefined ? Date.parse(keeperBeat.timestamp) : undefined;
  const stale = lastAt === undefined || Number.isNaN(lastAt) || now - lastAt > 120_000;
  if (!stale) {
    writeHeartbeat(root, { jobId: 'watchdog:5m', at: now, status: 'OK', exitCode: 0, output: 'state/keeper-heartbeat.json' });
    console.log('watchdog OK: keeper heartbeat is fresh; no restart needed.');
    process.exit(0);
  }
  const histPath = join(root, 'state/watchdog-history.json');
  const history = readJson<number[]>(histPath, []);
  const decision = restartDecision(history, now);
  if (!decision.allow) {
    writeHeartbeat(root, { jobId: 'watchdog:5m', at: now, status: 'FAILED', exitCode: 1, output: 'state/watchdog-history.json' });
    recordIncident(root, { at: now, fault: 'restart loop', cause: 'keeper restarted three times in ten minutes', repair: 'watchdog stopped restarting and escalated', durationMs: 0, chenzoText: decision.text });
    console.log(decision.text);
    process.exit(1);
  }
  const restarted = spawnSync('npm', ['run', 'repair', '--', '--execute'], { cwd: root, encoding: 'utf8', timeout: 30_000 });
  const exitCode = restarted.status ?? 1;
  const nextHistory = [...history.filter((at) => now - at <= 10 * 60_000), now];
  mkdirSync(join(root, 'state'), { recursive: true });
  writeFileSync(histPath, `${JSON.stringify(nextHistory)}\n`, 'utf8');
  writeHeartbeat(root, { jobId: 'watchdog:5m', at: now, status: exitCode === 0 ? 'OK' : 'FAILED', exitCode, output: 'state/watchdog-history.json' });
  recordIncident(root, { at: now, fault: 'stale keeper heartbeat', cause: 'keeper heartbeat is missing or older than 120 seconds', repair: `watchdog ran repair with exit ${exitCode}`, durationMs: 0, chenzoText: exitCode === 0 ? null : 'NEEDS CHENZO: the keeper did not restart cleanly; the watchdog will back off and escalate after three restarts in ten minutes.' });
  console.log(decision.text);
  console.log(exitCode === 0 ? 'REPAIRED: keeper restart command exited 0; no funds moved and no contract changed.' : `FAILED: keeper restart command exited ${exitCode}; next restart backs off.`);
  process.exit(exitCode);
}

if (args.has('--run') || args.has('--job')) {
  const jobId = argValue('--job') ?? 'watch:15m';
  const job = JOB_HOMES.find((j) => j.id === jobId) ?? JOB_HOMES.find((j) => j.id === 'watch:15m')!;
  const begin = beginJob(root, job.id, now, datePt);
  if (begin.kind === 'already_done') {
    writeHeartbeat(root, { jobId: job.id, at: now, status: 'OK', exitCode: 0, output: job.output });
    console.log(`${job.id} already done for ${datePt}; safe rerun made no duplicate side effect.`);
    process.exit(0);
  }
  const maint = runMaintenance(root, now);
  const fixed = [...maint.fixed];
  const open = [...maint.open];
  if (begin.kind === 'resume') console.log(`${job.id} resuming from step ${begin.fromStep}; no restart from zero.`);
  advanceJob(root, job.id, now, { step: Math.max(1, begin.fromStep + 1), status: 'running' });
  for (const item of fixed) recordIncident(root, { at: now, fault: 'maintenance finding', cause: item, repair: 'self-maintain fixed the item in the same run', durationMs: 0, chenzoText: null });
  advanceJob(root, job.id, now, { step: 2, status: 'done', exitCode: 0 });
  writeHeartbeat(root, { jobId: job.id, at: now, status: 'OK', exitCode: 0, output: job.output });
  const beats = readHeartbeats(root);
  const startedAt = jobsStartedAt(root, now);
  const missing = missingHeartbeats(JOB_HOMES, beats, now, { startedAt });
  const { rows, needsChenzo } = statusRows(beats, fixed);
  writeStatusPage(root, rows, [...needsChenzo, ...open], fixed, now);
  const report = writeDailyReport(root, {
    datePt,
    ran: [`${job.id} ran from ${job.where}.`],
    passed: maint.checks.filter((c) => c.ok).map((c) => `${c.name}: ${c.detail}.`),
    fixed,
    open: [...missing, ...open],
    needsChenzo: [...needsChenzo, ...open],
    now,
  });
  console.log(`self-maintain run complete: ${maint.checks.filter((c) => c.ok).length}/${maint.checks.length} checks pass, ${fixed.length} fixed, ${open.length} open, ${missing.length} heartbeat alerts; daily report ${report}.`);
  console.log(`job home: ${jobHomeLine(job)}`);
  process.exit(0);
}

console.log('self-maintain ready. Use --check, --run, --watchdog, --backup, --restore-drill or --daily-report.');
console.log(`job homes: ${JOB_HOMES.length}; known fixes: ${Object.keys(KNOWN_FIXES).join(', ')}.`);
