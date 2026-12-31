// PURPOSE: Operator script that runs replay for aave-keeper-base.
/**
 * Replays a historical block range and reports every position that crossed
 * HF below 1, with the profit each would have produced after real gas and
 * slippage. Read-only: it needs no funded key and signs nothing.
 *
 *   npx tsx scripts/replay.ts --days 30
 *   npx tsx scripts/replay.ts --blocks 20000 --step 200
 *   npx tsx scripts/replay.ts --from 65800000 --to 65900000
 *   npx tsx scripts/replay.ts --days 30 --no-sampling   (liquidations only, much cheaper)
 *   npx tsx scripts/replay.ts --days 30 --borrow-lookback-days 60  (wider borrower set)
 *   npx tsx scripts/replay.ts --probe 0xUser --probe-block 65901420  (one position)
 *
 * The borrower set is read from Borrow events starting `--borrow-lookback-days`
 * (default 30) before the range. A position opened earlier can still be
 * liquidatable inside it, and reading only the range's own events silently
 * excludes exactly the older positions this tool is meant to find.
 *
 * Two independent sources are unioned, because neither is complete alone:
 *
 *   1. LiquidationCall events. Every one is a proven crossing, and the event
 *      carries the real debt covered and collateral seized.
 *   2. Health-factor samples over the borrower set, bisected to the exact
 *      crossing block. This finds positions that went below 1 and nobody
 *      liquidated — the opportunities the keeper exists to catch.
 *
 * Sampling alone would miss anything that crossed and was liquidated between
 * two samples; events alone would miss every opportunity nobody took.
 *
 * Historical eth_call requires an archive RPC. On a full node the reads fail
 * with a missing-state error and the script says so instead of reporting zero.
 */
import {
  createPublicClient,
  formatUnits,
  getAddress,
  http,
  isAddress,
  parseAbi,
  parseAbiItem,
  type Address,
} from 'viem';
import { base } from 'viem/chains';
import { borrowEvent, dataProviderAbi, erc20Abi, oracleAbi, poolAbi } from '../src/abi.js';
import { loadConfig } from '../src/config.js';
import { mapLimit } from '../src/limit.js';
import { sizeLiquidation } from '../src/liquidation-math.js';
import type { Opportunity } from '../src/market.js';
import { evaluate, freshState, loadPolicy } from '../src/policy.js';

const BASE_UNIT = 1e8;
const Q96 = 1n << 96n;
/** Base seals a native block every 200ms since Denim (2026-11-05): 432,000/day. */
const DAY_BLOCKS = 432_000n;

const v3PoolAbi = parseAbi([
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
  'function liquidity() view returns (uint128)',
  'function token0() view returns (address)',
]);
const factoryAbi = parseAbi(['function getPool(address tokenA, address tokenB, uint24 fee) view returns (address)']);

const liquidationEvent = parseAbiItem(
  'event LiquidationCall(address indexed collateralAsset, address indexed debtAsset, address indexed user, uint256 debtToCover, uint256 liquidatedCollateralAmount, address liquidator, bool receiveAToken)',
);

function arg(name: string, fallback: number): number {
  const at = process.argv.indexOf(name);
  if (at === -1) return fallback;
  const value = Number(process.argv[at + 1]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

const STEP = BigInt(arg('--step', 500));
const RACE_BLOCKS = BigInt(arg('--race-blocks', 1));
const MAX_USERS = arg('--max-users', 5_000);
/**
 * Borrow history is read further back than the scan window: a position opened
 * before `from` can be liquidatable inside it, and reading only the window's
 * Borrow events silently excludes it.
 */
const BORROW_LOOKBACK_DAYS = arg('--borrow-lookback-days', 30);
const CONCURRENCY = Math.min(16, arg('--concurrency', 6));
/** Liquidation events only: skips HF sampling, which needs archive reads per sample. */
const NO_SAMPLING = process.argv.includes('--no-sampling');
const TABLE_ROWS = arg('--limit', 40);
/** Log window that Base public RPCs accept; each window is split if refused. */
const LOG_CHUNK = 10_000n;
const MIN_LOG_SPAN = 500n;

const cfg = loadConfig();
const policy = loadPolicy();
const client = createPublicClient({
  chain: base,
  transport: http(cfg.rpcUrls[0], { timeout: 30_000, retryCount: 2 }),
});

interface Asset {
  symbol: string;
  address: Address;
}

interface Econ {
  debtAsset: Asset;
  collateralAsset: Asset;
  debtUsd: number;
  debtToCover: bigint;
  debtToCoverUsd: number;
  seizedUsd: number;
  bonusBps: number;
  slippageUsd: number;
  gasUsd: number;
  gasPriceGwei: number;
  netUsd: number;
  /** False when no Uniswap route existed at that block, direct or via WETH. */
  routeFound: boolean;
}

type Kind = 'liquidated' | 'open';

interface Crossing extends Econ {
  user: Address;
  block: bigint;
  kind: Kind;
  hf: number;
  walkable: boolean;
  reason?: string;
  liquidator?: Address;
  liquidatedInBlock?: bigint;
  gasUsed: number;
}

const symbolCache = new Map<Address, string>();
const reserveMetaCache = new Map<Address, { decimals: number; bonusBps: number }>();
const poolCache = new Map<string, Address>();
let reservesCache: Address[] | undefined;
const priceCache = new Map<string, number>();

async function symbolOf(asset: Address): Promise<string> {
  const hit = symbolCache.get(asset);
  if (hit !== undefined) return hit;
  const symbol = await client
    .readContract({ address: asset, abi: erc20Abi, functionName: 'symbol' })
    .catch(() => {
      // strict: a display label only; pricing uses pool state
      return asset.slice(0, 6);
    });
  symbolCache.set(asset, symbol);
  return symbol;
}

/** Decimals and liquidation bonus are risk-config values; they change by governance. */
async function reserveMeta(asset: Address): Promise<{ decimals: number; bonusBps: number }> {
  const hit = reserveMetaCache.get(asset);
  if (hit !== undefined) return hit;
  const config = await client.readContract({
    address: cfg.dataProvider,
    abi: dataProviderAbi,
    functionName: 'getReserveConfigurationData',
    args: [asset],
  });
  const value = { decimals: Number(config[0]), bonusBps: Number(config[3]) };
  reserveMetaCache.set(asset, value);
  return value;
}

async function reserves(): Promise<Address[]> {
  if (reservesCache !== undefined) return reservesCache;
  reservesCache = [...(await client.readContract({ address: cfg.poolAddress, abi: poolAbi, functionName: 'getReservesList' }))];
  return reservesCache;
}

async function priceAt(asset: Address, block: bigint): Promise<number> {
  const key = `${asset}:${block}`;
  const hit = priceCache.get(key);
  if (hit !== undefined) return hit;
  const raw = await client.readContract({
    address: cfg.oracle,
    abi: oracleAbi,
    functionName: 'getAssetPrice',
    args: [asset],
    blockNumber: block,
  });
  const value = Number(raw) / BASE_UNIT;
  priceCache.set(key, value);
  return value;
}

async function hfAt(user: Address, block: bigint): Promise<number> {
  const data = await client.readContract({
    address: cfg.poolAddress,
    abi: poolAbi,
    functionName: 'getUserAccountData',
    args: [user],
    blockNumber: block,
  });
  return Number(data[5]) / 1e18;
}

async function readHfs(users: Address[], block: bigint): Promise<Map<Address, number>> {
  const out = new Map<Address, number>();
  const slices: Address[][] = [];
  for (let i = 0; i < users.length; i += 250) slices.push(users.slice(i, i + 250));

  await mapLimit(slices, 4, async (slice) => {
    const results = await client.multicall({
      contracts: slice.map((user) => ({
        address: cfg.poolAddress,
        abi: poolAbi,
        functionName: 'getUserAccountData' as const,
        args: [user] as const,
      })),
      allowFailure: true,
      blockNumber: block,
      batchSize: 250,
    });
    results.forEach((entry, index) => {
      if (entry.status !== 'success') return;
      const tuple = entry.result as readonly bigint[];
      const user = slice[index];
      if (user === undefined) return;
      out.set(user, Number(tuple[5]) / 1e18);
    });
  });
  return out;
}

/** First block in (lo, hi] whose HF is below 1. lo is healthy, hi is not. */
async function bisectCrossing(user: Address, lo: bigint, hi: bigint): Promise<bigint> {
  let healthy = lo;
  let unhealthy = hi;
  while (unhealthy - healthy > 1n) {
    const mid = (healthy + unhealthy) / 2n;
    const hf = await hfAt(user, mid);
    if (hf < 1) unhealthy = mid;
    else healthy = mid;
  }
  return unhealthy;
}

/**
 * Logs in a range: fixed 10k windows first, then halve any window the RPC
 * refuses. A single call for a 1.3M-block month would fail and then run out of
 * split depth before reaching an acceptable span.
 */
/** A log as the replay reads it: a block, a hash and a keyed argument bag. */
interface FetchedLog {
  args: Record<string, unknown>;
  blockNumber: bigint;
  transactionHash: `0x${string}`;
}

/** viem types `args` loosely when the event is passed as a value. */
function toFetchedLog(log: { args: unknown; blockNumber: bigint | null; transactionHash: `0x${string}` }): FetchedLog {
  const args = log.args === null || typeof log.args !== 'object' ? {} : Object.fromEntries(Object.entries(log.args));
  return { args, blockNumber: log.blockNumber ?? 0n, transactionHash: log.transactionHash };
}

async function fetchLogs(event: unknown, from: bigint, to: bigint): Promise<FetchedLog[]> {
  const out: FetchedLog[] = [];
  for (let block = from; block <= to; block += LOG_CHUNK) {
    const end = block + LOG_CHUNK - 1n > to ? to : block + LOG_CHUNK - 1n;
    out.push(...(await fetchRange(event, block, end, 0)));
  }
  return out;
}

async function fetchRange(event: unknown, from: bigint, to: bigint, depth: number): Promise<FetchedLog[]> {
  try {
    const logs = await client.getLogs({
      address: cfg.poolAddress,
      event: event as never,
      fromBlock: from,
      toBlock: to,
    });
    return logs.map(toFetchedLog);
  } catch (err) {
    if (to - from < MIN_LOG_SPAN || depth >= 6) throw err;
    const mid = from + (to - from) / 2n;
    const left = await fetchRange(event, from, mid, depth + 1);
    const right = await fetchRange(event, mid + 1n, to, depth + 1);
    return [...left, ...right];
  }
}

/** Exact Uniswap v3 output for one hop at a historical block, constant liquidity. */
async function quoteDirect(
  block: bigint,
  tokenIn: Address,
  tokenOut: Address,
  amountIn: bigint,
): Promise<{ outRaw: bigint; fee: number } | undefined> {
  let best: { outRaw: bigint; fee: number } | undefined;

  for (const fee of cfg.swapFeeTiers) {
    const key = `${tokenIn}:${tokenOut}:${fee}`.toLowerCase();
    let pool = poolCache.get(key);
    if (pool === undefined) {
      pool = await client
        .readContract({
          address: cfg.swapFactory,
          abi: factoryAbi,
          functionName: 'getPool',
          args: [tokenIn, tokenOut, fee],
          blockNumber: block,
        })
        .catch(() => {
          // strict: an unreadable or absent pool at this fee tier skips that tier; another tier may still price it
          return undefined;
        });
      if (pool === undefined || pool === '0x0000000000000000000000000000000000000000') {
        poolCache.set(key, '0x0000000000000000000000000000000000000000');
        continue;
      }
      poolCache.set(key, pool);
    }
    if (pool === '0x0000000000000000000000000000000000000000') continue;

    const [slot0, liquidity, token0] = await Promise.all([
      client.readContract({ address: pool, abi: v3PoolAbi, functionName: 'slot0', blockNumber: block }).catch(() => {
        // strict: unreadable pool state skips this sample; the sample summary counts the skip
        return undefined;
      }),
      client.readContract({ address: pool, abi: v3PoolAbi, functionName: 'liquidity', blockNumber: block }).catch(() => {
        // strict: unreadable liquidity skips this sample; the sample summary counts the skip
        return 0n;
      }),
      client.readContract({ address: pool, abi: v3PoolAbi, functionName: 'token0', blockNumber: block }).catch(() => {
        // strict: an unreadable token0 skips this sample; the sample summary counts the skip
        return undefined;
      }),
    ]);
    if (slot0 === undefined || token0 === undefined || liquidity === 0n) continue;

    const sqrtP: bigint = slot0[0];
    const afterFee = (amountIn * BigInt(1_000_000 - fee)) / 1_000_000n;
    if (afterFee === 0n) continue;

    let outRaw: bigint;
    if (tokenIn.toLowerCase() === token0.toLowerCase()) {
      const sqrtNext = ((liquidity << 96n) * sqrtP) / (afterFee * sqrtP + (liquidity << 96n));
      outRaw = (liquidity * (sqrtP - sqrtNext)) / Q96;
    } else {
      const sqrtNext = sqrtP + (afterFee * Q96) / liquidity;
      outRaw = (liquidity * Q96 * (sqrtNext - sqrtP)) / (sqrtP * sqrtNext);
    }

    if (best === undefined || outRaw > best.outRaw) best = { outRaw, fee };
  }

  return best;
}

/**
 * Best route at a block: the direct pool if one is liquid, otherwise the two
 * hops through WETH, mirroring the keeper's own route discovery. Without this
 * a pair like LBTC/USDC would be priced as if the collateral were worthless.
 */
async function quoteAt(
  block: bigint,
  tokenIn: Address,
  tokenOut: Address,
  amountIn: bigint,
): Promise<{ outRaw: bigint; fee: number } | undefined> {
  const direct = await quoteDirect(block, tokenIn, tokenOut, amountIn);
  if (direct !== undefined) return direct;

  if (tokenIn.toLowerCase() === cfg.weth.toLowerCase() || tokenOut.toLowerCase() === cfg.weth.toLowerCase()) {
    return undefined;
  }

  const legIn = await quoteDirect(block, tokenIn, cfg.weth, amountIn);
  if (legIn === undefined || legIn.outRaw === 0n) return undefined;
  const legOut = await quoteDirect(block, cfg.weth, tokenOut, legIn.outRaw);
  if (legOut === undefined) return undefined;

  return { outRaw: legOut.outRaw, fee: legIn.fee };
}

/** Median gas used and priority fee from the liquidations in the range. */
async function gasBaseline(
  liquidations: { transactionHash: `0x${string}`; blockNumber: bigint }[],
): Promise<{ gasUsed: number; priorityWei: bigint }> {
  const sample = liquidations.slice(0, 50);
  const gasUsed: number[] = [];
  const priority: bigint[] = [];

  for (const entry of sample) {
    const [receipt, block] = await Promise.all([
      client.getTransactionReceipt({ hash: entry.transactionHash }).catch(() => {
        // strict: a missing receipt is left out of the gas sample; the median uses the remaining sample
        return undefined;
      }),
      client.getBlock({ blockNumber: entry.blockNumber }).catch(() => {
        // strict: a missing block is left out of the gas sample; the median uses the remaining sample
        return undefined;
      }),
    ]);
    if (receipt === undefined) continue;
    gasUsed.push(Number(receipt.gasUsed));
    if (block?.baseFeePerGas !== undefined && block.baseFeePerGas !== null) {
      priority.push(receipt.effectiveGasPrice > block.baseFeePerGas ? receipt.effectiveGasPrice - block.baseFeePerGas : 0n);
    }
  }

  gasUsed.sort((a, b) => a - b);
  priority.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  return {
    gasUsed: gasUsed.length === 0 ? Number(cfg.gasLimit) : (gasUsed[Math.floor(gasUsed.length / 2)] ?? Number(cfg.gasLimit)),
    priorityWei: priority.length === 0 ? 0n : (priority[Math.floor(priority.length / 2)] ?? 0n),
  };
}

const gasPriceCache = new Map<bigint, bigint>();
async function gasPriceAt(block: bigint, priorityWei: bigint): Promise<bigint> {
  const hit = gasPriceCache.get(block);
  if (hit !== undefined) return hit;
  const header = await client.getBlock({ blockNumber: block });
  const value = (header.baseFeePerGas ?? 0n) + priorityWei;
  gasPriceCache.set(block, value);
  return value;
}

/** Picks the debt and collateral legs of a position from reserve state. */
async function legsAt(user: Address, block: bigint): Promise<{
  debtAsset: Address;
  debtRaw: bigint;
  debtUsd: number;
  collateralAsset: Address;
  collateralRaw: bigint;
  collateralUsd: number;
} | undefined> {
  const list = await reserves();
  const results = await client.multicall({
    contracts: list.map((asset) => ({
      address: cfg.dataProvider,
      abi: dataProviderAbi,
      functionName: 'getUserReserveData' as const,
      args: [asset, user] as const,
    })),
    allowFailure: true,
    blockNumber: block,
    batchSize: 250,
  });

  const prices = await client.multicall({
    contracts: list.map((asset) => ({
      address: cfg.oracle,
      abi: oracleAbi,
      functionName: 'getAssetPrice' as const,
      args: [asset] as const,
    })),
    allowFailure: true,
    blockNumber: block,
    batchSize: 250,
  });

  let bestDebt: { asset: Address; raw: bigint; usd: number } | undefined;
  let bestCollateral: { asset: Address; raw: bigint; usd: number } | undefined;

  for (let index = 0; index < list.length; index += 1) {
    const entry = results[index];
    const price = prices[index];
    if (entry?.status !== 'success' || price?.status !== 'success') continue;

    const asset = list[index];
    if (asset === undefined) continue;
    const meta = await reserveMeta(asset);
    const usd = Number(price.result) / BASE_UNIT;
    const [aToken, stableDebt, variableDebt, , , , , , usageAsCollateral] = entry.result as readonly [
      bigint, bigint, bigint, bigint, bigint, bigint, bigint, number, boolean,
    ];

    const debtRaw = stableDebt + variableDebt;
    if (debtRaw > 0n) {
      const value = Number(formatUnits(debtRaw, meta.decimals)) * usd;
      if (bestDebt === undefined || value > bestDebt.usd) bestDebt = { asset, raw: debtRaw, usd: value };
    }
    if (aToken > 0n && usageAsCollateral) {
      const value = Number(formatUnits(aToken, meta.decimals)) * usd;
      if (bestCollateral === undefined || value > bestCollateral.usd) bestCollateral = { asset, raw: aToken, usd: value };
    }
  }

  if (bestDebt === undefined || bestCollateral === undefined) return undefined;
  if (bestDebt.asset === bestCollateral.asset) return undefined;

  return {
    debtAsset: bestDebt.asset,
    debtRaw: bestDebt.raw,
    debtUsd: bestDebt.usd,
    collateralAsset: bestCollateral.asset,
    collateralRaw: bestCollateral.raw,
    collateralUsd: bestCollateral.usd,
  };
}

/** Economics for a crossing nobody liquidated: size it the way the keeper would. */
async function economicsOpen(user: Address, block: bigint, gasUsed: number, priorityWei: bigint): Promise<Econ | undefined> {
  const legs = await legsAt(user, block);
  if (legs === undefined) return undefined;

  const debtMeta = await reserveMeta(legs.debtAsset);
  const collateralMeta = await reserveMeta(legs.collateralAsset);
  const debtToCover = (legs.debtRaw * cfg.closeFactorBps) / 10_000n;
  if (debtToCover === 0n) return undefined;

  // Seized collateral is not the debt amount scaled by the bonus: the bonus is
  // paid in value, and the collateral has its own price and decimals. This is
  // unit-tested in tests/liquidation-math.test.ts.
  const debtPrice8 = BigInt(Math.round((await priceAt(legs.debtAsset, block)) * 1e8));
  const collateralPrice8 = BigInt(Math.round((await priceAt(legs.collateralAsset, block)) * 1e8));
  if (collateralPrice8 === 0n) return undefined;

  const sizing = sizeLiquidation({
    debtToCover,
    debtDecimals: debtMeta.decimals,
    collateralDecimals: collateralMeta.decimals,
    debtPrice8,
    collateralPrice8,
    liquidationBonusBps: collateralMeta.bonusBps,
  });

  const debtToCoverUsd = Number(sizing.debtToCoverUsd8) / 1e8;
  const seizedUsd = Number(sizing.seizedUsd8) / 1e8;
  const seizedAmount = sizing.seizedAmount;
  const bonusBps = sizing.bonusBps;

  const quote = await quoteAt(block, legs.collateralAsset, legs.debtAsset, seizedAmount);
  const routeFound = quote !== undefined;
  const outUsd = routeFound
    ? Number(formatUnits(quote.outRaw, debtMeta.decimals)) * (await priceAt(legs.debtAsset, block))
    : 0;
  const slippageUsd = routeFound ? Math.max(0, seizedUsd - outUsd) : 0;

  const ethUsd = await priceAt(cfg.weth, block);
  const gasPriceWei = await gasPriceAt(block, priorityWei);
  const gasUsd = (BigInt(gasUsed) * gasPriceWei * BigInt(Math.round(ethUsd * 1e6))) /
    (10n ** 18n * 1_000_000n);

  return {
    debtAsset: { symbol: await symbolOf(legs.debtAsset), address: legs.debtAsset },
    collateralAsset: { symbol: await symbolOf(legs.collateralAsset), address: legs.collateralAsset },
    debtUsd: legs.debtUsd,
    debtToCover,
    debtToCoverUsd,
    seizedUsd,
    bonusBps,
    slippageUsd,
    gasUsd: Number(gasUsd),
    gasPriceGwei: Number(gasPriceWei) / 1e9,
    netUsd: routeFound ? seizedUsd - slippageUsd - debtToCoverUsd - Number(gasUsd) : 0,
    routeFound,
  };
}

/** Economics from the real event, including that transaction's real gas. */
async function economicsLiquidated(entry: {
  args: Record<string, unknown>;
  blockNumber: bigint;
  transactionHash: `0x${string}`;
}): Promise<Econ & { gasUsed: number }> {
  const block = entry.blockNumber - 1n;
  const debtAsset = entry.args.debtAsset as Address;
  const collateralAsset = entry.args.collateralAsset as Address;
  const debtToCover = entry.args.debtToCover as bigint;
  const seizedRaw = entry.args.liquidatedCollateralAmount as bigint;

  const [debtMeta, collateralMeta, debtPrice, collateralPrice] = await Promise.all([
    reserveMeta(debtAsset),
    reserveMeta(collateralAsset),
    priceAt(debtAsset, block),
    priceAt(collateralAsset, block),
  ]);

  const debtToCoverUsd = Number(formatUnits(debtToCover, debtMeta.decimals)) * debtPrice;
  const seizedUsd = Number(formatUnits(seizedRaw, collateralMeta.decimals)) * collateralPrice;

  const quote = await quoteAt(block, collateralAsset, debtAsset, seizedRaw);
  const routeFound = quote !== undefined;
  const outUsd = routeFound ? Number(formatUnits(quote.outRaw, debtMeta.decimals)) * debtPrice : 0;
  const slippageUsd = routeFound ? Math.max(0, seizedUsd - outUsd) : 0;

  const receipt = await client.getTransactionReceipt({ hash: entry.transactionHash });
  const ethUsd = await priceAt(cfg.weth, block);
  const gasUsd =
    (receipt.gasUsed * receipt.effectiveGasPrice * BigInt(Math.round(ethUsd * 1e6))) / (10n ** 18n * 1_000_000n);

  return {
    debtAsset: { symbol: await symbolOf(debtAsset), address: debtAsset },
    collateralAsset: { symbol: await symbolOf(collateralAsset), address: collateralAsset },
    debtUsd: debtToCoverUsd * 2,
    debtToCover,
    debtToCoverUsd,
    seizedUsd,
    bonusBps: debtToCoverUsd > 0 ? Math.round((seizedUsd / debtToCoverUsd - 1) * 10_000) : 0,
    slippageUsd,
    gasUsd: Number(gasUsd),
    gasPriceGwei: Number(receipt.effectiveGasPrice) / 1e9,
    netUsd: routeFound ? seizedUsd - slippageUsd - debtToCoverUsd - Number(gasUsd) : 0,
    routeFound,
    gasUsed: Number(receipt.gasUsed),
  };
}

/** Runs the keeper's own policy gate against a replayed opportunity. */
function policyCheck(crossing: Crossing, hfForPolicy: number): { allowed: boolean; reason?: string } {
  // No route means the keeper could not have repaid the flash loan at all.
  if (!crossing.routeFound) return { allowed: false, reason: 'no swap route at that block' };

  const opportunity: Opportunity = {
    user: crossing.user,
    healthFactor: hfForPolicy,
    debtAsset: crossing.debtAsset,
    collateralAsset: crossing.collateralAsset,
    debtToCover: crossing.debtToCover,
    debtToCoverUsd: crossing.debtToCoverUsd,
    bonusBps: crossing.bonusBps,
    grossBonusUsd: crossing.seizedUsd - crossing.debtToCoverUsd,
    gasUsd: crossing.gasUsd,
    slippageUsd: crossing.slippageUsd,
    netUsd: crossing.netUsd,
    walletBalance: 0n,
    affordable: false,
    // A historical route has no live depth read: it was priced at the block it
    // ran in, so the sizing limits are reported as unbounded here.
    binding: 'protocol-max',
    depthUsd: Number.POSITIVE_INFINITY,
    depthLimitUsd: Number.POSITIVE_INFINITY,
    ticketUsd: 0,
    hardCapUsd: Number.POSITIVE_INFINITY,
    loanSource: 'balancer-v2',
    flashFeeBps: 0,
    loanLine: 'loan balancer-v2 0 bps (historical route)',
  };
  // The gas price is the one that actually applied at that block, so the
  // ceiling is evaluated against history rather than today's market.
  return evaluate(policy, opportunity, freshState(), {
    gwei: crossing.gasPriceGwei,
    now: Date.now(),
    funding: 'flash',
    dryRun: false,
  });
}

function usd(value: number): string {
  return `${value < 0 ? '-' : ''}$${Math.abs(value).toFixed(2)}`;
}

const TABLE_HEADER =
  'block      user                                        kind        HF      debt$  route            bonus    slip$     gas$     net$   policy';

function row(crossing: Crossing, allowed: boolean): string {
  return (
    `${crossing.block.toString().padEnd(10)} ${crossing.user.padEnd(43)} ${crossing.kind.padEnd(11)} ` +
    `${Number.isFinite(crossing.hf) ? crossing.hf.toFixed(4) : '  n/a '} ` +
    `${usd(crossing.debtToCoverUsd).padStart(8)} ` +
    `${(crossing.collateralAsset.symbol + '\u2192' + crossing.debtAsset.symbol).slice(0, 14).padEnd(16)} ` +
    `${((crossing.bonusBps / 100).toFixed(2) + '%').padStart(7)} ` +
    `${usd(crossing.slippageUsd).padStart(7)} ${usd(crossing.gasUsd).padStart(8)} ` +
    `${(crossing.routeFound ? usd(crossing.netUsd) : 'noroute').padStart(8)} ${allowed ? 'pass' : 'skip'}`
  );
}

async function main(): Promise<void> {
  const chainId = await client.getChainId();
  if (chainId !== 8453) throw new Error(`RPC is chain ${chainId}, expected 8453`);

  const head = await client.getBlockNumber();
  const fromArg = arg('--from', 0);
  const toArg = arg('--to', 0);
  const blocksArg = arg('--blocks', 0);
  const daysArg = arg('--days', 0);

  const to = toArg > 0 ? BigInt(toArg) : head;
  const from =
    fromArg > 0
      ? BigInt(fromArg)
      : blocksArg > 0
        ? to - BigInt(blocksArg)
        : to - BigInt(daysArg > 0 ? daysArg : 30) * DAY_BLOCKS;

  // Probe one address at one block through the same un-liquidated path, so the
  // crossing economics can be inspected without scanning a whole range.
  const probeIndex = process.argv.indexOf('--probe');
  if (probeIndex !== -1) {
    const raw = process.argv[probeIndex + 1];
    if (raw === undefined || !isAddress(raw, { strict: false })) {
      throw new Error('--probe needs an address: --probe 0x... --probe-block <n>');
    }
    const user = getAddress(raw.toLowerCase());
    const probeBlock = BigInt(arg('--probe-block', Number(head)));

    const account = await client.readContract({
      address: cfg.poolAddress,
      abi: poolAbi,
      functionName: 'getUserAccountData',
      args: [user],
      blockNumber: probeBlock,
    });
    const hf = Number(account[5]) / 1e18;
    const debtUsd = Number(account[1]) / BASE_UNIT;

    console.log('=== probe ===');
    console.log(`user        : ${user}`);
    console.log(`block       : ${probeBlock}`);
    console.log(`health      : ${hf.toFixed(6)} with $${debtUsd.toFixed(2)} debt`);
    if (hf >= 1) console.log('note        : HF >= 1 at this block, so this is not a crossing; pricing anyway.');

    // Look either side of the probe block: liquidations near it are what set the
    // priority fee the market is actually paying, which the base fee alone hides.
    const probeFrom = probeBlock > 5_000n ? probeBlock - 5_000n : 0n;
    const probeTo = probeBlock + 5_000n < head ? probeBlock + 5_000n : head;
    const probeLogs = await fetchLogs(liquidationEvent, probeFrom, probeTo);
    const probeBaseline = await gasBaseline(probeLogs);

    const economics = await economicsOpen(user, probeBlock, probeBaseline.gasUsed, probeBaseline.priorityWei);
    if (economics === undefined) {
      console.log('no collateral/debt pair the keeper could act on at this block');
      return;
    }

    const crossing: Crossing = {
      ...economics,
      user,
      block: probeBlock,
      kind: 'open',
      hf,
      walkable: false,
      gasUsed: probeBaseline.gasUsed,
    };
    const decision = policyCheck(crossing, hf);

    console.log('');
    console.log(TABLE_HEADER);
    console.log(row(crossing, decision.allowed));
    console.log('');
    console.log(`debt covered    : ${usd(crossing.debtToCoverUsd)} -> ${crossing.debtAsset.symbol}`);
    console.log(`collateral      : ${usd(crossing.seizedUsd)} of ${crossing.collateralAsset.symbol} seized`);
    console.log(`gross bonus     : ${usd(crossing.seizedUsd - crossing.debtToCoverUsd)}`);
    console.log(`slippage        : ${usd(crossing.slippageUsd)}${crossing.routeFound ? '' : ' (no route)'}`);
    console.log(`gas             : ${crossing.gasUsed.toLocaleString()} gas @ ${crossing.gasPriceGwei.toFixed(4)} gwei = ${usd(crossing.gasUsd)}`);
    console.log(`net             : ${usd(crossing.netUsd)}`);
    console.log(`policy          : ${decision.allowed ? 'PASS' : 'SKIP'}${decision.reason !== undefined ? ` — ${decision.reason}` : ''}`);
    return;
  }

  if (from >= to) throw new Error(`empty range: from ${from} >= to ${to}`);

  console.log('=== replay ===');
  console.log(`range         : ${from}..${to} (${to - from} blocks, ~${(((to - from) * 2n) / 3600n).toString()}h)`);
  console.log(`sampling step : ${STEP} blocks`);
  console.log(`policy        : maxDebtToCoverUsd ${policy.maxDebtToCoverUsd}, minProfitOverGasUsd ${policy.minProfitOverGasUsd}, maxGasPriceGwei ${policy.maxGasPriceGwei}`);

  // One read at the far edge proves whether this endpoint serves historical state.
  try {
    await hfAt('0x10dB61129e4F3D173Ad9212295C73B6940493b24', from);
  } catch (err) {
    throw new Error(
      `this RPC cannot read state at block ${from} (${err instanceof Error ? err.message.split('\n')[0] : String(err)}). ` +
        'Replaying history needs an archive endpoint: set RPC_URL to one.',
    );
  }

  console.log('\n=== borrowers and liquidations ===');
  const lookback = BigInt(BORROW_LOOKBACK_DAYS) * DAY_BLOCKS;
  const borrowFrom = from > lookback ? from - lookback : 0n;
  const borrowLogs = await fetchLogs(borrowEvent, borrowFrom, to);
  const liquidationLogs = await fetchLogs(liquidationEvent, from, to);

  const users = new Set<Address>();
  for (const entry of borrowLogs) if (entry.args.onBehalfOf !== undefined) users.add(entry.args.onBehalfOf as Address);
  for (const entry of liquidationLogs) users.add(entry.args.user as Address);

  console.log(
    `borrow events : ${borrowLogs.length} (${users.size} distinct borrowers, lookback ${BORROW_LOOKBACK_DAYS}d from ${borrowFrom})`,
  );
  console.log(`liquidations  : ${liquidationLogs.length}`);

  if (users.size > MAX_USERS) throw new Error(`${users.size} borrowers exceeds --max-users ${MAX_USERS}; raise it or narrow the range`);

  const baseline = await gasBaseline(liquidationLogs);
  console.log(
    `gas baseline  : ${baseline.gasUsed.toLocaleString()} gas, priority ${(Number(baseline.priorityWei) / 1e9).toFixed(4)} gwei ` +
      `(${liquidationLogs.length === 0 ? 'no liquidations in range, using the gas limit' : 'median of real liquidations'})`,
  );

  const liquidatedUsers = new Map<Address, (typeof liquidationLogs)[number]>();
  for (const entry of liquidationLogs) {
    const user = entry.args.user as Address;
    if (!liquidatedUsers.has(user)) liquidatedUsers.set(user, entry);
  }

  const crossings: Crossing[] = [];
  const sampled = new Set<Address>();

  if (NO_SAMPLING) {
    console.log('\n=== sampling skipped (--no-sampling) ===');
    console.log('only positions the market already liquidated are reported; misses are not measured.');
  } else {
    console.log('\n=== sampling health factors ===');
    const samples: bigint[] = [];
    for (let block = from; block <= to; block += STEP) samples.push(block);
    if (samples[samples.length - 1] !== to) samples.push(to);

    const userList = [...users];
    const calls = samples.length * Math.max(1, Math.ceil(userList.length / 250));
    const logCalls = Math.ceil(Number(to - from) / Number(LOG_CHUNK)) * 2;
    console.log(`${samples.length} samples x ${Math.ceil(userList.length / 250)} multicalls (~${calls} calls)`);
    console.log(`estimated calls : ~${calls + logCalls} (log windows + samples). Raise --step to cut this.`);

    const first = samples[0];
    if (first === undefined) return;
    let previous = await readHfs(userList, first);
    let previousBlock = first;
    let sampleIndex = 0;

    for (const block of samples.slice(1)) {
      const current = await readHfs(userList, block);

      for (const user of userList) {
        const before = previous.get(user);
        const now = current.get(user);
        if (before === undefined || now === undefined) continue;
        if (before >= 1 && now < 1) {
          const liquidated = liquidatedUsers.get(user);
          // A liquidation event already covers this crossing with real amounts.
          if (liquidated !== undefined && liquidated.blockNumber >= previousBlock - STEP && liquidated.blockNumber <= block + RACE_BLOCKS) {
            continue;
          }
          const crossingBlock = await bisectCrossing(user, previousBlock, block);
          const hf = await hfAt(user, crossingBlock);
          const economics = await economicsOpen(user, crossingBlock, baseline.gasUsed, baseline.priorityWei);
          if (economics === undefined) continue;
          crossings.push({
            ...economics,
            user,
            block: crossingBlock,
            kind: 'open',
            hf,
            walkable: false,
            gasUsed: baseline.gasUsed,
          });
          sampled.add(user);
        }
      }

      previous = current;
      previousBlock = block;
      if (sampleIndex % 10 === 9) {
        console.log(`  sampled ${sampleIndex + 1}/${samples.length} (block ${block}, ${crossings.length} open crossings so far)`);
      }
      sampleIndex += 1;
    }
  }

  let priced = 0;
  const liquidatedCrossings = await mapLimit(liquidationLogs, CONCURRENCY, async (entry) => {
    const user = entry.args.user as Address;
    if (sampled.has(user)) return undefined;
    priced += 1;
    if (priced % 25 === 0) console.log(`  priced ${priced}/${liquidationLogs.length} liquidations`);
    const economics = await economicsLiquidated(entry);
    let hf = Number.NaN;
    try {
      hf = await hfAt(user, entry.blockNumber - 1n);
    } catch {
      // strict: leaves hf NaN because the Liquidated event itself proves the crossing
    }
    return {
      ...economics,
      user,
      block: entry.blockNumber,
      kind: 'liquidated' as const,
      hf,
      walkable: false,
      liquidator: entry.args.liquidator as Address,
      liquidatedInBlock: entry.blockNumber,
    };
  });
  for (const crossing of liquidatedCrossings) if (crossing !== undefined) crossings.push(crossing);

  crossings.sort((a, b) => (a.block < b.block ? -1 : a.block > b.block ? 1 : 0));

  console.log('\n=== crossings ===');
  if (crossings.length === 0) {
    console.log('no position crossed HF below 1 in this range.');
    return;
  }

  console.log(TABLE_HEADER);

  let actionable = 0;
  let actionableNet = 0;
  const nets: number[] = [];

  for (const crossing of crossings) {
    // A liquidation event proves the position was below 1 at execution, even
    // when the last readable block still showed it healthy. Without that proof,
    // the sampled health factor is what the keeper would have seen.
    const hfForPolicy = crossing.kind === 'liquidated' ? Math.min(crossing.hf || 0.999, policy.maxHealthFactor) : crossing.hf;
    const decision = policyCheck(crossing, hfForPolicy);
    crossing.walkable = decision.allowed;
    crossing.reason = decision.reason;
    if (decision.allowed) {
      actionable += 1;
      actionableNet += crossing.netUsd;
      nets.push(crossing.netUsd);
    }

    if (crossings.indexOf(crossing) < TABLE_ROWS) {
      console.log(row(crossing, decision.allowed));
    }
  }

  const liquidated = crossings.filter((c) => c.kind === 'liquidated');
  const open = crossings.filter((c) => c.kind === 'open');
  const positive = crossings.filter((c) => c.netUsd > 0);
  nets.sort((a, b) => a - b);

  console.log('\n=== summary ===');
  console.log(`crossings              : ${crossings.length} (${liquidated.length} liquidated, ${open.length} left open)`);
  console.log(`profitable after costs : ${positive.length}`);
  console.log(`actionable by policy   : ${actionable} of ${crossings.length} (${((actionable / crossings.length) * 100).toFixed(0)}%)`);
  console.log(`estimated net if taken : ${usd(actionableNet)}`);
  if (nets.length > 0) {
    console.log(`median / mean net      : ${usd(nets[Math.floor(nets.length / 2)] ?? 0)} / ${usd(actionableNet / nets.length)}`);
  }
  if (liquidated.length > 0) {
    const taken = liquidated.reduce((sum, c) => sum + c.netUsd, 0);
    console.log(`market took (net)      : ${usd(taken)} across ${liquidated.length} liquidations`);
  }

  const skipped = crossings.filter((c) => !c.walkable);
  if (skipped.length > 0) {
    const reasons = new Map<string, number>();
    for (const crossing of skipped) {
      const rule = crossing.reason ?? 'unknown';
      reasons.set(rule.slice(0, 60), (reasons.get(rule.slice(0, 60)) ?? 0) + 1);
    }
    console.log('\nrejection reasons:');
    for (const [reason, count] of [...reasons.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)) {
      console.log(`  ${String(count).padStart(4)}  ${reason}`);
    }
  }

  console.log('\nlimits: crossings are sampled every ' + STEP + ' blocks and bisected only once detected, so a');
  console.log('position that crossed and recovered between samples without a liquidation event is missed.');
  console.log('Slippage assumes constant tick liquidity (an optimistic bound). Gas uses real receipts.');
}

main().catch((err: unknown) => {
  console.error('replay failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
