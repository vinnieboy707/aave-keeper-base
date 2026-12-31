// PURPOSE: Test file that checks arb priority.test for aave-keeper-base.
/**
 * Arbitrum One's Priority Gas Auction fee rule: a plain EIP-1559 type 2
 * priority fee that is configurable and strictly below the expected net profit
 * after gas for the attempt. If the cap cannot be met, the rule refuses and
 * names the reason.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  ARBITRUM_TRANSACTION_TYPE,
  arbitrumPriorityFee,
  priorityFeeCostUsd,
  strictPriorityFeeCapWei,
} from '../src/arb-priority.js';

const GWEI = 1_000_000_000n;

function request(overrides: Partial<Parameters<typeof arbitrumPriorityFee>[0]> = {}) {
  return {
    configuredMaxPriorityFeeWei: GWEI / 10n,
    offeredPriorityFeeWei: GWEI / 10n,
    gasLimit: 350_000n,
    ethUsd: 3000,
    expectedNetProfitAfterGasUsd: 55,
    ...overrides,
  };
}

describe('the Arbitrum priority fee cap', () => {
  it('uses EIP-1559 type 2 with the configurable tip', () => {
    const outcome = arbitrumPriorityFee(request());
    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    assert.equal(outcome.type, ARBITRUM_TRANSACTION_TYPE);
    assert.equal(outcome.type, 'eip1559');
    assert.equal(outcome.maxPriorityFeePerGas, GWEI / 10n);
    assert.ok(outcome.priorityFeeCostUsd < 55, 'the priority fee costs less than the net profit');
    assert.ok(outcome.maxPriorityFeePerGas <= outcome.strictCapWei, 'the tip is within the strict cap');
    const doc = readFileSync('docs/FRONT-RUNNING.md', 'utf8');
    assert.match(
      doc,
      /https:\/\/docs\.arbitrum\.io\/how-arbitrum-works\/priority-gas-auction\/pga/,
      'the doc must cite the Arbitrum PGA source',
    );
    assert.match(doc, /strictly below/, 'the doc must state the strict net-profit cap');
  });

  it('keeps the cap strictly below the expected net profit after gas', () => {
    const outcome = arbitrumPriorityFee(
      request({
        configuredMaxPriorityFeeWei: 100n * GWEI,
        offeredPriorityFeeWei: 1n * GWEI,
        gasLimit: 100_000n,
        ethUsd: 3000,
        expectedNetProfitAfterGasUsd: 0.0003, // exactly 1,000,000 wei per gas x 100,000 gas
      }),
    );
    assert.equal(outcome.ok, false);
    if (outcome.ok) return;
    assert.equal(outcome.rule, 'priority_fee_cap');
    assert.match(outcome.reason, /not strictly below/);
    assert.match(outcome.reason, /not sending/);
    const cap = strictPriorityFeeCapWei({ gasLimit: 100_000n, ethUsd: 3000, expectedNetProfitAfterGasUsd: 0.0003 });
    assert.equal(cap, 999_999n, 'one wei per gas below the exact break-even tip');
    const atCap = arbitrumPriorityFee(
      request({
        configuredMaxPriorityFeeWei: 100n * GWEI,
        offeredPriorityFeeWei: cap,
        gasLimit: 100_000n,
        ethUsd: 3000,
        expectedNetProfitAfterGasUsd: 0.0003,
      }),
    );
    assert.equal(atCap.ok, true);
    if (!atCap.ok) return;
    assert.ok(
      priorityFeeCostUsd(atCap.maxPriorityFeePerGas, 100_000n, 3000) < 0.0003,
      'a tip at the cap still costs strictly less than the net profit',
    );
  });

  it('never lets the priority fee exceed the configured maxPriorityFeePerGas', () => {
    const outcome = arbitrumPriorityFee(
      request({ configuredMaxPriorityFeeWei: GWEI / 100n, offeredPriorityFeeWei: GWEI / 10n }),
    );
    assert.equal(outcome.ok, false);
    if (outcome.ok) return;
    assert.equal(outcome.rule, 'priority_fee_above_config');
    assert.match(outcome.reason, /maxPriorityFeePerGas/);
    assert.match(outcome.reason, /not sending/);
  });

  it('refuses when the cap cannot be met or the fee cannot be priced', () => {
    const cases = [
      request({ expectedNetProfitAfterGasUsd: 0 }),
      request({ expectedNetProfitAfterGasUsd: -5 }),
      request({ offeredPriorityFeeWei: 1n * GWEI, gasLimit: 350_000n, ethUsd: 3000, expectedNetProfitAfterGasUsd: 0.01 }),
      request({ gasLimit: 0n }),
      request({ ethUsd: 0 }),
      request({ policyMaxPriorityFeeWei: GWEI / 100n }),
    ];
    for (const bad of cases) {
      const outcome = arbitrumPriorityFee(bad);
      assert.equal(outcome.ok, false, `must refuse ${JSON.stringify(bad, (_k, v) => (typeof v === 'bigint' ? `${v}n` : v))}`);
      if (outcome.ok) return;
      assert.match(outcome.reason, /not sending|cannot be met/);
    }
  });
});
