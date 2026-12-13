/**
 * The hot list the triggers write and the keeper reads: one owner, a timestamp
 * per entry, a block per entry, a rival that won, and an old entry that is not
 * used. Each test here fails when its behaviour is removed.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { encodeAbiParameters, parseAbi, type Address, type Hex } from 'viem';
import { HotList, Poke, crossedFromHead } from '../src/hot-list.js';
import { TriggerRunner, readAccountsAtHead } from '../src/triggers.js';

const USER = '0x1111111111111111111111111111111111111111' as Address;
const OTHER = '0x2222222222222222222222222222222222222222' as Address;
const POOL = '0x3333333333333333333333333333333333333333' as Address;
const FRESH = { armTtlMs: 1_200, sweepMs: 15_000 };
const NOW = 1_000_000;

const accountDataAbi = parseAbi([
  'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)',
]);

/** A Multicall3 answer with one (success, returnData) per account. */
function multicallAnswer(healthFactors: readonly bigint[]): Hex {
  const rows = healthFactors.map((healthFactor) => ({
    success: true,
    returnData: encodeAbiParameters(
      [{ type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }],
      [1n, 1n, 1n, 8_000n, 7_000n, healthFactor],
    ),
  }));
  return encodeAbiParameters(
    [{ type: 'tuple[]', components: [{ name: 'success', type: 'bool' }, { name: 'returnData', type: 'bytes' }] }],
    [rows],
  );
}

/** Drives the runner's per-head handler, which is what the socket calls. */
async function driveHead(runner: TriggerRunner, block: number): Promise<void> {
  const internal = runner as unknown as { onHead: (head: { number: string }) => Promise<void> };
  await internal.onHead({ number: `0x${block.toString(16)}` });
}

function runnerFor(input: {
  hot: HotList;
  users: Address[];
  call: () => Promise<Hex>;
  log?: (line: string) => void;
  onCross?: (crossed: readonly { user: Address; healthFactor: number }[], block: number, ms: number) => void;
}): TriggerRunner {
  return new TriggerRunner({
    url: 'ws://example',
    connect: () => {
      throw new Error('the socket is not used in this test');
    },
    pool: POOL,
    oracle: OTHER,
    flags: { socket: true, multicall: true, oracle: true, rival: true },
    users: () => input.users,
    accountDataAbi,
    call: input.call,
    gasPriceOf: async () => null,
    writeMissed: () => undefined,
    log: input.log ?? (() => undefined),
    hot: input.hot,
    armHealthFactor: 1.02,
    onCross: input.onCross,
  });
}

describe('a crossing found by the trigger enters the hot list in that block', () => {
  it('pushes the account with the head block and wakes the keeper', async () => {
    const hot = new HotList();
    const seen: { block: number; ms: number }[] = [];
    const runner = runnerFor({
      hot,
      users: [USER],
      call: async () => multicallAnswer([999_000_000_000_000_000n]),
      onCross: (_crossed, block, ms) => seen.push({ block, ms }),
    });
    await driveHead(runner, 500);
    const entries = hot.entries(NOW, FRESH);
    assert.equal(entries.length, 1);
    assert.equal(entries[0]?.user, USER);
    assert.equal(entries[0]?.block, 500, 'the entry carries the head block');
    assert.equal(entries[0]?.source, 'head');
    assert.equal(seen.length, 1, 'the keeper is woken');
    assert.equal(seen[0]?.block, 500);
  });

  it('does not hand over an account above the arm threshold', async () => {
    const hot = new HotList();
    const report = await readAccountsAtHead({
      block: 500,
      users: [USER, OTHER],
      pool: POOL,
      accountDataAbi,
      call: async () => multicallAnswer([1_500_000_000_000_000_000n, 1_030_000_000_000_000_000n]),
      now: () => NOW,
      transport: 'ws',
      seenAt: NOW,
      armHealthFactor: 1.02,
    });
    assert.equal(report.status, 'ok');
    assert.deepEqual(report.crossed, [], 'neither account is at or below 1.02');
    assert.equal(hot.size, 0);
  });
});

describe('an account a rival took in that block is not retried', () => {
  it('refuses a push at the block the rival won, and at an older block', () => {
    const hot = new HotList();
    hot.markTaken(USER, 500);
    assert.equal(hot.push({ user: USER, healthFactor: 0.99, block: 500, at: NOW, source: 'head' }), false);
    assert.equal(hot.push({ user: USER, healthFactor: 0.99, block: 499, at: NOW, source: 'head' }), false);
    assert.equal(hot.size, 0);
    // A later block is news: the position may have moved again.
    assert.equal(hot.push({ user: USER, healthFactor: 0.99, block: 501, at: NOW, source: 'head' }), true);
    assert.equal(hot.taken(USER, 500), true);
    assert.equal(hot.taken(USER, 502), false);
  });

  it('drops the entry the rival took, so the keeper stops reading it', () => {
    const hot = new HotList();
    hot.note({ user: USER, healthFactor: 0.99, block: 500, at: NOW, source: 'sweep' });
    assert.equal(hot.size, 1);
    hot.markTaken(USER, 500);
    assert.equal(hot.size, 0);
  });

  it('does not read an account a rival took at that block', async () => {
    const hot = new HotList();
    const runner = runnerFor({ hot, users: [USER], call: async () => multicallAnswer([0n]) });
    const internal = runner as unknown as { taken: Map<string, number> };
    internal.taken.set(USER.toLowerCase(), 500);
    await driveHead(runner, 500);
    assert.equal(hot.size, 0, 'the read never asked about a taken account');
    assert.equal(runner.reports.at(-1)?.accounts, 0);
  });
});

describe('an entry past the arm TTL is not used', () => {
  it('uses a trigger entry inside the TTL and refuses it outside', () => {
    const hot = new HotList();
    hot.note({ user: USER, healthFactor: 0.99, block: 500, at: NOW, source: 'head' });
    assert.deepEqual(hot.users(NOW + 1_000, FRESH), [USER]);
    assert.deepEqual(hot.users(NOW + 1_201, FRESH), [], 'past the arm TTL, not used');
    assert.equal(hot.prune(NOW + 1_201, FRESH), 1, 'and pruned, not kept as stale');
    assert.equal(hot.size, 0);
  });

  it('keeps a sweep entry for the sweep interval, not the arm TTL', () => {
    const hot = new HotList();
    hot.note({ user: USER, healthFactor: 0.99, block: 500, at: NOW, source: 'sweep' });
    assert.deepEqual(hot.users(NOW + 5_000, FRESH), [USER]);
    assert.deepEqual(hot.users(NOW + 15_001, FRESH), []);
    assert.deepEqual(hot.stats(NOW + 15_001, FRESH), { held: 1, fresh: 0, stale: 1 });
  });

  it('never lets older news overwrite a newer entry', () => {
    const hot = new HotList();
    hot.note({ user: USER, healthFactor: 1.01, block: 501, at: NOW + 10, source: 'sweep' });
    assert.equal(hot.push({ user: USER, healthFactor: 0.9, block: 499, at: NOW, source: 'head' }), false);
    assert.equal(hot.entries(NOW + 10, FRESH)[0]?.healthFactor, 1.01);
  });
});

describe('a failed multicall falls back to the timer path', () => {
  it('reports FAILED with the error, pushes nothing, and does not wake the keeper', async () => {
    const hot = new HotList();
    const lines: string[] = [];
    const pokes: number[] = [];
    const runner = runnerFor({
      hot,
      users: [USER],
      call: async () => {
        throw new Error('the RPC refused the multicall');
      },
      log: (line) => lines.push(line),
      onCross: () => pokes.push(1),
    });
    await driveHead(runner, 500);
    const report = runner.reports.at(-1);
    assert.equal(report?.status, 'FAILED');
    assert.match(report?.error ?? '', /the RPC refused the multicall/);
    assert.equal(report?.hot, 0);
    assert.deepEqual(report?.crossed, []);
    assert.equal(hot.size, 0, 'a failed read is not a hot list of zero');
    assert.deepEqual(pokes, [], 'no wake: the timer path carries the pass');
    assert.ok(
      lines.some((line) => line.includes('FAILED') && line.includes('never read as zero')),
      'the failure is logged as FAILED, not as zero accounts',
    );
  });
});

describe('the trigger sources contain no send', () => {
  it('has no send, no key and no wallet in the trigger path', () => {
    for (const file of ['src/triggers.ts', 'src/hot-list.ts']) {
      const source = readFileSync(file, 'utf8');
      for (const forbidden of [
        'sendTransaction',
        'sendRawTransaction',
        'writeContract',
        'PrivateKeyAccount',
        'privateKeyToAccount',
        'createWalletClient',
        'signTransaction',
      ]) {
        assert.equal(source.includes(forbidden), false, `${file} contains ${forbidden}`);
      }
    }
  });

  it('exposes no send method on the runner', () => {
    const runner = runnerFor({ hot: new HotList(), users: [USER], call: async () => multicallAnswer([0n]) });
    for (const method of ['send', 'sign', 'liquidate']) {
      assert.equal(typeof (runner as unknown as Record<string, unknown>)[method], 'undefined');
    }
  });
});

describe('the wake is not lost', () => {
  it('resolves a waiter at once, and remembers a wake with no waiter', async () => {
    const poke = new Poke();
    assert.equal(await poke.wait(5), 'timeout');
    poke.wake();
    assert.equal(await poke.wait(5), 'wake', 'a wake before the wait is kept');
    const waiting = poke.wait(5_000);
    poke.wake();
    assert.equal(await waiting, 'wake');
    assert.equal(poke.count, 2);
  });
});

describe('the crossing rule', () => {
  it('takes at or below the threshold and never a failed row', () => {
    const crossed = crossedFromHead({
      users: [USER, OTHER, POOL],
      rows: [
        { success: true, healthFactor: 1_020_000_000_000_000_000n },
        { success: true, healthFactor: 1_050_000_000_000_000_000n },
        { success: false, healthFactor: 0n },
      ],
      armHealthFactor: 1.02,
    });
    assert.deepEqual(
      crossed.map((row) => row.user),
      [USER],
      'equal counts as crossed; a failed row is not a health factor of zero',
    );
  });
});
