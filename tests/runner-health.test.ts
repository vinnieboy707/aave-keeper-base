// PURPOSE: Test file that checks runner health.test for aave-keeper-base.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_HURTING_LOSS_SHARE, evaluateRunnerHealth } from '../src/runner-health.js';

test('alive needs positive window net, losses below the hurting share and gas for one more try', () => {
  const health = evaluateRunnerHealth({ windowNetUsd: 12, walletBalanceUsd: 500, gasPerAttemptUsd: 2 });
  assert.equal(health.state, 'alive');
  assert.equal(health.canAttempt, true);
  assert.equal(health.mustStop, false);
  assert.equal(health.reportToChenzo, false);
  assert.equal(health.lossUsd, 0);
});

test('hurting starts when the window net is not positive or losses reach the hurting share', () => {
  const zero = evaluateRunnerHealth({ windowNetUsd: 0, walletBalanceUsd: 500, gasPerAttemptUsd: 2 });
  assert.equal(zero.state, 'hurting');
  assert.equal(zero.canAttempt, true);
  assert.equal(zero.reportToChenzo, false);
  const positive = evaluateRunnerHealth({ windowNetUsd: 10, walletBalanceUsd: 500, gasPerAttemptUsd: 2, hurtingLossShare: 0.2 });
  assert.equal(positive.state, 'alive');
  assert.equal(positive.lossShare, 0);
  const lossShare = evaluateRunnerHealth({ windowNetUsd: -100, walletBalanceUsd: 500, gasPerAttemptUsd: 2, hurtingLossShare: 0.2 });
  assert.equal(lossShare.state, 'hurting');
  assert.equal(lossShare.lossUsd, 100);
  assert.equal(lossShare.lossShare, 0.2);
  assert.equal(lossShare.canAttempt, true);
  assert.equal(DEFAULT_HURTING_LOSS_SHARE, 0.2);
});

test('dead starts when the wallet is zero or cannot pay gas for one more attempt, and reports to Chenzo', () => {
  const zero = evaluateRunnerHealth({ windowNetUsd: 50, walletBalanceUsd: 0, gasPerAttemptUsd: 1 });
  assert.equal(zero.state, 'dead');
  assert.equal(zero.mustStop, true);
  assert.equal(zero.reportToChenzo, true);
  assert.equal(zero.canAttempt, false);
  const belowGas = evaluateRunnerHealth({ windowNetUsd: 50, walletBalanceUsd: 0.5, gasPerAttemptUsd: 1 });
  assert.equal(belowGas.state, 'dead');
  assert.match(belowGas.reason, /cannot pay gas/);
  const exactlyGas = evaluateRunnerHealth({ windowNetUsd: 50, walletBalanceUsd: 1, gasPerAttemptUsd: 1 });
  assert.notEqual(exactlyGas.state, 'dead', 'a wallet that can pay exactly one more attempt is not dead');
});

test('health refuses non-finite, negative or out-of-range numbers instead of treating them as zero', () => {
  assert.throws(() => evaluateRunnerHealth({ windowNetUsd: Number.NaN, walletBalanceUsd: 10, gasPerAttemptUsd: 1 }), /finite/);
  assert.throws(() => evaluateRunnerHealth({ windowNetUsd: 0, walletBalanceUsd: -1, gasPerAttemptUsd: 1 }), /negative/);
  assert.throws(() => evaluateRunnerHealth({ windowNetUsd: 0, walletBalanceUsd: 10, gasPerAttemptUsd: Number.POSITIVE_INFINITY }), /finite/);
  assert.throws(() => evaluateRunnerHealth({ windowNetUsd: 0, walletBalanceUsd: 10, gasPerAttemptUsd: 1, hurtingLossShare: 0 }), /hurtingLossShare/);
  assert.throws(() => evaluateRunnerHealth({ windowNetUsd: 0, walletBalanceUsd: 10, gasPerAttemptUsd: 1, hurtingLossShare: 2 }), /hurtingLossShare/);
});
