// PURPOSE: Test file that checks money alerts.test for aave-keeper-base.
/**
 * Money alerts (m335): route READY, oracle flags, price and price API alerts,
 * plus the repeat gate (dedupe, re-alert after the window, escalation).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MONEY_ALERT_REPEAT_MS,
  MoneyAlertGate,
  buildMoneyAlerts,
  formatMoneyAlerts,
  sortMoneyAlerts,
  type ApiAlertStatus,
  type MoneyAlert,
  type MoneyAlertInput,
  type OracleFlagInput,
  type PriceAlertStatus,
} from '../src/money-alerts.js';
import type { MoneyRoute } from '../src/money-router.js';

const READ_AT = '2026-12-24 06:50:00 PST';

function readyRoute(overrides: Partial<MoneyRoute> = {}): MoneyRoute {
  return {
    kind: 'liquidation',
    id: '0xc70ad21c',
    label: 'WETH/USDT',
    chainId: 1,
    status: 'READY',
    expectedPayoutUsd: 43536.4,
    score: 77.2,
    reason: 'net $43536.40 USD at score 77.2; read-only candidate, no send',
    priceSource: 'coinmarketcap',
    rule: null,
    reads: [],
    ...overrides,
  };
}

const PRICE_OK: PriceAlertStatus = {
  status: 'READY',
  source: 'coinmarketcap',
  detail: 'ETH/USD $3000.00 from coinmarketcap',
  readAtPt: READ_AT,
};

function input(overrides: Partial<MoneyAlertInput> = {}): MoneyAlertInput {
  return {
    routes: [],
    oracleFlags: [],
    price: PRICE_OK,
    apiRows: [],
    readAtPt: READ_AT,
    ...overrides,
  };
}

test('a READY route becomes a warn alert above $1,000 and an info alert below it', () => {
  const big = buildMoneyAlerts(input({ routes: [readyRoute()] }));
  assert.equal(big.length, 1);
  assert.equal(big[0]?.key, 'route:liquidation:0xc70ad21c');
  assert.equal(big[0]?.level, 'warn');
  assert.match(big[0]?.message ?? '', /\$43536\.40 USD, score 77\.2/);
  assert.equal(big[0]?.expectedPayoutUsd, 43536.4);
  assert.match(big[0]?.fix ?? '', /same-block bundle must be armed/);

  const small = buildMoneyAlerts(
    input({
      routes: [
        readyRoute({ kind: 'replay', id: 'rep', expectedPayoutUsd: 39, score: null, label: 'USDC->WETH' }),
        readyRoute({ kind: 'arbitrage', id: 'arb', expectedPayoutUsd: 2.5, score: null, label: 'WETH/USDC' }),
      ],
    }),
  );
  assert.equal(small.length, 2);
  assert.ok(small.every((alert) => alert.level === 'info'));
  assert.match(small.find((alert) => alert.key === 'route:replay:rep')?.fix ?? '', /never reuse a quote/);
  assert.match(small.find((alert) => alert.key === 'route:arbitrage:arb')?.fix ?? '', /no new key or contract change/);
  assert.ok(small.every((alert) => alert.expectedPayoutUsd !== null));
});

test('blocked, failed and unscored routes do not alert; a healthy oracle and READY market price do not alert', () => {
  const alerts = buildMoneyAlerts(
    input({
      routes: [
        readyRoute({ id: 'b', status: 'BLOCKED', expectedPayoutUsd: null }),
        readyRoute({ id: 'f', status: 'FAILED', expectedPayoutUsd: null }),
        readyRoute({ id: 'u', status: 'UNSCORED', expectedPayoutUsd: null }),
      ],
      oracleFlags: [
        { feed: '0x5424384b256154046e9667ddfaaa5e550145215e', asset: 'WETH', status: 'OK', flag: 'OK', level: 'info', message: 'oracle OK', fix: null },
      ],
      apiRows: [{ id: 'coinmarketcap', working: true, status: 'READY', envName: 'COINMARKETCAP_API_KEY', detail: 'ok', readAtPt: READ_AT }],
    }),
  );
  assert.deepEqual(alerts, []);
  assert.equal(formatMoneyAlerts(alerts), 'no money alerts');
});

test('stale, deviating, failed and unknown oracle flags alert with the flag level and fix', () => {
  const flags: OracleFlagInput[] = [
    { feed: '0x5424384b256154046e9667ddfaaa5e550145215e', asset: 'WETH', status: 'STALE', flag: 'STALE', level: 'error', message: 'oracle STALE for 0x5424384b…: age 4000 s is above the sourced heartbeat 3600 s', fix: 'do not value collateral from a stale feed' },
    { feed: '0xb41e773f507f7a7ea890b1afb7d2b660c30c8b0a', asset: 'tBTC', status: 'DEVIATING', flag: 'DEVIATING', level: 'warn', message: 'oracle DEVIATING for tBTC: 100 bps above threshold', fix: 're-quote the pool mid' },
    { feed: '0x00000000000000000000000000000000000000aa', asset: 'USDtb', status: 'UNKNOWN', flag: 'UNKNOWN_NOT_COLLATERAL', level: 'info', message: 'oracle UNKNOWN, not collateral for USDtb', fix: 'record the issuer heartbeat' },
  ];
  const alerts = buildMoneyAlerts(input({ oracleFlags: flags }));
  assert.deepEqual(
    alerts.map((alert) => [alert.key, alert.level, alert.kind]),
    [
      ['oracle:WETH:STALE', 'error', 'oracle'],
      ['oracle:tBTC:DEVIATING', 'warn', 'oracle'],
      ['oracle:USDtb:UNKNOWN_NOT_COLLATERAL', 'info', 'oracle'],
    ],
  );
  assert.equal(alerts[0]?.fix, 'do not value collateral from a stale feed');
  assert.equal(alerts[0]?.expectedPayoutUsd, null);
});

test('price failure alerts error, NOT_READ and Aave oracle fallback alert info, market READY stays quiet', () => {
  const failed = buildMoneyAlerts(
    input({
      price: { status: 'FAILED', source: 'none', detail: 'unavailable: all three sources failed', readAtPt: READ_AT },
    }),
  );
  assert.equal(failed.length, 1);
  assert.equal(failed[0]?.key, 'price:unavailable');
  assert.equal(failed[0]?.level, 'error');
  assert.match(failed[0]?.fix ?? '', /COINMARKETCAP_API_KEY or CRYPTOCOMPARE_API_KEY/);

  const notRead = buildMoneyAlerts(
    input({
      price: { status: 'NOT_READ', source: 'aave-oracle', detail: 'working keys are OFF; oracle fallback not read here', readAtPt: READ_AT },
    }),
  );
  assert.equal(notRead[0]?.key, 'price:not-read');
  assert.equal(notRead[0]?.level, 'info');

  const fallback = buildMoneyAlerts(
    input({
      price: { status: 'READY', source: 'aave-oracle', detail: 'ETH/USD $2999.00 from aave-oracle', readAtPt: READ_AT },
    }),
  );
  assert.equal(fallback[0]?.key, 'price:fallback');
  assert.equal(fallback[0]?.level, 'info');

  const market = buildMoneyAlerts(input({ price: PRICE_OK }));
  assert.deepEqual(market, []);
});

test('working price APIs alert OFF as info and FAILED as error; OpenRouter and dead APIs stay quiet', () => {
  const rows: ApiAlertStatus[] = [
    { id: 'coinmarketcap', working: true, status: 'OFF', envName: 'COINMARKETCAP_API_KEY', detail: 'OFF: key missing', readAtPt: READ_AT },
    { id: 'cryptocompare', working: true, status: 'FAILED', envName: 'CRYPTOCOMPARE_API_KEY', detail: 'HTTP 401', readAtPt: READ_AT },
    { id: 'openrouter', working: true, status: 'OFF', envName: 'OPENROUTER_API_KEY', detail: 'OFF: key missing', readAtPt: READ_AT },
    { id: 'coingecko', working: false, status: 'FAILED', envName: null, detail: 'dead: refused in live test', readAtPt: READ_AT },
  ];
  const alerts = buildMoneyAlerts(input({ apiRows: rows }));
  assert.deepEqual(
    alerts.map((alert) => [alert.key, alert.level, alert.kind]),
    [
      ['api:cryptocompare:failed', 'error', 'api'],
      ['api:coinmarketcap:off', 'info', 'api'],
    ],
  );
  assert.match(alerts[1]?.fix ?? '', /COINMARKETCAP_API_KEY/);
  assert.match(alerts[0]?.fix ?? '', /never print the key value/);
});

test('alerts sort by level, then expected payout, then key', () => {
  const alerts = sortMoneyAlerts([
    { key: 'z:info', level: 'info', kind: 'price', title: 'i', message: 'm', fix: null, expectedPayoutUsd: null, readAtPt: READ_AT },
    { key: 'b:warn', level: 'warn', kind: 'oracle', title: 'w', message: 'm', fix: null, expectedPayoutUsd: null, readAtPt: READ_AT },
    { key: 'a:warn', level: 'warn', kind: 'oracle', title: 'w', message: 'm', fix: null, expectedPayoutUsd: null, readAtPt: READ_AT },
    { key: 'r:small', level: 'warn', kind: 'route', title: 'r', message: 'm', fix: null, expectedPayoutUsd: 50, readAtPt: READ_AT },
    { key: 'e:error', level: 'error', kind: 'oracle', title: 'e', message: 'm', fix: null, expectedPayoutUsd: null, readAtPt: READ_AT },
  ]);
  assert.deepEqual(
    alerts.map((alert) => alert.key),
    ['e:error', 'r:small', 'a:warn', 'b:warn', 'z:info'],
  );
});

test('MoneyAlertGate suppresses a repeat inside the window, re-alerts after it, and escalates at once', () => {
  const gate = new MoneyAlertGate();
  assert.equal(gate.repeatMs, MONEY_ALERT_REPEAT_MS);
  const warn: MoneyAlert = {
    key: 'oracle:WETH:STALE',
    level: 'warn',
    kind: 'oracle',
    title: 'stale',
    message: 'age above heartbeat',
    fix: 're-read',
    expectedPayoutUsd: null,
    readAtPt: READ_AT,
  };
  const start = 1_800_000_000_000;
  assert.deepEqual(gate.due([warn], start).map((alert) => alert.key), ['oracle:WETH:STALE']);
  assert.deepEqual(gate.due([warn], start + 1000), []);
  assert.deepEqual(gate.due([warn], start + MONEY_ALERT_REPEAT_MS - 1), []);
  assert.equal(gate.sentCount('oracle:WETH:STALE'), 1);

  // Suppressed repeats do not reset the timer.
  assert.deepEqual(gate.due([warn], start + MONEY_ALERT_REPEAT_MS).map((alert) => alert.key), ['oracle:WETH:STALE']);
  assert.equal(gate.sentCount('oracle:WETH:STALE'), 2);
  assert.deepEqual(gate.due([warn], start + MONEY_ALERT_REPEAT_MS + 1), []);

  // Level escalation is due at once, before the window ends.
  const error: MoneyAlert = { ...warn, level: 'error' };
  assert.deepEqual(
    gate.due([error], start + MONEY_ALERT_REPEAT_MS + 1000).map((alert) => alert.level),
    ['error'],
  );
  assert.equal(gate.sentCount('oracle:WETH:STALE'), 3);

  // A lower level after an error does not fire early.
  assert.deepEqual(gate.due([warn], start + MONEY_ALERT_REPEAT_MS + 2000), []);
  assert.equal(gate.size(), 1);
  gate.reset();
  assert.equal(gate.size(), 0);
});

test('MoneyAlertGate rejects a bad repeat window and a bad timestamp', () => {
  assert.throws(() => new MoneyAlertGate(-1), /finite non-negative/);
  assert.throws(() => new MoneyAlertGate(Number.NaN), /finite non-negative/);
  const gate = new MoneyAlertGate();
  assert.throws(() => gate.due([], Number.POSITIVE_INFINITY), /finite timestamp/);
});

test('formatMoneyAlerts prints PT time, level, key, message and fix', () => {
  const alerts = buildMoneyAlerts(input({ routes: [readyRoute({ expectedPayoutUsd: 39, score: null, kind: 'replay', id: 'rep' })] }));
  const text = formatMoneyAlerts(alerts);
  assert.match(text, /^\[2026-12-24 06:50:00 PST\] INFO route:replay:rep — /);
  assert.match(text, /fix: re-read the position and quote/);
});
