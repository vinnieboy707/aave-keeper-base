// PURPOSE: Test file that checks crossing eta.test for aave-keeper-base.
/**
 * Crossing ETA guards: the join must keep every account, a non-falling account
 * must never get an ETA, health must be compared in exact bigint (not float),
 * and a failed read must never become zero.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  CROSSING_ETA_SCHEMA,
  calculateCrossingEtas,
  parseHealth18,
  type CurrentReadFile,
  type WatchNearInputRead,
} from '../src/crossing-eta.js';
import { formatLosAngelesTime, formatScaled } from '../src/health-exact.js';

const START_UTC = '2026-12-20T20:00:00.000Z';
const END_UTC = '2026-12-20T20:36:30.000Z';
const WINDOW_MS = 36.5 * 60_000;
const A1 = '0x00000000000000000000000000000000000000a1';
const A2 = '0x00000000000000000000000000000000000000a2';
const A3 = '0x00000000000000000000000000000000000000a3';

function healthRaw(value: string): bigint {
  return parseHealth18(value);
}

function watchFixture(rows: { address: string; health: string; debt?: string }[]): WatchNearInputRead {
  return {
    block: '100',
    readAt: '2026-12-20 12:00:00 PST',
    readAtUtc: START_UTC,
    accounts: rows.map((row) => ({
      address: row.address,
      healthFactor: row.health,
      debtUsd: row.debt ?? '100.00000000',
    })),
  };
}

function currentFixture(rows: { address: string; healthRaw: string; ok?: boolean; debtBase?: string }[]): CurrentReadFile {
  return {
    block: '200',
    readAt: END_UTC,
    readAtAmericaLosAngeles: '2026-12-20 12:36:30 PST',
    accounts: rows.map((row) => ({
      address: row.address,
      ...(row.ok === undefined ? {} : { ok: row.ok }),
      healthRaw: row.healthRaw,
      debtBase: row.debtBase ?? '10000000000',
    })),
  };
}

test('join keeps every account and refuses a lost or duplicated account', () => {
  const watch = watchFixture([
    { address: A1, health: '1.020000000000000000' },
    { address: A2, health: '1.030000000000000000' },
  ]);
  const current = currentFixture([
    { address: A1, healthRaw: healthRaw('1.010000000000000000').toString() },
    { address: A2, healthRaw: healthRaw('1.030000000000000000').toString() },
  ]);
  const ok = calculateCrossingEtas(watch, current);
  assert.equal(ok.counts.joined, 2);
  assert.equal(ok.counts.falling, 1);
  assert.equal(ok.counts.notFalling, 1);

  const lost = currentFixture([{ address: A1, healthRaw: healthRaw('1.010000000000000000').toString() }]);
  assert.throws(() => calculateCrossingEtas(watch, lost), /join lost account/i, 'a lost account must fail the join');
  const duplicate = currentFixture([
    { address: A1, healthRaw: healthRaw('1.010000000000000000').toString() },
    { address: A1, healthRaw: healthRaw('1.010000000000000000').toString() },
  ]);
  assert.throws(() => calculateCrossingEtas(watch, duplicate), /duplicate/i);
});

test('a non-falling account never gets an ETA, and only falling rows rank', () => {
  const watch = watchFixture([
    { address: A1, health: '1.020000000000000000' },
    { address: A2, health: '1.020000000000000000' },
    { address: A3, health: '1.040000000000000000' },
  ]);
  const current = currentFixture([
    { address: A1, healthRaw: healthRaw('1.020000000000000000').toString() }, // flat
    { address: A2, healthRaw: healthRaw('1.030000000000000000').toString() }, // rose
    { address: A3, healthRaw: healthRaw('1.010000000000000000').toString() }, // fell
  ]);
  const result = calculateCrossingEtas(watch, current);
  for (const address of [A1, A2]) {
    const row = result.rows.find((item) => item.address === address);
    assert.ok(row);
    assert.equal(row.status, 'NOT FALLING');
    assert.equal(row.etaHours, null, 'NOT FALLING has no ETA hours');
    assert.equal(row.etaClockTimeLA, null, 'NOT FALLING has no ETA clock time');
    assert.equal(row.etaClockTimeIso, null);
    assert.equal(row.fallPerHour, null);
    assert.equal(row.rank, null);
    assert.equal(result.top25.some((item) => item.address === address), false);
    assert.equal(result.top5Bonus.some((item) => item.address === address), false);
  }
  assert.equal(result.counts.falling, 1);
  assert.equal(result.counts.notFalling, 2);
  assert.deepEqual(result.top25.map((row) => row.address), [A3]);
  assert.equal(result.top25[0]?.rank, 1);
});

test('health comparison is exact bigint: one raw unit across 1.002 is falling, not a float tie', () => {
  const threshold = healthRaw('1.002000000000000000');
  const start = threshold + 1n; // 1.002000000000000001
  const end = threshold; // 1.002000000000000000
  assert.equal(Number(start), Number(end), 'float would see a tie');
  const watch = watchFixture([{ address: A1, health: formatScaled(start, 18) }]);
  const current = currentFixture([{ address: A1, healthRaw: end.toString() }]);
  const result = calculateCrossingEtas(watch, current);
  const row = result.rows[0];
  assert.ok(row);
  assert.equal(row.status, 'FALLING');
  assert.equal(row.healthStart, '1.002000000000000001');
  assert.equal(row.healthNow, '1.002000000000000000');
  assert.equal(row.healthChange, '-0.000000000000000001');
  assert.equal(row.fallPerHour, '0.000000000000000001');
  assert.ok(row.etaHours);
  assert.equal(row.etaClockTimeLA, null, 'this one-unit fall has an ETA beyond the Date range');
  assert.equal(row.etaClockTimeIso, null);
  assert.equal(row.lowConfidence, true);
  assert.equal(result.counts.falling, 1, 'a float compare would miss this fall');

  const reverse = calculateCrossingEtas(watch, currentFixture([{ address: A1, healthRaw: (threshold + 1n).toString() }]));
  assert.equal(reverse.rows[0]?.status, 'NOT FALLING');
  assert.equal(reverse.rows[0]?.etaHours, null);
});

test('a failed or malformed read never becomes zero and never gets an ETA', () => {
  const watch = watchFixture([{ address: A1, health: '1.020000000000000000' }]);
  const failed = currentFixture([{ address: A1, ok: false, healthRaw: '0', debtBase: '0' }]);
  assert.throws(() => calculateCrossingEtas(watch, failed), /FAILED/i, 'a failed read must throw, not become zero');
  const missing = currentFixture([{ address: A1, healthRaw: '' }]);
  assert.throws(() => calculateCrossingEtas(watch, missing), /FAILED/i);
  const missingRaw: CurrentReadFile = { block: '200', readAt: END_UTC, accounts: [{ address: A1 }] };
  assert.throws(() => calculateCrossingEtas(watch, missingRaw), /FAILED/i);
});

test('exact ETA and clock time for a known fall, with LOS ANGELES time and low-confidence flag', () => {
  const watch = watchFixture([{ address: A1, health: '1.010000000000000000' }]);
  const current = currentFixture([{ address: A1, healthRaw: healthRaw('1.000000000000000000').toString() }]);
  const result = calculateCrossingEtas(watch, current);
  assert.equal(result.schema, CROSSING_ETA_SCHEMA);
  assert.equal(result.windowMs, WINDOW_MS);
  assert.equal(result.windowMinutes, '36.500000');
  // Fall 0.01 in 36.5 min; it is already at 1.00 on the second read, so it is not a future crossing.
  const row = result.rows[0];
  assert.ok(row);
  assert.equal(row.status, 'ALREADY BELOW 1.00');
  assert.equal(row.etaHours, null);
  assert.equal(result.counts.fallingAlreadyBelowOne, 1);

  const falling = watchFixture([{ address: A1, health: '1.020000000000000000' }]);
  const now = currentFixture([{ address: A1, healthRaw: healthRaw('1.010000000000000000').toString() }]);
  const future = calculateCrossingEtas(falling, now);
  const futureRow = future.rows[0];
  assert.ok(futureRow);
  assert.equal(futureRow.status, 'FALLING');
  assert.equal(futureRow.fallPerHour, '0.016438356164383561');
  assert.equal(futureRow.etaHours, '0.608333');
  assert.equal(futureRow.etaClockTimeIso, '2026-12-20T21:13:00.000Z');
  assert.equal(
    futureRow.etaClockTimeLA,
    formatLosAngelesTime(Date.parse('2026-12-20T21:13:00.000Z')),
  );
  assert.equal(futureRow.lowConfidence, false);
  assert.equal(future.top25.length, 1);
  assert.equal(future.top5Bonus.length, 1);
});

test('real two-read calculation pins counts, top ordering, bonus subset, named big accounts and output files', () => {
  const watchNear = JSON.parse(readFileSync('data/liquidation-scout/watch-near.json', 'utf8')) as WatchNearInputRead;
  const current = JSON.parse(readFileSync('data/liquidation-scout/watch-near-end-2026-12-20.json', 'utf8')) as CurrentReadFile;
  const result = calculateCrossingEtas(watchNear, current);
  assert.deepEqual(result.counts, {
    watchNearAccounts: 2593,
    joined: 2593,
    falling: 833,
    notFalling: 1760,
    fallingAboveOne: 785,
    fallingAlreadyBelowOne: 48,
    lowConfidence: 779,
  });
  assert.equal(result.top25.length, 25);
  assert.equal(result.top5Bonus.length, 5);
  assert.equal(result.top25[0]?.address, '0x09d6faa9fe116df08aaee5c250b05d651bb1a089');
  assert.equal(result.top25[0]?.rank, 1);
  assert.equal(result.top25[0]?.etaHours, '1.185380');
  assert.equal(result.top25[0]?.etaClockTimeLA, '2026-12-20 17:54:54 PST');
  for (let index = 1; index < result.top25.length; index += 1) {
    const previous = result.top25[index - 1];
    const row = result.top25[index];
    assert.ok(previous && row);
    assert.ok(previous.etaHours !== null && row.etaHours !== null);
    assert.ok(Number(previous.etaHours) <= Number(row.etaHours), 'top25 is ranked soonest first');
  }
  const top25Addresses = new Set(result.top25.map((row) => row.address));
  assert.ok(result.top5Bonus.every((row) => top25Addresses.has(row.address)), 'bonus five come from the top 25');
  assert.deepEqual(result.top5Bonus.map((row) => row.address), [
    '0xe426e3dfd7d11a87c1674e4146dc9bfedb87569d',
    '0x2ce8733ed62473d31e4f0f40b5b36d37c4989791',
    '0xdaa95a36d6cbd4e58a89253d3a19e26b067960c7',
    '0xd611d10cf51552227cab601a3788a6be52d53ae0',
    '0xbe61575c6f483d32909ea63c2d69ba45abb96455',
  ]);
  const big = new Map(result.bigAccounts.map((row) => [row.prefix.toLowerCase(), row]));
  assert.equal(big.get('0xda43cce1')?.status, 'FALLING');
  assert.equal(big.get('0xee282645')?.status, 'FALLING');
  assert.equal(big.get('0xba20c11a')?.status, 'NOT FALLING');
  assert.equal(big.get('0xba20c11a')?.etaHours, null);
  assert.equal(big.get('0x32073633')?.status, 'FALLING');
  assert.equal(big.get('0xca6869')?.status, 'NOT IN WATCH-NEAR');
  assert.equal(big.get('0xca6869')?.etaHours, undefined);

  const json = JSON.parse(readFileSync('data/discovery/crossing-eta-2026-12-20.json', 'utf8')) as typeof result;
  assert.equal(json.schema, CROSSING_ETA_SCHEMA);
  assert.equal(json.counts.joined, 2593);
  assert.equal(json.rows.length, 2593);
  assert.equal(json.top25[0]?.address, result.top25[0]?.address);
  const doc = readFileSync('docs/audit/crossing-eta-2026-12-20.md', 'utf8');
  for (const needle of [
    '26674736',
    '26675253',
    '2026-12-20 16:07:17 PST',
    '2026-12-20 16:43:47 PST',
    'America/Los_Angeles',
    'Linear extrapolation assumes the same collateral move continues',
    '0x09d6faa9fe116df08aaee5c250b05d651bb1a089',
    '0xCA6869',
    'LOW CONFIDENCE',
  ]) {
    assert.ok(doc.includes(needle), `doc must name ${needle}`);
  }
  const index = readFileSync('docs/INDEX.md', 'utf8');
  assert.ok(index.includes('[docs/audit/crossing-eta-2026-12-20.md](audit/crossing-eta-2026-12-20.md)'));
});
