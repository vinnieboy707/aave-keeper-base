import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Address } from 'viem';
import { planSweep, type TokenBalance } from '../src/sweep.js';

const token = (symbol: string, amount: bigint): TokenBalance => ({
  address: `0x${'1'.repeat(40)}` as Address,
  symbol,
  decimals: 6,
  amount,
});

test('sweeps non-zero tokens, largest first', () => {
  const plan = planSweep({
    tokens: [token('USDC', 5_000_000n), token('WETH', 0n), token('cbBTC', 90_000n)],
    ethBalanceWei: 10n ** 17n,
    keepWei: 5n * 10n ** 15n,
  });
  assert.deepEqual(plan.tokens.map((t) => t.symbol), ['USDC', 'cbBTC']);
  assert.equal(plan.ethWei, 10n ** 17n - 5n * 10n ** 15n);
  assert.ok(plan.notes.some((n) => n.includes('already zero')));
});

test('keeps the gas reserve and sends the rest', () => {
  const plan = planSweep({ tokens: [], ethBalanceWei: 10n ** 16n, keepWei: 4n * 10n ** 15n });
  assert.equal(plan.ethWei, 6n * 10n ** 15n);
});

test('never dips into the reserve when ETH is below it', () => {
  const plan = planSweep({ tokens: [], ethBalanceWei: 3n * 10n ** 15n, keepWei: 5n * 10n ** 15n });
  assert.equal(plan.ethWei, 0n);
  assert.ok(plan.notes.some((n) => n.includes('gas reserve')));
});

test('reports an empty sweep instead of pretending to send', () => {
  const plan = planSweep({ tokens: [token('USDC', 0n)], ethBalanceWei: 0n, keepWei: 1n });
  assert.equal(plan.tokens.length, 0);
  assert.equal(plan.ethWei, 0n);
  assert.ok(plan.notes.includes('nothing to sweep'));
});
