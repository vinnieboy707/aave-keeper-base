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
import { closeRpcSockets, createClient, prewarmRpcSocket } from '../src/chain.js';
import { loadConfig } from '../src/config.js';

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

describe('an HTTP RPC host failure switches to the next host in speed order', () => {
  it('retries the read on the next configured host when the first host fails', async () => {
    const first = 'https://first.example.test';
    const second = 'https://second.example.test';
    const cfg = { ...loadConfig(), rpcUrls: [first, second], wsRpcUrl: undefined };
    const requestHosts: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requestHosts.push(new URL(url).host);
      if (url.startsWith(first)) throw new Error('connect ECONNREFUSED');
      if (!url.startsWith(second)) throw new Error(`unexpected host ${new URL(url).host}`);
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: '0x2105' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof globalThis.fetch;
    try {
      const client = createClient(cfg);
      const chainId = await client.getChainId();
      assert.equal(chainId, 8453, 'the read must succeed on the next host');
      const firstIndex = requestHosts.indexOf('first.example.test');
      const secondIndex = requestHosts.indexOf('second.example.test');
      assert.equal(firstIndex, 0, 'the fastest host is tried first');
      assert.ok(secondIndex > firstIndex, 'a failed host must switch to the next host in speed order and retry there');
      assert.equal(
        requestHosts.slice(secondIndex).every((host) => host === 'second.example.test'),
        true,
        'the retry uses the next host, not an earlier one',
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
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
