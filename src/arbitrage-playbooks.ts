// PURPOSE: Per-chain arbitrage playbooks, bottleneck facts, small-bot edges and the.
/**
 * Per-chain arbitrage playbooks, bottleneck facts, small-bot edges and the
 * Base backrun measurement.
 *
 * Grounded only in each chain's own scout venues and flash lenders, the
 * measured venue matrix, the live cross-chain scan and the named studies.
 * No money moves and no transaction is signed or sent.
 */
import { SCOUT_FLASH_LENDERS, SCOUT_VENUES, SOLANA_NO_FLASH_LENDER } from './scout-radar.js';
import {
  KUCOIN_MIN_SIZE_USD_HIGH,
  KUCOIN_MIN_SIZE_USD_LOW,
  KUCOIN_MINIMUM_NOTE,
} from './cross-chain-radar.js';

export const PLAYBOOK_CHAINS = ['ethereum', 'base', 'arbitrum', 'solana', 'optimism'] as const;
export type PlaybookChain = (typeof PLAYBOOK_CHAINS)[number];

export interface MeasuredBestNet {
  sizeUsd: number;
  netUsd: number;
  pair: string;
  source: string;
  readAtPt: string;
}

export interface PlaybookLender {
  name: string;
  feeBps: number | null;
  feeStatus: string;
  canFundOneTx: boolean;
}

export interface ChainPlaybook {
  chain: PlaybookChain;
  title: string;
  profitTypes: readonly string[];
  venues: readonly string[];
  lenders: readonly PlaybookLender[];
  minimumSize: { usd: number; recommendedUsd: number; source: string; note: string };
  measuredBestNet: { status: 'MEASURED' | 'BLOCKED' | 'OUTSIDE_SCANNER'; atSize?: readonly MeasuredBestNet[]; note: string };
  facts: readonly string[];
  gaps: readonly string[];
}

const VENUE_MATRIX_SOURCE = 'data/venue-matrix-2026-12-28.json, tradable pairs only, read 2026-12-27 18:02:49 PST';
const VENUE_MATRIX_READ = '2026-12-27 18:02:49 PST';
const KUCOIN_SOURCE = 'KuCoin Knowledge Base read 2026-12-28 22:49 PST';
const MINIMUM = {
  usd: KUCOIN_MIN_SIZE_USD_LOW,
  recommendedUsd: KUCOIN_MIN_SIZE_USD_HIGH,
  source: KUCOIN_SOURCE,
  note: KUCOIN_MINIMUM_NOTE,
};

function venuesFor(chain: PlaybookChain): string[] {
  return SCOUT_VENUES.filter((venue) => venue.chain === chain).map((venue) => venue.name);
}

function lendersFor(chain: PlaybookChain): PlaybookLender[] {
  return SCOUT_FLASH_LENDERS.filter((lender) => lender.chains.includes(chain as never) && lender.canFundOneTx).map((lender) => ({
    name: lender.name,
    feeBps: lender.feeBps,
    feeStatus: lender.feeStatus,
    canFundOneTx: lender.canFundOneTx,
  }));
}

/** Per-chain playbooks grounded in each chain's own venues, lenders and measured nets. */
export const CHAIN_PLAYBOOKS: readonly ChainPlaybook[] = [
  {
    chain: 'ethereum',
    title: 'Ethereum mainnet: deep flash lenders, big-ticket liquidations, large cross-chain routes',
    profitTypes: ['big-ticket liquidations', 'deep flash-loan arbitrage on mainnet venues', 'large cross-chain routes where mainnet liquidity matters'],
    venues: venuesFor('ethereum'),
    lenders: lendersFor('ethereum'),
    minimumSize: MINIMUM,
    measuredBestNet: {
      status: 'MEASURED',
      atSize: [
        { sizeUsd: 100, netUsd: -0.325998, pair: 'Uniswap V3 0.01% -> PancakeSwap V3 0.01%', source: VENUE_MATRIX_SOURCE, readAtPt: VENUE_MATRIX_READ },
        { sizeUsd: 1000, netUsd: -3.152318, pair: 'Uniswap V3 0.01% -> PancakeSwap V3 0.01%', source: VENUE_MATRIX_SOURCE, readAtPt: VENUE_MATRIX_READ },
        { sizeUsd: 10000, netUsd: -32.116922, pair: 'Uniswap V3 0.01% -> PancakeSwap V3 0.01%', source: VENUE_MATRIX_SOURCE, readAtPt: VENUE_MATRIX_READ },
      ],
      note: 'Every measured same-chain size was negative; best live cross-chain route on the 2026-12-28 21:25:32 PST scan was arbitrum->ethereum at -$2.25559287 net.',
    },
    facts: [
      'Deepest lender set in the registry: Aave V3, Balancer V2/V3, Morpho, Uniswap V3/V4, Euler, Spark, Uniswap V2, Maker/Sky, PancakeSwap V2/V3, DODO, Fluid.',
      'Mainnet gas is the high-cost leg; the live cross-chain scan measured best net arbitrum->ethereum -$2.25559287 and ethereum->arbitrum -$2.72625932 at the scanned size.',
      `Measured best same-chain net at $10,000 was -$32.116922 (${VENUE_MATRIX_SOURCE}).`,
    ],
    gaps: [
      'FAILED: no positive measured same-chain net at $100, $1,000 or $10,000 on the venue matrix.',
      'FAILED: live facts missing for Uniswap V4 WETH/USDC PoolKey, Curve route and Balancer pool id (venue matrix notRead).',
      'FAILED: inventory needs Chenzo funds sitting on Ethereum; real bridging/sending needs Chenzo signature.',
    ],
  },
  {
    chain: 'base',
    title: 'Base: low gas, Aerodrome and Uniswap V4 venues, small and medium cycles',
    profitTypes: ['small and medium same-chain cycles', 'Aerodrome Slipstream against Uniswap V3/V4 cycles', 'low-priority Base trades'],
    venues: venuesFor('base'),
    lenders: lendersFor('base'),
    minimumSize: MINIMUM,
    measuredBestNet: {
      status: 'MEASURED',
      atSize: [
        { sizeUsd: 100, netUsd: -0.305912, pair: 'PancakeSwap V3 0.01% -> Aerodrome Slipstream tickSpacing 100', source: VENUE_MATRIX_SOURCE, readAtPt: VENUE_MATRIX_READ },
        { sizeUsd: 1000, netUsd: -3.440596, pair: 'PancakeSwap V3 0.01% -> Aerodrome Slipstream tickSpacing 100', source: VENUE_MATRIX_SOURCE, readAtPt: VENUE_MATRIX_READ },
        { sizeUsd: 10000, netUsd: -53.184905, pair: 'PancakeSwap V3 0.01% -> Uniswap V3 0.05%', source: VENUE_MATRIX_SOURCE, readAtPt: VENUE_MATRIX_READ },
      ],
      note: 'Best measured same-chain net at $100 was -$0.305912 on a 2.3511 bps gross gap, so gas is not the only blocker; Base cross-chain routes were FAILED (no live quote).',
    },
    facts: [
      'Chenzo cited Base gas at about $0.005 per attempt; the last live scan measured $0.00081953 per swap at 87,191 gas (about $0.00164 for a two-swap cycle). Both figures are carried with their bounds.',
      'Aerodrome Slipstream and Uniswap V3 are quoted live; Aerodrome V2 and Uniswap V4 are documented but not quoted yet.',
      `Measured best same-chain net at $10,000 was -$53.184905 (${VENUE_MATRIX_SOURCE}).`,
    ],
    gaps: [
      'FAILED: no positive measured same-chain net at $100, $1,000 or $10,000 on the venue matrix.',
      'FAILED: live facts missing for Uniswap V4 PoolKey, Aerodrome V2 pairs, Base SushiSwap factory and BaseSwap fee.',
      'FAILED: Base cross-chain routes have no live bridge quote (Chainflip does not list Base; 0x and Across are NEEDS_KEY).',
      'FAILED: inventory needs Chenzo funds sitting on Base; real bridging/sending needs Chenzo signature.',
    ],
  },
  {
    chain: 'arbitrum',
    title: 'Arbitrum: Camelot and other Arbitrum venues, only time-sensitive routes where Arbitrum ordering matters',
    profitTypes: ['time-sensitive routes where Arbitrum ordering matters', 'Camelot V3 against Uniswap V3/PancakeSwap V3 cycles', 'large routes only when ordering is the edge'],
    venues: venuesFor('arbitrum'),
    lenders: lendersFor('arbitrum'),
    minimumSize: MINIMUM,
    measuredBestNet: {
      status: 'MEASURED',
      atSize: [
        { sizeUsd: 100, netUsd: -0.326698, pair: 'Uniswap V3 0.01% -> PancakeSwap V3 0.01%', source: VENUE_MATRIX_SOURCE, readAtPt: VENUE_MATRIX_READ },
        { sizeUsd: 1000, netUsd: -3.217426, pair: 'Uniswap V3 0.01% -> PancakeSwap V3 0.01%', source: VENUE_MATRIX_SOURCE, readAtPt: VENUE_MATRIX_READ },
        { sizeUsd: 10000, netUsd: -33.070505, pair: 'Uniswap V3 0.01% -> PancakeSwap V3 0.01%', source: VENUE_MATRIX_SOURCE, readAtPt: VENUE_MATRIX_READ },
      ],
      note: 'Measured market: about $142/day total and median $0.00 net per trade (mev-scout, read 2026-12-28 21:24 PT; no URL in the repo, user-supplied read).',
    },
    facts: [
      'Measured Arbitrum market: about $142/day total and median $0.00 net per trade (mev-scout, read 2026-12-28 21:24 PT).',
      'Camelot V3 is quoted in the matrix; Camelot V2 is documented notRead with no fixed pool fee in docs.',
      `Measured best same-chain net at $1,000 was -$3.217426 (${VENUE_MATRIX_SOURCE}); a non-zero gross gap is needed before ordering speed matters.`,
    ],
    gaps: [
      'FAILED: no positive measured same-chain net at $100, $1,000 or $10,000; median trade net $0.00 on mev-scout.',
      'FAILED: live facts missing for Camelot V2 fee and the Arbitrum Uniswap V4 PoolManager candidate.',
      'FAILED: only time-sensitive routes qualify; quiet-route scanning is below liquidations and below better chains.',
      'FAILED: inventory needs Chenzo funds sitting on Arbitrum; real bridging/sending needs Chenzo signature.',
    ],
  },
  {
    chain: 'solana',
    title: 'Solana: Jupiter, Raydium and Orca quotes; blocked by no flash lender',
    profitTypes: ['inventory-style cross-venue cycles (separate option)', 'CEX-DEX price gaps (separate option, future Chenzo item)', 'Jupiter-routed arbitrage once a flash lender exists (blocked)'],
    venues: venuesFor('solana'),
    lenders: [],
    minimumSize: MINIMUM,
    measuredBestNet: {
      status: 'BLOCKED',
      note: 'No flash lender exists on Solana in the repo; cross-chain Solana routes are FAILED because there is no common same-asset live price pair. Live Jupiter quote read: 1 SOL -> 60,190,736 USDC = 60.190736 USD at 2026-12-28 21:25:32 PST.',
    },
    facts: [
      'Jupiter quotes live and keyless; Raydium and Orca appear only as Jupiter routePlan legs, direct AMM quote not implemented.',
      `No Solana flash lender is integrated: ${SOLANA_NO_FLASH_LENDER.name}.`,
      'Options that do not need an EVM flash loan: inventory-style cycles and CEX-DEX gaps, each needing Chenzo decision and funds.',
    ],
    gaps: [
      'FAILED: no Solana flash lender exists in the repo; every Solana flash-loan combination is refused.',
      'FAILED: no second same-asset SOL or USDC price leg on an EVM chain; Solana cross-chain routes FAILED.',
      'FAILED: SOL_RPC is not set; Solana RPC reads are unavailable (Jupiter quotes are keyless).',
      'FAILED: inventory-style and CEX-DEX options need Chenzo decision and money on Solana; no sends.',
    ],
  },
  {
    chain: 'optimism',
    title: 'Optimism Velodrome: outside the scanner for now',
    profitTypes: ['Velodrome cycles (documented only; outside scanner scope)'],
    venues: venuesFor('optimism'),
    lenders: [],
    minimumSize: MINIMUM,
    measuredBestNet: {
      status: 'OUTSIDE_SCANNER',
      note: 'Optimism is not one of the four scanner chains by request scope; no measured net exists and none is invented. SpreadScan gas table lists Optimism at 0.00 gwei and $0.000 swap sample.',
    },
    facts: [
      'Velodrome V2/Slipstream is documented only; Optimism is outside the four-chain scanner by request scope.',
      'No Optimism flash lender row exists in the registry and none is invented.',
      'SpreadScan per-chain gas sample: Optimism 0.00 gwei, $0.000 swap and $0.000 transfer (page read 2026-12-28 22:52 PST).',
    ],
    gaps: [
      'FAILED: Optimism is outside the scanner; no live quote, no route and no measured net.',
      'FAILED: no Optimism flash lender is configured; adding Optimism is a Chenzo decision.',
      'FAILED: inventory and gas facts on Optimism are outside live scope.',
    ],
  },
];

/** Bottleneck facts for arbitrage, each with URL, read time and hard numbers. */
export const BOTTLENECK_SOURCES = [
  {
    id: 'bitquery-builders',
    title: 'Bitquery, Ethereum block builders: Titan profit investigation',
    url: 'https://bitquery.io/investigations/ethereum-block-builders-titan-profit',
    verified: '2026-12-12',
    window: '2026-11-11 to 2026-12-10',
    readAtPt: '2026-12-28 22:54 PST',
    buildersSharePct: 81,
    botKeptPct: 9,
    grossEth: 3047,
    keptEth: 263,
    titanProfitPct: 93,
    titanBlocksPct: 51,
    claim: 'Bots give about 81% of gross profit to block builders and keep 9%; 3,047 ETH made before costs and 263 ETH kept; Titan took 93% of builder profit and 51% of blocks.',
  },
  {
    id: 'dagstuhl-aft-2025',
    title: 'Dagstuhl LIPIcs AFT 2025, arbitrage searcher concentration',
    url: 'https://drops.dagstuhl.de/storage/00lipics/lipics-vol354-aft2025/html/LIPIcs.AFT.2025.26/LIPIcs.AFT.2025.26.html',
    verified: '2025-10-06',
    window: '2023-08 to 2025-03 (19 months)',
    readAtPt: '2026-12-28 22:54 PST',
    top3SharePct: 73,
    top3UsdM: 170.8,
    totalUsdM: 233.8,
    searchers: 19,
    arbitrages: 7203560,
    claim: 'Three CEX-DEX searchers (Wintermute, SCP, Kayle) took $170.8M of $233.8M, about 73% of extracted value, across 19 searchers and 7,203,560 arbitrages in 19 months.',
  },
  {
    id: 'flashbots-base-flashblocks',
    title: 'Flashbots Collective, who actually captures MEV on Base after Flashblocks',
    url: 'https://collective.flashbots.net/t/who-actually-captures-mev-on-base-after-flashblocks-one-week-of-measurements/6120/1',
    verified: '2026-11-03',
    window: 'one week of Base measurements',
    readAtPt: '2026-12-28 22:54 PST',
    priorityGwei: 15,
    priorityProfitPct: 76,
    dealsPerDayLeaders: 'about 2,000 each (2,079 and 2,108 successful deals/day)',
    revertsLeaders: '0 and 3 reverts/day',
    triggerPlusOne: '100 of 133 sampled deals at trigger+1',
    dealsAtLeastOneUsd: '1,974 of about 2,170',
    dealsAtLeastTenUsdPerDay: 'about $8,000/day',
    survivedOpportunities: '0 of 3,199 opportunities of $1 or more survived block end',
    claim: 'Base leaders pay a flat 15 gwei priority fee (about 76% of profit) and do about 2,000 deals/day with 0 to 3 reverts; most value lands at trigger+1 and 0 of 3,199 $1+ opportunities survived block end.',
  },
] as const;

export interface SmallBotEdge {
  edge: string;
  why: string;
  bound: string;
}

/** Where a small bot can still win, from the bottleneck facts. */
export const SMALL_BOT_EDGES: readonly SmallBotEdge[] = [
  {
    edge: 'quiet pools',
    why: 'Top searchers and builders concentrate on crowded pools and large gaps; quiet pools and low-liquidity venues are less contested.',
    bound: 'Only with venue balances and a measured positive net after gas; no measured positive route yet.',
  },
  {
    edge: 'small gaps under $10',
    why: 'Flashbots Base data shows about $8,000/day across deals of $10 or more while most deals are cents; top searchers skip tiny tickets.',
    bound: 'Small gaps under $10 must still clear the $500 KuCoin minimum and 1.5x breakeven gate; no claim of profit.',
  },
  {
    edge: 'low-priority Base trades',
    why: 'Base leaders pay 15 gwei priority (about 76% of profit) on about 2,000 deals/day; a small bot can bid lower and accept slower landing where the edge is not time-sensitive.',
    bound: 'Base gas about $0.005/attempt (Chenzo) and $0.00164 measured two-swap gas; median deal is cents and measured nets are negative, so only after live positive net.',
  },
];

/** Base backrun measurement: can our stack see a pending swap and land next block? */
export const BASE_BACKRUN_MEASUREMENT = {
  question: 'Can our stack see a pending Base swap and land in the next block?',
  answer: 'NO: our stack cannot see a pending Base swap and land in the next block.',
  canSeePendingSwap: false,
  canLandNextBlock: false,
  rank: 'BELOW_LIQUIDATIONS' as const,
  measuredAtPt: '2026-12-28 22:51:36 PST',
  readAtPt: '2026-12-28 22:54 PST',
  evidence: [
    'src/triggers.ts and the live stack use eth_subscribe newHeads and Aave pool logs (5 Aave events) plus block polling; there is no newPendingTransactions subscription, no pending block read, no Flashblocks listener and no pending swap listener.',
    'docs/FRONT-RUNNING.md states Base has 2 s blocks and no public pending pool.',
    'Live probe 2026-12-28 22:51:36 PST: base-rpc.publicnode.com pending block equalled latest (12 txs); base.drpc.org returned pending at latest+1 with 15 txs once, visibility differs by RPC and our stack never asks.',
    'Flashbots Collective 2026-11-03: a public-stream reactor with a 5-8 ms path reached places 1-3 of the next Flashblock and lost every time; 0 of 3,199 opportunities of $1 or more survived block end; about 90% of money of $1 or more is at trigger+1 in the same flashblock.',
  ],
  rankReason:
    'Ranked BELOW_LIQUIDATIONS: without a pending swap feed or Flashblocks path the stack cannot land first, and even a 5-8 ms public path lost every time; liquidations stay the priority.',
} as const;

export type BaseBackrunRank = 'BELOW_LIQUIDATIONS' | 'CANDIDATE';

/** Only a stack that sees the pending swap and can land in the next block is a candidate. */
export function canBaseBackrun(input: { seesPendingSwap: boolean; landsNextBlock: boolean }): {
  can: boolean;
  rank: BaseBackrunRank;
  reason: string;
} {
  if (input.seesPendingSwap && input.landsNextBlock) {
    return { can: true, rank: 'CANDIDATE', reason: 'candidate: stack sees the pending swap and can land in the next block; measure net before ranking higher' };
  }
  const missing = [!input.seesPendingSwap ? 'no pending swap feed' : null, !input.landsNextBlock ? 'no next-block landing path' : null].filter((item): item is string => item !== null);
  return {
    can: false,
    rank: 'BELOW_LIQUIDATIONS',
    reason: `BELOW_LIQUIDATIONS: ${missing.join(' and ')}; a backrun cannot be built with the current stack`,
  };
}

export interface ArbitragePlaybookValidation {
  ok: boolean;
  problems: string[];
  counts: { chains: number; venues: number; lenders: number; bottlenecks: number; edges: number };
}

/** Fails loud when a playbook loses a chain, an own-chain venue, a gap FAILED marker, a bottleneck number or the backrun rank. */
export function validateArbitragePlaybooks(): ArbitragePlaybookValidation {
  const problems: string[] = [];
  const seen = new Set<string>();
  let venues = 0;
  let lenders = 0;
  for (const playbook of CHAIN_PLAYBOOKS) {
    if (seen.has(playbook.chain)) problems.push(`playbook chain ${playbook.chain} is duplicated`);
    seen.add(playbook.chain);
    if (playbook.profitTypes.length === 0) problems.push(`playbook ${playbook.chain} has no profit type`);
    if (playbook.venues.length === 0) problems.push(`playbook ${playbook.chain} has no venue`);
    venues += playbook.venues.length;
    lenders += playbook.lenders.length;
    for (const venueName of playbook.venues) {
      const row = SCOUT_VENUES.find((venue) => venue.chain === playbook.chain && venue.name === venueName);
      if (row === undefined) problems.push(`playbook ${playbook.chain} venue ${venueName} is not in the scout registry for that chain`);
    }
    for (const lender of playbook.lenders) {
      const row = SCOUT_FLASH_LENDERS.find((item) => item.name === lender.name && item.chains.includes(playbook.chain as never));
      if (row === undefined) problems.push(`playbook ${playbook.chain} lender ${lender.name} is not in the scout registry for that chain`);
    }
    if (playbook.minimumSize.usd !== KUCOIN_MIN_SIZE_USD_LOW || playbook.minimumSize.recommendedUsd !== KUCOIN_MIN_SIZE_USD_HIGH) {
      problems.push(`playbook ${playbook.chain} minimum size must match the KuCoin $500/$1,000 bounds`);
    }
    if (playbook.gaps.length === 0) problems.push(`playbook ${playbook.chain} has no gap`);
    for (const gap of playbook.gaps) {
      if (!gap.startsWith('FAILED:')) problems.push(`playbook ${playbook.chain} gap must start with FAILED: ${gap}`);
    }
    if (playbook.chain === 'solana' && playbook.lenders.length !== 0) problems.push('playbook solana must have no lender; no Solana flash lender exists in the repo');
    if (playbook.chain === 'optimism' && playbook.measuredBestNet.status !== 'OUTSIDE_SCANNER') problems.push('playbook optimism must be OUTSIDE_SCANNER');
    if (playbook.measuredBestNet.status === 'MEASURED') {
      for (const row of playbook.measuredBestNet.atSize ?? []) {
        if (!Number.isFinite(row.netUsd)) problems.push(`playbook ${playbook.chain} measured net must be finite`);
        if (!row.source.includes('venue-matrix')) problems.push(`playbook ${playbook.chain} measured net must cite the venue matrix`);
      }
    }
  }
  for (const chain of PLAYBOOK_CHAINS) if (!seen.has(chain)) problems.push(`playbook chain ${chain} is missing`);
  const bitquery = BOTTLENECK_SOURCES.find((source) => source.id === 'bitquery-builders');
  if (bitquery === undefined || bitquery.buildersSharePct !== 81 || bitquery.botKeptPct !== 9) problems.push('Bitquery bottleneck must record 81% to builders and 9% kept');
  const dagstuhl = BOTTLENECK_SOURCES.find((source) => source.id === 'dagstuhl-aft-2025');
  if (dagstuhl === undefined || dagstuhl.top3SharePct !== 73) problems.push('Dagstuhl bottleneck must record about 73% to the top 3 searchers');
  const base = BOTTLENECK_SOURCES.find((source) => source.id === 'flashbots-base-flashblocks');
  if (base === undefined || base.priorityGwei !== 15) problems.push('Flashbots Base bottleneck must record 15 gwei priority fee and about 2,000 deals/day');
  for (const source of BOTTLENECK_SOURCES) {
    if (!/^https:\/\//.test(source.url)) problems.push(`bottleneck ${source.id} URL must be https`);
    if (!/^2026-12-28 \d{2}:\d{2} PST$/.test(source.readAtPt)) problems.push(`bottleneck ${source.id} readAtPt must be a California PST time`);
  }
  for (const requiredEdge of ['quiet pools', 'small gaps under $10', 'low-priority Base trades']) {
    if (!SMALL_BOT_EDGES.some((edge) => edge.edge === requiredEdge)) problems.push(`small bot edge ${requiredEdge} is missing`);
  }
  if (BASE_BACKRUN_MEASUREMENT.canSeePendingSwap !== false || !BASE_BACKRUN_MEASUREMENT.answer.startsWith('NO:')) {
    problems.push('Base backrun measurement must say plainly that the stack cannot see a pending swap');
  }
  if (BASE_BACKRUN_MEASUREMENT.rank !== 'BELOW_LIQUIDATIONS') problems.push('Base backrun must be ranked BELOW_LIQUIDATIONS');
  if (canBaseBackrun({ seesPendingSwap: true, landsNextBlock: true }).rank !== 'CANDIDATE') problems.push('Base backrun verdict must allow CANDIDATE only when both pending visibility and next-block landing exist');
  return {
    ok: problems.length === 0,
    problems,
    counts: {
      chains: CHAIN_PLAYBOOKS.length,
      venues,
      lenders,
      bottlenecks: BOTTLENECK_SOURCES.length,
      edges: SMALL_BOT_EDGES.length,
    },
  };
}
