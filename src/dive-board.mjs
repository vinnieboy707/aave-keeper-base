// PURPOSE: Pure rules for the mainnet Aave V3 dive board (`scripts/dive-board.mjs`) and.
/**
 * Pure rules for the mainnet Aave V3 dive board (`scripts/dive-board.mjs`) and
 * its watcher (`scripts/watch-dive.mjs`).
 *
 * No file system, network, wallet, key or console here: every input is a chain
 * read passed in by the script, and every output is exact bigint arithmetic.
 *
 * The two questions this module answers for every account on the mainnet
 * watchlist:
 *   1. What oracle price of each collateral asset puts health at exactly 1.00
 *      while the other collateral prices and the debt stay flat?
 *   2. How far is the live Uniswap V3 market mid from that trigger price, and
 *      from the Aave/Chainlink oracle price the account is priced at?
 *
 * A failed read is FAILED with its reason and is never zero. A zero-debt
 * account is listed with a plain reason, never as a zero health factor. A
 * collateral asset with no market pool keeps its row with an explicit NO_POOL
 * gap status, never silently dropped.
 *
 * Formulas (all bigint, USD at Aave's 8 decimals, thresholds in bps):
 *   valueBase_i = floor(amountRaw_i * oraclePrice8_i / 10^decimals_i)
 *   weighted_i  = valueBase_i * effectiveLiquidationThresholdBps_i
 *   healthRaw18 = floor(sum(weighted_i) * 1e18 / (debtBase * 10000))
 *   otherWeighted_j = sum(weighted_i, i != j)
 *   triggerPrice8_j = floor(
 *     (debtBase * 10000 - otherWeighted_j) * 10^decimals_j
 *     / (effectiveLiquidationThresholdBps_j * amountRaw_j)
 *   )
 *   gapToTriggerPct = (marketPrice8 - triggerPrice8) / marketPrice8 * 100
 *   gapMarketVsFeedPct = (marketPrice8 - oraclePrice8) / oraclePrice8 * 100
 *
 * Uniswap V3 market mid (slot0 sqrtPriceX96, tokens sorted token0 < token1):
 *   token0 = asset: raw quote per asset = sqrtPriceX96^2 / 2^192
 *   token1 = asset: raw quote per asset = 2^192 / sqrtPriceX96^2
 *   marketPrice8 = rawQuotePerAsset * 10^(decAsset - decQuote) * quotePrice8
 *
 * Prices and percentages are truncated with integer division, never rounded
 * up and never floating point. Full raw integers and exact trigger fractions
 * are kept beside every decimal string.
 */
import { formatLosAngelesPst } from './watch-near-core.mjs';

export const DIVE_BOARD_SCHEMA = 'dive-board/v1';
export const DIVE_MARK_SCHEMA = 'dive-mark/v1';
export const DIVE_WATCH_STATE_SCHEMA = 'dive-watch-state/v1';

export const WATCHLIST_PATH = 'data/liquidation-scout/watchlist.json';
export const OUTPUT_JSON_PATH = 'jobs/dive-board/latest.json';
export const OUTPUT_TABLE_PATH = 'jobs/dive-board/latest.md';
export const WATCH_MARKS_PATH = 'state/dive-board/marks.jsonl';
export const WATCH_STATE_PATH = 'state/dive-board/watch-state.json';

export const MAINNET_POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2';
export const MAINNET_DATA_PROVIDER = '0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD';
export const MAINNET_ORACLE = '0x54586bE62E3c3580375aE3723C145253060Ca0C2';
export const MAINNET_MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';
/** Uniswap V3 factory, Ethereum mainnet (docs/research/indicators-2026-12-23.md, read 2026-12-23 18:03 PST). */
export const UNISWAP_V3_FACTORY = '0x1F98431c8aD98523631AE4a59f267346ea31F984';

export const BASE_UNIT_DECIMALS = 8;
export const HEALTH_DECIMALS = 18;
export const BPS_DENOMINATOR = 10_000n;
export const HEALTH_ONE_RAW = 10n ** 18n;
export const Q192 = 1n << 192n;
export const PERCENT_SCALE = 1_000_000n;
export const PERCENT_DECIMALS = 6;
export const QUOTE_TOKEN_SYMBOLS = ['WETH', 'USDC', 'USDT'];
export const UNISWAP_V3_FEE_TIERS = [100, 500, 3000, 10_000];
export const DEFAULT_STEP_PCT = '0.25';
export const DEFAULT_INTERVAL_MS = 60_000;
function pow10(decimals) {
  if (!Number.isInteger(decimals) || decimals < 0) {
    throw new Error(`decimals must be a non-negative integer, got ${String(decimals)}`);
  }
  return 10n ** BigInt(decimals);
}

/** Exact fixed-point string for a non-negative bigint at `decimals` places. */
export function formatScaled(raw, decimals) {
  if (typeof raw !== 'bigint' || raw < 0n) {
    throw new Error(`raw value must be a non-negative bigint, got ${String(raw)}`);
  }
  if (!Number.isInteger(decimals) || decimals < 0) {
    throw new Error(`decimals must be a non-negative integer, got ${String(decimals)}`);
  }
  const text = raw.toString().padStart(decimals + 1, '0');
  return decimals === 0 ? text : `${text.slice(0, -decimals)}.${text.slice(-decimals)}`;
}

/** Exact fixed-point string for a signed bigint at `decimals` places. */
export function formatSignedScaled(raw, decimals) {
  if (typeof raw !== 'bigint') throw new Error(`raw value must be a bigint, got ${typeof raw}`);
  if (raw < 0n) return `-${formatScaled(-raw, decimals)}`;
  return formatScaled(raw, decimals);
}

/** Parse a signed decimal string into a bigint at exactly `decimals` places. */
export function parseSignedScaled(value, decimals) {
  if (typeof value !== 'string') throw new Error(`decimal value must be a string, got ${typeof value}`);
  if (!Number.isInteger(decimals) || decimals < 0) throw new Error(`decimals must be a non-negative integer, got ${String(decimals)}`);
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (match === null) throw new Error(`decimal value is malformed: ${value}`);
  const negative = match[1] === '-';
  const whole = match[2] ?? '0';
  const fraction = match[3] ?? '';
  if (fraction.length > decimals) throw new Error(`decimal value ${value} has more than ${decimals} places`);
  const scaled = BigInt(whole) * pow10(decimals) + (fraction === '' ? 0n : BigInt(fraction.padEnd(decimals, '0')));
  return negative ? -scaled : scaled;
}

/** (value - reference) / reference * 100, signed, truncated at 6 decimals. */
export function relativeGapPct(value, reference) {
  if (typeof value !== 'bigint' || typeof reference !== 'bigint') {
    throw new Error('relativeGapPct needs two bigint values');
  }
  if (reference <= 0n) return null;
  return formatSignedScaled(((value - reference) * 100n * PERCENT_SCALE) / reference, PERCENT_DECIMALS);
}

/** (market - trigger) / market * 100: the percent fall in market price to reach the trigger. */
export function fallGapPct(market, trigger) {
  if (typeof market !== 'bigint' || typeof trigger !== 'bigint') {
    throw new Error('fallGapPct needs two bigint values');
  }
  if (market <= 0n) return null;
  return formatSignedScaled(((market - trigger) * 100n * PERCENT_SCALE) / market, PERCENT_DECIMALS);
}

/**
 * Aave health factor in 1e18 raw units from the weighted collateral sum.
 * weighted = sum(valueBase_i * effectiveLiquidationThresholdBps_i).
 */
export function healthFactorRawFromWeighted(weighted, debtBase) {
  if (typeof weighted !== 'bigint' || typeof debtBase !== 'bigint') {
    throw new Error('healthFactorRawFromWeighted needs two bigint values');
  }
  if (debtBase <= 0n) return null;
  if (weighted <= 0n) return 0n;
  return (weighted * HEALTH_ONE_RAW) / (debtBase * BPS_DENOMINATOR);
}

/**
 * The effective liquidation threshold for one collateral asset of one account.
 * Aave V3.2+ (Pool GenericLogic.calculateUserAccountData) uses the account's
 * eMode category threshold only when the reserve's index is enabled in that
 * category's `getEModeCategoryCollateralBitmap(id)` bitmap; every other
 * collateral asset keeps its reserve threshold. The per-reserve eModeCategory
 * byte is not the test.
 */
export function eModeAppliesToReserve({ accountEModeId, category, reserve }) {
  if (!Number.isInteger(accountEModeId) || accountEModeId === 0) return false;
  if (!category || typeof category.collateralBitmap !== 'string' || !/^\d+$/.test(category.collateralBitmap)) return false;
  if (!reserve || !Number.isInteger(reserve.id) || reserve.id < 0 || reserve.id >= 128) return false;
  return ((BigInt(category.collateralBitmap) >> BigInt(reserve.id)) & 1n) === 1n;
}

export function effectiveLiquidationThresholdBps({ accountEModeId, category, reserve }) {
  if (!reserve || !Number.isInteger(reserve.liquidationThresholdBps)) return null;
  if (
    eModeAppliesToReserve({ accountEModeId, category, reserve }) &&
    category &&
    Number.isInteger(category.liquidationThresholdBps) &&
    category.liquidationThresholdBps > 0
  ) {
    return category.liquidationThresholdBps;
  }
  return reserve.liquidationThresholdBps;
}

/**
 * Oracle price of one collateral asset that puts the account at health 1.00
 * with every other collateral price and the debt flat, in 8-decimal USD.
 *
 * Returns status ALREADY_AT_OR_BELOW_1.00 when the other collateral already
 * covers the debt at the account threshold; the price floor is 0 and no
 * fraction is claimed.
 */
export function computeTriggerPrice8({ debtBase, otherWeighted, amountRaw, effectiveThresholdBps, decimals }) {
  if (typeof debtBase !== 'bigint' || debtBase <= 0n) throw new Error('debtBase must be a positive bigint');
  if (typeof otherWeighted !== 'bigint' || otherWeighted < 0n) throw new Error('otherWeighted must be a non-negative bigint');
  if (typeof amountRaw !== 'bigint' || amountRaw <= 0n) throw new Error('amountRaw must be a positive bigint');
  if (!Number.isInteger(effectiveThresholdBps) || effectiveThresholdBps <= 0) {
    throw new Error(`effectiveThresholdBps must be a positive integer, got ${String(effectiveThresholdBps)}`);
  }
  if (!Number.isInteger(decimals) || decimals < 0) throw new Error(`decimals must be a non-negative integer, got ${String(decimals)}`);
  const needed = debtBase * BPS_DENOMINATOR - otherWeighted;
  const denominator = BigInt(effectiveThresholdBps) * amountRaw;
  if (needed <= 0n) {
    return {
      status: 'ALREADY_AT_OR_BELOW_1.00',
      priceRaw: 0n,
      priceUsd: formatScaled(0n, BASE_UNIT_DECIMALS),
      fraction: null,
      numerator: needed.toString(),
      denominator: denominator.toString(),
    };
  }
  const numerator = needed * pow10(decimals);
  const priceRaw = numerator / denominator;
  return {
    status: 'OK',
    priceRaw,
    priceUsd: formatScaled(priceRaw, BASE_UNIT_DECIMALS),
    fraction: { numerator: numerator.toString(), denominator: denominator.toString() },
    numerator: numerator.toString(),
    denominator: denominator.toString(),
  };
}

/**
 * Live market price in 8-decimal USD from a Uniswap V3 pool mid and the quote
 * token's Aave oracle price. Uniswap V3 sorts token0 < token1 by address.
 */
export function computeMarketPriceUsd8({ asset, quoteAsset, quotePrice8, decimalsAsset, decimalsQuote, sqrtPriceX96 }) {
  if (typeof asset !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(asset)) throw new Error(`invalid asset address: ${String(asset)}`);
  if (typeof quoteAsset !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(quoteAsset)) throw new Error(`invalid quote asset address: ${String(quoteAsset)}`);
  if (typeof quotePrice8 !== 'bigint' || quotePrice8 <= 0n) throw new Error('quotePrice8 must be a positive bigint');
  if (typeof sqrtPriceX96 !== 'bigint' || sqrtPriceX96 <= 0n) throw new Error('sqrtPriceX96 must be a positive bigint');
  if (!Number.isInteger(decimalsAsset) || decimalsAsset < 0) throw new Error(`invalid asset decimals: ${String(decimalsAsset)}`);
  if (!Number.isInteger(decimalsQuote) || decimalsQuote < 0) throw new Error(`invalid quote decimals: ${String(decimalsQuote)}`);
  const assetIsToken0 = asset.toLowerCase() < quoteAsset.toLowerCase();
  let numerator = assetIsToken0 ? sqrtPriceX96 * sqrtPriceX96 * quotePrice8 : Q192 * quotePrice8;
  let denominator = assetIsToken0 ? Q192 : sqrtPriceX96 * sqrtPriceX96;
  if (decimalsAsset >= decimalsQuote) numerator *= pow10(decimalsAsset - decimalsQuote);
  else denominator *= pow10(decimalsQuote - decimalsAsset);
  return numerator / denominator;
}

/** Choose the pool with the greatest in-range liquidity; ties break by address. */
export function selectBestPool(pools) {
  if (!Array.isArray(pools)) return null;
  const usable = pools.filter((pool) => {
    if (!pool || typeof pool !== 'object') return false;
    try {
      return BigInt(pool.liquidity) > 0n && BigInt(pool.sqrtPriceX96) > 0n;
    } catch {
      // strict: an unreadable pool row is not a usable pool; the board reports NO_POOL/FAILED
      return false;
    }
  });
  if (usable.length === 0) return null;
  usable.sort((a, b) => {
    const la = BigInt(a.liquidity);
    const lb = BigInt(b.liquidity);
    if (la !== lb) return la > lb ? -1 : 1;
    return String(a.pool).toLowerCase().localeCompare(String(b.pool).toLowerCase());
  });
  return usable[0];
}

/** Validate and normalise the fixed mainnet watchlist. Every account must be kept. */
export function parseWatchlist(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('watchlist must be a JSON object');
  if (!parsed.chain || parsed.chain.id !== 1 || parsed.chain.name !== 'ethereum') {
    throw new Error('watchlist chain must be Ethereum mainnet (chain id 1)');
  }
  if (typeof parsed.pool !== 'string' || parsed.pool.toLowerCase() !== MAINNET_POOL.toLowerCase()) {
    throw new Error(`watchlist pool must be ${MAINNET_POOL}, got ${String(parsed.pool)}`);
  }
  if (!Array.isArray(parsed.accounts) || parsed.accounts.length === 0) {
    throw new Error('watchlist accounts must be a non-empty array');
  }
  const seen = new Set();
  const accounts = parsed.accounts.map((account, index) => {
    if (!account || typeof account !== 'object') throw new Error(`watchlist account ${index} is not an object`);
    const address = String(account.address ?? '');
    if (!/^0x[0-9a-fA-F]{40}$/.test(address)) throw new Error(`watchlist account ${index} has an invalid address: ${address}`);
    const key = address.toLowerCase();
    if (seen.has(key)) throw new Error(`duplicate watchlist address ${address}`);
    seen.add(key);
    return { address: key, watchlistIndex: index, healthFactor: account.healthFactor ?? null, totalDebtUsd: account.totalDebtUsd ?? null };
  });
  return {
    chain: { name: 'ethereum', id: 1 },
    pool: parsed.pool,
    block: typeof parsed.block === 'string' ? parsed.block : String(parsed.block ?? ''),
    readAt: typeof parsed.readAt === 'string' ? parsed.readAt : null,
    accounts,
  };
}

function errorText(error) {
  if (error instanceof Error) return error.message;
  return String(error === undefined || error === null ? 'unknown error' : error);
}

/**
 * Build the dive board from one snapshot of chain reads.
 *
 * Snapshot shape (every value comes from a chain read at `block`):
 * {
 *   block, blockHash, blockTimeUtc, readAtUtc, readAtPt, hosts, hostSwitches,
 *   watchlist: { path, accounts: total, block, readAt },
 *   reserves: [{asset, symbol, decimals, ltvBps, liquidationThresholdBps, usageAsCollateralEnabled, eModeCategory}],
 *   eModeCategories: { "1": {ltvBps, liquidationThresholdBps, liquidationBonusBps, priceSource, label} },
 *   accounts: [{address, ok, collateralBase, debtBase, availableBorrowsBase, liquidationThresholdBps, ltvBps,
 *               healthFactorRaw, eModeId, host, holdings: [{asset, aTokenRaw, usageAsCollateralEnabled}], error}],
 *   prices: { [assetLower]: {priceRaw, host, error} },
 *   feeds: { [assetLower]: {source, status, priceRaw, decimals, roundId, updatedAt, error, host} },
 *   pools: { [assetLower]: [{pool, quoteAsset, quoteSymbol, feeTier, liquidity, sqrtPriceX96, quotePriceRaw,
 *             quoteDecimals, token0, token1, host, error}] },
 *   failures: [{what, error, address?, asset?}]
 * }
 */
export function buildDiveBoard(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') throw new Error('dive board snapshot must be an object');
  if (!Array.isArray(snapshot.accounts)) throw new Error('dive board snapshot needs an accounts array');
  if (typeof snapshot.block !== 'string' || !/^\d+$/.test(snapshot.block)) throw new Error('dive board snapshot needs a block number string');
  const readAtUtc = typeof snapshot.readAtUtc === 'string' && snapshot.readAtUtc !== '' ? snapshot.readAtUtc : new Date().toISOString();
  const readAtPt = typeof snapshot.readAtPt === 'string' && snapshot.readAtPt !== '' ? snapshot.readAtPt : formatLosAngelesPst(readAtUtc);
  const block = snapshot.block;
  const reserves = new Map((Array.isArray(snapshot.reserves) ? snapshot.reserves : []).map((reserve) => [String(reserve.asset).toLowerCase(), reserve]));
  const eModeCategories = snapshot.eModeCategories && typeof snapshot.eModeCategories === 'object' ? snapshot.eModeCategories : {};
  const prices = snapshot.prices && typeof snapshot.prices === 'object' ? snapshot.prices : {};
  const feeds = snapshot.feeds && typeof snapshot.feeds === 'object' ? snapshot.feeds : {};
  const pools = snapshot.pools && typeof snapshot.pools === 'object' ? snapshot.pools : {};
  const failures = Array.isArray(snapshot.failures) ? snapshot.failures.map((failure) => ({ what: String(failure.what ?? 'read'), error: errorText(failure.error), ...(failure.address ? { address: failure.address } : {}), ...(failure.asset ? { asset: failure.asset } : {}) })) : [];

  const quoteSymbols = (Array.isArray(snapshot.quoteTokens) ? snapshot.quoteTokens : []).map((token) => token.symbol).filter((symbol) => typeof symbol === 'string');
  let withDebt = 0;
  let zeroDebt = 0;
  let failedAccounts = 0;
  let collateralRows = 0;
  let marketPriceOk = 0;
  let marketPriceNoPool = 0;
  let marketPriceFailed = 0;
  let gapOk = 0;
  const debtAccounts = [];
  const zeroDebtAccounts = [];
  const failedAccountRows = [];

  snapshot.accounts.forEach((accountInput, index) => {
    const address = String(accountInput.address ?? '').toLowerCase();
    if (accountInput.ok !== true) {
      failedAccounts += 1;
      const error = accountInput.error ?? 'getUserAccountData read failed';
      failedAccountRows.push({
        address,
        watchlistIndex: Number.isInteger(accountInput.watchlistIndex) ? accountInput.watchlistIndex : index,
        status: 'FAILED',
        block,
        readAtPt,
        host: accountInput.host ?? null,
        error: errorText(error),
        reason: `FAILED getUserAccountData ${address}: ${errorText(error)}`,
        healthFactor: null,
        debtUsd: null,
      });
      return;
    }
    const debtBase = BigInt(accountInput.debtBase);
    const collateralBase = BigInt(accountInput.collateralBase);
    const healthRaw = BigInt(accountInput.healthFactorRaw);
    if (debtBase === 0n) {
      zeroDebt += 1;
      zeroDebtAccounts.push({
        address,
        watchlistIndex: Number.isInteger(accountInput.watchlistIndex) ? accountInput.watchlistIndex : index,
        status: 'zero-debt',
        block,
        readAtPt,
        host: accountInput.host ?? null,
        reason: `no debt at block ${block}: getUserAccountData returned totalDebtBase 0, so the health factor is unbounded and no collateral price can trigger a liquidation`,
        healthFactor: null,
        healthFactorRaw: null,
        belowHealthOne: false,
        totalCollateralBaseRaw: collateralBase.toString(),
        totalCollateralUsd: formatScaled(collateralBase, BASE_UNIT_DECIMALS),
        totalDebtBaseRaw: '0',
        totalDebtUsd: formatScaled(0n, BASE_UNIT_DECIMALS),
        eModeId: Number(accountInput.eModeId ?? 0),
        collateral: [],
        failures: [],
      });
      return;
    }
    withDebt += 1;
    const eModeId = Number(accountInput.eModeId ?? 0);
    const eModeCategory = eModeId !== 0 ? (eModeCategories[String(eModeId)] ?? null) : null;
    const accountFailures = [];
    const holdings = Array.isArray(accountInput.holdings) ? accountInput.holdings : [];
    const parts = [];
    for (const holding of holdings) {
      const asset = String(holding.asset ?? '').toLowerCase();
      const reserve = reserves.get(asset);
      const amountRaw = BigInt(holding.aTokenRaw);
      if (amountRaw <= 0n || holding.usageAsCollateralEnabled !== true) continue;
      const priceEntry = prices[asset];
      const priceRaw = priceEntry && typeof priceEntry.priceRaw === 'string' && /^\d+$/.test(priceEntry.priceRaw) && BigInt(priceEntry.priceRaw) > 0n ? BigInt(priceEntry.priceRaw) : null;
      if (priceRaw === null) {
        accountFailures.push(`Aave oracle price FAILED for ${reserve?.symbol ?? asset} (${asset}): ${priceEntry?.error ?? 'oracle returned no price'}`);
      }
      const decimals = reserve?.decimals;
      if (!reserve || !Number.isInteger(decimals)) {
        accountFailures.push(`reserve configuration missing for ${asset}`);
      }
      const effectiveLT = effectiveLiquidationThresholdBps({ accountEModeId: eModeId, category: eModeCategory, reserve });
      if (reserve && effectiveLT === null) accountFailures.push(`liquidation threshold missing for ${reserve.symbol ?? asset} (${asset})`);
      const valueBase = priceRaw !== null && reserve && Number.isInteger(decimals) ? (amountRaw * priceRaw) / pow10(decimals) : null;
      parts.push({
        asset,
        symbol: reserve?.symbol ?? asset,
        decimals: Number.isInteger(decimals) ? decimals : null,
        amountRaw,
        reserve: reserve ?? null,
        effectiveLT,
        oraclePriceRaw: priceRaw,
        oraclePriceHost: priceEntry?.host ?? null,
        oraclePriceError: priceEntry?.error ?? null,
        valueBase,
      });
    }
    const totalsComplete = parts.every((part) => part.effectiveLT !== null && part.decimals !== null && part.oraclePriceRaw !== null && part.valueBase !== null);
    const weightedTotal = totalsComplete ? parts.reduce((sum, part) => sum + part.valueBase * BigInt(part.effectiveLT), 0n) : null;
    const computedHealthRaw = weightedTotal === null ? null : healthFactorRawFromWeighted(weightedTotal, debtBase);
    const belowHealthOne = healthRaw < HEALTH_ONE_RAW;
    const equalPercentFallPct = weightedTotal === null ? null : fallGapPct(weightedTotal, debtBase * BPS_DENOMINATOR);
    const rows = parts.map((part) => {
      collateralRows += 1;
      const feedEntry = feeds[part.asset];
      const feed = feedEntry && typeof feedEntry === 'object'
        ? {
          source: feedEntry.source ?? null,
          status: typeof feedEntry.status === 'string' ? feedEntry.status : 'NOT_READ',
          priceRaw: feedEntry.status === 'OK' && /^\d+$/.test(String(feedEntry.priceRaw ?? '')) ? String(feedEntry.priceRaw) : null,
          priceUsd: feedEntry.status === 'OK' && /^\d+$/.test(String(feedEntry.priceRaw ?? '')) && Number.isInteger(feedEntry.decimals)
            ? formatScaled(BigInt(feedEntry.priceRaw), feedEntry.decimals)
            : null,
          decimals: Number.isInteger(feedEntry.decimals) ? feedEntry.decimals : null,
          roundId: feedEntry.roundId ?? null,
          updatedAt: feedEntry.updatedAt ?? null,
          error: feedEntry.error ?? null,
          host: feedEntry.host ?? null,
          block,
          readAtPt,
        }
        : { source: null, status: 'NOT_READ', priceRaw: null, priceUsd: null, decimals: null, roundId: null, updatedAt: null, error: 'feed read not supplied', host: null, block, readAtPt };

      const poolEntry = pools[part.asset];
      const pool = selectBestPool(poolEntry);
      let marketStatus = 'NO_POOL';
      let marketError = null;
      let marketRaw = null;
      let marketSource = null;
      if (poolEntry && poolEntry.error) {
        marketStatus = 'FAILED';
        marketError = errorText(poolEntry.error);
      } else if (pool) {
        try {
          const quotePriceRaw = BigInt(pool.quotePriceRaw);
          marketRaw = computeMarketPriceUsd8({
            asset: part.asset,
            quoteAsset: String(pool.quoteAsset),
            quotePrice8: quotePriceRaw,
            decimalsAsset: part.decimals ?? 0,
            decimalsQuote: Number(pool.quoteDecimals),
            sqrtPriceX96: BigInt(pool.sqrtPriceX96),
          });
          marketStatus = 'OK';
          marketSource = {
            kind: 'uniswap-v3-slot0',
            pool: String(pool.pool),
            quoteAsset: String(pool.quoteAsset),
            quoteSymbol: String(pool.quoteSymbol),
            feeTier: Number(pool.feeTier),
            liquidity: String(pool.liquidity),
            sqrtPriceX96: String(pool.sqrtPriceX96),
            token0: pool.token0 === undefined || pool.token0 === null ? null : String(pool.token0),
            token1: pool.token1 === undefined || pool.token1 === null ? null : String(pool.token1),
            quotePriceRaw: quotePriceRaw.toString(),
            block,
            readAtPt,
            host: pool.host ?? null,
            hostSource: 'Uniswap V3 factory getPool + pool slot0/liquidity; quote USD from AaveOracle.getAssetPrice',
          };
        } catch (error) {
          marketStatus = 'FAILED';
          marketError = errorText(error);
        }
      } else {
        marketError = `no Uniswap V3 pool with positive in-range liquidity found against ${quoteSymbols.length > 0 ? quoteSymbols.join('/') : 'quote tokens'} at fee tiers ${UNISWAP_V3_FEE_TIERS.join('/')}`;
      }
      if (marketStatus === 'OK') marketPriceOk += 1;
      else if (marketStatus === 'NO_POOL') marketPriceNoPool += 1;
      else marketPriceFailed += 1;

      let trigger = null;
      let triggerReason = null;
      if (!totalsComplete) {
        triggerReason = 'a collateral value or liquidation threshold read failed, so the trigger price cannot be computed';
      } else if (part.effectiveLT === null || part.decimals === null) {
        triggerReason = 'collateral reserve read failed, so the trigger price cannot be computed';
      } else {
        const otherWeighted = weightedTotal - part.valueBase * BigInt(part.effectiveLT);
        trigger = computeTriggerPrice8({
          debtBase,
          otherWeighted,
          amountRaw: part.amountRaw,
          effectiveThresholdBps: part.effectiveLT,
          decimals: part.decimals,
        });
      }

      let triggerStatus = trigger === null ? 'FAILED' : trigger.status;
      let triggerPriceRaw = trigger === null ? null : trigger.priceRaw;
      let triggerPriceUsd = trigger === null ? null : trigger.priceUsd;
      let noTriggerPrice = false;
      if (trigger !== null && trigger.status === 'ALREADY_AT_OR_BELOW_1.00' && !belowHealthOne) {
        // The other collateral alone already covers the debt at the account
        // threshold: this asset falling to zero cannot liquidate the account,
        // so it has no single-asset trigger price and no gap to one.
        noTriggerPrice = true;
        triggerPriceRaw = 0n;
        triggerPriceUsd = formatScaled(0n, BASE_UNIT_DECIMALS);
        triggerStatus = 'NO_TRIGGER_PRICE';
        triggerReason = 'other collateral already covers the debt at the account threshold; this asset falling to zero cannot trigger a liquidation';
      }
      let gapToTriggerPct = null;
      let gapToTriggerStatus = 'NO_MARKET';
      if (marketStatus !== 'OK') gapToTriggerStatus = marketStatus === 'FAILED' ? 'FAILED' : 'NO_MARKET';
      else if (trigger === null) {
        gapToTriggerStatus = 'FAILED';
        triggerStatus = 'FAILED';
      } else if (belowHealthOne) {
        triggerStatus = 'BELOW_1.00';
        gapToTriggerPct = formatSignedScaled(0n, PERCENT_DECIMALS);
        gapToTriggerStatus = 'BELOW_1.00';
        if (triggerReason === null) triggerReason = 'account health factor is below 1.00 at this block';
      } else if (noTriggerPrice) {
        gapToTriggerPct = null;
        gapToTriggerStatus = 'NO_TRIGGER';
      } else {
        gapToTriggerPct = fallGapPct(marketRaw, trigger.priceRaw);
        gapToTriggerStatus = 'OK';
      }
      if (gapToTriggerStatus === 'OK' || gapToTriggerStatus === 'BELOW_1.00') gapOk += 1;

      const gapMarketVsFeedPct = marketStatus === 'OK' && part.oraclePriceRaw !== null ? relativeGapPct(marketRaw, part.oraclePriceRaw) : null;
      const gapMarketVsFeedStatus = marketStatus !== 'OK' ? 'NO_MARKET' : (part.oraclePriceRaw === null ? 'FAILED' : 'OK');
      let gapMarketVsChainlinkPct = null;
      let gapMarketVsChainlinkStatus = 'NO_CHAINLINK';
      if (marketStatus === 'OK' && feed.status === 'OK' && feed.priceRaw !== null && feed.decimals !== null) {
        const scale = feed.decimals <= BASE_UNIT_DECIMALS ? pow10(BASE_UNIT_DECIMALS - feed.decimals) : 10n;
        const feedPrice8 = feed.decimals <= BASE_UNIT_DECIMALS
          ? BigInt(feed.priceRaw) * scale
          : BigInt(feed.priceRaw) / pow10(feed.decimals - BASE_UNIT_DECIMALS);
        gapMarketVsChainlinkPct = relativeGapPct(marketRaw, feedPrice8);
        gapMarketVsChainlinkStatus = 'OK';
      } else if (marketStatus !== 'OK') {
        gapMarketVsChainlinkStatus = 'NO_MARKET';
      } else if (feed.status === 'NOT_AGGREGATOR' || feed.status === 'NO_SOURCE' || feed.status === 'NOT_READ') {
        gapMarketVsChainlinkStatus = feed.status;
      }

      const row = {
        asset: part.asset,
        symbol: part.symbol,
        decimals: part.decimals,
        amountRaw: part.amountRaw.toString(),
        amount: part.decimals === null ? null : formatScaled(part.amountRaw, part.decimals),
        valueBaseRaw: part.valueBase === null ? null : part.valueBase.toString(),
        valueUsd: part.valueBase === null ? null : formatScaled(part.valueBase, BASE_UNIT_DECIMALS),
        liquidationThresholdBps: part.effectiveLT,
        reserveLiquidationThresholdBps: part.reserve ? part.reserve.liquidationThresholdBps : null,
        eModeLiquidationThresholdBps: eModeId !== 0 && eModeCategory ? eModeCategory.liquidationThresholdBps : null,
        eModeApplied: eModeAppliesToReserve({ accountEModeId: eModeId, category: eModeCategory, reserve: part.reserve }),
        oraclePriceSource: {
          contract: 'AaveOracle',
          address: MAINNET_ORACLE,
          function: 'getAssetPrice',
          host: part.oraclePriceHost,
          block,
          readAtPt,
        },
        oraclePriceRaw: part.oraclePriceRaw === null ? null : part.oraclePriceRaw.toString(),
        oraclePriceUsd: part.oraclePriceRaw === null ? null : formatScaled(part.oraclePriceRaw, BASE_UNIT_DECIMALS),
        oraclePriceStatus: part.oraclePriceRaw === null ? 'FAILED' : 'OK',
        oraclePriceError: part.oraclePriceRaw === null ? (part.oraclePriceError ?? 'oracle returned no price') : null,
        chainlinkFeed: feed,
        triggerPriceStatus: triggerStatus,
        triggerPriceRaw: triggerPriceRaw === null ? null : triggerPriceRaw.toString(),
        triggerPriceUsd,
        triggerPriceFraction: trigger && trigger.fraction ? trigger.fraction : null,
        triggerPriceError: triggerReason,
        marketPriceStatus: marketStatus,
        marketPriceRaw: marketRaw === null ? null : marketRaw.toString(),
        marketPriceUsd: marketRaw === null ? null : formatScaled(marketRaw, BASE_UNIT_DECIMALS),
        marketPriceError: marketStatus === 'OK' ? null : marketError,
        marketPriceSource: marketSource,
        gapToTriggerStatus,
        gapToTriggerPct,
        gapMarketVsFeedStatus,
        gapMarketVsFeedPct,
        gapMarketVsChainlinkStatus,
        gapMarketVsChainlinkPct,
      };
      return row;
    });

    let nearestGapPct = null;
    let nearestGapAsset = null;
    let nearestGapSymbol = null;
    let nearestRaw = null;
    for (const row of rows) {
      if (typeof row.gapToTriggerPct !== 'string') continue;
      const raw = parseSignedScaled(row.gapToTriggerPct, PERCENT_DECIMALS);
      if (nearestRaw === null || raw < nearestRaw) {
        nearestRaw = raw;
        nearestGapPct = row.gapToTriggerPct;
        nearestGapAsset = row.asset;
        nearestGapSymbol = row.symbol;
      }
    }
    const nearestGapStatus = nearestGapPct !== null
      ? 'OK'
      : (rows.some((row) => row.gapToTriggerStatus === 'FAILED')
        ? 'FAILED'
        : (rows.length > 0 && rows.every((row) => row.gapToTriggerStatus === 'NO_TRIGGER') ? 'NO_TRIGGER' : 'NO_MARKET'));
    const healthDeltaRaw = computedHealthRaw === null ? null : (computedHealthRaw - healthRaw).toString();
    debtAccounts.push({
      address,
      watchlistIndex: Number.isInteger(accountInput.watchlistIndex) ? accountInput.watchlistIndex : index,
      status: 'with-debt',
      block,
      readAtPt,
      host: accountInput.host ?? null,
      eModeId,
      eMode: eModeCategory,
      healthFactor: formatScaled(healthRaw, HEALTH_DECIMALS),
      healthFactorRaw: healthRaw.toString(),
      healthComputed: computedHealthRaw === null ? null : formatScaled(computedHealthRaw, HEALTH_DECIMALS),
      healthComputedRaw: computedHealthRaw === null ? null : computedHealthRaw.toString(),
      healthDeltaRaw,
      belowHealthOne,
      atHealthOne: healthRaw === HEALTH_ONE_RAW,
      totalCollateralBaseRaw: collateralBase.toString(),
      totalCollateralUsd: formatScaled(collateralBase, BASE_UNIT_DECIMALS),
      totalDebtBaseRaw: debtBase.toString(),
      totalDebtUsd: formatScaled(debtBase, BASE_UNIT_DECIMALS),
      liquidationThresholdBps: Number(accountInput.liquidationThresholdBps ?? 0),
      ltvBps: accountInput.ltvBps === undefined || accountInput.ltvBps === null ? null : Number(accountInput.ltvBps),
      weightedCollateralBps: weightedTotal === null ? null : weightedTotal.toString(),
      equalPercentFallPct,
      collateral: rows,
      collateralCount: rows.length,
      nearestGapPct,
      nearestGapStatus,
      nearestGapAsset,
      nearestGapSymbol,
      failures: accountFailures,
    });
  });

  const byGap = (a, b) => {
    const ga = a.nearestGapPct === null ? null : parseSignedScaled(a.nearestGapPct, PERCENT_DECIMALS);
    const gb = b.nearestGapPct === null ? null : parseSignedScaled(b.nearestGapPct, PERCENT_DECIMALS);
    if (ga === null && gb !== null) return 1;
    if (ga !== null && gb === null) return -1;
    if (ga !== null && gb !== null && ga !== gb) return ga < gb ? -1 : 1;
    const ha = BigInt(a.healthFactorRaw);
    const hb = BigInt(b.healthFactorRaw);
    if (ha !== hb) return ha < hb ? -1 : 1;
    return a.address.localeCompare(b.address);
  };
  debtAccounts.sort(byGap);
  zeroDebtAccounts.sort((a, b) => a.address.localeCompare(b.address));
  failedAccountRows.sort((a, b) => a.address.localeCompare(b.address));
  const accounts = [...debtAccounts, ...zeroDebtAccounts, ...failedAccountRows];

  return {
    schema: DIVE_BOARD_SCHEMA,
    readOnly: true,
    source: 'scripts/dive-board.mjs',
    chain: { name: 'ethereum', id: 1 },
    pool: MAINNET_POOL,
    dataProvider: MAINNET_DATA_PROVIDER,
    oracle: MAINNET_ORACLE,
    multicall3: MAINNET_MULTICALL3,
    uniswapV3Factory: UNISWAP_V3_FACTORY,
    watchlist: snapshot.watchlist ?? { path: WATCHLIST_PATH, accounts: snapshot.accounts.length },
    block,
    blockHash: snapshot.blockHash ?? null,
    blockTimeUtc: snapshot.blockTimeUtc ?? null,
    readAtUtc,
    readAtPt,
    timeZone: 'America/Los_Angeles',
    hosts: Array.isArray(snapshot.hosts) ? snapshot.hosts : [],
    hostSwitches: Array.isArray(snapshot.hostSwitches) ? snapshot.hostSwitches : [],
    quoteTokens: Array.isArray(snapshot.quoteTokens) ? snapshot.quoteTokens : [],
    formula: {
      valueBase: 'floor(amountRaw * oraclePrice8 / 10^decimals)',
      weighted: 'sum(valueBase * effectiveLiquidationThresholdBps)',
      health: 'floor(weighted * 1e18 / (debtBase * 10000))',
      triggerPrice8: 'floor((debtBase * 10000 - otherWeighted) * 10^decimals / (effectiveLiquidationThresholdBps * amountRaw))',
      gapToTriggerPct: '(marketPrice - triggerPrice) / marketPrice * 100',
      gapMarketVsFeedPct: '(marketPrice - oraclePrice) / oraclePrice * 100',
      marketPrice: 'Uniswap V3 slot0 mid in a quote token (WETH/USDC/USDT) times that quote token Aave oracle price',
    },
    counts: {
      watchlistAccounts: snapshot.accounts.length,
      listedAccounts: accounts.length,
      withDebt,
      zeroDebt,
      failedAccounts,
      collateralRows,
      marketPriceOk,
      marketPriceNoPool,
      marketPriceFailed,
      gapOk,
      failedReads: failures.length,
    },
    failures,
    accounts,
  };
}

/** Human table for one dive board run. Every account is listed; none is dropped. */
export function renderDiveTable(board) {
  const lines = [
    '# Dive board — Ethereum mainnet Aave V3 liquidations',
    '',
    `Block ${board.block}, read ${board.readAtPt} (${board.timeZone}); source ${board.source}. Read-only: no key, no signing, no send.`,
    `Watchlist ${board.watchlist?.path ?? WATCHLIST_PATH} (${board.counts.watchlistAccounts} accounts); ${board.counts.withDebt} with debt, ${board.counts.zeroDebt} zero-debt, ${board.counts.failedAccounts} failed account read(s); ${board.counts.failedReads} failed read(s).`,
    '',
    'Gap to trigger is the percent fall in the live market mid needed to reach the oracle price that puts health at 1.00 (positive = above the trigger, negative = below it). Market vs feed is the live market mid against the Aave oracle price. Every collateral asset and its exact raw values are in `jobs/dive-board/latest.json`.',
    '',
    '| Account | Health | Debt USD | eMode | Nearest collateral | Trigger USD | Market USD | Feed USD | Gap to trigger % | Market vs feed % | Status |',
    '| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |',
  ];
  for (const account of board.accounts) {
    if (account.status !== 'with-debt') continue;
    const row = account.collateral.find((item) => item.asset === account.nearestGapAsset) ?? account.collateral[0] ?? null;
    const status = row === null
      ? (account.collateralCount === 0 ? 'NO_COLLATERAL' : account.nearestGapStatus)
      : (row.gapToTriggerStatus === 'OK' || row.gapToTriggerStatus === 'BELOW_1.00' || row.gapToTriggerStatus === 'AT_OR_BELOW_1.00'
        ? (row.marketPriceStatus === 'OK' ? 'OK' : row.marketPriceStatus)
        : row.gapToTriggerStatus);
    lines.push(`| \`${account.address}\` | ${account.healthFactor} | ${account.totalDebtUsd} | ${account.eModeId} | ${row === null ? 'none' : `${row.symbol} ${row.amount ?? ''}`.trim()} | ${row?.triggerPriceUsd ?? 'n/a'} | ${row?.marketPriceUsd ?? row?.marketPriceStatus ?? 'n/a'} | ${row?.oraclePriceUsd ?? row?.oraclePriceStatus ?? 'n/a'} | ${row?.gapToTriggerPct ?? 'n/a'} | ${row?.gapMarketVsFeedPct ?? row?.gapMarketVsFeedStatus ?? 'n/a'} | ${status} |`);
  }
  const zero = board.accounts.filter((account) => account.status === 'zero-debt');
  lines.push('', `## Zero-debt accounts (${zero.length})`, '', '| Account | Reason |', '| --- | --- |');
  for (const account of zero) lines.push(`| \`${account.address}\` | ${account.reason} |`);
  const failed = board.accounts.filter((account) => account.status === 'FAILED');
  if (failed.length > 0) {
    lines.push('', `## Failed account reads (${failed.length})`, '', '| Account | Reason |', '| --- | --- |');
    for (const account of failed) lines.push(`| \`${account.address}\` | ${account.reason} |`);
  }
  return `${lines.join('\n')}\n`;
}

/** One-line summary for stdout. */
export function summarizeBoard(board) {
  const zero = board.accounts.filter((account) => account.status === 'zero-debt');
  const failed = board.accounts.filter((account) => account.status === 'FAILED');
  return `dive-board: block ${board.block}, read ${board.readAtPt}; ${board.counts.watchlistAccounts} watchlist accounts: ${board.counts.withDebt} with debt, ${zero.length} zero-debt, ${failed.length} failed account read(s); ${board.counts.collateralRows} collateral rows; market OK ${board.counts.marketPriceOk}, no pool ${board.counts.marketPriceNoPool}, failed ${board.counts.marketPriceFailed}; failed reads ${board.counts.failedReads}`;
}

/** Parse persisted watcher state, refusing a missing or malformed file. */
export function parseDiveWatchState(raw) {
  let value = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`FAILED dive watch state is not valid JSON: ${message}`);
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('FAILED dive watch state must be an object');
  if (value.schema !== DIVE_WATCH_STATE_SCHEMA) throw new Error(`FAILED dive watch state schema must be ${DIVE_WATCH_STATE_SCHEMA}, got ${String(value.schema)}`);
  if (!value.accounts || typeof value.accounts !== 'object' || Array.isArray(value.accounts)) throw new Error('FAILED dive watch state needs an accounts object');
  for (const [address, entry] of Object.entries(value.accounts)) {
    if (!entry || typeof entry !== 'object') throw new Error(`FAILED dive watch state account ${address} is not an object`);
    if (entry.lastGapPct !== null && typeof entry.lastGapPct !== 'string') throw new Error(`FAILED dive watch state ${address} lastGapPct must be a string or null`);
    if (entry.lastMarkGapPct !== null && typeof entry.lastMarkGapPct !== 'string') throw new Error(`FAILED dive watch state ${address} lastMarkGapPct must be a string or null`);
    if (entry.lastGapPct !== null) parseSignedScaled(entry.lastGapPct, PERCENT_DECIMALS);
    if (entry.lastMarkGapPct !== null) parseSignedScaled(entry.lastMarkGapPct, PERCENT_DECIMALS);
  }
  return value;
}

/**
 * Compare one board run with the previous watcher state and return the new
 * state plus the marks that fired: first_fall, gap_step and gap_closed.
 * No network, no webhook, no phone push.
 */
export function applyDiveWatch(previous, board, options = {}) {
  const stepPct = typeof options.stepPct === 'string' ? options.stepPct : DEFAULT_STEP_PCT;
  const stepRaw = parseSignedScaled(stepPct, PERCENT_DECIMALS);
  if (stepRaw <= 0n) throw new Error(`stepPct must be positive, got ${stepPct}`);
  const atUtc = typeof options.atUtc === 'string' && options.atUtc !== '' ? options.atUtc : board.readAtUtc;
  const atPt = typeof options.atPt === 'string' && options.atPt !== '' ? options.atPt : formatLosAngelesPst(atUtc);
  const previousAccounts = previous && typeof previous === 'object' && previous.accounts && typeof previous.accounts === 'object'
    ? previous.accounts
    : {};
  const accounts = {};
  const marks = [];
  const makeMark = (kind, account, gapRaw, prevGapRaw, deltaRaw) => ({
    schema: DIVE_MARK_SCHEMA,
    kind,
    address: account.address,
    atUtc,
    atPt,
    block: board.block,
    gapPct: formatSignedScaled(gapRaw, PERCENT_DECIMALS),
    previousGapPct: prevGapRaw === null || prevGapRaw === undefined ? null : formatSignedScaled(prevGapRaw, PERCENT_DECIMALS),
    deltaPct: deltaRaw === null || deltaRaw === undefined ? null : formatSignedScaled(deltaRaw, PERCENT_DECIMALS),
    stepPct: formatSignedScaled(stepRaw, PERCENT_DECIMALS),
    healthFactor: account.healthFactor,
    collateralAsset: account.nearestGapAsset,
    collateralSymbol: account.nearestGapSymbol,
  });
  for (const account of board.accounts) {
    if (!account || account.status !== 'with-debt') continue;
    const address = String(account.address).toLowerCase();
    if (typeof account.nearestGapPct !== 'string') {
      accounts[address] = {
        gapStatus: account.nearestGapStatus ?? 'NO_MARKET',
        lastGapPct: null,
        lastMarkGapPct: null,
        falling: false,
        block: board.block,
        healthFactor: account.healthFactor,
        collateralAsset: account.nearestGapAsset ?? null,
        collateralSymbol: account.nearestGapSymbol ?? null,
      };
      continue;
    }
    const gapRaw = parseSignedScaled(account.nearestGapPct, PERCENT_DECIMALS);
    const prev = previousAccounts[address];
    const prevGapRaw = prev && typeof prev.lastGapPct === 'string' ? parseSignedScaled(prev.lastGapPct, PERCENT_DECIMALS) : null;
    const prevMarkRaw = prev && typeof prev.lastMarkGapPct === 'string' ? parseSignedScaled(prev.lastMarkGapPct, PERCENT_DECIMALS) : null;
    let falling = false;
    let lastMarkRaw = gapRaw;
    if (prevGapRaw === null || prevMarkRaw === null) {
      if (gapRaw <= 0n) marks.push(makeMark('gap_closed', account, gapRaw, null, null));
    } else {
      const narrower = gapRaw < prevGapRaw;
      const wasFalling = prev.falling === true;
      falling = narrower;
      if (narrower && !wasFalling) marks.push(makeMark('first_fall', account, gapRaw, prevGapRaw, gapRaw - prevGapRaw));
      if (prevGapRaw > 0n && gapRaw <= 0n) {
        marks.push(makeMark('gap_closed', account, gapRaw, prevGapRaw, gapRaw - prevGapRaw));
        lastMarkRaw = gapRaw;
        falling = false;
      } else if (gapRaw > 0n && prevMarkRaw - gapRaw >= stepRaw) {
        marks.push(makeMark('gap_step', account, gapRaw, prevMarkRaw, gapRaw - prevMarkRaw));
        lastMarkRaw = gapRaw;
      } else if (gapRaw > prevMarkRaw) {
        lastMarkRaw = gapRaw;
      } else {
        lastMarkRaw = prevMarkRaw;
      }
    }
    accounts[address] = {
      gapStatus: 'OK',
      lastGapPct: formatSignedScaled(gapRaw, PERCENT_DECIMALS),
      lastMarkGapPct: formatSignedScaled(lastMarkRaw, PERCENT_DECIMALS),
      falling,
      block: board.block,
      healthFactor: account.healthFactor,
      collateralAsset: account.nearestGapAsset ?? null,
      collateralSymbol: account.nearestGapSymbol ?? null,
    };
  }
  return {
    state: {
      schema: DIVE_WATCH_STATE_SCHEMA,
      updatedAtUtc: atUtc,
      updatedAtPt: atPt,
      block: board.block,
      stepPct: formatSignedScaled(stepRaw, PERCENT_DECIMALS),
      accounts,
    },
    marks,
  };
}

/** One compact stdout line for one mark. */
export function formatMarkLine(mark) {
  if (!mark || mark.schema !== DIVE_MARK_SCHEMA) throw new Error('formatMarkLine needs a dive mark');
  const previous = mark.previousGapPct === null ? 'baseline' : `${mark.previousGapPct}%`;
  return `MARK ${mark.kind} ${mark.address} gap ${mark.gapPct}% (previous ${previous})${mark.deltaPct === null ? '' : ` delta ${mark.deltaPct}%`} ${mark.collateralSymbol ?? 'unknown'} hf ${mark.healthFactor} block ${mark.block} ${mark.atPt}`;
}

export function serializeDiveWatchState(state) {
  return `${JSON.stringify(state, null, 2)}\n`;
}

export function serializeDiveMark(mark) {
  return `${JSON.stringify(mark)}\n`;
}
