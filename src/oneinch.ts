// PURPOSE: Read-only 1inch Business client for the keeper.
/**
 * Read-only 1inch Business client for the keeper.
 *
 * Two reads only, on the chains this keeper uses (Ethereum mainnet 1, Base
 * 8453, Arbitrum One 42161):
 *
 * - Classic Swap quote: `GET /swap/v6.1/{chainId}/quote` and its `dstAmount`.
 * - Spot Price: `GET /price/v1.1/{chainId}/{tokens}` and each token price.
 *
 * This client is read-only and is never used for net profit math: no quote or
 * price from it enters a liquidation profit decision or calculation. No 1inch
 * infrastructure fee belongs in this code, because the code never computes net
 * profit from a 1inch quote; adding a fee constant here would invent a cost for
 * a path that does not exist. If a later change uses a 1inch quote in net
 * profit math, that change must add the plan fee as a cost and test it.
 *
 * The module never signs, never sends and never holds an allowance. It reads
 * the key from `ONEINCH_API` (Chenzo's exact spelling from his secret doc) and
 * sends it as `Authorization: Bearer <key>`; the key never appears in a URL, a
 * log line or an error message. Every request is paced at the lowest documented
 * free limit, 1 request per second, by default.
 *
 * Every failure throws a named `OneInchError`. There is no silent catch, no
 * default price and no empty result on a failed read.
 *
 * Sources (read 2026-12-21, America/Los_Angeles):
 * - https://business.1inch.com/portal/documentation/apis/authentication
 * - https://business.1inch.com/portal/documentation/apis/swap/classic-swap/quick-start
 * - https://business.1inch.com/portal/documentation/apis/spot-price/quick-start
 * - https://business.1inch.com/portal/documentation/faq/api-troubleshooting
 * - https://business.1inch.com/portal/support/article/8703748
 */

import { budgetedFetch } from './rate-budget.js';

/** The exact env name from Chenzo's secret doc. Any other spelling is not read. */
export const ONEINCH_API_KEY_NAME = 'ONEINCH_API';

/** The chains this keeper uses. All three are supported by quote and spot price. */
export const ONEINCH_CHAINS = [1, 8453, 42161] as const;

export type OneInchChainId = (typeof ONEINCH_CHAINS)[number];

export const ONEINCH_BASE_URL = 'https://api.1inch.com';

/** Lowest documented free-tier pace: 1 request per second. */
export const ONEINCH_MIN_INTERVAL_MS = 1_000;

const DEFAULT_TIMEOUT_MS = 5_000;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export type OneInchErrorCode =
  | 'missing_key'
  | 'unsupported_chain'
  | 'bad_input'
  | 'http_status'
  | 'bad_body'
  | 'network';

/** A failed 1inch read. The message never contains the key. */
export class OneInchError extends Error {
  readonly code: OneInchErrorCode;
  readonly status?: number;
  readonly requestId?: string;

  constructor(code: OneInchErrorCode, detail: string, extra: { status?: number; requestId?: string } = {}) {
    super(`1inch ${code}: ${detail}`);
    this.name = 'OneInchError';
    this.code = code;
    if (extra.status !== undefined) this.status = extra.status;
    if (extra.requestId !== undefined) this.requestId = extra.requestId;
  }
}

export interface OneInchConfig {
  apiKey: string;
  /** Defaults to `https://api.1inch.com`. */
  baseUrl?: string;
  /** Minimum gap between request starts. Defaults to 1000 ms (1 request per second). */
  minIntervalMs?: number;
  /** Per-request timeout. Defaults to 5000 ms. */
  timeoutMs?: number;
}

export interface OneInchQuoteParams {
  chainId: number;
  src: string;
  dst: string;
  /** Positive integer amount in the source token's smallest unit, as a decimal string or bigint. */
  amount: string | bigint;
}

export interface OneInchQuote {
  chainId: number;
  src: string;
  dst: string;
  amount: string;
  dstAmount: string;
}

export interface OneInchSpotPriceParams {
  chainId: number;
  tokens: readonly string[];
}

export interface OneInchSpotPrices {
  chainId: number;
  /** Token address as passed, mapped to a positive finite price in the chain's native currency. */
  prices: Record<string, number>;
}

export interface OneInchAllPrices {
  chainId: number;
  /** Every token address in one answer, mapped to a positive finite price in the chain's native currency. */
  prices: Record<string, number>;
}

export interface OneInchClient {
  quote(params: OneInchQuoteParams): Promise<OneInchQuote>;
  spotPrices(params: OneInchSpotPriceParams): Promise<OneInchSpotPrices>;
  /** GET /price/v1.1/{chainId}: every token price the endpoint lists, in one request. */
  allPrices(params: { chainId: number }): Promise<OneInchAllPrices>;
}

export interface OneInchDeps {
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Read `ONEINCH_API` from an environment object. A missing or blank value
 * refuses loudly with the exact name to set; a different spelling is not read.
 */
export function oneInchConfigFromEnv(env: NodeJS.ProcessEnv = process.env): OneInchConfig {
  const raw = env[ONEINCH_API_KEY_NAME];
  const apiKey = typeof raw === 'string' ? raw.trim() : '';
  if (apiKey === '') {
    throw new OneInchError(
      'missing_key',
      `${ONEINCH_API_KEY_NAME} is not set; add it under the exact name ${ONEINCH_API_KEY_NAME} in the project secrets or ~/.config/aave-keeper/secrets.env`,
    );
  }
  return { apiKey };
}

function supportsChain(chainId: number): boolean {
  return ONEINCH_CHAINS.some((allowed) => allowed === chainId);
}

function requireChain(chainId: number): void {
  if (!supportsChain(chainId)) {
    throw new OneInchError(
      'unsupported_chain',
      `chain ${String(chainId)} is not one of this keeper's 1inch chains (${ONEINCH_CHAINS.join(', ')})`,
    );
  }
}

function recordOf(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new OneInchError('bad_body', `${label} response is not a JSON object`);
  }
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) out[key] = entry;
  return out;
}

function parsePositive(value: unknown): number | undefined {
  const numeric =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN;
  return Number.isFinite(numeric) && numeric > 0 ? numeric : undefined;
}

/**
 * Build a read-only client. The constructor refuses a blank key before any
 * request can be made.
 */
export function createOneInchClient(config: OneInchConfig, deps: OneInchDeps = {}): OneInchClient {
  const apiKey = config.apiKey.trim();
  if (apiKey === '') {
    throw new OneInchError(
      'missing_key',
      `${ONEINCH_API_KEY_NAME} is empty; set ${ONEINCH_API_KEY_NAME} in the project secrets or ~/.config/aave-keeper/secrets.env`,
    );
  }
  const baseUrl = (config.baseUrl ?? ONEINCH_BASE_URL).replace(/\/+$/, '');
  const minIntervalMs = Math.max(0, config.minIntervalMs ?? ONEINCH_MIN_INTERVAL_MS);
  const timeoutMs = Math.max(100, config.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const doFetch = deps.fetchImpl ?? ((url: string, init?: RequestInit) => budgetedFetch('quote-1inch', url, init));
  const now = deps.now ?? (() => Date.now());
  const sleep =
    deps.sleep ??
    ((ms: number) =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, ms);
      }));

  /** The only way text leaves this module. The exact key is always cut. */
  const scrub = (text: string): string => (text.split(apiKey).join('<key>').split('\n')[0] ?? '').slice(0, 200);

  let lastRequestAt: number | undefined;

  const pace = async (): Promise<void> => {
    if (lastRequestAt !== undefined) {
      const wait = minIntervalMs - (now() - lastRequestAt);
      if (wait > 0) await sleep(wait);
    }
    lastRequestAt = now();
  };

  const getJson = async (path: string, query?: Record<string, string>): Promise<unknown> => {
    const url = new URL(`${baseUrl}${path}`);
    if (query !== undefined) {
      for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
    }
    await pace();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await doFetch(url.toString(), {
        method: 'GET',
        headers: { accept: 'application/json', Authorization: `Bearer ${apiKey}` },
        signal: controller.signal,
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new OneInchError('network', scrub(detail));
    } finally {
      clearTimeout(timer);
    }

    const requestId = response.headers.get('X-Request-Id') ?? undefined;
    const withRequestId = requestId === undefined ? {} : { requestId };

    if (!response.ok) {
      const retryAfter = response.headers.get('X-RateLimit-Retry-After');
      const retry = retryAfter === null || retryAfter === '' ? '' : `; X-RateLimit-Retry-After=${retryAfter}`;
      let body: string;
      try {
        body = await response.text();
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        throw new OneInchError('http_status', `HTTP ${response.status} for ${url.pathname}${retry}; body unreadable: ${scrub(detail)}`, {
          status: response.status,
          ...withRequestId,
        });
      }
      const excerpt = body === '' ? '' : `: ${scrub(body)}`;
      throw new OneInchError('http_status', `HTTP ${response.status} for ${url.pathname}${retry}${excerpt}`, {
        status: response.status,
        ...withRequestId,
      });
    }

    try {
      const parsed: unknown = await response.json();
      return parsed;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new OneInchError('bad_body', `not JSON for ${url.pathname}: ${scrub(detail)}`, withRequestId);
    }
  };

  const quote: OneInchClient['quote'] = async (params) => {
    requireChain(params.chainId);
    if (!ADDRESS.test(params.src) || !ADDRESS.test(params.dst)) {
      throw new OneInchError('bad_input', 'src and dst must be 20-byte hex addresses');
    }
    const amount = String(params.amount);
    if (!/^\d+$/.test(amount) || BigInt(amount) <= 0n) {
      throw new OneInchError('bad_input', 'amount must be a positive integer in the source token smallest unit');
    }
    const body = await getJson(`/swap/v6.1/${String(params.chainId)}/quote`, {
      src: params.src,
      dst: params.dst,
      amount,
    });
    const record = recordOf(body, 'quote');
    const dstAmount = record['dstAmount'];
    if (typeof dstAmount !== 'string' || !/^\d+$/.test(dstAmount)) {
      throw new OneInchError('bad_body', 'quote response has no numeric dstAmount');
    }
    return { chainId: params.chainId, src: params.src, dst: params.dst, amount, dstAmount };
  };

  const spotPrices: OneInchClient['spotPrices'] = async (params) => {
    requireChain(params.chainId);
    if (params.tokens.length === 0) {
      throw new OneInchError('bad_input', 'tokens must contain at least one address');
    }
    for (const token of params.tokens) {
      if (!ADDRESS.test(token)) throw new OneInchError('bad_input', `token ${token} is not a 20-byte hex address`);
    }
    const body = await getJson(`/price/v1.1/${String(params.chainId)}/${params.tokens.join(',')}`);
    const record = recordOf(body, 'spot price');
    const byLowerCase = new Map<string, unknown>();
    for (const [key, value] of Object.entries(record)) byLowerCase.set(key.toLowerCase(), value);

    const prices: Record<string, number> = {};
    for (const token of params.tokens) {
      const price = parsePositive(byLowerCase.get(token.toLowerCase()));
      if (price === undefined) {
        throw new OneInchError('bad_body', `spot price missing or not a positive number for ${token}`);
      }
      prices[token] = price;
    }
    return { chainId: params.chainId, prices };
  };

  const allPrices: OneInchClient['allPrices'] = async (params) => {
    requireChain(params.chainId);
    const body = await getJson(`/price/v1.1/${String(params.chainId)}`);
    const record = recordOf(body, 'spot price');
    const prices: Record<string, number> = {};
    for (const [token, value] of Object.entries(record)) {
      const price = parsePositive(value);
      if (price === undefined) {
        throw new OneInchError('bad_body', `spot price for ${token} is missing or not a positive number`);
      }
      prices[token] = price;
    }
    if (Object.keys(prices).length === 0) {
      throw new OneInchError('bad_body', 'all-prices response is empty');
    }
    return { chainId: params.chainId, prices };
  };

  return { quote, spotPrices, allPrices };
}
