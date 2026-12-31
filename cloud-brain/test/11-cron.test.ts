// PURPOSE: 11 cron.test module or file in aave-keeper-base.
import assert from 'node:assert/strict';
import test from 'node:test';
import { handleBrainRequest, default as worker } from '../src/worker.js';
import { FIVE_MIN_HEARTBEAT_CRON, HOURLY_RELAY_CRON, QUARTER_HOURLY_CRON, cronTasksFor, lastCronRun } from '../src/cron.js';
import { HEARTBEAT_KEY, HEARTBEAT_STALE_MS } from '../src/heartbeat.js';
import type { Env } from '../src/types.js';
import { ADDR, FakeKv, MemoryStorage, fakeFetch, jsonResponse, snapshot } from './helpers.js';

const AUTH = { Authorization: 'Bearer secret-token', 'Content-Type': 'application/json' };

function heartbeatValue(at: string, state: unknown = {}): string {
  return JSON.stringify({ at, state, writtenAt: at });
}

function cronEnv(kv: FakeKv | undefined): Env {
  return {
    BRAIN_TOKEN: 'secret-token',
    KEEPER_KV: kv,
    WATCH_SOURCE_URL: 'https://watch.example/read',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-test-key',
    NTFY_TOPIC: 'chenzo-keeper-7f3a91bd',
  };
}

interface RouterOptions {
  watchStatus?: number;
  relayStatus?: number;
  relayBody?: unknown;
  throwRelay?: boolean;
  clock: () => Date;
}

function cronFetch(opts: RouterOptions) {
  return fakeFetch((call) => {
    if (call.url === 'https://watch.example/read') {
      if (opts.watchStatus !== undefined) return new Response('down', { status: opts.watchStatus });
      return jsonResponse(snapshot(opts.clock().toISOString(), [{ address: ADDR, health: 1.03, debtUsd: 1000 }]));
    }
    if (call.url.startsWith('https://ntfy.sh/')) return new Response('ok', { status: 200 });
    if (call.url.startsWith('https://cgahfflzotplqsanetbb.supabase.co/rest/v1/')) return jsonResponse([], 200);
    if (call.url === 'https://honeycomb-relay.chronos707.workers.dev/keeper') {
      if (opts.throwRelay === true) throw new Error('relay unreachable');
      const status = opts.relayStatus ?? 401;
      const body = opts.relayBody ?? { ok: false, error: 'bad or missing token' };
      return jsonResponse(body, status);
    }
    throw new Error(`unexpected fetch ${call.url}`);
  });
}

test('cronTasksFor maps the three schedules and reports an unknown expression loudly', () => {
  assert.deepEqual(cronTasksFor(FIVE_MIN_HEARTBEAT_CRON), { recognized: true, brainTick: false, heartbeat: true, relay: false });
  assert.equal(FIVE_MIN_HEARTBEAT_CRON, '*/5 * * * *');
  assert.deepEqual(cronTasksFor(QUARTER_HOURLY_CRON), { recognized: true, brainTick: true, heartbeat: true, relay: false });
  assert.equal(QUARTER_HOURLY_CRON, '*/15 * * * *');
  assert.deepEqual(cronTasksFor(HOURLY_RELAY_CRON), { recognized: true, brainTick: true, heartbeat: true, relay: true });
  assert.equal(HOURLY_RELAY_CRON, '7 * * * *');
  assert.deepEqual(cronTasksFor(undefined), { recognized: true, brainTick: true, heartbeat: true, relay: false });
  assert.deepEqual(cronTasksFor('1 2 3 4 5'), { recognized: false, brainTick: false, heartbeat: true, relay: false });
});

test('scheduled sends the cron expression to internal /_cron and throws loudly when a dependency fails', async () => {
  const seen: Array<{ url: string; init: RequestInit | undefined }> = [];
  let reply: Response = jsonResponse({ ok: true });
  const env: Env = {
    BRAIN_TOKEN: 'secret-token',
    BRAIN: {
      idFromName: () => 'brain-id',
      get: () => ({
        fetch: async (input, init) => {
          seen.push({ url: typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url, init });
          return reply.clone();
        },
      }),
    },
  };

  await worker.scheduled({ cron: QUARTER_HOURLY_CRON }, env);
  await worker.scheduled({ cron: HOURLY_RELAY_CRON }, env);
  await worker.scheduled({}, env);

  assert.equal(seen.length, 3);
  for (const call of seen) {
    assert.equal(call.url, 'https://brain.internal/_cron');
    assert.equal(call.init?.method, 'POST');
  }
  const header = (call: { init: RequestInit | undefined }): Record<string, string> =>
    (call.init?.headers ?? {}) as Record<string, string>;
  assert.equal(header(seen[0]).Authorization, 'Bearer secret-token');
  assert.equal(header(seen[0])['X-Cron-Expression'], QUARTER_HOURLY_CRON);
  assert.equal(header(seen[1])['X-Cron-Expression'], HOURLY_RELAY_CRON);
  assert.equal(header(seen[2])['X-Cron-Expression'], QUARTER_HOURLY_CRON);
  assert.match(String(seen[0].init?.body ?? ''), /\*\/15 \* \* \* \*/);
  assert.match(String(seen[1].init?.body ?? ''), /7 \* \* \* \*/);

  reply = jsonResponse({ ok: false, failures: ['FAILED: keeper heartbeat is stale: age 900000 ms > 300000 ms'] });
  await assert.rejects(() => worker.scheduled({ cron: QUARTER_HOURLY_CRON }, env), /FAILED: scheduled cron tick .*keeper heartbeat is stale/);

  reply = new Response('down', { status: 503 });
  await assert.rejects(() => worker.scheduled({ cron: QUARTER_HOURLY_CRON }, env), /FAILED: cron tick returned HTTP 503/);

  reply = new Response('not json', { status: 200 });
  await assert.rejects(() => worker.scheduled({ cron: QUARTER_HOURLY_CRON }, env), /FAILED: scheduled cron tick .*no readable result/);
});

test('quarter-hour cron tick runs on the fake clock, checks the heartbeat, and does not call the relay', async () => {
  const storage = new MemoryStorage();
  const kv = new FakeKv();
  let clock = new Date('2026-12-20T19:45:00.000Z');
  const now = (): Date => clock;
  kv.map.set(HEARTBEAT_KEY, heartbeatValue('2026-12-20T19:44:40.000Z', { lastBlock: 26673473 }));

  const { fetchImpl, calls } = cronFetch({ clock: now });
  const env = cronEnv(kv);
  const request = new Request('https://brain/_cron', {
    method: 'POST',
    headers: { ...AUTH, 'X-Cron-Expression': QUARTER_HOURLY_CRON },
    body: '{}',
  });
  const res = await handleBrainRequest(request, storage, env, fetchImpl, now);
  assert.equal(res.status, 200);
  const body = (await res.json()) as {
    ok: boolean;
    cron: string;
    tasks: { brainTick: boolean; heartbeat: boolean; relay: boolean; recognized: boolean };
    heartbeat: { ok: boolean; status: string; ageMs: number; code: string | null };
    relay: unknown;
    brainTick: { ok: boolean };
    failures: string[];
  };
  assert.equal(body.ok, true);
  assert.equal(body.cron, QUARTER_HOURLY_CRON);
  assert.deepEqual(body.tasks, { recognized: true, brainTick: true, heartbeat: true, relay: false });
  assert.equal(body.brainTick.ok, true);
  assert.equal(body.heartbeat.ok, true);
  assert.equal(body.heartbeat.status, 'OK');
  assert.equal(body.heartbeat.code, null);
  assert.equal(body.heartbeat.ageMs, 20_000);
  assert.equal(body.relay, null);
  assert.deepEqual(body.failures, []);
  assert.equal(calls.some((c) => c.url.includes('honeycomb-relay')), false, 'quarter-hour tick must not call the relay');

  const stored = await lastCronRun(storage);
  assert.ok(stored);
  assert.equal(stored.cron, QUARTER_HOURLY_CRON);
  assert.equal(stored.ok, true);

  // Next scheduled tick 15 minutes later with a fresh beat: the check runs again and passes.
  clock = new Date('2026-12-20T20:00:00.000Z');
  kv.map.set(HEARTBEAT_KEY, heartbeatValue('2026-12-20T19:59:50.000Z', { lastBlock: 26673500 }));
  const res2 = await handleBrainRequest(
    new Request('https://brain/_cron', { method: 'POST', headers: { ...AUTH, 'X-Cron-Expression': QUARTER_HOURLY_CRON }, body: '{}' }),
    storage,
    env,
    fetchImpl,
    now,
  );
  const body2 = (await res2.json()) as { ok: boolean; heartbeat: { ageMs: number } };
  assert.equal(body2.ok, true);
  assert.equal(body2.heartbeat.ageMs, 10_000);
  assert.equal(calls.filter((c) => c.url === 'https://watch.example/read').length, 2);
});

test('five-minute cron checks only the heartbeat and never calls watch, Supabase or relay', async () => {
  const storage = new MemoryStorage();
  const kv = new FakeKv();
  const clock = new Date('2026-12-20T19:45:00.000Z');
  const now = (): Date => clock;
  kv.map.set(HEARTBEAT_KEY, heartbeatValue('2026-12-20T19:44:40.000Z', { lastBlock: 26673473 }));
  const { fetchImpl, calls } = cronFetch({ clock: now });
  const res = await handleBrainRequest(
    new Request('https://brain/_cron', { method: 'POST', headers: { ...AUTH, 'X-Cron-Expression': FIVE_MIN_HEARTBEAT_CRON }, body: '{}' }),
    storage,
    cronEnv(kv),
    fetchImpl,
    now,
  );
  assert.equal(res.status, 200);
  const body = (await res.json()) as {
    ok: boolean;
    cron: string;
    tasks: { recognized: boolean; brainTick: boolean; heartbeat: boolean; relay: boolean };
    brainTick: unknown;
    heartbeat: { ok: boolean; status: string; ageMs: number };
    relay: unknown;
    failures: string[];
  };
  assert.equal(body.ok, true);
  assert.equal(body.cron, FIVE_MIN_HEARTBEAT_CRON);
  assert.deepEqual(body.tasks, { recognized: true, brainTick: false, heartbeat: true, relay: false });
  assert.equal(body.brainTick, null);
  assert.equal(body.heartbeat.ok, true);
  assert.equal(body.heartbeat.status, 'OK');
  assert.equal(body.heartbeat.ageMs, 20_000);
  assert.equal(body.relay, null);
  assert.deepEqual(body.failures, []);
  assert.equal(calls.length, 0, 'a fresh heartbeat needs no network call');
});

test('stale heartbeat is FAILED loudly and alerts; the 300000 ms boundary is OK', async () => {
  const storage = new MemoryStorage();
  const kv = new FakeKv();
  const clock = new Date('2026-12-20T20:00:00.000Z');
  const now = (): Date => clock;
  const env = cronEnv(kv);

  kv.map.set(HEARTBEAT_KEY, heartbeatValue(new Date(clock.getTime() - HEARTBEAT_STALE_MS).toISOString()));
  const boundary = cronFetch({ clock: now });
  const ok = await handleBrainRequest(
    new Request('https://brain/_cron', { method: 'POST', headers: { ...AUTH, 'X-Cron-Expression': QUARTER_HOURLY_CRON }, body: '{}' }),
    storage,
    env,
    boundary.fetchImpl,
    now,
  );
  const okBody = (await ok.json()) as { ok: boolean; heartbeat: { ageMs: number; ok: boolean } };
  assert.equal(HEARTBEAT_STALE_MS, 300_000);
  assert.equal(okBody.heartbeat.ok, true);
  assert.equal(okBody.heartbeat.ageMs, 300_000);
  assert.equal(okBody.ok, true);
  assert.equal(boundary.calls.some((c) => c.url.startsWith('https://ntfy.sh/')), false);

  kv.map.set(HEARTBEAT_KEY, heartbeatValue(new Date(clock.getTime() - HEARTBEAT_STALE_MS - 1).toISOString()));
  const stale = cronFetch({ clock: now });
  const res = await handleBrainRequest(
    new Request('https://brain/_cron', { method: 'POST', headers: { ...AUTH, 'X-Cron-Expression': QUARTER_HOURLY_CRON }, body: '{}' }),
    storage,
    env,
    stale.fetchImpl,
    now,
  );
  const body = (await res.json()) as {
    ok: boolean;
    heartbeat: { ok: boolean; status: string; code: string; message: string };
    failures: string[];
  };
  assert.equal(body.ok, false);
  assert.equal(body.heartbeat.ok, false);
  assert.equal(body.heartbeat.status, 'FAILED');
  assert.equal(body.heartbeat.code, 'HEARTBEAT_STALE');
  assert.match(body.heartbeat.message, /FAILED: keeper heartbeat is stale/);
  assert.match(body.heartbeat.message, /300001 ms/);
  const alert = stale.calls.find((c) => c.url.startsWith('https://ntfy.sh/'));
  assert.ok(alert, 'a stale heartbeat must alert');
  assert.equal(alert!.headers.title, 'Honeycomb Brain: keeper heartbeat check FAILED');
  assert.match(alert!.body ?? '', /HEARTBEAT_STALE|keeper heartbeat is stale/);
  assert.ok(body.failures.some((f) => f.includes('keeper heartbeat is stale')));
});

test('missing heartbeat, corrupt heartbeat, KV read error and missing KV binding are each FAILED loudly', async () => {
  const clock = new Date('2026-12-20T20:00:00.000Z');
  const now = (): Date => clock;

  const run = async (kv: FakeKv | undefined, envOverride: Partial<Env> = {}) => {
    const storage = new MemoryStorage();
    const { fetchImpl, calls } = cronFetch({ clock: now });
    const env: Env = { ...cronEnv(kv), ...envOverride };
    const res = await handleBrainRequest(
      new Request('https://brain/_cron', { method: 'POST', headers: { ...AUTH, 'X-Cron-Expression': QUARTER_HOURLY_CRON }, body: '{}' }),
      storage,
      env,
      fetchImpl,
      now,
    );
    const body = (await res.json()) as { ok: boolean; heartbeat: { ok: boolean; status: string; code: string; message: string } };
    return { body, calls };
  };

  const missing = await run(new FakeKv());
  assert.equal(missing.body.ok, false);
  assert.equal(missing.body.heartbeat.code, 'HEARTBEAT_MISSING');
  assert.match(missing.body.heartbeat.message, /FAILED: no keeper heartbeat stored in KV/);
  assert.ok(missing.calls.some((c) => c.headers.title === 'Honeycomb Brain: keeper heartbeat check FAILED'));

  const corruptKv = new FakeKv();
  corruptKv.map.set(HEARTBEAT_KEY, 'not json');
  const corrupt = await run(corruptKv);
  assert.equal(corrupt.body.ok, false);
  assert.equal(corrupt.body.heartbeat.code, 'HEARTBEAT_CORRUPT');
  assert.match(corrupt.body.heartbeat.message, /FAILED: KV heartbeat value is not valid JSON/);

  const errorKv = new FakeKv();
  errorKv.failGet = new Error('kv offline');
  const errored = await run(errorKv);
  assert.equal(errored.body.ok, false);
  assert.equal(errored.body.heartbeat.code, 'HEARTBEAT_READ_FAILED');
  assert.match(errored.body.heartbeat.message, /FAILED: KV heartbeat read failed: kv offline/);
  assert.ok(errored.calls.some((c) => c.headers.title === 'Honeycomb Brain: keeper heartbeat check FAILED'));

  const noBinding = await run(undefined, { KEEPER_KV: undefined });
  assert.equal(noBinding.body.ok, false);
  assert.equal(noBinding.body.heartbeat.code, 'KEEPER_KV_MISSING');
  assert.match(noBinding.body.heartbeat.message, /FAILED: KEEPER_KV binding is not configured/);

  const kv = new FakeKv();
  kv.map.set(HEARTBEAT_KEY, heartbeatValue(new Date(clock.getTime() + 120_000).toISOString()));
  const future = await run(kv);
  assert.equal(future.body.ok, false);
  assert.equal(future.body.heartbeat.code, 'HEARTBEAT_FUTURE');
  assert.match(future.body.heartbeat.message, /FAILED: keeper heartbeat time is in the future/);
});

test('hourly cron runs the relay check: 401 refusal is OK, other status or a network error is FAILED loudly', async () => {
  const clock = new Date('2026-12-20T20:07:00.000Z');
  const now = (): Date => clock;
  const kv = new FakeKv();
  kv.map.set(HEARTBEAT_KEY, heartbeatValue('2026-12-20T20:06:50.000Z'));
  const env = cronEnv(kv);

  const okRouter = cronFetch({ clock: now });
  const okRes = await handleBrainRequest(
    new Request('https://brain/_cron', { method: 'POST', headers: { ...AUTH, 'X-Cron-Expression': HOURLY_RELAY_CRON }, body: '{}' }),
    new MemoryStorage(),
    env,
    okRouter.fetchImpl,
    now,
  );
  const okBody = (await okRes.json()) as {
    ok: boolean;
    tasks: { relay: boolean };
    relay: { ok: boolean; status: string; httpStatus: number; message: string };
  };
  assert.equal(okBody.ok, true);
  assert.equal(okBody.tasks.relay, true);
  assert.equal(okBody.relay.ok, true);
  assert.equal(okBody.relay.status, 'OK');
  assert.equal(okBody.relay.httpStatus, 401);
  assert.match(okBody.relay.message, /HTTP 401/);
  assert.equal(okRouter.calls.filter((c) => c.url === 'https://honeycomb-relay.chronos707.workers.dev/keeper').length, 1);

  const badRouter = cronFetch({ clock: now, relayStatus: 500, relayBody: { ok: false } });
  const badRes = await handleBrainRequest(
    new Request('https://brain/_cron', { method: 'POST', headers: { ...AUTH, 'X-Cron-Expression': HOURLY_RELAY_CRON }, body: '{}' }),
    new MemoryStorage(),
    env,
    badRouter.fetchImpl,
    now,
  );
  const badBody = (await badRes.json()) as { ok: boolean; relay: { ok: boolean; code: string; message: string }; failures: string[] };
  assert.equal(badBody.ok, false);
  assert.equal(badBody.relay.ok, false);
  assert.equal(badBody.relay.code, 'RELAY_UNEXPECTED');
  assert.match(badBody.relay.message, /expected HTTP 401 auth refusal, got HTTP 500/);
  const alert = badRouter.calls.find((c) => c.url.startsWith('https://ntfy.sh/'));
  assert.ok(alert, 'a failed relay check must alert');
  assert.equal(alert!.headers.title, 'Honeycomb Brain: relay check FAILED');

  const downRouter = cronFetch({ clock: now, throwRelay: true });
  const downRes = await handleBrainRequest(
    new Request('https://brain/_cron', { method: 'POST', headers: { ...AUTH, 'X-Cron-Expression': HOURLY_RELAY_CRON }, body: '{}' }),
    new MemoryStorage(),
    env,
    downRouter.fetchImpl,
    now,
  );
  const downBody = (await downRes.json()) as { ok: boolean; relay: { ok: boolean; code: string; message: string } };
  assert.equal(downBody.ok, false);
  assert.equal(downBody.relay.code, 'RELAY_UNREACHABLE');
  assert.match(downBody.relay.message, /FAILED: relay check could not be reached: relay unreachable/);
});

test('a failed watch read makes the cron result FAILED loudly while the heartbeat check still runs', async () => {
  const clock = new Date('2026-12-20T20:00:00.000Z');
  const now = (): Date => clock;
  const kv = new FakeKv();
  kv.map.set(HEARTBEAT_KEY, heartbeatValue('2026-12-20T19:59:50.000Z'));
  const storage = new MemoryStorage();
  const { fetchImpl, calls } = cronFetch({ clock: now, watchStatus: 502 });
  const res = await handleBrainRequest(
    new Request('https://brain/_cron', { method: 'POST', headers: { ...AUTH, 'X-Cron-Expression': QUARTER_HOURLY_CRON }, body: '{}' }),
    storage,
    cronEnv(kv),
    fetchImpl,
    now,
  );
  const body = (await res.json()) as {
    ok: boolean;
    brainTick: { ok: boolean };
    heartbeat: { ok: boolean };
    failures: string[];
  };
  assert.equal(body.ok, false);
  assert.equal(body.brainTick.ok, false);
  assert.equal(body.heartbeat.ok, true, 'heartbeat check still runs when the watch read fails');
  assert.ok(body.failures.some((f) => f.includes('watch snapshot HTTP 502')));
  assert.ok(calls.some((c) => c.url.startsWith('https://ntfy.sh/') && (c.body ?? '').includes('FAILED')));
  const stored = await lastCronRun(storage);
  assert.ok(stored);
  assert.equal(stored.ok, false);
});

test('an unknown cron expression is refused loudly and only the safe heartbeat check runs', async () => {
  const clock = new Date('2026-12-20T20:00:00.000Z');
  const now = (): Date => clock;
  const kv = new FakeKv();
  kv.map.set(HEARTBEAT_KEY, heartbeatValue('2026-12-20T19:59:50.000Z'));
  const { fetchImpl, calls } = cronFetch({ clock: now });
  const res = await handleBrainRequest(
    new Request('https://brain/_cron', { method: 'POST', headers: { ...AUTH, 'X-Cron-Expression': '1 2 3 4 5' }, body: '{}' }),
    new MemoryStorage(),
    cronEnv(kv),
    fetchImpl,
    now,
  );
  const body = (await res.json()) as { ok: boolean; recognized: boolean; failures: string[]; heartbeat: { ok: boolean } };
  assert.equal(body.ok, false);
  assert.equal(body.recognized, false);
  assert.ok(body.failures.some((f) => f.includes('FAILED: unknown cron expression "1 2 3 4 5"')));
  assert.equal(body.heartbeat.ok, true);
  assert.equal(calls.some((c) => c.url === 'https://watch.example/read'), false, 'unknown expression must not run the brain tick');
});
