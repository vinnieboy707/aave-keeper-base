// PURPOSE: Test file that checks opportunity queue.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_OPPORTUNITY_CATALOG,
  advanceOpportunity,
  emptyOpportunityQueue,
  enqueueOpportunity,
  parseOpportunityQueue,
  queueFromRadarAlerts,
  queueHead,
  serializeOpportunityQueue,
  setFirstPriceBlock,
} from '../src/opportunity-queue.js';

test('a matched opportunity joins one queue, names venue and flash lender, and is tracked to done', () => {
  let queue = emptyOpportunityQueue(100);
  queue = enqueueOpportunity(queue, {
    id: 'liq:eth:0xabc',
    kind: 'liquidation',
    chain: 'ethereum',
    subject: '0xabc',
    rule: 'liquidation_below_line',
    venue: 'aave-v3',
    flashLender: 'balancer-v2-vault',
    nowMs: 100,
  }).queue;
  assert.equal(queue.items.length, 1);
  const head = queueHead(queue);
  assert.equal(head?.venue, 'aave-v3');
  assert.equal(head?.venueMatch, 'MATCHED');
  assert.equal(head?.flashLender, 'balancer-v2-vault');
  assert.equal(head?.flashLenderMatch, 'MATCHED');
  assert.equal(head?.flashFeeBps, 0);
  assert.equal(head?.trueNetReady, true);
  assert.equal(head?.status, 'queued');

  queue = advanceOpportunity(queue, 'liq:eth:0xabc', 'executing', 'double tap started', 200).queue;
  assert.equal(queueHead(queue), undefined, 'an executing item is not a second head');
  queue = advanceOpportunity(queue, 'liq:eth:0xabc', 'done', 'repayment and profit verified', 300).queue;
  const done = queue.items[0];
  assert.equal(done?.status, 'done');
  assert.deepEqual(done?.history.map((entry) => entry.status), ['queued', 'executing', 'done']);
  assert.match(serializeOpportunityQueue(queue), /opportunity-queue\/v1/);
  assert.deepEqual(parseOpportunityQueue(serializeOpportunityQueue(queue)), queue);
});

test('a chain/venue or chain/lender mismatch stays in the queue as UNMATCHED with the reason, never dropped', () => {
  let queue = emptyOpportunityQueue(100);
  const wrongVenue = enqueueOpportunity(queue, {
    id: 'route:arb:aerodrome',
    kind: 'swap_route',
    chain: 'arbitrum',
    subject: 'WETH/USDC',
    rule: 'route_net_positive',
    venue: 'aerodrome',
    flashLender: 'balancer-v2-vault',
    nowMs: 100,
  });
  assert.equal(wrongVenue.item.status, 'unmatched');
  assert.equal(wrongVenue.item.venueMatch, 'UNMATCHED');
  assert.match(wrongVenue.item.reason, /aerodrome does not cover arbitrum/);
  assert.equal(queueHead(wrongVenue.queue), undefined, 'an unmatched item cannot be queue head');
  queue = wrongVenue.queue;

  const wrongLender = enqueueOpportunity(queue, {
    id: 'route:base:dodo',
    kind: 'swap_route',
    chain: 'base',
    subject: 'WETH/USDC',
    rule: 'route_net_positive',
    venue: 'uniswap-v3',
    flashLender: 'dodo',
    nowMs: 101,
  });
  assert.equal(wrongLender.item.status, 'unmatched');
  assert.match(wrongLender.item.reason, /not approved/);
  assert.equal(wrongLender.queue.items.length, 2, 'unmatched rows stay in the queue');
});

test('a lender with an UNKNOWN fee matches as a lender but trueNetReady is false, never a zero fee', () => {
  const { item } = enqueueOpportunity(emptyOpportunityQueue(1), {
    id: 'route:base:unknown-fee',
    kind: 'swap_route',
    chain: 'base',
    subject: 'WETH/USDC',
    rule: 'route_net_positive',
    venue: 'uniswap-v3',
    flashLender: 'aave-v3-pool',
    nowMs: 1,
  });
  assert.equal(item.venueMatch, 'MATCHED');
  assert.equal(item.flashLenderMatch, 'MATCHED');
  assert.equal(item.flashFeeBps, null);
  assert.equal(item.trueNetReady, false);
  assert.match(item.reason, /fee UNKNOWN/);
});

test('the first price block is stored once on the item and recorded in its history', () => {
  const queue = enqueueOpportunity(emptyOpportunityQueue(1), {
    id: 'liq:base:0xabc',
    kind: 'liquidation',
    chain: 'base',
    subject: '0xabc',
    rule: 'liquidation_below_line',
    nowMs: 1,
  }).queue;
  const updated = setFirstPriceBlock(queue, 'liq:base:0xabc', '12345', 2);
  assert.equal(updated.items[0]?.firstPriceBlock, '12345');
  assert.match(updated.items[0]?.history.at(-1)?.note ?? '', /block 12345/);
});

test('radar alerts enter the queue deduped, only liquidation and route rules, with venue and lender matched', () => {
  let queue = emptyOpportunityQueue(1);
  queue = queueFromRadarAlerts(queue, [
    { rule: 'liquidation_near_line_first_time', chain: 'ethereum', subject: '0xabc', numbers: {}, readAtPt: '2026-12-27 01:00:00 PST' },
    { rule: 'oracle_market_gap', chain: 'ethereum', subject: 'WETH', numbers: {}, readAtPt: '2026-12-27 01:00:00 PST' },
    { rule: 'route_net_positive', chain: 'base', subject: 'WETH/USDC', numbers: { asset: '0x4200000000000000000000000000000000000006' }, readAtPt: '2026-12-27 01:00:00 PST' },
  ], 123);
  assert.equal(queue.items.length, 2);
  const liq = queue.items.find((item) => item.kind === 'liquidation');
  assert.equal(liq?.venue, 'aave-v3');
  assert.equal(liq?.flashLender, 'balancer-v2-vault');
  assert.equal(liq?.status, 'queued');
  const route = queue.items.find((item) => item.kind === 'swap_route');
  assert.equal(route?.venue, 'uniswap-v3');
  assert.equal(route?.legs[0]?.asset, '0x4200000000000000000000000000000000000006');
  const again = queueFromRadarAlerts(queue, [
    { rule: 'liquidation_near_line_first_time', chain: 'ethereum', subject: '0xabc', numbers: {}, readAtPt: '2026-12-27 01:00:00 PST' },
  ], 124);
  assert.equal(again.items.length, 2, 'the same alert on the same day is not queued twice');
  assert.equal(DEFAULT_OPPORTUNITY_CATALOG.lenders[1]?.feeBps, 0);
});
