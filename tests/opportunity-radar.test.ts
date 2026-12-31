// PURPOSE: Test file that checks opportunity radar.test for aave-keeper-base.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAlertText,
  computeTimeToLine,
  countBorrowableLenders,
  dedupeAlerts,
  evaluateFailedRead,
  evaluateLiquidationAlert,
  evaluateOracleGap,
  evaluateRouteAlert,
  evaluateRouteNetForLender,
  round,
  summariseCoverage,
  type AlertCandidate,
  type RadarLenderRow,
} from '../src/opportunity-radar.js';

const at = '2026-12-26 08:57:00 PST';

test('oracle gap fires at the first crossed level and names direction', () => {
  const r = evaluateOracleGap({
    chain: 'ethereum', collateralSymbol: 'weETH', oraclePriceUsd: 100, marketPriceUsd: 99.85,
    levelsBps: [5, 10, 25, 50], readAtPt: at, source: 'test oracle and market read',
  });
  assert.equal(r.status, 'OK');
  assert.equal(r.gapBps, -15);
  assert.equal(r.levelBps, 10);
  assert.equal(r.direction, 'market_below_oracle');
  assert.equal(r.alert?.rule, 'oracle_market_gap');
  assert.match(r.alert?.text ?? '', /ethereum/);
  assert.match(r.alert?.text ?? '', /weETH/);
});

test('oracle gap pays no alert below the smallest level', () => {
  const r = evaluateOracleGap({
    chain: 'base', collateralSymbol: 'WETH', oraclePriceUsd: 100, marketPriceUsd: 99.99,
    levelsBps: [5, 10, 25], readAtPt: at, source: 'test oracle and market read',
  });
  assert.equal(r.status, 'OK');
  assert.equal(r.levelBps, null);
  assert.equal(r.alert, null);
});

test('oracle gap is FAILED when either price is missing or zero, never a zero gap', () => {
  const r = evaluateOracleGap({
    chain: 'ethereum', collateralSymbol: 'wstETH', oraclePriceUsd: 0, marketPriceUsd: 99.9,
    levelsBps: [5, 10], readAtPt: at, source: 'test oracle and market read',
  });
  assert.equal(r.status, 'FAILED');
  assert.equal(r.gapBps, null);
  assert.match(r.reason ?? '', /oracle/i);
  assert.equal(r.alert?.rule, 'failed_read');
});

test('first-time near line account gets its own rule and never the previously-liquidated rule', () => {
  const a = evaluateLiquidationAlert({
    chain: 'ethereum', address: '0xabc', healthFactor: 1.012, debtUsd: 12000, liquidatedBefore: false,
    nearLineMax: 1.05, readAtPt: at, source: 'health sweep', oneThingToCapture: 'sign liquidation on the best-bonus collateral',
  });
  assert.equal(a?.rule, 'liquidation_near_line_first_time');
  assert.equal(a?.numbers.liquidatedBefore, false);
  assert.equal(a?.numbers.healthFactor, 1.012);
});

test('previously partly liquidated account still owing debt gets the separate rule', () => {
  const a = evaluateLiquidationAlert({
    chain: 'ethereum', address: '0xdef', healthFactor: 1.003, debtUsd: 50000, liquidatedBefore: true,
    nearLineMax: 1.05, readAtPt: at, source: 'liquidation history', oneThingToCapture: 'sign liquidation while it still owes debt',
  });
  assert.equal(a?.rule, 'liquidation_near_line_previously_liquidated');
  assert.equal(a?.numbers.liquidatedBefore, true);
});

test('below-line account alerts and zero-debt or far account does not', () => {
  const below = evaluateLiquidationAlert({
    chain: 'base', address: '0x111', healthFactor: 0.98, debtUsd: 900, liquidatedBefore: false,
    nearLineMax: 1.05, readAtPt: at, source: 'health sweep', oneThingToCapture: 'sign liquidation now',
  });
  assert.equal(below?.rule, 'liquidation_below_line');
  const far = evaluateLiquidationAlert({
    chain: 'base', address: '0x222', healthFactor: 1.2, debtUsd: 900, liquidatedBefore: false,
    nearLineMax: 1.05, readAtPt: at, source: 'health sweep', oneThingToCapture: 'sign liquidation',
  });
  assert.equal(far, null);
  const noDebt = evaluateLiquidationAlert({
    chain: 'base', address: '0x333', healthFactor: 0.9, debtUsd: 0, liquidatedBefore: false,
    nearLineMax: 1.05, readAtPt: at, source: 'health sweep', oneThingToCapture: 'sign liquidation',
  });
  assert.equal(noDebt, null);
});

test('true route net subtracts every lender fee and only positive net above floor alerts', () => {
  const cheap = evaluateRouteNetForLender({
    chain: 'ethereum', pair: 'WETH/USDC', sizeId: '$10,000 USDC', sizeValueUsd: 10000,
    netBeforeLenderFeeUsd: 10, lenderId: 2, lenderName: 'Balancer V2 Vault', lenderFeeBps: 0,
    floorUsd: 1, grossGapBps: 120, previousGrossGapBps: 115, formingMoveBps: 25,
    readAtPt: at, source: 'live quote', oneThingToCapture: 'sign the two-leg route',
  });
  assert.equal(cheap.netUsd, 10);
  assert.equal(cheap.alert?.rule, 'route_net_positive');
  const costly = evaluateRouteNetForLender({
    chain: 'ethereum', pair: 'WETH/USDC', sizeId: '$10,000 USDC', sizeValueUsd: 10000,
    netBeforeLenderFeeUsd: 10, lenderId: 1, lenderName: 'Aave V3 Pool', lenderFeeBps: 5,
    floorUsd: 1, grossGapBps: 120, previousGrossGapBps: 115, formingMoveBps: 25,
    readAtPt: at, source: 'live quote', oneThingToCapture: 'sign the two-leg route',
  });
  assert.equal(costly.netUsd, 5);
  assert.equal(costly.alert?.rule, 'route_net_positive');
  const zero = evaluateRouteNetForLender({
    chain: 'ethereum', pair: 'WETH/USDC', sizeId: '$10,000 USDC', sizeValueUsd: 10000,
    netBeforeLenderFeeUsd: 10, lenderId: 18, lenderName: 'Expensive lender', lenderFeeBps: 10,
    floorUsd: 1, grossGapBps: 120, previousGrossGapBps: 115, formingMoveBps: 25,
    readAtPt: at, source: 'live quote', oneThingToCapture: 'sign the two-leg route',
  });
  assert.equal(zero.netUsd, 0);
  assert.equal(zero.alert, null);
});

test('a gap forming toward profit fires before the route is positive', () => {
  const r = evaluateRouteAlert({
    chain: 'base', pair: 'WETH/USDC', sizeId: '1 WETH', sizeValueUsd: 1560,
    netUsd: -2.5, grossGapBps: -10, previousGrossGapBps: -50, formingMoveBps: 25, floorUsd: 1,
    readAtPt: at, source: 'live quote', oneThingToCapture: 'watch the route and sign when net clears the floor',
  });
  assert.equal(r?.rule, 'route_gap_forming');
  assert.match(r?.text ?? '', /-50\.00 bps to -10\.00 bps/);
  const away = evaluateRouteAlert({
    chain: 'base', pair: 'WETH/USDC', sizeId: '1 WETH', sizeValueUsd: 1560,
    netUsd: -2.5, grossGapBps: -60, previousGrossGapBps: -10, formingMoveBps: 25, floorUsd: 1,
    readAtPt: at, source: 'live quote', oneThingToCapture: 'watch the route',
  });
  assert.equal(away, null);
});

test('a failed read always creates a FAILED alert and is never silent', () => {
  const a = evaluateFailedRead({
    chain: 'base', subject: 'route WETH/USDC', what: 'eth_getLogs', reason: 'HTTP 429 rate limit',
    readAtPt: at, source: 'base.drpc.org', oneThingToCapture: 'rerun on the next host after cooldown',
  });
  assert.equal(a.rule, 'failed_read');
  assert.equal(a.severity, 'alert');
  assert.match(a.text, /FAILED/);
  assert.match(a.text, /HTTP 429/);
});

test('dedupe keeps one record per dedupe key', () => {
  const base: AlertCandidate = {
    rule: 'oracle_market_gap', severity: 'alert', dedupeKey: 'oracle:ethereum:weETH:10:2026-12-26',
    chain: 'ethereum', subject: 'weETH oracle gap', numbers: {}, readAtPt: at, source: 'test',
    oneThingToCapture: 'sign liquidation', text: 'first',
  };
  const merged = dedupeAlerts([base], [base, { ...base, text: 'second' }]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0]?.text, 'first');
});

test('time to 1.00 comes from real health change, never a flat or failed account', () => {
  const t = computeTimeToLine({ healthStart: 1.02, healthNow: 1.01, windowHours: 2 });
  assert.equal(t.status, 'OK');
  assert.equal(t.fallPerHour, 0.005);
  assert.equal(t.etaHours, 2);
  const flat = computeTimeToLine({ healthStart: 1.01, healthNow: 1.01, windowHours: 2 });
  assert.equal(flat.status, 'NOT_FALLING');
  assert.equal(flat.etaHours, null);
  const bad = computeTimeToLine({ healthStart: null, healthNow: 1.01, windowHours: 2 });
  assert.equal(bad.status, 'FAILED');
  assert.equal(bad.etaHours, null);
});

test('alert text carries subject, chain, numbers, California time and the one thing to capture', () => {
  const a = evaluateLiquidationAlert({
    chain: 'ethereum', address: '0xabc', healthFactor: 1.012, debtUsd: 12000, liquidatedBefore: false,
    nearLineMax: 1.05, readAtPt: at, source: 'health sweep', oneThingToCapture: 'sign liquidation on the best-bonus collateral',
  });
  assert.ok(a);
  const text = buildAlertText(a);
  assert.match(text, /0xabc/);
  assert.match(text, /ethereum/);
  assert.match(text, /2026-12-26 08:57:00 PST/);
  assert.match(text, /one thing to capture: sign liquidation on the best-bonus collateral/);
});

test('borrowable lender count requires a live chain and a one-transaction callback', () => {
  const rows: RadarLenderRow[] = [
    { providerId: 1, name: 'A', status: 'OK', canBorrowToday: true },
    { providerId: 5, name: 'B', status: 'OK', canBorrowToday: false },
    { providerId: 7, name: 'C', status: 'FAILED', canBorrowToday: false },
  ];
  assert.equal(countBorrowableLenders(rows), 1);
});

test('coverage summary counts seen against not seen and keeps FAILED separate', () => {
  const s = summariseCoverage([
    { id: 'ethereum', status: 'covered' },
    { id: 'optimism', status: 'not_wired' },
    { id: 'polygon', status: 'FAILED' },
    { id: 'solana', status: 'partial' },
  ]);
  assert.equal(s.total, 4);
  assert.equal(s.seen, 2);
  assert.equal(s.notSeen, 1);
  assert.equal(s.failed, 1);
});

test('round keeps the requested decimal places', () => {
  assert.equal(round(1.23456789, 4), 1.2346);
  assert.equal(round(1.23456789), 1.234568);
});
