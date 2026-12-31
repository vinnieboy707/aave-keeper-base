// PURPOSE: Test file that checks api routes.test for aave-keeper-base.
/**
 * The one API route layer: three working keys by exact env name, ten dead
 * APIs that can never be READY, READY/OFF/FAILED with a PT read time, and no
 * key value in any row, table or check message.
 *
 * Offline: fake env values and a stub fetch only. No real key is read.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  API_ROUTES,
  COINDESK_ETH_USD_URL,
  COINMARKETCAP_URL,
  LIVE_TEST_AT_PT,
  OPENROUTER_DEFAULT_MODEL,
  OPENROUTER_ENDPOINT,
  WORKING_API_ENV_NAMES,
  apiRouteSummary,
  apiRouteViolations,
  coinDeskErrorMessage,
  coinDeskTickUrl,
  coinMarketCapErrorMessage,
  coinMarketCapQuotesUrl,
  collectApiStatuses,
  formatApiRouteTable,
  formatPtTime,
  isPtTime,
  openRouterErrorMessage,
  parseCoinDeskEthUsd,
  parseCoinDeskPrices,
  parseCoinMarketCapEthUsd,
  parseCoinMarketCapPrices,
  parseOpenRouterReply,
  positivePrice,
  probeApi,
  readApiKey,
  scrubKeyValues,
  type ApiRouteRow,
} from '../src/api-routes.js';
import { realClient, testConfig, withOverrides } from './helpers/chain-double.js';
import { MarketReader } from '../src/market.js';
import { createEthUsdPrice } from '../src/price-usd.js';

const OR_KEY = ['test', 'openrouter', 'sentinel'].join('-');
const CMC_KEY = ['test', 'coinmarketcap', 'sentinel'].join('-');
const CC_KEY = ['test', 'cryptocompare', 'sentinel'].join('-');
const SENTINELS = { OPENROUTER_API_KEY: OR_KEY, COINMARKETCAP_API_KEY: CMC_KEY, CRYPTOCOMPARE_API_KEY: CC_KEY };
const NOW = () => new Date('2026-12-24T09:30:00.000Z');
const NOW_PT = '2026-12-24 01:30:00 PST';

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}

function fakeFetch(handler: (call: Call) => Response | Promise<Response>): {
  calls: Call[];
  fetchImpl: typeof fetch;
} {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const headers: Record<string, string> = {};
    for (const [name, value] of new Headers(init?.headers).entries()) headers[name] = value;
    const call: Call = {
      url,
      method: init?.method ?? 'GET',
      headers,
      body: typeof init?.body === 'string' ? init.body : '',
    };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const healthyFetch = () =>
  fakeFetch((call) => {
    if (call.url === COINMARKETCAP_URL) {
      assert.equal(call.headers['x-cmc_pro_api_key'], CMC_KEY);
      assert.equal(call.method, 'GET');
      return json({ data: { ETH: { quote: { USD: { price: 3210.5 } } } } });
    }
    if (call.url === COINDESK_ETH_USD_URL) {
      assert.equal(call.headers['x-api-key'], CC_KEY);
      return json({ Data: { 'ETH-USD': { TYPE: 'INDICATOR', VALUE: 3210.75 } }, Err: {} });
    }
    if (call.url === OPENROUTER_ENDPOINT) {
      assert.equal(call.headers.authorization, `Bearer ${OR_KEY}`);
      assert.equal(call.method, 'POST');
      assert.ok(call.body.includes(OPENROUTER_DEFAULT_MODEL));
      return json({ choices: [{ message: { content: 'READY' } }] });
    }
    throw new Error(`unexpected url ${call.url}`);
  });

test('all-token list URLs and parsers read every token from one list request shape', () => {
  assert.equal(coinMarketCapQuotesUrl(['ETH']), COINMARKETCAP_URL);
  assert.equal(
    coinMarketCapQuotesUrl(['eth', 'BTC', 'link']),
    'https://pro-api.coinmarketcap.com/v1/cryptocurrency/quotes/latest?symbol=ETH,BTC,LINK&convert=USD',
  );
  assert.equal(coinDeskTickUrl(['ETH-USD']), COINDESK_ETH_USD_URL);
  assert.equal(
    coinDeskTickUrl(['eth-usd', 'btc-usd']),
    'https://data-api.coindesk.com/index/cc/v1/latest/tick?market=ccix&instruments=ETH-USD,BTC-USD',
  );
  assert.throws(() => coinMarketCapQuotesUrl([]), /at least one symbol/);
  assert.throws(() => coinDeskTickUrl(['ETH USD']), /instrument/);
  const cmc = parseCoinMarketCapPrices({
    data: {
      ETH: { symbol: 'ETH', quote: { USD: { price: 3210.5 } } },
      BTC: { symbol: 'BTC', quote: { USD: { price: 95000 } } },
      BAD: { symbol: 'BAD', quote: { USD: { price: 0 } } },
      STR: { quote: { USD: { price: '5' } } },
    },
  });
  assert.deepEqual(cmc, { ETH: 3210.5, BTC: 95000 });
  const desk = parseCoinDeskPrices({
    Data: {
      'eth-usd': { VALUE: 2 },
      'BTC-USD': { VALUE: 90000 },
      'ZERO-USD': { VALUE: 0 },
      'STR-USD': { VALUE: '2' },
    },
  });
  assert.deepEqual(desk, { 'ETH-USD': 2, 'BTC-USD': 90000 });
});

test('the registry has the three working keys by exact env name and the ten dead APIs', () => {
  assert.equal(API_ROUTES.length, 13);
  const working = API_ROUTES.filter((def) => def.working);
  const dead = API_ROUTES.filter((def) => !def.working);
  assert.equal(working.length, 3);
  assert.equal(dead.length, 10);
  assert.deepEqual(
    working.map((def) => [def.id, def.envName, def.route]),
    [
      ['openrouter', 'OPENROUTER_API_KEY', '/api/model/fallback'],
      ['coinmarketcap', 'COINMARKETCAP_API_KEY', '/api/price/coinmarketcap'],
      ['cryptocompare', 'CRYPTOCOMPARE_API_KEY', '/api/price/cryptocompare'],
    ],
  );
  assert.deepEqual([...WORKING_API_ENV_NAMES], [
    'OPENROUTER_API_KEY',
    'COINMARKETCAP_API_KEY',
    'CRYPTOCOMPARE_API_KEY',
  ]);
  assert.deepEqual(
    dead.map((def) => def.label),
    ['Etherscan (old key file)', 'BscScan', 'SnowScan', 'Google', 'Circle', 'Alchemy', 'CoinGecko', '1inch', 'The Graph', 'Messari'],
  );
  for (const def of dead) {
    assert.equal(def.envName, null, `dead API ${def.id} must read no env name`);
    assert.equal(def.working, false);
    assert.ok((def.deadReason ?? '').startsWith('dead: '), `dead API ${def.id} keeps its recorded reason`);
  }
  assert.match(dead.find((def) => def.id === 'bscscan')?.deadReason ?? '', /plan does not cover the BscScan chain/);
  assert.match(dead.find((def) => def.id === 'snowscan')?.deadReason ?? '', /plan does not cover the SnowScan chain/);
  assert.match(dead.find((def) => def.id === 'etherscan-old-key-file')?.deadReason ?? '', /invalid/);
});

test('keys are read only from env by exact name; wrong spellings and dead names never flip a status', async () => {
  assert.equal(readApiKey({ OPENROUTER_API_KEY: OR_KEY }, 'OPENROUTER_API_KEY'), OR_KEY);
  assert.equal(readApiKey({ OPENROUTER_KEY: OR_KEY }, 'OPENROUTER_API_KEY'), undefined);
  assert.equal(readApiKey({ COINMARKETCAP_API: CMC_KEY }, 'COINMARKETCAP_API_KEY'), undefined);
  assert.equal(readApiKey({ CRYPTOCOMPARE_KEY: CC_KEY }, 'CRYPTOCOMPARE_API_KEY'), undefined);
  assert.equal(readApiKey({ OPENROUTER_API_KEY: '   ' }, 'OPENROUTER_API_KEY'), undefined);
  assert.equal(readApiKey(null, 'OPENROUTER_API_KEY'), undefined);

  const env = {
    OPENROUTER_KEY: OR_KEY,
    COINMARKETCAP_KEY: CMC_KEY,
    CRYPTOCOMPARE_KEY: CC_KEY,
    ETHERSCAN_API_KEY: ['old', 'etherscan', 'value'].join('-'),
    ONEINCH_API: ['dead', 'oneinch', 'value'].join('-'),
    GOOGLE_API_KEY: ['dead', 'google', 'value'].join('-'),
    GEMINI_API_KEY: ['dead', 'gemini', 'value'].join('-'),
    COINGECKO_API_KEY: ['dead', 'coingecko', 'value'].join('-'),
  };
  const { calls, fetchImpl } = fakeFetch(() => {
    throw new Error('no request may run without an exact working env name');
  });
  const rows = await collectApiStatuses(env, { fetchImpl, now: NOW });
  assert.equal(calls.length, 0);
  for (const row of rows) {
    if (row.working) {
      assert.equal(row.status, 'OFF', `${row.label} must be OFF without its exact env name`);
      assert.ok(row.detail.includes('not set'));
    } else {
      assert.equal(row.status, 'FAILED', `${row.label} must stay FAILED even with old env names set`);
    }
  }
  const oldEtherscan = rows.find((row) => row.id === 'etherscan-old-key-file');
  assert.equal(oldEtherscan?.status, 'FAILED');
  assert.equal(oldEtherscan?.readAtPt, LIVE_TEST_AT_PT);
});

test('missing keys are OFF with a PT read time and make no request', async () => {
  const { calls, fetchImpl } = fakeFetch(() => {
    throw new Error('no request expected');
  });
  const rows = await collectApiStatuses({}, { fetchImpl, now: NOW });
  assert.equal(calls.length, 0);
  for (const row of rows) {
    if (row.working) {
      assert.equal(row.status, 'OFF');
      assert.equal(row.readAtUtc, '2026-12-24T09:30:00.000Z');
      assert.equal(row.readAtPt, NOW_PT);
      assert.equal(row.readSource, 'key presence check');
    } else {
      assert.equal(row.status, 'FAILED');
      assert.equal(row.readAtPt, LIVE_TEST_AT_PT);
      assert.equal(row.readAtUtc, null);
    }
  }
  const table = formatApiRouteTable(rows, { env: {}, now: NOW() });
  assert.ok(table.includes('READY 0, OFF 3, FAILED 10'));
  assert.ok(table.includes('No key value was printed.'));
  for (const def of API_ROUTES) assert.ok(table.includes(def.label), `${def.label} must be printed`);
  assert.deepEqual(apiRouteSummary(rows), { total: 13, ready: 0, off: 3, failed: 10 });
  assert.equal(isPtTime(NOW_PT), true);
  assert.equal(isPtTime(LIVE_TEST_AT_PT), true);
  assert.equal(isPtTime('yesterday'), false);
});

test('healthy probes are READY with the right endpoint, header, value and PT time', async () => {
  const { calls, fetchImpl } = healthyFetch();
  const rows = await collectApiStatuses(SENTINELS, { fetchImpl, now: NOW });
  assert.equal(calls.length, 3, 'three working keys, three requests, no dead API request');
  assert.deepEqual(calls.map((call) => call.url).sort(), [COINMARKETCAP_URL, COINDESK_ETH_USD_URL, OPENROUTER_ENDPOINT].sort());
  for (const call of calls) {
    assert.ok(!call.url.includes(OR_KEY) && !call.url.includes(CMC_KEY) && !call.url.includes(CC_KEY), 'no key in a URL');
  }
  const cmc = rows.find((row) => row.id === 'coinmarketcap');
  const cc = rows.find((row) => row.id === 'cryptocompare');
  const or = rows.find((row) => row.id === 'openrouter');
  assert.equal(cmc?.status, 'READY');
  assert.equal(cmc?.valueUsd, 3210.5);
  assert.equal(cmc?.readAtPt, NOW_PT);
  assert.equal(cc?.status, 'READY');
  assert.equal(cc?.valueUsd, 3210.75);
  assert.match(cc?.detail ?? '', /data-api\.coindesk\.com/);
  assert.match(cc?.detail ?? '', /Min API deprecated 2023/);
  assert.equal(or?.status, 'READY');
  assert.match(or?.detail ?? '', /READY/);
  for (const row of rows.filter((entry) => !entry.working)) {
    assert.equal(row.status, 'FAILED');
    assert.equal(row.readAtPt, LIVE_TEST_AT_PT);
  }
  const table = formatApiRouteTable(rows, { env: SENTINELS, now: NOW() });
  assert.ok(table.includes('READY 3, OFF 0, FAILED 10'));
  for (const value of Object.values(SENTINELS)) {
    assert.equal(table.includes(value), false);
    assert.equal(JSON.stringify(rows).includes(value), false);
  }
  assert.deepEqual(apiRouteViolations(rows, { env: SENTINELS, output: table }), []);
  assert.equal(parseCoinMarketCapEthUsd({ data: { ETH: { quote: { USD: { price: 1 } } } } }), 1);
  assert.equal(parseCoinMarketCapEthUsd({ data: { ETH: { quote: { USD: { price: 0 } } } } }), undefined);
  assert.equal(parseCoinDeskEthUsd({ Data: { 'ETH-USD': { VALUE: 2 } } }), 2);
  assert.equal(parseCoinDeskEthUsd({ Data: { 'ETH-USD': { VALUE: '2' } } }), undefined);
  assert.equal(parseCoinDeskEthUsd({ USD: 2 }), undefined, 'the old Min API shape is not accepted');
  assert.equal(positivePrice(3210.5), 3210.5);
  assert.equal(positivePrice(0), undefined);
  assert.equal(positivePrice(-1), undefined);
  assert.equal(positivePrice('3210.5'), undefined);
  assert.equal(coinMarketCapErrorMessage({ status: { error_message: 'rate limited' } }), 'rate limited');
  assert.equal(coinMarketCapErrorMessage({}), undefined);
  assert.equal(coinDeskErrorMessage({ Err: { message: 'API key required' } }), 'API key required');
  assert.equal(coinDeskErrorMessage({ Data: {} }), undefined);
  assert.equal(parseOpenRouterReply({ choices: [{ message: { content: ' PRICED ' } }] }), 'PRICED');
  assert.equal(parseOpenRouterReply({ choices: [] }), undefined);
  assert.equal(parseOpenRouterReply({ error: { message: 'nope' } }), undefined);
  assert.equal(openRouterErrorMessage({ error: { message: 'invalid key' } }), 'invalid key');
  assert.equal(openRouterErrorMessage({ choices: [] }), undefined);
  assert.equal(apiRouteSummary(rows).ready, 3);
});

test('a provider failure is FAILED with the reason and never prints an echoed key', async () => {
  const echo = Object.values(SENTINELS).join(' ');
  const { calls, fetchImpl } = fakeFetch(
    () => new Response(`401 rejected ${echo} api_key=${CMC_KEY} Authorization: Bearer ${OR_KEY}`, { status: 401 }),
  );
  const rows = await collectApiStatuses(SENTINELS, { fetchImpl, now: NOW });
  assert.equal(calls.length, 3);
  for (const row of rows.filter((entry) => entry.working)) {
    assert.equal(row.status, 'FAILED');
    assert.match(row.detail, /HTTP 401/);
    assert.equal(row.readAtPt, NOW_PT);
    assert.equal(row.readSource, 'live probe');
  }
  const table = formatApiRouteTable(rows, { env: SENTINELS, now: NOW() });
  const serialized = JSON.stringify(rows);
  for (const value of Object.values(SENTINELS)) {
    assert.equal(serialized.includes(value), false);
    assert.equal(table.includes(value), false);
  }
  assert.deepEqual(apiRouteViolations(rows, { env: SENTINELS, output: table }), []);

  const thrown = fakeFetch(() => {
    throw new Error(`connect failed at https://example.invalid/?api_key=${CC_KEY} with ${OR_KEY}`);
  });
  const thrownRows = await collectApiStatuses(SENTINELS, { fetchImpl: thrown.fetchImpl, now: NOW });
  for (const row of thrownRows.filter((entry) => entry.working)) {
    assert.equal(row.status, 'FAILED');
    assert.match(row.detail, /request failed/);
  }
  const thrownTable = formatApiRouteTable(thrownRows, { env: SENTINELS, now: NOW() });
  for (const value of Object.values(SENTINELS)) {
    assert.equal(JSON.stringify(thrownRows).includes(value), false);
    assert.equal(thrownTable.includes(value), false);
  }
});

test('a CoinDesk Data API failure is FAILED with the reason and never falls back to the deprecated Min API', async () => {
  const { calls, fetchImpl } = fakeFetch(
    () => json({ Data: {}, Err: { message: 'API key required, please refer to the documentation' } }, 401),
  );
  const row = await probeApi('cryptocompare', { CRYPTOCOMPARE_API_KEY: CC_KEY }, { fetchImpl, now: NOW });
  assert.equal(row.status, 'FAILED');
  assert.match(row.detail, /HTTP 401/);
  assert.match(row.detail, /API key required/);
  assert.match(row.detail, /CoinDesk Data API/);
  assert.match(row.detail, /Min API deprecated since Nov 2023 \(canon X01-4, X02-2\)/);
  assert.equal(row.readAtPt, NOW_PT);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.url, COINDESK_ETH_USD_URL);
  assert.equal(calls[0]?.headers['x-api-key'], CC_KEY);
  assert.ok(!(calls[0]?.url ?? '').includes(CC_KEY));
  assert.ok(calls.every((call) => !call.url.includes('min-api')));
  assert.equal(JSON.stringify(row).includes(CC_KEY), false);

  const shared = readFileSync('src/api-routes.ts', 'utf8');
  assert.ok(shared.includes('docs/canon/11-cryptocompare.md'));
  assert.equal(shared.includes('min-api.cryptocompare.com'), false);
  assert.equal(shared.includes('/data/price?fsym='), false);
});

test('a dead API is never READY even when its env name is present, and its key is never read', async () => {
  const env = {
    ETHERSCAN_API_KEY: ['old', 'etherscan', 'live'].join('-'),
    GEMINI_API_KEY: ['google', 'dead', 'live'].join('-'),
    ONEINCH_API: ['oneinch', 'dead', 'live'].join('-'),
    COINGECKO_API_KEY: ['coingecko', 'dead', 'live'].join('-'),
    GOOGLE_API_KEY: ['google', 'name', 'live'].join('-'),
  };
  const { calls, fetchImpl } = fakeFetch(() => json({}));
  const rows = await collectApiStatuses(env, { fetchImpl, now: NOW });
  assert.equal(calls.length, 0, 'no dead API may make a request');
  for (const row of rows.filter((entry) => !entry.working)) {
    assert.equal(row.status, 'FAILED', `${row.label} must never be READY`);
    assert.equal(row.envName, null);
    assert.equal(row.readAtPt, LIVE_TEST_AT_PT);
  }
  const table = formatApiRouteTable(rows, { env, now: NOW() });
  assert.equal(/\| READY \|/.test(table), false, 'no dead row is printed READY when all working keys are missing');
  const one = await probeApi('messari', env, { fetchImpl, now: NOW });
  assert.equal(one.status, 'FAILED');
  assert.equal(calls.length, 0);
});

test('the check fails when a dead API is READY or OFF, or a key value is printed in rows or table', async () => {
  const { fetchImpl } = healthyFetch();
  const rows = await collectApiStatuses(SENTINELS, { fetchImpl, now: NOW });
  const table = formatApiRouteTable(rows, { env: SENTINELS, now: NOW() });
  assert.deepEqual(apiRouteViolations(rows, { env: SENTINELS, output: table }), []);

  const deadReady: ApiRouteRow[] = rows.map((row) =>
    row.id === 'messari' ? { ...row, status: 'READY' as const } : row,
  );
  assert.ok(
    apiRouteViolations(deadReady, { env: SENTINELS }).some(
      (problem) => problem.includes('dead API Messari') && problem.includes('reported READY'),
    ),
  );
  const deadOff: ApiRouteRow[] = rows.map((row) =>
    row.id === 'oneinch' ? { ...row, status: 'OFF' as const } : row,
  );
  assert.ok(
    apiRouteViolations(deadOff, { env: SENTINELS }).some((problem) => problem.includes('dead API 1inch')),
  );
  const leakedRow: ApiRouteRow[] = rows.map((row) =>
    row.id === 'cryptocompare' ? { ...row, detail: `${row.detail} ${CC_KEY}` } : row,
  );
  assert.ok(
    apiRouteViolations(leakedRow, { env: SENTINELS }).some(
      (problem) => problem.includes('CRYPTOCOMPARE_API_KEY') && problem.includes('printed in the API route rows'),
    ),
  );
  assert.ok(
    apiRouteViolations(rows, { env: SENTINELS, output: `${table}\n${OR_KEY}` }).some(
      (problem) => problem.includes('OPENROUTER_API_KEY') && problem.includes('printed in the API route table'),
    ),
  );
  const missing = rows.filter((row) => row.id !== 'google');
  assert.ok(apiRouteViolations(missing, { env: SENTINELS }).some((problem) => problem.includes('missing from the route table')));
  const noValue: ApiRouteRow[] = rows.map((row) =>
    row.id === 'coinmarketcap' ? { ...row, valueUsd: undefined } : row,
  );
  assert.ok(apiRouteViolations(noValue, { env: SENTINELS }).some((problem) => problem.includes('without a positive ETH/USD value')));
  const badPt: ApiRouteRow[] = rows.map((row) => (row.id === 'openrouter' ? { ...row, readAtPt: 'yesterday' } : row));
  assert.ok(apiRouteViolations(badPt, { env: SENTINELS }).some((problem) => problem.includes('no valid PT read time')));
});

test('the scrub masks exact env values, keyed URL params, bearer tokens and API key headers', () => {
  const text = `a ${OR_KEY} b ${CMC_KEY} c ${CC_KEY} ?api_key=abcdef123456&x=1 Authorization: Bearer abcdef1234567890 x-api-key: zzzz-secret`;
  const out = scrubKeyValues(text, SENTINELS);
  for (const value of Object.values(SENTINELS)) assert.equal(out.includes(value), false);
  assert.match(out, /api_key=\*\*\*&x=1/);
  assert.match(out, /Authorization: Bearer \*\*\*/);
  assert.match(out, /x-api-key: \*\*\*/);
  assert.equal(scrubKeyValues('plain text', {}), 'plain text');
  assert.equal(formatPtTime('2026-12-24T09:30:00.000Z'), NOW_PT);
  assert.equal(formatPtTime('2026-07-01T19:30:00.000Z'), '2026-07-01 12:30:00 PDT');
  assert.throws(() => formatPtTime('not a date'), /invalid date/);
});

test('the working price APIs are wired into price-usd, the scanners and the swap cost path', () => {
  const price = readFileSync('src/price-usd.ts', 'utf8');
  assert.ok(price.includes("from './api-routes.js'"));
  assert.ok(price.includes('COINMARKETCAP_URL'));
  assert.ok(price.includes('COINDESK_ETH_USD_URL'));
  assert.ok(price.includes('readApiKey(env, \'COINMARKETCAP_API_KEY\')'));
  assert.ok(price.includes('readApiKey(env, \'CRYPTOCOMPARE_API_KEY\')'));
  assert.equal(price.includes('min-api.cryptocompare.com'), false);
  const market = readFileSync('src/market.ts', 'utf8');
  assert.ok(market.includes('priceConfigFromEnv'));
  assert.ok(market.includes('createEthUsdPrice'));
  const arb = readFileSync('scripts/arbitrage-scan.ts', 'utf8');
  assert.ok(arb.includes('createEthUsdPrice'));
  assert.ok(arb.includes('priceConfigFromEnv(process.env)'));
  assert.ok(arb.includes('ethUsd: baseUsd'));
  assert.ok(arb.includes('marketStatus'));
  const eyes = readFileSync('scripts/eyes-scan.ts', 'utf8');
  assert.ok(eyes.includes('createEthUsdPrice'));
  assert.ok(eyes.includes('priceConfigFromEnv(process.env)'));
  assert.ok(eyes.includes('ethUsdSource'));
  const envExample = readFileSync('.env.example', 'utf8');
  assert.match(envExample, /^COINMARKETCAP_API_KEY=$/m);
  assert.match(envExample, /^CRYPTOCOMPARE_API_KEY=$/m);
  assert.match(envExample, /^# OPENROUTER_API_KEY=$/m);
});

test('the model fallback and deploy upload are wired for OpenRouter, CoinMarketCap and CryptoCompare', () => {
  const providers = readFileSync('cloud-brain/src/providers.ts', 'utf8');
  for (const route of ['/api/price/coinmarketcap', '/api/price/cryptocompare', '/api/model/fallback']) {
    assert.ok(providers.includes(route), `providers.ts must route ${route}`);
  }
  assert.ok(providers.includes("from '../../src/api-routes.js'"));
  const gemini = readFileSync('cloud-brain/src/gemini.ts', 'utf8');
  assert.ok(gemini.includes("from '../../src/api-routes.js'"));
  assert.ok(gemini.includes('OPENROUTER_DEFAULT_MODEL'));
  const order = /if \(env\.OPENROUTER_API_KEY\?\.trim\(\)\) out\.push\('openrouter'\);[\s\S]*if \(env\.GEMINI_API_KEY\?\.trim\(\)\) out\.push\('gemini'\);/.exec(gemini);
  assert.ok(order, 'OpenRouter is tried before Gemini when its key is set');
  const deploy = readFileSync('cloud-brain/src/deploy-check.ts', 'utf8');
  const optional = /export const OPTIONAL_WORKER_SECRETS = \[([\s\S]*?)\] as const;/.exec(deploy)?.[1] ?? '';
  for (const name of WORKING_API_ENV_NAMES) assert.ok(optional.includes(`'${name}'`), `${name} must be uploaded when present`);
  const required = /export const REQUIRED_WORKER_SECRETS = \[([\s\S]*?)\] as const;/.exec(deploy)?.[1] ?? '';
  assert.equal(required.includes('OPENROUTER_API_KEY'), false, 'the deploy gate stays unchanged');
  assert.equal(required.includes('COINMARKETCAP_API_KEY'), false);
  assert.equal(required.includes('CRYPTOCOMPARE_API_KEY'), false);
});

test('MarketReader gas USD uses CoinMarketCap, then the CoinDesk Data API, then the oracle', async () => {
  const client = withOverrides(realClient(), {
    getGasPrice: async () => 1_000_000n,
    readContract: async () => 0n,
  });
  const cfg = testConfig({
    poolAddress: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5',
    oracle: '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156',
    weth: '0x4200000000000000000000000000000000000006',
    gasLimit: 1_000_000n,
  });
  const MARKET_CC = 1_475.42;
  const { calls, fetchImpl } = fakeFetch((call) => {
    if (call.url === COINMARKETCAP_URL) return json({ status: { error_message: 'rate limited' } }, 429);
    if (call.url === COINDESK_ETH_USD_URL) {
      assert.equal(call.headers['x-api-key'], CC_KEY);
      return json({ Data: { 'ETH-USD': { VALUE: MARKET_CC } }, Err: {} });
    }
    throw new Error('unexpected url');
  });
  const price = createEthUsdPrice(
    { coinmarketcapKey: CMC_KEY, cryptocompareKey: CC_KEY },
    { fetchImpl, log: { warn: () => undefined, error: () => undefined } },
  );
  const market = new MarketReader(client, cfg);
  market.useEthPrice(price);
  const gas = await market.gasPrice();
  const expected = (Number(1_000_000n) * Number(1_000_000n) * MARKET_CC) / 1e18;
  assert.ok(Math.abs(gas.gasUsd - expected) < 1e-12, 'swap cost gas USD is priced by the CoinDesk Data API ETH/USD');
  assert.equal(market.ethUsdReading()?.source, 'cryptocompare');
  assert.equal(calls.length, 2);
  assert.ok(calls.every((call) => !call.url.includes('min-api')));
});
