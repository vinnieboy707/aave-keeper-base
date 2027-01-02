// PURPOSE: Test file that checks backfill cursor.test for aave-keeper-base.
import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceCursor, resolveBackfillRange, type BackfillCursor } from '../src/backfill-cursor.js';

function cursor(overrides: Partial<BackfillCursor> = {}): BackfillCursor {
  return { chain: 'base', chain_id: 8453, from_block: 1000, to_block: 1999, status: 'running', ...overrides };
}

test('backfill cursor: no cursor uses the default window', () => {
  const range = resolveBackfillRange({ defaultFrom: 500, requestedFrom: null, toBlock: 2000, cursor: null });
  assert.deepEqual(range, { fromBlock: 500, toBlock: 2000, resumed: false });
});

test('backfill cursor: re-run resumes after the last scanned block', () => {
  const range = resolveBackfillRange({ defaultFrom: 500, requestedFrom: null, toBlock: 2000, cursor: cursor() });
  assert.deepEqual(range, { fromBlock: 2000, toBlock: 2000, resumed: true });
});

test('backfill cursor: a completed cursor resumes when new blocks exist', () => {
  const range = resolveBackfillRange({ defaultFrom: 500, requestedFrom: null, toBlock: 2500, cursor: cursor({ to_block: 1999, status: 'complete' }) });
  assert.deepEqual(range, { fromBlock: 2000, toBlock: 2500, resumed: true });
});

test('backfill cursor: a failed cursor resumes from its last scanned block', () => {
  const range = resolveBackfillRange({ defaultFrom: 500, requestedFrom: null, toBlock: 2000, cursor: cursor({ to_block: 1499, status: 'failed' }) });
  assert.deepEqual(range, { fromBlock: 1500, toBlock: 2000, resumed: true });
});

test('backfill cursor: a cursor older than the default window does not shorten it', () => {
  const range = resolveBackfillRange({ defaultFrom: 1800, requestedFrom: null, toBlock: 2000, cursor: cursor({ to_block: 1200 }) });
  assert.deepEqual(range, { fromBlock: 1800, toBlock: 2000, resumed: false });
});

test('backfill cursor: an explicit from-block restarts at that block', () => {
  const range = resolveBackfillRange({ defaultFrom: 500, requestedFrom: 100, toBlock: 2000, cursor: cursor({ status: 'complete' }) });
  assert.deepEqual(range, { fromBlock: 100, toBlock: 2000, resumed: false });
});

test('backfill cursor: nothing to scan when the cursor reached the target block', () => {
  const range = resolveBackfillRange({ defaultFrom: 500, requestedFrom: null, toBlock: 2000, cursor: cursor({ to_block: 2000, status: 'complete' }) });
  assert.equal(range.fromBlock, 2001);
  assert.equal(range.resumed, true);
  assert.ok(range.fromBlock > range.toBlock);
});

test('backfill cursor: failed before the first chunk keeps the range start for the next run', () => {
  const row = advanceCursor({ chain: 'base', chainId: 8453, fromBlock: 1000, lastScannedBlock: 999, status: 'failed', nowMs: 0 });
  assert.equal(row.status, 'failed');
  assert.equal(row.to_block, 999);
  const range = resolveBackfillRange({ defaultFrom: 500, requestedFrom: null, toBlock: 2000, cursor: { ...row } });
  assert.equal(range.fromBlock, 1000);
});

test('backfill cursor: a running cursor stores the last chunk end', () => {
  const row = advanceCursor({ chain: 'base', chainId: 8453, fromBlock: 1000, lastScannedBlock: 1999, status: 'running', nowMs: Date.UTC(2027, 0, 2) });
  assert.deepEqual(row, {
    chain: 'base',
    chain_id: 8453,
    from_block: 1000,
    to_block: 1999,
    status: 'running',
    updated_at: '2027-01-02T00:00:00.000Z',
  });
});
