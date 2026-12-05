import { concat, numberToHex, zeroAddress, type Address, type Hex } from 'viem';
import { uniswapFactoryAbi, uniswapPoolAbi } from './abi.js';
import type { KeeperClient } from './chain.js';
import type { Config } from './config.js';

interface Route {
  fee: number;
  liquidity: bigint;
}

const CACHE_TTL = 5 * 60_000;
const cache = new Map<string, { at: number; value: Hex }>();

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
  client: KeeperClient,
  cfg: Config,
  tokenIn: Address,
  tokenOut: Address,
): Promise<Hex> {
  if (tokenIn.toLowerCase() === tokenOut.toLowerCase()) {
    throw new Error('collateral and debt are the same asset, there is nothing to swap');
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

async function bestPool(
  client: KeeperClient,
  cfg: Config,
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
        // strict: an unreadable pool counts as no liquidity, so the route is skipped and the caller reports it
        .catch(() => 0n);
      return { fee, liquidity };
    }),
  );

  const viable = candidates.filter((c): c is Route => c !== undefined && c.liquidity > 0n);
  if (viable.length === 0) return undefined;
  return viable.reduce((best, route) => (route.liquidity > best.liquidity ? route : best));
}
