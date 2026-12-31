// PURPOSE: Test file that checks latency.test for aave-keeper-base.
/**
 * Latency: one sample per send attempt, and the two tails that matter.
 *
 * The p50 is what the keeper usually does. The p95 is what it does on the round
 * it loses, which is why the threshold is applied to the p95.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { latencyVerdict, percentiles, recordSendTiming } from '../src/latency.js';

describe('one send attempt', () => {
  it('records the milliseconds between the block and the acceptance', () => {
    const result = recordSendTiming({ chain: 'arbitrum', blockReceivedAtMs: 1_000, acceptedAtMs: 1_042 });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.sample.ms, 42);
    assert.equal(result.sample.chain, 'arbitrum');
  });

  it('accepts a zero latency, which is a real reading', () => {
    const result = recordSendTiming({ chain: 'base', blockReceivedAtMs: 5, acceptedAtMs: 5 });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.sample.ms, 0);
  });

  it('refuses a missing timestamp instead of recording a zero', () => {
    for (const bad of [
      { chain: 'base' as const, blockReceivedAtMs: 0, acceptedAtMs: 10 },
      { chain: 'base' as const, blockReceivedAtMs: Number.NaN, acceptedAtMs: 10 },
      { chain: 'base' as const, blockReceivedAtMs: 10, acceptedAtMs: 0 },
    ]) {
      const result = recordSendTiming(bad);
      assert.equal(result.ok, false);
      if (result.ok) return;
      assert.equal(result.refusal, 'missing_timestamp');
    }
  });

  it('refuses a sample whose clock stepped backwards', () => {
    const result = recordSendTiming({ chain: 'arbitrum', blockReceivedAtMs: 2_000, acceptedAtMs: 1_990 });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.refusal, 'clock_went_backwards');
    assert.match(result.reason, /10 ms before its block/);
  });
});

describe('percentiles', () => {
  it('interpolates p50 and p95 over a known range', () => {
    const values = Array.from({ length: 100 }, (_unused, index) => index + 1);
    const stats = percentiles(values);
    assert.equal(stats.n, 100);
    assert.equal(stats.p50, 50.5);
    assert.ok(Math.abs((stats.p95 ?? 0) - 95.05) < 1e-9);
    assert.equal(stats.min, 1);
    assert.equal(stats.max, 100);
  });

  it('does not mutate its input', () => {
    const values = [3, 1, 2];
    percentiles(values);
    assert.deepEqual(values, [3, 1, 2]);
  });

  it('reports nothing for no samples', () => {
    assert.deepEqual(percentiles([]), { n: 0, p50: null, p95: null, min: null, max: null });
  });
});

describe('the threshold', () => {
  it('passes when the slow fifth is still inside the round', () => {
    const verdict = latencyVerdict([40, 42, 44, 46, 48], 125);
    assert.equal(verdict.ok, true);
    assert.match(verdict.reason, /inside the 125 ms unit/);
  });

  it('fails when the slow fifth is over it, and names the fraction', () => {
    const verdict = latencyVerdict([40, 40, 40, 40, 300], 125);
    assert.equal(verdict.ok, false);
    assert.match(verdict.reason, /one send in twenty arrives late/);
  });

  it('is not ok with no samples', () => {
    const verdict = latencyVerdict([], 125);
    assert.equal(verdict.ok, false);
    assert.match(verdict.reason, /no samples/);
  });
});
