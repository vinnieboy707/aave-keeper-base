// PURPOSE: Test file that checks pool book.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MAX_EVENTS_PER_POOL,
  PoolBook,
  WINDOW_MS,
  type PoolEvent,
} from '../src/pool-book.js';

const NOW = 1_700_000_000_000;

function event(minutesAgo: number, overrides: Partial<PoolEvent> = {}): PoolEvent {
  return {
    at: NOW - minutesAgo * 60_000,
    block: 1_000 + Math.round((60 - minutesAgo) * 30),
    priceWad: 1,
    amountUsd: 200,
    side: 1,
    ...overrides,
  };
}

test('each window contains exactly the events inside it', () => {
  const book = new PoolBook();
  book.observe('p', event(0.5));
  book.observe('p', event(3));
  book.observe('p', event(30));
  book.observe('p', event(60 * 20));

  const snap = book.snapshot('p', NOW, 2_000);
  assert.equal(snap.windows['1m'].swaps, 1);
  assert.equal(snap.windows['5m'].swaps, 2);
  assert.equal(snap.windows['1h'].swaps, 3);
  assert.equal(snap.windows['24h'].swaps, 4);
});

test('a window boundary is exclusive, so an event does not appear twice', () => {
  const book = new PoolBook();
  book.observe('p', event(1));
  const snap = book.snapshot('p', NOW, 1_000);
  assert.equal(snap.windows['1m'].swaps, 1);
  const later = book.snapshot('p', NOW + WINDOW_MS['1m'], 1_000);
  assert.equal(later.windows['1m'].swaps, 0);
  assert.ok((later.windows['1m'].gapMs ?? 0) > WINDOW_MS['1m'] - 1);
});

test('a gap in the stream is reported, not read as a quiet pool', () => {
  const book = new PoolBook();
  book.observe('p', event(10));
  const snap = book.snapshot('p', NOW, 1_200);
  assert.equal(snap.windows['5m'].swaps, 0);
  assert.equal(snap.windows['5m'].gapMs, 10 * 60_000);
  assert.equal(snap.windows['1h'].swaps, 1);
  assert.equal(snap.windows['1h'].gapMs, 10 * 60_000);
});

test('a venue that disappears mid-window shows a growing gap, not falling activity', () => {
  const book = new PoolBook();
  book.observe('p', event(10));
  book.observe('p', event(8));
  const early = book.snapshot('p', NOW - 3 * 60_000, 1_100);
  assert.equal(early.windows['5m'].swaps, 1);
  const late = book.snapshot('p', NOW, 1_400);
  assert.equal(late.windows['5m'].swaps, 0);
  assert.equal(late.windows['5m'].gapMs, 8 * 60_000);
  assert.equal(late.windows['1h'].swaps, 2);
});

test('imbalance, velocity, volatility and large-swap age are computed from the events', () => {
  const book = new PoolBook();
  book.observe('p', event(4, { amountUsd: 300, side: 1, priceWad: 1, block: 1_000 }));
  book.observe('p', event(3, { amountUsd: 100, side: -1, priceWad: 1.001, block: 1_010 }));
  book.observe('p', event(2, { amountUsd: 50, side: 1, priceWad: 1.002, block: 1_020 }));

  const w = book.snapshot('p', NOW, 1_050).windows['5m'];
  assert.equal(w.swaps, 3);
  assert.equal(w.volumeUsd, 450);
  assert.ok(Math.abs(w.imbalance - 250 / 450) < 1e-9);
  // 1 → 1.002 over two minutes is ~10 bps/min.
  assert.ok(Math.abs(w.priceVelocityBpsPerMin - 9.995) < 0.1);
  assert.ok(w.volatilityBps > 0);
  assert.equal(w.blocksSinceLargeSwap, 40, 'the last large swap was the 100 USD one at block 1010');

  const small = new PoolBook();
  small.observe('p', event(1, { amountUsd: 99, block: 2_000 }));
  assert.equal(small.snapshot('p', NOW, 2_010).windows['5m'].blocksSinceLargeSwap, undefined);
});

test('out-of-order events are ordered and duplicates are dropped', () => {
  const book = new PoolBook();
  book.observe('p', event(1, { block: 10 }));
  book.observe('p', event(3, { block: 5 }));
  book.observe('p', event(1, { block: 10 }));
  const w = book.snapshot('p', NOW, 20).windows['1h'];
  assert.equal(w.swaps, 2);
});

test('the book is bounded per pool and oldest-first across pools', () => {
  const book = new PoolBook();
  for (let index = 0; index < MAX_EVENTS_PER_POOL + 50; index += 1) {
    book.observe('p', event(index / 10, { block: index }));
  }
  assert.equal(book.snapshot('p', NOW, 1).events, MAX_EVENTS_PER_POOL);

  const many = new PoolBook();
  for (let index = 0; index < 140; index += 1) many.observe(`p${index}`, event(60 - index * 0.1));
  assert.ok(many.poolIds().length <= 128, `${many.poolIds().length} pools retained`);
});

test('prune drops events outside the 24h window and empty pools with them', () => {
  const book = new PoolBook();
  book.observe('old', event(60 * 25));
  book.observe('fresh', event(1));
  book.prune(NOW);
  assert.deepEqual(book.poolIds(), ['fresh']);
});

test('a book survives a save and load', () => {
  const book = new PoolBook();
  book.observe('p', event(1, { amountUsd: 150, side: -1, trader: '0xabc' }));
  const restored = PoolBook.fromJSON(JSON.parse(JSON.stringify(book.toJSON(NOW))));
  const w = restored.snapshot('p', NOW, 1_000).windows['5m'];
  assert.equal(w.swaps, 1);
  assert.equal(w.volumeUsd, 150);
});

test('invalid events are ignored rather than poisoning the statistics', () => {
  const book = new PoolBook();
  book.observe('p', { at: NOW, block: 1, priceWad: 0, amountUsd: 10, side: 1 });
  book.observe('p', { at: NOW, block: 1, priceWad: 1, amountUsd: Number.NaN, side: 1 });
  assert.equal(book.size, 0);
});
