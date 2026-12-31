// PURPOSE: Test file that checks aave health sweep.test for aave-keeper-base.
/**
 * Guards for the resumable Aave V3 Ethereum mainnet health sweep and
 * LiquidationCall history scan.
 *
 * A failed chunk or failed address read is FAILED with null counts, never zero;
 * a failed host is retried on the next host; a failed inner address read is
 * never zero; resume keeps every finished range exactly once and never refetches
 * it; a skipped or repeated range is refused; health and debt keep full
 * precision without rounding.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AAVE_V3_DEPLOYMENT_BLOCK,
  AAVE_V3_POOL,
  HEALTH_ONE_RAW,
  LIQUIDATION_EVENT_SIGNATURE,
  LIQUIDATION_SCAN_HOSTS,
  LIQUIDATION_TOPIC,
  MULTICALL3,
  addressesForChunk,
  buildAccountRow,
  decodeAccountData,
  digestAccountRows,
  digestAddressList,
  digestLiquidationEvents,
  hostOrderForChunk,
  liquidationEventsFromLogs,
  parseAggregate3Results,
  pendingHealthChunkRanges,
  pendingLiquidationChunkRanges,
  planHealthSweep,
  planLiquidationHistory,
  recordHealthChunkDone,
  recordHealthChunkFailed,
  recordLiquidationChunkDone,
  recordLiquidationChunkFailed,
  runHealthSweep,
  runLiquidationHistory,
  scanPendingHealthChunk,
  summariseLiquidations,
  validateAddressList,
  validateCompletedHealthCheckpoint,
  validateCompletedLiquidationCheckpoint,
  validateHealthCheckpoint,
  validateLiquidationCheckpoint,
} from '../src/aave-health-sweep.js';
import { readFileSync } from 'node:fs';
import { formatLosAngelesTime, formatScaled } from '../src/health-exact.js';
import type {
  AccountChunkRange,
  BlockChunkRange,
  FailedAttempt,
  HealthChunkRecord,
  HealthSweepPlan,
  LiquidationChunkRecord,
  LiquidationHistoryPlan,
} from '../src/aave-health-sweep.js';

const AT = new Date('2026-12-25T08:00:00.000Z');
const AT_PT = '2026-12-25 00:00:00 PST';
const BLOCK = 26706241;
const BLOCK_HASH = `0x${'ab'.repeat(32)}`;
const HEALTH_HOSTS = ['eth.drpc.org', 'mainnet.gateway.tenderly.co', 'ethereum-rpc.publicnode.com'];
const LIQ_HOSTS = [...LIQUIDATION_SCAN_HOSTS];
const A = '0x00000000000000000000000000000000000000a1';
const B = '0x00000000000000000000000000000000000000b2';
const C = '0x00000000000000000000000000000000000000c3';
const MAX_HEALTH = (1n << 256n) - 1n;

function hexWord(value: bigint): string {
  return value.toString(16).padStart(64, '0');
}

function rawAccount(input: {
  collateralBase: bigint;
  totalDebtBase: bigint;
  availableBorrowsBase?: bigint;
  liquidationThreshold?: bigint;
  ltv?: bigint;
  healthFactor: bigint;
}): string {
  return `0x${[
    input.collateralBase,
    input.totalDebtBase,
    input.availableBorrowsBase ?? 0n,
    input.liquidationThreshold ?? 8500n,
    input.ltv ?? 8000n,
    input.healthFactor,
  ]
    .map(hexWord)
    .join('')}`;
}

const BELOW_RAW = rawAccount({
  collateralBase: 120000000n,
  totalDebtBase: 1408984n,
  healthFactor: 228808134088108878n,
});
const HEALTHY_RAW = rawAccount({ collateralBase: 100000000000n, totalDebtBase: 100000000n, healthFactor: 1038501245832287225n });
const NO_DEBT_RAW = rawAccount({ collateralBase: 100000000n, totalDebtBase: 0n, healthFactor: MAX_HEALTH });

function addressesFor(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `0x${(index + 1).toString(16).padStart(40, '0')}`);
}

function chunkAt(plan: HealthSweepPlan, index: number): AccountChunkRange {
  const range = plan.chunks[index];
  if (range === undefined) throw new Error(`test plan has no health chunk ${index}`);
  return range;
}

function blockChunkAt(plan: LiquidationHistoryPlan, index: number): BlockChunkRange {
  const range = plan.chunks[index];
  if (range === undefined) throw new Error(`test plan has no liquidation chunk ${index}`);
  return range;
}

function fakeAttempt(host: string, error = 'fake host failure'): FailedAttempt {
  return { host, status: 'FAILED', readAtUtc: AT.toISOString(), readAtPt: AT_PT, error };
}

function fakeLog(block: number, user: string, tx: string, logIndex: number): Record<string, unknown> {
  return {
    address: AAVE_V3_POOL,
    topics: [LIQUIDATION_TOPIC, `0x${'11'.repeat(32)}`, `0x${'22'.repeat(32)}`, `0x${'0'.repeat(24)}${user.slice(2)}`],
    blockNumber: `0x${block.toString(16)}`,
    transactionHash: `0x${tx.repeat(32)}`,
    logIndex: `0x${logIndex.toString(16)}`,
  };
}

function done(record: HealthChunkRecord | undefined) {
  if (record === undefined) throw new Error('expected a health chunk record');
  if (record.status !== 'done') throw new Error(`expected done health chunk, got ${record.status}`);
  return record;
}

function failed(record: HealthChunkRecord | undefined) {
  if (record === undefined) throw new Error('expected a health chunk record');
  if (record.status !== 'FAILED') throw new Error(`expected FAILED health chunk, got ${record.status}`);
  return record;
}

function liquidityDone(record: LiquidationChunkRecord | undefined) {
  if (record === undefined) throw new Error('expected a liquidation chunk record');
  if (record.status !== 'done') throw new Error(`expected done liquidation chunk, got ${record.status}`);
  return record;
}

function liquidityFailed(record: LiquidationChunkRecord | undefined) {
  if (record === undefined) throw new Error('expected a liquidation chunk record');
  if (record.status !== 'FAILED') throw new Error(`expected FAILED liquidation chunk, got ${record.status}`);
  return record;
}

test('planHealthSweep covers every address once and addressesForChunk returns the exact slice', () => {
  const plan = planHealthSweep({ addressCount: 525, chunkSize: 250 });
  assert.equal(plan.chunkCount, 3);
  assert.deepEqual(
    plan.chunks.map((range) => [range.index, range.fromIndex, range.toIndex, range.addressCount]),
    [
      [0, 0, 249, 250],
      [1, 250, 499, 250],
      [2, 500, 524, 25],
    ],
  );
  let next = 0;
  let covered = 0;
  for (const range of plan.chunks) {
    assert.equal(range.fromIndex, next);
    assert.ok(range.toIndex >= range.fromIndex);
    covered += range.addressCount;
    next = range.toIndex + 1;
  }
  assert.equal(covered, plan.addressCount);
  assert.equal(next, plan.addressCount);
  const all = addressesFor(525);
  assert.equal(addressesForChunk(chunkAt(plan, 2), all).length, 25);
  assert.equal(addressesForChunk(chunkAt(plan, 2), all)[0], all[500]);
  assert.throws(() => addressesForChunk(chunkAt(plan, 2), all.slice(0, 100)), /outside the 100-address list/);
  assert.throws(() => planHealthSweep({ addressCount: 0, chunkSize: 10 }), /addressCount must be a positive/);
  assert.throws(() => planHealthSweep({ addressCount: 10, chunkSize: 0 }), /chunkSize must be a positive/);
});

test('full-precision health and debt decode without rounding and a failed inner read is FAILED', () => {
  const row = buildAccountRow(A, BELOW_RAW);
  assert.equal(row.healthFactorRaw, '228808134088108878');
  assert.equal(row.healthFactor, '0.228808134088108878');
  assert.equal(row.totalDebtBase, '1408984');
  assert.equal(row.debtUsd, '0.01408984');
  assert.equal(row.belowOne, true);
  const healthy = buildAccountRow(B, HEALTHY_RAW);
  assert.equal(healthy.healthFactor, '1.038501245832287225');
  assert.equal(healthy.debtUsd, '1.00000000');
  assert.equal(healthy.belowOne, false);
  const noDebt = buildAccountRow(C, NO_DEBT_RAW);
  assert.equal(noDebt.belowOne, false);
  assert.equal(noDebt.healthFactorRaw, MAX_HEALTH.toString());
  assert.equal(BigInt(noDebt.totalDebtBase), 0n);
  assert.ok(HEALTH_ONE_RAW === 1_000_000_000_000_000_000n);

  const decoded = decodeAccountData(BELOW_RAW);
  assert.equal(decoded.healthFactor, 228808134088108878n);
  assert.equal(decoded.totalDebtBase, 1408984n);
  assert.throws(() => decodeAccountData('0x1234'), /expected 6 32-byte words/);
  assert.throws(() => buildAccountRow('0xABC', BELOW_RAW), /lowercase 0x \+ 40 hex/);

  const rows = parseAggregate3Results(
    [A, B, C],
    [
      { success: true, returnData: BELOW_RAW },
      { success: true, returnData: HEALTHY_RAW },
      { success: true, returnData: NO_DEBT_RAW },
    ],
  );
  assert.equal(rows.length, 3);
  assert.equal(digestAccountRows(rows).length, 66);
  assert.throws(
    () =>
      parseAggregate3Results(
        [A, B, C],
        [
          { success: true, returnData: BELOW_RAW },
          { success: false, returnData: '0x' },
          { success: true, returnData: NO_DEBT_RAW },
        ],
      ),
    new RegExp(`address read FAILED for ${B}: getUserAccountData reverted inside the multicall`),
  );
  assert.throws(
    () => parseAggregate3Results([A, B], [{ success: true, returnData: BELOW_RAW }]),
    /multicall returned 1 result\(s\) for 2 address\(es\)/,
  );
  assert.throws(
    () => parseAggregate3Results([A], [{ success: true, returnData: '0xdead' }]),
    /getUserAccountData returned 6 chars/,
  );
});

test('a failed health chunk is FAILED with null counts, never zero, and validation rejects a recorded zero', () => {
  const plan = planHealthSweep({ addressCount: 525, chunkSize: 250 });
  const all = addressesFor(525);
  const range0 = chunkAt(plan, 0);
  const range1 = chunkAt(plan, 1);
  const rows0 = parseAggregate3Results(addressesForChunk(range0, all), addressesForChunk(range0, all).map(() => ({ success: true, returnData: HEALTHY_RAW })));
  const done0 = recordHealthChunkDone(range0, 'eth.drpc.org', BLOCK, BLOCK_HASH, rows0, AT).record;
  const failed1 = recordHealthChunkFailed(
    range1,
    BLOCK,
    BLOCK_HASH,
    [fakeAttempt('eth.drpc.org'), fakeAttempt('mainnet.gateway.tenderly.co'), fakeAttempt('ethereum-rpc.publicnode.com')],
    'all hosts failed',
    AT,
  );
  assert.equal(failed1.status, 'FAILED');
  assert.equal(failed1.host, null);
  assert.equal(failed1.okCount, null);
  assert.equal(failed1.belowCount, null);
  assert.equal(failed1.resultDigest, null);
  assert.equal(failed1.readAtUtc, AT.toISOString());
  assert.equal(failed1.readAtPt, AT_PT);
  assert.equal(failed1.attempts.length, 3);
  assert.doesNotThrow(() => validateHealthCheckpoint(plan, [done0, failed1]));

  // The guard: a failed chunk recorded as zero addresses or zero below 1.00 must be refused.
  const zeroOk: unknown = { ...failed1, okCount: 0 };
  assert.throws(
    () => validateHealthCheckpoint(plan, [done0, zeroOk]),
    /failed chunk must record okCount null, never 0/,
  );
  const zeroBelow: unknown = { ...failed1, belowCount: 0 };
  assert.throws(
    () => validateHealthCheckpoint(plan, [done0, zeroBelow]),
    /failed chunk must record belowCount null, never 0/,
  );
  const numericOk: unknown = { ...failed1, okCount: 250 };
  assert.throws(
    () => validateHealthCheckpoint(plan, [done0, numericOk]),
    /failed chunk must record okCount null, never 250/,
  );

  // A failed chunk that was not retried on a second host is refused.
  const oneHost = recordHealthChunkFailed(range1, BLOCK, BLOCK_HASH, [fakeAttempt('eth.drpc.org')], 'only one host tried', AT);
  assert.throws(
    () => validateHealthCheckpoint(plan, [done0, oneHost]),
    /failed chunk must be retried on a second host/,
  );
});

test('a failed host or failed address read retries on the next host and never becomes zero', async () => {
  const plan = planHealthSweep({ addressCount: 4, chunkSize: 4 });
  const range = chunkAt(plan, 0);
  const all = addressesFor(4);
  const calls: string[] = [];
  const retried = await scanPendingHealthChunk({
    range,
    addresses: all,
    blockNumber: BLOCK,
    blockHash: BLOCK_HASH,
    hosts: HEALTH_HOSTS,
    now: () => AT,
    fetchChunk: async (_asked, askedAddresses, host) => {
      assert.deepEqual(askedAddresses, all);
      calls.push(host);
      if (host === 'eth.drpc.org') throw new Error('HTTP 502');
      return askedAddresses.map((_address, index) => ({
        success: true,
        returnData: index === 2 ? BELOW_RAW : HEALTHY_RAW,
      }));
    },
  });
  assert.deepEqual(calls, ['eth.drpc.org', 'mainnet.gateway.tenderly.co']);
  const retriedRecord = done(retried.record);
  assert.equal(retriedRecord.host, 'mainnet.gateway.tenderly.co');
  assert.equal(retriedRecord.okCount, 4);
  assert.equal(retriedRecord.belowCount, 1);
  assert.equal(retriedRecord.attempts.length, 1);
  assert.equal(retriedRecord.attempts[0]?.host, 'eth.drpc.org');
  assert.match(retriedRecord.attempts[0]?.error ?? '', /HTTP 502/);

  // A failed inner address read on the first host is a FAILED attempt, never
  // zero; the second host answers with a genuine done chunk with zero below 1.00.
  const innerCalls: string[] = [];
  const inner = await scanPendingHealthChunk({
    range,
    addresses: all,
    blockNumber: BLOCK,
    blockHash: BLOCK_HASH,
    hosts: HEALTH_HOSTS,
    now: () => AT,
    fetchChunk: async (_asked, askedAddresses, host) => {
      innerCalls.push(host);
      if (host === 'eth.drpc.org') {
        return askedAddresses.map(() => ({ success: true, returnData: HEALTHY_RAW })).map((hit, index) =>
          index === 2 ? { success: false, returnData: '0x' } : hit,
        );
      }
      return askedAddresses.map(() => ({ success: true, returnData: HEALTHY_RAW }));
    },
  });
  assert.deepEqual(innerCalls, ['eth.drpc.org', 'mainnet.gateway.tenderly.co']);
  const innerRecord = done(inner.record);
  assert.equal(innerRecord.host, 'mainnet.gateway.tenderly.co');
  assert.equal(innerRecord.okCount, 4);
  assert.equal(innerRecord.belowCount, 0);
  assert.equal(innerRecord.attempts.length, 1);
  assert.match(innerRecord.attempts[0]?.error ?? '', /address read FAILED/);
});

test('a health chunk that fails on both hosts stops FAILED with null counts and resume retries only unfinished chunks', async () => {
  const plan = planHealthSweep({ addressCount: 5, chunkSize: 2 });
  const all = addressesFor(5);
  const calls: number[] = [];
  let mode: 'fail' | 'ok' = 'fail';
  const fetchChunk = async (range: AccountChunkRange, askedAddresses: readonly string[], host: string): Promise<unknown> => {
    calls.push(range.index);
    if (range.index === 0) {
      return askedAddresses.map(() => ({ success: true, returnData: BELOW_RAW }));
    }
    if (range.index === 1) {
      if (mode === 'fail') throw new Error(`${host} down`);
      if (host === 'mainnet.gateway.tenderly.co') throw new Error('tenderly down');
      return askedAddresses.map(() => ({ success: true, returnData: HEALTHY_RAW }));
    }
    return askedAddresses.map(() => ({ success: true, returnData: HEALTHY_RAW }));
  };

  const first = await runHealthSweep({
    plan,
    addresses: all,
    blockNumber: BLOCK,
    blockHash: BLOCK_HASH,
    existing: [],
    hosts: HEALTH_HOSTS,
    fetchChunk,
    now: () => AT,
  });
  // Chunk 0 on eth.drpc.org; chunk 1 rotates to tenderly, then ethereum-rpc, then eth.drpc.org and all fail.
  assert.deepEqual(calls, [0, 1, 1, 1]);
  const firstFailed = failed(first.failed ?? undefined);
  assert.equal(firstFailed.index, 1);
  assert.equal(firstFailed.okCount, null);
  assert.equal(firstFailed.belowCount, null);
  assert.equal(firstFailed.attempts.length, 3);
  assert.deepEqual(
    first.chunks.map((record) => [record.index, record.status]),
    [
      [0, 'done'],
      [1, 'FAILED'],
    ],
  );
  assert.throws(() => validateCompletedHealthCheckpoint(plan, first.chunks), /health sweep is not complete/);

  calls.length = 0;
  mode = 'ok';
  const second = await runHealthSweep({
    plan,
    addresses: all,
    blockNumber: BLOCK,
    blockHash: BLOCK_HASH,
    existing: first.chunks,
    hosts: HEALTH_HOSTS,
    fetchChunk,
    now: () => AT,
  });
  assert.equal(second.failed, null);
  // Chunk 1 is retried on tenderly (fails) then ethereum-rpc (answers); chunk 2 follows; 0 is never fetched again.
  assert.deepEqual(calls, [1, 1, 2]);
  assert.deepEqual(second.fetched, [1, 2]);
  assert.deepEqual(second.chunks.map((record) => record.index), [0, 1, 2]);
  assert.ok(second.chunks.every((record) => record.status === 'done'));
  assert.deepEqual(second.chunks[0], first.chunks[0]);
  const resumed1 = done(second.chunks[1]);
  assert.equal(resumed1.host, 'ethereum-rpc.publicnode.com');
  assert.equal(resumed1.attempts.length, 1);
  assert.equal(resumed1.attempts[0]?.host, 'mainnet.gateway.tenderly.co');
  assert.equal(resumed1.okCount, 2);
  assert.doesNotThrow(() => validateCompletedHealthCheckpoint(plan, second.chunks));
});

test('resume keeps every finished health range exactly once and validation refuses a skipped or repeated range', async () => {
  const plan = planHealthSweep({ addressCount: 5, chunkSize: 1 });
  const all = addressesFor(5);
  const done0 = recordHealthChunkDone(
    chunkAt(plan, 0),
    'eth.drpc.org',
    BLOCK,
    BLOCK_HASH,
    parseAggregate3Results([all[0] as string], [{ success: true, returnData: HEALTHY_RAW }]),
    AT,
  ).record;
  const done1 = recordHealthChunkDone(
    chunkAt(plan, 1),
    'mainnet.gateway.tenderly.co',
    BLOCK,
    BLOCK_HASH,
    parseAggregate3Results([all[1] as string], [{ success: true, returnData: HEALTHY_RAW }]),
    AT,
  ).record;
  const failed2 = recordHealthChunkFailed(
    chunkAt(plan, 2),
    BLOCK,
    BLOCK_HASH,
    [fakeAttempt('eth.drpc.org'), fakeAttempt('mainnet.gateway.tenderly.co')],
    'both hosts failed',
    AT,
  );
  const existing = [done0, done1, failed2];

  // Resume guards: a checkpoint that skips a finished range or repeats one is refused.
  const skipped = [
    done0,
    recordHealthChunkDone(
      chunkAt(plan, 2),
      'eth.drpc.org',
      BLOCK,
      BLOCK_HASH,
      parseAggregate3Results([all[2] as string], [{ success: true, returnData: HEALTHY_RAW }]),
      AT,
    ).record,
  ];
  assert.throws(() => validateHealthCheckpoint(plan, skipped), /skips planned chunk index 1/);
  assert.throws(() => validateHealthCheckpoint(plan, [done0, done1, done1]), /repeats chunk index 1/);

  assert.deepEqual(
    pendingHealthChunkRanges(plan, existing).map((range) => range.index),
    [2, 3, 4],
  );

  const fetched: number[] = [];
  const result = await runHealthSweep({
    plan,
    addresses: all,
    blockNumber: BLOCK,
    blockHash: BLOCK_HASH,
    existing,
    hosts: HEALTH_HOSTS,
    fetchChunk: async (range, askedAddresses, host) => {
      fetched.push(range.index);
      if (range.index <= 1) throw new Error(`resume must not fetch finished range ${range.index}`);
      if (range.index === 2 && host === 'ethereum-rpc.publicnode.com') throw new Error('first host failed');
      return askedAddresses.map(() => ({ success: true, returnData: HEALTHY_RAW }));
    },
    now: () => AT,
  });
  assert.equal(result.failed, null);
  // Chunk 2 rotates to ethereum-rpc first and fails, then eth.drpc.org answers; chunks 3 and 4 follow; 0 and 1 are not fetched.
  assert.deepEqual(fetched, [2, 2, 3, 4]);
  assert.deepEqual(result.fetched, [2, 3, 4]);
  assert.deepEqual(result.chunks.map((record) => record.index), [0, 1, 2, 3, 4]);
  assert.deepEqual(result.chunks[0], done0);
  assert.deepEqual(result.chunks[1], done1);
  for (const range of plan.chunks) {
    const matches = result.chunks.filter(
      (record) => record.fromIndex === range.fromIndex && record.toIndex === range.toIndex,
    );
    assert.equal(matches.length, 1, `resume must keep range ${range.fromIndex}..${range.toIndex} exactly once`);
  }
  assert.doesNotThrow(() => validateCompletedHealthCheckpoint(plan, result.chunks));
});

test('host order, address list and Pacific time helpers enforce their guards', () => {
  const plan = planHealthSweep({ addressCount: 5, chunkSize: 5 });
  const range0 = chunkAt(plan, 0);
  const range1 = { ...range0, index: 1 };
  assert.deepEqual(hostOrderForChunk(range0, HEALTH_HOSTS), [
    'eth.drpc.org',
    'mainnet.gateway.tenderly.co',
    'ethereum-rpc.publicnode.com',
  ]);
  assert.deepEqual(hostOrderForChunk(range1, HEALTH_HOSTS), [
    'mainnet.gateway.tenderly.co',
    'ethereum-rpc.publicnode.com',
    'eth.drpc.org',
  ]);
  assert.deepEqual(hostOrderForChunk({ index: 2 }, HEALTH_HOSTS), [
    'ethereum-rpc.publicnode.com',
    'eth.drpc.org',
    'mainnet.gateway.tenderly.co',
  ]);
  assert.throws(() => hostOrderForChunk(range0, []), /at least one scan host is required/);

  const list = [A, B, C];
  assert.doesNotThrow(() => validateAddressList(list, { count: 3, digest: digestAddressList(list) }));
  assert.throws(() => validateAddressList([A, A]), /repeats/);
  assert.throws(() => validateAddressList([B, A]), /not sorted/);
  assert.throws(() => validateAddressList([A.toUpperCase()]), /not a lowercase 0x address/);
  assert.throws(() => validateAddressList(list, { digest: `0x${'00'.repeat(32)}` }), /does not match expected/);
  assert.equal(formatLosAngelesTime(AT), AT_PT);
  assert.ok(HEALTH_HOSTS.length >= 2);
  assert.equal(MULTICALL3.toLowerCase(), '0xca11bde05977b3631167028862be2a173976ca11');
  assert.equal(BLOCK > AAVE_V3_DEPLOYMENT_BLOCK, true);
});

test('liquidation history chunks: failed chunk is never zero and resume refuses skipped or repeated ranges', async () => {
  const plan = planLiquidationHistory({ fromBlock: 100, toBlock: 249, chunkBlocks: 50 });
  assert.equal(plan.chunkCount, 3);
  const range0 = blockChunkAt(plan, 0);
  const range1 = blockChunkAt(plan, 1);
  const range2 = blockChunkAt(plan, 2);
  const logs0 = [fakeLog(110, A, 'aa', 0), fakeLog(120, B, 'bb', 1)];
  const done0 = recordLiquidationChunkDone(range0, 'etherscan-v2', logs0, AT).record;
  assert.equal(done0.logCount, 2);
  assert.equal(done0.liquidatedCount, 2);
  assert.equal(done0.readAtPt, AT_PT);
  assert.equal(digestLiquidationEvents(recordLiquidationChunkDone(range0, 'etherscan-v2', logs0, AT).events).length, 66);

  const failed1 = recordLiquidationChunkFailed(
    range1,
    [fakeAttempt('tenderly-rpc'), fakeAttempt('etherscan-v2')],
    'both hosts failed',
    AT,
  );
  assert.equal(failed1.host, null);
  assert.equal(failed1.logCount, null);
  assert.equal(failed1.liquidatedCount, null);
  assert.equal(failed1.eventDigest, null);
  assert.doesNotThrow(() => validateLiquidationCheckpoint(plan, [done0, failed1]));
  assert.throws(
    () => validateLiquidationCheckpoint(plan, [done0, { ...failed1, logCount: 0 }]),
    /failed chunk must record logCount null, never 0/,
  );
  assert.throws(
    () => validateLiquidationCheckpoint(plan, [done0, { ...failed1, liquidatedCount: 0 }]),
    /failed chunk must record liquidatedCount null, never 0/,
  );
  assert.throws(
    () => validateLiquidationCheckpoint(plan, [done0, { ...failed1, attempts: [fakeAttempt('tenderly-rpc')] }]),
    /failed chunk must be retried on a second host/,
  );

  // Skip and repeat guards for liquidation history.
  const done2 = recordLiquidationChunkDone(range2, 'etherscan-v2', [], AT).record;
  assert.throws(() => validateLiquidationCheckpoint(plan, [done0, done2]), /skips planned chunk index 1/);
  assert.throws(() => validateLiquidationCheckpoint(plan, [done0, done0]), /repeats chunk index 0/);
  assert.deepEqual(
    pendingLiquidationChunkRanges(plan, [done0, failed1]).map((range) => range.index),
    [1, 2],
  );

  const calls: number[] = [];
  const resumed = await runLiquidationHistory({
    plan,
    existing: [done0, failed1],
    hosts: LIQ_HOSTS,
    now: () => AT,
    fetchChunk: async (range, host) => {
      calls.push(range.index);
      if (range.index < 1) throw new Error(`resume must not fetch finished range ${range.index}`);
      if (range.index === 1 && host === 'tenderly-rpc') throw new Error('tenderly failed');
      return range.index === 1 ? [fakeLog(160, C, 'cc', 2)] : [];
    },
  });
  assert.equal(resumed.failed, null);
  // Chunk 1 tries etherscan first and etherscan answers; chunk 2 tries etherscan; chunk 0 is not fetched.
  assert.deepEqual(calls, [1, 2]);
  assert.deepEqual(resumed.fetched, [1, 2]);
  assert.deepEqual(resumed.chunks.map((record) => record.index), [0, 1, 2]);
  const resumed1 = liquidityDone(resumed.chunks[1]);
  assert.equal(resumed1.host, 'etherscan-v2');
  assert.equal(resumed1.logCount, 1);
  assert.equal(resumed1.liquidatedCount, 1);
  const resumed2 = liquidityDone(resumed.chunks[2]);
  assert.equal(resumed2.logCount, 0);
  assert.equal(resumed2.liquidatedCount, 0);
  assert.doesNotThrow(() => validateCompletedLiquidationCheckpoint(plan, resumed.chunks));

  // A malformed log response is a FAILED host attempt; if every host fails the chunk stops FAILED with null counts.
  const failedRun = await runLiquidationHistory({
    plan,
    existing: [],
    hosts: LIQ_HOSTS,
    now: () => AT,
    fetchChunk: async (_range, host) => {
      if (host === 'etherscan-v2') return [{ address: AAVE_V3_POOL, topics: [], blockNumber: '0x6e' }];
      throw new Error('tenderly down');
    },
  });
  const stopped = liquidityFailed(failedRun.failed ?? undefined);
  assert.equal(stopped.index, 0);
  assert.equal(stopped.logCount, null);
  assert.equal(stopped.liquidatedCount, null);
  assert.equal(stopped.attempts.length, 2);
  assert.match(stopped.attempts[0]?.error ?? '', /is not a LiquidationCall event/);
});

test('liquidation log parsing, latest-event summary and event guards enforce their rules', () => {
  const plan = planLiquidationHistory({ fromBlock: 100, toBlock: 149, chunkBlocks: 50 });
  const range = blockChunkAt(plan, 0);
  const events = liquidationEventsFromLogs(
    AAVE_V3_POOL,
    LIQUIDATION_TOPIC,
    range,
    [fakeLog(140, A, 'cc', 4), fakeLog(110, A, 'aa', 1), fakeLog(145, B, 'bb', 0)],
  );
  assert.deepEqual(
    events.map((event) => [event.user, event.blockNumber, event.logIndex]),
    [
      [A, 110, 1],
      [A, 140, 4],
      [B, 145, 0],
    ],
  );
  const summary = summariseLiquidations(events);
  assert.equal(summary.get(A)?.blockNumber, 140);
  assert.equal(summary.get(A)?.transactionHash, `0x${'cc'.repeat(32)}`);
  assert.equal(summary.get(B)?.logIndex, 0);
  assert.equal(summary.has(C), false);

  assert.throws(() => liquidationEventsFromLogs(AAVE_V3_POOL, LIQUIDATION_TOPIC, range, 'nope'), /is not a log array/);
  assert.throws(
    () => liquidationEventsFromLogs(AAVE_V3_POOL, LIQUIDATION_TOPIC, range, [{ address: AAVE_V3_POOL, topics: [], blockNumber: '0x6e' }]),
    /is not a LiquidationCall event/,
  );
  assert.throws(
    () => liquidationEventsFromLogs(AAVE_V3_POOL, LIQUIDATION_TOPIC, range, [fakeLog(99, A, 'aa', 0)]),
    /outside chunk/,
  );
  assert.throws(
    () =>
      liquidationEventsFromLogs(AAVE_V3_POOL, LIQUIDATION_TOPIC, range, [
        fakeLog(110, A, 'aa', 0),
        fakeLog(111, B, 'aa', 0),
      ]),
    /appears twice/,
  );
  assert.equal(LIQUIDATION_EVENT_SIGNATURE, 'LiquidationCall(address,address,address,uint256,uint256,address,bool)');
  assert.match(LIQUIDATION_TOPIC, /^0x[0-9a-f]{64}$/);
});

interface SavedHealthSweep {
  schema: string;
  chainId: number;
  pool: string;
  mode: string;
  addressList: { file: string; count: number; digest: string };
  plan: { chunkSize: number; chunkCount: number; addressCount: number };
  pinnedHead: { block: number; hash: string; timestampUtc: string; timestampPt: string; readAtUtc: string; readAtPt: string };
  healthCoverage: {
    plannedChunks: number;
    doneChunks: number;
    failedChunks: number;
    addressesPlanned: number;
    addressesRead: number;
    failedAddressReads: number;
  };
  liquidationHistory: {
    fromBlock: number;
    toBlock: number;
    chunkBlocks: number;
    plannedChunks: number;
    doneChunks: number;
    failedChunks: number;
    logCount: number;
    uniqueLiquidatedAccounts: number;
  };
  counts: {
    addressesPlanned: number;
    addressesRead: number;
    belowOne: number;
    belowOneNeverLiquidated: number;
    belowOneLiquidatedBefore: number;
    belowOneDebtUsd: string;
    belowOneNeverLiquidatedDebtUsd: string;
    belowOneLiquidatedBeforeDebtUsd: string;
  };
  failures: unknown[];
  belowOne: {
    address: string;
    healthFactor: string;
    healthFactorRaw: string;
    debtUsd: string;
    totalDebtBase: string;
    blockNumber: number;
    readAtPt: string;
    chunkIndex: number;
    liquidatedBefore: boolean;
    lastLiquidationBlock: number | null;
    lastLiquidationTransactionHash: string | null;
    lastLiquidationLogIndex: number | null;
  }[];
  healthChunks: HealthChunkRecord[];
  liquidationChunks: LiquidationChunkRecord[];
}

test('the saved health sweep manifest covers every address and chunk once and every below-1.00 row is exact', () => {
  const saved = JSON.parse(readFileSync('data/discovery/aave-health-sweep-2026-12-25.json', 'utf8')) as SavedHealthSweep;
  assert.equal(saved.schema, 'aave-health-sweep/v1');
  assert.equal(saved.chainId, 1);
  assert.equal(saved.pool, AAVE_V3_POOL);
  assert.equal(saved.mode, 'read-only');
  assert.equal(saved.addressList.file, 'data/discovery/aave-history-borrowers-2026-12-23.txt.gz');
  assert.equal(saved.addressList.count, 91750);
  assert.equal(saved.addressList.digest, '0x2303e8c056ff0e9abcac345f945bb98bad922f126a26cb8ca72374ed350ab388');
  assert.ok(saved.pinnedHead.block > 26695631, 'the sweep target must be past the 2026-12-23 history scan head 26,695,631');
  assert.match(saved.pinnedHead.hash, /^0x[0-9a-f]{64}$/);
  assert.match(saved.pinnedHead.readAtPt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} (PST|PDT)$/);

  const plan = planHealthSweep({ addressCount: saved.addressList.count, chunkSize: saved.plan.chunkSize });
  assert.equal(saved.plan.chunkCount, plan.chunkCount);
  assert.equal(saved.healthChunks.length, plan.chunkCount);
  const completedHealth = validateCompletedHealthCheckpoint(plan, saved.healthChunks);
  let addressesRead = 0;
  let belowFromChunks = 0;
  for (const record of completedHealth) {
    assert.equal(record.blockNumber, saved.pinnedHead.block);
    assert.equal(record.blockHash, saved.pinnedHead.hash);
    assert.ok(record.host.length > 0);
    assert.match(record.readAtPt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} (PST|PDT)$/);
    addressesRead += record.okCount;
    belowFromChunks += record.belowCount;
  }
  assert.equal(addressesRead, saved.addressList.count);
  assert.equal(saved.healthCoverage.plannedChunks, plan.chunkCount);
  assert.equal(saved.healthCoverage.doneChunks, plan.chunkCount);
  assert.equal(saved.healthCoverage.failedChunks, 0);
  assert.equal(saved.healthCoverage.addressesRead, saved.addressList.count);
  assert.equal(saved.healthCoverage.failedAddressReads, 0);
  assert.equal(saved.failures.length, 0);

  const liqPlan = planLiquidationHistory({
    fromBlock: saved.liquidationHistory.fromBlock,
    toBlock: saved.liquidationHistory.toBlock,
    chunkBlocks: saved.liquidationHistory.chunkBlocks,
  });
  assert.equal(saved.liquidationHistory.fromBlock, AAVE_V3_DEPLOYMENT_BLOCK);
  assert.equal(saved.liquidationHistory.toBlock, saved.pinnedHead.block);
  assert.equal(saved.liquidationHistory.plannedChunks, liqPlan.chunkCount);
  assert.equal(saved.liquidationChunks.length, liqPlan.chunkCount);
  const completedLiquidation = validateCompletedLiquidationCheckpoint(liqPlan, saved.liquidationChunks);
  let logCount = 0;
  for (const record of completedLiquidation) {
    assert.ok(record.host.length > 0);
    assert.match(record.readAtPt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} (PST|PDT)$/);
    logCount += record.logCount;
  }
  assert.equal(logCount, saved.liquidationHistory.logCount);
  assert.equal(saved.liquidationHistory.doneChunks, liqPlan.chunkCount);
  assert.equal(saved.liquidationHistory.failedChunks, 0);
  assert.ok(saved.liquidationHistory.uniqueLiquidatedAccounts > 0);

  // Every below-1.00 row is strictly below 1.00 with debt above zero, full precision,
  // matches its chunk record and is split into never liquidated and liquidated before.
  const rows = saved.belowOne;
  assert.equal(rows.length, saved.counts.belowOne);
  assert.equal(rows.length, belowFromChunks);
  assert.equal(new Set(rows.map((row) => row.address)).size, rows.length);
  const never = rows.filter((row) => !row.liquidatedBefore);
  const before = rows.filter((row) => row.liquidatedBefore);
  assert.equal(never.length, saved.counts.belowOneNeverLiquidated);
  assert.equal(before.length, saved.counts.belowOneLiquidatedBefore);
  assert.equal(never.length + before.length, rows.length);
  let neverDebt = 0n;
  let beforeDebt = 0n;
  let lastHealth: bigint | null = null;
  for (const row of rows) {
    assert.match(row.address, /^0x[0-9a-f]{40}$/);
    const healthRaw = BigInt(row.healthFactorRaw);
    const debtRaw = BigInt(row.totalDebtBase);
    assert.ok(healthRaw < HEALTH_ONE_RAW, `row ${row.address} must be strictly below 1.00`);
    assert.ok(debtRaw > 0n, `row ${row.address} must owe debt above zero`);
    assert.equal(row.healthFactor, formatScaled(healthRaw, 18));
    assert.equal(row.debtUsd, formatScaled(debtRaw, 8));
    assert.equal(row.blockNumber, saved.pinnedHead.block);
    assert.equal(row.readAtPt, saved.healthChunks[row.chunkIndex]?.readAtPt);
    if (lastHealth !== null) assert.ok(lastHealth <= healthRaw, 'rows must stay sorted by health ascending');
    lastHealth = healthRaw;
    if (row.liquidatedBefore) {
      assert.ok(Number.isInteger(row.lastLiquidationBlock) && (row.lastLiquidationBlock ?? 0) >= AAVE_V3_DEPLOYMENT_BLOCK);
      assert.ok((row.lastLiquidationBlock ?? 0) <= saved.pinnedHead.block);
      assert.match(row.lastLiquidationTransactionHash ?? '', /^0x[0-9a-f]{64}$/);
      assert.ok(Number.isInteger(row.lastLiquidationLogIndex) && (row.lastLiquidationLogIndex ?? -1) >= 0);
      beforeDebt += debtRaw;
    } else {
      assert.equal(row.lastLiquidationBlock, null);
      assert.equal(row.lastLiquidationTransactionHash, null);
      assert.equal(row.lastLiquidationLogIndex, null);
      neverDebt += debtRaw;
    }
  }
  assert.equal(formatScaled(neverDebt, 8), saved.counts.belowOneNeverLiquidatedDebtUsd);
  assert.equal(formatScaled(beforeDebt, 8), saved.counts.belowOneLiquidatedBeforeDebtUsd);
  assert.equal(formatScaled(neverDebt + beforeDebt, 8), saved.counts.belowOneDebtUsd);
});
