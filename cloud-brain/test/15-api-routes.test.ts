// PURPOSE: 15 api routes.test module or file in aave-keeper-base.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COINDESK_ETH_USD_URL,
  COINMARKETCAP_URL,
  OPENROUTER_DEFAULT_MODEL,
  OPENROUTER_ENDPOINT,
} from '../../src/api-routes.js';
import {
  REQUIRED_WORKER_SECRETS,
  checkDeployInputs,
} from '../src/deploy-check.js';
import { fallbackProviders } from '../src/gemini.js';
import {
  ProviderPacer,
  handleProviderRoute,
} from '../src/providers.js';
import type { Env } from '../src/types.js';
import { handleBrainRequest } from '../src/worker.js';
import { MemoryStorage, fakeFetch, jsonResponse } from './helpers.js';

const NOW = () => new Date('2026-12-21T10:00:00.000Z');
const NOW_PT = '2026-12-21 02:00:00 PST';
const OR_KEY = ['or', 'sentinel', 'm334'].join('-');
const CMC_KEY = ['cmc', 'sentinel', 'm334'].join('-');
const CC_KEY = ['cc', 'sentinel', 'm334'].join('-');

function freshPacer(): ProviderPacer {
  return new ProviderPacer(() => 0, async () => undefined);
}

test('CoinMarketCap route is OFF with 503 when its key is missing and READY with the key in the header', async () => {
  const none = fakeFetch(() => {
    throw new Error('no network expected without COINMARKETCAP_API_KEY');
  });
  const off = await handleProviderRoute(
    new Request('https://brain/api/price/coinmarketcap'),
    {},
    none.fetchImpl,
    NOW,
    freshPacer(),
  );
  assert.ok(off);
  assert.equal(off.status, 503);
  const offBody = (await off.json()) as { ok: boolean; status: string; code: string; envName: string };
  assert.equal(offBody.ok, false);
  assert.equal(offBody.status, 'OFF');
  assert.equal(offBody.code, 'COINMARKETCAP_API_KEY_MISSING');
  assert.equal(offBody.envName, 'COINMARKETCAP_API_KEY');
  assert.equal(none.calls.length, 0);

  const env: Env = { COINMARKETCAP_API_KEY: CMC_KEY };
  const okFetch = fakeFetch((call) => {
    assert.equal(call.url, COINMARKETCAP_URL);
    assert.equal(call.headers['x-cmc_pro_api_key'], CMC_KEY);
    assert.equal(call.url.includes(CMC_KEY), false);
    return jsonResponse({ data: { ETH: { quote: { USD: { price: 3210.5 } } } } });
  });
  const ok = await handleProviderRoute(
    new Request('https://brain/api/price/coinmarketcap'),
    env,
    okFetch.fetchImpl,
    NOW,
    freshPacer(),
  );
  assert.ok(ok);
  assert.equal(ok.status, 200);
  const text = await ok.text();
  assert.equal(text.includes(CMC_KEY), false);
  const body = JSON.parse(text) as {
    ok: boolean;
    status: string;
    code: string;
    priceUsd: number;
    pair: string;
    readAt: string;
    readAtLosAngeles: string;
    source: string;
  };
  assert.equal(body.ok, true);
  assert.equal(body.status, 'READY');
  assert.equal(body.code, 'OK');
  assert.equal(body.priceUsd, 3210.5);
  assert.equal(body.pair, 'ETH/USD');
  assert.equal(body.readAt, '2026-12-21T10:00:00.000Z');
  assert.equal(body.readAtLosAngeles, NOW_PT);
  assert.equal(body.source, 'api-route:coinmarketcap');
  assert.equal(okFetch.calls.length, 1);
});

test('CryptoCompare route uses the CoinDesk Data API endpoint and x-api-key, and FAILED names the reason', async () => {
  const env: Env = { CRYPTOCOMPARE_API_KEY: CC_KEY };
  const okFetch = fakeFetch((call) => {
    assert.equal(call.url, COINDESK_ETH_USD_URL);
    assert.equal(call.headers['x-api-key'], CC_KEY);
    assert.equal(call.url.includes(CC_KEY), false);
    assert.equal(call.url.includes('min-api'), false);
    return jsonResponse({ Data: { 'ETH-USD': { VALUE: 3210.75 } }, Err: {} });
  });
  const ok = await handleProviderRoute(
    new Request('https://brain/api/price/cryptocompare'),
    env,
    okFetch.fetchImpl,
    NOW,
    freshPacer(),
  );
  assert.ok(ok);
  assert.equal(ok.status, 200);
  const text = await ok.text();
  assert.equal(text.includes(CC_KEY), false);
  const body = JSON.parse(text) as { ok: boolean; status: string; priceUsd: number; readAtLosAngeles: string };
  assert.equal(body.ok, true);
  assert.equal(body.status, 'READY');
  assert.equal(body.priceUsd, 3210.75);
  assert.equal(body.readAtLosAngeles, NOW_PT);

  const failFetch = fakeFetch(
    (call) => new Response(`401 API key required for ${CC_KEY} on ${call.url}`, { status: 401 }),
  );
  const failed = await handleProviderRoute(
    new Request('https://brain/api/price/cryptocompare'),
    env,
    failFetch.fetchImpl,
    NOW,
    freshPacer(),
  );
  assert.ok(failed);
  assert.equal(failed.status, 502);
  const failedText = await failed.text();
  assert.equal(failedText.includes(CC_KEY), false, 'a provider echo must not print the key');
  const failedBody = JSON.parse(failedText) as { ok: boolean; status: string; code: string; detail: string };
  assert.equal(failedBody.ok, false);
  assert.equal(failedBody.status, 'FAILED');
  assert.equal(failedBody.code, 'CRYPTOCOMPARE_FAILED');
  assert.match(failedBody.detail, /HTTP 401/);
  assert.match(failedBody.detail, /CoinDesk Data API/);
  assert.match(failedBody.detail, /Min API deprecated/);
});

test('OpenRouter route probes the model fallback and reports OFF, READY or FAILED without the key', async () => {
  const none = fakeFetch(() => {
    throw new Error('no network expected without OPENROUTER_API_KEY');
  });
  const off = await handleProviderRoute(
    new Request('https://brain/api/model/fallback'),
    {},
    none.fetchImpl,
    NOW,
    freshPacer(),
  );
  assert.ok(off);
  assert.equal(off.status, 503);
  const offBody = (await off.json()) as { status: string; code: string };
  assert.equal(offBody.status, 'OFF');
  assert.equal(offBody.code, 'OPENROUTER_API_KEY_MISSING');
  assert.equal(none.calls.length, 0);

  const env: Env = { OPENROUTER_API_KEY: OR_KEY };
  const okFetch = fakeFetch((call) => {
    assert.equal(call.url, OPENROUTER_ENDPOINT);
    assert.equal(call.method, 'POST');
    assert.equal(call.headers.authorization, `Bearer ${OR_KEY}`);
    assert.match(call.body ?? '', new RegExp(OPENROUTER_DEFAULT_MODEL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    return jsonResponse({ choices: [{ message: { content: 'READY' } }] });
  });
  const ok = await handleProviderRoute(
    new Request('https://brain/api/model/fallback'),
    env,
    okFetch.fetchImpl,
    NOW,
    freshPacer(),
  );
  assert.ok(ok);
  assert.equal(ok.status, 200);
  const text = await ok.text();
  assert.equal(text.includes(OR_KEY), false);
  const body = JSON.parse(text) as { ok: boolean; status: string; provider: string; readAtLosAngeles: string };
  assert.equal(body.ok, true);
  assert.equal(body.status, 'READY');
  assert.equal(body.provider, 'openrouter');
  assert.equal(body.readAtLosAngeles, NOW_PT);

  const failFetch = fakeFetch(() => new Response(`401 bad key ${OR_KEY}`, { status: 401 }));
  const failed = await handleProviderRoute(
    new Request('https://brain/api/model/fallback'),
    env,
    failFetch.fetchImpl,
    NOW,
    freshPacer(),
  );
  assert.ok(failed);
  assert.equal(failed.status, 502);
  const failedText = await failed.text();
  assert.equal(failedText.includes(OR_KEY), false);
  assert.match(failedText, /OPENROUTER_FAILED/);
  assert.match(failedText, /HTTP 401/);
});

test('the new API routes are GET only and reachable through handleBrainRequest', async () => {
  for (const path of ['/api/price/coinmarketcap', '/api/price/cryptocompare', '/api/model/fallback']) {
    const post = await handleProviderRoute(
      new Request(`https://brain${path}`, { method: 'POST', body: '{}' }),
      {},
      undefined,
      NOW,
      freshPacer(),
    );
    assert.ok(post);
    assert.equal(post.status, 405, path);
  }
  const env: Env = { OPENROUTER_API_KEY: OR_KEY };
  const { fetchImpl } = fakeFetch(() => jsonResponse({ choices: [{ message: { content: 'READY' } }] }));
  const res = await handleBrainRequest(
    new Request('https://brain/api/model/fallback'),
    new MemoryStorage(),
    env,
    fetchImpl,
    NOW,
    freshPacer(),
  );
  assert.equal(res.status, 200);
  const body = (await res.json()) as { ok: boolean; status: string; provider: string };
  assert.equal(body.ok, true);
  assert.equal(body.status, 'READY');
  assert.equal(body.provider, 'openrouter');
});

test('GET /api/providers includes the full API route table with PT times and never a key value', async () => {
  const oneInch = ['oneinch', 'secret', 'value', 'm334'].join('-');
  const etherscan = ['etherscan', 'sentinel', 'value'].join('-');
  const env: Env = {
    ONEINCH_API: oneInch,
    ETHERSCAN_API_KEY: etherscan,
    OPENROUTER_API_KEY: OR_KEY,
  };
  const { calls, fetchImpl } = fakeFetch((call) => {
    assert.equal(call.url, OPENROUTER_ENDPOINT, 'only the one present working key is probed');
    return jsonResponse({ choices: [{ message: { content: 'READY' } }] });
  });
  const res = await handleProviderRoute(
    new Request('https://brain/api/providers'),
    env,
    fetchImpl,
    NOW,
    freshPacer(),
  );
  assert.ok(res);
  assert.equal(res.status, 200);
  const text = await res.text();
  for (const secret of [oneInch, etherscan, OR_KEY]) assert.equal(text.includes(secret), false);
  const body = JSON.parse(text) as {
    ok: boolean;
    names: Array<{ name: string; set: boolean }>;
    apis: Array<{ id: string; status: string; readAtPt: string; working: boolean; detail: string }>;
    apiTable: string;
  };
  assert.equal(body.ok, true);
  assert.equal(body.names.length, 24, 'the canonical env list is unchanged');
  assert.equal(body.names[0]?.name, 'ONEINCH_API');
  assert.equal(body.apis.length, 13);
  const openrouter = body.apis.find((row) => row.id === 'openrouter');
  assert.equal(openrouter?.status, 'READY');
  assert.equal(openrouter?.readAtPt, NOW_PT);
  assert.equal(body.apis.find((row) => row.id === 'coinmarketcap')?.status, 'OFF');
  assert.equal(body.apis.find((row) => row.id === 'cryptocompare')?.status, 'OFF');
  assert.equal(body.apis.find((row) => row.id === 'etherscan-old-key-file')?.status, 'FAILED');
  for (const row of body.apis.filter((entry) => !entry.working)) {
    assert.equal(row.status, 'FAILED', `${row.id} must never be READY`);
  }
  assert.match(body.apiTable, /READY 1, OFF 2, FAILED 10/);
  assert.match(body.apiTable, /No key value was printed\./);
  assert.equal(calls.length, 1);
});

test('OpenRouter is the first fallback provider when both keys are set', () => {
  assert.deepEqual(fallbackProviders({ GEMINI_API_KEY: 'g', OPENROUTER_API_KEY: 'o' }), ['openrouter', 'gemini']);
  assert.deepEqual(fallbackProviders({ GEMINI_API_KEY: 'g' }), ['gemini']);
  assert.deepEqual(fallbackProviders({ OPENROUTER_API_KEY: 'o' }), ['openrouter']);
  assert.deepEqual(fallbackProviders({}), []);
});

test('deploy uploads the three working keys as optional secrets and keeps the required gate unchanged', () => {
  assert.deepEqual([...REQUIRED_WORKER_SECRETS], [
    'BRAIN_TOKEN',
    'GEMINI_API_KEY',
    'GITHUB_TOKEN',
    'SUPABASE_SERVICE_ROLE_KEY',
  ]);
  const env: Record<string, string> = {
    BRAIN_TOKEN: ['brain', 'token', 'value'].join('-'),
    GEMINI_API_KEY: ['gemini', 'key', 'value'].join('-'),
    GITHUB_TOKEN: ['github', 'token', 'value'].join('-'),
    SUPABASE_SERVICE_ROLE_KEY: ['supabase', 'key', 'value'].join('-'),
    WATCH_SOURCE_URL: ['https:', '', 'watch.example', 'snapshot.json'].join('/'),
    OPENROUTER_API_KEY: OR_KEY,
    COINMARKETCAP_API_KEY: CMC_KEY,
    CRYPTOCOMPARE_API_KEY: CC_KEY,
  };
  const r = checkDeployInputs({ token: 'A'.repeat(40), env, remoteSecrets: [] });
  assert.equal(r.ok, true, r.refusals.join('; '));
  for (const name of ['OPENROUTER_API_KEY', 'COINMARKETCAP_API_KEY', 'CRYPTOCOMPARE_API_KEY']) {
    assert.ok(r.uploadNames.includes(name), `${name} must be queued for upload when present`);
  }
  assert.equal(r.uploadNames.length, 8, 'four required, the watch source and three optional working keys');
  const empty = checkDeployInputs({ token: 'A'.repeat(40), env: { WATCH_SOURCE_URL: env.WATCH_SOURCE_URL ?? '' }, remoteSecrets: [] });
  assert.equal(empty.ok, false);
  assert.deepEqual(empty.missingSecrets, [...REQUIRED_WORKER_SECRETS], 'working keys are never required by the deploy gate');
});
