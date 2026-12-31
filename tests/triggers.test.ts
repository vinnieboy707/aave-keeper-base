// PURPOSE: Test file that checks triggers.test for aave-keeper-base.
/**
 * The four head triggers, and the four laws they must keep.
 *
 * Every test here runs offline: the socket is a fake, the RPC is a function, and
 * the clock is a counter. The one test that reads the source is the "no trigger
 * sends" rule: the file must contain no send path at all.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { encodeAbiParameters, encodeEventTopics, parseAbi, parseAbiItem, type Address, type Hex } from 'viem';
import { HotList } from '../src/hot-list.js';
import {
  MULTICALL3,
  TriggerRunner,
  accountsHolding,
  decodeHealthFactors,
  headMulticall,
  missedLine,
  oracleAssetFromLog,
  readAccountsAtHead,
  rivalTake,
  triggerFlags,
  type HeadReport,
  type TriggerSocket,
} from '../src/triggers.js';

const POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2' as Address;
const ORACLE = '0x54586bE62E3c3580375aE3723C145253060Ca0C2' as Address;
const FRESH = { armTtlMs: 1_200, sweepMs: 15_000 };
const USER = '0x1111111111111111111111111111111111111111' as Address;
const OTHER = '0x2222222222222222222222222222222222222222' as Address;
const RIVAL = '0x3333333333333333333333333333333333333333' as Address;
const NOW = 1_000;
const TX = `0x${'ab'.repeat(32)}` as Hex;

const accountDataAbi = parseAbi([
  'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)',
]);

/** A Multicall3 answer with one (success, returnData) per account. */
function multicallAnswer(healthFactors: readonly bigint[], failures: readonly number[] = []): Hex {
  const returns = healthFactors.map((healthFactor, index) =>
    failures.includes(index)
      ? { success: false, returnData: '0x' as Hex }
      : {
          success: true,
          returnData: encodeAbiParameters(
            [{ type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }],
            [1n, 1n, 1n, 8_000n, 7_000n, healthFactor],
          ),
        },
  );
  return encodeAbiParameters(
    [
      {
        type: 'tuple[]',
        components: [
          { name: 'success', type: 'bool' },
          { name: 'returnData', type: 'bytes' },
        ],
      },
    ],
    [returns],
  );
}

function clock(start = 1_000) {
  let now = start;
  return {
    now: () => now,
    advance: (ms: number) => {
      now += ms;
    },
    timers: {
      setTimeout: (_handler: () => void, _ms: number) => 1,
      clearTimeout: (): void => undefined,
      now: () => now,
    },
  };
}

describe('the triggers never send', () => {
  it('has no wallet, key or send path anywhere in the module', () => {
    const text = readFileSync('src/triggers.ts', 'utf8');
    for (const forbidden of ['sendTransaction', 'writeContract', 'privateKey', 'privateKeyToAccount', 'createWalletClient']) {
      assert.equal(text.includes(forbidden), false, `src/triggers.ts mentions ${forbidden}`);
    }
    for (const method of ['send', 'sign', 'liquidate']) {
      assert.equal(typeof Reflect.get(TriggerRunner.prototype, method), 'undefined', `the runner exposes ${method}`);
    }
  });
});

describe('the multicall trigger', () => {
  it('asks every account in ONE call to Multicall3, at the head block', async () => {
    const calls: { to: Address; block: bigint }[] = [];
    const report = await readAccountsAtHead({
      block: 26_624_300,
      users: [USER, OTHER],
      pool: POOL,
      accountDataAbi,
      call: async (to, _data, block) => {
        calls.push({ to, block });
        return multicallAnswer([2n * 10n ** 18n, 9n * 10n ** 17n]);
      },
      now: () => 1_000,
      transport: 'ws',
      seenAt: 990,
      armHealthFactor: 1.02,
    });
    assert.equal(calls.length, 1, 'one head must cost one call, never one per account');
    assert.equal(calls[0]?.to, MULTICALL3);
    assert.equal(calls[0]?.block, 26_624_300n);
    assert.equal(report.status, 'ok');
    assert.equal(report.accountsRead, 2);
    assert.equal(report.hot, 1, 'only the account under 1.00 is hot');
  });

  it('reports a failed read as FAILED, never as zero accounts', async () => {
    const report = await readAccountsAtHead({
      block: 7,
      users: [USER],
      pool: POOL,
      accountDataAbi,
      call: async () => {
        throw new Error('the host refused eth_call');
      },
      now: () => 1_000,
      transport: 'ws',
      seenAt: 999,
      armHealthFactor: 1.02,
    });
    assert.equal(report.status, 'FAILED');
    assert.match(report.error ?? '', /refused eth_call/);
    assert.equal(report.accountsRead, 0);

    // The distinction that matters: an empty watchlist is an OK answer with zero
    // hot accounts, and it is not the same report.
    const empty = await readAccountsAtHead({
      block: 7,
      users: [],
      pool: POOL,
      accountDataAbi,
      call: async () => multicallAnswer([]),
      now: () => 1_000,
      transport: 'ws',
      seenAt: 999,
      armHealthFactor: 1.02,
    });
    assert.equal(empty.status, 'ok');
    assert.equal(empty.hot, 0);
  });

  it('measures the read with the clock, not an estimate', async () => {
    const fake = clock();
    const report = await readAccountsAtHead({
      block: 9,
      users: [USER],
      pool: POOL,
      accountDataAbi,
      call: async () => {
        fake.advance(37);
        return multicallAnswer([10n ** 18n]);
      },
      now: () => fake.now(),
      transport: 'ws',
      seenAt: 900,
      armHealthFactor: 1.02,
    });
    assert.equal(report.ms, 37);
    assert.equal(report.seenAt, 900);
  });

  it('keeps a failed row out of the hot count', () => {
    const rows = decodeHealthFactors({ raw: multicallAnswer([5n * 10n ** 17n, 2n * 10n ** 18n], [0]), accountDataAbi });
    assert.deepEqual(rows.map((row) => row.success), [false, true]);
    const report = { hot: rows.filter((row) => row.success && row.healthFactor < 10n ** 18n).length };
    assert.equal(report.hot, 0);
  });

  it('builds the aggregate3 call with one sub-call per account', () => {
    const built = headMulticall({ pool: POOL, users: [USER, OTHER], accountDataAbi });
    assert.equal(built.to, MULTICALL3);
    assert.ok(built.data.startsWith('0x'));
    assert.ok(built.data.length > 2);
  });
});

describe('the oracle trigger', () => {
  it('names the asset a source update is about, and no other topic', () => {
    const encoded = encodeEventTopics({
      abi: [parseAbiItem('event AssetSourceUpdated(address indexed asset, address indexed source)')],
      eventName: 'AssetSourceUpdated',
      args: { asset: USER, source: OTHER },
    });
    const topics = encoded.filter((topic): topic is Hex => typeof topic === 'string');
    assert.equal(oracleAssetFromLog({ topics })?.toLowerCase(), USER.toLowerCase());
    assert.equal(oracleAssetFromLog({ topics: [TX] }), undefined);
  });

  it('re-reads only the accounts that hold the moved asset', () => {
    const holdings = new Map<Address, readonly Address[]>([
      [USER, [OTHER]],
      [RIVAL, [USER]],
    ]);
    assert.deepEqual(accountsHolding(holdings, USER), [RIVAL]);
    assert.deepEqual(accountsHolding(holdings, OTHER), [USER]);
  });
});

describe('the rival trigger', () => {
  function rivalLog(seized = 1_050n, debt = 1_000n) {
    const topics = encodeEventTopics({
      abi: [parseAbiItem('event LiquidationCall(address indexed collateralAsset, address indexed debtAsset, address indexed user, uint256 debtToCover, uint256 liquidatedCollateralAmount, address liquidator, bool receiveAToken)')],
      eventName: 'LiquidationCall',
      args: { collateralAsset: OTHER, debtAsset: USER, user: USER },
    });
    const data = encodeAbiParameters(
      [{ type: 'uint256' }, { type: 'uint256' }, { type: 'address' }, { type: 'bool' }],
      [debt, seized, RIVAL, false],
    );
    return { address: POOL, topics: topics as Hex[], data, transactionHash: TX, blockNumber: 26_624_301n };
  }

  it('records the rival, its gas price and the profit at the bonus rate', () => {
    const take = rivalTake({ log: rivalLog(), bonusBps: 500, gasPriceWei: 1_500_000_000n, at: '2026-12-13T00:00:00.000Z' });
    assert.equal(take.user, USER);
    assert.equal(take.liquidator, RIVAL);
    assert.equal(take.txHash, TX);
    assert.equal(take.block, 26_624_301);
    assert.equal(take.gasPriceGwei, '1.5');
    // 1,050 seized at a 5% bonus: 50 is the bonus, so the profit is 50.
    assert.equal(take.profit, '50');
    assert.match(missedLine(take).trim(), /"liquidator":"0x3333/);
  });

  it('writes a null gas price when the transaction read failed, never a zero', () => {
    const take = rivalTake({ log: rivalLog(), bonusBps: 500, gasPriceWei: null, at: '2026-12-13T00:00:00.000Z' });
    assert.equal(take.gasPriceGwei, null);
  });

  it('marks the account taken, and the next head leaves it out', async () => {
    const fake = clock();
    const sent: string[] = [];
    const reports: HeadReport[] = [];
    let users: Address[] = [USER];
    const runner = new TriggerRunner({
      url: 'wss://example.invalid',
      connect: (_url) => fakeSocket(sent),
      pool: POOL,
      oracle: ORACLE,
      flags: { socket: true, multicall: true, oracle: true, rival: true },
      users: () => users,
      accountDataAbi,
      call: async () => multicallAnswer([8n * 10n ** 17n]),
      gasPriceOf: async () => 1_000_000_000n,
      writeMissed: () => undefined,
      log: () => undefined,
      onHead: (report) => reports.push(report),
      timers: fake.timers,
      bonusBps: 500,
    });
    runner.start();
    const socket = sockets.at(-1) as FakeSocket;
    socket.open();
    socket.message(frame({ method: 'eth_subscription', params: { result: rivalLog() } }));
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(runner.rivalTakes.length, 1);
    assert.equal(runner.isTaken(USER, 26_624_301), true);

    users = [USER];
    socket.message(JSON.stringify({ method: 'eth_subscription', params: { result: { number: '0x196412d' } } }));
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(reports.length, 1);
    assert.equal(reports[0]?.accounts, 0, 'the taken account is off the head list');
    runner.stop();
  });
});

describe('the switches', () => {
  it('defaults all four on, and reads each one independently', () => {
    assert.deepEqual(triggerFlags({}), { socket: true, multicall: true, oracle: true, rival: true });
    assert.deepEqual(triggerFlags({ TRIGGER_SOCKET: 'off', TRIGGER_RIVAL: 'false' }), {
      socket: false,
      multicall: true,
      oracle: true,
      rival: false,
    });
    assert.throws(() => triggerFlags({ TRIGGER_ORACLE: 'maybe' }), /TRIGGER_ORACLE must be true or false/);
  });

  it('with the socket off, starts nothing and says the poller keeps its schedule', () => {
    const lines: string[] = [];
    let connected = 0;
    const runner = new TriggerRunner({
      url: 'wss://example.invalid',
      connect: () => {
        connected += 1;
        return fakeSocket([]);
      },
      pool: POOL,
      oracle: ORACLE,
      flags: { socket: false, multicall: true, oracle: true, rival: true },
      users: () => [],
      accountDataAbi,
      call: async () => multicallAnswer([]),
      gasPriceOf: async () => null,
      writeMissed: () => undefined,
      log: (line) => lines.push(line),
    });
    runner.start();
    assert.equal(connected, 0);
    assert.match(lines.join('\n'), /socket off; the poller keeps its own schedule/);
  });

  it('with the multicall off, a head logs the block and makes no call', async () => {
    const lines: string[] = [];
    const sent: string[] = [];
    let calls = 0;
    const runner = new TriggerRunner({
      url: 'wss://example.invalid',
      connect: () => fakeSocket(sent),
      pool: POOL,
      oracle: ORACLE,
      flags: { socket: true, multicall: false, oracle: true, rival: true },
      users: () => [USER],
      accountDataAbi,
      call: async () => {
        calls += 1;
        return multicallAnswer([]);
      },
      gasPriceOf: async () => null,
      writeMissed: () => undefined,
      log: (line) => lines.push(line),
      timers: clock().timers,
    });
    runner.start();
    const socket = sockets.at(-1) as FakeSocket;
    socket.open();
    socket.message(JSON.stringify({ method: 'eth_subscription', params: { result: { number: '0x10' } } }));
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(calls, 0);
    assert.match(lines.join('\n'), /head 16 \(multicall off/);
  });

  it('a dropped socket reconnects with backoff instead of dying', async () => {
    const delays: number[] = [];
    const sent: string[] = [];
    const fake = clock();
    const runner = new TriggerRunner({
      url: 'wss://example.invalid',
      connect: () => fakeSocket(sent),
      pool: POOL,
      oracle: ORACLE,
      flags: { socket: true, multicall: true, oracle: true, rival: true },
      users: () => [],
      accountDataAbi,
      call: async () => multicallAnswer([]),
      gasPriceOf: async () => null,
      writeMissed: () => undefined,
      log: () => undefined,
      // The subject here is the reconnect wait, so the heartbeat timer is off:
      // it is asserted separately in tests/push-lane.test.ts.
      heartbeatMs: 0,
      timers: {
        now: fake.now,
        clearTimeout: () => undefined,
        setTimeout: (_handler, ms) => {
          delays.push(ms);
          return delays.length;
        },
      },
    });
    runner.start();
    const socket = sockets.at(-1) as FakeSocket;
    socket.open();
    socket.closeEvent();
    // A second close, or an error, while a reconnect is already waiting must not
    // add another wait.
    socket.closeEvent();
    socket.errorEvent('the socket reported an error');
    assert.deepEqual(delays, [1_000]);
    runner.stop();
  });

  it('cools a websocket host that closes repeatedly and opens the next host socket at once', () => {
    const urls: string[] = [];
    const pending: { handler: () => void; ms: number }[] = [];
    let now = 0;
    const runner = new TriggerRunner({
      url: 'wss://one.example.test',
      urls: ['wss://one.example.test', 'wss://two.example.test'],
      connect: (url): TriggerSocket => {
        urls.push(url);
        return fakeSocket([]);
      },
      pool: POOL,
      oracle: ORACLE,
      flags: { socket: true, multicall: true, oracle: true, rival: true },
      users: () => [],
      accountDataAbi,
      call: async () => multicallAnswer([]),
      gasPriceOf: async () => null,
      writeMissed: () => undefined,
      log: () => undefined,
      heartbeatMs: 0,
      timers: {
        now: () => now,
        clearTimeout: () => undefined,
        setTimeout: (handler, ms) => {
          pending.push({ handler, ms });
          return pending.length;
        },
      },
    });
    runner.start();
    assert.deepEqual(urls, ['wss://one.example.test'], 'the primary websocket host opens first');
    const first = sockets.at(-1) as FakeSocket;
    first.open();
    first.closeEvent();
    assert.equal(pending.at(-1)?.ms, 1_000, 'the first close retries the same host after the 1 s backoff');
    now += 1_000;
    pending.shift()?.handler();
    assert.deepEqual(urls, ['wss://one.example.test', 'wss://one.example.test'], 'below the threshold the same host is retried');
    const second = sockets.at(-1) as FakeSocket;
    second.open();
    second.closeEvent();
    assert.equal(pending.at(-1)?.ms, 0, 'a repeatedly closed host is cooled and the next host opens at once');
    pending.shift()?.handler();
    assert.deepEqual(
      urls,
      ['wss://one.example.test', 'wss://one.example.test', 'wss://two.example.test'],
      'the next websocket host is used after the cooldown starts',
    );
    runner.stop();
    assert.equal(pending.length, 0, 'stop clears the pending reconnect work');
  });
});

describe('the hot book', () => {
  it('holds one list, lowercased, and removes on request', () => {
    const book = new HotList();
    book.note({ user: USER, healthFactor: 0.99, block: 1, at: NOW, source: 'sweep' });
    book.note({ user: USER, healthFactor: 0.98, block: 1, at: NOW + 1, source: 'sweep' });
    book.note({ user: OTHER, healthFactor: 0.97, block: 1, at: NOW, source: 'sweep' });
    assert.deepEqual(book.users(NOW + 1, FRESH), [OTHER, USER]);
    book.remove(USER);
    assert.deepEqual(book.users(NOW + 1, FRESH), [OTHER]);
    assert.equal(book.size, 1);
  });
});

/** The runner parses a frame, so a bigint in it must go over the wire as text. */
function frame(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => (typeof item === 'bigint' ? item.toString() : item));
}

interface FakeSocket extends TriggerSocket {
  open(): void;
  closeEvent(): void;
  errorEvent(message: string): void;
  message(data: string): void;
}

const sockets: FakeSocket[] = [];

function fakeSocket(sent: string[]): FakeSocket {
  let onOpen: () => void = () => undefined;
  let onMessage: (data: string) => void = () => undefined;
  let onClose: () => void = () => undefined;
  let onError: (message: string) => void = () => undefined;
  const socket: FakeSocket = {
    onOpen: (handler) => {
      onOpen = handler;
    },
    onMessage: (handler) => {
      onMessage = handler;
    },
    onClose: (handler) => {
      onClose = handler;
    },
    onError: (handler) => {
      onError = handler;
    },
    send: (data) => sent.push(data),
    close: () => undefined,
    open: () => onOpen(),
    closeEvent: () => onClose(),
    errorEvent: (message) => onError(message),
    message: (data) => onMessage(data),
  };
  sockets.push(socket);
  return socket;
}
