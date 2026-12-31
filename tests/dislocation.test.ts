// PURPOSE: Test file that checks dislocation.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DISLOCATION_Z,
  MIN_SPREAD_SAMPLES,
  SpreadBook,
  bookSignal,
  dislocationSignal,
} from '../src/dislocation.js';
import { PoolBook, type PoolEvent } from '../src/pool-book.js';

const NOW = 1_700_000_000_000;

function fill(book: SpreadBook, pair: string, spreadBps: number, count = MIN_SPREAD_SAMPLES, stepMs = 30_000): void {
  for (let index = 0; index < count; index += 1) {
    book.observe(pair, { at: NOW - (count - index) * stepMs, spreadBps });
  }
}

test('a pair with too few observations is warming, not dislocated', () => {
  const book = new SpreadBook();
  fill(book, 'p', 5, 5);
  const stats = book.stats('p', NOW);
  assert.equal(stats.state, 'warming');
  assert.equal(stats.z, undefined);
});

test('a pair with no observations at all is warming with a named reason', () => {
  const stats = new SpreadBook().stats('missing', NOW);
  assert.equal(stats.state, 'warming');
  assert.match(stats.reason, /no observations/);
});

test('a spread that never dislocates never fires', () => {
  const book = new SpreadBook();
  // The pair always sits 10 bps apart with a real, small standard deviation.
  for (let index = 0; index < 60; index += 1) {
    book.observe('p', { at: NOW - (60 - index) * 30_000, spreadBps: 10 + (index % 2 === 0 ? 0.2 : -0.2) });
  }
  const stats = book.stats('p', NOW);
  assert.equal(stats.state, 'noise');
  const verdict = dislocationSignal({ stats, currentSpreadBps: 10.2, costBps: 30 });
  assert.equal(verdict.fire, false);
  assert.equal(verdict.rule, 'noise');
});

test('a ten bps gap on a pair that always sits there is noise, not an edge', () => {
  const book = new SpreadBook();
  for (let index = 0; index < 80; index += 1) {
    book.observe('p', { at: NOW - (80 - index) * 30_000, spreadBps: 10 + Math.sin(index) * 4 });
  }
  book.observe('p', { at: NOW, spreadBps: 10.5 });
  const stats = book.stats('p', NOW);
  assert.equal(stats.state, 'noise');
  assert.ok(Math.abs(stats.z ?? 99) < DISLOCATION_Z);
});

test('a three-sigma spread is a dislocation, and it still has to beat costs', () => {
  const book = new SpreadBook();
  for (let index = 0; index < 60; index += 1) {
    book.observe('p', { at: NOW - (60 - index) * 30_000, spreadBps: 10 + (index % 2 === 0 ? 4 : -4) });
  }
  book.observe('p', { at: NOW, spreadBps: 40 });
  const stats = book.stats('p', NOW);
  assert.equal(stats.state, 'dislocated');
  assert.ok((stats.z ?? 0) > 5);

  const cheap = dislocationSignal({ stats, currentSpreadBps: 40, costBps: 8 });
  assert.equal(cheap.fire, true);
  assert.ok((cheap.edgeBps ?? 0) > 0);

  const dear = dislocationSignal({ stats, currentSpreadBps: 40, costBps: 60 });
  assert.equal(dear.fire, false);
  assert.equal(dear.rule, 'edge-below-cost');
});

test('a flat pair has no z-score to speak of and is noise', () => {
  const book = new SpreadBook();
  fill(book, 'p', 4, 60);
  const stats = book.stats('p', NOW);
  assert.equal(stats.state, 'noise');
  assert.match(stats.reason, /standard deviation/);
});

test('a stale venue is not a dislocation however wide the last spread was', () => {
  const book = new SpreadBook();
  fill(book, 'p', 1, 60, 30_000);
  book.observe('p', { at: NOW - 10 * 60_000, spreadBps: 40 });
  const stats = book.stats('p', NOW);
  assert.equal(stats.state, 'stale-venue');
  const verdict = dislocationSignal({ stats, currentSpreadBps: 40, costBps: 5 });
  assert.equal(verdict.fire, false);
  assert.equal(verdict.rule, 'stale-venue');
});

test('the spread ring rolls over and is pruned past 24h', () => {
  const book = new SpreadBook();
  for (let index = 0; index < 400; index += 1) {
    book.observe('p', { at: NOW - (400 - index) * 60_000, spreadBps: index % 5 });
  }
  assert.ok(book.size <= 240, `${book.size} points retained`);
  book.observe('old', { at: NOW - 25 * 3_600_000, spreadBps: 1 });
  book.prune(NOW);
  assert.equal(book.stats('old', NOW).state, 'warming');
});

function poolEvent(minutesAgo: number, overrides: Partial<PoolEvent> = {}): PoolEvent {
  return { at: NOW - minutesAgo * 60_000, block: 1_000, priceWad: 1, amountUsd: 400, side: 1, ...overrides };
}

test('the book signal fires on a pool that is busy but not mined', () => {
  const book = new PoolBook();
  for (let index = 0; index < 5; index += 1) {
    book.observe('p', poolEvent(1 + index * 0.2, { side: index % 2 === 0 ? 1 : -1 }));
  }
  book.observe('p', poolEvent(60 * 30, { block: 900 }));

  const verdict = bookSignal(book.snapshot('p', NOW, 1_100), NOW);
  assert.equal(verdict.fire, true);
  assert.equal(verdict.rule, 'quiet-and-liquid');
});

test('the book signal refuses one-sided flow, a stale feed and a contested pool', () => {
  const oneSided = new PoolBook();
  for (let index = 0; index < 5; index += 1) oneSided.observe('p', poolEvent(1 + index * 0.2, { side: 1 }));
  assert.equal(bookSignal(oneSided.snapshot('p', NOW, 1_100), NOW).rule, 'one-sided');

  const stale = new PoolBook();
  for (let index = 0; index < 5; index += 1) stale.observe('p', poolEvent(5 + index, { side: index % 2 === 0 ? 1 : -1 }));
  assert.equal(bookSignal(stale.snapshot('p', NOW, 1_100), NOW).rule, 'stale-feed');

  const contested = new PoolBook();
  for (let index = 0; index < 500; index += 1) {
    contested.observe('p', poolEvent(2 + index * 2.8, { side: index % 2 === 0 ? 1 : -1 }));
  }
  contested.observe('p', poolEvent(0.2, { side: 1 }));
  contested.observe('p', poolEvent(0.4, { side: -1 }));
  contested.observe('p', poolEvent(0.6, { side: 1 }));
  assert.equal(bookSignal(contested.snapshot('p', NOW, 1_100), NOW).rule, 'pool-contested');
});
