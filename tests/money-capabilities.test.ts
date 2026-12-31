// PURPOSE: Test file that checks money capabilities.test for aave-keeper-base.
/**
 * Money capabilities report (m335): the integrated capability manifest, the
 * OPEN register with exact steps and costs, watch-to-oracle flags, price API
 * status, the ranked route report and the CLI's read-only contract.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  MONEY_CAPABILITIES,
  OPEN_MONEY_ITEMS,
  buildMoneyCapabilityReport,
  formatCapabilityReport,
  priceAlertStatusFromApiRows,
  watchSummaryFromOutput,
} from '../src/money-capabilities.js';
import type { ApiAlertStatus, PriceAlertStatus } from '../src/money-alerts.js';
import type { MoneyRoute } from '../src/money-router.js';

const READ_AT = '2026-12-24 06:50:00 PST';

function route(overrides: Partial<MoneyRoute> = {}): MoneyRoute {
  return {
    kind: 'liquidation',
    id: '0xc70ad21c',
    label: 'WETH/USDT',
    chainId: 1,
    status: 'READY',
    expectedPayoutUsd: 43536.4,
    score: 77.2,
    reason: 'ready',
    priceSource: 'coinmarketcap',
    rule: null,
    reads: [],
    ...overrides,
  };
}

const PRICE_READY: PriceAlertStatus = {
  status: 'READY',
  source: 'coinmarketcap',
  detail: 'coinmarketcap ETH/USD $3000.00 at 2026-12-24 06:50:00 PST',
  readAtPt: READ_AT,
};

function apiRow(overrides: Partial<ApiAlertStatus> = {}): ApiAlertStatus {
  return {
    id: 'coinmarketcap',
    working: true,
    status: 'OFF',
    envName: 'COINMARKETCAP_API_KEY',
    detail: 'OFF: key missing',
    readAtPt: READ_AT,
    ...overrides,
  };
}

function watchOutput(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema: 'watch-mainnet/v1',
    block: 26674469,
    readAt: '2026-12-24T14:45:00.000Z',
    counts: { checked: 97, read: 97, failed: 0, withDebt: 91, hot: 22, belowOne: 0 },
    oracleFeeds: [
      { asset: 'WETH', feed: '0x5424384b256154046e9667ddfaaa5e550145215e', status: 'OK', ageSeconds: 45, deviationBps: 2, heartbeatSeconds: 3600 },
      { asset: 'CRV', feed: '0xcd627aa160a6fa45eb793d19ef54f5062f20f33f', status: 'OK', ageSeconds: 29334, deviationBps: 1, heartbeatSeconds: 86400 },
      { asset: 'WETH', feed: '0xb41e773f507f7a7ea890b1afb7d2b660c30c8b0a', status: 'STALE', ageSeconds: 4000, deviationBps: 2, heartbeatSeconds: 3600 },
      { asset: 'tBTC', feed: '0x00000000000000000000000000000000000000bb', status: 'DEVIATING', ageSeconds: 100, deviationBps: 120, heartbeatSeconds: 3600, deviationThresholdPercent: 1 },
      { asset: 'USDtb', feed: '0x00000000000000000000000000000000000000aa', status: 'UNKNOWN', ageSeconds: 126, deviationBps: 0, collateral: false },
    ],
    ...overrides,
  };
}

test('five capabilities are integrated in expected payout order', () => {
  assert.deepEqual(
    MONEY_CAPABILITIES.map((item) => [item.order, item.id, item.status]),
    [
      [1, 'liquidation-scoring', 'INTEGRATED'],
      [2, 'oracle-flags', 'INTEGRATED'],
      [3, 'price-feeds', 'INTEGRATED'],
      [4, 'replay-arbitrage-routing', 'INTEGRATED'],
      [5, 'alerting', 'INTEGRATED'],
    ],
  );
  for (const capability of MONEY_CAPABILITIES) {
    assert.ok(capability.name.length > 0);
    assert.ok(capability.module.length > 0);
    assert.ok(capability.source.length > 0);
    assert.ok(capability.note.length > 0);
  }
  const scoring = MONEY_CAPABILITIES.find((item) => item.id === 'liquidation-scoring');
  assert.match(scoring?.note ?? '', /77\.2, 71\.0, 63\.4 and 61\.8/);
  const oracle = MONEY_CAPABILITIES.find((item) => item.id === 'oracle-flags');
  assert.match(oracle?.note ?? '', /CRV\/USD, SNX\/USD, ENS\/USD, 1INCH\/USD/);
  assert.match(oracle?.note ?? '', /UNKNOWN_NOT_COLLATERAL/);
});

test('OPEN register lists every money, key or contract item with an exact step and cost', () => {
  const ids = OPEN_MONEY_ITEMS.map((item) => item.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids, [
    'open-signer-key',
    'open-price-keys',
    'open-operator-topup',
    'open-weeth-pool',
    'open-min-profit',
    'open-universal-deploy',
    'open-alert-channel',
    'open-oneinch-route',
  ]);
  for (const item of OPEN_MONEY_ITEMS) {
    assert.ok(item.needs === 'money' || item.needs === 'key' || item.needs === 'contract', item.id);
    assert.match(item.costUsd, /\$/, `${item.id} must state a dollar cost`);
    assert.ok(item.step.length >= 20, `${item.id} needs an exact step`);
    assert.ok(item.owner.length > 0, `${item.id} needs an owner`);
    assert.ok(item.source.length > 0, `${item.id} needs a source`);
  }
  const byId = new Map(OPEN_MONEY_ITEMS.map((item) => [item.id, item]));
  assert.match(byId.get('open-price-keys')?.step ?? '', /COINMARKETCAP_API_KEY and CRYPTOCOMPARE_API_KEY/);
  assert.match(byId.get('open-price-keys')?.costUsd ?? '', /\$0\.00/);
  assert.match(byId.get('open-weeth-pool')?.costUsd ?? '', /\$0\.014824/);
  assert.match(byId.get('open-weeth-pool')?.step ?? '', /setPathAllowed/);
  assert.match(byId.get('open-min-profit')?.costUsd ?? '', /\$0\.01.*\$1\.00/);
  assert.match(byId.get('open-min-profit')?.step ?? '', /setMinProfitBps\(1\)/);
  assert.match(byId.get('open-operator-topup')?.costUsd ?? '', /\$180\.11.*0\.11811833001490016 ETH/);
  assert.match(byId.get('open-operator-topup')?.step ?? '', /0\.005 ETH floor/);
  assert.match(byId.get('open-universal-deploy')?.costUsd ?? '', /\$0\.14.*\$7\.62/);
  assert.match(byId.get('open-oneinch-route')?.costUsd ?? '', /\$0\.00018.*\$2 minimum.*30 bps/);
  assert.equal(byId.get('open-alert-channel')?.needs, 'key');
});

test('watchSummaryFromOutput maps oracleFeeds through oracleFeedFlag and keeps non-collateral UNKNOWN as info', () => {
  const summary = watchSummaryFromOutput(watchOutput());
  assert.equal(summary.read, true);
  assert.equal(summary.block, 26674469);
  assert.equal(summary.readAt, '2026-12-24T14:45:00.000Z');
  assert.deepEqual(summary.counts, { checked: 97, read: 97, failed: 0, withDebt: 91, hot: 22, belowOne: 0 });
  assert.equal(summary.oracleRead, true);
  assert.equal(summary.oracleRows, 5);
  assert.equal(summary.oracleFlags.length, 5);
  assert.deepEqual(
    summary.oracleFlags.map((flag) => [flag.asset, flag.flag, flag.level]),
    [
      ['WETH', 'OK', 'info'],
      ['CRV', 'OK', 'info'],
      ['WETH', 'STALE', 'error'],
      ['tBTC', 'DEVIATING', 'warn'],
      ['USDtb', 'UNKNOWN_NOT_COLLATERAL', 'info'],
    ],
  );
  assert.match(summary.oracleNote, /5 oracle row\(s\) read: 2 OK, 3 flagged/);
  assert.match(summary.oracleFlags[2]?.fix ?? '', /do not value collateral from a stale feed/);
});

test('a watch output without oracleFeeds is NOT READ, never OK, and a malformed row is FAILED', () => {
  const missing = watchSummaryFromOutput({ block: 1, counts: { checked: 1, failed: 1 } });
  assert.equal(missing.read, true);
  assert.equal(missing.oracleRead, false);
  assert.equal(missing.oracleRows, 0);
  assert.deepEqual(missing.oracleFlags, []);
  assert.match(missing.oracleNote, /NOT READ/);
  assert.match(missing.oracleNote, /run npm run watch:mainnet/);
  assert.equal(missing.counts?.failed, 1);
  assert.equal(missing.counts?.withDebt, null);

  const malformed = watchSummaryFromOutput({ block: 'not-a-block', oracleFeeds: [42] });
  assert.equal(malformed.oracleRead, true);
  assert.equal(malformed.block, null);
  assert.equal(malformed.oracleFlags[0]?.flag, 'FAILED');
  assert.match(malformed.oracleFlags[0]?.message ?? '', /not an object/);
  const stringBlock = watchSummaryFromOutput({ block: '26674469', oracleFeeds: [] });
  assert.equal(stringBlock.block, 26674469);
});

test('priceAlertStatusFromApiRows reports READY, FAILED and NOT_READ (never zero)', () => {
  const ready = priceAlertStatusFromApiRows(
    [
      apiRow({ id: 'coinmarketcap', status: 'READY', valueUsd: 3001.5 }),
      apiRow({ id: 'cryptocompare', status: 'OFF', envName: 'CRYPTOCOMPARE_API_KEY' }),
    ],
    READ_AT,
  );
  assert.equal(ready.status, 'READY');
  assert.equal(ready.source, 'coinmarketcap');
  assert.match(ready.detail, /\$3001\.50/);

  const failed = priceAlertStatusFromApiRows(
    [
      apiRow({ id: 'coinmarketcap', status: 'FAILED', detail: 'HTTP 401' }),
      apiRow({ id: 'cryptocompare', status: 'OFF', envName: 'CRYPTOCOMPARE_API_KEY' }),
    ],
    READ_AT,
  );
  assert.equal(failed.status, 'FAILED');
  assert.equal(failed.source, 'coinmarketcap');
  assert.match(failed.detail, /HTTP 401/);

  const off = priceAlertStatusFromApiRows(
    [
      apiRow({ id: 'coinmarketcap' }),
      apiRow({ id: 'cryptocompare', envName: 'CRYPTOCOMPARE_API_KEY' }),
    ],
    READ_AT,
  );
  assert.equal(off.status, 'NOT_READ');
  assert.equal(off.source, 'aave-oracle');
  assert.match(off.detail, /coinmarketcap, cryptocompare/);
  assert.match(off.detail, /falls back to the Aave oracle/);
  const empty = priceAlertStatusFromApiRows([], READ_AT);
  assert.equal(empty.status, 'NOT_READ');
  assert.equal(empty.readAtPt, READ_AT);
});

test('buildMoneyCapabilityReport ranks READY routes and builds sorted alerts and summaries', () => {
  const routes: MoneyRoute[] = [
    route({ id: 'liq', kind: 'liquidation', expectedPayoutUsd: 43536.4, score: 77.2 }),
    route({ id: 'rep', kind: 'replay', label: 'USDC->WETH', expectedPayoutUsd: 39, score: null }),
    route({ id: 'arb', kind: 'arbitrage', label: 'WETH/USDC', status: 'BLOCKED', expectedPayoutUsd: null, score: null }),
  ];
  const apiRows = [
    apiRow({ id: 'coinmarketcap', status: 'READY', valueUsd: 3000 }),
    apiRow({ id: 'cryptocompare', status: 'OFF', envName: 'CRYPTOCOMPARE_API_KEY' }),
    apiRow({ id: 'openrouter', status: 'OFF', envName: 'OPENROUTER_API_KEY' }),
    apiRow({ id: 'coingecko', working: false, status: 'FAILED', envName: null, detail: 'dead: refused in the live test' }),
  ];
  const report = buildMoneyCapabilityReport({
    readAtPt: READ_AT,
    routes,
    watch: watchSummaryFromOutput(watchOutput()),
    price: PRICE_READY,
    apiRows,
  });
  assert.equal(report.capabilities.length, 5);
  assert.equal(report.openItems.length, 8);
  assert.equal(report.routes.total, 3);
  assert.equal(report.routes.ready, 2);
  assert.deepEqual(report.routes.ranked.map((item) => item.id), ['liq', 'rep']);
  assert.equal(report.routes.best?.id, 'liq');
  assert.deepEqual(report.api, { total: 4, workingReady: 1, workingOff: 2, workingFailed: 0, dead: 1 });
  assert.deepEqual(report.oracle.counts, { OK: 2, STALE: 1, DEVIATING: 1, UNKNOWN_NOT_COLLATERAL: 1 });
  assert.equal(report.oracle.read, true);
  assert.deepEqual(
    report.alerts.map((alert) => alert.key),
    [
      'oracle:WETH:STALE',
      'route:liquidation:liq',
      'oracle:tBTC:DEVIATING',
      'route:replay:rep',
      'api:cryptocompare:off',
      'oracle:USDtb:UNKNOWN_NOT_COLLATERAL',
    ],
  );
});

test('report with no routes and no oracleFeeds marks both NOT READ and adds an info alert', () => {
  const report = buildMoneyCapabilityReport({
    readAtPt: READ_AT,
    routes: [],
    watch: watchSummaryFromOutput({ block: 1 }),
    price: { status: 'NOT_READ', source: 'aave-oracle', detail: 'market keys OFF', readAtPt: READ_AT },
    apiRows: [],
  });
  assert.equal(report.routes.ranked.length, 0);
  assert.equal(report.routes.best, null);
  assert.match(report.routes.note, /routes NOT READ/);
  assert.equal(report.oracle.read, false);
  assert.deepEqual(
    report.alerts.map((alert) => alert.key),
    ['oracle:not-read', 'price:not-read'],
  );
  assert.equal(report.alerts[0]?.level, 'info');
  const text = formatCapabilityReport(report);
  assert.match(text, /MONEY CAPABILITIES \(read-only\) at 2026-12-24 06:50:00 PST/);
  assert.match(text, /Oracle flags: NOT READ/);
  assert.match(text, /Price: NOT_READ source=aave-oracle/);
  assert.match(text, /Ranked READY routes: none/);
  assert.match(text, /OPEN items \(need money, a key or a contract change; nothing was done\):/);
  assert.match(text, /open-price-keys \[key\]/);
  assert.match(text, /cost: \$0\.014824 owner gas/);
  assert.match(text, /oracle:not-read/);
});

test('formatCapabilityReport prints the capability list, READY ranking and OPEN costs', () => {
  const report = buildMoneyCapabilityReport({
    readAtPt: READ_AT,
    routes: [route()],
    watch: watchSummaryFromOutput(watchOutput()),
    price: PRICE_READY,
    apiRows: [apiRow({ status: 'READY', valueUsd: 3000 })],
  });
  const text = formatCapabilityReport(report);
  assert.match(text, /\[INTEGRATED\] Liquidation target scoring \(src\/liquidation-score\.ts\)/);
  assert.match(text, /\[INTEGRATED\] Alerting \(src\/money-alerts\.ts\)/);
  assert.match(text, /Watch: block 26674469/);
  assert.match(text, /Oracle flags: DEVIATING=1, OK=2, STALE=1, UNKNOWN_NOT_COLLATERAL=1/);
  assert.match(text, /1\. liquidation 0xc70ad21c chain 1: net \$43536\.40 USD score 77\.2 — WETH\/USDT/);
  assert.match(text, /open-weeth-pool \[contract\]/);
  assert.match(text, /open-universal-deploy \[contract\]/);
  assert.match(text, /WARN route:liquidation:0xc70ad21c/);
  assert.match(text, /ERROR oracle:WETH:STALE/);
  assert.match(text, /WARN oracle:tBTC:DEVIATING/);
});

test('the CLI is read-only, uses the canonical watch reader and sends alerts only through --send-alerts', () => {
  const source = readFileSync('scripts/money-capabilities.ts', 'utf8');
  assert.match(source, /from '\.\.\/src\/watch-output\.mjs'/);
  assert.match(source, /readWatchOutput\(process\.cwd\(\)\)/);
  assert.match(source, /collectApiStatuses\(process\.env/);
  assert.match(source, /loadEnvLayers\(\)/);
  assert.match(source, /buildMoneyCapabilityReport\(/);
  assert.match(source, /'--send-alerts'/);
  assert.match(source, /if \(sendAlerts\) \{/);
  assert.ok(source.indexOf("'--send-alerts'") < source.indexOf('sendAlert(cfg'), 'sendAlert must sit after the flag check');
  assert.equal(source.includes('writeFileSync'), false, 'the CLI must not write a file');
  assert.equal(source.includes('PRIVATE_KEY'), false, 'the CLI must not name a signer key');
  assert.equal(source.includes('OWNER_PRIVATE_KEY'), false, 'the CLI must not name an owner key');
  assert.equal(source.includes('sendTransaction'), false, 'the CLI must not send a transaction');
});
