// PURPOSE: Test file that checks latency rank.test for aave-keeper-base.
/**
 * The read provider order and failover rule, proven against the 23 Dec 2026
 * host-latency sweep and the real read router.
 *
 * Four failures this suite refuses:
 *  - the fastest healthy host is not first in a chain's configured read list;
 *  - a configured host is not healthy in the measurement, or a chain has fewer
 *    than two healthy hosts (failover would be skipped);
 *  - the router sends a request to a host whose budget is spent instead of
 *    failing over to the next host before a limit is reached;
 *  - every host failing is reported as a success or as zero instead of a loud
 *    RPC FAILED error.
 *
 * The measurement is the committed copy data/host-latency-2026-12-23.json, so
 * this test is offline and works on a fresh clone.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { HOST_RATE_LIMITS, createClient } from '../src/chain.js';
import { ARBITRUM_CHAIN_ID, BASE_CHAIN_ID, ETHEREUM_CHAIN_ID, chainEntry } from '../src/chains.js';
import { DEFAULT_RPC_URL, loadConfig } from '../src/config.js';
import { MAINNET_KEEPER_ENV } from '../src/phone-command.js';
import { hostOrder as repairHostOrder } from '../src/rpc-pool.js';

interface RankedRow {
  id: string;
  host: string;
  url: string;
  p50Ms: number;
  p95Ms: number;
  n: number;
}

interface RankedGroup {
  order: RankedRow[];
  failed: { id: string; host: string; url: string; reason: string | null }[];
}

interface SweepDoc {
  measuredAtPt: string;
  probes: {
    id: string;
    status: string;
    rttMs: { n: number; p50: number; p95: number } | null;
    reason: string | null;
    fix: string | null;
  }[];
  ranked: Record<string, RankedGroup>;
}

const SWEEP = JSON.parse(readFileSync('data/host-latency-2026-12-23.json', 'utf8')) as SweepDoc;

function urls(list: string): string[] {
  return list
    .split(',')
    .map((url) => url.trim())
    .filter((url) => url !== '');
}

const CHAINS = [
  { name: 'Base', chainId: BASE_CHAIN_ID, group: 'base-default', configured: () => urls(DEFAULT_RPC_URL) },
  {
    name: 'Ethereum mainnet',
    chainId: ETHEREUM_CHAIN_ID,
    group: 'ethereum-default',
    configured: () => urls(chainEntry(ETHEREUM_CHAIN_ID).rpcUrl),
  },
  {
    name: 'Arbitrum One',
    chainId: ARBITRUM_CHAIN_ID,
    group: 'arbitrum-default',
    configured: () => urls(chainEntry(ARBITRUM_CHAIN_ID).rpcUrl),
  },
] as const;

test('each chain read list is the measured healthy order, fastest first, with at least two healthy hosts', () => {
  for (const chain of CHAINS) {
    const ranked = SWEEP.ranked[chain.group];
    assert.ok(ranked !== undefined, `${chain.name}: the sweep has a ${chain.group} ranking`);
    const healthy = ranked.order;
    assert.ok(healthy.length >= 2, `${chain.name}: at least two healthy hosts are needed for failover`);
    const p50s = healthy.map((row) => row.p50Ms);
    assert.deepEqual(p50s, [...p50s].sort((a, b) => a - b), `${chain.name}: the sweep ranks by median latency`);
    for (const row of healthy) {
      assert.equal(row.n >= 10, true, `${chain.name}: ${row.host} was measured over at least 10 calls`);
    }
    const configured = chain.configured();
    assert.equal(
      configured[0],
      healthy[0]?.url,
      `${chain.name}: the fastest healthy host (${healthy[0]?.host}, ${healthy[0]?.p50Ms} ms) must be first, not ${configured[0]}`,
    );
    assert.deepEqual(
      configured,
      healthy.map((row) => row.url),
      `${chain.name}: the configured read list must be the measured healthy order; failed hosts are not in it`,
    );
    for (const row of ranked.failed) {
      assert.equal(
        configured.includes(row.url),
        false,
        `${chain.name}: failed host ${row.host} must not be in the read list`,
      );
    }
  }
  const failed = SWEEP.probes.filter((row) => row.status === 'FAILED');
  assert.ok(failed.length >= 20, `the sweep keeps failed probes as FAILED (${failed.length} rows), never as zero`);
  assert.ok(SWEEP.ranked['base-default']?.failed.some((row) => row.id === 'base-blockreq') ?? false, 'the 429 Blockreq probe stays recorded as FAILED');
  for (const row of failed) {
    assert.equal(row.rttMs ?? null, null, `${row.id}: a FAILED probe has no timing`);
    assert.equal(typeof row.reason === 'string' && row.reason.length > 0, true, `${row.id}: FAILED carries a reason`);
    assert.equal(typeof row.fix === 'string' && row.fix.length > 0, true, `${row.id}: FAILED carries a fix`);
  }
});

test('the phone mainnet read path lists the fastest healthy mainnet hosts first', () => {
  const healthy = SWEEP.ranked['ethereum-default']?.order ?? [];
  const phoneHosts = urls(MAINNET_KEEPER_ENV.RPC_URL);
  assert.ok(phoneHosts.length >= 2, 'the phone mainnet path carries at least two hosts for failover');
  assert.deepEqual(
    phoneHosts,
    healthy.slice(0, phoneHosts.length).map((row) => row.url),
    'the phone mainnet path must be the fastest healthy mainnet hosts in measured order',
  );
});

test('the repair pool starts on the fastest healthy Base host and every configured host has a budget entry', () => {
  const baseHealthy = SWEEP.ranked['base-default']?.order ?? [];
  const fastestBase = new URL(baseHealthy[0]?.url ?? '').host;
  const repair = repairHostOrder({});
  assert.equal(repair[0]?.name, fastestBase, 'the repair pool must try the fastest healthy Base host first');
  for (const url of repair.map((host) => host.url)) {
    assert.ok(
      baseHealthy.some((row) => new URL(row.url).host === new URL(url).host),
      `the repair pool host ${new URL(url).host} must be healthy in the sweep`,
    );
  }
  for (const chain of CHAINS) {
    for (const url of chain.configured()) {
      const host = new URL(url).host;
      const budget = HOST_RATE_LIMITS[host];
      assert.ok(budget !== undefined, `${chain.name}: ${host} must have a HOST_RATE_LIMITS entry, not fall back silently`);
      assert.ok(budget.steadyPerSec > 0 && budget.burst - budget.margin >= 1, `${chain.name}: ${host} budget must allow one call under its limit`);
    }
  }
  for (const url of urls(MAINNET_KEEPER_ENV.RPC_URL)) {
    const host = new URL(url).host;
    assert.ok(HOST_RATE_LIMITS[host] !== undefined, `phone mainnet host ${host} must have a HOST_RATE_LIMITS entry`);
  }
});

/** A fake clock for the router tests: sleep advances time and records the wait. */
function fakeClock(): { now: () => number; sleep: (ms: number) => Promise<void>; waits: number[] } {
  let at = 0;
  const waits: number[] = [];
  return {
    now: () => at,
    sleep: async (ms: number) => {
      waits.push(ms);
      at += ms;
    },
    waits,
  };
}

interface CallRecord {
  host: string;
  method: string;
}

function fakeRpcFetch(
  respond: (host: string, method: string, count: number, id: unknown) => Response,
): { fetchImpl: typeof fetch; calls: CallRecord[] } {
  const calls: CallRecord[] = [];
  const counts = new Map<string, number>();
  const fetchImpl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const host = new URL(url).host;
    const parsed = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as { id?: unknown; method?: unknown };
    const method = String(parsed.method ?? '');
    const count = (counts.get(host) ?? 0) + 1;
    counts.set(host, count);
    calls.push({ host, method });
    return respond(host, method, count, parsed.id);
  };
  return { fetchImpl: fetchImpl as typeof fetch, calls };
}

function ok(id: unknown): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: id ?? 1, result: '0x1' }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function rateLimited(id: unknown): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: id ?? 1, error: { code: 429, message: 'over rate limit' } }), {
    status: 429,
    headers: { 'content-type': 'application/json' },
  });
}

function chainConfig(hosts: readonly string[]) {
  return { ...loadConfig(), rpcUrls: [...hosts], wsRpcUrl: undefined, wsRpcUrls: [] };
}

test('a spent host budget fails over to the next configured host before a limit is reached', async () => {
  for (const chain of CHAINS) {
    const hosts = chain.configured();
    const clock = fakeClock();
    const firstHost = new URL(hosts[0] ?? '').host;
    const secondHost = new URL(hosts[1] ?? '').host;
    const { fetchImpl, calls } = fakeRpcFetch((host, _method, count, id) => {
      if (host === firstHost && count > 2) return rateLimited(id);
      return ok(id);
    });
    const budgets = Object.fromEntries(
      hosts.map((url) => [new URL(url).host, { steadyPerSec: 0.1, burst: 3, margin: 1 }]),
    );
    const client = createClient(chainConfig(hosts), {
      now: clock.now,
      sleep: clock.sleep,
      fetchImpl,
      budgets,
      log: () => undefined,
    });
    for (let index = 0; index < 3; index += 1) {
      assert.equal(await client.request({ method: 'eth_blockNumber' }), '0x1');
    }
    assert.deepEqual(
      calls.map((call) => call.host),
      [firstHost, firstHost, secondHost],
      `${chain.name}: the third call must move to the second host before the first host's limit is reached`,
    );
    assert.equal(calls.filter((call) => call.host === firstHost).length, 2, `${chain.name}: the faked 429 is never produced`);
    assert.equal(clock.waits.length, 0, `${chain.name}: the next host had budget, so no wait was needed`);
  }
});

test('when every configured host fails the call is a loud RPC FAILED error, never a success or zero', async () => {
  for (const chain of CHAINS) {
    const hosts = chain.configured();
    const clock = fakeClock();
    const logs: string[] = [];
    const { fetchImpl, calls } = fakeRpcFetch((_host, _method, _count, id) => rateLimited(id));
    const budgets = Object.fromEntries(
      hosts.map((url) => [new URL(url).host, { steadyPerSec: 10, burst: 5, margin: 1 }]),
    );
    const client = createClient(chainConfig(hosts), {
      now: clock.now,
      sleep: clock.sleep,
      fetchImpl,
      budgets,
      baseCooldownMs: 1_000,
      maxCooldownMs: 4_000,
      log: (level, line) => logs.push(`${level} ${line}`),
    });
    let result: unknown = 'not called';
    await assert.rejects(
      async () => {
        result = await client.request({ method: 'eth_blockNumber' });
      },
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        assert.match(message, /RPC eth_blockNumber FAILED/);
        assert.match(message, /no zero is returned/);
        return true;
      },
      `${chain.name}: every host failing must reject loudly`,
    );
    assert.equal(result, 'not called', `${chain.name}: a failed call must not resolve to a value or zero`);
    assert.equal(calls.length, new Set(hosts.map((url) => new URL(url).host)).size, `${chain.name}: one try per host, all failed`);
    assert.equal(
      logs.filter((line) => line.startsWith('error ') && line.includes('RPC eth_blockNumber FAILED')).length,
      1,
      `${chain.name}: the exhausted list is logged once as an error line`,
    );
  }
});
