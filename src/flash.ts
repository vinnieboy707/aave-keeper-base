// PURPOSE: Flash — keeper module. Its exported behavior is guarded by tests and by callers in src/.
/**
 * flash — keeper module. Its exported behavior is guarded by tests and by callers in src/.
 */
import { concat, keccak256, numberToHex, zeroAddress, type Address, type Hex } from 'viem';
import { pathAllowlistAbi, uniswapFactoryAbi, uniswapPoolAbi } from './abi.js';
import type { KeeperClient } from './chain.js';
import type { Config } from './config.js';
import { readPoolLiquidity, zeroLiquidityRefusal } from './pool-liquidity.js';

interface Route {
  fee: number;
  liquidity: bigint;
}

const CACHE_TTL = 5 * 60_000;
const cache = new Map<string, { at: number; value: Hex }>();

/** The allowlisted weETH/WETH exit and the deeper pool the per-account selector may choose. */
export const WEETH_ALLOWED_POOL_LABEL = 'weETH → WETH, 0.01%';
export const WEETH_DEEPER_POOL_LABEL = 'weETH → WETH, 0.05%';
/** The env flag that turns the deeper-pool selector on; off by default. */
export const WEETH_DEEPER_POOL_ENV = 'WEETH_DEEPER_POOL';

/** The Base tokens the allowlisted paths exit through, by symbol. */
const TOKENS: Record<string, Address> = {
  cbETH: '0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22',
  USDbC: '0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA',
  wstETH: '0xc1CBa3fCea344f92D9239c08C0568f6F2F0ee452',
  weETH: '0x04C0599Ae5A44757c0af6F9eC3b93da8976c150A',
  cbBTC: '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf',
  EURC: '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42',
  AAVE: '0x63706e401c06ac8513145b7687A14804d17f814b',
  tBTC: '0x236aa50979D5f3De3Bd1Eeb40E81137F22ab794b',
  WETH: '0x4200000000000000000000000000000000000006',
  USDC: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
};

/** The key v2 stores: `allowedPath[keccak256(swapPath)]`. */
export function pathHash(bytes: Hex): Hex {
  return keccak256(bytes);
}

/**
 * The first and last token of a packed path, plus its first fee.
 *
 * A one-hop path is 43 bytes (20 + 3 + 20). Longer paths decode to their ends,
 * which is what a direction check needs: the keeper asks "is there an allowed
 * path from this collateral to this debt", not "which pool comes second".
 */
export function decodePathEnds(bytes: Hex): { tokenIn: Address; tokenOut: Address; fee: number } | undefined {
  const hex = bytes.slice(2);
  if (hex.length < 86 || hex.length % 2 !== 0) return undefined;
  const fee = Number.parseInt(hex.slice(40, 46), 16);
  return {
    tokenIn: `0x${hex.slice(0, 40)}` as Address,
    tokenOut: `0x${hex.slice(hex.length - 40)}` as Address,
    fee,
  };
}

/**
 * The hops of a packed path, in order.
 *
 * A one-hop path is 43 bytes (20 + 3 + 20) and a two-hop path is 66. The last hop
 * is the one that pays out the debt asset, so it is also the pool whose balance
 * is the exit depth of the route: a tBTC -> cbBTC -> USDC path can be blocked by
 * the cbBTC/USDC pool even when the tBTC/cbBTC pool is deep.
 */
export function decodePathHops(bytes: Hex): { tokenIn: Address; tokenOut: Address; fee: number }[] | undefined {
  const hex = bytes.slice(2);
  if (hex.length % 2 !== 0) return undefined;
  const tokenChars = 40;
  const feeChars = 6;
  const hopChars = tokenChars + feeChars;
  if (hex.length < tokenChars * 2 + feeChars) return undefined;
  if ((hex.length - tokenChars) % hopChars !== 0) return undefined;

  const hops: { tokenIn: Address; tokenOut: Address; fee: number }[] = [];
  let offset = 0;
  while (offset + hopChars + tokenChars <= hex.length) {
    const tokenIn = `0x${hex.slice(offset, offset + tokenChars)}` as Address;
    const fee = Number.parseInt(hex.slice(offset + tokenChars, offset + tokenChars + feeChars), 16);
    const tokenOut = `0x${hex.slice(offset + hopChars, offset + hopChars + tokenChars)}` as Address;
    hops.push({ tokenIn, tokenOut, fee });
    offset += hopChars;
  }
  return hops.length === 0 ? undefined : hops;
}

/** One path the spec records, with the direction the keeper can use it for. */
export interface AllowedPath {
  label: string;
  bytes: Hex;
  hash: Hex;
  tokenIn: Address;
  tokenOut: Address;
  fee: number;
}

/**
 * Allowed-path venue fee reads (read-only `fee()` scans, no allowed path changed):
 * - Base: `data/base-venues.json`.
 * - Ethereum: `data/ethereum-venue-fees-2026-12-21.json`, block 26680818, host
 *   ethereum-rpc.publicnode.com, read 2026-12-21 11:21:53 PST: 14 hop rows,
 *   13 unique pools, every `fee()` matches the label; USDbC/WETH dropped because
 *   USDbC is not an Aave reserve on Ethereum. Re-read of the cbBTC/WETH 1% pool
 *   0xce1790BB9f2327525d5e99B2C2b92EB5a486c6f8: liquidity 0 at block 26681474,
 *   host eth.drpc.org, read 2026-12-21 13:33:20 PST; zero active liquidity and
 *   dust balances mean that allowed path is unusable at both reads.
 * - Arbitrum: `data/arbitrum-venue-fees-2026-12-21.json`, block 535448941, host
 *   arb1.arbitrum.io, read 2026-12-21 11:21:54 PST: 5 hop rows, 4 unique pools,
 *   every `fee()` matches the label; 10 hops dropped because cbETH, USDbC,
 *   cbBTC, EURC and tBTC/cbBTC are not Aave reserves on Arbitrum.
 */
/** One-hop paths: the two WETH/USDC rows and the twelve the Base scan put forward. */
const SINGLE_HOP: AllowedPath[] = [
  { label: 'WETH → USDC, 0.05%', fee: 500 },
  { label: 'USDC → WETH, 0.05%', fee: 500 },
  { label: 'cbETH → WETH, 0.01%', fee: 100 },
  { label: 'cbETH → WETH, 0.05%', fee: 500 },
  { label: 'USDbC → WETH, 0.05%', fee: 500 },
  { label: 'wstETH → WETH, 0.01%', fee: 100 },
  { label: 'weETH → WETH, 0.01%', fee: 100 },
  // The deeper mainnet weETH/WETH 0.05% pool (0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3).
  // It is in the path list so the owner step can allow it, but PathAllowlist never
  // returns it without the WEETH_DEEPER_POOL flag and a per-account net win.
  { label: WEETH_DEEPER_POOL_LABEL, fee: 500 },
  { label: 'cbBTC → WETH, 0.05%', fee: 500 },
  { label: 'cbBTC → WETH, 0.3%', fee: 3000 },
  { label: 'cbBTC → WETH, 1%', fee: 10000 },
  { label: 'cbBTC → USDC, 0.05%', fee: 500 },
  { label: 'cbBTC → USDC, 0.3%', fee: 3000 },
  { label: 'EURC → USDC, 0.05%', fee: 500 },
  { label: 'AAVE → WETH, 0.3%', fee: 3000 },
].map(({ label, fee }) => {
  const [from, to] = label.split(' → ');
  const tokenIn = TOKENS[from ?? ''] as Address;
  const tokenOut = TOKENS[to?.split(',')[0] ?? ''] as Address;
  if (tokenIn === undefined || tokenOut === undefined) throw new Error(`unknown token in path ${label}`);
  const bytes = encodePath([tokenIn, tokenOut], [fee]);
  return { label, bytes, hash: pathHash(bytes), tokenIn, tokenOut, fee };
});

/**
 * Two-hop paths for an asset with no deep pool against WETH or USDC.
 *
 * tBTC has none: at block 68,572,581 its best V3 pool against WETH held 3,477 USD
 * and against USDC nothing. Its 0.01% pool against cbBTC held 44,801 USD of cbBTC,
 * and cbBTC has deep pools against both, so the exit is tBTC -> cbBTC -> WETH or
 * USDC. The live contract takes a packed path of any length through
 * `SwapRouter02.exactInput`, so this needs no contract change: the allowlist key
 * is the keccak of these 66 bytes.
 */
const TWO_HOP: AllowedPath[] = [
  {
    label: 'tBTC → cbBTC 0.01% → USDC 0.05%',
    tokens: ['tBTC', 'cbBTC', 'USDC'],
    fees: [100, 500],
  },
  {
    label: 'tBTC → cbBTC 0.01% → WETH 0.05%',
    tokens: ['tBTC', 'cbBTC', 'WETH'],
    fees: [100, 500],
  },
].map(({ label, tokens, fees }) => {
  const addresses = tokens.map((symbol) => {
    const address = TOKENS[symbol];
    if (address === undefined) throw new Error(`unknown token in path ${label}`);
    return address;
  });
  const bytes = encodePath(addresses, fees);
  const tokenIn = addresses[0] as Address;
  const tokenOut = addresses[addresses.length - 1] as Address;
  return { label, bytes, hash: pathHash(bytes), tokenIn, tokenOut, fee: fees[0] ?? 0 };
});

/**
 * Every path the spec records, in spec order: the two WETH <-> USDC rows v2
 * allowed, then the twelve single-hop exits the Base scan of block 68,567,132 put
 * forward (deepest exit first), the deeper weETH/WETH 0.05% row, then the two
 * tBTC two-hop exits. Bytes and keys were both read from the chain, so this
 * table is the fixed point: `tests/flash.test.ts` checks every hash against its
 * bytes and checks the whole table against `spec/keeper.spec.json`. Being on this
 * list is not permission: `PathAllowlist.load` reads `allowedPath` on the
 * contract, and only what it answers `true` for is ever used. v4 allows sixteen:
 * the owner allowed each one at 2026-12-12 02:10 UTC, and the spec records the
 * block, the time and the transaction of each event. The deeper weETH/WETH 0.05%
 * row is not allowed on chain at mainnet block 26,666,174, so it stays unselected
 * until the owner allows it and WEETH_DEEPER_POOL is on.
 */
export const SWAP_PATHS: AllowedPath[] = [...SINGLE_HOP, ...TWO_HOP];

/**
 * The per-account selector rule decided in e6e67a3
 * (docs/profit/weeth-pool-selector-2026-12-19.md).
 *
 * The deeper weETH/WETH 0.05% pool may be used for an account only when both
 * quoted nets are finite, the deeper net at its own first-call size clears the
 * floor (net after gas at least gas + minProfitOverGasUsd) and is strictly
 * greater than the allowlisted 0.01% net. A tie, a missing quote or a lower net
 * stays on the allowlisted 0.01% pool.
 */
export type WeethPoolChoice = '0.01%' | '0.05%';

export interface WeethSelectorInput {
  allowlistedNetUsd: number;
  deeperNetUsd: number;
  floorUsd: number;
}

export interface WeethSelectorDecision {
  choice: WeethPoolChoice;
  reason?: string;
}

export function selectWeethPoolPath(input: WeethSelectorInput): WeethSelectorDecision {
  if (!Number.isFinite(input.allowlistedNetUsd) || !Number.isFinite(input.deeperNetUsd)) {
    return { choice: '0.01%', reason: 'a pool net is missing or not finite, so the deeper pool is refused' };
  }
  if (input.deeperNetUsd < input.floorUsd) {
    return {
      choice: '0.01%',
      reason: `deeper net ${input.deeperNetUsd.toFixed(2)} USD is below the floor ${input.floorUsd.toFixed(2)} USD`,
    };
  }
  if (input.deeperNetUsd <= input.allowlistedNetUsd) {
    return {
      choice: '0.01%',
      reason: `deeper net ${input.deeperNetUsd.toFixed(2)} USD does not beat the allowlisted net ${input.allowlistedNetUsd.toFixed(2)} USD`,
    };
  }
  return { choice: '0.05%', reason: `deeper net ${input.deeperNetUsd.toFixed(2)} USD beats the allowlisted net ${input.allowlistedNetUsd.toFixed(2)} USD` };
}

/**
 * The labels the keeper builds for the current flag, so nothing changes today:
 * with WEETH_DEEPER_POOL off the deeper path is not built or read at all.
 */
export function activeSwapPathLabels(input: { deeperPoolEnabled: boolean }): { label: string }[] {
  return SWAP_PATHS.filter((path) => input.deeperPoolEnabled || path.label !== WEETH_DEEPER_POOL_LABEL).map(
    (path) => ({ label: path.label }),
  );
}

/**
 * The on-chain allowlist, read once.
 *
 * The keeper must never build a path the contract will refuse: a refused path
 * costs a simulation and, on a real send, gas for a guaranteed revert. So the
 * list is read from `allowedPath` on v2 at startup and every route the keeper
 * builds comes from it. A failed read is a hard error, not an empty list: an
 * empty allowlist that looks loaded is how the keeper runs blind.
 */
/** The one read the allowlist needs from a client; a full keeper client satisfies it. */
export type AllowlistClient = Pick<KeeperClient, 'readContract'>;

/** The reads and config the pre-send liquidity guard needs; a full keeper client satisfies both. */
export type SwapPathClient = Pick<KeeperClient, 'readContract' | 'getBlockNumber'>;
export type SwapPathConfig = Pick<Config, 'swapFactory' | 'weth' | 'swapFeeTiers'>;

export class PathAllowlist {
  private readonly client: AllowlistClient;
  private readonly paths: AllowedPath[];
  private readonly address: Address;
  private readonly deeperPoolEnabled: boolean;
  private loaded: AllowedPath[] = [];

  /**
   * `address` is the v2 contract the list belongs to. It is passed in rather
   * than read from the spec: runtime plumbing stays Tier 1 and does not depend
   * on the documentation tree (`npm run check:criticality` enforces that). The
   * spec and this list are held equal by `tests/flash.test.ts`, not by an import.
   */
  constructor(
    client: AllowlistClient,
    address: Address,
    paths: AllowedPath[],
    options: { deeperPoolEnabled?: boolean } = {},
  ) {
    this.client = client;
    this.address = address;
    this.paths = paths;
    this.deeperPoolEnabled = options.deeperPoolEnabled === true;
  }

  static fromList(
    client: AllowlistClient,
    address: Address,
    paths = SWAP_PATHS,
    options: { deeperPoolEnabled?: boolean } = {},
  ): PathAllowlist {
    return new PathAllowlist(client, address, paths, options);
  }

  /** True when the deeper weETH/WETH selector flag is on. Off by default. */
  get deeperPoolFlag(): boolean {
    return this.deeperPoolEnabled;
  }

  /** The contract the list was read from. */
  get contractAddress(): Address {
    return this.address;
  }

  /** The paths the contract currently accepts. */
  get allowed(): readonly AllowedPath[] {
    return this.loaded;
  }

  /** Every path the spec records, allowed or not. */
  get all(): readonly AllowedPath[] {
    return this.paths;
  }

  async load(): Promise<{ allowed: number; refused: AllowedPath[] }> {
    const allowed: AllowedPath[] = [];
    const refused: AllowedPath[] = [];
    for (const path of this.paths) {
      const yes = await this.client.readContract({
        address: this.address,
        abi: pathAllowlistAbi,
        functionName: 'allowedPath',
        args: [path.hash],
      });
      if (yes === true) allowed.push(path);
      else refused.push(path);
    }
    this.loaded = allowed;
    return { allowed: allowed.length, refused };
  }

  /**
   * The first allowed allowlisted path from `tokenIn` to `tokenOut`, in spec
   * order. The deeper weETH/WETH 0.05% path is never returned here: it is only
   * used through `chooseForAccount`, which needs the per-account net comparison
   * and the flag.
   */
  resolve(tokenIn: Address, tokenOut: Address): AllowedPath | undefined {
    const from = tokenIn.toLowerCase();
    const to = tokenOut.toLowerCase();
    return this.loaded.find(
      (path) =>
        path.label !== WEETH_DEEPER_POOL_LABEL &&
        path.tokenIn.toLowerCase() === from &&
        path.tokenOut.toLowerCase() === to,
    );
  }

  /** The allowed deeper weETH/WETH 0.05% path, or undefined when the chain refuses it. */
  resolveDeeper(tokenIn: Address, tokenOut: Address): AllowedPath | undefined {
    const from = tokenIn.toLowerCase();
    const to = tokenOut.toLowerCase();
    return this.loaded.find(
      (path) =>
        path.label === WEETH_DEEPER_POOL_LABEL &&
        path.tokenIn.toLowerCase() === from &&
        path.tokenOut.toLowerCase() === to,
    );
  }

  /**
   * The per-account path choice for the weETH/WETH pair.
   *
   * With the flag off, or any pair other than the allowlisted weETH/WETH 0.01%
   * exit, this is `resolve`. With the flag on it applies the selector rule from
   * e6e67a3: the deeper pool is chosen only when its quoted net beats the
   * allowlisted net and clears the floor, and only when the chain allows the
   * deeper path. When the deeper path would win but the chain does not allow it,
   * the choice refuses the deeper path, names why and stays on 0.01%.
   */
  chooseForAccount(input: {
    account: Address;
    tokenIn: Address;
    tokenOut: Address;
    allowlistedNetUsd: number;
    deeperNetUsd: number;
    floorUsd: number;
  }): { path: AllowedPath | undefined; choice: WeethPoolChoice | 'none'; refusedDeeper?: string } {
    const allowlisted = this.resolve(input.tokenIn, input.tokenOut);
    if (!this.deeperPoolEnabled || allowlisted?.label !== WEETH_ALLOWED_POOL_LABEL) {
      return { path: allowlisted, choice: allowlisted === undefined ? 'none' : '0.01%' };
    }
    const decision = selectWeethPoolPath({
      allowlistedNetUsd: input.allowlistedNetUsd,
      deeperNetUsd: input.deeperNetUsd,
      floorUsd: input.floorUsd,
    });
    if (decision.choice !== '0.05%') return { path: allowlisted, choice: '0.01%' };
    const deeper = this.resolveDeeper(input.tokenIn, input.tokenOut);
    if (deeper === undefined) {
      return {
        path: allowlisted,
        choice: '0.01%',
        refusedDeeper:
          `deeper swap path ${WEETH_DEEPER_POOL_LABEL} is not allowed on chain for ${input.account}: refused, ` +
          `staying on the allowlisted ${allowlisted.label}`,
      };
    }
    return { path: deeper, choice: '0.05%' };
  }
}

/**
 * Uniswap V3 packed path: token(20) + fee(3) + token(20) [+ fee(3) + token(20)].
 * Pure and exported so the encoding can be tested directly.
 */
export function encodePath(tokens: Address[], fees: number[]): Hex {
  if (tokens.length < 2) throw new Error('a swap path needs at least two tokens');
  if (fees.length !== tokens.length - 1) throw new Error('a swap path needs exactly one fee per hop');

  const parts: Hex[] = [];
  tokens.forEach((token, index) => {
    parts.push(token);
    const fee = fees[index];
    if (fee !== undefined) parts.push(numberToHex(fee, { size: 3 }));
  });
  return concat(parts);
}

/**
 * Builds the route that converts seized collateral back into the debt asset.
 * Nothing is assumed about which pools exist: every configured fee tier is
 * looked up on the factory and the deepest pool with real liquidity wins. If
 * nothing is liquid, the keeper refuses the opportunity instead of signing a
 * swap that cannot repay the flash loan.
 */
export async function swapPathFor(
  client: SwapPathClient,
  cfg: SwapPathConfig,
  tokenIn: Address,
  tokenOut: Address,
  allowlist?: PathAllowlist,
): Promise<Hex> {
  if (tokenIn.toLowerCase() === tokenOut.toLowerCase()) {
    throw new Error('collateral and debt are the same asset, there is nothing to swap');
  }

  // With an allowlist the answer is the contract's, not the factory's: a path
  // that is not allowed on chain would revert `PathNotAllowed` after the flash
  // loan is live. No fallback, because every fallback is an unlisted path.
  if (allowlist !== undefined) {
    const hit = allowlist.resolve(tokenIn, tokenOut);
    if (hit === undefined) {
      throw new Error(
        `no allowed swap path ${tokenIn} -> ${tokenOut}: the contract would revert PathNotAllowed`,
      );
    }
    // Pre-send zero-liquidity guard: every hop's pool is read at the current
    // block before the path is returned. A zero read or a failed read refuses
    // the route with the pool and block named; a path that is allowed on chain
    // is still never sent into an empty pool.
    await refuseZeroLiquidityPath(client, cfg, hit);
    return hit.bytes;
  }

  const key = `${cfg.swapFactory}:${tokenIn}:${tokenOut}`.toLowerCase();
  const hit = cache.get(key);
  if (hit !== undefined && Date.now() - hit.at < CACHE_TTL) return hit.value;

  const direct = await bestPool(client, cfg, tokenIn, tokenOut);
  let path: Hex;

  if (direct !== undefined) {
    path = encodePath([tokenIn, tokenOut], [direct.fee]);
  } else {
    const legIn = await bestPool(client, cfg, tokenIn, cfg.weth);
    const legOut = await bestPool(client, cfg, cfg.weth, tokenOut);
    if (legIn === undefined || legOut === undefined) {
      throw new Error(
        `no liquid Uniswap V3 route ${tokenIn} -> ${tokenOut} at fee tiers ${cfg.swapFeeTiers.join(',')}`,
      );
    }
    path = encodePath([tokenIn, cfg.weth, tokenOut], [legIn.fee, legOut.fee]);
  }

  cache.set(key, { at: Date.now(), value: path });
  return path;
}

/**
 * The swap path the keeper sends: a path the opportunity already carries is
 * read live too. A chosen path skips the allowlist resolve, never the
 * zero-liquidity guard, so a pool that drained after the path was chosen is
 * refused before send, with the pool and block named.
 */
export async function sendSwapPathFor(
  client: SwapPathClient,
  cfg: SwapPathConfig,
  tokenIn: Address,
  tokenOut: Address,
  allowlist?: PathAllowlist,
  chosen?: AllowedPath,
): Promise<Hex> {
  if (chosen !== undefined) {
    await refuseZeroLiquidityPath(client, cfg, chosen);
    return chosen.bytes;
  }
  return swapPathFor(client, cfg, tokenIn, tokenOut, allowlist);
}

/**
 * Refuses an allowlisted path whose pool has zero active liquidity (or whose
 * liquidity cannot be read) before it is built into calldata and sent.
 */
async function refuseZeroLiquidityPath(
  client: SwapPathClient,
  cfg: SwapPathConfig,
  path: AllowedPath,
): Promise<void> {
  const hops = decodePathHops(path.bytes);
  if (hops === undefined) {
    throw new Error(`swap path ${path.label} has no decodable hops; route refused before send`);
  }
  const block = await client.getBlockNumber();
  for (const hop of hops) {
    const pool = await client.readContract({
      address: cfg.swapFactory,
      abi: uniswapFactoryAbi,
      functionName: 'getPool',
      args: [hop.tokenIn, hop.tokenOut, hop.fee],
    });
    if (pool === zeroAddress) {
      throw new Error(
        `no pool for hop ${hop.tokenIn}/${hop.tokenOut} at fee ${hop.fee} while checking ${path.label}; ` +
          'route refused before send',
      );
    }
    const read = await readPoolLiquidity({
      client,
      pool: pool as `0x${string}`,
      blockNumber: block,
      label: path.label,
    });
    if (!read.ok) throw new Error(read.reason);
    const refusal = zeroLiquidityRefusal({
      pool: pool as string,
      liquidity: read.liquidity,
      block,
      label: path.label,
    });
    if (refusal !== undefined) throw new Error(refusal);
  }
}

async function bestPool(
  client: SwapPathClient,
  cfg: SwapPathConfig,
  tokenA: Address,
  tokenB: Address,
): Promise<Route | undefined> {
  const candidates = await Promise.all(
    cfg.swapFeeTiers.map(async (fee) => {
      const pool = await client.readContract({
        address: cfg.swapFactory,
        abi: uniswapFactoryAbi,
        functionName: 'getPool',
        args: [tokenA, tokenB, fee],
      });
      if (pool === zeroAddress) return undefined;

      const liquidity = await client
        .readContract({ address: pool, abi: uniswapPoolAbi, functionName: 'liquidity' })
        // strict: an unreadable pool counts as no liquidity, so the route is skipped and the caller reports the missing route
        .catch(() => 0n);
      return { fee, liquidity };
    }),
  );

  const viable = candidates.filter((c): c is Route => c !== undefined && c.liquidity > 0n);
  if (viable.length === 0) return undefined;
  return viable.reduce((best, route) => (route.liquidity > best.liquidity ? route : best));
}
