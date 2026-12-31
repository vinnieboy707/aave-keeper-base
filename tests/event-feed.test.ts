// PURPOSE: Test file that checks event feed.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EventFeed, type DecodedSwap, type FeedHandlers, type FeedPool } from '../src/event-feed.js';

const POOL: FeedPool = {
  id: 'p1',
  address: '0x1111111111111111111111111111111111111111',
  venue: 'uniswap-v3',
  token0: { address: '0x4200000000000000000000000000000000000006', decimals: 18 },
  token1: { address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', decimals: 6 },
};

const SQRT_3000 = 4_339_505_179_874_810_281_797_803n;

function swap(overrides: Partial<DecodedSwap> = {}): DecodedSwap {
  return {
    poolId: 'p1',
    block: 100,
    txHash: '0x01',
    amount0: -(10n ** 18n),
    amount1: 3_000_000_000n,
    sqrtPriceX96: SQRT_3000,
    ...overrides,
  };
}

test('events reach the book and the health line reports them', () => {
  let now = 1_000_000;
  const handlers: FeedHandlers[] = [];
  const feed = new EventFeed({
    pools: [POOL],
    now: () => now,
    subscribe: (_pool, h) => {
      handlers.push(h);
      return () => undefined;
    },
  });
  feed.start();
  handlers[0]?.onSwap(swap());
  now += 1_000;
  handlers[0]?.onSwap(swap({ block: 101 }));

  const health = feed.health();
  assert.equal(health.pools, 1);
  assert.equal(health.events, 2);
  assert.equal(health.state, 'ok');
  assert.match(health.line, /feed ok: 1 pools, 2 events/);
  assert.equal(feed.snapshot('p1').windows['5m'].swaps, 2);
});

test('a subscription that throws is retried with backoff, reported, then recovers', async () => {
  let now = 1_000_000;
  let attempts = 0;
  let live: FeedHandlers | undefined;
  const health: string[] = [];

  const feed = new EventFeed({
    pools: [POOL],
    now: () => now,
    backoffMs: [1, 2, 4],
    onHealth: (h) => health.push(h.state),
    subscribe: (_pool, handlers) => {
      attempts += 1;
      if (attempts <= 2) throw new Error('socket closed');
      live = handlers;
      return () => undefined;
    },
  });
  feed.start();
  assert.equal(feed.health().state, 'degraded');
  assert.equal(feed.health().degradedPools.length, 1);
  // Wait for the third attempt on a deadline rather than a fixed 30 ms: the
  // backoff timers land late on a slow phone, and the assertion is about the
  // retry happening, not about how fast the host is.
  const deadline = Date.now() + 5_000;
  while (attempts < 3 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(attempts, 3);
  live?.onSwap(swap());
  assert.equal(feed.health().state, 'ok');
  assert.equal(feed.health().events, 1);
  assert.ok(health.includes('degraded'));
});

test('a pool silent past the threshold is stale and named', () => {
  let now = 1_000_000;
  let live: FeedHandlers | undefined;
  const feed = new EventFeed({
    pools: [POOL],
    now: () => now,
    staleMs: 60_000,
    subscribe: (_pool, handlers) => {
      live = handlers;
      return () => undefined;
    },
  });
  feed.start();
  live?.onSwap(swap());
  now += 61_000;
  const health = feed.health();
  assert.equal(health.state, 'stale');
  assert.equal(health.stalePools.length, 1);
  assert.match(health.line, /silent > 60s/);
});

test('a gap in the stream is visible through the window gap', () => {
  let now = 1_000_000;
  let live: FeedHandlers | undefined;
  const feed = new EventFeed({
    pools: [POOL],
    now: () => now,
    subscribe: (_pool, handlers) => {
      live = handlers;
      return () => undefined;
    },
  });
  feed.start();
  live?.onSwap(swap());
  now += 120_000;
  const window = feed.snapshot('p1').windows['1m'];
  assert.equal(window.swaps, 0);
  assert.equal(window.gapMs, 120_000);
});

test('health staleness is computed from the injected clock, not the wall clock', () => {
  let now = 50_000;
  let live: FeedHandlers | undefined;
  const feed = new EventFeed({
    pools: [POOL],
    now: () => now,
    subscribe: (_pool, handlers) => {
      live = handlers;
      return () => undefined;
    },
  });
  feed.start();
  live?.onSwap(swap());
  now += 5_000;
  assert.equal(feed.health().stalestMs, 5_000);
  now += 30_000;
  assert.equal(feed.health().stalestMs, 35_000);
});

test('a transport error after subscription marks the pool degraded and reconnects', async () => {
  let attempts = 0;
  let live: FeedHandlers | undefined;
  const feed = new EventFeed({
    pools: [POOL],
    backoffMs: [1],
    subscribe: (_pool, handlers) => {
      attempts += 1;
      live = handlers;
      return () => undefined;
    },
  });
  feed.start();
  live?.onSwap(swap());
  live?.onError?.(new Error('websocket dropped'));
  assert.equal(feed.health().state, 'degraded');
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.ok(attempts >= 2, 'the subscription was not retried');
});
