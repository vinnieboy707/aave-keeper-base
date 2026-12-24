/**
 * The eyes: one read-only cross-chain gap scanner for every venue the repo
 * already knows on Ethereum mainnet, Base, Arbitrum and Solana.
 *
 * This module owns the pure parts: the Ethereum venue list built from the
 * repo's recorded reads, the conversion of arbitrage engine results
 * (`src/arbitrage.ts`) and Solana quote results (`src/solana.ts`) into one row
 * shape, the ranking, the table text and the exit code. It never quotes on its
 * own and never signs or sends: the scanner (`scripts/eyes-scan.ts`) injects
 * the live EVM quote engine and the Solana quote.
 *
 * A failed leg read is a FAILED row with its reason. It has no gap, fee or net
 * value and prints FAILED in every numeric column: never a zero, never a guess.
 * A pair with only one recorded venue is a SKIPPED row with the reason
 * "needs two venues": it is not a loss, never a zero and never fails exit.
 */
import type { ArbPair, ArbPairScanResult, ArbVenue } from './arbitrage.js';
import { ARB_PAIRS } from './arbitrage.js';
import { dualTime } from './clock.js';
import type { SolanaScanResult } from './solana.js';

const ETH_WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2' as const;
const ETH_USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' as const;
const ETH_CBBTC = '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf' as const;
const ETH_CBETH = '0xBe9895146f7AF43049ca1c1AE358B0541Ea49704' as const;

/** Ethereum mainnet Uniswap V3 QuoterV2 named by the repo's mainnet route audits. */
export const ETHEREUM_UNISWAP_V3_QUOTER = '0x61fFE014bA17989E743c5F6cB21bF9697530B21e' as const;
const ETH_ORACLE = '0x54586bE62E3c3580375aE3723C145253060Ca0C2' as const;
const ETH_AAVE_POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2' as const;

const ETH_SOURCE =
  'data/ethereum-venue-fees-2026-12-21.json read 2026-12-21 11:21:53 PST (pool, fee tier); config/chains/ethereum.json read 2026-12-21 10:47:52Z (oracle, Aave pool, WETH/USDC pool); docs/audit/m223-route-scan-2026-12-20.md read 2026-12-20 (QuoterV2)';
const ETH_READ_AT = '2026-12-21 11:21:53 PST';

function ethVenue(
  id: string,
  name: string,
  pool: `0x${string}`,
  feeTier: number,
  feeBps: number,
): ArbVenue {
  return {
    id,
    name,
    chainId: 1,
    kind: 'uniswap-v3',
    quoter: ETHEREUM_UNISWAP_V3_QUOTER,
    feeTier,
    pool,
    feeBps,
    source: `${ETH_SOURCE} (${name})`,
  };
}

function ethPair(input: {
  id: string;
  baseSymbol: string;
  quoteSymbol: string;
  base: `0x${string}`;
  baseDecimals: number;
  quote: `0x${string}`;
  quoteDecimals: number;
  venueA: ArbVenue;
  venueB: ArbVenue;
}): ArbPair {
  return {
    id: input.id,
    chainId: 1,
    chainName: 'ethereum',
    baseSymbol: input.baseSymbol,
    quoteSymbol: input.quoteSymbol,
    base: input.base,
    quote: input.quote,
    baseDecimals: input.baseDecimals,
    quoteDecimals: input.quoteDecimals,
    oracle: ETH_ORACLE,
    aavePool: ETH_AAVE_POOL,
    rpcHost: 'ethereum-rpc.publicnode.com',
    venueA: input.venueA,
    venueB: input.venueB,
    source: ETH_SOURCE,
    readAtLosAngeles: ETH_READ_AT,
  };
}

/**
 * Ethereum mainnet pairs the repo already knows: more than one recorded
 * Uniswap V3 pool for the same asset pair. The cbBTC/WETH 1% pool is kept and
 * marked blocked (zero active liquidity at blocks 26692909 and 26692913, read
 * 2026-12-23 03:51:46 PST and 03:52:28 PST; see src/pool-liquidity.ts
 * BLOCKED_POOLS and data/ethereum-venue-fees-2026-12-21.json). The shared quote
 * engine reads liquidity() before quoting, so the pair is never ranked while
 * the pool is empty and returns by itself when a fresh read is above zero.
 */
export const ETHEREUM_EYES_PAIRS: readonly ArbPair[] = [
  ethPair({
    id: 'ethereum:cbBTC/WETH 0.05%-0.3%',
    baseSymbol: 'cbBTC',
    quoteSymbol: 'WETH',
    base: ETH_CBBTC,
    baseDecimals: 8,
    quote: ETH_WETH,
    quoteDecimals: 18,
    venueA: ethVenue('eth-uniswap-v3-cbbtc-weth-500', 'Uniswap V3 cbBTC/WETH 0.05%', '0x66DD1ACc5da42502ddD469277aed509D1de22b69', 500, 5),
    venueB: ethVenue('eth-uniswap-v3-cbbtc-weth-3000', 'Uniswap V3 cbBTC/WETH 0.3%', '0x15aA01580ae866f9FF4DBe45E06e307941d90C7b', 3000, 30),
  }),
  ethPair({
    id: 'ethereum:cbBTC/WETH 0.05%-1%',
    baseSymbol: 'cbBTC',
    quoteSymbol: 'WETH',
    base: ETH_CBBTC,
    baseDecimals: 8,
    quote: ETH_WETH,
    quoteDecimals: 18,
    venueA: ethVenue('eth-uniswap-v3-cbbtc-weth-500', 'Uniswap V3 cbBTC/WETH 0.05%', '0x66DD1ACc5da42502ddD469277aed509D1de22b69', 500, 5),
    venueB: ethVenue('eth-uniswap-v3-cbbtc-weth-10000', 'Uniswap V3 cbBTC/WETH 1%', '0xce1790BB9f2327525d5e99B2C2b92EB5a486c6f8', 10000, 100),
  }),
  ethPair({
    id: 'ethereum:cbBTC/USDC 0.05%-0.3%',
    baseSymbol: 'cbBTC',
    quoteSymbol: 'USDC',
    base: ETH_CBBTC,
    baseDecimals: 8,
    quote: ETH_USDC,
    quoteDecimals: 6,
    venueA: ethVenue('eth-uniswap-v3-cbbtc-usdc-500', 'Uniswap V3 cbBTC/USDC 0.05%', '0x54E58c986818903d2d86dAfE03f5F5E6C2cA6710', 500, 5),
    venueB: ethVenue('eth-uniswap-v3-cbbtc-usdc-3000', 'Uniswap V3 cbBTC/USDC 0.3%', '0x4548280AC92507C9092a511C7396Cbea78FA9E49', 3000, 30),
  }),
  ethPair({
    id: 'ethereum:cbETH/WETH 0.01%-0.05%',
    baseSymbol: 'cbETH',
    quoteSymbol: 'WETH',
    base: ETH_CBETH,
    baseDecimals: 18,
    quote: ETH_WETH,
    quoteDecimals: 18,
    venueA: ethVenue('eth-uniswap-v3-cbeth-weth-100', 'Uniswap V3 cbETH/WETH 0.01%', '0x177622E79aCECe98C39F6E12fa78aC7Fc8a8bf62', 100, 1),
    venueB: ethVenue('eth-uniswap-v3-cbeth-weth-500', 'Uniswap V3 cbETH/WETH 0.05%', '0x840DEEef2f115Cf50DA625F7368C24af6fE74410', 500, 5),
  }),
];

/**
 * Ethereum venues the repo knows with no second recorded venue for that pair.
 * One venue cannot make a gap, so each is one SKIPPED row with the reason
 * "needs two venues"; no gap is invented.
 */
export interface SingleVenueEntry {
  chain: string;
  chainId: number;
  route: string;
  venue: string;
  pool: `0x${string}`;
  feeBps: number;
  reason: string;
  source: string;
}

export const ETHEREUM_SINGLE_VENUES: readonly SingleVenueEntry[] = [
  {
    chain: 'ethereum',
    chainId: 1,
    route: 'WETH/USDC 0.05%',
    venue: 'Uniswap V3 WETH/USDC 0.05%',
    pool: '0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640',
    feeBps: 5,
    reason: 'needs two venues',
    source: ETH_SOURCE,
  },
  {
    chain: 'ethereum',
    chainId: 1,
    route: 'EURC/USDC 0.05%',
    venue: 'Uniswap V3 EURC/USDC 0.05%',
    pool: '0x95DBB3C7546F22BCE375900AbFdd64a4E5bD73d6',
    feeBps: 5,
    reason: 'needs two venues',
    source: ETH_SOURCE,
  },
  {
    chain: 'ethereum',
    chainId: 1,
    route: 'AAVE/WETH 0.3%',
    venue: 'Uniswap V3 AAVE/WETH 0.3%',
    pool: '0x5aB53EE1d50eeF2C1DD3d5402789cd27bB52c1bB',
    feeBps: 30,
    reason: 'needs two venues',
    source: ETH_SOURCE,
  },
  {
    chain: 'ethereum',
    chainId: 1,
    route: 'tBTC/cbBTC 0.01%',
    venue: 'Uniswap V3 tBTC/cbBTC 0.01%',
    pool: '0x17156Ad656A9Bf1cE4c917B702aE366D48c37428',
    feeBps: 1,
    reason: 'needs two venues',
    source: ETH_SOURCE,
  },
  {
    chain: 'ethereum',
    chainId: 1,
    route: 'wstETH/WETH 0.01%',
    venue: 'Uniswap V3 wstETH/WETH 0.01%',
    pool: '0x109830a1AAaD605BbF02a9dFA7B0B92EC2FB7dAa',
    feeBps: 1,
    reason: 'needs two venues',
    source: ETH_SOURCE,
  },
  {
    chain: 'ethereum',
    chainId: 1,
    route: 'weETH/WETH 0.01%',
    venue: 'Uniswap V3 weETH/WETH 0.01%',
    pool: '0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93',
    feeBps: 1,
    reason: 'needs two venues',
    source: ETH_SOURCE,
  },
];

/** Every EVM pair the eyes scanner quotes: Ethereum mainnet, Base and Arbitrum. */
export const EYES_EVM_PAIRS: readonly ArbPair[] = [...ETHEREUM_EYES_PAIRS, ...ARB_PAIRS];

export type EyesChain = 'ethereum' | 'base' | 'arbitrum' | 'solana';
export type EyesStatus = 'OK' | 'FAILED' | 'SKIPPED';
export type EyesVerdict = 'CLEARS' | 'DOES NOT CLEAR' | 'FAILED' | 'SKIPPED';

/** One row of the ranked table. An absent number on a FAILED row is intentional. */
export interface EyesRow {
  chain: EyesChain;
  chainId: number | string;
  route: string;
  sizeProbed: string;
  status: EyesStatus;
  gapUsd?: number;
  swapFeeUsd?: number | null;
  swapFeeNote?: string;
  flashFeeUsd?: number | null;
  flashFeeNote?: string;
  gasUsd?: number;
  l1FeeUsd?: number | null;
  l1FeeNote?: string;
  slippageUsd?: number;
  netUsd?: number;
  floorUsd?: number;
  verdict: EyesVerdict;
  reason?: string;
  block?: string;
  readAtUtc: string;
  readAtLosAngeles: string;
  source: string;
  /** Market ETH/USD source used for the WETH leg and gas USD (src/price-usd.ts). */
  ethUsdSource?: string;
  ethUsdReadAtUtc?: string;
  ethUsdReadAtLosAngeles?: string;
}

function firstLine(error: unknown): string {
  return error instanceof Error ? (error.message.split('\n')[0] ?? error.name) : String(error);
}

function chainNameOf(pair: ArbPair): EyesChain {
  return pair.chainName;
}

/** One FAILED row with no figures: used for a thrown read, a reverted quote or a missing SOL_RPC. */
export function eyesFailedRow(input: {
  chain: EyesChain;
  chainId: number | string;
  route: string;
  sizeProbed: string;
  reason: string;
  block?: string;
  readAtUtc: string;
  readAtLosAngeles: string;
  source: string;
}): EyesRow {
  return {
    chain: input.chain,
    chainId: input.chainId,
    route: input.route,
    sizeProbed: input.sizeProbed,
    status: 'FAILED',
    verdict: 'FAILED',
    reason: input.reason.startsWith('FAILED') ? input.reason : `FAILED: ${input.reason}`,
    ...(input.block === undefined ? {} : { block: input.block }),
    readAtUtc: input.readAtUtc,
    readAtLosAngeles: input.readAtLosAngeles,
    source: input.source,
  };
}

/** One SKIPPED row for a single-venue pair: no figures, not a loss, never zero. */
function eyesSkippedRow(input: {
  chain: EyesChain;
  chainId: number | string;
  route: string;
  sizeProbed: string;
  reason: string;
  readAtUtc: string;
  readAtLosAngeles: string;
  source: string;
}): EyesRow {
  return {
    chain: input.chain,
    chainId: input.chainId,
    route: input.route,
    sizeProbed: input.sizeProbed,
    status: 'SKIPPED',
    verdict: 'SKIPPED',
    reason: input.reason,
    readAtUtc: input.readAtUtc,
    readAtLosAngeles: input.readAtLosAngeles,
    source: input.source,
  };
}

/**
 * Convert one arbitrage pair scan (both directions) into eyes rows. A failed
 * direction becomes a FAILED row with its reason and no figure; a good
 * direction carries the net parts in USD and the shared floor verdict.
 */
export function eyesRowsFromArbitrage(
  chain: EyesChain,
  chainId: number | string,
  pair: ArbPair,
  scan: ArbPairScanResult,
  sizeUsd: number,
): EyesRow[] {
  const rows: EyesRow[] = [];
  for (const route of scan.routes) {
    const routeName = `${pair.id} ${route.direction}`;
    if (route.status === 'FAILED') {
      rows.push(
        eyesFailedRow({
          chain,
          chainId,
          route: routeName,
          sizeProbed: `$${sizeUsd}`,
          reason: route.reason,
          readAtUtc: route.readAtUtc,
          readAtLosAngeles: route.readAtLosAngeles,
          source: pair.source,
        }),
      );
      continue;
    }
    const net = route.net;
    if (
      !Number.isFinite(net.netUsd) ||
      !Number.isFinite(net.gapUsd) ||
      !Number.isFinite(net.swapFeeUsd) ||
      !Number.isFinite(net.flashFeeUsd) ||
      !Number.isFinite(net.gasUsd) ||
      !Number.isFinite(net.l1FeeUsd) ||
      !Number.isFinite(net.slippageUsd) ||
      !Number.isFinite(route.floorUsd)
    ) {
      rows.push(
        eyesFailedRow({
          chain,
          chainId,
          route: routeName,
          sizeProbed: `$${sizeUsd}`,
          reason: 'a net term is not a finite number; the row is FAILED, never zero',
          readAtUtc: route.leg1.readAtUtc,
          readAtLosAngeles: route.leg1.readAtLosAngeles,
          source: pair.source,
        }),
      );
      continue;
    }
    rows.push({
      chain,
      chainId,
      route: routeName,
      sizeProbed: `$${sizeUsd}`,
      status: 'OK',
      gapUsd: net.gapUsd,
      swapFeeUsd: net.swapFeeUsd,
      flashFeeUsd: net.flashFeeUsd,
      gasUsd: net.gasUsd,
      l1FeeUsd: net.l1FeeUsd,
      slippageUsd: net.slippageUsd,
      netUsd: net.netUsd,
      floorUsd: route.floorUsd,
      verdict: route.floor.ok ? 'CLEARS' : 'DOES NOT CLEAR',
      readAtUtc: route.leg1.readAtUtc,
      readAtLosAngeles: route.leg1.readAtLosAngeles,
      source: pair.source,
    });
  }
  return rows;
}

/**
 * Convert one read-only Solana round-trip scan into one eyes row. Jupiter's
 * outAmount already deducts AMM and platform fees, so swap fees are shown as
 * included; no Solana flash-loan path exists, so flash fee is not applicable;
 * Solana has no OP-stack L1 fee. A failed scan is a FAILED row, never zero.
 */
export function eyesRowFromSolana(scan: SolanaScanResult): EyesRow {
  const sizeSol = Number(scan.sizeLamports) / 1e9;
  const route = 'solana:jupiter SOL->USDC->SOL';
  if (scan.status === 'FAILED' || scan.net === undefined || scan.floorUsd === undefined || scan.solUsd === undefined) {
    return eyesFailedRow({
      chain: 'solana',
      chainId: scan.chainId,
      route,
      sizeProbed: `${sizeSol} SOL`,
      reason: scan.reason ?? 'Solana scan returned no net; the row is FAILED, never zero',
      readAtUtc: scan.readAtUtc,
      readAtLosAngeles: scan.readAtLosAngeles,
      source: 'Jupiter Swap V2 order quote and Solana RPC context (read-only)',
    });
  }
  const net = scan.net;
  return {
    chain: 'solana',
    chainId: scan.chainId,
    route,
    sizeProbed: `${sizeSol} SOL ($${net.amountInUsd.toFixed(2)})`,
    status: 'OK',
    gapUsd: net.gapUsd,
    swapFeeUsd: null,
    swapFeeNote: 'included in Jupiter outAmount',
    flashFeeUsd: null,
    flashFeeNote: 'no Solana flash-loan path',
    gasUsd: net.networkFeeUsd,
    l1FeeUsd: null,
    l1FeeNote: 'not applicable on Solana',
    slippageUsd: net.slippageUsd,
    netUsd: net.netUsd,
    floorUsd: scan.floorUsd,
    verdict: scan.floorCleared ? 'CLEARS' : 'DOES NOT CLEAR',
    block: scan.rpc?.slot,
    readAtUtc: scan.readAtUtc,
    readAtLosAngeles: scan.readAtLosAngeles,
    source: 'Jupiter Swap V2 order quote and Solana RPC context (read-only)',
  };
}

/**
 * Rank rows: measured rows by net USD, highest first; FAILED rows last, by
 * chain then route. The input order is never changed in place.
 */
export function rankEyesRows(rows: readonly EyesRow[]): EyesRow[] {
  const rank = (row: EyesRow): number => (row.status === 'OK' && row.netUsd !== undefined ? row.netUsd : Number.NEGATIVE_INFINITY);
  const group = (row: EyesRow): number => (row.status === 'OK' ? 0 : row.status === 'SKIPPED' ? 1 : 2);
  return [...rows].sort((a, b) => {
    const aGroup = group(a);
    const bGroup = group(b);
    if (aGroup !== bGroup) return aGroup - bGroup;
    if (aGroup === 0) {
      const diff = rank(b) - rank(a);
      if (diff !== 0) return diff;
    }
    return a.chain.localeCompare(b.chain) || a.route.localeCompare(b.route);
  });
}

function fmtUsd(
  value: number | null | undefined,
  note: string | undefined,
  status: EyesStatus,
): string {
  if (status === 'FAILED') return 'FAILED';
  if (status === 'SKIPPED') return 'SKIPPED';
  if (value === null) return note ?? 'not applicable';
  if (value === undefined) return '—';
  return value.toFixed(8);
}

/** Render the one ranked table in plain text. FAILED and SKIPPED rows show that word in every numeric column, never zero. */
export function formatEyesTable(rows: readonly EyesRow[]): string {
  const ranked = rankEyesRows(rows);
  const header = [
    '#',
    'chain',
    'route',
    'size probed',
    'raw gap USD',
    'swap fees USD',
    'flash fee USD',
    'gas USD',
    'L1 fee USD',
    'slippage USD',
    'net USD',
    'floor USD',
    'verdict',
    'reason / note',
  ];
  const lines = [header.join(' | ')];
  ranked.forEach((row, index) => {
    const status = row.status;
    const note = row.reason ?? [row.swapFeeNote, row.flashFeeNote, row.l1FeeNote].filter((v): v is string => v !== undefined).join('; ');
    lines.push(
      [
        String(index + 1),
        row.chain,
        row.route,
        row.sizeProbed,
        fmtUsd(row.gapUsd, undefined, status),
        fmtUsd(row.swapFeeUsd, row.swapFeeNote, status),
        fmtUsd(row.flashFeeUsd, row.flashFeeNote, status),
        fmtUsd(row.gasUsd, undefined, status),
        fmtUsd(row.l1FeeUsd, row.l1FeeNote, status),
        fmtUsd(row.slippageUsd, undefined, status),
        fmtUsd(row.netUsd, undefined, status),
        fmtUsd(row.floorUsd, undefined, status),
        row.verdict,
        note,
      ].join(' | '),
    );
  });
  return lines.join('\n');
}

/** Exit 1 when any row FAILED or there are no rows; 0 when every row is OK or SKIPPED (a SKIPPED row is not a loss). */
export function eyesExitCode(rows: readonly EyesRow[]): number {
  if (rows.length === 0) return 1;
  return rows.some((row) => row.status === 'FAILED') ? 1 : 0;
}

export interface EyesScanInput {
  /** Probe size for EVM pairs, in USD. Defaults to 500. */
  sizeUsd?: number;
  /** Probe size for the Solana round trip, in lamports. Defaults to one SOL. */
  amountInLamports?: bigint;
  slippageBps?: number;
  pairs: readonly ArbPair[];
  singleVenues?: readonly SingleVenueEntry[];
  /** Live per-pair scan injected by the scanner; tests inject a fake. */
  scanPair: (pair: ArbPair, sizeUsd: number) => Promise<EyesRow[]>;
  /** Live Solana scan injected by the scanner; absent when a chain filter excludes Solana. */
  scanSolana?: () => Promise<EyesRow>;
}

export interface EyesReport {
  readOnly: true;
  status: 'OK' | 'FAILED';
  rows: EyesRow[];
  ranked: EyesRow[];
  exitCode: number;
  readAtUtc: string;
  readAtLosAngeles: string;
}

/**
 * Retry failed quote rows once on a second host. A clean first pass is returned
 * unchanged and no retry runs. A row that fails on both hosts is FAILED with
 * the real revert reason and both host names; a row the second host measures
 * OK replaces the failed first row.
 */
export async function eyesRowsAfterSecondHostRetry(input: {
  primaryHost: string;
  secondHost: string;
  firstRows: readonly EyesRow[];
  runSecond: () => Promise<EyesRow[]>;
}): Promise<EyesRow[]> {
  if (!input.firstRows.some((row) => row.status === 'FAILED')) return [...input.firstRows];
  let secondRows: EyesRow[] = [];
  let secondError: string | undefined;
  try {
    secondRows = await input.runSecond();
  } catch (error) {
    // strict: a thrown second-host retry is recorded as the second failure reason on each FAILED row
    secondError = firstLine(error);
  }
  if (secondError === undefined && secondRows.length > 0 && !secondRows.some((row) => row.status === 'FAILED')) {
    return secondRows;
  }
  return input.firstRows.map((row) => {
    if (row.status !== 'FAILED') return row;
    const retried = secondRows.find((candidate) => candidate.route === row.route);
    if (retried !== undefined && retried.status !== 'FAILED') return retried;
    const firstReason = (row.reason ?? 'quote failed').replace(/^FAILED:\s*/, '');
    const secondReason = (retried?.reason ?? secondError ?? 'second host returned no row for this route').replace(/^FAILED:\s*/, '');
    return eyesFailedRow({
      chain: row.chain,
      chainId: row.chainId,
      route: row.route,
      sizeProbed: row.sizeProbed,
      reason: `quote failed on both hosts ${input.primaryHost} and ${input.secondHost}: ${firstReason}; retry on second host: ${secondReason}`,
      ...(row.block === undefined ? {} : { block: row.block }),
      readAtUtc: row.readAtUtc,
      readAtLosAngeles: row.readAtLosAngeles,
      source: `${row.source}; retry hosts ${input.primaryHost}, ${input.secondHost}`,
    });
  });
}

/**
 * Run the eyes scan: every injected EVM pair and the Solana scan, each failure
 * turned into FAILED row(s) with the real reason, then one ranked report. A
 * thrown chain read never stops the table and never becomes a zero row.
 */
export async function runEyesScan(input: EyesScanInput): Promise<EyesReport> {
  const sizeUsd = input.sizeUsd ?? 500;
  const rows: EyesRow[] = [];
  for (const pair of input.pairs) {
    try {
      rows.push(...(await input.scanPair(pair, sizeUsd)));
    } catch (error) {
      // strict: a thrown pair read is recorded as FAILED rows with its real reason, never a zero row
      const stamp = dualTime(Date.now());
      const reason = firstLine(error);
      for (const direction of [`${pair.id} ${pair.venueA.id}->${pair.venueB.id}`, `${pair.id} ${pair.venueB.id}->${pair.venueA.id}`]) {
        rows.push(
          eyesFailedRow({
            chain: chainNameOf(pair),
            chainId: pair.chainId,
            route: direction,
            sizeProbed: `$${sizeUsd}`,
            reason,
            readAtUtc: stamp.utc,
            readAtLosAngeles: stamp.losAngeles,
            source: pair.source,
          }),
        );
      }
    }
  }
  for (const single of input.singleVenues ?? []) {
    const stamp = dualTime(Date.now());
    rows.push(
      eyesSkippedRow({
        chain: single.chain as EyesChain,
        chainId: single.chainId,
        route: single.route,
        sizeProbed: `$${sizeUsd}`,
        reason: single.reason,
        readAtUtc: stamp.utc,
        readAtLosAngeles: stamp.losAngeles,
        source: single.source,
      }),
    );
  }
  try {
    if (input.scanSolana !== undefined) rows.push(await input.scanSolana());
  } catch (error) {
    // strict: a thrown Solana read is recorded as a FAILED row with its real reason, never a zero row
    const stamp = dualTime(Date.now());
    rows.push(
      eyesFailedRow({
        chain: 'solana',
        chainId: 'unknown',
        route: 'solana:jupiter SOL->USDC->SOL',
        sizeProbed: `${Number(input.amountInLamports ?? 1_000_000_000n) / 1e9} SOL`,
        reason: firstLine(error),
        readAtUtc: stamp.utc,
        readAtLosAngeles: stamp.losAngeles,
        source: 'Jupiter Swap V2 order quote and Solana RPC context (read-only)',
      }),
    );
  }
  // A chain read at no block or slot cannot be reported OK: it becomes FAILED with its reason.
  const completeRows = rows.map((row) => {
    if (row.status !== 'OK') return row;
    if (typeof row.block === 'string' && row.block.trim() !== '') return row;
    return eyesFailedRow({
      chain: row.chain,
      chainId: row.chainId,
      route: row.route,
      sizeProbed: row.sizeProbed,
      reason: 'OK row has no block or slot number; a chain is never reported OK without the block or slot it was read at',
      readAtUtc: row.readAtUtc,
      readAtLosAngeles: row.readAtLosAngeles,
      source: row.source,
    });
  });
  const ranked = rankEyesRows(completeRows);
  const exitCode = eyesExitCode(completeRows);
  const stamp = dualTime(Date.now());
  return {
    readOnly: true,
    status: exitCode === 0 ? 'OK' : 'FAILED',
    rows: completeRows,
    ranked,
    exitCode,
    readAtUtc: stamp.utc,
    readAtLosAngeles: stamp.losAngeles,
  };
}
