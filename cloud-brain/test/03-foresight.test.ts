// PURPOSE: 03 foresight.test module or file in aave-keeper-base.
import assert from 'node:assert/strict';
import test from 'node:test';
import { applyForesight, makePredictions, predictionStats, ratesPerHour, scorePredictions } from '../src/foresight.js';
import { ADDR, snapshot } from './helpers.js';

const T0 = '2026-12-19T00:00:00.000Z';
const T1 = '2026-12-19T01:00:00.000Z';
const T2 = '2026-12-19T02:00:00.000Z';

test('a first watch read makes no predictions (no rate yet, never a guess)', () => {
  const cur = snapshot(T0, [{ address: ADDR, health: 1.04, debtUsd: 1000 }]);
  assert.equal(ratesPerHour(null, cur).size, 0);
  assert.deepEqual(makePredictions(null, cur), []);
});

test('rate of change and crossing clock time are exact', () => {
  const prev = snapshot(T0, [{ address: ADDR, health: 1.04, debtUsd: 1000 }]);
  const cur = snapshot(T1, [{ address: ADDR, health: 1.01, debtUsd: 1000 }]);
  const rates = ratesPerHour(prev, cur);
  assert.ok(Math.abs(rates.get(ADDR)! - -0.03) < 1e-12);
  const preds = makePredictions(prev, cur);
  assert.equal(preds.length, 1);
  assert.equal(preds[0].status, 'open');
  // 1.01 at T1, falling 0.03/h => crosses 1.00 one third of an hour later, at 01:20Z.
  assert.equal(preds[0].predictedCrossAt, '2026-12-19T01:20:00.000Z');
  assert.ok(Math.abs(preds[0].ratePerHour - -0.03) < 1e-12);
  assert.equal(preds[0].source, 'test-watch');
  assert.equal(preds[0].readAt, T1);
});

test('a healthy or rising account gets no crossing prediction and is not guessed', () => {
  const prev = snapshot(T0, [{ address: ADDR, health: 1.02 }]);
  const cur = snapshot(T1, [{ address: ADDR, health: 1.05 }]);
  const preds = makePredictions(prev, cur);
  assert.equal(preds[0].predictedCrossAt, null);
  assert.equal(preds[0].status, 'void');
});

test('predictions are scored: hit with signed error minutes, missed when time passes, void when account leaves', () => {
  const prev = snapshot(T0, [{ address: ADDR, health: 1.04, debtUsd: 1000 }]);
  const atT1 = snapshot(T1, [{ address: ADDR, health: 1.02, debtUsd: 1000 }]);
  const preds = makePredictions(prev, atT1);
  assert.equal(preds[0].predictedCrossAt, '2026-12-19T02:00:00.000Z');

  // Crosses 30 minutes early: hit with error -30 minutes.
  const crossed = snapshot('2026-12-19T01:30:00.000Z', [{ address: ADDR, health: 0.99, debtUsd: 1000 }]);
  const hit = scorePredictions(preds, crossed);
  assert.equal(hit.scored[0].status, 'hit');
  assert.equal(hit.scored[0].actualCrossAt, '2026-12-19T01:30:00.000Z');
  assert.ok(Math.abs((hit.scored[0].errorMinutes ?? 0) - -30) < 1e-9);

  // Still above 1.00 well after predicted time (03:00Z vs predicted 02:00Z): missed.
  const late = snapshot('2026-12-19T03:00:00.000Z', [{ address: ADDR, health: 1.01, debtUsd: 1000 }]);
  const missed = scorePredictions(preds, late);
  assert.equal(missed.scored[0].status, 'missed');
  assert.equal(missed.scored[0].actualCrossAt, null);

  // Before predicted time: stays open.
  const early = snapshot('2026-12-19T01:45:00.000Z', [{ address: ADDR, health: 1.01, debtUsd: 1000 }]);
  assert.equal(scorePredictions(preds, early).scored[0].status, 'open');

  // Account absent after grace: void.
  const gone = snapshot('2026-12-19T03:00:00.000Z', [{ address: '0x00000000000000000000000000000000000000c3', health: 2 }]);
  assert.equal(scorePredictions(preds, gone).scored[0].status, 'void');
});

test('store and score across ticks; stats carry source and read time', () => {
  const prev = snapshot(T0, [{ address: ADDR, health: 1.04, debtUsd: 1000 }]);
  const atT1 = snapshot(T1, [{ address: ADDR, health: 1.02, debtUsd: 1000 }]);
  const atT2 = snapshot('2026-12-19T01:45:00.000Z', [{ address: ADDR, health: 0.97, debtUsd: 1000 }]);
  const first = applyForesight([], prev, atT1);
  assert.equal(first.made, 1);
  assert.equal(first.predictions.length, 1);
  const second = applyForesight(first.predictions, atT1, atT2);
  const stored = second.predictions.find((p) => p.madeAt === T1)!;
  assert.equal(stored.status, 'hit');
  const stats = predictionStats(second.predictions, 'test-watch', T2);
  assert.equal(stats.hit, 1);
  assert.equal(stats.hitRate, 1);
  assert.equal(stats.source, 'test-watch');
  assert.equal(stats.readAt, T2);
});
