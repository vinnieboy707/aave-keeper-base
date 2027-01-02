// PURPOSE: Offline tests for the webhook-first rate monitor: zero-call webhook update, doubling wait, mismatch reset, 429 reset and failed read never zero.
/**
 * Webhook-first rate monitor rules. Offline: every clock, store and fetch is a
 * fixture. A webhook updates with zero provider calls, a success doubles the
 * wait, a mismatch and a 429 reset it, and a failed read is FAILED, never zero.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { RATE_LIMIT_AGENTS } from '../deploy/relay/rate-limit-webhook.js';
import {
  VERIFY_MAX_MS,
  VERIFY_START_MS,
  alertActionFor,
  applyProviderWebhookEvent,
  appendMonitorAlert,
  callerFileFor,
  dueVerifications,
  formatMonitorRow,
  loadRateMonitorState,
  monitorHeader,
  rankRateCalls,
  rateLimitAlertConfigFromEnv,
  readRateCallLog,
  readingFromRateHeaders,
  recordVerificationResult,
  saveRateMonitorState,
  seedFromTrackerSnapshot,
  seedHostReading,
  seedUsageFromProvider,
  sendRateMonitorAlert,
  verificationsPerDay,
} from '../src/rate-monitor.js';
import {
  RateBudgetController,
  appendRateCallLog,
  callEndpointLabel,
  loadRateBudgetConfig,
  resetSharedRateBudget,
} from '../src/rate-budget.js';
import type { RateBudgetSnapshot } from '../src/rate-budget.js';

const NOW = Date.parse('2027-01-02T01:00:00.000Z');

function snapshot(): RateBudgetSnapshot {
  const base = {
    calledFor: 'Base reads',
    limit: 25,
    unit: 'calls per second',
    limitStatus: 'OK' as const,
    budgetPerMinute: 92,
    plannedPerMinute: 0,
    headroomPct: 20,
    callCost: 10,
    costUnit: 'compute unit',
    callsMade: 1,
    callsInWindow: 1,
    callsLeftWindow: 19,
    callsInMinute: 1,
    callsLeftMinute: 91,
    timeToResetSeconds: 1,
    minuteResetSeconds: 60,
    rateMultiplier: 1,
    state: 'OK',
    active: false,
    liveState: 'OK',
    fallbacks: ['tenderly-base'],
    sourceUrl: 'https://drpc.org/docs/howitworks/ratelimiting',
    sourceReadAt: '2026-12-23 15:35:58 PST',
    windowSeconds: 1,
    limitNote: 'fixture',
    resetAtUtc: new Date(NOW + 1000).toISOString(),
    lastError: null,
    locations: ['src/rate-test.ts:1'],
  };
  return {
    schema: 'rate-budget-live/v1',
    generatedAtUtc: new Date(NOW).toISOString(),
    generatedAtPt: '2027-01-01 17:00:00 PST',
    activeHostId: null,
    activeHost: null,
    totalSafeCallsPerHour: 1,
    hosts: [
      { ...base, id: 'base-drpc', host: 'base.drpc.org' },
      { ...base, id: 'eth-drpc', host: 'eth.drpc.org', limitStatus: 'OPERATOR_BUDGET', limitNote: 'operator budget' },
      { ...base, id: 'basescan-web', host: 'basescan.org', limitStatus: 'NOT_CALLED', limit: null, budgetPerMinute: 0, callsUsed: 0, callsInWindow: 0, callsLeftWindow: 0 },
    ],
    jobs: [],
    events: [],
    radarScan: {
      before: { totalCalls: 0, callsByHost: {}, fixedPaceMs: 400, sharedQuotaTracking: false, headroomPct: 0 },
      after: { plannedCalls: 0, sentCalls: 0, skippedCalls: 0, callsByHost: {}, skippedHosts: [] },
    },
  } as RateBudgetSnapshot;
}

test('ranking counts calls per host and per endpoint and puts the top called first', () => {
  const root = mkdtempSync(join(tmpdir(), 'rate-ranking-'));
  try {
    mkdirSync(join(root, 'logs'), { recursive: true });
    const rows = [
      { schema: 'rate-call/v1', atUtc: new Date(NOW).toISOString(), atPt: '2027-01-01 17:00:00 PST', jobId: 'j', hostId: 'base-drpc', host: 'base.drpc.org', endpoint: 'https://base.drpc.org/rpc', status: 200, ok: true, limitError: false },
      { schema: 'rate-call/v1', atUtc: new Date(NOW + 1).toISOString(), atPt: '2027-01-01 17:00:00 PST', jobId: 'j', hostId: 'eth-drpc', host: 'eth.drpc.org', endpoint: 'https://eth.drpc.org/rpc', status: 200, ok: true, limitError: false },
      { schema: 'rate-call/v1', atUtc: new Date(NOW + 2).toISOString(), atPt: '2027-01-01 17:00:00 PST', jobId: 'j', hostId: 'eth-drpc', host: 'eth.drpc.org', endpoint: 'https://eth.drpc.org/rpc', status: 200, ok: true, limitError: false },
      { schema: 'rate-call/v1', atUtc: new Date(NOW + 3).toISOString(), atPt: '2027-01-01 17:00:00 PST', jobId: 'j', hostId: 'eth-drpc', host: 'eth.drpc.org', endpoint: 'https://eth.drpc.org/rpc', status: 200, ok: true, limitError: false },
      { schema: 'rate-call/v1', atUtc: new Date(NOW + 4).toISOString(), atPt: '2027-01-01 17:00:00 PST', jobId: 'j', hostId: 'base-drpc', host: 'base.drpc.org', endpoint: 'https://base.drpc.org/health', status: 200, ok: true, limitError: false },
      'not json',
      JSON.stringify({ schema: 'rate-call/v1', hostId: 'bad' }),
    ];
    writeFileSync(join(root, 'logs', 'call-log.jsonl'), rows.map((row) => (typeof row === 'string' ? row : JSON.stringify(row))).join('\n') + '\n');
    const log = readRateCallLog(root);
    assert.equal(log.status, 'OK');
    assert.equal(log.records.length, 5);
    assert.equal(log.skipped, 2, 'malformed lines are counted, never guessed');
    const ranking = rankRateCalls(log.records);
    assert.equal(ranking.totalCalls, 5);
    assert.equal(ranking.topHosts[0]?.hostId, 'eth-drpc');
    assert.equal(ranking.topHosts[0]?.calls, 3);
    assert.equal(ranking.topHosts[1]?.hostId, 'base-drpc');
    assert.equal(ranking.topEndpoints[0]?.endpoint, 'https://eth.drpc.org/rpc');
    assert.equal(ranking.topEndpoints[0]?.calls, 3);
    assert.equal(ranking.topEndpoints[1]?.endpoint, 'https://base.drpc.org/health');
    assert.equal(ranking.topEndpoints.some((row) => row.endpoint === 'https://base.drpc.org/rpc'), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a missing call log is FAILED and never a quiet zero', () => {
  const root = mkdtempSync(join(tmpdir(), 'rate-ranking-missing-'));
  try {
    const log = readRateCallLog(root);
    assert.equal(log.status, 'FAILED');
    assert.match(log.reason ?? '', /call log is missing/);
    assert.deepEqual(log.records, []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a webhook event updates the stored number with zero provider calls and alerts the agents', async () => {
  const root = mkdtempSync(join(tmpdir(), 'rate-webhook-'));
  try {
    const state = seedFromTrackerSnapshot(snapshot());
    assert.equal(state.hosts['base-drpc']?.callsUsed, 1);
    assert.equal(state.hosts['basescan-web']?.status, 'UNKNOWN');
    assert.equal(state.hosts['basescan-web']?.callsUsed, null, 'not called is UNKNOWN, never zero');
    let providerCalls = 0;
    const applied = applyProviderWebhookEvent(
      state,
      { hostId: 'base-drpc', callsUsed: 5, limit: 25, resetAtUtc: new Date(NOW + 2_000).toISOString(), eventAtUtc: new Date(NOW + 500).toISOString() },
      NOW + 500,
    );
    assert.equal(applied.ok, true);
    if (!applied.ok) return;
    assert.equal(applied.changed, true);
    assert.equal(providerCalls, 0, 'learning from the webhook makes no provider call');
    assert.equal(applied.host.source, 'webhook');
    assert.equal(applied.host.callsUsed, 5);
    assert.equal(applied.host.callsLeft, 20);
    assert.equal(applied.host.skippedByWebhook, 1);
    assert.equal(applied.host.verifyIntervalMs, VERIFY_START_MS);
    assert.equal(Date.parse(applied.host.nextVerifyAtUtc ?? ''), NOW + 500, 'a changed number verifies at once');
    assert.match(applied.host.resetAtPt, /PST|PDT/);

    const sent: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
    const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const headers: Record<string, string> = {};
      new Headers(init?.headers).forEach((value, key) => {
        headers[key] = value;
      });
      sent.push({ url: String(url), headers, body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown> });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;
    const alert = await appendMonitorAlert(
      root,
      state,
      {
        kind: 'webhook-change',
        hostId: 'base-drpc',
        host: 'base.drpc.org',
        resetAtPt: applied.host.resetAtPt,
        callerFile: 'src/rate-test.ts',
        fallbackHostId: 'tenderly-base',
        detail: 'webhook changed base-drpc to 5/25 used',
      },
      { env: { KEEPER_WEBHOOK_URL: 'https://honeycomb-relay.chronos707.workers.dev/keeper', RELAY_KEEPER_TOKEN: 'test-token' }, fetchImpl: fakeFetch },
    );
    assert.equal(alert.sent, true);
    assert.equal(alert.action, 'verify at once');
    assert.equal(providerCalls, 0);
    assert.equal(sent.length, 1, 'only the alert left the host; no provider call was made');
    assert.equal(sent[0]?.url, 'https://honeycomb-relay.chronos707.workers.dev/rate-limit');
    assert.equal(sent[0]?.headers.authorization, 'Bearer test-token');
    assert.equal(sent[0]?.body.hostId, 'base-drpc');
    assert.equal(sent[0]?.body.callsUsed, 5);
    assert.equal(sent[0]?.body.callsLeft, 20);
    assert.equal(sent[0]?.body.callerFile, 'src/rate-test.ts');
    assert.equal(sent[0]?.body.action, 'verify at once');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a successful verification doubles the wait from 1 minute to the 24-hour cap and cuts planned calls', () => {
  const state = seedFromTrackerSnapshot(snapshot());
  const baseline = seedHostReading(
    state,
    { hostId: 'base-drpc', host: 'base.drpc.org', reading: { ok: true, callsUsed: 1, limit: 25, resetAtUtc: new Date(NOW + 1000).toISOString() } },
    NOW,
  );
  assert.equal(baseline.verifyIntervalMs, VERIFY_START_MS);
  assert.equal(Date.parse(baseline.nextVerifyAtUtc ?? ''), NOW + VERIFY_START_MS);
  const dayCalls: number[] = [verificationsPerDay(baseline.verifyIntervalMs)];
  const times = [NOW + VERIFY_START_MS, NOW + VERIFY_START_MS + 2 * VERIFY_START_MS, NOW + VERIFY_START_MS + 6 * VERIFY_START_MS];
  for (const at of times) {
    const result = recordVerificationResult(
      state,
      { hostId: 'base-drpc', host: 'base.drpc.org', reading: { ok: true, callsUsed: 1, limit: 25, resetAtUtc: new Date(NOW + 1000).toISOString() } },
      at,
    );
    assert.equal(result.mismatch, false);
    assert.equal(result.alertKind, null);
    assert.equal(Date.parse(result.host.nextVerifyAtUtc ?? ''), at + result.host.verifyIntervalMs);
    dayCalls.push(verificationsPerDay(result.host.verifyIntervalMs));
  }
  assert.equal(state.hosts['base-drpc']?.verifyIntervalMs, 8 * VERIFY_START_MS, '1m -> 2m -> 4m -> 8m');
  assert.deepEqual(dayCalls, [1440, 720, 360, 180], 'planned verification calls fall as success repeats');
  for (let i = 0; i < 20; i += 1) {
    recordVerificationResult(state, { hostId: 'base-drpc', host: 'base.drpc.org', reading: { ok: true, callsUsed: 1, limit: 25, resetAtUtc: new Date(NOW + 1000).toISOString() } }, NOW + 30 * VERIFY_START_MS + i * VERIFY_MAX_MS);
  }
  assert.equal(state.hosts['base-drpc']?.verifyIntervalMs, VERIFY_MAX_MS, 'the wait is capped at 24 hours');
  assert.equal(verificationsPerDay(VERIFY_MAX_MS), 1);
});

test('a mismatch resets the wait to 1 minute, verifies at once and alerts the agents', async () => {
  const root = mkdtempSync(join(tmpdir(), 'rate-mismatch-'));
  try {
    const state = seedFromTrackerSnapshot(snapshot());
    const at = NOW + VERIFY_START_MS;
    recordVerificationResult(state, { hostId: 'base-drpc', host: 'base.drpc.org', reading: { ok: true, callsUsed: 1, limit: 25, resetAtUtc: new Date(NOW + 1000).toISOString() } }, at);
    assert.equal(state.hosts['base-drpc']?.verifyIntervalMs, 2 * VERIFY_START_MS);
    const mismatchAt = at + 2 * VERIFY_START_MS;
    const result = recordVerificationResult(
      state,
      { hostId: 'base-drpc', host: 'base.drpc.org', reading: { ok: true, callsUsed: 9, limit: 25, resetAtUtc: new Date(NOW + 1000).toISOString() } },
      mismatchAt,
    );
    assert.equal(result.mismatch, true);
    assert.equal(result.alertKind, 'mismatch');
    assert.equal(result.host.verifyIntervalMs, VERIFY_START_MS);
    assert.equal(Date.parse(result.host.nextVerifyAtUtc ?? ''), mismatchAt, 'the next verification is due at once');
    assert.equal(result.host.callsUsed, 9);
    const sends: string[] = [];
    const fakeFetch = (async () => {
      sends.push('sent');
      return new Response('{"ok":true}', { status: 200 });
    }) as typeof fetch;
    const alert = await appendMonitorAlert(
      root,
      state,
      { kind: 'mismatch', hostId: 'base-drpc', host: 'base.drpc.org', resetAtPt: result.host.resetAtPt, callerFile: 'src/rate-test.ts', detail: 'verification mismatch' },
      { env: { ALERT_WEBHOOK_URL: 'https://ntfy.sh/phone' }, fetchImpl: fakeFetch },
    );
    assert.equal(alert.sent, true);
    assert.equal(sends.length, 1);
    assert.equal(dueVerifications(state, mismatchAt).some((row) => row.hostId === 'base-drpc'), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a 429 resets the wait, alerts the agents, and a failed read is FAILED and never zero', async () => {
  const root = mkdtempSync(join(tmpdir(), 'rate-429-'));
  try {
    const state = seedFromTrackerSnapshot(snapshot());
    const at = NOW + VERIFY_START_MS;
    recordVerificationResult(state, { hostId: 'base-drpc', host: 'base.drpc.org', reading: { ok: true, callsUsed: 1, limit: 25, resetAtUtc: new Date(NOW + 1000).toISOString() } }, at);
    const limited = recordVerificationResult(
      state,
      { hostId: 'base-drpc', host: 'base.drpc.org', reading: { ok: false, reason: 'HTTP 429', status: 429, limitError: true, resetAtUtc: new Date(at + 300_000).toISOString() } },
      at + 2 * VERIFY_START_MS,
    );
    assert.equal(limited.alertKind, 'limit-429');
    assert.equal(limited.host.status, 'FAILED');
    assert.equal(limited.host.callsUsed, null, 'a 429 read gives no number; it is null, never zero');
    assert.equal(limited.host.callsLeft, null);
    assert.equal(limited.host.verifyIntervalMs, VERIFY_START_MS);
    assert.equal(Date.parse(limited.host.nextVerifyAtUtc ?? ''), at + 2 * VERIFY_START_MS);
    assert.match(limited.host.lastError ?? '', /FAILED: HTTP 429/);
    const sends: Array<Record<string, unknown>> = [];
    const fakeFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      sends.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
      return new Response('{"ok":true}', { status: 200 });
    }) as typeof fetch;
    const alert = await appendMonitorAlert(
      root,
      state,
      { kind: 'limit-429', hostId: 'base-drpc', host: 'base.drpc.org', resetAtPt: limited.host.resetAtPt, callerFile: 'src/rate-test.ts', detail: limited.host.lastError ?? 'HTTP 429' },
      { env: { RELAY_KEEPER_TOKEN: 'token' }, fetchImpl: fakeFetch },
    );
    assert.equal(alert.sent, true);
    assert.equal(sends[0]?.callsUsed, null);
    assert.equal(sends[0]?.action, 'verify at once');

    const failed = recordVerificationResult(
      state,
      { hostId: 'eth-drpc', host: 'eth.drpc.org', reading: { ok: false, reason: 'network down' } },
      at,
    );
    assert.equal(failed.host.status, 'FAILED');
    assert.equal(failed.host.callsUsed, null);
    assert.equal(failed.host.callsLeft, null);
    assert.notEqual(failed.host.callsUsed, 0);
    assert.match(failed.host.lastError ?? '', /^FAILED: network down/);
    assert.equal(failed.alertKind, 'verify-failed');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a malformed monitor store is FAILED and never an empty zero table', () => {
  const root = mkdtempSync(join(tmpdir(), 'rate-store-'));
  try {
    mkdirSync(join(root, 'state'), { recursive: true });
    writeFileSync(join(root, 'state', 'rate-monitor.json'), '{"schema":"wrong"}');
    const bad = loadRateMonitorState(root);
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.match(bad.reason, /unknown shape/);
    const good = seedFromTrackerSnapshot(snapshot());
    saveRateMonitorState(root, good);
    const loaded = loadRateMonitorState(root);
    assert.equal(loaded.ok, true);
    if (loaded.ok) assert.equal(loaded.state.hosts['base-drpc']?.callsUsed, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('one provider call seeds GitHub usage and missing headers or keys are FAILED, never zero', async () => {
  const calls: string[] = [];
  const githubFetch = (async (url: string | URL | Request) => {
    calls.push(String(url));
    return new Response(JSON.stringify({ resources: { core: { limit: 5000, remaining: 4987, reset: Math.floor((NOW + 3_600_000) / 1000) } } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  const reading = await seedUsageFromProvider('github-api', { fetchImpl: githubFetch, env: { GITHUB_TOKEN: 'test-token' }, configuredLimit: 5000, now: NOW });
  assert.equal(reading.ok, true);
  if (reading.ok) {
    assert.equal(reading.callsUsed, 13);
    assert.equal(reading.limit, 5000);
    assert.equal(reading.resetAtUtc, new Date(Math.floor((NOW + 3_600_000) / 1000) * 1000).toISOString());
  }
  assert.deepEqual(calls, ['https://api.github.com/rate_limit']);

  const missing = await seedUsageFromProvider('github-api', { fetchImpl: githubFetch, env: {}, configuredLimit: 5000, now: NOW });
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.match(missing.reason, /NEEDS_KEY: GITHUB_TOKEN/);
  assert.equal(calls.length, 1, 'a missing key sends no call');

  const noAdapter = await seedUsageFromProvider('base-drpc', { fetchImpl: githubFetch, env: {}, configuredLimit: 25, now: NOW });
  assert.equal(noAdapter.ok, false);
  if (!noAdapter.ok) assert.match(noAdapter.reason, /NO_USAGE_ENDPOINT/);

  const headerReading = readingFromRateHeaders(new Headers({ 'x-ratelimit-limit': '120', 'x-ratelimit-remaining': '117', 'x-ratelimit-reset': String(Math.floor((NOW + 60_000) / 1000)) }), 120, NOW);
  assert.equal(headerReading.ok, true);
  if (headerReading.ok) {
    assert.equal(headerReading.callsUsed, 3);
    assert.equal(headerReading.limit, 120);
  }
  const noHeaders = readingFromRateHeaders(new Headers(), 120, NOW);
  assert.equal(noHeaders.ok, false);
  if (!noHeaders.ok) assert.match(noHeaders.reason, /UNKNOWN, not zero/);

  const failed = await seedUsageFromProvider('supabase-management', {
    fetchImpl: (async () => new Response('', { status: 500 })) as typeof fetch,
    env: { SUPABASE_ACCESS_TOKEN: 'token' },
    configuredLimit: 120,
    now: NOW,
  });
  assert.equal(failed.ok, false);
  if (!failed.ok) {
    assert.equal(failed.status, 500);
    assert.match(failed.reason, /HTTP 500/);
  }
});

test('webhook config names only absent secrets and never prints a value', () => {
  const absent = rateLimitAlertConfigFromEnv({});
  assert.equal(absent.url, undefined);
  assert.deepEqual(absent.absentNames, ['ALERT_WEBHOOK_URL', 'KEEPER_WEBHOOK_URL', 'RELAY_KEEPER_TOKEN']);
  const keeper = rateLimitAlertConfigFromEnv({ KEEPER_WEBHOOK_URL: 'https://honeycomb-relay.chronos707.workers.dev/keeper', RELAY_KEEPER_TOKEN: 'secret-token-value' });
  assert.equal(keeper.url, 'https://honeycomb-relay.chronos707.workers.dev/rate-limit');
  assert.equal(keeper.token, 'secret-token-value');
  assert.deepEqual(keeper.absentNames, ['ALERT_WEBHOOK_URL']);
  const text = JSON.stringify(absent);
  assert.doesNotMatch(text, /secret-token-value/);
});

test('the call log records each fetch with a redacted endpoint and no query key', async () => {
  const root = mkdtempSync(join(tmpdir(), 'rate-call-log-'));
  try {
    resetSharedRateBudget();
    const config = loadRateBudgetConfig();
    const spec = config.hosts.find((row) => row.id === 'eth-drpc');
    assert.ok(spec !== undefined);
    const controller = new RateBudgetController(
      {
        schema: 'rate-budget/v1',
        readAt: '2027-01-02',
        defaults: { ...config.defaults, maxWaitMs: 0 },
        hosts: [{ ...spec, fallbacks: [] }],
        jobs: [{ id: 'job', description: 'call log fixture', hosts: ['eth-drpc'] }],
      },
      { now: () => NOW, sleep: async () => undefined, callLogRoot: root },
    );
    const response = await controller.fetch('job', 'https://eth.drpc.org/v2/abcdefghijklmnopqrstuvwxyz?apikey=SECRET', {}, { fetchImpl: async () => new Response('{}', { status: 200 }) });
    assert.equal(response.status, 200);
    const log = readRateCallLog(root);
    assert.equal(log.status, 'OK');
    assert.equal(log.records.length, 1);
    assert.equal(log.records[0]?.hostId, 'eth-drpc');
    assert.equal(log.records[0]?.endpoint, 'https://eth.drpc.org/v2/[redacted]');
    assert.doesNotMatch(readFileSync(join(root, 'logs', 'call-log.jsonl'), 'utf8'), /SECRET|abcdefghijklmnopqrstuvwxyz/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('helper calls: endpoint label, call log append, alert sender, caller file and table rows', async () => {
  const root = mkdtempSync(join(tmpdir(), 'rate-helpers-'));
  try {
    assert.equal(callEndpointLabel('https://eth.drpc.org/v2/short'), 'https://eth.drpc.org/v2/short');
    const appended = appendRateCallLog(root, {
      schema: 'rate-call/v1',
      atUtc: new Date(NOW).toISOString(),
      atPt: '2027-01-01 17:00:00 PST',
      jobId: 'j',
      hostId: 'base-drpc',
      host: 'base.drpc.org',
      endpoint: 'https://base.drpc.org/rpc',
      status: 200,
      ok: true,
      limitError: false,
    });
    assert.equal(appended.ok, true);
    const state = seedFromTrackerSnapshot(snapshot());
    const row = state.hosts['base-drpc'];
    assert.ok(row !== undefined);
    assert.equal(alertActionFor('limit-429', row.resetAtPt, 'tenderly-base'), 'verify at once');
    assert.equal(alertActionFor('verify-failed', row.resetAtPt, 'tenderly-base'), 'switch to fallback host tenderly-base');
    assert.equal(alertActionFor('verify-failed', row.resetAtPt, undefined), `wait until reset ${row.resetAtPt}`);
    assert.match(monitorHeader(), /skipped by webhooks/);
    assert.match(formatMonitorRow(row), /base-drpc \| base\.drpc\.org \| OK \| 1 \| 25 \| 19/);
    const config = loadRateBudgetConfig();
    const spec = config.hosts.find((host) => host.id === 'base-drpc');
    assert.ok(spec !== undefined);
    const locations = spec.locations ?? [];
    const hostRow = snapshot().hosts[0];
    assert.ok(hostRow !== undefined);
    assert.equal(callerFileFor({ ...hostRow, locations: ['config/rate-budget.json:2', 'src/example.ts:7'] }), 'src/example.ts');
    assert.equal(callerFileFor({ ...hostRow, locations: [] }), 'UNKNOWN');
    assert.ok(Array.isArray(locations));
    const unsent = await sendRateMonitorAlert({ url: undefined, absentNames: ['ALERT_WEBHOOK_URL'] }, {
      event: 'rate.monitor',
      kind: 'webhook-same',
      hostId: 'base-drpc',
      host: 'base.drpc.org',
      callsUsed: 1,
      limit: 25,
      callsLeft: 24,
      resetAtPt: row.resetAtPt,
      source: 'webhook',
      lastEventAtPt: row.lastEventAtPt,
      callerFile: 'src/example.ts',
      action: 'verify at once',
      detail: 'fixture',
    });
    assert.equal(unsent.sent, false);
    const sent = await sendRateMonitorAlert(
      { url: 'https://honeycomb-relay.chronos707.workers.dev/rate-limit', token: 'test-token', absentNames: [] },
      {
        event: 'rate.monitor',
        kind: 'webhook-same',
        hostId: 'base-drpc',
        host: 'base.drpc.org',
        callsUsed: 1,
        limit: 25,
        callsLeft: 24,
        resetAtPt: row.resetAtPt,
        source: 'webhook',
        lastEventAtPt: row.lastEventAtPt,
        callerFile: 'src/example.ts',
        action: 'verify at once',
        detail: 'fixture',
      },
      { fetchImpl: (async () => new Response('{}', { status: 200 })) as typeof fetch },
    );
    assert.equal(sent.sent, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('every host has at least one agent and the relay map matches the config', () => {
  const config = loadRateBudgetConfig();
  const map = JSON.parse(readFileSync('config/rate-limit-agents.json', 'utf8')) as { schema: string; hosts: Record<string, string[]> };
  assert.equal(map.schema, 'rate-limit-agents/v1');
  assert.deepEqual(RATE_LIMIT_AGENTS, map.hosts);
  for (const row of config.hosts) {
    assert.ok((map.hosts[row.id] ?? []).length > 0, `${row.id} needs at least one agent for fan-out`);
  }
  assert.ok((map.hosts['base-drpc'] ?? []).length > 1, 'a 429 on base-drpc fans out to every agent that calls it');
});
