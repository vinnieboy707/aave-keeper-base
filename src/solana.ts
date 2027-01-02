// PURPOSE: Solana at the read-only stage: chain entry, SOL_RPC requirement, a keyless.
/**
 * Solana at the read-only stage: chain entry, SOL_RPC requirement, a keyless
 * Jupiter Swap V2 quote, a live Solana RPC context read, the network fee rule,
 * the net formula and the shared gas (zero line) verdict.
 *
 * This module never signs and never sends. It has no wallet, no signing key and
 * no transaction builder. A failed quote or RPC read returns FAILED with its
 * reason; it never becomes a zero amount or a zero fee. A missing SOL_RPC
 * refuses loudly with the exact env name SOL_RPC.
 *
 * Sources read 2026-12-22 02:30-02:35 PST: Solana JSON-RPC docs (clusters,
 * getHealth, getSlot, accounts, fees, constants), Jupiter Swap V2 docs (order,
 * rate limits) and the Aave deployment list (no Solana market). Full URLs, hard
 * numbers and California read times are in docs/solana/README.md.
 */
import { dualTime } from './clock.js';
import { SOLANA_CHAIN } from './chains.js';
import { solanaScoutTargets } from './scout-targets.mjs';
import { budgetedFetch } from './rate-budget.js';
import {
  DEFAULT_MIN_PROFIT_OVER_GAS_USD,
  profitFloorVerdict,
  type ProfitFloorVerdict,
} from './profit-floor.js';

/** Exact env name for the Solana RPC URL. No other spelling is read. */
export const SOLANA_RPC_ENV = 'SOL_RPC';
/** The Solana scanner's places come from config/scout-targets.json solana entry. */
const SOLANA_TARGETS = solanaScoutTargets();
/** Wrapped SOL mint, confirmed in config/scout-targets.json solana tokens.SOL. */
export const SOL_MINT = SOLANA_TARGETS.tokens.SOL.mint;
/** USDC mint on Solana, confirmed in config/scout-targets.json solana tokens.USDC. */
export const USDC_MINT = SOLANA_TARGETS.tokens.USDC.mint;
const SOL_DECIMALS = SOLANA_TARGETS.tokens.SOL.decimals;
const USDC_DECIMALS = SOLANA_TARGETS.tokens.USDC.decimals;
export const LAMPORTS_PER_SOL = 1_000_000_000n;
/** Base fee per signature (official Solana docs read 2026-12-22 02:32 PST). */
export const SOL_BASE_FEE_LAMPORTS = 5_000n;
/** Maximum compute unit limit per transaction (official Solana docs read 2026-12-22 02:34 PST). */
export const SOL_MAX_COMPUTE_UNIT_LIMIT = 1_400_000;
/** Keyless Jupiter limit is 0.5 requests per second: one request every 2,000 ms. */
export const JUPITER_MIN_INTERVAL_MS = 2_000;

export interface SolanaReadStamp {
  readAtUtc: string;
  readAtLosAngeles: string;
}

export type SolanaErrorCode = 'missing_rpc' | 'bad_input' | 'rpc_error' | 'bad_body' | 'network';

export class SolanaError extends Error {
  readonly code: SolanaErrorCode;
  constructor(code: SolanaErrorCode, detail: string) {
    super(`solana ${code}: ${detail}`);
    this.name = 'SolanaError';
    this.code = code;
  }
}

function firstLine(error: unknown): string {
  return error instanceof Error ? (error.message.split('\n')[0] ?? error.name) : String(error);
}

function round8(value: number): number {
  return Math.round(value * 1e8) / 1e8;
}

function hostOf(url: string): string {
  if (!URL.canParse(url)) return 'invalid-url';
  return new URL(url).host;
}

/** Read SOL_RPC from an environment object. Missing or blank refuses loudly. */
export function solanaRpcConfig(env: NodeJS.ProcessEnv = process.env): { rpcUrl: string } {
  const raw = env[SOLANA_RPC_ENV];
  const rpcUrl = typeof raw === 'string' ? raw.trim() : '';
  if (rpcUrl === '') {
    throw new SolanaError(
      'missing_rpc',
      `${SOLANA_RPC_ENV} is not set; set ${SOLANA_RPC_ENV} to a Solana mainnet HTTP RPC URL in the project secrets or ~/.config/aave-keeper/secrets.env`,
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(rpcUrl);
  } catch {
    throw new SolanaError('bad_input', `${SOLANA_RPC_ENV} is not a valid URL`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new SolanaError('bad_input', `${SOLANA_RPC_ENV} must be an http(s) URL`);
  }
  return { rpcUrl };
}

/** One route leg from a Jupiter order quote. An empty list means the quote carried no routePlan. */
export interface SolanaQuoteLeg {
  ammKey: string;
  label: string;
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  /** Leg share in bps (10000 = 100%). */
  percentBps: number;
}

export interface SolanaQuoteOk extends SolanaReadStamp {
  ok: true;
  status: 'OK';
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  router: string;
  feeBps: number;
  priceImpactPct: string;
  legs: SolanaQuoteLeg[];
  source: string;
}

export interface SolanaQuoteFailed extends SolanaReadStamp {
  ok: false;
  status: 'FAILED';
  inputMint: string;
  outputMint: string;
  inAmount: string;
  reason: string;
  source: string;
}

export type SolanaQuoteResult = SolanaQuoteOk | SolanaQuoteFailed;

export interface JupiterQuoteInput {
  inputMint: string;
  outputMint: string;
  /** Positive atomic integer amount in the input mint's smallest unit. */
  amount: bigint | string;
  fetchImpl?: typeof fetch;
  quoteUrl?: string;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  minIntervalMs?: number;
}

let lastJupiterRequestAt: number | undefined;

function parseQuoteLegs(raw: Record<string, unknown>): SolanaQuoteLeg[] {
  const plan = raw.routePlan;
  if (!Array.isArray(plan)) return [];
  const legs: SolanaQuoteLeg[] = [];
  for (const item of plan) {
    if (typeof item !== 'object' || item === null) continue;
    const row = item as Record<string, unknown>;
    const swap = row.swapInfo;
    if (typeof swap !== 'object' || swap === null) continue;
    const info = swap as Record<string, unknown>;
    const percentBps =
      typeof row.bps === 'number'
        ? row.bps
        : typeof row.percent === 'number'
          ? Math.round(row.percent * 100)
          : 0;
    legs.push({
      ammKey: String(info.ammKey ?? ''),
      label: String(info.label ?? 'unknown'),
      inputMint: String(info.inputMint ?? ''),
      outputMint: String(info.outputMint ?? ''),
      inAmount: String(info.inAmount ?? ''),
      outAmount: String(info.outAmount ?? ''),
      percentBps,
    });
  }
  return legs;
}

/**
 * Read one quote-only Jupiter Swap V2 order: GET /order with no taker and no
 * key. A failed HTTP status, a bad body or a missing field is returned as
 * FAILED with its reason; it is never a zero amount.
 */
export async function jupiterOrderQuote(input: JupiterQuoteInput): Promise<SolanaQuoteResult> {
  const amount = input.amount.toString();
  if (!/^\d+$/.test(amount) || BigInt(amount) <= 0n) {
    throw new SolanaError('bad_input', `amount must be a positive atomic integer, got ${amount}`);
  }
  const quoteUrl = input.quoteUrl ?? SOLANA_TARGETS.apiSources.jupiterQuote.url;
  const params = new URLSearchParams({
    inputMint: input.inputMint,
    outputMint: input.outputMint,
    amount,
  });
  const url = `${quoteUrl}?${params.toString()}`;
  const now = input.now ?? (() => Date.now());
  const sleep =
    input.sleep ??
    ((ms: number) =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, ms);
      }));
  const minIntervalMs = Math.max(0, input.minIntervalMs ?? JUPITER_MIN_INTERVAL_MS);
  if (lastJupiterRequestAt !== undefined) {
    const wait = minIntervalMs - (now() - lastJupiterRequestAt);
    if (wait > 0) await sleep(wait);
  }
  lastJupiterRequestAt = now();
  const source = `${url} (keyless, no API key)`;
  const stamp = dualTime(now());
  const fail = (reason: string): SolanaQuoteFailed => ({
    ok: false,
    status: 'FAILED',
    inputMint: input.inputMint,
    outputMint: input.outputMint,
    inAmount: amount,
    reason,
    source,
    readAtUtc: stamp.utc,
    readAtLosAngeles: stamp.losAngeles,
  });
  const doFetch = input.fetchImpl ?? ((u: string, init?: RequestInit) => budgetedFetch('quote-solana', u, init));
  let response: Response;
  try {
    response = await doFetch(url, { method: 'GET', headers: { accept: 'application/json' } });
  } catch (error) {
    return fail(`network: ${firstLine(error)}`);
  }
  if (!response.ok) return fail(`HTTP ${response.status} from Jupiter /order`);
  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    return fail(`body is not JSON: ${firstLine(error)}`);
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return fail('response body is not a JSON object');
  }
  const raw = body as Record<string, unknown>;
  const outAmount = typeof raw.outAmount === 'string' ? raw.outAmount : '';
  const inAmount = typeof raw.inAmount === 'string' ? raw.inAmount : '';
  if (!/^\d+$/.test(inAmount) || !/^\d+$/.test(outAmount) || BigInt(outAmount) <= 0n) {
    return fail(`response has no positive inAmount or outAmount (inAmount=${JSON.stringify(inAmount)}, outAmount=${JSON.stringify(outAmount)})`);
  }
  if (typeof raw.router !== 'string' || raw.router.trim() === '') {
    return fail('response has no router');
  }
  if (typeof raw.feeBps !== 'number' || !Number.isFinite(raw.feeBps) || raw.feeBps < 0) {
    return fail(`response feeBps is ${JSON.stringify(raw.feeBps)}`);
  }
  return {
    ok: true,
    status: 'OK',
    inputMint: typeof raw.inputMint === 'string' ? raw.inputMint : input.inputMint,
    outputMint: typeof raw.outputMint === 'string' ? raw.outputMint : input.outputMint,
    inAmount,
    outAmount,
    router: raw.router,
    feeBps: raw.feeBps,
    priceImpactPct: typeof raw.priceImpactPct === 'string' ? raw.priceImpactPct : String(raw.priceImpactPct ?? ''),
    legs: parseQuoteLegs(raw),
    source,
    readAtUtc: stamp.utc,
    readAtLosAngeles: stamp.losAngeles,
  };
}

export interface SolanaRpcCallInput {
  rpcUrl: string;
  method: string;
  params?: unknown[];
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/** One JSON-RPC call. A transport failure, HTTP error or JSON-RPC error throws a named SolanaError. */
export async function solanaRpcCall(input: SolanaRpcCallInput): Promise<unknown> {
  const doFetch = input.fetchImpl ?? ((u: string, init?: RequestInit) => budgetedFetch('keeper-rpc-solana', u, init));
  const controller = new AbortController();
  const timeoutMs = Math.max(100, input.timeoutMs ?? 15_000);
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await doFetch(input.rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: input.method, params: input.params ?? [] }),
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timer);
    throw new SolanaError('network', `Solana RPC ${input.method} could not be reached: ${firstLine(error)}`);
  }
  clearTimeout(timer);
  if (!response.ok) {
    throw new SolanaError('rpc_error', `Solana RPC ${input.method} answered HTTP ${response.status}`);
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    throw new SolanaError('bad_body', `Solana RPC ${input.method} returned a body that is not JSON: ${firstLine(error)}`);
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new SolanaError('bad_body', `Solana RPC ${input.method} response is not a JSON object`);
  }
  const record = body as Record<string, unknown>;
  if (record.error !== undefined && record.error !== null) {
    const error = typeof record.error === 'object' ? (record.error as Record<string, unknown>) : {};
    throw new SolanaError('rpc_error', `Solana RPC ${input.method} failed: ${String(error.message ?? 'unknown error')}`);
  }
  if (!('result' in record)) {
    throw new SolanaError('bad_body', `Solana RPC ${input.method} response has no result`);
  }
  return record.result;
}

export interface SolanaRpcContext extends SolanaReadStamp {
  health: 'ok';
  genesisHash: string;
  slot: string;
  prioritizationFees: {
    samples: number;
    minMicroLamports: string;
    medianMicroLamports: string;
    maxMicroLamports: string;
    firstSlot: string;
    lastSlot: string;
  };
  /** RPC host and methods only. The keyed URL is never included. */
  source: string;
}

/** Read the live route data a Solana scan needs: health, genesis hash, slot and priority fees. */
export async function readSolanaContext(
  rpcUrl: string,
  deps: { fetchImpl?: typeof fetch } = {},
): Promise<SolanaRpcContext> {
  const host = hostOf(rpcUrl);
  const health = await solanaRpcCall({ rpcUrl, method: 'getHealth', fetchImpl: deps.fetchImpl });
  if (health !== 'ok') {
    throw new SolanaError('rpc_error', `Solana RPC getHealth returned ${JSON.stringify(health)}, expected "ok"`);
  }
  const genesisHash = await solanaRpcCall({ rpcUrl, method: 'getGenesisHash', fetchImpl: deps.fetchImpl });
  if (typeof genesisHash !== 'string' || genesisHash === '') {
    throw new SolanaError('bad_body', 'Solana RPC getGenesisHash returned no hash');
  }
  if (genesisHash !== SOLANA_TARGETS.chainId) {
    throw new SolanaError(
      'rpc_error',
      `Solana RPC genesis hash ${genesisHash} does not match the configured Solana chain ${SOLANA_TARGETS.chainId}`,
    );
  }
  const slotRaw = await solanaRpcCall({
    rpcUrl,
    method: 'getSlot',
    params: [{ commitment: 'finalized' }],
    fetchImpl: deps.fetchImpl,
  });
  if (typeof slotRaw !== 'number' || !Number.isInteger(slotRaw) || slotRaw < 0) {
    throw new SolanaError('bad_body', `Solana RPC getSlot returned ${JSON.stringify(slotRaw)}, not a non-negative integer`);
  }
  const feesRaw = await solanaRpcCall({
    rpcUrl,
    method: 'getRecentPrioritizationFees',
    params: [[SOL_MINT]],
    fetchImpl: deps.fetchImpl,
  });
  if (!Array.isArray(feesRaw) || feesRaw.length === 0) {
    throw new SolanaError('rpc_error', 'Solana RPC getRecentPrioritizationFees returned no samples; the network fee cannot be measured');
  }
  const fees: number[] = [];
  const slots: number[] = [];
  for (const row of feesRaw) {
    if (typeof row !== 'object' || row === null) {
      throw new SolanaError('bad_body', 'Solana RPC getRecentPrioritizationFees row is not an object');
    }
    const record = row as Record<string, unknown>;
    const fee = record.prioritizationFee;
    const slot = record.slot;
    if (typeof fee !== 'number' || !Number.isFinite(fee) || fee < 0 || !Number.isInteger(fee)) {
      throw new SolanaError('bad_body', `Solana RPC prioritizationFee is ${JSON.stringify(fee)}`);
    }
    if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 0) {
      throw new SolanaError('bad_body', `Solana RPC prioritization fee slot is ${JSON.stringify(slot)}`);
    }
    fees.push(fee);
    slots.push(slot);
  }
  const sorted = [...fees].sort((a, b) => a - b);
  const min = sorted[0] ?? 0;
  const max = sorted[sorted.length - 1] ?? 0;
  const median = sorted[Math.floor((sorted.length - 1) / 2)] ?? 0;
  const firstSlot = Math.min(...slots);
  const lastSlot = Math.max(...slots);
  const stamp = dualTime(Date.now());
  return {
    health: 'ok',
    genesisHash,
    slot: String(slotRaw),
    prioritizationFees: {
      samples: fees.length,
      minMicroLamports: String(min),
      medianMicroLamports: String(median),
      maxMicroLamports: String(max),
      firstSlot: String(firstSlot),
      lastSlot: String(lastSlot),
    },
    source: `${host} getHealth, getGenesisHash, getSlot, getRecentPrioritizationFees (${SOL_MINT})`,
    readAtUtc: stamp.utc,
    readAtLosAngeles: stamp.losAngeles,
  };
}

export interface SolanaNetworkFee {
  baseFeeLamports: string;
  priorityFeeLamports: string;
  totalLamports: string;
  samples: number;
  slots: string;
  maxMicroLamportsPerCu: string;
  bound: string;
  source: string;
}

/**
 * Network fee = 5,000 lamports base fee (one signature) + the priority fee at
 * the maximum documented compute unit limit. The max CU limit makes this an
 * upper bound on the priority part, and it is labeled as such.
 */
export function solanaNetworkFee(context: SolanaRpcContext): SolanaNetworkFee {
  const maxMicro = BigInt(context.prioritizationFees.maxMicroLamports);
  const priorityFeeLamports =
    (maxMicro * BigInt(SOL_MAX_COMPUTE_UNIT_LIMIT) + 999_999n) / 1_000_000n;
  const total = SOL_BASE_FEE_LAMPORTS + priorityFeeLamports;
  return {
    baseFeeLamports: SOL_BASE_FEE_LAMPORTS.toString(),
    priorityFeeLamports: priorityFeeLamports.toString(),
    totalLamports: total.toString(),
    samples: context.prioritizationFees.samples,
    slots: `${context.prioritizationFees.firstSlot}..${context.prioritizationFees.lastSlot}`,
    maxMicroLamportsPerCu: context.prioritizationFees.maxMicroLamports,
    bound:
      'upper bound: one signature base fee (5,000 lamports) plus the maximum recent prioritization fee x the maximum 1,400,000 CU per transaction',
    source: `${context.source}; base fee 5,000 lamports and 1,400,000 CU max from official Solana docs read 2026-12-22 PST`,
  };
}

export interface SolanaNetInput {
  amountInLamports: bigint | string;
  leg1OutUsdc: bigint | string;
  leg2OutLamports: bigint | string;
  solUsd: number;
  networkFeeUsd: number;
  slippageBps: number;
}

export interface SolanaNetResult {
  amountInUsd: number;
  leg1OutUsd: number;
  leg2OutUsd: number;
  gapUsd: number;
  networkFeeUsd: number;
  slippageUsd: number;
  netUsd: number;
}

function positiveAtomic(value: bigint | string, name: string): bigint {
  const text = value.toString();
  if (!/^\d+$/.test(text) || BigInt(text) <= 0n) {
    throw new SolanaError('bad_input', `${name} must be a positive atomic integer, got ${text}`);
  }
  return BigInt(text);
}

function nonNegativeAtomic(value: bigint | string, name: string): bigint {
  const text = value.toString();
  if (!/^\d+$/.test(text)) {
    throw new SolanaError('bad_input', `${name} must be a non-negative atomic integer, got ${text}`);
  }
  return BigInt(text);
}

/**
 * net = gap - network fee - slippage allowance. The Jupiter outAmount already
 * has AMM and platform fees deducted (official Jupiter docs, read 2026-12-22
 * PST), so the quoted feeBps is reported and not subtracted a second time.
 */
export function computeSolanaNet(input: SolanaNetInput): SolanaNetResult {
  const amountIn = positiveAtomic(input.amountInLamports, 'amountInLamports');
  const leg1Out = nonNegativeAtomic(input.leg1OutUsdc, 'leg1OutUsdc');
  const leg2Out = nonNegativeAtomic(input.leg2OutLamports, 'leg2OutLamports');
  for (const [name, value] of [
    ['solUsd', input.solUsd],
    ['networkFeeUsd', input.networkFeeUsd],
    ['slippageBps', input.slippageBps],
  ] as const) {
    if (!Number.isFinite(value) || value < 0) {
      throw new SolanaError('bad_input', `${name} must be a finite, non-negative number, got ${String(value)}`);
    }
  }
  if (input.solUsd <= 0) {
    throw new SolanaError('bad_input', `solUsd must be a positive USD price, got ${String(input.solUsd)}`);
  }
  const amountInUsd = round8((Number(amountIn) / 10 ** SOL_DECIMALS) * input.solUsd);
  const leg1OutUsd = round8(Number(leg1Out) / 10 ** USDC_DECIMALS);
  const leg2OutUsd = round8((Number(leg2Out) / 10 ** SOL_DECIMALS) * input.solUsd);
  const gapUsd = round8(leg2OutUsd - amountInUsd);
  const networkFeeUsd = round8(input.networkFeeUsd);
  const slippageUsd = round8((amountInUsd * input.slippageBps) / 10_000);
  const netUsd = round8(gapUsd - networkFeeUsd - slippageUsd);
  return { amountInUsd, leg1OutUsd, leg2OutUsd, gapUsd, networkFeeUsd, slippageUsd, netUsd };
}

export interface SolanaScanInput {
  env: NodeJS.ProcessEnv;
  /** Probe size in lamports. Defaults to one SOL (1,000,000,000 lamports). */
  amountInLamports?: bigint;
  /** Slippage allowance in bps, an operator setting. Defaults to 30. */
  slippageBps?: number;
  minProfitOverGasUsd?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  quoteUrl?: string;
}

export interface SolanaScanResult {
  source: 'solana';
  readOnly: true;
  chain: 'solana';
  chainId: string;
  readAtUtc: string;
  readAtLosAngeles: string;
  status: 'OK' | 'FAILED';
  verdict: 'CLEARS' | 'DOES NOT CLEAR';
  floorCleared: boolean;
  reason?: string;
  rpc: SolanaRpcContext | null;
  quotes: SolanaQuoteResult[];
  solUsd?: number;
  sizeLamports: string;
  slippageBps: number;
  networkFee?: SolanaNetworkFee;
  networkFeeUsd?: number;
  net?: SolanaNetResult;
  floorUsd?: number;
  floor?: ProfitFloorVerdict;
}

/**
 * Read-only SOL/USDC round-trip scan: Jupiter quotes SOL->USDC and USDC->SOL,
 * the Solana RPC gives health, genesis hash, slot and priority fees, and the
 * shared floor rule says CLEARS or DOES NOT CLEAR. SOL_RPC is required before
 * any read; a missing value throws and never returns a zero result.
 */
export async function scanSolanaQuote(input: SolanaScanInput): Promise<SolanaScanResult> {
  const { rpcUrl } = solanaRpcConfig(input.env);
  const now = input.now ?? (() => Date.now());
  const amountInLamports = input.amountInLamports ?? LAMPORTS_PER_SOL;
  if (amountInLamports <= 0n) throw new SolanaError('bad_input', 'amountInLamports must be positive');
  const slippageBps = input.slippageBps ?? 30;
  if (!Number.isFinite(slippageBps) || slippageBps < 0 || slippageBps > 10_000) {
    throw new SolanaError('bad_input', `slippageBps must be from 0 to 10000, got ${String(slippageBps)}`);
  }
  const stamp = () => dualTime(now());
  const base = {
    source: 'solana' as const,
    readOnly: true as const,
    chain: 'solana' as const,
    chainId: SOLANA_CHAIN.chainId,
    sizeLamports: amountInLamports.toString(),
    slippageBps,
  };
  const failed = (
    reason: string,
    quotes: SolanaQuoteResult[],
    rpc: SolanaRpcContext | null,
  ): SolanaScanResult => {
    const failedAt = stamp();
    return {
    ...base,
    readAtUtc: failedAt.utc,
    readAtLosAngeles: failedAt.losAngeles,
    status: 'FAILED',
    verdict: 'DOES NOT CLEAR',
    floorCleared: false,
    reason: `FAILED: ${reason}`,
    rpc,
    quotes,
    };
  };
  let rpc: SolanaRpcContext;
  try {
    rpc = await readSolanaContext(rpcUrl, { fetchImpl: input.fetchImpl });
  } catch (error) {
    if (error instanceof SolanaError && (error.code === 'missing_rpc' || error.code === 'bad_input')) throw error;
    return failed(`Solana RPC ${firstLine(error)}`, [], null);
  }
  const quoteCommon = {
    fetchImpl: input.fetchImpl,
    quoteUrl: input.quoteUrl,
    now,
    sleep: input.sleep,
  };
  const leg1 = await jupiterOrderQuote({
    ...quoteCommon,
    inputMint: SOL_MINT,
    outputMint: USDC_MINT,
    amount: amountInLamports,
  });
  if (!leg1.ok) {
    return failed(`leg 1 ${SOL_MINT}->${USDC_MINT} FAILED: ${leg1.reason}`, [leg1], rpc);
  }
  const leg2 = await jupiterOrderQuote({
    ...quoteCommon,
    inputMint: USDC_MINT,
    outputMint: SOL_MINT,
    amount: leg1.outAmount,
  });
  if (!leg2.ok) {
    return failed(`leg 2 ${USDC_MINT}->${SOL_MINT} FAILED: ${leg2.reason}`, [leg1, leg2], rpc);
  }
  const solUsd = Number(leg1.outAmount) / 10 ** USDC_DECIMALS / (Number(amountInLamports) / 10 ** SOL_DECIMALS);
  if (!Number.isFinite(solUsd) || solUsd <= 0) {
    return failed(`SOL USD price from leg 1 is not a positive number: ${String(solUsd)}`, [leg1, leg2], rpc);
  }
  const networkFee = solanaNetworkFee(rpc);
  const networkFeeUsd = round8((Number(networkFee.totalLamports) / 10 ** SOL_DECIMALS) * solUsd);
  const net = computeSolanaNet({
    amountInLamports,
    leg1OutUsdc: leg1.outAmount,
    leg2OutLamports: leg2.outAmount,
    solUsd,
    networkFeeUsd,
    slippageBps,
  });
  const floor = profitFloorVerdict({
    netUsd: net.netUsd,
    gasCostUsd: net.networkFeeUsd,
    minProfitOverGasUsd: input.minProfitOverGasUsd ?? DEFAULT_MIN_PROFIT_OVER_GAS_USD,
  });
  const read = stamp();
  return {
    ...base,
    readAtUtc: read.utc,
    readAtLosAngeles: read.losAngeles,
    status: 'OK',
    verdict: floor.ok ? 'CLEARS' : 'DOES NOT CLEAR',
    floorCleared: floor.ok,
    rpc,
    quotes: [leg1, leg2],
    solUsd,
    networkFee,
    networkFeeUsd,
    net,
    floorUsd: floor.floorUsd,
    floor,
  };
}

/** Human text for every Solana liquidation refusal code; prepare-only, no send. */
export function describeSolanaLiquidationRefusal(code: string): string {
  switch (code) {
    case 'venue_program_address': return 'venue program address needs Chenzo confirmation';
    case 'venue_program_address_unconfirmed': return 'venue program address has no confirming official source and executable Solana RPC read';
    case 'venue_account_layout': return 'venue account layout is unverified';
    case 'flash_loan_not_cpi_callable': return 'flash loan is not CPI-callable; needs a funding decision';
    case 'liquidator_program_id': return 'liquidator program address and deploy wallet are missing';
    case 'toolchain': return 'Rust/Solana/Anchor toolchain is missing';
    case 'missing_program_id': return 'lender or venue program ID is missing';
    case 'different_transaction': return 'borrow and repay must be in one transaction';
    case 'account_layout_unverified': return 'venue account layout is unverified';
    case 'repay_shortfall': return 'repay does not cover principal plus fee';
    case 'bad_amount': return 'borrow amount or fee is invalid';
    default: return 'unknown Solana liquidation refusal';
  }
}
