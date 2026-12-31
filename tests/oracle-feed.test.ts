// PURPOSE: Test file that checks oracle feed.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectPriceMoves } from '../src/oracle-feed.js';

const WETH = '0x4200000000000000000000000000000000000006';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';

const baseline = new Map<`0x${string}`, bigint>([
  [WETH, 152_891_523_296n],
  [USDC, 99_979_526n],
]);

test('no baseline means no moves, so the first read cannot report a crash', () => {
  const moves = detectPriceMoves(undefined, [{ asset: WETH, price: 152_891_523_296n }]);
  assert.deepEqual(moves, []);
});

test('an unchanged board produces no moves', () => {
  const moves = detectPriceMoves(baseline, [
    { asset: WETH, price: 152_891_523_296n },
    { asset: USDC, price: 99_979_526n },
  ]);
  assert.deepEqual(moves, []);
});

test('a price that moved is reported with a signed bps change', () => {
  const up = detectPriceMoves(baseline, [{ asset: WETH, price: 154_420_438_529n }]);
  assert.equal(up.length, 1);
  assert.equal(up[0]?.from, 152_891_523_296n);
  assert.equal(up[0]?.price, 154_420_438_529n);
  assert.equal(up[0]?.bps, 100); // +1.00%

  const round = new Map<`0x${string}`, bigint>([[USDC, 200_000_000n]]);
  const down = detectPriceMoves(round, [{ asset: USDC, price: 198_000_000n }]);
  assert.equal(down[0]?.bps, -100);

  // Integer division truncates toward zero, so an exact -100.02 bps reports
  // -100 and a -99.98 bps drop reports -99.
  const real = detectPriceMoves(baseline, [{ asset: USDC, price: 98_979_731n }]);
  assert.equal(real[0]?.bps, -99);
});

test('a change smaller than a basis point still reports, so the caller can gate it', () => {
  const moves = detectPriceMoves(baseline, [{ asset: WETH, price: 152_891_600_000n }]);
  assert.equal(moves.length, 1);
  assert.equal(moves[0]?.bps, 0); // sub-bps: integer division truncates
  assert.notEqual(moves[0]?.from, moves[0]?.price);
});

test('a non-positive price is missing data, not a collapse to zero', () => {
  assert.deepEqual(detectPriceMoves(baseline, [{ asset: WETH, price: 0n }]), []);
  assert.deepEqual(detectPriceMoves(baseline, [{ asset: WETH, price: -1n }]), []);
});

test('an asset with no previous price is not a move', () => {
  const moves = detectPriceMoves(baseline, [{ asset: '0x00000000000000000000000000000000000000ff', price: 1n }]);
  assert.deepEqual(moves, []);
});
