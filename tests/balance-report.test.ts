// PURPOSE: Test file that checks balance report.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import {
  describeBalance,
  describeFundingFailure,
  formatSummaryLine,
  formatTokenLine,
  parseTargets,
} from '../src/balance-report.js';

/** INC-001: the address that reached a report one hex character short. */
const TRUNCATED = '0xB2B3E9464c060aF8e6B95eaF77FE3954e7E13A0';
const FULL = '0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0';

test('a 39-hex address is rejected and its true length is reported', () => {
  const { valid, invalid } = parseTargets([TRUNCATED]);
  assert.deepEqual(valid, [], 'nothing unreadable may be treated as a target');
  assert.equal(invalid.length, 1);
  const [reason] = invalid;
  assert.match(reason ?? '', /39 hex chars, expected 40/);
  assert.match(reason ?? '', /0xB2B3E9464c060aF8e6B95eaF77FE3954e7E13A0/, 'the rejected string is quoted back');
});

test('a missing 0x prefix is named as the reason, not counted as 38 characters', () => {
  const { valid, invalid } = parseTargets([FULL.slice(2)]);
  assert.deepEqual(valid, []);
  assert.match(invalid[0] ?? '', /missing 0x prefix, 40 hex chars/);
});

test('a valid address is accepted and returned checksummed', () => {
  const { valid, invalid } = parseTargets([FULL.toLowerCase()]);
  assert.deepEqual(invalid, []);
  assert.equal(valid.length, 1);
  const [accepted] = valid;
  assert.equal(accepted?.toLowerCase(), FULL.toLowerCase());
  assert.match(accepted ?? '', /^0x[0-9a-fA-F]{40}$/);
});

test('a mixed list keeps the readable addresses and reports only the bad ones', () => {
  const { valid, invalid } = parseTargets([TRUNCATED, FULL]);
  assert.equal(valid.length, 1);
  assert.equal(invalid.length, 1);
});

test('a tokens-only wallet says it cannot pay gas', () => {
  assert.equal(
    describeBalance({ balanceWei: 0n, nonce: 0, tokenCount: 1 }),
    'no ETH, tokens only (cannot pay gas)',
  );
});

test('any native ETH makes the wallet funded, tokens irrelevant', () => {
  assert.equal(describeBalance({ balanceWei: 1n, nonce: 0, tokenCount: 0 }), 'funded with ETH');
  assert.equal(describeBalance({ balanceWei: 5_000_000_000_000_000n, nonce: 9, tokenCount: 15 }), 'funded with ETH');
});

test('a wallet with nothing distinguishes never-used from used-before', () => {
  assert.equal(describeBalance({ balanceWei: 0n, nonce: 0, tokenCount: 0 }), 'empty, never used');
  assert.equal(describeBalance({ balanceWei: 0n, nonce: 7, tokenCount: 0 }), 'empty, used before');
});

test('the summary line carries the status and the real native balance', () => {
  const address = parseTargets([FULL]).valid[0];
  assert.ok(address !== undefined, 'the full address must parse');
  const status = describeBalance({ balanceWei: 0n, nonce: 0, tokenCount: 1 });
  const line = formatSummaryLine({ address, balanceWei: 0n, nonce: 0, status });
  assert.match(line, /0 ETH/);
  assert.match(line, /no ETH, tokens only \(cannot pay gas\)/);
  assert.match(line, /nonce\s+0/);
});

test('a token line shows the exact amount at the token decimals', () => {
  const line = formatTokenLine({ symbol: 'WETH', amount: 629_757_944_051_221n, decimals: 18 });
  assert.match(line, /^ {2}WETH\s+0\.000629757944051221$/);
});

const FLOOR = 5_000_000_000_000_000n; // 0.005 ETH, the MIN_SIGNER_ETH default

test('a signer with no ETH and no tokens names the likely cause', () => {
  const note = describeFundingFailure({ balanceWei: 0n, nonce: 0, requiredWei: FLOOR, tokens: [] });
  assert.match(note, /no ETH and no reserve tokens/);
  assert.match(note, /nothing has ever arrived at this address \(nonce 0\)/);
});

test('a used-but-empty signer is not described as never funded', () => {
  const note = describeFundingFailure({ balanceWei: 0n, nonce: 4, requiredWei: FLOOR, tokens: [] });
  assert.match(note, /has sent before/);
  assert.doesNotMatch(note, /nothing has ever arrived/);
});

test('a signer with no ETH but reserve tokens is told tokens cannot pay gas', () => {
  const note = describeFundingFailure({
    balanceWei: 0n,
    nonce: 0,
    requiredWei: FLOOR,
    tokens: [{ symbol: 'WETH', amount: 629_757_944_051_221n, decimals: 18 }],
  });
  assert.match(note, /no ETH at all/);
  assert.match(note, /WETH 0\.000629757944051221/);
  assert.match(note, /tokens cannot pay gas/);
  assert.doesNotMatch(note, /nothing has ever arrived/, 'tokens present means money did arrive');
});

test('more than three tokens are counted, not silently dropped', () => {
  const tokens = ['A', 'B', 'C', 'D'].map((symbol, index) => ({ symbol, amount: BigInt(index + 1), decimals: 0 }));
  const note = describeFundingFailure({ balanceWei: 0n, nonce: 1, requiredWei: FLOOR, tokens });
  assert.match(note, /\+1 more/);
});

test('a signer below the floor but holding ETH is told to top up', () => {
  const note = describeFundingFailure({ balanceWei: 1_000_000_000_000_000n, nonce: 3, requiredWei: FLOOR, tokens: [] });
  assert.match(note, /holds 0\.001 ETH, below the 0\.005 ETH floor/);
  assert.match(note, /can pay for about 1 normal send; top up to the 0\.005 ETH floor/);
  assert.doesNotMatch(note, /cannot pay for a normal send/);
});

test('a balance above the attempt cost but below the floor reports the real number of sends it pays for', () => {
  const note = describeFundingFailure({ balanceWei: 4_947_156_663_854_734n, nonce: 3, requiredWei: FLOOR, tokens: [] });
  assert.match(note, /holds 0\.004947156663854734 ETH, below the 0\.005 ETH floor/);
  assert.match(note, /can pay for about 6 normal sends; top up to the 0\.005 ETH floor/);
  assert.doesNotMatch(note, /cannot pay for a normal send/);
});

test('a balance below one attempt cost still says it cannot pay for a normal send', () => {
  const note = describeFundingFailure({ balanceWei: 500_000_000_000_000n, nonce: 3, requiredWei: FLOOR, tokens: [] });
  assert.match(note, /holds 0\.0005 ETH, below the 0\.005 ETH floor/);
  assert.match(note, /cannot pay for a normal send/);
});

test('a funded signer has no failure text', () => {
  assert.equal(describeFundingFailure({ balanceWei: FLOOR, nonce: 0, requiredWei: FLOOR, tokens: [] }), 'funded with ETH');
});

test('the command exits non-zero and never prints 0 ETH for a truncated address', () => {
  const run = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/balance.ts', TRUNCATED], {
    encoding: 'utf8',
    cwd: process.cwd(),
  });
  assert.notEqual(run.status, 0, 'a malformed address must not look like a successful read');
  assert.match(run.stderr, /39 hex chars, expected 40/);
  assert.match(run.stderr, /not "empty"/, 'the output states that nothing was read');
  assert.doesNotMatch(run.stdout, /0 ETH/, 'no balance line is invented for an address that was not read');
});
