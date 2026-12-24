/**
 * Offline check for the API route layer. No real key and no network are used:
 * every scenario runs with fake env values and a stub fetch.
 *
 * It fails when:
 *  - a dead API is reported READY (or OFF) instead of FAILED;
 *  - any env key value is printed in the rows or in the route table;
 *  - the registry or an env read drifts from the three exact working names;
 *  - the CryptoCompare route uses the deprecated Min API instead of the
 *    CoinDesk Data API endpoint the canon proves;
 *  - the wiring is missing: price-usd and the scanners do not read the shared
 *    price route, the Cloud Brain routes are absent, the fallback writer does
 *    not prefer OpenRouter, or the deploy optional list does not upload the
 *    three working keys.
 *
 *   npm run check:api-routes
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  API_ROUTES,
  COINDESK_ETH_USD_URL,
  COINMARKETCAP_URL,
  LIVE_TEST_AT_PT,
  OPENROUTER_DEFAULT_MODEL,
  OPENROUTER_ENDPOINT,
  WORKING_API_ENV_NAMES,
  apiRouteViolations,
  collectApiStatuses,
  formatApiRouteTable,
  scrubKeyValues,
  type ApiRouteRow,
} from '../src/api-routes.js';

const ROOT = process.cwd();
const failures: string[] = [];
const fail = (message: string): void => {
  failures.push(message);
};

function read(rel: string): string {
  const path = join(ROOT, rel);
  if (!existsSync(path)) {
    fail(`${rel} is missing`);
    return '';
  }
  return readFileSync(path, 'utf8');
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

// Fake values built from parts, so no tracked file holds a key-shaped literal.
const SENTINELS = {
  OPENROUTER_API_KEY: ['m334', 'openrouter', 'sentinel', 'value'].join('-'),
  COINMARKETCAP_API_KEY: ['m334', 'coinmarketcap', 'sentinel', 'value'].join('-'),
  CRYPTOCOMPARE_API_KEY: ['m334', 'cryptocompare', 'sentinel', 'value'].join('-'),
} as const;

const OTHER_VALUES = [
  ['m334', 'wrong', 'openrouter'].join('-'),
  ['m334', 'wrong', 'coinmarketcap'].join('-'),
  ['m334', 'wrong', 'cryptocompare'].join('-'),
  ['m334', 'dead', 'etherscan'].join('-'),
  ['m334', 'dead', 'oneinch'].join('-'),
  ['m334', 'dead', 'google'].join('-'),
];

const FIXED_NOW = () => new Date('2026-12-24T09:30:00.000Z');

function headerOf(init: RequestInit | undefined, name: string): string | undefined {
  if (init?.headers === undefined) return undefined;
  const headers = new Headers(init.headers);
  return headers.get(name) ?? undefined;
}

// ---------------------------------------------------------------------------
// 1. Registry shape and exact env names
// ---------------------------------------------------------------------------
{
  const working = API_ROUTES.filter((def) => def.working);
  const dead = API_ROUTES.filter((def) => !def.working);
  if (API_ROUTES.length !== 13) fail(`registry has ${API_ROUTES.length} APIs, expected 13`);
  if (working.length !== 3) fail(`registry has ${working.length} working APIs, expected 3`);
  if (dead.length !== 10) fail(`registry has ${dead.length} dead APIs, expected 10`);
  const names = working.map((def) => def.envName);
  const expected = ['OPENROUTER_API_KEY', 'COINMARKETCAP_API_KEY', 'CRYPTOCOMPARE_API_KEY'];
  if (JSON.stringify(names) !== JSON.stringify(expected)) {
    fail(`working env names are ${JSON.stringify(names)}, expected ${JSON.stringify(expected)}`);
  }
  if (JSON.stringify([...WORKING_API_ENV_NAMES]) !== JSON.stringify(expected)) {
    fail('WORKING_API_ENV_NAMES drifted from the three exact names');
  }
  for (const def of dead) {
    if (def.envName !== null) fail(`dead API ${def.id} has an env name; it must read no env`);
    if (def.working) fail(`dead API ${def.id} is marked working`);
    if (def.deadReason === undefined || def.deadReason.trim() === '') {
      fail(`dead API ${def.id} has no recorded FAILED reason`);
    }
  }
  if (!COINMARKETCAP_URL.startsWith('https://pro-api.coinmarketcap.com/')) {
    fail('CoinMarketCap endpoint drifted from the documented pro-api host');
  }
  if (!COINDESK_ETH_USD_URL.startsWith('https://data-api.coindesk.com/index/cc/v1/latest/tick')) {
    fail('CryptoCompare route does not use the CoinDesk Data API endpoint the canon proves');
  }
  if (OPENROUTER_ENDPOINT !== 'https://openrouter.ai/api/v1/chat/completions') {
    fail('OpenRouter endpoint drifted from /api/v1/chat/completions');
  }
}

// ---------------------------------------------------------------------------
// 2. Scenario A: the three working keys set, every provider answers
// ---------------------------------------------------------------------------
let goodRows: ApiRouteRow[] = [];
{
  const env: Record<string, string> = { ...SENTINELS };
  const calls: string[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push(url);
    for (const value of Object.values(SENTINELS)) {
      if (url.includes(value)) fail('a sentinel key value was put in a request URL');
    }
    if (url === COINMARKETCAP_URL) {
      if (headerOf(init, 'X-CMC_PRO_API_KEY') !== SENTINELS.COINMARKETCAP_API_KEY) {
        fail('CoinMarketCap probe did not send X-CMC_PRO_API_KEY in the header');
      }
      return jsonResponse({ data: { ETH: { quote: { USD: { price: 3210.5 } } } } });
    }
    if (url === COINDESK_ETH_USD_URL) {
      if (headerOf(init, 'x-api-key') !== SENTINELS.CRYPTOCOMPARE_API_KEY) {
        fail('CryptoCompare probe did not send x-api-key in the header');
      }
      return jsonResponse({ Data: { 'ETH-USD': { TYPE: 'INDICATOR', VALUE: 3210.75 } }, Err: {} });
    }
    if (url === OPENROUTER_ENDPOINT) {
      if (headerOf(init, 'authorization') !== `Bearer ${SENTINELS.OPENROUTER_API_KEY}`) {
        fail('OpenRouter probe did not send the Bearer header');
      }
      if (!(typeof init?.body === 'string' && init.body.includes(OPENROUTER_DEFAULT_MODEL))) {
        fail('OpenRouter probe did not name the default fallback model');
      }
      return jsonResponse({ choices: [{ message: { content: 'READY' } }] });
    }
    fail(`unexpected outbound request to ${scrubKeyValues(url, env).split('?')[0]}`);
    return jsonResponse({}, 404);
  }) as typeof fetch;

  goodRows = await collectApiStatuses(env, { fetchImpl, now: FIXED_NOW });
  if (calls.length !== 3) fail(`three working keys made ${calls.length} requests, expected 3`);
  for (const row of goodRows) {
    if (row.working && row.status !== 'READY') {
      fail(`working API ${row.label} is ${row.status} when every provider answers`);
    }
    if (!row.working) {
      if (row.status !== 'FAILED') fail(`dead API ${row.label} is ${row.status}; dead APIs must be FAILED`);
      if (row.readAtPt !== LIVE_TEST_AT_PT) {
        fail(`dead API ${row.label} does not carry the recorded live-test PT time`);
      }
    }
  }
  const table = formatApiRouteTable(goodRows, { env, now: FIXED_NOW() });
  for (const problem of apiRouteViolations(goodRows, { env, output: table })) fail(problem);
  for (const value of Object.values(SENTINELS)) {
    if (table.includes(value)) fail('a sentinel key value is printed in the healthy route table');
  }
  for (const word of ['READY', 'OFF', 'FAILED', 'Last read (PT)', '2026-12-24 01:30:00 PST']) {
    if (!table.includes(word)) fail(`healthy route table is missing ${JSON.stringify(word)}`);
  }
  if (!table.includes('data-api.coindesk.com')) {
    fail('healthy route table does not name the CoinDesk Data API host for CryptoCompare');
  }
}

// ---------------------------------------------------------------------------
// 3. Scenario B: providers fail and echo every key back
// ---------------------------------------------------------------------------
{
  const env: Record<string, string> = { ...SENTINELS };
  const echo = Object.values(SENTINELS).join(' ');
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const key =
      url === COINMARKETCAP_URL
        ? SENTINELS.COINMARKETCAP_API_KEY
        : url === COINDESK_ETH_USD_URL
          ? SENTINELS.CRYPTOCOMPARE_API_KEY
          : SENTINELS.OPENROUTER_API_KEY;
    return new Response(`401 rejected ${echo} api_key=${key} Bearer ${key}`, { status: 401 });
  }) as typeof fetch;
  const rows = await collectApiStatuses(env, { fetchImpl, now: FIXED_NOW });
  for (const row of rows) {
    if (row.working && row.status !== 'FAILED') {
      fail(`working API ${row.label} is ${row.status} when the provider answers 401`);
    }
  }
  const table = formatApiRouteTable(rows, { env, now: FIXED_NOW() });
  const serialized = JSON.stringify(rows);
  for (const value of Object.values(SENTINELS)) {
    if (serialized.includes(value)) fail('a sentinel key value is printed in the FAILED rows');
    if (table.includes(value)) fail('a sentinel key value is printed in the FAILED route table');
  }
  for (const problem of apiRouteViolations(rows, { env, output: table })) fail(problem);

  const throwing = (async () => {
    throw new Error(`connect failed for ${echo} at https://example.invalid/?api_key=${SENTINELS.COINMARKETCAP_API_KEY}`);
  }) as typeof fetch;
  const thrownRows = await collectApiStatuses(env, { fetchImpl: throwing, now: FIXED_NOW });
  const thrownTable = formatApiRouteTable(thrownRows, { env, now: FIXED_NOW() });
  for (const row of thrownRows) {
    if (row.working && row.status !== 'FAILED') {
      fail(`working API ${row.label} is ${row.status} when fetch throws`);
    }
  }
  for (const value of Object.values(SENTINELS)) {
    if (JSON.stringify(thrownRows).includes(value)) fail('a sentinel key value is printed in a thrown-error row');
    if (thrownTable.includes(value)) fail('a sentinel key value is printed in a thrown-error table');
  }
  for (const problem of apiRouteViolations(thrownRows, { env, output: thrownTable })) fail(problem);
}

// ---------------------------------------------------------------------------
// 4. Scenario C: keys missing, wrong spellings and dead-API names present
// ---------------------------------------------------------------------------
{
  const env: Record<string, string> = {
    OPENROUTER_KEY: OTHER_VALUES[0] ?? '',
    COINMARKETCAP_KEY: OTHER_VALUES[1] ?? '',
    CRYPTOCOMPARE_KEY: OTHER_VALUES[2] ?? '',
    ETHERSCAN_API_KEY: OTHER_VALUES[3] ?? '',
    ONEINCH_API: OTHER_VALUES[4] ?? '',
    GOOGLE_API_KEY: OTHER_VALUES[5] ?? '',
    GEMINI_API_KEY: OTHER_VALUES[5] ?? '',
    COINGECKO_API_KEY: OTHER_VALUES[5] ?? '',
    ALCHEMY_API_KEY: OTHER_VALUES[5] ?? '',
    BSCSCAN_API_KEY: OTHER_VALUES[5] ?? '',
    SNOWSCAN_API_KEY: OTHER_VALUES[5] ?? '',
    CIRCLE_API_KEY: OTHER_VALUES[5] ?? '',
    MESSARI_API_KEY: OTHER_VALUES[5] ?? '',
    THEGRAPH_API_KEY: OTHER_VALUES[5] ?? '',
  };
  let calls = 0;
  const fetchImpl = (async () => {
    calls += 1;
    return jsonResponse({});
  }) as typeof fetch;
  const rows = await collectApiStatuses(env, { fetchImpl, now: FIXED_NOW });
  if (calls !== 0) fail(`a missing key or a dead API name made ${calls} request(s); expected 0`);
  for (const row of rows) {
    if (row.working && row.status !== 'OFF') {
      fail(`working API ${row.label} is ${row.status} with no exact-name key; expected OFF`);
    }
    if (!row.working && row.status !== 'FAILED') {
      fail(`dead API ${row.label} is ${row.status} with its old env name set; expected FAILED`);
    }
  }
  const table = formatApiRouteTable(rows, { env, now: FIXED_NOW() });
  for (const problem of apiRouteViolations(rows, { env, output: table })) fail(problem);
  for (const value of OTHER_VALUES) {
    if (table.includes(value)) fail('an unrelated env value is printed in the route table');
  }
  if (!table.includes('OFF')) fail('missing keys are not reported as OFF');
}

// ---------------------------------------------------------------------------
// 5. Self-test: the violation check itself catches dead-READY and a printed key
// ---------------------------------------------------------------------------
{
  const env: Record<string, string> = { ...SENTINELS };
  const deadReady: ApiRouteRow[] = goodRows.map((row) =>
    row.id === 'messari' ? { ...row, status: 'READY' as const } : row,
  );
  const deadProblems = apiRouteViolations(deadReady, { env });
  if (!deadProblems.some((problem) => problem.includes('dead API Messari') && problem.includes('READY'))) {
    fail('the violation check does not fail when a dead API is reported READY');
  }
  const deadOff = goodRows.map((row) =>
    row.id === 'oneinch' ? { ...row, status: 'OFF' as const } : row,
  );
  if (!apiRouteViolations(deadOff, { env }).some((problem) => problem.includes('dead API 1inch'))) {
    fail('the violation check does not fail when a dead API is reported OFF');
  }
  const leakedRows: ApiRouteRow[] = goodRows.map((row) =>
    row.id === 'coinmarketcap'
      ? { ...row, detail: `${row.detail} ${SENTINELS.COINMARKETCAP_API_KEY}` }
      : row,
  );
  if (
    !apiRouteViolations(leakedRows, { env }).some(
      (problem) => problem.includes('COINMARKETCAP_API_KEY') && problem.includes('printed'),
    )
  ) {
    fail('the violation check does not fail when a key value is printed in a row');
  }
  const cleanTable = formatApiRouteTable(goodRows, { env, now: FIXED_NOW() });
  const leakedTable = `${cleanTable}\n${SENTINELS.OPENROUTER_API_KEY}`;
  if (
    !apiRouteViolations(goodRows, { env, output: leakedTable }).some(
      (problem) => problem.includes('OPENROUTER_API_KEY') && problem.includes('printed'),
    )
  ) {
    fail('the violation check does not fail when a key value is printed in the table');
  }
  const missingRow = goodRows.filter((row) => row.id !== 'cryptocompare');
  if (!apiRouteViolations(missingRow, { env }).some((problem) => problem.includes('missing from the route table'))) {
    fail('the violation check does not fail when an API row is missing');
  }
}

// ---------------------------------------------------------------------------
// 6. Static wiring checks
// ---------------------------------------------------------------------------
{
  const shared = read('src/api-routes.ts');
  const sharedCode = shared.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, '$1');
  if (/from\s+'(?:node:)?(?:fs|child_process|http|https|net)'/.test(sharedCode) || /\bprocess\.env\b/.test(sharedCode)) {
    fail('src/api-routes.ts must be pure: no file/network module import and no ambient process.env');
  }
  if (/\b(?:readFileSync|existsSync|readFile)\s*\(/.test(sharedCode)) {
    fail('src/api-routes.ts must not read files or old key files');
  }
  if (/min-api\./i.test(shared)) fail('src/api-routes.ts names the deprecated Min API host');
  const apiKeyNames = [
    ...new Set(shared.match(/(?<![A-Za-z0-9_-])[A-Z][A-Z0-9_]*_API_KEY\b/g) ?? []),
  ].sort();
  if (JSON.stringify(apiKeyNames) !== JSON.stringify([...WORKING_API_ENV_NAMES].sort())) {
    fail(`src/api-routes.ts names env keys ${JSON.stringify(apiKeyNames)}; only the three working names may appear`);
  }
  if (shared.includes('ETHERSCAN_API_KEY')) {
    fail('src/api-routes.ts must not touch ETHERSCAN_API_KEY');
  }
  if (!shared.includes('docs/canon/11-cryptocompare.md')) {
    fail('src/api-routes.ts does not record the CryptoCompare canon check');
  }
  if (!/Min API deprecated/i.test(shared)) {
    fail('src/api-routes.ts does not mark the Min API as deprecated');
  }

  const cli = read('scripts/api-routes.ts');
  if (cli !== '') {
    if (!cli.includes('loadEnvLayers()')) fail('scripts/api-routes.ts must load env layers before reading keys');
    if (!cli.includes('collectApiStatuses(process.env')) fail('scripts/api-routes.ts must read keys from process.env by exact name');
    if (!cli.includes('formatApiRouteTable')) fail('scripts/api-routes.ts must print the shared route table');
    if (cli.includes('readFileSync')) fail('scripts/api-routes.ts must not read key files');
    if (/min-api\./i.test(cli)) fail('scripts/api-routes.ts names the deprecated Min API host');
  }

  const price = read('src/price-usd.ts');
  if (price !== '') {
    if (!price.includes("from './api-routes.js'")) fail('src/price-usd.ts must use the shared API route layer');
    for (const token of ['COINMARKETCAP_URL', 'COINDESK_ETH_USD_URL', 'parseCoinMarketCapEthUsd', 'parseCoinDeskEthUsd']) {
      if (!price.includes(token)) fail(`src/price-usd.ts does not use ${token} from the shared layer`);
    }
    if (/min-api\./i.test(price)) fail('src/price-usd.ts names the deprecated Min API host');
    if (price.includes('/data/price?fsym=ETH')) fail('src/price-usd.ts still calls the deprecated Min API path');
    if (!price.includes('CoinDesk Data API')) fail('src/price-usd.ts does not name the CoinDesk Data API');
  }

  const arb = read('scripts/arbitrage-scan.ts');
  if (arb !== '') {
    for (const token of ['createEthUsdPrice', 'priceConfigFromEnv', 'ethUsd']) {
      if (!arb.includes(token)) fail(`scripts/arbitrage-scan.ts does not wire the market price into arbitrage math (${token})`);
    }
    if (/min-api\./i.test(arb)) fail('scripts/arbitrage-scan.ts names the deprecated Min API host');
  }

  const eyes = read('scripts/eyes-scan.ts');
  if (eyes !== '') {
    for (const token of ['createEthUsdPrice', 'priceConfigFromEnv', 'ethUsd']) {
      if (!eyes.includes(token)) fail(`scripts/eyes-scan.ts does not wire the market price into arbitrage math (${token})`);
    }
    if (/min-api\./i.test(eyes)) fail('scripts/eyes-scan.ts names the deprecated Min API host');
  }

  const providers = read('cloud-brain/src/providers.ts');
  if (providers !== '') {
    for (const route of ['/api/price/coinmarketcap', '/api/price/cryptocompare', '/api/model/fallback']) {
      if (!providers.includes(route)) fail(`cloud-brain/src/providers.ts is missing route ${route}`);
    }
    if (!providers.includes("from '../../src/api-routes.js'")) {
      fail('cloud-brain/src/providers.ts must use the shared API route layer');
    }
    if (!providers.includes('collectApiStatuses') || !providers.includes('probeApi')) {
      fail('cloud-brain/src/providers.ts must probe through the shared layer');
    }
  }

  const gemini = read('cloud-brain/src/gemini.ts');
  if (gemini !== '') {
    if (!gemini.includes('OPENROUTER_API_KEY')) fail('cloud-brain/src/gemini.ts does not wire OPENROUTER_API_KEY');
    if (!gemini.includes("from '../../src/api-routes.js'")) {
      fail('cloud-brain/src/gemini.ts must use the shared OpenRouter endpoint constant');
    }
    const order = /OPENROUTER_API_KEY[\s\S]{0,160}out\.push\('openrouter'\)[\s\S]{0,200}GEMINI_API_KEY[\s\S]{0,120}out\.push\('gemini'\)/.test(gemini);
    if (!order) fail('cloud-brain/src/gemini.ts must try OpenRouter before Gemini when its key is set');
  }

  const deploy = read('cloud-brain/src/deploy-check.ts');
  const arrayConst = (source: string, name: string): string[] => {
    const match = new RegExp(`export const ${name} = \\[([\\s\\S]*?)\\] as const;`).exec(source);
    return match === null ? [] : [...(match[1] ?? '').matchAll(/'([^']+)'/g)].map((hit) => hit[1] ?? '');
  };
  const required = arrayConst(deploy, 'REQUIRED_WORKER_SECRETS');
  const optional = arrayConst(deploy, 'OPTIONAL_WORKER_SECRETS');
  const expectedRequired = ['BRAIN_TOKEN', 'GEMINI_API_KEY', 'GITHUB_TOKEN', 'SUPABASE_SERVICE_ROLE_KEY'];
  if (JSON.stringify(required) !== JSON.stringify(expectedRequired)) {
    fail('cloud-brain/src/deploy-check.ts REQUIRED_WORKER_SECRETS changed; the deploy gate must stay as it was');
  }
  for (const name of WORKING_API_ENV_NAMES) {
    if (!optional.includes(name)) fail(`cloud-brain/src/deploy-check.ts optional upload list is missing ${name}`);
    if (required.includes(name)) fail(`cloud-brain/src/deploy-check.ts required list must not add ${name}`);
  }

  const envExample = read('.env.example');
  if (envExample !== '') {
    for (const re of [/^COINMARKETCAP_API_KEY=$/m, /^CRYPTOCOMPARE_API_KEY=$/m, /^# OPENROUTER_API_KEY=$/m]) {
      if (!re.test(envExample)) fail(`.env.example is missing the exact env name ${String(re)}`);
    }
  }

  const pkgText = read('package.json');
  let pkgScripts: Record<string, string> = {};
  try {
    pkgScripts = (JSON.parse(pkgText) as { scripts?: Record<string, string> }).scripts ?? {};
  } catch {
    // strict: a broken package.json is reported as a failed check, not ignored
    fail('package.json is not valid JSON');
  }
  if (pkgScripts['api:routes'] === undefined) fail('package.json has no api:routes script');
  if (pkgScripts['check:api-routes'] === undefined) fail('package.json has no check:api-routes script');
  if (!String(pkgScripts.verify ?? '').includes('npm run check:api-routes')) {
    fail('package.json verify chain does not run npm run check:api-routes');
  }

  const cloudReadme = read('cloud-brain/README.md');
  const cloudflareDoc = read('docs/CLOUDFLARE.md');
  for (const [file, text] of [
    ['cloud-brain/README.md', cloudReadme],
    ['docs/CLOUDFLARE.md', cloudflareDoc],
  ] as const) {
    if (text === '') continue;
    for (const token of ['/api/price/coinmarketcap', '/api/price/cryptocompare', '/api/model/fallback']) {
      if (!text.includes(token)) fail(`${file} does not document route ${token}`);
    }
  }
  for (const name of WORKING_API_ENV_NAMES) {
    if (!cloudReadme.includes(name)) fail(`cloud-brain/README.md does not name ${name}`);
    if (!cloudflareDoc.includes(name)) fail(`docs/CLOUDFLARE.md does not name ${name}`);
  }
}

if (failures.length > 0) {
  console.error(`api routes check FAILED: ${failures.length} problem(s)`);
  for (const problem of failures) console.error(`  - FAILED: ${problem}`);
  process.exit(1);
}

console.log(
  'api routes check OK: 13 APIs (3 working, 10 dead), PT read times, no key value printed, dead API never READY, CoinDesk Data API endpoint, price and model wiring present',
);
