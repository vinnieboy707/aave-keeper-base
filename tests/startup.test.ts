// PURPOSE: Test file that checks startup.test for aave-keeper-base.
/**
 * The two things that stopped a chain-1 start on the phone: a socket that opened
 * and closed every second, and a Base-sized Borrow-log window on mainnet.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { Address, Hex } from 'viem';
import { TriggerRunner, type TriggerSocket } from '../src/triggers.js';
import { defaultScanBlocks } from '../src/config.js';

const POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2' as Address;
const ORACLE = '0x54586bE62E3c3580375aE3723C145253060Ca0C2' as Address;

/** A socket that the test opens and closes by hand. */
function flappingSocket(onOpen: () => void): TriggerSocket & { open(): void; closeEvent(): void } {
  let close: () => void = () => undefined;
  const socket: TriggerSocket & { open(): void; closeEvent(): void } = {
    onOpen: (handler: () => void) => {
      onOpen = handler;
    },
    onMessage: (_handler: (data: string) => void) => undefined,
    onClose: (handler: () => void) => {
      close = handler;
    },
    onError: (_handler: (message: string) => void) => undefined,
    close: () => undefined,
    send: (_data: string) => undefined,
    open: () => onOpen(),
    closeEvent: () => close(),
  };
  return socket;
}

describe('a socket that keeps dropping backs off', () => {
  it('grows the delay 1 s, 2 s, 4 s instead of restarting at 1 s on every open', async () => {
    const delays: number[] = [];
    const sockets: (TriggerSocket & { open(): void; closeEvent(): void })[] = [];
    let handle = 0;
    let now = Date.now();
    const runner = new TriggerRunner({
      url: 'wss://example.invalid',
      connect: () => {
        const socket = flappingSocket(() => undefined);
        sockets.push(socket);
        return socket;
      },
      pool: POOL,
      oracle: ORACLE,
      flags: { socket: true, multicall: true, oracle: true, rival: true },
      users: () => [],
      accountDataAbi: [] as never,
      call: async () => '0x' as Hex,
      gasPriceOf: async () => null,
      writeMissed: () => undefined,
      log: () => undefined,
      // This clock fires every timer at once and advances by its wait, so the
      // host cooldown expires as it does in real time. The heartbeat is off here:
      // the subject is the reconnect wait, which is asserted below.
      heartbeatMs: 0,
      timers: {
        now: () => now,
        clearTimeout: () => undefined,
        // Fire the reconnect at once and move the clock by its delay so the
        // host-pool cooldown ends as it would in real time.
        setTimeout: (handler: () => void, ms: number) => {
          delays.push(ms);
          now += ms;
          handle += 1;
          queueMicrotask(handler);
          return handle;
        },
      },
    });
    runner.start();
    for (let cycle = 0; cycle < 3; cycle += 1) {
      const socket = sockets.at(-1);
      assert.ok(socket !== undefined, 'a socket was opened');
      socket.open();
      socket.closeEvent();
      await new Promise((resolve) => setImmediate(resolve));
    }
    runner.stop();
    assert.deepEqual(delays.slice(0, 3), [1_000, 2_000, 4_000], 'the delay grows while the socket keeps dropping');
  });
});

describe('the Borrow-log window follows the chain', () => {
  it('scans 5,000 blocks on chain 1 and a Base day on 8453', () => {
    assert.equal(defaultScanBlocks(1), 5_000);
    assert.equal(defaultScanBlocks(8453), 432_000);
  });
});

describe('the documented entry point exists', () => {
  it('has a keeper script, so the phone command runs what the docs say', () => {
    const scripts = JSON.parse(readFileSync('package.json', 'utf8')).scripts as Record<string, string>;
    assert.equal(scripts.keeper, 'tsx src/index.ts');
    assert.equal(scripts.once, 'tsx src/index.ts --once');
    assert.match(readFileSync('docs/BUNDLE-SEND.md', 'utf8'), /npm run keeper/);
  });
});
