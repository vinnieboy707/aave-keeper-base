// PURPOSE: Test file that checks db.test for aave-keeper-base.
/**
 * The records mirror's rules, without a database.
 *
 * The drift that matters here is silent: a line skipped because it did not
 * parse, a truncated local file copied over the mirror, a mirror holding a
 * different history. Each test below is one of those turning into a refusal.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { archiveDigest, auditRows, checkCursor, checkExisting, chunk, executionRows, pending } from '../src/db.js';
import type { ExecutionRecord } from '../src/records.js';

const H = (char: string): string => char.repeat(64);
const PREV = H('a');
const HASH1 = H('b');
const HASH2 = H('c');
const TS = '2026-12-05T00:00:00.000Z';

function line(seq: number, prev: string, hash: string): string {
  return JSON.stringify({ seq, ts: TS, prev, event: 'start', dryRun: true, hash });
}

test('auditRows keeps the event and strips the chain envelope', () => {
  const rows = auditRows([line(1, PREV, HASH1), '']);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], {
    seq: 1,
    ts: TS,
    prev: PREV,
    hash: HASH1,
    event: { event: 'start', dryRun: true },
  });
});

test('a line that is not JSON stops the sync instead of being skipped', () => {
  assert.throws(() => auditRows([line(1, PREV, HASH1), '{not json']), /line 2 is not JSON/);
});

test('a line without a chain envelope is refused', () => {
  assert.throws(() => auditRows([JSON.stringify({ seq: 1, ts: TS, event: 'start', hash: HASH1 })]), /prev hash/);
  assert.throws(() => auditRows([JSON.stringify({ seq: 1, ts: TS, prev: PREV, hash: 'nope' })]), /hash/);
  assert.throws(() => auditRows([JSON.stringify({ seq: 0, ts: TS, prev: PREV, hash: HASH1 })]), /positive integer seq/);
  assert.throws(() => auditRows([JSON.stringify({ seq: 1, ts: 'someday', prev: PREV, hash: HASH1 })]), /ISO timestamp/);
});

test('a cursor that the local chain does not contain is a refusal', () => {
  const rows = auditRows([line(1, PREV, HASH1)]);
  assert.throws(
    () => checkCursor(rows, { lastSeq: 9, lastHash: HASH2 }),
    /truncated, replaced or belongs to another host/,
  );
});

test('a cursor with the same seq but a different hash is a refusal', () => {
  const rows = auditRows([line(1, PREV, HASH1)]);
  assert.throws(() => checkCursor(rows, { lastSeq: 1, lastHash: HASH2 }), /The two disagree/);
  assert.doesNotThrow(() => checkCursor(rows, { lastSeq: 1, lastHash: HASH1 }));
});

test('a seq already mirrored under another hash is a refusal', () => {
  const rows = auditRows([line(1, PREV, HASH1), line(2, HASH1, HASH2)]);
  assert.throws(() => checkExisting([{ seq: 1, hash: HASH2 }], rows), /different history/);
  assert.doesNotThrow(() => checkExisting([{ seq: 1, hash: HASH1 }], rows));
});

test('pending returns only what is after the cursor', () => {
  const rows = auditRows([line(1, PREV, HASH1), line(2, HASH1, HASH2)]);
  assert.equal(pending(rows).length, 2);
  assert.deepEqual(pending(rows, { lastSeq: 1, lastHash: HASH1 }).map((row) => row.seq), [2]);
  assert.deepEqual(pending(rows, { lastSeq: 2, lastHash: HASH2 }), []);
});

test('executions are normalized for the schema and validated', () => {
  const record: ExecutionRecord = {
    seq: 2,
    ts: TS,
    hash: `0x${'AB'.repeat(32)}`,
    user: '0xBDF5CC5F73E81E5BE2D495F04BAC1A864372407A',
    block: 66_000_000,
    gasUsed: '1663253',
    payoutVerified: true,
    profitRaw: '12345',
  };
  const rows = executionRows([record]);
  assert.deepEqual(rows[0], {
    tx_hash: `0x${'ab'.repeat(32)}`,
    seq: 2,
    ts: TS,
    block: 66_000_000,
    borrower: '0xbdf5cc5f73e81e5be2d495f04bac1a864372407a',
    gas_used: '1663253',
    payout_verified: true,
    profit_raw: '12345',
  });

  assert.throws(() => executionRows([{ ...record, hash: '0xdeadbeef' }]), /32-byte transaction hash/);
  assert.throws(() => executionRows([{ ...record, user: 'vinnie' }]), /not an address/);
  assert.throws(() => executionRows([{ ...record, seq: 0 }]), /no audit seq/);
  assert.throws(() => executionRows([{ ...record, gasUsed: 'lots' }]), /non-numeric gasUsed/);
});

test('chunks are bounded and total', () => {
  const rows = [1, 2, 3, 4, 5];
  assert.deepEqual(chunk(rows, 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunk([], 2), []);
  assert.throws(() => chunk(rows, 0), /positive integer/);
});

test('the archive digest is the sha256 of the exact bytes', () => {
  assert.equal(archiveDigest('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
