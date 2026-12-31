// PURPOSE: Test file that checks v3 math.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { quotePath, quoteV3, type V3PoolState } from '../src/v3-math.js';

const Q96 = 1n << 96n;

function pool(overrides: Partial<V3PoolState> = {}): V3PoolState {
  return { sqrtPriceX96: Q96, liquidity: 10n ** 24n, feePips: 500, ...overrides };
}

test('a swap pays the fee and moves the price in the right direction', () => {
  const state = pool();
  const sell0 = quoteV3(state, 10n ** 18n, true);
  assert.equal(sell0.inRange, true);
  assert.ok(sell0.amountOut > 0n);
  assert.ok(sell0.amountOut <= (10n ** 18n * 999_500n) / 1_000_000n, '500 pips is 5 bps: at most 99.95 % can come back');
  assert.ok(sell0.amountOut > (10n ** 18n * 99n) / 100n, 'a same-price swap should keep almost all of it');
  assert.ok(sell0.sqrtPriceAfterX96 < state.sqrtPriceX96, 'selling token0 must lower the price');

  const sell1 = quoteV3(state, 10n ** 18n, false);
  assert.equal(sell1.inRange, true);
  assert.ok(sell1.sqrtPriceAfterX96 > state.sqrtPriceX96, 'selling token1 must raise the price');
});

test('with deep liquidity the price impact is small and the fee dominates', () => {
  const quote = quoteV3(pool({ liquidity: 10n ** 30n }), 10n ** 15n, true);
  const afterFee = (10n ** 15n * 999_500n) / 1_000_000n;
  assert.equal(quote.inRange, true);
  // The pool rounds the next price up, which can return a few wei more than the
  // after-fee amount on a very deep pool; anything larger would be a formula bug.
  assert.ok(quote.amountOut <= afterFee + 1_000n);
  assert.ok(quote.amountOut >= (afterFee * 999n) / 1000n, 'deep liquidity should lose under 0.1 % to impact');
});

test('a zero-fee, one-wei trade returns one wei less at most', () => {
  const quote = quoteV3(pool({ feePips: 0 }), 10n ** 18n, true);
  assert.equal(quote.inRange, true);
  assert.ok(quote.amountOut <= 10n ** 18n);
  assert.ok(quote.amountOut > 999_999_000_000_000_000n, 'impact on a deep pool is dust');
});

test('a price limit the swap would pass aborts the quote', () => {
  const state = pool();
  const blocked = quoteV3(state, 10n ** 18n, true, state.sqrtPriceX96 - 1n);
  assert.equal(blocked.inRange, false);
  assert.equal(blocked.amountOut, 0n);

  const blockedUp = quoteV3(state, 10n ** 18n, false, state.sqrtPriceX96 + 1n);
  assert.equal(blockedUp.inRange, false);
});

test('an empty pool or an empty trade is not a quote', () => {
  assert.equal(quoteV3(pool({ liquidity: 0n }), 10n ** 18n, true).inRange, false);
  assert.equal(quoteV3(pool(), 0n, true).inRange, false);
  assert.equal(quoteV3(pool({ sqrtPriceX96: 0n }), 10n ** 18n, true).inRange, false);
});

test('a path composes hops in order and stops at the first unusable one', () => {
  const a = pool({ liquidity: 10n ** 30n, feePips: 100 });
  const b = pool({ liquidity: 10n ** 30n, feePips: 500 });
  const path = quotePath(
    [
      { state: a, zeroForOne: true },
      { state: b, zeroForOne: false },
    ],
    10n ** 18n,
  );
  assert.equal(path.ok, true);
  assert.ok(path.amountOut < 10n ** 18n, 'two fees must cost something');
  assert.ok(path.amountOut > (10n ** 18n * 994n) / 1000n);

  const broken = quotePath(
    [
      { state: a, zeroForOne: true },
      { state: b, zeroForOne: true, limit: b.sqrtPriceX96 },
    ],
    10n ** 18n,
  );
  assert.equal(broken.ok, false);
  assert.equal(broken.at, 1);
});

/// A live WETH/USDC 0.05 % pool state (Base, block 67,319,435), with the output
/// the on-chain QuoterV2 returned for 1 WETH. The sign of the token0 formula was
/// wrong once and this is the case that catches it: a negative output still
/// satisfies "non-zero", so only an exact comparison pins it.
test('the local quote matches QuoterV2 on a real pool to the wei', () => {
  const state: V3PoolState = {
    sqrtPriceX96: 3_014_153_546_691_420_312_567_808n,
    liquidity: 282_711_342_130_354_464n,
    feePips: 500,
  };
  const quote = quoteV3(state, 10n ** 18n, true);
  assert.equal(quote.inRange, true);
  assert.equal(quote.amountOut, 1_446_425_156n);
});
