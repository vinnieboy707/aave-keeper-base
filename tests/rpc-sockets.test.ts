// PURPOSE: Test file that checks rpc sockets.test for aave-keeper-base.
/**
 * A stopped keeper must end its process and release its lock.
 *
 * The failure this covers: viem's webSocket transport keeps an open socket and a
 * ref'd 30 s keep-alive interval. On SIGTERM the keeper logged `keeper stopped`
 * and stayed alive holding `state/keeper.lock`, so the next start was refused
 * with `another keeper (pid …) holds state/keeper.lock` — the crash seen on the
 * phone. `closeRpcSockets` closes the cached socket on the clean stop path.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  DEFAULT_HOST_BUDGET,
  HOST_RATE_LIMITS,
  closeRpcSockets,
  createClient,
  hostBudgetFor,
  looksRateLimited,
  prewarmRpcSocket,
  rpcHostLabel,
} from '../src/chain.js';
import { loadConfig } from '../src/config.js';

describe('the keeper closes its WebSocket RPC socket on stop', () => {
  it('closes every cached socket for the configured URL and leaves the others', () => {
    let closedOne = 0;
    let closedOther = 0;
    const wsUrl = 'wss://rpc.example.test';
    const cache = new Map([
      ['one', { url: wsUrl, close: () => { closedOne += 1; } }],
      ['two', { url: 'wss://other.example.test', close: () => { closedOther += 1; } }],
      ['three', { url: wsUrl, close: () => { closedOne += 1; } }],
    ]);

    assert.equal(closeRpcSockets(wsUrl, cache), 2);
    assert.equal(closedOne, 2, 'both clients cached for the configured URL are closed');
    assert.equal(closedOther, 0, 'a socket for another URL is not touched');
  });

  it('does nothing when no WebSocket URL is configured', () => {
    let closed = 0;
    const cache = new Map([
      ['one', { url: 'wss://rpc.example.test', close: () => { closed += 1; } }],
    ]);

    assert.equal(closeRpcSockets(undefined, cache), 0);
    assert.equal(closed, 0, 'an HTTP-only keeper has no WebSocket client to close');
  });

  it('the keeper calls it on the clean stop path after the loop returns', () => {
    const source = readFileSync('src/index.ts', 'utf8');
    assert.match(source, /closeRpcSockets\(cfg\.wsRpcUrl\)/, 'index.ts closes the cached socket');
    assert.ok(
      source.indexOf('closeRpcSockets(cfg.wsRpcUrl)') > source.indexOf('await runKeeper('),
      'the close runs after runKeeper returns, so --once and SIGTERM both reach it',
    );
  });
});

describe('an HTTP RPC host failure switches to the next host in speed order', () => {
  it('retries the read on the next configured host when the first host fails', async () => {
    const first = 'https://first.example.test';
    const second = 'https://second.example.test';
    const cfg = { ...loadConfig(), rpcUrls: [first, second], wsRpcUrl: undefined };
    const requestHosts: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requestHosts.push(new URL(url).host);
      if (url.startsWith(first)) throw new Error('connect ECONNREFUSED');
      if (!url.startsWith(second)) throw new Error(`unexpected host ${new URL(url).host}`);
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: '0x2105' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof globalThis.fetch;
    try {
      const client = createClient(cfg, {
        budgets: {
          'first.example.test': { steadyPerSec: 2, burst: 3, margin: 1 },
          'second.example.test': { steadyPerSec: 2, burst: 3, margin: 1 },
        },
      });
      const chainId = await client.getChainId();
      assert.equal(chainId, 8453, 'the read must succeed on the next host');
      const firstIndex = requestHosts.indexOf('first.example.test');
      const secondIndex = requestHosts.indexOf('second.example.test');
      assert.equal(firstIndex, 0, 'the fastest host is tried first');
      assert.ok(secondIndex > firstIndex, 'a failed host must switch to the next host in speed order and retry there');
      assert.equal(
        requestHosts.slice(secondIndex).every((host) => host === 'second.example.test'),
        true,
        'the retry uses the next host, not an earlier one',
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('the startup WebSocket race cannot halt the keeper', () => {
  it('waits for the socket to open before the first read and falls back on timeout', async () => {
    assert.deepEqual(await prewarmRpcSocket('wss://rpc.example.test', { open: async () => true }), { ready: true });
    const refused = await prewarmRpcSocket('wss://rpc.example.test', {
      open: async () => {
        throw new Error('connect ECONNREFUSED');
      },
    });
    assert.equal(refused.ready, false);
    assert.match(refused.error ?? '', /ECONNREFUSED/);
    const slow = await prewarmRpcSocket('wss://rpc.example.test', {
      timeoutMs: 10,
      open: () => new Promise(() => {}),
    });
    assert.equal(slow.ready, false);
    assert.match(slow.error ?? '', /did not open within 10 ms/);
    assert.equal((await prewarmRpcSocket(undefined)).ready, false, 'no WS URL is not fatal');
  });

  it('index waits for the socket before getChainId and the transport falls back to HTTP', () => {
    const index = readFileSync('src/index.ts', 'utf8');
    assert.match(index, /await prewarmRpcSocket\(cfg\.wsRpcUrl\)/);
    assert.ok(
      index.indexOf('await prewarmRpcSocket(cfg.wsRpcUrl)') < index.indexOf('await client.getChainId()'),
      'the socket wait must run before the first RPC read',
    );
    const chain = readFileSync('src/chain.ts', 'utf8');
    assert.match(chain, /guardedWebSocket\(cfg\.wsRpcUrl\)/, 'the websocket transport is guarded');
    assert.match(chain, /socketSendBeforeOpen\(err\)/, 'send-before-open becomes an HTTP fallback error');
    assert.ok(
      chain.indexOf('guardedWebSocket(cfg.wsRpcUrl)') < chain.indexOf('...endpoints'),
      'HTTP endpoints stay behind the websocket in speed order',
    );
  });
});

/** A fake clock for the budget tests: sleep advances time and records the wait. */
function fakeRpcClock(): {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  advance: (ms: number) => void;
  waits: number[];
} {
  let at = 0;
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

interface RpcCallRecord {
  host: string;
  at: number;
  method: string;
}

function rpcOk(id: unknown, result: unknown): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: id ?? 1, result }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function rpcHttpError(id: unknown, status: number, message: string): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: id ?? 1, error: { code: status, message } }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** A fake fetch: records host and fake-clock time, no network is touched. */
function rpcFetch(
  now: () => number,
  respond: (host: string, method: string, count: number, id: unknown) => Response | Error,
): { fetchImpl: typeof fetch; calls: RpcCallRecord[] } {
  const calls: RpcCallRecord[] = [];
  const counts = new Map<string, number>();
  const fetchImpl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const host = new URL(url).host;
    const body = typeof init?.body === 'string' ? init.body : '';
    const parsed = JSON.parse(body) as { id?: unknown; method?: unknown };
    const method = String(parsed.method ?? '');
    const count = (counts.get(host) ?? 0) + 1;
    counts.set(host, count);
    calls.push({ host, at: now(), method });
    const reply = respond(host, method, count, parsed.id);
    if (reply instanceof Error) throw reply;
    return reply;
  };
  return { fetchImpl: fetchImpl as typeof fetch, calls };
}

function budgetedConfig(hosts: readonly string[]) {
  return {
    ...loadConfig(),
    rpcUrls: [...hosts],
    wsRpcUrl: undefined,
    wsRpcUrls: [],
  };
}

describe('proactive RPC host budget and cooldown (m240)', () => {
  const HOST_A = 'https://a.example.test';
  const HOST_B = 'https://b.example.test';
  const HOST_A_NAME = 'a.example.test';
  const HOST_B_NAME = 'b.example.test';

  it('(a) a burst of requests never sends more than each host budget in any window', async () => {
    const clock = fakeRpcClock();
    const { fetchImpl, calls } = rpcFetch(clock.now, (_host, _method, _count, id) => rpcOk(id, '0x1'));
    const budgets = {
      [HOST_A_NAME]: { steadyPerSec: 2, burst: 3, margin: 1 },
      [HOST_B_NAME]: { steadyPerSec: 2, burst: 3, margin: 1 },
    };
    const client = createClient(budgetedConfig([HOST_A, HOST_B]), {
      now: clock.now,
      sleep: clock.sleep,
      fetchImpl,
      budgets,
      log: () => undefined,
    });
    const total = 20;
    for (let index = 0; index < total; index += 1) {
      assert.equal(await client.request({ method: 'eth_blockNumber' }), '0x1', 'every request still gets its answer');
    }
    assert.equal(calls.length, total, 'one fake fetch per request, no hidden retry');
    for (const host of [HOST_A_NAME, HOST_B_NAME]) {
      const times = calls.filter((call) => call.host === host).map((call) => call.at);
      assert.ok(times.length > 0, `${host} carried part of the burst`);
      const budget = budgets[host as keyof typeof budgets];
      const bound = budget.burst - budget.margin + budget.steadyPerSec * 1;
      for (const start of times) {
        const inWindow = times.filter((at) => at >= start && at < start + 1000).length;
        assert.ok(
          inWindow <= bound,
          `${host} sent ${inWindow} requests in a 1 s window, over the bucket bound ${bound} (burst ${budget.burst} minus margin ${budget.margin} plus ${budget.steadyPerSec} per second)`,
        );
      }
    }
  });

  it('(b) the next request moves to the next host when the bucket drops below the safety margin, before any 429', async () => {
    const clock = fakeRpcClock();
    const { fetchImpl, calls } = rpcFetch(clock.now, (host, _method, count, id) => {
      if (host === HOST_A_NAME && count > 2) return rpcHttpError(id, 429, 'over rate limit');
      return rpcOk(id, '0x1');
    });
    const budgets = {
      [HOST_A_NAME]: { steadyPerSec: 0.1, burst: 3, margin: 1 },
      [HOST_B_NAME]: { steadyPerSec: 0.1, burst: 3, margin: 1 },
    };
    const client = createClient(budgetedConfig([HOST_A, HOST_B]), {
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
      [HOST_A_NAME, HOST_A_NAME, HOST_B_NAME],
      'two requests use host A, then the third moves to host B while host A keeps its safety margin',
    );
    assert.equal(
      calls.filter((call) => call.host === HOST_A_NAME).length,
      2,
      'host A is not sent the third request, so the fake 429 is never produced',
    );
    assert.equal(clock.waits.length, 0, 'the next host had budget, so no wait was needed');
  });

  it('(c) a 429 puts the host in cooldown at once with growing backoff and it receives no request until the cooldown ends', async () => {
    const clock = fakeRpcClock();
    const logs: string[] = [];
    const { fetchImpl, calls } = rpcFetch(clock.now, (host, _method, count, id) => {
      if (host === HOST_A_NAME && count <= 2) return rpcHttpError(id, 429, 'over rate limit');
      return rpcOk(id, '0x1');
    });
    const budgets = {
      [HOST_A_NAME]: { steadyPerSec: 2, burst: 3, margin: 1 },
      [HOST_B_NAME]: { steadyPerSec: 10, burst: 10, margin: 1 },
    };
    const client = createClient(budgetedConfig([HOST_A, HOST_B]), {
      now: clock.now,
      sleep: clock.sleep,
      fetchImpl,
      budgets,
      baseCooldownMs: 1_000,
      maxCooldownMs: 8_000,
      log: (level, line) => logs.push(`${level} ${line}`),
    });
    await client.request({ method: 'eth_blockNumber' });
    assert.deepEqual(
      calls.map((call) => `${call.host}@${call.at}`),
      [`${HOST_A_NAME}@0`, `${HOST_B_NAME}@0`],
      'the 429 host cools at once and the next host answers',
    );
    assert.ok(
      logs.some((line) => line.includes('host=a.example.test') && line.includes('cooldown=1000ms') && line.includes('HTTP 429')),
      logs.join('\n'),
    );
    clock.advance(999);
    await client.request({ method: 'eth_blockNumber' });
    assert.equal(calls.filter((call) => call.host === HOST_A_NAME).length, 1, 'no request reaches the 429 host inside its cooldown');
    clock.advance(1);
    await client.request({ method: 'eth_blockNumber' });
    assert.equal(calls.filter((call) => call.host === HOST_A_NAME).length, 2, 'the host is used again when the cooldown ends');
    assert.ok(
      logs.some((line) => line.includes('host=a.example.test') && line.includes('cooldown=2000ms') && line.includes('failures=2')),
      'a second 429 grows the backoff: ' + logs.join('\n'),
    );
    clock.advance(1_999);
    await client.request({ method: 'eth_blockNumber' });
    assert.equal(calls.filter((call) => call.host === HOST_A_NAME).length, 2, 'the grown cooldown also blocks every request');
    clock.advance(1);
    await client.request({ method: 'eth_blockNumber' });
    assert.equal(calls.filter((call) => call.host === HOST_A_NAME).length, 3, 'the host is used again after the grown cooldown ends');
  });

  it('(c) a timeout puts the host in cooldown and it receives no request until the cooldown ends', async () => {
    const clock = fakeRpcClock();
    const logs: string[] = [];
    const { fetchImpl, calls } = rpcFetch(clock.now, (host, _method, count, id) => {
      if (host === HOST_A_NAME && count === 1) return new Error('The request took too long to respond.');
      return rpcOk(id, '0x1');
    });
    const budgets = {
      [HOST_A_NAME]: { steadyPerSec: 2, burst: 3, margin: 1 },
      [HOST_B_NAME]: { steadyPerSec: 10, burst: 10, margin: 1 },
    };
    const client = createClient(budgetedConfig([HOST_A, HOST_B]), {
      now: clock.now,
      sleep: clock.sleep,
      fetchImpl,
      budgets,
      baseCooldownMs: 1_000,
      maxCooldownMs: 8_000,
      log: (level, line) => logs.push(`${level} ${line}`),
    });
    await client.request({ method: 'eth_blockNumber' });
    assert.deepEqual(calls.map((call) => call.host), [HOST_A_NAME, HOST_B_NAME]);
    assert.ok(
      logs.some((line) => line.includes('host=a.example.test') && line.includes('kind=timeout') && line.includes('cooldown=1000ms')),
      logs.join('\n'),
    );
    clock.advance(999);
    await client.request({ method: 'eth_blockNumber' });
    assert.equal(calls.filter((call) => call.host === HOST_A_NAME).length, 1, 'no request reaches the timeout host inside its cooldown');
    clock.advance(1);
    await client.request({ method: 'eth_blockNumber' });
    assert.equal(calls.filter((call) => call.host === HOST_A_NAME).length, 2, 'the timeout host is used again after the cooldown ends');
  });

  it('(d) every host in cooldown is reported loudly as FAILED and never as zero', async () => {
    const clock = fakeRpcClock();
    const logs: string[] = [];
    const { fetchImpl, calls } = rpcFetch(clock.now, (_host, _method, _count, id) =>
      rpcHttpError(id, 429, 'over rate limit'),
    );
    const budgets = {
      [HOST_A_NAME]: { steadyPerSec: 10, burst: 5, margin: 1 },
      [HOST_B_NAME]: { steadyPerSec: 10, burst: 5, margin: 1 },
    };
    const client = createClient(budgetedConfig([HOST_A, HOST_B]), {
      now: clock.now,
      sleep: clock.sleep,
      fetchImpl,
      budgets,
      baseCooldownMs: 1_000,
      maxCooldownMs: 4_000,
      log: (level, line) => logs.push(`${level} ${line}`),
    });
    await assert.rejects(
      () => client.request({ method: 'eth_blockNumber' }),
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        assert.match(message, /RPC eth_blockNumber FAILED: every RPC host is in cooldown/);
        assert.match(message, /no request was sent and no zero is returned/);
        return true;
      },
    );
    assert.equal(calls.length, 2, 'one request per host, and no retry on a cooled host');
    const firstErrors = logs.filter((line) => line.startsWith('error ') && line.includes('RPC eth_blockNumber FAILED'));
    assert.equal(firstErrors.length, 1, 'the exhausted list is logged once as an error line, loudly');
    assert.match(firstErrors[0] ?? '', /every RPC host is in cooldown/);
    await assert.rejects(
      () => client.request({ method: 'eth_blockNumber' }),
      /RPC eth_blockNumber FAILED: every RPC host is in cooldown/,
    );
    assert.equal(calls.length, 2, 'a cooled host receives no request at all');
    const allErrors = logs.filter((line) => line.startsWith('error ') && line.includes('RPC eth_blockNumber FAILED'));
    assert.equal(allErrors.length, 2, 'the second exhausted call is also logged as FAILED');
  });

  it('budget helpers name hosts, resolve the documented table or the conservative default, and detect rate limits', () => {
    assert.equal(rpcHostLabel('https://eth.drpc.org/v1/secret-key'), 'eth.drpc.org');
    assert.equal(rpcHostLabel('wss://ethereum-rpc.publicnode.com/'), 'ethereum-rpc.publicnode.com');
    const drpc = hostBudgetFor('https://eth.drpc.org');
    assert.deepEqual(drpc, HOST_RATE_LIMITS['eth.drpc.org']);
    assert.ok(drpc.steadyPerSec < 25 && drpc.burst < 25, 'the drpc budget sits under its documented 25 per second');
    const unknown = hostBudgetFor('https://unlisted.example.test');
    assert.deepEqual(unknown, DEFAULT_HOST_BUDGET);
    assert.match(unknown.source, /conservative default|no host limit/i);
    assert.equal(unknown.steadyPerSec, 0.5);
    assert.equal(looksRateLimited('too many requests'), true);
    assert.equal(looksRateLimited('over rate limit'), true);
    assert.equal(looksRateLimited('execution reverted'), false);
  });
});
