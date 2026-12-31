// PURPOSE: 01 auth and mcp.test module or file in aave-keeper-base.
import assert from 'node:assert/strict';
import test from 'node:test';
import { authorize, constantTimeEqual } from '../src/auth.js';
import worker, { handleBrainRequest } from '../src/worker.js';
import type { Env } from '../src/types.js';
import { MemoryStorage, fakeFetch } from './helpers.js';

test('missing BRAIN_TOKEN secret is a loud 503 refusal', () => {
  const r = authorize(new Request('https://x/mcp', { method: 'POST', headers: { Authorization: 'Bearer anything' } }), undefined);
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.status, 503);
    assert.equal(r.code, 'BRAIN_TOKEN_MISSING');
    assert.match(r.body, /REFUSED: BRAIN_TOKEN is not configured/);
  }
});

test('missing bearer header is a loud 401 refusal', () => {
  const r = authorize(new Request('https://x/mcp', { method: 'POST' }), 'secret-token');
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.status, 401);
    assert.equal(r.code, 'AUTH_REQUIRED');
    assert.match(r.body, /REFUSED/);
  }
});

test('wrong bearer token is a loud 401 refusal', () => {
  const r = authorize(new Request('https://x/mcp', { method: 'POST', headers: { Authorization: 'Bearer wrong-token' } }), 'secret-token');
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.status, 401);
    assert.equal(r.code, 'AUTH_INVALID');
  }
});

test('correct bearer token is accepted; constant-time compare is exact', () => {
  const r = authorize(new Request('https://x/mcp', { method: 'POST', headers: { Authorization: 'Bearer secret-token' } }), 'secret-token');
  assert.equal(r.ok, true);
  assert.equal(constantTimeEqual('abc', 'abc'), true);
  assert.equal(constantTimeEqual('abc', 'abd'), false);
  assert.equal(constantTimeEqual('abc', 'abcd'), false);
});

test('/mcp refuses before auth check is passed, and accepts initialize + tools/list', async () => {
  const storage = new MemoryStorage();
  const env = { BRAIN_TOKEN: 'secret-token' };
  const denied = await handleBrainRequest(new Request('https://brain/mcp', { method: 'POST', body: '{}' }), storage, env);
  assert.equal(denied.status, 401);
  assert.match(await denied.text(), /REFUSED/);

  const init = await handleBrainRequest(
    new Request('https://brain/mcp', {
      method: 'POST',
      headers: { Authorization: 'Bearer secret-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }),
    }),
    storage,
    env,
  );
  assert.equal(init.status, 200);
  const initJson = (await init.json()) as { result: { serverInfo: { name: string }; capabilities: { tools: unknown } } };
  assert.equal(initJson.result.serverInfo.name, 'honeycomb-cloud-brain');
  assert.ok(initJson.result.capabilities.tools);

  const list = await handleBrainRequest(
    new Request('https://brain/mcp', {
      method: 'POST',
      headers: { Authorization: 'Bearer secret-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    }),
    storage,
    env,
  );
  const listJson = (await list.json()) as { result: { tools: Array<{ name: string }> } };
  const names = listJson.result.tools.map((t) => t.name);
  for (const required of ['brain_status', 'read_repo_file', 'read_money_status', 'draft_patch', 'self_heal', 'foresight_tick', 'remember', 'send_alert']) {
    assert.ok(names.includes(required), `tool ${required} missing`);
  }
});

test('GET /mcp is refused loudly (405); unknown RPC method is refused loudly', async () => {
  const storage = new MemoryStorage();
  const env = { BRAIN_TOKEN: 'secret-token' };
  const get = await handleBrainRequest(new Request('https://brain/mcp', { method: 'GET', headers: { Authorization: 'Bearer secret-token' } }), storage, env);
  assert.equal(get.status, 405);
  assert.match(await get.text(), /REFUSED/);

  const unknown = await handleBrainRequest(
    new Request('https://brain/mcp', {
      method: 'POST',
      headers: { Authorization: 'Bearer secret-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'does/not/exist' }),
    }),
    storage,
    env,
  );
  const body = (await unknown.json()) as { error: { code: number; message: string } };
  assert.equal(body.error.code, -32601);
  assert.match(body.error.message, /REFUSED/);
});

test('tools/call brain_status returns JSON with source and readAt', async () => {
  const storage = new MemoryStorage();
  const env = { BRAIN_TOKEN: 'secret-token' };
  const { fetchImpl } = fakeFetch(() => {
    throw new Error('no network expected');
  });
  const res = await handleBrainRequest(
    new Request('https://brain/mcp', {
      method: 'POST',
      headers: { Authorization: 'Bearer secret-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'brain_status', arguments: {} } }),
    }),
    storage,
    env,
    fetchImpl,
    () => new Date('2026-12-19T00:00:00.000Z'),
  );
  const body = (await res.json()) as { result: { structuredContent: Record<string, unknown>; content: Array<{ text: string }> } };
  assert.equal(body.result.structuredContent.source, 'none');
  assert.equal(body.result.structuredContent.readAt, '2026-12-19T00:00:00.000Z');
  assert.ok(body.result.content[0].text.includes('FAILED'), 'no watch read yet must show FAILED, not zero');
});

test('/cron is refused with 503 when BRAIN_TOKEN is missing, before any read or alert', async () => {
  const storage = new MemoryStorage();
  const { fetchImpl, calls } = fakeFetch(() => {
    throw new Error('no network expected');
  });
  const res = await handleBrainRequest(new Request('https://brain/_cron', { method: 'POST', headers: { Authorization: 'Bearer anything' } }), storage, {}, fetchImpl);
  assert.equal(res.status, 503);
  const body = (await res.json()) as { error: string; status: string; message: string };
  assert.equal(body.error, 'BRAIN_TOKEN_MISSING');
  assert.equal(body.status, 'REFUSED');
  assert.equal(calls.length, 0);
  assert.equal(storage.size(), 0);
});

test('/cron refuses a missing or wrong bearer token with 401 before any read or alert', async () => {
  const storage = new MemoryStorage();
  const env = { BRAIN_TOKEN: 'secret-token' };
  const { fetchImpl, calls } = fakeFetch(() => {
    throw new Error('no network expected');
  });
  const missing = await handleBrainRequest(new Request('https://brain/_cron', { method: 'POST' }), storage, env, fetchImpl);
  assert.equal(missing.status, 401);
  assert.equal(((await missing.json()) as { error: string }).error, 'AUTH_REQUIRED');

  const wrong = await handleBrainRequest(
    new Request('https://brain/_cron', { method: 'POST', headers: { Authorization: 'Bearer wrong-token' } }),
    storage,
    env,
    fetchImpl,
  );
  assert.equal(wrong.status, 401);
  assert.equal(((await wrong.json()) as { error: string }).error, 'AUTH_INVALID');
  assert.equal(calls.length, 0);
  assert.equal(storage.size(), 0);
});

test('/cron accepts the correct BRAIN_TOKEN and runs the tick', async () => {
  const storage = new MemoryStorage();
  const env = { BRAIN_TOKEN: 'secret-token' };
  const { fetchImpl, calls } = fakeFetch((call) => {
    if (call.url.startsWith('https://ntfy.sh/')) return new Response('ok', { status: 200 });
    throw new Error('no other network expected');
  });
  const res = await handleBrainRequest(
    new Request('https://brain/_cron', { method: 'POST', headers: { Authorization: 'Bearer secret-token' } }),
    storage,
    env,
    fetchImpl,
    () => new Date('2026-12-19T00:05:00.000Z'),
  );
  assert.equal(res.status, 200);
  const body = (await res.json()) as {
    ok: boolean;
    brainTick: { received: { ok: boolean; error: string; source: string } };
    heartbeat: { ok: boolean; code: string };
    failures: string[];
  };
  assert.equal(body.ok, false);
  assert.equal(body.brainTick.received.ok, false);
  assert.match(body.brainTick.received.error, /neither WATCH_ACCOUNTS nor WATCH_SOURCE_URL/);
  assert.equal(body.heartbeat.ok, false);
  assert.equal(body.heartbeat.code, 'KEEPER_KV_MISSING');
  assert.ok(body.failures.some((f) => f.includes('neither WATCH_ACCOUNTS nor WATCH_SOURCE_URL')));
  assert.ok(body.failures.some((f) => f.includes('KEEPER_KV binding is not configured')));
  assert.equal(calls.length, 2, 'tick ran the failed-watch alert and the failed-heartbeat alert');
  for (const call of calls) assert.match(call.url, /^https:\/\/ntfy\.sh\//);
});

test('scheduled cron sends BRAIN_TOKEN to internal /_cron and refuses loudly when the secret is missing', async () => {
  let seenUrl = '';
  let seenInit: RequestInit | undefined;
  const env: Env = {
    BRAIN_TOKEN: 'secret-token',
    BRAIN: {
      idFromName: () => 'brain-id',
      get: () => ({
        fetch: async (input, init) => {
          seenUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
          seenInit = init;
          return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        },
      }),
    },
  };
  await worker.scheduled({}, env);
  assert.equal(seenUrl, 'https://brain.internal/_cron');
  assert.equal(seenInit?.method, 'POST');
  const headers = (seenInit?.headers ?? {}) as Record<string, string>;
  assert.equal(headers.Authorization, 'Bearer secret-token');

  let calls = 0;
  const missing: Env = {
    BRAIN: {
      idFromName: () => 'brain-id',
      get: () => ({
        fetch: async () => {
          calls += 1;
          return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        },
      }),
    },
  };
  await assert.rejects(() => worker.scheduled({}, missing), /REFUSED: BRAIN_TOKEN is not configured/);
  assert.equal(calls, 0, 'no unauthenticated internal cron call is made');
});

test('status page shows queue, predictions, shadow profit, last fixes, rate-limit status', async () => {
  const storage = new MemoryStorage();
  const env = { BRAIN_TOKEN: 'secret-token' };
  const res = await handleBrainRequest(new Request('https://brain/status'), storage, env, fakeFetch(() => new Response('no')).fetchImpl);
  assert.equal(res.status, 200);
  const html = await res.text();
  for (const heading of ['Queue, intents, fees, council', 'Foresight predictions', 'Shadow profit', 'Missed profit ledger', 'Last fixes', 'Rate-limit / fallback']) {
    assert.ok(html.includes(heading), `status page missing ${heading}`);
  }
  assert.ok(html.includes('FAILED'), 'unread state must be shown as FAILED');

  const api = await handleBrainRequest(new Request('https://brain/api/status'), storage, env);
  assert.equal(api.status, 200);
  const json = (await api.json()) as Record<string, unknown>;
  assert.equal(json.source, 'none');

  const missing = await handleBrainRequest(new Request('https://brain/nope'), storage, env);
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /REFUSED/);
});
