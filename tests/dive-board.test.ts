// PURPOSE: Test file that checks dive board.test for aave-keeper-base.
/**
 * Dive board guards: exact bigint trigger math, eMode collateral bitmap
 * thresholds, token decimals, market price ordering, zero-debt listing,
 * failed reads never becoming zero, no-pool rows kept, and watcher marks.
 * Every test fails when the corresponding rule breaks.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_STEP_PCT,
  DIVE_WATCH_STATE_SCHEMA,
  Q192,
  applyDiveWatch,
  buildDiveBoard,
  computeMarketPriceUsd8,
  computeTriggerPrice8,
  effectiveLiquidationThresholdBps,
  eModeAppliesToReserve,
  fallGapPct,
  formatMarkLine,
  formatScaled,
  formatSignedScaled,
  healthFactorRawFromWeighted,
  parseDiveWatchState,
  parseSignedScaled,
  parseWatchlist,
  relativeGapPct,
  renderDiveTable,
  selectBestPool,
  type DiveBoard,
  type DivePoolEntry,
} from '../src/dive-board.mjs';

const addr = (n: number): string => `0x${n.toString(16).padStart(40, '0')}`;
const ASSET_A = addr(0x101);
const ASSET_B = addr(0x102);
const QUOTE_WETH = addr(0x201);
const USER = addr(0xa1);
const USER_ZERO = addr(0xa2);
const USER_FAIL = addr(0xa3);
const SQRT_ONE = 1n << 96n;

const RESERVE_A = { asset: ASSET_A, id: 1, symbol: 'AAA', decimals: 18, liquidationThresholdBps: 8000, ltvBps: 7500, eModeCategory: 0 };
const RESERVE_B = { asset: ASSET_B, id: 2, symbol: 'BBB', decimals: 6, liquidationThresholdBps: 8000, ltvBps: 7500, eModeCategory: 0 };
const RESERVE_WETH = { asset: QUOTE_WETH, id: 0, symbol: 'WETH', decimals: 18, liquidationThresholdBps: 0, ltvBps: 0, eModeCategory: 0 };

function debtAccount(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    address: USER,
    ok: true,
    collateralBase: '160000000000',
    debtBase: '100000000000',
    availableBorrowsBase: '0',
    liquidationThresholdBps: 8000,
    ltvBps: 7500,
    healthFactorRaw: '1280000000000000000',
    eModeId: 0,
    host: 'host-a',
    holdings: [{ asset: ASSET_A, aTokenRaw: '1000000000000000000', usageAsCollateralEnabled: true }],
    ...overrides,
  };
}

function pool(overrides: Record<string, unknown> = {}): DivePoolEntry {
  const base: DivePoolEntry = {
    pool: addr(0x501),
    quoteAsset: QUOTE_WETH,
    quoteSymbol: 'WETH',
    feeTier: 3000,
    liquidity: '1000000000',
    sqrtPriceX96: SQRT_ONE.toString(),
    quotePriceRaw: '200000000000',
    quoteDecimals: 18,
    token0: ASSET_A < QUOTE_WETH ? ASSET_A : QUOTE_WETH,
    token1: ASSET_A < QUOTE_WETH ? QUOTE_WETH : ASSET_A,
    host: 'host-a',
    error: null,
  };
  return { ...base, ...overrides };
}

function snapshot(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const accounts: unknown[] = Array.isArray(overrides.accounts) ? overrides.accounts : [debtAccount()];
  const base: Record<string, unknown> = {
    block: '100',
    blockHash: '0xabc',
    blockTimeUtc: '2026-12-26T03:00:00.000Z',
    readAtUtc: '2026-12-26T03:00:05.000Z',
    readAtPt: '2026-12-25 19:00:05 PST',
    hosts: ['host-a', 'host-b'],
    hostSwitches: [],
    watchlist: { path: 'data/liquidation-scout/watchlist.json', accounts: accounts.length },
    quoteTokens: [{ asset: QUOTE_WETH, symbol: 'WETH', decimals: 18 }],
    reserves: [RESERVE_A, RESERVE_B, RESERVE_WETH],
    eModeCategories: {},
    accounts,
    prices: {
      [ASSET_A]: { priceRaw: '160000000000', host: 'host-a', error: null },
      [ASSET_B]: { priceRaw: '100000000000', host: 'host-a', error: null },
      [QUOTE_WETH]: { priceRaw: '200000000000', host: 'host-a', error: null },
    },
    feeds: {},
    pools: { [ASSET_A]: [pool()] },
    failures: [],
  };
  return {
    ...base,
    ...overrides,
    reserves: overrides.reserves ?? base.reserves,
    prices: overrides.prices ?? base.prices,
    pools: overrides.pools ?? base.pools,
    accounts,
  };
}

function debtBoardRow(board: DiveBoard, address = USER) {
  const account = board.accounts.find((item) => item.address === address);
  assert.ok(account, `account ${address} must be listed`);
  assert.equal(account.status, 'with-debt');
  assert.equal(account.collateral!.length, 1, 'expected one collateral row in this fixture');
  return account.collateral![0]!;
}

test('formatScaled and parseSignedScaled keep full token decimals and reject bad input', () => {
  assert.equal(formatScaled(1234567890123456789n, 18), '1.234567890123456789');
  assert.equal(formatScaled(1n, 18), '0.000000000000000001');
  assert.equal(formatScaled(123456n, 6), '0.123456');
  assert.equal(formatScaled(5n, 0), '5');
  assert.equal(formatSignedScaled(-1500000n, 6), '-1.500000');
  assert.equal(formatSignedScaled(0n, 6), '0.000000');
  assert.equal(parseSignedScaled('-1.500000', 6), -1500000n);
  assert.equal(parseSignedScaled('1250.00000000', 8), 125000000000n);
  assert.throws(() => parseSignedScaled('1.2345678', 6), /more than 6 places/);
  assert.throws(() => parseSignedScaled('abc', 6), /malformed/);
  assert.throws(() => formatScaled(-1n, 8), /non-negative/);
});

test('relative and fall gap percentages are signed, exact and null on a zero base', () => {
  assert.equal(relativeGapPct(1200n, 1000n), '20.000000');
  assert.equal(relativeGapPct(800n, 1000n), '-20.000000');
  assert.equal(fallGapPct(800n, 1000n), '-25.000000');
  assert.equal(fallGapPct(1000n, 800n), '20.000000');
  assert.equal(relativeGapPct(1n, 0n), null);
  assert.equal(fallGapPct(0n, 1n), null);
});

test('single-asset trigger price is exact at health 1.00 and uses the threshold in bps', () => {
  const trigger = computeTriggerPrice8({
    debtBase: 100000000000n, // $1,000
    otherWeighted: 0n,
    amountRaw: 10n ** 18n, // 1 token, 18 decimals
    effectiveThresholdBps: 8000,
    decimals: 18,
  });
  assert.equal(trigger.status, 'OK');
  assert.equal(trigger.priceRaw, 125000000000n);
  assert.equal(trigger.priceUsd, '1250.00000000');
  assert.equal(trigger.priceRaw, 1250n * 100_000_000n);
  // Threshold bps misapplied as a raw 0.8 fraction would give 1,250,000 or 1.25.
  assert.notEqual(trigger.priceRaw, 1250n * 100_000_000n * 10000n);
  assert.notEqual(trigger.priceUsd, '1250000.00000000');
  // 10,000 / 8,000 = 1.25: a factor of 2 off breaks this exact equality.
  assert.equal(trigger.priceRaw * 8000n, 100000000000n * 10000n);
  assert.deepEqual(trigger.fraction, {
    numerator: (100000000000n * 10000n * 10n ** 18n).toString(),
    denominator: (8000n * 10n ** 18n).toString(),
  });
  // At the trigger price the account health is exactly 1.00.
  const valueBase = (10n ** 18n * trigger.priceRaw) / 10n ** 18n;
  assert.equal(healthFactorRawFromWeighted(valueBase * 8000n, 100000000000n), 10n ** 18n);
});

test('trigger price handles 6-decimal and 18-decimal tokens at the same USD price', () => {
  const six = computeTriggerPrice8({
    debtBase: 100000000000n,
    otherWeighted: 0n,
    amountRaw: 1_000_000n, // 1 USDC-like unit at 6 decimals, priced $1,000 in this fixture
    effectiveThresholdBps: 8000,
    decimals: 6,
  });
  const eighteen = computeTriggerPrice8({
    debtBase: 100000000000n,
    otherWeighted: 0n,
    amountRaw: 10n ** 18n,
    effectiveThresholdBps: 8000,
    decimals: 18,
  });
  assert.equal(six.priceRaw, 125000000000n);
  assert.equal(eighteen.priceRaw, 125000000000n);
  assert.equal(six.priceUsd, eighteen.priceUsd);
  // A decimals mix-up by 12 orders of magnitude is caught by the exact raw value.
  assert.notEqual(six.priceRaw, eighteen.priceRaw * 10n ** 12n);
  // Raw amounts are kept at the token decimals, not rounded to 8.
  assert.equal(formatScaled(1_000_000n, 6), '1.000000');
  assert.equal(formatScaled(10n ** 18n, 18), '1.000000000000000000');
});

test('multi-collateral trigger subtracts the other collateral weighted value', () => {
  const account = debtAccount({
    collateralBase: '260000000000',
    holdings: [
      { asset: ASSET_A, aTokenRaw: (10n ** 18n).toString(), usageAsCollateralEnabled: true },
      { asset: ASSET_B, aTokenRaw: '1000000', usageAsCollateralEnabled: true },
    ],
  });
  const board = buildDiveBoard(snapshot({ accounts: [account] }));
  assert.equal(board.accounts[0]!.collateral.length, 2);
  const rowA = board.accounts[0]!.collateral.find((row) => row.asset === ASSET_A)!;
  const rowB = board.accounts[0]!.collateral.find((row) => row.asset === ASSET_B)!;
  // A: $1,600 at LT 8000; B: $1,000 at LT 8000; debt $1,000.
  // Trigger A: (1e15 - 8e14) * 1e18 / (8000 * 1e18) = 2.5e10 = $250 (not the $1,250 single-asset value).
  assert.equal(rowA!.triggerPriceUsd, '250.00000000');
  assert.equal(rowA!.triggerPriceRaw, '25000000000');
  assert.notEqual(rowA!.triggerPriceUsd, '1250.00000000');
  // Trigger B would need negative price 0: other collateral A already covers the debt.
  assert.equal(rowB!.triggerPriceStatus, 'NO_TRIGGER_PRICE');
  assert.equal(rowB!.triggerPriceUsd, '0.00000000');
  assert.equal(rowB!.gapToTriggerPct, null);
  assert.equal(rowB!.gapToTriggerStatus, 'NO_MARKET'); // this fixture has no pool for B either
  // Nearest gap comes from A, not from the no-trigger row B.
  assert.equal(board.accounts[0]!.nearestGapAsset, ASSET_A);
  assert.equal(board.accounts[0]!.nearestGapPct, '87.500000');
});

test('eMode category threshold applies only when the reserve bit is set in the collateral bitmap', () => {
  const category = { ltvBps: 9000, liquidationThresholdBps: 9500, collateralBitmap: '2' }; // bit 1 only
  assert.equal(eModeAppliesToReserve({ accountEModeId: 7, category, reserve: RESERVE_A }), true);
  assert.equal(eModeAppliesToReserve({ accountEModeId: 7, category, reserve: RESERVE_B }), false);
  assert.equal(effectiveLiquidationThresholdBps({ accountEModeId: 7, category, reserve: RESERVE_A }), 9500);
  assert.equal(effectiveLiquidationThresholdBps({ accountEModeId: 7, category, reserve: RESERVE_B }), 8000);
  // A zero account eMode never applies the category; a missing bitmap never applies it.
  assert.equal(effectiveLiquidationThresholdBps({ accountEModeId: 0, category, reserve: RESERVE_A }), 8000);
  assert.equal(effectiveLiquidationThresholdBps({ accountEModeId: 7, category: { ltvBps: 9000, liquidationThresholdBps: 9500 }, reserve: RESERVE_A }), 8000);
  // The per-reserve eModeCategory byte must not be used as the test.
  const wrongByte = { ...RESERVE_B, eModeCategory: 7 };
  assert.equal(effectiveLiquidationThresholdBps({ accountEModeId: 7, category, reserve: wrongByte }), 8000);
});

test('buildDiveBoard applies the eMode bitmap threshold and reproduces the account health', () => {
  const category = { ltvBps: 9000, liquidationThresholdBps: 9500, collateralBitmap: '2' };
  const account = debtAccount({
    address: USER,
    eModeId: 7,
    collateralBase: '160000000000',
    debtBase: '100000000000',
    // health from weight 1600e8 * 9500 = 1.52e15 over debt 1e11*10000 = 1e15 => 1.52
    healthFactorRaw: '1520000000000000000',
    holdings: [{ asset: ASSET_A, aTokenRaw: (10n ** 18n).toString(), usageAsCollateralEnabled: true }],
  });
  const board = buildDiveBoard(snapshot({ accounts: [account], eModeCategories: { '7': category } }));
  const row = debtBoardRow(board);
  assert.equal(row.liquidationThresholdBps, 9500);
  assert.equal(row.eModeApplied, true);
  assert.equal(row.triggerPriceUsd, '1052.63157894'); // floor(1e15/9500) in USD8 = 1052.63157894...
  assert.equal(board.accounts[0]!.healthComputed, '1.520000000000000000');
  assert.equal(board.accounts[0]!.healthDeltaRaw, '0');
});

test('market price handles token0/token1 ordering and a 6/18 decimal mismatch', () => {
  const quotePrice8 = 200000000000n; // $2,000
  // Both 18 decimals, raw price 1 WETH per asset at sqrt = 2^96.
  const token0 = computeMarketPriceUsd8({
    asset: QUOTE_WETH > ASSET_A ? ASSET_A : QUOTE_WETH,
    quoteAsset: QUOTE_WETH,
    quotePrice8,
    decimalsAsset: 18,
    decimalsQuote: 18,
    sqrtPriceX96: SQRT_ONE,
  });
  assert.equal(token0, 200000000000n);
  // A > quote so asset is token1: raw = 2^192 / sqrt^2 = 1 as well.
  const assetAbove = addr(0x900);
  const token1 = computeMarketPriceUsd8({
    asset: assetAbove,
    quoteAsset: QUOTE_WETH,
    quotePrice8,
    decimalsAsset: 18,
    decimalsQuote: 18,
    sqrtPriceX96: SQRT_ONE,
  });
  assert.equal(token1, 200000000000n);
  // 6-decimal asset vs 18-decimal quote: sqrt = 2^96 * 1e6 means raw quote/asset = 1e12,
  // and 1e12 * 10^(6-18) = 1 quote unit = $2,000.
  const sixDec = computeMarketPriceUsd8({
    asset: ASSET_A,
    quoteAsset: QUOTE_WETH,
    quotePrice8,
    decimalsAsset: 6,
    decimalsQuote: 18,
    sqrtPriceX96: SQRT_ONE * 1_000_000n,
  });
  assert.equal(sixDec, 200000000000n);
  // Wrong decimals handling would be 10^12 times larger or smaller.
  assert.notEqual(sixDec, 200000000000n * 10n ** 12n);
  // Sanity: Q192 is 2^192.
  assert.equal(Q192, 1n << 192n);
  // Reject a zero sqrt or zero quote price instead of returning zero.
  assert.throws(() => computeMarketPriceUsd8({ asset: ASSET_A, quoteAsset: QUOTE_WETH, quotePrice8, decimalsAsset: 18, decimalsQuote: 18, sqrtPriceX96: 0n }), /sqrtPriceX96/);
  assert.throws(() => computeMarketPriceUsd8({ asset: ASSET_A, quoteAsset: QUOTE_WETH, quotePrice8: 0n, decimalsAsset: 18, decimalsQuote: 18, sqrtPriceX96: SQRT_ONE }), /quotePrice8/);
});

test('market and feed gaps are exact and negative when market is under the trigger', () => {
  const board = buildDiveBoard(snapshot());
  const row = debtBoardRow(board);
  // Oracle $1,600; trigger $1,250; market from 1 WETH per asset * $2,000 = $2,000.
  assert.equal(row.oraclePriceUsd, '1600.00000000');
  assert.equal(row.triggerPriceUsd, '1250.00000000');
  assert.equal(row.marketPriceUsd, '2000.00000000');
  assert.equal(row.gapToTriggerPct, '37.500000'); // (2000 - 1250) / 2000 * 100
  assert.equal(row.gapMarketVsFeedPct, '25.000000'); // (2000 - 1600) / 1600 * 100
  assert.equal(row.marketPriceSource!.kind, 'uniswap-v3-slot0');
  assert.equal(row.marketPriceSource!.block, '100');
  assert.equal(row.marketPriceSource!.readAtPt, '2026-12-25 19:00:05 PST');
  assert.equal(row.marketPriceSource!.feeTier, 3000);
  assert.equal(row.oraclePriceSource.contract, 'AaveOracle');
  assert.equal(board.timeZone, 'America/Los_Angeles');
  assert.equal(board.readAtPt, '2026-12-25 19:00:05 PST');
});

test('selectBestPool picks the highest positive in-range liquidity and ignores zero liquidity', () => {
  const low = pool({ pool: addr(0x501), liquidity: '10' });
  const high = pool({ pool: addr(0x502), liquidity: '9999' });
  const zero = pool({ pool: addr(0x503), liquidity: '0' });
  const best = selectBestPool([low, zero, high]);
  assert.equal(best!.pool, addr(0x502));
  assert.equal(selectBestPool([zero]), null);
  assert.equal(selectBestPool([]), null);
  assert.equal(selectBestPool(undefined), null);
});

test('a zero-debt account is listed with a plain reason, never as zero health and never dropped', () => {
  const zero = {
    address: USER_ZERO,
    ok: true,
    collateralBase: '50000000000',
    debtBase: '0',
    availableBorrowsBase: '0',
    liquidationThresholdBps: 0,
    ltvBps: 0,
    healthFactorRaw: '115792089237316195423570985008687907853269984665640564039457584007913129639935',
    eModeId: 0,
    host: 'host-a',
    holdings: [],
  };
  const board = buildDiveBoard(snapshot({ accounts: [debtAccount(), zero] }));
  assert.equal(board.counts.watchlistAccounts, 2);
  assert.equal(board.counts.listedAccounts, 2);
  assert.equal(board.counts.withDebt, 1);
  assert.equal(board.counts.zeroDebt, 1);
  const listed = board.accounts.find((item) => item.address === USER_ZERO);
  assert.ok(listed, 'zero-debt account must be listed');
  assert.equal(listed.status, 'zero-debt');
  assert.equal(listed.healthFactor, null);
  assert.equal(listed.healthFactorRaw, null);
  assert.notEqual(listed.healthFactor, '0');
  assert.match(listed.reason, /no debt at block 100/);
  assert.match(listed.reason, /totalDebtBase 0/);
  assert.deepEqual(listed.collateral, []);
  assert.equal(board.accounts.some((item) => item.address === USER), true);
});

test('a failed account read is FAILED with its reason, never zero health and never dropped', () => {
  const failed = { address: USER_FAIL, ok: false, host: 'host-b', error: 'HTTP 429 on both hosts' };
  const board = buildDiveBoard(snapshot({ accounts: [debtAccount(), failed] }));
  assert.equal(board.counts.listedAccounts, 2);
  assert.equal(board.counts.failedAccounts, 1);
  const listed = board.accounts.find((item) => item.address === USER_FAIL);
  assert.ok(listed, 'failed account must be listed');
  assert.equal(listed.status, 'FAILED');
  assert.equal(listed.healthFactor, null);
  assert.equal(listed.debtUsd, null);
  assert.match(listed.reason, /FAILED getUserAccountData/);
  assert.match(listed.reason, /HTTP 429 on both hosts/);
  assert.notEqual(listed.healthFactor, '0');
});

test('a failed oracle price read is FAILED and null, never zero, and poisons the trigger', () => {
  const board = buildDiveBoard(
    snapshot({
      prices: {
        [ASSET_A]: { priceRaw: null, host: 'host-b', error: 'RPC timeout after retry on host-b' },
        [QUOTE_WETH]: { priceRaw: '200000000000', host: 'host-a', error: null },
      },
    }),
  );
  const row = debtBoardRow(board);
  assert.equal(row.oraclePriceStatus, 'FAILED');
  assert.equal(row.oraclePriceRaw, null);
  assert.equal(row.oraclePriceUsd, null);
  assert.match(row.oraclePriceError!, /RPC timeout after retry/);
  assert.equal(row.triggerPriceStatus, 'FAILED');
  assert.equal(row.triggerPriceRaw, null);
  assert.equal(row.triggerPriceUsd, null);
  assert.notEqual(row.triggerPriceRaw, '0');
  assert.equal(row.gapToTriggerStatus, 'FAILED');
  assert.equal(row.gapToTriggerPct, null);
  assert.notEqual(row.gapToTriggerPct, '0.000000');
  assert.equal(row.gapMarketVsFeedStatus, 'FAILED');
  assert.equal(row.gapMarketVsFeedPct, null);
  assert.equal(board.accounts[0]!.nearestGapPct, null);
  assert.equal(board.accounts[0]!.nearestGapStatus, 'FAILED');
});

test('a failed market pool read is FAILED, not zero and not silently NO_POOL', () => {
  const board = buildDiveBoard(
    snapshot({
      pools: { [ASSET_A]: { error: 'Uniswap V3 slot0 failed on both hosts' } },
    }),
  );
  const row = debtBoardRow(board);
  assert.equal(row.marketPriceStatus, 'FAILED');
  assert.equal(row.marketPriceRaw, null);
  assert.equal(row.marketPriceUsd, null);
  assert.match(row.marketPriceError!, /slot0 failed/);
  assert.equal(row.gapToTriggerStatus, 'FAILED');
  assert.equal(row.gapToTriggerPct, null);
  assert.equal(board.counts.marketPriceFailed, 1);
  assert.equal(board.counts.marketPriceOk, 0);
});

test('a collateral with no market pool keeps its row with an explicit NO_POOL gap status', () => {
  const board = buildDiveBoard(snapshot({ pools: { [ASSET_A]: [] } }));
  const row = debtBoardRow(board);
  assert.equal(row.marketPriceStatus, 'NO_POOL');
  assert.equal(row.marketPriceRaw, null);
  assert.match(row.marketPriceError!, /no Uniswap V3 pool/);
  assert.equal(row.triggerPriceStatus, 'OK');
  assert.equal(row.triggerPriceUsd, '1250.00000000');
  assert.equal(row.gapToTriggerStatus, 'NO_MARKET');
  assert.equal(row.gapToTriggerPct, null);
  assert.notEqual(row.gapToTriggerPct, '0.000000');
  assert.equal(board.counts.marketPriceNoPool, 1);
  assert.equal(board.accounts[0]!.collateralCount, 1, 'row must not be dropped');
  assert.equal(board.accounts[0]!.nearestGapPct, null);
  assert.equal(board.accounts[0]!.nearestGapStatus, 'NO_MARKET');
});

test('a below-1.00 account gets gap 0 (closed), belowHealthOne true and the trigger at health 1.00', () => {
  const account = debtAccount({
    debtBase: '140000000000', // $1,400 debt against $1,600 * 80% = $1,280 weighted
    healthFactorRaw: '914285714285714285', // 1280 / 1400
  });
  const board = buildDiveBoard(snapshot({ accounts: [account] }));
  const row = debtBoardRow(board);
  assert.equal(board.accounts[0]!.belowHealthOne, true);
  assert.equal(row.triggerPriceStatus, 'BELOW_1.00');
  assert.equal(row.triggerPriceUsd, '1750.00000000');
  assert.equal(row.gapToTriggerPct, '0.000000');
  assert.equal(row.gapToTriggerStatus, 'BELOW_1.00');
  assert.equal(board.accounts[0]!.nearestGapPct, '0.000000');
});

test('accounts are sorted by nearest gap then health; renderDiveTable lists every account', () => {
  const near = debtAccount({
    address: addr(0xb1),
    debtBase: '126000000000', // health 1.28*? weighted $1,280 / $1,260 => 1.01587, trigger $1,575
    healthFactorRaw: '1015873015873015873',
    collateralBase: '160000000000',
  });
  const farther = debtAccount({ address: addr(0xb2), debtBase: '90000000000', healthFactorRaw: '1422222222222222222' });
  const zero = {
    address: USER_ZERO,
    ok: true,
    collateralBase: '0',
    debtBase: '0',
    availableBorrowsBase: '0',
    liquidationThresholdBps: 0,
    ltvBps: 0,
    healthFactorRaw: '115792089237316195423570985008687907853269984665640564039457584007913129639935',
    eModeId: 0,
    host: 'host-a',
    holdings: [],
  };
  const board = buildDiveBoard(snapshot({ accounts: [farther, zero, near] }));
  const debtOrder = board.accounts.filter((item) => item.status === 'with-debt').map((item) => item.address);
  assert.deepEqual(debtOrder, [addr(0xb1), addr(0xb2)], 'smaller gap first');
  const table = renderDiveTable(board);
  assert.match(table, new RegExp(addr(0xb1), 'i'));
  assert.match(table, new RegExp(addr(0xb2), 'i'));
  assert.match(table, new RegExp(USER_ZERO, 'i'));
  assert.match(table, /Zero-debt accounts \(1\)/);
  assert.match(table, /no debt at block 100/);
  assert.match(table, /America\/Los_Angeles/);
  assert.match(table, /Block 100/);
  assert.equal(table.includes('FAILED'), false);
});

test('parseWatchlist keeps every account and rejects a wrong chain, wrong pool or duplicate', () => {
  const parsed = parseWatchlist({
    chain: { id: 1, name: 'ethereum' },
    pool: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2',
    block: '100',
    readAt: '2026-12-26T03:00:00.000Z',
    accounts: [{ address: addr(0xa1), healthFactor: '1.0' }, { address: addr(0xa2), healthFactor: '0' }],
  });
  assert.equal(parsed.accounts.length, 2);
  assert.equal(parsed.accounts[0]!.address, addr(0xa1));
  assert.equal(parsed.accounts[1]!.address, addr(0xa2));
  assert.throws(
    () => parseWatchlist({ chain: { id: 8453, name: 'base' }, pool: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2', accounts: [{ address: addr(0xa1) }] }),
    /Ethereum mainnet/,
  );
  assert.throws(
    () => parseWatchlist({ chain: { id: 1, name: 'ethereum' }, pool: addr(0x999), accounts: [{ address: addr(0xa1) }] }),
    /watchlist pool must be/,
  );
  assert.throws(
    () => parseWatchlist({ chain: { id: 1, name: 'ethereum' }, pool: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2', accounts: [{ address: addr(0xa1) }, { address: `0x${addr(0xa1).slice(2).toUpperCase()}` }] }),
    /duplicate watchlist address/,
  );
});

function watchBoard(gap: string | null, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema: 'dive-board/v1',
    block: String(overrides.block ?? 100),
    readAtUtc: '2026-12-26T03:00:00.000Z',
    readAtPt: '2026-12-25 19:00:00 PST',
    accounts: [
      {
        address: USER,
        status: 'with-debt',
        nearestGapPct: gap,
        nearestGapStatus: gap === null ? 'NO_MARKET' : 'OK',
        nearestGapAsset: ASSET_A,
        nearestGapSymbol: 'AAA',
        healthFactor: '1.050000000000000000',
        ...overrides,
      },
    ],
  };
}

test('watch marks first_fall, gap_step at the step, gap_closed, and resets on widening', () => {
  const step = DEFAULT_STEP_PCT; // 0.25
  const stepOpt = { stepPct: step };
  // Baseline: no previous state, positive gap -> no mark.
  let applied = applyDiveWatch(null, watchBoard('1.000000'), stepOpt);
  assert.deepEqual(applied.marks, []);
  assert.equal(applied.state.accounts[USER]!.lastGapPct, '1.000000');
  assert.equal(applied.state.accounts[USER]!.lastMarkGapPct, '1.000000');
  assert.equal(applied.state.accounts[USER]!.falling, false);
  let state = applied.state;
  // Baseline with gap 0: gap_closed mark, no first_fall.
  applied = applyDiveWatch(null, watchBoard('0.000000'), stepOpt);
  assert.deepEqual(applied.marks.map((mark) => mark.kind), ['gap_closed']);
  // Narrowing by 0.30 (>= 0.25): first_fall and gap_step.
  applied = applyDiveWatch(state, watchBoard('0.700000'), stepOpt);
  assert.deepEqual(applied.marks.map((mark) => mark.kind), ['first_fall', 'gap_step']);
  assert.equal(applied.marks[0]!.gapPct, '0.700000');
  assert.equal(applied.marks[0]!.previousGapPct, '1.000000');
  assert.equal(applied.marks[0]!.deltaPct, '-0.300000');
  assert.equal(applied.marks[1]!.stepPct, '0.250000');
  assert.equal(applied.marks[1]!.previousGapPct, '1.000000');
  assert.equal(applied.state.accounts[USER]!.lastMarkGapPct, '0.700000');
  assert.equal(applied.state.accounts[USER]!.falling, true);
  state = applied.state;
  // Continue falling by 0.20 (< 0.25): no new mark; last mark stays 0.70.
  applied = applyDiveWatch(state, watchBoard('0.500000'), stepOpt);
  assert.deepEqual(applied.marks, []);
  assert.equal(applied.state.accounts[USER]!.lastMarkGapPct, '0.700000');
  assert.equal(applied.state.accounts[USER]!.lastGapPct, '0.500000');
  state = applied.state;
  // Continue falling to 0.45: total 0.25 from the last mark -> gap_step only (already falling).
  applied = applyDiveWatch(state, watchBoard('0.450000'), stepOpt);
  assert.deepEqual(applied.marks.map((mark) => mark.kind), ['gap_step']);
  assert.equal(applied.marks[0]!.previousGapPct, '0.700000');
  assert.equal(applied.marks[0]!.gapPct, '0.450000');
  state = applied.state;
  // Widen to 0.60: no mark, falling false, last mark follows up to 0.60.
  applied = applyDiveWatch(state, watchBoard('0.600000'), stepOpt);
  assert.deepEqual(applied.marks, []);
  assert.equal(applied.state.accounts[USER]!.falling, false);
  assert.equal(applied.state.accounts[USER]!.lastMarkGapPct, '0.600000');
  state = applied.state;
  // Fall again to 0.58: first_fall only (small move under step).
  applied = applyDiveWatch(state, watchBoard('0.580000'), stepOpt);
  assert.deepEqual(applied.marks.map((mark) => mark.kind), ['first_fall']);
  state = applied.state;
  // Cross to 0 while already falling: gap_closed only, no second first_fall.
  applied = applyDiveWatch(state, watchBoard('0.000000'), stepOpt);
  assert.deepEqual(applied.marks.map((mark) => mark.kind), ['gap_closed']);
  assert.equal(applied.marks[0]!.gapPct, '0.000000');
  assert.equal(applied.state.accounts[USER]!.falling, false);
  // Repeated zero gap: no duplicate gap_closed.
  applied = applyDiveWatch(applied.state, watchBoard('0.000000'), stepOpt);
  assert.deepEqual(applied.marks, []);
});

test('watch does not mark a no-market account and recovers when a gap appears', () => {
  const stepOpt = { stepPct: '0.25' };
  let applied = applyDiveWatch(null, watchBoard('1.000000'), stepOpt);
  const withNoMarket = applyDiveWatch(applied.state, watchBoard(null), stepOpt);
  assert.deepEqual(withNoMarket.marks, []);
  assert.equal(withNoMarket.state.accounts[USER]!.lastGapPct, null);
  assert.equal(withNoMarket.state.accounts[USER]!.lastMarkGapPct, null);
  assert.equal(withNoMarket.state.accounts[USER]!.gapStatus, 'NO_MARKET');
  applied = applyDiveWatch(withNoMarket.state, watchBoard('0.800000'), stepOpt);
  // No previous numeric gap -> baseline, no mark, not silently treated as zero.
  assert.deepEqual(applied.marks, []);
  assert.equal(applied.state.accounts[USER]!.lastGapPct, '0.800000');
  assert.equal(applied.state.accounts[USER]!.lastMarkGapPct, '0.800000');
});

test('watch state parsing rejects a bad schema or malformed gap and accepts a valid state', () => {
  const board = watchBoard('1.000000');
  const applied = applyDiveWatch(null, board, { stepPct: '0.25' });
  const parsed = parseDiveWatchState(JSON.stringify(applied.state));
  assert.equal(parsed.schema, DIVE_WATCH_STATE_SCHEMA);
  assert.equal(parsed.accounts[USER]!.lastGapPct, '1.000000');
  assert.throws(() => parseDiveWatchState('{not json'), /FAILED dive watch state is not valid JSON/);
  assert.throws(() => parseDiveWatchState(JSON.stringify({ schema: 'wrong', accounts: {} })), /FAILED dive watch state schema/);
  assert.throws(() => parseDiveWatchState(JSON.stringify({ schema: DIVE_WATCH_STATE_SCHEMA, accounts: { [USER]: { lastGapPct: 'abc', lastMarkGapPct: 'abc' } } })), /malformed/);
  assert.throws(() => applyDiveWatch(null, board, { stepPct: '0' }), /stepPct must be positive/);
  assert.throws(() => applyDiveWatch(null, board, { stepPct: '-0.25' }), /stepPct must be positive/);
  const mark = applyDiveWatch(null, watchBoard('0.000000'), { stepPct: '0.25' }).marks[0]!;
  const line = formatMarkLine(mark);
  assert.match(line, /^MARK gap_closed 0x/);
  assert.match(line, /gap 0\.000000% \(previous baseline\)/);
  assert.match(line, /AAA hf 1\.050000000000000000 block 100 2026-12-25 19:00:00 PST$/);
});
