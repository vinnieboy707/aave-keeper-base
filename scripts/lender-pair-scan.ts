// PURPOSE: Operator script that runs lender pair scan for aave-keeper-base.
/**
 * Read-only lender and pair scan for Ethereum, Base and Arbitrum.
 *
 *   npx tsx scripts/lender-pair-scan.ts
 *
 * Reads live chain state for every provider id the chain config enables, the
 * live fee and per-asset liquidity where the provider exposes a view, and every
 * pair row already measured by the venue matrix and allowed-path files. It then
 * applies the lender rule filter in both directions and writes
 * data/lender-pair-rules-2026-12-28.json. Nothing here signs, sends, reads a
 * key or changes a contract. A failed read is FAILED with its reason.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import {
  decodeFunctionData,
  decodeFunctionResult,
  encodeFunctionData,
  parseAbi,
  type Abi,
} from 'viem';
import {
  LENDER_CHAINS,
  scanPair,
  validateLenderPairData,
  type ChainLenderData,
  type ChainName,
  type LenderChainRow,
  type LenderDocRule,
  type LenderInstance,
  type LenderPairData,
  type PairRow,
  type TokenCapacity,
  type WorkedExample,
} from '../src/lender-rules.js';

const OUT = 'data/lender-pair-rules-2026-12-28.json';
const MATRIX = 'data/lender-chain-matrix.json';
const CHARTS = 'data/flash-lender-charts.json';
const VENUE_MATRIX = 'data/venue-matrix-2026-12-28.json';
const VENUE_FEES: Record<'ethereum' | 'arbitrum', string> = {
  ethereum: 'data/ethereum-venue-fees-2026-12-21.json',
  arbitrum: 'data/arbitrum-venue-fees-2026-12-21.json',
};
const BASE_VENUES = 'data/base-venues.json';
const NOTIONAL_USD = 10_000;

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
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')} PST`;
}

function round(value: number, decimals = 6): number {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}
function msg(err: unknown): string {
  return err instanceof Error ? err.message.split('\n')[0] ?? err.name : String(err);
}
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function asBig(value: unknown): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' || typeof value === 'string') return BigInt(value);
  if (Array.isArray(value) && value.length > 0) return asBig(value[0]);
  throw new Error(`cannot read ${JSON.stringify(value)} as a bigint`);
}
function formatUnits(raw: bigint, decimals: number): string {
  const base = 10n ** BigInt(decimals);
  const whole = raw / base;
  const frac = (raw % base).toString().padStart(decimals, '0').replace(/0+$/, '');
  return frac === '' ? whole.toString() : `${whole.toString()}.${frac}`;
}

interface ChainConfig {
  chainId: number;
  rpc: { host: string; url: string };
  configureUniversal: {
    providers: number[];
    providerEvidence: { id: number; family: string; enabled: boolean; address: string | null; note?: string }[];
    v3Factory?: { address: string };
    morpho?: { address: string };
    poolManager?: { address: string };
  };
  constructor: { vault?: { address: string }; pool?: { address: string } };
}

const CONFIG: Record<ChainName, ChainConfig> = {
  ethereum: JSON.parse(readFileSync('config/chains/ethereum.json', 'utf8')),
  base: JSON.parse(readFileSync('config/chains/base.json', 'utf8')),
  arbitrum: JSON.parse(readFileSync('config/chains/arbitrum.json', 'utf8')),
};

const CHAIN_META: Record<ChainName, { chainId: number; rpcUrl: string; fallbacks: string[] }> = {
  ethereum: { chainId: 1, rpcUrl: CONFIG.ethereum.rpc.url, fallbacks: ['https://ethereum-rpc.publicnode.com', 'https://eth.llamarpc.com'] },
  base: { chainId: 8453, rpcUrl: CONFIG.base.rpc.url, fallbacks: ['https://base-rpc.publicnode.com', 'https://mainnet.base.org'] },
  arbitrum: { chainId: 42161, rpcUrl: CONFIG.arbitrum.rpc.url, fallbacks: ['https://arbitrum-one-rpc.publicnode.com', 'https://arb1.arbitrum.io/rpc'] },
};

// ---------------------------------------------------------------------------
// Paced JSON-RPC with host fallback.
// ---------------------------------------------------------------------------
interface RpcOk { result: unknown; host: string; readAt: Date }
const hostState = new Map<string, number>();
const rpcLog: { chain: string; method: string; host: string; status: string; readAtPt: string; note?: string }[] = [];

async function rpcOnce(url: string, method: string, params: unknown[]): Promise<RpcOk> {
  const wait = (hostState.get(url) ?? 0) - Date.now();
  if (wait > 0) await sleep(Math.min(wait, 5000));
  hostState.set(url, Date.now() + 120);
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(20_000),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.replace(/\s+/g, ' ').slice(0, 120)}`);
  let parsed: { result?: unknown; error?: { message?: string } };
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`non-JSON: ${text.slice(0, 120)}`);
  }
  if (parsed.error !== undefined) throw new Error(parsed.error.message ?? 'JSON-RPC error');
  return { result: parsed.result ?? null, host: new URL(url).host, readAt: new Date() };
}

async function rpc(chain: ChainName, method: string, params: unknown[]): Promise<RpcOk> {
  const meta = CHAIN_META[chain];
  const urls = [meta.rpcUrl, ...meta.fallbacks];
  let last = '';
  for (const url of urls) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const out = await rpcOnce(url, method, params);
        rpcLog.push({ chain, method, host: out.host, status: 'OK', readAtPt: pt(out.readAt) });
        return out;
      } catch (err) {
        last = msg(err);
        await sleep(600);
      }
    }
  }
  rpcLog.push({ chain, method, host: urls[0] ?? '', status: 'FAILED', readAtPt: pt(new Date()), note: last.slice(0, 180) });
  throw new Error(`${chain} ${method} FAILED on every host: ${last}`);
}

async function ethCall(chain: ChainName, to: string, abi: Abi, fn: string, args: readonly unknown[]): Promise<{ value: unknown; host: string; readAt: Date }> {
  const data = encodeFunctionData({ abi, functionName: fn, args });
  const r = await rpc(chain, 'eth_call', [{ to, data }, 'latest']);
  const value = decodeFunctionResult({ abi, functionName: fn, data: String(r.result) as `0x${string}` });
  return { value, host: r.host, readAt: r.readAt };
}

interface TokenMeta { address: string; symbol: string; decimals: number }
const tokenMetaCache = new Map<string, { meta?: TokenMeta; error?: string; host: string; readAt: Date }>();
const ERC20 = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
]);

async function tokenMeta(chain: ChainName, address: string): Promise<TokenMeta | undefined> {
  const key = `${chain}:${address.toLowerCase()}`;
  if (tokenMetaCache.has(key)) return tokenMetaCache.get(key)?.meta;
  const lower = address.toLowerCase();
  try {
    const [symbol, decimals] = await Promise.all([
      ethCall(chain, lower, ERC20, 'symbol', []),
      ethCall(chain, lower, ERC20, 'decimals', []),
    ]);
    const meta = { address: lower, symbol: String(symbol.value), decimals: Number(asBig(decimals.value)) };
    tokenMetaCache.set(key, { meta, host: symbol.host, readAt: symbol.readAt });
    return meta;
  } catch (err) {
    const fallback = FALLBACK_SYMBOLS[lower];
    if (fallback !== undefined) {
      const meta = { address: lower, symbol: fallback.symbol, decimals: fallback.decimals };
      tokenMetaCache.set(key, { meta, error: msg(err), host: CHAIN_META[chain].rpcUrl, readAt: new Date() });
      return meta;
    }
    tokenMetaCache.set(key, { error: msg(err), host: CHAIN_META[chain].rpcUrl, readAt: new Date() });
    return undefined;
  }
}

const FALLBACK_SYMBOLS: Record<string, { symbol: string; decimals: number }> = {
  '0x4200000000000000000000000000000000000006': { symbol: 'WETH', decimals: 18 },
  '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913': { symbol: 'USDC', decimals: 6 },
  '0x82af49447d8a07e3bd95bd0d56f35241523fbab1': { symbol: 'WETH', decimals: 18 },
  '0xaf88d065e77c8cc2239327c5edb3a432268e5831': { symbol: 'USDC', decimals: 6 },
  '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2': { symbol: 'WETH', decimals: 18 },
  '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': { symbol: 'USDC', decimals: 6 },
  '0x6b175474e89094c44da98b954eedeac495271d0f': { symbol: 'DAI', decimals: 18 },
  '0xdac17f958d2ee523a2206206994597c13d831ec7': { symbol: 'USDT', decimals: 6 },
};

// ---------------------------------------------------------------------------
// Document rules from the existing matrix and chart data.
// ---------------------------------------------------------------------------
const matrix = JSON.parse(readFileSync(MATRIX, 'utf8')) as { rows: { id: string; kind: string; providerId: number; name: string; chains: string[]; url: string; readAtPt: string; requirement: string; feeValue: string; codeRef: string; note?: string }[] };
const charts = JSON.parse(readFileSync(CHARTS, 'utf8')) as { rows: { providerId: number; callback: string; family: string }[] };

const lenders: LenderDocRule[] = Array.from({ length: 18 }, (_, i) => i + 1).map((providerId) => {
  const row = matrix.rows.find((r) => r.kind === 'provider' && r.providerId === providerId);
  if (row === undefined) throw new Error(`matrix has no provider row for ${providerId}`);
  const chart = charts.rows.find((r) => r.providerId === providerId);
  const status = providerId === 10 ? 'refused' : providerId === 5 ? 'not_a_lender' : 'supported';
  const supportedChains = row.chains.filter((c): c is ChainName => (LENDER_CHAINS as readonly string[]).includes(c));
  return {
    providerId,
    matrixId: row.id,
    name: row.name,
    supportedChains,
    callback: chart?.callback ?? 'see contract callback',
    repayment: row.requirement,
    feeFormula: row.feeValue,
    contractPath: row.codeRef,
    docUrl: row.url,
    docReadAtPt: row.readAtPt,
    status,
    ...(providerId === 10
      ? { reason: 'contracts/FlashLiquidator.sol reverts UnsupportedProvider(10); Solo markets are closing and not lendable' }
      : providerId === 5
        ? { reason: 'Compound V3 Comet docs show no flashLoan function; not a flash lender' }
        : {}),
  };
});

// ---------------------------------------------------------------------------
// Pair rows: venue matrix + allowed-path pool scans, deduped by chain and pool.
// ---------------------------------------------------------------------------
interface VenueMatrixFile {
  venues: {
    asset: string;
    chain: string;
    venue: string;
    venueKind: string;
    pool: string;
    token: string;
    quoteToken: string;
    pair: string;
    feeBps: number | null;
    feeSource: string;
    status: string;
    error?: string;
    readAtPt: string;
    host: string;
    method: string;
  }[];
}

const venueMatrix = JSON.parse(readFileSync(VENUE_MATRIX, 'utf8')) as VenueMatrixFile;
const pairsByChain: Record<ChainName, Map<string, PairRow>> = {
  ethereum: new Map(),
  base: new Map(),
  arbitrum: new Map(),
};

function addPair(chain: ChainName, pair: Omit<PairRow, 'id' | 'chain'>): void {
  const id = `${chain}:${pair.pair}:${pair.venueKind}:${pair.pool.toLowerCase()}`;
  const key = pair.pool.toLowerCase();
  const existing = pairsByChain[chain].get(key);
  if (existing !== undefined) return;
  pairsByChain[chain].set(key, { ...pair, id, chain, pool: pair.pool.toLowerCase() });
}

for (const v of venueMatrix.venues) {
  if (v.venueKind === 'aave-oracle' || v.status !== 'OK') continue;
  if (!(LENDER_CHAINS as readonly string[]).includes(v.chain)) continue;
  const chain = v.chain as ChainName;
  const [symA, symB] = v.pair.split('/');
  if (symA === undefined || symB === undefined) continue;
  addPair(chain, {
    venue: v.venue,
    venueKind: v.venueKind,
    pair: v.pair,
    tokenA: { symbol: symA, address: v.token.toLowerCase() },
    tokenB: { symbol: symB, address: v.quoteToken.toLowerCase() },
    pool: v.pool,
    feeBps: v.feeBps,
    liquidity: null,
    source: `data/venue-matrix-2026-12-28.json ${v.method}; host ${v.host}`,
    readAtPt: v.readAtPt,
    status: 'OK',
  });
}

for (const chain of ['ethereum', 'arbitrum'] as const) {
  const file = JSON.parse(readFileSync(VENUE_FEES[chain], 'utf8')) as {
    pools: { from: string; to: string; tokenIn: string; tokenOut: string; feeTierBps: number; pool: string; feeOnChain?: number; liquidity?: string; exists?: boolean }[];
    read_pt: string;
    rpc_host: string;
    block: number;
    dropped_hops?: { from?: string; to?: string; reason?: string }[];
  };
  for (const p of file.pools) {
    if (!p.pool || /^0x0{40}$/.test(p.pool)) continue;
    addPair(chain, {
      venue: 'Uniswap V3 allowed path',
      venueKind: 'uniswap-v3',
      pair: `${p.from}/${p.to}`,
      tokenA: { symbol: p.from, address: p.tokenIn.toLowerCase() },
      tokenB: { symbol: p.to, address: p.tokenOut.toLowerCase() },
      pool: p.pool,
      feeBps: p.feeTierBps / 100,
      liquidity: p.liquidity ?? null,
      source: `${VENUE_FEES[chain]} block ${file.block}, host ${file.rpc_host}; pool fee()/liquidity()`,
      readAtPt: file.read_pt,
      status: p.exists === false ? 'FAILED' : 'OK',
      ...(p.exists === false ? { reason: 'pool does not exist' } : {}),
    });
  }
}
{
  const file = JSON.parse(readFileSync(BASE_VENUES, 'utf8')) as {
    read_pt: string;
    source: { rpc_host: string; block_end: number };
    venues: { uniswap_v3_base: { pools: { label: string; tokenIn: string; tokenOut: string; feeBps: number; pool: string; liquidityMin: string; quoteFailed: string | null }[] } };
  };
  for (const p of file.venues.uniswap_v3_base.pools) {
    const parts = p.label.split(' | ')[0]?.split(' → ') ?? [];
    const clean = (value: string | undefined): string => (value ?? '').split(',')[0]!.replace(/\s+\d+(?:\.\d+)?%$/, '').trim();
    const from = clean(parts[0]);
    const to = clean(parts[1]);
    addPair('base', {
      venue: 'Uniswap V3 allowed path',
      venueKind: 'uniswap-v3',
      pair: `${from}/${to}`,
      tokenA: { symbol: from, address: p.tokenIn.toLowerCase() },
      tokenB: { symbol: to, address: p.tokenOut.toLowerCase() },
      pool: p.pool,
      feeBps: p.feeBps / 100,
      liquidity: p.liquidityMin,
      source: `${BASE_VENUES} block ${file.source.block_end}, host ${file.source.rpc_host}; pool fee()/liquidity()`,
      readAtPt: file.read_pt,
      status: p.quoteFailed === null && p.liquidityMin !== '0' ? 'OK' : 'FAILED',
      ...(p.quoteFailed !== null ? { reason: p.quoteFailed } : {}),
    });
  }
}

// ---------------------------------------------------------------------------
// Live reads.
// ---------------------------------------------------------------------------
const AAVE_ABI = parseAbi([
  'function FLASHLOAN_PREMIUM_TOTAL() view returns (uint128)',
  'function getReserveData(address asset) view returns ((uint256 configuration, uint128 liquidityIndex, uint128 currentLiquidityRate, uint128 variableBorrowIndex, uint128 currentVariableBorrowRate, uint128 currentStableBorrowRate, uint40 lastUpdateTimestamp, uint16 id, address aTokenAddress, address stableDebtTokenAddress, address variableDebtTokenAddress, address interestRateStrategyAddress, uint128 accruedToTreasury, uint128 unbacked, uint128 isolationModeTotalDebt))',
]);
const COLLECTOR_ABI = parseAbi(['function getProtocolFeesCollector() view returns (address)']);
const FEE_PCT_ABI = parseAbi(['function getFlashLoanFeePercentage() view returns (uint256)']);
const V3_POOL_ABI = parseAbi(['function fee() view returns (uint24)']);
const EULER_ABI = parseAbi(['function asset() view returns (address)', 'function hookConfig() view returns (address,uint256)']);
const DSS_ABI = parseAbi([
  'function maxFlashLoan(address token) view returns (uint256)',
  'function flashFee(address token, uint256 amount) view returns (uint256)',
]);
const V2_FACTORY_ABI = parseAbi(['function getPair(address,address) view returns (address)']);
const FLUID_ABI = parseAbi(['function InstaFeeBPS() view returns (uint16)']);
const ORACLE_ABI = parseAbi(['function getAssetPrice(address asset) view returns (uint256)']);

interface ChainContext {
  chain: ChainName;
  block: number;
  host: string;
  readAt: Date;
  tokens: Map<string, TokenMeta>;
  prices: Map<string, number | null>;
}

const ORACLE: Record<ChainName, string> = {
  ethereum: '0x54586bE62E3c3580375aE3723C145253060Ca0C2',
  base: '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156',
  arbitrum: '0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7',
};

async function capacityRead(
  ctx: ChainContext,
  symbol: string,
  token: string,
  holder: string,
  opts: { method: string; decimals: number; source: string },
): Promise<TokenCapacity> {
  const readAt = pt(new Date());
  try {
    const r = await ethCall(ctx.chain, token, ERC20, 'balanceOf', [holder]);
    const raw = asBig(r.value);
    const capacity = Number(formatUnits(raw, opts.decimals));
    const price = ctx.prices.get(token.toLowerCase()) ?? null;
    return {
      symbol,
      token: token.toLowerCase(),
      decimals: opts.decimals,
      raw: raw.toString(),
      capacity: round(capacity, 8),
      capacityUsd: price === null ? null : round(capacity * price, 4),
      status: 'OK',
      source: `${opts.source}; IERC20(${symbol}).balanceOf(${holder}) on ${r.host} at block ${ctx.block}`,
      readAtPt: pt(r.readAt),
    };
  } catch (err) {
    return {
      symbol,
      token: token.toLowerCase(),
      decimals: opts.decimals,
      raw: null,
      capacity: null,
      capacityUsd: null,
      status: 'FAILED',
      source: `${opts.source}; IERC20(${symbol}).balanceOf(${holder})`,
      readAtPt: readAt,
      reason: msg(err),
    };
  }
}

function unsupported(symbol: string, token: string, decimals: number, reason: string, source: string, readAtPt: string): TokenCapacity {
  return { symbol, token: token.toLowerCase(), decimals, raw: null, capacity: null, capacityUsd: null, status: 'UNSUPPORTED', source, readAtPt, reason };
}

const ZERO = '0x0000000000000000000000000000000000000000';

async function readAaveFamily(
  ctx: ChainContext,
  pool: string,
  source: string,
): Promise<{ feeBps: number | null; feeSource: string; feeReadAtPt: string; feeStatus: 'known' | 'unknown'; instances: LenderInstance[] }> {
  let feeBps: number | null = null;
  let feeSource = `${source}; FLASHLOAN_PREMIUM_TOTAL()`;
  let feeReadAtPt = pt(new Date());
  try {
    const r = await ethCall(ctx.chain, pool, AAVE_ABI, 'FLASHLOAN_PREMIUM_TOTAL', []);
    feeBps = Number(asBig(r.value));
    feeReadAtPt = pt(r.readAt);
    feeSource = `${source}; FLASHLOAN_PREMIUM_TOTAL() = ${feeBps} bps on ${r.host} at block ${ctx.block}`;
  } catch (err) {
    // strict: the failed fee read is recorded in feeSource and fee stays null
    feeSource = `${source}; FLASHLOAN_PREMIUM_TOTAL() FAILED: ${msg(err)}`;
  }
  const capacities: TokenCapacity[] = [];
  for (const meta of ctx.tokens.values()) {
    try {
      const rd = await ethCall(ctx.chain, pool, AAVE_ABI, 'getReserveData', [meta.address]);
      const decoded = rd.value as unknown;
      const tuple = Array.isArray(decoded) ? decoded : Object.values(decoded as Record<string, unknown>);
      const named = !Array.isArray(decoded) && decoded !== null && typeof decoded === 'object' ? (decoded as { aTokenAddress?: unknown })[`aTokenAddress`] : undefined;
      const aToken = String(named ?? tuple[8]);
      if (!/^0x[0-9a-fA-F]{40}$/.test(aToken) || aToken.toLowerCase() === ZERO) {
        capacities.push(unsupported(meta.symbol, meta.address, meta.decimals, `getReserveData(${meta.symbol}) returned no aToken`, `${source}; getReserveData`, pt(rd.readAt)));
        continue;
      }
      capacities.push(
        await capacityRead(ctx, meta.symbol, meta.address, aToken.toLowerCase(), {
          method: `aToken ${aToken} from getReserveData(${meta.symbol})`,
          decimals: meta.decimals,
          source: `${source}; aToken balanceOf from getReserveData(${meta.symbol})`,
        }),
      );
    } catch (err) {
      // strict: the failed reserve read is recorded as an UNSUPPORTED capacity with its reason
      capacities.push(unsupported(meta.symbol, meta.address, meta.decimals, `not an Aave reserve: ${msg(err)}`, `${source}; getReserveData`, pt(new Date())));
    }
  }
  return {
    feeBps,
    feeSource,
    feeReadAtPt,
    feeStatus: feeBps === null ? 'unknown' : 'known',
    instances: [{ address: pool, kind: 'protocol', feeBps, feeStatus: feeBps === null ? 'unknown' : 'known', feeSource, feeReadAtPt, capacities }],
  };
}

async function readProtocolBalanceLender(
  ctx: ChainContext,
  address: string,
  name: string,
  fee: { feeBps: number | null; feeSource: string; feeReadAtPt: string },
  kind: LenderInstance['kind'] = 'protocol',
): Promise<LenderInstance[]> {
  const capacities: TokenCapacity[] = [];
  for (const meta of ctx.tokens.values()) {
    capacities.push(
      await capacityRead(ctx, meta.symbol, meta.address, address, {
        method: 'balanceOf(holder)',
        decimals: meta.decimals,
        source: `${name} live balance`,
      }),
    );
  }
  return [{
    address,
    kind,
    feeBps: fee.feeBps,
    feeStatus: fee.feeBps === null ? 'unknown' : 'known',
    feeSource: fee.feeSource,
    feeReadAtPt: fee.feeReadAtPt,
    capacities,
  }];
}

async function readPoolInstances(
  ctx: ChainContext,
  pairVenueKinds: string[],
  name: string,
  feeFromPool: boolean,
): Promise<LenderInstance[]> {
  const seen = new Set<string>();
  const instances: LenderInstance[] = [];
  for (const pair of pairsByChain[ctx.chain].values()) {
    if (pair.status !== 'OK' || !pairVenueKinds.includes(pair.venueKind)) continue;
    const pool = pair.pool.toLowerCase();
    if (seen.has(pool)) continue;
    seen.add(pool);
    let feeBps: number | null = pair.feeBps;
    let feeSource = pair.source;
    let feeReadAtPt = pair.readAtPt;
    if (feeFromPool) {
      try {
        const r = await ethCall(ctx.chain, pool, V3_POOL_ABI, 'fee', []);
        feeBps = Number(asBig(r.value)) / 100;
        feeSource = `${name} pool.fee() = ${asBig(r.value)} = ${feeBps} bps on ${r.host} at block ${ctx.block}`;
        feeReadAtPt = pt(r.readAt);
      } catch (err) {
        // strict: the failed pool.fee read is recorded in feeSource and fee stays null
        feeBps = null;
        feeSource = `${name} pool.fee() FAILED: ${msg(err)}`;
        feeReadAtPt = pt(new Date());
      }
    }
    const capacities: TokenCapacity[] = [];
    for (const token of [pair.tokenA, pair.tokenB]) {
      const meta = ctx.tokens.get(token.address.toLowerCase());
      if (meta === undefined) continue;
      capacities.push(
        await capacityRead(ctx, meta.symbol, meta.address, pool, {
          method: 'balanceOf(pool)',
          decimals: meta.decimals,
          source: `${name} ${pair.pair}`,
        }),
      );
    }
    instances.push({
      address: pool,
      kind: 'pool',
      pair: pair.pair,
      feeBps,
      feeStatus: feeBps === null ? 'unknown' : 'known',
      feeSource,
      feeReadAtPt,
      capacities,
    });
  }
  return instances;
}

async function readV2Pairs(
  ctx: ChainContext,
  factory: string,
  name: string,
  feeBps: number,
  feeSource: string,
  feeReadAtPt: string,
  configured?: string,
): Promise<LenderInstance[]> {
  const pairs = new Map<string, string>();
  if (configured !== undefined) pairs.set(configured.toLowerCase(), configured.toLowerCase());
  const usdc = [...ctx.tokens.values()].find((t) => t.symbol === 'USDC');
  const weth = [...ctx.tokens.values()].find((t) => t.symbol === 'WETH');
  if (factory !== '' && usdc !== undefined) {
    for (const meta of ctx.tokens.values()) {
      if (meta.symbol === 'USDC') continue;
      try {
        const r = await ethCall(ctx.chain, factory, V2_FACTORY_ABI, 'getPair', [meta.address, usdc.address]);
        const pair = String(r.value).toLowerCase();
        if (/^0x[0-9a-f]{40}$/.test(pair) && pair !== ZERO) pairs.set(pair, pair);
      } catch {
        // strict: an unreadable pair lookup leaves the configured pair list; no address is invented
      }
    }
  }
  if (weth !== undefined && usdc !== undefined) {
    // WETH/USDC is already in the token-vs-USDC pass; keep configured pair when present.
    void weth;
  }
  const instances: LenderInstance[] = [];
  for (const pool of pairs.values()) {
    let tokenA: string | undefined;
    let tokenB: string | undefined;
    const pairRow = [...pairsByChain[ctx.chain].values()].find((p) => p.pool.toLowerCase() === pool);
    if (pairRow !== undefined) {
      tokenA = pairRow.tokenA.address;
      tokenB = pairRow.tokenB.address;
    } else {
      // configured pair is WETH/USDC on this chain
      tokenA = weth?.address;
      tokenB = usdc?.address;
    }
    const metas = [tokenA, tokenB]
      .filter((a): a is string => a !== undefined)
      .map((a) => ctx.tokens.get(a.toLowerCase()))
      .filter((m): m is TokenMeta => m !== undefined);
    if (metas.length === 0) continue;
    const capacities: TokenCapacity[] = [];
    for (const meta of metas) {
      capacities.push(
        await capacityRead(ctx, meta.symbol, meta.address, pool, {
          method: 'balanceOf(pair)',
          decimals: meta.decimals,
          source: `${name} ${meta.symbol} pair balance`,
        }),
      );
    }
    instances.push({
      address: pool,
      kind: 'pair',
      pair: metas.map((m) => m.symbol).join('/'),
      feeBps,
      feeStatus: 'known',
      feeSource,
      feeReadAtPt,
      capacities,
    });
  }
  return instances;
}

async function readEuler(ctx: ChainContext, vault: string, name: string, source: string): Promise<{ instances: LenderInstance[]; reason?: string }> {
  try {
    const assetRead = await ethCall(ctx.chain, vault, EULER_ABI, 'asset', []);
    const asset = String(assetRead.value).toLowerCase();
    const hookRead = await ethCall(ctx.chain, vault, EULER_ABI, 'hookConfig', []);
    const hook = String((hookRead.value as readonly unknown[])[0] ?? ZERO).toLowerCase();
    if (hook !== ZERO) {
      return { instances: [], reason: `hooked vault ${vault} has hook ${hook}; hook fee unknown` };
    }
    const meta = ctx.tokens.get(asset) ?? (await tokenMeta(ctx.chain, asset));
    if (meta === undefined) return { instances: [], reason: `vault asset ${asset} has no token metadata` };
    ctx.tokens.set(meta.address.toLowerCase(), meta);
    const capacities: TokenCapacity[] = [];
    for (const t of ctx.tokens.values()) {
      if (t.address.toLowerCase() !== asset) {
        capacities.push(unsupported(t.symbol, t.address, t.decimals, `EVault holds only its configured asset ${meta.symbol}`, `${source}; asset() = ${asset}`, pt(assetRead.readAt)));
        continue;
      }
      capacities.push(
        await capacityRead(ctx, t.symbol, t.address, vault, {
          method: 'balanceOf(vault)',
          decimals: t.decimals,
          source: `${name} EVault balance`,
        }),
      );
    }
    const feeSource = `${source}; whitepaper: flashLoan normally takes no fee; hookConfig() = (${hook}, 0) on ${hookRead.host} at block ${ctx.block}`;
    return {
      instances: [{
        address: vault,
        kind: 'vault',
        feeBps: 0,
        feeStatus: 'known',
        feeSource,
        feeReadAtPt: pt(hookRead.readAt),
        capacities,
      }],
    };
  } catch (err) {
    return { instances: [], reason: `${name} read FAILED: ${msg(err)}` };
  }
}

async function readChain(chain: ChainName): Promise<ChainLenderData> {
  const cfg = CONFIG[chain];
  const meta = CHAIN_META[chain];
  let block = 0;
  let host = new URL(meta.rpcUrl).host;
  let readAt = new Date();
  try {
    const head = await rpc(chain, 'eth_blockNumber', []);
    block = Number(BigInt(String(head.result)));
    host = head.host;
    readAt = head.readAt;
  } catch (err) {
    throw new Error(`${chain} head read FAILED: ${msg(err)}`);
  }
  const ctx: ChainContext = { chain, block, host, readAt, tokens: new Map(), prices: new Map() };
  const pairs = [...pairsByChain[chain].values()].sort((a, b) => a.id.localeCompare(b.id));
  // Token metadata for every token in any pair row.
  const addresses = new Set<string>();
  for (const p of pairs) {
    addresses.add(p.tokenA.address.toLowerCase());
    addresses.add(p.tokenB.address.toLowerCase());
  }
  for (const address of addresses) {
    const m = await tokenMeta(chain, address);
    if (m !== undefined) ctx.tokens.set(m.address.toLowerCase(), m);
  }
  // Live oracle prices for the notional capacity test.
  for (const m of ctx.tokens.values()) {
    try {
      const r = await ethCall(chain, ORACLE[chain], ORACLE_ABI, 'getAssetPrice', [m.address]);
      const raw = asBig(r.value);
      ctx.prices.set(m.address.toLowerCase(), raw > 0n ? Number(raw) / 1e8 : null);
    } catch {
      // strict: a failed oracle read leaves capacityUsd null, never a guessed price
      ctx.prices.set(m.address.toLowerCase(), null);
    }
  }

  const enabledProviders = cfg.configureUniversal.providers;
  const evidence = new Map(cfg.configureUniversal.providerEvidence.map((e) => [e.id, e]));
  const lenderRows: LenderChainRow[] = [];
  for (let providerId = 1; providerId <= 18; providerId += 1) {
    const rule = lenders.find((l) => l.providerId === providerId) as LenderDocRule;
    const enabledByConfig = enabledProviders.includes(providerId);
    const ev = evidence.get(providerId);
    const supportedOnChain = rule.supportedChains.includes(chain) && ev?.address !== null && ev?.address !== undefined;
    const base = {
      providerId,
      name: rule.name,
      chain,
      enabledByConfig,
      ruleStatus: rule.status,
      supportedOnChain,
      source: `config/chains/${chain}.json configureUniversal.providerEvidence id ${providerId}`,
      readAtPt: pt(readAt),
    };
    if (rule.status === 'refused') {
      lenderRows.push({ ...base, eligible: false, reason: rule.reason ?? 'refused by contract', instances: [] });
      continue;
    }
    if (rule.status === 'not_a_lender') {
      lenderRows.push({ ...base, eligible: false, reason: rule.reason ?? 'not a flash lender', instances: [] });
      continue;
    }
    if (!enabledByConfig) {
      lenderRows.push({ ...base, eligible: false, reason: `provider ${providerId} is not enabled in config/chains/${chain}.json`, instances: [] });
      continue;
    }
    if (!supportedOnChain || ev?.address === null || ev?.address === undefined) {
      lenderRows.push({ ...base, eligible: false, reason: rule.providerId === 9 ? 'no verified deployment on this chain' : `no live ${chain} deployment recorded for provider ${providerId}`, instances: [] });
      continue;
    }
    const address = ev.address;
    const source = `config/chains/${chain}.json providerEvidence id ${providerId} (${ev.note ?? 'address read'})`;
    try {
      let feeBps: number | null = null;
      let feeSource = source;
      let feeReadAtPt = pt(new Date());
      let instances: LenderInstance[] = [];
      let reason: string | undefined;
      if (providerId === 1 || providerId === 12) {
        const aave = await readAaveFamily(ctx, address, source);
        feeBps = aave.feeBps;
        feeSource = aave.feeSource;
        feeReadAtPt = aave.feeReadAtPt;
        instances = aave.instances;
      } else if (providerId === 2) {
        const vault = cfg.constructor.vault?.address ?? address;
        try {
          const c = await ethCall(chain, vault, COLLECTOR_ABI, 'getProtocolFeesCollector', []);
          const collector = String(c.value);
          if (collector.toLowerCase() === ZERO) feeBps = 0;
          else {
            const f = await ethCall(chain, collector, FEE_PCT_ABI, 'getFlashLoanFeePercentage', []);
            feeBps = Number((asBig(f.value) * 10_000n) / 10n ** 18n);
            feeReadAtPt = pt(f.readAt);
          }
          feeSource = `${source}; getProtocolFeesCollector() -> ${collector}; getFlashLoanFeePercentage() WAD on ${host} at block ${block}`;
        } catch (err) {
          // strict: the failed Balancer fee read is recorded in feeSource and fee stays null
          feeSource = `${source}; Balancer fee read FAILED: ${msg(err)}`;
        }
        instances = await readProtocolBalanceLender(ctx, vault, rule.name, { feeBps, feeSource, feeReadAtPt });
      } else if (providerId === 3) {
        const feeRead = matrix.rows.find((r) => r.id === 'P03')?.feeValue ?? '';
        feeBps = 0;
        feeReadAtPt = '2026-12-25 21:01 PST';
        feeSource = `data/lender-chain-matrix.json P03 feeRead: Morpho docs "flashFee is zero" (${feeRead.slice(0, 80)}...)`;
        instances = await readProtocolBalanceLender(ctx, address, rule.name, { feeBps, feeSource, feeReadAtPt });
      } else if (providerId === 4) {
        instances = await readPoolInstances(ctx, ['uniswap-v3'], rule.name, true);
      } else if (providerId === 6) {
        const e = await readEuler(ctx, address, rule.name, source);
        instances = e.instances;
        reason = e.reason;
        const first = instances[0];
        if (first !== undefined) {
          feeBps = first.feeBps;
          feeSource = first.feeSource;
          feeReadAtPt = first.feeReadAtPt;
        }
      } else if (providerId === 7) {
        const spark = await readAaveFamily(ctx, address, source);
        feeBps = spark.feeBps;
        feeSource = spark.feeSource;
        feeReadAtPt = spark.feeReadAtPt;
        instances = spark.instances;
      } else if (providerId === 8 || providerId === 15) {
        const factory = providerId === 8
          ? chain === 'ethereum' ? '0x5C69bEe701ef814a2B6a3EDD4B1652CB9cc5aA6f' : chain === 'base' ? '0x8909Dc15e40173Ff4699343b6eB8132c65e18eC6' : ''
          : '';
        const fixed = providerId === 8 ? 30 : 25;
        feeBps = fixed;
        const feeReadAtPt = providerId === 8 ? '2026-12-23 15:35:57 PST' : '2026-12-23 15:35:58 PST';
        feeSource = providerId === 8
          ? 'docs/canon/arbitrage.json U05-1: Uniswap V2 flash swap 30 bps LP fee, read 2026-12-23 15:35:57 PST'
          : 'docs/canon/arbitrage.json L13-1: PancakeSwap V2 fixed 25 bps trading fee, read 2026-12-23 15:35:58 PST';
        if (providerId === 15 && chain !== 'ethereum') {
          reason = 'PancakeSwap V2 provider 15 is not enabled on this chain';
        } else {
          instances = await readV2Pairs(ctx, factory, rule.name, fixed, feeSource, feeReadAtPt, providerId === 8 ? address : address);
        }
      } else if (providerId === 11) {
        const dai = ctx.tokens.get('DAI') ?? [...ctx.tokens.values()].find((t) => t.symbol === 'DAI');
        const readAtNow = pt(new Date());
        if (dai === undefined) {
          reason = 'DAI token is not in this chain token set; DssFlash is DAI-only';
          feeBps = null;
        } else {
          try {
            const m = await ethCall(chain, address, DSS_ABI, 'maxFlashLoan', [dai.address]);
            const feeRaw = await ethCall(chain, address, DSS_ABI, 'flashFee', [dai.address, 10n ** BigInt(dai.decimals)]);
            const raw = asBig(feeRaw.value);
            feeBps = raw === 0n ? 0 : Number(raw) / 1e14;
            feeReadAtPt = pt(feeRaw.readAt);
            feeSource = `${source}; maxFlashLoan(DAI) = ${asBig(m.value).toString()}; flashFee(DAI, 1e18) = ${raw.toString()} WAD on ${feeRaw.host} at block ${block}`;
            const capacities: TokenCapacity[] = [];
            for (const t of ctx.tokens.values()) {
              if (t.symbol !== 'DAI') {
                capacities.push(unsupported(t.symbol, t.address, t.decimals, 'DssFlash lends DAI only (ERC-3156 flashLoan token must be DAI)', `${source}; maxFlashLoan`, readAtNow));
              } else {
                capacities.push({
                  symbol: t.symbol,
                  token: t.address,
                  decimals: t.decimals,
                  raw: asBig(m.value).toString(),
                  capacity: round(Number(formatUnits(asBig(m.value), t.decimals)), 8),
                  capacityUsd: ctx.prices.get(t.address) === null || ctx.prices.get(t.address) === undefined ? null : round(Number(formatUnits(asBig(m.value), t.decimals)) * (ctx.prices.get(t.address) as number), 4),
                  status: 'OK',
                  source: `${source}; DssFlash.maxFlashLoan(DAI) on ${m.host} at block ${block}`,
                  readAtPt: pt(m.readAt),
                });
              }
            }
            instances = [{ address, kind: 'protocol', feeBps, feeStatus: feeBps === null ? 'unknown' : 'known', feeSource, feeReadAtPt, capacities }];
          } catch (err) {
            reason = `DssFlash read FAILED: ${msg(err)}`;
            feeSource = `${source}; DssFlash maxFlashLoan/flashFee FAILED: ${msg(err)}`;
          }
        }
      } else if (providerId === 13) {
        feeBps = 0;
        feeReadAtPt = '2026-12-25 21:01 PST';
        feeSource = 'data/lender-chain-matrix.json P13 feeRead: Balancer docs "flash loan fees disabled" (0 bps), read 2026-12-25 21:01 PST';
        instances = await readProtocolBalanceLender(ctx, address, rule.name, { feeBps, feeSource, feeReadAtPt });
      } else if (providerId === 14) {
        feeBps = 0;
        feeReadAtPt = '2026-12-25 21:01 PST';
        feeSource = 'data/lender-chain-matrix.json P14 feeRead: Uniswap flash accounting "free flash loans" (0 bps), read 2026-12-25 21:01 PST';
        instances = await readProtocolBalanceLender(ctx, address, rule.name, { feeBps, feeSource, feeReadAtPt });
      } else if (providerId === 16) {
        instances = await readPoolInstances(ctx, ['pancake-v3'], rule.name, true);
      } else if (providerId === 17) {
        feeBps = null;
        feeReadAtPt = '2026-12-25 21:01 PST';
        feeSource = 'data/lender-chain-matrix.json P17 feeRead: DODO uses the variable preview transaction fee; no fixed bps published, read 2026-12-25 21:01 PST';
        instances = await readProtocolBalanceLender(ctx, address, rule.name, { feeBps, feeSource, feeReadAtPt });
      } else if (providerId === 18) {
        try {
          const f = await ethCall(chain, address, FLUID_ABI, 'InstaFeeBPS', []);
          feeBps = Number(asBig(f.value));
          feeReadAtPt = pt(f.readAt);
          feeSource = `${source}; InstaFeeBPS() = ${feeBps} on ${f.host} at block ${block}; route 9 Aave floor from data/lender-chain-matrix.json P18`;
        } catch (err) {
          // strict: the failed Fluid fee read is recorded in feeSource and fee stays null
          feeSource = `${source}; InstaFeeBPS() FAILED: ${msg(err)}`;
        }
        instances = await readProtocolBalanceLender(ctx, address, rule.name, { feeBps, feeSource, feeReadAtPt });
      }
      const hasLiveCapacity = instances.some((inst) =>
        inst.capacities.some((c) => c.status === 'OK' && c.capacityUsd !== null && c.capacityUsd >= NOTIONAL_USD),
      );
      const hasAnyBalance = instances.some((inst) => inst.capacities.some((c) => c.status === 'OK' && (c.capacity ?? 0) > 0));
      const hasKnownFee = instances.some((inst) => inst.feeStatus === 'known' && inst.feeBps !== null);
      const eligible = reason === undefined && instances.length > 0 && hasLiveCapacity && hasKnownFee;
      let rowReason = reason;
      if (!eligible && rowReason === undefined) {
        if (!hasKnownFee) rowReason = `${rule.name} fee is not known or measured on ${chain}`;
        else if (!hasAnyBalance) rowReason = `${rule.name} holds no live balance of any pair asset on ${chain}`;
        else if (!hasLiveCapacity) rowReason = `${rule.name} holds less than the $${NOTIONAL_USD} notional of every pair asset on ${chain}`;
        else rowReason = `${rule.name} has no live read on ${chain}`;
      }
      lenderRows.push({ ...base, eligible, ...(rowReason === undefined ? {} : { reason: rowReason }), instances, source, readAtPt: pt(readAt) });
    } catch (err) {
      lenderRows.push({ ...base, eligible: false, reason: `live read FAILED: ${msg(err)}`, instances: [] });
    }
  }

  const byVenue: Record<string, number> = {};
  for (const p of pairs) byVenue[p.venue] = (byVenue[p.venue] ?? 0) + 1;
  const eligibleRows = lenderRows.filter((r) => r.eligible);
  const chainData: ChainLenderData = {
    chain,
    chainId: meta.chainId,
    block,
    host,
    readAtPt: pt(readAt),
    enabledProviders,
    pairCount: pairs.length,
    lenderRows,
    pairs,
    counts: {
      pairs: pairs.length,
      byVenue,
      lendersEligible: eligibleRows.length,
      lenderNamesEligible: eligibleRows.map((r) => `${r.providerId}:${r.name}`),
      lendersRejected: lenderRows.length - eligibleRows.length,
    },
  };
  return chainData;
}

async function main(): Promise<void> {
  const chains = {} as Record<ChainName, ChainLenderData>;
  for (const chain of LENDER_CHAINS) {
    console.error(`scanning ${chain} ...`);
    chains[chain] = await readChain(chain);
  }
  // Scan counts and worked example: ethereum WETH/USDC 0.05% pool.
  const countsByChain = {} as LenderPairData['scan']['countsByChain'];
  const countsByLender: Record<string, { name: string; eligiblePairs: number; rejectedPairs: number }> = {};
  let combinationsEvaluated = 0;
  let combinationsEligible = 0;
  let combinationsRejected = 0;
  for (const chain of LENDER_CHAINS) {
    const c = chains[chain];
    const venues = new Set(c.pairs.map((p) => `${p.venue}|${p.venueKind}`));
    const eligibleLenderIds = new Set<number>();
    for (const p of c.pairs) {
      for (const scan of scanPair(p, c, NOTIONAL_USD)) {
        combinationsEvaluated += 1;
        for (const cand of scan.candidates) {
          combinationsEligible += 1;
          eligibleLenderIds.add(cand.providerId);
          const key = String(cand.providerId);
          countsByLender[key] ??= { name: cand.name, eligiblePairs: 0, rejectedPairs: 0 };
          countsByLender[key].eligiblePairs += 1;
        }
        for (const rej of scan.rejected) {
          combinationsRejected += 1;
          const key = String(rej.providerId);
          countsByLender[key] ??= { name: rej.name, eligiblePairs: 0, rejectedPairs: 0 };
          countsByLender[key].rejectedPairs += 1;
        }
      }
    }
    countsByChain[chain] = { pairs: c.pairs.length, venues: venues.size, lenders: eligibleLenderIds.size };
  }
  const eth = chains.ethereum;
  const examplePair =
    eth.pairs.find((p) => p.pair === 'WETH/USDC' && p.venueKind === 'uniswap-v3' && p.feeBps === 5) ??
    eth.pairs.find((p) => p.pair === 'WETH/USDC') ??
    eth.pairs[0];
  if (examplePair === undefined) throw new Error('ethereum has no pair for the worked example');
  const workedExample: WorkedExample = {
    chain: 'ethereum',
    pair: examplePair,
    notionalUsd: NOTIONAL_USD,
    directions: scanPair(examplePair, eth, NOTIONAL_USD),
  };

  const generatedAt = pt(new Date());
  const data: LenderPairData = {
    schema: 'lender-pair-rules/v1',
    generatedAtPt: generatedAt,
    readOnly: true,
    source: `npx tsx scripts/lender-pair-scan.ts: read-only eth_call/eth_blockNumber at latest block per chain; pair rows from data/venue-matrix-2026-12-28.json, data/ethereum-venue-fees-2026-12-21.json, data/arbitrum-venue-fees-2026-12-21.json and data/base-venues.json; lender rules from docs via data/lender-chain-matrix.json and data/flash-lender-charts.json; generated ${generatedAt}`,
    lenders,
    chains,
    scan: {
      notionalUsd: NOTIONAL_USD,
      directions: 2,
      pairRowsScanned: LENDER_CHAINS.reduce((n, c) => n + chains[c].pairs.length, 0) * 2,
      combinationsEvaluated,
      combinationsEligible,
      combinationsRejected,
      countsByChain,
      countsByLender,
      workedExample,
    },
  };
  const cfg = { ethereum: CONFIG.ethereum, base: CONFIG.base, arbitrum: CONFIG.arbitrum };
  const failures = validateLenderPairData(data, readFileSync('contracts/FlashLiquidator.sol', 'utf8'), cfg);
  if (failures.length > 0) {
    for (const f of failures) console.error(`VALIDATION FAILED: ${f}`);
    process.exit(1);
  }
  writeFileSync(OUT, `${JSON.stringify(data, null, 2)}\n`);
  console.error(`wrote ${OUT}`);
  for (const chain of LENDER_CHAINS) {
    const c = chains[chain];
    console.log(`${chain}: pairs=${c.pairs.length} venues=${countsByChain[chain].venues} eligibleLenders=${c.counts.lendersEligible} [${c.counts.lenderNamesEligible.join(', ')}]`);
  }
  console.log(`scan: ${data.scan.pairRowsScanned} pair-directions, ${combinationsEvaluated} combinations, eligible=${combinationsEligible}, rejected=${combinationsRejected}`);
  for (const scan of workedExample.directions) {
    console.log(`worked ${scan.pair} ${scan.direction} debt=${scan.debtSymbol}: ${scan.candidates.map((c) => `${c.name}@${c.feeBps}bps`).join(', ') || 'none'}`);
  }
  void decodeFunctionData;
}

void main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
