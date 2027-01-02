// PURPOSE: Test file that checks rate budget.test for aave-keeper-base.
/**
 * Rules for the one shared rate budget: over budget refused, headroom crossed
 * refused, fallback taken before the limit, a limit error backs off and cuts
 * the rate, and a failed host is skipped. Offline: every clock, sleep and fetch
 * is a double.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  RateBudgetController,
  RateBudgetRefusal,
  buildRateBypassRegister,
  checkRateBudgetBypass,
  checkRateBudgetLocations,
  listRateCodebaseFiles,
  loadRateBudgetLocations,
  loadRateBypassRegister,
  rateBudgetUsageRows,
  scanDirectOutboundCallSites,
  scanHostLocations,
  syncRateBudgetLocations,
  writeRateBudgetUsageToSupabase,
  type RateBypassRegister,
  allowedCallsPerMinute,
  allowedWindowCalls,
  allowedWindowUnits,
  budgetedFetch,
  hasUsableLimit,
  loadRateBudgetConfig,
  radarScanCost,
  readRateBudgetRecord,
  resetSharedRateBudget,
  safeCallsPerHour,
  schedulePerMinute,
  sharedRateBudget,
  validateRateBudgetConfig,
  writeRateBudgetRecord,
  type RateBudgetConfig,
  type RateHost,
} from '../src/rate-budget.js';

const NOW = 1_800_000_000_000;

function host(overrides: Partial<RateHost> & Pick<RateHost, 'id' | 'host'>): RateHost {
  return {
    calledFor: 'test fixture reads',
    kind: 'rpc',
    limit: 5,
    unit: 'calls per minute',
    windowSeconds: 60,
    limitStatus: 'OK',
    limitNote: 'fixture limit',
    sourceUrl: 'https://example.test/limits',
    sourceReadAt: '2026-12-26 12:00:00 PST',
    headroomPct: 20,
    budgetPerMinute: 4,
    callCost: 1,
    costUnit: 'call',
    liveState: 'OK test fixture',
    fallbacks: [],
    ...overrides,
  };
}

function fixture(hosts: RateHost[], jobs: RateBudgetConfig['jobs'], defaults: Partial<RateBudgetConfig['defaults']> = {}): RateBudgetConfig {
  return {
    schema: 'rate-budget/v1',
    readAt: '2026-12-26',
    defaults: {
      headroomPct: 20,
      limitErrorBackoffMs: 60_000,
      downBackoffMs: 60_000,
      minRateMultiplier: 0.125,
      maxWaitMs: 0,
      ...defaults,
    },
    hosts,
    jobs,
  };
}

function clock(): { now: () => number; sleep: (ms: number) => Promise<void>; advance: (ms: number) => void; waits: number[] } {
  let at = NOW;
  const waits: number[] = [];
  return {
    now: () => at,
    sleep: async (ms: number) => {
      waits.push(ms);
      at += ms;
    },
    advance: (ms: number) => {
      at += ms;
    },
    waits,
  };
}

test('the repository host table has a source and read time for every row and never guesses a missing limit', () => {
  const config = loadRateBudgetConfig();
  assert.deepEqual(validateRateBudgetConfig(config), []);
  assert.ok(config.hosts.length >= 45, `expected every host family, got ${config.hosts.length}`);
  for (const row of config.hosts) {
    assert.match(row.sourceUrl, /^https:\/\//, `${row.id} needs a vendor source URL`);
    assert.ok(row.sourceReadAt.length >= 10, `${row.id} needs a source read time`);
    if (row.limitStatus === 'FAILED' || row.limitStatus === 'NOT_CALLED') {
      assert.equal(row.limit, null, `${row.id}: a missing or not-called limit is null, never guessed`);
      assert.equal(row.budgetPerMinute, 0, `${row.id}: a missing or not-called limit gets no budget`);
    } else {
      assert.ok(typeof row.limit === 'number' && row.limit > 0, `${row.id}: ${row.limitStatus} limit is numeric`);
      const cap = Math.max(allowedCallsPerMinute(row), allowedWindowCalls(row) >= 1 ? 1 : 0);
      assert.ok(row.budgetPerMinute <= cap + 1e-9, `${row.id}: budget stays under the headroom cap`);
      if (row.limitStatus === 'OPERATOR_BUDGET') assert.match(row.limitNote, /operator/i, `${row.id}: an operator budget must be labelled as an operator budget`);
    }
  }
  const ids = new Set(config.hosts.map((row) => row.id));
  for (const needed of ['base-drpc', 'eth-drpc', 'etherscan-v2', 'supabase-rest', 'coinmarketcap', 'coindesk', 'oneinch', 'uniswap-trading', 'alchemy-rpc', 'jupiter-v1']) {
    assert.ok(ids.has(needed), `host table must include ${needed}`);
  }
  const unlisted = config.hosts.find((row) => row.id === 'publicnode-eth');
  assert.equal(unlisted?.limitStatus, 'OPERATOR_BUDGET');
  assert.ok((unlisted?.limit ?? 0) > 0 && /operator budget/i.test(unlisted?.limitNote ?? ''));
  assert.equal(config.hosts.filter((row) => row.limitStatus === 'FAILED').length, 0, 'no FAILED-limit row remains in the repo table');
  const g = config.hosts.find((row) => row.id === 'github-api');
  assert.ok((g?.limit ?? 0) > 0 && /hour/.test(g?.unit ?? ''), 'GitHub API has its documented per-hour limit');
});

test('every host carries a vendor doc URL, read time and proof for any non-vendor row', () => {
  const config = loadRateBudgetConfig();
  for (const row of config.hosts) {
    assert.match(row.sourceUrl, /^https:\/\//, `${row.id} needs a vendor doc URL`);
    assert.match(row.sourceReadAt, /^2026-\d\d-\d\d( \d\d:\d\d(:\d\d)? PST)?$/, `${row.id} needs a California read time`);
    if (row.limitStatus === 'OPERATOR_BUDGET' || row.limitStatus === 'NOT_CALLED') {
      assert.ok(Array.isArray(row.docCheck) && row.docCheck.length > 0, `${row.id}: ${row.limitStatus} needs at least one doc check entry`);
      for (const entry of row.docCheck ?? []) {
        assert.match(entry.url, /^https:\/\//, `${row.id}: doc check entry needs an https URL`);
        assert.ok(entry.readAtPt.trim().length >= 10, `${row.id}: doc check entry needs a California read time`);
        assert.ok(entry.says.trim().length >= 10, `${row.id}: doc check entry needs what the page says`);
      }
    }
    if (row.limitStatus === 'OK' && row.id !== 'alchemy-rpc' && row.id !== 'etherscan-v2' && row.id !== 'oneinch' && row.id !== 'coinmarketcap' && row.id !== 'supabase-management' && row.id !== 'openrouter' && row.id !== 'github-api' && row.id !== 'alchemy-prices' && row.id !== 'uniswap-trading' && row.id !== 'jupiter-v1' && row.id !== 'jupiter-v2' && row.id !== 'solana-mainnet' && row.id !== 'solana-beta' && row.id !== 'telegram' && !/^(?:base|eth|arbitrum)-drpc$|^tenderly-|^flashbots-eth$|^blocktailor-eth$|^tatum-base$|^blockmachine-base$|^blockreq-base$/.test(row.id)) {
      assert.ok(Array.isArray(row.docCheck) && row.docCheck.length > 0, `${row.id}: a newly documented vendor limit needs its doc check entry`);
    }
  }
});

test('a vendor number changed without its doc citation is refused', () => {
  const config = loadRateBudgetConfig();
  const flattened = structuredClone(config);
  const row = flattened.hosts.find((entry) => entry.id === 'flashbots-relay');
  assert.ok(row !== undefined);
  row.limit = 9999;
  row.sourceUrl = '';
  const errors = validateRateBudgetConfig(flattened);
  assert.ok(errors.some((error) => /flashbots-relay: limit source URL is missing/.test(error)), 'a changed vendor number with no doc URL must fail validation');
  const noReadTime = structuredClone(config);
  const row2 = noReadTime.hosts.find((entry) => entry.id === 'cloudflare-api');
  assert.ok(row2 !== undefined);
  row2.sourceReadAt = '';
  assert.ok(validateRateBudgetConfig(noReadTime).some((error) => /cloudflare-api: limit source read time is missing/.test(error)));
  const noProof = structuredClone(config);
  const row3 = noProof.hosts.find((entry) => entry.id === 'publicnode-eth');
  assert.ok(row3 !== undefined);
  row3.docCheck = [];
  assert.ok(validateRateBudgetConfig(noProof).some((error) => /publicnode-eth: OPERATOR_BUDGET row needs at least one doc check entry as proof/.test(error)));
  assert.deepEqual(validateRateBudgetConfig(config), [], 'the real table passes');
});

test('the nine newly documented vendor limits use the vendor numbers with headroom', () => {
  const config = loadRateBudgetConfig();
  const limits: Record<string, { status: string; limit: number; unit: RegExp; budget: number; daily?: number }> = {
    '1rpc-base': { status: 'OK', limit: 200, unit: /per day/i, budget: 1, daily: 200 },
    '1rpc-eth': { status: 'OK', limit: 200, unit: /per day/i, budget: 1, daily: 200 },
    'flashbots-relay': { status: 'OK', limit: 10000, unit: /per second/i, budget: 480000 },
    'titan-relay': { status: 'OK', limit: 50, unit: /per second/i, budget: 2400 },
    'workers-relay': { status: 'OK', limit: 100000, unit: /per day/i, budget: 55, daily: 100000 },
    'workers-cloud-brain': { status: 'OK', limit: 100000, unit: /per day/i, budget: 55, daily: 100000 },
    'cloudflare-api': { status: 'OK', limit: 1200, unit: /5 minutes/i, budget: 192 },
    pollinations: { status: 'OK', limit: 1, unit: /45 seconds/i, budget: 1, daily: 100 },
    ntfy: { status: 'OK', limit: 1, unit: /5 seconds/i, budget: 9, daily: 250 },
  };
  for (const [id, expected] of Object.entries(limits)) {
    const row = config.hosts.find((entry) => entry.id === id);
    assert.ok(row !== undefined, `${id} is in the table`);
    assert.equal(row.limitStatus, expected.status, `${id} status`);
    assert.equal(row.limit, expected.limit, `${id} vendor limit`);
    assert.match(row.unit, expected.unit, `${id} unit`);
    assert.equal(row.budgetPerMinute, expected.budget, `${id} budget`);
    assert.equal(row.dailyLimit, expected.daily, `${id} daily limit`);
    assert.doesNotMatch(row.unit, /operator budget/i, `${id} is a vendor number, not an operator budget`);
  }
  assert.equal(config.hosts.filter((row) => row.limitStatus === 'OPERATOR_BUDGET').length, 22);
  assert.equal(config.hosts.filter((row) => row.limitStatus === 'NOT_CALLED').length, 2);
  assert.equal(config.hosts.filter((row) => row.limitStatus === 'OK').length, 34);
  assert.equal(config.hosts.filter((row) => row.limitStatus === 'FAILED').length, 0);
});

test('the one planned schedule adds up under every budget and shows radar calls before and after', () => {
  const config = loadRateBudgetConfig();
  const schedule = schedulePerMinute(config);
  for (const row of config.hosts) {
    if (row.limitStatus === 'FAILED' || row.limitStatus === 'NOT_CALLED') continue;
    assert.ok((schedule[row.id] ?? 0) <= row.budgetPerMinute + 1e-9, `${row.id}: ${schedule[row.id]} planned vs budget ${row.budgetPerMinute}`);
  }
  const scan = radarScanCost(config);
  assert.equal(scan.before.totalCalls, 12, 'before: 11 RPC probes plus one Etherscan probe');
  assert.equal(scan.after.plannedCalls, 12, 'after: the same 12 planned calls are known before the run');
  assert.equal(scan.after.sentCalls, 12, 'after: every radar host now has a vendor limit or a labelled operator budget');
  assert.equal(scan.after.skippedCalls, 0, 'after: no radar host is left FAILED before send');
  assert.equal(Object.keys(scan.before.callsByHost).length, 12);
  assert.equal(Object.keys(scan.after.callsByHost).length, 12);
  assert.ok(safeCallsPerHour(config) > 0);
});

test('over budget refused: the call past the planned minute budget gets no lease', async () => {
  const c = clock();
  const config = fixture(
    [host({ id: 'a', host: 'a.example.test', limit: 5, budgetPerMinute: 2, headroomPct: 20, windowSeconds: 60 })],
    [{ id: 'job', description: 'over budget fixture', hosts: ['a'] }],
  );
  const controller = new RateBudgetController(config, { now: c.now, sleep: c.sleep });
  await controller.acquire('job');
  await controller.acquire('job');
  await assert.rejects(
    () => controller.acquire('job'),
    (error: unknown) => error instanceof RateBudgetRefusal && error.code === 'wait_too_long' && /planned minute budget reached|rate budget REFUSED/.test(error.message),
    'the third call in one minute must be refused, never sent',
  );
});

test('headroom crossed refused: a host stops at the 20 percent unused line, not at the vendor limit', async () => {
  const config = fixture(
    [host({ id: 'a', host: 'a.example.test', limit: 10, budgetPerMinute: 8, headroomPct: 20, windowSeconds: 60 })],
    [{ id: 'job', description: 'headroom fixture', hosts: ['a'] }],
  );
  assert.equal(allowedCallsPerMinute(config.hosts[0] as RateHost), 8, '10 per minute with 20 percent headroom allows 8');
  const c = clock();
  const controller = new RateBudgetController(config, { now: c.now, sleep: c.sleep });
  for (let i = 0; i < 8; i += 1) await controller.acquire('job');
  await assert.rejects(
    () => controller.acquire('job'),
    (error: unknown) => error instanceof RateBudgetRefusal && /budget|headroom/.test(error.message),
    'the 9th call in the window must be refused',
  );
  const snap = controller.snapshot().hosts.find((row) => row.id === 'a');
  assert.equal(snap?.callsMade, 8);
  assert.equal(snap?.callsLeftWindow, 0);
  assert.equal(snap?.callsLeftMinute, 0);
  assert.ok((snap?.timeToResetSeconds ?? 0) > 0 && (snap?.timeToResetSeconds ?? 0) <= 60);
});

test('fallback taken before the limit: the second call moves to host B while host A still has its margin', async () => {
  const c = clock();
  const config = fixture(
    [
      host({ id: 'a', host: 'a.example.test', limit: 5, budgetPerMinute: 1, headroomPct: 20, windowSeconds: 60, fallbacks: ['b'] }),
      host({ id: 'b', host: 'b.example.test', limit: 10, budgetPerMinute: 8, headroomPct: 20, windowSeconds: 60 }),
    ],
    [{ id: 'job', description: 'fallback fixture', hosts: ['a', 'b'] }],
  );
  const events: string[] = [];
  const controller = new RateBudgetController(config, { now: c.now, sleep: c.sleep, onEvent: (event) => events.push(event.message) });
  const first = await controller.acquire('job');
  const second = await controller.acquire('job');
  assert.equal(first.hostId, 'a');
  assert.equal(second.hostId, 'b', 'the fallback host answers before A reaches its vendor limit');
  assert.equal(controller.snapshot().activeHost, 'b.example.test');
  assert.ok(events.some((line) => line.startsWith('RATE FALLBACK: job=job from=a to=b')));
  assert.equal(c.waits.length, 0, 'the fallback host had budget, so no wait was needed');
});

test('limit error backs off and cuts the rate: host A cools, logs RATE LIMIT, and its next budget is halved', async () => {
  const c = clock();
  const config = fixture(
    [
      host({ id: 'a', host: 'a.example.test', limit: 10, budgetPerMinute: 8, headroomPct: 20, windowSeconds: 60, fallbacks: ['b'] }),
      host({ id: 'b', host: 'b.example.test', limit: 10, budgetPerMinute: 8, headroomPct: 20, windowSeconds: 60 }),
    ],
    [{ id: 'job', description: 'limit fixture', hosts: ['a', 'b'] }],
    { limitErrorBackoffMs: 60_000, maxWaitMs: 0 },
  );
  const events: string[] = [];
  const controller = new RateBudgetController(config, { now: c.now, sleep: c.sleep, onEvent: (event) => events.push(event.message) });
  const lease = await controller.acquire('job');
  assert.equal(lease.hostId, 'a');
  controller.recordLimitError(lease, 429, 'HTTP 429 rate limit');
  assert.ok(events.some((line) => line.startsWith('RATE LIMIT:') && line.includes('host=a') && line.includes('backed off 60000ms') && line.includes('rate cut to 50%')));
  const after = await controller.acquire('job');
  assert.equal(after.hostId, 'b', 'the backed-off host is skipped and the next host answers');
  const snapA = controller.snapshot().hosts.find((row) => row.id === 'a');
  assert.equal(snapA?.state, 'COOLDOWN');
  assert.equal(snapA?.rateMultiplier, 0.5);
  assert.equal(snapA?.callsLeftMinute, 3, '8 per minute cut by half is 4 per minute; one call was already counted');
  c.advance(60_001);
  const recovered = await controller.acquire('job', { hostIds: ['a'] });
  assert.equal(recovered.hostId, 'a', 'host A is usable again after its backoff');
  assert.equal(controller.snapshot().hosts.find((row) => row.id === 'a')?.rateMultiplier, 0.5, 'the rate stays cut after backoff');
});

test('failed host skipped: a host marked down is not sent another call while host B answers', async () => {
  const c = clock();
  const config = fixture(
    [
      host({ id: 'a', host: 'a.example.test', limit: 10, budgetPerMinute: 8, headroomPct: 20, windowSeconds: 60, fallbacks: ['b'] }),
      host({ id: 'b', host: 'b.example.test', limit: 10, budgetPerMinute: 8, headroomPct: 20, windowSeconds: 60 }),
    ],
    [{ id: 'job', description: 'down fixture', hosts: ['a', 'b'] }],
  );
  const events: string[] = [];
  const controller = new RateBudgetController(config, { now: c.now, sleep: c.sleep, onEvent: (event) => events.push(event.message) });
  const lease = await controller.acquire('job');
  controller.recordDown(lease, 'connection refused');
  assert.ok(events.some((line) => line.startsWith('HOST FAILED:') && line.includes('host=a') && line.includes('marked FAILED and skipped')));
  const next = await controller.acquire('job');
  assert.equal(next.hostId, 'b');
  const snapA = controller.snapshot().hosts.find((row) => row.id === 'a');
  assert.equal(snapA?.state, 'FAILED');
  assert.equal(snapA?.callsMade, 1, 'the failed host got no further call');
});

test('a missing documented limit is refused before any request is sent', async () => {
  const config = fixture(
    [
      host({ id: 'unknown', host: 'unknown.example.test', limit: null, limitStatus: 'FAILED', budgetPerMinute: 0, unit: 'not documented' }),
      host({ id: 'ok', host: 'ok.example.test', limit: 10, budgetPerMinute: 8, headroomPct: 20 }),
    ],
    [{ id: 'only-unknown', description: 'failed limit only', hosts: ['unknown'] }, { id: 'with-fallback', description: 'failed limit then ok', hosts: ['unknown', 'ok'] }],
  );
  const c = clock();
  let fetched = 0;
  const controller = new RateBudgetController(config, { now: c.now, sleep: c.sleep });
  await assert.rejects(
    () => controller.fetch('only-unknown', 'https://unknown.example.test/rpc', {}, { fetchImpl: async () => { fetched += 1; return new Response('{}'); } }),
    (error: unknown) => error instanceof RateBudgetRefusal && error.code === 'all_hosts_unavailable',
  );
  assert.equal(fetched, 0, 'a host with a missing limit is never called');
  const fallback = await controller.acquire('with-fallback');
  assert.equal(fallback.hostId, 'ok');
});

test('a limit answer from a real fetch backs off, logs loudly and moves to the next host', async () => {
  const c = clock();
  const config = fixture(
    [
      host({ id: 'a', host: 'a.example.test', limit: 10, budgetPerMinute: 8, headroomPct: 20, windowSeconds: 60, fallbacks: ['b'] }),
      host({ id: 'b', host: 'b.example.test', limit: 10, budgetPerMinute: 8, headroomPct: 20, windowSeconds: 60 }),
    ],
    [{ id: 'job', description: 'fetch fallback fixture', hosts: ['a', 'b'] }],
  );
  const events: string[] = [];
  const controller = new RateBudgetController(config, { now: c.now, sleep: c.sleep, onEvent: (event) => events.push(event.message) });
  const calls: string[] = [];
  const fakeFetch = async (input: string | URL | Request): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push(new URL(url).host);
    if (url.includes('a.example.test')) return new Response('{"error":"rate limit"}', { status: 429 });
    return new Response('{"result":"ok"}', { status: 200 });
  };
  const response = await controller.fetch('job', 'https://a.example.test/rpc', { method: 'POST' }, { fetchImpl: fakeFetch as typeof fetch });
  assert.equal(response.status, 200);
  assert.deepEqual(calls, ['a.example.test', 'b.example.test'], 'the 429 host gets no retry; the next host answers');
  assert.ok(events.some((line) => line.startsWith('RATE LIMIT: host=a') && line.includes('status=429')));
  assert.equal(controller.snapshot().hosts.find((row) => row.id === 'a')?.rateMultiplier, 0.5);
});

test('a fetch to an unlisted host is refused and its URL is never printed', async () => {
  const config = fixture([host({ id: 'a', host: 'a.example.test' })], [{ id: 'job', description: 'unlisted fixture', hosts: ['a'] }]);
  const controller = new RateBudgetController(config, { now: () => NOW, sleep: async () => undefined });
  await assert.rejects(
    () => controller.fetch('job', 'https://secret.example.test/v2/abcdefghijklmnop?apikey=SECRET', {}, { fetchImpl: async () => new Response('{}') }),
    (error: unknown) =>
      error instanceof RateBudgetRefusal &&
      error.code === 'unlisted_host' &&
      !error.message.includes('secret') &&
      !error.message.includes('SECRET'),
  );
});

test('limit helpers, the shared controller and the live record stay consistent and fail closed', async () => {
  const ok = host({ id: 'ok', host: 'ok.example.test', limit: 10, headroomPct: 20, budgetPerMinute: 8 });
  const failed = host({ id: 'failed', host: 'failed.example.test', limit: null, limitStatus: 'FAILED', budgetPerMinute: 0 });
  assert.equal(hasUsableLimit(ok), true);
  assert.equal(hasUsableLimit(failed), false);
  assert.equal(allowedWindowUnits(ok), 8);
  assert.equal(allowedWindowUnits(failed), 0);

  const root = mkdtempSync(join(tmpdir(), 'rate-budget-record-'));
  const savedFetch = globalThis.fetch;
  try {
    resetSharedRateBudget();
    const first = sharedRateBudget();
    assert.equal(sharedRateBudget(), first, 'one shared controller until reset');
    const fakeFetch = (async () => new Response('{"result":"ok"}', { status: 200 })) as typeof fetch;
    globalThis.fetch = fakeFetch;
    try {
      const response = await budgetedFetch('quote-1inch', 'https://api.1inch.com/price/v1.1/1');
      assert.equal(response.status, 200);
    } finally {
      globalThis.fetch = savedFetch;
    }
    resetSharedRateBudget();
    assert.notEqual(sharedRateBudget(), first, 'reset creates a fresh shared controller');

    const controller = new RateBudgetController(fixture([ok], [{ id: 'job', description: 'record fixture', hosts: ['ok'] }]), { now: () => NOW, sleep: async () => undefined });
    const missing = readRateBudgetRecord(root);
    assert.equal(missing.ok, false, 'no record yet fails loudly');
    const written = writeRateBudgetRecord(root, controller);
    assert.equal(written.state, 'state/rate-budget.json');
    assert.equal(written.job, 'jobs/rate-budget/last.json');
    const read = readRateBudgetRecord(root);
    assert.equal(read.ok, true);
    if (read.ok) assert.equal(read.record.schema, 'rate-budget-live/v1');
  } finally {
    globalThis.fetch = savedFetch;
    resetSharedRateBudget();
    rmSync(root, { recursive: true, force: true });
  }
});

test('every host row names its files and lines and no caller is missing', () => {
  const config = loadRateBudgetConfig();
  const stored = loadRateBudgetLocations();
  for (const row of config.hosts) {
    assert.ok(Array.isArray(row.locations) && row.locations.length > 0, `${row.id} must carry a file location`);
    assert.ok(row.locations.some((entry) => /^[^:]+:\d+$/.test(entry)), `${row.id} locations are file:line`);
  }
  assert.deepEqual(checkRateBudgetLocations(process.cwd(), config, stored), []);
  const firstId = config.hosts[0]?.id as string;
  const missingRow = { ...stored, [firstId]: [] };
  assert.ok(
    checkRateBudgetLocations(process.cwd(), config, missingRow).some((error) => /no file location is listed for this row/.test(error)),
    'a row with no file location must fail',
  );
  const target = config.hosts.find((row) => (row.locations ?? []).some((entry) => !entry.startsWith('config/rate-budget.json')));
  assert.ok(target !== undefined, 'at least one row must have a location outside the table');
  const dropped = (target.locations ?? []).find((entry) => !entry.startsWith('config/rate-budget.json')) as string;
  const missingCaller = { ...stored, [target.id]: (target.locations ?? []).filter((entry) => entry !== dropped) };
  assert.ok(
    checkRateBudgetLocations(process.cwd(), config, missingCaller).some((error) => /caller missing from locations/.test(error)),
    'a caller dropped from a row must fail',
  );
});

test('every direct outbound caller is routed through the budget module or listed in the bypass register', () => {
  assert.deepEqual(checkRateBudgetBypass(), [], 'the repository bypass check passes');
  const root = mkdtempSync(join(tmpdir(), 'rate-bypass-'));
  try {
    mkdirSync(join(root, 'src'), { recursive: true });
    mkdirSync(join(root, 'config'), { recursive: true });
    writeFileSync(join(root, 'src', 'unwired.ts'), "export const go = () => fetch('https://example.test/x');\n");
    const empty: RateBypassRegister = { schema: 'rate-budget-bypass/v1', what: 'fixture', files: {} };
    const bypass = checkRateBudgetBypass(root, empty);
    assert.ok(bypass.some((error) => /bypass: src\/unwired.ts:1/.test(error)), 'an unregistered direct fetch must fail');
    const line = "export const go = () => fetch('https://example.test/x');";
    const registered: RateBypassRegister = { schema: 'rate-budget-bypass/v1', what: 'fixture', files: { 'src/unwired.ts': { reason: 'fixture reason', lines: [line] } } };
    assert.deepEqual(checkRateBudgetBypass(root, registered), [], 'a registered bypass passes');
    const stale: RateBypassRegister = { schema: 'rate-budget-bypass/v1', what: 'fixture', files: { 'src/unwired.ts': { reason: 'fixture reason', lines: [line, 'fetch(old)'] } } };
    assert.ok(checkRateBudgetBypass(root, stale).some((error) => /listed call no longer exists/.test(error)), 'a stale register line must fail');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('usage rows carry host, window, calls used and left, reset, last error, read time and locations, and store in Supabase', async () => {
  const c = clock();
  const spec = host({ id: 'a', host: 'a.example.test', limit: 5, budgetPerMinute: 2, headroomPct: 20, windowSeconds: 60, locations: ['src/a.ts:10', 'config/rate-budget.json:2'] });
  const controller = new RateBudgetController(fixture([spec], [{ id: 'job', description: 'usage fixture', hosts: ['a'] }]), { now: c.now, sleep: c.sleep });
  const lease = await controller.acquire('job');
  controller.recordLimitError(lease, 429, 'HTTP 429 rate limit');
  const snapshot = controller.snapshot();
  const rows = rateBudgetUsageRows(snapshot);
  assert.equal(rows.length, 1);
  const row = rows[0] as (typeof rows)[number];
  assert.equal(row.host_id, 'a');
  assert.equal(row.host, 'a.example.test');
  assert.equal(row.window_seconds, 60);
  assert.equal(row.calls_used, 1);
  assert.equal(row.calls_left, 3);
  assert.ok(/^\d{4}-\d{2}-\d{2}T/.test(row.reset_at));
  assert.match(row.last_error ?? '', /429/);
  assert.equal(row.read_at, snapshot.generatedAtUtc);
  assert.deepEqual(row.locations, ['src/a.ts:10', 'config/rate-budget.json:2']);
  assert.equal(row.state, 'COOLDOWN');
  assert.equal(row.headroom_pct, 20);

  const calls: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
  const fakeFetch = async (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => {
    calls.push({ url, headers: init.headers, body: init.body ?? '' });
    return { status: 201, text: async () => '' };
  };
  const stored = await writeRateBudgetUsageToSupabase({ SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SECRET_KEY: 'test-key' }, snapshot, { fetchImpl: fakeFetch });
  assert.equal(stored.ok, true);
  if (stored.ok) {
    assert.equal(stored.inserted, 1);
    assert.equal(stored.table, 'rate_budget_usage');
  }
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.url, 'https://example.supabase.co/rest/v1/rate_budget_usage');
  assert.equal(calls[0]?.headers['content-profile'], 'public');
  assert.equal(calls[0]?.headers.apikey, 'test-key');
  const body = JSON.parse(calls[0]?.body ?? '[]') as Array<Record<string, unknown>>;
  assert.equal(body.length, 1);
  for (const key of ['host', 'window_seconds', 'calls_used', 'calls_left', 'reset_at', 'last_error', 'read_at', 'locations', 'state', 'headroom_pct']) {
    assert.ok(key in (body[0] ?? {}), `Supabase usage row carries ${key}`);
  }
  const missing = await writeRateBudgetUsageToSupabase({}, snapshot);
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.match(missing.reason, /SUPABASE_URL/);
});

test('location and bypass helpers scan, sync and load a fixture tree', () => {
  const root = mkdtempSync(join(tmpdir(), 'rate-locations-'));
  try {
    mkdirSync(join(root, 'src'), { recursive: true });
    mkdirSync(join(root, 'config'), { recursive: true });
    writeFileSync(
      join(root, 'src', 'probe.ts'),
      "export const target = 'https://a.example.test/v1';\nexport const go = () => fetch(target);\n",
    );
    const cfg = fixture([host({ id: 'a', host: 'a.example.test' })], [{ id: 'job', description: 'fixture', hosts: ['a'] }]);
    assert.ok(listRateCodebaseFiles(root).includes('src/probe.ts'));
    const sites = scanDirectOutboundCallSites(root);
    assert.equal(sites.length, 1);
    assert.equal(sites[0]?.file, 'src/probe.ts');
    const scanned = scanHostLocations(root, cfg);
    assert.ok((scanned.a ?? []).some((entry) => entry === 'src/probe.ts:1'));
    const synced = syncRateBudgetLocations(root, cfg);
    assert.deepEqual(synced.hosts.a, scanned.a);
    assert.deepEqual(loadRateBudgetLocations(root).a, scanned.a);
    const register = buildRateBypassRegister(root, { 'src/probe.ts': 'fixture reason' });
    writeFileSync(join(root, 'config', 'rate-budget-bypass.json'), JSON.stringify(register, null, 2));
    const loaded = loadRateBypassRegister(root);
    assert.equal(loaded.files['src/probe.ts']?.reason, 'fixture reason');
    assert.deepEqual(checkRateBudgetBypass(root, loaded), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('websocket RPC URLs map to the same host row as http', () => {
  const cfg = fixture([host({ id: 'eth-drpc', host: 'eth.drpc.org' })], [{ id: 'job', description: 'ws fixture', hosts: ['eth-drpc'] }]);
  const controller = new RateBudgetController(cfg, { now: () => NOW, sleep: async () => undefined });
  assert.equal(controller.hostIdFor('https://eth.drpc.org'), 'eth-drpc');
  assert.equal(controller.hostIdFor('wss://eth.drpc.org/'), 'eth-drpc');
  assert.equal(controller.hostIdFor('wss://eth.drpc.org'), 'eth-drpc');
  assert.equal(controller.hostIdFor('ws://eth.drpc.org'), 'eth-drpc');
});
