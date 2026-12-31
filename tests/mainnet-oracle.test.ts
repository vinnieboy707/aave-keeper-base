// PURPOSE: Test file that checks mainnet oracle.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  CHAINLINK_HEARTBEATS,
  CHAINLINK_DIRECTORY_READ_AT_PT,
  CHAINLINK_REFERENCE_DIRECTORY,
  heartbeatFor,
  heartbeatFromDirectory,
  indexChainlinkDirectory,
  readChainlinkDirectory,
  chainlinkAgeSeconds,
  chainlinkStale,
  chainlinkDeviationBps,
  heldAssetsFromReserveData,
  classifyFeed,
  oracleFeedFlag,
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

test('m335 directory heartbeats resolve CRV, SNX, ENS, 1INCH and USDtb and stop them showing UNKNOWN', () => {
  const expected: readonly [string, number][] = [
    ['0xcd627aa160a6fa45eb793d19ef54f5062f20f33f', 1],
    ['0xdc3ea94cd0ac27d9a86c180091e7f78c683d3699', 1],
    ['0x5c00128d4d1c2f4f652c267d7bcdd7ac99c16e16', 2],
    ['0xc929ad75b72593967de83e7f7cda0493458261d9', 1],
    ['0x66704dad467a7ca508b3be15865d9b9f3e186c90', 0.5],
  ];
  for (const [feed, threshold] of expected) {
    const hb = heartbeatFor(feed);
    assert.equal(hb.seconds, 86400);
    assert.equal(hb.thresholdPercent, threshold);
    assert.match(hb.source, /2026-12-24 06:48:19 PST/);
  }
  // m330 S1 read: CRV/USD age 29,334 s, below the 86,400 s directory heartbeat.
  const crv = classifyFeed({
    readOk: true,
    updatedAt: 70666n,
    nowSeconds: 100000,
    feed: '0xCd627aA160A6fA45Eb793D19Ef54f5062F20f33f',
    aavePrice8: 100000000n,
    answer: 100000000n,
    decimals: 8,
  });
  assert.equal(crv.status, 'OK');
  assert.equal(crv.stale, false);
  assert.equal(crv.ageSeconds, 29334);
  assert.match(CHAINLINK_DIRECTORY_READ_AT_PT, /PST$/);
});

test('classifyFeed falls back to a directory row only when the static heartbeat is missing', () => {
  const feed = '0x0000000000000000000000000000000000000002';
  const directory = [{ proxyAddress: feed, name: 'FAKE / USD', heartbeat: 120, threshold: 1 }];
  const fromDirectory = heartbeatFromDirectory(directory, feed, '2026-12-24 06:48:19 PST');
  assert.equal(fromDirectory.seconds, 120);
  assert.equal(fromDirectory.thresholdPercent, 1);
  assert.match(fromDirectory.source, /FAKE \/ USD/);
  assert.match(fromDirectory.source, /2026-12-24 06:48:19 PST/);
  assert.equal(heartbeatFromDirectory(directory, '0x0000000000000000000000000000000000000003').seconds, null);
  assert.equal(heartbeatFromDirectory(null, feed).seconds, null);

  const stale = classifyFeed({
    readOk: true,
    updatedAt: 100n,
    nowSeconds: 500,
    feed,
    aavePrice8: 100000000n,
    answer: 100000000n,
    decimals: 8,
    directory,
  });
  assert.equal(stale.status, 'STALE');
  assert.equal(stale.heartbeatSeconds, 120);
  const fresh = classifyFeed({
    readOk: true,
    updatedAt: 100n,
    nowSeconds: 200,
    feed,
    aavePrice8: 100000000n,
    answer: 100000000n,
    decimals: 8,
    directory,
  });
  assert.equal(fresh.status, 'OK');
  const unknown = classifyFeed({
    readOk: true,
    updatedAt: 100n,
    nowSeconds: 200,
    feed,
    aavePrice8: 100000000n,
    answer: 100000000n,
    decimals: 8,
  });
  assert.equal(unknown.status, 'UNKNOWN');
});

test('oracleFeedFlag turns STALE, DEVIATING, FAILED and UNKNOWN into plain flag rows with one fix each', () => {
  const stale = oracleFeedFlag({ feed: '0x5424384b256154046e9667ddfaaa5e550145215e', status: 'STALE', ageSeconds: 4000, heartbeatSeconds: 3600 });
  assert.equal(stale.flag, 'STALE');
  assert.equal(stale.level, 'error');
  assert.match(stale.message, /above the sourced heartbeat 3600 s/);
  assert.match(stale.fix ?? '', /do not value collateral from a stale feed/);

  const deviating = oracleFeedFlag({ feed: '0x5424384b256154046e9667ddfaaa5e550145215e', status: 'DEVIATING', deviationBps: 100, thresholdPercent: 0.5 });
  assert.equal(deviating.flag, 'DEVIATING');
  assert.equal(deviating.level, 'warn');
  assert.match(deviating.fix ?? '', /re-quote the pool mid/);

  const failed = oracleFeedFlag({ feed: '0x5424384b256154046e9667ddfaaa5e550145215e', status: 'FAILED', error: 'latestRoundData reverted' });
  assert.equal(failed.flag, 'FAILED');
  assert.match(failed.message, /latestRoundData reverted/);
  assert.match(failed.fix ?? '', /read the adapter rate or underlying feed/);
  assert.match(failed.message, /never zero/);

  const unknown = oracleFeedFlag({ feed: '0x0000000000000000000000000000000000000009', status: 'UNKNOWN' });
  assert.equal(unknown.flag, 'UNKNOWN');
  assert.equal(unknown.level, 'warn');
  assert.match(unknown.fix ?? '', /Chainlink reference data directory/);

  const ok = oracleFeedFlag({ feed: '0x5424384b256154046e9667ddfaaa5e550145215e', status: 'OK', ageSeconds: 60, deviationBps: 2, heartbeatSeconds: 3600 });
  assert.equal(ok.flag, 'OK');
  assert.equal(ok.fix, null);
});

test('one directory read resolves every Chainlink feed and one index serves all lookups', async () => {
  const feeds = [
    { proxyAddress: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', name: 'AAA / USD', heartbeat: 120, threshold: 0.5 },
    { proxyAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', name: 'BBB / USD', heartbeat: '3600', threshold: '1' },
    { proxyAddress: '0xcccccccccccccccccccccccccccccccccccccccc', name: 'NO HB / USD', heartbeat: 0, threshold: 1 },
  ];
  const calls: string[] = [];
  const read = await readChainlinkDirectory({
    fetchImpl: async (url, init) => {
      calls.push(String(url));
      assert.equal(new Headers(init?.headers).get('accept'), 'application/json');
      return new Response(JSON.stringify(feeds), { status: 200 });
    },
    now: () => new Date('2026-12-27T09:30:00.000Z'),
  });
  assert.equal(calls.length, 1, 'one directory read for all feeds');
  assert.equal(calls[0], CHAINLINK_REFERENCE_DIRECTORY);
  assert.equal(read.ok, true);
  assert.equal(read.rows.length, 3);
  assert.equal(read.readAtPt, '2026-12-27 01:30:00 PST');
  assert.deepEqual(Object.keys(read.index).sort(), [
    '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    '0xcccccccccccccccccccccccccccccccccccccccc',
  ]);
  assert.equal(read.index['0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa']?.heartbeatSeconds, 120);
  assert.equal(read.index['0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb']?.thresholdPercent, 1);
  assert.equal(read.index['0xcccccccccccccccccccccccccccccccccccccccc']?.heartbeatSeconds, null);
  const hb = heartbeatFromDirectory(read.index, '0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', read.readAtPt);
  assert.equal(hb.seconds, 120);
  assert.equal(hb.thresholdPercent, 0.5);
  assert.match(hb.source, /AAA \/ USD/);
  assert.match(hb.source, /2026-12-27 01:30:00 PST/);
  const fromIndex = classifyFeed({
    readOk: true,
    updatedAt: 1n,
    nowSeconds: 50,
    feed: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    aavePrice8: 100000000n,
    answer: 100000000n,
    decimals: 8,
    directory: read.index,
    directoryReadAtPt: read.readAtPt,
  });
  assert.equal(fromIndex.status, 'OK');
  assert.equal(fromIndex.heartbeatSeconds, 120);
  const absent = heartbeatFromDirectory(read.index, '0xdddddddddddddddddddddddddddddddddddddddd', read.readAtPt);
  assert.equal(absent.seconds, null);
  assert.match(absent.source, /absent/);
  assert.deepEqual(indexChainlinkDirectory([null, {}, { proxyAddress: 'not-an-address', heartbeat: 60 }]), {});
});

test('a failed Chainlink directory read is named and never guessed', async () => {
  const http = await readChainlinkDirectory({
    fetchImpl: async () => new Response('no', { status: 503 }),
    now: () => new Date('2026-12-27T09:30:00.000Z'),
  });
  assert.equal(http.ok, false);
  assert.match(http.error ?? '', /HTTP 503/);
  assert.deepEqual(http.index, {});
  assert.equal(heartbeatFromDirectory(http.index, '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa').seconds, null);
  const thrown = await readChainlinkDirectory({
    fetchImpl: async () => {
      throw new Error('connect failed');
    },
  });
  assert.equal(thrown.ok, false);
  assert.match(thrown.error ?? '', /request failed: connect failed/);
  const badJson = await readChainlinkDirectory({ fetchImpl: async () => new Response('not json', { status: 200 }) });
  assert.equal(badJson.ok, false);
  assert.match(badJson.error ?? '', /not JSON/);
  const notList = await readChainlinkDirectory({
    fetchImpl: async () => new Response(JSON.stringify({ a: 1 }), { status: 200 }),
  });
  assert.equal(notList.ok, false);
  assert.match(notList.error ?? '', /not a list of feeds/);
});

test('liquidation-watch reads the Chainlink directory once and passes it to every feed classification', () => {
  const source = readFileSync('scripts/liquidation-watch.mjs', 'utf8');
  assert.equal((source.match(/readChainlinkDirectory\(/g) ?? []).length, 1);
  assert.match(source, /directory: chainlinkDirectory\.index/);
  assert.match(source, /directoryReadAtPt: chainlinkDirectory\.readAtPt/);
});

test('oracleFeedFlag marks UNKNOWN non-collateral feeds as UNKNOWN_NOT_COLLATERAL, not STALE or FAILED', () => {
  const row = { asset: 'USDtb', feed: '0x00000000000000000000000000000000000000aa', status: 'UNKNOWN', ageSeconds: 126, deviationBps: 0 };
  const flag = oracleFeedFlag(row, { collateral: false });
  assert.equal(flag.flag, 'UNKNOWN_NOT_COLLATERAL');
  assert.equal(flag.level, 'info');
  assert.equal(flag.collateral, false);
  assert.match(flag.message, /not collateral/);
  assert.match(flag.message, /cannot be seized as collateral/);
  assert.match(flag.fix ?? '', /record the issuer heartbeat/);
  const collateral = oracleFeedFlag(row, { collateral: true });
  assert.equal(collateral.flag, 'UNKNOWN');
  assert.equal(collateral.level, 'warn');
});
