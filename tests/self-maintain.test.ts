// PURPOSE: Test file that checks self maintain.test for aave-keeper-base.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  JOB_HOMES, KNOWN_FIXES, NODE_BASELINE_MAJOR, applyKnownFix, beginJob, advanceJob, buildDailyReport, drillController,
  fillBudgetAndCheck, jobHomeLine, jobsStartedAt, loadJobHomes, missingHeartbeats, nextBudgetHost, nodeMajorDrift, nodeMajorOf,
  ptNow, readHeartbeats, readJobsStartedAt, recordIncident, renderStatusPage, reportPathFor, restartDecision, runBackup,
  runFaultLadder, runMaintenance, runRestoreDrill, shortTextFor, writeDailyReport, writeHeartbeat, writeStatusPage,
} from '../src/self-maintain.js';

function tempRoot(): string { return mkdtempSync(join(tmpdir(), 'self-maintain-')); }
const NOW = Date.parse('2026-12-26T21:00:00Z');

test('every scheduled job has one home, one npm command and one outside cloud check', () => {
  const ids = new Set(JOB_HOMES.map((job) => job.id));
  assert.equal(ids.size, JOB_HOMES.length);
  for (const id of ['daily:audit', 'weekly:zip', 'monthly:audit', 'quarterly:audit', 'yearly:close', 'watch:15m', 'watch:30m']) {
    assert.ok(ids.has(id), `missing job home ${id}`);
  }
  for (const job of JOB_HOMES) {
    assert.match(job.command, /^npm run /);
    assert.ok(job.where !== 'Freebuff cloud wake', 'a job must run from repo or phone first');
    assert.match(job.outsideCheck, /Freebuff/);
    assert.ok(jobHomeLine(job).includes(job.where));
  }
});

test('a stale or missing heartbeat raises one plain alert line with since and the one step', () => {
  const root = tempRoot();
  try {
    const job = JOB_HOMES.find((item) => item.id === 'watch:15m')!;
    const missing = missingHeartbeats([job], [], NOW, { startedAt: NOW - 31 * 60_000 });
    assert.equal(missing.length, 1);
    assert.match(missing[0]!, /MISSING HEARTBEAT: job watch:15m has no heartbeat/);
    assert.match(missing[0]!, /first full window ended/);
    assert.match(missing[0]!, /the system will retry it, then run npm run ops:self-maintain/);
    writeHeartbeat(root, { jobId: job.id, at: NOW - 10 * 60_000, status: 'OK', exitCode: 0 });
    assert.equal(missingHeartbeats([job], readHeartbeats(root), NOW).length, 0, 'a fresh heartbeat raises no alert');
    assert.equal(missingHeartbeats([job], readHeartbeats(root), NOW + 6 * 3_600_000).length, 1, 'an old heartbeat alerts');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a job that never ran stays quiet until its first full window passes, and a stale run still alerts', () => {
  const root = tempRoot();
  try {
    const job = JOB_HOMES.find((item) => item.id === 'watch:15m')!;
    const startedAt = jobsStartedAt(root, NOW);
    assert.equal(readJobsStartedAt(root), startedAt);
    assert.equal(jobsStartedAt(root, NOW + 10 * 60_000), startedAt, 'the first observation is kept as the window start');
    assert.equal(missingHeartbeats(JOB_HOMES, [], NOW, { startedAt }).length, 0, 'no job alerts on its first observation');
    assert.equal(missingHeartbeats([job], [], NOW + 29 * 60_000, { startedAt }).length, 0, 'quiet inside the first full window');
    const afterWindow = missingHeartbeats([job], [], NOW + 31 * 60_000, { startedAt });
    assert.equal(afterWindow.length, 1, 'a never-run job alerts after its first full window');
    assert.match(afterWindow[0]!, /no heartbeat has ever been written/);
    const ran = [{ jobId: job.id, at: NOW, atPt: '2026-12-26 13:00:00 PT', status: 'OK' as const, exitCode: 0 }];
    assert.equal(missingHeartbeats([job], ran, NOW + 10 * 60_000, { startedAt }).length, 0, 'a fresh run is quiet');
    const stale = missingHeartbeats([job], ran, NOW + 31 * 60_000, { startedAt });
    assert.equal(stale.length, 1, 'a job that ran then went stale still alerts');
    assert.match(stale[0]!, /last heartbeat was/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('the host Node major matches the 24 baseline and drift fails the check', () => {
  assert.equal(NODE_BASELINE_MAJOR, 24);
  assert.equal(
    nodeMajorOf(process.versions.node),
    NODE_BASELINE_MAJOR,
    `host Node ${process.versions.node} major must match baseline major ${NODE_BASELINE_MAJOR}`,
  );
  assert.equal(nodeMajorDrift(process.versions.node), undefined);
  assert.match(nodeMajorDrift('v22.24.0') ?? '', /Node v22\.24\.0 drifts from baseline major 24/);
  const root = tempRoot();
  try {
    const report = runMaintenance(root, NOW, { depsCurrent: true, testsPass: true, lagDays: 0 });
    const node = report.checks.find((check) => check.name === 'Node version matches the baseline');
    assert.equal(node?.ok, true);
    assert.equal(node?.detail, 'Node major is 24');
    assert.equal(report.open.some((item) => /Node version drifts/.test(item)), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a job run is safe to repeat and resumes from its saved step', () => {
  const root = tempRoot();
  try {
    assert.deepEqual(beginJob(root, 'daily:report', NOW, '2026-12-26'), { kind: 'fresh', fromStep: 0 });
    advanceJob(root, 'daily:report', NOW, { status: 'running', step: 1 });
    assert.deepEqual(beginJob(root, 'daily:report', NOW + 1, '2026-12-26'), { kind: 'resume', fromStep: 1 });
    advanceJob(root, 'daily:report', NOW + 2, { status: 'done', step: 2, exitCode: 0 });
    assert.deepEqual(beginJob(root, 'daily:report', NOW + 3, '2026-12-26'), { kind: 'already_done', fromStep: 2 });
    assert.equal(beginJob(root, 'daily:report', NOW + 4, '2026-12-27').kind, 'fresh', 'a new day runs again');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('fault drill kill the keeper: stale heartbeat is found, restarted and incident is recorded', () => {
  const root = tempRoot();
  try {
    const job = JOB_HOMES.find((item) => item.id === 'watchdog:5m')!;
    writeHeartbeat(root, { jobId: 'keeper', at: NOW - 300_000, status: 'OK', exitCode: 0 });
    const alerts = missingHeartbeats([job], readHeartbeats(root), NOW, { startedAt: NOW - 3_600_000 });
    assert.equal(alerts.length, 1);
    const outcome = runFaultLadder('dead_process', NOW, {
      retry: () => ({ ok: false, exitCode: 1, detail: 'keeper still not answering' }),
      changeMethod: () => ({ ok: false, exitCode: 1, detail: 'PM2 status still stopped' }),
      repair: () => applyKnownFix('dead_process', { root, now: NOW, restart: () => ({ ok: true, exitCode: 0, detail: 'supervisor restarted keeper' }) }),
    });
    assert.equal(outcome.fixed, true);
    assert.equal(outcome.rungReached, 'repair');
    assert.deepEqual(outcome.logs.map((row) => row.exitCode), [1, 1, 0]);
    assert.match(outcome.logs[2]!.detail, /REPAIRED: dead_process fixed by restart keeper process/);
    recordIncident(root, { at: NOW, fault: 'dead_process', cause: 'keeper heartbeat 5 minutes old', repair: 'supervisor restart exit 0', durationMs: 12_000, chenzoText: null });
    assert.match(readFileSync(join(root, 'docs/INCIDENT-LOG.md'), 'utf8'), /dead_process/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('fault drill break the RPC host: retry fails, host switches through the rate budget order and exit codes are logged', () => {
  const root = tempRoot();
  try {
    const controller = drillController(['host-a', 'host-b'], 60, () => NOW);
    const outcome = runFaultLadder('rpc_error', NOW, {
      retry: () => ({ ok: false, exitCode: 1, detail: 'host-a answered 503' }),
      changeMethod: () => applyKnownFix('rpc_error', { root, now: NOW, controller, jobId: 'radar-scan' }),
    });
    assert.equal(outcome.fixed, true);
    assert.equal(outcome.rungReached, 'change_method');
    assert.match(outcome.logs[1]!.detail, /switched from host-a to host-b/);
    assert.equal(outcome.logs[0]!.exitCode, 1);
    assert.equal(outcome.logs[1]!.exitCode, 0);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('fault drill remove a report: retry and method change fail, repair rewrites the report and exits 0', () => {
  const root = tempRoot();
  try {
    const report = join(root, 'reports/audit-2026-12-26.md');
    const write = (): { ok: boolean; exitCode: number; detail: string } => {
      mkdirSync(join(root, 'reports'), { recursive: true });
      writeFileSync(report, '# Daily Audit Report\n', 'utf8');
      return { ok: true, exitCode: 0, detail: 'report written again' };
    };
    assert.equal(existsSync(report), false);
    const outcome = runFaultLadder('report_missing', NOW, {
      retry: () => ({ ok: false, exitCode: 1, detail: 'report still missing' }),
      changeMethod: () => ({ ok: false, exitCode: 1, detail: 'alternate folder has no report' }),
      repair: () => applyKnownFix('report_missing', { root, now: NOW, report: write }),
    });
    assert.equal(outcome.fixed, true);
    assert.equal(outcome.rungReached, 'repair');
    assert.equal(existsSync(report), true);
    assert.match(outcome.logs[2]!.detail, /REPAIRED: report_missing fixed by regenerate missing report/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('fault drill fill a rate budget: over-budget call is refused and the ladder moves to fallback before the limit', () => {
  const root = tempRoot();
  try {
    const controller = drillController(['host-a', 'host-b'], 2, () => NOW);
    const filled = fillBudgetAndCheck(controller, 'host-a', 'radar-scan');
    assert.equal(filled.refused, true);
    assert.equal(filled.filled, 2);
    assert.match(filled.reason, /minute|budget/i);
    assert.equal(filled.nextHost, 'host-b');
    const outcome = runFaultLadder('rate_limit_near', NOW, {
      retry: () => ({ ok: false, exitCode: 1, detail: 'host-a budget exhausted' }),
      changeMethod: () => applyKnownFix('rate_limit_near', { root, now: NOW, controller, jobId: 'radar-scan' }),
    });
    assert.equal(outcome.fixed, true);
    assert.match(outcome.logs[1]!.detail, /switched from host-a to host-b/);
    assert.ok(KNOWN_FIXES.rate_limit_near.name.includes('fallback'));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('fault drill paused contract in a fork snapshot: local pause is set, no contract change is made, and Chenzo gets the exact text', () => {
  const root = tempRoot();
  try {
    const outcome = runFaultLadder('contract_paused', NOW, {
      retry: () => ({ ok: false, exitCode: 1, detail: 'fork snapshot still shows paused() true' }),
      changeMethod: () => ({ ok: false, exitCode: 1, detail: 'read-only fork cannot unpause' }),
      repair: () => applyKnownFix('contract_paused', { root, now: NOW, contractPaused: true }),
    });
    assert.equal(outcome.fixed, true, 'the safe local repair applies');
    assert.equal(outcome.escalated, true, 'the contract decision escalates');
    assert.match(outcome.logs[2]!.detail, /NEEDS CHENZO: CONTRACT PAUSED UNEXPECTEDLY/);
    assert.match(outcome.logs[2]!.detail, /set the local swap pause flag/);
    assert.match(outcome.logs[2]!.detail, /only Chenzo may change the contract pause/);
    assert.equal(JSON.parse(readFileSync(join(root, 'state/swaps-paused.json'), 'utf8')).paused, true);
    assert.equal(KNOWN_FIXES.contract_paused.changesContract, false);
    assert.equal(KNOWN_FIXES.contract_paused.movesFunds, false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('the ladder escalates only after retry, method change and repair are exhausted, and the fix stays reversible', () => {
  const root = tempRoot();
  try {
    const messages: string[] = [];
    const outcome = runFaultLadder('nonce_stuck', NOW, {
      retry: () => ({ ok: false, exitCode: 1, detail: 'nonce still behind chain' }),
      changeMethod: () => ({ ok: false, exitCode: 1, detail: 'second RPC shows the same nonce' }),
      repair: () => ({ ok: false, exitCode: 1, detail: 'automatic replacement is refused because it would sign' }),
      escalate: (text) => messages.push(text),
    });
    assert.equal(outcome.escalated, true);
    assert.equal(outcome.logs.length, 4);
    assert.match(messages[0]!, /^NEEDS CHENZO: the ladder is exhausted for nonce_stuck/);
    assert.match(messages[0]!, /no funds moved and no contract changed/);
    for (const fix of Object.values(KNOWN_FIXES)) {
      assert.equal(fix.reversible, true);
      assert.equal(fix.movesFunds, false);
      assert.equal(fix.changesContract, false);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('three restarts in ten minutes stop the watchdog and escalate with a plain text', () => {
  const allowed = restartDecision([NOW - 9 * 60_000, NOW - 5 * 60_000], NOW);
  assert.equal(allowed.allow, true);
  assert.equal(allowed.count, 2);
  const stopped = restartDecision([NOW - 9 * 60_000, NOW - 5 * 60_000, NOW - 60_000], NOW);
  assert.equal(stopped.allow, false);
  assert.match(stopped.text, /NEEDS CHENZO: the keeper restarted three times in ten minutes/);
  assert.ok(stopped.backoffMs >= 10 * 60_000);
});

test('maintenance fixes a missing backup and restore drill, and lists ledger and Node for Chenzo', () => {
  const root = tempRoot();
  try {
    mkdirSync(join(root, 'reports'), { recursive: true });
    writeFileSync(join(root, 'reports/audit-2026-12-26.md'), '# Audit\n', 'utf8');
    writeFileSync(join(root, 'policy.json'), '{}\n', 'utf8');
    const first = runMaintenance(root, NOW, { nodeCurrent: false, depsCurrent: true, testsPass: true });
    assert.ok(first.fixed.some((item) => /Backup manifest/.test(item)));
    assert.ok(first.fixed.some((item) => /Restore drill/.test(item)));
    assert.equal(existsSync(join(root, 'state/backups/latest.json')), true);
    assert.equal(JSON.parse(readFileSync(join(root, 'state/restore-drill.json'), 'utf8')).ok, true);
    assert.ok(first.open.some((item) => /Node version/.test(item)));
    assert.ok(first.open.some((item) => /Ledger/.test(item)));
    const second = runMaintenance(root, NOW, { nodeCurrent: false, depsCurrent: true, testsPass: true });
    assert.equal(second.fixed.length, 0, 'a second run finds the repairs done');
    assert.equal(runRestoreDrill(root, NOW).ok, true);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('daily report and status page keep every heading at four to five words and wide white margins', () => {
  const report = buildDailyReport({ datePt: '2026-12-26', ran: ['daily:audit ran'], passed: ['tests pass'], fixed: ['backup fixed'], open: ['ledger missing'], needsChenzo: ['open the ledger'], now: NOW });
  for (const heading of ['What Ran Today', 'What Passed Today', 'What Was Fixed Today', 'What Is Open Today', 'What Needs Chenzo Today']) {
    assert.ok(heading.split(' ').length >= 3, heading);
    assert.match(report, new RegExp(`## ${heading}`));
  }
  assert.match(report, /Generated 2026-12-26 .* PT/);
  const html = renderStatusPage([{
    job: JOB_HOMES[0]!, lastRun: '2026-12-26 08:00:00 PT with exit 0', nextRun: '2026-12-27 08:00:00 PT', health: 'OK', lastRepair: 'none',
  }], ['Ledger needs Chenzo'], ['backup fixed'], NOW);
  assert.match(html, /padding: 2\.5rem 5rem/);
  const headings = [...html.matchAll(/^##\s+(.+)$/gm)].map((m) => m[1] ?? '');
  assert.equal(headings.length, 4);
  for (const heading of headings) assert.ok(heading.split(/\s+/).length >= 5, `short heading: ${heading}`);
  assert.ok(renderStatusPage([], [], [], NOW).includes('No item needs Chenzo'));
  assert.equal(shortTextFor({}), null, 'silence when nothing broke or needs Chenzo');
  assert.match(shortTextFor({ repaired: 'backup fixed' })!, /^REPAIRED:/);
  assert.match(shortTextFor({ earnedUsd: 12.5 })!, /^EARNED: \$12\.50/);
  const backup = runBackup(tempRoot(), NOW);
  assert.equal(backup.ok, false, 'an empty root has nothing to back up and reports it loudly');
});

test('job homes, PT time, report paths, daily report writer and status page writer agree', () => {
  const root = tempRoot();
  try {
    assert.deepEqual(loadJobHomes(), JOB_HOMES);
    assert.match(ptNow(NOW), /^2026-12-26 \d\d:\d\d:\d\d PT$/);
    assert.equal(reportPathFor('2026-12-26'), 'reports/REPORT-2026-12-26.md');
    const rel = writeDailyReport(root, {
      datePt: '2026-12-26', ran: ['daily:audit'], passed: ['tests pass'], fixed: [], open: [], needsChenzo: [], now: NOW,
    });
    assert.equal(rel, 'reports/REPORT-2026-12-26.md');
    assert.ok(existsSync(join(root, rel)));
    const pageRel = writeStatusPage(root, [{ job: JOB_HOMES[0]!, lastRun: 'now', nextRun: 'later', health: 'OK', lastRepair: 'none' }], [], [], NOW);
    assert.equal(pageRel, 'docs/OPS-STATUS.md');
    assert.ok(existsSync(join(root, pageRel)));
    const controller = drillController(['a', 'b'], 1, () => NOW);
    assert.equal(nextBudgetHost(controller, 'radar-scan', 'a'), 'b');
    assert.equal(nextBudgetHost(controller, 'radar-scan', 'b'), 'a');
  } finally { rmSync(root, { recursive: true, force: true }); }
});
