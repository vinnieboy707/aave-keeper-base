// PURPOSE: Test file that checks watch check.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  WatchCheckWriter,
  checkWatch,
  type WatchCheckFields,
  type WatchCheckReaders,
  type WatchCheckRecord,
} from '../src/watch-check.js';

const dir = mkdtempSync(join(tmpdir(), 'watch-check-test-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));

function fields(readAt: string, value = 1): WatchCheckFields {
  return {
    block: { value: 100 + value, readAt },
    prices: { value: { '0x0000000000000000000000000000000000000001': String(2000 + value) }, readAt },
    gas: { value: { gasPriceWei: String(1_000_000_000 + value), ethUsd: 3000 + value }, readAt },
    health: { value: { '0x00000000000000000000000000000000000000aa': 0.9 + value }, readAt },
    debt: { value: { '0x00000000000000000000000000000000000000aa': 1000 + value }, readAt },
    net: { value: 10 + value, readAt },
    readiness: { value: { status: 'ok', checked: 1, liquidatable: value }, readAt },
  };
}

test('a watch check writes all seven numbers with UTC read times and rewrites them fresh', () => {
  const file = join(dir, 'watch.json');
  let now = Date.parse('2026-01-01T00:00:10.000Z');
  const writer = new WatchCheckWriter(file, () => new Date(now));

  const first = writer.write(fields('2026-01-01T00:00:09.500Z', 1), '2026-01-01T00:00:09.000Z');
  assert.equal(first.checkedAt, '2026-01-01T00:00:10.000Z');
  const firstSaved = JSON.parse(readFileSync(file, 'utf8')) as WatchCheckRecord;
  assert.equal(firstSaved.block.value, 101);
  assert.equal(firstSaved.net.value, 11);
  assert.deepEqual(Object.keys(firstSaved).sort(), [
    'block',
    'checkedAt',
    'debt',
    'gas',
    'health',
    'net',
    'prices',
    'readiness',
  ]);

  now = Date.parse('2026-01-01T00:00:20.000Z');
  const second = writer.write(fields('2026-01-01T00:00:19.500Z', 2), '2026-01-01T00:00:19.000Z');
  assert.equal(second.checkedAt, '2026-01-01T00:00:20.000Z');
  const secondSaved = JSON.parse(readFileSync(file, 'utf8')) as WatchCheckRecord;
  assert.equal(secondSaved.block.value, 102, 'block is recomputed');
  assert.equal(secondSaved.net.value, 12, 'net is recomputed');
  assert.equal(secondSaved.readiness.value.liquidatable, 2, 'readiness is recomputed');
  assert.equal(secondSaved.block.readAt, '2026-01-01T00:00:19.500Z', 'read time is new');
});

test('stale numbers from an earlier read time fail the check and leave the report untouched', () => {
  const file = join(dir, 'stale.json');
  const now = Date.parse('2026-01-01T00:00:10.000Z');
  const writer = new WatchCheckWriter(file, () => new Date(now));
  writer.write(fields('2026-01-01T00:00:09.500Z', 1), '2026-01-01T00:00:09.000Z');
  const before = readFileSync(file, 'utf8');

  assert.throws(
    () => writer.write(fields('2026-01-01T00:00:09.500Z', 2), '2026-01-01T00:00:09.200Z'),
    /watch check refused: stale number.*reuses the earlier read time/,
  );
  assert.equal(readFileSync(file, 'utf8'), before, 'the stale check does not overwrite the file');
});

test('a number read before the check started fails the check', () => {
  const file = join(dir, 'before-start.json');
  const now = Date.parse('2026-01-01T00:00:10.000Z');
  const writer = new WatchCheckWriter(file, () => new Date(now));
  assert.throws(
    () => writer.write(fields('2026-01-01T00:00:08.000Z', 1), '2026-01-01T00:00:09.000Z'),
    /older than the check start/,
  );
});

test('a missing field or non-UTC read time fails the check', () => {
  const file = join(dir, 'bad-time.json');
  const writer = new WatchCheckWriter(file, () => new Date('2026-01-01T00:00:10.000Z'));
  assert.throws(
    () => writer.write(fields('2026-01-01 00:00:09', 1), '2026-01-01T00:00:09.000Z'),
    /has no UTC read time/,
  );
  const missing = { ...fields('2026-01-01T00:00:09.500Z', 1) };
  delete (missing as Partial<WatchCheckFields>).net;
  assert.throws(
    () => writer.write(missing, '2026-01-01T00:00:09.000Z'),
    /net is missing/,
  );
});

test('checkWatch runs every reader on every check and stamps new UTC read times', async () => {
  const file = join(dir, 'reread.json');
  let tick = Date.parse('2026-01-01T00:00:00.000Z');
  const clock = (): Date => {
    tick += 1000;
    return new Date(tick);
  };
  const counts = { block: 0, prices: 0, gas: 0, health: 0, debt: 0, net: 0, readiness: 0 };
  const readers: WatchCheckReaders = {
    block: async () => {
      counts.block += 1;
      return counts.block;
    },
    prices: async () => {
      counts.prices += 1;
      return { '0x0000000000000000000000000000000000000001': String(counts.prices) };
    },
    gas: async () => {
      counts.gas += 1;
      return { gasPriceWei: String(counts.gas), ethUsd: 3000 + counts.gas };
    },
    health: async () => {
      counts.health += 1;
      return { '0x00000000000000000000000000000000000000aa': 0.5 + counts.health };
    },
    debt: async () => {
      counts.debt += 1;
      return { '0x00000000000000000000000000000000000000aa': 100 + counts.debt };
    },
    net: async () => {
      counts.net += 1;
      return counts.net;
    },
    readiness: async () => {
      counts.readiness += 1;
      return { status: 'ok', checked: 1, liquidatable: counts.readiness };
    },
  };
  const writer = new WatchCheckWriter(file, clock);
  const first = await checkWatch(readers, writer, clock);
  const second = await checkWatch(readers, writer, clock);
  assert.deepEqual(counts, { block: 2, prices: 2, gas: 2, health: 2, debt: 2, net: 2, readiness: 2 });
  assert.equal(first.block.value, 1);
  assert.equal(second.block.value, 2, 'the block is recomputed, not reused');
  assert.equal(second.net.value, 2, 'the net is recomputed, not reused');
  assert.equal(second.readiness.value.liquidatable, 2, 'readiness is recomputed');
  assert.notEqual(second.net.readAt, first.net.readAt, 'each check has its own UTC read time');
});

test('a stale report left on disk does not stop a fresh check from being valid', async () => {
  const file = join(dir, 'leftover.json');
  writeFileSync(file, JSON.stringify({ stale: true }));
  let now = Date.parse('2026-01-01T00:00:10.000Z');
  const writer = new WatchCheckWriter(file, () => new Date(now));
  writer.write(fields('2026-01-01T00:00:09.500Z', 1), '2026-01-01T00:00:09.000Z');
  now = Date.parse('2026-01-01T00:00:20.000Z');
  const record = writer.write(fields('2026-01-01T00:00:19.500Z', 2), '2026-01-01T00:00:19.000Z');
  assert.equal(record.net.value, 12);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).stale, undefined, 'the whole file is rewritten');
});
