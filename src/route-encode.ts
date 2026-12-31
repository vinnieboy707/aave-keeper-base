// PURPOSE: The calldata the keeper signs for `FlashLiquidator.execute`.
/**
 * The calldata the keeper signs for `FlashLiquidator.execute`.
 *
 * This module is the TypeScript half of a shared fixture: `fixtures/route.json`
 * holds the canonical `abi.encode(route)` and full calldata, `tests/route-encode`
 * re-derives them from the fixture's fields, and the Solidity fork test decodes
 * them and re-encodes its own struct. A field added on one side and forgotten on
 * the other fails a test instead of a transaction.
 */
import { encodeAbiParameters, encodeFunctionData, type Address, type Hex } from 'viem';
import type { FlashProviderKind } from './flash-universe.js';

export const PROVIDER = {
  aave: 1,
  balancer: 2,
  morpho: 3,
  uniswapV3: 4,
  compound: 5,
  euler: 6,
  spark: 7,
  uniswapV2: 8,
  equalizer: 9,
  solo: 10,
  dssFlash: 11,
  aaveBatch: 12,
  balancerV3: 13,
  uniswapV4: 14,
  pancakeV2: 15,
  pancakeV3: 16,
  dodo: 17,
  fluid: 18,
} as const;
export const LEG = { v3: 1, v4: 2 } as const;

export interface ExecutableLeg {
  kind: number;
  tokenIn: Address;
  tokenOut: Address;
  pool: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
  zeroForOne: boolean;
  sqrtPriceLimitX96: bigint;
  minOut: bigint;
}

export interface ExecutableRoute {
  provider: number;
  providerAddress: Address;
  asset: Address;
  amount: bigint;
  minOut: bigint;
  minProfitUsd: bigint;
  deadline: bigint;
  legs: ExecutableLeg[];
}

const LEG_COMPONENTS = [
  { name: 'kind', type: 'uint8' },
  { name: 'tokenIn', type: 'address' },
  { name: 'tokenOut', type: 'address' },
  { name: 'pool', type: 'address' },
  { name: 'fee', type: 'uint24' },
  { name: 'tickSpacing', type: 'int24' },
  { name: 'hooks', type: 'address' },
  { name: 'zeroForOne', type: 'bool' },
  { name: 'sqrtPriceLimitX96', type: 'uint160' },
  { name: 'minOut', type: 'uint256' },
] as const;

export const ROUTE_TUPLE = {
  type: 'tuple',
  components: [
    { name: 'provider', type: 'uint8' },
    { name: 'providerAddress', type: 'address' },
    { name: 'asset', type: 'address' },
    { name: 'amount', type: 'uint256' },
    { name: 'minOut', type: 'uint256' },
    { name: 'minProfitUsd', type: 'uint256' },
    { name: 'deadline', type: 'uint256' },
    { name: 'legs', type: 'tuple[]', components: LEG_COMPONENTS },
  ],
} as const;

export const ROUTE_EXECUTOR_ABI = [
  {
    type: 'function',
    name: 'execute',
    stateMutability: 'nonpayable',
    inputs: [ROUTE_TUPLE],
    outputs: [],
  },
] as const;

/** `abi.encode(route)` — the bytes the Solidity fixture test compares against. */
export function encodeRoute(route: ExecutableRoute): Hex {
  return encodeAbiParameters([ROUTE_TUPLE], [route]);
}

/** Full calldata for `execute(route)`. */
export function encodeExecuteRoute(route: ExecutableRoute): Hex {
  return encodeFunctionData({ abi: ROUTE_EXECUTOR_ABI, functionName: 'execute', args: [route] });
}

/**
 * The universal contract's provider ids, keyed by the universe's kinds. Every
 * kind the universe discovers has an id in the contract's 18-family table;
 * Uniswap V4 borrows through its PoolManager unlock (id 14).
 */
export function providerIdForKind(kind: FlashProviderKind): number | undefined {
  if (kind === 'aave-v3') return PROVIDER.aave;
  if (kind === 'balancer-v2') return PROVIDER.balancer;
  if (kind === 'morpho-blue') return PROVIDER.morpho;
  if (kind === 'uniswap-v3') return PROVIDER.uniswapV3;
  if (kind === 'uniswap-v4') return PROVIDER.uniswapV4;
  if (kind === 'compound-v3') return PROVIDER.compound;
  if (kind === 'euler-v2') return PROVIDER.euler;
  if (kind === 'spark') return PROVIDER.spark;
  if (kind === 'uniswap-v2') return PROVIDER.uniswapV2;
  if (kind === 'equalizer') return PROVIDER.equalizer;
  if (kind === 'solo-margin') return PROVIDER.solo;
  if (kind === 'dss-flash') return PROVIDER.dssFlash;
  // Only a kind the universe does not know has no id.
  return undefined;
}

export interface SingleLegInput {
  providerKind: FlashProviderKind;
  /** The V3 provider pool, when the provider is a pool rather than a protocol. */
  providerAddress?: Address;
  asset: Address;
  amount: bigint;
  /** The collateral the liquidation pays out, and the asset the route must return. */
  tokenIn: Address;
  tokenOut: Address;
  pool: Address;
  feeBps: number;
  minOut: bigint;
  minProfitUsd: bigint;
  deadline: bigint;
}

/**
 * One-leg executable route: borrow `asset`, sell the seized collateral into the
 * planned pool, keep the debt asset. The provider is chosen first — the planner
 * already ordered it by fee and size — and the contract is told which one.
 *
 * Throws rather than returning a half-built route: a provider the contract cannot
 * borrow from is a refusal the planner must surface, not calldata to sign.
 */
export function singleLegRoute(input: SingleLegInput): ExecutableRoute {
  const provider = providerIdForKind(input.providerKind);
  if (provider === undefined) {
    throw new Error(`provider ${input.providerKind} has no FlashLiquidator provider id`);
  }
  if (input.amount <= 0n) throw new Error(`amount must be positive, got ${input.amount}`);
  if (input.minOut <= 0n) throw new Error(`minOut must be positive, got ${input.minOut}`);
  if (input.minProfitUsd <= 0n) throw new Error(`minProfitUsd must be positive, got ${input.minProfitUsd}`);
  const fee = Math.round(input.feeBps * 100);
  return {
    provider,
    providerAddress: input.providerAddress ?? '0x0000000000000000000000000000000000000000',
    asset: input.asset,
    amount: input.amount,
    minOut: input.minOut,
    minProfitUsd: input.minProfitUsd,
    deadline: input.deadline,
    legs: [
      {
        kind: LEG.v3,
        tokenIn: input.tokenIn,
        tokenOut: input.tokenOut,
        pool: input.pool,
        fee,
        tickSpacing: 0,
        hooks: '0x0000000000000000000000000000000000000000',
        zeroForOne: false,
        sqrtPriceLimitX96: 0n,
        minOut: input.minOut,
      },
    ],
  };
}
