// PURPOSE: Test file that checks hot list.test for aave-keeper-base.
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
import { createKeeperWebhook, notifyKeeper } from '../src/webhook.js';
import { ExactHealthGuard } from '../src/health-exact.js';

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
      [1n, 50_000_000_000_000n, 1n, 8_000n, 7_000n, healthFactor],
    ),
  }));
  return encodeAbiParameters(
    [{ type: 'tuple[]', components: [{ name: 'success', type: 'bool' }, { name: 'returnData', type: 'bytes' }] }],
    [rows],
  );
}

/** Drives the runner's per-head handler, which is what the socket calls. */
async function driveHead(runner: TriggerRunner, block: number): Promise<void> {
  const onHead: unknown = Reflect.get(runner, 'onHead');
  assert.equal(typeof onHead, 'function', 'the runner handles a head through onHead');
  await Reflect.apply(onHead as (...args: unknown[]) => Promise<void>, runner, [{ number: `0x${block.toString(16)}` }]);
}

function runnerFor(input: {
  hot: HotList;
  users: Address[];
  priorityUsers?: () => readonly Address[];
  call: () => Promise<Hex>;
  log?: (line: string) => void;
  onCross?: (crossed: readonly { user: Address; healthFactor: number }[], block: number, ms: number) => void;
  onHealth?: (readings: readonly { user: Address; healthFactor: number; debtUsd?: number; healthFactorRaw?: bigint }[], block: number) => void;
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
    priorityUsers: input.priorityUsers,
    accountDataAbi,
    call: input.call,
    gasPriceOf: async () => null,
    writeMissed: () => undefined,
    log: input.log ?? (() => undefined),
    hot: input.hot,
    armHealthFactor: 1.02,
    onCross: input.onCross,
    onHealth: input.onHealth,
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

describe('the priority fast path checks the eight closest accounts on every head', () => {
  it('reads them before the normal poll and hands a crossing under 1.00 to the keeper', async () => {
    const priority = [
      '0xe83f596297dc4ebbd97e7e17843716103cddbdf6',
      '0x47f6604c7e2a5ae066b9272dfd693dac5ca65292',
      '0xe2d6048b90c127f6e9eeacba729bcedfac497a88',
      '0x6ddb8eac7ad4f906d6de85a2faa9018eeeb9cadc',
      '0x25d84ad48ec789cf91b2d0b288cdbbd1a9819191',
      '0x35cc2deae6c2f9f36ab9c3715e86c1733f5d8804',
      '0xafbf278e06d2269aba2a4898afbab2ecb2584924',
      '0x19647b0e6f6e3776378dac18047148d324472e02',
    ] as Address[];
    const hot = new HotList();
    const woken: { user: Address; block: number }[] = [];
    const runner = runnerFor({
      hot,
      users: [],
      priorityUsers: () => priority,
      call: async () =>
        multicallAnswer([
          999_000_000_000_000_000n,
          1_500_000_000_000_000_000n,
          1_500_000_000_000_000_000n,
          1_500_000_000_000_000_000n,
          1_500_000_000_000_000_000n,
          1_500_000_000_000_000_000n,
          1_500_000_000_000_000_000n,
          1_500_000_000_000_000_000n,
        ]),
      onCross: (crossed, block) => {
        for (const row of crossed) woken.push({ user: row.user, block });
      },
    });
    await driveHead(runner, 501);
    const report = runner.reports.at(-1);
    assert.equal(report?.accounts, 8, 'all eight priority accounts are read on the head');
    assert.equal(report?.accountsRead, 8);
    assert.deepEqual(report?.crossed.map((row) => row.user), [priority[0]]);
    assert.deepEqual(woken, [{ user: priority[0], block: 501 }], 'the crossing wakes the keeper at once');
    assert.equal(hot.entries(NOW, FRESH)[0]?.user, priority[0]);
    assert.equal(hot.entries(NOW, FRESH)[0]?.block, 501);

    // The real entry point wires these eight addresses into the priority list.
    const index = readFileSync('src/index.ts', 'utf8');
    for (const address of priority) {
      assert.ok(index.includes(address), `src/index.ts must include priority account ${address}`);
    }
    assert.match(index, /priorityUsers: \(\) => PRIORITY_ACCOUNTS/);
  });

  it('fires the exact health_warning webhook for a priority account at 1.05 on a new head, before the 12 second poll', async () => {
    const priority = '0xe83f596297dc4ebbd97e7e17843716103cddbdf6' as Address;
    const guard = new ExactHealthGuard([priority]);
    const poke = new Poke();
    const bodies: { event?: string; text?: string }[] = [];
    const fetchImpl: typeof fetch = async (_input, init) => {
      bodies.push(typeof init?.body === 'string' ? (JSON.parse(init.body) as { event?: string; text?: string }) : {});
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };
    const webhook = createKeeperWebhook(
      { url: 'https://relay.example/keeper', token: 'test-token-not-a-real-one' },
      { fetchImpl, log: { warn: () => undefined, error: () => undefined } },
    );
    const runner = runnerFor({
      hot: new HotList(),
      users: [],
      priorityUsers: () => [priority],
      call: async () => multicallAnswer([1_050_000_000_000_000_000n]),
      onHealth: (readings, block) => {
        assert.equal(block, 502);
        for (const reading of readings) {
          const payloads = guard.observe({
            account: reading.user,
            chainId: 8453,
            collateralBase: reading.healthFactorRaw ?? 0n,
            debtBase: 10n ** 18n,
            liquidationThresholdBps: 10000n,
            collateralToken: '0x4200000000000000000000000000000000000006',
            collateralDecimals: 18,
            debtAsset: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
            blockNumber: block,
          });
          for (const payload of payloads) {
            notifyKeeper(webhook, {
              kind: 'health_warning',
              subject: `${payload.account} threshold ${payload.threshold}`,
              detail: `health ${payload.healthFactor} at threshold ${payload.threshold} block ${payload.blockNumber} ${payload.time}`,
              health: payload,
            });
          }
        }
        poke.wake('cross');
      },
    });
    await driveHead(runner, 502);
    assert.equal(poke.count, 1, 'the fast path queues the health warning wake');
    assert.equal(poke.reason, 'cross');
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(bodies.length, 1, 'one health_warning webhook fired');
    assert.equal(bodies[0]?.event, 'health_warning');
    assert.match(bodies[0]?.text ?? '', /health warning: .* threshold 1\.05/);
    assert.match(bodies[0]?.text ?? '', /health 1\.050000000000000000/);
    assert.equal(await poke.wait(12_000), 'wake', 'the warning fires before the 12 second poll');
  });

  it('checks a priority account at 0.999 on a new head and wakes the keeper before the 12 second poll', async () => {
    const priority = '0xe83f596297dc4ebbd97e7e17843716103cddbdf6' as Address;
    const hot = new HotList();
    const poke = new Poke();
    const runner = runnerFor({
      hot,
      users: [],
      priorityUsers: () => [priority],
      call: async () => multicallAnswer([999_000_000_000_000_000n]),
      onCross: () => poke.wake('cross'),
    });
    await driveHead(runner, 501);
    const report = runner.reports.at(-1);
    assert.equal(report?.accountsRead, 1, 'the new head reads the priority account');
    assert.deepEqual(report?.crossed, [{ user: priority, healthFactor: 0.999 }]);
    const entry = hot.entries(NOW, FRESH)[0];
    assert.equal(entry?.user, priority.toLowerCase());
    assert.equal(entry?.healthFactor, 0.999);
    assert.equal(entry?.block, 501);
    assert.equal(poke.count, 1);
    assert.equal(poke.reason, 'cross');
    assert.equal(await poke.wait(12_000), 'wake', 'the keeper wakes on the new head, before the 12 second poll');
  });

  it('checks the priority accounts at startup before any head or poll arrives', async () => {
    const hot = new HotList();
    const priority = [USER];
    const woken: { user: Address; block: number }[] = [];
    const calls: bigint[] = [];
    const runner = new TriggerRunner({
      url: 'ws://example',
      connect: () => {
        throw new Error('no socket is opened before the startup priority check');
      },
      pool: POOL,
      oracle: OTHER,
      flags: { socket: false, multicall: true, oracle: true, rival: true },
      users: () => [OTHER],
      priorityUsers: () => priority,
      currentBlock: async () => 777n,
      accountDataAbi,
      call: async (_to, _data, block) => {
        calls.push(block);
        return multicallAnswer([990_000_000_000_000_000n]);
      },
      gasPriceOf: async () => null,
      writeMissed: () => undefined,
      log: () => undefined,
      hot,
      armHealthFactor: 1.02,
      timers: {
        now: () => NOW,
        setTimeout: () => 1,
        clearTimeout: () => undefined,
      },
      onCross: (crossed, block) => {
        for (const row of crossed) woken.push({ user: row.user, block });
      },
    });
    runner.start();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(calls, [777n], 'the priority accounts are read at the current block with no head');
    const report = runner.reports.at(-1);
    assert.equal(report?.accounts, 1, 'the startup check reads only the priority account');
    assert.equal(report?.accountsRead, 1);
    assert.deepEqual(report?.crossed.map((row) => row.user), [USER]);
    assert.deepEqual(woken, [{ user: USER, block: 777 }], 'the crossing wakes the keeper at startup');
    assert.equal(hot.entries(NOW, FRESH)[0]?.user, USER);
    assert.equal(hot.entries(NOW, FRESH)[0]?.block, 777);
  });

  it('equals the eight lowest health accounts in the watchlist', () => {
    const index = readFileSync('src/index.ts', 'utf8');
    const block = index.match(/const PRIORITY_ACCOUNTS: readonly Address\[\] = \[([\s\S]*?)\];/);
    assert.ok(block, 'src/index.ts must declare PRIORITY_ACCOUNTS');
    const body = block[1];
    assert.ok(body !== undefined, 'PRIORITY_ACCOUNTS must have a body');
    const priority = [...body.matchAll(/'(0x[0-9a-fA-F]{40})'/g)]
      .map((match) => (match[1] ?? '').toLowerCase())
      .sort();
    const watchlist = JSON.parse(
      readFileSync('data/liquidation-scout/watchlist.json', 'utf8'),
    ) as { accounts: { address: string; healthFactor: number }[] };
    const lowest = [...watchlist.accounts]
      .sort(
        (a, b) =>
          a.healthFactor - b.healthFactor || a.address.toLowerCase().localeCompare(b.address.toLowerCase()),
      )
      .slice(0, 8)
      .map((account) => account.address.toLowerCase())
      .sort();
    assert.equal(priority.length, 8, 'the fast path reads exactly eight accounts');
    assert.deepEqual(priority, lowest, 'PRIORITY_ACCOUNTS must equal the eight lowest health accounts');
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
    const taken: unknown = Reflect.get(runner, 'taken');
    assert.ok(taken instanceof Map, 'the runner keeps a taken map');
    taken.set(USER.toLowerCase(), 500);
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
      assert.equal(typeof Reflect.get(runner, method), 'undefined');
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
