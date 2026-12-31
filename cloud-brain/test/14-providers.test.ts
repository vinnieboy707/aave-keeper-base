// PURPOSE: 14 providers.test module or file in aave-keeper-base.
import assert from 'node:assert/strict';
import test from 'node:test';
import { handleBrainRequest } from '../src/worker.js';
import {
  MIN_INTERVAL_MS,
  PROVIDER_ENV_NAMES,
  ProviderPacer,
  handleProviderRoute,
} from '../src/providers.js';
import type { Env } from '../src/types.js';
import { MemoryStorage, fakeFetch, jsonResponse } from './helpers.js';

const TOKEN_IN = '0x0000000000000000000000000000000000000001';
const TOKEN_OUT = '0x0000000000000000000000000000000000000002';
const SWAPPER = '0x0000000000000000000000000000000000000003';
const NOW = () => new Date('2026-12-21T10:00:00.000Z');

function freshPacer(): ProviderPacer {
  return new ProviderPacer(() => 0, async () => undefined);
}

test('provider env names keep ONEINCH_API first and the documented pacing stays under every limit', () => {
  assert.equal(PROVIDER_ENV_NAMES[0], 'ONEINCH_API');
  assert.equal(MIN_INTERVAL_MS.oneinch, 1000, '1inch free plan is 1 RPS');
  assert.ok(MIN_INTERVAL_MS.uniswap >= 1000, 'Uniswap limit is 6 RPS');
  assert.ok(MIN_INTERVAL_MS.arbitrum >= 1000, 'dRPC free tier is 25 RPS');
  assert.ok(MIN_INTERVAL_MS.solana >= 1000, 'dRPC free tier is 25 RPS');
});

test('the pacer sleeps the remaining interval before the second call to one provider', async () => {
  let now = 0;
  const sleeps: number[] = [];
  const pacer = new ProviderPacer(
    () => now,
    async (ms) => {
      sleeps.push(ms);
      now += ms;
    },
  );
  await pacer.wait('oneinch');
  assert.deepEqual(sleeps, []);
  now = 400;
  await pacer.wait('oneinch');
  assert.deepEqual(sleeps, [600]);
  await pacer.wait('uniswap');
  assert.deepEqual(sleeps, [600], 'a different provider has its own slot');
});

test('a missing secret is a loud 503 that names the missing env variable only', async () => {
  const cases: Array<{ path: string; name: string; query: string }> = [
    { path: '/api/price/oneinch', name: 'ONEINCH_API', query: '' },
    {
      path: '/api/quote/uniswap',
      name: 'UNISWAP_API_KEY',
      query: `?tokenIn=${TOKEN_IN}&tokenOut=${TOKEN_OUT}&amount=1000&swapper=${SWAPPER}`,
    },
    { path: '/api/chain/arbitrum', name: 'ARB_ONE_RPC', query: '' },
    { path: '/api/chain/solana', name: 'SOL_RPC', query: '' },
  ];
  for (const c of cases) {
    const { fetchImpl, calls } = fakeFetch(() => {
      throw new Error('no network expected without a secret');
    });
    const res = await handleProviderRoute(new Request(`https://brain${c.path}${c.query}`), {}, fetchImpl, NOW, freshPacer());
    assert.ok(res);
    assert.equal(res.status, 503, c.path);
    const body = (await res.json()) as { ok: boolean; status: string; code: string; error: string };
    assert.equal(body.ok, false);
    assert.equal(body.status, 'REFUSED');
    assert.equal(body.code, `${c.name}_MISSING`);
    assert.match(body.error, new RegExp(`REFUSED: ${c.name} is not configured`));
    assert.equal(calls.length, 0);
  }
});

test('GET /api/providers reports names and presence only, never values', async () => {
  const secret = 'oneinch-secret-value-12345';
  const env: Env = { ONEINCH_API: secret, SOL_RPC: 'https://user:pass@sol.example/key' };
  const res = await handleProviderRoute(new Request('https://brain/api/providers'), env, undefined, NOW, freshPacer());
  assert.ok(res);
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.equal(text.includes(secret), false);
  assert.equal(text.includes('user:pass'), false);
  assert.equal(text.includes('sol.example'), false);
  const body = JSON.parse(text) as { ok: boolean; names: Array<{ name: string; set: boolean }> };
  assert.equal(body.ok, true);
  assert.equal(body.names[0]?.name, 'ONEINCH_API');
  assert.equal(body.names.find((n) => n.name === 'ONEINCH_API')?.set, true);
  assert.equal(body.names.find((n) => n.name === 'UNISWAP_API_KEY')?.set, false);
});

test('the 1inch route sends bearer auth, returns the price payload and redacts an echoed key', async () => {
  const key = 'oneinch-secret-value-67890';
  const env: Env = { ONEINCH_API: key };
  const { fetchImpl, calls } = fakeFetch((call) => {
    if (call.url.includes('bad')) return jsonResponse({}, 200);
    return jsonResponse({ [TOKEN_IN]: '123' }, 200);
  });
  const ok = await handleProviderRoute(
    new Request(`https://brain/api/price/oneinch?chain=8453&tokens=${TOKEN_IN}`),
    env,
    fetchImpl,
    NOW,
    freshPacer(),
  );
  assert.ok(ok);
  assert.equal(ok.status, 200);
  const body = (await ok.json()) as { ok: boolean; provider: string; chain: string; data: Record<string, string>; readAt: string };
  assert.equal(body.ok, true);
  assert.equal(body.provider, 'oneinch');
  assert.equal(body.chain, '8453');
  assert.equal(body.data[TOKEN_IN], '123');
  assert.equal(body.readAt, '2026-12-21T10:00:00.000Z');
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.headers.authorization, `Bearer ${key}`);
  assert.equal(calls[0]?.headers.accept, 'application/json');
  assert.match(calls[0]?.url ?? '', /^https:\/\/api\.1inch\.com\/price\/v1\.1\/8453\?tokens=/);

  const echo = fakeFetch(() => new Response(`bad key ${key}`, { status: 500 }));
  const failed = await handleProviderRoute(new Request('https://brain/api/price/oneinch'), env, echo.fetchImpl, NOW, freshPacer());
  assert.ok(failed);
  assert.equal(failed.status, 502);
  const failedText = await failed.text();
  assert.equal(failedText.includes(key), false, 'provider error must not echo the key');
  assert.match(failedText, /ONEINCH_FAILED/);

  const limited = fakeFetch(() => new Response('slow down', { status: 429 }));
  const rate = await handleProviderRoute(new Request('https://brain/api/price/oneinch'), env, limited.fetchImpl, NOW, freshPacer());
  assert.ok(rate);
  assert.equal(rate.status, 502);
  assert.match(await rate.text(), /ONEINCH_RATE_LIMITED/);
});

test('the Uniswap route is a quote read only and uses the x-api-key header', async () => {
  const key = 'uniswap-secret-value-12345';
  const env: Env = { UNISWAP_API_KEY: key };
  const { fetchImpl, calls } = fakeFetch(() => jsonResponse({ routing: 'CLASSIC', quote: { output: '2000' } }, 200));
  const res = await handleProviderRoute(
    new Request(
      `https://brain/api/quote/uniswap?tokenIn=${TOKEN_IN}&tokenOut=${TOKEN_OUT}&amount=1000&swapper=${SWAPPER}&chainId=8453`,
    ),
    env,
    fetchImpl,
    NOW,
    freshPacer(),
  );
  assert.ok(res);
  assert.equal(res.status, 200);
  const body = (await res.json()) as { ok: boolean; provider: string; note: string; data: Record<string, unknown> };
  assert.equal(body.ok, true);
  assert.equal(body.provider, 'uniswap');
  assert.match(body.note, /No swap transaction was built, signed or sent/);
  assert.deepEqual(body.data, { routing: 'CLASSIC', quote: { output: '2000' } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.method, 'POST');
  assert.equal(calls[0]?.headers['x-api-key'], key);
  assert.equal(calls[0]?.url, 'https://trade-api.gateway.uniswap.org/v1/quote');
  assert.equal((calls[0]?.body ?? '').includes('"type":"EXACT_INPUT"'), true);

  const post = await handleProviderRoute(
    new Request('https://brain/api/quote/uniswap', { method: 'POST', body: '{}' }),
    env,
    fetchImpl,
    NOW,
    freshPacer(),
  );
  assert.ok(post);
  assert.equal(post.status, 405);
});

test('the arbitrum route reads eth_chainId, expects 42161 and never echoes the keyed URL or key', async () => {
  const key = 'arb-secret-key-123456';
  const endpoint = `https://lb.drpc.org/rest/arbitrum/${key}`;
  const env: Env = { ARB_ONE_RPC: endpoint };
  const okFetch = fakeFetch(() => jsonResponse({ jsonrpc: '2.0', id: 1, result: '0xa4b1' }, 200));
  const ok = await handleProviderRoute(new Request('https://brain/api/chain/arbitrum'), env, okFetch.fetchImpl, NOW, freshPacer());
  assert.ok(ok);
  assert.equal(ok.status, 200);
  const body = (await ok.json()) as { ok: boolean; chainId: number; source: string };
  assert.equal(body.ok, true);
  assert.equal(body.chainId, 42161);
  assert.equal(body.source.includes(key), false);
  assert.equal(body.source.includes('lb.drpc.org'), true);

  const wrong = fakeFetch(() => jsonResponse({ jsonrpc: '2.0', id: 1, result: '0x1' }, 200));
  const wrongRes = await handleProviderRoute(
    new Request('https://brain/api/chain/arbitrum'),
    env,
    wrong.fetchImpl,
    NOW,
    freshPacer(),
  );
  assert.ok(wrongRes);
  assert.equal(wrongRes.status, 502);
  assert.match(await wrongRes.text(), /expected 42161/);

  const down = fakeFetch(() => {
    throw new Error(`connect failed ${endpoint}`);
  });
  const downRes = await handleProviderRoute(
    new Request('https://brain/api/chain/arbitrum'),
    env,
    down.fetchImpl,
    NOW,
    freshPacer(),
  );
  assert.ok(downRes);
  assert.equal(downRes.status, 502);
  const downText = await downRes.text();
  assert.equal(downText.includes(key), false, 'unreachable error must not echo the key');
  assert.equal(downText.includes(endpoint), false, 'unreachable error must not echo the full keyed URL');
});

test('the solana route reads getHealth and fails loudly on a non-ok health answer', async () => {
  const key = 'sol-secret-key-123456';
  const endpoint = `https://sol.drpc.org/${key}`;
  const env: Env = { SOL_RPC: endpoint };
  const ok = await handleProviderRoute(
    new Request('https://brain/api/chain/solana'),
    env,
    fakeFetch((call) => {
      assert.match(call.body ?? '', /"method":"getHealth"/);
      return jsonResponse({ jsonrpc: '2.0', id: 1, result: 'ok' }, 200);
    }).fetchImpl,
    NOW,
    freshPacer(),
  );
  assert.ok(ok);
  assert.equal(ok.status, 200);
  const body = (await ok.json()) as { ok: boolean; health: string; source: string };
  assert.equal(body.ok, true);
  assert.equal(body.health, 'ok');
  assert.equal(body.source.includes(key), false);

  const behind = await handleProviderRoute(
    new Request('https://brain/api/chain/solana'),
    env,
    fakeFetch(() => jsonResponse({ jsonrpc: '2.0', id: 1, result: 'behind' }, 200)).fetchImpl,
    NOW,
    freshPacer(),
  );
  assert.ok(behind);
  assert.equal(behind.status, 502);
  assert.match(await behind.text(), /SOL_RPC getHealth failed/);
});

test('the provider routes are reachable through handleBrainRequest', async () => {
  const env: Env = { ONEINCH_API: 'oneinch-route-secret' };
  const { fetchImpl } = fakeFetch(() => jsonResponse({ [TOKEN_IN]: '42' }, 200));
  const res = await handleBrainRequest(
    new Request('https://brain/api/price/oneinch'),
    new MemoryStorage(),
    env,
    fetchImpl,
    NOW,
    freshPacer(),
  );
  assert.equal(res.status, 200);
  const body = (await res.json()) as { ok: boolean; provider: string };
  assert.equal(body.ok, true);
  assert.equal(body.provider, 'oneinch');
});
