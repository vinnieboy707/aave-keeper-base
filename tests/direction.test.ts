// PURPOSE: Test file that checks direction.test for aave-keeper-base.
/**
 * Direction: which way round a route pays, and when to stop trying the other.
 *
 * The record exists so a direction that has been tried three times and never won
 * stops consuming sends. These tests pin the learning, the threshold that
 * suppresses, that ranking uses net rather than gross, and that the file cannot
 * grow without bound.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Address } from 'viem';
import {
  DIRECTION_MAX_ROUTES,
  DIRECTION_MAX_SAMPLES,
  DIRECTION_MIN_MISSES,
  directionKey,
  emptyBook,
  loadDirections,
  medianNetUsd,
  observe,
  pruneDirections,
  rankDirections,
  saveDirections,
  shouldTry,
} from '../src/direction.js';

const DEBT = '0x00000000000000000000000000000000000000b1' as Address;
const COLLATERAL = '0x00000000000000000000000000000000000000c1' as Address;
const OTHER = '0x00000000000000000000000000000000000000d1' as Address;
const NOW = 1_800_000_000_000;

test('a key names the direction of the trade, not the pair', () => {
  assert.equal(directionKey(DEBT, COLLATERAL), `${DEBT}->${COLLATERAL}`.toLowerCase());
  assert.notEqual(directionKey(DEBT, COLLATERAL), directionKey(COLLATERAL, DEBT));
});

test('observations count wins and misses and keep the net', () => {
  const key = directionKey(DEBT, COLLATERAL);
  let book = observe(emptyBook(), key, { won: true, netUsd: 12 }, NOW);
  book = observe(book, key, { won: false, netUsd: -3 }, NOW + 1);

  const stat = book.routes[key];
  assert.ok(stat !== undefined);
  assert.equal(stat.attempts, 2);
  assert.equal(stat.wins, 1);
  assert.equal(stat.misses, 1);
  assert.deepEqual(stat.netSamples, [12, -3]);
});

test('the median is over the recorded nets, and even counts average the middle', () => {
  const key = directionKey(DEBT, COLLATERAL);
  let book = emptyBook();
  for (const net of [10, 2, 6]) book = observe(book, key, { won: true, netUsd: net }, NOW);
  assert.equal(medianNetUsd(book.routes[key]!), 6);

  book = observe(book, key, { won: true, netUsd: 20 }, NOW);
  assert.equal(medianNetUsd(book.routes[key]!), 8, '(6 + 10) / 2');
});

test('a direction with three misses and no win is suppressed; one win overrides it', () => {
  const key = directionKey(DEBT, COLLATERAL);
  assert.deepEqual(shouldTry(emptyBook(), key), { try: true }, 'an unseen direction is tried');

  let book = emptyBook();
  for (let i = 0; i < DIRECTION_MIN_MISSES - 1; i += 1) {
    book = observe(book, key, { won: false, netUsd: 1 }, NOW + i);
  }
  assert.equal(shouldTry(book, key).try, true, 'two misses is not yet a pattern');

  book = observe(book, key, { won: false, netUsd: 1 }, NOW + 10);
  const blocked = shouldTry(book, key);
  assert.equal(blocked.try, false);
  assert.match(blocked.reason ?? '', /no win/);

  book = observe(book, key, { won: true, netUsd: 5 }, NOW + 11);
  assert.deepEqual(shouldTry(book, key), { try: true }, 'a win reopens the direction');
});

test('ranking uses net after costs and drops the suppressed direction', () => {
  const pays = directionKey(DEBT, COLLATERAL);
  const loses = directionKey(COLLATERAL, DEBT);

  let book = emptyBook();
  for (let i = 0; i < DIRECTION_MIN_MISSES; i += 1) book = observe(book, loses, { won: false, netUsd: -1 }, NOW + i);

  const ranked = rankDirections(book, [
    { key: loses, netUsd: 99 },
    { key: pays, netUsd: 3 },
  ]);
  assert.deepEqual(
    ranked.map((c) => c.key),
    [pays],
    'the higher gross on the direction that never pays is not a reason to try it',
  );

  const both = rankDirections(emptyBook(), [
    { key: pays, netUsd: 3 },
    { key: directionKey(DEBT, OTHER), netUsd: 11 },
  ]);
  assert.deepEqual(
    both.map((c) => c.netUsd),
    [11, 3],
  );
});

test('pruning drops stale entries, caps the book and trims the samples', () => {
  let book = emptyBook();
  book.routes['old'] = { key: 'old', attempts: 1, wins: 0, misses: 1, netSamples: [1], lastAt: NOW - 8 * 24 * 60 * 60_000 };
  for (let i = 0; i < 3; i += 1) {
    const key = `fresh-${i}`;
    book.routes[key] = { key, attempts: 1, wins: 1, misses: 0, netSamples: Array.from({ length: 30 }, (_, n) => n), lastAt: NOW - i };
  }

  const pruned = pruneDirections(book, NOW, undefined, 2, 5);
  assert.equal(pruned.routes.old, undefined, 'a week-old direction is not evidence');
  assert.equal(Object.keys(pruned.routes).length, 2);
  assert.deepEqual(
    Object.values(pruned.routes).filter((s) => s.key.startsWith('fresh')).map((s) => s.netSamples.length),
    [5, 5],
  );
  assert.equal(DIRECTION_MAX_ROUTES, 200);
  assert.equal(DIRECTION_MAX_SAMPLES, 20);
});

test('the book round-trips through the file and survives a corrupt one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'directions-'));
  try {
    const file = join(dir, 'directions.json');
    assert.deepEqual(loadDirections(file), emptyBook(), 'a missing file is a first run');

    const key = directionKey(DEBT, COLLATERAL);
    const book = observe(emptyBook(), key, { won: true, netUsd: 7 }, NOW);
    saveDirections(book, file);
    const loaded = loadDirections(file);
    assert.deepEqual(loaded.routes[key]?.netSamples, [7]);
    assert.equal(loaded.routes[key]?.wins, 1);

    writeFileSync(file, '{ not json', 'utf8');
    assert.deepEqual(loadDirections(file), emptyBook(), 'a corrupt record is forgotten, not guessed at');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
