// PURPOSE: Price webhook.test module or file in aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PRICE_PATH, priceWebhook, readPriceBody } from './price-webhook.js';

const TOKEN = 'test-token-not-a-real-one';
const ENV = { RELAY_KEEPER_TOKEN: TOKEN };
const ASSET = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
const EVENT = {
  source: 'aave-oracle',
  chain: 'ethereum',
  block: '26720004',
  readAtUtc: '2026-12-29T01:26:00.000Z',
  prices: [{ asset: ASSET, priceRaw: '156369927633', decimals: 8 }],
};

function post(body, headers = {}) {
  return new Request(`https://relay.test${PRICE_PATH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

test('price route: refuses anything but POST', async () => {
  const res = await priceWebhook(new Request(`https://relay.test${PRICE_PATH}`), ENV);
  assert.equal(res.status, 405);
});

test('price route: no token on the relay answers 503', async () => {
  const res = await priceWebhook(post(EVENT, { authorization: `Bearer ${TOKEN}` }), {});
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /RELAY_KEEPER_TOKEN/);
});

test('price route: missing or wrong token answers 401', async () => {
  const missing = await priceWebhook(post(EVENT), ENV);
  assert.equal(missing.status, 401);
  const wrong = await priceWebhook(post(EVENT, { authorization: 'Bearer wrong' }), ENV);
  assert.equal(wrong.status, 401);
});

test('price route: a valid event is accepted report-only and returned normalized', async () => {
  const res = await priceWebhook(post(EVENT, { authorization: `Bearer ${TOKEN}` }), ENV);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.accepted, true);
  assert.equal(body.written, false);
  assert.equal(body.route, '/price');
  assert.equal(body.event.source, 'aave-oracle');
  assert.equal(body.event.chain, 'ethereum');
  assert.equal(body.event.block, '26720004');
  assert.equal(body.event.prices[0].asset, ASSET);
  assert.equal(body.event.prices[0].priceRaw, '156369927633');
});

test('price route: action fields are refused and never accepted', async () => {
  for (const field of ['action', 'send', 'sign', 'calldata', 'tx', 'privateKey', 'approve', 'allowance']) {
    const res = await priceWebhook(post({ ...EVENT, [field]: 'x' }, { authorization: `Bearer ${TOKEN}` }), ENV);
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.code, 'action_refused');
    assert.match(body.error, /reports prices only/);
  }
  const nested = await priceWebhook(
    post({ ...EVENT, prices: [{ ...EVENT.prices[0], tx: '0xabc' }] }, { authorization: `Bearer ${TOKEN}` }),
    ENV,
  );
  assert.equal(nested.status, 400);
  assert.equal((await nested.json()).code, 'action_refused');
});

test('price route: zero price is refused, never treated as zero', async () => {
  const res = await priceWebhook(
    post({ ...EVENT, prices: [{ asset: ASSET, priceRaw: '0' }] }, { authorization: `Bearer ${TOKEN}` }),
    ENV,
  );
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.code, 'zero_price');
  assert.match(body.error, /never zero/);
});

test('price route: bad source, chain, block, time, prices and JSON are each refused loudly', async () => {
  const auth = { authorization: `Bearer ${TOKEN}` };
  const cases = [
    [{ ...EVENT, source: 'rumor' }, 'bad_source'],
    [{ ...EVENT, chain: 'bad chain!' }, 'bad_chain'],
    [{ ...EVENT, block: '-1' }, 'bad_block'],
    [{ ...EVENT, readAtUtc: 'yesterday' }, 'bad_time'],
    [{ ...EVENT, prices: [] }, 'bad_prices'],
    [{ ...EVENT, prices: [{ asset: 'not-an-address', priceRaw: '1' }] }, 'bad_prices'],
    [{ ...EVENT, prices: [{ asset: ASSET, priceRaw: '1.5' }] }, 'bad_prices'],
    [{ ...EVENT, prices: [{ asset: ASSET, priceRaw: '1', decimals: 99 }] }, 'bad_prices'],
  ];
  for (const [body, code] of cases) {
    const res = await priceWebhook(post(body, auth), ENV);
    assert.equal(res.status, 400, `expected 400 for ${code}`);
    assert.equal((await res.json()).code, code);
  }
  const badJson = await priceWebhook(post('not-json', auth), ENV);
  assert.equal(badJson.status, 400);
  assert.equal((await badJson.json()).code, 'not_json');
  const notObject = await priceWebhook(post(['x'], auth), ENV);
  assert.equal(notObject.status, 400);
  assert.equal((await notObject.json()).code, 'not_object');
});

test('price validator: returns the normalized event without any write or action capability', () => {
  const parsed = readPriceBody(EVENT);
  assert.equal(parsed.error, undefined);
  assert.equal(parsed.event.prices.length, 1);
  assert.equal(typeof priceWebhook, 'function');
});
