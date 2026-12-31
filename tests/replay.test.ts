// PURPOSE: Test file that checks replay.test for aave-keeper-base.
/**
 * Replay: a route that just won may fire again, but only while it pays.
 *
 * Each test pins one way the loop can stop, because each is a way the keeper could
 * spend money on a trade that no longer pays: the net dropping under the floor, a
 * cap or the attempt hard limit, and two reverts. One test also pins the opposite
 * direction — that a still-profitable route keeps replaying — because a stop that
 * fires early is the failure this module exists to remove.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Address } from 'viem';
import type { Policy, PolicyState } from '../src/policy.js';
import {
  REPLAY_BACKOFF_MS,
  REPLAY_CHAIN_PRIORITY,
  REPLAY_MAX_ATTEMPTS,
  REPLAY_MAX_REVERTS,
  REPLAY_MAX_ROUTES,
  ReplayBook,
  chooseReplayChain,
  hotRoute,
  replayFloor,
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
    minProfitOverGasUsd: 0,
    maxGasPriceGwei: 50,
    maxPriorityFeeGwei: 1.5,
    maxHealthFactor: 1.00,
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
    maxSliceWethUnits: 4000,
    maxSliceWeethUnits: 2000,
    maxSliceDefaultUnits: 1000000,
    bundleAboveNetUsd: 1000,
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
        chainId: 1,
        venue: 'Balancer',
        size: '500000000',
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

test('the loop stops when the fresh quote is zero or below after costs (m321)', () => {
  const verdict = replayVerdict({ route: route(), quote: quote(0), policy: policy(), state: freshState(), now: NOW + 1_000 });
  assert.equal(verdict.replay, false);
  assert.equal(verdict.replay === false && verdict.rule, 'floor');
  assert.match(verdict.replay === false ? verdict.reason : '', /re-quoted net \$0\.00/);
});

test('the loop stops when a cap is hit, and names the cap', () => {
  const perGas = replayVerdict({
    route: route(),
    quote: quote(40, 25.01),
    policy: policy(),
    state: freshState(),
    now: NOW + 1_000,
  });
  assert.equal(perGas.replay, false);
  assert.equal(perGas.replay === false && perGas.rule, 'cap');
  assert.match(perGas.replay === false ? perGas.reason : '', /maxGasUsd/);

  // The daily budget is the same cap family: it is charged per send, so the loop
  // stops the moment the next send would breach it.
  const daily = replayVerdict({
    route: route(),
    quote: quote(40, 5),
    policy: policy(),
    state: { ...freshState(), gasUsdToday: 98 },
    now: NOW + 1_000,
  });
  assert.equal(daily.replay, false);
  assert.equal(daily.replay === false && daily.rule, 'cap');
  assert.match(daily.replay === false ? daily.reason : '', /daily gas budget/);

  // A repayment cap names itself the same way.
  const repay = replayVerdict({
    route: route(),
    quote: quote(40, 5, 2_600),
    policy: policy(),
    state: freshState(),
    now: NOW + 1_000,
  });
  assert.equal(repay.replay, false);
  assert.equal(repay.replay === false && repay.rule, 'cap');
  assert.match(repay.replay === false ? repay.reason : '', /maxDebtToCoverUsd/);
});

test('the loop stops after two reverts in a row on the route', () => {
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

test('the loop stops at the attempt hard limit and names it', () => {
  const verdict = replayVerdict({
    route: route({ attempts: REPLAY_MAX_ATTEMPTS }),
    quote: quote(40),
    policy: policy(),
    state: freshState(),
    now: NOW + 1_000,
  });
  assert.equal(verdict.replay, false);
  assert.equal(verdict.replay === false && verdict.rule, 'attemptLimit');
  assert.match(verdict.replay === false ? verdict.reason : '', new RegExp(`${REPLAY_MAX_ATTEMPTS} attempt hard limit`));

  // One fewer attempt still fires: the limit is the last attempt's count, not a guess.
  const last = replayVerdict({
    route: route({ attempts: REPLAY_MAX_ATTEMPTS - 1 }),
    quote: quote(40),
    policy: policy(),
    state: freshState(),
    now: NOW + 1_000,
  });
  assert.deepEqual(last, { replay: true });
});

test('a profitable re-quote keeps replaying, so no stale quote is ever reused', () => {
  const book = new ReplayBook();
  book.remember(route());

  // Every attempt is judged on the numbers read for that attempt: the same route
  // replays on a fresh $41 quote and stops on a fresh $0 one.
  const first = replayVerdict({
    route: book.get(route().key) ?? route(),
    quote: quote(41),
    policy: policy(),
    state: freshState(),
    now: NOW + 200,
  });
  const second = replayVerdict({
    route: book.get(route().key) ?? route(),
    quote: quote(0),
    policy: policy(),
    state: freshState(),
    now: NOW + 400,
  });
  assert.deepEqual(first, { replay: true });
  assert.equal(second.replay, false);
  assert.equal(second.replay === false && second.rule, 'floor');

  // A re-quote 20% below the win is still a fresh profitable quote: it replays,
  // where the old 5% regression stop would have retired it.
  const lowerButPaid = replayVerdict({
    route: book.get(route().key) ?? route(),
    quote: quote(32),
    policy: policy(),
    state: freshState(),
    now: NOW + 600,
  });
  assert.deepEqual(lowerButPaid, { replay: true });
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

test('the hot list is bounded and evicts the oldest win', () => {
  const book = new ReplayBook(2);
  book.remember(route({ key: 'a', wonAt: NOW }));
  book.remember(route({ key: 'b', wonAt: NOW + 200 }));
  book.remember(route({ key: 'c', wonAt: NOW + 100 }));

  assert.equal(book.size, 2);
  assert.equal(book.get('a'), undefined, 'the oldest win made way');
  assert.notEqual(book.get('b'), undefined);
  assert.notEqual(book.get('c'), undefined);
  assert.equal(REPLAY_MAX_ROUTES, 8);
});

test('active() keeps every live route and orders the oldest win first', () => {
  const book = new ReplayBook();
  book.remember(route({ key: 'late', wonAt: NOW + 200_000 }));
  book.remember(route({ key: 'early', wonAt: NOW + 100_000 }));
  // No expiry: a route won long ago is still active until a verdict retires it.
  book.remember(route({ key: 'older', wonAt: NOW - 3_600_000 }));

  const active = book.active(NOW);
  assert.deepEqual(
    active.map((r) => r.key),
    ['older', 'early', 'late'],
  );
  assert.equal(book.size, 3);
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

test('m324: a quote above zero replays even below the removed replay floor', () => {
  // $1.40 on $500 of debt is 28 bps: above zero, below the removed replay floor.
  const floor = replayFloor(1.4, 500, policy({ minProfitOverGasUsd: 0 }), 0);
  assert.equal(floor.ok, true);

  const verdict = replayVerdict({
    route: route(),
    quote: quote(1.4, 0),
    policy: policy({ minProfitOverGasUsd: 0 }),
    state: freshState(),
    now: NOW + 1_000,
  });
  assert.equal(verdict.replay, true);
});

test('m324: the replay loop has no profit floor above zero', () => {
  const source = readFileSync('src/replay.ts', 'utf8');
  assert.doesNotMatch(source, /REPLAY_FLOOR_BPS/, 'no replay floor constant above zero');
  assert.doesNotMatch(source, /floor30bps/, 'no 30 bps replay floor rule');
  assert.doesNotMatch(source, /below the .* replay floor/, 'no replay floor above zero');
});

test('m324: a quote at or below zero still stops the replay', () => {
  const floor = replayFloor(0, 500, policy({ minProfitOverGasUsd: 0 }), 0);
  assert.equal(floor.ok, false);
  assert.equal(floor.ok === false && floor.rule, 'floor');

  const verdict = replayVerdict({
    route: route(),
    quote: quote(0, 0),
    policy: policy({ minProfitOverGasUsd: 0 }),
    state: freshState(),
    now: NOW + 1_000,
  });
  assert.equal(verdict.replay, false);
  assert.equal(verdict.replay === false && verdict.rule, 'floor');
});

test('the loop stops on the reserve when the operator cannot pay gas plus reserve', () => {
  const short = replayVerdict({
    route: route(),
    quote: { ...quote(40), operatorBalanceWei: 100n, gasCostWei: 40n, reserveWei: 70n },
    policy: policy(),
    state: freshState(),
    now: NOW + 1_000,
  });
  assert.equal(short.replay, false);
  assert.equal(short.replay === false && short.rule, 'reserve');
  assert.match(short.replay === false ? short.reason : '', /reserve/);

  const enough = replayVerdict({
    route: route(),
    quote: { ...quote(40), operatorBalanceWei: 110n, gasCostWei: 40n, reserveWei: 70n },
    policy: policy(),
    state: freshState(),
    now: NOW + 1_000,
  });
  assert.deepEqual(enough, { replay: true });
});

test('the loop stops when the quote reuses an earlier id or an older read time', () => {
  const book = new ReplayBook();
  book.remember(route());
  book.markQuote(route().key, 'q-1', '2026-12-17T20:00:00.000Z');

  const reused = replayVerdict({
    route: book.get(route().key) ?? route(),
    quote: {
      ...quote(40),
      quoteId: 'q-1',
      readAt: '2026-12-17T20:00:01.000Z',
    },
    policy: policy(),
    state: freshState(),
    now: NOW + 1_000,
  });
  assert.equal(reused.replay, false);
  assert.equal(reused.replay === false && reused.rule, 'staleQuote');

  const older = replayVerdict({
    route: book.get(route().key) ?? route(),
    quote: {
      ...quote(40),
      quoteId: 'q-2',
      readAt: '2026-12-17T19:59:59.000Z',
    },
    policy: policy(),
    state: freshState(),
    now: NOW + 1_000,
  });
  assert.equal(older.replay, false);
  assert.equal(older.replay === false && older.rule, 'staleQuote');

  const fresh = replayVerdict({
    route: book.get(route().key) ?? route(),
    quote: {
      ...quote(40),
      quoteId: 'q-2',
      readAt: '2026-12-17T20:00:02.000Z',
    },
    policy: policy(),
    state: freshState(),
    now: NOW + 1_000,
  });
  assert.deepEqual(fresh, { replay: true });
});

test('mainnet is first, then Base, then Arbitrum, and active routes follow that order', () => {
  assert.deepEqual([...REPLAY_CHAIN_PRIORITY], [1, 8453, 42161]);
  assert.equal(chooseReplayChain([8453, 42161]), 8453);
  assert.equal(chooseReplayChain([42161, 8453, 1]), 1, 'mainnet wins whenever it is eligible');
  assert.equal(chooseReplayChain([42161]), 42161);
  assert.equal(chooseReplayChain([]), undefined);

  const book = new ReplayBook();
  book.remember(route({ key: 'base-older', chainId: 8453, wonAt: NOW }));
  book.remember(route({ key: 'mainnet-newer', chainId: 1, wonAt: NOW + 500 }));
  book.remember(route({ key: 'arb', chainId: 42161, wonAt: NOW - 500 }));
  assert.deepEqual(
    book.active(NOW).map((r) => r.key),
    ['mainnet-newer', 'base-older', 'arb'],
  );
});

test('a new win resets the revert pause but keeps the loop count and last quote', () => {
  const book = new ReplayBook();
  book.remember(route());
  book.attempt(route().key);
  book.attempt(route().key);
  book.markQuote(route().key, 'q-1', '2026-12-17T20:00:00.000Z');
  book.reverted(route().key, NOW);
  book.remember(route({ wonNetUsd: 55, wonAt: NOW + 10 }));
  const after = book.get(route().key);
  assert.equal(after?.attempts, 2);
  assert.equal(after?.reverts, 0);
  assert.equal(after?.lastQuoteId, 'q-1');
  assert.equal(after?.lastQuoteAt, '2026-12-17T20:00:00.000Z');
  assert.equal(after?.chainId, 1);
  assert.equal(after?.venue, 'Balancer');
  assert.equal(after?.size, '500000000');
});

test('the route key is case-insensitive and includes all three addresses', () => {
  const key = routeKey(USER, DEBT, COLLATERAL);
  assert.equal(key, `${USER}:${DEBT}:${COLLATERAL}`.toLowerCase());
  assert.notEqual(key, routeKey(USER, COLLATERAL, DEBT));
});
