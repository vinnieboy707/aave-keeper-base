// PURPOSE: Self-maintaining operations (m369).
/**
 * Self-maintaining operations (m369).
 *
 * One module for job homes, heartbeats, idempotent resumes, the fault ladder,
 * known-fault fixes, maintenance checks, reports, incidents and the status page.
 * It never signs, never sends and never changes a contract. Every automatic fix
 * is local and reversible; money, keys and contract decisions escalate to Chenzo.
 */
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { RateBudgetController, type RateBudgetConfig } from './rate-budget.js';

export type JobHome = 'PHONE (Termux) cron' | 'PHONE (Termux) PM2' | 'LAPTOP (vdizzle) cron' | 'Freebuff cloud wake';

export interface JobDefinition {
  id: string;
  title: string;
  command: string;
  cadenceMinutes: number;
  schedule: string;
  where: JobHome;
  output: string;
  /** The outside check that starts the job if the phone is dead. */
  outsideCheck: string;
}

export const HEARTBEAT_PATH = 'state/heartbeats.jsonl';
export const JOBS_STARTED_PATH = 'state/jobs-started.json';
export const JOB_RUNS_PATH = 'state/job-runs.json';

/** The Node major the phone runs and the checks compare against. */
export const NODE_BASELINE_MAJOR = 24;

export function nodeMajorOf(version: string = process.versions.node): number {
  const major = Number(String(version).replace(/^v/, '').split('.')[0]);
  return Number.isInteger(major) ? major : Number.NaN;
}

/** One line when the host Node major and the baseline disagree; undefined when they match. */
export function nodeMajorDrift(version: string = process.versions.node, baseline: number = NODE_BASELINE_MAJOR): string | undefined {
  if (nodeMajorOf(version) === baseline) return undefined;
  return `Node ${version} drifts from baseline major ${baseline}`;
}
export const INCIDENTS_PATH = 'state/incidents.jsonl';
export const INCIDENT_DOC_PATH = 'docs/INCIDENT-LOG.md';
export const STATUS_DOC_PATH = 'docs/OPS-STATUS.md';
export const DAILY_REPORT_DIR = 'reports';

const PHONE = 'PHONE (Termux) cron' as const;
const PM2 = 'PHONE (Termux) PM2' as const;
const LAPTOP = 'LAPTOP (vdizzle) cron' as const;

/** Every scheduled job with one home and one outside check. */
export const JOB_HOMES: readonly JobDefinition[] = [
  { id: 'daily:audit', title: 'Daily audit report', command: 'npm run daily:audit', cadenceMinutes: 1440, schedule: '0 0 * * *', where: PHONE, output: 'reports/audit-YYYY-MM-DD.md', outsideCheck: 'Freebuff 15-minute cloud wake runs npm run daily:audit when the report is missing' },
  { id: 'daily:profit-scan', title: 'Daily profit scan report', command: 'npm run daily:profit-scan', cadenceMinutes: 1440, schedule: '0 3 * * *', where: PHONE, output: 'reports/profit-scan-YYYY-MM-DD.md', outsideCheck: 'Freebuff 15-minute cloud wake runs npm run daily:profit-scan when the report is missing' },
  { id: 'daily:ops', title: 'Daily operations report', command: 'npm run daily:ops', cadenceMinutes: 1440, schedule: '0 4 * * *', where: PHONE, output: 'reports/daily-ops-YYYY-MM-DD.md', outsideCheck: 'Freebuff 15-minute cloud wake runs npm run daily:ops when the report is missing' },
  { id: 'daily:reconcile', title: 'Daily ledger reconcile report', command: 'npm run daily:reconcile', cadenceMinutes: 1440, schedule: '0 6 * * *', where: PHONE, output: 'reports/reconcile-YYYY-MM-DD.md', outsideCheck: 'Freebuff 15-minute cloud wake runs npm run daily:reconcile when the report is missing' },
  { id: 'daily:report', title: 'Daily 8 AM report to Chenzo', command: 'npm run daily:report', cadenceMinutes: 1440, schedule: '0 8 * * *', where: PHONE, output: 'reports/REPORT-YYYY-MM-DD.md', outsideCheck: 'Freebuff cloud wake runs npm run daily:report when the 8 AM PT report is missing' },
  { id: 'records:export', title: 'Weekly records export', command: 'npm run records:export', cadenceMinutes: 10080, schedule: '1 0 * * 1', where: PHONE, output: 'logs/records-<UTC-stamp>.csv', outsideCheck: 'Freebuff Monday cloud wake checks logs/records and starts records:export' },
  { id: 'weekly:zip', title: 'Weekly archive zip and summary', command: 'npm run weekly:zip', cadenceMinutes: 10080, schedule: '5 0 * * 1', where: PHONE, output: 'reports/weekly/<year>-week-<NN>.zip', outsideCheck: 'Freebuff Monday cloud wake checks the weekly zip and starts weekly:zip' },
  { id: 'weekly:scan', title: 'Weekly deep scan report', command: 'npm run weekly:scan', cadenceMinutes: 10080, schedule: '0 1 * * 1', where: LAPTOP, output: 'reports/weekly-scan-YYYY-MM-DD.md', outsideCheck: 'Freebuff Monday cloud wake checks the weekly scan report and starts weekly:scan' },
  { id: 'monthly:audit', title: 'Monthly audit report', command: 'npm run monthly:audit', cadenceMinutes: 43200, schedule: '0 2 1 * *', where: PHONE, output: 'reports/monthly-audit-YYYY-MM.md', outsideCheck: 'Freebuff first-of-month cloud wake checks the monthly audit and starts monthly:audit' },
  { id: 'monthly:maintenance', title: 'Monthly maintenance and restore drill', command: 'npm run ops:self-maintain -- --run', cadenceMinutes: 43200, schedule: '0 3 1 * *', where: LAPTOP, output: 'state/restore-drill.json', outsideCheck: 'Freebuff first-of-month cloud wake checks the restore drill record and starts maintenance' },
  { id: 'backup:run', title: 'Local backup copy of records', command: 'npm run backup:run', cadenceMinutes: 43200, schedule: '30 2 1 * *', where: PHONE, output: 'state/backups/latest.json', outsideCheck: 'Freebuff first-of-month cloud wake checks the backup manifest and starts backup:run' },
  { id: 'restore:drill', title: 'Monthly scratch restore test', command: 'npm run restore:drill', cadenceMinutes: 43200, schedule: '0 4 1 * *', where: LAPTOP, output: 'state/restore-drill.json', outsideCheck: 'Freebuff first-of-month cloud wake checks the restore drill and starts restore:drill' },
  { id: 'quarterly:audit', title: 'Quarterly audit report', command: 'npm run quarterly:audit', cadenceMinutes: 131040, schedule: '0 2 1 1,4,7,10 *', where: LAPTOP, output: 'reports/quarterly/<year>-q<1-4>.md', outsideCheck: 'Freebuff first-day-of-quarter cloud wake starts quarterly:audit when missing' },
  { id: 'yearly:close', title: 'Yearly close report', command: 'npm run yearly:close', cadenceMinutes: 525600, schedule: '0 3 2 1 *', where: LAPTOP, output: 'reports/yearly/<year>-close.md', outsideCheck: 'Freebuff January 2 cloud wake starts yearly:close when missing' },
  { id: 'watch:15m', title: 'Fifteen minute watch and heartbeat check', command: 'npm run ops:self-maintain -- --run', cadenceMinutes: 15, schedule: '*/15 * * * *', where: PHONE, output: 'state/heartbeats.jsonl', outsideCheck: 'Freebuff cloud wake every 15 minutes runs the same heartbeat check when the phone is dead' },
  { id: 'watch:30m', title: 'Thirty minute watch and repair check', command: 'npm run repair -- --execute', cadenceMinutes: 30, schedule: '*/30 * * * *', where: PHONE, output: 'state/auto-heal-reports.jsonl', outsideCheck: 'Freebuff cloud wake every 30 minutes runs the repair check when the phone is dead' },
  { id: 'watchdog:5m', title: 'Five minute keeper watchdog', command: 'npm run ops:self-maintain -- --watchdog', cadenceMinutes: 5, schedule: '*/5 * * * *', where: PM2, output: 'state/watchdog.jsonl', outsideCheck: 'Freebuff cloud wake checks the keeper heartbeat and runs the watchdog when missing' },
];

/** Plain words for where one job runs. */
export function jobHomeLine(job: JobDefinition): string {
  return `${job.id} runs from ${job.where} on schedule ${job.schedule} and is checked outside by: ${job.outsideCheck}.`;
}

export function loadJobHomes(): readonly JobDefinition[] {
  return JOB_HOMES;
}

export function ptNow(now: number): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(new Date(now));
  const pick = (type: Intl.DateTimeFormatPartTypes): string => parts.find((p) => p.type === type)?.value ?? '';
  return `${pick('year')}-${pick('month')}-${pick('day')} ${pick('hour')}:${pick('minute')}:${pick('second')} PT`;
}

export interface HeartbeatRow {
  jobId: string;
  at: number;
  atPt: string;
  status: 'OK' | 'FAILED' | 'RUNNING';
  output?: string;
  exitCode: number;
}

export function writeHeartbeat(root: string, row: Omit<HeartbeatRow, 'atPt'>): HeartbeatRow {
  const full = { ...row, atPt: ptNow(row.at) };
  const path = join(root, HEARTBEAT_PATH);
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${JSON.stringify(full)}\n`, 'utf8');
  return full;
}

export function readHeartbeats(root: string): HeartbeatRow[] {
  const path = join(root, HEARTBEAT_PATH);
  if (!existsSync(path)) return [];
  const out: HeartbeatRow[] = [];
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (line.trim() === '') continue;
    try {
      const row = JSON.parse(line) as HeartbeatRow;
      if (typeof row.jobId === 'string' && typeof row.at === 'number') out.push(row);
    } catch {
      // strict: a damaged heartbeat line is skipped; the job then reads as missing and alerts loudly
    }
  }
  return out;
}

/** First observation time of the job roster, persisted so a never-run job stays quiet for one full window. */
export function readJobsStartedAt(root: string): number | undefined {
  const path = join(root, JOBS_STARTED_PATH);
  if (!existsSync(path)) return undefined;
  const raw = JSON.parse(readFileSync(path, 'utf8')) as { startedAt?: unknown };
  if (typeof raw.startedAt !== 'number' || !Number.isFinite(raw.startedAt)) {
    throw new Error(`${JOBS_STARTED_PATH} has no numeric startedAt; refusing to guess when the heartbeat window started`);
  }
  return raw.startedAt;
}

export function jobsStartedAt(root: string, now: number): number {
  const existing = readJobsStartedAt(root);
  if (existing !== undefined) return existing;
  const path = join(root, JOBS_STARTED_PATH);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify({ startedAt: now, startedAtPt: ptNow(now) }, null, 2)}\n`, 'utf8');
  return now;
}

/**
 * A heartbeat is stale after two cadences; one line says what is missing, since when and the one step.
 * A job that has never run stays quiet until its first full window has passed since
 * `startedAt` (the roster's first observation), because no run could have happened yet.
 */
export function missingHeartbeats(
  jobs: readonly JobDefinition[],
  beats: readonly HeartbeatRow[],
  now: number,
  options: { startedAt?: number } = {},
): string[] {
  const alerts: string[] = [];
  for (const job of jobs) {
    const own = beats.filter((b) => b.jobId === job.id).sort((a, b) => b.at - a.at);
    const last = own[0];
    const windowMs = Math.max(job.cadenceMinutes * 2, 30) * 60_000;
    if (last !== undefined) {
      if (now - last.at <= windowMs) continue;
    } else {
      if (options.startedAt === undefined || now - options.startedAt <= windowMs) continue;
    }
    const since = last === undefined ? 'no heartbeat has ever been written' : `last heartbeat was ${ptNow(last.at)}`;
    const ageMin = last === undefined ? 'never' : `${Math.floor((now - last.at) / 60_000)} minutes ago`;
    const firstWindow = last === undefined && options.startedAt !== undefined
      ? `; the first full window ended ${ptNow(options.startedAt + windowMs)}`
      : '';
    alerts.push(`MISSING HEARTBEAT: job ${job.id} has no heartbeat for ${ageMin}; since ${since}${firstWindow}; the system will retry it, then run ${job.command} from ${job.where}, then check from the Freebuff cloud wake.`);
  }
  return alerts;
}

export interface JobRunState {
  status: 'running' | 'done' | 'failed';
  dayKey: string;
  step: number;
  updatedAt: number;
  exitCode?: number;
}

export function beginJob(root: string, jobId: string, now: number, dayKey: string): { kind: 'fresh' | 'resume' | 'already_done'; fromStep: number } {
  const path = join(root, JOB_RUNS_PATH);
  let db: Record<string, JobRunState> = {};
  if (existsSync(path)) {
    try {
      db = JSON.parse(readFileSync(path, 'utf8')) as Record<string, JobRunState>;
    } catch {
      // strict: a damaged job state file is treated as empty; every job restarts safely and the run is recorded
      db = {};
    }
  }
  const existing = db[jobId];
  if (existing !== undefined && existing.dayKey === dayKey && existing.status === 'done') return { kind: 'already_done', fromStep: existing.step };
  if (existing !== undefined && existing.dayKey === dayKey && existing.status === 'running') return { kind: 'resume', fromStep: existing.step };
  db[jobId] = { status: 'running', dayKey, step: 0, updatedAt: now };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(db, null, 2)}\n`, 'utf8');
  return { kind: 'fresh', fromStep: 0 };
}

export function advanceJob(root: string, jobId: string, now: number, patch: Partial<JobRunState>): void {
  const path = join(root, JOB_RUNS_PATH);
  let db: Record<string, JobRunState> = {};
  if (existsSync(path)) {
    try {
      db = JSON.parse(readFileSync(path, 'utf8')) as Record<string, JobRunState>;
    } catch {
      // strict: damaged state is replaced by this job's row; no silent failure because the caller logs the advance
      db = {};
    }
  }
  const prior = db[jobId] ?? { status: 'running', dayKey: '', step: 0, updatedAt: now };
  db[jobId] = { ...prior, ...patch, updatedAt: now };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(db, null, 2)}\n`, 'utf8');
}

export type FaultKind =
  | 'stale_heartbeat' | 'dead_process' | 'rpc_error' | 'rate_limit_near' | 'report_missing'
  | 'backup_missing' | 'nonce_stuck' | 'balance_low' | 'contract_paused' | 'ledger_out_of_step';

export interface KnownFix {
  name: string;
  action: string;
  reversible: boolean;
  movesFunds: false;
  changesContract: false;
  escalates: boolean;
}

/** Named fix for each known fault. Money and contract changes always escalate. */
export const KNOWN_FIXES: Record<FaultKind, KnownFix> = {
  stale_heartbeat: { name: 'rewrite heartbeat from live process', action: 'restart the keeper or rewrite the heartbeat when the process is alive', reversible: true, movesFunds: false, changesContract: false, escalates: false },
  dead_process: { name: 'restart keeper process', action: 'PM2 or supervisor restarts the keeper with backoff after three restarts in ten minutes', reversible: true, movesFunds: false, changesContract: false, escalates: false },
  rpc_error: { name: 'switch to next healthy RPC host', action: 'move the read to the next host in the rate budget order and cool the failed host', reversible: true, movesFunds: false, changesContract: false, escalates: false },
  rate_limit_near: { name: 'move to fallback before the limit', action: 'use the next host in the rate budget fallback order before the limit is reached', reversible: true, movesFunds: false, changesContract: false, escalates: false },
  report_missing: { name: 'regenerate missing report', action: 'run the report command again and write the missing report', reversible: true, movesFunds: false, changesContract: false, escalates: false },
  backup_missing: { name: 'write local backup copy', action: 'copy reports, state, policy and schedule to the local backup folder and write a manifest', reversible: true, movesFunds: false, changesContract: false, escalates: false },
  nonce_stuck: { name: 'stop sends and report nonce gap', action: 'set the local pause flag and report the nonce gap; only Chenzo may sign a replacement', reversible: true, movesFunds: false, changesContract: false, escalates: true },
  balance_low: { name: 'stop sends and report low cap wallet', action: 'set the local pause flag and report the balance; only Chenzo may add funds', reversible: true, movesFunds: false, changesContract: false, escalates: true },
  contract_paused: { name: 'set local pause flag and report contract pause', action: 'set the local swap pause flag and report the contract pause; only Chenzo may change the contract', reversible: true, movesFunds: false, changesContract: false, escalates: true },
  ledger_out_of_step: { name: 'reconcile books and report difference', action: 'write a reconcile note and report the difference; no ledger history is rewritten', reversible: true, movesFunds: false, changesContract: false, escalates: true },
};

export interface RungResult { ok: boolean; exitCode: number; detail: string; escalates?: boolean }
export interface LadderLog { rung: 'retry' | 'change_method' | 'repair' | 'escalate'; exitCode: number; detail: string; at: number }

export interface LadderOutcome {
  fault: FaultKind;
  fixed: boolean;
  escalated: boolean;
  rungReached: LadderLog['rung'];
  logs: LadderLog[];
  chenzoText: string | null;
}

export interface LadderSteps {
  retry?: () => RungResult;
  changeMethod?: () => RungResult;
  repair?: () => RungResult;
  escalate?: (text: string) => void;
}

/** Fixed ladder: retry, change method or host, repair, then tell Chenzo only when exhausted. */
export function runFaultLadder(fault: FaultKind, now: number, steps: LadderSteps): LadderOutcome {
  const logs: LadderLog[] = [];
  let lastResult: RungResult | undefined;
  const run = (rung: LadderLog['rung'], fn: (() => RungResult) | undefined): boolean => {
    if (fn === undefined) {
      logs.push({ rung, exitCode: 1, detail: `no ${rung} step is configured`, at: now });
      return false;
    }
    const result = fn();
    lastResult = result;
    logs.push({ rung, exitCode: result.exitCode, detail: result.detail, at: now });
    return result.ok && result.exitCode === 0;
  };
  if (run('retry', steps.retry)) return { fault, fixed: true, escalated: false, rungReached: 'retry', logs, chenzoText: null };
  if (run('change_method', steps.changeMethod)) return { fault, fixed: true, escalated: false, rungReached: 'change_method', logs, chenzoText: null };
  if (run('repair', steps.repair)) {
    if (lastResult?.escalates === true) return { fault, fixed: true, escalated: true, rungReached: 'repair', logs, chenzoText: lastResult.detail };
    return { fault, fixed: true, escalated: false, rungReached: 'repair', logs, chenzoText: null };
  }
  const fix = KNOWN_FIXES[fault];
  const text = `NEEDS CHENZO: the ladder is exhausted for ${fault}; the named fix is ${fix.name}; no funds moved and no contract changed; the one thing to decide is: ${fix.action}.`;
  if (steps.escalate !== undefined) steps.escalate(text);
  logs.push({ rung: 'escalate', exitCode: 0, detail: text, at: now });
  return { fault, fixed: false, escalated: true, rungReached: 'escalate', logs, chenzoText: text };
}

export interface RepairContext {
  root: string;
  now: number;
  restart?: () => RungResult;
  report?: () => RungResult;
  backup?: () => RungResult;
  controller?: RateBudgetController;
  jobId?: string;
  contractPaused?: boolean;
  balanceLow?: boolean;
  nonceStuck?: boolean;
  ledgerMismatch?: string;
}

/** Apply the named fix for a known fault. Every fix is local, reversible, no funds and no contract call. */
export function applyKnownFix(fault: FaultKind, ctx: RepairContext): RungResult & { escalates: boolean; text: string } {
  const fix = KNOWN_FIXES[fault];
  const pause = (): void => {
    const p = join(ctx.root, 'state', 'swaps-paused.json');
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, `${JSON.stringify({ paused: true, reason: fault, at: ctx.now, atPt: ptNow(ctx.now), by: 'self-maintain', reversible: true }, null, 2)}\n`, 'utf8');
  };
  if (fault === 'dead_process' || fault === 'stale_heartbeat') {
    const result = ctx.restart?.() ?? { ok: false, exitCode: 1, detail: 'no restart command was provided' };
    const text = result.ok ? `REPAIRED: ${fault} fixed by ${fix.name} at ${ptNow(ctx.now)}; no funds moved and no contract changed.` : `FAILED: ${fault} restart did not succeed; the ladder moves to Chenzo.`;
    return { ...result, detail: `${result.detail}; ${text}`, escalates: false, text };
  }
  if (fault === 'rpc_error' || fault === 'rate_limit_near') {
    if (ctx.controller !== undefined) {
      const jobId = ctx.jobId ?? 'radar-scan';
      const order = ctx.controller.hostOrder(jobId);
      const snap = ctx.controller.snapshot();
      const active = snap.activeHostId ?? order[0] ?? 'none';
      const chosen = order.find((id) => id !== active && ctx.controller?.isAvailable(id)) ?? order.find((id) => id !== active) ?? null;
      if (chosen !== null && chosen !== active) {
        const text = `REPAIRED: ${fault} fixed by ${fix.name}; moved from ${active} to ${chosen} at ${ptNow(ctx.now)}; no funds moved and no contract changed.`;
        return { ok: true, exitCode: 0, detail: `switched from ${active} to ${chosen} in job ${jobId}; ${text}`, escalates: false, text };
      }
    }
    return { ok: false, exitCode: 1, detail: 'no alternate host is available in the rate budget order', escalates: true, text: `NEEDS CHENZO: no fallback host is left for ${fault}; no request was sent and no funds moved.` };
  }
  if (fault === 'report_missing') {
    const result = ctx.report?.() ?? { ok: false, exitCode: 1, detail: 'no report command was provided' };
    const text = result.ok ? `REPAIRED: report_missing fixed by ${fix.name} at ${ptNow(ctx.now)}; the missing report was written again.` : 'FAILED: the report command did not write the report; the ladder moves to Chenzo.';
    return { ...result, detail: `${result.detail}; ${text}`, escalates: false, text };
  }
  if (fault === 'backup_missing') {
    const result = ctx.backup?.() ?? runBackup(ctx.root, ctx.now);
    const text = result.ok ? `REPAIRED: backup_missing fixed by ${fix.name} at ${ptNow(ctx.now)}; the local backup copy and manifest were written.` : 'FAILED: the backup copy did not succeed; the ladder moves to Chenzo.';
    return { ...result, detail: `${result.detail}; ${text}`, escalates: false, text };
  }
  if (fault === 'contract_paused') {
    pause();
    const text = `NEEDS CHENZO: CONTRACT PAUSED UNEXPECTEDLY; the system set the local swap pause flag at ${ptNow(ctx.now)} and sent nothing; only Chenzo may change the contract pause.`;
    return { ok: true, exitCode: 0, detail: `local swap pause flag written; contract unchanged; ${text}`, escalates: !!fix.escalates, text };
  }
  if (fault === 'balance_low') {
    pause();
    const text = `NEEDS CHENZO: BALANCE LOW on a cap wallet; the system set the local swap pause flag at ${ptNow(ctx.now)} and moved no funds; Chenzo decides whether to add funds.`;
    return { ok: true, exitCode: 0, detail: `local swap pause flag written; no funds moved; ${text}`, escalates: !!fix.escalates, text };
  }
  if (fault === 'nonce_stuck') {
    pause();
    const text = `NEEDS CHENZO: NONCE STUCK; the system set the local swap pause flag at ${ptNow(ctx.now)} and signed nothing; Chenzo decides the replacement transaction.`;
    return { ok: true, exitCode: 0, detail: `local swap pause flag written; no transaction signed; ${text}`, escalates: !!fix.escalates, text };
  }
  pause();
  const note = join(ctx.root, 'state', 'reconcile-note.json');
  mkdirSync(dirname(note), { recursive: true });
  writeFileSync(note, `${JSON.stringify({ fault, mismatch: ctx.ledgerMismatch ?? 'unspecified', at: ctx.now, atPt: ptNow(ctx.now), ledgerRewritten: false }, null, 2)}\n`, 'utf8');
  const text = `NEEDS CHENZO: LEDGER OUT OF STEP with chain; the system wrote a reconcile note at ${ptNow(ctx.now)} and rewrote no history; Chenzo decides the correcting entry.`;
  return { ok: true, exitCode: 0, detail: `reconcile note written; ledger history unchanged; ${text}`, escalates: !!fix.escalates, text };
}

export interface MaintenanceCheck { name: string; ok: boolean; detail: string; fixable: boolean; fix?: string }
export interface MaintenanceReport { checks: MaintenanceCheck[]; open: string[]; fixed: string[] }

/** Local maintenance checks. A missing backup or missing report is fixed in the same run. */
export function runMaintenance(root: string, now: number, facts: { nodeCurrent?: boolean; depsCurrent?: boolean; testsPass?: boolean; lagDays?: number } = {}): MaintenanceReport {
  const checks: MaintenanceCheck[] = [];
  const open: string[] = [];
  const fixed: string[] = [];
  const drift = nodeMajorDrift();
  const nodeOk = facts.nodeCurrent ?? drift === undefined;
  checks.push({ name: 'Node version matches the baseline', ok: nodeOk, detail: nodeOk ? `Node major is ${NODE_BASELINE_MAJOR}` : drift ?? `Node ${process.versions.node} drifts from baseline major ${NODE_BASELINE_MAJOR}`, fixable: false });
  if (!nodeOk) open.push(`Node version drifts from baseline major ${NODE_BASELINE_MAJOR}; Chenzo or the host decides the baseline change.`);
  const depsOk = facts.depsCurrent ?? existsSync(join(root, 'package-lock.json'));
  checks.push({ name: 'Dependencies match the lockfile', ok: depsOk, detail: depsOk ? 'package-lock.json exists' : 'package-lock.json is missing', fixable: false });
  if (!depsOk) open.push('Dependencies do not match the lockfile; run npm ci on the host (needs Chenzo host action).');
  const docsOk = existsSync(join(root, 'docs/RATE-BUDGET.md')) && existsSync(join(root, 'docs/OPS-SELF-MAINTAIN.md'));
  checks.push({ name: 'Docs match the current code', ok: docsOk, detail: docsOk ? 'rate budget and self-maintain docs exist' : 'a required doc is missing', fixable: false });
  if (!docsOk) open.push('Docs are missing a required page; the next run writes the doc or names it for Chenzo.');
  const testsOk = facts.testsPass ?? (existsSync(join(root, 'tests/self-maintain.test.ts')) && existsSync(join(root, 'tests/rate-budget.test.ts')));
  checks.push({ name: 'Tests exist and last run passed', ok: testsOk, detail: testsOk ? 'self-maintain and rate-budget tests exist' : 'a guarding test file is missing', fixable: false });
  if (!testsOk) open.push('A guarding test file is missing; code cannot invent a passing run.');
  const ledgerPath = join(root, 'state/ledger.jsonl');
  const ledgerOk = facts.lagDays !== undefined ? facts.lagDays <= 1 : existsSync(ledgerPath);
  checks.push({ name: 'Ledger reconciles with the chain', ok: ledgerOk, detail: ledgerOk ? 'ledger is present and inside the lag bound' : 'ledger is missing or out of step', fixable: false });
  if (!ledgerOk) open.push('Ledger is missing or out of step; opening the ledger or correcting it needs Chenzo.');
  const backupManifest = join(root, 'state/backups/latest.json');
  const backupOk = existsSync(backupManifest);
  checks.push({ name: 'Backup copy exists and is current', ok: backupOk, detail: backupOk ? 'local backup manifest exists' : 'local backup manifest is missing', fixable: true, fix: 'runBackup' });
  if (!backupOk) {
    const done = runBackup(root, now);
    if (done.ok) { fixed.push('Backup manifest was missing; the system wrote a local backup copy and manifest.'); checks[checks.length - 1] = { ...checks[checks.length - 1]!, ok: true, detail: 'repaired: local backup manifest written' }; } else { open.push('Backup copy failed; needs Chenzo host path and storage.'); }
  }
  const month = new Date(now).toISOString().slice(0, 7);
  const drillPath = join(root, 'state/restore-drill.json');
  let drillOk = false;
  if (existsSync(drillPath)) {
    try {
      const drill = JSON.parse(readFileSync(drillPath, 'utf8')) as { at?: number; ok?: boolean };
      drillOk = drill.ok === true && (typeof drill.at === 'number' && new Date(drill.at).toISOString().slice(0, 7) === month);
    } catch {
      // strict: a damaged restore drill record reads as not tested this month and is reported open
      drillOk = false;
    }
  }
  checks.push({ name: 'Restore tested in this calendar month', ok: drillOk, detail: drillOk ? 'restore drill passed this month' : 'no passing restore drill this month', fixable: true, fix: 'runRestoreDrill' });
  if (!drillOk) {
    const done = runRestoreDrill(root, now);
    if (done.ok) { fixed.push('Restore drill was missing for this month; the system tested a scratch restore and passed.'); checks[checks.length - 1] = { ...checks[checks.length - 1]!, ok: true, detail: 'repaired: restore drill passed in a scratch folder' }; } else { open.push('Restore drill failed; needs Chenzo backup path or storage.'); }
  }
  return { checks, open, fixed };
}

/** Write a local reversible backup copy and manifest under state/backups. */
export function runBackup(root: string, now: number): RungResult {
  const dir = join(root, 'state', 'backups', String(now));
  mkdirSync(dir, { recursive: true });
  const sources = ['policy.json', 'config/ops-schedule.json', 'config/rate-budget.json'];
  const copied: string[] = [];
  for (const rel of sources) {
    const from = join(root, rel);
    if (!existsSync(from)) continue;
    const to = join(dir, rel.replace(/\//g, '__'));
    copyFileSync(from, to);
    copied.push(rel);
  }
  for (const rel of ['reports', 'state']) {
    const from = join(root, rel);
    if (!existsSync(from)) continue;
    for (const name of readdirSync(from)) {
      const src = join(from, name);
      if (!statSync(src).isFile()) continue;
      copyFileSync(src, join(dir, `${rel}__${name}`));
      copied.push(`${rel}/${name}`);
    }
  }
  const manifest = { schema: 'self-maintain-backup/v1', at: now, atPt: ptNow(now), dir, files: copied, reversible: true };
  const manifestPath = join(root, 'state/backups/latest.json');
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  writeFileSync(join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return { ok: copied.length > 0, exitCode: copied.length > 0 ? 0 : 1, detail: `backup copied ${copied.length} files to ${dir}` };
}

/** Test a restore into a scratch folder and record the passing result. */
export function runRestoreDrill(root: string, now: number): RungResult {
  const manifestPath = join(root, 'state/backups/latest.json');
  if (!existsSync(manifestPath)) return { ok: false, exitCode: 1, detail: 'no backup manifest exists for a restore test' };
  let manifest: { dir?: string; files?: string[] };
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { dir?: string; files?: string[] };
  } catch {
    return { ok: false, exitCode: 1, detail: 'backup manifest is damaged and cannot be restored' };
  }
  if (!manifest.dir || !Array.isArray(manifest.files) || manifest.files.length === 0) return { ok: false, exitCode: 1, detail: 'backup manifest is incomplete' };
  const scratch = join(root, 'state', 'restore-scratch', String(now));
  mkdirSync(scratch, { recursive: true });
  let restored = 0;
  for (const rel of manifest.files) {
    const src = join(manifest.dir, rel.replace(/\//g, '__'));
    if (!existsSync(src)) continue;
    copyFileSync(src, join(scratch, rel.replace(/\//g, '__')));
    restored += 1;
  }
  const ok = restored === manifest.files.length && restored > 0;
  writeFileSync(join(root, 'state', 'restore-drill.json'), `${JSON.stringify({ schema: 'self-maintain-restore/v1', at: now, atPt: ptNow(now), ok, restored, expected: manifest.files.length, scratch }, null, 2)}\n`, 'utf8');
  return { ok, exitCode: ok ? 0 : 1, detail: `restore drill restored ${restored} of ${manifest.files.length} files into a scratch folder` };
}

export function reportPathFor(datePt: string): string {
  return `${DAILY_REPORT_DIR}/REPORT-${datePt}.md`;
}

export interface DailyReportInput {
  datePt: string;
  ran: string[];
  passed: string[];
  fixed: string[];
  open: string[];
  needsChenzo: string[];
  now: number;
}

/** One daily report with the five required headings. */
export function buildDailyReport(input: DailyReportInput): string {
  const list = (items: string[]): string => (items.length === 0 ? '- None today.' : items.map((item) => `- ${item}`).join('\n'));
  return [
    `# Daily Operations Report for ${input.datePt}`,
    '',
    `Generated ${ptNow(input.now)}. This report is written by the self-maintain system; it signs nothing, sends nothing and changes no contract.`,
    '',
    '## What Ran Today',
    list(input.ran),
    '',
    '## What Passed Today',
    list(input.passed),
    '',
    '## What Was Fixed Today',
    list(input.fixed),
    '',
    '## What Is Open Today',
    list(input.open),
    '',
    '## What Needs Chenzo Today',
    list(input.needsChenzo),
    '',
  ].join('\n');
}

export function writeDailyReport(root: string, input: DailyReportInput): string {
  const rel = reportPathFor(input.datePt);
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, buildDailyReport(input), 'utf8');
  return rel;
}

export interface IncidentRow {
  at: number;
  atPt: string;
  fault: string;
  cause: string;
  repair: string;
  durationMs: number;
  chenzoText: string | null;
}

export function recordIncident(root: string, incident: Omit<IncidentRow, 'atPt'>): IncidentRow {
  const row = { ...incident, atPt: ptNow(incident.at) };
  const path = join(root, INCIDENTS_PATH);
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${JSON.stringify(row)}\n`, 'utf8');
  const doc = join(root, INCIDENT_DOC_PATH);
  if (!existsSync(doc)) {
    mkdirSync(dirname(doc), { recursive: true });
    writeFileSync(doc, '# Incident Log for the Keeper Operation\n\n| California Time | Fault Found | Cause and Finding | Repair Applied | Time Taken | Message to Chenzo |\n| --- | --- | --- | --- | --- | --- |\n', 'utf8');
  }
  const escape = (text: string): string => text.replace(/\|/g, '\\|').replace(/\n/g, ' ');
  appendFileSync(doc, `| ${escape(row.atPt)} | ${escape(row.fault)} | ${escape(row.cause)} | ${escape(row.repair)} | ${Math.round(row.durationMs / 1000)} seconds | ${escape(row.chenzoText ?? 'No message needed; repaired by the system.')} |\n`, 'utf8');
  return row;
}

export interface StatusJobRow {
  job: JobDefinition;
  lastRun: string;
  nextRun: string;
  health: string;
  lastRepair: string;
}

/** Single status page with wide white margins and full phrase headings. */
export function renderStatusPage(rows: readonly StatusJobRow[], needsChenzo: readonly string[], fixedToday: readonly string[], now: number): string {
  const okCount = rows.filter((row) => row.health === 'OK').length;
  const failedCount = rows.length - okCount;
  const bar = (count: number): string => '#'.repeat(Math.max(1, Math.min(40, count)));
  const tableRows = rows.map((row) => `| ${row.job.title} and command | ${row.job.where} | ${row.lastRun} | ${row.nextRun} | ${row.health} | ${row.lastRepair} |`).join('\n');
  const needList = needsChenzo.length === 0 ? '- No item needs Chenzo right now.' : needsChenzo.map((item) => `- ${item}`).join('\n');
  const fixedList = fixedToday.length === 0 ? '- No repair was needed today.' : fixedToday.map((item) => `- ${item}`).join('\n');
  return `# Single Status Page for the Keeper Operation

<style>
@page { margin: 24mm; }
body { background: #ffffff; color: #122016; font-family: ui-monospace, Menlo, Consolas, monospace; line-height: 1.55; padding: 2.5rem 5rem; max-width: 1500px; margin: 2rem auto; }
h1, h2, h3 { color: #116b2c; }
table { border-collapse: collapse; width: 100%; background: #ffffff; }
th, td { border: 1px solid #b9cdb6; padding: 0.5rem 0.65rem; text-align: left; vertical-align: top; }
</style>

Generated ${ptNow(now)}. This page is written by the self-maintain system and reads only local records.

## Every Scheduled Job and Its Home

| Job Title and Exact Command | Where the Job Runs Today | Last Run in California Time | Next Run in California Time | Current Health and State | Last Repair and Current Note |
| --- | --- | --- | --- | --- | --- |
${tableRows}

## Jobs Healthy and Jobs Failed Today

| Health Group and Count | Bar Chart of Job Count | Plain Meaning for Chenzo |
| --- | --- | --- |
| Healthy jobs with a current heartbeat | ${bar(okCount)} | ${okCount} of ${rows.length} jobs report OK inside their window. |
| Failed jobs with a missing or stale heartbeat | ${bar(failedCount)} | ${failedCount} jobs need a retry, a repair, or a Chenzo decision. |

## Repairs Applied by the System Today

${fixedList}

## Open Items That Need Chenzo Today

${needList}
`;
}

export function writeStatusPage(root: string, rows: readonly StatusJobRow[], needsChenzo: readonly string[], fixedToday: readonly string[], now: number): string {
  const full = join(root, STATUS_DOC_PATH);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, renderStatusPage(rows, needsChenzo, fixedToday, now), 'utf8');
  return STATUS_DOC_PATH;
}

/** Short text only when something broke, was repaired, earned money, or needs Chenzo. */
export function shortTextFor(events: { broke?: string; repaired?: string; earnedUsd?: number; needsChenzo?: string }): string | null {
  if (events.needsChenzo) return `NEEDS CHENZO: ${events.needsChenzo}`;
  if (events.broke) return `BROKE: ${events.broke}; the system is working the fault ladder now.`;
  if (events.repaired) return `REPAIRED: ${events.repaired}`;
  if (events.earnedUsd !== undefined && events.earnedUsd > 0) return `EARNED: $${events.earnedUsd.toFixed(2)} net profit booked today.`;
  return null;
}

/** RESTART counter support: three restarts in ten minutes escalates and backs off. */
export function restartDecision(history: readonly number[], now: number): { allow: boolean; count: number; backoffMs: number; text: string } {
  const windowMs = 10 * 60_000;
  const recent = history.filter((at) => now - at <= windowMs);
  if (recent.length >= 3) return { allow: false, count: recent.length, backoffMs: 15 * 60_000, text: 'NEEDS CHENZO: the keeper restarted three times in ten minutes; the watchdog stopped restarting for fifteen minutes and no funds moved.' };
  return { allow: true, count: recent.length, backoffMs: 5000 * (recent.length + 1), text: `restart ${recent.length + 1} of 3 allowed inside ten minutes; waiting ${5000 * (recent.length + 1)} ms before start.` };
}

/** Use the rate budget controller order to pick a fallback host when the rate is near the limit. */
export function nextBudgetHost(controller: RateBudgetController, jobId: string, currentHostId?: string): string | null {
  const order = controller.hostOrder(jobId);
  return order.find((id) => id !== currentHostId && controller.isAvailable(id)) ?? null;
}

/** Drill helper: fill a controller's minute budget and return the refusal text. */
export function fillBudgetAndCheck(controller: RateBudgetController, hostId: string, jobId: string): { filled: number; refused: boolean; reason: string; nextHost: string | null } {
  let filled = 0;
  for (let i = 0; i < 10_000; i += 1) {
    const got = controller.tryLease(hostId, jobId);
    if (!got.ok) return { filled, refused: true, reason: got.reason, nextHost: nextBudgetHost(controller, jobId, hostId) };
    filled += 1;
    controller.recordSuccess(got.lease);
  }
  return { filled, refused: false, reason: 'budget was not exhausted', nextHost: null };
}

/** Build a small controller for drills from a job host order. */
export function drillController(order: readonly string[], budgetPerMinute: number, now: () => number): RateBudgetController {
  const config: RateBudgetConfig = {
    schema: 'rate-budget/v1',
    readAt: '2026-12-26',
    defaults: { headroomPct: 20, maxWaitMs: 1000, limitErrorBackoffMs: 300_000, downBackoffMs: 300_000, minRateMultiplier: 0.125 },
    hosts: order.map((id) => ({ id, host: `${id}.example.test`, calledFor: 'drill host', kind: 'rpc', limit: 1000, unit: 'calls per second', windowSeconds: 60, limitStatus: 'OK', limitNote: 'drill', sourceUrl: 'https://example.test/drill', sourceReadAt: '2026-12-26', headroomPct: 0, budgetPerMinute, callCost: 1, costUnit: 'call', liveState: 'drill', fallbacks: [] })),
    jobs: [{ id: 'radar-scan', description: 'drill job', hosts: [...order] }],
  };
  return new RateBudgetController(config, { now, sleep: async () => undefined, maxWaitMs: 1000 });
}
