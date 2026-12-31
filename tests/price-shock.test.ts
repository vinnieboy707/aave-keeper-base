// PURPOSE: Test file that checks price shock.test for aave-keeper-base.
/**
 * Price-shock guards: a failed price read stays failed (never zero), health is
 * compared in bigint (never float), the percent-fall formula includes the debt
 * side, and an account without collateral gets no number. Also pins the real
 * 31-account output and sorted rows.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  BIG_ACCOUNT_PREFIXES,
  PRICE_SHOCK_SCHEMA,
  computePriceShock,
  selectShockAccounts,
  type PriceShockSnapshot,
  type RawPosition,
  type SelectedAccount,
} from '../src/price-shock.js';

const ASSET = '0x1111111111111111111111111111111111111111';
const USER = '0x00000000000000000000000000000000000000a1';
const DEBT8 = (usd: number): string => (BigInt(usd) * 100_000_000n).toString();

function account(overrides: Partial<SelectedAccount> = {}): SelectedAccount {
  return {
    address: USER,
    healthFactor: '1.020000000000000000',
    debtUsd: '800.00000000',
    bonusUsd: '40.0000000000',
    source: 'targets-table',
    ...overrides,
  };
}

function position(asset: string, amount: string, useColl = true): RawPosition {
  return { asset, amount, stableDebt: '0', varDebt: '0', useColl };
}

function snapshot(overrides: Partial<PriceShockSnapshot> = {}): PriceShockSnapshot {
  const base: PriceShockSnapshot = {
    block: '26674736',
    pool: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2',
    dataProvider: '0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD',
    oracle: '0x54586bE62E3c3580375aE3723C145253060Ca0C2',
    multicall3: '0xcA11bde05977b3631167028862bE2a173976CA11',
    readAtUtc: '2026-12-21T01:00:00.000Z',
    readAtAmericaLosAngeles: '2026-12-20 17:00:00 PST',
    sources: { targetsDoc: 'docs/audit/targets-below-1-2026-12-20.md', fullDiscoveryJson: 'data/discovery/aave-full-mainnet-2026-12-20.json' },
    hosts: {},
    selected: [account()],
    accountData: { [USER]: { coll: '100000000000', debt: DEBT8(800), liq: '8000', ltv: '7500', hf: '1000000000000000000' } },
    positions: { [USER]: [position(ASSET, '1000000000000000000')] },
    configs: { [ASSET]: { decimals: 18, ltv: 7500, liqThreshold: 8000 } },
    prices: { [ASSET]: { raw: '100000000000', host: 'https://host.example' } },
    symbols: { [ASSET]: 'TKN' },
    eMode: { [USER]: { id: 0, liqThreshold: null } },
    reservesRead: { count: 1, ok: 1, failed: 0 },
    oracleReads: { assets: 1, ok: 1, failed: 0 },
  };
  return {
    ...base,
    ...overrides,
    sources: overrides.sources ?? base.sources,
    reservesRead: overrides.reservesRead ?? base.reservesRead,
    oracleReads: overrides.oracleReads ?? base.oracleReads,
  };
}

test('a failed oracle price read stays null and FAILED, never zero', () => {
  const result = computePriceShock(
    snapshot({
      prices: { [ASSET]: { raw: null, error: 'HTTP 429' } },
      oracleReads: { assets: 1, ok: 0, failed: 1 },
    }),
  );
  const row = result.rows[0];
  assert.ok(row);
  const asset = row.collateral[0];
  assert.ok(asset);
  assert.equal(asset.priceRaw, null, 'a failed price is not zero raw');
  assert.equal(asset.priceUsd, null, 'a failed price is not $0.00000000');
  assert.equal(asset.priceStatus, 'FAILED');
  assert.equal(asset.percentFallIfThisAssetFalls, null, 'no number from a failed price');
  assert.equal(row.percentFallSingleAsset, null);
  assert.match(row.confidenceNote ?? '', /oracle read failed for TKN/i);
  assert.equal(result.counts.priceReadFailures, 1);
  assert.equal(result.assetPrices[0]?.status, 'FAILED');
  assert.ok(row.percentFallAllCollateral !== null, 'the all-collateral fall does not need the oracle price');
});

test('health is compared in exact bigint, not as a float', () => {
  // 1.000000000000000001 rounds to 1 as a Number, but is strictly above 1.00 in bigint.
  const above = computePriceShock(
    snapshot({
      selected: [account({ healthFactor: '1.000000000000000001', debtUsd: '799.99999999' })],
      accountData: { [USER]: { coll: '100000000000', debt: '79999999999', liq: '8000', ltv: '7500', hf: '1000000000000000001' } },
    }),
  );
  assert.equal(Number('1.000000000000000001'), 1, 'float sees exactly 1');
  assert.equal(above.rows[0]?.healthAtOrBelowOne, false, 'a bigint compare sees above 1.00');
  assert.equal(above.rows[0]?.percentFallAllCollateral, '0.000000', 'a 1e-18 health excess rounds below 6-decimal percent display');
  const below = computePriceShock(
    snapshot({
      selected: [account({ healthFactor: '0.999999999999999999', debtUsd: '800.00000001' })],
      accountData: { [USER]: { coll: '100000000000', debt: '80000000001', liq: '8000', ltv: '7500', hf: '999999999999999999' } },
    }),
  );
  assert.equal(below.rows[0]?.healthAtOrBelowOne, true, 'below 1.00 is at or below in bigint');
  assert.equal(below.rows[0]?.percentFallAllCollateral, '0.000000');
});

test('the percent-fall formula includes the debt side for both metrics', () => {
  // Same collateral ($1,000) and threshold (80%): debt changes the answer.
  const noFall = computePriceShock(
    snapshot({
      accountData: { [USER]: { coll: '100000000000', debt: DEBT8(800), liq: '8000', ltv: '7500', hf: '1000000000000000000' } },
      selected: [account({ healthFactor: '1.000000000000000000', debtUsd: '800.00000000' })],
    }),
  );
  assert.equal(noFall.rows[0]?.percentFallAllCollateral, '0.000000');
  assert.equal(noFall.rows[0]?.percentFallSingleAsset, '0.000000');

  const halfFall = computePriceShock(
    snapshot({
      accountData: { [USER]: { coll: '100000000000', debt: DEBT8(400), liq: '8000', ltv: '7500', hf: '2000000000000000000' } },
      selected: [account({ healthFactor: '2.000000000000000000', debtUsd: '400.00000000' })],
    }),
  );
  assert.equal(halfFall.rows[0]?.percentFallAllCollateral, '50.000000', 'debt at half the weighted collateral needs a 50% fall');
  assert.equal(halfFall.rows[0]?.percentFallSingleAsset, '50.000000');
  const ignoredDebt = computePriceShock(
    snapshot({
      accountData: { [USER]: { coll: '100000000000', debt: DEBT8(1), liq: '8000', ltv: '7500', hf: '80000000000000000000' } },
      selected: [account({ healthFactor: '80.000000000000000000', debtUsd: '1.00000000' })],
    }),
  );
  assert.notEqual(ignoredDebt.rows[0]?.percentFallAllCollateral, halfFall.rows[0]?.percentFallAllCollateral, 'a formula that ignored debt would give the same answer');
  assert.equal(ignoredDebt.rows[0]?.percentFallAllCollateral, '99.875000');
});

test('an account without collateral gets null, never a number', () => {
  const result = computePriceShock(
    snapshot({
      positions: { [USER]: [] },
      accountData: { [USER]: { coll: '0', debt: DEBT8(100), liq: '0', ltv: '0', hf: '0' } },
      selected: [account({ healthFactor: '0.000000000000000000', debtUsd: '100.00000000' })],
    }),
  );
  const row = result.rows[0];
  assert.ok(row);
  assert.equal(row.collateral.length, 0);
  assert.equal(row.percentFallAllCollateral, null, 'no collateral must not become 0%');
  assert.equal(row.percentFallSingleAsset, null);
  assert.equal(row.biggestCollateralAsset, null);
  assert.match(row.confidenceNote ?? '', /no collateral/i);
});

test('real 31-account calculation pins counts, sorting, top rows, oracle details and output files', () => {
  const targetsDoc = readFileSync('docs/audit/targets-below-1-2026-12-20.md', 'utf8');
  const full = JSON.parse(readFileSync('data/discovery/aave-full-mainnet-2026-12-20.json', 'utf8')) as {
    borrowers: { address: string; healthFactor: string; debtUsd: string; bonusUsd: string }[];
  };
  const selected = selectShockAccounts(targetsDoc, full);
  assert.equal(selected.length, 31);
  for (const prefix of BIG_ACCOUNT_PREFIXES) {
    assert.ok(selected.some((row) => row.address.toLowerCase().startsWith(prefix.toLowerCase())), `${prefix} is selected`);
  }
  const result = JSON.parse(readFileSync('data/discovery/price-shock-2026-12-20.json', 'utf8')) as ReturnType<typeof computePriceShock>;
  assert.equal(result.schema, PRICE_SHOCK_SCHEMA);
  assert.equal(result.block, '26674736');
  assert.equal(result.oracle, '0x54586bE62E3c3580375aE3723C145253060Ca0C2');
  assert.equal(result.rows.length, 31);
  assert.equal(result.counts.within5PercentFall, 31);
  assert.equal(result.counts.priceReadFailures, 0);
  assert.equal(result.assetPrices.length, 9);
  assert.ok(result.assetPrices.every((item) => item.status === 'OK' && item.priceRaw !== null));
  assert.equal(result.rows[0]?.address, '0x5047e08c576778fffce5934ac658c80ada1fcc4c');
  assert.equal(result.rows[0]?.healthFactor, '1.008540680909414511');
  assert.equal(result.rows[0]?.percentFallAllCollateral, '0.846835');
  assert.equal(result.rows[0]?.biggestCollateralSymbol, 'weETH');
  assert.equal(result.rows[0]?.percentFallSingleAsset, '0.846835');
  assert.equal(result.rows[0]?.confidenceNote, null);
  for (let index = 1; index < result.rows.length; index += 1) {
    const previous = result.rows[index - 1];
    const row = result.rows[index];
    assert.ok(previous && row);
    const a = BigInt(String(previous.percentFallAllCollateral).replace('.', ''));
    const b = BigInt(String(row.percentFallAllCollateral).replace('.', ''));
    assert.ok(a <= b, 'rows are sorted by smallest equal-percent fall first');
  }
  const doc = readFileSync('docs/audit/price-shock-2026-12-20.md', 'utf8');
  for (const needle of [
    '26674736',
    '0x54586bE62E3c3580375aE3723C145253060Ca0C2',
    'America/Los_Angeles',
    'Single-asset fall',
    'Equal-percent fall across all collateral',
    'debt asset price stays flat',
    'interest rate stays flat',
    'health moves linearly with collateral value',
    '0x5047e08c576778fffce5934ac658c80ada1fcc4c',
  ]) {
    assert.ok(doc.toLowerCase().includes(needle.toLowerCase()), `doc must name ${needle}`);
  }
  const index = readFileSync('docs/INDEX.md', 'utf8');
  assert.ok(index.includes('[docs/audit/price-shock-2026-12-20.md](audit/price-shock-2026-12-20.md)'));
});
