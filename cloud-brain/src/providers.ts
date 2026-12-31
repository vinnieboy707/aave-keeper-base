// PURPOSE: Read-only provider routes for the Cloud Brain Worker.
/**
 * Read-only provider routes for the Cloud Brain Worker.
 *
 * Routes:
 *  - GET /api/providers            presence of each env name plus the API route
 *                                  status table (READY, OFF or FAILED with PT time)
 *  - GET /api/price/oneinch        read-only 1inch Spot Price API read (ONEINCH_API)
 *  - GET /api/quote/uniswap        Uniswap Trading API quote read (UNISWAP_API_KEY)
 *  - GET /api/chain/arbitrum       eth_chainId read through ARB_ONE_RPC
 *  - GET /api/chain/solana         getHealth read through SOL_RPC
 *  - GET /api/price/coinmarketcap  CoinMarketCap ETH/USD probe (COINMARKETCAP_API_KEY)
 *  - GET /api/price/cryptocompare  CoinDesk Data API ETH/USD probe (CRYPTOCOMPARE_API_KEY)
 *  - GET /api/model/fallback       OpenRouter fallback model probe (OPENROUTER_API_KEY)
 *
 * Every outbound call is paced under the documented rate limit below. A miss-
 * ing secret is a loud 503 that names the missing env name only. No route
 * echoes a key, an Authorization header or a full keyed URL. The three working
 * API probes and their status words come from the one shared layer,
 * ../../src/api-routes.ts, which never reads a dead API key.
 */
import {
  collectApiStatuses,
  formatApiRouteTable,
  probeApi,
  scrubKeyValues,
  type WorkingApiId,
} from '../../src/api-routes.js';
import { hostOnly, redactText } from './redact.js';
import type { Env } from './types.js';

/** Exact env names from Chenzo's secret document. ONEINCH_API is first. */
export const PROVIDER_ENV_NAMES = [
  'ONEINCH_API',
  'UNISWAP_API_KEY',
  'NODECLOUD_STAT_API',
  'NODECLOUD_KEYS_API',
  'NODECORE_API',
  'ARB_ONE_RPC',
  'ARB_ONE_WSS',
  'SOL_RPC',
  'SOL_WSS',
  'ETHERSCAN_API_KEY',
  'CLOUDFLARE_API_TOKEN',
  'CLOUDFLARE_ACC_ID',
  'CLOUDFLARE_ACCESS_KEY_ID',
  'CLOUDFLARE_SECRET_ACCESS_KEY',
  'CLOUDFLARE_S3_API_ENDPOINT',
  'RELAY_KEEPER_TOKEN',
  'RENDER_API_KEY',
  'SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_URL',
  'SUPABASE_SECRET_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_SERVICE_KEY',
  'SUPABASE_KEY',
  'SUPABASE_KEEPER_SCHEMA',
] as const;

export type ProviderEnvName = (typeof PROVIDER_ENV_NAMES)[number];

export type ProviderId = 'oneinch' | 'uniswap' | 'arbitrum' | 'solana';

/**
 * Minimum gap between two outbound calls to one provider, in milliseconds.
 *
 * Documented limits, read 2026-12-21:
 *  - 1inch Business Free/Dev plan: 1 request per second (business.1inch.com).
 *  - Uniswap Trading API: 6 requests per second per key (developers.uniswap.org).
 *  - dRPC free tier: 25 requests per second under normal conditions (drpc.org).
 *
 * Each route paces at 1 request per second, which sits under every one of those
 * limits. A 429 from the provider is still a loud 502 and is never retried.
 */
export const MIN_INTERVAL_MS: Record<ProviderId, number> = {
  oneinch: 1000,
  uniswap: 1000,
  arbitrum: 1000,
  solana: 1000,
};

export class ProviderPacer {
  private readonly last = new Map<ProviderId, number>();

  constructor(
    private readonly clock: () => number = () => Date.now(),
    private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  ) {}

  async wait(provider: ProviderId): Promise<void> {
    const interval = MIN_INTERVAL_MS[provider];
    const previous = this.last.get(provider);
    if (previous !== undefined) {
      const elapsed = this.clock() - previous;
      if (elapsed < interval) await this.sleep(interval - elapsed);
    }
    this.last.set(provider, this.clock());
  }
}

const defaultPacer = new ProviderPacer();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function missingSecret(name: ProviderEnvName): Response {
  return json(
    {
      ok: false,
      status: 'REFUSED',
      code: `${name}_MISSING`,
      error: `REFUSED: ${name} is not configured as a Worker secret.`,
    },
    503,
  );
}

function keyOf(env: Env, name: ProviderEnvName): string | undefined {
  const value = env[name];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function hostOf(url: string, env: Env): string {
  return hostOnly(url, env);
}

async function readText(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch (err) {
    // strict: an unreadable error body is reported by the caller with the status code.
    return `[unreadable body: ${err instanceof Error ? err.message : String(err)}]`;
  }
}

async function failResponse(
  env: Env,
  provider: string,
  res: Response,
  codePrefix: string,
): Promise<Response> {
  const body = await readText(res);
  const detail = redactText(body.slice(0, 300), env);
  const code = res.status === 429 ? `${codePrefix}_RATE_LIMITED` : `${codePrefix}_FAILED`;
  return json(
    {
      ok: false,
      status: res.status === 429 ? 'RATE_LIMITED' : 'FAILED',
      code,
      httpStatus: res.status,
      error: `FAILED: ${provider} answered HTTP ${res.status}${detail !== '' ? `: ${detail}` : ''}`,
    },
    502,
  );
}

function badQuery(message: string): Response {
  return json({ ok: false, status: 'REFUSED', code: 'BAD_QUERY', error: `REFUSED: ${message}` }, 400);
}

function parseChain(raw: string | null, fallback: string): string | null {
  const value = raw ?? fallback;
  return /^\d{1,7}$/.test(value) ? value : null;
}

function isAddress(value: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(value);
}

async function oneInchSpotPrice(
  _request: Request,
  url: URL,
  env: Env,
  fetchImpl: typeof fetch,
  now: () => Date,
  pacer: ProviderPacer,
): Promise<Response> {
  const key = keyOf(env, 'ONEINCH_API');
  if (key === undefined) return missingSecret('ONEINCH_API');
  const chain = parseChain(url.searchParams.get('chain'), '8453');
  if (chain === null) return badQuery('chain must be a numeric chain id.');
  const tokensRaw = url.searchParams.get('tokens');
  let tokens: string[] = [];
  if (tokensRaw !== null && tokensRaw.trim() !== '') {
    tokens = tokensRaw
      .split(',')
      .map((t) => t.trim())
      .filter((t) => t !== '');
    if (tokens.length === 0 || tokens.some((t) => !isAddress(t))) {
      return badQuery('tokens must be a comma-separated list of EVM addresses.');
    }
  }

  const target = new URL(`https://api.1inch.com/price/v1.1/${chain}`);
  if (tokens.length > 0) target.searchParams.set('tokens', tokens.join(','));
  await pacer.wait('oneinch');
  let res: Response;
  try {
    res = await fetchImpl(target.toString(), {
      method: 'GET',
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
    });
  } catch (err) {
    const why = redactText(err instanceof Error ? err.message : String(err), env);
    return json(
      { ok: false, status: 'FAILED', code: 'ONEINCH_UNREACHABLE', error: `FAILED: 1inch spot price could not be reached: ${why}` },
      502,
    );
  }
  if (!res.ok) return failResponse(env, '1inch', res, 'ONEINCH');
  let data: unknown;
  try {
    data = (await res.json()) as unknown;
  } catch (err) {
    return json(
      {
        ok: false,
        status: 'FAILED',
        code: 'ONEINCH_BAD_JSON',
        error: `FAILED: 1inch returned a body that is not JSON: ${redactText(err instanceof Error ? err.message : String(err), env)}`,
      },
      502,
    );
  }
  return json({
    ok: true,
    provider: 'oneinch',
    chain,
    tokens,
    data: data as Record<string, unknown>,
    source: 'oneinch:api.1inch.com',
    readAt: now().toISOString(),
  });
}

async function uniswapQuote(
  request: Request,
  url: URL,
  env: Env,
  fetchImpl: typeof fetch,
  now: () => Date,
  pacer: ProviderPacer,
): Promise<Response> {
  if (request.method !== 'GET') return json({ ok: false, status: 'REFUSED', code: 'METHOD_NOT_ALLOWED', error: 'REFUSED: quote route is GET only.' }, 405);
  const key = keyOf(env, 'UNISWAP_API_KEY');
  if (key === undefined) return missingSecret('UNISWAP_API_KEY');
  const chainId = parseChain(url.searchParams.get('chainId'), '8453');
  if (chainId === null) return badQuery('chainId must be a numeric chain id.');
  const tokenIn = url.searchParams.get('tokenIn') ?? '';
  const tokenOut = url.searchParams.get('tokenOut') ?? '';
  const swapper = url.searchParams.get('swapper') ?? '';
  const amount = url.searchParams.get('amount') ?? '';
  if (!isAddress(tokenIn) || !isAddress(tokenOut) || !isAddress(swapper)) {
    return badQuery('tokenIn, tokenOut and swapper must be EVM addresses.');
  }
  if (!/^\d+$/.test(amount)) return badQuery('amount must be an integer string in base units.');

  await pacer.wait('uniswap');
  let res: Response;
  try {
    res = await fetchImpl('https://trade-api.gateway.uniswap.org/v1/quote', {
      method: 'POST',
      headers: { 'x-api-key': key, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        tokenIn,
        tokenOut,
        amount,
        type: 'EXACT_INPUT',
        tokenInChainId: Number(chainId),
        tokenOutChainId: Number(chainId),
        swapper,
      }),
    });
  } catch (err) {
    const why = redactText(err instanceof Error ? err.message : String(err), env);
    return json(
      { ok: false, status: 'FAILED', code: 'UNISWAP_UNREACHABLE', error: `FAILED: Uniswap quote could not be reached: ${why}` },
      502,
    );
  }
  if (!res.ok) return failResponse(env, 'Uniswap', res, 'UNISWAP');
  let data: unknown;
  try {
    data = (await res.json()) as unknown;
  } catch (err) {
    return json(
      {
        ok: false,
        status: 'FAILED',
        code: 'UNISWAP_BAD_JSON',
        error: `FAILED: Uniswap returned a body that is not JSON: ${redactText(err instanceof Error ? err.message : String(err), env)}`,
      },
      502,
    );
  }
  return json({
    ok: true,
    provider: 'uniswap',
    chainId: Number(chainId),
    data: data as Record<string, unknown>,
    note: 'Quote read only. No swap transaction was built, signed or sent.',
    source: 'uniswap:trade-api.gateway.uniswap.org',
    readAt: now().toISOString(),
  });
}

async function evmChainRead(
  env: Env,
  fetchImpl: typeof fetch,
  now: () => Date,
  pacer: ProviderPacer,
): Promise<Response> {
  const endpoint = keyOf(env, 'ARB_ONE_RPC');
  if (endpoint === undefined) return missingSecret('ARB_ONE_RPC');
  if (!/^https?:\/\//i.test(endpoint)) return badQuery('ARB_ONE_RPC must be an http(s) URL.');
  await pacer.wait('arbitrum');
  let res: Response;
  try {
    res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
    });
  } catch (err) {
    const why = redactText(err instanceof Error ? err.message : String(err), env);
    return json(
      { ok: false, status: 'FAILED', code: 'ARB_ONE_RPC_UNREACHABLE', error: `FAILED: ARB_ONE_RPC could not be reached: ${why}` },
      502,
    );
  }
  if (!res.ok) return failResponse(env, 'ARB_ONE_RPC', res, 'ARB_ONE_RPC');
  let payload: { result?: unknown; error?: { message?: unknown } };
  try {
    payload = (await res.json()) as { result?: unknown; error?: { message?: unknown } };
  } catch (err) {
    return json(
      {
        ok: false,
        status: 'FAILED',
        code: 'ARB_ONE_RPC_BAD_JSON',
        error: `FAILED: ARB_ONE_RPC returned a body that is not JSON: ${redactText(err instanceof Error ? err.message : String(err), env)}`,
      },
      502,
    );
  }
  if (typeof payload.result !== 'string' || !/^0x[0-9a-fA-F]+$/.test(payload.result)) {
    const reason = typeof payload.error?.message === 'string' ? redactText(payload.error.message, env) : 'no chain id result';
    return json(
      { ok: false, status: 'FAILED', code: 'ARB_ONE_RPC_FAILED', error: `FAILED: ARB_ONE_RPC eth_chainId failed: ${reason}` },
      502,
    );
  }
  const chainId = Number.parseInt(payload.result, 16);
  const ok = chainId === 42161;
  return json(
    {
      ok,
      provider: 'arbitrum',
      status: ok ? 'OK' : 'FAILED',
      chainId,
      expectedChainId: 42161,
      error: ok ? undefined : `FAILED: ARB_ONE_RPC answered chain id ${chainId}, expected 42161.`,
      source: `arb_rpc:${hostOf(endpoint, env)}`,
      readAt: now().toISOString(),
    },
    ok ? 200 : 502,
  );
}

async function solanaHealthRead(
  env: Env,
  fetchImpl: typeof fetch,
  now: () => Date,
  pacer: ProviderPacer,
): Promise<Response> {
  const endpoint = keyOf(env, 'SOL_RPC');
  if (endpoint === undefined) return missingSecret('SOL_RPC');
  if (!/^https?:\/\//i.test(endpoint)) return badQuery('SOL_RPC must be an http(s) URL.');
  await pacer.wait('solana');
  let res: Response;
  try {
    res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getHealth', params: [] }),
    });
  } catch (err) {
    const why = redactText(err instanceof Error ? err.message : String(err), env);
    return json(
      { ok: false, status: 'FAILED', code: 'SOL_RPC_UNREACHABLE', error: `FAILED: SOL_RPC could not be reached: ${why}` },
      502,
    );
  }
  if (!res.ok) return failResponse(env, 'SOL_RPC', res, 'SOL_RPC');
  let payload: { result?: unknown; error?: { message?: unknown } };
  try {
    payload = (await res.json()) as { result?: unknown; error?: { message?: unknown } };
  } catch (err) {
    return json(
      {
        ok: false,
        status: 'FAILED',
        code: 'SOL_RPC_BAD_JSON',
        error: `FAILED: SOL_RPC returned a body that is not JSON: ${redactText(err instanceof Error ? err.message : String(err), env)}`,
      },
      502,
    );
  }
  const ok = payload.result === 'ok';
  const reason = typeof payload.error?.message === 'string' ? redactText(payload.error.message, env) : 'health is not ok';
  return json(
    {
      ok,
      provider: 'solana',
      status: ok ? 'OK' : 'FAILED',
      health: ok ? 'ok' : reason,
      error: ok ? undefined : `FAILED: SOL_RPC getHealth failed: ${reason}`,
      source: `sol_rpc:${hostOf(endpoint, env)}`,
      readAt: now().toISOString(),
    },
    ok ? 200 : 502,
  );
}

/** One read-only probe of a working API through the shared route layer. */
async function apiRouteResponse(
  provider: WorkingApiId,
  env: Env,
  fetchImpl: typeof fetch,
  now: () => Date,
): Promise<Response> {
  const row = await probeApi(provider, env, { fetchImpl, now });
  const code =
    row.status === 'READY'
      ? 'OK'
      : row.status === 'OFF'
        ? `${row.envName ?? provider}_MISSING`
        : `${provider.toUpperCase()}_FAILED`;
  const detail = scrubKeyValues(row.detail, env);
  const httpStatus = row.status === 'READY' ? 200 : row.status === 'OFF' ? 503 : 502;
  return json(
    {
      ok: row.status === 'READY',
      status: row.status,
      code,
      provider,
      route: row.route,
      envName: row.envName,
      detail,
      ...(row.valueUsd === undefined ? {} : { priceUsd: row.valueUsd, pair: 'ETH/USD' }),
      source: `api-route:${provider}`,
      readAt: row.readAtUtc,
      readAtLosAngeles: row.readAtPt,
      readSource: row.readSource,
    },
    httpStatus,
  );
}

/**
 * Handle one provider route. Returns null when the path is not a provider
 * route, so the caller can fall through to its other routes.
 */
export async function handleProviderRoute(
  request: Request,
  env: Env,
  fetchImpl: typeof fetch = fetch,
  now: () => Date = () => new Date(),
  pacer: ProviderPacer = defaultPacer,
): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === '/api/providers') {
    if (request.method !== 'GET') {
      return json({ ok: false, status: 'REFUSED', code: 'METHOD_NOT_ALLOWED', error: 'REFUSED: /api/providers is GET only.' }, 405);
    }
    const apis = await collectApiStatuses(env, { fetchImpl, now });
    const apiTable = formatApiRouteTable(apis, { env, now: now() });
    return json({
      ok: true,
      readAt: now().toISOString(),
      names: PROVIDER_ENV_NAMES.map((name) => ({ name, set: keyOf(env, name) !== undefined })),
      apis: apis.map((row) => ({ ...row, detail: scrubKeyValues(row.detail, env) })),
      apiTable: scrubKeyValues(apiTable, env),
      pacingMs: MIN_INTERVAL_MS,
    });
  }

  if (path === '/api/price/oneinch') {
    if (request.method !== 'GET') {
      return json({ ok: false, status: 'REFUSED', code: 'METHOD_NOT_ALLOWED', error: 'REFUSED: /api/price/oneinch is GET only.' }, 405);
    }
    return oneInchSpotPrice(request, url, env, fetchImpl, now, pacer);
  }

  if (path === '/api/quote/uniswap') {
    return uniswapQuote(request, url, env, fetchImpl, now, pacer);
  }

  if (path === '/api/chain/arbitrum') {
    if (request.method !== 'GET') {
      return json({ ok: false, status: 'REFUSED', code: 'METHOD_NOT_ALLOWED', error: 'REFUSED: /api/chain/arbitrum is GET only.' }, 405);
    }
    return evmChainRead(env, fetchImpl, now, pacer);
  }

  if (path === '/api/chain/solana') {
    if (request.method !== 'GET') {
      return json({ ok: false, status: 'REFUSED', code: 'METHOD_NOT_ALLOWED', error: 'REFUSED: /api/chain/solana is GET only.' }, 405);
    }
    return solanaHealthRead(env, fetchImpl, now, pacer);
  }

  if (path === '/api/price/coinmarketcap') {
    if (request.method !== 'GET') {
      return json({ ok: false, status: 'REFUSED', code: 'METHOD_NOT_ALLOWED', error: 'REFUSED: /api/price/coinmarketcap is GET only.' }, 405);
    }
    return apiRouteResponse('coinmarketcap', env, fetchImpl, now);
  }

  if (path === '/api/price/cryptocompare') {
    if (request.method !== 'GET') {
      return json({ ok: false, status: 'REFUSED', code: 'METHOD_NOT_ALLOWED', error: 'REFUSED: /api/price/cryptocompare is GET only.' }, 405);
    }
    return apiRouteResponse('cryptocompare', env, fetchImpl, now);
  }

  if (path === '/api/model/fallback') {
    if (request.method !== 'GET') {
      return json({ ok: false, status: 'REFUSED', code: 'METHOD_NOT_ALLOWED', error: 'REFUSED: /api/model/fallback is GET only.' }, 405);
    }
    return apiRouteResponse('openrouter', env, fetchImpl, now);
  }

  return null;
}
