import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

test('bank-level profit sweep refuses the keeper itself as the recipient before signing', () => {
  const source = readFileSync('scripts/sweep.ts', 'utf8');
  const refusalAt = source.indexOf('if (destination === owner) throw new Error(');
  assert.ok(refusalAt >= 0, 'scripts/sweep.ts must refuse the keeper itself as the destination');
  assert.match(source, /destination === owner[\s\S]*?destination is the keeper itself/);
  const walletAt = source.indexOf('createWalletClient(');
  assert.ok(walletAt > refusalAt, 'the recipient refusal must run before the signing client is built');
  const sendAt = source.indexOf('writeContract(');
  assert.ok(sendAt > refusalAt, 'the recipient refusal must run before any transfer is sent');
});

test('bank-level profit sweep keeps the operator gas reserve before sending ETH', () => {
  const source = readFileSync('scripts/sweep.ts', 'utf8');
  assert.match(
    source,
    /const keepWei = parseEther\(arg\('keep'\) \?\? process\.env\.SWEEP_KEEP_ETH \?\? '0\.005'\);/,
    'the sweep default must keep 0.005 ETH for the operator gas reserve',
  );
  assert.match(source, /const plan = planSweep\(\{ tokens, ethBalanceWei, keepWei \}\);/);

  const reserve = 5n * 10n ** 15n;
  const above = planSweep({ tokens: [token('USDC', 5_000_000n)], ethBalanceWei: 10n ** 16n, keepWei: reserve });
  assert.equal(above.ethWei, 5n * 10n ** 15n, 'only ETH above the operator reserve is sent');
  assert.ok(above.ethWei <= 10n ** 16n - reserve, 'the sweep never spends the gas reserve');

  const below = planSweep({ tokens: [], ethBalanceWei: 3n * 10n ** 15n, keepWei: reserve });
  assert.equal(below.ethWei, 0n, 'ETH below the reserve leaves the operator balance untouched');
  assert.ok(below.notes.some((note) => note.includes('gas reserve')));
});
