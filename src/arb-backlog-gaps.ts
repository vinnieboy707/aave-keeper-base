// PURPOSE: Backlogged arbitrage gaps seen in recent winning trades.
/**
 * Backlogged arbitrage gaps seen in recent winning trades.
 *
 * Read-only. No key, no money, no signature, no send. The rules here name the
 * opportunities the current scanner cannot see: pairs other than WETH/USDC,
 * venues other than Uniswap V3, fee tiers other than 500 and 3000, routes with
 * three or more pools, trades that follow a user swap, and venues whose factory
 * is not confirmed in the repo.
 *
 * Evidence: data/arb-backlog-winners-2026-12-29.json (Ethereum blocks
 * 26,733,715..26,734,714, Base blocks 76,707,864..76,708,863, Arbitrum blocks
 * 537,688,410..537,689,409; read 2026-12-29 00:15-00:29 PST).
 */

export const BACKLOG_GAP_FLAGS = [
  'OUTSIDE_SCANNER_CHAIN',
  'PAIR_NOT_WETH_USDC',
  'VENUE_NOT_UNISWAP_V3',
  'FEE_TIER_NOT_500_OR_3000',
  'MULTI_HOP_3_PLUS_POOLS',
  'BACKRUN_AFTER_USER_SWAP',
  'SANDWICH',
  'UNCONFIRMED_VENUE',
  'SCANNER_CANNOT_SEE',
] as const;

export type BacklogGapFlag = (typeof BACKLOG_GAP_FLAGS)[number];

export type BacklogChain = 'ethereum' | 'base' | 'arbitrum' | 'solana' | 'optimism';
export type BacklogTrigger = 'backrun' | 'sandwich' | 'none';
export type BacklogGroup = 'backrun' | 'two-pool' | 'multi-hop (3+ pools)';

/** What the quote scanner tests today: three chains, WETH/USDC, Uniswap V3 500/3000, two pools. */
export const SCANNER_COVERAGE = {
  chains: ['ethereum', 'base', 'arbitrum'] as const,
  pairs: ['WETH/USDC'] as const,
  venues: ['Uniswap V3'] as const,
  feeTiers: [500, 3000] as const,
  poolsPerTrade: 2,
} as const;

export interface ObservedTrade {
  chain: BacklogChain;
  block: number;
  tx: string;
  winner: string;
  profitUsd: number;
  sizeUsd: number;
  poolCount: number;
  venues: readonly string[];
  pairs: readonly string[];
  feeTiers: readonly number[];
  trigger: BacklogTrigger;
  group: BacklogGroup;
}

/**
 * Ten of the 35 closed-cycle winners from the Ethereum window. The full 35 rows
 * with every pool address, venue and tx hash live in the JSON data file.
 */
export const OBSERVED_WINNER_SAMPLES: readonly ObservedTrade[] = [
  {
    chain: 'ethereum',
    block: 26734651,
    tx: '0xf96486b907ae18422131ff4b2d1ad8fc84a03077bfbe115489e5f6de6acb4302',
    winner: '0x97a4d38ce0a9077cc38abe0f8d97778545287305',
    profitUsd: 17732.57,
    sizeUsd: 2825.88,
    poolCount: 8,
    venues: ['Uniswap V2', 'FAILED venue id', 'Uniswap V3', 'Uniswap V4'],
    pairs: ['0x9813037e/WETH', 'FAILED (V4 PoolKey not decoded)', '0x9813037e/USDC', 'USDC/WETH'],
    feeTiers: [10000, 3000, 100],
    trigger: 'backrun',
    group: 'backrun',
  },
  {
    chain: 'ethereum',
    block: 26734238,
    tx: '0xde5c2df8a7196ec9daf866a8cceda65d61e33e703cc1c2b03716ee6b5e1184e3',
    winner: '0xe45572dff1865af5f12208b09ce7506847f628bd',
    profitUsd: 794.42,
    sizeUsd: 786.68,
    poolCount: 5,
    venues: ['FAILED venue id', 'Uniswap V3', 'Uniswap V4'],
    pairs: ['USDC/WETH', '0x28a062b8/USDC', '0x28a062b8/USDT', 'WETH/USDT', 'FAILED (V4 PoolKey not decoded)'],
    feeTiers: [222, 3000, 203],
    trigger: 'backrun',
    group: 'backrun',
  },
  {
    chain: 'ethereum',
    block: 26734150,
    tx: '0xb45b3e379629297f95b8efe371abed31f67ff8e5cd921b8611abe5ac4b65213e',
    winner: '0x132bc4ea9e5282889fdcfe7bc7a91ea901a686d6',
    profitUsd: 71.08,
    sizeUsd: 839.26,
    poolCount: 5,
    venues: ['Uniswap V2', 'Uniswap V3', 'FAILED venue id'],
    pairs: ['0xa9d54f37/WETH', '0xa9d54f37/USDT', 'WETH/USDT'],
    feeTiers: [100, 203],
    trigger: 'backrun',
    group: 'backrun',
  },
  {
    chain: 'ethereum',
    block: 26734175,
    tx: '0xfeb138800766d263c44b14aaf09e5a50c31638ff0059a5505b206e30ad2c9b1d',
    winner: '0x13028e6b95520ad16898396667d1e52cb5e550ac',
    profitUsd: 17.11,
    sizeUsd: 494.37,
    poolCount: 2,
    venues: ['Uniswap V2', 'Uniswap V3'],
    pairs: ['0xb0415d55/WETH'],
    feeTiers: [3000],
    trigger: 'backrun',
    group: 'backrun',
  },
  {
    chain: 'ethereum',
    block: 26733946,
    tx: '0x17d08b55138c00ee20c5292bbe6ec2985af7678248cdf2f2d49cd5b1ba5d2d0f',
    winner: '0xae196bf7e335470f9ca6cf40e0bbdb83acaaf5b6',
    profitUsd: 11.26,
    sizeUsd: 128.01,
    poolCount: 3,
    venues: ['Uniswap V3'],
    pairs: ['0x57232820/WETH', '0x507096e1/0x57232820', '0x507096e1/WETH'],
    feeTiers: [100],
    trigger: 'backrun',
    group: 'backrun',
  },
  {
    chain: 'ethereum',
    block: 26734427,
    tx: '0x66713ab5f4a43fa17f5b9c9580418f5b1142343a36dcfe463a68b9cbdab68fdd',
    winner: '0x7b0c8ff6dbe7f42113b8e77b5fe0e33a9017bf39',
    profitUsd: 11.41,
    sizeUsd: 5.02,
    poolCount: 3,
    venues: ['FAILED venue id', 'Uniswap V2'],
    pairs: ['WETH/USDT', '0x08d32b0d/USDT', '0x08d32b0d/WETH'],
    feeTiers: [],
    trigger: 'backrun',
    group: 'backrun',
  },
  {
    chain: 'ethereum',
    block: 26734160,
    tx: '0xe349664ab3c882e9cc085e1d77159407709aca2953dfc9e53dd17b5db60e742b',
    winner: '0x9c5999653f44672336c2ef0a0008587fa8b9957e',
    profitUsd: 24.04,
    sizeUsd: 265.89,
    poolCount: 3,
    venues: ['Uniswap V2'],
    pairs: ['0x0e29e5ab/WETH', '0x0e29e5ab/?', '?/WETH'],
    feeTiers: [],
    trigger: 'backrun',
    group: 'backrun',
  },
  {
    chain: 'ethereum',
    block: 26734165,
    tx: '0x8127e5f3e7c24c42e644be0a78bde2d33bbec649dc1c5edcd96703129f9bfab4',
    winner: '0x500a7735d35bde9a5c6c8e8a7ace7fbf2094c403',
    profitUsd: 6.13,
    sizeUsd: 5.38,
    poolCount: 2,
    venues: ['Uniswap V2', 'FAILED venue id'],
    pairs: ['0x957c7fa1/WETH'],
    feeTiers: [3000],
    trigger: 'none',
    group: 'two-pool',
  },
  {
    chain: 'ethereum',
    block: 26734427,
    tx: '0x504cd95e2ca9f633f0f024b9920c59b22faa7e9eb48b2b2610e2fbaec22aa0fc',
    winner: '0xe1c0ad7b62f2c7e1d547b2810c1b6695d4ca97d5',
    profitUsd: 4.42,
    sizeUsd: 0.87,
    poolCount: 3,
    venues: ['Uniswap V3', 'Uniswap V2'],
    pairs: ['WETH/USDT', '0x08d32b0d/USDT', '0x08d32b0d/WETH'],
    feeTiers: [500],
    trigger: 'none',
    group: 'multi-hop (3+ pools)',
  },
  {
    chain: 'ethereum',
    block: 26734427,
    tx: '0x423af3034692a4d801d30d4259b5198c22768a10093edc6f639b87367682bda2',
    winner: '0xe1c0ad7b62f2c7e1d547b2810c1b6695d4ca97d5',
    profitUsd: 10.4,
    sizeUsd: 0.87,
    poolCount: 3,
    venues: ['Uniswap V3', 'Uniswap V2'],
    pairs: ['WETH/USDT', '0x08d32b0d/USDT', '0x08d32b0d/WETH'],
    feeTiers: [500],
    trigger: 'backrun',
    group: 'backrun',
  },
];

export const BACKLOG_SUMMARY = {
  n: 35,
  totalProfitUsd: 18777.2,
  medianProfitUsd: 3.95,
  medianSizeUsd: 56.48,
  scannerSees: 0,
  nonUniswapV3: 29,
  nonWethUsdcPair: 34,
  non500or3000Fee: 19,
  multiHop3Plus: 20,
  unknownVenue: 15,
  backrun: 31,
  noObservedTrigger: 4,
  sandwich: 0,
  cexDex: null,
  acrossChains: null,
  liquidationsAaveV3: 0,
} as const;

export const BACKLOG_GROUPS = {
  backrun: { count: 31, totalProfitUsd: 18763.15, medianProfitUsd: 3.95, medianSizeUsd: 63.57, twoPool: 13, multiHop: 18 },
  'two-pool': { count: 2, totalProfitUsd: 8.62, medianProfitUsd: 6.13, medianSizeUsd: 12.45, twoPool: 2, multiHop: 0 },
  'multi-hop (3+ pools)': { count: 2, totalProfitUsd: 5.43, medianProfitUsd: 4.42, medianSizeUsd: 70.32, twoPool: 0, multiHop: 2 },
} as const;

/**
 * Venues whose factory is in the repo and whose pools were read live in the
 * winners. These are the confirmed pools/pairs the scanner does not test yet.
 * Uniswap V4's PoolManager is in the repo, but its PoolKey tokens and fee are
 * not decoded, so V4 pools stay out until a PoolKey read exists.
 */
export const OBSERVED_CONFIRMED_VENUES = [
  {
    chain: 'ethereum',
    venue: 'Uniswap V3',
    factory: '0x1f98431c8ad98523631ae4a59f267346ea31f984',
    poolsObserved: 31,
    pairsObserved: 27,
    feeTiersObserved: [100, 500, 3000, 10000],
    venueConfirmed: true,
    feeRead: true,
  },
  {
    chain: 'ethereum',
    venue: 'Uniswap V2',
    factory: '0x5c69bee701ef814a2b6a3edd4b1652cb9cc5aa6f',
    poolsObserved: 21,
    pairsObserved: 21,
    feeTiersObserved: [],
    venueConfirmed: true,
    feeRead: false,
  },
  {
    chain: 'ethereum',
    venue: 'SushiSwap V2',
    factory: '0xc0aee478e3658e2610c5f7a4a2e1777ce9e4f2ac',
    poolsObserved: 4,
    pairsObserved: 4,
    feeTiersObserved: [],
    venueConfirmed: true,
    feeRead: false,
  },
] as const;

/** Factories seen in winners but not confirmed in the repo: log FAILED and leave out. */
export const OBSERVED_FAILED_FACTORIES = [
  '0xd9ce49caf7299daf18fffcb2b84a44fd33412509',
  '0x115934131916c8b277dd010ee02de363c09d037c',
  '0xf4fd2e6c5b60c5b365cd1b96dd6245e6d60414c2',
  '0xa7028337d3da1f04d638cc3b4dd09411486b49ea',
  '0x1dfd36964e21a2eb633991f0b95b4241c20e1db3',
  '0x44b7fbd4d87149efa5347c451e74b9fd18e89c55',
  '0x5aef44edfc5a7edd30826c724ea12d7be15bdc30',
] as const;

const COVERED_CHAINS: readonly string[] = SCANNER_COVERAGE.chains;
const COVERED_FEE_TIERS: readonly number[] = SCANNER_COVERAGE.feeTiers;

/** Returns every reason the current scanner cannot see this observed trade. */
export function classifyBacklogTrade(trade: ObservedTrade): BacklogGapFlag[] {
  const flags: BacklogGapFlag[] = [];
  if (!COVERED_CHAINS.includes(trade.chain)) flags.push('OUTSIDE_SCANNER_CHAIN');
  if (trade.pairs.some((pair) => pair !== 'WETH/USDC' && pair !== 'USDC/WETH')) flags.push('PAIR_NOT_WETH_USDC');
  if (trade.venues.some((venue) => venue !== 'Uniswap V3')) flags.push('VENUE_NOT_UNISWAP_V3');
  if (trade.venues.some((venue) => venue.startsWith('FAILED'))) flags.push('UNCONFIRMED_VENUE');
  if (trade.feeTiers.some((fee) => !COVERED_FEE_TIERS.includes(fee))) flags.push('FEE_TIER_NOT_500_OR_3000');
  if (trade.poolCount >= 3) flags.push('MULTI_HOP_3_PLUS_POOLS');
  if (trade.trigger === 'backrun') flags.push('BACKRUN_AFTER_USER_SWAP');
  if (trade.trigger === 'sandwich') flags.push('SANDWICH');
  if (flags.length > 0) flags.push('SCANNER_CANNOT_SEE');
  return flags;
}

/** True only for a two-pool WETH/USDC Uniswap V3 500/3000 trade on a covered chain with no backrun. */
export function scannerCanSeeTrade(trade: ObservedTrade): boolean {
  return classifyBacklogTrade(trade).length === 0;
}

/** Fails loud when the backlog evidence loses a gap flag, a count or a sample. */
export function validateBacklogGaps(): string[] {
  const problems: string[] = [];
  if (OBSERVED_WINNER_SAMPLES.length !== 10) problems.push('expected 10 embedded winner samples');
  if (BACKLOG_SUMMARY.n !== 35) problems.push('summary winner count must be 35');
  if (BACKLOG_SUMMARY.totalProfitUsd !== 18777.2) problems.push('summary total profit must be 18777.20');
  if (BACKLOG_SUMMARY.medianProfitUsd !== 3.95) problems.push('summary median profit must be 3.95');
  if (BACKLOG_SUMMARY.scannerSees !== 0) problems.push('scanner must see 0 of the 35 winners');
  if (BACKLOG_SUMMARY.nonWethUsdcPair !== 34) problems.push('non WETH/USDC pair count must be 34');
  if (BACKLOG_SUMMARY.nonUniswapV3 !== 29) problems.push('non Uniswap V3 venue count must be 29');
  if (BACKLOG_SUMMARY.non500or3000Fee !== 19) problems.push('non 500/3000 fee count must be 19');
  if (BACKLOG_SUMMARY.multiHop3Plus !== 20) problems.push('multi-hop 3+ count must be 20');
  if (BACKLOG_SUMMARY.backrun !== 31) problems.push('backrun count must be 31');
  if (BACKLOG_SUMMARY.unknownVenue !== 15) problems.push('unconfirmed venue count must be 15');
  if (BACKLOG_SUMMARY.sandwich !== 0) problems.push('sandwich count must be 0 in this sample');
  if (BACKLOG_GROUPS.backrun.count !== 31 || BACKLOG_GROUPS['two-pool'].count !== 2 || BACKLOG_GROUPS['multi-hop (3+ pools)'].count !== 2) {
    problems.push('group counts must be 31 backrun, 2 two-pool and 2 multi-hop');
  }
  if (BACKLOG_GROUPS.backrun.twoPool + BACKLOG_GROUPS.backrun.multiHop !== 31) problems.push('backrun structure split must sum to 31');
  for (const sample of OBSERVED_WINNER_SAMPLES) {
    if (!/^0x[0-9a-f]{64}$/.test(sample.tx)) problems.push(`bad tx hash ${sample.tx}`);
    if (sample.profitUsd <= 0) problems.push(`sample ${sample.tx} must have positive profit`);
    if (scannerCanSeeTrade(sample)) problems.push(`scanner must not see observed winner ${sample.tx}`);
    if (!classifyBacklogTrade(sample).includes('SCANNER_CANNOT_SEE')) problems.push(`sample ${sample.tx} lost SCANNER_CANNOT_SEE`);
  }
  for (const venue of OBSERVED_CONFIRMED_VENUES) {
    if (!/^0x[0-9a-f]{40}$/.test(venue.factory)) problems.push(`bad confirmed factory ${venue.factory}`);
  }
  if (OBSERVED_CONFIRMED_VENUES.some((venue) => venue.venue === 'Uniswap V3' && venue.feeTiersObserved.length !== 4)) {
    problems.push('observed Uniswap V3 must list four fee tiers');
  }
  if (OBSERVED_FAILED_FACTORIES.length !== 7) problems.push('must list seven unconfirmed factories as FAILED');
  return problems;
}
