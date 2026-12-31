#!/usr/bin/env node
// PURPOSE: Operator script that runs dive board check for aave-keeper-base.
/**
 * dive:board offline gate — no network, no key, no files written.
 *
 * Proves the dive board rules on fixtures: exact trigger math and bps,
 * token decimals, token0/token1 market price, eMode collateral bitmap,
 * zero-debt listing, failed reads staying FAILED/null, no-pool rows kept,
 * watcher marks at the step, real watchlist coverage, and package wiring.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEFAULT_STEP_PCT,
  applyDiveWatch,
  buildDiveBoard,
  computeMarketPriceUsd8,
  computeTriggerPrice8,
  effectiveLiquidationThresholdBps,
  fallGapPct,
  formatScaled,
  parseWatchlist,
  relativeGapPct,
} from '../src/dive-board.mjs';

const ROOT = process.cwd();
const failures = [];
let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    failures.push(`${name}: ${message}`);
    console.error(`FAILED dive-board check ${name}: ${message}`);
  }
}
function eq(actual, expected, label) {
  if (actual !== expected) throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
function ok(value, label) {
  if (!value) throw new Error(label);
}

const A = `0x${'1'.repeat(39)}1`;
const WETH = `0x${'2'.repeat(39)}2`;
const USER = `0x${'a'.repeat(39)}1`;
const ZERO_USER = `0x${'a'.repeat(39)}2`;
const FAIL_USER = `0x${'a'.repeat(39)}3`;
const SQRT_ONE = 1n << 96n;

check('trigger math and bps', () => {
  const trigger = computeTriggerPrice8({ debtBase: 100000000000n, otherWeighted: 0n, amountRaw: 10n ** 18n, effectiveThresholdBps: 8000, decimals: 18 });
  eq(trigger.priceRaw, 125000000000n, 'trigger raw');
  eq(trigger.priceUsd, '1250.00000000', 'trigger usd');
  eq(trigger.priceRaw * 8000n, 100000000000n * 10000n, 'bps factor');
  const wrong = computeTriggerPrice8({ debtBase: 100000000000n, otherWeighted: 0n, amountRaw: 10n ** 18n, effectiveThresholdBps: 9500, decimals: 18 });
  ok(trigger.priceRaw !== wrong.priceRaw, 'threshold bps must change the trigger price');
});

check('token decimals', () => {
  const six = computeTriggerPrice8({ debtBase: 100000000000n, otherWeighted: 0n, amountRaw: 1_000_000n, effectiveThresholdBps: 8000, decimals: 6 });
  const eighteen = computeTriggerPrice8({ debtBase: 100000000000n, otherWeighted: 0n, amountRaw: 10n ** 18n, effectiveThresholdBps: 8000, decimals: 18 });
  eq(six.priceRaw, eighteen.priceRaw, 'same USD trigger at 6 and 18 decimals');
  eq(formatScaled(1n, 18), '0.000000000000000001', '18-decimal raw');
  eq(formatScaled(123456n, 6), '0.123456', '6-decimal raw');
  ok(six.priceRaw !== eighteen.priceRaw * 10n ** 12n, 'decimals must not shift the price');
});

check('market price and ordering', () => {
  const token0 = computeMarketPriceUsd8({ asset: A, quoteAsset: WETH, quotePrice8: 200000000000n, decimalsAsset: 18, decimalsQuote: 18, sqrtPriceX96: SQRT_ONE });
  const token1 = computeMarketPriceUsd8({ asset: `0x${'9'.repeat(39)}9`, quoteAsset: WETH, quotePrice8: 200000000000n, decimalsAsset: 18, decimalsQuote: 18, sqrtPriceX96: SQRT_ONE });
  eq(token0, 200000000000n, 'token0 market');
  eq(token1, 200000000000n, 'token1 market');
  const six = computeMarketPriceUsd8({ asset: A, quoteAsset: WETH, quotePrice8: 200000000000n, decimalsAsset: 6, decimalsQuote: 18, sqrtPriceX96: SQRT_ONE * 1_000_000n });
  eq(six, 200000000000n, '6/18 decimal market');
  eq(fallGapPct(200000000000n, 125000000000n), '37.500000', 'gap to trigger');
  eq(relativeGapPct(200000000000n, 160000000000n), '25.000000', 'gap market vs feed');
});

check('eMode bitmap threshold', () => {
  const reserveWithBit = { liquidationThresholdBps: 8000, id: 1 };
  const reserveWithoutBit = { liquidationThresholdBps: 8000, id: 2 };
  const category = { liquidationThresholdBps: 9500, collateralBitmap: '2' };
  eq(effectiveLiquidationThresholdBps({ accountEModeId: 7, category, reserve: reserveWithBit }), 9500, 'bit set -> category');
  eq(effectiveLiquidationThresholdBps({ accountEModeId: 7, category, reserve: reserveWithoutBit }), 8000, 'bit clear -> reserve');
  eq(effectiveLiquidationThresholdBps({ accountEModeId: 0, category, reserve: reserveWithBit }), 8000, 'eMode 0 -> reserve');
});

check('build board: debt, zero-debt, failed and no-pool rows are all listed', () => {
  const snapshot = {
    block: '100',
    readAtUtc: '2026-12-26T03:00:00.000Z',
    readAtPt: '2026-12-25 19:00:00 PST',
    quoteTokens: [{ asset: WETH, symbol: 'WETH', decimals: 18 }],
    reserves: [
      { asset: A, id: 1, symbol: 'AAA', decimals: 18, liquidationThresholdBps: 8000, ltvBps: 7500, eModeCategory: 0 },
      { asset: WETH, id: 0, symbol: 'WETH', decimals: 18, liquidationThresholdBps: 0, ltvBps: 0, eModeCategory: 0 },
    ],
    accounts: [
      {
        address: USER, ok: true, collateralBase: '160000000000', debtBase: '100000000000', availableBorrowsBase: '0',
        liquidationThresholdBps: 8000, ltvBps: 7500, healthFactorRaw: '1280000000000000000', eModeId: 0, host: 'h1',
        holdings: [{ asset: A, aTokenRaw: (10n ** 18n).toString(), usageAsCollateralEnabled: true }],
      },
      {
        address: ZERO_USER, ok: true, collateralBase: '0', debtBase: '0', availableBorrowsBase: '0',
        liquidationThresholdBps: 0, ltvBps: 0, healthFactorRaw: '115792089237316195423570985008687907853269984665640564039457584007913129639935', eModeId: 0, host: 'h1', holdings: [],
      },
      { address: FAIL_USER, ok: false, host: 'h1', error: 'HTTP 429' },
    ],
    prices: { [A]: { priceRaw: '160000000000', host: 'h1' }, [WETH]: { priceRaw: '200000000000', host: 'h1' } },
    feeds: {},
    pools: { [A]: [] },
    failures: [],
  };
  const board = buildDiveBoard(snapshot);
  eq(board.counts.watchlistAccounts, 3, 'watchlist accounts');
  eq(board.counts.listedAccounts, 3, 'listed accounts');
  eq(board.counts.withDebt, 1, 'with debt');
  eq(board.counts.zeroDebt, 1, 'zero debt');
  eq(board.counts.failedAccounts, 1, 'failed accounts');
  eq(board.counts.marketPriceNoPool, 1, 'no pool rows');
  const debt = board.accounts.find((item) => item.address === USER);
  const row = debt.collateral[0];
  eq(row.marketPriceStatus, 'NO_POOL', 'no pool status');
  ok(row.gapToTriggerPct === null, 'no-pool gap must stay null, not zero');
  const zero = board.accounts.find((item) => item.address === ZERO_USER);
  eq(zero.status, 'zero-debt', 'zero-debt status');
  eq(zero.healthFactor, null, 'zero-debt health must be null');
  ok(zero.reason.includes('no debt'), 'zero-debt reason');
  const failed = board.accounts.find((item) => item.address === FAIL_USER);
  eq(failed.status, 'FAILED', 'failed status');
  eq(failed.healthFactor, null, 'failed health must be null');
  ok(failed.reason.includes('HTTP 429'), 'failed reason');
});

check('failed oracle stays FAILED and null', () => {
  const board = buildDiveBoard({
    block: '100',
    readAtUtc: '2026-12-26T03:00:00.000Z',
    quoteTokens: [{ asset: WETH, symbol: 'WETH', decimals: 18 }],
    reserves: [{ asset: A, id: 1, symbol: 'AAA', decimals: 18, liquidationThresholdBps: 8000, ltvBps: 7500, eModeCategory: 0 }, { asset: WETH, id: 0, symbol: 'WETH', decimals: 18, liquidationThresholdBps: 0, ltvBps: 0, eModeCategory: 0 }],
    accounts: [{ address: USER, ok: true, collateralBase: '0', debtBase: '100000000000', availableBorrowsBase: '0', liquidationThresholdBps: 8000, ltvBps: 7500, healthFactorRaw: '1280000000000000000', eModeId: 0, host: 'h1', holdings: [{ asset: A, aTokenRaw: (10n ** 18n).toString(), usageAsCollateralEnabled: true }] }],
    prices: { [A]: { priceRaw: null, host: 'h2', error: 'RPC timeout' } },
    feeds: {},
    pools: {},
    failures: [],
  });
  const row = board.accounts[0].collateral[0];
  eq(row.oraclePriceStatus, 'FAILED', 'oracle status');
  eq(row.oraclePriceRaw, null, 'oracle raw null');
  eq(row.triggerPriceStatus, 'FAILED', 'trigger status');
  eq(row.triggerPriceRaw, null, 'trigger raw null');
  eq(row.gapToTriggerPct, null, 'gap null');
});

check('watch marks at step', () => {
  const board = (gap) => ({
    block: '100',
    readAtUtc: '2026-12-26T03:00:00.000Z',
    accounts: [{ address: USER, status: 'with-debt', nearestGapPct: gap, nearestGapStatus: gap === null ? 'NO_MARKET' : 'OK', nearestGapAsset: A, nearestGapSymbol: 'AAA', healthFactor: '1.050000000000000000' }],
  });
  const baseline = applyDiveWatch(null, board('1.000000'), { stepPct: DEFAULT_STEP_PCT });
  eq(baseline.marks.length, 0, 'baseline marks');
  const moved = applyDiveWatch(baseline.state, board('0.700000'), { stepPct: DEFAULT_STEP_PCT });
  const kinds = moved.marks.map((mark) => mark.kind).join(',');
  eq(kinds, 'first_fall,gap_step', 'narrow 0.30 marks');
  const under = applyDiveWatch(moved.state, board('0.600000'), { stepPct: DEFAULT_STEP_PCT });
  eq(under.marks.length, 0, 'move under step does not mark a step');
  const closed = applyDiveWatch(under.state, board('0.000000'), { stepPct: DEFAULT_STEP_PCT });
  ok(closed.marks.some((mark) => mark.kind === 'gap_closed'), 'gap_closed mark when gap reaches 0');
});

check('real watchlist is read and every account parses', () => {
  const path = join(ROOT, 'data/liquidation-scout/watchlist.json');
  ok(existsSync(path), `${path} exists`);
  const parsed = parseWatchlist(JSON.parse(readFileSync(path, 'utf8')));
  ok(parsed.accounts.length > 0, 'watchlist has accounts');
  const unique = new Set(parsed.accounts.map((account) => account.address));
  eq(unique.size, parsed.accounts.length, 'every watchlist address is unique');
});

check('package wiring and docs names', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  for (const name of ['dive:board', 'watch:dive', 'check:dive']) ok(typeof pkg.scripts[name] === 'string' && pkg.scripts[name].length > 0, `package scripts.${name}`);
  ok(pkg.scripts.lint.includes('npm run check:dive'), 'lint runs check:dive');
  ok(pkg.scripts.verify.includes('npm run check:dive'), 'verify runs check:dive');
  ok(pkg.scripts.lint.includes('npm run dive:board') === false, 'lint does not run the network board');
  const runbook = readFileSync(join(ROOT, 'docs/RUNBOOK.md'), 'utf8');
  for (const name of ['dive:board', 'watch:dive', 'check:dive']) ok(runbook.includes(`npm run ${name}`), `RUNBOOK names npm run ${name}`);
  const research = readFileSync(join(ROOT, 'docs/research/liquidation-lifecycle-2026-12-25.md'), 'utf8');
  ok(research.includes('Dive board'), 'research doc has the Dive board section');
  ok(research.includes('triggerPrice8'), 'research doc names the trigger formula');
  ok(research.includes('collateralBitmap'), 'research doc names the eMode collateral bitmap rule');
  const changelog = readFileSync(join(ROOT, 'docs/CHANGELOG.md'), 'utf8');
  ok(changelog.includes('m358'), 'CHANGELOG has the m358 entry');
});

if (failures.length > 0) {
  console.error(`FAILED dive-board check: ${failures.length} of ${passed + failures.length} check(s) failed`);
  process.exit(1);
}
console.log(`dive-board check OK: ${passed} checks passed (offline; no key, no network, no write)`);
