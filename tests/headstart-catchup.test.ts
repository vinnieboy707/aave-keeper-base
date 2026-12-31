// PURPOSE: Test file that checks headstart catchup.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  catchUpRange,
  catchUpVerdict,
  coverageNote,
  coverageOf,
  parkUnread,
  unreadBlocksOf,
  type BlockWindow,
} from '../src/headstart.js';

/**
 * A fake endpoint that refuses any window wider than `limit` blocks — the
 * behaviour that broke the live run, and the only thing this module has to
 * survive.
 */
function refusingEndpoint(limit: bigint): {
  fetch: (window: BlockWindow) => Promise<readonly number[]>;
  covered: Set<number>;
  widest: bigint;
} {
  const covered = new Set<number>();
  const state = { widest: 0n };
  return {
    covered,
    get widest() {
      return state.widest;
    },
    fetch: async (window) => {
      const width = window.to - window.from + 1n;
      if (width > limit) throw new Error(`range too wide: ${width} blocks`);
      if (width > state.widest) state.widest = width;
      for (let block = Number(window.from); block <= Number(window.to); block += 1) covered.add(block);
      return [Number(window.from)];
    },
  };
}

test('an endpoint that refuses wide ranges still yields a complete catch-up', async () => {
  const endpoint = refusingEndpoint(600n);
  const result = await catchUpRange({
    from: 1_000n,
    to: 6_000n,
    maxWindow: 2_000n,
    maxWindows: 1_000,
    fetch: endpoint.fetch,
  });

  assert.equal(result.cursor, 6_001n, 'the cursor must end past the head it was asked to read');
  assert.equal(result.unread.length, 0);
  assert.ok(result.errors > 0, 'the 2,000-block requests were refused and split');
  assert.ok(endpoint.widest <= 600n, `no window wider than the endpoint accepts (widest ${endpoint.widest})`);

  // No gap and no overlap: every block in the range was asked for exactly once.
  assert.equal(endpoint.covered.size, 5_001);
  assert.equal(Math.min(...endpoint.covered), 1_000);
  assert.equal(Math.max(...endpoint.covered), 6_000);
});

test('the 103,350-block backlog that broke the live run closes in bounded windows', async () => {
  // The real numbers: cursor 66,991,275 against head 67,094,625.
  const endpoint = refusingEndpoint(2_000n);
  const result = await catchUpRange({
    from: 66_991_275n,
    to: 67_094_625n,
    maxWindow: 2_000n,
    maxWindows: 10_000,
    fetch: endpoint.fetch,
  });

  assert.equal(result.cursor, 67_094_626n);
  assert.equal(result.unread.length, 0);
  assert.equal(result.errors, 0);
  assert.equal(endpoint.covered.size, 103_351);
});

test('the cursor never advances past a block that was not fetched', async () => {
  const result = await catchUpRange({
    from: 100n,
    to: 200n,
    maxWindow: 50n,
    maxWindows: 100,
    fetch: async () => {
      throw new Error('endpoint down');
    },
  });

  assert.equal(result.cursor, 100n, 'nothing was read, so nothing may be claimed');
  assert.deepEqual(result.unread, [{ from: '100', to: '100' }], 'the first block is parked, not skipped');
  assert.equal(result.logs.length, 0);
});

test('an unreadable single block parks the cursor, and the retry finishes the catch-up', async () => {
  let broken: bigint | undefined = 1_500n;
  const fetch = async (window: BlockWindow): Promise<readonly number[]> => {
    if (broken !== undefined && window.from <= broken && broken <= window.to) throw new Error('bad block');
    return [];
  };

  const first = await catchUpRange({ from: 1_000n, to: 2_000n, maxWindow: 1_000n, maxWindows: 100, fetch });
  assert.equal(first.cursor, 1_500n, 'parked at the unread block, not past it');
  assert.deepEqual(first.unread, [{ from: '1500', to: '1500' }]);

  broken = undefined;
  const second = await catchUpRange({ from: first.cursor, to: 2_000n, maxWindow: 1_000n, maxWindows: 100, fetch });
  assert.equal(second.cursor, 2_001n, 'the retry reads the parked block and completes');
  assert.equal(second.unread.length, 0);
});

test('a parked range disappears once the cursor proves it', () => {
  const parked = parkUnread([], { from: '1500', to: '1500' }, 1_500n);
  assert.deepEqual(parked, [{ from: '1500', to: '1500' }]);
  assert.equal(unreadBlocksOf(parked), 1);

  // Read past it: the range is no longer unread, and parking it again would be a lie.
  assert.deepEqual(parkUnread(parked, { from: '1500', to: '1500' }, 1_501n), []);
  assert.equal(unreadBlocksOf(parkUnread(parked, { from: '1500', to: '1500' }, 1_501n)), 0);
});

test('one pass is bounded by its call budget and resumes where it stopped', async () => {
  const result = await catchUpRange({
    from: 0n,
    to: 999n,
    maxWindow: 100n,
    maxWindows: 3,
    fetch: async () => [],
  });

  assert.equal(result.truncated, true);
  assert.equal(result.calls, 3);
  assert.equal(result.cursor, 300n, 'exactly the windows it read');
});

test('a backlog longer than the window left is announced rather than swept quietly', () => {
  const behind = catchUpVerdict({ backlogBlocks: 103_350, remainingMs: 10 * 60_000, blockTimeMs: 200 });
  assert.equal(behind.behind, true);
  assert.match(behind.reason ?? '', /cannot be complete/);
  assert.equal(behind.backlogMs, 103_350 * 200);

  assert.equal(catchUpVerdict({ backlogBlocks: 500, remainingMs: 3_600_000, blockTimeMs: 200 }).behind, false);
});

test('a partially blind window is reported as blind, never as zero opportunities', () => {
  const finishedBlind = coverageOf({
    unreadBlocks: 0,
    backlogBlocks: 8_000,
    blindAtFinish: 8_000,
    finished: true,
    coverageKnown: true,
  });
  assert.equal(finishedBlind, 'blind');
  const note = coverageNote(finishedBlind, {
    unreadBlocks: 0,
    backlogBlocks: 8_000,
    blindAtFinish: 8_000,
    blockTimeMs: 200,
  });
  assert.match(note, /never read/);
  assert.match(note, /not evidence about opportunities/);

  const known = { coverageKnown: true, blindAtFinish: 0, unreadBlocks: 0 };
  assert.equal(coverageOf({ ...known, backlogBlocks: 0, finished: true }), 'complete');
  assert.equal(coverageOf({ ...known, backlogBlocks: 40, finished: false }), 'catching-up');
  assert.equal(coverageOf({ ...known, unreadBlocks: 1, backlogBlocks: 1, finished: false }), 'blind');
  assert.equal(coverageOf({ ...known, backlogBlocks: 0, finished: false }), 'current');

  // A checkpoint from before the windowed reader has zeros, not a measurement.
  const unmeasured = coverageOf({
    unreadBlocks: 0,
    backlogBlocks: 0,
    blindAtFinish: 0,
    finished: false,
    coverageKnown: false,
  });
  assert.equal(unmeasured, 'unknown');
  assert.match(
    coverageNote(unmeasured, { unreadBlocks: 0, backlogBlocks: 0, blindAtFinish: 0, blockTimeMs: 200 }),
    /unmeasured/,
  );
});
