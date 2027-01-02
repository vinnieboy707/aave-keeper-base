// PURPOSE: Relay tests for the /rate-limit receiver: zero-call updates, auth, agent fan-out, host watch and status route.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RATE_LIMIT_AGENTS, RATE_LIMIT_PATH, rateLimitWebhook } from './rate-limit-webhook.js';
import { relayFetch } from './keeper-webhook.js';

const TOKEN = 'rate-limit-test-token';
const NOW = Date.parse('2027-01-02T01:00:00.000Z');

function fakeKv() {
  const map = new Map();
  return {
    map,
    get: async (key) => (map.has(key) ? map.get(key) : null),
    put: async (key, value) => {
      map.set(key, String(value));
    },
  };
}

function env(overrides = {}) {
  return { RELAY_KEEPER_TOKEN: TOKEN, RELAY: fakeKv(), ...overrides };
}

function request(method, body, init = {}) {
  return new Request(`https://relay.test${RATE_LIMIT_PATH}${init.query ?? ''}`, {
    method,
    headers: {
      ...(method === 'POST' ? { 'content-type': 'application/json' } : {}),
      ...(init.token === null ? {} : { authorization: `Bearer ${init.token ?? TOKEN}` }),
      ...(init.headers ?? {}),
    },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
}

const usageEvent = {
  event: 'provider.usage',
  provider: 'drpc',
  hostId: 'base-drpc',
  host: 'base.drpc.org',
  callsUsed: 7,
  limit: 25,
  resetAtUtc: '2027-01-02T01:00:01.000Z',
};

test('the relay dispatcher routes /rate-limit and refuses a missing or wrong token', async () => {
  const noToken = await rateLimitWebhook(request('POST', usageEvent, { token: null }), env(), { now: () => NOW });
  assert.equal(noToken.status, 401);
  const wrong = await rateLimitWebhook(request('POST', usageEvent, { token: 'wrong' }), env(), { now: () => NOW });
  assert.equal(wrong.status, 401);
  const unset = await rateLimitWebhook(request('POST', usageEvent), env({ RELAY_KEEPER_TOKEN: '' }), { now: () => NOW });
  assert.equal(unset.status, 503);
  const routed = await relayFetch(request('POST', usageEvent), env(), { now: () => NOW });
  assert.equal(routed.status, 200, '/rate-limit reaches its handler through the relay dispatcher');
});

test('a provider usage event updates the host number with no provider call and fans out to every agent that calls it', async () => {
  const kv = fakeKv();
  const res = await rateLimitWebhook(request('POST', usageEvent), env({ RELAY: kv }), { now: () => NOW });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.written, true);
  assert.equal(body.hostId, 'base-drpc');
  assert.deepEqual(body.recipients, RATE_LIMIT_AGENTS['base-drpc']);
  assert.ok(body.recipients.length >= 4);
  assert.equal(body.host.callsUsed, 7);
  assert.equal(body.host.limit, 25);
  assert.equal(body.host.callsLeft, 18);
  assert.equal(body.host.source, 'webhook');
  assert.equal(body.host.lastEventAtUtc, new Date(NOW).toISOString());
  const storedHost = JSON.parse(kv.map.get('rate:host:base-drpc'));
  assert.equal(storedHost.callsUsed, 7);
  const storedEvents = JSON.parse(kv.map.get('rate:events'));
  assert.equal(storedEvents.length, 1);
  assert.equal(storedEvents[0].hostId, 'base-drpc');
});

test('agents watch the single endpoint and see only events for hosts they call', async () => {
  const kv = fakeKv();
  await rateLimitWebhook(request('POST', usageEvent), env({ RELAY: kv }), { now: () => NOW });
  const keeper = await rateLimitWebhook(request('GET', undefined, { query: '?agent=keeper' }), env({ RELAY: kv }), { now: () => NOW });
  assert.equal(keeper.status, 200);
  const keeperBody = await keeper.json();
  assert.equal(keeperBody.ok, true);
  assert.equal(keeperBody.count, 1);
  assert.equal(keeperBody.events[0].hostId, 'base-drpc');
  const solomon = await rateLimitWebhook(request('GET', undefined, { query: '?agent=solomon' }), env({ RELAY: kv }), { now: () => NOW });
  const solomonBody = await solomon.json();
  assert.equal(solomonBody.count, 0, 'an agent that does not call base-drpc gets no fan-out');
  const host = await rateLimitWebhook(request('GET', undefined, { query: '?host=base-drpc' }), env({ RELAY: kv }), { now: () => NOW });
  assert.equal(host.status, 200);
  const hostBody = await host.json();
  assert.equal(hostBody.host.callsUsed, 7);
  assert.equal(hostBody.host.limit, 25);
  const ghost = await rateLimitWebhook(request('GET', undefined, { query: '?agent=ghost' }), env({ RELAY: kv }), { now: () => NOW });
  assert.equal(ghost.status, 400);
  const badSince = await rateLimitWebhook(request('GET', undefined, { query: '?agent=keeper&since=yesterday' }), env({ RELAY: kv }), { now: () => NOW });
  assert.equal(badSince.status, 400);
});

test('a GitHub-style webhook with rate-limit headers updates github-api with no API call', async () => {
  const kv = fakeKv();
  const req = request('POST', { zen: 'hello' }, {
    headers: {
      'x-github-event': 'ping',
      'x-ratelimit-limit': '5000',
      'x-ratelimit-remaining': '4991',
      'x-ratelimit-reset': String(Math.floor((NOW + 3_600_000) / 1000)),
    },
  });
  const res = await rateLimitWebhook(req, env({ RELAY: kv }), { now: () => NOW });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.hostId, 'github-api');
  assert.equal(body.host.callsUsed, 9);
  assert.equal(body.host.limit, 5000);
  assert.equal(body.host.source, 'webhook');
  assert.deepEqual(body.recipients, RATE_LIMIT_AGENTS['github-api']);
  assert.equal(body.host.provider, 'github');
});

test('a monitor alert with one action is accepted and stored; action fields and unknown hosts are refused', async () => {
  const kv = fakeKv();
  const alert = {
    event: 'rate.monitor',
    kind: 'mismatch',
    hostId: 'base-drpc',
    host: 'base.drpc.org',
    callsUsed: 9,
    limit: 25,
    callsLeft: 16,
    resetAtPt: '2027-01-01 17:00:00 PST',
    callerFile: 'src/rate-test.ts',
    action: 'verify at once',
    detail: 'verification mismatch',
  };
  const res = await rateLimitWebhook(request('POST', alert), env({ RELAY: kv }), { now: () => NOW });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.host.callsUsed, 9);
  const stored = JSON.parse(kv.map.get('rate:events'));
  assert.equal(stored[0].action, 'verify at once');
  assert.equal(stored[0].callerFile, 'src/rate-test.ts');

  const refused = await rateLimitWebhook(request('POST', { ...alert, send: true }), env({ RELAY: kv }), { now: () => NOW });
  assert.equal(refused.status, 400);
  assert.match((await refused.json()).error, /cannot send/);
  const unknown = await rateLimitWebhook(request('POST', { ...usageEvent, hostId: 'ghost-host' }), env({ RELAY: kv }), { now: () => NOW });
  assert.equal(unknown.status, 400);
  assert.match((await unknown.json()).error, /not in the rate-limit agent map/);
  const noAction = await rateLimitWebhook(request('POST', { ...alert, action: '' }), env({ RELAY: kv }), { now: () => NOW });
  assert.equal(noAction.status, 400);
  const badCalls = await rateLimitWebhook(request('POST', { ...usageEvent, callsUsed: -1 }), env({ RELAY: kv }), { now: () => NOW });
  assert.equal(badCalls.status, 400);
});

test('GET and POST methods only; a missing KV binding answers 503', async () => {
  const put = await rateLimitWebhook(request('PUT', undefined, { token: TOKEN }), env(), { now: () => NOW });
  assert.equal(put.status, 405);
  const noKv = await rateLimitWebhook(request('POST', usageEvent), { RELAY_KEEPER_TOKEN: TOKEN }, { now: () => NOW });
  assert.equal(noKv.status, 503);
  assert.match((await noKv.json()).error, /RELAY KV binding/);
});
