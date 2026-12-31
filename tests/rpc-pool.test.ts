// PURPOSE: Test file that checks rpc pool.test for aave-keeper-base.
/**
 * The pool's four laws, proven without a network.
 *
 * 1. A batch is never produced: every request is one JSON object.
 * 2. The host order is fixed, and a keyed `BASE_RPC_URL` goes first.
 * 3. A paid-only method skips a host that cannot serve it, and does not fail.
 * 4. The host that answered is recorded, and no error carries the URL or a key.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  RpcPool,
  RpcPoolError,
  RpcRevertError,
  carriesKey,
  hostOrder,
  type PoolFetch,
} from '../src/rpc-pool.js';

const DRPC = 'base.drpc.org';
const PUBNODE = 'base-rpc.publicnode.com';
const KEYED = 'https://base-mainnet.g.alchemy.com/v2/abcdefghijklmnop';

interface Captured {
  url: string;
  body: string;
  json: unknown;
}

function recorder(
  respond: (url: string, method: string) => { status: number; body: string } = () => ({
    status: 200,
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, result: '0x1' }),
  }),
): { fetchImpl: PoolFetch; calls: Captured[] } {
  const calls: Captured[] = [];
  const fetchImpl: PoolFetch = async (url, init) => {
    const body = typeof init.body === 'string' ? init.body : '';
    const json: unknown = body === '' ? undefined : JSON.parse(body);
    calls.push({ url, body, json });
    const method = methodOf({ json });
    const reply = respond(url, method);
    return { status: reply.status, text: async () => reply.body };
  };
  return { fetchImpl, calls };
}

function methodOf(call: { json: unknown }): string {
  const value = call.json as { method?: unknown };
  return typeof value.method === 'string' ? value.method : '';
}

function hostOf(url: string): string {
  return new URL(url).host;
}

const ok = (result: unknown): { status: number; body: string } => ({
  status: 200,
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, result }),
});
const rpcError = (code: number, message: string): { status: number; body: string } => ({
  status: 200,
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code, message } }),
});

test('a batch is never produced: every request is one JSON object', async () => {
  const { fetchImpl, calls } = recorder();
  const pool = new RpcPool({ env: {}, fetchImpl });
  const answers = await pool.requestMany<string>([
    { method: 'eth_chainId', params: [] },
    { method: 'eth_blockNumber', params: [] },
    { method: 'eth_gasPrice', params: [] },
  ]);

  assert.equal(calls.length, 3, 'one request per call');
  for (const call of calls) {
    assert.equal(Array.isArray(call.json), false, 'a JSON array is a batch');
    assert.equal(typeof call.json, 'object');
    assert.equal(methodOf(call) in { eth_chainId: 1, eth_blockNumber: 1, eth_gasPrice: 1 }, true);
  }
  assert.deepEqual(
    answers.map((answer) => answer.value),
    ['0x1', '0x1', '0x1'],
  );
});

test('the default order is dRPC first with an unproven logs plan, publicnode second', () => {
  const order = hostOrder({});
  assert.deepEqual(
    order.map((host) => host.name),
    [DRPC, PUBNODE],
  );
  assert.equal(order[0]?.logs, 'unknown', 'dRPC is proven, never assumed');
  assert.equal(order[1]?.logs, 'yes');
});

test('a keyed BASE_RPC_URL goes first, and answers first', async () => {
  const { fetchImpl, calls } = recorder();
  const pool = new RpcPool({ env: { BASE_RPC_URL: KEYED }, fetchImpl });
  const answer = await pool.request<string>('eth_chainId', []);

  assert.equal(pool.hosts[0]?.name, hostOf(KEYED));
  assert.equal(answer.host, hostOf(KEYED));
  assert.equal(hostOf(calls[0]?.url ?? ''), hostOf(KEYED));
});

test('a keyless BASE_RPC_URL is used last, not instead of the defaults', () => {
  const order = hostOrder({ BASE_RPC_URL: 'https://example.org/rpc' });
  assert.deepEqual(
    order.map((host) => host.name),
    [DRPC, PUBNODE, 'example.org'],
  );
  assert.equal(carriesKey('https://lb.drpc.live/base'), false);
  assert.equal(carriesKey(KEYED), true);
});

test('a logs method refused by dRPC skips to the next host instead of failing', async () => {
  const { fetchImpl, calls } = recorder((url) =>
    hostOf(url) === DRPC ? rpcError(-32000, 'paid tier only') : ok('0x1'),
  );
  const pool = new RpcPool({ env: {}, fetchImpl });
  const answer = await pool.request<unknown>('eth_getLogs', [{ fromBlock: '0x1' }]);

  assert.equal(answer.value, '0x1');
  assert.equal(answer.host, PUBNODE);
  assert.equal(calls.filter((call) => hostOf(call.url) === DRPC).length, 1, 'one probe, not a loop');
  assert.equal(pool.events[0]?.kind, 'logs-refused');
});

test('a debug method refused by dRPC also skips to the next host', async () => {
  const { fetchImpl, calls } = recorder((url) =>
    hostOf(url) === DRPC ? rpcError(-32601, 'method not supported') : ok('0x1'),
  );
  const pool = new RpcPool({ env: {}, fetchImpl });
  const answer = await pool.request('debug_traceCall', [{}]);

  assert.equal(answer.host, PUBNODE);
  assert.equal(calls.length, 2);
});

test('a transport failure falls back to the next host and records it', async () => {
  const { fetchImpl, calls } = recorder((url) => {
    if (hostOf(url) === DRPC) throw new Error('connect ECONNREFUSED');
    return ok('0x2105');
  });
  const pool = new RpcPool({ env: {}, fetchImpl });
  const answer = await pool.request<string>('eth_chainId', []);

  assert.equal(answer.value, '0x2105');
  assert.equal(answer.host, PUBNODE);
  assert.equal(pool.lastHost, PUBNODE);
  assert.equal(calls.length, 2);
});

test('an unsupported method retries the next host', async () => {
  const { fetchImpl } = recorder((url) =>
    hostOf(url) === DRPC ? rpcError(-32601, 'method not found') : ok('0x1'),
  );
  const pool = new RpcPool({ env: {}, fetchImpl });
  const answer = await pool.request<string>('eth_getCode', ['0x0']);

  assert.equal(answer.host, PUBNODE);
});

test('a revert is an answer, not a host failure: it is never retried', async () => {
  const { fetchImpl, calls } = recorder(() => rpcError(3, 'execution reverted: ERC20: nope'));
  const pool = new RpcPool({ env: {}, fetchImpl });

  await assert.rejects(() => pool.request('eth_call', [{}]), RpcRevertError);
  assert.equal(calls.length, 1, 'publicnode must not be asked to re-run a revert');
  assert.equal(pool.lastHost, DRPC);
});

test('the answered hosts are recorded in order and stay host-only', async () => {
  const { fetchImpl } = recorder((url, method) =>
    method === 'eth_getLogs' && hostOf(url) === DRPC ? rpcError(-32000, 'paid tier only') : ok('0x1'),
  );
  const pool = new RpcPool({ env: {}, fetchImpl });

  await pool.request('eth_chainId', []);
  await pool.request('eth_getLogs', [{ fromBlock: '0x1' }]);
  assert.deepEqual(pool.answeredHosts, [DRPC, PUBNODE]);
  assert.equal(pool.lastHost, PUBNODE);
});

test('a keyed dRPC host proves its plan: a logs answer marks it yes and it is used again', async () => {
  const keyed = 'https://base.drpc.org/v2/abcdefghijklmnop';
  const { fetchImpl, calls } = recorder(() => ok('0x1'));
  const pool = new RpcPool({ env: { BASE_RPC_URL: keyed }, fetchImpl });

  assert.equal(pool.hosts[0]?.logs, 'unknown');
  const first = await pool.request('eth_getLogs', [{ fromBlock: '0x1' }]);
  assert.equal(first.host, DRPC);
  assert.equal(pool.hosts[0]?.logs, 'yes');
  assert.deepEqual(
    pool.events.map((event) => event.kind),
    ['logs-allowed'],
  );

  await pool.request('eth_getLogs', [{ fromBlock: '0x2' }]);
  assert.equal(calls.filter((call) => hostOf(call.url) === DRPC).length, 2);
  assert.equal(calls.filter((call) => hostOf(call.url) === PUBNODE).length, 0, 'a proven yes keeps the paid host');
});

test('a tier refusal marks the host no, falls back, and records what it said', async () => {
  const keyed = 'https://base.drpc.org/v2/abcdefghijklmnop';
  const said = 'This method is not available on the free plan';
  const { fetchImpl, calls } = recorder((url) =>
    hostOf(url) === DRPC ? rpcError(-32000, said) : ok('0x1'),
  );
  const pool = new RpcPool({ env: { BASE_RPC_URL: keyed }, fetchImpl });

  const first = await pool.request('eth_getLogs', [{ fromBlock: '0x1' }]);
  assert.equal(first.host, PUBNODE);
  assert.equal(pool.hosts[0]?.logs, 'no');
  assert.equal(pool.events.length, 1);
  assert.equal(pool.events[0]?.kind, 'logs-refused');
  assert.equal(pool.events[0]?.host, DRPC);
  assert.match(pool.events[0]?.message ?? '', /free plan/);

  await pool.request('eth_getLogs', [{ fromBlock: '0x2' }]);
  assert.equal(
    calls.filter((call) => hostOf(call.url) === DRPC).length,
    1,
    'a proven no is not tried again in the same run',
  );
});

test('a tier refusal that arrives as an HTTP body is read and recorded', async () => {
  const keyed = 'https://base.drpc.org/v2/abcdefghijklmnop';
  const { fetchImpl } = recorder((url) =>
    hostOf(url) === DRPC
      ? { status: 403, body: 'Upgrade your plan: eth_getLogs is a paid method' }
      : ok('0x1'),
  );
  const pool = new RpcPool({ env: { BASE_RPC_URL: keyed }, fetchImpl });

  const answer = await pool.request('eth_getLogs', [{ fromBlock: '0x1' }]);
  assert.equal(answer.host, PUBNODE);
  assert.equal(pool.events[0]?.kind, 'logs-refused');
  assert.match(pool.events[0]?.message ?? '', /Upgrade your plan/);
});

test('an explicit URL list is the whole order, with no Base default added', async () => {
  const mainnet = ['https://eth.drpc.org', 'https://rpc.flashbots.net', 'https://ethereum-rpc.publicnode.com'];
  const { fetchImpl } = recorder();
  const pool = new RpcPool({
    env: { BASE_RPC_URL: KEYED },
    urls: mainnet,
    fetchImpl,
    first: 'rpc.flashbots.net',
  });
  assert.deepEqual(
    pool.hosts.map((host) => host.name),
    ['rpc.flashbots.net', 'eth.drpc.org', 'ethereum-rpc.publicnode.com'],
    'the preference moves first and no Base host is mixed in',
  );
  const answer = await pool.request<string>('eth_blockNumber', []);
  assert.equal(answer.host, 'rpc.flashbots.net');
});

test('a first-host preference moves one host to the front, and invents nothing', async () => {
  const { fetchImpl } = recorder();
  const chosen = new RpcPool({ env: {}, fetchImpl, first: PUBNODE });
  assert.equal(chosen.hosts[0]?.name, PUBNODE, 'self-repair’s choice is tried first');
  assert.equal(chosen.hosts.length, hostOrder({}).length, 'no host is added or dropped');

  const invented = new RpcPool({ env: {}, fetchImpl, first: 'nowhere.example' });
  assert.equal(invented.hosts[0]?.name, DRPC, 'an unknown host leaves the fixed order alone');
});

test('the URL and its key never reach an error', async () => {
  const { fetchImpl } = recorder(() => {
    throw new Error('connect ECONNREFUSED');
  });
  const pool = new RpcPool({ env: { BASE_RPC_URL: KEYED }, fetchImpl });

  await assert.rejects(
    () => pool.request('eth_chainId', []),
    (error: unknown) => {
      assert.ok(error instanceof RpcPoolError);
      assert.match(error.message, /base-mainnet\.g\.alchemy\.com/);
      assert.equal(error.message.includes('abcdefghijklmnop'), false, 'the key must not be printed');
      assert.equal(error.message.includes('https://'), false, 'the URL must not be printed');
      return true;
    },
  );
});
