// PURPOSE: Test file that checks backfill rpc.test for aave-keeper-base.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readRangeWithSplit, readWithHostFallback } from '../src/backfill-rpc.js';

test('backfill rpc: first host answers without touching the second', async () => {
  const seen: string[] = [];
  const value = await readWithHostFallback('head', ['h1', 'h2'], async (host) => {
    seen.push(host);
    return 42;
  });
  assert.equal(value, 42);
  assert.deepEqual(seen, ['h1']);
});

test('backfill rpc: failed host falls back to the next host', async () => {
  const seen: string[] = [];
  const value = await readWithHostFallback(
    'head',
    ['h1', 'h2'],
    async (host) => {
      seen.push(host);
      if (host === 'h1') throw new Error('boom');
      return 'ok';
    },
    { sleep: async () => {} },
  );
  assert.equal(value, 'ok');
  assert.deepEqual(seen, ['h1', 'h1', 'h2']);
});

test('backfill rpc: each host is retried with backoff sleeps', async () => {
  const sleeps: number[] = [];
  await assert.rejects(
    readWithHostFallback(
      'logs',
      ['h1', 'h2'],
      async () => {
        throw new Error('range too large');
      },
      { attemptsPerHost: 2, retryMs: 5, sleep: async (ms) => { sleeps.push(ms); } },
    ),
    /READ_FAILED: logs: all 2 host\(s\) failed \(h1 attempt 1: range too large; h1 attempt 2: range too large; h2 attempt 1: range too large; h2 attempt 2: range too large\)/,
  );
  assert.deepEqual(sleeps, [5, 5]);
});

test('backfill rpc: no host configured is a failed read', async () => {
  await assert.rejects(readWithHostFallback('head', [], async () => 1), /READ_FAILED: head: no RPC host configured/);
});

test('backfill rpc: a wide range is split in half until the provider accepts it', async () => {
  const calls: string[] = [];
  const items = await readRangeWithSplit({
    from: 100,
    to: 199,
    minBlocks: 10,
    read: async (from, to) => {
      calls.push(`${from}..${to}`);
      if (to - from + 1 > 25) throw new Error('range too large');
      return [from, to];
    },
  });
  assert.equal(items.length, 8);
  assert.equal(items[0], 100);
  assert.equal(items[items.length - 1], 199);
  assert.ok(calls.includes('100..199'));
  assert.ok(calls.includes('100..149'));
  assert.ok(calls.includes('100..124'));
});

test('backfill rpc: a failure at the minimum block size is thrown', async () => {
  const calls: number[] = [];
  await assert.rejects(
    readRangeWithSplit({
      from: 10,
      to: 19,
      minBlocks: 5,
      read: async (from, to) => {
        calls.push(to - from + 1);
        throw new Error(`refused ${from}..${to}`);
      },
    }),
    /refused 10\.\.14/,
  );
  assert.deepEqual(calls, [10, 5]);
});

test('backfill rpc: an empty range returns an empty list without a read', async () => {
  let called = false;
  const items = await readRangeWithSplit({
    from: 10,
    to: 9,
    read: async () => {
      called = true;
      return [1];
    },
  });
  assert.deepEqual(items, []);
  assert.equal(called, false);
});
