/**
 * Rules for the one shared rate budget: over budget refused, headroom crossed
 * refused, fallback taken before the limit, a limit error backs off and cuts
 * the rate, and a failed host is skipped. Offline: every clock, sleep and fetch
 * is a double.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RateBudgetController,
  RateBudgetRefusal,
  allowedCallsPerMinute,
  loadRateBudgetConfig,
  radarScanCost,
  safeCallsPerHour,
  schedulePerMinute,
  validateRateBudgetConfig,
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
      assert.ok(row.budgetPerMinute <= allowedCallsPerMinute(row), `${row.id}: budget stays under the headroom cap`);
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
