// PURPOSE: Test file that checks tuning.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TUNABLES, applyTuning, checkTuning, isTunable } from '../src/tuning.js';

const BASE = { POLL_MS: 100, SWEEP_MS: 15_000, HOT_HEALTH_FACTOR: 1.05, HOT_MAX: 64, ARM_TTL_MS: 1_200 };

test('every knob declares a real bound and a positive step', () => {
  for (const [name, spec] of Object.entries(TUNABLES)) {
    assert.ok(Number.isFinite(spec.min) && Number.isFinite(spec.max), `${name} has non-finite bounds`);
    assert.ok(spec.min < spec.max, `${name} has an empty range`);
    assert.ok(spec.step > 0, `${name} has a non-positive step`);
    assert.ok(spec.what.length > 5, `${name} does not say what it does`);
  }
});

test('no money parameter is addressable', () => {
  for (const name of ['minProfitOverGasUsd', 'maxDailyGasUsd', 'maxDebtToCoverUsd', 'tipShareBps', 'maxGasPriceGwei']) {
    assert.equal(isTunable(name), false);
    assert.match(checkTuning(name, 1).reason ?? '', /money parameters are never adjustable/);
  }
});

test('a value outside the bound is refused, not clamped', () => {
  assert.equal(checkTuning('POLL_MS', 99).ok, false);
  assert.equal(checkTuning('POLL_MS', 1_001).ok, false);
  assert.equal(checkTuning('POLL_MS', 100).ok, true);
  assert.equal(checkTuning('HOT_HEALTH_FACTOR', 1.11).ok, false);
  assert.equal(checkTuning('POLL_MS', Number.NaN).ok, false);
  assert.equal(checkTuning('POLL_MS', '250').ok, false);
});

test('applyTuning applies the file and reports exactly what changed', () => {
  const tuned = applyTuning(BASE, { POLL_MS: 200, HOT_MAX: 128 });
  assert.equal(tuned.values.POLL_MS, 200);
  assert.equal(tuned.values.HOT_MAX, 128);
  assert.equal(tuned.values.SWEEP_MS, 15_000);
  assert.deepEqual(tuned.applied, [
    { knob: 'POLL_MS', value: 200 },
    { knob: 'HOT_MAX', value: 128 },
  ]);
  assert.deepEqual(applyTuning(BASE, undefined).applied, []);
});

test('one bad key refuses the whole file instead of applying the valid half', () => {
  assert.throws(() => applyTuning(BASE, { POLL_MS: 200, maxDailyGasUsd: 1 }), /money parameters are never adjustable/);
  assert.throws(() => applyTuning(BASE, { POLL_MS: 5_000 }), /between 100 and 1000/);
  assert.throws(() => applyTuning(BASE, [1, 2]), /must be a JSON object/);
});
