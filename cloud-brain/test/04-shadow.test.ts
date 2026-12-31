// PURPOSE: Health 0.90 => close factor 1; debt 1000; 5% bonus = 50; 50 - 2 - 1 = 47.
import assert from 'node:assert/strict';
import test from 'node:test';
import { detectMissedProfit, rankShadow, shadowForSnapshot, shadowProfit, shadowTotalUsd } from '../src/shadow.js';
import { ADDR, ADDR2, snapshot } from './helpers.js';

const DEFAULTS = { gasUsd: 2, flipCostUsd: 1, bonusBps: 10500 };

test('shadow payout is bonus minus gas minus flip, with Aave close factor', () => {
  // health 0.90 => close factor 1; debt 1000; 5% bonus = 50; 50 - 2 - 1 = 47.
  const low = shadowProfit({ address: ADDR, health: 0.9, debtUsd: 1000, bonusBps: 10500, gasUsd: 2, flipCostUsd: 1 });
  assert.equal(low.closeFactor, 1);
  assert.equal(low.debtToCoverUsd, 1000);
  assert.equal(low.grossBonusUsd, 50);
  assert.equal(low.netUsd, 47);

  // health 1.02 => close factor 0.5; 500 * 5% = 25; 25 - 2 - 1 = 22.
  const high = shadowProfit({ address: ADDR, health: 1.02, debtUsd: 1000, bonusBps: 10500, gasUsd: 2, flipCostUsd: 1 });
  assert.equal(high.closeFactor, 0.5);
  assert.equal(high.netUsd, 22);
});

test('negative net payout is kept as a negative number, not clamped to zero', () => {
  const r = shadowProfit({ address: ADDR, health: 0.9, debtUsd: 50, bonusBps: 10500, gasUsd: 10, flipCostUsd: 2 });
  assert.ok(r.netUsd < 0);
  assert.ok(Math.abs(r.netUsd - (2.5 - 10 - 2)) < 1e-9);
});

test('invalid or missing inputs are FAILED, never zero', () => {
  assert.throws(() => shadowProfit({ address: ADDR, health: Number.NaN, debtUsd: 1000, bonusBps: 10500, gasUsd: 2, flipCostUsd: 1 }), /FAILED: shadow profit input health/);
  assert.throws(() => shadowProfit({ address: ADDR, health: 0.9, debtUsd: 1000, bonusBps: 10500, gasUsd: -1, flipCostUsd: 1 }), /FAILED: shadow profit input gasUsd/);

  const snap = snapshot('2026-12-19T00:00:00Z', [
    { address: ADDR, health: 0.95 }, // no debtUsd
    { address: ADDR2, health: 1.06, debtUsd: 1000 }, // above 1.05: skipped
  ]);
  const rows = shadowForSnapshot(snap, DEFAULTS).rows;
  assert.equal(rows.length, 1);
  assert.ok('status' in rows[0] && rows[0].status === 'FAILED');
  assert.match((rows[0] as { error: string }).error, /debtUsd missing/);
});

test('missed profit is logged only when an account crosses 1.00 while unfunded or unwatched', () => {
  const prev = snapshot('2026-12-19T00:00:00Z', [
    { address: ADDR, health: 1.01, debtUsd: 1000 },
    { address: ADDR2, health: 1.02, debtUsd: 2000 },
  ], { keeperFunded: true, watching: true });
  const cur = snapshot('2026-12-19T00:15:00Z', [
    { address: ADDR, health: 0.99, debtUsd: 1000 },
    { address: ADDR2, health: 0.98, debtUsd: 2000 },
  ], { keeperFunded: false, watching: true });

  const missed = detectMissedProfit(prev, cur, DEFAULTS);
  assert.equal(missed.failures.length, 0);
  assert.equal(missed.entries.length, 2);
  assert.equal(missed.entries[0].reason, 'unfunded');
  assert.equal(missed.entries[0].source, 'test-watch');
  assert.equal(missed.entries[0].readAt, cur.readAt);
  assert.ok(Math.abs(missed.entries[0].netUsd - 22) < 1e-9);

  // Funded and watching: no missed entry.
  const funded = detectMissedProfit(prev, cur, DEFAULTS);
  assert.equal(funded.entries.length, 2);
  const notMissed = detectMissedProfit(prev, { ...cur, keeperFunded: true, watching: true }, DEFAULTS);
  assert.equal(notMissed.entries.length, 0);

  // Unwatched: logged.
  const unwatched = detectMissedProfit(prev, { ...cur, keeperFunded: true, watching: false }, DEFAULTS);
  assert.equal(unwatched.entries[0].reason, 'unwatched');

  // Missing debt on a crossing is a loud failure, not zero.
  const missingDebt = detectMissedProfit(prev, snapshot('2026-12-19T00:15:00Z', [{ address: ADDR, health: 0.98 }], { keeperFunded: false }), DEFAULTS);
  assert.equal(missingDebt.entries.length, 0);
  assert.equal(missingDebt.failures.length, 1);
  assert.match(missingDebt.failures[0].error, /FAILED: debtUsd missing/);
});

test('missed ledger ranks biggest payout first and totals with source-carrying entries', () => {
  const prev = snapshot('2026-12-19T00:00:00Z', [
    { address: ADDR, health: 1.01, debtUsd: 100 },
    { address: ADDR2, health: 1.02, debtUsd: 5000 },
  ]);
  const cur = snapshot('2026-12-19T00:15:00Z', [
    { address: ADDR, health: 0.9, debtUsd: 100 },
    { address: ADDR2, health: 0.9, debtUsd: 5000 },
  ], { keeperFunded: false });
  const entries = detectMissedProfit(prev, cur, DEFAULTS).entries;
  const ranked = rankShadow(entries);
  assert.equal(ranked[0].address, ADDR2);
  assert.ok(ranked[0].netUsd > ranked[1].netUsd);
  assert.equal(shadowTotalUsd(entries), Math.round((ranked[0].netUsd + ranked[1].netUsd) * 1e6) / 1e6);
  assert.ok(shadowTotalUsd(entries) > 0);
});
