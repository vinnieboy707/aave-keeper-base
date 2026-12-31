// PURPOSE: Test file that checks rpc scheme fixes.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RpcHostRouter } from '../src/chain.js';
import { RateBudgetController, RateBudgetRefusal, loadRateBudgetConfig, type RateBudgetConfig, type RateHost } from '../src/rate-budget.js';
import { redactSecrets } from '../src/logger.js';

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

function fixture(hosts: RateHost[], jobHosts: string[]): RateBudgetConfig {
  return {
    schema: 'rate-budget/v1',
    readAt: '2026-12-26',
    defaults: {
      headroomPct: 20,
      limitErrorBackoffMs: 60_000,
      downBackoffMs: 60_000,
      minRateMultiplier: 0.125,
      maxWaitMs: 0,
    },
    hosts,
    jobs: [{ id: 'job', description: 'scheme fixture', hosts: jobHosts }],
  };
}

test('router completes one request on an unlisted wss host without a rate-table refusal', async () => {
  const logs: string[] = [];
  let calls = 0;
  const router = new RpcHostRouter({
    hosts: [
      {
        url: 'wss://unlisted.example',
        kind: 'ws',
        transport: {
          request: async () => {
            calls += 1;
            return '0x1';
          },
        },
      },
    ],
    now: () => NOW,
    sleep: async () => undefined,
    log: (level, line) => logs.push(`${level}:${line}`),
    budgets: { 'unlisted.example': { steadyPerSec: 10, burst: 10, margin: 0 } },
  });
  assert.equal(await router.request({ method: 'eth_blockNumber' }), '0x1');
  assert.equal(calls, 1);
  assert.ok(!logs.some((line) => /not in the rate table/.test(line)));
});

test('router falls back to the router-row id when a host URL has no parseable hostname', async () => {
  const logs: string[] = [];
  const router = new RpcHostRouter({
    hosts: [
      {
        url: 'not-a-url',
        kind: 'ws',
        transport: { request: async () => '0x2' },
      },
    ],
    now: () => NOW,
    sleep: async () => undefined,
    log: (level, line) => logs.push(`${level}:${line}`),
    budgets: { 'an unparseable RPC URL': { steadyPerSec: 10, burst: 10, margin: 0 } },
  });
  assert.equal(await router.request({ method: 'eth_blockNumber' }), '0x2');
  assert.ok(!logs.some((line) => /not in the rate table/.test(line)));
});

test('hostIdFor maps path-bearing 1rpc rows to their real ids', () => {
  const controller = new RateBudgetController(loadRateBudgetConfig(), { now: () => NOW, sleep: async () => undefined });
  assert.equal(controller.hostIdFor('https://1rpc.io/base'), '1rpc-base');
  assert.equal(controller.hostIdFor('https://1rpc.io/eth'), '1rpc-eth');
  assert.equal(controller.hostIdFor('https://1rpc.io/base/'), '1rpc-base');
  assert.equal(controller.hostIdFor('https://1rpc.io/eth/'), '1rpc-eth');
});

test('a rate-budget fetch routes a path-bearing host URL to its row', async () => {
  const config = fixture([host({ id: '1rpc-base', host: '1rpc.io/base' })], ['1rpc-base']);
  const controller = new RateBudgetController(config, { now: () => NOW, sleep: async () => undefined });
  const calls: string[] = [];
  const fakeFetch = (async (input: string | URL | Request): Promise<Response> => {
    calls.push(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
    return new Response('{"result":"ok"}', { status: 200 });
  }) as typeof fetch;
  const response = await controller.fetch('job', 'https://1rpc.io/base', {}, { fetchImpl: fakeFetch });
  assert.equal(response.status, 200);
  assert.deepEqual(calls, ['https://1rpc.io/base']);
});

test('fetch refuses a non-http(s) URL with a scheme error before calling fetch', async () => {
  let fetched = 0;
  const config = fixture([host({ id: 'eth-drpc', host: 'eth.drpc.org' })], ['eth-drpc']);
  const controller = new RateBudgetController(config, { now: () => NOW, sleep: async () => undefined });
  await assert.rejects(
    () =>
      controller.fetch('job', 'wss://eth.drpc.org', {}, {
        fetchImpl: (async () => {
          fetched += 1;
          return new Response('{}');
        }) as typeof fetch,
      }),
    (error: unknown) =>
      error instanceof RateBudgetRefusal &&
      error.code === 'unsupported_scheme' &&
      /scheme/i.test(error.message) &&
      /not http/i.test(error.message),
  );
  assert.equal(fetched, 0, 'no fetch is attempted for a websocket URL');
});

test('an uppercase HTTPS URL still rewrites the fallback host', async () => {
  const config = fixture(
    [
      host({ id: 'a', host: 'a.example.test', limit: 10, budgetPerMinute: 8, fallbacks: ['b'] }),
      host({ id: 'b', host: 'b.example.test', limit: 10, budgetPerMinute: 8 }),
    ],
    ['a', 'b'],
  );
  const controller = new RateBudgetController(config, { now: () => NOW, sleep: async () => undefined });
  const targets: string[] = [];
  const fakeFetch = (async (input: string | URL | Request): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    targets.push(url);
    if (/a\.example\.test/i.test(url)) return new Response('{"error":"rate limit"}', { status: 429 });
    return new Response('{"result":"ok"}', { status: 200 });
  }) as typeof fetch;
  const response = await controller.fetch('job', 'HTTPS://A.EXAMPLE.TEST/rpc', {}, { fetchImpl: fakeFetch });
  assert.equal(response.status, 200);
  assert.ok(
    targets.some((url) => url === 'https://b.example.test/rpc'),
    `the fallback target must rewrite the scheme and host; saw ${JSON.stringify(targets)}`,
  );
});

test('redaction strips keys from wss URLs', () => {
  assert.equal(
    redactSecrets('wss://base-mainnet.g.alchemy.com/v2/abcdefghijklmnop123456'),
    'wss://base-mainnet.g.alchemy.com/v2/***',
  );
  assert.equal(redactSecrets('ws://rpc.example/?apikey=abc123&x=1'), 'ws://rpc.example/?apikey=***&x=1');
  assert.equal(
    redactSecrets('wss://example.quiknode.pro/abcdef123456/'),
    'https://*.quiknode.pro/***',
  );
});

