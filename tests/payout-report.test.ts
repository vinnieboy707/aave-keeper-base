// PURPOSE: Test file that checks payout report.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { encodeAbiParameters, keccak256, padHex, toBytes, type Address, type Hex } from 'viem';
import { findPayout, type Payout } from '../src/payout.js';
import {
  buildPayoutRow,
  formatPayoutReport,
  readPayoutRows,
  validatePayoutRow,
  writePayoutRow,
} from '../src/payout-report.js';

const CONTRACT = '0xBA12222222228d8Ba445958a75a0704d566BF2C8' as Address;
const USER = '0x10dB61129e4F3D173Ad9212295C73B6940493b24' as Address;
const DEBT = '0x4200000000000000000000000000000000000006' as Address;
const COLLATERAL = '0xe5D7C2a44FfDDf6b295A15c148167daaAf5Cf34f' as Address;
const OWNER = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a' as Address;
const TX = `0x${'ab'.repeat(32)}` as Hex;

const TOPIC0 = keccak256(toBytes('Liquidated(address,address,address,uint256,uint256,uint256,uint256)'));

function log(profit: bigint, flashFee: bigint) {
  return {
    address: CONTRACT,
    topics: [TOPIC0, padHex(USER, { size: 32 }), padHex(DEBT, { size: 32 }), padHex(COLLATERAL, { size: 32 })] as [Hex, ...Hex[]],
    data: encodeAbiParameters(
      [{ type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }],
      [1_000n, 1_050n, flashFee, profit],
    ),
  };
}

const payout: Payout = {
  user: USER,
  debtAsset: DEBT,
  collateralAsset: COLLATERAL,
  debtCovered: 1_000n,
  collateralSeized: 1_050n,
  flashFee: 1n,
  profit: 50n,
};

const base = {
  id: 'payout-1',
  txHash: TX,
  ownerWallet: OWNER,
  payout,
  requestedDebt: 1_000n,
  minProfit: 40n,
  maxFlashFeeBps: 10,
  balanceBefore: { ok: true as const, amount: '10', source: 'eth_call balanceOf at block 100' },
  balanceAfter: { ok: true as const, amount: '60', source: 'eth_call balanceOf at block 101' },
  readAtLosAngeles: '2026-12-26 23:50:00 PST',
};

test('payout row refuses an owner wallet that does not match the configured owner', () => {
  const row = buildPayoutRow({ ...base, expectedOwner: '0x0000000000000000000000000000000000000009' });
  assert.equal(row.proof, 'FAILED');
  assert.equal(row.provenProfit, null);
  assert.match(row.reason ?? '', /ownerIsExpected/);
});

test('builds a PROVEN payout row from a decoded Liquidated event and owner balance reads', () => {
  const found = findPayout([log(50n, 1n)], CONTRACT, USER);
  assert.ok(found !== undefined);
  const row = buildPayoutRow({ ...base, payout: found });
  assert.equal(row.proof, 'PROVEN');
  assert.equal(row.provenProfit, '50');
  assert.equal(row.asset, DEBT);
  assert.equal(row.fee, '1');
  assert.equal(row.txHash, TX);
  assert.equal(row.balanceBefore, '10');
  assert.equal(row.balanceAfter, '60');
  assert.equal(row.reason, undefined);
});

test('profit is not counted when the owner balance did not grow by the reported profit', () => {
  const row = buildPayoutRow({
    ...base,
    balanceAfter: { ok: true, amount: '20', source: 'eth_call balanceOf at block 101' },
  });
  assert.equal(row.proof, 'FAILED');
  assert.equal(row.provenProfit, null);
  assert.match(row.reason ?? '', /paidToOwner/);
});

test('a failed owner balance read is FAILED and never zero or a counted profit', () => {
  const before = buildPayoutRow({ ...base, balanceBefore: { ok: false, reason: 'RPC timeout at block 100' } });
  assert.equal(before.proof, 'FAILED');
  assert.equal(before.provenProfit, null);
  assert.match(before.balanceBefore, /^FAILED: RPC timeout/);
  assert.match(before.reason ?? '', /before the send FAILED/);
  const after = buildPayoutRow({ ...base, balanceAfter: { ok: false, reason: 'receipt not found' } });
  assert.equal(after.proof, 'FAILED');
  assert.equal(after.provenProfit, null);
  assert.match(after.balanceAfter, /^FAILED: receipt not found/);
  assert.match(after.reason ?? '', /after the receipt FAILED/);
});

test('a receipt with no Liquidated event is FAILED with no asset, no fee and no profit', () => {
  const row = buildPayoutRow({ ...base, payout: undefined });
  assert.equal(row.proof, 'FAILED');
  assert.equal(row.provenProfit, null);
  assert.match(row.asset, /^FAILED/);
  assert.match(row.fee, /^FAILED/);
  assert.match(row.reason ?? '', /no Liquidated event/);
});

test('a malformed tx hash or owner address is refused loudly', () => {
  assert.throws(() => buildPayoutRow({ ...base, txHash: '0x1234' }), /payout row refused: txHash/);
  assert.throws(() => buildPayoutRow({ ...base, ownerWallet: '0x1234' }), /payout row refused: ownerWallet/);
});

test('row validation refuses a PROVEN row with a failed balance or a counted FAILED row', () => {
  const row = buildPayoutRow(base);
  assert.equal(validatePayoutRow(row).ok, true);
  assert.equal(validatePayoutRow({ ...row, balanceBefore: 'FAILED: rpc' }).ok, false);
  assert.equal(validatePayoutRow({ ...row, proof: 'FAILED', reason: undefined }).ok, false);
  assert.equal(validatePayoutRow({ ...row, proof: 'FAILED', reason: 'x', provenProfit: '50' }).ok, false);
});

test('ledger append, read and report keep every field and refuse a bad line loudly', () => {
  const dir = mkdtempSync(join(tmpdir(), 'payout-ledger-'));
  const file = join(dir, 'payout-ledger.jsonl');
  const proven = buildPayoutRow(base);
  const failed = buildPayoutRow({ ...base, id: 'payout-2', payout: undefined });
  writePayoutRow(proven, file);
  writePayoutRow(failed, file);
  const rows = readPayoutRows(file);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.proof, 'PROVEN');
  assert.equal(rows[1]?.proof, 'FAILED');
  assert.throws(() => writePayoutRow({ ...proven, proof: 'FAILED' } as never, file), /refusing to write an invalid payout row/);
  const report = formatPayoutReport(rows, '2026-12-26 23:55:00 PST');
  assert.match(report, /asset\s+0x4200000000000000000000000000000000000006/);
  assert.match(report, /fee\s+1/);
  assert.match(report, new RegExp(`tx\\s+${TX}`));
  assert.match(report, /balance before\s+10/);
  assert.match(report, /balance after\s+60/);
  assert.match(report, /profit proven\s+50/);
  assert.match(report, /profit proven\s+NOT COUNTED/);
  assert.match(report, /PROVEN 1, FAILED 1/);
  assert.match(report, /report read at\s+2026-12-26 23:55:00 PST/);
  const empty = formatPayoutReport([], '2026-12-26 23:55:00 PST');
  assert.match(empty, /rows\s+0 \(no payout proven yet\)/);
  const badFile = join(dir, 'bad.jsonl');
  writeFileSync(badFile, '{"version":1}\n');
  assert.throws(() => readPayoutRows(badFile), /line 1 is invalid/);
  writeFileSync(badFile, `${JSON.stringify(proven)}\nnot json\n`);
  assert.throws(() => readPayoutRows(badFile), /line 2 is not JSON/);
  assert.equal(readFileSync(file, 'utf8').trim().split('\n').length, 2);
});
