// PURPOSE: 05 memory.test module or file in aave-keeper-base.
import assert from 'node:assert/strict';
import test from 'node:test';
import { assertWritableTable, BrainRefusal, canonicalJson, createSupabaseMemory, dedupeKey, LocalMemory, MEMORY_TABLE, MONEY_TABLES } from '../src/memory.js';
import { BrainEngine } from '../src/brain.js';
import { readMoneyStatus } from '../src/watch.js';
import { MemoryStorage, fakeFetch, jsonResponse } from './helpers.js';

test('money tables can never be written; only brain_memory is writable', () => {
  for (const table of MONEY_TABLES) {
    assert.throws(
      () => assertWritableTable(table),
      (err: unknown) => err instanceof BrainRefusal && err.code === 'MONEY_TABLE_WRITE_REFUSED' && err.status === 403,
      `money table ${table} must refuse writes`,
    );
  }
  assert.equal(MONEY_TABLES.has('chain_trade_intents'), true);
  assert.equal(MONEY_TABLES.has('fee_ledger'), true);
  assert.equal(MONEY_TABLES.has('council_proposals'), true);
  assert.equal(MONEY_TABLES.has('queue_rows'), true);
  assert.doesNotThrow(() => assertWritableTable(MEMORY_TABLE));
  assert.throws(() => assertWritableTable('some_other_table'), (err: unknown) => err instanceof BrainRefusal && err.code === 'TABLE_WRITE_REFUSED');
});

test('dedupe key is stable across key order and LocalMemory ignores duplicates', async () => {
  assert.equal(canonicalJson({ b: 1, a: { d: 2, c: 3 } }), '{"a":{"c":3,"d":2},"b":1}');
  const k1 = await dedupeKey('decision', { a: 1, b: 2 });
  const k2 = await dedupeKey('decision', { b: 2, a: 1 });
  assert.equal(k1, k2);
  assert.notEqual(k1, await dedupeKey('lesson', { a: 1, b: 2 }));

  const storage = new MemoryStorage();
  const memory = new LocalMemory(storage);
  const first = await memory.write('lesson', { text: 'red then green' });
  const second = await memory.write('lesson', { text: 'red then green' });
  assert.equal(first.status, 'ok');
  assert.equal(second.status, 'duplicate');
  assert.equal((await memory.list()).length, 1);
});

test('Supabase write without a key is FAILED loudly, not a silent success', async () => {
  const { fetchImpl, calls } = fakeFetch(() => jsonResponse({}, 201));
  const client = createSupabaseMemory({}, { fetchImpl });
  const result = await client.write({ kind: 'lesson', payload: { a: 1 } });
  assert.equal(result.ok, false);
  assert.equal(result.status, 'FAILED');
  assert.match(result.error ?? '', /REFUSED: SUPABASE_SERVICE_ROLE_KEY/);
  assert.equal(calls.length, 0);
});

test('Supabase write targets brain_memory with on_conflict dedupe and reports HTTP failures', async () => {
  const { fetchImpl, calls } = fakeFetch(() => jsonResponse({}, 201));
  const client = createSupabaseMemory({ SUPABASE_SERVICE_ROLE_KEY: 'test-key' }, { fetchImpl, url: 'https://cgahfflzotplqsanetbb.supabase.co' });
  const ok = await client.write({ kind: 'decision', payload: { x: 1 } });
  assert.equal(ok.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.match(calls[0].url, /^https:\/\/cgahfflzotplqsanetbb\.supabase\.co\/rest\/v1\/brain_memory\?on_conflict=dedupe_key$/);
  assert.match(calls[0].headers.prefer, /resolution=ignore-duplicates/);
  assert.equal(calls[0].headers.apikey, 'test-key');
  const body = JSON.parse(calls[0].body ?? '{}') as { dedupe_key: string; kind: string; payload: unknown };
  assert.equal(body.kind, 'decision');
  assert.deepEqual(body.payload, { x: 1 });
  assert.ok(body.dedupe_key.startsWith('decision:'));

  const failing = createSupabaseMemory({ SUPABASE_SERVICE_ROLE_KEY: 'test-key' }, { fetchImpl: fakeFetch(() => new Response('nope', { status: 500 })).fetchImpl });
  const bad = await failing.write({ kind: 'lesson', payload: { y: 1 } });
  assert.equal(bad.ok, false);
  assert.equal(bad.status, 'FAILED');
  assert.match(bad.error ?? '', /HTTP 500/);
});

test('Supabase write and read error bodies are redacted: no key and no full URL', async () => {
  const key = 'supabase-sentinel-key-abc123';
  const leak = `supabase failed https://cgahfflzotplqsanetbb.supabase.co/rest/v1/queue_rows?apikey=${key} key=${key}`;
  const { fetchImpl } = fakeFetch(() => new Response(leak, { status: 500 }));
  const client = createSupabaseMemory(
    { SUPABASE_SERVICE_ROLE_KEY: key, SUPABASE_URL: 'https://cgahfflzotplqsanetbb.supabase.co' },
    { fetchImpl },
  );
  const write = await client.write({ kind: 'lesson', payload: { a: 1 } });
  assert.equal(write.ok, false);
  assert.match(write.error ?? '', /HTTP 500/);
  for (const bad of [key, 'https://', '/rest/v1/queue_rows', 'apikey=']) {
    assert.equal((write.error ?? '').includes(bad), false, `write error leaked ${bad}`);
  }
  const read = await client.readTable('queue_rows', 5);
  assert.equal(read.ok, false);
  if (!read.ok) {
    assert.match(read.error, /HTTP 500/);
    for (const bad of [key, 'https://', '/rest/v1/queue_rows', 'apikey=']) {
      assert.equal(read.error.includes(bad), false, `read error leaked ${bad}`);
    }
  }
});

test('shared memory rows never carry named secrets or full URLs', async () => {
  const brainToken = 'brain-sentinel-token-12345';
  const supabaseKey = 'supabase-sentinel-key-abc123';
  const { fetchImpl, calls } = fakeFetch(() => jsonResponse({}, 201));
  const engine = new BrainEngine(new MemoryStorage(), { BRAIN_TOKEN: brainToken, SUPABASE_SERVICE_ROLE_KEY: supabaseKey }, fetchImpl);
  await engine.remember('lesson', {
    note: `see https://watch.example/read?token=${brainToken} token ${brainToken}`,
    other: supabaseKey,
  });
  assert.equal(calls.length, 1);
  const body = calls[0].body ?? '';
  for (const bad of [brainToken, supabaseKey, 'https://watch.example/read', '?token=']) {
    assert.equal(body.includes(bad), false, `database row leaked ${bad}`);
  }
  assert.match(body, /watch\.example/);
  const local = JSON.stringify(await engine.listMemory());
  for (const bad of [brainToken, supabaseKey, 'https://watch.example/read']) {
    assert.equal(local.includes(bad), false, `local memory row leaked ${bad}`);
  }
});

test('money tables are read-only: only GET requests and never a write', async () => {
  const { fetchImpl, calls } = fakeFetch(() => jsonResponse([{ id: 1 }]));
  const env = { SUPABASE_SERVICE_ROLE_KEY: 'test-key' };
  const client = createSupabaseMemory(env, { fetchImpl });
  const read = await client.readTable('queue_rows', 5);
  assert.equal(read.ok, true);
  assert.equal(calls[0].method, 'GET');
  assert.match(calls[0].url, /\/rest\/v1\/queue_rows\?select=\*&limit=5$/);

  const unknown = await client.readTable('users', 5);
  assert.equal(unknown.ok, false);
  assert.match(unknown.error ?? '', /REFUSED/);

  const status = await readMoneyStatus(env, fetchImpl);
  assert.equal(status.queue.ok, true);
  assert.equal(status.intents.ok, true);
  assert.equal(status.fees.ok, true);
  assert.equal(status.council.ok, true);
  for (const c of calls) assert.equal(c.method, 'GET');

  const noKey = await readMoneyStatus({}, fetchImpl);
  assert.equal(noKey.queue.ok, false);
  assert.match((noKey.queue as { error: string }).error, /REFUSED: SUPABASE_SERVICE_ROLE_KEY/);
});

test('engine remember keeps rows locally and reports shared sync as FAILED when key is missing', async () => {
  const storage = new MemoryStorage();
  const engine = new BrainEngine(storage, {}, fakeFetch(() => jsonResponse({}, 201)).fetchImpl);
  const result = await engine.remember('lesson', { lesson: 'never trust an empty read' });
  assert.equal(result.status.includes('FAILED'), true);
  const state = await engine.load();
  assert.equal(state.memorySync.ok, false);
  assert.match(state.memorySync.message, /FAILED: SUPABASE_SERVICE_ROLE_KEY/);
  const rows = await engine.listMemory();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'lesson');

  const { fetchImpl, calls } = fakeFetch(() => jsonResponse({}, 201));
  const sharedEngine = new BrainEngine(storage, { SUPABASE_SERVICE_ROLE_KEY: 'test-key' }, fetchImpl);
  const shared = await sharedEngine.remember('lesson', { lesson: 'never trust an empty read' });
  assert.equal(shared.ok, true);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/rest\/v1\/brain_memory/);
});
