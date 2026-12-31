// PURPOSE: Test file that checks push lane.test for aave-keeper-base.
/**
 * The push lane: five pool events, one socket, and the rule that a silent
 * socket is never a quiet market.
 *
 * Every test here runs offline: the socket is a fake, the RPC is a function and
 * the clock is a counter. The last group scans the keeper source, because the
 * rule "a blind watch is never read as no opportunities" is a property of the
 * loop and cannot be proven by a unit alone.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { encodeAbiParameters, encodeEventTopics, parseAbi, type Address, type Hex } from 'viem';
import {
  POOL_EVENTS,
  PUSH_SILENCE_MS,
  poolEventAbi,
  poolEventName,
  poolEventTopics,
  pushBlindness,
  readPoolEvent,
  watchStatus,
  type PoolEvent,
  type PoolLog,
} from '../src/push-lane.js';
import { TriggerRunner, type TriggerSocket, type TriggerTimers } from '../src/triggers.js';

const POOL = '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5' as Address;
const ORACLE = '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156' as Address;
const USER = '0x1111111111111111111111111111111111111111' as Address;
const CALLER = '0x2222222222222222222222222222222222222222' as Address;
const RESERVE = '0x3333333333333333333333333333333333333333' as Address;
const TX = `0x${'ab'.repeat(32)}` as Hex;
const BLOCK = 0x196412dn;

const accountDataAbi = parseAbi([
  'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)',
]);

/** One pool log with the indexed and non-indexed fields the ABI names. */
function poolLog(input: {
  name: (typeof POOL_EVENTS)[number];
  indexed: Record<string, unknown>;
  data: Hex;
  block?: number;
}): PoolLog {
  const topics = encodeEventTopics({
    abi: [poolEventAbi[input.name]],
    eventName: input.name,
    args: input.indexed,
  }) as Hex[];
  return {
    address: POOL,
    topics,
    data: input.data,
    transactionHash: TX,
    blockNumber: `0x${(input.block ?? Number(BLOCK)).toString(16)}` as Hex,
  };
}

function borrowLog(): PoolLog {
  return poolLog({
    name: 'Borrow',
    indexed: { reserve: RESERVE, onBehalfOf: USER, referralCode: 0 },
    // `user` is unindexed and is the caller, not the debtor: a decoder that reads
    // it would answer CALLER, so this fixture tells the two apart.
    data: encodeAbiParameters(
      [{ type: 'address' }, { type: 'uint256' }, { type: 'uint8' }, { type: 'uint256' }],
      [CALLER, 1_000n, 2, 1n],
    ),
  });
}

function supplyLog(): PoolLog {
  // The real Aave V3 Pool Supply event: reserve, onBehalfOf and referralCode are
  // indexed; user (address) and amount (uint256) are the 64 bytes of data. This
  // is the shape of the mainnet log at block 26,642,418, whose amount
  // 500,000,000,000,000,000 is above the safe integer range.
  return poolLog({
    name: 'Supply',
    indexed: { reserve: RESERVE, onBehalfOf: USER, referralCode: 0 },
    data: encodeAbiParameters(
      [{ type: 'address' }, { type: 'uint256' }],
      [CALLER, 500_000_000_000_000_000n],
    ),
  });
}

function repayLog(): PoolLog {
  return poolLog({
    name: 'Repay',
    indexed: { reserve: RESERVE, user: USER, repayer: CALLER },
    data: encodeAbiParameters([{ type: 'uint256' }, { type: 'bool' }], [400n, false]),
  });
}

function withdrawLog(): PoolLog {
  return poolLog({
    name: 'Withdraw',
    indexed: { reserve: RESERVE, user: USER, to: CALLER },
    data: encodeAbiParameters([{ type: 'uint256' }], [250n]),
  });
}

function liquidationLog(): PoolLog {
  return poolLog({
    name: 'LiquidationCall',
    indexed: { collateralAsset: RESERVE, debtAsset: CALLER, user: USER },
    data: encodeAbiParameters(
      [{ type: 'uint256' }, { type: 'uint256' }, { type: 'address' }, { type: 'bool' }],
      [1_000n, 1_050n, CALLER, false],
    ),
    block: 26_624_301,
  });
}

function multicallAnswer(healthFactors: readonly bigint[]): Hex {
  const returns = healthFactors.map((healthFactor) => ({
    success: true,
    returnData: encodeAbiParameters(
      [
        { type: 'uint256' },
        { type: 'uint256' },
        { type: 'uint256' },
        { type: 'uint256' },
        { type: 'uint256' },
        { type: 'uint256' },
      ],
      [1n, 1n, 1n, 8_000n, 7_000n, healthFactor],
    ),
  }));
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

interface FakeSocket extends TriggerSocket {
  open(): void;
  message(data: string): void;
  closeEvent(): void;
  errorEvent(message: string): void;
}

const sockets: FakeSocket[] = [];

function fakeSocket(sent: string[]): FakeSocket {
  const onOpen: (() => void)[] = [];
  const onMessage: ((data: string) => void)[] = [];
  const onClose: (() => void)[] = [];
  const onError: ((message: string) => void)[] = [];
  const socket: FakeSocket = {
    onOpen: (handler) => onOpen.push(handler),
    onMessage: (handler) => onMessage.push(handler),
    onClose: (handler) => onClose.push(handler),
    onError: (handler) => onError.push(handler),
    send: (data) => sent.push(data),
    close: () => undefined,
    open: () => onOpen.forEach((handler) => handler()),
    message: (data) => onMessage.forEach((handler) => handler(data)),
    closeEvent: () => onClose.forEach((handler) => handler()),
    errorEvent: (message) => onError.forEach((handler) => handler(message)),
  };
  sockets.push(socket);
  return socket;
}

function frame(result: unknown): string {
  return JSON.stringify({ method: 'eth_subscription', params: { result } });
}

/** A clock whose timers only fire when a test fires them. */
function manualTimers(start = 1_000): {
  advance: (ms: number) => void;
  timers: TriggerTimers;
  fire: () => { ms: number };
  pending: () => number;
} {
  let now = start;
  const queued: { handler: () => void; ms: number }[] = [];
  return {
    advance: (ms: number) => {
      now += ms;
    },
    timers: {
      setTimeout: (handler: () => void, ms: number) => {
        queued.push({ handler, ms });
        return queued.length;
      },
      clearTimeout: () => undefined,
      now: () => now,
    },
    fire: () => {
      const next = queued.shift();
      assert.ok(next !== undefined, 'a timer was expected to be waiting');
      next.handler();
      return { ms: next.ms };
    },
    pending: () => queued.length,
  };
}

function runnerWith(input: {
  timers: TriggerTimers;
  sent: string[];
  log?: (line: string) => void;
  loud?: (line: string) => void;
  onPoolEvent?: (event: PoolEvent) => void;
  writeMissed?: (line: string) => void;
  call?: (to: Address, data: Hex, block: bigint) => Promise<Hex>;
  users?: () => readonly Address[];
  heartbeatMs?: number;
}): TriggerRunner {
  return new TriggerRunner({
    url: 'wss://base-rpc.publicnode.com',
    connect: () => fakeSocket(input.sent),
    pool: POOL,
    oracle: ORACLE,
    flags: { socket: true, multicall: true, oracle: true, rival: true },
    users: input.users ?? (() => []),
    accountDataAbi,
    call: input.call ?? (async () => multicallAnswer([])),
    gasPriceOf: async () => 1_000_000_000n,
    writeMissed: input.writeMissed ?? (() => undefined),
    log: input.log ?? (() => undefined),
    loud: input.loud,
    onPoolEvent: input.onPoolEvent,
    timers: input.timers,
    ...(input.heartbeatMs === undefined ? {} : { heartbeatMs: input.heartbeatMs }),
  });
}

describe('the five pool events', () => {
  it('names exactly Borrow, Repay, Withdraw, LiquidationCall and Supply', () => {
    assert.deepEqual([...POOL_EVENTS], ['Borrow', 'Repay', 'Withdraw', 'LiquidationCall', 'Supply']);
  });

  it('carries all five in one topic filter, and each topic maps back to its name', () => {
    const topics = poolEventTopics();
    assert.equal(topics.length, 5);
    assert.equal(new Set(topics.map((topic) => topic.toLowerCase())).size, 5, 'no two events share a topic');
    for (const name of POOL_EVENTS) {
      const topic = poolEventTopics()[POOL_EVENTS.indexOf(name)];
      assert.equal(poolEventName(topic), name);
    }
    assert.equal(poolEventName(`0x${'00'.repeat(32)}`), undefined);
  });

  it('indexes referralCode on Borrow and Supply, as the Aave V3 Pool does', () => {
    // The regression this pins: Supply was declared with `user` indexed and
    // referralCode in data. A live mainnet run refused a Supply log with amount
    // 500000000000000000n and pushed the zero address for the log whose data
    // happened to fit a uint16. The chain emits reserve, onBehalfOf and
    // referralCode as topics and user, amount as data.
    const indexed = (name: (typeof POOL_EVENTS)[number]): string[] => {
      const abiItem = poolEventAbi[name] as { inputs: readonly { name: string; indexed?: boolean }[] };
      return abiItem.inputs.filter((input) => input.indexed === true).map((input) => input.name);
    };
    assert.deepEqual(indexed('Supply'), ['reserve', 'onBehalfOf', 'referralCode']);
    assert.deepEqual(indexed('Borrow'), ['reserve', 'onBehalfOf', 'referralCode']);
    assert.deepEqual(indexed('Repay'), ['reserve', 'user', 'repayer']);
    assert.deepEqual(indexed('Withdraw'), ['reserve', 'user', 'to']);
    assert.deepEqual(indexed('LiquidationCall'), ['collateralAsset', 'debtAsset', 'user']);
    // Four topics and 64 bytes of data: the shape the chain actually emits.
    assert.equal(supplyLog().topics.length, 4, 'the real Supply log has four topics');
    assert.equal((supplyLog().data.length - 2) / 2, 64, 'the real Supply data is 64 bytes');
    assert.equal(borrowLog().topics.length, 4, 'the real Borrow log has four topics');
  });

  it('decodes a mainnet Supply log with a uint256 amount above the safe integer range', () => {
    const read = readPoolEvent(supplyLog());
    assert.equal(read.ok, true);
    if (!read.ok) return;
    assert.equal(read.event.kind, 'Supply');
    assert.equal(read.event.user, USER, 'the account is onBehalfOf from topic 2, never the zero referral topic');
    assert.notEqual(read.event.user, '0x0000000000000000000000000000000000000000');
  });

  it('reads the debt owner, never the caller, for Borrow and Supply', () => {
    const borrow = readPoolEvent(borrowLog());
    assert.equal(borrow.ok, true);
    if (borrow.ok) {
      assert.equal(borrow.event.kind, 'Borrow');
      assert.equal(borrow.event.user, USER, 'onBehalfOf is the debtor; user is the router');
    }
    const supply = readPoolEvent(supplyLog());
    assert.equal(supply.ok, true);
    if (supply.ok) assert.equal(supply.event.user, USER, 'onBehalfOf is the supplier of record');
  });

  it('reads the account from user for Repay, Withdraw and LiquidationCall', () => {
    const repay = readPoolEvent(repayLog());
    const withdraw = readPoolEvent(withdrawLog());
    const liquidation = readPoolEvent(liquidationLog());
    for (const read of [repay, withdraw, liquidation]) assert.equal(read.ok, true);
    if (repay.ok) assert.equal(repay.event.user, USER);
    if (withdraw.ok) assert.equal(withdraw.event.user, USER);
    if (liquidation.ok) {
      assert.equal(liquidation.event.user, USER);
      assert.equal(liquidation.event.block, 26_624_301);
    }
  });

  it('refuses a log it does not name, and never reads it as a liquidation', () => {
    const other = { ...borrowLog(), topics: [`0x${'11'.repeat(32)}` as Hex] };
    const read = readPoolEvent(other);
    assert.equal(read.ok, false);
    if (!read.ok) {
      assert.equal(read.code, 'not_a_pool_event');
      assert.match(read.detail, /is not one of Borrow, Repay, Withdraw, LiquidationCall, Supply/);
    }
  });

  it('refuses a truncated log with a named error instead of throwing', () => {
    const short = { ...withdrawLog(), data: '0x' as Hex };
    const read = readPoolEvent(short);
    assert.equal(read.ok, false);
    if (!read.ok) assert.equal(read.code, 'undecodable');
  });

  it('refuses a log with no block, so an event can never be placed at block 0', () => {
    const read = readPoolEvent({ ...withdrawLog(), blockNumber: null });
    assert.equal(read.ok, false);
    if (!read.ok) assert.match(read.detail, /no block number/);
  });
});

describe('a silent socket is not a quiet market', () => {
  it('is not blind while the lane never claimed to be live', () => {
    assert.equal(pushBlindness({ state: 'off', lastFrameAgeMs: null }), undefined);
    assert.equal(pushBlindness({ state: 'degraded', lastFrameAgeMs: 100 }), undefined);
  });

  it('is blind once a live lane stops framing past the limit', () => {
    const reason = pushBlindness({ state: 'blind', lastFrameAgeMs: PUSH_SILENCE_MS + 1 });
    assert.ok(reason !== undefined);
    assert.match(reason, /past the 45000 ms limit/);
    assert.ok(pushBlindness({ state: 'live', lastFrameAgeMs: 200 }) === undefined);
    assert.ok(pushBlindness({ state: 'live', lastFrameAgeMs: PUSH_SILENCE_MS + 1 }) !== undefined);
  });

  it('turns a blind pass into FAILED, and never into "nothing to take"', () => {
    const blind = watchStatus({ blind: 'the push lane is dead', checked: 0, liquidatable: 0 });
    assert.equal(blind.status, 'FAILED');
    assert.match(blind.line, /watch BLIND/);
    assert.match(blind.line, /is not evidence/);
    const seen = watchStatus({ blind: undefined, checked: 12, liquidatable: 0 });
    assert.equal(seen.status, 'ok');
    assert.match(seen.line, /watch ok: 12 account\(s\) read, 0 liquidatable/);
  });
});

describe('the socket: one connection, fanned out', () => {
  it('subscribes to heads, the oracle and the pool in one topic-filtered log subscription', () => {
    const sent: string[] = [];
    const runner = runnerWith({ timers: manualTimers().timers, sent });
    runner.start();
    (sockets.at(-1) as FakeSocket).open();
    const requests = sent.map((line) => JSON.parse(line) as { id: number; method: string; params: unknown[] });
    assert.equal(requests.length, 3, 'one socket, three subscriptions');
    assert.equal(requests.filter((request) => request.method === 'eth_subscribe').length, 3);
    const logs = requests.filter((request) => request.method === 'eth_subscribe' && (request.params as unknown[])[0] === 'logs');
    assert.equal(logs.length, 2, 'one log subscription for the oracle, one for the pool');
    const filters = logs.map((request) => (request.params as unknown[])[1] as { address: string; topics?: string[][] });
    const filter = filters.find((entry) => entry.address.toLowerCase() === POOL.toLowerCase());
    assert.ok(filter !== undefined, 'the pool subscription exists');
    const topics = filter.topics ?? [];
    assert.equal(topics.length, 1, 'one topic list, one subscription');
    assert.deepEqual(
      (topics[0] ?? []).map((topic: string) => topic.toLowerCase()),
      poolEventTopics().map((topic) => topic.toLowerCase()),
      'all five events ride one filter',
    );
    runner.stop();
  });

  it('hands a Borrow to the pool-event handler and writes no missed-opportunity line', async () => {
    const seen: PoolEvent[] = [];
    const missed: string[] = [];
    const runner = runnerWith({
      timers: manualTimers().timers,
      sent: [],
      onPoolEvent: (event) => seen.push(event),
      writeMissed: (line) => missed.push(line),
    });
    runner.start();
    const socket = sockets.at(-1) as FakeSocket;
    socket.open();
    socket.message(frame(borrowLog()));
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(seen.length, 1);
    assert.equal(seen[0]?.kind, 'Borrow');
    assert.equal(seen[0]?.user, USER);
    assert.equal(missed.length, 0, 'a borrow is not a lost liquidation');
    assert.equal(runner.rivalTakes.length, 0, 'a borrow is never decoded as a rival take');
    runner.stop();
  });

  it('still reads a LiquidationCall as a rival take', async () => {
    const seen: string[] = [];
    const missed: string[] = [];
    const runner = runnerWith({
      timers: manualTimers().timers,
      sent: [],
      onPoolEvent: (event) => seen.push(event.kind),
      writeMissed: (line) => missed.push(line),
    });
    runner.start();
    (sockets.at(-1) as FakeSocket).open();
    (sockets.at(-1) as FakeSocket).message(frame(liquidationLog()));
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(runner.rivalTakes.length, 1);
    assert.equal(seen.length, 0, 'a liquidation is the rival path, not the pool-event path');
    assert.equal(missed.length, 1);
    runner.stop();
  });

  it('names an unknown pool log once instead of throwing inside a void-ed promise', async () => {
    const lines: string[] = [];
    const runner = runnerWith({ timers: manualTimers().timers, sent: [], log: (line) => lines.push(line) });
    runner.start();
    const socket = sockets.at(-1) as FakeSocket;
    socket.open();
    socket.message(
      frame({
        address: POOL,
        topics: [`0x${'11'.repeat(32)}`],
        data: '0x',
        transactionHash: TX,
        blockNumber: '0x10',
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.ok(lines.some((line) => line.includes('pool log refused (not_a_pool_event: ')), lines.join('\n'));
    runner.stop();
  });
});

describe('the backpressure and the heartbeat', () => {
  it('never sends on a CONNECTING socket and a send-before-open error cannot escape', () => {
    const fake = manualTimers();
    const sent: string[] = [];
    const runner = runnerWith({ timers: fake.timers, sent });
    runner.start();
    const socket = sockets.at(-1) as FakeSocket;
    socket.isOpen = () => false;
    socket.send = () => {
      throw new Error('Sent before connected.');
    };
    assert.doesNotThrow(() => fake.fire(), 'the heartbeat tick must not throw while CONNECTING');
    assert.deepEqual(sent, []);
    assert.equal(runner.health().reconnects, 0, 'a skipped send is not a socket failure');
    runner.stop();
  });

  it('coalesces heads that arrive mid-read into the newest one', async () => {
    const fake = manualTimers();
    let release: (() => void) | undefined;
    let calls = 0;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const runner = runnerWith({
      timers: fake.timers,
      sent: [],
      users: () => [USER],
      call: async () => {
        calls += 1;
        await gate;
        return multicallAnswer([9n * 10n ** 17n]);
      },
    });
    runner.start();
    const socket = sockets.at(-1) as FakeSocket;
    socket.open();
    socket.message(frame({ number: '0x10' }));
    socket.message(frame({ number: '0x11' }));
    socket.message(frame({ number: '0x12' }));
    assert.equal(calls, 1, 'one read in flight, never three');
    assert.equal(runner.health().coalesced, 2);
    release?.();
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(calls, 2, 'the newest head is read once the first read finishes');
    assert.equal(runner.head, 0x12);
    runner.stop();
  });

  it('reports live only after a frame, and blind when the frames stop', () => {
    const fake = manualTimers();
    const loud: string[] = [];
    const runner = runnerWith({ timers: fake.timers, sent: [], loud: (line) => loud.push(line) });
    runner.start();
    const socket = sockets.at(-1) as FakeSocket;
    socket.open();
    assert.equal(runner.health().state, 'degraded', 'connected is not live: no frame yet');
    fake.advance(50);
    socket.message(frame({ number: '0x10' }));
    assert.equal(runner.health().state, 'live');
    assert.equal(runner.head, 0x10);

    fake.advance(60_000);
    fake.fire();
    const health = runner.health();
    assert.equal(health.state, 'blind');
    assert.ok(health.reconnects >= 1, 'a silent socket is closed and replaced');
    assert.ok(
      loud.some((line) => line.includes('push BLIND') && line.includes('not "no opportunities"')),
      loud.join('\n'),
    );
    runner.stop();
  });

  it('a dropped socket falls back to the HTTP timer lane and reconnects', () => {
    const fake = manualTimers();
    const sent: string[] = [];
    const lines: string[] = [];
    const runner = runnerWith({
      timers: fake.timers,
      sent,
      log: (line) => lines.push(line),
      heartbeatMs: 0,
    });
    runner.start();
    const first = sockets.at(-1) as FakeSocket;
    first.open();
    fake.advance(50);
    first.message(frame({ number: '0x10' }));
    assert.equal(runner.health().state, 'live');

    const socketsBefore = sockets.length;
    first.closeEvent();
    const dropped = runner.health();
    assert.notEqual(dropped.state, 'live', 'a drop must hand the watch back to the HTTP timer lane');
    assert.equal(dropped.connected, false, 'no socket is reported as connected after a drop');
    assert.equal(dropped.reconnects, 1, 'the drop is counted');
    assert.match(lines.join('\n'), /reconnecting with backoff/);
    assert.equal(fake.pending(), 1, 'a reconnect is waiting');

    const reconnect = fake.fire();
    assert.equal(reconnect.ms, 1_000, 'the first reconnect waits the 1 s backoff');
    assert.equal(sockets.length, socketsBefore + 1, 'a new socket is opened after the wait');
    const second = sockets.at(-1) as FakeSocket;
    second.open();
    assert.equal(
      sent.filter((line) => (JSON.parse(line) as { method?: string }).method === 'eth_subscribe').length,
      6,
      'the reconnected socket subscribes again',
    );
    fake.advance(50);
    second.message(frame({ number: '0x11' }));
    assert.equal(runner.health().state, 'live', 'a frame on the new socket makes the lane live again');
    assert.equal(runner.head, 0x11);
    runner.stop();

    const source = readFileSync('src/keeper.ts', 'utf8');
    assert.match(
      source,
      /const floorMs = pushLive\(\) \? Math\.max\(PUSH_FLOOR_MS, cfg\.pollMs\) : 0;/,
      'a lane that is not live returns the pass to the HTTP timer floor',
    );
    assert.match(
      source,
      /else if \(startedAt - lastPricePoll >= cfg\.oraclePaceMs\)/,
      'the HTTP price poll runs when the lane is not live',
    );
    assert.match(
      source,
      /const budget = floorMs === 0 \? cfg\.pollMs : floorMs;/,
      'a lane that is not live waits the configured HTTP poll interval',
    );
  });

  it('counts a heartbeat answer as a frame, so a quiet chain is not blind', () => {
    const fake = manualTimers();
    const runner = runnerWith({ timers: fake.timers, sent: [] });
    runner.start();
    const socket = sockets.at(-1) as FakeSocket;
    socket.open();
    fake.advance(20_000);
    fake.fire();
    socket.message(JSON.stringify({ jsonrpc: '2.0', id: 4, result: '0x10' }));
    assert.equal(runner.health().state, 'live');
    fake.advance(20_000);
    fake.fire();
    assert.equal(runner.health().state, 'live', 'an answer inside the window keeps the lane live');
    runner.stop();
  });
});

describe('the keeper cannot read a blind watch as a calm one', () => {
  it('gates its timers on the push lane and logs BLIND before any quiet line', () => {
    const source = readFileSync('src/keeper.ts', 'utf8');
    assert.match(source, /opts\.push\?\.blind/, 'the loop asks the lane whether it can see');
    assert.match(source, /watchStatus\(\{ blind, checked: hot\.size/, 'a blind pass is built by watchStatus');
    assert.match(source, /event: 'blind'/, 'a blind watch is recorded in the audit chain');
    assert.match(source, /PUSH_FLOOR_MS/, 'a live lane still leaves a floor under the watch');
    assert.match(source, /pushLive\(\) \? opts\.push\?\.head/, 'the price read follows the pushed head');
    const guard = source.indexOf('const blind = opts.push?.blind?.()');
    const zeroLine = source.indexOf("log.debug('pass served by the push lane')");
    assert.ok(guard > 0 && zeroLine > guard, 'the blind guard comes before the early exit');
  });

  it('the keeper never sends from the push lane: the report path holds no signer', () => {
    for (const file of ['src/webhook.ts', 'src/push-lane.ts']) {
      const source = readFileSync(file, 'utf8');
      for (const forbidden of [
        'privateKeyToAccount',
        'signTransaction',
        'sendRawTransaction',
        'writeContract',
        'sendTransaction',
        'walletClient',
        'createWalletClient',
      ]) {
        assert.ok(!source.includes(forbidden), `${file} must not contain ${forbidden}`);
      }
    }
    // The one place the words may appear is a refusal list: a key in an event is
    // rejected, never used.
    const webhook = readFileSync('src/webhook.ts', 'utf8');
    assert.match(webhook, /'privatekey',/);
    assert.match(webhook, /ACTION_FIELDS/);
  });
});
