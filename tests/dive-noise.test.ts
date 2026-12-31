// PURPOSE: Test file that checks dive noise.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DIVE_MIN_SAMPLES,
  DIVE_NOISE_MULTIPLIER,
  appendHealthSample,
  evaluateDiveNoise,
  type HealthSample,
} from '../src/dive-noise.js';

const RAW = 10n ** 18n;
const T0 = Date.UTC(2026, 11, 27, 0, 0, 0);
const HOUR = 3_600_000;

function raw(health: string): bigint {
  const [whole, fraction = ''] = health.split('.');
  return BigInt(whole ?? '0') * RAW + BigInt((fraction + '0'.repeat(18)).slice(0, 18));
}

test('a flat account needs four good samples and fires only when the newest drop beats 3x its own earlier wobble', () => {
  assert.equal(DIVE_MIN_SAMPLES, 4);
  assert.equal(DIVE_NOISE_MULTIPLIER, 3n);
  const three: HealthSample[] = [0, 1, 2].map((i) => ({ healthRaw: raw('1.010'), atMs: T0 + i * HOUR }));
  assert.equal(evaluateDiveNoise(three).ready, false, 'three samples have no noise estimate');
  const flat: HealthSample[] = [0, 1, 2, 3].map((i) => ({ healthRaw: raw('1.010'), atMs: T0 + i * HOUR }));
  assert.equal(evaluateDiveNoise(flat).diving, false, 'a flat line is not a dive');

  // Earlier wobble: +0.001 and -0.001 per hour => noise 0.001 raw/h.
  const wobble: HealthSample[] = [
    { healthRaw: raw('1.010'), atMs: T0 },
    { healthRaw: raw('1.011'), atMs: T0 + HOUR },
    { healthRaw: raw('1.010'), atMs: T0 + 2 * HOUR },
  ];
  const smallDrop = evaluateDiveNoise([...wobble, { healthRaw: raw('1.009'), atMs: T0 + 3 * HOUR }]);
  assert.equal(smallDrop.ready, true);
  assert.equal(smallDrop.noiseRawPerHour, raw('0.001'));
  assert.equal(smallDrop.thresholdRawPerHour, raw('0.003'));
  assert.equal(smallDrop.diving, false, 'a drop of 0.001/h is inside 3x the account noise of 0.001/h');
  const equalToThreshold = evaluateDiveNoise([...wobble, { healthRaw: raw('1.007'), atMs: T0 + 3 * HOUR }]);
  assert.equal(equalToThreshold.diving, false, 'exactly 3x noise does not fire; the rule is strict');
  const realDive = evaluateDiveNoise([...wobble, { healthRaw: raw('1.006'), atMs: T0 + 3 * HOUR }]);
  assert.equal(realDive.diving, true, 'a drop of 0.004/h beats 3x noise of 0.001/h');
  assert.equal(realDive.dropRateRawPerHour, raw('0.004'));
  assert.match(realDive.reason, /exceeds 3x own noise/);
});

test('a noisy account is not falsely alerted while a calm account with the same drop is', () => {
  const noisy: HealthSample[] = [
    { healthRaw: raw('1.020'), atMs: T0 },
    { healthRaw: raw('1.026'), atMs: T0 + HOUR },
    { healthRaw: raw('1.020'), atMs: T0 + 2 * HOUR },
    { healthRaw: raw('1.014'), atMs: T0 + 3 * HOUR },
  ];
  const calm: HealthSample[] = [
    { healthRaw: raw('1.020'), atMs: T0 },
    { healthRaw: raw('1.020'), atMs: T0 + HOUR },
    { healthRaw: raw('1.020'), atMs: T0 + 2 * HOUR },
    { healthRaw: raw('1.014'), atMs: T0 + 3 * HOUR },
  ];
  const noisyResult = evaluateDiveNoise(noisy);
  assert.equal(noisyResult.noiseRawPerHour, raw('0.006'));
  assert.equal(noisyResult.diving, false, '0.006/h drop is not above 3x the account own 0.006/h noise');
  const calmResult = evaluateDiveNoise(calm);
  assert.equal(calmResult.noiseRawPerHour, 0n);
  assert.equal(calmResult.diving, true, 'the same drop on a quiet account fires');
});

test('history is capped at the last eight good samples, rejects time reversal, and never turns a bad value into zero', () => {
  let history: HealthSample[] | undefined;
  for (let i = 0; i < 10; i += 1) {
    history = appendHealthSample(history, { healthRaw: raw('1.020'), atMs: T0 + i * HOUR });
  }
  assert.equal(history?.length, 8);
  assert.equal(history?.[0]?.atMs, T0 + 2 * HOUR);
  assert.throws(() => appendHealthSample(history, { healthRaw: raw('1.010'), atMs: T0 + 8 * HOUR }), /later/);
  assert.throws(() => evaluateDiveNoise([
    { healthRaw: '-1', atMs: T0 },
    { healthRaw: raw('1.020'), atMs: T0 + HOUR },
    { healthRaw: raw('1.020'), atMs: T0 + 2 * HOUR },
    { healthRaw: raw('1.020'), atMs: T0 + 3 * HOUR },
  ]), /non-negative/);
});
