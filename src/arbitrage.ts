// PURPOSE: Arbitrage: the second opportunity source, beside liquidations.
/**
 * Arbitrage: the second opportunity source, beside liquidations.
 *
 * Read-only by default. This module quotes two venues for the same pair at one
 * block, computes the gap, and counts the net as the gap minus the swap fee on
 * both legs, the flash-loan fee, gas, the Base L1 fee and the slippage
 * allowance. Every number comes from a live read or quote, carries its source
 * and its California read time, and a failed quote is reported as FAILED with
 * its reason — never as a zero amount.
 *
 * What was copied from the working Chronos scanner and why (read 2026-12-22,
 * America/Los_Angeles):
 *
 * - `chronos-console/ingest/chronos-console/lib/engine.cjs` lines 11-12
 *   (`flashPremium`: ceil(amount * bps / 10000)) and lines 31-46
 *   (`evaluateCycle`: quote every leg in order, gross = end - start, fee, then
 *   net = gross - fee - gas). `src/arbitrage.ts` copies that two-leg cycle
 *   shape and the ceil rounding of the flash fee.
 * - `lib/engine.cjs` lines 127-140 (`impactBps`) and lines 152-170 (`decide`):
 *   a route is refused when its net is below the floor or its price impact is
 *   over the cap. The keeper's own `profit-floor.ts` (net >= gas (zero line)) and
 *   `caps.ts` (trade, gas and daily caps) are used instead of re-implementing
 *   them, so both opportunity sources share one rule.
 * - `lib/costbreak.cjs` lines 25-28: the named cost parts (pool fee, price
 *   impact, flash loan fee, gas) and the identity raw = net + costs. The net
 *   formula below subtracts each named cost explicitly.
 * - `venues.json` (chronos-console, read 2026-12-22): the Arbitrum Uniswap V3
 *   quoter `0x61fFE014bA17989E743c5F6cB21bF9697530B21e` and PancakeSwap V3
 *   quoter `0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997`, and the Pancake pool
 *   `0x7fCDC35463E3770c2fB992716Cd070B63540b947`.
 * - `EXECUTOR.md` in chronos-arb-contracts, lines 23-25, 95-109 (read
 *   2026-12-22): the Aave flash premium is read live with
 *   `FLASHLOAN_PREMIUM_TOTAL()` (5 bps at that read) and belongs in the floor.
 *   The README lines 155-166 state the honest economics: no competitive edge
 *   on a major pair; the executor is an instrument that trades when an edge
 *   clears fees, gas and the zero line. The deployed Arbitrum contract is
 *   inert and is NOT copied; this module never sends without `--confirm` and
 *   never sends while `DRY_RUN` is true (the default).
 */
import { encodeFunctionData, parseAbi, type Address, type PublicClient } from 'viem';
import { dualTime } from './clock.js';
import { ownerCallDryRun } from './allow-paths.js';
import { readPoolLiquidity, zeroLiquidityRefusal } from './pool-liquidity.js';
import { checkCaps, type CapVerdict, type SpendProposal } from './caps.js';
import type { Policy, PolicyState } from './policy.js';
import {
  DEFAULT_MIN_PROFIT_OVER_GAS_USD,
  profitFloorVerdict,
  type ProfitFloorVerdict,
} from './profit-floor.js';

/** Live read stamp: UTC and the same moment in California. */
export interface ArbReadStamp {
  readAtUtc: string;
  readAtLosAngeles: string;
}

/** One quotable venue for one pair. Addresses and read times are in the source. */
export interface ArbVenue {
  id: string;
  name: string;
  chainId: 1 | 8453 | 42161;
  kind: 'uniswap-v3' | 'aerodrome-slipstream' | 'pancake-v3';
  /** Quoter contract called by the live scanner. */
  quoter: `0x${string}`;
  /** Uniswap V3 / Pancake V3 fee tier in hundredths of a bip (500 = 0.05%). Absent for Slipstream. */
  feeTier?: number;
  /** Slipstream tick spacing. */
  tickSpacing?: number;
  pool: `0x${string}`;
  /** Measured pool fee in basis points (500 fee tier = 5 bps; Slipstream fee() 138 = 1.38 bps). */
  feeBps: number;
  /** File, line and read time the address and fee came from. */
  source: string;
}

/** One pair on one chain with its two quote venues. */
export interface ArbPair {
  id: string;
  chainId: 1 | 8453 | 42161;
  chainName: 'base' | 'arbitrum' | 'ethereum';
  baseSymbol: string;
  quoteSymbol: string;
  base: `0x${string}`;
  quote: `0x${string}`;
  baseDecimals: number;
  quoteDecimals: number;
  oracle: `0x${string}`;
  aavePool: `0x${string}`;
  rpcHost: string;
  venueA: ArbVenue;
  venueB: ArbVenue;
  source: string;
  readAtLosAngeles: string;
}

const BASE_WETH = '0x4200000000000000000000000000000000000006' as const;
const BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as const;
const ARB_WETH = '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1' as const;
const ARB_USDC = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831' as const;

/**
 * The two pairs this keeper can quote today. Base venues and addresses come
 * from `data/base-venues.json` (read 2026-12-18 02:06:36 PST) and the m231/m234
 * round-trip audits (read 2026-12-20 08:48 and 09:24 PST). Arbitrum venues come
 * from `chronos-console/venues.json` (read 2026-12-22) and
 * `data/arbitrum-venue-fees-2026-12-21.json` (read 2026-12-21 11:21:54 PST).
 */
export const ARB_PAIRS: readonly ArbPair[] = [
  {
    id: 'base:WETH/USDC',
    chainId: 8453,
    chainName: 'base',
    baseSymbol: 'WETH',
    quoteSymbol: 'USDC',
    base: BASE_WETH,
    quote: BASE_USDC,
    baseDecimals: 18,
    quoteDecimals: 6,
    oracle: '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156',
    aavePool: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5',
    rpcHost: 'base-rpc.publicnode.com',
    venueA: {
      id: 'base-uniswap-v3-weth-usdc-500',
      name: 'Uniswap V3 WETH/USDC 0.05%',
      chainId: 8453,
      kind: 'uniswap-v3',
      quoter: '0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a',
      feeTier: 500,
      pool: '0xd0b53D9277642d899DF5C87A3966A349A798F224',
      feeBps: 5,
      source:
        'data/base-venues.json read 2026-12-18 02:06:36 PST (pool, QuoterV2); docs/audit/m231-base-weth-usdc-roundtrip-2026-12-20.md read 2026-12-20 08:48:23 PST (quote path and fee)',
    },
    venueB: {
      id: 'base-aerodrome-slipstream-weth-usdc-ts100',
      name: 'Aerodrome Slipstream WETH/USDC tickSpacing 100',
      chainId: 8453,
      kind: 'aerodrome-slipstream',
      quoter: '0x254cF9E1E6e233aa1AC962CB9B05b2cfeAaE15b0',
      tickSpacing: 100,
      pool: '0xb2cc224c1c9fee385f8ad6a55b4d94e92359dc59',
      feeBps: 1.38,
      source:
        'docs/audit/m231-base-weth-usdc-roundtrip-2026-12-20.md read 2026-12-20 08:48:28 PST (pool, Slipstream Quoter, pool fee() 138 = 1.38 bps)',
    },
    source:
      'docs/PAIR-ALIGNMENT.md and data/base-venues.json (read 2026-12-18 02:06:36 PST); m231 audit (read 2026-12-20 08:48 PST)',
    readAtLosAngeles: '2026-12-20 08:48:23 PST',
  },
  {
    id: 'arbitrum:WETH/USDC',
    chainId: 42161,
    chainName: 'arbitrum',
    baseSymbol: 'WETH',
    quoteSymbol: 'USDC',
    base: ARB_WETH,
    quote: ARB_USDC,
    baseDecimals: 18,
    quoteDecimals: 6,
    oracle: '0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7',
    aavePool: '0x794a61358D6845594F94dc1DB02A252b5b4814aD',
    rpcHost: 'arb1.arbitrum.io',
    venueA: {
      id: 'arb-uniswap-v3-weth-usdc-500',
      name: 'Uniswap V3 WETH/USDC 0.05%',
      chainId: 42161,
      kind: 'uniswap-v3',
      quoter: '0x61fFE014bA17989E743c5F6cB21bF9697530B21e',
      feeTier: 500,
      pool: '0xC6962004f452bE9203591991D15f6b388e09E8D0',
      feeBps: 5,
      source:
        'chronos-console/ingest/chronos-console/venues.json uniswap_v3 entry (quoter, factory; read 2026-12-22); data/arbitrum-venue-fees-2026-12-21.json pool read 2026-12-21 11:21:54 PST',
    },
    venueB: {
      id: 'arb-pancake-v3-weth-usdc-500',
      name: 'PancakeSwap V3 WETH/USDC 0.05%',
      chainId: 42161,
      kind: 'pancake-v3',
      quoter: '0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997',
      feeTier: 500,
      pool: '0x7fCDC35463E3770c2fB992716Cd070B63540b947',
      feeBps: 5,
      source:
        'chronos-console/ingest/chronos-console/venues.json pancake_v3 entry read 2026-12-22 (quoter and WETH/USDC pool from_your_files, verified via Blockscout 2026-11-23)',
    },
    source:
      'docs/PAIR-ALIGNMENT.md Arbitrum section (read 2026-12-21) and docs/runbook/CHAINS-VENUES-PAIRS.md; chronos-console/venues.json (read 2026-12-22)',
    readAtLosAngeles: '2026-12-21 11:21:54 PST',
  },
] as const;

/** The one pair for a chain, or undefined when this build has no pair there. */
export function arbPairForChain(chainId: number): ArbPair | undefined {
  return ARB_PAIRS.find((pair) => pair.chainId === chainId);
}

/**
 * An executable pair: both venues are Uniswap V3 pools on the chain's one
 * SwapRouter02 and one Uniswap V3 factory, which is exactly what the canonical
 * FlashLiquidator.execute(Route) V3 leg validates (`getPool(tokenIn, tokenOut,
 * fee) == pool` and `allowedPool[pool]`). A pair that needs another router
 * (Aerodrome Slipstream, PancakeSwap V3) is quote-only and is refused by the
 * route builder with a named reason.
 */
export interface ArbExecutablePair extends ArbPair {
  router: `0x${string}`;
  factory: `0x${string}`;
}

const ETH_WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2' as const;
const ETH_USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' as const;
const UNISWAP_QUOTER_V2 = '0x61fFE014bA17989E743c5F6cB21bF9697530B21e' as const;
const ETH_UNI_FACTORY = '0x1F98431c8aD98523631AE4a59f267346ea31F984' as const;
const BASE_UNI_FACTORY = '0x33128a8fC17869897dcE68Ed026d694621f6FDfD' as const;
const READ_AT_LA = '2026-12-26 08:31 PST';
const READ_AT_SOURCE = 'live getPool/fee/liquidity reads 2026-12-26 08:31 PST (2026-12-26T16:31Z)';

/**
 * Same-router executable WETH/USDC pairs on all three chains. Both pools on a
 * chain exist on the chain's Uniswap V3 factory and use the chain's single
 * SwapRouter02, so a two-leg cycle can run through FlashLiquidator.execute.
 * Pools and fee tiers were read live: Ethereum block 26,715,775; Base block
 * 75,564,450; Arbitrum block 536,921,603.
 */
export const ARB_EXECUTABLE_PAIRS: readonly ArbExecutablePair[] = [
  {
    id: 'ethereum:WETH/USDC',
    chainId: 1,
    chainName: 'ethereum',
    baseSymbol: 'WETH',
    quoteSymbol: 'USDC',
    base: ETH_WETH,
    quote: ETH_USDC,
    baseDecimals: 18,
    quoteDecimals: 6,
    oracle: '0x54586bE62E3c3580375aE3723C145253060Ca0C2',
    aavePool: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2',
    rpcHost: 'ethereum-rpc.publicnode.com',
    router: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45',
    factory: ETH_UNI_FACTORY,
    venueA: {
      id: 'ethereum-uniswap-v3-weth-usdc-500',
      name: 'Uniswap V3 WETH/USDC 0.05%',
      chainId: 1,
      kind: 'uniswap-v3',
      quoter: UNISWAP_QUOTER_V2,
      feeTier: 500,
      pool: '0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640',
      feeBps: 5,
      source: `${READ_AT_SOURCE}; Ethereum factory getPool(WETH,USDC,500), fee() 500, liquidity() > 0 at block 26715775`,
    },
    venueB: {
      id: 'ethereum-uniswap-v3-weth-usdc-3000',
      name: 'Uniswap V3 WETH/USDC 0.30%',
      chainId: 1,
      kind: 'uniswap-v3',
      quoter: UNISWAP_QUOTER_V2,
      feeTier: 3000,
      pool: '0x8ad599c3A0ff1De082011EFDDc58f1908eb6e6D8',
      feeBps: 30,
      source: `${READ_AT_SOURCE}; Ethereum factory getPool(WETH,USDC,3000), fee() 3000, liquidity() > 0 at block 26715775`,
    },
    source: `config/chains/ethereum.json and src/chains.ts (router, Aave pool, oracle); ${READ_AT_SOURCE}`,
    readAtLosAngeles: READ_AT_LA,
  },
  {
    id: 'base:WETH/USDC',
    chainId: 8453,
    chainName: 'base',
    baseSymbol: 'WETH',
    quoteSymbol: 'USDC',
    base: BASE_WETH,
    quote: BASE_USDC,
    baseDecimals: 18,
    quoteDecimals: 6,
    oracle: '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156',
    aavePool: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5',
    rpcHost: 'base-rpc.publicnode.com',
    router: '0x2626664c2603336E57B271c5C0b26F421741e481',
    factory: BASE_UNI_FACTORY,
    venueA: {
      id: 'base-uniswap-v3-weth-usdc-500-exec',
      name: 'Uniswap V3 WETH/USDC 0.05%',
      chainId: 8453,
      kind: 'uniswap-v3',
      quoter: '0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a',
      feeTier: 500,
      pool: '0xd0b53D9277642d899DF5C87A3966A349A798F224',
      feeBps: 5,
      source: `${READ_AT_SOURCE}; Base factory getPool(WETH,USDC,500), fee() 500, liquidity() > 0 at block 75564450`,
    },
    venueB: {
      id: 'base-uniswap-v3-weth-usdc-3000-exec',
      name: 'Uniswap V3 WETH/USDC 0.30%',
      chainId: 8453,
      kind: 'uniswap-v3',
      quoter: '0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a',
      feeTier: 3000,
      pool: '0x6c561B446416E1A00E8E93E221854d6eA4171372',
      feeBps: 30,
      source: `${READ_AT_SOURCE}; Base factory getPool(WETH,USDC,3000), fee() 3000, liquidity() > 0 at block 75564450`,
    },
    source: `config/chains/base.json and src/chains.ts (router, Aave pool, oracle); ${READ_AT_SOURCE}`,
    readAtLosAngeles: READ_AT_LA,
  },
  {
    id: 'arbitrum:WETH/USDC',
    chainId: 42161,
    chainName: 'arbitrum',
    baseSymbol: 'WETH',
    quoteSymbol: 'USDC',
    base: ARB_WETH,
    quote: ARB_USDC,
    baseDecimals: 18,
    quoteDecimals: 6,
    oracle: '0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7',
    aavePool: '0x794a61358D6845594F94dc1DB02A252b5b4814aD',
    rpcHost: 'arb1.arbitrum.io',
    router: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45',
    factory: ETH_UNI_FACTORY,
    venueA: {
      id: 'arb-uniswap-v3-weth-usdc-500-exec',
      name: 'Uniswap V3 WETH/USDC 0.05%',
      chainId: 42161,
      kind: 'uniswap-v3',
      quoter: UNISWAP_QUOTER_V2,
      feeTier: 500,
      pool: '0xC6962004f452bE9203591991D15f6b388e09E8D0',
      feeBps: 5,
      source: `${READ_AT_SOURCE}; Arbitrum factory getPool(WETH,USDC,500), fee() 500, liquidity() > 0 at block 536921603`,
    },
    venueB: {
      id: 'arb-uniswap-v3-weth-usdc-3000-exec',
      name: 'Uniswap V3 WETH/USDC 0.30%',
      chainId: 42161,
      kind: 'uniswap-v3',
      quoter: UNISWAP_QUOTER_V2,
      feeTier: 3000,
      pool: '0xc473e2aEE3441BF9240Be85eb122aBB059A3B57c',
      feeBps: 30,
      source: `${READ_AT_SOURCE}; Arbitrum factory getPool(WETH,USDC,3000), fee() 3000, liquidity() > 0 at block 536921603`,
    },
    source: `config/chains/arbitrum.json and src/chains.ts (router, Aave pool, oracle); ${READ_AT_SOURCE}`,
    readAtLosAngeles: READ_AT_LA,
  },
] as const;

/** The one same-router executable pair for a chain, or undefined. */
export function arbExecutablePairForChain(chainId: number): ArbExecutablePair | undefined {
  return ARB_EXECUTABLE_PAIRS.find((pair) => pair.chainId === chainId);
}

/** The contract's Leg and Route shapes (contracts/FlashLiquidator.sol lines 582-600). */
export interface FlashLiquidatorLeg {
  kind: 1;
  tokenIn: `0x${string}`;
  tokenOut: `0x${string}`;
  pool: `0x${string}`;
  fee: number;
  tickSpacing: 0;
  hooks: `0x${string}`;
  zeroForOne: false;
  sqrtPriceLimitX96: 0n;
  minOut: bigint;
}

export interface FlashLiquidatorRoute {
  provider: 1;
  providerAddress: `0x${string}`;
  asset: `0x${string}`;
  amount: bigint;
  minOut: bigint;
  minProfitUsd: bigint;
  deadline: bigint;
  legs: FlashLiquidatorLeg[];
}

const FLASH_EXECUTE_ABI = parseAbi([
  'function execute((uint8 provider,address providerAddress,address asset,uint256 amount,uint256 minOut,uint256 minProfitUsd,uint256 deadline,(uint8 kind,address tokenIn,address tokenOut,address pool,uint24 fee,int24 tickSpacing,address hooks,bool zeroForOne,uint160 sqrtPriceLimitX96,uint256 minOut)[] legs) route)',
]);

function executablePairRefusal(pair: ArbPair): string | undefined {
  const executable = ARB_EXECUTABLE_PAIRS.find((row) => row.id === pair.id && row.chainId === pair.chainId);
  if (executable === undefined) {
    return `pair ${pair.id} is not a same-router Uniswap V3 executable pair; its venues need a router the canonical FlashLiquidator does not hold`;
  }
  for (const [label, venue] of [['venue A', pair.venueA], ['venue B', pair.venueB]] as const) {
    if (venue.kind !== 'uniswap-v3') return `${label} ${venue.id} is ${venue.kind}, not a Uniswap V3 leg the canonical contract validates`;
    if (venue.chainId !== pair.chainId) return `${label} ${venue.id} belongs to chain ${venue.chainId}, not ${pair.chainId}`;
    if (venue.pool.toLowerCase() !== executable[label === 'venue A' ? 'venueA' : 'venueB'].pool.toLowerCase()) {
      return `${label} pool ${venue.pool} does not match executable pair pool for ${pair.id}`;
    }
  }
  if (executable.router === '0x0000000000000000000000000000000000000000') return `${pair.id} has no router`;
  if (executable.factory === '0x0000000000000000000000000000000000000000') return `${pair.id} has no factory`;
  return undefined;
}

/**
 * Build the canonical FlashLiquidator.execute(Route) call for one direction.
 * Provider 1 is Aave V3 flashLoanSimple. Leg 1 is base -> quote on `fromVenueId`
 * and leg 2 is quote -> base on the other venue. Both legs are V3 legs, so the
 * contract validates each pool with the chain's factory and `allowedPool`.
 * A non-executable pair, an unknown venue, a zero amount or a `minOut` below
 * the loan (which would let the contract repay principal plus fee from nothing)
 * is refused by name.
 */
export function buildArbExecuteRoute(input: {
  pair: ArbPair;
  fromVenueId: string;
  amount: bigint;
  minOut: bigint;
  minProfitUsd?: bigint;
  deadline: bigint;
}): { ok: true; route: FlashLiquidatorRoute } | { ok: false; reason: string } {
  const pairRefusal = executablePairRefusal(input.pair);
  if (pairRefusal !== undefined) return { ok: false, reason: pairRefusal };
  const executable = ARB_EXECUTABLE_PAIRS.find((row) => row.id === input.pair.id && row.chainId === input.pair.chainId) as ArbExecutablePair;
  if (input.amount <= 0n) return { ok: false, reason: 'amount must be a positive loan amount' };
  if (input.minOut < input.amount) {
    return { ok: false, reason: `minOut ${input.minOut} is below the loan ${input.amount}; the route must at least repay the principal` };
  }
  if (input.deadline <= 0n) return { ok: false, reason: 'deadline must be a positive Unix timestamp' };
  const minProfitUsd = input.minProfitUsd ?? 0n;
  if (minProfitUsd < 0n) return { ok: false, reason: 'minProfitUsd must be zero or positive' };
  let fromVenue: ArbVenue;
  let toVenue: ArbVenue;
  if (input.fromVenueId === executable.venueA.id) {
    fromVenue = executable.venueA;
    toVenue = executable.venueB;
  } else if (input.fromVenueId === executable.venueB.id) {
    fromVenue = executable.venueB;
    toVenue = executable.venueA;
  } else {
    return { ok: false, reason: `venue ${input.fromVenueId} is not venueA or venueB of executable pair ${executable.id}` };
  }
  const leg = (tokenIn: `0x${string}`, tokenOut: `0x${string}`, venue: ArbVenue, minOut: bigint): FlashLiquidatorLeg => ({
    kind: 1,
    tokenIn,
    tokenOut,
    pool: venue.pool,
    fee: venue.feeTier ?? 0,
    tickSpacing: 0,
    hooks: '0x0000000000000000000000000000000000000000',
    zeroForOne: false,
    sqrtPriceLimitX96: 0n,
    minOut,
  });
  return {
    ok: true,
    route: {
      provider: 1,
      providerAddress: executable.aavePool,
      asset: executable.base,
      amount: input.amount,
      minOut: input.minOut,
      minProfitUsd,
      deadline: input.deadline,
      legs: [
        leg(executable.base, executable.quote, fromVenue, 0n),
        leg(executable.quote, executable.base, toVenue, input.minOut),
      ],
    },
  };
}

/** Encode the route for FlashLiquidator.execute(Route); no signature, no send. */
export function encodeArbExecuteRoute(route: FlashLiquidatorRoute): `0x${string}` {
  return encodeFunctionData({ abi: FLASH_EXECUTE_ABI, functionName: 'execute', args: [route] });
}

/** A successful live quote. */
export interface ArbQuoteOk extends ArbReadStamp {
  ok: true;
  venueId: string;
  chainId: number;
  tokenIn: string;
  tokenOut: string;
  amountIn: string;
  amountOut: string;
  /** Pool fee in bps read live or from the venue record. */
  feeBps: number;
  /** Gas estimate the quoter returned for this leg, when it gives one. */
  gasUnits?: string;
  /** RPC host, block and contract the quote came from. */
  source: string;
}

/** A failed live quote. It has no amountOut: a failure is never a zero. */
export interface ArbQuoteFailed extends ArbReadStamp {
  ok: false;
  status: 'FAILED';
  venueId: string;
  chainId: number;
  tokenIn: string;
  tokenOut: string;
  amountIn: string;
  reason: string;
  source: string;
}

export type ArbQuote = ArbQuoteOk | ArbQuoteFailed;

/** The live quote function the scanner injects (tests inject a fake). */
export type ArbQuoteFn = (request: {
  pair: ArbPair;
  venue: ArbVenue;
  tokenIn: `0x${string}`;
  tokenOut: `0x${string}`;
  amountIn: bigint;
}) => Promise<ArbQuote>;

const QUOTER_V2_ABI = parseAbi([
  'function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut,uint160 sqrtPriceX96After,uint32 initializedTicksCrossed,uint256 gasEstimate)',
]);
const SLIPSTREAM_QUOTER_ABI = parseAbi([
  'function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,int24 tickSpacing,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut,uint160 sqrtPriceX96After,uint32 initializedTicksCrossed,uint256 gasEstimate)',
]);
const POOL_FEE_ABI = parseAbi(['function fee() view returns (uint24)']);

/** What the shared EVM quote callback needs: a public client, the pinned block and the RPC host. */
export interface EvmQuoteEnv {
  client: Pick<PublicClient, 'readContract'>;
  rpcHost: string;
  blockNumber: bigint;
  /** Delay before each quote call, in ms. Defaults to 250 to spread host load. */
  paceMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * The one live EVM venue quote engine, shared by both read-only scanners so a
 * second quote implementation cannot drift from the first. It reads the pool's
 * fee() and the venue's QuoterV2 at the pinned block; any failure or zero
 * amountOut is a FAILED quote with its reason, never a zero output.
 */
/** First line of a quote error plus its revert detail, so a reverted quote keeps its reason. */
function quoteErrorReason(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const lines = err.message.split('\n').map((line) => line.trim()).filter((line) => line !== '');
  const head = lines[0] ?? err.name;
  const detail = lines.find((line) => line.startsWith('Details:')) ?? lines[1];
  return detail === undefined || detail === head ? head : `${head} ${detail}`;
}

export function createEvmQuoteFn(env: EvmQuoteEnv): ArbQuoteFn {
  const paceMs = Math.max(0, env.paceMs ?? 250);
  const sleep = env.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  return async (request): Promise<ArbQuote> => {
    const { venue, tokenIn, tokenOut, amountIn: legAmount } = request;
    const stamp = dualTime(Date.now());
    const source = `${env.rpcHost} ${venue.quoter} (${venue.kind}) block ${env.blockNumber}`;
    try {
      if (paceMs > 0) await sleep(paceMs);
      // The zero-liquidity guard runs before the fee and the quote, so a pool
      // with liquidity() 0 is never quoted and its route is never ranked.
      const liquidity = await readPoolLiquidity({
        client: env.client,
        pool: venue.pool,
        blockNumber: env.blockNumber,
        label: venue.name,
      });
      if (!liquidity.ok) throw new Error(liquidity.reason);
      const liquidityRefusal = zeroLiquidityRefusal({
        pool: venue.pool,
        liquidity: liquidity.liquidity,
        block: env.blockNumber,
        label: venue.name,
      });
      if (liquidityRefusal !== undefined) throw new Error(liquidityRefusal);
      const feeRaw = await env.client.readContract({
        address: venue.pool,
        abi: POOL_FEE_ABI,
        functionName: 'fee',
        blockNumber: env.blockNumber,
      });
      // viem returns a uint24 as a JS number; Number() also accepts a bigint from a fake client.
      const feeBps = typeof feeRaw === 'number' || typeof feeRaw === 'bigint' ? Number(feeRaw) / 100 : Number.NaN;
      if (!Number.isFinite(feeBps) || feeBps <= 0) throw new Error(`pool fee() returned ${String(feeRaw)}, which is not a positive fee`);
      const quoted: unknown =
        venue.kind === 'aerodrome-slipstream'
          ? await env.client.readContract({
              address: venue.quoter,
              abi: SLIPSTREAM_QUOTER_ABI,
              functionName: 'quoteExactInputSingle',
              args: [{ tokenIn: tokenIn as Address, tokenOut: tokenOut as Address, amountIn: legAmount, tickSpacing: venue.tickSpacing ?? 0, sqrtPriceLimitX96: 0n }],
              blockNumber: env.blockNumber,
            })
          : await env.client.readContract({
              address: venue.quoter,
              abi: QUOTER_V2_ABI,
              functionName: 'quoteExactInputSingle',
              args: [{ tokenIn: tokenIn as Address, tokenOut: tokenOut as Address, amountIn: legAmount, fee: venue.feeTier ?? 0, sqrtPriceLimitX96: 0n }],
              blockNumber: env.blockNumber,
            });
      if (!Array.isArray(quoted) || quoted.length < 4) throw new Error('quoter returned an unexpected result shape');
      const amountOut = quoted[0];
      const gasEstimate = quoted[3];
      if (typeof amountOut !== 'bigint' || amountOut <= 0n) {
        throw new Error(`quoter returned amountOut ${typeof amountOut === 'bigint' ? amountOut.toString() : String(amountOut)}`);
      }
      if (typeof gasEstimate !== 'bigint' || gasEstimate <= 0n) {
        throw new Error(`quoter returned gasEstimate ${typeof gasEstimate === 'bigint' ? gasEstimate.toString() : String(gasEstimate)}`);
      }
      return {
        ok: true,
        venueId: venue.id,
        chainId: venue.chainId,
        tokenIn,
        tokenOut,
        amountIn: legAmount.toString(),
        amountOut: amountOut.toString(),
        feeBps,
        gasUnits: gasEstimate.toString(),
        source,
        readAtUtc: stamp.utc,
        readAtLosAngeles: stamp.losAngeles,
      };
    } catch (err) {
      return {
        ok: false,
        status: 'FAILED',
        venueId: venue.id,
        chainId: venue.chainId,
        tokenIn,
        tokenOut,
        amountIn: legAmount.toString(),
        reason: quoteErrorReason(err),
        source,
        readAtUtc: stamp.utc,
        readAtLosAngeles: stamp.losAngeles,
      };
    }
  };
}

/** Live prices at the same block, in USD. */
export interface ArbPrices {
  baseUsd: number;
  quoteUsd: number;
}

/** Raw integer amount and USD price -> USD. */
export function arbTokenToUsd(amount: bigint, decimals: number, priceUsd: number): number {
  if (!Number.isFinite(priceUsd) || priceUsd <= 0) throw new Error(`arbitrage: price must be a positive USD number, got ${String(priceUsd)}`);
  const usd = (Number(amount) / 10 ** decimals) * priceUsd;
  if (!Number.isFinite(usd)) throw new Error(`arbitrage: amount ${amount.toString()} did not convert to a finite USD value`);
  return round8(usd);
}

function round8(value: number): number {
  return Math.round(value * 1e8) / 1e8;
}

export interface ArbNetInput {
  amountInUsd: number;
  leg1OutUsd: number;
  leg2OutUsd: number;
  leg1FeeBps: number;
  leg2FeeBps: number;
  flashFeeBps: number;
  gasUsd: number;
  l1FeeUsd: number;
  slippageBps: number;
}

export interface ArbNetResult {
  gapUsd: number;
  swapFeeUsd: number;
  flashFeeUsd: number;
  gasUsd: number;
  l1FeeUsd: number;
  slippageUsd: number;
  netUsd: number;
}

/**
 * The net formula: net = gap - swap fees on both legs - flash loan fee - gas -
 * L1 fee - slippage. Every term must be a finite non-negative number except
 * the gap, which can be negative. A NaN never becomes "no cost".
 */
export function computeArbNet(input: ArbNetInput): ArbNetResult {
  for (const [name, value] of [
    ['amountInUsd', input.amountInUsd],
    ['leg1OutUsd', input.leg1OutUsd],
    ['leg2OutUsd', input.leg2OutUsd],
    ['leg1FeeBps', input.leg1FeeBps],
    ['leg2FeeBps', input.leg2FeeBps],
    ['flashFeeBps', input.flashFeeBps],
    ['gasUsd', input.gasUsd],
    ['l1FeeUsd', input.l1FeeUsd],
    ['slippageBps', input.slippageBps],
  ] as const) {
    if (!Number.isFinite(value) || value < 0) {
      throw new Error(`arbitrage net: ${name} must be a finite, non-negative number, got ${String(value)}`);
    }
  }
  const gapUsd = round8(input.leg2OutUsd - input.amountInUsd);
  const swapFeeUsd = round8(
    (input.amountInUsd * input.leg1FeeBps) / 10_000 + (input.leg1OutUsd * input.leg2FeeBps) / 10_000,
  );
  const flashFeeUsd = round8((input.amountInUsd * input.flashFeeBps) / 10_000);
  const gasUsd = round8(input.gasUsd);
  const l1FeeUsd = round8(input.l1FeeUsd);
  const slippageUsd = round8((input.amountInUsd * input.slippageBps) / 10_000);
  const netUsd = round8(gapUsd - swapFeeUsd - flashFeeUsd - gasUsd - l1FeeUsd - slippageUsd);
  return { gapUsd, swapFeeUsd, flashFeeUsd, gasUsd, l1FeeUsd, slippageUsd, netUsd };
}

/** The floor rule: net after every cost must be at least gas (zero line). */
export function arbFloorVerdict(input: {
  netUsd: number;
  gasUsd: number;
  minProfitOverGasUsd?: number;
}): ProfitFloorVerdict {
  return profitFloorVerdict({
    netUsd: input.netUsd,
    gasCostUsd: input.gasUsd,
    minProfitOverGasUsd: input.minProfitOverGasUsd ?? DEFAULT_MIN_PROFIT_OVER_GAS_USD,
  });
}

/** The cap rule, shared with liquidations: trade, gas and daily caps apply. */
export function arbCapVerdict(policy: Policy, spend: SpendProposal, state: PolicyState, override = false): CapVerdict {
  return checkCaps(policy, spend, state, override);
}

/** Two reverts in a row stop the route; a success resets the count. */
export const ARB_MAX_CONSECUTIVE_REVERTS = 2;

export interface ArbRevertResult {
  consecutiveReverts: number;
  stop: boolean;
  reason?: string;
}

export function recordArbRevert(consecutiveReverts: number, outcome: 'success' | 'revert'): ArbRevertResult {
  if (!Number.isInteger(consecutiveReverts) || consecutiveReverts < 0) {
    throw new Error(`arbitrage: consecutiveReverts must be a non-negative integer, got ${String(consecutiveReverts)}`);
  }
  if (outcome === 'success') return { consecutiveReverts: 0, stop: false };
  const next = consecutiveReverts + 1;
  if (next >= ARB_MAX_CONSECUTIVE_REVERTS) {
    return {
      consecutiveReverts: next,
      stop: true,
      reason: `${next} reverts in a row; the route stops rather than paying a third revert`,
    };
  }
  return { consecutiveReverts: next, stop: false };
}

/** Whether one send may run. Read-only by default; a send needs --confirm. */
export type ArbSendGate =
  | { allowed: true; dryRun: false }
  | { allowed: false; dryRun: boolean; reason: string };

export function arbSendGate(input: { argv: readonly string[]; env: NodeJS.ProcessEnv }): ArbSendGate {
  const confirmed = input.argv.includes('--confirm');
  const forcedDry = input.argv.includes('--dry-run');
  if (forcedDry) return { allowed: false, dryRun: true, reason: '--dry-run refuses every send' };
  const raw = input.env.DRY_RUN?.trim().toLowerCase();
  // DRY_RUN=true by default: an unset value is a dry run, not a live one.
  const dryEnv = raw === undefined || raw === '' ? true : ['1', 'true', 'yes', 'on'].includes(raw);
  if (dryEnv) {
    return { allowed: false, dryRun: true, reason: 'DRY_RUN is true (the default); set DRY_RUN=false and add --confirm to send' };
  }
  if (!confirmed) return { allowed: false, dryRun: false, reason: 'every send needs --confirm' };
  if (ownerCallDryRun(input)) return { allowed: false, dryRun: true, reason: 'the owner-call dry-run guard refuses the send' };
  return { allowed: true, dryRun: false };
}

export interface ArbDirectionInput {
  pair: ArbPair;
  /** Venue for leg 1 (base -> quote). Leg 2 is the other venue (quote -> base). */
  from: ArbVenue;
  to: ArbVenue;
  amountIn: bigint;
  amountInUsd: number;
  prices: ArbPrices;
  quote: ArbQuoteFn;
  flashFeeBps: number;
  /** Live gas price in wei and ETH price in USD; gas USD is gasUnits * gasPriceWei / 1e18 * ethUsd. */
  gasPriceWei: bigint;
  ethUsd: number;
  l1FeeUsd: number;
  slippageBps: number;
  minProfitOverGasUsd?: number;
}

export interface ArbDirectionOk {
  status: 'OK';
  chainId: number;
  pair: string;
  direction: string;
  leg1: ArbQuoteOk;
  leg2: ArbQuoteOk;
  net: ArbNetResult;
  floorUsd: number;
  floor: ProfitFloorVerdict;
  gasUnits: string;
}

export interface ArbDirectionFailed extends ArbReadStamp {
  status: 'FAILED';
  chainId: number;
  pair: string;
  direction: string;
  leg: 1 | 2;
  reason: string;
  quotes: ArbQuote[];
}

export type ArbDirectionResult = ArbDirectionOk | ArbDirectionFailed;

/**
 * Quote one direction of one pair: buy on `from`, sell on `to`. A failed quote
 * on either leg returns FAILED with the reason and never a route with a zero.
 */
export async function evaluateArbDirection(input: ArbDirectionInput): Promise<ArbDirectionResult> {
  const { pair, from, to } = input;
  const direction = `${from.id}->${to.id}`;
  const leg1 = await input.quote({ pair, venue: from, tokenIn: pair.base, tokenOut: pair.quote, amountIn: input.amountIn });
  if (!leg1.ok) {
    return {
      status: 'FAILED',
      chainId: pair.chainId,
      pair: pair.id,
      direction,
      leg: 1,
      reason: `leg 1 ${from.id} FAILED: ${leg1.reason}`,
      quotes: [leg1],
      readAtUtc: leg1.readAtUtc,
      readAtLosAngeles: leg1.readAtLosAngeles,
    };
  }
  const leg1Out = safePositive(leg1.amountOut);
  if (leg1Out === undefined) {
    return {
      status: 'FAILED',
      chainId: pair.chainId,
      pair: pair.id,
      direction,
      leg: 1,
      reason: `leg 1 ${from.id} FAILED: quoted amountOut is not a positive integer`,
      quotes: [leg1],
      readAtUtc: leg1.readAtUtc,
      readAtLosAngeles: leg1.readAtLosAngeles,
    };
  }
  const leg2 = await input.quote({ pair, venue: to, tokenIn: pair.quote, tokenOut: pair.base, amountIn: leg1Out });
  if (!leg2.ok) {
    return {
      status: 'FAILED',
      chainId: pair.chainId,
      pair: pair.id,
      direction,
      leg: 2,
      reason: `leg 2 ${to.id} FAILED: ${leg2.reason}`,
      quotes: [leg1, leg2],
      readAtUtc: leg2.readAtUtc,
      readAtLosAngeles: leg2.readAtLosAngeles,
    };
  }
  const leg2Out = safePositive(leg2.amountOut);
  if (leg2Out === undefined) {
    return {
      status: 'FAILED',
      chainId: pair.chainId,
      pair: pair.id,
      direction,
      leg: 2,
      reason: `leg 2 ${to.id} FAILED: quoted amountOut is not a positive integer`,
      quotes: [leg1, leg2],
      readAtUtc: leg2.readAtUtc,
      readAtLosAngeles: leg2.readAtLosAngeles,
    };
  }
  if (leg1.gasUnits === undefined || leg2.gasUnits === undefined) {
    return {
      status: 'FAILED',
      chainId: pair.chainId,
      pair: pair.id,
      direction,
      leg: 2,
      reason: `gas estimate missing from a live quote (${from.id} ${leg1.gasUnits ?? 'none'}, ${to.id} ${leg2.gasUnits ?? 'none'}); gas is never assumed zero`,
      quotes: [leg1, leg2],
      readAtUtc: leg2.readAtUtc,
      readAtLosAngeles: leg2.readAtLosAngeles,
    };
  }
  const gasUnits = BigInt(leg1.gasUnits) + BigInt(leg2.gasUnits);
  if (!Number.isFinite(input.ethUsd) || input.ethUsd <= 0 || input.gasPriceWei <= 0n) {
    throw new Error('arbitrage: gas price and ETH USD must be live positive readings');
  }
  const gasUsd = round8((Number(gasUnits) * Number(input.gasPriceWei) / 1e18) * input.ethUsd);
  const leg1OutUsd = arbTokenToUsd(leg1Out, pair.quoteDecimals, input.prices.quoteUsd);
  const leg2OutUsd = arbTokenToUsd(leg2Out, pair.baseDecimals, input.prices.baseUsd);
  const net = computeArbNet({
    amountInUsd: input.amountInUsd,
    leg1OutUsd,
    leg2OutUsd,
    leg1FeeBps: leg1.feeBps,
    leg2FeeBps: leg2.feeBps,
    flashFeeBps: input.flashFeeBps,
    gasUsd,
    l1FeeUsd: input.l1FeeUsd,
    slippageBps: input.slippageBps,
  });
  const floor = arbFloorVerdict({
    netUsd: net.netUsd,
    gasUsd: net.gasUsd,
    ...(input.minProfitOverGasUsd === undefined ? {} : { minProfitOverGasUsd: input.minProfitOverGasUsd }),
  });
  return {
    status: 'OK',
    chainId: pair.chainId,
    pair: pair.id,
    direction,
    leg1,
    leg2,
    net,
    floorUsd: floor.floorUsd,
    floor,
    gasUnits: gasUnits.toString(),
  };
}

function safePositive(amount: string): bigint | undefined {
  if (!/^\d+$/.test(amount)) return undefined;
  const value = BigInt(amount);
  return value > 0n ? value : undefined;
}

export interface ArbPairScanInput {
  pair: ArbPair;
  amountIn: bigint;
  amountInUsd: number;
  prices: ArbPrices;
  quote: ArbQuoteFn;
  flashFeeBps: number;
  gasPriceWei: bigint;
  ethUsd: number;
  l1FeeUsd: number;
  slippageBps: number;
  minProfitOverGasUsd?: number;
}

export interface ArbPairScanResult {
  source: 'arbitrage';
  readOnly: true;
  chainId: number;
  pair: string;
  readAtUtc: string;
  readAtLosAngeles: string;
  status: 'OK' | 'FAILED';
  routes: ArbDirectionResult[];
  best?: ArbDirectionOk;
}

/**
 * The second opportunity source: quote both directions of one pair across its
 * two venues and return the best route that clears the floor, if any. It is
 * read-only and never sends.
 */
export async function arbOpportunitySource(input: ArbPairScanInput): Promise<ArbPairScanResult> {
  const stamp = dualTime(Date.now());
  const common = {
    pair: input.pair,
    amountIn: input.amountIn,
    amountInUsd: input.amountInUsd,
    prices: input.prices,
    quote: input.quote,
    flashFeeBps: input.flashFeeBps,
    gasPriceWei: input.gasPriceWei,
    ethUsd: input.ethUsd,
    l1FeeUsd: input.l1FeeUsd,
    slippageBps: input.slippageBps,
    ...(input.minProfitOverGasUsd === undefined ? {} : { minProfitOverGasUsd: input.minProfitOverGasUsd }),
  };
  const routes = [
    await evaluateArbDirection({ ...common, from: input.pair.venueA, to: input.pair.venueB }),
    await evaluateArbDirection({ ...common, from: input.pair.venueB, to: input.pair.venueA }),
  ];
  const okRoutes = routes.filter((route): route is ArbDirectionOk => route.status === 'OK');
  let best: ArbDirectionOk | undefined;
  for (const route of okRoutes) {
    if (best === undefined || route.net.netUsd > best.net.netUsd) best = route;
  }
  const status: 'OK' | 'FAILED' = okRoutes.length === 0 ? 'FAILED' : 'OK';
  return {
    source: 'arbitrage',
    readOnly: true,
    chainId: input.pair.chainId,
    pair: input.pair.id,
    readAtUtc: stamp.utc,
    readAtLosAngeles: stamp.losAngeles,
    status,
    routes,
    ...(best === undefined ? {} : { best }),
  };
}

/** The message a gate-passing send returns in this read-only build. */
export const ARB_READ_ONLY_MESSAGE =
  'arbitrage: read-only surface: no on-chain arbitrage executor is wired in this build; nothing was signed or sent';

/** Always names the read-only boundary: no on-chain arbitrage executor is wired. */
export function arbReadOnlyGuard(): string {
  return ARB_READ_ONLY_MESSAGE;
}

export type ArbReplayStop = 'floor' | 'quote_failed' | 'two_reverts' | 'attempt_limit' | 'cap' | 'send_blocked';

export type ArbReplayQuote =
  | { ok: true; quoteId: string; netUsd: number; gasUsd: number; debtUsd: number; worstCaseGasUsd: number }
  | { ok: false; reason: string };

export interface ArbReplayDeps {
  policy: Policy;
  state: () => PolicyState;
  freshQuote: () => Promise<ArbReplayQuote>;
  send: (quote: Extract<ArbReplayQuote, { ok: true }>) => Promise<'success' | 'revert'>;
  gate: ArbSendGate;
  maxPasses?: number;
  now?: () => number;
}

export interface ArbReplayResult {
  passes: number;
  attempts: number;
  reverts: number;
  stop: ArbReplayStop;
  detail: string;
  atUtc: string;
  atLosAngeles: string;
}

/**
 * Replay a winning route with a fresh quote every pass until it stops clearing
 * the floor, a cap refuses it, the send gate refuses it, or two reverts happen.
 * A send runs only when `gate.allowed` is true; in DRY_RUN (the default) or
 * without `--confirm` the loop stops before any send call.
 */
export async function runArbReplay(deps: ArbReplayDeps): Promise<ArbReplayResult> {
  const maxPasses = deps.maxPasses ?? 10;
  let passes = 0;
  let attempts = 0;
  let reverts = 0;
  const finish = (stop: ArbReplayStop, detail: string): ArbReplayResult => {
    const stamp = dualTime((deps.now ?? Date.now)());
    return {
      passes,
      attempts,
      reverts,
      stop,
      detail,
      atUtc: stamp.utc,
      atLosAngeles: stamp.losAngeles,
    };
  };
  while (passes < maxPasses) {
    const fresh = await deps.freshQuote();
    if (!fresh.ok) return finish('quote_failed', `fresh quote FAILED: ${fresh.reason}`);
    const floor = arbFloorVerdict({ netUsd: fresh.netUsd, gasUsd: fresh.gasUsd, minProfitOverGasUsd: deps.policy.minProfitOverGasUsd });
    if (!floor.ok) return finish('floor', `fresh quote net ${fresh.netUsd} below the floor ${floor.floorUsd}: ${floor.reason}`);
    const cap = arbCapVerdict(deps.policy, { debtUsd: fresh.debtUsd, gasUsd: fresh.worstCaseGasUsd }, deps.state());
    if (!cap.ok) return finish('cap', cap.reason);
    if (!deps.gate.allowed) return finish('send_blocked', deps.gate.reason);
    const outcome = await deps.send(fresh);
    attempts += 1;
    passes += 1;
    if (outcome !== 'success') {
      const verdict = recordArbRevert(reverts, 'revert');
      reverts = verdict.consecutiveReverts;
      if (verdict.stop) return finish('two_reverts', verdict.reason ?? 'two reverts in a row');
      continue;
    }
    reverts = recordArbRevert(reverts, 'success').consecutiveReverts;
  }
  return finish('attempt_limit', `replay reached the ${maxPasses} pass limit`);
}
