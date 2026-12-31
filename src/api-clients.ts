// PURPOSE: Read-only API clients for the external services named in the 2026-12-21.
/**
 * Read-only API clients for the external services named in the 2026-12-21
 * inventory. Every function takes an injectable fetch so tests never call the
 * network. No function prints or returns a key.
 *
 * Shapes, read on 2026-12-21:
 * - 1inch Swap API v6.1:
 *   GET  https://api.1inch.com/swap/v6.1/{chainId}/quote?src&dst&amount
 *   GET  https://api.1inch.com/swap/v6.1/{chainId}/swap?src&dst&amount&from&slippage
 *   POST https://api.1inch.com/price/v1.1/{chainId} body {tokens:[...]}
 *   Source: https://business.1inch.com/portal/documentation/apis/swap
 *   and https://business.1inch.com/portal/documentation/apis/spot-price
 * - Jupiter Swap API V1 quote:
 *   GET https://lite-api.jup.ag/swap/v1/quote?inputMint&outputMint&amount&slippageBps
 *   Source: https://dev.jup.ag/docs/swap-api/get-quote
 * - Etherscan V2:
 *   GET https://api.etherscan.io/v2/api?chainid&module&action&apikey
 *   Source: https://docs.etherscan.io/etherscan-v2
 */
import type { Address, PublicClient } from 'viem';
import { budgetedFetch } from './rate-budget.js';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class ApiError extends Error {
  constructor(
    readonly api: string,
    message: string,
    readonly status?: number,
  ) {
    super(`${api}: ${message}`);
    this.name = 'ApiError';
  }
}

function requireKey(api: string, key: string | undefined): string {
  if (key === undefined || key.trim() === '') throw new ApiError(api, 'missing API key');
  return key.trim();
}

async function readJson(api: string, response: Response): Promise<unknown> {
  const text = await response.text();
  if (!response.ok) throw new ApiError(api, `http ${response.status}`, response.status);
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(api, 'invalid JSON response', response.status);
  }
}

function authHeaders(key: string): Record<string, string> {
  return { accept: 'application/json', authorization: `Bearer ${key}` };
}

export interface OneInchQuote {
  srcToken: string;
  dstToken: string;
  srcAmount: string;
  dstAmount: string;
  raw: Record<string, unknown>;
}

/** GET /swap/v6.1/{chainId}/quote. Requires ONEINCH_API_KEY. */
export async function oneInchQuote(input: {
  chainId: number;
  src: string;
  dst: string;
  amount: bigint | string;
  apiKey: string;
  fetchImpl?: FetchLike;
}): Promise<OneInchQuote> {
  const key = requireKey('1inch quote', input.apiKey);
  const params = new URLSearchParams({ src: input.src, dst: input.dst, amount: input.amount.toString() });
  const url = `https://api.1inch.com/swap/v6.1/${input.chainId}/quote?${params.toString()}`;
  const response = await (input.fetchImpl ?? ((u, init) => budgetedFetch('quote-1inch', u, init)))(url, { method: 'GET', headers: authHeaders(key) });
  const body = await readJson('1inch quote', response);
  if (typeof body !== 'object' || body === null || !('dstAmount' in body)) {
    throw new ApiError('1inch quote', 'response has no dstAmount');
  }
  const raw = body as Record<string, unknown>;
  return {
    srcToken: String(raw.srcToken ?? input.src),
    dstToken: String(raw.dstToken ?? input.dst),
    srcAmount: String(raw.srcAmount ?? input.amount.toString()),
    dstAmount: String(raw.dstAmount),
    raw,
  };
}

/** POST /price/v1.1/{chainId} with body {tokens}. Requires ONEINCH_API_KEY. */
export async function oneInchSpotPrice(input: {
  chainId: number;
  tokens: readonly string[];
  apiKey: string;
  fetchImpl?: FetchLike;
}): Promise<Record<string, string>> {
  const key = requireKey('1inch spot price', input.apiKey);
  if (input.tokens.length === 0) throw new ApiError('1inch spot price', 'no tokens requested');
  const url = `https://api.1inch.com/price/v1.1/${input.chainId}`;
  const response = await (input.fetchImpl ?? ((u, init) => budgetedFetch('quote-1inch', u, init)))(url, {
    method: 'POST',
    headers: { ...authHeaders(key), 'content-type': 'application/json' },
    body: JSON.stringify({ tokens: input.tokens }),
  });
  const body = await readJson('1inch spot price', response);
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new ApiError('1inch spot price', 'response is not a token price map');
  }
  const out: Record<string, string> = {};
  for (const token of input.tokens) {
    const value = (body as Record<string, unknown>)[token];
    if (value === undefined) throw new ApiError('1inch spot price', `response has no price for ${token}`);
    out[token] = String(value);
  }
  return out;
}

export interface OneInchSwap {
  to: Address;
  data: `0x${string}`;
  value: string;
  raw: Record<string, unknown>;
}

/** GET /swap/v6.1/{chainId}/swap. Builds calldata; this client never sends it. */
export async function oneInchSwap(input: {
  chainId: number;
  src: string;
  dst: string;
  amount: bigint | string;
  from: Address;
  slippagePercent?: number;
  apiKey: string;
  fetchImpl?: FetchLike;
}): Promise<OneInchSwap> {
  const key = requireKey('1inch swap', input.apiKey);
  const params = new URLSearchParams({
    src: input.src,
    dst: input.dst,
    amount: input.amount.toString(),
    from: input.from,
  });
  if (input.slippagePercent !== undefined) {
    if (!Number.isFinite(input.slippagePercent) || input.slippagePercent < 0 || input.slippagePercent > 50) {
      throw new ApiError('1inch swap', 'slippagePercent must be between 0 and 50');
    }
    params.set('slippage', String(input.slippagePercent));
  }
  const url = `https://api.1inch.com/swap/v6.1/${input.chainId}/swap?${params.toString()}`;
  const response = await (input.fetchImpl ?? ((u, init) => budgetedFetch('quote-1inch', u, init)))(url, { method: 'GET', headers: authHeaders(key) });
  const body = await readJson('1inch swap', response);
  const tx = (body as { tx?: { to?: unknown; data?: unknown; value?: unknown } }).tx;
  if (tx === undefined || typeof tx.to !== 'string' || typeof tx.data !== 'string') {
    throw new ApiError('1inch swap', 'response has no tx.to or tx.data');
  }
  if (!/^0x[0-9a-fA-F]*$/.test(tx.data)) throw new ApiError('1inch swap', 'tx.data is not hex');
  return { to: tx.to as Address, data: tx.data as `0x${string}`, value: String(tx.value ?? '0'), raw: body as Record<string, unknown> };
}

export interface EtherscanV2Input {
  chainId: number;
  module: 'account' | 'contract' | 'logs';
  action: 'txlist' | 'getsourcecode' | 'getLogs';
  params?: Record<string, string>;
  apiKey: string;
  fetchImpl?: FetchLike;
}

/** One Etherscan V2 read. Status "0" with a non-empty result is valid for getLogs. */
export async function etherscanV2<T = unknown>(input: EtherscanV2Input): Promise<T> {
  const key = requireKey('etherscan v2', input.apiKey);
  const params = new URLSearchParams({ chainid: String(input.chainId), module: input.module, action: input.action });
  for (const [name, value] of Object.entries(input.params ?? {})) params.set(name, value);
  params.set('apikey', key);
  const url = `https://api.etherscan.io/v2/api?${params.toString()}`;
  const response = await (input.fetchImpl ?? ((u, init) => budgetedFetch('explorer-reads', u, init)))(url, { method: 'GET', headers: { accept: 'application/json' } });
  const body = await readJson('etherscan v2', response);
  const parsed = body as { status?: string; message?: string; result?: unknown };
  const emptyLogs = input.action === 'getLogs' && parsed.message === 'No records found';
  if (parsed.status !== '1' && !emptyLogs) {
    throw new ApiError('etherscan v2', `${parsed.message ?? 'error'}: ${String(parsed.result ?? 'no result')}`.slice(0, 200));
  }
  return (emptyLogs ? [] : parsed.result) as T;
}

/** Contract source fetch used by the verify flow. */
export async function etherscanSource(input: {
  chainId: number;
  address: string;
  apiKey: string;
  fetchImpl?: FetchLike;
}): Promise<{ sourceCode: string; contractName: string; compilerVersion: string; abi: string }[]> {
  const rows = await etherscanV2<
    { SourceCode?: string; ContractName?: string; CompilerVersion?: string; ABI?: string }[]
  >({
    chainId: input.chainId,
    module: 'contract',
    action: 'getsourcecode',
    params: { address: input.address },
    apiKey: input.apiKey,
    fetchImpl: input.fetchImpl,
  });
  if (!Array.isArray(rows) || rows.length === 0) throw new ApiError('etherscan source', 'empty response');
  return rows.map((row) => ({
    sourceCode: row.SourceCode ?? '',
    contractName: row.ContractName ?? '',
    compilerVersion: row.CompilerVersion ?? '',
    abi: row.ABI ?? '',
  }));
}

export async function etherscanTxList(input: {
  chainId: number;
  address: string;
  startBlock?: number;
  endBlock?: number;
  apiKey: string;
  fetchImpl?: FetchLike;
}): Promise<unknown[]> {
  const rows = await etherscanV2<unknown[]>({
    chainId: input.chainId,
    module: 'account',
    action: 'txlist',
    params: {
      address: input.address,
      sort: 'desc',
      ...(input.startBlock === undefined ? {} : { startblock: String(input.startBlock) }),
      ...(input.endBlock === undefined ? {} : { endblock: String(input.endBlock) }),
    },
    apiKey: input.apiKey,
    fetchImpl: input.fetchImpl,
  });
  if (!Array.isArray(rows)) throw new ApiError('etherscan txlist', 'response is not an array');
  return rows;
}

/** Log lookup fallback for when an RPC host refuses eth_getLogs. */
export async function etherscanLogs(input: {
  chainId: number;
  address: string;
  fromBlock: number;
  toBlock: number;
  topic0?: string;
  apiKey: string;
  fetchImpl?: FetchLike;
}): Promise<unknown[]> {
  const rows = await etherscanV2<unknown[]>({
    chainId: input.chainId,
    module: 'logs',
    action: 'getLogs',
    params: {
      address: input.address,
      fromBlock: String(input.fromBlock),
      toBlock: String(input.toBlock),
      ...(input.topic0 === undefined ? {} : { topic0: input.topic0 }),
    },
    apiKey: input.apiKey,
    fetchImpl: input.fetchImpl,
  });
  if (!Array.isArray(rows)) throw new ApiError('etherscan logs', 'response is not an array');
  return rows;
}

export interface JupiterQuote {
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  raw: Record<string, unknown>;
}

/** GET https://lite-api.jup.ag/swap/v1/quote. Amount and slippage are raw integers. */
export async function jupiterQuote(input: {
  inputMint: string;
  outputMint: string;
  amount: bigint | string;
  slippageBps: number;
  apiKey?: string;
  fetchImpl?: FetchLike;
}): Promise<JupiterQuote> {
  if (!/^\d+$/.test(input.amount.toString()) || BigInt(input.amount.toString()) <= 0n) {
    throw new ApiError('jupiter quote', 'amount must be a positive atomic integer');
  }
  if (!Number.isInteger(input.slippageBps) || input.slippageBps < 0 || input.slippageBps > 10_000) {
    throw new ApiError('jupiter quote', 'slippageBps must be an integer between 0 and 10000');
  }
  const params = new URLSearchParams({
    inputMint: input.inputMint,
    outputMint: input.outputMint,
    amount: input.amount.toString(),
    slippageBps: String(input.slippageBps),
  });
  const url = `https://lite-api.jup.ag/swap/v1/quote?${params.toString()}`;
  const headers: Record<string, string> = { accept: 'application/json' };
  if (input.apiKey !== undefined && input.apiKey.trim() !== '') headers['x-api-key'] = input.apiKey.trim();
  const response = await (input.fetchImpl ?? ((u, init) => budgetedFetch('quote-solana', u, init)))(url, { method: 'GET', headers });
  const body = await readJson('jupiter quote', response);
  const raw = body as Record<string, unknown>;
  if (typeof raw.outAmount !== 'string' || typeof raw.inAmount !== 'string') {
    throw new ApiError('jupiter quote', 'response has no inAmount or outAmount');
  }
  return {
    inputMint: String(raw.inputMint ?? input.inputMint),
    outputMint: String(raw.outputMint ?? input.outputMint),
    inAmount: raw.inAmount,
    outAmount: raw.outAmount,
    raw,
  };
}

export interface ChainlinkRead {
  feed: Address;
  decimals: number;
  roundId: bigint;
  answer: bigint;
  updatedAt: bigint;
  now: number;
  stale: boolean;
  maxAgeSeconds: number;
}

const CHAINLINK_ABI = [
  {
    type: 'function',
    name: 'latestRoundData',
    stateMutability: 'view',
    inputs: [],
    outputs: [
      { name: 'roundId', type: 'uint80' },
      { name: 'answer', type: 'int256' },
      { name: 'startedAt', type: 'uint256' },
      { name: 'updatedAt', type: 'uint256' },
      { name: 'answeredInRound', type: 'uint80' },
    ],
  },
  { type: 'function', name: 'decimals', stateMutability: 'view', inputs: [], outputs: [{ name: 'decimals', type: 'uint8' }] },
] as const;

/**
 * Reads latestRoundData and decimals and marks the feed stale when updatedAt is
 * zero, in the future beyond one minute, or older than maxAgeSeconds. The
 * caller compares `answer` with the Aave oracle price at the same scale.
 */
export async function readChainlinkFeed(input: {
  client: Pick<PublicClient, 'readContract'>;
  feed: Address;
  maxAgeSeconds: number;
  nowSeconds?: number;
}): Promise<ChainlinkRead> {
  if (!Number.isFinite(input.maxAgeSeconds) || input.maxAgeSeconds <= 0) {
    throw new ApiError('chainlink feed', 'maxAgeSeconds must be positive');
  }
  const [round, decimals] = await Promise.all([
    input.client.readContract({ address: input.feed, abi: CHAINLINK_ABI, functionName: 'latestRoundData' }),
    input.client.readContract({ address: input.feed, abi: CHAINLINK_ABI, functionName: 'decimals' }),
  ]);
  const [roundId, answer, , updatedAt] = round as readonly [bigint, bigint, bigint, bigint, bigint];
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const age = now - Number(updatedAt);
  const stale = updatedAt === 0n || age > input.maxAgeSeconds || age < -60;
  return {
    feed: input.feed,
    decimals: Number(decimals),
    roundId,
    answer,
    updatedAt,
    now,
    stale,
    maxAgeSeconds: input.maxAgeSeconds,
  };
}

/** Compares a Chainlink answer (8 decimals or its own decimals) with an Aave oracle price (8 decimals). */
export function chainlinkGapBps(link: ChainlinkRead, aavePrice8: bigint): { gapBps: number; linkUsd8: bigint } {
  if (aavePrice8 <= 0n || link.answer <= 0n) throw new ApiError('chainlink feed', 'price must be positive');
  const linkUsd8 = link.decimals === 8 ? link.answer : link.answer * 10n ** BigInt(8 - link.decimals);
  if (link.decimals > 8) {
    const scaled = link.answer / 10n ** BigInt(link.decimals - 8);
    const diff = scaled >= aavePrice8 ? scaled - aavePrice8 : aavePrice8 - scaled;
    return { gapBps: Number((diff * 10_000n) / aavePrice8), linkUsd8: scaled };
  }
  const diff = linkUsd8 >= aavePrice8 ? linkUsd8 - aavePrice8 : aavePrice8 - linkUsd8;
  return { gapBps: Number((diff * 10_000n) / aavePrice8), linkUsd8 };
}

/** Capabilities that cannot be wired from the repo evidence. Named, never guessed. */
export const UNWIRED_APIS = [
  {
    api: 'NodeCloud API',
    status: 'FAILED',
    reason: 'No NodeCloud document exists in the repo and no provider product with that exact name can be identified; capability is NOT RECORDED.',
  },
  {
    api: 'NodeCore API',
    status: 'FAILED',
    reason: 'No NodeCore document exists in the repo and no provider product with that exact name can be identified; capability is NOT RECORDED.',
  },
  {
    api: 'Render API / hosting',
    status: 'FAILED',
    reason:
      'No Render service id or CLOUDFLARE_TOKEN exists in the repo and deployment uses the phone and Cloudflare Workers. Public API docs: https://api-docs.render.com/reference/introduction (read 2026-12-21). No call is added without a service id.',
  },
] as const;
