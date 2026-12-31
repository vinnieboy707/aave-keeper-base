// PURPOSE: Test file that checks decisions.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DecisionThrottle } from '../src/decisions.js';

const USER = '0x10dB61129e4F3D173Ad9212295C73B6940493b24';
const OTHER = '0x3480b0d7Bc424B95711E1C50bc1b9c8c055478d0';
const WINDOW = 300_000;

test('logs the first decision for a position', () => {
  const throttle = new DecisionThrottle(WINDOW);
  assert.equal(throttle.shouldLog(USER, 'candidate', 'allowed', 0), true);
});

test('suppresses the same position and decision inside the repeat window', () => {
  const throttle = new DecisionThrottle(WINDOW);
  assert.equal(throttle.shouldLog(USER, 'skip', 'maxGasPriceGwei', 0), true);
  // The hot tick re-reads this position every 500ms; none of it is news.
  for (let t = 500; t < WINDOW; t += 500) {
    assert.equal(throttle.shouldLog(USER, 'skip', 'maxGasPriceGwei', t), false, `logged again at ${t}ms`);
  }
});

test('a different rule is logged immediately', () => {
  const throttle = new DecisionThrottle(WINDOW);
  assert.equal(throttle.shouldLog(USER, 'skip', 'maxGasPriceGwei', 0), true);
  // Gas falls below the ceiling, so the rejection reason changes; that is news.
  assert.equal(throttle.shouldLog(USER, 'skip', 'maxHealthFactor', 500), true);
});

test('a different position is logged immediately', () => {
  const throttle = new DecisionThrottle(WINDOW);
  assert.equal(throttle.shouldLog(USER, 'candidate', 'allowed', 0), true);
  assert.equal(throttle.shouldLog(OTHER, 'candidate', 'allowed', 500), true);
});

test('candidate and skip are separate decisions for the same position', () => {
  const throttle = new DecisionThrottle(WINDOW);
  assert.equal(throttle.shouldLog(USER, 'skip', 'maxHealthFactor', 0), true);
  assert.equal(throttle.shouldLog(USER, 'candidate', 'allowed', 500), true);
});

test('the decision is logged again after the repeat window', () => {
  const throttle = new DecisionThrottle(WINDOW);
  assert.equal(throttle.shouldLog(USER, 'candidate', 'allowed', 0), true);
  assert.equal(throttle.shouldLog(USER, 'candidate', 'allowed', WINDOW - 1), false);
  assert.equal(throttle.shouldLog(USER, 'candidate', 'allowed', WINDOW), true);
  assert.equal(throttle.shouldLog(USER, 'candidate', 'allowed', WINDOW + 500), false);
});

test('forgetting a healthy position makes its next appearance news', () => {
  const throttle = new DecisionThrottle(WINDOW);
  assert.equal(throttle.shouldLog(USER, 'candidate', 'allowed', 0), true);
  throttle.forget(USER);
  assert.equal(throttle.shouldLog(USER, 'candidate', 'allowed', 500), true);
  // Forget only clears that position.
  assert.equal(throttle.shouldLog(OTHER, 'candidate', 'allowed', 500), true);
  throttle.forget(USER);
  assert.equal(throttle.shouldLog(OTHER, 'candidate', 'allowed', 600), false);
});

test('a 500ms tick storm writes one audit line per position and decision', () => {
  const throttle = new DecisionThrottle(WINDOW);
  const positions = Array.from({ length: 10 }, (_, i) => `0x${(i + 1).toString(16).padStart(40, '0')}`);
  const lines: string[] = [];

  // Exactly what the keeper does per position per tick: one shouldLog call for
  // the candidate/skip decision, and an audit append only when it returns true.
  for (let t = 0; t < 60_000; t += 500) {
    for (const user of positions) {
      if (throttle.shouldLog(user, 'candidate', 'allowed', t)) lines.push(`candidate:${user}`);
      if (throttle.shouldLog(user, 'skip', 'minProfitOverGasUsd', t)) lines.push(`skip:${user}`);
    }
  }

  // 120 ticks x 10 positions x 2 decisions = 2,400 audit writes without a
  // throttle; a one-minute window inside the repeat period yields 20.
  assert.equal(lines.length, 20, `tick storm wrote ${lines.length} audit lines`);
  assert.equal(lines.filter((line) => line.startsWith('candidate:')).length, 10);
  assert.equal(lines.filter((line) => line.startsWith('skip:')).length, 10);
});

test('a position held liquidatable for a day writes hundreds of lines, not 172,800', () => {
  const throttle = new DecisionThrottle(WINDOW);
  let lines = 0;
  // 24h at the 500ms hot tick.
  for (let t = 0; t < 86_400_000; t += 500) {
    if (throttle.shouldLog(USER, 'candidate', 'allowed', t)) lines += 1;
  }
  assert.ok(lines >= 288, `expected a periodic reminder, got ${lines}`);
  assert.ok(lines <= 289, `one position flooded the log with ${lines} lines`);
});
