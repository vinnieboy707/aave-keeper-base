// PURPOSE: Test file that checks payout.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeAbiParameters, keccak256, padHex, toBytes, type Address, type Hex } from 'viem';
import { bookedProfit, findPayout, verifyPayout, type Payout } from '../src/payout.js';

const CONTRACT = '0xBA12222222228d8Ba445958a75a0704d566BF2C8' as Address;
const USER = '0x10dB61129e4F3D173Ad9212295C73B6940493b24' as Address;
const DEBT = '0x4200000000000000000000000000000000000006' as Address;
const COLLATERAL = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as Address;

const TOPIC0 = keccak256(
  toBytes('Liquidated(address,address,address,uint256,uint256,uint256,uint256)'),
);

function log(overrides: { contract?: Address; user?: Address; profit?: bigint } = {}) {
  const topics = [
    TOPIC0,
    padHex(overrides.user ?? USER, { size: 32 }),
    padHex(DEBT, { size: 32 }),
    padHex(COLLATERAL, { size: 32 }),
  ] as [Hex, ...Hex[]];

  const data = encodeAbiParameters(
    [{ type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }],
    [1_000n, 1_050n, 0n, overrides.profit ?? 50n],
  );

  return { address: overrides.contract ?? CONTRACT, topics, data };
}

const payout: Payout = {
  user: USER,
  debtAsset: DEBT,
  collateralAsset: COLLATERAL,
  debtCovered: 1_000n,
  collateralSeized: 1_050n,
  flashFee: 0n,
  profit: 50n,
};

const base = {
  requestedDebt: 1_000n,
  minProfit: 40n,
  balanceBefore: 10n,
  balanceAfter: 60n,
  maxFlashFeeBps: 10,
};

test('decodes the Liquidated event for the right contract and user', () => {
  const found = findPayout([log()], CONTRACT, USER);
  assert.ok(found !== undefined);
  assert.equal(found.debtCovered, 1_000n);
  assert.equal(found.collateralSeized, 1_050n);
  assert.equal(found.profit, 50n);
  assert.equal(found.debtAsset.toLowerCase(), DEBT.toLowerCase());
});

test('ignores logs from another contract', () => {
  const other = '0x0000000000000000000000000000000000000001' as Address;
  assert.equal(findPayout([log({ contract: other })], CONTRACT, USER), undefined);
});

test('ignores another user\'s liquidation in the same receipt', () => {
  const other = '0x0000000000000000000000000000000000000002' as Address;
  assert.equal(findPayout([log({ user: other })], CONTRACT, USER), undefined);
});

test('ignores logs it cannot decode', () => {
  const junk = { address: CONTRACT, topics: [TOPIC0] as [Hex, ...Hex[]], data: '0x1234' as Hex };
  assert.equal(findPayout([junk], CONTRACT, USER), undefined);
});

test('verifies a payout that arrived in full', () => {
  const verdict = verifyPayout({ ...base, payout });
  assert.equal(verdict.ok, true, verdict.ok ? '' : verdict.reason);
  assert.equal(verdict.checks.length, 6);
});

test('fails when the receipt has no payout event', () => {
  const verdict = verifyPayout({ ...base, payout: undefined });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.reason, 'no Liquidated event in the receipt');
});

test('fails when the owner was not paid', () => {
  // Profit reported, but the wallet only grew by 10 of the 50 it should have.
  const verdict = verifyPayout({ ...base, payout, balanceBefore: 10n, balanceAfter: 20n });
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason ?? '', /paidToOwner/);
});

test('fails when the balance increase is another transaction\'s profit', () => {
  // The owner balance grew by 50, but all 50 came from another confirmed tx.
  const verdict = verifyPayout({ ...base, payout, balanceBefore: 10n, balanceAfter: 60n, otherProfit: 50n });
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason ?? '', /paidToOwner/);
});

test('fails when the profit is below the signed floor', () => {
  const verdict = verifyPayout({ ...base, payout: { ...payout, profit: 39n } });
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason ?? '', /profitAboveMin/);
});

test('fails when the flash fee is above the policy cap', () => {
  const verdict = verifyPayout({ ...base, payout: { ...payout, flashFee: 2n } });
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason ?? '', /flashFee/);
});

test('fails when more debt was covered than requested', () => {
  const verdict = verifyPayout({ ...base, payout: { ...payout, debtCovered: 1_001n } });
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason ?? '', /notOverRequested/);
});

test('accepts Aave capping the covered debt below the request', () => {
  // The close factor reduced the amount: less debt, but the profit floor held.
  const verdict = verifyPayout({
    ...base,
    payout: { ...payout, debtCovered: 400n, collateralSeized: 420n, profit: 45n },
    balanceAfter: 55n,
  });
  assert.equal(verdict.ok, true, verdict.ok ? '' : verdict.reason);
});

test('refuses a payout when the payee is not the configured expected owner', () => {
  const expectedOwner = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a' as Address;
  const wrongPayee = '0x0000000000000000000000000000000000000009' as Address;
  const ok = verifyPayout({ ...base, payout, payee: expectedOwner, expectedOwner });
  assert.equal(ok.ok, true, ok.ok ? '' : ok.reason);
  const mismatch = verifyPayout({ ...base, payout, payee: wrongPayee, expectedOwner });
  assert.equal(mismatch.ok, false);
  assert.match(mismatch.reason ?? '', /ownerIsExpected/);
  const missing = verifyPayout({ ...base, payout, expectedOwner });
  assert.equal(missing.ok, false);
  assert.match(missing.reason ?? '', /ownerIsExpected/);
});

test('booked profit is zero unless the payout verdict proves the owner received it', () => {
  assert.equal(bookedProfit(payout, verifyPayout({ ...base, payout })), 50n);
  assert.equal(bookedProfit(payout, verifyPayout({ ...base, payout, balanceAfter: 10n })), 0n);
  assert.equal(bookedProfit(undefined, verifyPayout({ ...base, payout: undefined })), 0n);
});
