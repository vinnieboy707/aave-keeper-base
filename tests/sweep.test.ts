// PURPOSE: Test file that checks sweep.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Address } from 'viem';
import {
  SWEEP_OWNER,
  assertSweepReceiptConfirmed,
  planSweep,
  resolveSweepDestination,
  sweepEthSendWei,
  sweepGasRefusal,
  sweepKeepRefusal,
  type TokenBalance,
} from '../src/sweep.js';

const KEEPER = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f' as Address;
const OTHER = '0x000000000000000000000000000000000000dEaD' as Address;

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
  const self = resolveSweepDestination({ raw: KEEPER, keeper: KEEPER });
  assert.equal(self.ok, false);
  if (!self.ok) assert.match(self.error, /keeper itself/);

  const source = readFileSync('scripts/sweep.ts', 'utf8');
  const refusalAt = source.indexOf('resolveSweepDestination({');
  assert.ok(refusalAt >= 0, 'scripts/sweep.ts must resolve and refuse the destination before signing');
  assert.match(source, /if \(!destinationResult\.ok\) throw new Error\(destinationResult\.error\);/);
  const walletAt = source.indexOf('createWalletClient(');
  assert.ok(walletAt > refusalAt, 'the recipient refusal must run before the signing client is built');
  const sendAt = source.indexOf('writeContract(');
  assert.ok(sendAt > refusalAt, 'the recipient refusal must run before any transfer is sent');
});

test('bank-level profit sweep sends only to the owner wallet and refuses any other destination', () => {
  assert.equal(SWEEP_OWNER, '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a');

  const allowed = resolveSweepDestination({ raw: SWEEP_OWNER, keeper: KEEPER });
  assert.deepEqual(allowed, { ok: true, address: SWEEP_OWNER });

  const refused = resolveSweepDestination({ raw: OTHER, keeper: KEEPER });
  assert.equal(refused.ok, false);
  if (!refused.ok) {
    assert.match(refused.error, new RegExp(SWEEP_OWNER));
    assert.match(refused.error, new RegExp(OTHER, 'i'));
  }

  const source = readFileSync('scripts/sweep.ts', 'utf8');
  assert.match(source, /const destinationResult = resolveSweepDestination\(\{ raw: arg\('to'\) \?\? process\.env\.SWEEP_TO, keeper: owner \}\);/);
  assert.match(source, /if \(!destinationResult\.ok\) throw new Error\(destinationResult\.error\);/);
  assert.match(source, /args: \[destination, token\.amount\]/);
  assert.match(source, /sendTransaction\(\{\n\s+to: destination,\n\s+value: ethSendWei,/);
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

test('bank-level profit sweep refuses low ETH before signing', () => {
  const reserve = 5n * 10n ** 15n;
  const gasCost = 2n * 10n ** 15n;

  assert.equal(
    sweepGasRefusal({ ethBalanceWei: reserve + gasCost, keepWei: reserve, gasCostWei: gasCost }),
    undefined,
    'ETH that covers gas plus the reserve passes',
  );
  const short = sweepGasRefusal({ ethBalanceWei: reserve + gasCost - 1n, keepWei: reserve, gasCostWei: gasCost });
  assert.ok(short !== undefined, 'ETH that does not cover gas plus the reserve must be refused');
  assert.match(short ?? '', /refusing to sweep/);
  assert.match(short ?? '', /estimated gas/);
  assert.match(short ?? '', /reserve/);
  const zero = sweepGasRefusal({ ethBalanceWei: 0n, keepWei: reserve, gasCostWei: gasCost });
  assert.match(zero ?? '', /refusing to sweep/, 'zero ETH with tokens to sweep must be refused');

  assert.equal(
    sweepEthSendWei({ ethBalanceWei: reserve + gasCost + 10n, keepWei: reserve, gasCostWei: gasCost }),
    10n,
    'gas is paid out of the excess above the reserve, so the reserve stays',
  );
  assert.equal(sweepEthSendWei({ ethBalanceWei: reserve + gasCost, keepWei: reserve, gasCostWei: gasCost }), 0n);

  const source = readFileSync('scripts/sweep.ts', 'utf8');
  const refusalAt = source.indexOf('sweepGasRefusal(');
  assert.ok(refusalAt >= 0, 'scripts/sweep.ts must refuse when ETH does not cover gas plus the reserve');
  assert.ok(source.indexOf('estimateFeesPerGas(') < refusalAt, 'fees must be read before the refusal');
  assert.ok(source.indexOf('estimateGas(') < refusalAt, 'gas must be estimated before the refusal');
  assert.ok(source.indexOf('createWalletClient(') > refusalAt, 'the refusal must run before the signing client is built');
  assert.ok(source.indexOf('writeContract(') > refusalAt, 'the refusal must run before any token transfer is sent');
  assert.ok(source.indexOf('sendTransaction(') > refusalAt, 'the refusal must run before the ETH transfer is sent');
  assert.match(source, /const \{ maxFeePerGas, maxPriorityFeePerGas \} = await client\.estimateFeesPerGas\(\);/);
  assert.match(source, /estimateGas\(\{ account, to: token\.address, data \}\)/);
  assert.match(source, /estimateGas\(\{ account, to: destination, value: plan\.ethWei \}\)/);
  assert.match(source, /gas,\n\s+maxFeePerGas,\n\s+maxPriorityFeePerGas,/);
  assert.match(source, /gas: ethGas,\n\s+maxFeePerGas,\n\s+maxPriorityFeePerGas,/);
});

test('refuses a zero or negative gas reserve before sweeping (F13)', () => {
  assert.match(
    sweepKeepRefusal({ keepWei: 0n }) ?? '',
    /gas reserve must be greater than 0 wei/,
    '--keep 0 must be refused, not accepted as no reserve',
  );
  assert.match(sweepKeepRefusal({ keepWei: -1n }) ?? '', /gas reserve must be greater than 0 wei/);
  assert.equal(sweepKeepRefusal({ keepWei: 1n }), undefined);

  const source = readFileSync('scripts/sweep.ts', 'utf8');
  assert.match(source, /const keepRefusal = sweepKeepRefusal\(\{ keepWei \}\);/, 'the sweep must validate the reserve after parsing');
  assert.match(source, /if \(keepRefusal !== undefined\) throw new Error\(keepRefusal\);/, 'a zero reserve must stop the sweep loudly');
});

test('the sweep follows CHAIN_ID and refuses an RPC on another chain (F14)', () => {
  const source = readFileSync('scripts/sweep.ts', 'utf8');
  assert.equal(source.includes("from 'viem/chains'"), false, 'scripts/sweep.ts must not import a hardcoded Base chain');
  assert.match(source, /const entry = chainEntry\(cfg\.chainId\);/, 'the sweep must use the configured chain entry');
  assert.match(
    source,
    /if \(chainId !== cfg\.chainId\) throw new Error\(`refusing to sweep: RPC is chain \$\{chainId\}, expected \$\{cfg\.chainId\}/,
    'the sweep must refuse an RPC whose chain id is not cfg.chainId',
  );
  assert.match(source, /chain: entry\.viemChain/, 'the sweep clients must use the configured chain');
});

test('a failed sweep receipt throws a plain error and stops the sweep', () => {
  assert.doesNotThrow(() =>
    assertSweepReceiptConfirmed({ label: 'USDC', hash: '0xabc', status: 'success', blockNumber: 1n }),
  );
  assert.throws(
    () => assertSweepReceiptConfirmed({ label: 'USDC', hash: '0xabc', status: 'reverted', blockNumber: 7n }),
    /sweep transfer USDC failed: receipt status reverted for 0xabc in block 7/,
  );
  assert.throws(
    () => assertSweepReceiptConfirmed({ label: 'ETH', hash: '0xdef', status: 'reverted', blockNumber: 8n }),
    /sweep transfer ETH failed/,
  );

  const source = readFileSync('scripts/sweep.ts', 'utf8');
  assert.equal(
    (source.match(/assertSweepReceiptConfirmed\(/g) ?? []).length,
    2,
    'both the token and ETH sends must check the receipt status',
  );
  assert.match(
    source,
    /const receipt = await client\.waitForTransactionReceipt\(\{ hash, confirmations: 1 \}\);\n\s+assertSweepReceiptConfirmed\(\{ label: token\.symbol, hash, status: receipt\.status, blockNumber: receipt\.blockNumber \}\);/,
  );
  assert.match(
    source,
    /const receipt = await client\.waitForTransactionReceipt\(\{ hash, confirmations: 1 \}\);\n\s+assertSweepReceiptConfirmed\(\{ label: 'ETH', hash, status: receipt\.status, blockNumber: receipt\.blockNumber \}\);/,
  );
  assert.doesNotMatch(source, /every transfer above is confirmed/, 'the sweep must not claim all transfers are confirmed unconditionally');
  assert.match(source, /returned a success receipt/);
});
