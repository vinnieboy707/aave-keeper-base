import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  EVENT_KINDS,
  MAX_PER_HOUR,
  MAX_TEXT,
  keeperWebhook,
  pushPhone,
  readKeeperBody,
  tokenOk,
} from './keeper-webhook.js';

const TOKEN = 'test-token-not-a-real-one';
const TOPIC = 'keeper-test-topic';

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

function relay(overrides = {}) {
  return { RELAY_KEEPER_TOKEN: TOKEN, NTFY_TOPIC: TOPIC, RELAY: fakeKv(), ...overrides };
}

function post(body, headers = {}) {
  return new Request('https://relay.test/keeper', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function phoneStub(status = 200) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, headers: new Headers(init?.headers), body: init?.body });
    return new Response(JSON.stringify({ id: 'x' }), { status });
  };
  return { calls, fetch };
}

const event = { event: 'revert', text: '[KEEPER] REVERT: swap leg (gas 412000 > cap)', key: 'revert|swap leg' };
const fixedNow = () => 1_700_000_000_000;

test('refuses anything but POST', async () => {
  const res = await keeperWebhook(new Request('https://relay.test/keeper'), relay(), { fetch: phoneStub().fetch });
  assert.equal(res.status, 405);
});

test('a relay with no token answers 503 and pushes nothing', async () => {
  const phone = phoneStub();
  const res = await keeperWebhook(post(event, { authorization: `Bearer ${TOKEN}` }), relay({ RELAY_KEEPER_TOKEN: '' }), {
    fetch: phone.fetch,
    now: fixedNow,
  });
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /RELAY_KEEPER_TOKEN/);
  assert.equal(phone.calls.length, 0);
});

test('a POST without the token is refused and never reaches the phone', async () => {
  const phone = phoneStub();
  const res = await keeperWebhook(post(event), relay(), { fetch: phone.fetch, now: fixedNow });
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { ok: false, error: 'bad or missing token' });
  assert.equal(phone.calls.length, 0);
});

test('a wrong token is refused the same way', async () => {
  const phone = phoneStub();
  const res = await keeperWebhook(post(event, { authorization: 'Bearer wrong-token' }), relay(), {
    fetch: phone.fetch,
    now: fixedNow,
  });
  assert.equal(res.status, 401);
  assert.equal(phone.calls.length, 0);
});

test('the token is accepted only in the header, not in the query string', async () => {
  const req = new Request(`https://relay.test/keeper?token=${TOKEN}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(event),
  });
  const res = await keeperWebhook(req, relay(), { fetch: phoneStub().fetch, now: fixedNow });
  assert.equal(res.status, 401);
});

test('a valid event pushes one phone message with the keeper text', async () => {
  const phone = phoneStub();
  const res = await keeperWebhook(post(event, { authorization: `Bearer ${TOKEN}` }), relay(), {
    fetch: phone.fetch,
    now: fixedNow,
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.pushed, 'sent');
  assert.equal(phone.calls.length, 1);
  assert.equal(phone.calls[0].url, `https://ntfy.sh/${TOPIC}`);
  assert.equal(phone.calls[0].body, event.text);
  assert.equal(phone.calls[0].headers.get('title'), 'aave-keeper-base: revert');
  assert.equal(phone.calls[0].headers.get('priority'), 'high');
});

test('an event that asks for a send is refused and nothing is pushed', async () => {
  const phone = phoneStub();
  const res = await keeperWebhook(
    post({ ...event, action: 'send' }, { authorization: `Bearer ${TOKEN}` }),
    relay(),
    { fetch: phone.fetch, now: fixedNow },
  );
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /reports only/);
  assert.equal(phone.calls.length, 0);
});

test('an unknown event, an empty text and a non-JSON body are each a 400', async () => {
  for (const body of [
    { event: 'transfer', text: 'x' },
    { event: 'revert', text: '   ' },
    { event: 'revert' },
    'not json',
  ]) {
    const res = await keeperWebhook(post(body, { authorization: `Bearer ${TOKEN}` }), relay(), {
      fetch: phoneStub().fetch,
      now: fixedNow,
    });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
});

test('every event kind the keeper sends is accepted, and the text is cut to the ceiling', async () => {
  const phone = phoneStub();
  for (const kind of EVENT_KINDS) {
    const res = await keeperWebhook(
      post({ event: kind, text: 'x'.repeat(MAX_TEXT + 200), key: `k-${kind}` }, { authorization: `Bearer ${TOKEN}` }),
      relay(),
      { fetch: phone.fetch, now: fixedNow },
    );
    assert.equal(res.status, 200, kind);
    const body = await res.json();
    assert.equal(body.text.length, MAX_TEXT);
  }
});

test('the same key inside the hour is deduped, so one fault rings once', async () => {
  const phone = phoneStub();
  const env = relay();
  const first = await keeperWebhook(post(event, { authorization: `Bearer ${TOKEN}` }), env, {
    fetch: phone.fetch,
    now: fixedNow,
  });
  const second = await keeperWebhook(post(event, { authorization: `Bearer ${TOKEN}` }), env, {
    fetch: phone.fetch,
    now: () => fixedNow() + 60_000,
  });
  assert.equal((await first.json()).deduped, false);
  const body = await second.json();
  assert.equal(body.deduped, true);
  assert.equal(phone.calls.length, 1);
});

test('a failed push answers 502, is not counted and is not remembered as delivered', async () => {
  const env = relay();
  const res = await keeperWebhook(post(event, { authorization: `Bearer ${TOKEN}` }), env, {
    fetch: phoneStub(500).fetch,
    now: fixedNow,
  });
  assert.equal(res.status, 502);
  assert.match((await res.json()).error, /HTTP 500/);
  const rateKeys = [...env.RELAY.map.keys()].filter((key) => key.startsWith('keeper:rate:'));
  assert.equal(rateKeys.length, 0, 'a failed push writes no counter');
  assert.equal(env.RELAY.map.size, 0, 'a failed push writes no dedupe mark');
});

test('the hourly limit stops the phone even for distinct events', async () => {
  const phone = phoneStub();
  const env = relay();
  const hour = Math.floor(fixedNow() / 3_600_000);
  await env.RELAY.put(`keeper:rate:${hour}`, String(MAX_PER_HOUR));
  const res = await keeperWebhook(
    post({ event: 'gas_problem', text: 'gas is low', key: 'gas' }, { authorization: `Bearer ${TOKEN}` }),
    env,
    { fetch: phone.fetch, now: fixedNow },
  );
  assert.equal(res.status, 429);
  assert.match((await res.json()).error, /rate limited/);
  assert.equal(phone.calls.length, 0);
});

test('a message built without a key is still pushed, and the counter rises', async () => {
  const phone = phoneStub();
  const env = relay();
  const res = await keeperWebhook(
    post({ event: 'keeper_restart', text: '[KEEPER] keeper restarted: pm2' }, { authorization: `Bearer ${TOKEN}` }),
    env,
    { fetch: phone.fetch, now: fixedNow },
  );
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.count, 1);
  assert.equal(phone.calls.length, 1);
});

test('no phone topic set is reported as off, not as sent', async () => {
  const res = await keeperWebhook(post(event, { authorization: `Bearer ${TOKEN}` }), relay({ NTFY_TOPIC: '' }), {
    fetch: phoneStub().fetch,
    now: fixedNow,
  });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.pushed, 'off');
});

test('readKeeperBody is total: a bad shape is a refusal, never a throw', () => {
  assert.equal(readKeeperBody(null).status, 400);
  assert.equal(readKeeperBody([1]).status, 400);
  assert.equal(readKeeperBody({ event: 'revert', text: 'x', sign: 1 }).status, 400);
  const good = readKeeperBody({ event: 'revert', text: ' x ' });
  assert.equal(good.text, 'x');
  assert.equal(good.key, '');
});

// R-COR-1 (2026-12-19): the env, KV and deps checks are each decided in one place, and each has a test that fails
// when that place changes.
test('a relay with no environment at all answers 503 and never throws', async () => {
  const phone = phoneStub();
  const res = await keeperWebhook(post(event, { authorization: `Bearer ${TOKEN}` }), undefined, {
    fetch: phone.fetch,
    now: fixedNow,
  });
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /RELAY_KEEPER_TOKEN is not set/);
  assert.equal(phone.calls.length, 0);
});

test('a relay with no RELAY KV binding answers 503 and pushes nothing', async () => {
  const phone = phoneStub();
  const res = await keeperWebhook(post(event, { authorization: `Bearer ${TOKEN}` }), relay({ RELAY: undefined }), {
    fetch: phone.fetch,
    now: fixedNow,
  });
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /RELAY KV binding is missing/);
  assert.equal(phone.calls.length, 0);
});

test('a RELAY binding without get, or without put, is refused the same way', async () => {
  for (const store of [{ put: async () => {} }, { get: async () => null }]) {
    const phone = phoneStub();
    const res = await keeperWebhook(post(event, { authorization: `Bearer ${TOKEN}` }), relay({ RELAY: store }), {
      fetch: phone.fetch,
      now: fixedNow,
    });
    assert.equal(res.status, 503, `store with only ${Object.keys(store).join(',')} must be refused`);
    assert.equal(phone.calls.length, 0);
  }
});

test('tokenOk refuses with no environment and with a token that is not a string', () => {
  const req = post(event, { authorization: 'Bearer 12345' });
  assert.equal(tokenOk(req, undefined), false);
  assert.equal(tokenOk(req, { RELAY_TOKEN: 12345 }), false, 'a number in RELAY_TOKEN is not a token');
});

test('with no deps the route uses the real clock and fetch, and fetch is not called when no topic is set', async () => {
  const realFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url) => {
    seen.push(String(url));
    throw new Error('this test must not reach the network');
  };
  try {
    const res = await keeperWebhook(post(event, { authorization: `Bearer ${TOKEN}` }), relay({ NTFY_TOPIC: '' }));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.pushed, 'off');
    assert.equal(typeof body.ts, 'number');
    assert.ok(Math.abs(body.ts - Date.now()) < 60_000, 'the default clock is the real clock');
    assert.deepEqual(seen, []);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('pushPhone called directly: no topic is off with no fetch, a 200 is sent, a refusal is an error', async () => {
  const none = phoneStub();
  assert.equal((await pushPhone({ NTFY_TOPIC: '' }, 'x', 'revert', none.fetch)).pushed, 'off');
  assert.equal(none.calls.length, 0);
  const ok = phoneStub(200);
  assert.equal((await pushPhone({ NTFY_TOPIC: TOPIC }, 'x', 'revert', ok.fetch)).pushed, 'sent');
  assert.equal(ok.calls[0].url, `https://ntfy.sh/${TOPIC}`);
  const refused = await pushPhone({ NTFY_TOPIC: TOPIC }, 'x', 'revert', phoneStub(500).fetch);
  assert.ok(refused.error, 'a refused push is reported as an error');
});
