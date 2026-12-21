import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadPolicy } from '../src/policy.js';
import {
  DEFAULT_MIN_PROFIT_OVER_GAS_USD,
  gasBudgetUsd,
  MIN_PROFIT_OVER_GAS_RULE,
  profitFloorVerdict,
  requiredNetProfitUsd,
} from '../src/profit-floor.js';

describe('the dollar profit floor', () => {
  it('defaults to one cent over gas', () => {
    assert.equal(DEFAULT_MIN_PROFIT_OVER_GAS_USD, 0.01);
    assert.equal(requiredNetProfitUsd(2), 2.01);
    assert.equal(requiredNetProfitUsd(0), 0.01);
  });

  it('accepts a net equal to gas plus one cent and refuses one cent less', () => {
    const ok = profitFloorVerdict({ netUsd: 2.01, gasCostUsd: 2 });
    assert.equal(ok.ok, true);
    assert.equal(ok.floorUsd, 2.01);

    const refused = profitFloorVerdict({ netUsd: 2.0099, gasCostUsd: 2 });
    assert.equal(refused.ok, false);
    if (!refused.ok) {
      assert.equal(refused.rule, MIN_PROFIT_OVER_GAS_RULE);
      assert.match(refused.reason, /below the profit floor 2\.01 USD/);
    }
  });

  it('refuses a floor set above gas + $0.01 when the net is only gas + $0.01', () => {
    const verdict = profitFloorVerdict({ netUsd: 2.01, gasCostUsd: 2, minProfitOverGasUsd: 0.02 });
    assert.equal(verdict.ok, false);
    assert.equal(verdict.floorUsd, 2.02);
  });

  it('refuses a net below gas + $0.01 and names the gas, margin and floor', () => {
    const verdict = profitFloorVerdict({ netUsd: 2.5, gasCostUsd: 2.5, minProfitOverGasUsd: 0.01 });
    assert.equal(verdict.ok, false);
    if (!verdict.ok) {
      assert.match(verdict.reason, /net 2\.50 USD below the profit floor 2\.51 USD/);
      assert.match(verdict.reason, /gas 2\.50 USD \+ minProfitOverGasUsd 0\.01 USD/);
    }
  });

  it('gives the fee bid half the money left above the margin', () => {
    assert.equal(gasBudgetUsd(2, 0.01), (2 - 0.01) / 2);
    assert.equal(gasBudgetUsd(0.01, 0.01), 0);
    assert.equal(gasBudgetUsd(0.5, 0.01), 0.245);
    assert.equal(gasBudgetUsd(Number.NaN, 0.01), 0);
  });

  it('refuses invalid inputs instead of treating them as zero', () => {
    assert.throws(() => requiredNetProfitUsd(-1), /finite, non-negative/);
    assert.throws(() => requiredNetProfitUsd(1, Number.NaN), /finite, non-negative/);
    assert.throws(() => gasBudgetUsd(1, -0.01), /finite, non-negative/);
  });

  it('lets MIN_PROFIT_OVER_GAS_USD override the policy margin and refuses a bad value', () => {
    const before = process.env.MIN_PROFIT_OVER_GAS_USD;
    try {
      process.env.MIN_PROFIT_OVER_GAS_USD = '0.05';
      assert.equal(loadPolicy('policy.json').minProfitOverGasUsd, 0.05);
      process.env.MIN_PROFIT_OVER_GAS_USD = '-1';
      assert.throws(
        () => loadPolicy('policy.json'),
        /MIN_PROFIT_OVER_GAS_USD must be a number of at least 0/,
      );
      process.env.MIN_PROFIT_OVER_GAS_USD = '0';
      assert.throws(() => loadPolicy('policy.json'), /minProfitOverGasUsd.*greater than 0|MIN_PROFIT_OVER_GAS_USD.*greater than 0/);
      delete process.env.MIN_PROFIT_OVER_GAS_USD;
      assert.equal(loadPolicy('policy.json').minProfitOverGasUsd, DEFAULT_MIN_PROFIT_OVER_GAS_USD);
    } finally {
      if (before === undefined) delete process.env.MIN_PROFIT_OVER_GAS_USD;
      else process.env.MIN_PROFIT_OVER_GAS_USD = before;
    }
  });
});
