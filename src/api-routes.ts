// PURPOSE: One API route layer for the working keys and the dead APIs.
/**
 * One API route layer for the working keys and the dead APIs.
 *
 * Chenzo's live test at 2026-12-23 2:23 PM PT found exactly three working API
 * keys: OPENROUTER_API_KEY, COINMARKETCAP_API_KEY and CRYPTOCOMPARE_API_KEY.
 * Ten other APIs are dead or refused. This module owns the one registry, the
 * one env reader, the probes, the status words and the key scrub:
 *
 *  - Every key is read only from the given env object, by exact variable name.
 *    No alias, no old key file, no file read and no ambient process.env here.
 *  - Every API prints as READY, OFF (key missing) or FAILED with its last PT
 *    read time. A dead API is always FAILED with the recorded live-test reason
 *    and its key is never read, so a dead key can never show READY.
 *  - No key value leaves this module: every failure detail is scrubbed with the
 *    exact env values and the usual keyed-URL / auth header shapes.
 *
 * CryptoCompare uses the CoinDesk Data API endpoint the canon proves
 * (docs/canon/11-cryptocompare.md: base https://data-api.coindesk.com, X01-4
 * and X02-2; auth header x-api-key, X02-4). The old Min API is deprecated
 * since November 2023 and is never called. If the Data API does not answer,
 * the API is FAILED with the reason.
 *
 * Pure: built-ins only (Intl, JSON, fetch). The root keeper, the scripts and
 * the Cloud Brain Worker all import this same module.
 */

/** The live test Chenzo ran on 2026-12-23 at 2:23 PM PT. */
import { budgetedFetch } from './rate-budget.js';

export const LIVE_TEST_AT_PT = '2026-12-23 02:23 PM PST';
export const LIVE_TEST_SOURCE = 'Chenzo live test, 2026-12-23 2:23 PM PT';

export const COINMARKETCAP_URL =
  'https://pro-api.coinmarketcap.com/v1/cryptocurrency/quotes/latest?symbol=ETH&convert=USD';

/** CoinDesk Data API index latest tick, the CryptoCompare replacement (canon X01-4, X02-2, X02-4). */
export const COINDESK_ETH_USD_URL =
  'https://data-api.coindesk.com/index/cc/v1/latest/tick?market=ccix&instruments=ETH-USD';

const COINMARKETCAP_LIST_BASE = 'https://pro-api.coinmarketcap.com/v1/cryptocurrency/quotes/latest';
const COINDESK_LIST_BASE = 'https://data-api.coindesk.com/index/cc/v1/latest/tick';

function tokenList(items: readonly string[], label: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of items) {
    const value = String(raw ?? '').trim().toUpperCase();
    if (value === '') continue;
    if (!/^[A-Z0-9._$-]+$/.test(value)) {
      throw new Error(`${label} ${JSON.stringify(raw)} must contain only letters, digits, '.', '_', '$' or '-'`);
    }
    if (seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  if (out.length === 0) throw new Error(`${label} list must contain at least one symbol`);
  return out;
}

/**
 * One CoinMarketCap quotes/latest request for a symbol list. The endpoint
 * accepts a comma-separated `symbol` list, so all requested tokens ride one
 * call. For `['ETH']` this is the exact single-symbol URL already used by the
 * ETH/USD reader.
 */
export function coinMarketCapQuotesUrl(symbols: readonly string[]): string {
  const list = tokenList(symbols, 'CoinMarketCap symbol');
  return `${COINMARKETCAP_LIST_BASE}?symbol=${list.map(encodeURIComponent).join(',')}&convert=USD`;
}

/**
 * One CoinDesk Data API latest/tick request for an instrument list. The
 * endpoint accepts a comma-separated `instruments` list, so all requested
 * tokens ride one call. For `['ETH-USD']` this is the exact single-instrument
 * URL already used by the ETH/USD reader.
 */
export function coinDeskTickUrl(instruments: readonly string[]): string {
  const list = tokenList(instruments, 'CoinDesk instrument');
  return `${COINDESK_LIST_BASE}?market=ccix&instruments=${list.map(encodeURIComponent).join(',')}`;
}

export const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
export const OPENROUTER_DEFAULT_MODEL = 'google/gemini-2.0-flash-exp:free';

/** The exact env names of the three live-tested working keys, in Chenzo's order. */
export const WORKING_API_ENV_NAMES = [
  'OPENROUTER_API_KEY',
  'COINMARKETCAP_API_KEY',
  'CRYPTOCOMPARE_API_KEY',
] as const;

export type WorkingApiEnvName = (typeof WORKING_API_ENV_NAMES)[number];

export const WORKING_API_IDS = ['openrouter', 'coinmarketcap', 'cryptocompare'] as const;

export const DEAD_API_IDS = [
  'etherscan-old-key-file',
  'bscscan',
  'snowscan',
  'google',
  'circle',
  'alchemy',
  'coingecko',
  'oneinch',
  'the-graph',
  'messari',
] as const;

export type WorkingApiId = (typeof WORKING_API_IDS)[number];
export type DeadApiId = (typeof DEAD_API_IDS)[number];
export type ApiId = WorkingApiId | DeadApiId;

export type ApiRouteStatus = 'READY' | 'OFF' | 'FAILED';

export interface ApiRouteDefinition {
  readonly id: ApiId;
  readonly label: string;
  /** Exact env name for a working API; null for a dead API (its env is never read). */
  readonly envName: WorkingApiEnvName | null;
  readonly route: string;
  readonly endpoint: string | null;
  readonly consumer: string;
  readonly working: boolean;
  /** Recorded reason for a dead API; absent for a working API. */
  readonly deadReason?: string;
}

const PRICE_CONSUMER =
  'src/price-usd.ts -> src/market.ts swap cost USD; scripts/arbitrage-scan.ts and scripts/eyes-scan.ts arbitrage net';

/** The one API registry. Working three first in Chenzo's order, then the ten dead APIs. */
export const API_ROUTES: readonly ApiRouteDefinition[] = [
  {
    id: 'openrouter',
    label: 'OpenRouter',
    envName: 'OPENROUTER_API_KEY',
    route: '/api/model/fallback',
    endpoint: OPENROUTER_ENDPOINT,
    consumer: 'cloud-brain/src/gemini.ts draftPatch fallback writer (m327)',
    working: true,
  },
  {
    id: 'coinmarketcap',
    label: 'CoinMarketCap',
    envName: 'COINMARKETCAP_API_KEY',
    route: '/api/price/coinmarketcap',
    endpoint: COINMARKETCAP_URL,
    consumer: PRICE_CONSUMER,
    working: true,
  },
  {
    id: 'cryptocompare',
    label: 'CryptoCompare (CoinDesk Data API)',
    envName: 'CRYPTOCOMPARE_API_KEY',
    route: '/api/price/cryptocompare',
    endpoint: COINDESK_ETH_USD_URL,
    consumer: PRICE_CONSUMER,
    working: true,
  },
  {
    id: 'etherscan-old-key-file',
    label: 'Etherscan (old key file)',
    envName: null,
    route: 'none',
    endpoint: null,
    consumer: 'none',
    working: false,
    deadReason:
      'dead: the Etherscan key in the old key file is invalid (live test 2026-12-23 2:23 PM PT). This layer never reads an old key file; the separate project Secrets Etherscan key is unchanged.',
  },
  {
    id: 'bscscan',
    label: 'BscScan',
    envName: null,
    route: 'none',
    endpoint: null,
    consumer: 'none',
    working: false,
    deadReason: 'dead: the plan does not cover the BscScan chain (live test 2026-12-23 2:23 PM PT).',
  },
  {
    id: 'snowscan',
    label: 'SnowScan',
    envName: null,
    route: 'none',
    endpoint: null,
    consumer: 'none',
    working: false,
    deadReason: 'dead: the plan does not cover the SnowScan chain (live test 2026-12-23 2:23 PM PT).',
  },
  {
    id: 'google',
    label: 'Google',
    envName: null,
    route: 'none',
    endpoint: null,
    consumer: 'none',
    working: false,
    deadReason: 'dead: refused in the live test 2026-12-23 2:23 PM PT; Google is not a working key.',
  },
  {
    id: 'circle',
    label: 'Circle',
    envName: null,
    route: 'none',
    endpoint: null,
    consumer: 'none',
    working: false,
    deadReason: 'dead: refused in the live test 2026-12-23 2:23 PM PT.',
  },
  {
    id: 'alchemy',
    label: 'Alchemy',
    envName: null,
    route: 'none',
    endpoint: null,
    consumer: 'none',
    working: false,
    deadReason: 'dead: refused in the live test 2026-12-23 2:23 PM PT.',
  },
  {
    id: 'coingecko',
    label: 'CoinGecko',
    envName: null,
    route: 'none',
    endpoint: null,
    consumer: 'none',
    working: false,
    deadReason: 'dead: refused in the live test 2026-12-23 2:23 PM PT.',
  },
  {
    id: 'oneinch',
    label: '1inch',
    envName: null,
    route: 'none',
    endpoint: null,
    consumer: 'none',
    working: false,
    deadReason: 'dead: refused in the live test 2026-12-23 2:23 PM PT; this layer reads no 1inch key.',
  },
  {
    id: 'the-graph',
    label: 'The Graph',
    envName: null,
    route: 'none',
    endpoint: null,
    consumer: 'none',
    working: false,
    deadReason: 'dead: refused in the live test 2026-12-23 2:23 PM PT.',
  },
  {
    id: 'messari',
    label: 'Messari',
    envName: null,
    route: 'none',
    endpoint: null,
    consumer: 'none',
    working: false,
    deadReason: 'dead: refused in the live test 2026-12-23 2:23 PM PT.',
  },
];

export interface ApiRouteRow {
  readonly id: ApiId;
  readonly label: string;
  readonly envName: WorkingApiEnvName | null;
  readonly route: string;
  readonly endpoint: string | null;
  readonly consumer: string;
  readonly working: boolean;
  readonly status: ApiRouteStatus;
  /** One line. Never contains a key value. */
  readonly detail: string;
  /** UTC ISO instant of the read; null only for a dead API with a recorded live test. */
  readonly readAtUtc: string | null;
  /** The same read time in America/Los_Angeles, e.g. `2026-12-24 01:30:00 PST`. */
  readonly readAtPt: string;
  /** What produced the read time: live probe, key presence check or live test. */
  readonly readSource: string;
  /** ETH/USD value for a READY price API. */
  readonly valueUsd?: number;
}

export interface ApiProbeDeps {
  fetchImpl?: typeof fetch;
  now?: () => Date;
  timeoutMs?: number;
}

const PT_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  timeZoneName: 'short',
});

/** The instant in America/Los_Angeles as `YYYY-MM-DD HH:MM:SS PST|PDT`. */
export function formatPtTime(input: Date | number | string): string {
  const date = input instanceof Date ? input : new Date(input);
  if (!Number.isFinite(date.getTime())) {
    throw new Error('cannot format PT time: invalid date');
  }
  const parts = PT_FORMAT.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')} ${get('timeZoneName')}`;
}

/** True when text is a Pacific time: `YYYY-MM-DD HH:MM:SS PST|PDT` or `YYYY-MM-DD HH:MM AM|PM PST|PDT`. */
export function isPtTime(text: string): boolean {
  return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})?(?: [AP]M)? (?:PST|PDT)$/.test(text);
}

/**
 * Read one working key from env by its exact name. No alias, no fallback name.
 * A missing, blank or non-string value is undefined.
 */
export function readApiKey(
  env: object | null | undefined,
  name: WorkingApiEnvName,
): string | undefined {
  if (env === null || env === undefined) return undefined;
  const value = (env as Record<string, unknown>)[name];
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

/**
 * Replace every working key value from env with *** and mask the common
 * keyed-URL and auth header shapes. This is the only scrub every detail, table
 * cell and error line passes through.
 */
export function scrubKeyValues(text: string, env: object | null | undefined): string {
  let out = String(text);
  const values = WORKING_API_ENV_NAMES.map((name) => readApiKey(env, name)).filter(
    (value): value is string => value !== undefined,
  );
  const unique = [...new Set(values)].sort((a, b) => b.length - a.length);
  for (const value of unique) out = out.split(value).join('***');
  out = out.replace(/([?&](?:api_key|apikey|key|token|access_token|secret)=)[^&\s"'<>|]+/gi, '$1***');
  out = out.replace(/(Authorization\s*[:=]\s*(?:Bearer|Apikey)\s+)[^\s"',;|]+/gi, '$1***');
  out = out.replace(/((?:x-api-key|X-CMC_PRO_API_KEY|x-goog-api-key)\s*[:=]\s*)[^\s"',;|]+/gi, '$1***');
  out = out.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/g, 'Bearer ***');
  return out;
}

/** A positive, finite number, or undefined. Zero is never a price. */
export function positivePrice(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined;
  return value;
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/**
 * Every positive USD price in a CoinMarketCap quotes/latest body, keyed by
 * upper-case symbol. Ledger symbols of the form `data.<SYMBOL>.quote.USD.price`
 * all ride the same body; a zero, string or missing price is left out, never
 * returned as a price.
 */
export function parseCoinMarketCapPrices(body: unknown): Record<string, number> {
  const data = recordOf(recordOf(body)?.data);
  const out: Record<string, number> = {};
  if (data === undefined) return out;
  for (const [key, entry] of Object.entries(data)) {
    const record = recordOf(entry);
    const listed = typeof record?.symbol === 'string' && record.symbol.trim() !== '' ? record.symbol.trim() : key;
    const symbol = listed.toUpperCase();
    const price = positivePrice(recordOf(recordOf(record?.quote)?.USD)?.price);
    if (price !== undefined) out[symbol] = price;
  }
  return out;
}

/** `data.ETH.quote.USD.price` from a CoinMarketCap quotes/latest body. */
export function parseCoinMarketCapEthUsd(body: unknown): number | undefined {
  return parseCoinMarketCapPrices(body).ETH;
}

/** `status.error_message` from a CoinMarketCap error body, when present. */
export function coinMarketCapErrorMessage(body: unknown): string | undefined {
  const status = recordOf(recordOf(body)?.status);
  return typeof status?.error_message === 'string' ? status.error_message : undefined;
}

/**
 * Every positive index VALUE in a CoinDesk Data API latest/tick body, keyed by
 * upper-case instrument (for example `ETH-USD`). A zero, string or missing
 * VALUE is left out, never returned as a price.
 */
export function parseCoinDeskPrices(body: unknown): Record<string, number> {
  const data = recordOf(recordOf(body)?.Data);
  const out: Record<string, number> = {};
  if (data === undefined) return out;
  for (const [key, entry] of Object.entries(data)) {
    const price = positivePrice(recordOf(entry)?.VALUE);
    if (price !== undefined) out[key.toUpperCase()] = price;
  }
  return out;
}

/** `Data['ETH-USD'].VALUE` from a CoinDesk Data API index latest tick body. */
export function parseCoinDeskEthUsd(body: unknown): number | undefined {
  return parseCoinDeskPrices(body)['ETH-USD'];
}

/** `Err.message` from a CoinDesk Data API error body, when present. */
export function coinDeskErrorMessage(body: unknown): string | undefined {
  const err = recordOf(recordOf(body)?.Err);
  return typeof err?.message === 'string' ? err.message : undefined;
}

/** `choices[0].message.content` from an OpenRouter chat completion body. */
export function parseOpenRouterReply(body: unknown): string | undefined {
  const choices = recordOf(body)?.choices;
  if (!Array.isArray(choices) || choices.length === 0) return undefined;
  const first = recordOf(choices[0]);
  const content = recordOf(first?.message)?.content;
  return typeof content === 'string' && content.trim() !== '' ? content.trim() : undefined;
}

/** `error.message` from an OpenRouter error body, when present. */
export function openRouterErrorMessage(body: unknown): string | undefined {
  const error = recordOf(recordOf(body)?.error);
  return typeof error?.message === 'string' ? error.message : undefined;
}

type JsonAnswer = { ok: true; body: unknown } | { ok: false; reason: string };

async function requestJson(
  url: string,
  init: RequestInit,
  label: string,
  env: object | null | undefined,
  deps: ApiProbeDeps,
): Promise<JsonAnswer> {
  const doFetch = deps.fetchImpl ?? ((url: string, init?: RequestInit) => budgetedFetch('api-routes', url, init));
  const timeoutMs = Math.max(100, deps.timeoutMs ?? 8_000);
  let response: Response;
  try {
    response = await doFetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    const timedOut =
      error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    const said =
      scrubKeyValues(error instanceof Error ? error.message : String(error), env).split('\n')[0] ??
      '';
    return {
      ok: false,
      reason: timedOut
        ? `${label}: no answer within ${timeoutMs} ms`
        : `${label}: request failed: ${said.slice(0, 200)}`,
    };
  }
  let text: string;
  try {
    text = await response.text();
  } catch {
    return { ok: false, reason: `${label}: HTTP ${response.status}; the body could not be read` };
  }
  const clean = scrubKeyValues(text, env).split('\n')[0]?.slice(0, 200) ?? '';
  if (!response.ok) {
    return {
      ok: false,
      reason: `${label}: HTTP ${response.status}${clean === '' ? '' : `: ${clean}`}`,
    };
  }
  try {
    return { ok: true, body: JSON.parse(text) as unknown };
  } catch {
    return {
      ok: false,
      reason: `${label}: the body was not JSON (HTTP ${response.status}): ${clean.slice(0, 120)}`,
    };
  }
}

type ProbeOutcome =
  | { ok: true; detail: string; valueUsd?: number }
  | { ok: false; detail: string };

async function probeCoinMarketCap(
  key: string,
  env: object | null | undefined,
  deps: ApiProbeDeps,
): Promise<ProbeOutcome> {
  const answer = await requestJson(
    COINMARKETCAP_URL,
    {
      method: 'GET',
      headers: { 'X-CMC_PRO_API_KEY': key, accept: 'application/json' },
    },
    'coinmarketcap',
    env,
    deps,
  );
  if (!answer.ok) return { ok: false, detail: answer.reason };
  const usd = parseCoinMarketCapEthUsd(answer.body);
  if (usd === undefined) {
    const why = coinMarketCapErrorMessage(answer.body);
    const said = why === undefined ? '' : `: ${scrubKeyValues(why, env)}`;
    return { ok: false, detail: `coinmarketcap: the body carries no ETH/USD price${said}` };
  }
  return {
    ok: true,
    detail: `ETH/USD ${usd} from pro-api.coinmarketcap.com (X-CMC_PRO_API_KEY header)`,
    valueUsd: usd,
  };
}

async function probeCryptoCompare(
  key: string,
  env: object | null | undefined,
  deps: ApiProbeDeps,
): Promise<ProbeOutcome> {
  const canonNote = 'CoinDesk Data API; Min API deprecated since Nov 2023 (canon X01-4, X02-2)';
  const answer = await requestJson(
    COINDESK_ETH_USD_URL,
    {
      method: 'GET',
      headers: { 'x-api-key': key, accept: 'application/json' },
    },
    'cryptocompare',
    env,
    deps,
  );
  if (!answer.ok) return { ok: false, detail: `${answer.reason} (${canonNote})` };
  const usd = parseCoinDeskEthUsd(answer.body);
  if (usd === undefined) {
    const why = coinDeskErrorMessage(answer.body);
    const said = why === undefined ? '' : `: ${scrubKeyValues(why, env)}`;
    return {
      ok: false,
      detail: `cryptocompare: the body carries no ETH/USD index price${said} (${canonNote})`,
    };
  }
  return {
    ok: true,
    detail: `ETH/USD ${usd} from data-api.coindesk.com index/cc latest tick (x-api-key header; Min API deprecated 2023)`,
    valueUsd: usd,
  };
}

async function probeOpenRouter(
  key: string,
  env: object | null | undefined,
  deps: ApiProbeDeps,
): Promise<ProbeOutcome> {
  const model = OPENROUTER_DEFAULT_MODEL;
  const answer = await requestJson(
    OPENROUTER_ENDPOINT,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Reply with the single word READY.' }],
        max_tokens: 8,
      }),
    },
    'openrouter',
    env,
    deps,
  );
  if (!answer.ok) return { ok: false, detail: answer.reason };
  const reply = parseOpenRouterReply(answer.body);
  if (reply === undefined) {
    const why = openRouterErrorMessage(answer.body);
    const said = why === undefined ? '' : `: ${scrubKeyValues(why, env)}`;
    return { ok: false, detail: `openrouter: the body carries no model reply${said}` };
  }
  return {
    ok: true,
    detail: `model ${model} replied: ${scrubKeyValues(reply, env).slice(0, 40)}`,
  };
}

function rowFromDefinition(
  def: ApiRouteDefinition,
  status: ApiRouteStatus,
  detail: string,
  at: Date,
  readSource: string,
  valueUsd?: number,
): ApiRouteRow {
  return {
    id: def.id,
    label: def.label,
    envName: def.envName,
    route: def.route,
    endpoint: def.endpoint,
    consumer: def.consumer,
    working: def.working,
    status,
    detail,
    readAtUtc: at.toISOString(),
    readAtPt: formatPtTime(at),
    readSource,
    ...(valueUsd === undefined ? {} : { valueUsd }),
  };
}

function deadRow(def: ApiRouteDefinition): ApiRouteRow {
  return {
    id: def.id,
    label: def.label,
    envName: null,
    route: def.route,
    endpoint: null,
    consumer: def.consumer,
    working: false,
    status: 'FAILED',
    detail: def.deadReason ?? 'dead: refused in the live test 2026-12-23 2:23 PM PT.',
    readAtUtc: null,
    readAtPt: LIVE_TEST_AT_PT,
    readSource: LIVE_TEST_SOURCE,
  };
}

async function probeWorking(
  def: ApiRouteDefinition,
  env: object | null | undefined,
  deps: ApiProbeDeps,
): Promise<ApiRouteRow> {
  const now = deps.now ?? (() => new Date());
  const name = def.envName;
  if (name === null) {
    return rowFromDefinition(def, 'FAILED', 'no exact env name is registered for this API', now(), 'config check');
  }
  const key = readApiKey(env, name);
  if (key === undefined) {
    return rowFromDefinition(
      def,
      'OFF',
      `${name} is not set (key missing); no request made`,
      now(),
      'key presence check',
    );
  }
  let outcome: ProbeOutcome;
  if (def.id === 'coinmarketcap') outcome = await probeCoinMarketCap(key, env, deps);
  else if (def.id === 'cryptocompare') outcome = await probeCryptoCompare(key, env, deps);
  else if (def.id === 'openrouter') outcome = await probeOpenRouter(key, env, deps);
  else {
    outcome = { ok: false, detail: `no probe is wired for API ${String(def.id)}` };
  }
  const stamp = now();
  if (outcome.ok) {
    return rowFromDefinition(def, 'READY', outcome.detail, stamp, 'live probe', outcome.valueUsd);
  }
  return rowFromDefinition(def, 'FAILED', outcome.detail, stamp, 'live probe');
}

/** Probe one API by id. A dead API is always FAILED and makes no request. */
export async function probeApi(
  id: ApiId,
  env: object | null | undefined,
  deps: ApiProbeDeps = {},
): Promise<ApiRouteRow> {
  const def = API_ROUTES.find((entry) => entry.id === id);
  if (def === undefined) throw new Error(`unknown API route id: ${String(id)}`);
  return probeWorkingOrDead(def, env, deps);
}

async function probeWorkingOrDead(
  def: ApiRouteDefinition,
  env: object | null | undefined,
  deps: ApiProbeDeps,
): Promise<ApiRouteRow> {
  return def.working ? probeWorking(def, env, deps) : deadRow(def);
}

/** Every registered API in registry order, each with status and last PT read time. */
export async function collectApiStatuses(
  env: object | null | undefined,
  deps: ApiProbeDeps = {},
): Promise<ApiRouteRow[]> {
  const rows: ApiRouteRow[] = [];
  for (const def of API_ROUTES) rows.push(await probeWorkingOrDead(def, env, deps));
  return rows;
}

export interface ApiRouteSummary {
  total: number;
  ready: number;
  off: number;
  failed: number;
}

export function apiRouteSummary(rows: readonly ApiRouteRow[]): ApiRouteSummary {
  return {
    total: rows.length,
    ready: rows.filter((row) => row.status === 'READY').length,
    off: rows.filter((row) => row.status === 'OFF').length,
    failed: rows.filter((row) => row.status === 'FAILED').length,
  };
}

function tableCell(value: unknown, env: object | null | undefined): string {
  return scrubKeyValues(String(value ?? ''), env)
    .replace(/\|/g, '\\|')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The printable route table. Every row shows READY, OFF or FAILED and the last
 * PT read time. The whole text is scrubbed with env before it is returned.
 */
export function formatApiRouteTable(
  rows: readonly ApiRouteRow[],
  options: { env?: object | null; now?: Date } = {},
): string {
  const env = options.env;
  const summary = apiRouteSummary(rows);
  const stamp = options.now ?? new Date();
  const lines = [
    `API routes at ${formatPtTime(stamp)} PT — READY ${summary.ready}, OFF ${summary.off}, FAILED ${summary.failed}`,
    '| API | Route | Env name | Status | Last read (PT) | Detail |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows.map((row) => {
      const cells = [
        row.label,
        row.route,
        row.envName ?? '—',
        row.status,
        row.readAtPt,
        row.detail,
      ].map((cell) => tableCell(cell, env));
      return `| ${cells.join(' | ')} |`;
    }),
    'No key value was printed.',
  ];
  return scrubKeyValues(lines.join('\n'), env);
}

/**
 * The check: returns every problem with a route result set and its printed text.
 * It fails when a dead API is READY (or OFF), when a working API has no valid
 * status or PT time, or when any key value from env appears in the rows or the
 * printed table.
 */
export function apiRouteViolations(
  rows: readonly ApiRouteRow[],
  options: { env?: object | null; output?: string } = {},
): string[] {
  const problems: string[] = [];
  const env = options.env;
  const output = options.output ?? '';
  const byId = new Map<string, ApiRouteRow>();
  for (const row of rows) {
    if (byId.has(row.id)) problems.push(`API row ${row.id} appears more than once`);
    byId.set(row.id, row);
    if (!API_ROUTES.some((def) => def.id === row.id)) {
      problems.push(`unknown API row ${String(row.id)} is in the route table`);
    }
  }
  for (const def of API_ROUTES) {
    const row = byId.get(def.id);
    if (row === undefined) {
      problems.push(`API ${def.label} (${def.id}) is missing from the route table`);
      continue;
    }
    if (row.status !== 'READY' && row.status !== 'OFF' && row.status !== 'FAILED') {
      problems.push(`API ${def.label} has status ${String(row.status)}; expected READY, OFF or FAILED`);
    }
    if (!isPtTime(row.readAtPt)) {
      problems.push(`API ${def.label} has no valid PT read time (${JSON.stringify(row.readAtPt)})`);
    }
    if (!def.working) {
      if (row.status === 'READY') {
        problems.push(`dead API ${def.label} (${def.id}) is reported READY; dead APIs must be FAILED`);
      } else if (row.status !== 'FAILED') {
        problems.push(`dead API ${def.label} (${def.id}) is ${row.status}; dead APIs must be FAILED`);
      }
      if (row.envName !== null) {
        problems.push(`dead API ${def.label} has env name ${String(row.envName)}; dead APIs read no env name`);
      }
      if (row.detail.trim() === '') problems.push(`dead API ${def.label} has no FAILED reason`);
      continue;
    }
    if (row.envName !== def.envName) {
      problems.push(`API ${def.label} env name is ${String(row.envName)}, expected ${def.envName}`);
    }
    if (row.readAtUtc === null || !/^\d{4}-\d{2}-\d{2}T/.test(row.readAtUtc)) {
      problems.push(`API ${def.label} has no UTC read time`);
    }
    if (row.status === 'READY') {
      if (row.detail.trim() === '') problems.push(`API ${def.label} is READY with no detail`);
      if (def.id !== 'openrouter') {
        const usd = row.valueUsd;
        if (usd === undefined || !Number.isFinite(usd) || usd <= 0) {
          problems.push(`price API ${def.label} is READY without a positive ETH/USD value`);
        }
      }
    }
    if (row.status === 'OFF' && !row.detail.includes('not set')) {
      problems.push(`API ${def.label} is OFF without saying the key is missing`);
    }
    if (row.status === 'FAILED' && row.detail.trim() === '') {
      problems.push(`API ${def.label} is FAILED with no reason`);
    }
  }
  const serialized = JSON.stringify(rows);
  for (const name of WORKING_API_ENV_NAMES) {
    const value = readApiKey(env, name);
    if (value === undefined) continue;
    if (serialized.includes(value)) {
      problems.push(`key value for ${name} is printed in the API route rows`);
    }
    if (output !== '' && output.includes(value)) {
      problems.push(`key value for ${name} is printed in the API route table`);
    }
  }
  if (/([?&](?:api_key|apikey|key|token|secret)=)(?!\*\*\*)[^&\s|"'<>]+/i.test(output)) {
    problems.push('the API route table carries an unmasked keyed URL parameter');
  }
  if (/(Authorization\s*:\s*(?:Bearer|Apikey)\s+)(?!\*\*\*)[^\s|"',;]+/i.test(output)) {
    problems.push('the API route table carries an unmasked Authorization header');
  }
  return problems;
}
