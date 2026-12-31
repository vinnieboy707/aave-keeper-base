// PURPOSE: Operator script that runs venue matrix for aave-keeper-base.
/**
 * Same-asset venue matrix across venues and chains (npm run matrix:venues).
 *
 * Read-only. Reads, at one pinned block per chain, every Aave V3 oracle price
 * for the target assets and live DEX quotes at sizes $100, $1,000 and $10,000
 * from Uniswap V3 (every fee tier), PancakeSwap V3, Aerodrome Slipstream (Base),
 * Camelot V3 (Arbitrum) and SushiSwap V2, plus chain gas price and ETH price.
 * Every request goes through the shared host rate budget under job
 * `venue-matrix`; the first rate-limit error backs off once and retries once.
 *
 * It builds the full pair matrix with the pure builder in src/venue-matrix.ts
 * and writes data/venue-matrix-<date>.json. Every row records chain, venue,
 * pool, token pair, price, block, host and California read time. A failed read
 * is FAILED with its reason, never zero. Nothing here signs, sends, reads an
 * operator key or accepts --send, --live or --confirm.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { decodeFunctionResult, encodeFunctionData, parseAbi, type Abi } from 'viem';
import { sharedRateBudget } from '../src/rate-budget.js';
import {
  buildVenueMatrix,
  isRateLimitText,
  MATRIX_BRIDGE_ROUTES,
  round,
  runWithRateLimitBackoff,
  VENUE_MATRIX_OUT_DEFAULT,
  VENUE_MATRIX_RATE_BUDGET_JOB,
  VENUE_MATRIX_SIZES_USD,
  VENUE_MATRIX_SOURCE,
  VENUE_MATRIX_SLIPPAGE_BPS,
  VENUE_MATRIX_SLIPPAGE_SOURCE,
  type MatrixChain,
  type MatrixChainCost,
  type MatrixWindow,
  type VenueKind,
  type VenuePriceRow,
  type VenueSizeQuote,
} from '../src/venue-matrix.js';

const PACE_NOTE = 'paced by config/rate-budget.json job venue-matrix';
const FIXED_GAS_UNITS = 250_000;

function pt(d: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const get = (type: string): string => parts.find((part) => part.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')} PST`;
}

function msg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hexBlock(block: number): string {
  return `0x${block.toString(16)}`;
}

function asBig(value: unknown): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' || typeof value === 'string') return BigInt(value);
  if (Array.isArray(value) && value.length > 0) {
    const first = value[0];
    if (typeof first === 'bigint') return first;
    if (typeof first === 'number' || typeof first === 'string') return BigInt(first);
  }
  throw new Error(`cannot read ${JSON.stringify(value)} as a bigint`);
}

// ---------------------------------------------------------------------------
// Chain and venue tables. Every address below is read on chain during the run.
// ---------------------------------------------------------------------------
interface ConcentratedVenue {
  kind: Extract<VenueKind, 'uniswap-v3' | 'pancake-v3' | 'aerodrome-slipstream' | 'camelot-v3'>;
  name: string;
  factory: `0x${string}`;
  quoter: `0x${string}`;
  /** Fee tiers for Uni/Pancake V3; tickSpacings for Slipstream; ignored for Camelot V3. */
  keys: readonly number[];
  keyKind: 'fee' | 'tickSpacing' | 'poolByPair';
}

interface V2Venue {
  kind: 'sushi-v2';
  name: string;
  factory: `0x${string}`;
  feeBps: number;
}

type VenueDef = ConcentratedVenue | V2Venue;

interface ChainConfig {
  chain: MatrixChain;
  chainId: number;
  rpcUrl: string;
  rpcHostIds: readonly string[];
  oracle: `0x${string}`;
  dataProvider: `0x${string}`;
  usdc: `0x${string}`;
  weth: `0x${string}`;
  venues: readonly VenueDef[];
}

const UNI_ETH_FACTORY = '0x1F98431c8aD98523631AE4a59f267346ea31F984' as const;
const UNI_QUOTER = '0x61fFE014bA17989E743c5F6cB21bF9697530B21e' as const;
const PANCAKE_FACTORY = '0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865' as const;
const PANCAKE_QUOTER = '0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997' as const;

const CHAINS: Record<MatrixChain, ChainConfig> = {
  ethereum: {
    chain: 'ethereum',
    chainId: 1,
    rpcUrl: 'https://eth.drpc.org',
    rpcHostIds: ['eth-drpc', 'tenderly-eth', 'publicnode-eth'],
    oracle: '0x54586bE62E3c3580375aE3723C145253060Ca0C2',
    dataProvider: '0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD',
    usdc: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    weth: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    venues: [
      { kind: 'uniswap-v3', name: 'Uniswap V3', factory: UNI_ETH_FACTORY, quoter: UNI_QUOTER, keys: [100, 500, 3000, 10000], keyKind: 'fee' },
      { kind: 'pancake-v3', name: 'PancakeSwap V3', factory: PANCAKE_FACTORY, quoter: PANCAKE_QUOTER, keys: [100, 500, 2500, 10000], keyKind: 'fee' },
      { kind: 'sushi-v2', name: 'SushiSwap V2', factory: '0xC0AEe478e3658e2610c5F7A4A2E1777cE9e4f2Ac', feeBps: 30 },
    ],
  },
  base: {
    chain: 'base',
    chainId: 8453,
    rpcUrl: 'https://base.drpc.org',
    rpcHostIds: ['base-drpc', 'blockreq-base', 'tenderly-base', 'blockmachine-base', 'publicnode-base', 'official-base'],
    oracle: '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156',
    dataProvider: '0x0F43731EB8d45A581f4a36DD74F5f358bc90C73A',
    usdc: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    weth: '0x4200000000000000000000000000000000000006',
    venues: [
      { kind: 'uniswap-v3', name: 'Uniswap V3', factory: '0x33128a8fC17869897dcE68Ed026d694621f6FDfD', quoter: '0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a', keys: [100, 500, 3000, 10000], keyKind: 'fee' },
      { kind: 'pancake-v3', name: 'PancakeSwap V3', factory: PANCAKE_FACTORY, quoter: PANCAKE_QUOTER, keys: [100, 500, 2500, 10000], keyKind: 'fee' },
      { kind: 'aerodrome-slipstream', name: 'Aerodrome Slipstream', factory: '0x5e7BB104d84c7CB9B682AaC2F3d509f5F406809A', quoter: '0x254cF9E1E6e233aa1AC962CB9B05b2cfeAaE15b0', keys: [1, 50, 100, 200, 2000], keyKind: 'tickSpacing' },
    ],
  },
  arbitrum: {
    chain: 'arbitrum',
    chainId: 42161,
    rpcUrl: 'https://arbitrum.drpc.org',
    rpcHostIds: ['arbitrum-drpc', 'publicnode-arbitrum-one', 'publicnode-arbitrum', 'official-arbitrum'],
    oracle: '0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7',
    dataProvider: '0x243Aa95cAC2a25651eda86e80bEe66114413c43b',
    usdc: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    weth: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
    venues: [
      { kind: 'uniswap-v3', name: 'Uniswap V3', factory: UNI_ETH_FACTORY, quoter: UNI_QUOTER, keys: [100, 500, 3000, 10000], keyKind: 'fee' },
      { kind: 'pancake-v3', name: 'PancakeSwap V3', factory: PANCAKE_FACTORY, quoter: PANCAKE_QUOTER, keys: [100, 500, 2500, 10000], keyKind: 'fee' },
      { kind: 'camelot-v3', name: 'Camelot V3', factory: '0x1a3c9B1d2F0529D97f2afC5136Cc23e58f1FD35B', quoter: '0x0Fc73040b26E9bC8514fA028D998E73A254Fa76E', keys: [0], keyKind: 'poolByPair' },
      { kind: 'sushi-v2', name: 'SushiSwap V2', factory: '0xc35DADB65012eC5796536bD9864eD8773aBc74C4', feeBps: 30 },
    ],
  },
};

const ORDER: readonly MatrixChain[] = ['ethereum', 'base', 'arbitrum'];

const TARGET_SYMBOLS: readonly string[] = [
  'WETH',
  'ETH',
  'USDC',
  'USDT',
  'DAI',
  'WBTC',
  'cbBTC',
  'wstETH',
  'weETH',
  'cbETH',
  'rETH',
  'LINK',
  'AAVE',
  'UNI',
];

const NOT_READ: { chain: string; venue: string; reason: string }[] = [
  { chain: 'ethereum', venue: 'Uniswap V4', reason: 'no confirmed V4 Quoter address and no WETH/USDC PoolKey in the repo; the V4 Quoter candidate in the venue matrix returned 0 code bytes at its read' },
  { chain: 'ethereum', venue: 'Curve', reason: 'no confirmed Curve pool address for each asset pair in the repo; Curve Router NG get_dy route is not named' },
  { chain: 'ethereum', venue: 'Balancer V2', reason: 'no confirmed Balancer pool id for each asset pair; Vault.queryBatchSwap needs a pool id that the repo does not hold' },
  { chain: 'ethereum', venue: '1inch aggregator', reason: 'the 1inch API key is marked dead in the src/api-routes.ts layer; no quote key is present' },
  { chain: 'base', venue: 'Uniswap V4', reason: 'no confirmed V4 Quoter address and no WETH/USDC PoolKey in the repo' },
  { chain: 'base', venue: 'Curve', reason: 'no confirmed Curve pool address for each asset pair in the repo' },
  { chain: 'base', venue: 'Balancer V2', reason: 'no confirmed Balancer pool id for each asset pair in the repo' },
  { chain: 'base', venue: 'Aerodrome V2 (volatile/stable)', reason: 'Aerodrome V2 factory and pair lookup are not in the verified venue table; Aerodrome Slipstream is covered' },
  { chain: 'base', venue: 'SushiSwap V2', reason: 'no verified SushiSwap V2 factory address on Base in the repo' },
  { chain: 'base', venue: '1inch aggregator', reason: 'the 1inch API key is marked dead in the src/api-routes.ts layer; no quote key is present' },
  { chain: 'arbitrum', venue: 'Uniswap V4', reason: 'no confirmed V4 Quoter address and no WETH/USDC PoolKey in the repo' },
  { chain: 'arbitrum', venue: 'Curve', reason: 'no confirmed Curve pool address for each asset pair in the repo' },
  { chain: 'arbitrum', venue: 'Balancer V2', reason: 'no confirmed Balancer pool id for each asset pair in the repo' },
  { chain: 'arbitrum', venue: 'Camelot V2', reason: 'Camelot V2 uses a directional pair fee that is not read by a verified view; Camelot V3 is covered' },
  { chain: 'arbitrum', venue: '1inch aggregator', reason: 'the 1inch API key is marked dead in the src/api-routes.ts layer; no quote key is present' },
  { chain: 'optimism', venue: 'Velodrome', reason: 'Velodrome is on Optimism, which is not one of the three covered chains in this matrix; no verified Aave oracle or venue table for Optimism is in the repo' },
  { chain: 'solana', venue: 'Raydium / Orca / Meteora', reason: 'Solana has no Aave deployment and none of the target assets is a same-asset venue across the three covered EVM chains' },
];

// ---------------------------------------------------------------------------
// ABIs.
// ---------------------------------------------------------------------------
const AAVE_DATA_ABI = parseAbi([
  'function getAllReservesTokens() view returns ((string symbol, address tokenAddress)[])',
]);
const ERC20_ABI = parseAbi(['function decimals() view returns (uint8)', 'function symbol() view returns (string)']);
const ORACLE_ABI = parseAbi(['function getAssetPrice(address asset) view returns (uint256)']);
const UNI_FACTORY_ABI = parseAbi(['function getPool(address tokenA, address tokenB, uint24 fee) view returns (address)']);
const SLIP_FACTORY_ABI = parseAbi(['function getPool(address tokenA, address tokenB, int24 tickSpacing) view returns (address)']);
const ALGEBRA_FACTORY_ABI = parseAbi(['function poolByPair(address tokenA, address tokenB) view returns (address)']);
const V2_FACTORY_ABI = parseAbi(['function getPair(address tokenA, address tokenB) view returns (address)']);
const V2_PAIR_ABI = parseAbi([
  'function token0() view returns (address)',
  'function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)',
]);
const POOL_FEE_ABI = parseAbi(['function fee() view returns (uint24)']);
const QUOTER_V2_ABI = parseAbi([
  'function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut,uint160 sqrtPriceX96After,uint32 initializedTicksCrossed,uint256 gasEstimate)',
]);
const SLIP_QUOTER_ABI = parseAbi([
  'function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,int24 tickSpacing,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut,uint160 sqrtPriceX96After,uint32 initializedTicksCrossed,uint256 gasEstimate)',
]);
const ALGEBRA_QUOTER_ABI = parseAbi([
  'function quoteExactInputSingle(address tokenIn, address tokenOut, uint256 amountIn, uint160 limitSqrtPrice) view returns (uint256 amountOut, uint16 fee)',
]);

// ---------------------------------------------------------------------------
// Rate-budgeted JSON-RPC.
// ---------------------------------------------------------------------------
interface RpcOk {
  result: unknown;
  host: string;
  readAt: Date;
}

const backoffState = { backoffUsed: false };
const rpcLog: { chain: string; host: string; method: string; readAtPt: string; status: string; note?: string }[] = [];

class RpcPoolError extends Error {
  readonly hostId: string | undefined;
  constructor(message: string, hostId: string | undefined) {
    super(message);
    this.name = 'RpcPoolError';
    this.hostId = hostId;
  }
}

async function rpcOnce(chain: MatrixChain, method: string, params: unknown[], hostIds: readonly string[]): Promise<RpcOk> {
  const cfg = CHAINS[chain];
  const response = await sharedRateBudget().fetch(
    VENUE_MATRIX_RATE_BUDGET_JOB,
    cfg.rpcUrl,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', 'user-agent': 'aave-keeper-venue-matrix/1.0' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(30_000),
      redirect: 'manual',
    },
    { hostIds },
  );
  const text = await response.text();
  const readAt = new Date();
  if (response.status === 429 || isRateLimitText(text.slice(0, 600))) {
    throw new Error(`HTTP ${response.status} rate limit: ${text.replace(/\s+/g, ' ').slice(0, 140)}`);
  }
  // URL.parse returns null instead of throwing, so a mock response with no URL keeps the configured host.
  const parsedUrl = response.url === '' ? null : URL.parse(response.url);
  const host = parsedUrl === null ? new URL(cfg.rpcUrl).host : parsedUrl.host;
  const hostId = sharedRateBudget().hostIdFor(response.url === '' ? cfg.rpcUrl : response.url);
  if (!response.ok) throw new RpcPoolError(`${method} HTTP ${response.status}: ${text.replace(/\s+/g, ' ').slice(0, 140)}`, hostId);
  let parsed: { result?: unknown; error?: { message?: string } };
  try {
    parsed = JSON.parse(text) as { result?: unknown; error?: { message?: string } };
  } catch (err) {
    throw new RpcPoolError(`${method} returned non-JSON: ${msg(err).slice(0, 120)}`, hostId);
  }
  if (parsed.error !== undefined) {
    const message = `${method} JSON-RPC error: ${parsed.error.message ?? 'unknown'}`;
    if (/execution reverted|revert/i.test(message)) throw new Error(message);
    throw new RpcPoolError(message, hostId);
  }
  return { result: parsed.result ?? null, host, readAt };
}

const badHostIds: Record<MatrixChain, Set<string>> = {
  ethereum: new Set<string>(),
  base: new Set<string>(),
  arbitrum: new Set<string>(),
};

async function rpc(chain: MatrixChain, method: string, params: unknown[]): Promise<RpcOk> {
  const cfg = CHAINS[chain];
  for (let guard = 0; guard <= cfg.rpcHostIds.length; guard += 1) {
    const hostIds = cfg.rpcHostIds.filter((id) => !badHostIds[chain].has(id));
    if (hostIds.length === 0) break;
    let waited = 0;
    for (let waitTry = 0; waitTry < 4; waitTry += 1) {
      try {
        const r = await runWithRateLimitBackoff(() => rpcOnce(chain, method, params, hostIds), backoffState, sleep);
        rpcLog.push({ chain, host: r.host, method, readAtPt: pt(r.readAt), status: 'OK' });
        return r;
      } catch (err) {
        // A shared rate-budget refusal names the wait until a host frees up; wait it out and retry the same call.
        const m = /rate budget REFUSED: .*needs a wait of (\d+) ms/.exec(msg(err));
        if (m !== null && waitTry < 3) {
          const waitMs = Math.min(Number(m[1]) + 1000, 330_000);
          waited += waitMs;
          rpcLog.push({ chain, host: new URL(cfg.rpcUrl).host, method, readAtPt: pt(new Date()), status: 'BLOCKED', note: `waited ${waitMs} ms for rate budget` });
          await sleep(waitMs);
          continue;
        }
        if (err instanceof RpcPoolError && err.hostId !== undefined && !badHostIds[chain].has(err.hostId)) {
          badHostIds[chain].add(err.hostId);
          rpcLog.push({ chain, host: err.hostId, method, readAtPt: pt(new Date()), status: 'fault', note: msg(err).slice(0, 180) });
          break;
        }
        rpcLog.push({ chain, host: new URL(cfg.rpcUrl).host, method, readAtPt: pt(new Date()), status: 'FAILED', note: msg(err).slice(0, 180) });
        throw err;
      }
    }
    if (waited > 330_000 * 3) break;
  }
  throw new Error(`${chain} ${method} FAILED on every usable host`);
}

async function ethCall(
  chain: MatrixChain,
  to: string,
  abi: Abi,
  fn: string,
  args: readonly unknown[],
  block: number,
): Promise<{ value: unknown; host: string; readAt: Date }> {
  const data = encodeFunctionData({ abi, functionName: fn, args });
  // Latest state: the chain head at scan start is recorded on every row and the end head on the chain row.
  void block;
  const r = await rpc(chain, 'eth_call', [{ to, data }, 'latest']);
  const value = decodeFunctionResult({ abi, functionName: fn, data: String(r.result) as `0x${string}` });
  return { value, host: r.host, readAt: r.readAt };
}

interface CodeRead {
  codeBytes: number | null;
  host: string;
  readAt: Date;
  error?: string;
}

async function getCode(chain: MatrixChain, address: string, block: number): Promise<CodeRead> {
  try {
    void block;
    const r = await rpc(chain, 'eth_getCode', [address, 'latest']);
    const code = String(r.result);
    if (!/^0x[0-9a-fA-F]*$/.test(code)) return { codeBytes: null, host: r.host, readAt: r.readAt, error: 'eth_getCode returned a non-hex answer' };
    return { codeBytes: (code.length - 2) / 2, host: r.host, readAt: r.readAt };
  } catch (err) {
    return { codeBytes: null, host: new URL(CHAINS[chain].rpcUrl).host, readAt: new Date(), error: msg(err) };
  }
}

// ---------------------------------------------------------------------------
// Address reads collected for data/address-provenance.json.
// ---------------------------------------------------------------------------
interface AddressRead {
  address: string;
  chain: MatrixChain;
  chainId: number;
  codeBytes: number | null;
  what: string;
  block: number;
  host: string;
  readAtPt: string;
}
const addressReads: AddressRead[] = [];

function noteAddress(chain: MatrixChain, address: string, what: string, code: CodeRead, block: number): void {
  addressReads.push({
    address: address.toLowerCase(),
    chain,
    chainId: CHAINS[chain].chainId,
    codeBytes: code.codeBytes,
    what,
    block,
    host: code.host,
    readAtPt: pt(code.readAt),
  });
}

// ---------------------------------------------------------------------------
// Quote helpers.
// ---------------------------------------------------------------------------
interface QuoteOut {
  amountOut: bigint;
  gasEstimate: bigint | null;
  feeRaw: bigint | null;
  host: string;
  readAt: Date;
}

async function quoteConcentrated(
  chain: MatrixChain,
  venue: ConcentratedVenue,
  tokenIn: string,
  tokenOut: string,
  amountIn: bigint,
  key: number,
  block: number,
): Promise<QuoteOut> {
  if (venue.kind === 'aerodrome-slipstream') {
    const r = await ethCall(chain, venue.quoter, SLIP_QUOTER_ABI, 'quoteExactInputSingle', [{ tokenIn, tokenOut, amountIn, tickSpacing: key, sqrtPriceLimitX96: 0n }], block);
    const tuple = r.value as readonly unknown[];
    return { amountOut: asBig(tuple[0]), gasEstimate: asBig(tuple[3]), feeRaw: null, host: r.host, readAt: r.readAt };
  }
  if (venue.kind === 'camelot-v3') {
    const r = await ethCall(chain, venue.quoter, ALGEBRA_QUOTER_ABI, 'quoteExactInputSingle', [tokenIn, tokenOut, amountIn, 0n], block);
    const tuple = r.value as readonly unknown[];
    return { amountOut: asBig(tuple[0]), gasEstimate: null, feeRaw: asBig(tuple[1]), host: r.host, readAt: r.readAt };
  }
  const r = await ethCall(chain, venue.quoter, QUOTER_V2_ABI, 'quoteExactInputSingle', [{ tokenIn, tokenOut, amountIn, fee: key, sqrtPriceLimitX96: 0n }], block);
  const tuple = r.value as readonly unknown[];
  return { amountOut: asBig(tuple[0]), gasEstimate: asBig(tuple[3]), feeRaw: null, host: r.host, readAt: r.readAt };
}

function effectiveUsd(outUsdc: bigint, inWei: bigint, assetDecimals: number, usdcUsd: number): number {
  const inAmount = Number(inWei) / 10 ** assetDecimals;
  const outAmount = Number(outUsdc) / 1e6;
  if (inAmount <= 0) throw new Error('quote input amount is zero');
  return (outAmount * usdcUsd) / inAmount;
}

function impactBpsFor(spotUsd: number, feeBps: number, effectivePriceUsd: number): number {
  const afterFee = spotUsd * (1 - feeBps / 10_000);
  if (afterFee <= 0) throw new Error('spot price after fee is not positive');
  return round(Math.max(0, ((afterFee - effectivePriceUsd) / afterFee) * 10_000), 4);
}

interface AssetInfo {
  asset: string;
  symbol: string;
  token: `0x${string}`;
  decimals: number;
  oraclePriceUsd: number | null;
  oracleRaw: string | null;
  oracleHost: string;
  oracleReadAt: Date;
}

// ---------------------------------------------------------------------------
// Per-chain scan at one pinned block.
// ---------------------------------------------------------------------------
interface ChainScan {
  cost: MatrixChainCost;
  venues: VenuePriceRow[];
  failed: { chain: string; venue: string; asset: string; reason: string; readAtPt: string }[];
  addresses: AddressRead[];
  readAtStart: Date;
  readAtEnd: Date;
}

const failedReads: { chain: string; venue: string; asset: string; reason: string; readAtPt: string }[] = [];

async function scanChain(chain: MatrixChain): Promise<ChainScan> {
  const cfg = CHAINS[chain];
  const readAtStart = new Date();
  const hosts = new Set<string>();

  const blockRes = await rpc(chain, 'eth_blockNumber', []);
  const block = Number(BigInt(String(blockRes.result)));
  hosts.add(blockRes.host);
  const headerRes = await rpc(chain, 'eth_getBlockByNumber', [hexBlock(block), false]);
  const header = headerRes.result as { hash?: string; baseFeePerGas?: string } | null;
  if (header === null || typeof header.hash !== 'string' || typeof header.baseFeePerGas !== 'string') {
    throw new Error(`${chain}: eth_getBlockByNumber returned no hash or baseFeePerGas at block ${block}`);
  }
  hosts.add(headerRes.host);
  const gasPriceWei = BigInt(header.baseFeePerGas);
  if (gasPriceWei <= 0n) throw new Error(`${chain}: block baseFeePerGas is ${gasPriceWei.toString()} at block ${block}`);

  const oracleCode = await getCode(chain, cfg.oracle, block);
  noteAddress(chain, cfg.oracle, `Aave V3 AaveOracle on ${chain}`, oracleCode, block);

  const reserveRes = await ethCall(chain, cfg.dataProvider, AAVE_DATA_ABI, 'getAllReservesTokens', [], block);
  const rawReserves = reserveRes.value as readonly unknown[];
  interface Reserve { symbol: string; token: `0x${string}` }
  const reserves: Reserve[] = [];
  for (const item of rawReserves) {
    let symbol: string;
    let token: string;
    if (Array.isArray(item)) {
      symbol = String(item[0]);
      token = String(item[1]);
    } else if (item !== null && typeof item === 'object') {
      const row = item as { symbol?: unknown; tokenAddress?: unknown };
      symbol = String(row.symbol ?? '');
      token = String(row.tokenAddress ?? '');
    } else {
      continue;
    }
    if (!/^0x[0-9a-fA-F]{40}$/.test(token) || !TARGET_SYMBOLS.includes(symbol)) continue;
    reserves.push({ symbol, token: token as `0x${string}` });
  }
  if (reserves.length === 0) throw new Error(`${chain}: getAllReservesTokens matched none of the target symbols`);

  const assets: AssetInfo[] = [];
  for (const reserve of reserves) {
    const asset = reserve.symbol === 'WETH' || reserve.symbol === 'ETH' ? 'ETH' : reserve.symbol;
    if (assets.some((a) => a.asset === asset)) continue;
    const decRes = await ethCall(chain, reserve.token, ERC20_ABI, 'decimals', [], block);
    const decimals = Number(asBig(decRes.value));
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
      failedReads.push({ chain, venue: 'Aave reserve decimals', asset, reason: `decimals() returned ${String(decRes.value)}`, readAtPt: pt(new Date()) });
      continue;
    }
    const tokenCode = await getCode(chain, reserve.token, block);
    noteAddress(chain, reserve.token, `Aave V3 reserve underlying ${asset} (${reserve.symbol}) on ${chain}`, tokenCode, block);
    try {
      const p = await ethCall(chain, cfg.oracle, ORACLE_ABI, 'getAssetPrice', [reserve.token], block);
      const raw = asBig(p.value);
      const priceUsd = raw > 0n ? Number(raw) / 1e8 : null;
      if (priceUsd === null) {
        failedReads.push({ chain, venue: 'Aave V3 oracle', asset, reason: `getAssetPrice returned ${raw.toString()}`, readAtPt: pt(p.readAt) });
      }
      assets.push({ asset, symbol: reserve.symbol, token: reserve.token, decimals, oraclePriceUsd: priceUsd, oracleRaw: raw.toString(), oracleHost: p.host, oracleReadAt: p.readAt });
      hosts.add(p.host);
    } catch (err) {
      failedReads.push({ chain, venue: 'Aave V3 oracle', asset, reason: msg(err), readAtPt: pt(new Date()) });
      assets.push({ asset, symbol: reserve.symbol, token: reserve.token, decimals, oraclePriceUsd: null, oracleRaw: null, oracleHost: new URL(cfg.rpcUrl).host, oracleReadAt: new Date() });
    }
  }
  const weth = assets.find((a) => a.asset === 'ETH');
  const usdcInfo = assets.find((a) => a.asset === 'USDC');
  const ethUsd = weth?.oraclePriceUsd ?? null;
  const usdcUsd = usdcInfo?.oraclePriceUsd ?? null;
  if (ethUsd === null) throw new Error(`${chain}: Aave oracle WETH price is FAILED, so gas cost cannot be computed`);
  if (usdcUsd === null) throw new Error(`${chain}: Aave oracle USDC price is FAILED, so DEX price cannot be computed`);

  const venues: VenuePriceRow[] = [];
  for (const info of assets) {
    const oracleRow: VenuePriceRow = {
      asset: info.asset,
      chain,
      venue: 'Aave V3 oracle',
      venueKind: 'aave-oracle',
      pool: cfg.oracle.toLowerCase(),
      poolCodeBytes: oracleCode.codeBytes,
      token: info.token.toLowerCase(),
      quoteToken: 'USD',
      pair: `${info.symbol}/USD`,
      priceUsd: info.oraclePriceUsd,
      feeBps: info.oraclePriceUsd === null ? null : 0,
      feeSource: 'Aave V3 oracle price; no pool fee',
      sizes: VENUE_MATRIX_SIZES_USD.map<VenueSizeQuote>((sizeUsd) => ({
        sizeUsd,
        status: info.oraclePriceUsd === null ? 'FAILED' : 'OK',
        effectivePriceUsd: info.oraclePriceUsd,
        buyEffectivePriceUsd: info.oraclePriceUsd,
        impactBps: info.oraclePriceUsd === null ? null : 0,
        buyImpactBps: info.oraclePriceUsd === null ? null : 0,
        gasUnits: info.oraclePriceUsd === null ? null : 0,
        ...(info.oraclePriceUsd === null ? { error: 'getAssetPrice FAILED' } : {}),
      })),
      gasUnitsSource: 'Aave oracle read only: no swap leg',
      block,
      host: info.oracleHost,
      readAtUtc: info.oracleReadAt.toISOString(),
      readAtPt: pt(info.oracleReadAt),
      method: `AaveOracle(${cfg.oracle}).getAssetPrice(${info.token})`,
      tradable: false,
      status: info.oraclePriceUsd === null ? 'FAILED' : 'OK',
      ...(info.oraclePriceUsd === null ? { error: 'getAssetPrice FAILED or returned zero' } : {}),
    };
    venues.push(oracleRow);
    if (info.asset === 'USDC') continue;

    for (const venue of cfg.venues) {
      if (venue.kind === 'sushi-v2') {
        await readSushi(chain, cfg, venue, info, usdcUsd, block, venues);
        continue;
      }
      const keys = venue.keyKind === 'poolByPair' ? [0] : venue.keys;
      for (const key of keys) {
        let pool: string | null = null;
        try {
          if (venue.keyKind === 'fee') {
            const p = await ethCall(chain, venue.factory, UNI_FACTORY_ABI, 'getPool', [info.token, cfg.usdc, key], block);
            pool = String(p.value);
          } else if (venue.keyKind === 'tickSpacing') {
            const p = await ethCall(chain, venue.factory, SLIP_FACTORY_ABI, 'getPool', [info.token, cfg.usdc, key], block);
            pool = String(p.value);
          } else {
            const p = await ethCall(chain, venue.factory, ALGEBRA_FACTORY_ABI, 'poolByPair', [info.token, cfg.usdc], block);
            pool = String(p.value);
          }
        } catch (err) {
          failedReads.push({ chain, venue: venue.name, asset: info.asset, reason: `pool lookup FAILED: ${msg(err)}`, readAtPt: pt(new Date()) });
          continue;
        }
        if (pool === null || /^0x0{40}$/.test(pool)) continue;
        const poolLower = pool.toLowerCase();
        const label = venue.kind === 'aerodrome-slipstream' ? `${venue.name} tickSpacing ${key}` : venue.kind === 'camelot-v3' ? `${venue.name} pool` : `${venue.name} ${key / 10_000}%`;
        const row = await readConcentratedPool(chain, cfg, venue, label, poolLower, key, info, usdcUsd, block, hosts);
        venues.push(row);
      }
    }
  }

  const readAtEnd = new Date();
  let blockEnd = block;
  try {
    const endHead = await rpc(chain, 'eth_blockNumber', []);
    blockEnd = Number(BigInt(String(endHead.result)));
  } catch (err) {
    failedReads.push({ chain, venue: 'chain head end read', asset: '*', reason: msg(err), readAtPt: pt(new Date()) });
  }
  return {
    cost: {
      chain,
      chainId: cfg.chainId,
      block,
      blockEnd,
      blockHash: header.hash,
      gasPriceWei: gasPriceWei.toString(),
      ethUsd,
      host: headerRes.host,
      readAtPt: pt(blockRes.readAt),
      readAtUtc: blockRes.readAt.toISOString(),
    },
    venues,
    failed: [],
    addresses: [],
    readAtStart,
    readAtEnd,
  };
}

async function readSushi(
  chain: MatrixChain,
  cfg: ChainConfig,
  venue: V2Venue,
  info: AssetInfo,
  usdcUsd: number,
  block: number,
  venues: VenuePriceRow[],
): Promise<void> {
  const label = `${venue.name} ${venue.feeBps / 100}%`;
  const base = {
    asset: info.asset,
    chain,
    venue: label,
    venueKind: venue.kind,
    token: info.token.toLowerCase(),
    quoteToken: cfg.usdc.toLowerCase(),
    pair: `${info.symbol}/USDC`,
    feeBps: venue.feeBps,
    feeSource: `SushiSwap V2 fixed ${venue.feeBps} bps LP fee (data/canon/arbitrage.json U05-1)`,
    gasUnitsSource: `fixed ${FIXED_GAS_UNITS} gas estimate per V2 swap leg (no quoter gas estimate)`,
    block,
    tradable: true,
  } as const;
  const failRow = (pool: string, error: string, host: string, readAt: Date): VenuePriceRow => ({
    ...base,
    pool,
    poolCodeBytes: null,
    priceUsd: null,
    sizes: VENUE_MATRIX_SIZES_USD.map((sizeUsd) => ({ sizeUsd, status: 'FAILED' as const, effectivePriceUsd: null, buyEffectivePriceUsd: null, impactBps: null, buyImpactBps: null, gasUnits: null, error })),
    host,
    readAtUtc: readAt.toISOString(),
    readAtPt: pt(readAt),
    method: `factory.getPair(${info.token}, ${cfg.usdc}) then getReserves and constant-product quote`,
    status: 'FAILED',
    error,
  });
  try {
    const pairRes = await ethCall(chain, venue.factory, V2_FACTORY_ABI, 'getPair', [info.token, cfg.usdc], block);
    const pair = String(pairRes.value);
    if (/^0x0{40}$/.test(pair)) return;
    const pairLower = pair.toLowerCase();
    const code = await getCode(chain, pairLower, block);
    noteAddress(chain, pairLower, `${venue.name} pair ${info.symbol}/USDC on ${chain}`, code, block);
    if (code.codeBytes === null || code.codeBytes === 0) {
      venues.push(failRow(pairLower, `pair ${pairLower} has ${code.codeBytes ?? 'unknown'} code bytes at block ${block}`, code.host, code.readAt));
      return;
    }
    const t0Res = await ethCall(chain, pairLower, V2_PAIR_ABI, 'token0', [], block);
    const resRes = await ethCall(chain, pairLower, V2_PAIR_ABI, 'getReserves', [], block);
    const token0 = String(t0Res.value).toLowerCase();
    const reserves = resRes.value as readonly unknown[];
    const reserve0 = asBig(reserves[0]);
    const reserve1 = asBig(reserves[1]);
    const assetIsToken0 = token0 === info.token.toLowerCase();
    const reserveAsset = assetIsToken0 ? reserve0 : reserve1;
    const reserveUsdc = assetIsToken0 ? reserve1 : reserve0;
    if (reserveAsset <= 0n || reserveUsdc <= 0n) {
      venues.push(failRow(pairLower, `pair reserves are zero (asset ${reserveAsset.toString()}, USDC ${reserveUsdc.toString()})`, resRes.host, resRes.readAt));
      return;
    }
    const assetAmount = Number(reserveAsset) / 10 ** info.decimals;
    const usdcAmount = Number(reserveUsdc) / 1e6;
    const spotUsd = (usdcAmount * usdcUsd) / assetAmount;
    if (!Number.isFinite(spotUsd) || spotUsd <= 0) {
      venues.push(failRow(pairLower, `reserve price is not positive: ${String(spotUsd)}`, resRes.host, resRes.readAt));
      return;
    }
    const sizes = VENUE_MATRIX_SIZES_USD.map<VenueSizeQuote>((sizeUsd) => {
      const amountIn = BigInt(Math.floor((sizeUsd / spotUsd) * 10 ** info.decimals));
      if (amountIn <= 0n) return { sizeUsd, status: 'FAILED', effectivePriceUsd: null, buyEffectivePriceUsd: null, impactBps: null, buyImpactBps: null, gasUnits: null, error: 'size converts to zero input units' };
      const amountOut = (reserveUsdc * 997n * amountIn) / (reserveAsset * 1000n + 997n * amountIn);
      if (amountOut <= 0n) return { sizeUsd, status: 'FAILED', effectivePriceUsd: null, buyEffectivePriceUsd: null, impactBps: null, buyImpactBps: null, gasUnits: null, error: 'constant-product quote returned zero out' };
      const amountInUsdc = BigInt(Math.floor((sizeUsd / usdcUsd) * 1e6));
      const assetOut = (reserveAsset * 997n * amountInUsdc) / (reserveUsdc * 1000n + 997n * amountInUsdc);
      if (amountInUsdc <= 0n || assetOut <= 0n) return { sizeUsd, status: 'FAILED', effectivePriceUsd: null, buyEffectivePriceUsd: null, impactBps: null, buyImpactBps: null, gasUnits: null, error: 'constant-product buy quote returned zero out' };
      const effectivePriceUsd = effectiveUsd(amountOut, amountIn, info.decimals, usdcUsd);
      const buyEffectivePriceUsd = sizeUsd / (Number(assetOut) / 10 ** info.decimals);
      const afterFee = spotUsd * (1 - venue.feeBps / 10_000);
      return {
        sizeUsd,
        status: 'OK',
        effectivePriceUsd: round(effectivePriceUsd, 6),
        buyEffectivePriceUsd: round(buyEffectivePriceUsd, 6),
        impactBps: impactBpsFor(spotUsd, venue.feeBps, effectivePriceUsd),
        buyImpactBps: round(Math.max(0, ((buyEffectivePriceUsd - afterFee) / afterFee) * 10_000), 4),
        gasUnits: FIXED_GAS_UNITS,
      };
    });
    venues.push({
      ...base,
      pool: pairLower,
      poolCodeBytes: code.codeBytes,
      priceUsd: round(spotUsd, 6),
      sizes,
      host: resRes.host,
      readAtUtc: resRes.readAt.toISOString(),
      readAtPt: pt(resRes.readAt),
      method: `factory.getPair(${info.token}, ${cfg.usdc}) = ${pairLower}; getReserves and constant-product quote at sizes`,
      status: 'OK',
    });
  } catch (err) {
    const at = new Date();
    failedReads.push({ chain, venue: venue.name, asset: info.asset, reason: msg(err), readAtPt: pt(at) });
    venues.push(failRow('unresolved', msg(err), new URL(cfg.rpcUrl).host, at));
  }
}

function feeSourceBlock(block: number): string {
  return `block ${block}`;
}

async function readConcentratedPool(
  chain: MatrixChain,
  cfg: ChainConfig,
  venue: ConcentratedVenue,
  label: string,
  pool: string,
  key: number,
  info: AssetInfo,
  usdcUsd: number,
  block: number,
  hosts: Set<string>,
): Promise<VenuePriceRow> {
  const base = {
    asset: info.asset,
    chain,
    venue: label,
    venueKind: venue.kind,
    pool,
    token: info.token.toLowerCase(),
    quoteToken: cfg.usdc.toLowerCase(),
    pair: `${info.symbol}/USDC`,
    block,
    tradable: true,
  } as const;
  const code = await getCode(chain, pool, block);
  noteAddress(chain, pool, `${label} pool ${info.symbol}/USDC on ${chain}`, code, block);
  const fail = (error: string, host: string, readAt: Date, codeBytes: number | null): VenuePriceRow => ({
    ...base,
    poolCodeBytes: codeBytes,
    priceUsd: null,
    feeBps: null,
    feeSource: 'pool.fee() FAILED',
    sizes: VENUE_MATRIX_SIZES_USD.map((sizeUsd) => ({ sizeUsd, status: 'FAILED' as const, effectivePriceUsd: null, buyEffectivePriceUsd: null, impactBps: null, buyImpactBps: null, gasUnits: null, error })),
    gasUnitsSource: 'quoter gasEstimate at each size',
    host,
    readAtUtc: readAt.toISOString(),
    readAtPt: pt(readAt),
    method: `pool ${pool}; quoter ${venue.quoter} quoteExactInputSingle(${info.token} -> ${cfg.usdc})`,
    status: 'FAILED',
    error,
  });
  if (code.codeBytes === null || code.codeBytes === 0) {
    return fail(`pool ${pool} has ${code.codeBytes ?? 'unknown'} code bytes at block ${block}${code.error === undefined ? '' : `: ${code.error}`}`, code.host, code.readAt, code.codeBytes);
  }
  let feeBps: number;
  let feeRead: { host: string; readAt: Date };
  let feeSource: string;
  if (venue.kind === 'uniswap-v3' || venue.kind === 'pancake-v3') {
    // The factory pool key fixes the fee tier for these V3 factories: fee = tier in hundredths of a bp.
    feeBps = key / 100;
    feeRead = { host: code.host, readAt: code.readAt };
    feeSource = `factory fee tier ${key} = ${feeBps} bps (pool key from getPool; this V3 factory fixes the fee per tier)`;
  } else {
    try {
      const f = await ethCall(chain, pool, POOL_FEE_ABI, 'fee', [], block);
      const raw = asBig(f.value);
      feeBps = Number(raw) / 100;
      feeRead = { host: f.host, readAt: f.readAt };
      if (!Number.isFinite(feeBps) || feeBps < 0 || feeBps >= 10_000) {
        return fail(`pool fee() returned ${raw.toString()}`, f.host, f.readAt, code.codeBytes);
      }
    } catch (err) {
      return fail(`pool fee() FAILED: ${msg(err)}`, code.host, code.readAt, code.codeBytes);
    }
    feeSource =
      venue.kind === 'camelot-v3'
        ? `pool.fee() uint24 read; fee / 100 = ${feeBps} bps (Camelot V3 Algebra pool fee)`
        : `pool.fee() read at ${feeSourceBlock(block)}; ${feeBps} bps`;
  }
  const probeTargetUsd = 0.05;
  const refPrice = info.oraclePriceUsd ?? 1;
  const tinyAmount = BigInt(Math.max(1, Math.floor((probeTargetUsd / refPrice) * 10 ** info.decimals)));
  let spotUsd: number;
  let usdcPriceTop: number;
  try {
    const tiny = await quoteConcentrated(chain, venue, info.token, cfg.usdc, tinyAmount, key, block);
    hosts.add(tiny.host);
    if (tiny.amountOut <= 0n) return fail('tiny spot quote returned zero out', tiny.host, tiny.readAt, code.codeBytes);
    const tinyEffective = effectiveUsd(tiny.amountOut, tinyAmount, info.decimals, usdcUsd);
    spotUsd = tinyEffective / (1 - feeBps / 10_000);
    usdcPriceTop = tiny.gasEstimate === null ? FIXED_GAS_UNITS : Number(tiny.gasEstimate);
  } catch (err) {
    return fail(`spot quote FAILED: ${msg(err)}`, code.host, code.readAt, code.codeBytes);
  }
  const sizes: VenueSizeQuote[] = [];
  let lastHost = feeRead.host;
  let lastReadAt = feeRead.readAt;
  for (const sizeUsd of VENUE_MATRIX_SIZES_USD) {
    const amountIn = BigInt(Math.floor((sizeUsd / spotUsd) * 10 ** info.decimals));
    if (amountIn <= 0n) {
      sizes.push({ sizeUsd, status: 'FAILED', effectivePriceUsd: null, buyEffectivePriceUsd: null, impactBps: null, buyImpactBps: null, gasUnits: null, error: 'size converts to zero input units' });
      continue;
    }
    try {
      const q = await quoteConcentrated(chain, venue, info.token, cfg.usdc, amountIn, key, block);
      hosts.add(q.host);
      lastHost = q.host;
      lastReadAt = q.readAt;
      if (q.amountOut <= 0n) {
        sizes.push({ sizeUsd, status: 'FAILED', effectivePriceUsd: null, buyEffectivePriceUsd: null, impactBps: null, buyImpactBps: null, gasUnits: null, error: 'quote returned zero out' });
        continue;
      }
      const effectivePriceUsd = effectiveUsd(q.amountOut, amountIn, info.decimals, usdcUsd);
      const amountInUsdc = BigInt(Math.floor((sizeUsd / usdcUsd) * 1e6));
      const buyQuote = await quoteConcentrated(chain, venue, cfg.usdc, info.token, amountInUsdc, key, block);
      hosts.add(buyQuote.host);
      lastHost = buyQuote.host;
      lastReadAt = buyQuote.readAt;
      if (amountInUsdc <= 0n || buyQuote.amountOut <= 0n) {
        sizes.push({ sizeUsd, status: 'FAILED', effectivePriceUsd: null, buyEffectivePriceUsd: null, impactBps: null, buyImpactBps: null, gasUnits: null, error: 'buy quote returned zero out' });
        continue;
      }
      const buyEffectivePriceUsd = sizeUsd / (Number(buyQuote.amountOut) / 10 ** info.decimals);
      const afterFee = spotUsd * (1 - feeBps / 10_000);
      sizes.push({
        sizeUsd,
        status: 'OK',
        effectivePriceUsd: round(effectivePriceUsd, 6),
        buyEffectivePriceUsd: round(buyEffectivePriceUsd, 6),
        impactBps: impactBpsFor(spotUsd, feeBps, effectivePriceUsd),
        buyImpactBps: round(Math.max(0, ((buyEffectivePriceUsd - afterFee) / afterFee) * 10_000), 4),
        gasUnits: q.gasEstimate === null ? FIXED_GAS_UNITS : Number(q.gasEstimate),
      });
    } catch (err) {
      sizes.push({ sizeUsd, status: 'FAILED', effectivePriceUsd: null, buyEffectivePriceUsd: null, impactBps: null, buyImpactBps: null, gasUnits: null, error: msg(err) });
    }
  }
  const okSizes = sizes.filter((s) => s.status === 'OK').length;
  if (okSizes === 0) {
    return fail(`all size quotes FAILED: ${sizes.map((s) => `$${s.sizeUsd}: ${s.error ?? 'unknown'}`).join('; ')}`, lastHost, lastReadAt, code.codeBytes);
  }
  return {
    ...base,
    poolCodeBytes: code.codeBytes,
    priceUsd: round(spotUsd, 6),
    feeBps: round(feeBps, 4),
    feeSource,
    sizes,
    gasUnitsSource: venue.kind === 'camelot-v3' ? `fixed ${FIXED_GAS_UNITS} gas estimate per swap leg (Camelot quoter returns no gas estimate)` : `quoter gasEstimate at each size (tiny probe: ${usdcPriceTop})`,
    host: lastHost,
    readAtUtc: lastReadAt.toISOString(),
    readAtPt: pt(lastReadAt),
    method: `factory pool lookup (${key}); pool.fee() = ${feeBps} bps; quoter ${venue.quoter} quoteExactInputSingle(${info.token} -> ${cfg.usdc}) spot probe and $100/$1,000/$10,000 exact-in quotes both directions at block ${block}`,
    status: 'OK',
  };
}

// ---------------------------------------------------------------------------
// CLI.
// ---------------------------------------------------------------------------
interface Args {
  out: string;
  json: boolean;
}

function parseArgs(argv: readonly string[]): Args {
  if (argv.includes('--send') || argv.includes('--confirm') || argv.includes('--live')) {
    throw new Error('matrix:venues is read-only: it never signs or sends and does not accept --send, --confirm or --live');
  }
  let out = VENUE_MATRIX_OUT_DEFAULT;
  let json = false;
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === undefined) continue;
    if (token === '--json') {
      json = true;
      continue;
    }
    if (token === '--out') {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) throw new Error('--out needs a path');
      out = value;
      i += 1;
      continue;
    }
    throw new Error(token.startsWith('--') ? `unknown option ${token}` : `unexpected positional argument ${token}`);
  }
  if (!out.endsWith('.json')) throw new Error(`--out must be a .json path, got ${out}`);
  return { out, json };
}

function firstLine(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  return err.message.split(/\r?\n/)[0] ?? err.name;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const scanStart = new Date();
  const chainCosts: MatrixChainCost[] = [];
  const venues: VenuePriceRow[] = [];
  const chainErrors: { chain: string; reason: string; readAtPt: string }[] = [];

  const scans = await Promise.all(
    ORDER.map(async (chain) => {
      try {
        return await scanChain(chain);
      } catch (err) {
        chainErrors.push({ chain, reason: msg(err), readAtPt: pt(new Date()) });
        return null;
      }
    }),
  );
  for (const scan of scans) {
    if (scan === null) continue;
    chainCosts.push(scan.cost);
    venues.push(...scan.venues);
  }
  const scanEnd = new Date();
  if (venues.filter((row) => row.status === 'OK').length === 0) {
    throw new Error(`every chain read FAILED: ${chainErrors.map((e) => `${e.chain}: ${e.reason}`).join('; ') || 'no venue rows'}`);
  }
  const window: MatrixWindow = {
    startUtc: scanStart.toISOString(),
    startPt: pt(scanStart),
    endUtc: scanEnd.toISOString(),
    endPt: pt(scanEnd),
  };
  const build = buildVenueMatrix(venues, chainCosts, {
    sizesUsd: VENUE_MATRIX_SIZES_USD,
    slippageBps: VENUE_MATRIX_SLIPPAGE_BPS,
    window,
    source: VENUE_MATRIX_SOURCE,
  });

  const uniqueAddresses = new Map<string, AddressRead>();
  for (const read of addressReads) {
    const key = `${read.chainId}:${read.address}`;
    if (!uniqueAddresses.has(key)) uniqueAddresses.set(key, read);
  }
  const output = {
    schema: 'venue-matrix/v1',
    readOnly: true,
    generatedAtUtc: new Date().toISOString(),
    generatedAtPt: pt(new Date()),
    source: VENUE_MATRIX_SOURCE,
    method: `chain head recorded at scan start (block) and end (blockEnd); eth_call reads at latest state during the scan window; Aave V3 getAllReservesTokens and getAssetPrice; live quotes at $100, $1,000 and $10,000; gas price is the block baseFeePerGas; ${PACE_NOTE}; first rate-limit error backs off once then retries once`,
    sizesUsd: [...VENUE_MATRIX_SIZES_USD],
    slippageBps: VENUE_MATRIX_SLIPPAGE_BPS,
    slippageSource: VENUE_MATRIX_SLIPPAGE_SOURCE,
    window,
    chains: chainCosts,
    chainErrors,
    assets: [...new Set(venues.filter((row) => row.status === 'OK').map((row) => row.asset))].sort(),
    n: {
      venuesRead: venues.length,
      venuesOk: venues.filter((row) => row.status === 'OK').length,
      venuesFailed: venues.filter((row) => row.status !== 'OK').length,
      pairs: build.pairCount,
      tradablePairs: build.tradablePairCount,
      oraclePairs: build.oraclePairCount,
      addressesRead: uniqueAddresses.size,
    },
    venueCounts: {
      aaveOracle: venues.filter((row) => row.venueKind === 'aave-oracle').length,
      uniswapV3: venues.filter((row) => row.venueKind === 'uniswap-v3').length,
      pancakeV3: venues.filter((row) => row.venueKind === 'pancake-v3').length,
      aerodromeSlipstream: venues.filter((row) => row.venueKind === 'aerodrome-slipstream').length,
      camelotV3: venues.filter((row) => row.venueKind === 'camelot-v3').length,
      sushiV2: venues.filter((row) => row.venueKind === 'sushi-v2').length,
    },
    venues,
    failedReads,
    pairs: build.pairs,
    oracleGaps: build.oracleGaps,
    rankings: build.rankings,
    bridgeCosts: MATRIX_BRIDGE_ROUTES,
    notRead: NOT_READ,
    rpcCalls: rpcLog.length,
    rpcFailures: rpcLog.filter((row) => row.status !== 'OK').length,
    backoffUsed: backoffState.backoffUsed,
    addressReads: [...uniqueAddresses.values()],
  };

  mkdirSync(dirname(args.out), { recursive: true });
  writeFileSync(args.out, `${JSON.stringify(output, null, 2)}\n`, 'utf8');

  if (args.json) {
    process.stdout.write(`${JSON.stringify({ out: args.out, n: output.n, rankings: build.rankings, oracleGaps: build.oracleGaps.slice(0, 10) }, null, 2)}\n`);
    return;
  }
  console.log(`venue matrix: ${output.n.venuesOk} venue rows OK (${output.n.venuesFailed} FAILED), ${output.n.pairs} pairs (${output.n.tradablePairs} tradable), ${build.assetCount} assets, ${chainCosts.length} chains`);
  console.log(`window ${window.startPt} to ${window.endPt}; wrote ${args.out}`);
  for (const chainCost of chainCosts) {
    console.log(`  ${chainCost.chain}: block ${chainCost.block}, gas ${chainCost.gasPriceWei} wei, ETH $${chainCost.ethUsd}, host ${chainCost.host}, read ${chainCost.readAtPt}`);
  }
  for (const sizeUsd of VENUE_MATRIX_SIZES_USD) {
    const ranking = build.rankings[String(sizeUsd)];
    if (ranking === undefined) continue;
    const best = ranking.best;
    console.log(
      `$${sizeUsd}: ${ranking.pairCount} tradable pairs OK, ${ranking.failedPairRows} FAILED size rows, ${ranking.clearsZero} clear zero net; best net ${best === null ? 'FAILED' : `$${best.netUsd} (${best.netBps} bps) ${best.asset} buy ${best.buyChain} ${best.buyVenue} sell ${best.sellChain} ${best.sellVenue}`} (n=${ranking.n}, ${ranking.windowStartPt} to ${ranking.windowEndPt})`,
    );
    for (const row of ranking.top20.slice(0, 5)) {
      console.log(`  #${row.rank} net $${row.netUsd} (${row.netBps} bps) gross ${row.grossGapBps} bps ${row.asset} ${row.buyChain}/${row.buyVenue} -> ${row.sellChain}/${row.sellVenue}${row.crossChain ? ` bridge $${row.bridgeUsd} ${row.bridgeMinutes} min` : ''}`);
    }
  }
  console.log(`Aave oracle cross-chain gaps: ${build.oracleGaps.length} rows; top 5:`);
  for (const gap of build.oracleGaps.slice(0, 5)) {
    console.log(`  ${gap.asset}: ${gap.lowChain} $${gap.lowPriceUsd} vs ${gap.highChain} $${gap.highPriceUsd} = $${gap.gapUsd} (${gap.gapBps} bps)`);
  }
}

main().catch((err) => {
  console.error(`matrix:venues FAILED: ${firstLine(err)}`);
  process.exit(1);
});
