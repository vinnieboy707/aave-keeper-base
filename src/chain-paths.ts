/**
 * One builder for the swap paths, for every chain.
 *
 * `SWAP_PATHS` in `src/flash.ts` is the Base list: its token addresses are Base
 * reserves. A keeper on chain 1 that hashed that list read `pathsAllowed: 0`
 * while the contract held fifteen allowed mainnet paths, because the bytes were a
 * Base path hashed on the wrong chain. The same wrong bytes also silently disabled
 * every route, and the keeper still started and looked healthy.
 *
 * This file builds the list the chain actually has. Each symbol comes from the
 * keeper's own labels, each address comes from the pool's reserve list read on
 * chain, every token is checked for code and read for `symbol()`/`decimals()`, and
 * every hop is checked for a live Uniswap V3 pool at its fee tier. A symbol with
 * no reserve, or a hop with no pool, drops the path with one reason line — the
 * same line the allow-paths tool prints, because this is the same function.
 *
 * The keeper and `scripts/allow-paths.ts` both call `chainPaths`, so a path can
 * never be allowed on chain and unbuildable in code, or buildable and not allowed.
 */
import { parseAbi, type Address, type Hex } from 'viem';

/** Older tokens such as MKR on mainnet answer `symbol()` as a right-padded bytes32. */
export const tokenSymbolBytes32Abi = parseAbi(['function symbol() view returns (bytes32)']);

/** Decodes a right-padded ASCII bytes32 symbol, or undefined when it is not one. */
function decodeBytes32Symbol(raw: Hex): string | undefined {
  const hex = raw.replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) return undefined;
  const bytes = Buffer.from(hex, 'hex');
  let end = bytes.length;
  while (end > 0 && bytes[end - 1] === 0) end -= 1;
  if (end === 0) return undefined;
  const body = bytes.subarray(0, end);
  for (const byte of body) {
    if (byte < 0x20 || byte > 0x7e) return undefined;
  }
  return body.toString('ascii');
}

/**
 * Reads a token's symbol, trying the string ABI first and the bytes32 form only
 * when that read fails. A token that answers neither is still a FAILED read.
 */
export async function readTokenSymbol(input: {
  string: () => Promise<string>;
  bytes32: () => Promise<Hex>;
}): Promise<string> {
  try {
    return await input.string();
  } catch (stringError) {
    let raw: Hex;
    try {
      raw = await input.bytes32();
    } catch {
      // strict: the original string-form failure is the one reported
      throw stringError;
    }
    const decoded = decodeBytes32Symbol(raw);
    if (decoded === undefined) throw stringError;
    return decoded;
  }
}

/** The chain reads this builder needs. Injected, so a test holds the chain still. */
export interface ChainReads {
  reservesList: () => Promise<readonly Address[]>;
  getCode: (address: Address) => Promise<string | undefined>;
  symbolOf: (address: Address) => Promise<string | undefined>;
  decimalsOf: (address: Address) => Promise<number | undefined>;
  /** The pool for a hop, or undefined when the factory has none at that tier. */
  getPool: (from: Address, to: Address, fee: number) => Promise<Address | undefined>;
  /** Optional live liquidity read; a zero or failed read drops the path that needs the pool. */
  liquidityOf?: (
    pool: Address,
  ) => Promise<{ liquidity: bigint; block: bigint } | { failed: string; block: bigint }>;
}
import { pathHops, planPaths, reserveRefusal, type PlanRow } from './allow-paths.js';
import { encodePath, pathHash, type AllowedPath } from './flash.js';
import { liquidityReadFailureRefusal, zeroLiquidityRefusal } from './pool-liquidity.js';

export interface ChainPathsInput {
  /** The keeper's labels, e.g. `WETH → USDC, 0.05%`. */
  labels: readonly { label: string }[];
  /** Token addresses by symbol, read on chain. */
  reserves: ReadonlyMap<string, Address>;
  /** The Uniswap V3 pool for a hop at a fee, or undefined when there is none. */
  poolAt: (from: Address, to: Address, fee: number) => Address | undefined;
  /** Optional live liquidity read for a pool; undefined skips the check for pure callers. */
  liquidityAt?: (
    pool: Address,
  ) => { liquidity: bigint; block: bigint } | { failed: string; block: bigint } | undefined;
}

export interface BuiltPath extends AllowedPath {
  /** keccak256 of the packed bytes, the contract's key. */
  hash: `0x${string}`;
}

export interface ChainPathsResult {
  paths: BuiltPath[];
  /** Paths this chain cannot build, with the reason to print. */
  dropped: { label: string; reason: string }[];
  /** One line per row, so a caller can print the same list the tool prints. */
  rows: PlanRow[];
}

/**
 * Builds one chain's paths from its own reserves, and says why each dropped path
 * was dropped.
 *
 * Pure: the reserves and the pools are arguments, so a test holds the chain still.
 */
export function planChainPaths(input: ChainPathsInput): ChainPathsResult {
  const rows = planPaths({
    basePaths: input.labels.map((row) => ({ label: row.label })),
    reserves: input.reserves,
    poolAt: input.poolAt,
  });
  const paths: BuiltPath[] = [];
  const dropped: { label: string; reason: string }[] = [];
  for (const row of rows) {
    if (row.status !== 'ok') {
      dropped.push({ label: row.label, reason: row.reason });
      continue;
    }
    const liquidityRefusal = liquidityRefusalForRow(row.path, input.poolAt, input.liquidityAt);
    if (liquidityRefusal !== undefined) {
      dropped.push({ label: row.path.label, reason: liquidityRefusal });
      continue;
    }
    const bytes = encodePath(row.path.addresses, row.path.fees);
    const tokenIn = row.path.addresses[0];
    const tokenOut = row.path.addresses[row.path.addresses.length - 1];
    const fee = row.path.fees[0];
    if (tokenIn === undefined || tokenOut === undefined || fee === undefined) continue;
    paths.push({ label: row.path.label, bytes, hash: pathHash(bytes), tokenIn, tokenOut, fee });
  }
  return { paths, dropped, rows };
}

/** Zero or unreadable liquidity on any hop pool refuses the whole path, with the pool and block named. */
function liquidityRefusalForRow(
  path: { label: string; addresses: Address[]; fees: number[] },
  poolAt: (from: Address, to: Address, fee: number) => Address | undefined,
  liquidityAt:
    | ((pool: Address) => { liquidity: bigint; block: bigint } | { failed: string; block: bigint } | undefined)
    | undefined,
): string | undefined {
  if (liquidityAt === undefined) return undefined;
  for (let index = 0; index < path.fees.length; index += 1) {
    const from = path.addresses[index];
    const to = path.addresses[index + 1];
    const fee = path.fees[index];
    if (from === undefined || to === undefined || fee === undefined) continue;
    const pool = poolAt(from, to, fee);
    if (pool === undefined) continue;
    const read = liquidityAt(pool);
    if (read === undefined) {
      return liquidityReadFailureRefusal({
        pool,
        block: 'unknown',
        label: path.label,
        reason: 'no liquidity read was made for this hop pool',
      });
    }
    if ('failed' in read) {
      return liquidityReadFailureRefusal({ pool, block: read.block, label: path.label, reason: read.failed });
    }
    const refusal = zeroLiquidityRefusal({ pool, liquidity: read.liquidity, block: read.block, label: path.label });
    if (refusal !== undefined) return refusal;
  }
  return undefined;
}

/** Every hop any label needs, before the pools are read. */
function wantedHops(input: {
  labels: readonly { label: string }[];
  reserves: ReadonlyMap<string, Address>;
}): { from: Address; to: Address; fee: number }[] {
  const seen = new Set<string>();
  const hops: { from: Address; to: Address; fee: number }[] = [];
  for (const row of input.labels) {
    const hopsForLabel = pathHops({ label: row.label, reserves: input.reserves });
    if (hopsForLabel === undefined) continue;
    for (let index = 0; index < hopsForLabel.fees.length; index += 1) {
      const from = hopsForLabel.addresses[index];
      const to = hopsForLabel.addresses[index + 1];
      const fee = hopsForLabel.fees[index];
      if (from === undefined || to === undefined || fee === undefined) continue;
      const key = `${from}:${to}:${fee}`;
      if (seen.has(key)) continue;
      seen.add(key);
      hops.push({ from, to, fee });
    }
  }
  return hops;
}

/**
 * The keeper's start refusal when a path it can build is not allowed on chain.
 *
 * This is the failure Chenzo asked to remove: a keeper that starts, builds routes
 * the contract will refuse, and looks healthy while every swap reverts. One path
 * is enough to stop the start, and the line names it.
 */
export function unallowedRefusal(input: {
  allowedHashes: readonly string[];
  paths: readonly BuiltPath[];
}): string | undefined {
  const allowed = new Set(input.allowedHashes.map((hash) => hash.toLowerCase()));
  const missing = input.paths.filter((path) => !allowed.has(path.hash.toLowerCase()));
  if (missing.length === 0) return undefined;
  const named = missing.map((path) => `${path.label} (${path.hash})`).join(', ');
  return (
    `refusing to start: ${missing.length} swap path(s) the keeper can build are not allowed on the contract: ${named}. ` +
    'Run `npm run allow:paths` with the owner key, or remove the path from the list. Nothing was signed.'
  );
}

/**
 * Reads one chain and builds its paths.
 *
 * This is the only builder. The keeper calls it at startup, and
 * `scripts/allow-paths.ts` calls it for the same chain, so their hashes cannot
 * disagree.
 */
export async function readChainPaths(input: {
  labels: readonly { label: string }[];
  reads: ChainReads;
}): Promise<{ plan: ChainPathsResult; failures: TokenFailure[] }> {
  const reserves = await input.reads.reservesList();
  const codes = new Map<Address, string | undefined>();
  const symbols = new Map<Address, string | undefined>();
  const decimals = new Map<Address, number | undefined>();
  const readFailures: TokenFailure[] = [];
  // Every reserve is read at the same time: code, symbol and decimals are
  // independent chain reads, and one slow token must not hold the others back.
  // A read that throws is still a FAILED read, recorded with its reason. It is
  // never turned into "no token" or "no pool": that is how a path disappears
  // quietly.
  const reserveReads = await Promise.all(
    reserves.map(async (address) => {
      const [code, symbol, decimal] = await Promise.allSettled([
        input.reads.getCode(address),
        input.reads.symbolOf(address),
        input.reads.decimalsOf(address),
      ]);
      const failed = [code, symbol, decimal].find((result) => result.status === 'rejected') as
        | PromiseRejectedResult
        | undefined;
      return { address, code, symbol, decimal, failed };
    }),
  );
  for (const read of reserveReads) {
    if (read.failed !== undefined) {
      // strict: the reason is recorded in readFailures and refuses the start.
      readFailures.push({
        symbol: read.address,
        reason: `could not read the token: ${String(read.failed.reason).slice(0, 160)}`,
      });
      continue;
    }
    codes.set(read.address, read.code.status === 'fulfilled' ? read.code.value : undefined);
    symbols.set(read.address, read.symbol.status === 'fulfilled' ? read.symbol.value : undefined);
    decimals.set(read.address, read.decimal.status === 'fulfilled' ? read.decimal.value : undefined);
  }
  const tokens = tokenMap({
    reserves,
    codeOf: (address) => codes.get(address),
    symbolOf: (address) => symbols.get(address),
    decimalsOf: (address) => decimals.get(address),
  });
  const poolByHop = new Map<string, Address>();
  const liquidityByPool = new Map<string, { liquidity: bigint; block: bigint } | { failed: string; block: bigint }>();
  const hopReads = await Promise.all(
    wantedHops({ labels: input.labels, reserves: tokens.map }).map(async (hop) => {
      const pool = await input.reads.getPool(hop.from, hop.to, hop.fee);
      const liquidity =
        pool !== undefined && input.reads.liquidityOf !== undefined ? await input.reads.liquidityOf(pool) : undefined;
      return { hop, pool, liquidity };
    }),
  );
  for (const { hop, pool, liquidity } of hopReads) {
    if (pool !== undefined) {
      poolByHop.set(`${hop.from}:${hop.to}:${hop.fee}`, pool);
      if (liquidity !== undefined) liquidityByPool.set(pool.toLowerCase(), liquidity);
    }
  }

  const plan = planChainPaths({
    labels: input.labels,
    reserves: tokens.map,
    poolAt: (from, to, fee) => poolByHop.get(`${from}:${to}:${fee}`),
    ...(input.reads.liquidityOf === undefined
      ? {}
      : { liquidityAt: (pool: Address) => liquidityByPool.get(pool.toLowerCase()) }),
  });
  return { plan, failures: [...readFailures, ...tokens.failures] };
}

/** One build, kept for the process, with how long it took. */
export interface BuiltChainPlan {
  plan: ChainPathsResult;
  failures: TokenFailure[];
  /** Milliseconds the build spent on RPC reads. 0 when it came from the cache. */
  durationMs: number;
  /** True when this call reused a build from earlier in the process. */
  cached: boolean;
}

/**
 * Keeps one build per chain and contract for the life of the process.
 *
 * A keeper restart in the same process — `--once` in a loop, a supervisor that
 * re-enters the start, a test that starts twice — would otherwise repeat about
 * forty reads of the reserve list, symbols and pools. The build is cached as a
 * promise, so two starts that overlap wait on one burst, not two.
 */
export class PathPlanCache {
  private readonly built = new Map<string, Promise<BuiltChainPlan>>();

  async get(
    key: string,
    build: () => Promise<{ plan: ChainPathsResult; failures: TokenFailure[] }>,
  ): Promise<BuiltChainPlan> {
    const kept = this.built.get(key);
    if (kept !== undefined) return { ...(await kept), cached: true };
    const started = performance.now();
    const pending = build().then((value) => ({
      ...value,
      durationMs: Math.round(performance.now() - started),
      cached: false,
    }));
    this.built.set(key, pending);
    try {
      return { ...(await pending) };
    } catch (error) {
      // A failed build is not kept: the next start must try again, not read a failure.
      this.built.delete(key);
      throw error;
    }
  }

  /** How many builds this process holds. */
  get size(): number {
    return this.built.size;
  }
}

/** A token the chain did not verify, with the reason. */
export interface TokenFailure {
  symbol: string;
  reason: string;
}

/**
 * Turns raw reserve reads into the symbol map, refusing a token with no code or
 * no usable decimals. A read that could not be made is a failure, never a token.
 */
function tokenMap(input: {
  reserves: readonly Address[];
  codeOf: (address: Address) => string | undefined;
  symbolOf: (address: Address) => string | undefined;
  decimalsOf: (address: Address) => number | undefined;
}): { map: Map<string, Address>; failures: TokenFailure[] } {
  const map = new Map<string, Address>();
  const failures: TokenFailure[] = [];
  for (const address of input.reserves) {
    const symbol = input.symbolOf(address);
    const decimals = input.decimalsOf(address);
    const refusal = reserveRefusal({
      symbol: symbol ?? address,
      address,
      code: input.codeOf(address),
      decimals,
    });
    if (refusal !== undefined) {
      failures.push({ symbol: symbol ?? address, reason: refusal });
      continue;
    }
    if (symbol !== undefined && !map.has(symbol)) map.set(symbol, address);
  }
  return { map, failures };
}
