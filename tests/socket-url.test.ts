// PURPOSE: Test file that checks socket url.test for aave-keeper-base.
/**
 * A websocket endpoint must be a websocket URL.
 *
 * The failure this covers: BASE_WS_RPC_URL was an https URL, so the runner opened
 * and closed a socket about once a second and logged nothing about the cause.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { Address, Hex } from 'viem';
import { TriggerRunner, socketUrlRefusal, type TriggerSocket } from '../src/triggers.js';

const POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2' as Address;
const ORACLE = '0x54586bE62E3c3580375aE3723C145253060Ca0C2' as Address;

describe('a websocket endpoint must use a websocket scheme', () => {
  it('accepts wss and ws, including upper case', () => {
    assert.equal(socketUrlRefusal('wss://ethereum-rpc.publicnode.com'), undefined);
    assert.equal(socketUrlRefusal('ws://127.0.0.1:8545'), undefined);
    assert.equal(socketUrlRefusal('WSS://example.invalid/ws'), undefined);
    assert.equal(socketUrlRefusal(undefined), undefined, 'no URL is a poller, not a refusal');
  });

  it('refuses https and http, and names the scheme and the fix', () => {
    for (const url of ['https://ethereum-rpc.publicnode.com', 'http://127.0.0.1:8545', 'HTTPS://example.invalid']) {
      const refusal = socketUrlRefusal(url) ?? '';
      assert.match(refusal, /is not a websocket scheme/);
      assert.match(refusal, /Use wss:\/\/ or ws:\/\//);
      assert.match(refusal, /poller keeps its own schedule/);
    }
  });

  it('refuses an empty URL and one with no scheme', () => {
    assert.match(socketUrlRefusal('   ') ?? '', /websocket URL is empty/);
    assert.match(socketUrlRefusal('ethereum-rpc.publicnode.com') ?? '', /no scheme is not a websocket scheme/);
  });
});

describe('the runner never opens a socket for an https URL', () => {
  it('logs the refusal and contacts nothing', () => {
    let connects = 0;
    const lines: string[] = [];
    const runner = new TriggerRunner({
      url: 'https://ethereum-rpc.publicnode.com',
      connect: (): TriggerSocket => {
        connects += 1;
        throw new Error('a socket was built for an https URL');
      },
      pool: POOL,
      oracle: ORACLE,
      flags: { socket: true, multicall: true, oracle: true, rival: true },
      users: () => [],
      accountDataAbi: [] as never,
      call: async () => '0x' as Hex,
      gasPriceOf: async () => null,
      writeMissed: () => undefined,
      log: (line) => lines.push(line),
    });
    runner.start();
    runner.stop();
    assert.equal(connects, 0, 'no socket was built');
    assert.equal(runner.running, false, 'the socket trigger is off; the poller carries the keeper');
    assert.ok(
      lines.some((line) => line.includes('is not a websocket scheme')),
      'the refusal is logged with its cause',
    );
  });

  it('is how the keeper builds its socket', () => {
    const source = readFileSync('src/triggers.ts', 'utf8');
    assert.match(source, /socketUrlRefusal\(this\.options\.url\)/);
  });
});
