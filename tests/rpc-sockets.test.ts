/**
 * A stopped keeper must end its process and release its lock.
 *
 * The failure this covers: viem's webSocket transport keeps an open socket and a
 * ref'd 30 s keep-alive interval. On SIGTERM the keeper logged `keeper stopped`
 * and stayed alive holding `state/keeper.lock`, so the next start was refused
 * with `another keeper (pid …) holds state/keeper.lock` — the crash seen on the
 * phone. `closeRpcSockets` closes the cached socket on the clean stop path.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { closeRpcSockets, prewarmRpcSocket } from '../src/chain.js';

describe('the keeper closes its WebSocket RPC socket on stop', () => {
  it('closes every cached socket for the configured URL and leaves the others', () => {
    let closedOne = 0;
    let closedOther = 0;
    const wsUrl = 'wss://rpc.example.test';
    const cache = new Map([
      ['one', { url: wsUrl, close: () => { closedOne += 1; } }],
      ['two', { url: 'wss://other.example.test', close: () => { closedOther += 1; } }],
      ['three', { url: wsUrl, close: () => { closedOne += 1; } }],
    ]);

    assert.equal(closeRpcSockets(wsUrl, cache), 2);
    assert.equal(closedOne, 2, 'both clients cached for the configured URL are closed');
    assert.equal(closedOther, 0, 'a socket for another URL is not touched');
  });

  it('does nothing when no WebSocket URL is configured', () => {
    let closed = 0;
    const cache = new Map([
      ['one', { url: 'wss://rpc.example.test', close: () => { closed += 1; } }],
    ]);

    assert.equal(closeRpcSockets(undefined, cache), 0);
    assert.equal(closed, 0, 'an HTTP-only keeper has no WebSocket client to close');
  });

  it('the keeper calls it on the clean stop path after the loop returns', () => {
    const source = readFileSync('src/index.ts', 'utf8');
    assert.match(source, /closeRpcSockets\(cfg\.wsRpcUrl\)/, 'index.ts closes the cached socket');
    assert.ok(
      source.indexOf('closeRpcSockets(cfg.wsRpcUrl)') > source.indexOf('await runKeeper('),
      'the close runs after runKeeper returns, so --once and SIGTERM both reach it',
    );
  });
});

describe('the startup WebSocket race cannot halt the keeper', () => {
  it('waits for the socket to open before the first read and falls back on timeout', async () => {
    assert.deepEqual(await prewarmRpcSocket('wss://rpc.example.test', { open: async () => true }), { ready: true });
    const refused = await prewarmRpcSocket('wss://rpc.example.test', {
      open: async () => {
        throw new Error('connect ECONNREFUSED');
      },
    });
    assert.equal(refused.ready, false);
    assert.match(refused.error ?? '', /ECONNREFUSED/);
    const slow = await prewarmRpcSocket('wss://rpc.example.test', {
      timeoutMs: 10,
      open: () => new Promise(() => {}),
    });
    assert.equal(slow.ready, false);
    assert.match(slow.error ?? '', /did not open within 10 ms/);
    assert.equal((await prewarmRpcSocket(undefined)).ready, false, 'no WS URL is not fatal');
  });

  it('index waits for the socket before getChainId and the transport falls back to HTTP', () => {
    const index = readFileSync('src/index.ts', 'utf8');
    assert.match(index, /await prewarmRpcSocket\(cfg\.wsRpcUrl\)/);
    assert.ok(
      index.indexOf('await prewarmRpcSocket(cfg.wsRpcUrl)') < index.indexOf('await client.getChainId()'),
      'the socket wait must run before the first RPC read',
    );
    const chain = readFileSync('src/chain.ts', 'utf8');
    assert.match(chain, /guardedWebSocket\(cfg\.wsRpcUrl\)/, 'the websocket transport is guarded');
    assert.match(chain, /socketSendBeforeOpen\(err\)/, 'send-before-open becomes an HTTP fallback error');
    assert.ok(
      chain.indexOf('guardedWebSocket(cfg.wsRpcUrl)') < chain.indexOf('...endpoints'),
      'HTTP endpoints stay behind the websocket in speed order',
    );
  });
});
