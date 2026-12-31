// PURPOSE: Read-only live quote clients for the cross-chain radar: 0x Cross-Chain API,.
/**
 * Read-only live quote clients for the cross-chain radar: 0x Cross-Chain API,
 * Across API and the Chainflip swap backend. Each client follows the bridge's
 * own docs exactly, reads its key from env by exact name and never puts a key
 * value in a result, a reason or a URL. A missing key returns NEEDS_KEY
 * without a network call; an unsupported chain, an empty quote, a non-OK HTTP
 * answer or a malformed body returns FAILED with the reason, never zero.
 *
 * Read-only: no client signs, submits, approves or sends anything.
 */
import {
  CROSS_CHAIN_CHAIN_IDS,
  CROSS_CHAIN_CHAINFLIP_NAMES,
  type CrossChain,
} from './cross-chain-radar.js';

export const ZEROEX_ENV = 'ZEROEX_API_KEY';
export const ZEROEX_QUOTES_URL = 'https://api.0x.org/cross-chain/quotes';
export const ZEROEX_STATUS_URL = 'https://api.0x.org/cross-chain/status';
export const ACROSS_ENV = 'ACROSS_API_KEY';
export const ACROSS_BASE_URL = 'https://api.across.to';
export const ACROSS_QUOTES_URL = `${ACROSS_BASE_URL}/v1/quotes`;
export const CHAINFLIP_QUOTE_URL = 'https://chainflip-swap.chainflip.io/v2/quote';
export const CHAINFLIP_SUPPORTED_CHAINS: readonly CrossChain[] = ['ethereum', 'arbitrum', 'solana'];

export type BridgeFetch = typeof fetch;

function firstLine(err: unknown): string {
  return err instanceof Error ? (err.message.split('\n')[0] ?? err.name) : String(err);
}

function keyFromEnv(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const value = env[name];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

function textField(record: Record<string, unknown> | undefined, name: string): string | null {
  const value = record?.[name];
  return typeof value === 'string' ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : null;
}

function numberField(record: Record<string, unknown> | undefined, name: string): number | null {
  const value = record?.[name];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Reads an error code from either envelope the docs describe. */
function errorFromBody(body: unknown): string {
  const record = asRecord(body);
  const nested = asRecord(record?.error);
  const code = textField(nested, 'code') ?? textField(record, 'code') ?? textField(nested, 'name') ?? textField(record, 'name');
  const message = textField(nested, 'message') ?? textField(record, 'message') ?? textField(record, 'detail') ?? textField(record, 'title');
  if (code !== null && message !== null) return `${code}: ${message}`;
  return code ?? message ?? 'no error body';
}

export interface ZeroExQuoteRequest {
  from: CrossChain;
  to: CrossChain;
  sellToken: string;
  buyToken: string;
  sellAmount: string;
  originAddress: string;
  destinationAddress?: string;
  slippageBps?: number;
}

export interface ZeroExFeeRow {
  amount: string;
  token: string | null;
  type: string | null;
}

export interface ZeroExQuoteOk {
  ok: true;
  bridge: 'zerox';
  quoteId: string | null;
  sellAmount: string;
  buyAmount: string;
  minBuyAmount: string | null;
  zeroExFee: ZeroExFeeRow | null;
  integratorFee: ZeroExFeeRow | null;
  providerAppFee: ZeroExFeeRow | null;
  bridgeNativeFee: ZeroExFeeRow | null;
  estimatedTimeSeconds: number | null;
  totalNetworkFeeRaw: string | null;
  bridgeProvider: string | null;
  readAtUtc: string;
}

export interface ZeroExStatusOk {
  ok: true;
  bridge: 'zerox';
  status: string;
  zid: string | null;
  bridgeProvider: string | null;
  transactions: number;
  readAtUtc: string;
}

export type ZeroExResult = ZeroExQuoteOk | { ok: false; bridge: 'zerox'; code: 'NEEDS_KEY' | 'FAILED'; reason: string };
export type ZeroExStatusResult = ZeroExStatusOk | { ok: false; bridge: 'zerox'; code: 'NEEDS_KEY' | 'FAILED'; reason: string };

function feeRow(value: unknown): ZeroExFeeRow | null {
  const record = asRecord(value);
  if (record === undefined) return null;
  const amount = textField(record, 'amount');
  if (amount === null || !/^\d+$/.test(amount)) return null;
  return { amount, token: textField(record, 'token'), type: textField(record, 'type') };
}

/** True when the 0x API key env name holds a non-empty value; never returns the value. */
export function zeroExKeyPresent(env: NodeJS.ProcessEnv): boolean {
  return keyFromEnv(env, ZEROEX_ENV) !== undefined;
}

/**
 * Calls GET https://api.0x.org/cross-chain/quotes exactly per docs: header
 * 0x-api-key, originChain/destinationChain/sellToken/buyToken/sellAmount/
 * originAddress/destinationAddress/sortQuotesBy/slippageBps/maxNumQuotes.
 * Without ZEROEX_API_KEY it returns NEEDS_KEY and makes no network call.
 */
export async function zeroExCrossChainQuote(input: {
  env: NodeJS.ProcessEnv;
  request: ZeroExQuoteRequest;
  fetchImpl: BridgeFetch;
  now?: () => number;
}): Promise<ZeroExResult> {
  const key = keyFromEnv(input.env, ZEROEX_ENV);
  if (key === undefined) {
    return {
      ok: false,
      bridge: 'zerox',
      code: 'NEEDS_KEY',
      reason: `0x Cross-Chain API quote is NEEDS_KEY: set ${ZEROEX_ENV} in project secrets; no quote was requested`,
    };
  }
  const now = input.now ?? Date.now;
  const params = new URLSearchParams({
    originChain: String(CROSS_CHAIN_CHAIN_IDS[input.request.from]),
    destinationChain: String(CROSS_CHAIN_CHAIN_IDS[input.request.to]),
    sellToken: input.request.sellToken,
    buyToken: input.request.buyToken,
    sellAmount: input.request.sellAmount,
    originAddress: input.request.originAddress,
    destinationAddress: input.request.destinationAddress ?? input.request.originAddress,
    sortQuotesBy: 'price',
    slippageBps: String(input.request.slippageBps ?? 100),
    maxNumQuotes: '3',
  });
  let response: Response;
  try {
    response = await input.fetchImpl(`${ZEROEX_QUOTES_URL}?${params.toString()}`, {
      method: 'GET',
      headers: { accept: 'application/json', '0x-api-key': key },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    return { ok: false, bridge: 'zerox', code: 'FAILED', reason: `0x quote request FAILED: ${firstLine(error)}` };
  }
  const text = await response.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch (error) {
    return { ok: false, bridge: 'zerox', code: 'FAILED', reason: `0x quote HTTP ${response.status}: body is not JSON (${firstLine(error)})` };
  }
  if (!response.ok) {
    return { ok: false, bridge: 'zerox', code: 'FAILED', reason: `0x quote HTTP ${response.status}: ${errorFromBody(body)}` };
  }
  const record = asRecord(body);
  if (record === undefined) return { ok: false, bridge: 'zerox', code: 'FAILED', reason: '0x quote body is not an object' };
  if (record.liquidityAvailable !== true) {
    return { ok: false, bridge: 'zerox', code: 'FAILED', reason: `0x quote has liquidityAvailable ${JSON.stringify(record.liquidityAvailable ?? null)}; no route priced` };
  }
  const quotes = record.quotes;
  if (!Array.isArray(quotes) || quotes.length === 0) {
    return { ok: false, bridge: 'zerox', code: 'FAILED', reason: '0x quote returned no quotes; a missing quote is FAILED, not zero' };
  }
  const quote = asRecord(quotes[0]);
  if (quote === undefined) return { ok: false, bridge: 'zerox', code: 'FAILED', reason: '0x quote entry is not an object' };
  const sellAmount = textField(quote, 'sellAmount');
  const buyAmount = textField(quote, 'buyAmount');
  if (sellAmount === null || !/^\d+$/.test(sellAmount) || buyAmount === null || !/^\d+$/.test(buyAmount)) {
    return { ok: false, bridge: 'zerox', code: 'FAILED', reason: '0x quote has no integer sellAmount or buyAmount' };
  }
  const fees = asRecord(quote.fees);
  const integratorFees = fees?.integratorFees;
  const integratorFee = Array.isArray(integratorFees) ? feeRow(integratorFees[0]) : fees === undefined ? null : feeRow(fees.integratorFee);
  const gasCosts = asRecord(quote.gasCosts);
  const steps = Array.isArray(quote.steps) ? quote.steps : [];
  let bridgeProvider: string | null = null;
  for (const step of steps) {
    const row = asRecord(step);
    if (textField(row, 'type') === 'bridge') {
      bridgeProvider = textField(row, 'provider');
      break;
    }
  }
  return {
    ok: true,
    bridge: 'zerox',
    quoteId: textField(quote, 'quoteId') ?? textField(record, 'quoteId'),
    sellAmount,
    buyAmount,
    minBuyAmount: textField(quote, 'minBuyAmount'),
    zeroExFee: feeRow(fees?.zeroExFee),
    integratorFee,
    providerAppFee: feeRow(fees?.providerAppFee),
    bridgeNativeFee: feeRow(fees?.bridgeNativeFee),
    estimatedTimeSeconds: numberField(quote, 'estimatedTimeSeconds'),
    totalNetworkFeeRaw: textField(gasCosts, 'totalNetworkFee'),
    bridgeProvider,
    readAtUtc: new Date(now()).toISOString(),
  };
}

/**
 * Calls GET https://api.0x.org/cross-chain/status with originChain,
 * originTxHash and quoteId (strongly recommended per docs). Key required.
 */
export async function zeroExCrossChainStatus(input: {
  env: NodeJS.ProcessEnv;
  originChain: CrossChain;
  originTxHash: string;
  quoteId?: string;
  fetchImpl: BridgeFetch;
  now?: () => number;
}): Promise<ZeroExStatusResult> {
  const key = keyFromEnv(input.env, ZEROEX_ENV);
  if (key === undefined) {
    return {
      ok: false,
      bridge: 'zerox',
      code: 'NEEDS_KEY',
      reason: `0x Cross-Chain API status is NEEDS_KEY: set ${ZEROEX_ENV} in project secrets; no status was requested`,
    };
  }
  if (!/^(0x[0-9a-fA-F]{64}|[1-9A-HJ-NP-Za-km-z]{64,90})$/.test(input.originTxHash)) {
    return { ok: false, bridge: 'zerox', code: 'FAILED', reason: '0x status needs an EVM transaction hash or a Solana signature' };
  }
  const now = input.now ?? Date.now;
  const params = new URLSearchParams({
    originChain: String(CROSS_CHAIN_CHAIN_IDS[input.originChain]),
    originTxHash: input.originTxHash,
  });
  if (input.quoteId !== undefined && input.quoteId.trim() !== '') params.set('quoteId', input.quoteId);
  let response: Response;
  try {
    response = await input.fetchImpl(`${ZEROEX_STATUS_URL}?${params.toString()}`, {
      method: 'GET',
      headers: { accept: 'application/json', '0x-api-key': key },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    return { ok: false, bridge: 'zerox', code: 'FAILED', reason: `0x status request FAILED: ${firstLine(error)}` };
  }
  const text = await response.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch (error) {
    return { ok: false, bridge: 'zerox', code: 'FAILED', reason: `0x status HTTP ${response.status}: body is not JSON (${firstLine(error)})` };
  }
  if (!response.ok) {
    return { ok: false, bridge: 'zerox', code: 'FAILED', reason: `0x status HTTP ${response.status}: ${errorFromBody(body)}` };
  }
  const record = asRecord(body);
  const status = textField(record, 'status');
  if (record === undefined || status === null) {
    return { ok: false, bridge: 'zerox', code: 'FAILED', reason: '0x status body has no status field' };
  }
  const transactions = Array.isArray(record.transactions) ? record.transactions.length : 0;
  return {
    ok: true,
    bridge: 'zerox',
    status,
    zid: textField(record, 'zid'),
    bridgeProvider: textField(record, 'bridge'),
    transactions,
    readAtUtc: new Date(now()).toISOString(),
  };
}

export interface AcrossQuoteRequest {
  from: CrossChain;
  to: CrossChain;
  sellToken: string;
  buyToken: string;
  sellAmount: string;
  depositor: string;
  recipient?: string;
}

export interface AcrossGasEstimate {
  leg: string | null;
  amountRaw: string | null;
  amountUsd: string | null;
  gasUnits: string | null;
}

export interface AcrossQuoteOk {
  ok: true;
  bridge: 'across';
  orderId: string | null;
  destinationAmount: string;
  destinationMinAmount: string | null;
  totalFeeAmount: string | null;
  totalFeeUsd: string | null;
  transferFeeAmount: string | null;
  expectedFillTimeMs: number | null;
  gasEstimates: AcrossGasEstimate[];
  expiresAt: string | null;
  readAtUtc: string;
}

export type AcrossResult = AcrossQuoteOk | { ok: false; bridge: 'across'; code: 'NEEDS_KEY' | 'FAILED'; reason: string };

/** True when the Across API key env name holds a non-empty value; never returns the value. */
export function acrossKeyPresent(env: NodeJS.ProcessEnv): boolean {
  return keyFromEnv(env, ACROSS_ENV) !== undefined;
}

function acrossGas(estimates: unknown): AcrossGasEstimate[] {
  if (!Array.isArray(estimates)) return [];
  const rows: AcrossGasEstimate[] = [];
  for (const item of estimates) {
    const record = asRecord(item);
    if (record === undefined) continue;
    rows.push({
      leg: textField(record, 'leg'),
      amountRaw: textField(record, 'amount'),
      amountUsd: textField(record, 'amountUsd'),
      gasUnits: textField(record, 'gasUnits'),
    });
  }
  return rows;
}

/**
 * Calls POST https://api.across.to/v1/quotes with Authorization Bearer
 * ACROSS_API_KEY and the documented body. Solana is refused per the Across
 * supported-chains table (Across V4 is not available on Solana). Missing key
 * returns NEEDS_KEY with no network call. No key value is ever returned.
 */
export async function acrossQuote(input: {
  env: NodeJS.ProcessEnv;
  request: AcrossQuoteRequest;
  fetchImpl: BridgeFetch;
  now?: () => number;
}): Promise<AcrossResult> {
  const key = keyFromEnv(input.env, ACROSS_ENV);
  if (key === undefined) {
    return {
      ok: false,
      bridge: 'across',
      code: 'NEEDS_KEY',
      reason: `Across quote is NEEDS_KEY: set ${ACROSS_ENV} in project secrets; no quote was requested`,
    };
  }
  if (input.request.from === 'solana' || input.request.to === 'solana') {
    return {
      ok: false,
      bridge: 'across',
      code: 'FAILED',
      reason: 'Across docs mark Solana unsupported (Across V4 not available on Solana); no quote was requested',
    };
  }
  if (input.request.from === input.request.to) {
    return { ok: false, bridge: 'across', code: 'FAILED', reason: 'Across quote needs two different chains' };
  }
  const now = input.now ?? Date.now;
  const chainIdFor = (chain: CrossChain): number => CROSS_CHAIN_CHAIN_IDS[chain];
  const body = {
    origin: {
      token: { chainId: chainIdFor(input.request.from), address: input.request.sellToken },
      amount: input.request.sellAmount,
      depositor: input.request.depositor,
    },
    destination: {
      token: { chainId: chainIdFor(input.request.to), address: input.request.buyToken },
      recipient: input.request.recipient ?? input.request.depositor,
    },
    amountType: 'exact_input',
  };
  let response: Response;
  try {
    response = await input.fetchImpl(ACROSS_QUOTES_URL, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    return { ok: false, bridge: 'across', code: 'FAILED', reason: `Across quote request FAILED: ${firstLine(error)}` };
  }
  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { ok: false, bridge: 'across', code: 'FAILED', reason: `Across quote HTTP ${response.status}: body is not JSON (${firstLine(error)})` };
  }
  if (!response.ok) {
    return { ok: false, bridge: 'across', code: 'FAILED', reason: `Across quote HTTP ${response.status}: ${errorFromBody(parsed)}` };
  }
  const record = asRecord(parsed);
  if (record === undefined) return { ok: false, bridge: 'across', code: 'FAILED', reason: 'Across quote body is not an object' };
  const destination = asRecord(record.destination);
  const destinationAmount = textField(destination, 'amount');
  if (destinationAmount === null || !/^\d+$/.test(destinationAmount)) {
    return { ok: false, bridge: 'across', code: 'FAILED', reason: 'Across quote has no integer destination.amount' };
  }
  const fee = asRecord(record.fee);
  const totalFee = asRecord(fee?.totalFee);
  const transferFee = asRecord(fee?.transferFee);
  return {
    ok: true,
    bridge: 'across',
    orderId: textField(record, 'orderId'),
    destinationAmount,
    destinationMinAmount: textField(destination, 'minAmount'),
    totalFeeAmount: textField(totalFee, 'amount'),
    totalFeeUsd: textField(totalFee, 'amountUsd'),
    transferFeeAmount: textField(transferFee, 'amount'),
    expectedFillTimeMs: numberField(record, 'expectedFillTimeMs'),
    gasEstimates: acrossGas(record.gasEstimates),
    expiresAt: textField(record, 'expiresAt'),
    readAtUtc: new Date(now()).toISOString(),
  };
}

export type ChainflipAsset = 'ETH' | 'USDC' | 'SOL';

export interface ChainflipFeeRow {
  type: string | null;
  chain: string | null;
  asset: string | null;
  amount: string | null;
}

export interface ChainflipQuoteOk {
  ok: true;
  bridge: 'chainflip';
  type: string | null;
  egressAmount: string;
  feeRaw: string;
  includedFees: ChainflipFeeRow[];
  recommendedSlippageTolerancePercent: number | null;
  livePriceRiskBps: number | null;
  estimatedDurationSeconds: number | null;
  lowLiquidityWarning: boolean;
  readAtUtc: string;
}

export type ChainflipResult = ChainflipQuoteOk | { ok: false; bridge: 'chainflip'; code: 'FAILED'; reason: string };

/** Chainflip asset support from its official chains and assets page. */
function chainflipSupports(from: CrossChain, to: CrossChain, asset: ChainflipAsset): { ok: true } | { ok: false; reason: string } {
  if (!CHAINFLIP_SUPPORTED_CHAINS.includes(from) || !CHAINFLIP_SUPPORTED_CHAINS.includes(to)) {
    return { ok: false, reason: `Chainflip docs do not list chain ${from === 'base' ? from : to} (supported: Ethereum, Arbitrum, Solana, Bitcoin, Polkadot/Assethub, Tron, Bsc); no quote requested` };
  }
  if (asset === 'ETH' && !(['ethereum', 'arbitrum'] as CrossChain[]).includes(from)) {
    return { ok: false, reason: `Chainflip asset ETH is listed on Ethereum and Arbitrum only, not ${from}` };
  }
  if (asset === 'ETH' && !(['ethereum', 'arbitrum'] as CrossChain[]).includes(to)) {
    return { ok: false, reason: `Chainflip asset ETH is listed on Ethereum and Arbitrum only, not ${to}` };
  }
  if (asset === 'SOL' && (from !== 'solana' || to !== 'solana')) {
    return { ok: false, reason: 'Chainflip asset SOL is listed on Solana only; SOL to another chain is a swap, not a same-asset transfer' };
  }
  if (from === to) return { ok: false, reason: 'Chainflip quote needs two different chains' };
  return { ok: true };
}

/**
 * Calls the official Chainflip SDK default backend GET /v2/quote (keyless).
 * The fee is the live quote's input minus egress, never an invented number.
 * Unsupported chains/assets and an empty quote array return FAILED.
 */
export async function chainflipQuote(input: {
  from: CrossChain;
  to: CrossChain;
  asset: ChainflipAsset;
  amountRaw: string;
  fetchImpl: BridgeFetch;
  now?: () => number;
}): Promise<ChainflipResult> {
  if (!/^\d+$/.test(input.amountRaw) || BigInt(input.amountRaw) <= 0n) {
    return { ok: false, bridge: 'chainflip', code: 'FAILED', reason: `Chainflip quote amount ${JSON.stringify(input.amountRaw)} is not a positive integer` };
  }
  const supported = chainflipSupports(input.from, input.to, input.asset);
  if (!supported.ok) return { ok: false, bridge: 'chainflip', code: 'FAILED', reason: supported.reason };
  const now = input.now ?? Date.now;
  const params = new URLSearchParams({
    srcChain: CROSS_CHAIN_CHAINFLIP_NAMES[input.from],
    srcAsset: input.asset,
    destChain: CROSS_CHAIN_CHAINFLIP_NAMES[input.to],
    destAsset: input.asset,
    amount: input.amountRaw,
  });
  let response: Response;
  try {
    response = await input.fetchImpl(`${CHAINFLIP_QUOTE_URL}?${params.toString()}`, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    return { ok: false, bridge: 'chainflip', code: 'FAILED', reason: `Chainflip quote request FAILED: ${firstLine(error)}` };
  }
  const text = await response.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch (error) {
    return { ok: false, bridge: 'chainflip', code: 'FAILED', reason: `Chainflip quote HTTP ${response.status}: body is not JSON (${firstLine(error)})` };
  }
  if (!response.ok) {
    return { ok: false, bridge: 'chainflip', code: 'FAILED', reason: `Chainflip quote HTTP ${response.status}: ${errorFromBody(body)}` };
  }
  let quoteRecord: Record<string, unknown> | undefined;
  if (Array.isArray(body)) {
    if (body.length === 0) {
      return { ok: false, bridge: 'chainflip', code: 'FAILED', reason: 'Chainflip answered with an empty quote array (no quote available for this amount)' };
    }
    const records = body.map(asRecord).filter((row): row is Record<string, unknown> => row !== undefined);
    quoteRecord = records.find((row) => (textField(row, 'type') ?? '').toUpperCase() === 'REGULAR') ?? records[0];
  } else {
    const record = asRecord(body);
    const quotes = record?.quotes;
    if (Array.isArray(quotes)) {
      const records = quotes.map(asRecord).filter((row): row is Record<string, unknown> => row !== undefined);
      quoteRecord = records.find((row) => (textField(row, 'type') ?? '').toUpperCase() === 'REGULAR') ?? records[0];
    } else {
      quoteRecord = record;
    }
  }
  if (quoteRecord === undefined) {
    return { ok: false, bridge: 'chainflip', code: 'FAILED', reason: 'Chainflip quote body has no quote object' };
  }
  const egressAmount = textField(quoteRecord, 'egressAmount');
  if (egressAmount === null || !/^\d+$/.test(egressAmount)) {
    return { ok: false, bridge: 'chainflip', code: 'FAILED', reason: 'Chainflip quote has no integer egressAmount' };
  }
  const ingress = BigInt(input.amountRaw);
  const egress = BigInt(egressAmount);
  if (egress <= 0n || egress > ingress) {
    return { ok: false, bridge: 'chainflip', code: 'FAILED', reason: `Chainflip egress ${egressAmount} is not between 1 and the ${input.amountRaw} input` };
  }
  const feeRaw = (ingress - egress).toString();
  const includedFeesRaw = Array.isArray(quoteRecord.includedFees) ? quoteRecord.includedFees : [];
  const includedFees: ChainflipFeeRow[] = [];
  for (const row of includedFeesRaw) {
    const item = asRecord(row);
    if (item === undefined) continue;
    includedFees.push({
      type: textField(item, 'type'),
      chain: textField(item, 'chain'),
      asset: textField(item, 'asset'),
      amount: textField(item, 'amount'),
    });
  }
  const riskPercent = numberField(quoteRecord, 'recommendedLivePriceSlippageTolerancePercent');
  return {
    ok: true,
    bridge: 'chainflip',
    type: textField(quoteRecord, 'type'),
    egressAmount,
    feeRaw,
    includedFees,
    recommendedSlippageTolerancePercent: numberField(quoteRecord, 'recommendedSlippageTolerancePercent'),
    livePriceRiskBps: riskPercent === null ? null : riskPercent * 100,
    estimatedDurationSeconds: numberField(quoteRecord, 'estimatedDurationSeconds'),
    lowLiquidityWarning: quoteRecord.lowLiquidityWarning === true,
    readAtUtc: new Date(now()).toISOString(),
  };
}
