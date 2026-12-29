import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Address } from 'viem';
import {
  allowanceFor,
  compareBooks,
  custodyAddresses,
  DEFAULT_TOLERANCE,
  httpRpcUrl,
  type BalanceLine,
} from '../src/reconcile.js';

const usdc = (amount: bigint): BalanceLine => ({ currency: 'USDC', amount, decimals: 6 });
const eth = (amount: bigint): BalanceLine => ({ currency: 'ETH', amount, decimals: 18 });

test('books equal to the chain reconcile', () => {
  const result = compareBooks([usdc(1_000_000n), eth(10n ** 18n)], [usdc(1_000_000n), eth(10n ** 18n)]);
  assert.equal(result.ok, true);
  assert.equal(result.checked, 2);
});

test('a difference inside the tolerance reconciles', () => {
  // 0.1% of 1,000,000 is 1,000 base units; a 900-unit drift is inside it.
  const result = compareBooks([usdc(1_000_900n)], [usdc(1_000_000n)]);
  assert.equal(result.ok, true);
});

test('a difference beyond the tolerance fails, and says which way it went', () => {
  const result = compareBooks([usdc(1_100_000n)], [usdc(1_000_000n)]);
  assert.equal(result.ok, false);
  const first = result.discrepancies[0];
  assert.equal(first?.currency, 'USDC');
  assert.equal(first?.kind, 'books-high');
  assert.equal(first?.difference, 100_000n);
});

test('books below the chain fail as books-low', () => {
  const result = compareBooks([usdc(900_000n)], [usdc(1_000_000n)]);
  assert.equal(result.ok, false);
  assert.equal(result.discrepancies[0]?.kind, 'books-low');
});

test('a token the chain holds and the books do not is a discrepancy', () => {
  const result = compareBooks([], [usdc(5_000_000n)]);
  assert.equal(result.ok, false);
  assert.equal(result.discrepancies[0]?.kind, 'missing-from-books');
});

test('a token the books hold and the chain does not is a discrepancy', () => {
  const result = compareBooks([usdc(5_000_000n)], []);
  assert.equal(result.ok, false);
  assert.equal(result.discrepancies[0]?.kind, 'missing-on-chain');
});

test('the tolerance has a dust floor so a single base unit cannot fail a clean wallet', () => {
  // 0.1% of 3 is 0, so the floor of one millionth of a unit is what applies.
  assert.equal(allowanceFor(3n, 6, DEFAULT_TOLERANCE), 1n);
  assert.equal(allowanceFor(0n, 18, DEFAULT_TOLERANCE), 10n ** 12n);
  assert.equal(compareBooks([usdc(3n)], [usdc(2n)]).ok, true);
});

test('an out-of-range tolerance is refused rather than silently applied', () => {
  assert.throws(() => compareBooks([], [], { bps: 10_001, dustDecimals: 6 }), /between 0 and 10000/);
});

test('two lines for one currency are refused: a caller must sum before comparing', () => {
  assert.throws(() => compareBooks([usdc(1n), usdc(2n)], [usdc(1n)]), /two balance lines for USDC/);
});

const OWNER = '0x00000000000000000000000000000000000000a1' as Address;
const SIGNER = '0x00000000000000000000000000000000000000b2' as Address;

test('profit is reconciled at the contract owner and gas at the signer', () => {
  const addresses = custodyAddresses({ owner: OWNER, signer: SIGNER });
  assert.ok(addresses !== undefined);
  assert.equal(addresses.profitAt, OWNER);
  assert.equal(addresses.gasAt, SIGNER);
  assert.equal(addresses.same, false);
});

test('a single-key setup reads one wallet and says it is the same', () => {
  const addresses = custodyAddresses({ signer: SIGNER });
  assert.ok(addresses !== undefined);
  assert.equal(addresses.profitAt, SIGNER);
  assert.equal(addresses.gasAt, SIGNER);
  assert.equal(addresses.same, true);
});

test('no signer means there is nothing to reconcile, not a guess', () => {
  assert.equal(custodyAddresses({ owner: OWNER }), undefined);
});

test('the same address in different casing is still the same wallet', () => {
  const addresses = custodyAddresses({ owner: OWNER, signer: OWNER.toUpperCase().replace('0X', '0x') as Address });
  assert.equal(addresses?.same, true);
});

test('reconcile turns a ws or wss RPC URL into an https read URL, keeps http(s) as is, and refuses a missing one by name', () => {
  assert.equal(httpRpcUrl('wss://example.invalid/base?key=abc', 'BASE_RPC_URL'), 'https://example.invalid/base?key=abc');
  assert.equal(httpRpcUrl('ws://example.invalid/rpc', 'BASE_RPC_URL'), 'https://example.invalid/rpc');
  assert.equal(httpRpcUrl('https://example.invalid/rpc', 'BASE_RPC_URL'), 'https://example.invalid/rpc');
  assert.equal(httpRpcUrl('http://127.0.0.1:8545', 'BASE_RPC_URL'), 'http://127.0.0.1:8545');
  assert.throws(() => httpRpcUrl('', 'BASE_RPC_URL'), /BASE_RPC_URL is not set/);
  assert.throws(() => httpRpcUrl(undefined, 'ETHEREUM_RPC_URL'), /ETHEREUM_RPC_URL is not set/);
  assert.throws(() => httpRpcUrl('ftp://example.invalid/rpc', 'BASE_RPC_URL'), /BASE_RPC_URL must be an HTTP or WebSocket URL/);
});
