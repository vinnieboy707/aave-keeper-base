import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CHAINLINK_HEARTBEATS,
  heartbeatFor,
  chainlinkAgeSeconds,
  chainlinkStale,
  chainlinkDeviationBps,
  heldAssetsFromReserveData,
  classifyFeed,
} from '../src/mainnet-oracle.mjs';

test('heartbeatFor returns sourced values only and UNKNOWN otherwise', () => {
  const sourced = heartbeatFor('0x5424384B256154046E9667dDFaaa5e550145215e');
  assert.equal(sourced.seconds, 3600);
  assert.equal(sourced.thresholdPercent, 0.5);
  assert.match(sourced.source, /Chainlink reference data directory/);
  const unknown = heartbeatFor('0x0000000000000000000000000000000000000001');
  assert.equal(unknown.seconds, null);
  assert.equal(unknown.thresholdPercent, null);
  assert.match(unknown.source, /UNKNOWN/);
});

test('chainlinkStale is null for an unsourced heartbeat, never a guess', () => {
  assert.equal(chainlinkStale(100, null), null);
  assert.equal(chainlinkStale(100, 0), null);
  assert.equal(chainlinkStale(3601, 3600), true);
  assert.equal(chainlinkStale(100, 3600), false);
  assert.equal(chainlinkStale(10000, 3600), true);
});

test('a stale feed is never recorded as fresh', () => {
  const result = classifyFeed({
    readOk: true,
    updatedAt: 100n,
    nowSeconds: 10000,
    feed: '0x5424384B256154046E9667dDFaaa5e550145215e',
    aavePrice8: 100000000n,
    answer: 100000000n,
    decimals: 8,
  });
  assert.equal(result.status, 'STALE');
  assert.equal(result.stale, true);
});

test('an unknown heartbeat is recorded as UNKNOWN, not fresh', () => {
  const result = classifyFeed({
    readOk: true,
    updatedAt: 100n,
    nowSeconds: 200,
    feed: '0x0000000000000000000000000000000000000001',
    aavePrice8: 100000000n,
    answer: 100000000n,
    decimals: 8,
  });
  assert.equal(result.status, 'UNKNOWN');
  assert.equal(result.stale, null);
});

test('a failed feed is FAILED and never zero', () => {
  const result = classifyFeed({
    readOk: false,
    error: 'latestRoundData reverted',
    updatedAt: 0n,
    nowSeconds: 1000,
    feed: '0x0000000000000000000000000000000000000001',
    aavePrice8: 100000000n,
    answer: 0n,
    decimals: 8,
  });
  assert.equal(result.status, 'FAILED');
  assert.equal(result.stale, true);
  assert.equal(result.chainlinkPrice, undefined);
  assert.match(result.error || '', /reverted/);
});

test('deviation above the sourced threshold is DEVIATING', () => {
  const result = classifyFeed({
    readOk: true,
    updatedAt: 999n,
    nowSeconds: 1000,
    feed: '0x5424384B256154046E9667dDFaaa5e550145215e',
    aavePrice8: 100000000n,
    answer: 101000000n,
    decimals: 8,
  });
  assert.equal(result.status, 'DEVIATING');
  assert.equal(result.deviationBps, 100);
});

test('chainlinkDeviationBps scales decimals and rejects non-positive prices', () => {
  assert.equal(chainlinkDeviationBps(100000000n, 100000000n, 8), 0);
  assert.equal(chainlinkDeviationBps(100000000n, 1000000000000000000n, 18), 0);
  assert.throws(() => chainlinkDeviationBps(0n, 1n, 8), /positive/);
  assert.throws(() => chainlinkDeviationBps(1n, 0n, 8), /positive/);
});

test('heldAssetsFromReserveData keeps only assets with collateral or debt', () => {
  const reserves = ['0xaaa', '0xbbb', '0xccc'];
  const results = [
    { status: 'success', result: [1n, 0n, 0n] },
    { status: 'success', result: [0n, 0n, 0n] },
    { status: 'failure', result: null },
  ];
  assert.deepEqual(heldAssetsFromReserveData(reserves, results), ['0xaaa']);
});

test('chainlinkAgeSeconds subtracts updatedAt from now', () => {
  assert.equal(chainlinkAgeSeconds(100n, 200), 100);
  assert.equal(chainlinkAgeSeconds(200n, 100), -100);
});

test('no heartbeat is guessed for unsourced feeds', () => {
  assert.equal(Object.prototype.hasOwnProperty.call(CHAINLINK_HEARTBEATS, '0x0000000000000000000000000000000000000001'), false);
});
