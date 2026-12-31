// PURPOSE: Test file that checks loop.test for aave-keeper-base.
/**
 * The shared log, tested without a network.
 *
 * Every case here is a way the client could hurt the keeper: a key in an error
 * string, a missing key that writes nowhere in silence, a row with a column the
 * table does not have, a read that throws instead of reporting, or a failed
 * request that looks like success. The fetch is injected, so each assertion is
 * on the exact request the endpoint would receive.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LOOP_PROJECT, emit, isOpenInstruction, readInstructions, type LoopFetch } from '../src/loop.js';

const KEY = 'service-role-key-that-must-not-leak-0123456789';
const ENV = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SECRET_KEY: KEY };

interface Captured {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

function recorder(
  respond: (call: Captured, index: number) => { status: number; body: string } = () => ({ status: 201, body: '' }),
): { fetchImpl: LoopFetch; calls: Captured[] } {
  const calls: Captured[] = [];
  const fetchImpl: LoopFetch = async (url, init) => {
    const call: Captured = {
      url,
      method: init.method ?? 'GET',
      headers: (init.headers ?? {}) as Record<string, string>,
      body: typeof init.body === 'string' ? init.body : undefined,
    };
    calls.push(call);
    const result = respond(call, calls.length - 1);
    return { status: result.status, text: async () => result.body };
  };
  return { fetchImpl, calls };
}

test('emit writes the six project_events columns and nothing else', async () => {
  const { fetchImpl, calls } = recorder();
  const result = await emit(LOOP_PROJECT, 'fill', 'info', '0xabc', { txHash: '0x1', profit: '0' }, {
    env: ENV,
    fetchImpl,
  });

  assert.equal(result.ok, true);
  const call = calls[0];
  assert.ok(call !== undefined);
  assert.equal(call.url, 'https://example.supabase.co/rest/v1/project_events');
  assert.equal(call.method, 'POST');
  assert.equal(call.headers.apikey, KEY);
  assert.equal(call.headers.authorization, `Bearer ${KEY}`);

  assert.equal(typeof call.body, 'string');
  const row = JSON.parse(call.body ?? '{}') as Record<string, unknown>;
  assert.deepEqual(Object.keys(row).sort(), ['detail', 'kind', 'project', 'severity', 'subject']);
  assert.equal(row.project, 'block_recovery');
  assert.equal(row.kind, 'fill');
  assert.equal(row.severity, 'info');
  assert.equal(row.subject, '0xabc');
  assert.deepEqual(row.detail, { txHash: '0x1', profit: '0' });
});

test('the URL falls back to NEXT_PUBLIC_SUPABASE_URL and the key to SUPABASE_KEY', async () => {
  const { fetchImpl, calls } = recorder();
  const result = await emit(LOOP_PROJECT, 'heartbeat', 'info', 'keeper', {}, {
    env: { NEXT_PUBLIC_SUPABASE_URL: 'https://public.example.supabase.co', SUPABASE_KEY: KEY },
    fetchImpl,
  });

  assert.equal(result.ok, true);
  assert.equal(calls[0]?.url, 'https://public.example.supabase.co/rest/v1/project_events');
  assert.equal(calls[0]?.headers.apikey, KEY);
});

test('SUPABASE_SECRET_KEY wins over the other key names and SUPABASE_URL over the public one', async () => {
  const { fetchImpl, calls } = recorder();
  await emit(LOOP_PROJECT, 'heartbeat', 'info', 'keeper', {}, {
    env: {
      SUPABASE_URL: 'https://secret.example.supabase.co',
      NEXT_PUBLIC_SUPABASE_URL: 'https://public.example.supabase.co',
      SUPABASE_SECRET_KEY: 'secret-key-value',
      SUPABASE_SERVICE_ROLE_KEY: 'role-key-value',
      SUPABASE_KEY: 'plain-key-value',
    },
    fetchImpl,
  });

  assert.equal(calls[0]?.url, 'https://secret.example.supabase.co/rest/v1/project_events');
  assert.equal(calls[0]?.headers.apikey, 'secret-key-value');
});

test('a missing key is a named failure and no request is made', async () => {
  const { fetchImpl, calls } = recorder();
  const result = await emit(LOOP_PROJECT, 'heartbeat', 'info', 'keeper', {}, {
    env: { SUPABASE_URL: 'https://example.supabase.co' },
    fetchImpl,
  });

  assert.equal(result.ok, false);
  assert.equal(result.ok === false ? result.reason.split(':')[0] : '', 'no-key');
  assert.equal(calls.length, 0);
});

test('a missing URL is a named failure, and http is refused', async () => {
  const { fetchImpl, calls } = recorder();
  const noUrl = await emit(LOOP_PROJECT, 'heartbeat', 'info', 'keeper', {}, { env: {}, fetchImpl });
  assert.equal(noUrl.ok, false);
  assert.equal(noUrl.ok === false ? noUrl.reason.split(':')[0] : '', 'no-url');

  const http = await emit(LOOP_PROJECT, 'heartbeat', 'info', 'keeper', {}, {
    env: { SUPABASE_URL: 'http://example.supabase.co', SUPABASE_KEY: KEY },
    fetchImpl,
  });
  assert.equal(http.ok, false);
  assert.equal(http.ok === false ? http.reason.split(':')[0] : '', 'bad-url');
  assert.equal(calls.length, 0);
});

test('the key never appears in an HTTP error', async () => {
  const { fetchImpl } = recorder(() => ({ status: 401, body: `invalid api key ${KEY}` }));
  const result = await emit(LOOP_PROJECT, 'heartbeat', 'info', 'keeper', {}, { env: ENV, fetchImpl });

  assert.equal(result.ok, false);
  const reason = result.ok === false ? result.reason : '';
  assert.match(reason, /^http-401:/);
  assert.match(reason, /\[redacted\]/);
  assert.equal(reason.includes(KEY), false);
});

test('a thrown request is a named failure and the key is scrubbed', async () => {
  const fetchImpl: LoopFetch = async () => {
    throw new Error(`socket closed while sending ${KEY}`);
  };
  const result = await emit(LOOP_PROJECT, 'heartbeat', 'info', 'keeper', {}, { env: ENV, fetchImpl });

  assert.equal(result.ok, false);
  const reason = result.ok === false ? result.reason : '';
  assert.match(reason, /^unreachable:/);
  assert.equal(reason.includes(KEY), false);
});

test('readInstructions asks for the project and returns only the open rows', async () => {
  const { fetchImpl, calls } = recorder(() => ({
    status: 200,
    body: JSON.stringify([
      { id: 1, status: 'open', instruction: 'raise the tip' },
      { id: 2, status: 'closed', instruction: 'old' },
      { id: 3, open: false, instruction: 'done' },
      { id: 4, instruction: 'a row with no status column' },
    ]),
  }));
  const result = await readInstructions(LOOP_PROJECT, { env: ENV, fetchImpl });

  assert.equal(result.ok, true);
  assert.deepEqual(
    result.ok ? result.rows.map((row) => row.id) : [],
    [1, 4],
  );
  assert.equal(
    calls[0]?.url,
    'https://example.supabase.co/rest/v1/project_instructions?select=*&project=eq.block_recovery',
  );
  assert.equal(calls[0]?.headers.accept, 'application/json');
});

test('a read that is not a JSON list is a named failure', async () => {
  const notJson = recorder(() => ({ status: 200, body: 'not json' }));
  const first = await readInstructions(LOOP_PROJECT, { env: ENV, fetchImpl: notJson.fetchImpl });
  assert.equal(first.ok, false);
  assert.match(first.ok === false ? first.reason : '', /^bad-json:/);

  const notList = recorder(() => ({ status: 200, body: '{"ok":true}' }));
  const second = await readInstructions(LOOP_PROJECT, { env: ENV, fetchImpl: notList.fetchImpl });
  assert.equal(second.ok, false);
  assert.match(second.ok === false ? second.reason : '', /^bad-json:/);
});

test('the open-row rule reads a status, a state, or a boolean', () => {
  assert.equal(isOpenInstruction({ status: 'OPEN' }), true);
  assert.equal(isOpenInstruction({ status: 'closed' }), false);
  assert.equal(isOpenInstruction({ state: 'active' }), true);
  assert.equal(isOpenInstruction({ open: true }), true);
  assert.equal(isOpenInstruction({ closed: true }), false);
  assert.equal(isOpenInstruction({ anything: 1 }), true);
});
