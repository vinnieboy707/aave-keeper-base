// PURPOSE: Zero-liquidity pool guard.
/**
 * Zero-liquidity pool guard.
 *
 * A failed attempt is any attempt that does not make money. The cbBTC/WETH 1%
 * pool on Ethereum mainnet (0xce1790BB9f2327525d5e99B2C2b92EB5a486c6f8) read
 * `liquidity()` = 0 on two hosts at blocks 26692909 and 26692913 on 2026-12-23
 * (read 03:51:46 PST and 03:52:28 PST), and its $100 quote reverted with
 * `Unexpected error`. The pool entry is not deleted: it stays recorded and is
 * marked blocked. This module is the live guard: every route reads the pool's
 * `liquidity()` at the pinned block before it is quoted, ranked, planned or
 * sent. A zero read is refused with the pool and the block named; a failed read
 * is refused too (a failed read is not zero and is never permission). When
 * liquidity returns, a fresh read greater than 0 lets the route work again
 * without a code change.
 */
import type { Address, PublicClient } from 'viem';
import { uniswapPoolAbi } from './abi.js';

/** The minimum client this guard needs: one read-only contract call. */
export type PoolLiquidityClient = Pick<PublicClient, 'readContract'>;

/** One liquidity read at one pinned block. Never a zero on a failed read. */
export type PoolLiquidityRead =
  | { ok: true; liquidity: bigint; block: bigint }
  | { ok: false; pool: Address; block: bigint; reason: string };

/** The refusal line for a pool whose `liquidity()` is zero, or undefined when it is positive. */
export function zeroLiquidityRefusal(input: {
  pool: string;
  liquidity: bigint;
  block: bigint | string;
  label?: string;
}): string | undefined {
  if (input.liquidity > 0n) return undefined;
  const label = input.label === undefined ? '' : ` (${input.label})`;
  return (
    `zero active liquidity in pool ${input.pool}${label}: liquidity() returned 0 at block ${String(input.block)}; ` +
    'route refused before ranking or send'
  );
}

/** The refusal line for a liquidity read that failed: fail closed, never treat it as zero or permission. */
export function liquidityReadFailureRefusal(input: {
  pool: string;
  block: bigint | string;
  label?: string;
  reason: string;
}): string {
  const label = input.label === undefined ? '' : ` (${input.label})`;
  return (
    `FAILED liquidity() read for pool ${input.pool}${label} at block ${String(input.block)}: ${input.reason}; ` +
    'route refused before ranking or send (a failed read is not zero)'
  );
}

/** Reads `liquidity()` at the pinned block; a thrown or malformed read is FAILED, never zero. */
export async function readPoolLiquidity(input: {
  client: PoolLiquidityClient;
  pool: Address;
  blockNumber: bigint;
  label?: string;
}): Promise<PoolLiquidityRead> {
  try {
    const raw = await input.client.readContract({
      address: input.pool,
      abi: uniswapPoolAbi,
      functionName: 'liquidity',
      blockNumber: input.blockNumber,
    });
    if (typeof raw !== 'bigint' || raw < 0n) {
      return {
        ok: false,
        pool: input.pool,
        block: input.blockNumber,
        reason: liquidityReadFailureRefusal({
          pool: input.pool,
          block: input.blockNumber,
          ...(input.label === undefined ? {} : { label: input.label }),
          reason: `liquidity() returned ${String(raw)}, which is not a non-negative integer`,
        }),
      };
    }
    return { ok: true, liquidity: raw, block: input.blockNumber };
  } catch (err) {
    const reason = err instanceof Error ? (err.message.split('\n')[0] ?? err.name) : String(err);
    return {
      ok: false,
      pool: input.pool,
      block: input.blockNumber,
      reason: liquidityReadFailureRefusal({
        pool: input.pool,
        block: input.blockNumber,
        ...(input.label === undefined ? {} : { label: input.label }),
        reason,
      }),
    };
  }
}

/** A recorded pool that is blocked, with the reason and the PT read time, kept so it can return. */
export interface BlockedPoolRecord {
  chainId: number;
  label: string;
  pool: Address;
  feeTierBps: number;
  status: 'blocked';
  reason: string;
  /** The read time of the confirming second read, in Pacific time (America/Los_Angeles). */
  readAtPt: string;
  firstReadAtPt: string;
  blocks: readonly number[];
  hosts: readonly string[];
  returnsWhen: string;
}

/**
 * Every pool known to be blocked today. This is a record, not a static refusal:
 * the live guard reads `liquidity()` before ranking, planning and send, so a
 * pool whose liquidity comes back works on the next fresh read without a code
 * change. The pool entry stays in the config, data, spec and eyes lists.
 */
export const BLOCKED_POOLS: readonly BlockedPoolRecord[] = [
  {
    chainId: 1,
    label: 'cbBTC → WETH, 1%',
    pool: '0xce1790BB9f2327525d5e99B2C2b92EB5a486c6f8',
    feeTierBps: 10000,
    status: 'blocked',
    reason: 'zero active liquidity: liquidity() returned 0 and the $100 quote reverted Unexpected error',
    readAtPt: '2026-12-23 03:52:28 PST',
    firstReadAtPt: '2026-12-23 03:51:46 PST',
    blocks: [26692909, 26692913],
    hosts: ['mainnet.gateway.tenderly.co', 'eth-mainnet.public.blastapi.io'],
    returnsWhen: 'a fresh liquidity() read at the pinned block is greater than 0; the guard is live, not a static block',
  },
];

/** The blocked record for one pool on one chain, if any. */
export function blockedPoolFor(pool: string, chainId: number): BlockedPoolRecord | undefined {
  const wanted = pool.toLowerCase();
  return BLOCKED_POOLS.find((entry) => entry.chainId === chainId && entry.pool.toLowerCase() === wanted);
}
