// PURPOSE: Test file that checks script socket schemes.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { feedTransportKind } from '../scripts/feed.js';
import { watchSocketUrl } from '../scripts/watch.js';
import { socketUrlRefusal } from '../src/triggers.js';

test('feed treats an uppercase WS scheme as a websocket', () => {
  assert.equal(feedTransportKind('WSS://base.example/key'), 'ws');
  assert.equal(feedTransportKind('wss://base.example/key'), 'ws');
  assert.equal(feedTransportKind('WS://base.example/key'), 'ws');
  assert.equal(feedTransportKind('HTTPS://base.example/key'), 'http');
  assert.equal(feedTransportKind('https://base.example/key'), 'http');
});

test('watch refuses a non-websocket env URL and falls back to polling', () => {
  const bad = watchSocketUrl('HTTPS://base.example/key');
  assert.equal(bad.url, undefined);
  assert.match(bad.refusal ?? '', /is not a websocket scheme/);
  assert.equal(socketUrlRefusal('HTTPS://base.example/key'), bad.refusal, 'watch uses the shared socket scheme refusal');
  const good = watchSocketUrl('WSS://base.example/key');
  assert.equal(good.url, 'WSS://base.example/key');
  assert.equal(good.refusal, undefined);
  assert.deepEqual(watchSocketUrl(undefined), { url: undefined, refusal: undefined });
});
