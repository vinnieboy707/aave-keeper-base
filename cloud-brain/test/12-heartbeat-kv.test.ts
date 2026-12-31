// PURPOSE: 12 heartbeat kv.test module or file in aave-keeper-base.
import assert from 'node:assert/strict';
import test from 'node:test';
import { handleBrainRequest } from '../src/worker.js';
import {
  DAY_COUNT_KEY,
  HEARTBEAT_KEY,
  KV_MAX_WRITES_PER_DAY,
  KV_MIN_WRITE_INTERVAL_MS,
  LAST_WRITE_KEY,
  readKeeperHeartbeat,
  writeKeeperHeartbeat,
  type HeartbeatWriteResult,
} from '../src/heartbeat.js';
import type { Env, Storage } from '../src/types.js';
import { FakeKv, MemoryStorage, fakeFetch } from './helpers.js';

const AUTH = { Authorization: 'Bearer secret-token', 'Content-Type': 'application/json' };

function kvEnv(kv: FakeKv | undefined, extra: Partial<Env> = {}): Env {
  return { BRAIN_TOKEN: 'secret-token', KEEPER_KV: kv, ...extra };
}

test('KV throttle constants cap writes at 720 per UTC day, below the free plan 1,000/day limit', () => {
  assert.equal(KV_MIN_WRITE_INTERVAL_MS, 120_000);
  assert.equal(KV_MAX_WRITES_PER_DAY, 720);
  assert.equal(86_400_000 / KV_MIN_WRITE_INTERVAL_MS, 720);
  assert.ok(86_400_000 / KV_MIN_WRITE_INTERVAL_MS <= KV_MAX_WRITES_PER_DAY);
  assert.ok(KV_MAX_WRITES_PER_DAY < 1000);
});

test('POST /_heartbeat writes and GET /api/heartbeat reads back the keeper heartbeat and last state', async () => {
  const storage = new MemoryStorage();
  const kv = new FakeKv();
  const clock = new Date('2026-12-20T19:00:00.000Z');
  const now = (): Date => clock;
  const env = kvEnv(kv);
  const state = { lastBlock: 26673473, mode: 'live', operator: '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f' };

  const write = await handleBrainRequest(
    new Request('https://brain/_heartbeat', {
      method: 'POST',
      headers: AUTH,
      body: JSON.stringify({ at: '2026-12-20T18:59:30.000Z', state }),
    }),
    storage,
    env,
    fakeFetch(() => new Response('no network', { status: 500 })).fetchImpl,
    now,
  );
  assert.equal(write.status, 200);
  const written = (await write.json()) as HeartbeatWriteResult;
  assert.equal(written.ok, true);
  if (!written.ok || written.status !== 'written') throw new Error('expected a written result');
  assert.equal(written.status, 'written');
  assert.equal(written.wrote, true);
  assert.equal(written.record.at, '2026-12-20T18:59:30.000Z');
  assert.equal(written.record.writtenAt, '2026-12-20T19:00:00.000Z');
  assert.deepEqual(written.record.state, state);
  assert.equal(written.writesToday, 1);
  assert.equal(written.nextAllowedAt, '2026-12-20T19:02:00.000Z');
  assert.equal(kv.putCalls, 1);
  const raw = kv.map.get(HEARTBEAT_KEY);
  assert.ok(raw);
  assert.deepEqual((JSON.parse(raw!) as { state: unknown }).state, state);

  const read = await handleBrainRequest(new Request('https://brain/api/heartbeat'), storage, env, undefined, now);
  assert.equal(read.status, 200);
  const body = (await read.json()) as {
    ok: boolean;
    present: boolean;
    record: { at: string; state: unknown; writtenAt: string };
    source: string;
    readAt: string;
  };
  assert.equal(body.ok, true);
  assert.equal(body.present, true);
  assert.equal(body.record.at, '2026-12-20T18:59:30.000Z');
  assert.deepEqual(body.record.state, state);
  assert.equal(body.source, 'kv:keeper:heartbeat');
  assert.equal(body.readAt, '2026-12-20T19:00:00.000Z');
});

test('heartbeat write requires the bearer token; no token means no KV write', async () => {
  const storage = new MemoryStorage();
  const kv = new FakeKv();
  const env = kvEnv(kv);
  const payload = JSON.stringify({ at: '2026-12-20T18:59:30.000Z', state: { ok: true } });

  const missing = await handleBrainRequest(new Request('https://brain/_heartbeat', { method: 'POST', body: payload }), storage, env);
  assert.equal(missing.status, 401);
  assert.equal(((await missing.json()) as { error: string }).error, 'AUTH_REQUIRED');
  const wrong = await handleBrainRequest(
    new Request('https://brain/_heartbeat', { method: 'POST', headers: { Authorization: 'Bearer wrong', 'Content-Type': 'application/json' }, body: payload }),
    storage,
    env,
  );
  assert.equal(wrong.status, 401);
  assert.equal(((await wrong.json()) as { error: string }).error, 'AUTH_INVALID');
  assert.equal(kv.putCalls, 0);
});

test('bad heartbeat bodies are refused with 400 and never touch KV', async () => {
  const storage = new MemoryStorage();
  const kv = new FakeKv();
  const env = kvEnv(kv);
  const cases: Array<{ label: string; body: string; code: string }> = [
    { label: 'not JSON', body: '{', code: 'BAD_JSON' },
    { label: 'missing at', body: JSON.stringify({ state: {} }), code: 'BAD_HEARTBEAT' },
    { label: 'bad at', body: JSON.stringify({ at: 'not-a-date', state: {} }), code: 'BAD_HEARTBEAT' },
    { label: 'missing state', body: JSON.stringify({ at: '2026-12-20T18:59:30.000Z' }), code: 'BAD_HEARTBEAT' },
    { label: 'array body', body: '[]', code: 'BAD_HEARTBEAT' },
  ];
  for (const c of cases) {
    const res = await handleBrainRequest(
      new Request('https://brain/_heartbeat', { method: 'POST', headers: AUTH, body: c.body }),
      storage,
      env,
      undefined,
      () => new Date('2026-12-20T19:00:00.000Z'),
    );
    assert.equal(res.status, 400, c.label);
    const body = (await res.json()) as { ok: boolean; code: string; error: string };
    assert.equal(body.ok, false, c.label);
    assert.equal(body.code, c.code, c.label);
    assert.match(body.error, /REFUSED/, c.label);
  }
  assert.equal(kv.putCalls, 0);
});

test('the 2-minute throttle skips a faster write, allows the boundary write, and records nothing in KV', async () => {
  const storage = new MemoryStorage();
  const kv = new FakeKv();
  let clock = new Date('2026-12-20T19:00:00.000Z');
  const now = (): Date => clock;
  const env = kvEnv(kv);
  const post = async () =>
    handleBrainRequest(
      new Request('https://brain/_heartbeat', {
        method: 'POST',
        headers: AUTH,
        body: JSON.stringify({ at: clock.toISOString(), state: { lastBlock: 1 } }),
      }),
      storage,
      env,
      undefined,
      now,
    );

  const first = (await (await post()).json()) as HeartbeatWriteResult;
  assert.equal(first.ok, true);
  assert.equal(first.ok && first.status, 'written');
  assert.equal(kv.putCalls, 1);

  clock = new Date('2026-12-20T19:01:59.999Z');
  const early = (await (await post()).json()) as HeartbeatWriteResult;
  assert.equal(early.ok, true);
  if (!early.ok || early.status !== 'skipped') throw new Error('expected a skipped result');
  assert.equal(early.status, 'skipped');
  assert.equal(early.wrote, false);
  assert.equal(early.reason, 'throttled');
  assert.equal(early.nextAllowedAt, '2026-12-20T19:02:00.000Z');
  assert.equal(early.writesToday, 1);
  assert.match(early.message, /skipped: KV heartbeat throttle/);
  assert.equal(kv.putCalls, 1, 'a throttled write must not call KV put');

  clock = new Date('2026-12-20T19:02:00.000Z');
  const boundary = (await (await post()).json()) as HeartbeatWriteResult;
  assert.equal(boundary.ok, true);
  if (!boundary.ok || boundary.status !== 'written') throw new Error('expected the boundary write to succeed');
  assert.equal(boundary.status, 'written');
  assert.equal(boundary.writesToday, 2);
  assert.equal(kv.putCalls, 2);
});

test('a caller writing every minute for a full UTC day gets at most 720 KV writes', async () => {
  const storage = new MemoryStorage();
  const kv = new FakeKv();
  const dayStart = Date.parse('2026-12-20T00:00:00.000Z');
  let written = 0;
  let skipped = 0;
  const reasons = new Set<string>();

  for (let minute = 0; minute < 1440; minute += 1) {
    const clock = new Date(dayStart + minute * 60_000);
    const result = await writeKeeperHeartbeat({
      storage,
      env: kvEnv(kv),
      input: { at: clock.toISOString(), state: { minute } },
      now: () => clock,
    });
    assert.equal(result.ok, true, `minute ${minute}`);
    if (result.ok && result.status === 'written') written += 1;
    else if (result.ok && result.status === 'skipped') {
      skipped += 1;
      reasons.add(result.reason);
    }
  }
  assert.equal(written, 720);
  assert.equal(kv.putCalls, 720);
  assert.equal(skipped, 720);
  assert.deepEqual([...reasons], ['throttled']);

  // The first write of the next UTC day is allowed again.
  const nextDay = new Date('2026-12-21T00:00:00.000Z');
  const next = await writeKeeperHeartbeat({
    storage,
    env: kvEnv(kv),
    input: { at: nextDay.toISOString(), state: { minute: 0 } },
    now: () => nextDay,
  });
  assert.equal(next.ok && next.status, 'written');
  assert.equal(kv.putCalls, 721);
});

test('the defensive daily cap skips a write even when the time gap is clear', async () => {
  const storage = new MemoryStorage();
  const kv = new FakeKv();
  const clock = new Date('2026-12-20T19:00:00.000Z');
  await storage.put(LAST_WRITE_KEY, { atMs: clock.getTime() - 1_000_000 });
  await storage.put(DAY_COUNT_KEY, { day: '2026-12-20', count: KV_MAX_WRITES_PER_DAY });

  const result = await writeKeeperHeartbeat({
    storage,
    env: kvEnv(kv),
    input: { at: clock.toISOString(), state: { lastBlock: 1 } },
    now: () => clock,
  });
  assert.equal(result.ok, true);
  if (!result.ok || result.status !== 'skipped') throw new Error('expected a skipped result');
  assert.equal(result.reason, 'daily-cap');
  assert.equal(result.wrote, false);
  assert.equal(result.nextAllowedAt, '2026-12-21T00:00:00.000Z');
  assert.match(result.message, /daily cap of 720 writes/);
  assert.equal(kv.putCalls, 0);
});

test('a KV write error is FAILED loudly, does not consume the 2-minute slot, and never leaks a secret', async () => {
  const storage = new MemoryStorage();
  const kv = new FakeKv();
  const secret = 'brain-secret-sentinel-12345';
  const clock = new Date('2026-12-20T19:00:00.000Z');
  const env = kvEnv(kv, { BRAIN_TOKEN: secret });
  const now = (): Date => clock;

  kv.failPut = new Error(`kv down with ${secret}`);
  const failed = await writeKeeperHeartbeat({
    storage,
    env,
    input: { at: clock.toISOString(), state: { note: `token ${secret}`, link: `https://x.example/?token=${secret}` } },
    now,
  });
  assert.equal(failed.ok, false);
  if (failed.ok) throw new Error('expected a failed write');
  assert.equal(failed.status, 'FAILED');
  assert.equal(failed.code, 'KV_WRITE_FAILED');
  assert.match(failed.error, /FAILED: KV heartbeat write failed: kv down/);
  assert.equal(failed.error.includes(secret), false, 'KV error must be redacted');
  assert.equal(await storage.get(LAST_WRITE_KEY), undefined, 'a failed write must not advance the throttle guard');

  kv.failPut = null;
  const retry = await writeKeeperHeartbeat({
    storage,
    env,
    input: { at: clock.toISOString(), state: { note: `token ${secret}`, link: `https://x.example/?token=${secret}` } },
    now,
  });
  assert.equal(retry.ok && retry.status, 'written', 'the retry at the same clock is allowed after a failed write');
  const raw = kv.map.get(HEARTBEAT_KEY) ?? '';
  assert.equal(raw.includes(secret), false, 'stored KV value must be redacted');
  assert.equal(raw.includes('https://'), false, 'stored KV value must not hold full links');
});

test('a guard-state storage error after a KV write is FAILED loudly', async () => {
  const kv = new FakeKv();
  const inner = new MemoryStorage();
  let failLastWrite = true;
  const storage: Storage = {
    get: (key) => inner.get(key),
    put: async (key, value) => {
      if (failLastWrite && key === LAST_WRITE_KEY) {
        failLastWrite = false;
        throw new Error('storage put failed');
      }
      return inner.put(key, value);
    },
    delete: (key) => inner.delete(key),
  };
  const clock = new Date('2026-12-20T19:00:00.000Z');
  const result = await writeKeeperHeartbeat({
    storage,
    env: kvEnv(kv),
    input: { at: clock.toISOString(), state: { lastBlock: 1 } },
    now: () => clock,
  });
  assert.equal(result.ok, false);
  if (result.ok) throw new Error('expected a failed result');
  assert.equal(result.code, 'KV_GUARD_STATE_FAILED');
  assert.match(result.error, /FAILED: KV heartbeat was written but the throttle guard state could not be stored/);
});

test('a missing KV binding is a loud 503 write failure and a loud 502 read failure', async () => {
  const storage = new MemoryStorage();
  const clock = new Date('2026-12-20T19:00:00.000Z');
  const env: Env = { BRAIN_TOKEN: 'secret-token' };
  const write = await handleBrainRequest(
    new Request('https://brain/_heartbeat', {
      method: 'POST',
      headers: AUTH,
      body: JSON.stringify({ at: clock.toISOString(), state: { lastBlock: 1 } }),
    }),
    storage,
    env,
    undefined,
    () => clock,
  );
  assert.equal(write.status, 503);
  const wb = (await write.json()) as { ok: boolean; code: string; error: string };
  assert.equal(wb.ok, false);
  assert.equal(wb.code, 'KEEPER_KV_MISSING');
  assert.match(wb.error, /FAILED: KEEPER_KV binding is not configured/);

  const read = await handleBrainRequest(new Request('https://brain/api/heartbeat'), storage, env, undefined, () => clock);
  assert.equal(read.status, 502);
  const rb = (await read.json()) as { ok: boolean; code: string; error: string };
  assert.equal(rb.ok, false);
  assert.equal(rb.code, 'KEEPER_KV_MISSING');
});

test('a KV read error is FAILED loudly and a missing key reads as present:false', async () => {
  const kv = new FakeKv();
  const clock = new Date('2026-12-20T19:00:00.000Z');
  const now = (): Date => clock;

  const missing = await readKeeperHeartbeat(kvEnv(kv), now);
  assert.equal(missing.ok, true);
  if (missing.ok) assert.equal(missing.present, false);

  kv.map.set(HEARTBEAT_KEY, 'not json');
  const corrupt = await readKeeperHeartbeat(kvEnv(kv), now);
  assert.equal(corrupt.ok, false);
  if (!corrupt.ok) {
    assert.equal(corrupt.code, 'HEARTBEAT_CORRUPT');
    assert.match(corrupt.error, /FAILED: KV heartbeat value is not valid JSON/);
  }

  const errKv = new FakeKv();
  errKv.failGet = new Error('kv read down');
  const failed = await readKeeperHeartbeat(kvEnv(errKv), now);
  assert.equal(failed.ok, false);
  if (!failed.ok) {
    assert.equal(failed.code, 'HEARTBEAT_READ_FAILED');
    assert.match(failed.error, /FAILED: KV heartbeat read failed: kv read down/);
  }
});
