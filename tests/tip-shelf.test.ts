// PURPOSE: Test file that checks tip shelf.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  SHELF_HALF_LIFE_MS,
  ShelfBook,
  blockTips,
  collectShelf,
  collectShelfFromHistory,
  decayedTipWei,
  shelfBidWei,
  shelfWei,
  tippedWei,
  tipsFromFeeHistory,
  type ShelfBlock,
} from '../src/tip-shelf.js';

const GWEI = 1_000_000_000n;
const BASE_FEE = GWEI / 100n; // 0.01 gwei

function block(number: bigint, tipsGwei: number[]): ShelfBlock {
  return {
    number,
    baseFeePerGas: BASE_FEE,
    transactions: tipsGwei.map((tip) => ({
      type: 'eip1559',
      maxPriorityFeePerGas: BigInt(Math.round(tip * 1e9)),
      maxFeePerGas: BigInt(Math.round(tip * 1e9)) + BASE_FEE * 2n,
    })),
  };
}

test('a landed tip is the smaller of the offer and the fee ceiling headroom', () => {
  assert.equal(
    tippedWei({ maxFeePerGas: 20n * GWEI, maxPriorityFeePerGas: 15n * GWEI }, BASE_FEE),
    15n * GWEI,
  );
  // A tip above maxFeePerGas - baseFee is unusable, so it is not evidence of a
  // 30 gwei clearing price.
  assert.equal(
    tippedWei({ maxFeePerGas: 2n * GWEI, maxPriorityFeePerGas: 30n * GWEI }, BASE_FEE),
    2n * GWEI - BASE_FEE,
  );
  // Legacy transactions: gasPrice minus base fee.
  assert.equal(tippedWei({ gasPrice: 3n * GWEI }, BASE_FEE), 3n * GWEI - BASE_FEE);
  // Below the base fee is not a negative tip.
  assert.equal(tippedWei({ gasPrice: 1n }, BASE_FEE), 0n);
});

test('zero-tip transactions are excluded, not averaged in', () => {
  const tips = blockTips({
    number: 10n,
    baseFeePerGas: BASE_FEE,
    transactions: [
      { maxFeePerGas: BASE_FEE + 15n * GWEI, maxPriorityFeePerGas: 15n * GWEI },
      { maxFeePerGas: BASE_FEE, maxPriorityFeePerGas: 0n },
      { gasPrice: BASE_FEE },
    ],
  });
  assert.deepEqual(tips, [15n * GWEI]);
});

test('a block without a base fee contributes nothing rather than guessing', () => {
  assert.deepEqual(blockTips({ number: 1n, baseFeePerGas: null, transactions: [{ gasPrice: GWEI }] }), []);
  assert.deepEqual(blockTips({ number: 1n, transactions: [{ gasPrice: GWEI }] }), []);
});

test('the shelf is the nearest-rank 75th percentile', () => {
  assert.equal(shelfWei([]), undefined);
  assert.equal(shelfWei([1n]), 1n);
  assert.equal(shelfWei([1n, 2n, 3n, 4n]), 3n);
  const twenty = Array.from({ length: 20 }, (_, index) => BigInt(index + 1));
  // ceil(0.75 × 20) = 15 → the 15th smallest value.
  assert.equal(shelfWei(twenty), 15n);
});

test('a sample decays toward the operator floor, halving every half-life', () => {
  const observed = 15n * GWEI;
  assert.equal(decayedTipWei({ observedWei: observed, ageMs: 0, floorWei: 0n }), observed);
  assert.equal(
    decayedTipWei({ observedWei: observed, ageMs: SHELF_HALF_LIFE_MS, floorWei: 0n }),
    7_500_000_000n,
  );
  assert.equal(
    decayedTipWei({ observedWei: observed, ageMs: SHELF_HALF_LIFE_MS * 2, floorWei: 0n }),
    3_750_000_000n,
  );
  // The floor never decays; it is the operator's choice, not a measurement.
  const floor = GWEI / 10n;
  assert.equal(decayedTipWei({ observedWei: observed, ageMs: 0, floorWei: floor }), observed);
  assert.ok(decayedTipWei({ observedWei: observed, ageMs: SHELF_HALF_LIFE_MS * 10, floorWei: floor }) >= floor);
  // A sample at or under the floor is returned unchanged, not raised to it.
  assert.equal(decayedTipWei({ observedWei: 1n, ageMs: 1_000, floorWei: floor }), 1n);
});

test('a busy shelf is bid at, and an empty one falls back to the floor', () => {
  const book = new ShelfBook();
  const now = 1_700_000_000_000;
  for (let i = 0; i < 5; i += 1) book.observe(block(100n + BigInt(i), [15, 15, 15, 0.5]), now);

  assert.equal(book.blocksSeen, 5);
  assert.equal(book.samples, 20);
  assert.equal(book.targetWei(now, GWEI / 10n), 15n * GWEI);

  const empty = new ShelfBook();
  assert.equal(empty.targetWei(now, GWEI / 10n), GWEI / 10n);
});

test('a quiet chain stops paying the busy chain price', () => {
  const book = new ShelfBook();
  const now = 1_700_000_000_000;
  // A contested block, two minutes ago: 15 gwei.
  book.observe(block(1_000n, [15, 15, 15, 15]), now - SHELF_HALF_LIFE_MS * 2);
  // The chain went quiet: the last 20 blocks all offered 0.3 gwei, and each of
  // those blocks is itself recent.
  for (let i = 0; i < 20; i += 1) book.observe(block(1_001n + BigInt(i), [0.3]), now - i * 2_000);

  const target = book.targetWei(now, GWEI / 10n);
  assert.ok(target <= GWEI / 10n + 400_000_000n, `quiet chain still bid ${Number(target) / 1e9} gwei`);
});

test('a stale book decays to the floor when refreshes fail', () => {
  const book = new ShelfBook();
  const now = 1_700_000_000_000;
  book.observe(block(500n, [15, 15, 15, 15]), now);
  // Four half-lives with no refresh: the 14.9 gwei of excess over a 0.1 floor
  // decays to 14.9 / 16, so the bid is 1.03 gwei — nearly quiet-chain pricing.
  const stale = book.targetWei(now + SHELF_HALF_LIFE_MS * 4, GWEI / 10n);
  assert.ok(stale < (GWEI * 11n) / 10n, `stale shelf bid ${Number(stale) / 1e9} gwei`);
});

test('collectShelf reads the lookback window and reports what it saw', async () => {
  const book = new ShelfBook();
  const read: bigint[] = [];
  const refresh = await collectShelf(
    book,
    async (number) => {
      read.push(number);
      return block(number, [15, 15, 1]);
    },
    700n,
    20,
    1_700_000_000_000,
  );

  assert.equal(refresh.head, 700n);
  assert.equal(refresh.blocks, 20);
  assert.equal(refresh.samples, 60);
  assert.deepEqual(read, Array.from({ length: 20 }, (_, index) => 700n - BigInt(index)));
  assert.equal(refresh.shelfGwei, 15);
  assert.equal(book.latestBlock, 700n);
});

test('collectShelf stops at genesis rather than reading a negative block', async () => {
  const book = new ShelfBook();
  const refresh = await collectShelf(book, async (number) => block(number, [1]), 2n, 20, 1_000);
  assert.equal(refresh.blocks, 3);
  assert.equal(book.latestBlock, 2n);
});

test('the book is bounded: old blocks are evicted, not accumulated', () => {
  const book = new ShelfBook();
  const now = 1_700_000_000_000;
  for (let i = 0n; i < 200n; i += 1n) book.observe(block(i, [15]), now);
  assert.ok(book.blocksSeen <= 40, `${book.blocksSeen} blocks retained`);
  assert.equal(book.latestBlock, 199n);
});

test('a fresh bid is the shelf; only a lost race may bid above it', () => {
  const shelf = 15n * GWEI;
  const floor = GWEI / 10n;
  const ladder = 30n * GWEI;

  // No lost race: the shelf is the whole bid, even though the ladder would pay
  // twice as much on this trade's headroom.
  assert.equal(shelfBidWei({ shelfWei: shelf, operatorFloorWei: floor, ladderWei: ladder, lostRaces: 0 }), shelf);
  // A confirmed loss is evidence the shelf was too low, so the ladder wins.
  assert.equal(shelfBidWei({ shelfWei: shelf, operatorFloorWei: floor, ladderWei: ladder, lostRaces: 1 }), ladder);
  // A ladder below the shelf does not undercut it after a loss.
  assert.equal(shelfBidWei({ shelfWei: shelf, operatorFloorWei: floor, ladderWei: GWEI, lostRaces: 2 }), shelf);
  // No observations: the book has no opinion, so the ladder decides.
  assert.equal(shelfBidWei({ shelfWei: undefined, operatorFloorWei: floor, ladderWei: 2n * GWEI, lostRaces: 0 }), 2n * GWEI);
  assert.equal(shelfBidWei({ shelfWei: undefined, operatorFloorWei: 2n * GWEI, ladderWei: GWEI, lostRaces: 0 }), 2n * GWEI);
  // A shelf below the operator floor never undercuts it.
  assert.equal(shelfBidWei({ shelfWei: 1n, operatorFloorWei: floor, ladderWei: 1n, lostRaces: 0 }), floor);
});

test('the fee-history read maps one block per row, and skips a missing row', () => {
  const tips = tipsFromFeeHistory({
    oldestBlock: 100n,
    baseFeePerGas: [BASE_FEE, BASE_FEE, BASE_FEE],
    reward: [[5n * GWEI], [7n * GWEI]],
  });
  assert.deepEqual(tips, [
    { block: 100n, tipWei: 5n * GWEI },
    { block: 101n, tipWei: 7n * GWEI },
  ]);
});

test('the shelf from one eth_feeHistory call is the shelf from twenty block reads', async () => {
  // Twenty blocks, one landed tip each: the two paths see exactly the same
  // samples, so the decay, the percentile and the floor must agree to the wei.
  const tipsGwei = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
  const history = {
    oldestBlock: 100n,
    baseFeePerGas: tipsGwei.map(() => BASE_FEE),
    reward: tipsGwei.map((tip) => [BigInt(tip) * GWEI]),
  };
  const now = 1_000_000;

  let reads = 0;
  const fromHistory = new ShelfBook();
  const refresh = await collectShelfFromHistory(
    fromHistory,
    async () => {
      reads += 1;
      return history;
    },
    20,
    now,
  );

  const fromBlocks = new ShelfBook();
  const perBlock = await collectShelf(
    fromBlocks,
    async (number) => block(number, [tipsGwei[Number(number) - 100] ?? 0]),
    119n,
    20,
    now,
  );

  assert.equal(reads, 1, 'the whole window must cost one request');
  assert.equal(refresh.calls, 1);
  assert.equal(refresh.blocks, 20);
  assert.equal(perBlock.blocks, 20);
  assert.equal(refresh.shelfGwei, perBlock.shelfGwei);
  assert.equal(fromHistory.targetWei(now, 0n), fromBlocks.targetWei(now, 0n));
  assert.equal(perBlock.calls, 20, 'the path this replaced read one block at a time');
});

test('a zero tip in the window is not a sample, and no rows is a failure', async () => {
  const book = new ShelfBook();
  await collectShelfFromHistory(
    book,
    async () => ({ oldestBlock: 1n, baseFeePerGas: [BASE_FEE, BASE_FEE], reward: [[0n], [4n * GWEI]] }),
    2,
    Date.now(),
  );
  assert.equal(book.samples, 1, 'a zero tip is evidence of no competition, not a clearing price');

  await assert.rejects(
    () => collectShelfFromHistory(new ShelfBook(), async () => ({ oldestBlock: 1n, baseFeePerGas: [BASE_FEE] }), 1),
    /answered no reward rows/,
  );
});
