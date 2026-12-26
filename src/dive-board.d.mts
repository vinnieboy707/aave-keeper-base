export const DIVE_BOARD_SCHEMA: 'dive-board/v1';
export const DIVE_MARK_SCHEMA: 'dive-mark/v1';
export const DIVE_WATCH_STATE_SCHEMA: 'dive-watch-state/v1';
export const WATCHLIST_PATH: string;
export const OUTPUT_JSON_PATH: string;
export const OUTPUT_TABLE_PATH: string;
export const WATCH_MARKS_PATH: string;
export const WATCH_STATE_PATH: string;
export const MAINNET_POOL: string;
export const MAINNET_DATA_PROVIDER: string;
export const MAINNET_ORACLE: string;
export const MAINNET_MULTICALL3: string;
export const UNISWAP_V3_FACTORY: string;
export const BASE_UNIT_DECIMALS: number;
export const HEALTH_DECIMALS: number;
export const BPS_DENOMINATOR: bigint;
export const HEALTH_ONE_RAW: bigint;
export const Q192: bigint;
export const PERCENT_SCALE: bigint;
export const PERCENT_DECIMALS: number;
export const QUOTE_TOKEN_SYMBOLS: readonly string[];
export const UNISWAP_V3_FEE_TIERS: readonly number[];
export const DEFAULT_STEP_PCT: string;
export const DEFAULT_INTERVAL_MS: number;

export interface DiveMarketSource {
  kind: string;
  pool: string;
  quoteAsset: string;
  quoteSymbol: string;
  feeTier: number;
  liquidity: string;
  sqrtPriceX96: string;
  token0: string | null;
  token1: string | null;
  quotePriceRaw: string;
  block: string;
  readAtPt: string;
  host: string | null;
  hostSource: string;
}

export interface DiveCollateralRow {
  asset: string;
  symbol: string;
  decimals: number | null;
  amountRaw: string;
  amount: string | null;
  valueBaseRaw: string | null;
  valueUsd: string | null;
  liquidationThresholdBps: number | null;
  reserveLiquidationThresholdBps: number | null;
  eModeLiquidationThresholdBps: number | null;
  eModeApplied: boolean;
  oraclePriceSource: { contract: string; address: string; function: string; host: string | null; block: string; readAtPt: string };
  oraclePriceRaw: string | null;
  oraclePriceUsd: string | null;
  oraclePriceStatus: string;
  oraclePriceError: string;
  chainlinkFeed: Record<string, unknown>;
  triggerPriceStatus: string;
  triggerPriceRaw: string | null;
  triggerPriceUsd: string | null;
  triggerPriceFraction: { numerator: string; denominator: string } | null;
  triggerPriceError: string;
  marketPriceStatus: string;
  marketPriceRaw: string | null;
  marketPriceUsd: string | null;
  marketPriceError: string;
  marketPriceSource: DiveMarketSource | null;
  gapToTriggerStatus: string;
  gapToTriggerPct: string | null;
  gapMarketVsFeedStatus: string;
  gapMarketVsFeedPct: string | null;
  gapMarketVsChainlinkStatus: string;
  gapMarketVsChainlinkPct: string | null;
}

export interface DiveBoardAccount {
  address: string;
  watchlistIndex: number;
  status: 'with-debt' | 'zero-debt' | 'FAILED';
  block: string;
  readAtPt: string;
  host: string | null;
  eModeId: number;
  eMode: { ltvBps: number; liquidationThresholdBps: number; liquidationBonusBps: number; priceSource: string; label: string; collateralBitmap?: string } | null;
  healthFactor: string | null;
  healthFactorRaw: string | null;
  healthComputed: string | null;
  healthComputedRaw: string | null;
  healthDeltaRaw: string | null;
  belowHealthOne: boolean;
  atHealthOne: boolean;
  totalCollateralBaseRaw: string;
  totalCollateralUsd: string;
  totalDebtBaseRaw: string;
  totalDebtUsd: string;
  liquidationThresholdBps: number;
  ltvBps: number | null;
  weightedCollateralBps: string | null;
  equalPercentFallPct: string | null;
  collateral: DiveCollateralRow[];
  collateralCount: number;
  nearestGapPct: string | null;
  nearestGapStatus: string;
  nearestGapAsset: string | null;
  nearestGapSymbol: string | null;
  failures: string[];
  reason: string;
  error: string | null;
  debtUsd: string | null;
}

export interface DiveBoard {
  schema: string;
  block: string;
  readAtUtc: string;
  readAtPt: string;
  timeZone: string;
  watchlist: { path: string; accounts?: number };
  counts: Record<string, number>;
  failures: Record<string, unknown>[];
  accounts: DiveBoardAccount[];
}

export interface DiveMark {
  schema: string;
  kind: string;
  address: string;
  atUtc: string;
  atPt: string;
  block: string;
  gapPct: string;
  previousGapPct: string | null;
  deltaPct: string | null;
  stepPct: string;
  healthFactor: string;
  collateralAsset: string | null;
  collateralSymbol: string | null;
}

export interface DiveWatchAccountState {
  gapStatus: string;
  lastGapPct: string | null;
  lastMarkGapPct: string | null;
  falling: boolean;
  block: string;
  healthFactor: string;
  collateralAsset: string | null;
  collateralSymbol: string | null;
}

export interface DiveWatchState {
  schema: string;
  updatedAtUtc: string;
  updatedAtPt: string;
  block: string;
  stepPct: string;
  accounts: Record<string, DiveWatchAccountState>;
}

export interface DiveTriggerResult {
  status: 'OK' | 'ALREADY_AT_OR_BELOW_1.00';
  priceRaw: bigint;
  priceUsd: string;
  fraction: { numerator: string; denominator: string } | null;
  numerator: string;
  denominator: string;
}

export interface DivePoolEntry {
  pool: string;
  liquidity: string;
  sqrtPriceX96: string;
  [key: string]: unknown;
}

export function formatScaled(raw: bigint, decimals: number): string;
export function formatSignedScaled(raw: bigint, decimals: number): string;
export function parseSignedScaled(value: string, decimals: number): bigint;
export function relativeGapPct(value: bigint, reference: bigint): string | null;
export function fallGapPct(market: bigint, trigger: bigint): string | null;
export function healthFactorRawFromWeighted(weighted: bigint, debtBase: bigint): bigint | null;
export function eModeAppliesToReserve(input: { accountEModeId: number; category: Record<string, unknown> | null; reserve: Record<string, unknown> | null }): boolean;
export function effectiveLiquidationThresholdBps(input: { accountEModeId: number; category: Record<string, unknown> | null; reserve: Record<string, unknown> | null }): number | null;
export function computeTriggerPrice8(input: {
  debtBase: bigint;
  otherWeighted: bigint;
  amountRaw: bigint;
  effectiveThresholdBps: number;
  decimals: number;
}): DiveTriggerResult;
export function computeMarketPriceUsd8(input: {
  asset: string;
  quoteAsset: string;
  quotePrice8: bigint;
  decimalsAsset: number;
  decimalsQuote: number;
  sqrtPriceX96: bigint;
}): bigint;
export function selectBestPool(pools: readonly DivePoolEntry[] | undefined): DivePoolEntry | null;
export function parseWatchlist(parsed: unknown): {
  chain: { name: string; id: number };
  pool: string;
  block: string;
  readAt: string | null;
  accounts: { address: string; watchlistIndex: number; healthFactor: unknown; totalDebtUsd: unknown }[];
};
export function buildDiveBoard(snapshot: Record<string, unknown>): DiveBoard;
export function renderDiveTable(board: DiveBoard): string;
export function summarizeBoard(board: DiveBoard): string;
export function parseDiveWatchState(raw: unknown): DiveWatchState;
export function applyDiveWatch(
  previous: DiveWatchState | null | undefined,
  board: Record<string, unknown>,
  options?: { stepPct?: string; atUtc?: string; atPt?: string },
): { state: DiveWatchState; marks: DiveMark[] };
export function formatMarkLine(mark: DiveMark): string;
export function serializeDiveWatchState(state: DiveWatchState): string;
export function serializeDiveMark(mark: DiveMark): string;
