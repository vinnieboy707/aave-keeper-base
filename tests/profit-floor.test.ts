// PURPOSE: Test file that checks profit floor.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { loadPolicy } from '../src/policy.js';
import {
  DEFAULT_MIN_PROFIT_OVER_GAS_USD,
  gasBudgetUsd,
  MIN_PROFIT_OVER_GAS_RULE,
  profitFloorVerdict,
  requiredNetProfitUsd,
} from '../src/profit-floor.js';

describe('the zero profit line (m321, Chenzo 2026-12-23)', () => {
  it('has no margin above zero: the default is 0 and nothing is required above zero', () => {
    assert.equal(DEFAULT_MIN_PROFIT_OVER_GAS_USD, 0);
    assert.equal(requiredNetProfitUsd(2), 0);
    assert.equal(requiredNetProfitUsd(0), 0);
    assert.equal(requiredNetProfitUsd(2, 0.01), 0, 'a margin argument cannot raise the line above zero');
  });

  it('accepts any net above zero and refuses zero or below', () => {
    const ok = profitFloorVerdict({ netUsd: 0.0001, gasCostUsd: 2 });
    assert.equal(ok.ok, true);
    assert.equal(ok.floorUsd, 0);

    for (const netUsd of [0, -0.0001, -10, Number.NaN]) {
      const refused = profitFloorVerdict({ netUsd, gasCostUsd: 2 });
      assert.equal(refused.ok, false, `net ${String(netUsd)} must be refused`);
      if (!refused.ok) {
        assert.equal(refused.rule, MIN_PROFIT_OVER_GAS_RULE);
        assert.equal(refused.floorUsd, 0);
        assert.match(refused.reason, /zero or below after gas and swap cost/);
      }
    }
  });

  it('a positive margin argument cannot bring a profit floor above zero back', () => {
    const verdict = profitFloorVerdict({ netUsd: 0.0001, gasCostUsd: 100, minProfitOverGasUsd: 5 });
    assert.equal(verdict.ok, true, 'net above zero must clear even when a positive margin is passed');
    assert.equal(verdict.floorUsd, 0);
    assert.equal(requiredNetProfitUsd(100, 5), 0);
  });

  it('gives the fee bid half the net; there is no margin to subtract', () => {
    assert.equal(gasBudgetUsd(2, 0.01), 1);
    assert.equal(gasBudgetUsd(2), 1);
    assert.equal(gasBudgetUsd(0.01, 0.01), 0.005);
    assert.equal(gasBudgetUsd(Number.NaN, 0.01), 0);
  });

  it('refuses invalid inputs instead of treating them as zero', () => {
    assert.throws(() => requiredNetProfitUsd(-1), /finite, non-negative/);
    assert.throws(() => requiredNetProfitUsd(1, Number.NaN), /finite, non-negative/);
    assert.throws(() => gasBudgetUsd(1, -0.01), /finite, non-negative/);
    assert.throws(() => profitFloorVerdict({ netUsd: 1, gasCostUsd: -1 }), /finite, non-negative/);
  });

  it('policy.json ships the zero margin, accepts only 0, and refuses a floor above zero', () => {
    const before = process.env.MIN_PROFIT_OVER_GAS_USD;
    const dir = mkdtempSync(join(tmpdir(), 'profit-floor-zero-'));
    try {
      assert.equal(loadPolicy('policy.json').minProfitOverGasUsd, 0);
      assert.equal(loadPolicy('policy.json').minProfitOverGasUsd, DEFAULT_MIN_PROFIT_OVER_GAS_USD);
      process.env.MIN_PROFIT_OVER_GAS_USD = '0';
      assert.equal(loadPolicy('policy.json').minProfitOverGasUsd, 0);
      process.env.MIN_PROFIT_OVER_GAS_USD = '0.05';
      assert.throws(() => loadPolicy('policy.json'), /profit floor above zero is refused/);
      process.env.MIN_PROFIT_OVER_GAS_USD = '-1';
      assert.throws(() => loadPolicy('policy.json'), /MIN_PROFIT_OVER_GAS_USD must be a number of at least 0/);
      delete process.env.MIN_PROFIT_OVER_GAS_USD;
      const file = join(dir, 'policy.json');
      const policy = JSON.parse(readFileSync('policy.json', 'utf8')) as Record<string, unknown>;
      policy.minProfitOverGasUsd = 0.01;
      writeFileSync(file, JSON.stringify(policy));
      assert.throws(() => loadPolicy(file), /profit floor above zero is refused/);
    } finally {
      if (before === undefined) delete process.env.MIN_PROFIT_OVER_GAS_USD;
      else process.env.MIN_PROFIT_OVER_GAS_USD = before;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
