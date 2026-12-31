// PURPOSE: Same-asset venue matrix across venues and chains (read-only math).
/**
 * Same-asset venue matrix across venues and chains (read-only math).
 *
 * Chenzo's pushback, 2026-12-27 5:15 PM PST: the earlier arbitrage work compared
 * routes inside one chain and never built the same-asset-across-chains matrix.
 * This module is the pure builder: it takes one venue price row per asset,
 * venue and chain (Aave oracle and live DEX quotes at one pinned block per
 * chain), pairs every two prices of the same asset on different venues or
 * chains, and computes the gross gap in bps and the full cost to capture it:
 * pool fees per leg, price impact at sizes $100, $1,000 and $10,000, gas on
 * each chain, cross-chain bridge cost and time, and the slippage allowance.
 * Net uses the executable buy quote on the cheap venue and the executable sell
 * quote on the dear venue at each size (fees and impact are inside those
 * quotes and are shown separately, never subtracted twice), minus slippage,
 * gas and bridge cost. It ranks the top 20 by net at each size and counts how
 * many pairs clear zero net.
 *
 * Every number carries its source, its California read time and its sample
 * count. A failed venue or a failed size quote is FAILED with its reason and
 * null numbers, never zero, and never enters the ranking. The pure builder
 * never reads a key, signs or sends.
 */

/** The chains this matrix reads today. Solana has no Aave deployment or same-asset venue in scope. */
export const MATRIX_CHAINS = ['ethereum', 'base', 'arbitrum'] as const;
export type MatrixChain = (typeof MATRIX_CHAINS)[number];

/** The three sizes each venue is quoted at, in USD. */
export const VENUE_MATRIX_SIZES_USD = [100, 1000, 10000] as const;

/** Slippage allowance per leg, in bps. Same operator assumption as src/arb-spray.ts. */
export const VENUE_MATRIX_SLIPPAGE_BPS = 30;
/** Source line for the slippage term. */
export const VENUE_MATRIX_SLIPPAGE_SOURCE =
  'SPRAY_DEFAULT_SLIPPAGE_BPS (src/arb-spray.ts) operator assumption, 30 bps';

/** Shared rate-budget job id for the read-only matrix CLI. */
export const VENUE_MATRIX_RATE_BUDGET_JOB = 'venue-matrix';
/** Default data file, dated. */
export const VENUE_MATRIX_OUT_DEFAULT = 'data/venue-matrix-2026-12-28.json';
/** Rows kept in each size ranking. */
export const VENUE_MATRIX_TOP_N = 20;
/** Default source named on every matrix number. */
export const VENUE_MATRIX_SOURCE =
  'npm run matrix:venues (scripts/venue-matrix.ts), read-only live eth_call quotes at latest state during the scan window, pool/token eth_getCode reads, and Aave oracle getAssetPrice at the chain head block';

export type MatrixVerdict = 'OK' | 'FAILED';

export type VenueKind =
  | 'aave-oracle'
  | 'uniswap-v3'
  | 'pancake-v3'
  | 'aerodrome-slipstream'
  | 'camelot-v3'
  | 'sushi-v2';

/** One quoted size for one venue: effective price, impact beyond the pool fee, gas units. */
export interface VenueSizeQuote {
  sizeUsd: number;
  status: MatrixVerdict;
  /** USD per asset when selling the asset into USDC at this size (includes fee and impact). */
  effectivePriceUsd: number | null;
  /** USD per asset when buying the asset with USDC at this size (includes fee and impact). */
  buyEffectivePriceUsd: number | null;
  /** Sell-side shortfall beyond the pool fee, in bps. */
  impactBps: number | null;
  /** Buy-side excess beyond the pool fee, in bps. */
  buyImpactBps: number | null;
  gasUnits: number | null;
  error?: string;
}

/** One price for one asset at one venue on one chain at one pinned block. */
export interface VenuePriceRow {
  asset: string;
  chain: MatrixChain;
  venue: string;
  venueKind: VenueKind;
  pool: string;
  poolCodeBytes: number | null;
  token: string;
  quoteToken: string;
  pair: string;
  priceUsd: number | null;
  feeBps: number | null;
  feeSource: string;
  sizes: VenueSizeQuote[];
  gasUnitsSource: string;
  block: number | null;
  host: string;
  readAtUtc: string;
  readAtPt: string;
  method: string;
  /** True when the venue is a DEX pool that can be swapped; the Aave oracle is a price reference only. */
  tradable: boolean;
  status: MatrixVerdict;
  error?: string;
}

/** Chain gas and ETH price read at the same pinned block as the venue quotes. */
export interface MatrixChainCost {
  chain: MatrixChain;
  chainId: number;
  block: number;
  blockEnd?: number;
  blockHash: string;
  gasPriceWei: string;
  ethUsd: number;
  host: string;
  readAtPt: string;
  readAtUtc: string;
}

/** Cross-chain bridge cost and transfer time, cited. */
export interface BridgeRoute {
  from: MatrixChain;
  to: MatrixChain;
  bridge: string;
  costBps: number;
  fixedUsd: number;
  minutes: number;
  sourceUrl: string;
  readAtPt: string;
  note: string;
}

const BRIDGE_READ_AT = '2026-12-28 01:20 PST';
const BRIDGE_NOTE =
  'Across typical transfer fee about $0.04 and 1-4 minute fill (docs.across.to speed page and across.to blog, read 2026-12-28 01:20 PST); bound: varies by route, token and utilization, a live quote is needed before any send';

function bridge(from: MatrixChain, to: MatrixChain): BridgeRoute {
  return {
    from,
    to,
    bridge: 'Across',
    costBps: 0,
    fixedUsd: 0.04,
    minutes: 4,
    sourceUrl: 'https://docs.across.to/user-docs/how-across-works/speed',
    readAtPt: BRIDGE_READ_AT,
    note: BRIDGE_NOTE,
  };
}

/** Bridge cost and time for every directed pair of covered chains. */
export const MATRIX_BRIDGE_ROUTES: readonly BridgeRoute[] = [
  bridge('ethereum', 'base'),
  bridge('base', 'ethereum'),
  bridge('ethereum', 'arbitrum'),
  bridge('arbitrum', 'ethereum'),
  bridge('base', 'arbitrum'),
  bridge('arbitrum', 'base'),
];

export function bridgeRouteFor(from: MatrixChain, to: MatrixChain): BridgeRoute | undefined {
  return MATRIX_BRIDGE_ROUTES.find((route) => route.from === from && route.to === to);
}

/** Cost and net for one ordered pair at one size. */
export interface PairSizeResult {
  sizeUsd: number;
  status: MatrixVerdict;
  grossGapBps: number | null;
  grossGapUsd: number | null;
  /** Executable USD per asset to buy on the cheap venue at this size (USDC to asset quote). */
  buyEffectivePriceUsd: number | null;
  /** Executable USD per asset to sell on the dear venue at this size (asset to USDC quote). */
  sellEffectivePriceUsd: number | null;
  /** Executable gross gap from the two size quotes, in bps (includes fees and impact). */
  executableGrossBps: number | null;
  executableGrossUsd: number | null;
  poolFeeBps: number | null;
  poolFeeUsd: number | null;
  impactBps: number | null;
  impactUsd: number | null;
  slippageBps: number;
  slippageUsd: number | null;
  gasUsd: number | null;
  bridgeUsd: number | null;
  bridgeMinutes: number | null;
  netUsd: number | null;
  netBps: number | null;
  clearsZero: boolean;
  error?: string;
}

/** One pair of prices of the same asset on two different venues or chains. */
export interface MatrixPairRow {
  id: string;
  asset: string;
  buyChain: MatrixChain;
  buyVenue: string;
  buyPool: string;
  sellChain: MatrixChain;
  sellVenue: string;
  sellPool: string;
  crossChain: boolean;
  tradable: boolean;
  buyPriceUsd: number;
  sellPriceUsd: number;
  grossGapBps: number;
  sizes: PairSizeResult[];
}

/** One ranked row at one size. */
export interface MatrixTopRow {
  rank: number;
  pairId: string;
  asset: string;
  buyChain: MatrixChain;
  buyVenue: string;
  buyPool: string;
  sellChain: MatrixChain;
  sellVenue: string;
  sellPool: string;
  crossChain: boolean;
  grossGapBps: number;
  poolFeeBps: number;
  impactBps: number;
  slippageBps: number;
  gasUsd: number;
  bridgeUsd: number;
  bridgeMinutes: number;
  netUsd: number;
  netBps: number;
}

/** Ranking and summary at one size. */
export interface MatrixSizeRanking {
  sizeUsd: number;
  pairCount: number;
  failedPairRows: number;
  clearsZero: number;
  best: MatrixTopRow | null;
  top20: MatrixTopRow[];
  n: number;
  windowStartUtc: string;
  windowStartPt: string;
  windowEndUtc: string;
  windowEndPt: string;
  source: string;
}

/** Raw Aave oracle gap across two chains for one asset. */
export interface OracleGapRow {
  asset: string;
  lowChain: MatrixChain;
  lowPriceUsd: number;
  highChain: MatrixChain;
  highPriceUsd: number;
  gapUsd: number;
  gapBps: number;
}

export interface MatrixWindow {
  startUtc: string;
  startPt: string;
  endUtc: string;
  endPt: string;
}

export interface BuildVenueMatrixOptions {
  sizesUsd?: readonly number[];
  slippageBps?: number;
  window: MatrixWindow;
  source?: string;
  topN?: number;
}

export interface VenueMatrixBuild {
  assetCount: number;
  venueCount: number;
  failedVenueCount: number;
  pairCount: number;
  tradablePairCount: number;
  oraclePairCount: number;
  pairs: MatrixPairRow[];
  rankings: Record<string, MatrixSizeRanking>;
  oracleGaps: OracleGapRow[];
  slippageBps: number;
  slippageSource: string;
  window: MatrixWindow;
  source: string;
}

export function round(value: number, decimals = 6): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function sizeQuoteFor(row: VenuePriceRow, sizeUsd: number): VenueSizeQuote | undefined {
  return row.sizes.find((quote) => quote.sizeUsd === sizeUsd);
}

export interface PairCostInput {
  buy: VenuePriceRow;
  sell: VenuePriceRow;
  sizeUsd: number;
  chainCosts: ReadonlyMap<MatrixChain, MatrixChainCost>;
  slippageBps: number;
}

/**
 * Full cost and net for one pair at one size: gross gap minus pool fees per
 * leg, impact at the size, slippage, gas on each chain and cross-chain bridge
 * cost. Any missing or failed term makes the size FAILED, never zero.
 */
export function computePairSize(input: PairCostInput): PairSizeResult {
  const { buy, sell, sizeUsd, chainCosts, slippageBps } = input;
  const fail = (error: string): PairSizeResult => ({
    sizeUsd,
    status: 'FAILED',
    grossGapBps: null,
    grossGapUsd: null,
    buyEffectivePriceUsd: null,
    sellEffectivePriceUsd: null,
    executableGrossBps: null,
    executableGrossUsd: null,
    poolFeeBps: null,
    poolFeeUsd: null,
    impactBps: null,
    impactUsd: null,
    slippageBps,
    slippageUsd: null,
    gasUsd: null,
    bridgeUsd: null,
    bridgeMinutes: null,
    netUsd: null,
    netBps: null,
    clearsZero: false,
    error,
  });
  if (buy.priceUsd === null || sell.priceUsd === null || buy.priceUsd <= 0 || sell.priceUsd <= 0) {
    return fail('venue price is missing or not positive');
  }
  if (buy.feeBps === null || sell.feeBps === null) return fail('pool fee is missing');
  const buyQuote = sizeQuoteFor(buy, sizeUsd);
  const sellQuote = sizeQuoteFor(sell, sizeUsd);
  if (buyQuote === undefined || sellQuote === undefined) return fail(`no quote at size $${sizeUsd}`);
  if (buyQuote.status !== 'OK' || sellQuote.status !== 'OK') {
    return fail(
      `quote FAILED at $${sizeUsd}: buy ${buyQuote.error ?? 'unknown'}; sell ${sellQuote.error ?? 'unknown'}`,
    );
  }
  if (buyQuote.impactBps === null || sellQuote.impactBps === null || buyQuote.buyImpactBps === null || sellQuote.buyImpactBps === null) {
    return fail('price impact is missing');
  }
  if (buyQuote.gasUnits === null || sellQuote.gasUnits === null) return fail('gas units are missing');
  if (buyQuote.buyEffectivePriceUsd === null || buyQuote.buyEffectivePriceUsd <= 0 || sellQuote.effectivePriceUsd === null || sellQuote.effectivePriceUsd <= 0) {
    return fail(`executable buy or sell quote is missing at $${sizeUsd}`);
  }

  const buyChainCost = chainCosts.get(buy.chain);
  const sellChainCost = chainCosts.get(sell.chain);
  if (buyChainCost === undefined || sellChainCost === undefined) {
    return fail(`chain gas cost missing for ${[...new Set([buy.chain, sell.chain])].join(' / ')}`);
  }
  const buyGasWei = Number(buyChainCost.gasPriceWei);
  const sellGasWei = Number(sellChainCost.gasPriceWei);
  if (!Number.isFinite(buyGasWei) || buyGasWei <= 0 || !Number.isFinite(sellGasWei) || sellGasWei <= 0) {
    return fail('chain gas price is missing or not positive');
  }
  if (!Number.isFinite(buyChainCost.ethUsd) || buyChainCost.ethUsd <= 0 || !Number.isFinite(sellChainCost.ethUsd) || sellChainCost.ethUsd <= 0) {
    return fail('chain ETH price is missing or not positive');
  }

  let bridgeUsd = 0;
  let bridgeMinutes = 0;
  const crossChain = buy.chain !== sell.chain;
  if (crossChain) {
    const route = bridgeRouteFor(buy.chain, sell.chain);
    if (route === undefined) return fail(`no bridge cost for ${buy.chain} to ${sell.chain}`);
    bridgeUsd = round((sizeUsd * route.costBps) / 10_000 + route.fixedUsd, 6);
    bridgeMinutes = route.minutes;
  }

  const buyGasUsd = (buyQuote.gasUnits * buyGasWei * buyChainCost.ethUsd) / 1e18;
  const sellGasUsd = (sellQuote.gasUnits * sellGasWei * sellChainCost.ethUsd) / 1e18;
  const gasUsd = round(buyGasUsd + sellGasUsd, 6);
  const grossGapUsd = round((sizeUsd * (sell.priceUsd - buy.priceUsd)) / buy.priceUsd, 6);
  const grossGapBps = round(((sell.priceUsd - buy.priceUsd) / buy.priceUsd) * 10_000, 4);
  const buyEffectivePriceUsd = buyQuote.buyEffectivePriceUsd;
  const sellEffectivePriceUsd = sellQuote.effectivePriceUsd;
  const executableGrossUsd = round(sizeUsd * (sellEffectivePriceUsd / buyEffectivePriceUsd - 1), 6);
  const executableGrossBps = round((sellEffectivePriceUsd / buyEffectivePriceUsd - 1) * 10_000, 4);
  const poolFeeBps = buy.feeBps + sell.feeBps;
  const poolFeeUsd = round((sizeUsd * poolFeeBps) / 10_000, 6);
  const impactBps = buyQuote.buyImpactBps + sellQuote.impactBps;
  const impactUsd = round((sizeUsd * impactBps) / 10_000, 6);
  const slippageUsd = round((sizeUsd * slippageBps) / 10_000, 6);
  // Fees and price impact are already inside the executable size quotes; they are shown above and not subtracted again.
  const netUsd = round(executableGrossUsd - slippageUsd - gasUsd - bridgeUsd, 6);
  return {
    sizeUsd,
    status: 'OK',
    grossGapBps,
    grossGapUsd,
    buyEffectivePriceUsd: round(buyEffectivePriceUsd, 6),
    sellEffectivePriceUsd: round(sellEffectivePriceUsd, 6),
    executableGrossBps,
    executableGrossUsd,
    poolFeeBps,
    poolFeeUsd,
    impactBps: round(impactBps, 4),
    impactUsd,
    slippageBps,
    slippageUsd,
    gasUsd,
    bridgeUsd,
    bridgeMinutes,
    netUsd,
    netBps: round((netUsd / sizeUsd) * 10_000, 4),
    clearsZero: netUsd > 0,
  };
}

function pairIdFor(buy: VenuePriceRow, sell: VenuePriceRow, asset: string): string {
  const side = (row: VenuePriceRow): string => `${row.chain}:${row.venueKind}:${row.pool.toLowerCase()}`;
  return `${asset}|${side(buy)}->${side(sell)}`;
}

/**
 * Build the full same-asset matrix: every pair of prices for the same asset on
 * different venues or chains, the cost and net at each size, the top 20 by net
 * at each size, the count of pairs clearing zero net, and the raw cross-chain
 * Aave oracle gaps. A failed venue is excluded from pairs and reported.
 */
export function buildVenueMatrix(
  prices: readonly VenuePriceRow[],
  chainCosts: readonly MatrixChainCost[],
  options: BuildVenueMatrixOptions,
): VenueMatrixBuild {
  const sizes = options.sizesUsd ?? VENUE_MATRIX_SIZES_USD;
  const slippageBps = options.slippageBps ?? VENUE_MATRIX_SLIPPAGE_BPS;
  const topN = options.topN ?? VENUE_MATRIX_TOP_N;
  const source = options.source ?? VENUE_MATRIX_SOURCE;
  const costMap = new Map<MatrixChain, MatrixChainCost>(chainCosts.map((cost) => [cost.chain, cost]));
  const failedVenues = prices.filter((row) => row.status !== 'OK');
  const okVenues = prices.filter((row) => row.status === 'OK' && row.priceUsd !== null && row.priceUsd > 0);
  const assets = [...new Set(okVenues.map((row) => row.asset))].sort();

  const pairs: MatrixPairRow[] = [];
  for (const asset of assets) {
    const rows = okVenues.filter((row) => row.asset === asset);
    for (let i = 0; i < rows.length; i += 1) {
      for (let j = i + 1; j < rows.length; j += 1) {
        const a = rows[i];
        const b = rows[j];
        if (a === undefined || b === undefined) continue;
        if (a.chain === b.chain && a.venueKind === b.venueKind && a.pool.toLowerCase() === b.pool.toLowerCase()) continue;
        // Buy on the cheaper venue, sell on the dearer one. On a tie keep the input order.
        const aPrice = a.priceUsd ?? 0;
        const bPrice = b.priceUsd ?? 0;
        const buy = aPrice <= bPrice ? a : b;
        const sell = aPrice <= bPrice ? b : a;
        const buyPriceUsd = buy.priceUsd ?? 0;
        const sellPriceUsd = sell.priceUsd ?? 0;
        const pairSizes = sizes.map((sizeUsd) =>
          computePairSize({ buy, sell, sizeUsd, chainCosts: costMap, slippageBps }),
        );
        pairs.push({
          id: pairIdFor(buy, sell, asset),
          asset,
          buyChain: buy.chain,
          buyVenue: buy.venue,
          buyPool: buy.pool,
          sellChain: sell.chain,
          sellVenue: sell.venue,
          sellPool: sell.pool,
          crossChain: buy.chain !== sell.chain,
          tradable: buy.tradable && sell.tradable,
          buyPriceUsd,
          sellPriceUsd,
          grossGapBps: round(((sellPriceUsd - buyPriceUsd) / buyPriceUsd) * 10_000, 4),
          sizes: pairSizes,
        });
      }
    }
  }

  const rankings: Record<string, MatrixSizeRanking> = {};
  for (const sizeUsd of sizes) {
    const rows: MatrixTopRow[] = [];
    let failedPairRows = 0;
    for (const pair of pairs) {
      const size = pair.sizes.find((item) => item.sizeUsd === sizeUsd);
      if (size === undefined) continue;
      if (size.status !== 'OK') {
        failedPairRows += 1;
        continue;
      }
      if (!pair.tradable) continue;
      if (
        size.netUsd === null ||
        size.netBps === null ||
        size.poolFeeBps === null ||
        size.impactBps === null ||
        size.gasUsd === null ||
        size.bridgeUsd === null ||
        size.bridgeMinutes === null
      ) {
        failedPairRows += 1;
        continue;
      }
      rows.push({
        rank: 0,
        pairId: pair.id,
        asset: pair.asset,
        buyChain: pair.buyChain,
        buyVenue: pair.buyVenue,
        buyPool: pair.buyPool,
        sellChain: pair.sellChain,
        sellVenue: pair.sellVenue,
        sellPool: pair.sellPool,
        crossChain: pair.crossChain,
        grossGapBps: pair.grossGapBps,
        poolFeeBps: size.poolFeeBps,
        impactBps: size.impactBps,
        slippageBps: size.slippageBps,
        gasUsd: size.gasUsd,
        bridgeUsd: size.bridgeUsd,
        bridgeMinutes: size.bridgeMinutes,
        netUsd: size.netUsd,
        netBps: size.netBps,
      });
    }
    rows.sort((x, y) => y.netUsd - x.netUsd || y.netBps - x.netBps || x.pairId.localeCompare(y.pairId));
    const ranked = rows.map((row, index) => ({ ...row, rank: index + 1 }));
    const top20 = ranked.slice(0, topN);
    const best = ranked[0] ?? null;
    rankings[String(sizeUsd)] = {
      sizeUsd,
      pairCount: ranked.length,
      failedPairRows,
      clearsZero: ranked.filter((row) => row.netUsd > 0).length,
      best,
      top20,
      n: ranked.length,
      windowStartUtc: options.window.startUtc,
      windowStartPt: options.window.startPt,
      windowEndUtc: options.window.endUtc,
      windowEndPt: options.window.endPt,
      source,
    };
  }

  const oracleGaps: OracleGapRow[] = pairs
    .filter((pair) => {
      const buy = okVenues.find((row) => row.chain === pair.buyChain && row.venueKind === 'aave-oracle' && row.pool === pair.buyPool);
      const sell = okVenues.find((row) => row.chain === pair.sellChain && row.venueKind === 'aave-oracle' && row.pool === pair.sellPool);
      return buy !== undefined && sell !== undefined;
    })
    .map((pair) => ({
      asset: pair.asset,
      lowChain: pair.buyChain,
      lowPriceUsd: pair.buyPriceUsd,
      highChain: pair.sellChain,
      highPriceUsd: pair.sellPriceUsd,
      gapUsd: round(pair.sellPriceUsd - pair.buyPriceUsd, 6),
      gapBps: pair.grossGapBps,
    }))
    .sort((a, b) => b.gapBps - a.gapBps);

  return {
    assetCount: assets.length,
    venueCount: okVenues.length,
    failedVenueCount: failedVenues.length,
    pairCount: pairs.length,
    tradablePairCount: pairs.filter((pair) => pair.tradable).length,
    oraclePairCount: pairs.length - pairs.filter((pair) => pair.tradable).length,
    pairs,
    rankings,
    oracleGaps,
    slippageBps,
    slippageSource: VENUE_MATRIX_SLIPPAGE_SOURCE,
    window: options.window,
    source,
  };
}

/** True when an error text is a rate-limit answer that must trigger backoff. */
export function isRateLimitText(text: string): boolean {
  return /rate.?limit|too many requests|http\s*429|status[:\s]*429|too many|quota exceeded|compute units.*exceed|limit exceeded|invalid jwt|unauthorized|exceeded/i.test(
    text,
  );
}

/** Backoff after the first rate-limit error, matching the rate budget default (300,000 ms). */
export const VENUE_MATRIX_RATE_LIMIT_BACKOFF_MS = 300_000;

export interface RateLimitBackoffState {
  backoffUsed: boolean;
}

/**
 * Run one read. On the first rate-limit error, sleep once for the named backoff
 * and retry once. A second failure throws. One shared state covers the whole
 * scan, so only the first limit error in a run pays the backoff.
 */
export async function runWithRateLimitBackoff<T>(
  op: () => Promise<T>,
  state: RateLimitBackoffState,
  sleep: (ms: number) => Promise<void>,
  backoffMs: number = VENUE_MATRIX_RATE_LIMIT_BACKOFF_MS,
): Promise<T> {
  try {
    return await op();
  } catch (err) {
    const text = err instanceof Error ? err.message : String(err);
    if (state.backoffUsed || !isRateLimitText(text)) throw err;
    state.backoffUsed = true;
    await sleep(backoffMs);
    return await op();
  }
}
