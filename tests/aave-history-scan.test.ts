// PURPOSE: Test file that checks aave history scan.test for aave-keeper-base.
/**
 * Guards for the resumable Aave V3 Ethereum mainnet Borrow-log history scan.
 *
 * A failed chunk is FAILED with null counts, never zero; a failed host is
 * retried on the second host; a malformed response is never zero; resume keeps
 * every finished range exactly once and never refetches it; a skipped or
 * repeated range is refused; the saved manifest covers every planned chunk
 * once with its host and Pacific read time.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import {
  AAVE_V3_DEPLOYMENT_BLOCK,
  AAVE_V3_POOL,
  BORROW_TOPIC,
  HISTORY_SCAN_HOSTS,
  HISTORY_SCAN_SCHEMA,
  borrowersFromLogs,
  digestBorrowers,
  formatPacificTime,
  hostOrderForChunk,
  pendingChunkRanges,
  planHistoryScan,
  recordChunkDone,
  recordChunkFailed,
  runHistoryScan,
  scanPendingChunk,
  validateCheckpoint,
  validateCompletedCheckpoint,
} from '../src/aave-history-scan.js';
import type {
  ChunkAttempt,
  ChunkDone,
  ChunkFailed,
  ChunkRange,
  ChunkRecord,
  HistoryScanPlan,
} from '../src/aave-history-scan.js';

const AT = new Date('2026-12-23T20:00:00.000Z');
const AT_PT = '2026-12-23 12:00:00 PST';
const HOSTS = ['etherscan-v2', 'tenderly-rpc'];
const BORROWER_A = '0x1111111111111111111111111111111111111111';
const BORROWER_B = '0x2222222222222222222222222222222222222222';
const BORROWER_C = '0x3333333333333333333333333333333333333333';

function chunkAt(plan: HistoryScanPlan, index: number): ChunkRange {
  const range = plan.chunks[index];
  if (range === undefined) throw new Error(`test plan has no chunk ${index}`);
  return range;
}

function topicFor(address: string): string {
  return `0x${'0'.repeat(24)}${address.slice(2)}`;
}

function fakeLog(block: number, borrower: string): Record<string, unknown> {
  return {
    address: AAVE_V3_POOL,
    topics: [BORROW_TOPIC, `0x${'ab'.repeat(32)}`, topicFor(borrower.toUpperCase())],
    blockNumber: `0x${block.toString(16)}`,
    data: '0x',
  };
}

function fakeAttempt(host: string, error = 'fake host failure'): ChunkAttempt {
  return { host, status: 'FAILED', readAtUtc: AT.toISOString(), readAtPt: AT_PT, error };
}

function done(record: ChunkRecord | undefined): ChunkDone {
  if (record === undefined) throw new Error('expected a chunk record');
  if (record.status !== 'done') throw new Error(`expected a done chunk, got ${record.status}`);
  return record;
}

function failed(record: ChunkRecord | undefined): ChunkFailed {
  if (record === undefined) throw new Error('expected a chunk record');
  if (record.status !== 'FAILED') throw new Error(`expected a FAILED chunk, got ${record.status}`);
  return record;
}

test('planHistoryScan covers every block once from deployment to a pinned head', () => {
  const plan = planHistoryScan({
    fromBlock: AAVE_V3_DEPLOYMENT_BLOCK,
    toBlock: AAVE_V3_DEPLOYMENT_BLOCK + 104_999,
    chunkBlocks: 50_000,
  });
  assert.equal(plan.chunkCount, 3);
  assert.deepEqual(
    plan.chunks.map((range) => [range.index, range.fromBlock, range.toBlock]),
    [
      [0, 16291127, 16341126],
      [1, 16341127, 16391126],
      [2, 16391127, 16396126],
    ],
  );
  let next = plan.fromBlock;
  let blocks = 0;
  for (const range of plan.chunks) {
    assert.equal(range.fromBlock, next);
    assert.ok(range.toBlock >= range.fromBlock);
    blocks += range.toBlock - range.fromBlock + 1;
    next = range.toBlock + 1;
  }
  assert.equal(blocks, plan.toBlock - plan.fromBlock + 1);
  assert.equal(next, plan.toBlock + 1);
  assert.throws(() => planHistoryScan({ fromBlock: 10, toBlock: 9, chunkBlocks: 5 }), /below fromBlock/);
  assert.throws(() => planHistoryScan({ fromBlock: 0, toBlock: 9, chunkBlocks: 0 }), /chunkBlocks must be a positive/);
});

test('a failed chunk is FAILED with null counts, never zero, and validation rejects a recorded zero', () => {
  const plan = planHistoryScan({ fromBlock: 100, toBlock: 249, chunkBlocks: 50 });
  const range0 = chunkAt(plan, 0);
  const range1 = chunkAt(plan, 1);
  const done0 = recordChunkDone(range0, 'etherscan-v2', [], AT).record;
  const failed1 = recordChunkFailed(
    range1,
    [fakeAttempt('etherscan-v2'), fakeAttempt('tenderly-rpc')],
    'both hosts failed',
    AT,
  );
  assert.equal(failed1.status, 'FAILED');
  assert.equal(failed1.host, null);
  assert.equal(failed1.logCount, null);
  assert.equal(failed1.borrowerCount, null);
  assert.equal(failed1.borrowerDigest, null);
  assert.equal(failed1.readAtUtc, AT.toISOString());
  assert.equal(failed1.readAtPt, AT_PT);
  assert.equal(failed1.attempts.length, 2);
  assert.deepEqual(failed1.attempts.map((attempt) => attempt.host), ['etherscan-v2', 'tenderly-rpc']);
  assert.doesNotThrow(() => validateCheckpoint(plan, [done0, failed1]));

  // The guard: a failed chunk recorded as zero must be refused.
  const zeroLogs: unknown = { ...failed1, logCount: 0 };
  assert.throws(
    () => validateCheckpoint(plan, [done0, zeroLogs]),
    /failed chunk must record logCount null, never 0/,
  );
  const zeroBorrowers: unknown = { ...failed1, borrowerCount: 0 };
  assert.throws(
    () => validateCheckpoint(plan, [done0, zeroBorrowers]),
    /failed chunk must record borrowerCount null, never 0/,
  );

  // A failed chunk that was not retried on a second host is refused.
  const oneHost = recordChunkFailed(range1, [fakeAttempt('etherscan-v2')], 'only one host tried', AT);
  assert.throws(
    () => validateCheckpoint(plan, [done0, oneHost]),
    /failed chunk must be retried on a second host/,
  );
});

test('a failed host or malformed log response retries on the second host and never becomes zero', async () => {
  const plan = planHistoryScan({ fromBlock: 100, toBlock: 199, chunkBlocks: 50 });
  const range = chunkAt(plan, 0);
  const calls: string[] = [];
  const retried = await scanPendingChunk({
    range,
    hosts: HOSTS,
    now: () => AT,
    fetchChunk: async (asked, host) => {
      assert.deepEqual(asked, range);
      calls.push(host);
      if (host === 'etherscan-v2') throw new Error('HTTP 502');
      return [fakeLog(110, BORROWER_A), fakeLog(120, BORROWER_A), fakeLog(130, BORROWER_B)];
    },
  });
  assert.deepEqual(calls, ['etherscan-v2', 'tenderly-rpc']);
  const retriedRecord = done(retried.record);
  assert.equal(retriedRecord.host, 'tenderly-rpc');
  assert.equal(retriedRecord.readAtUtc, AT.toISOString());
  assert.equal(retriedRecord.readAtPt, AT_PT);
  assert.equal(retriedRecord.logCount, 3);
  assert.equal(retriedRecord.borrowerCount, 2);
  assert.deepEqual(retried.borrowers, [BORROWER_A, BORROWER_B]);
  assert.equal(retriedRecord.borrowerDigest, digestBorrowers([BORROWER_B, BORROWER_A]));
  assert.equal(retriedRecord.attempts.length, 1);
  assert.equal(retriedRecord.attempts[0]?.host, 'etherscan-v2');
  assert.equal(retriedRecord.attempts[0]?.status, 'FAILED');
  assert.match(retriedRecord.attempts[0]?.error ?? '', /HTTP 502/);

  // A malformed response from the first host is a failed attempt, never zero.
  // The second host answers with a genuine empty array: that is done with 0 logs.
  const malformedCalls: string[] = [];
  const malformed = await scanPendingChunk({
    range,
    hosts: HOSTS,
    now: () => AT,
    fetchChunk: async (_asked, host) => {
      malformedCalls.push(host);
      return host === 'etherscan-v2'
        ? [{ address: AAVE_V3_POOL, topics: [], blockNumber: '0x6e' }]
        : [];
    },
  });
  assert.deepEqual(malformedCalls, ['etherscan-v2', 'tenderly-rpc']);
  const emptyChunk = done(malformed.record);
  assert.equal(emptyChunk.host, 'tenderly-rpc');
  assert.equal(emptyChunk.logCount, 0);
  assert.equal(emptyChunk.borrowerCount, 0);
  assert.equal(emptyChunk.attempts.length, 1);
  assert.equal(emptyChunk.attempts[0]?.host, 'etherscan-v2');
  assert.ok((emptyChunk.attempts[0]?.error ?? '').length > 0);
});

test('a chunk that fails on both hosts stops FAILED with null counts and resume retries only unfinished chunks', async () => {
  const plan = planHistoryScan({ fromBlock: 100, toBlock: 249, chunkBlocks: 50 });
  const calls: number[] = [];
  let mode: 'fail' | 'ok' = 'fail';
  const fetchChunk = async (range: ChunkRange, host: string): Promise<unknown[]> => {
    calls.push(range.index);
    if (range.index === 0) return [fakeLog(110, BORROWER_A)];
    if (range.index === 1) {
      if (mode === 'fail') throw new Error(`${host} down`);
      if (host === 'tenderly-rpc') throw new Error('tenderly down');
      return [fakeLog(160, BORROWER_B)];
    }
    return [fakeLog(220, BORROWER_A), fakeLog(230, BORROWER_C)];
  };

  const first = await runHistoryScan({ plan, existing: [], hosts: HOSTS, fetchChunk, now: () => AT });
  assert.deepEqual(calls, [0, 1, 1]);
  const firstFailed = failed(first.failed ?? undefined);
  assert.equal(firstFailed.index, 1);
  assert.equal(firstFailed.logCount, null);
  assert.equal(firstFailed.borrowerCount, null);
  assert.equal(firstFailed.attempts.length, 2);
  assert.deepEqual(firstFailed.attempts.map((attempt) => attempt.host), ['tenderly-rpc', 'etherscan-v2']);
  assert.deepEqual(
    first.chunks.map((record) => [record.index, record.status]),
    [
      [0, 'done'],
      [1, 'FAILED'],
    ],
  );
  assert.deepEqual(first.fetched, [0, 1]);
  assert.throws(() => validateCompletedCheckpoint(plan, first.chunks), /history scan is not complete/);

  // Resume: chunk 0 is done and must not be fetched again. Chunk 1 is retried:
  // tenderly fails first, etherscan answers. Chunk 2 then runs.
  calls.length = 0;
  mode = 'ok';
  const second = await runHistoryScan({ plan, existing: first.chunks, hosts: HOSTS, fetchChunk, now: () => AT });
  assert.equal(second.failed, null);
  assert.deepEqual(calls, [1, 1, 2]);
  assert.deepEqual(second.fetched, [1, 2]);
  assert.deepEqual(second.chunks.map((record) => record.index), [0, 1, 2]);
  assert.ok(second.chunks.every((record) => record.status === 'done'));
  assert.deepEqual(second.chunks[0], first.chunks[0]);
  const resumed1 = done(second.chunks[1]);
  assert.equal(resumed1.host, 'etherscan-v2');
  assert.equal(resumed1.attempts.length, 1);
  assert.equal(resumed1.attempts[0]?.host, 'tenderly-rpc');
  assert.equal(resumed1.logCount, 1);
  assert.doesNotThrow(() => validateCompletedCheckpoint(plan, second.chunks));
});

test('resume keeps every finished range exactly once and validation refuses a skipped or repeated range', async () => {
  const plan = planHistoryScan({ fromBlock: 100, toBlock: 349, chunkBlocks: 50 });
  const done0 = recordChunkDone(chunkAt(plan, 0), 'etherscan-v2', [fakeLog(101, BORROWER_A)], AT).record;
  const done1 = recordChunkDone(chunkAt(plan, 1), 'tenderly-rpc', [fakeLog(160, BORROWER_B)], AT).record;
  const failed2 = recordChunkFailed(
    chunkAt(plan, 2),
    [fakeAttempt('etherscan-v2'), fakeAttempt('tenderly-rpc')],
    'both hosts failed',
    AT,
  );
  const existing = [done0, done1, failed2];

  // Resume guards: a checkpoint that skips a finished range or repeats one is refused.
  const skipped = [done0, recordChunkDone(chunkAt(plan, 2), 'etherscan-v2', [], AT).record];
  assert.throws(() => validateCheckpoint(plan, skipped), /skips planned chunk index 1/);
  assert.throws(() => validateCheckpoint(plan, [done0, done1, done1]), /repeats chunk index 1/);

  // Only unfinished chunks are pending; finished chunks 0 and 1 are never returned.
  assert.deepEqual(
    pendingChunkRanges(plan, existing).map((range) => range.index),
    [2, 3, 4],
  );

  const fetched: number[] = [];
  const result = await runHistoryScan({
    plan,
    existing,
    hosts: HOSTS,
    now: () => AT,
    fetchChunk: async (range, host) => {
      fetched.push(range.index);
      if (range.index <= 1) throw new Error(`resume must not fetch finished range ${range.index}`);
      if (range.index === 2 && host === 'etherscan-v2') throw new Error('first host failed');
      return [fakeLog(range.fromBlock + 1, BORROWER_A)];
    },
  });
  assert.equal(result.failed, null);
  // Chunk 2 is retried on the second host; chunks 3 and 4 follow; 0 and 1 are not fetched.
  assert.deepEqual(fetched, [2, 2, 3, 4]);
  assert.deepEqual(result.fetched, [2, 3, 4]);
  assert.deepEqual(result.chunks.map((record) => record.index), [0, 1, 2, 3, 4]);
  assert.deepEqual(result.chunks[0], done0);
  assert.deepEqual(result.chunks[1], done1);
  for (const range of plan.chunks) {
    const matches = result.chunks.filter(
      (record) => record.fromBlock === range.fromBlock && record.toBlock === range.toBlock,
    );
    assert.equal(matches.length, 1, `resume must keep range ${range.fromBlock}..${range.toBlock} exactly once`);
  }
  assert.doesNotThrow(() => validateCompletedCheckpoint(plan, result.chunks));
});

test('host order, log borrower extraction and Pacific time helpers enforce their guards', () => {
  const plan = planHistoryScan({ fromBlock: 100, toBlock: 249, chunkBlocks: 50 });
  const range0 = chunkAt(plan, 0);
  const range1 = chunkAt(plan, 1);

  // Primary host rotates by chunk parity; the second host follows it.
  assert.deepEqual(hostOrderForChunk(range0, HOSTS), ['etherscan-v2', 'tenderly-rpc']);
  assert.deepEqual(hostOrderForChunk(range1, HOSTS), ['tenderly-rpc', 'etherscan-v2']);
  assert.deepEqual(hostOrderForChunk(range1, ['etherscan-v2']), ['etherscan-v2']);
  assert.throws(() => hostOrderForChunk(range0, []), /at least one history scan host is required/);

  // Borrower extraction sorts, dedupes and lowercases, and refuses malformed logs.
  const extracted = borrowersFromLogs(AAVE_V3_POOL, BORROW_TOPIC, range0, [
    fakeLog(110, BORROWER_B),
    fakeLog(120, BORROWER_A),
    fakeLog(130, BORROWER_B),
  ]);
  assert.deepEqual(extracted, [BORROWER_A, BORROWER_B]);
  assert.throws(
    () => borrowersFromLogs(AAVE_V3_POOL, BORROW_TOPIC, range0, 'not-an-array'),
    /is not a log array/,
  );
  assert.throws(
    () => borrowersFromLogs(AAVE_V3_POOL, BORROW_TOPIC, range0, [{ address: AAVE_V3_POOL, topics: [], blockNumber: '0x6e' }]),
    /is not a Borrow event/,
  );
  assert.throws(
    () => borrowersFromLogs(AAVE_V3_POOL, BORROW_TOPIC, range0, [fakeLog(99, BORROWER_A)]),
    /outside chunk/,
  );

  // Pacific time is PST in winter, PDT in summer, and refuses an invalid date.
  assert.equal(formatPacificTime(AT), AT_PT);
  assert.equal(formatPacificTime(new Date('2026-07-01T19:00:00.000Z')), '2026-07-01 12:00:00 PDT');
  assert.throws(() => formatPacificTime(new Date('nope')), /invalid date/);
});

interface SavedManifest {
  schema: string;
  fromBlock: number;
  toBlock: number;
  chunkBlocks: number;
  chunkCount: number;
  coverage: {
    plannedChunks: number;
    doneChunks: number;
    failedChunks: number;
    blocksCovered: number;
    totalBlocks: number;
    coveragePct: number;
    gaps: number;
  };
  counts: {
    borrowLogs: number;
    uniqueBorrowers: number;
    chunksByHost: Record<string, number>;
    retriedChunks: number;
    failedAttempts: number;
    failedChunks: number;
  };
  borrowerSetSha256: string;
  borrowerListFile: string;
  failures: unknown[];
  chunks: ChunkRecord[];
}

test('the saved full-history manifest covers every planned chunk once with host and PT read time', () => {
  const saved = JSON.parse(readFileSync('data/discovery/aave-history-scan-2026-12-23.json', 'utf8')) as SavedManifest;
  assert.equal(saved.schema, HISTORY_SCAN_SCHEMA);
  assert.equal(saved.fromBlock, AAVE_V3_DEPLOYMENT_BLOCK);
  assert.ok(saved.toBlock > 26674736, 'the scan target must be past the 2026-12-20 full-history head 26,674,736');
  const plan = planHistoryScan({
    fromBlock: saved.fromBlock,
    toBlock: saved.toBlock,
    chunkBlocks: saved.chunkBlocks,
  });
  assert.equal(saved.chunkCount, plan.chunkCount);
  assert.equal(saved.chunks.length, plan.chunkCount);
  const completed = validateCompletedCheckpoint(plan, saved.chunks);
  for (const record of completed) {
    assert.ok(record.host.length > 0, `chunk ${record.index} has no host`);
    assert.match(record.readAtPt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} (PST|PDT)$/);
    assert.ok(Number.isInteger(record.logCount) && record.logCount >= 0);
  }
  assert.equal(saved.coverage.plannedChunks, plan.chunkCount);
  assert.equal(saved.coverage.doneChunks, plan.chunkCount);
  assert.equal(saved.coverage.failedChunks, 0);
  assert.equal(saved.coverage.gaps, 0);
  assert.equal(saved.coverage.totalBlocks, saved.toBlock - saved.fromBlock + 1);
  assert.equal(saved.coverage.blocksCovered, saved.coverage.totalBlocks);
  assert.equal(saved.coverage.coveragePct, 100);
  assert.equal(saved.failures.length, 0);
  assert.equal(saved.counts.failedChunks, 0);
  assert.equal(
    saved.counts.borrowLogs,
    completed.reduce((sum, record) => sum + record.logCount, 0),
  );
  assert.ok(saved.counts.borrowLogs >= 943290, 'Borrow log count must include the 2026-12-20 full-history total 943,290');
  assert.ok(saved.counts.uniqueBorrowers >= 91154, 'borrower count must include the 2026-12-20 full-history total 91,154');
  assert.deepEqual(Object.keys(saved.counts.chunksByHost).sort(), [...HISTORY_SCAN_HOSTS].sort());
  assert.equal(
    Object.values(saved.counts.chunksByHost).reduce((sum, count) => sum + count, 0),
    plan.chunkCount,
  );
  assert.ok(saved.counts.retriedChunks >= 0);
  assert.ok(saved.counts.failedAttempts >= saved.counts.retriedChunks);

  // The full borrower list is committed outside the gitignored state folder so
  // a clean clone can use it; decompress it and verify the count and digest.
  assert.equal(saved.borrowerListFile, 'data/discovery/aave-history-borrowers-2026-12-23.txt.gz');
  const borrowerListText = gunzipSync(readFileSync(saved.borrowerListFile)).toString('utf8');
  const addresses = borrowerListText.split('\n').filter((line) => line !== '');
  assert.equal(addresses.length, saved.counts.uniqueBorrowers, 'persisted borrower list count must equal the manifest unique borrower count');
  assert.equal(addresses.length, 91750);
  assert.equal(new Set(addresses).size, addresses.length, 'persisted borrower list must not repeat an address');
  assert.deepEqual(addresses, [...addresses].sort(), 'persisted borrower list must stay sorted');
  assert.ok(addresses.every((address) => /^0x[0-9a-f]{40}$/.test(address)), 'every persisted line must be a lowercase 0x address');
  assert.equal(digestBorrowers(addresses), saved.borrowerSetSha256, 'persisted borrower list digest must equal the manifest borrowerSetSha256');
});
