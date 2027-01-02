#!/usr/bin/env tsx
// PURPOSE: CLI for the webhook-first rate monitor: ranking, seed, apply-webhook, verify and status with JSON output.
/**
 * Webhook-first rate monitor command.
 *
 *   npm run rate:monitor                 rank the call log and show the per-host table
 *   ... --seed                           seed the baseline from the last tracker snapshot (one governed call per host)
 *   ... --apply-webhook <file.json>      apply one provider webhook event with no call and alert the agents
 *   ... --verify <hostId>                run one provider verification call for a host
 *   ... --json                           print machine-readable ranking, state and receiver names
 */
import { existsSync, readFileSync } from 'node:fs';
import {
  PROVIDER_USAGE_ADAPTERS,
  RATE_LIMIT_RECEIVER_URL,
  appendMonitorAlert,
  callerFileFor,
  dueVerifications,
  formatMonitorRow,
  loadRateMonitorState,
  monitorHeader,
  rankRateCalls,
  rateLimitAlertConfigFromEnv,
  readRateCallLog,
  recordVerificationResult,
  saveRateMonitorState,
  seedFromTrackerSnapshot,
  seedHostReading,
  seedUsageFromProvider,
  applyProviderWebhookEvent,
} from '../src/rate-monitor.js';
import { budgetedFetch, loadRateBudgetConfig, readRateBudgetRecord } from '../src/rate-budget.js';

const ROOT = process.cwd();
const args = process.argv.slice(2);
const wantJson = args.includes('--json');

function argValue(name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

function callerFor(hostId: string): string {
  const config = loadRateBudgetConfig(ROOT);
  const spec = config.hosts.find((row) => row.id === hostId);
  if (spec === undefined) return 'UNKNOWN';
  const row = {
    id: spec.id,
    host: spec.host,
    calledFor: spec.calledFor,
    limit: spec.limit,
    unit: spec.unit,
    limitStatus: spec.limitStatus,
    budgetPerMinute: spec.budgetPerMinute,
    plannedPerMinute: 0,
    headroomPct: spec.headroomPct,
    callCost: spec.callCost,
    costUnit: spec.costUnit,
    callsMade: 0,
    callsInWindow: 0,
    callsLeftWindow: 0,
    callsInMinute: 0,
    callsLeftMinute: 0,
    timeToResetSeconds: 0,
    minuteResetSeconds: 0,
    rateMultiplier: 1,
    state: 'OK',
    active: false,
    liveState: spec.liveState,
    fallbacks: spec.fallbacks,
    sourceUrl: spec.sourceUrl,
    sourceReadAt: spec.sourceReadAt,
    windowSeconds: spec.windowSeconds,
    limitNote: spec.limitNote,
    resetAtUtc: new Date().toISOString(),
    lastError: null,
    locations: spec.locations ?? [],
  };
  return callerFileFor(row);
}

const loaded = loadRateMonitorState(ROOT);
if (!loaded.ok) {
  console.error(`rate monitor FAILED: ${loaded.reason}`);
  process.exit(1);
}
const state = loaded.state;
const receiver = rateLimitAlertConfigFromEnv(process.env);
let changed = false;

if (args.includes('--seed')) {
  const snapshot = readRateBudgetRecord(ROOT);
  if (!snapshot.ok) {
    console.error(`rate monitor seed FAILED: ${snapshot.reason}`);
    process.exit(1);
  }
  const seeded = seedFromTrackerSnapshot(snapshot.record);
  for (const [hostId, row] of Object.entries(seeded.hosts)) state.hosts[hostId] = row;
  state.updatedAtUtc = seeded.updatedAtUtc;
  changed = true;
  console.log(`seed baseline from ${snapshot.path}: ${Object.keys(seeded.hosts).length} host(s), source call; next verification in 60 seconds after a successful seed`);
  for (const hostId of Object.keys(PROVIDER_USAGE_ADAPTERS)) {
    const spec = loadRateBudgetConfig(ROOT).hosts.find((row) => row.id === hostId);
    if (spec === undefined) continue;
    const keyPresent = PROVIDER_USAGE_ADAPTERS[hostId]?.envNames.some((name) => (process.env[name] ?? '').trim() !== '') === true;
    if (!keyPresent) {
      console.log(`provider seed NOT CALLED: ${hostId} needs one of ${PROVIDER_USAGE_ADAPTERS[hostId]?.envNames.join(', ') ?? 'a key'}`);
      continue;
    }
    const now = Date.now();
    const jobId = hostId === 'github-api' ? 'github-api' : hostId === 'supabase-management' ? 'supabase-management' : 'cloudflare-api';
    const reading = await seedUsageFromProvider(hostId, {
      fetchImpl: (url, init) => budgetedFetch(jobId, typeof url === 'string' ? url : url instanceof URL ? url.toString() : url.url, init),
      env: process.env,
      configuredLimit: spec.limit ?? 0,
      now,
    });
    const row = seedHostReading(state, { hostId: spec.id, host: spec.host, reading }, now);
    console.log(`provider seed ${spec.id}: state=${row.status} callsUsed=${row.callsUsed === null ? 'FAILED' : row.callsUsed} limit=${row.limit ?? 'UNKNOWN'} source=call`);
  }
}

const webhookFile = argValue('--apply-webhook');
if (webhookFile !== undefined) {
  if (!existsSync(webhookFile)) {
    console.error(`rate monitor FAILED: webhook event file does not exist: ${webhookFile}`);
    process.exit(1);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(webhookFile, 'utf8'));
  } catch (error) {
    console.error(`rate monitor FAILED: webhook event file is not JSON: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
  const body = parsed as { hostId?: unknown; host?: unknown; callsUsed?: unknown; limit?: unknown; resetAtUtc?: unknown; eventAtUtc?: unknown };
  if (typeof body !== 'object' || body === null || typeof body.hostId !== 'string' || typeof body.callsUsed !== 'number') {
    console.error('rate monitor FAILED: webhook event needs hostId and callsUsed');
    process.exit(1);
  }
  const applied = applyProviderWebhookEvent(
    state,
    {
      hostId: body.hostId,
      ...(typeof body.host === 'string' ? { host: body.host } : {}),
      callsUsed: body.callsUsed,
      ...(typeof body.limit === 'number' || body.limit === null ? { limit: body.limit } : {}),
      ...(typeof body.resetAtUtc === 'string' || body.resetAtUtc === null ? { resetAtUtc: body.resetAtUtc } : {}),
      ...(typeof body.eventAtUtc === 'string' ? { eventAtUtc: body.eventAtUtc } : {}),
    },
    Date.now(),
  );
  if (!applied.ok) {
    console.error(`rate monitor FAILED: ${applied.reason}`);
    process.exit(1);
  }
  const alert = await appendMonitorAlert(ROOT, state, {
    kind: applied.changed ? 'webhook-change' : 'webhook-same',
    hostId: applied.host.hostId,
    host: applied.host.host,
    resetAtPt: applied.host.resetAtPt,
    callerFile: callerFor(applied.host.hostId),
    detail: applied.changed
      ? `webhook changed ${applied.host.hostId} to ${applied.host.callsUsed}/${applied.host.limit ?? 'UNKNOWN'} used, ${applied.host.callsLeft ?? 'UNKNOWN'} left; verify at once`
      : `webhook confirmed ${applied.host.hostId} at ${applied.host.callsUsed}/${applied.host.limit ?? 'UNKNOWN'} used; no call made`,
    ...(process.env.RATE_MONITOR_ALERT_OFF === '1' ? { env: {} } : {}),
  });
  changed = true;
  console.log(`webhook applied: ${applied.host.hostId} changed=${applied.changed} callsUsed=${applied.host.callsUsed} limit=${applied.host.limit ?? 'UNKNOWN'} callsLeft=${applied.host.callsLeft ?? 'UNKNOWN'} source=${applied.host.source} skippedByWebhook=${applied.host.skippedByWebhook}`);
  console.log(`alert: ${alert.sent ? 'SENT' : 'NOT SENT'} ${alert.action}; ${alert.detail}`);
}

const verifyHost = argValue('--verify');
if (verifyHost !== undefined) {
  const config = loadRateBudgetConfig(ROOT);
  const spec = config.hosts.find((row) => row.id === verifyHost);
  if (spec === undefined) {
    console.error(`rate monitor FAILED: host ${verifyHost} is not in config/rate-budget.json`);
    process.exit(1);
  }
  const now = Date.now();
  const jobId = spec.id === 'github-api' ? 'github-api' : spec.id === 'supabase-management' ? 'supabase-management' : 'cloudflare-api';
  const reading = await seedUsageFromProvider(spec.id, {
    fetchImpl: (url, init) => budgetedFetch(jobId, typeof url === 'string' ? url : url instanceof URL ? url.toString() : url.url, init),
    env: process.env,
    configuredLimit: spec.limit ?? 0,
    now,
  });
  if (state.hosts[spec.id] === undefined) {
    seedHostReading(state, { hostId: spec.id, host: spec.host, reading }, now);
  }
  const result = recordVerificationResult(state, { hostId: spec.id, host: spec.host, reading }, now);
  if (result.alertKind !== null) {
    const alert = await appendMonitorAlert(ROOT, state, {
      kind: result.alertKind,
      hostId: spec.id,
      host: spec.host,
      resetAtPt: result.host.resetAtPt,
      callerFile: callerFor(spec.id),
      ...(spec.fallbacks[0] === undefined ? {} : { fallbackHostId: spec.fallbacks[0] }),
      detail: result.alertKind === 'mismatch'
        ? `verification mismatch for ${spec.id}: stored ${result.host.callsUsed}/${result.host.limit ?? 'UNKNOWN'}; wait reset to 60 seconds and verify at once`
        : result.host.lastError ?? `verification failed for ${spec.id}`,
      ...(process.env.RATE_MONITOR_ALERT_OFF === '1' ? { env: {} } : {}),
    });
    console.log(`alert: ${alert.sent ? 'SENT' : 'NOT SENT'} ${alert.action}; ${alert.detail}`);
  }
  changed = true;
  console.log(`verify ${spec.id}: state=${result.host.status} callsUsed=${result.host.callsUsed === null ? 'FAILED' : result.host.callsUsed} limit=${result.host.limit ?? 'UNKNOWN'} source=${result.host.source} interval=${Math.round(result.host.verifyIntervalMs / 1000)}s next=${result.host.nextVerifyAtPt}`);
}

const callLog = readRateCallLog(ROOT);
const ranking = rankRateCalls(callLog.records);
if (changed) saveRateMonitorState(ROOT, state);

if (wantJson) {
  console.log(
    JSON.stringify(
      {
        callLog: { status: callLog.status, path: callLog.path, ...(callLog.reason === undefined ? {} : { reason: callLog.reason }), skipped: callLog.skipped },
        ranking,
        monitor: state,
        due: dueVerifications(state, Date.now()).map((row) => row.hostId),
        receiver: { url: receiver.url ?? null, missingNames: receiver.absentNames, defaultUrl: RATE_LIMIT_RECEIVER_URL, reason: receiver.reason ?? null },
        adapters: Object.keys(PROVIDER_USAGE_ADAPTERS),
      },
      null,
      2,
    ),
  );
  process.exit(callLog.status === 'OK' ? 0 : 1);
}

console.log(`receiver: ${receiver.url === undefined ? `UNCONFIGURED (${receiver.reason ?? 'missing URL'})` : receiver.url}; missing names: ${receiver.absentNames.length === 0 ? 'none' : receiver.absentNames.join(', ')}`);
console.log(`call log: ${callLog.status === 'OK' ? `${callLog.path} (${callLog.records.length} call(s), ${callLog.skipped} skipped)` : `FAILED: ${callLog.reason ?? callLog.path}`}`);
if (callLog.status === 'OK') {
  console.log('rank | calls | top called hosts');
  ranking.topHosts.slice(0, 20).forEach((row, index) => console.log(`${index + 1} | ${row.calls} | ${row.hostId} ${row.host}`));
  console.log('rank | calls | top called endpoints');
  ranking.topEndpoints.slice(0, 20).forEach((row, index) => console.log(`${index + 1} | ${row.calls} | ${row.endpoint} [${row.hosts.join(',')}]`));
}
console.log(monitorHeader());
const rows = Object.values(state.hosts).sort((left, right) => (right.callsUsed ?? -1) - (left.callsUsed ?? -1) || left.hostId.localeCompare(right.hostId));
if (rows.length === 0) console.log('no seeded host yet: run npm run rate:monitor -- --seed');
else for (const row of rows) console.log(formatMonitorRow(row));
const due = dueVerifications(state, Date.now());
console.log(`due verifications now: ${due.length === 0 ? 'none' : due.map((row) => row.hostId).join(', ')}`);
process.exit(callLog.status === 'OK' ? 0 : 1);
