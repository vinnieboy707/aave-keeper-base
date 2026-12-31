// PURPOSE: Operator script that runs pool scan for aave-keeper-base.
/**
 * Stratified scan of the Uniswap V3 pools the keeper could sell into.
 *
 *   npm run pools                        # 6 h + three 1 h strata (9 h sampled)
 *   npm run pools -- --strata 4h,1h      # explicit
 *   npm run pools -- --window-blocks 500 # endpoint-specific log range
 *
 * Why stratified: a full 72 h walk is 130 `eth_getLogs` per pool, and the public
 * endpoint answers in ~1 s, so the honest full-window scan does not finish in a
 * sitting. Instead it reads a contiguous 6 h ending at head plus three 1 h spans
 * at 24 h, 48 h and 72 h back — enough to see a pool at four times of day and to
 * notice a venue that only exists in one of them. The strata are printed with
 * their block ranges so the coverage is auditable, and `swapRatePerHour` divides
 * by the sampled hours, not by 72.
 *
 * The log window is a parameter because the cap is a property of the endpoint
 * (public Base RPC returns partial results past 1,000 blocks), not of the chain.
 * Reads go through a fixed worker pool with a token-bucket rate limit and
 * exponential backoff, so a 429 slows the scan instead of corrupting it — a
 * failed window is retried, and one that never succeeds is counted and reported
 * rather than silently read as zero swaps.
 *
 * Read-only: `eth_getLogs`, `eth_call`, `eth_getTransactionByHash`. It never
 * signs, sends or spends.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createPublicClient, http, parseAbi, parseAbiItem, zeroAddress, type Address, type Hex } from 'viem';
import { base } from 'viem/chains';
import { bookSignal, dislocationSignal, SpreadBook, type SignalVerdict } from '../src/dislocation.js';
import { loadUniverse, type FlashUniverse } from '../src/flash-universe.js';
import { mapLimit } from '../src/limit.js';
import { loadPolicy } from '../src/policy.js';
import { PoolBook } from '../src/pool-book.js';
import { poolDivergence, rankPools, type PoolStats, type PoolVerdict } from '../src/pool-board.js';
import { costGate, type CostVerdict } from '../src/route-plan.js';
import { evmScoutTargets, requireConfirmed } from '../src/scout-targets.mjs';

/** Every target is the Base entry in config/scout-targets.json. */
const TARGETS = evmScoutTargets(base.id);
const UNISWAP_V3_FACTORY: Address = requireConfirmed(TARGETS.venues.uniswapV3Factory, 'venues.uniswapV3Factory', TARGETS.chain).address;
const AAVE_ORACLE: Address = requireConfirmed(TARGETS.lending.oracle, 'lending.oracle', TARGETS.chain).address;
const FEES: readonly number[] = TARGETS.uniswapV3FeeTiers.units;
const SAMPLE = 40;
const WORKERS = 8;
const MIN_SCAN_DEPTH_USD = 5_000;
const BOARD_PATH = 'state/pool-board.json';
const SECOND_PER_BLOCK = TARGETS.blockTimeSeconds; // chain block time, from the registry
const DEFAULT_STRATA = ['6h', '1h@24h', '1h@48h', '1h@72h'] as const;

const erc20 = parseAbi(['function balanceOf(address) view returns (uint256)']);
const v3Factory = parseAbi(['function getPool(address,address,uint24) view returns (address)']);
const oracle = parseAbi(['function getAssetPrice(address) view returns (uint256)']);
const v3PoolAbi = parseAbi(['function token0() view returns (address)']);
const swapEvent = parseAbiItem(
  'event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick)',
);

const RPC_FALLBACK = TARGETS.rpc.callHosts[0];
if (RPC_FALLBACK === undefined) throw new Error('scout registry: Base entry has no rpc.callHosts');
const client = createPublicClient({
  chain: base,
  transport: http(process.env.BASE_RPC_URL || process.env.RPC_URL || RPC_FALLBACK, {
    timeout: 30_000,
    retryCount: 0, // this script retries with backoff so failures can be counted
  }),
});

/** Token bucket: `rate` requests per second, queued rather than dropped. */
class Limiter {
  private next = 0;
  private rate: number;
  constructor(rate: number) {
    this.rate = rate;
  }
  setRate(rate: number): void {
    this.rate = rate;
  }
  async take(): Promise<void> {
    const now = Date.now();
    const slot = Math.max(now, this.next);
    this.next = slot + 1000 / this.rate;
    if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
  }
}

const limiter = new Limiter(20);

async function rpc<T>(label: string, call: () => Promise<T>, attempts = 4): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    await limiter.take();
    try {
      return await call();
    } catch (err) {
      lastError = err;
      await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
    }
  }
  throw new Error(`${label} failed after ${attempts} attempts: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}

interface TokenInfo {
  address: Address;
  symbol: string;
  decimals: number;
  priceUsd: number;
}

interface Span {
  label: string;
  fromBlock: bigint;
  toBlock: bigint;
}

function winners(): Set<string> {
  if (!existsSync('data/winners.txt')) return new Set();
  return new Set(
    readFileSync('data/winners.txt', 'utf8')
      .split('\n')
      .map((line) => line.trim().toLowerCase())
      .filter((line) => /^0x[0-9a-f]{40}$/.test(line)),
  );
}

function parseStrata(args: readonly string[], head: bigint): Span[] {
  const raw = args.includes('--strata') ? args[args.indexOf('--strata') + 1] ?? '' : DEFAULT_STRATA.join(',');
  const spans: Span[] = [];
  for (const item of raw.split(',').filter(Boolean)) {
    const [lengthRaw, offsetRaw] = item.split('@');
    const hours = Number((lengthRaw ?? '').replace(/h$/, ''));
    if (!(hours > 0 && hours <= 24)) throw new Error(`bad stratum "${item}": length must be 1h-24h`);
    const offsetHours = offsetRaw === undefined ? 0 : Number(offsetRaw.replace(/h$/, ''));
    if (!(offsetHours >= 0 && offsetHours <= 168)) throw new Error(`bad stratum "${item}": offset must be 0-168h`);
    const blocks = BigInt(Math.round((hours * 3600) / SECOND_PER_BLOCK));
    const offset = BigInt(Math.round((offsetHours * 3600) / SECOND_PER_BLOCK));
    const toBlock = head - offset;
    const fromBlock = toBlock > blocks ? toBlock - blocks + 1n : 0n;
    spans.push({ label: item, fromBlock, toBlock });
  }
  // Never read the same block twice: the strata are disjoint by construction, but
  // an explicit overlap would double-count swaps and skew the rate.
  spans.sort((a, b) => Number(a.fromBlock - b.fromBlock));
  const merged: Span[] = [];
  for (const span of spans) {
    const previous = merged[merged.length - 1];
    if (previous !== undefined && span.fromBlock <= previous.toBlock) {
      if (span.toBlock > previous.toBlock) previous.toBlock = span.toBlock;
      continue;
    }
    merged.push({ ...span });
  }
  return merged;
}

async function tokensFromUniverse(universe: FlashUniverse): Promise<Map<string, TokenInfo>> {
  const seen = new Map<string, { address: Address; symbol: string; decimals: number }>();
  for (const provider of universe.providers) {
    for (const asset of provider.assets) seen.set(asset.address.toLowerCase(), asset);
  }
  const out = new Map<string, TokenInfo>();
  await mapLimit([...seen.values()], WORKERS, async (token) => {
    const raw = await rpc(`oracle ${token.symbol}`, () =>
      client.readContract({ address: AAVE_ORACLE, abi: oracle, functionName: 'getAssetPrice', args: [token.address] }),
    ).catch((err: unknown) => {
      console.warn(`pool-scan: oracle read failed for ${token.symbol}: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
      return 0n;
    });
    const priceUsd = Number(raw) / 1e8;
    if (priceUsd > 0) out.set(token.address.toLowerCase(), { ...token, priceUsd });
    return undefined;
  });
  return out;
}

async function depthUsd(pool: Address, token0: TokenInfo, token1: TokenInfo): Promise<number> {
  const [b0, b1] = await Promise.all([
    rpc('balance0', () => client.readContract({ address: token0.address, abi: erc20, functionName: 'balanceOf', args: [pool] })).catch((err: unknown) => {
      console.warn(`pool-scan: balance0 read failed for ${token0.symbol} in pool ${pool}: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
      return 0n;
    }),
    rpc('balance1', () => client.readContract({ address: token1.address, abi: erc20, functionName: 'balanceOf', args: [pool] })).catch((err: unknown) => {
      console.warn(`pool-scan: balance1 read failed for ${token1.symbol} in pool ${pool}: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
      return 0n;
    }),
  ]);
  return (Number(b0) / 10 ** token0.decimals) * token0.priceUsd + (Number(b1) / 10 ** token1.decimals) * token1.priceUsd;
}

/** Price of token0 in token1 as a WAD number, from the pool's sqrt price. */
function priceToWad(sqrtPriceX96: bigint, decimals0: number, decimals1: number): number {
  const ratio = Number(sqrtPriceX96) / 2 ** 96;
  return ratio * ratio * 10 ** (decimals0 - decimals1);
}

interface Swap {
  block: number;
  priceWad: number;
  amountUsd: number;
  side: 1 | -1;
  hash: Hex;
}

interface ScanResult {
  swaps: Swap[];
  failedWindows: number;
  sampledHashes: Hex[];
}

async function scanWindow(
  pool: Address,
  span: Span,
  token0: TokenInfo,
  token1: TokenInfo,
  inverted: boolean,
  windowBlocks: bigint,
  failed: { count: number },
): Promise<Swap[]> {
  const windows: { fromBlock: bigint; toBlock: bigint }[] = [];
  for (let start = span.fromBlock; start <= span.toBlock; start += windowBlocks) {
    const end = start + windowBlocks - 1n > span.toBlock ? span.toBlock : start + windowBlocks - 1n;
    windows.push({ fromBlock: start, toBlock: end });
  }
  const parts = await mapLimit(windows, WORKERS, async (window) => {
    const logs = await rpc(`getLogs ${pool} ${window.fromBlock}-${window.toBlock}`, () =>
      client.getLogs({ address: pool, event: swapEvent, fromBlock: window.fromBlock, toBlock: window.toBlock, strict: false }),
    ).catch(() => {
      failed.count += 1;
      return [];
    });
    const out: Swap[] = [];
    for (const log of logs) {
      const amount0 = log.args.amount0 ?? 0n;
      const amount1 = log.args.amount1 ?? 0n;
      const sqrtPrice = log.args.sqrtPriceX96 ?? 0n;
      if (sqrtPrice === 0n || log.blockNumber === null || log.transactionHash === null) continue;
      const notional =
        (Math.abs(Number(amount0)) / 10 ** token0.decimals) * token0.priceUsd +
        (Math.abs(Number(amount1)) / 10 ** token1.decimals) * token1.priceUsd;
      const raw = priceToWad(sqrtPrice, token0.decimals, token1.decimals);
      if (!(raw > 0)) continue;
      out.push({
        block: Number(log.blockNumber),
        priceWad: inverted ? 1 / raw : raw,
        amountUsd: notional,
        // amount0 > 0 means the pool received token0, i.e. the taker sold token0.
        side: inverted ? (amount0 > 0n ? 1 : -1) : amount0 > 0n ? -1 : 1,
        hash: log.transactionHash,
      });
    }
    return out;
  });
  return parts.flat().sort((a, b) => a.block - b.block);
}

async function scanPool(
  pool: Address,
  token0: TokenInfo,
  token1: TokenInfo,
  spans: readonly Span[],
  inverted: boolean,
  windowBlocks: bigint,
  failed: { count: number },
): Promise<ScanResult> {
  const swaps: Swap[] = [];
  for (const span of spans) swaps.push(...(await scanWindow(pool, span, token0, token1, inverted, windowBlocks, failed)));
  const seen = new Set<string>();
  const unique = swaps.filter((swap) => {
    const key = `${swap.block}:${swap.hash}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { swaps: unique, failedWindows: failed.count, sampledHashes: unique.slice(-SAMPLE).map((swap) => swap.hash) };
}

interface SignalReport {
  fires: number;
  cleared: number;
  winners: number;
  byRule: Record<string, number>;
  routes: { pair: string; feeBps: number; z?: number; netBps: number; hash: Hex }[];
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const windowBlocks = BigInt(args.includes('--window-blocks') ? Number(args[args.indexOf('--window-blocks') + 1]) : 1_000);
  if (windowBlocks < 100n || windowBlocks > 10_000n) throw new Error('--window-blocks must be 100-10000');
  const rate = args.includes('--rate') ? Number(args[args.indexOf('--rate') + 1]) : 20;
  if (!(rate > 0 && rate <= 100)) throw new Error('--rate must be 1-100 requests/second');
  limiter.setRate(rate);

  const chainId = await rpc('chainId', () => client.getChainId());
  if (chainId !== TARGETS.chainId) throw new Error(`refusing to scan chain ${chainId} with ${TARGETS.chain} targets`);

  const universe = loadUniverse();
  const policy = loadPolicy();
  const tokens = await tokensFromUniverse(universe);
  const winnerSet = winners();
  const head = await rpc('blockNumber', () => client.getBlockNumber());
  const headBlock = await rpc('head', () => client.getBlock({ blockNumber: head }));
  const headTime = Number(headBlock.timestamp) * 1000;
  const spans = parseStrata(args, head);
  const sampledHours = spans.reduce((sum, span) => sum + Number(span.toBlock - span.fromBlock + 1n) * SECOND_PER_BLOCK / 3600, 0);

  const pairs: { a: TokenInfo; b: TokenInfo; fee: number; pool: Address }[] = [];
  const list = [...tokens.values()];
  const candidates: { a: TokenInfo; b: TokenInfo; fee: number }[] = [];
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const a = list[i];
      const b = list[j];
      if (a === undefined || b === undefined) continue;
      for (const fee of FEES) candidates.push({ a, b, fee });
    }
  }
  await mapLimit(candidates, WORKERS, async (candidate) => {
    const pool = await rpc(`getPool ${candidate.a.symbol}/${candidate.b.symbol}`, () =>
      client
        .readContract({ address: UNISWAP_V3_FACTORY, abi: v3Factory, functionName: 'getPool', args: [candidate.a.address, candidate.b.address, candidate.fee] })
        .catch(() => {
          // strict: a reverted getPool means no pool at this fee tier, so the pair is skipped
          return zeroAddress;
        }),
    ).catch((err: unknown) => {
      console.warn(`pool-scan: getPool read failed for ${candidate.a.symbol}/${candidate.b.symbol} ${candidate.fee}: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
      return undefined;
    });
    if (pool !== undefined && pool !== zeroAddress) pairs.push({ ...candidate, pool });
    return undefined;
  });

  const failed = { count: 0 };
  const stats: PoolStats[] = [];
  const swapsByPool = new Map<string, Swap[]>();
  let scanned = 0;
  await mapLimit(pairs, 4, async (pair) => {
    const depth = await depthUsd(pair.pool, pair.a, pair.b);
    const neighbour = pairs
      .filter((other) => samePair(other.a.address, other.b.address, pair.a.address, pair.b.address) && other.fee !== pair.fee)
      .reduce<number | undefined>((best, other) => (best === undefined || other.fee < best ? other.fee : best), undefined);

    let result: ScanResult | undefined;
    if (depth >= MIN_SCAN_DEPTH_USD) {
      const poolToken0 = await rpc(`token0 ${pair.pool}`, () =>
        client.readContract({ address: pair.pool, abi: v3PoolAbi, functionName: 'token0' }),
      ).catch((err: unknown) => {
        console.warn(`pool-scan: token0 read failed for pool ${pair.pool}: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
        return undefined;
      });
      if (poolToken0 === undefined) return undefined;
      const inverted = poolToken0.toLowerCase() !== pair.a.address.toLowerCase();
      result = await scanPool(pair.pool, pair.a, pair.b, spans, inverted, windowBlocks, failed);
      swapsByPool.set(pair.pool, result.swaps);
      scanned += 1;
    }

    const lastLarge = result?.swaps.filter((swap) => swap.amountUsd >= 100).at(-1);
    stats.push({
      id: pair.pool,
      venue: 'uniswap-v3',
      address: pair.pool,
      pair: `${pair.a.symbol}/${pair.b.symbol}`,
      feeBps: pair.fee / 100,
      swaps: result?.swaps.length ?? 0,
      windowHours: sampledHours,
      uniqueCounterparties: 0,
      depthUsd: Math.round(depth),
      lastLargeSwapAgoMs: lastLarge === undefined ? undefined : (Number(head - BigInt(lastLarge.block)) * SECOND_PER_BLOCK) * 1000,
      neighbourFeeBps: neighbour === undefined ? undefined : neighbour / 100,
      winnerTouched: false,
      priceWad: result?.swaps.at(-1)?.priceWad,
    });
    return undefined;
  });

  // Who traded: `tx.from` for the sampled swaps, which is also how a known
  // winner is detected. The Swap event's sender is the router and says nothing.
  for (const pair of pairs) {
    const swaps = swapsByPool.get(pair.pool);
    if (swaps === undefined || swaps.length === 0) continue;
    const stat = stats.find((entry) => entry.id === pair.pool);
    if (stat === undefined) continue;
    const sample = swaps.slice(-SAMPLE);
    const senders = new Set<string>();
    await mapLimit(sample, WORKERS, async (swap) => {
      const tx = await rpc(`tx ${swap.hash}`, () => client.getTransaction({ hash: swap.hash })).catch((err: unknown) => {
        console.warn(`pool-scan: transaction read failed for ${swap.hash}: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
        return undefined;
      });
      if (tx !== undefined) senders.add(tx.from.toLowerCase());
      return undefined;
    });
    stat.uniqueCounterparties = senders.size;
    stat.winnerTouched = [...senders].some((sender) => winnerSet.has(sender));
  }

  for (const pool of stats) {
    const samePairPools = stats.filter((other) => other.pair === pool.pair);
    pool.priceBpsVsReference = poolDivergence(pool, samePairPools);
  }

  const { ranked, dropped } = rankPools(stats);
  const byId = new Map(stats.map((stat) => [stat.id, stat]));

  // The gate is the same one the keeper plans with; a $2,000 debt is the largest
  // trade the current caps allow to be worth the gas.
  const bonusBps = 566;
  const floorBps = 530;
  const gasUsd = (Number(2_500_000n * 15n * 10n ** 9n) / 1e18) * 1_487.68;
  const debtUsd = Math.min(policy.maxDebtToCoverUsd, 2_000);
  const gasBps = (gasUsd / debtUsd) * 10_000;

  const evaluated = ranked.map((verdict) => {
    const stat = byId.get(verdict.id);
    const divergence = stat?.priceBpsVsReference ?? 0;
    const gate = costGate({
      bonusBps,
      flashFeeBps: 0,
      swapFeeBps: verdict.feeBps,
      slippageBps: Math.max(0, -divergence),
      gasBps,
      floorBps,
    });
    return { id: verdict.id, pair: verdict.pair, feeBps: verdict.feeBps, class: verdict.class, divergenceBps: divergence, gate };
  });

  // Replay each pool's sampled swaps through the rolling book and the pair's
  // spread z-score, then through the cost gate. This is the part that decides
  // whether a signal is worth keeping: a rule that never fires on a real trade
  // is decoration.
  const book = new PoolBook();
  const spreads = new SpreadBook();
  const pairSeries = new Map<string, { at: number; priceWad: number }[]>();
  for (const stat of stats) {
    const swaps = swapsByPool.get(stat.id) ?? [];
    if (swaps.length === 0) continue;
    const series = pairSeries.get(stat.pair) ?? [];
    for (const swap of swaps) series.push({ at: headTime - Number(head - BigInt(swap.block)) * SECOND_PER_BLOCK * 1000, priceWad: swap.priceWad });
    series.sort((a, b) => a.at - b.at);
    pairSeries.set(stat.pair, series);
  }

  const bookReport: SignalReport = { fires: 0, cleared: 0, winners: 0, byRule: {}, routes: [] };
  const zReport: SignalReport = { fires: 0, cleared: 0, winners: 0, byRule: {}, routes: [] };

  for (const stat of stats) {
    const swaps = swapsByPool.get(stat.id) ?? [];
    if (swaps.length === 0) continue;
    const reference = stats
      .filter((other) => other.pair === stat.pair && other.id !== stat.id && other.priceWad !== undefined)
      .sort((a, b) => b.depthUsd - a.depthUsd)[0];
    for (const swap of swaps) {
      const at = headTime - Number(head - BigInt(swap.block)) * SECOND_PER_BLOCK * 1000;
      book.observe(stat.id, {
        at,
        block: swap.block,
        priceWad: swap.priceWad,
        amountUsd: swap.amountUsd,
        side: swap.side,
      });
      const [verdict, gate] = evaluateSignal(bookSignal(book.snapshot(stat.id, at, swap.block), at), {
        bonusBps,
        swapFeeBps: stat.feeBps,
        gasBps,
        floorBps,
      });
      record(bookReport, verdict, gate, stat, swap);

      if (reference !== undefined && reference.id !== stat.id) {
        const refSeries = pairSeries.get(stat.pair) ?? [];
        let refPrice: number | undefined;
        for (const point of refSeries) {
          if (point.at > at) break;
          refPrice = point.priceWad;
        }
        if (refPrice !== undefined && refPrice > 0 && stat.priceWad !== undefined) {
          const spreadBps = Math.log(stat.priceWad / refPrice) * 10_000;
          spreads.observe(stat.pair, { at, spreadBps });
          const zStats = spreads.stats(stat.pair, at);
          const zVerdict = dislocationSignal({ stats: zStats, currentSpreadBps: spreadBps, costBps: stat.feeBps + 5 + gasBps });
          const zGate = zVerdict.fire
            ? costGate({ bonusBps, flashFeeBps: 0, swapFeeBps: stat.feeBps, slippageBps: 5, gasBps, floorBps })
            : undefined;
          record(zReport, zVerdict, zGate, stat, swap, zStats.z);
        }
      }
    }
  }

  // A signal that never fires on a known winner is not a signal. Resolve the
  // firing swaps' senders: cheap, because only fires are fetched.
  await resolveWinnerFires(bookReport, winnerSet);
  await resolveWinnerFires(zReport, winnerSet);

  const summary = {
    block: Number(head),
    sampledHours: Number(sampledHours.toFixed(2)),
    strata: spans.map((span) => ({ label: span.label, from: Number(span.fromBlock), to: Number(span.toBlock) })),
    windowBlocks: Number(windowBlocks),
    pairs: pairs.length,
    poolsWithDepth: scanned,
    failedWindows: failed.count,
    quiet: ranked.length,
    dropped: dropped.length,
    withDivergence: [...ranked, ...dropped].filter((verdict) => {
      const divergence = byId.get(verdict.id)?.priceBpsVsReference;
      return divergence !== undefined && Math.abs(divergence) >= 10;
    }).length,
    cleared: evaluated.filter((entry) => entry.gate.ok).length,
    signals: {
      book: { fires: bookReport.fires, cleared: bookReport.cleared, winnerFires: bookReport.winners, byRule: bookReport.byRule },
      spreadZ: { fires: zReport.fires, cleared: zReport.cleared, winnerFires: zReport.winners, byRule: zReport.byRule },
    },
    bookMemory: { pools: book.poolIds().length, events: book.size, spreadPoints: spreads.size },
    policy: { maxGasUsd: policy.maxGasUsd, maxPriorityFeeGwei: policy.maxPriorityFeeGwei, maxDailyGasUsd: policy.maxDailyGasUsd },
  };

  mkdirSync(dirname(BOARD_PATH), { recursive: true });
  writeFileSync(
    BOARD_PATH,
    `${JSON.stringify({ summary, ranked, dropped, evaluated, signals: { book: bookReport, spreadZ: zReport } }, null, 2)}\n`,
  );

  console.log(JSON.stringify({ summary, ranked: ranked.slice(0, 10).map(brief) }, null, 2));
  console.log(
    `divergence >=10 bps: ${[...ranked, ...dropped]
      .filter((verdict) => Math.abs(byId.get(verdict.id)?.priceBpsVsReference ?? 0) >= 10)
      .map((verdict) => `${verdict.pair} ${verdict.feeBps}bps`)
      .join(', ') || 'none'}`,
  );
  console.log(`gate clears: ${evaluated.filter((entry) => entry.gate.ok).length}/${evaluated.length}`);
  for (const signal of [bookReport, zReport]) {
    for (const route of signal.routes.slice(0, 5)) {
      console.log(`  ${route.pair} ${route.feeBps} bps z=${route.z ?? '-'} net ${route.netBps.toFixed(1)} bps`);
    }
  }
}

function evaluateSignal(
  verdict: SignalVerdict,
  money: { bonusBps: number; swapFeeBps: number; gasBps: number; floorBps: number },
): [SignalVerdict, CostVerdict | undefined] {
  if (!verdict.fire) return [verdict, undefined];
  const gate = costGate({
    bonusBps: money.bonusBps,
    flashFeeBps: 0,
    swapFeeBps: money.swapFeeBps,
    slippageBps: 5,
    gasBps: money.gasBps,
    floorBps: money.floorBps,
  });
  return [verdict, gate];
}

function record(
  report: SignalReport,
  verdict: SignalVerdict,
  gate: CostVerdict | undefined,
  stat: PoolStats,
  swap: Swap,
  z?: number,
): void {
  report.byRule[verdict.rule] = (report.byRule[verdict.rule] ?? 0) + 1;
  if (!verdict.fire || gate === undefined) return;
  report.fires += 1;
  if (gate.ok) {
    report.cleared += 1;
    report.routes.push({ pair: stat.pair, feeBps: stat.feeBps, ...(z === undefined ? {} : { z }), netBps: gate.netBps, hash: swap.hash });
  }
}

async function resolveWinnerFires(report: SignalReport, winnerSet: Set<string>): Promise<void> {
  await mapLimit(report.routes.slice(0, 200), WORKERS, async (route) => {
    const tx = await rpc(`tx ${route.hash}`, () => client.getTransaction({ hash: route.hash })).catch((err: unknown) => {
      console.warn(`pool-scan: transaction read failed for ${route.hash}: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
      return undefined;
    });
    if (tx !== undefined && winnerSet.has(tx.from.toLowerCase())) report.winners += 1;
    return undefined;
  });
}

function brief(verdict: PoolVerdict): Record<string, unknown> {
  return { pair: verdict.pair, feeBps: verdict.feeBps, competition: verdict.competition, class: verdict.class, reasons: verdict.reasons };
}

function samePair(a0: Address, a1: Address, b0: Address, b1: Address): boolean {
  const setA = new Set([a0.toLowerCase(), a1.toLowerCase()]);
  return setA.has(b0.toLowerCase()) && setA.has(b1.toLowerCase());
}

void main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});

