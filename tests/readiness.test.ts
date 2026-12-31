// PURPOSE: Test file that checks readiness.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  APPROVED_LIMITS,
  LIQUIDATOR_ERRORS,
  artifactReadFailureRows,
  capCeilings,
  classifyLiquidateRevert,
  contractReadFailureRows,
  errorSelector,
  keeperFundedRow,
  payoutEventRow,
  policyCapsFailureRows,
  policyLoadFailureRows,
  wiringMismatches,
} from '../src/readiness.js';

test('a policy at every approved limit passes', () => {
  const rows = capCeilings({ ...APPROVED_LIMITS });
  assert.equal(rows.length, 4);
  assert.ok(rows.every((row) => row.ok), rows.map((row) => row.detail).join(', '));
});

test('one dollar over the per-trade limit fails, and the detail names both numbers', () => {
  // Derived from the constant, not typed: the ceiling moved once already, and a
  // test that hardcodes the old number fails for the wrong reason.
  const over = APPROVED_LIMITS.maxDebtToCoverUsd + 1;
  const rows = capCeilings({ ...APPROVED_LIMITS, maxDebtToCoverUsd: over });
  const row = rows.find((entry) => entry.key === 'maxDebtToCoverUsd');
  assert.ok(row !== undefined);
  assert.equal(row.ok, false);
  assert.equal(row.detail, `${over} is above the approved ${APPROVED_LIMITS.maxDebtToCoverUsd}`);
});

test('a gwei limit one above the approved ceiling fails', () => {
  const rows = capCeilings({ ...APPROVED_LIMITS, maxPriorityFeeGwei: 15.5 });
  assert.equal(rows.find((entry) => entry.key === 'maxPriorityFeeGwei')?.ok, false);
});

test('a missing or non-numeric cap fails rather than passing as zero', () => {
  const rows = capCeilings({ maxDebtToCoverUsd: Number.NaN });
  assert.equal(rows.find((entry) => entry.key === 'maxDebtToCoverUsd')?.ok, false);
  assert.equal(rows.find((entry) => entry.key === 'maxDailyRepayUsd')?.ok, false);
});

test('addresses compare case-insensitively and an unset expectation is not a mismatch', () => {
  const mismatches = wiringMismatches([
    { label: 'owner', actual: '0xAbC0000000000000000000000000000000000001', expected: '0xabc0000000000000000000000000000000000001' },
    { label: 'oracle', actual: '0x0000000000000000000000000000000000000002', expected: undefined },
  ]);
  assert.deepEqual(mismatches, []);
});

test('a wrong constructor address is reported with both values', () => {
  const mismatches = wiringMismatches([
    { label: 'pool', actual: '0x0000000000000000000000000000000000000003', expected: '0xa238dd80c259a72e81d7e4664a9801593f98d1c5' },
  ]);
  assert.equal(mismatches.length, 1);
  assert.match(mismatches[0] ?? '', /pool:/);
});

test('the operator refusal is its own class, not a generic protocol revert', () => {
  assert.equal(classifyLiquidateRevert(LIQUIDATOR_ERRORS.NotOperator), 'not-operator');
  assert.equal(classifyLiquidateRevert(LIQUIDATOR_ERRORS.Paused), 'paused');
  assert.equal(classifyLiquidateRevert(LIQUIDATOR_ERRORS.DeadlineExpired), 'expired');
});

test('another error from this contract still proves the call reached it', () => {
  assert.equal(classifyLiquidateRevert(LIQUIDATOR_ERRORS.NotProfitable), 'contract');
});

test('a revert from the pool or the vault is the protocol answering', () => {
  // Error(string) and Panic(uint256), neither of which this contract defines.
  assert.equal(classifyLiquidateRevert('0x08c379a0deadbeef'), 'protocol');
  assert.equal(classifyLiquidateRevert('0x4e487b710000000000000000000000000000000000000000000000000000000000000001'), 'protocol');
});

test('no revert data is unknown, never a pass', () => {
  assert.equal(classifyLiquidateRevert(undefined), 'unknown');
  assert.equal(classifyLiquidateRevert('0x'), 'unknown');
});

test('the selector is the first four bytes of keccak, lower-case', () => {
  const selector = errorSelector('Paused()');
  assert.equal(selector.length, 10);
  assert.equal(selector, selector.toLowerCase());
  assert.equal(LIQUIDATOR_ERRORS.Paused, selector);
});

test('keeper funded passes exactly at the floor and names the chain and floor', () => {
  const floor = 5_000_000_000_000_000n;
  const row = keeperFundedRow({
    balanceWei: floor,
    requiredWei: floor,
    address: '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f',
    chainName: 'ethereum',
  });
  assert.equal(row.name, 'keeper funded');
  assert.equal(row.ok, true);
  assert.match(row.detail, /0\.005 ETH on ethereum \(floor 0\.005 ETH\)/);
});

test('keeper funded fails one wei short and names the address, gap and diagnosis', () => {
  const floor = 5_000_000_000_000_000n;
  const row = keeperFundedRow({
    balanceWei: floor - 1n,
    requiredWei: floor,
    address: '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f',
    chainName: 'ethereum',
    diagnosis: 'below the floor',
    elsewhere: '0.01 ETH on base',
    scanNote: ' (scan checked)',
  });
  assert.equal(row.name, 'keeper funded');
  assert.equal(row.ok, false);
  assert.match(row.detail, /at 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f/);
  assert.match(row.detail, /short 0\.000000000000000001 ETH of the 0\.005 ETH floor/);
  assert.match(row.detail, /— below the floor; 0\.01 ETH on base \(scan checked\)/);
});

test('payout event row fails loudly when the artifact ABI has no Liquidated event', () => {
  const present = payoutEventRow(true);
  assert.equal(present.name, 'payout event in ABI');
  assert.equal(present.ok, true);
  assert.equal(present.detail, 'Liquidated event present');
  const absent = payoutEventRow(false);
  assert.equal(absent.name, 'payout event in ABI');
  assert.equal(absent.ok, false);
  assert.match(absent.detail, /no Liquidated event/);
  assert.equal(absent.detail.includes('present'), false, 'a failed row must not claim the event is present');
});

test('a contract role read failure reports all six named rows, not three', () => {
  const rows = contractReadFailureRows('HTTP request failed.');
  assert.deepEqual(rows.map((row) => row.name), [
    'contract not paused',
    'contract owner matches OWNER_ADDRESS',
    'contract operator matches OPERATOR_ADDRESS',
    'signer is the contract operator',
    'keeper authorised',
    'owner separated from keeper',
  ]);
  assert.ok(rows.every((row) => !row.ok), 'every unread row must fail');
  assert.ok(rows.every((row) => row.detail.includes('HTTP request failed.')), 'each row must carry the read error');
});

test('preflight uses the payout event and contract read failure rows', () => {
  const preflight = readFileSync('scripts/preflight.ts', 'utf8');
  assert.match(preflight, /payoutEventRow\(hasEvent\)/, 'preflight must use the payout event row');
  assert.equal(
    preflight.includes("'Liquidated event present'"),
    false,
    'preflight must not print the present detail as a constant',
  );
  assert.match(preflight, /contractReadFailureRows\(message\)/, 'preflight must use the contract read failure rows');
  assert.equal(
    preflight.includes("check('keeper authorised', false, message)"),
    false,
    'preflight must not drop three role rows on a read failure',
  );
});

test('a failed artifact read reports the three artifact rows, not one', () => {
  const rows = artifactReadFailureRows('ENOENT');
  assert.deepEqual(rows.map((row) => row.name), ['contract artifact', 'payout event in ABI', 'keeper ABI matches the compiled artifact']);
  assert.ok(rows.every((row) => !row.ok && row.detail.includes('ENOENT')), 'every row must fail and carry the read error');
});

test('a failed policy load reports policy loads and the five policy limit rows', () => {
  const rows = policyLoadFailureRows('bad JSON');
  assert.deepEqual(rows.map((row) => row.name), [
    'policy loads',
    'payout verification required',
    'tip share is inside its cap',
    'flash funding required',
    'bonus floor set',
    'gas ceiling set',
  ]);
  assert.ok(rows.every((row) => !row.ok && row.detail.includes('bad JSON')), 'every row must fail and carry the read error');
});

test('a failed policy cap read reports the four approved-limit row names', () => {
  const rows = policyCapsFailureRows('unreadable');
  assert.deepEqual(
    rows.map((row) => row.name),
    capCeilings({ ...APPROVED_LIMITS }).map((row) => row.label),
    'the failure rows must use the same names as the four approved-limit rows',
  );
  assert.equal(rows.length, 4);
  assert.ok(rows.every((row) => !row.ok && row.detail.includes('unreadable')));
});

test('preflight takes the keeper funded row from the pure rule', () => {
  const preflight = readFileSync('scripts/preflight.ts', 'utf8');
  assert.match(preflight, /keeperFundedRow\(/, 'preflight must call keeperFundedRow');
  assert.equal(
    preflight.includes("check('keeper funded', true"),
    false,
    'preflight must not pass the funded row inline',
  );
  assert.equal(
    preflight.includes('ETH at ${account.address}, short'),
    false,
    'preflight must not build the shortfall detail inline',
  );
});
