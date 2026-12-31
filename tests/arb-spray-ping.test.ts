// PURPOSE: Test file that checks arb spray ping.test for aave-keeper-base.
/**
 * Repeat ping tracker (src/arb-spray-ping.ts) and its read-only CLI wiring.
 *
 * Each rule has its own named test: required tracked-opportunity fields and id,
 * measured break-even thresholds with source/read time/sample count, named
 * steady interval, stop at the moment net closes, failed read never zero,
 * first rate-limit backoff, durable data/ log upsert, and read-only CLI shape.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { dualTime } from '../src/clock.js';
import {
  aboveBreakEven,
  breakEvenThresholdFor,
  createPingLog,
  failedSample,
  formatOpportunityPing,
  isRateLimitError,
  MEASURED_BREAK_EVEN_THRESHOLDS,
  opportunityId,
  pingModeForDirection,
  REPEAT_PING_INTERVAL_LABEL,
  REPEAT_PING_INTERVAL_MS,
  REPEAT_PING_LOG_FILE,
  REPEAT_PING_RATE_BUDGET_JOB,
  REPEAT_PING_RATE_LIMIT_BACKOFF_MS,
  runInitialScanWithRateLimitBackoff,
  trackArbSprayOpportunity,
  upsertPingLog,
  type OpportunitySample,
  type OpportunitySampleOk,
  type PingLogFile,
  type TrackedOpportunity,
} from '../src/arb-spray-ping.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');
const T0 = Date.UTC(2026, 11, 27, 22, 0, 0); // 2:00 PM PST
const T1 = T0 + 60_000;
const T2 = T0 + 120_000;
const T3 = T0 + 180_000;

function sampleAt(ms: number, overrides: Partial<OpportunitySampleOk> = {}): OpportunitySampleOk {
  const stamp = dualTime(ms);
  return {
    ok: true,
    chain: 'base',
    route: 'base-weth-usdc|ethereum-uniswap-v3-weth-usdc-500->base-aerodrome-slipstream-weth-usdc',
    sizeUsd: 100,
    grossGapUsd: 0.5,
    netUsd: 0.05,
    block: '26725000',
    source: 'test scanner arbOpportunitySource at block 26725000',
    readAtUtc: stamp.utc,
    readAtLosAngeles: stamp.losAngeles,
    sampleCount: 1,
    ...overrides,
  };
}

function depsFor(sequence: OpportunitySample[]): {
  lines: string[];
  logs: PingLogFile[];
  sleeps: number[];
  readonly calls: number;
  deps: Parameters<typeof trackArbSprayOpportunity>[1];
} {
  const lines: string[] = [];
  const logs: PingLogFile[] = [];
  const sleeps: number[] = [];
  let calls = 0;
  const deps: Parameters<typeof trackArbSprayOpportunity>[1] = {
    freshSample: async () => {
      const next = sequence[calls];
      calls += 1;
      if (next === undefined) throw new Error('test sequence exhausted');
      return next;
    },
    writeLog: (log) => {
      logs.push(log);
    },
    onLine: (line) => {
      lines.push(line);
    },
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    now: () => T0,
  };
  return {
    lines,
    logs,
    sleeps,
    get calls() {
      return calls;
    },
    deps,
  };
}

test('ping: an above-threshold route records one tracked opportunity with an id and every required field', async () => {
  const initial = sampleAt(T0);
  const closing = sampleAt(T1, { grossGapUsd: 0.45, netUsd: -0.01, block: '26725001' });
  const runner = depsFor([closing]);
  const result = await trackArbSprayOpportunity(initial, runner.deps);
  const opportunity = result.opportunity;
  assert.equal(opportunity.id, opportunityId(initial.chain, initial.route, 100));
  assert.match(opportunity.id, /^opp-base-100-[0-9a-f]{8}$/);
  assert.equal(opportunity.chain, 'base');
  assert.equal(opportunity.route, initial.route);
  assert.equal(opportunity.sizeUsd, 100);
  assert.equal(opportunity.grossGapUsd, 0.5);
  assert.equal(opportunity.netUsd, 0.05);
  assert.equal(opportunity.block, '26725000');
  assert.equal(opportunity.firstSeenAtUtc, initial.readAtUtc);
  assert.equal(opportunity.firstSeenAtLosAngeles, initial.readAtLosAngeles);
  assert.match(opportunity.firstSeenAtLosAngeles, /PST$/);
  assert.equal(opportunity.threshold.gapUsd, 0.41767935);
  assert.equal(opportunity.threshold.source.includes('data/arb-spray-measurement-2026-12-27.json'), true);
  assert.equal(opportunity.threshold.readAtLosAngeles, '2026-12-27 02:05 PM PST');
  assert.equal(opportunity.threshold.sampleCount, 3);
  assert.equal(opportunity.pingTimes.length, 2);
  assert.deepEqual(opportunity.pingTimes[0], { atUtc: initial.readAtUtc, atLosAngeles: initial.readAtLosAngeles });
  assert.deepEqual(opportunity.pingTimes[1], { atUtc: closing.readAtUtc, atLosAngeles: closing.readAtLosAngeles });
  assert.equal(opportunity.pings[0]?.status, 'ABOVE_BREAK_EVEN');
  assert.equal(opportunity.pings[0]?.source, initial.source);
  assert.equal(opportunity.pings[0]?.sampleCount, 1);
  assert.equal(opportunity.pings[0]?.readAtLosAngeles, initial.readAtLosAngeles);
  assert.equal(result.log.opportunities.length, 1);
  assert.equal(runner.logs.at(-1)?.opportunities[0]?.id, opportunity.id);
  assert.match(runner.lines[0] ?? '', /Ping 1 for opportunity opp-base-100-/);
  assert.match(runner.lines[0] ?? '', /OPEN above break-even/);
  assert.match(runner.lines[0] ?? '', /02:00 PM PST/);
});

test('ping: measured break-even thresholds carry source, California read time and sample count; below threshold is not an opportunity', () => {
  assert.equal(MEASURED_BREAK_EVEN_THRESHOLDS.length, 4);
  for (const row of MEASURED_BREAK_EVEN_THRESHOLDS) {
    assert.equal(row.source.includes('data/arb-spray-measurement-2026-12-27.json'), true);
    assert.equal(row.readAtLosAngeles, '2026-12-27 02:05 PM PST');
    assert.equal(row.sampleCount === 3 || row.sampleCount === 6, true);
    assert.equal(Number.isFinite(row.gapUsd) && row.gapUsd > 0, true);
  }
  assert.equal(breakEvenThresholdFor(100, 'quote-only')?.gapUsd, 0.41767935);
  assert.equal(breakEvenThresholdFor(100, 'executable')?.gapUsd, 0.71448303);
  assert.equal(breakEvenThresholdFor(1000, 'quote-only')?.gapUsd, 4.14044666);
  assert.equal(breakEvenThresholdFor(1000, 'executable')?.gapUsd, 7.01215001);
  assert.equal(breakEvenThresholdFor(500, 'quote-only'), undefined);
  assert.equal(pingModeForDirection('Uniswap V3 500 -> Slipstream tick 100'), 'quote-only');
  assert.equal(pingModeForDirection('Uniswap V3 3000 -> Uniswap V3 500'), 'executable');
  const belowGap = aboveBreakEven({ sizeUsd: 100, route: 'base-aerodrome-slipstream', grossGapUsd: 0.4, netUsd: 0.05 });
  assert.equal(belowGap.ok, false);
  assert.match(belowGap.reason, /below break-even/);
  const belowNet = aboveBreakEven({ sizeUsd: 100, route: 'base-aerodrome-slipstream', grossGapUsd: 0.6, netUsd: 0 });
  assert.equal(belowNet.ok, false);
  const real = aboveBreakEven({ sizeUsd: 1000, route: 'ethereum-uniswap-v3-weth-usdc-500', grossGapUsd: 7.1, netUsd: 0.08 });
  assert.equal(real.ok, true);
  assert.equal(real.threshold?.sampleCount, 6);
  const unknown = aboveBreakEven({ sizeUsd: 500, route: 'base-aerodrome-slipstream', grossGapUsd: 5, netUsd: 0.5 });
  assert.equal(unknown.ok, false);
  assert.match(unknown.reason, /FAILED no measured break-even threshold/);
});

test('ping: pings the same opportunity on the named steady interval, not a scattered magic number', async () => {
  const runner = depsFor([sampleAt(T1), sampleAt(T2), sampleAt(T3, { netUsd: -0.01 })]);
  assert.equal(REPEAT_PING_INTERVAL_MS, 60_000);
  assert.equal(REPEAT_PING_INTERVAL_LABEL, '60 seconds');
  const result = await trackArbSprayOpportunity(sampleAt(T0), runner.deps);
  assert.deepEqual(runner.sleeps, [
    REPEAT_PING_INTERVAL_MS,
    REPEAT_PING_INTERVAL_MS,
    REPEAT_PING_INTERVAL_MS,
  ]);
  assert.equal(result.opportunity.pings.length, 4);
  assert.equal(runner.calls, 3);
  assert.equal(new Set(result.opportunity.pings.map((ping) => ping.atUtc)).size, 4);
});

test('ping: stops at that moment when net closes below break-even and records the gap-closed time', async () => {
  const closing = sampleAt(T2, { grossGapUsd: 0.45, netUsd: -0.01, block: '26725002' });
  const runner = depsFor([sampleAt(T1), closing, sampleAt(T3)]);
  const result = await trackArbSprayOpportunity(sampleAt(T0), runner.deps);
  const opportunity = result.opportunity;
  assert.equal(runner.calls, 2, 'no ping runs after the closing ping');
  assert.equal(opportunity.stopped, 'gap_closed');
  assert.equal(opportunity.gapClosedAtUtc, closing.readAtUtc);
  assert.equal(opportunity.gapClosedAtLosAngeles, closing.readAtLosAngeles);
  assert.equal(opportunity.pings.length, 3);
  assert.equal(opportunity.pings[2]?.status, 'CLOSED');
  assert.equal(opportunity.pings[2]?.netUsd, -0.01);
  assert.equal(opportunity.pingTimes.at(-1)?.atLosAngeles, closing.readAtLosAngeles);
  assert.match(runner.lines.at(-1) ?? '', /CLOSED/);
  assert.match(runner.lines.at(-1) ?? '', /net after fees and gas \$-0\.01000000/);
  assert.match(runner.lines.at(-1) ?? '', /gap closed at 2026-12-27 02:02 PM PST/);
  assert.equal(result.log.opportunities[0]?.gapClosedAtLosAngeles, closing.readAtLosAngeles);
});

test('ping: a failed read is recorded as FAILED with null numbers, never zero, and stops with no gap-closed time', async () => {
  const failure = failedSample({ reason: 'RPC timeout after 30000 ms', source: 'test rpc url', readAtMs: T1, sampleCount: 1 });
  const runner = depsFor([failure]);
  const result = await trackArbSprayOpportunity(sampleAt(T0), runner.deps);
  const opportunity = result.opportunity;
  const ping = opportunity.pings.at(-1);
  assert.equal(opportunity.stopped, 'read_failed');
  assert.equal(opportunity.gapClosedAtUtc, null);
  assert.equal(opportunity.gapClosedAtLosAngeles, null);
  assert.equal(ping?.status, 'FAILED');
  assert.equal(ping?.grossGapUsd, null);
  assert.equal(ping?.netUsd, null);
  assert.equal(ping?.block, null);
  assert.equal(ping?.reason, 'RPC timeout after 30000 ms');
  assert.equal(ping?.source, 'test rpc url');
  assert.equal(ping?.sampleCount, 1);
  assert.equal(formatOpportunityPing(opportunity.id, ping!).includes('FAILED'), true);
  assert.match(runner.lines.at(-1) ?? '', /never zero|no zero was assumed/);
  const logged = runner.logs.at(-1)?.opportunities[0]?.pings.at(-1);
  assert.equal(logged?.status, 'FAILED');
  assert.equal(logged?.netUsd, null);
});

test('ping: backs off once at the first rate-limit error, records it FAILED, then continues and closes', async () => {
  assert.equal(isRateLimitError(new Error('HTTP 429 Too Many Requests')), true);
  assert.equal(isRateLimitError('rate limit exceeded'), true);
  assert.equal(isRateLimitError(new Error('ordinary timeout')), false);
  const limited = failedSample({ reason: 'HTTP 429 Too Many Requests', readAtMs: T1, rateLimited: true });
  const runner = depsFor([limited, sampleAt(T2), sampleAt(T3, { netUsd: -0.02 })]);
  const result = await trackArbSprayOpportunity(sampleAt(T0), runner.deps);
  assert.deepEqual(runner.sleeps, [
    REPEAT_PING_INTERVAL_MS,
    REPEAT_PING_RATE_LIMIT_BACKOFF_MS,
    REPEAT_PING_INTERVAL_MS,
  ]);
  assert.equal(REPEAT_PING_RATE_LIMIT_BACKOFF_MS, 300_000);
  assert.equal(result.opportunity.pings.length, 4);
  assert.equal(result.opportunity.pings[1]?.status, 'FAILED');
  assert.equal(result.opportunity.pings[1]?.netUsd, null);
  assert.equal(result.opportunity.pings[2]?.status, 'ABOVE_BREAK_EVEN');
  assert.equal(result.opportunity.pings[3]?.status, 'CLOSED');
  assert.equal(result.opportunity.stopped, 'gap_closed');
  assert.match(runner.lines[1] ?? '', /429|Too Many Requests/);
  assert.equal(runner.logs.some((log) => log.opportunities[0]?.pings.some((ping) => ping.status === 'FAILED' && ping.netUsd === null)), true);
});

test('ping: the initial scan uses the shared host rate budget and backs off once on its first rate-limit error', async () => {
  assert.equal(REPEAT_PING_RATE_BUDGET_JOB, 'spray-ping');
  const limited = failedSample({ reason: 'HTTP 429 Too Many Requests', readAtMs: T0, rateLimited: true, source: 'base-rpc.publicnode.com' });
  const calls: string[] = [];
  const sleeps: number[] = [];
  const lines: string[] = [];
  const state = { backoffUsed: false };
  const result = await runInitialScanWithRateLimitBackoff(
    async () => {
      calls.push('scan');
      if (calls.length === 1) return { ok: false as const, sample: limited };
      return { ok: true as const, value: 'rows' };
    },
    {
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      onLine: (line) => {
        lines.push(line);
      },
    },
    state,
  );
  assert.equal(REPEAT_PING_RATE_LIMIT_BACKOFF_MS, 300_000);
  assert.deepEqual(sleeps, [REPEAT_PING_RATE_LIMIT_BACKOFF_MS]);
  assert.deepEqual(calls, ['scan', 'scan']);
  assert.equal(result.step.ok, true);
  assert.equal(result.backedOff, true);
  assert.equal(state.backoffUsed, true);
  assert.match(lines[0] ?? '', /rate limit/i);
  assert.match(lines[0] ?? '', /FAILED/);
  assert.match(lines[0] ?? '', /no zero was assumed/);
  assert.match(lines[0] ?? '', /300000 ms/);

  const retrySleeps: number[] = [];
  const second = await runInitialScanWithRateLimitBackoff(
    async () => ({ ok: false as const, sample: limited }),
    {
      sleep: async (ms) => {
        retrySleeps.push(ms);
      },
    },
    { backoffUsed: false },
  );
  assert.deepEqual(retrySleeps, [REPEAT_PING_RATE_LIMIT_BACKOFF_MS]);
  assert.equal(second.step.ok, false);
  if (!second.step.ok) {
    assert.equal(second.step.sample.ok, false);
  }

  const laterSleeps: number[] = [];
  const later = await runInitialScanWithRateLimitBackoff(
    async () => ({ ok: false as const, sample: limited }),
    {
      sleep: async (ms) => {
        laterSleeps.push(ms);
      },
    },
    state,
  );
  assert.deepEqual(laterSleeps, []);
  assert.equal(later.backedOff, false);

  const script = read('scripts/arb-spray-ping.ts');
  assert.match(script, /import \{ budgetedFetch \} from '\.\.\/src\/rate-budget\.js';/);
  assert.match(script, /budgetedFetch\(REPEAT_PING_RATE_BUDGET_JOB, url, init\)/);
  assert.match(script, /fetchFn: budgetedViemFetch as typeof fetch/);
  assert.match(script, /runInitialScanWithRateLimitBackoff/);
  const config = JSON.parse(read('config/rate-budget.json')) as { jobs: Array<{ id: string; hosts: string[] }> };
  const job = config.jobs.find((row) => row.id === REPEAT_PING_RATE_BUDGET_JOB);
  assert.ok(job !== undefined, 'config/rate-budget.json needs the spray-ping job');
  for (const host of ['publicnode-eth', 'publicnode-base', 'official-arbitrum']) {
    assert.equal(job.hosts.includes(host), true, `spray-ping job needs host ${host}`);
  }
});

test('ping: the durable log under data/ upserts one tracked opportunity by id without duplicating it', () => {
  assert.equal(REPEAT_PING_LOG_FILE, 'data/arb-spray-pings.json');
  const log = createPingLog();
  assert.equal(log.logFile, REPEAT_PING_LOG_FILE);
  assert.equal(log.intervalMs, REPEAT_PING_INTERVAL_MS);
  assert.equal(log.rateLimitBackoffMs, REPEAT_PING_RATE_LIMIT_BACKOFF_MS);
  assert.equal(log.readOnly, true);
  const base: TrackedOpportunity = {
    id: opportunityId('base', 'route-a', 100),
    chain: 'base',
    route: 'route-a',
    sizeUsd: 100,
    grossGapUsd: 0.5,
    netUsd: 0.05,
    block: '1',
    source: 's',
    readAtLosAngeles: '2026-12-27 02:00:00 PM PST',
    sampleCount: 1,
    firstSeenAtUtc: 'u',
    firstSeenAtLosAngeles: 'l',
    threshold: MEASURED_BREAK_EVEN_THRESHOLDS[0]!,
    pingTimes: [],
    pings: [],
    gapClosedAtUtc: null,
    gapClosedAtLosAngeles: null,
    stopped: null,
  };
  const once = upsertPingLog(log, base);
  const twice = upsertPingLog(once, { ...base, netUsd: 0.07 });
  assert.equal(twice.opportunities.length, 1);
  assert.equal(twice.opportunities[0]?.netUsd, 0.07);
  const other = upsertPingLog(twice, { ...base, id: opportunityId('base', 'route-b', 100), route: 'route-b' });
  assert.equal(other.opportunities.length, 2);
  assert.equal(other.opportunities[0]!.id.localeCompare(other.opportunities[1]!.id) < 0, true);
});

test('ping: CLI wiring is read-only, uses the named interval and data/ log, and prints one California-time line per ping', () => {
  const script = read('scripts/arb-spray-ping.ts');
  const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
  assert.equal(pkg.scripts['spray:ping'], 'tsx scripts/arb-spray-ping.ts');
  assert.match(script, /arbOpportunitySource/);
  assert.match(script, /createEvmQuoteFn/);
  assert.match(script, /trackArbSprayOpportunity/);
  assert.match(script, /REPEAT_PING_INTERVAL_MS/);
  assert.match(script, /REPEAT_PING_LOG_FILE/);
  assert.match(script, /read-only: nothing is signed or sent/);
  assert.match(script, /onLine: \(line\) => console\.log\(line\)/);
  assert.match(script, /FAILED/);
  assert.doesNotMatch(script, /resolveSigner|privateKey|sendTransaction|writeContract|walletClient|loadEnvLayers/);
  assert.equal(REPEAT_PING_LOG_FILE.startsWith('data/'), true);
});
