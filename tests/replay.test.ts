/**
 * Replay: a route that just won may fire again, but only for a reason.
 *
 * Each test pins one stop condition, because each is a way the keeper could spend
 * money on a trade that no longer pays: the net dropping under the floor, the gas
 * cap, two reverts, and a quote that moved against the win. The book tests pin
 * that the hot list cannot grow into a second sweep.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Address } from 'viem';
import type { Policy, PolicyState } from '../src/policy.js';
import {
  REPLAY_BACKOFF_MS,
  REPLAY_MAX_REVERTS,
  REPLAY_MAX_ROUTES,
  REPLAY_TTL_MS,
  ReplayBook,
  hotRoute,
  replayVerdict,
  routeKey,
  type HotRoute,
} from '../src/replay.js';

const USER = '0x00000000000000000000000000000000000000a1' as Address;
const DEBT = '0x00000000000000000000000000000000000000b1' as Address;
const COLLATERAL = '0x00000000000000000000000000000000000000c1' as Address;

function policy(overrides: Partial<Policy> = {}): Policy {
  return {
    version: 2,
    maxDebtToCoverUsd: 2500,
    maxDailyRepayUsd: 10_000,
    maxDailyGasUsd: 100,
    minNetProfitUsd: 5,
    maxGasPriceGwei: 50,
    maxPriorityFeeGwei: 1.5,
    maxHealthFactor: 0.999,
    minHealthFactor: 0.5,
    maxSlippageBps: 100,
    minBonusBps: 300,
    maxGasUsd: 25,
    tipShareBps: 2000,
    maxTipShareBps: 8000,
    tipEscalationStepBps: 2000,
    maxFlashFeeBps: 10,
    requirePayoutVerification: true,
    blockSanctionedBorrowers: true,
    maxConsecutiveFailures: 3,
    cooldownMs: 1000,
    allowedDebtAssets: [],
    allowedCollateralAssets: [],
    requireFlashFunding: true,
    requireOperatorSeparation: true,
    ...overrides,
  };
}

const freshState = (): PolicyState => ({
  day: '2026-12-07',
  repaidUsdToday: 0,
  gasUsdToday: 0,
  consecutiveFailures: 0,
  raceLosses: 0,
  lastSendAt: 0,
  halted: false,
});

const NOW = 1_800_000_000_000;

function route(overrides: Partial<HotRoute> = {}): HotRoute {
  return {
    ...hotRoute(
      {
        user: USER,
        debtAsset: DEBT,
        collateralAsset: COLLATERAL,
        debtSymbol: 'USDC',
        collateralSymbol: 'WETH',
        netUsd: 40,
      },
      NOW,
    ),
    ...overrides,
  };
}

const quote = (netUsd: number, worstCaseGasUsd = 5, debtUsd = 500) => ({ netUsd, worstCaseGasUsd, debtUsd });

test('a route that still clears the floor replays', () => {
  const verdict = replayVerdict({ route: route(), quote: quote(39), policy: policy(), state: freshState(), now: NOW + 1_000 });
  assert.deepEqual(verdict, { replay: true });
});

test('stops when the re-quoted net falls under the policy floor', () => {
  const verdict = replayVerdict({ route: route(), quote: quote(4.99), policy: policy(), state: freshState(), now: NOW + 1_000 });
  assert.equal(verdict.replay, false);
  assert.equal(verdict.replay === false && verdict.rule, 'floor');
});

test('stops when the per-trade gas cap would be breached at signing', () => {
  const verdict = replayVerdict({
    route: route(),
    quote: quote(40, 25.01),
    policy: policy(),
    state: freshState(),
    now: NOW + 1_000,
  });
  assert.equal(verdict.replay, false);
  assert.equal(verdict.replay === false && verdict.rule, 'cap');
  assert.match(verdict.replay === false ? verdict.reason : '', /maxGasUsd/);
});

test('stops when the daily gas budget is exhausted', () => {
  const state = { ...freshState(), gasUsdToday: 98 };
  const verdict = replayVerdict({ route: route(), quote: quote(40, 5), policy: policy(), state, now: NOW + 1_000 });
  assert.equal(verdict.replay, false);
  assert.equal(verdict.replay === false && verdict.rule, 'cap');
  assert.match(verdict.replay === false ? verdict.reason : '', /daily gas budget/);
});

test('one revert pauses the route for the backoff and no longer', () => {
  const book = new ReplayBook();
  book.remember(route());
  book.reverted(route().key, NOW);

  const paused = replayVerdict({
    route: book.get(route().key) ?? route(),
    quote: quote(40),
    policy: policy(),
    state: freshState(),
    now: NOW + REPLAY_BACKOFF_MS - 1,
  });
  assert.equal(paused.replay, false);
  assert.equal(paused.replay === false && paused.rule, 'backoff');

  const released = replayVerdict({
    route: book.get(route().key) ?? route(),
    quote: quote(40),
    policy: policy(),
    state: freshState(),
    now: NOW + REPLAY_BACKOFF_MS,
  });
  assert.deepEqual(released, { replay: true });
});

test('two reverts retire the route instead of paying for a third', () => {
  const book = new ReplayBook();
  book.remember(route());
  book.reverted(route().key, NOW);
  assert.equal(book.size, 1, 'one revert pauses, it does not retire');

  book.reverted(route().key, NOW + 1);
  assert.equal(book.size, 0, 'the second revert removes the route');

  // Even a record that somehow carries the count is refused.
  const verdict = replayVerdict({
    route: route({ reverts: REPLAY_MAX_REVERTS }),
    quote: quote(40),
    policy: policy(),
    state: freshState(),
    now: NOW + REPLAY_BACKOFF_MS,
  });
  assert.equal(verdict.replay, false);
  assert.equal(verdict.replay === false && verdict.rule, 'revertedTwice');
});

test('a quote that moved against the win stops the route, a small drift does not', () => {
  const moved = replayVerdict({ route: route(), quote: quote(30), policy: policy(), state: freshState(), now: NOW });
  assert.equal(moved.replay, false);
  assert.equal(moved.replay === false && moved.rule, 'quoteMoved');

  // 1% worse than the winning $40 is noise, not a reversal.
  const drift = replayVerdict({ route: route(), quote: quote(39.6), policy: policy(), state: freshState(), now: NOW });
  assert.deepEqual(drift, { replay: true });
});

test('a route expires on its own clock', () => {
  const expired = replayVerdict({
    route: route(),
    quote: quote(40),
    policy: policy(),
    state: freshState(),
    now: NOW + REPLAY_TTL_MS,
  });
  assert.equal(expired.replay, false);
  assert.equal(expired.replay === false && expired.rule, 'expired');
});

test('the hot list is bounded and evicts the soonest-expiring route', () => {
  const book = new ReplayBook(2);
  book.remember(route({ key: 'a', expiresAt: NOW + 300_000 }));
  book.remember(route({ key: 'b', expiresAt: NOW + 100_000 }));
  book.remember(route({ key: 'c', expiresAt: NOW + 200_000 }));

  assert.equal(book.size, 2);
  assert.equal(book.get('b'), undefined, 'the route closest to expiry made way');
  assert.notEqual(book.get('a'), undefined);
  assert.notEqual(book.get('c'), undefined);
  assert.equal(REPLAY_MAX_ROUTES, 8);
});

test('active() drops expired routes and orders by expiry', () => {
  const book = new ReplayBook();
  book.remember(route({ key: 'late', expiresAt: NOW + 200_000 }));
  book.remember(route({ key: 'soon', expiresAt: NOW + 100_000 }));
  book.remember(route({ key: 'gone', expiresAt: NOW - 1 }));

  const active = book.active(NOW);
  assert.deepEqual(
    active.map((r) => r.key),
    ['soon', 'late'],
  );
  assert.equal(book.size, 2);
});

test('attempts are counted per route and a win refreshes the same key', () => {
  const book = new ReplayBook();
  book.remember(route());
  book.attempt(route().key);
  book.attempt(route().key);
  assert.equal(book.get(route().key)?.attempts, 2);

  book.remember(route({ wonNetUsd: 55, wonAt: NOW + 10 }));
  assert.equal(book.size, 1, 'a second win on the same route does not duplicate it');
  assert.equal(book.get(route().key)?.wonNetUsd, 55);
});

test('the route key is case-insensitive and includes all three addresses', () => {
  const key = routeKey(USER, DEBT, COLLATERAL);
  assert.equal(key, `${USER}:${DEBT}:${COLLATERAL}`.toLowerCase());
  assert.notEqual(key, routeKey(USER, COLLATERAL, DEBT));
});
