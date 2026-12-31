// PURPOSE: Operator script that runs path scan for aave-keeper-base.
/**
 * Every path, priced locally, until one pays.
 *
 *   BASE_RPC_URL=https://… npm run paths
 *   BASE_RPC_URL=https://… npm run paths -- --max-hops 4 --notional-usd 5000
 *   BASE_RPC_URL=https://… npm run paths -- --until-profit --interval 30
 *
 * The graph is every Uniswap V3 pool at every fee tier among the assets the flash
 * universe discovered, in both directions. Cycles of 2–4 hops are enumerated
 * offline and each hop is priced with Uniswap's own SqrtPriceMath (`src/v3-math`)
 * from the pool's live `slot0` and in-range liquidity, so tens of thousands of
 * paths cost one batch of `eth_call`s rather than one call each. The best
 * candidates are then confirmed against the on-chain QuoterV2, and a route is
 * only printed as profitable if the quoter agrees.
 *
 * Profit is measured after the flash fee of the cheapest provider that can lend
 * the start asset, after gas at the policy's priority fee, and after every pool
 * fee. A positive number here is a route; a negative one is the usual state of a
 * mature chain, printed honestly with the best miss so the size of the gap is
 * visible.
 *
 * `--until-profit` rescans on an interval and exits 0 on the first pass with a
 * profitable route. It is read-only: quote, read, print. Nothing is signed.
 */
import { existsSync, readFileSync } from 'node:fs';
import {
  createPublicClient,
  http,
  parseAbi,
  type Address,
} from 'viem';
import { base } from 'viem/chains';
import { loadUniverse, type FlashUniverse } from '../src/flash-universe.js';
import { mapLimit } from '../src/limit.js';
import { enumerateCycles, type Edge } from '../src/path-finder.js';
import { loadPolicy } from '../src/policy.js';
import { quotePath, quoteV3 as quoteV3Hop, type V3PoolState } from '../src/v3-math.js';
import { evmScoutTargets, requireConfirmed, type ScoutAddress } from '../src/scout-targets.mjs';

/** Every target is the Base entry in config/scout-targets.json. */
const TARGETS = evmScoutTargets(base.id);
const V3_FACTORY: Address = requireConfirmed(TARGETS.venues.uniswapV3Factory, 'venues.uniswapV3Factory', TARGETS.chain).address;
const QUOTER_V2: Address = requireConfirmed(TARGETS.venues.uniswapV3QuoterV2 as ScoutAddress, 'venues.uniswapV3QuoterV2', TARGETS.chain).address;
const AAVE_ORACLE: Address = requireConfirmed(TARGETS.lending.oracle, 'lending.oracle', TARGETS.chain).address;
const WETH: Address = requireConfirmed(TARGETS.tokens.WETH, 'tokens.WETH', TARGETS.chain).address;
const FEES: readonly number[] = TARGETS.uniswapV3FeeTiers.units;
const WORKERS = 8;
const RATE = 20;

const factoryAbi = parseAbi(['function getPool(address,address,uint24) view returns (address)']);
const poolAbi = parseAbi([
  'function token0() view returns (address)',
  'function slot0() view returns (uint160 sqrtPriceX96,int24 tick,uint16 observationIndex,uint16 observationCardinality,uint16 observationCardinalityNext,uint8 feeProtocol,bool unlocked)',
  'function liquidity() view returns (uint128)',
  'function fee() view returns (uint24)',
]);
const oracleAbi = parseAbi(['function getAssetPrice(address) view returns (uint256)']);
const quoterAbi = parseAbi([
  'function quoteExactInput(bytes path, uint256 amountIn) returns (uint256 amountOut, uint160[] sqrtPriceX96AfterList, uint32[] initializedTicksCrossedList, uint256 gasEstimate)',
]);

const RPC_FALLBACK = TARGETS.rpc.callHosts[0];
if (RPC_FALLBACK === undefined) throw new Error('scout registry: Base entry has no rpc.callHosts');
const client = createPublicClient({
  chain: base,
  transport: http(process.env.BASE_RPC_URL || process.env.RPC_URL || RPC_FALLBACK, {
    timeout: 30_000,
    retryCount: 2,
  }),
});

class Limiter {
  private next = 0;
  constructor(private readonly rate: number) {}
  async take(): Promise<void> {
    const now = Date.now();
    const slot = Math.max(now, this.next);
    this.next = slot + 1000 / this.rate;
    if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
  }
}
const limiter = new Limiter(RATE);

async function call<T>(label: string, fn: () => Promise<T>): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await limiter.take();
    try {
      return await fn();
    } catch (err) {
      last = err;
      await new Promise((resolve) => setTimeout(resolve, 200 * 2 ** attempt));
    }
  }
  throw new Error(`${label}: ${last instanceof Error ? last.message : String(last)}`);
}

interface Token {
  address: Address;
  symbol: string;
  decimals: number;
  priceUsd: number;
}

interface PoolEdge extends Edge<{ state: V3PoolState; tokenIn: Token; tokenOut: Token }> {}

function winners(): Set<string> {
  // Only used to label a route; profitability never depends on who else trades.
  if (!existsSync('data/winners.txt')) return new Set();
  return new Set(readFileSync('data/winners.txt', 'utf8').split('\n').map((line) => line.trim().toLowerCase()));
}

let readFailures = 0;

async function tokensFrom(universe: FlashUniverse): Promise<Map<string, Token>> {
  const seen = new Map<string, { address: Address; symbol: string; decimals: number }>();
  for (const provider of universe.providers) for (const asset of provider.assets) seen.set(asset.address.toLowerCase(), asset);
  const tokens = new Map<string, Token>();
  await mapLimit([...seen.values()], WORKERS, async (token) => {
    const raw = await call(`oracle ${token.symbol}`, () =>
      client.readContract({ address: AAVE_ORACLE, abi: oracleAbi, functionName: 'getAssetPrice', args: [token.address] }),
    ).catch((err: unknown) => {
      readFailures += 1;
      console.warn(`path-scan: oracle read failed for ${token.symbol}: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
      return 0n;
    });
    if (raw > 0n) tokens.set(token.address.toLowerCase(), { ...token, priceUsd: Number(raw) / 1e8 });
    return undefined;
  });
  return tokens;
}

async function buildEdges(tokens: Map<string, Token>): Promise<PoolEdge[]> {
  const list = [...tokens.values()];
  const candidates: { a: Token; b: Token; fee: number }[] = [];
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const a = list[i];
      const b = list[j];
      if (a === undefined || b === undefined) continue;
      for (const fee of FEES) candidates.push({ a, b, fee });
    }
  }

  const edges: PoolEdge[] = [];
  await mapLimit(candidates, 4, async (candidate) => {
    const pool = await call('getPool', () =>
      client.readContract({
        address: V3_FACTORY,
        abi: factoryAbi,
        functionName: 'getPool',
        args: [candidate.a.address, candidate.b.address, candidate.fee],
      }),
    ).catch((err: unknown) => {
      readFailures += 1;
      console.warn(`path-scan: getPool read failed for ${candidate.a.symbol}/${candidate.b.symbol} ${candidate.fee}: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
      return '0x0000000000000000000000000000000000000000' as Address;
    });
    if (pool === '0x0000000000000000000000000000000000000000') return undefined;
    // Any failed read drops the pool from the graph and is counted: a default
    // token0 or a zero liquidity would silently invert or misprice every edge.
    let token0: Address;
    let slot0: readonly [bigint, number, number, number, number, number, boolean];
    let liquidity: bigint;
    let fee: number;
    try {
      [token0, slot0, liquidity, fee] = await Promise.all([
        call('token0', () => client.readContract({ address: pool, abi: poolAbi, functionName: 'token0' })),
        call('slot0', () => client.readContract({ address: pool, abi: poolAbi, functionName: 'slot0' })),
        call('liquidity', () => client.readContract({ address: pool, abi: poolAbi, functionName: 'liquidity' })),
        call('fee', () => client.readContract({ address: pool, abi: poolAbi, functionName: 'fee' })),
      ]);
    } catch {
      readFailures += 1;
      return undefined;
    }
    if (liquidity === 0n) return undefined;
    const state: V3PoolState = { sqrtPriceX96: slot0[0], liquidity, feePips: Number(fee) };
    const zeroForOne = token0.toLowerCase() === candidate.a.address.toLowerCase();
    const first = zeroForOne ? candidate.a : candidate.b;
    const second = zeroForOne ? candidate.b : candidate.a;
    edges.push({
      from: first.address.toLowerCase(),
      to: second.address.toLowerCase(),
      pool,
      feePips: Number(fee),
      meta: { state, tokenIn: first, tokenOut: second },
    });
    edges.push({
      from: second.address.toLowerCase(),
      to: first.address.toLowerCase(),
      pool,
      feePips: Number(fee),
      meta: { state, tokenIn: second, tokenOut: first },
    });
    return undefined;
  });
  return edges;
}

interface Candidate {
  cycle: PoolEdge[];
  amountIn: bigint;
  out: bigint;
  outUsd: number;
  profitUsd: number;
  netBps: number;
  confirmed?: { out: bigint; errorBps: number };
}

function encodePath(cycle: readonly PoolEdge[]): `0x${string}` {
  const first = cycle[0]?.meta?.tokenIn;
  if (first === undefined) throw new Error('empty cycle');
  // token(20) | fee(3) | token(20) | ... exactly the QuoterV2 path encoding.
  let path = first.address.toLowerCase();
  for (const edge of cycle) {
    const tokenOut = edge.meta?.tokenOut;
    if (tokenOut === undefined) throw new Error('edge without token');
    path += edge.feePips.toString(16).padStart(6, '0') + tokenOut.address.slice(2).toLowerCase();
  }
  return path as `0x${string}`;
}

async function confirm(
  candidate: Candidate,
  amountIn: bigint,
  flashFeeBps: number,
  gasUsd: number,
  notionalUsd: number,
): Promise<void> {
  const path = encodePath(candidate.cycle);
  try {
    const quoted = await call('quote', () =>
      client.simulateContract({ address: QUOTER_V2, abi: quoterAbi, functionName: 'quoteExactInput', args: [path, amountIn] }),
    );
    const out = quoted.result[0];
    const errorBps = candidate.out === 0n ? 0 : Math.abs(Number(out - candidate.out) / Number(candidate.out)) * 10_000;
    const start = candidate.cycle[0]?.meta?.tokenIn;
    const outUsd = start === undefined ? 0 : (Number(out) / 10 ** start.decimals) * start.priceUsd;
    const flashBps = flashFeeBps;
    const gas = gasUsd;
    const profitUsd = outUsd - notionalUsd - (flashBps / 10_000) * notionalUsd - gas;
    candidate.confirmed = { out, errorBps };
    candidate.out = out;
    candidate.outUsd = outUsd;
    candidate.profitUsd = profitUsd;
    candidate.netBps = (profitUsd / notionalUsd) * 10_000;
  } catch (err) {
    // An unconfirmable path is not a route: it stays out of the printed board.
    candidate.confirmed = undefined;
    if (process.env.PATH_SCAN_DEBUG === '1') {
      console.log(`quoter rejected ${path}: ${err instanceof Error ? err.message.slice(0, 160) : String(err)}`);
    }
  }
}

async function scanOnce(
  args: Args,
): Promise<{
  best: Candidate | undefined;
  candidates: Candidate[];
  edges: number;
  cycles: number;
  rejectedByQuoter: number;
  implausible: number;
}> {
  const universe = loadUniverse();
  const policy = loadPolicy();
  const tokens = await tokensFrom(universe);
  const edges = await buildEdges(tokens);
  const cycles = enumerateCycles(edges, args.maxHops);

  const ethPrice = tokens.get(WETH.toLowerCase())?.priceUsd ?? 0;
  const gasUsd = (600_000 * policy.maxPriorityFeeGwei * 1e-9) * ethPrice;
  const winnerSet = winners();
  void winnerSet;

  const flashFeeBps = cheapestFlashFeeBps(universe, tokens);

  const priced: Candidate[] = [];
  let implausible = 0;
  for (const cycle of cycles) {
    // A two-hop round trip through one pool pays that fee twice and cannot win;
    // it is excluded before pricing rather than spending a confirmation on it.
    if (cycle.length === 2 && cycle[0]?.pool === cycle[1]?.pool) continue;
    const start = cycle[0]?.meta?.tokenIn;
    if (start === undefined || !(start.priceUsd > 0)) continue;
    const amountIn = (BigInt(Math.round(args.notionalUsd * 1e6)) * 10n ** BigInt(start.decimals)) / BigInt(Math.round(start.priceUsd * 1e6));
    if (amountIn === 0n) continue;
    const hops = cycle.map((edge) => ({
      state: edge.meta!.state,
      zeroForOne: edge.meta!.tokenIn.address.toLowerCase() < edge.meta!.tokenOut.address.toLowerCase(),
    }));
    const quote = quotePath(hops, amountIn);
    if (!quote.ok) continue;
    // A cycle that claims more than 5 % per hop is a quote crossing ticks with
    // liquidity that is not there; the quoter would reject it, so it is dropped
    // before it can crowd out the real candidates.
    let hopIn = amountIn;
    let implausibleHop = false;
    for (const hop of hops) {
      const per = quoteV3Hop(hop.state, hopIn, hop.zeroForOne);
      if (!per.inRange || per.amountOut === 0n || per.amountOut > (hopIn * 105n) / 100n || per.amountOut < (hopIn * 95n) / 100n) {
        implausibleHop = true;
        break;
      }
      hopIn = per.amountOut;
    }
    if (implausibleHop) {
      implausible += 1;
      continue;
    }
    const outUsd = (Number(quote.amountOut) / 10 ** start.decimals) * start.priceUsd;
    const flashUsd = ((flashFeeBps / 10_000) * args.notionalUsd);
    const profitUsd = outUsd - args.notionalUsd - flashUsd - gasUsd;
    priced.push({
      cycle,
      amountIn,
      out: quote.amountOut,
      outUsd,
      profitUsd,
      netBps: (profitUsd / args.notionalUsd) * 10_000,
    });
  }
  priced.sort((a, b) => b.profitUsd - a.profitUsd);

  for (const candidate of priced.slice(0, args.confirm)) {
    await confirm(candidate, candidate.amountIn, flashFeeBps, gasUsd, args.notionalUsd);
  }
  const confirmed = priced.filter((candidate) => candidate.confirmed !== undefined);
  const rejectedByQuoter = priced.slice(0, args.confirm).length - confirmed.slice(0, args.confirm).length;
  // Only a route the quoter agrees with is a route. A local number that the
  // quoter rejects (a pool the path cannot actually traverse, a range crossing)
  // is reported as unpriced, never as the best route.
  return { best: confirmed[0], candidates: confirmed.slice(0, 10), edges: edges.length, cycles: cycles.length, rejectedByQuoter, implausible };
}

function cheapestFlashFeeBps(universe: FlashUniverse, tokens: Map<string, Token>): number {
  let best = Number.POSITIVE_INFINITY;
  for (const provider of universe.providers) {
    for (const asset of provider.assets) {
      if (tokens.has(asset.address.toLowerCase()) && asset.availableWei > 0n) best = Math.min(best, provider.feeBps);
    }
  }
  return Number.isFinite(best) ? best : 0;
}

interface Args {
  maxHops: number;
  notionalUsd: number;
  confirm: number;
  untilProfit: boolean;
  intervalSec: number;
  maxPasses: number;
}

function parseArgs(argv: readonly string[]): Args {
  const flag = (name: string, fallback: number): number => {
    const index = argv.indexOf(`--${name}`);
    if (index < 0) return fallback;
    const parsed = Number(argv[index + 1]);
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  return {
    maxHops: Math.min(4, Math.max(2, flag('max-hops', 3))),
    notionalUsd: flag('notional-usd', 1_000),
    confirm: Math.min(20, Math.max(0, flag('confirm', 6))),
    untilProfit: argv.includes('--until-profit'),
    intervalSec: Math.max(5, flag('interval', 30)),
    maxPasses: flag('max-passes', 3),
  };
}

function describe(candidate: Candidate | undefined, empty = false): string {
  if (candidate === undefined) return empty ? 'no route confirmed by the quoter' : 'no route priced';
  const start = candidate.cycle[0]?.meta?.tokenIn.symbol ?? '?';
  const path = [start, ...candidate.cycle.map((edge) => edge.meta?.tokenOut.symbol ?? '?')].join(' > ');
  const fees = candidate.cycle.map((edge) => `${edge.feePips / 100}bps`).join(' / ');
  const confirm = candidate.confirmed === undefined ? 'unconfirmed' : `quoter ${candidate.confirmed.errorBps.toFixed(2)} bps from local`;
  return `${path} (${fees}) net ${candidate.netBps >= 0 ? '+' : ''}${candidate.netBps.toFixed(1)} bps, $${candidate.profitUsd.toFixed(2)} per trade [${confirm}]`;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const chainId = await call('chainId', () => client.getChainId());
  if (chainId !== TARGETS.chainId) throw new Error(`refusing to scan chain ${chainId} with ${TARGETS.chain} targets`);

  for (let pass = 1; args.maxPasses === 0 || pass <= args.maxPasses; pass += 1) {
    const { best, candidates, edges, cycles, rejectedByQuoter, implausible } = await scanOnce(args);
    const profitable = best !== undefined && best.netBps > 0 && best.confirmed !== undefined;
    console.log(
      JSON.stringify({
        pass,
        block: Number(await call('block', () => client.getBlockNumber())),
        edges,
        cycles,
        quoterRejected: rejectedByQuoter,
        implausible,
        poolReadFailures: readFailures,
        notionalUsd: args.notionalUsd,
        maxHops: args.maxHops,
        profitable,
        best: best === undefined ? null : { netBps: Number(best.netBps.toFixed(2)), profitUsd: Number(best.profitUsd.toFixed(2)), path: [best.cycle[0]?.meta?.tokenIn.symbol, ...best.cycle.map((e) => e.meta?.tokenOut.symbol)].join('>') },
      }),
    );
    console.log(describe(best, candidates.length === 0 && !profitable));
    for (const candidate of candidates) console.log(`  ${describe(candidate)}`);
    if (profitable || !args.untilProfit) {
      process.exit(0);
    }
    console.log(`no profitable route; rescanning in ${args.intervalSec}s (pass ${pass}${args.maxPasses === 0 ? '' : `/${args.maxPasses}`})`);
    await new Promise((resolve) => setTimeout(resolve, args.intervalSec * 1_000));
  }
  process.exit(0);
}

void main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});

