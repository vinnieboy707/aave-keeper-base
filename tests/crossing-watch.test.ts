// PURPOSE: Test file that checks crossing watch.test for aave-keeper-base.
/**
 * m293 crossing watch: offline tests for src/crossing-watch.ts.
 *
 * Rules proven here:
 *   1. a NEAR LINE row and its stdout alert need two agreeing reads; a
 *      disagreeing or failed pair is UNVERIFIED or FAILED and never alerts;
 *   2. a 30-day rate with no recorded windows is NO DATA (rate null), never
 *      zero percent; zero percent is only reported when windows were counted;
 *   3. hourly windows count only valid consecutive samples 55-65 minutes
 *      apart, the fall threshold is 0.005, and a missing sample breaks windows;
 *   4. the short list keeps accounts with a measured fall and fills debt,
 *      health and one-send bonus from verified current reads;
 *   5. the report states block, hosts and California read time, shows NO DATA
 *      rows and lists alerts and the short list; no send or key path exists;
 *   6. the hourly crossing watch systemd timer and documented command stay
 *      pinned, and the history file grows by one sample per run with no
 *      duplicate or clobbered sample.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  appendHourlySample,
  buildCrossingWatch,
  countHourlyWindows,
  crossingRate,
  FALL_THRESHOLD,
  HISTORY_WINDOWS,
  isUsableHealth,
  NEAR_LINE_HEALTH,
  nearLineAlert,
  renderCrossingRateMarkdown,
  WINDOW_MS,
  writeHourlySamplesFile,
  type CrossingWatchReport,
  type CrossingWatchResult,
  type HistoryFile,
  type HistorySample,
  type WatchAccountInput,
} from '../src/crossing-watch.js';
import type { HealthRead } from '../src/reliquidation-focus.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');

const HOST_A = 'https://eth.drpc.org';
const HOST_B = 'https://ethereum-rpc.publicnode.com';
const HOST_C = 'https://mainnet.gateway.tenderly.co';
const A = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const B = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const C = '0xcccccccccccccccccccccccccccccccccccccccc';
const D = '0xdddddddddddddddddddddddddddddddddddddddd';
const E = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
const T0 = Date.parse('2026-11-22T14:00:00.000Z');
const HOUR = 3_600_000;

function sample(hours: number, healthFactor: number | null, block: number | null = 1): HistorySample {
  return { block, timestampMs: T0 + Math.round(hours * HOUR), healthFactor };
}

function readA(healthFactor: number | null, debtUsd: number | null = 10_000_000, error?: string): HealthRead {
  return {
    host: HOST_A,
    method: 'multicall3-aggregate3',
    healthFactor,
    debtUsd: healthFactor === null ? null : debtUsd,
    ...(error === undefined ? {} : { error }),
  };
}

function readB(healthFactor: number | null, debtUsd: number | null = 10_000_000, error?: string): HealthRead {
  return {
    host: HOST_B,
    method: 'direct-eth-call',
    healthFactor,
    debtUsd: healthFactor === null ? null : debtUsd,
    ...(error === undefined ? {} : { error }),
  };
}

function account(rank: number, address: string, healthFactor: number, debtUsd: number, history: HistorySample[] = []): WatchAccountInput {
  return { rank, address, history, readA: readA(healthFactor, debtUsd), readB: readB(healthFactor, debtUsd) };
}

function reportFor(result: CrossingWatchResult): CrossingWatchReport {
  return {
    title: 'Test crossing rate report',
    focusDoc: 'docs/aave/RELIQUIDATION-FOCUS-2026-12-22.md',
    focusBlock: 26_686_469,
    focusReadTimeLa: '2026-12-22 06:14:39 PST',
    focusRows: 25,
    headBlock: 26_690_000,
    headBlockHash: '0xdeadbeef',
    headBlockTimeLa: '2026-12-22 08:00:00 PST',
    headBlockTimeUtc: '2026-12-22T16:00:00.000Z',
    headBlockHost: HOST_A,
    readTimeLa: '2026-12-22 08:00:05 PST',
    readTimeUtc: '2026-12-22T16:00:05.000Z',
    historyStartUtc: '2026-11-22T16:00:00.000Z',
    historyEndUtc: '2026-12-22T16:00:00.000Z',
    historyStartLa: '2026-11-22 08:00:00 PST',
    historyEndLa: '2026-12-22 08:00:00 PST',
    historyHours: 720,
    historyHosts: [HOST_A, HOST_C],
    historyMethod: 'Multicall3 aggregate3 of 25 getUserAccountData calls per hourly block, viem decode',
    historyDataFile: 'data/discovery/crossing-history-2026-12-22.json',
    historySamplesExpected: 18_025,
    historySamplesRecorded: 18_000,
    historySamplesValid: 17_990,
    historyUnusableSamples: 10,
    historyFailures: [],
    methodA: { host: HOST_A, method: 'Multicall3 aggregate3, viem decode', call: 'one eth_call' },
    methodB: { host: HOST_B, method: 'direct eth_call, raw word decode', call: 'one eth_call per account' },
    failures: [],
    result,
  };
}

test('a NEAR LINE row needs two agreeing reads', () => {
  assert.equal(NEAR_LINE_HEALTH, 1.02);
  const accounts: WatchAccountInput[] = [
    account(1, A, 1.019, 10_000_000),
    { rank: 2, address: B, history: [], readA: readA(1.019), readB: readB(1.021) },
    { rank: 3, address: C, history: [], readA: readA(1.019), readB: null },
    account(4, D, 1.02, 10_000_000),
    { rank: 5, address: E, history: [], readA: readA(1.019), readB: readB(1.0195) },
  ];
  const result = buildCrossingWatch(accounts);
  assert.equal(result.rows.length, 5);

  const near = result.rows[0];
  assert.ok(near);
  assert.equal(near.status, 'VERIFIED');
  assert.equal(near.nearLine, true);
  assert.ok(near.alert !== null);
  assert.equal(near.alert.startsWith('NEAR LINE '), true);
  assert.ok(near.alert.includes(A));
  assert.ok(near.alert.includes('health 1.019000'));
  assert.ok(near.alert.includes('$10,000,000.00'));
  assert.ok(near.alert.includes('$250,000.00 (one send)'));

  // Disagreeing reads (gap 0.002 > 0.001): UNVERIFIED, no health, no bonus, no alert.
  const unverified = result.rows[1];
  assert.ok(unverified);
  assert.equal(unverified.status, 'UNVERIFIED');
  assert.equal(unverified.healthNow, null);
  assert.equal(unverified.debtUsd, null);
  assert.equal(unverified.expectedBonusUsd, null);
  assert.equal(unverified.nearLine, false);
  assert.equal(unverified.alert, null);

  // Failed second read: FAILED, no alert even though read A is below 1.02.
  const failed = result.rows[2];
  assert.ok(failed);
  assert.equal(failed.status, 'FAILED');
  assert.equal(failed.nearLine, false);
  assert.equal(failed.alert, null);

  // Health exactly 1.02 is not below 1.02.
  const edge = result.rows[3];
  assert.ok(edge);
  assert.equal(edge.nearLine, false);
  assert.equal(edge.alert, null);

  // Reads 0.0005 apart agree; the alert carries read A's 1.019, never the 1.01925 average.
  const close = result.rows[4];
  assert.ok(close);
  assert.equal(close.status, 'VERIFIED');
  assert.equal(close.healthNow, 1.019);
  assert.equal(close.nearLine, true);
  assert.ok(close.alert !== null && close.alert.includes('health 1.019000'));
  assert.equal(close.alert?.includes('1.019250'), false);

  assert.deepEqual(result.nearLine.map((row) => row.address), [A, E]);
  assert.equal(result.counts.nearLine, 2);
  assert.equal(result.rows.filter((row) => row.alert !== null).length, 2);
  assert.equal(result.counts.notVerified, 2);
});

test('only a verified sample below 1.02 gets the NEAR LINE flag; a sample above 1.02 does not', () => {
  const below = account(1, A, 1.019, 10_000_000);
  const above = account(2, B, 1.05, 10_000_000);
  const result = buildCrossingWatch([below, above]);

  const belowRow = result.rows[0];
  assert.ok(belowRow);
  assert.equal(belowRow.status, 'VERIFIED');
  assert.equal(belowRow.healthNow, 1.019);
  assert.equal(belowRow.nearLine, true);
  assert.ok(belowRow.alert !== null);
  assert.ok(belowRow.alert.startsWith(`NEAR LINE ${A} `));

  const aboveRow = result.rows[1];
  assert.ok(aboveRow);
  assert.equal(aboveRow.status, 'VERIFIED');
  assert.equal(aboveRow.healthNow, 1.05);
  assert.equal(aboveRow.nearLine, false);
  assert.equal(aboveRow.alert, null);

  assert.deepEqual(result.nearLine.map((row) => row.address), [A]);
  assert.equal(result.counts.nearLine, 1);
  assert.equal(result.rows.filter((row) => row.alert !== null).length, 1);
});

test('a 30-day rate with no recorded windows is reported as NO DATA and never as zero percent', () => {
  const empty = crossingRate([]);
  assert.equal(empty.status, 'NO DATA');
  assert.equal(empty.windowsCounted, 0);
  assert.equal(empty.fallWindows, 0);
  assert.equal(empty.ratePct, null);
  assert.equal(empty.biggestFall, null);
  assert.equal(empty.expectedWindows, HISTORY_WINDOWS);
  assert.ok(empty.reason !== null && empty.reason.includes('no recorded history samples'));

  const one = crossingRate([sample(0, 1.05)]);
  assert.equal(one.status, 'NO DATA');
  assert.equal(one.ratePct, null);
  assert.equal(one.validSamples, 1);

  const failedSamples = crossingRate([sample(0, null), sample(1, null), sample(2, null)]);
  assert.equal(failedSamples.status, 'NO DATA');
  assert.equal(failedSamples.ratePct, null);
  assert.equal(failedSamples.validSamples, 0);
  assert.equal(failedSamples.samples, 3);

  // Two valid samples only 5 minutes apart are not a 1-hour window.
  const tooClose: HistorySample[] = [
    { block: 1, timestampMs: T0, healthFactor: 1.05 },
    { block: 2, timestampMs: T0 + 5 * 60_000, healthFactor: 1.0 },
  ];
  const close = crossingRate(tooClose);
  assert.equal(close.status, 'NO DATA');
  assert.equal(close.windowsCounted, 0);
  assert.equal(close.ratePct, null);

  // A missing sample is not zero: a huge Aave "no debt" health factor is unusable too.
  assert.equal(isUsableHealth(null), false);
  assert.equal(isUsableHealth(1e50), false);
  const noDebt = crossingRate([sample(0, 1.05), sample(1, 1e50)]);
  assert.equal(noDebt.status, 'NO DATA');
  assert.equal(noDebt.ratePct, null);

  const result = buildCrossingWatch([account(1, A, 1.05, 1_000_000, []), account(2, B, 1.06, 1_000_000, [sample(0, 1.05), sample(1, 1.06)])]);
  const noDataRow = result.rows[0];
  assert.ok(noDataRow);
  assert.equal(noDataRow.rateStatus, 'NO DATA');
  assert.equal(noDataRow.ratePct, null);
  assert.equal(noDataRow.windowsCounted, 0);
  assert.equal(noDataRow.shortList, false);
  assert.equal(result.counts.noData, 1);
  assert.equal(result.counts.withData, 1);
  const doc = renderCrossingRateMarkdown(reportFor(result));
  const rateSection = doc.split('## 30-day crossing rate')[1]?.split('\n## ')[0] ?? '';
  const noDataLine = rateSection.split('\n').find((line) => line.includes(`\`${A}\``)) ?? '';
  assert.ok(noDataLine.includes('NO DATA'));
  assert.equal(noDataLine.includes('0.00%'), false);
  assert.equal(noDataLine.includes('0%'), false);
  const okLine = rateSection.split('\n').find((line) => line.includes(`\`${B}\``)) ?? '';
  assert.ok(okLine.includes('0.00%'));

  // Zero percent is reported only when windows were counted and none of them fell by 0.005.
  const flat = crossingRate([sample(0, 1.05), sample(1, 1.06)]);
  assert.equal(flat.status, 'OK');
  assert.equal(flat.windowsCounted, 1);
  assert.equal(flat.fallWindows, 0);
  assert.equal(flat.ratePct, 0);
  assert.ok(flat.biggestFall !== null && Math.abs(flat.biggestFall + 0.01) < 1e-12);
});

test('hourly windows count only valid consecutive samples 55-65 minutes apart and the threshold is 0.005', () => {
  assert.equal(FALL_THRESHOLD, 0.005);
  assert.equal(WINDOW_MS, 3_600_000);
  const at = (minutes: number, healthFactor: number | null): HistorySample => ({ block: 1, timestampMs: T0 + minutes * 60_000, healthFactor });
  assert.equal(countHourlyWindows([at(0, 1.05), at(55, 1.04)]).length, 1);
  assert.equal(countHourlyWindows([at(0, 1.05), at(65, 1.04)]).length, 1);
  assert.equal(countHourlyWindows([at(0, 1.05), at(54, 1.04)]).length, 0);
  assert.equal(countHourlyWindows([at(0, 1.05), at(66, 1.04)]).length, 0);

  const fellBoundary = countHourlyWindows([sample(0, 1.03), sample(1, 1.025)]);
  assert.equal(fellBoundary.length, 1);
  assert.equal(fellBoundary[0]?.fell, true);
  const fellBelow = countHourlyWindows([sample(0, 1.03), sample(1, 1.0251)]);
  assert.equal(fellBelow[0]?.fell, false);
  const bigFall = countHourlyWindows([sample(0, 1.03), sample(1, 1.02)]);
  assert.equal(bigFall[0]?.fell, true);
  assert.ok(bigFall[0] !== undefined && Math.abs(bigFall[0].fall - 0.01) < 1e-12);

  const series: HistorySample[] = [sample(0, 1.03), sample(1, 1.025), sample(2, 1.0201), sample(3, null), sample(4, 1.01), sample(5, 1.0)];
  const rate = crossingRate(series);
  assert.equal(rate.status, 'OK');
  assert.equal(rate.samples, 6);
  assert.equal(rate.validSamples, 5);
  assert.equal(rate.windowsCounted, 3);
  assert.equal(rate.fallWindows, 2);
  assert.ok(rate.ratePct !== null && Math.abs(rate.ratePct - (2 / 3) * 100) < 1e-9);
  assert.ok(rate.biggestFall !== null && Math.abs(rate.biggestFall - 0.01) < 1e-9);
  // Input order does not change the answer.
  const reversed = crossingRate([...series].reverse());
  assert.equal(reversed.windowsCounted, 3);
  assert.equal(reversed.fallWindows, 2);
});

test('the short list keeps accounts with a measured fall and fills debt, health and one-send bonus from verified current reads', () => {
  const accounts: WatchAccountInput[] = [
    { ...account(1, A, 1.019, 1_000_000), history: [sample(0, 1.05), sample(1, 1.03), sample(2, 1.0)] },
    { ...account(2, B, 1.05, 2_000_000), history: [sample(0, 1.02), sample(1, 1.03), sample(2, 1.02)] },
    { ...account(3, C, 1.06, 3_000_000), history: [sample(0, 1.03), sample(1, 1.035), sample(2, 1.04)] },
    { rank: 4, address: D, history: [sample(0, 1.05), sample(1, 1.04), sample(2, 1.045)], readA: readA(1.019, 500_000), readB: readB(1.03, 500_000) },
    { ...account(5, E, 1.05, 4_000_000), history: [] },
  ];
  const result = buildCrossingWatch(accounts);
  assert.deepEqual(result.shortList.map((row) => row.address), [A, B, D]);
  assert.equal(result.counts.shortList, 3);
  assert.equal(result.counts.accounts, 5);
  assert.equal(result.counts.nearLine, 1);
  assert.equal(result.counts.verified, 4);
  assert.equal(result.counts.notVerified, 1);

  const first = result.shortList[0];
  assert.ok(first);
  assert.equal(first.address, A);
  assert.equal(first.fallWindows, 2);
  assert.equal(first.windowsCounted, 2);
  assert.ok(first.biggestFall !== null && Math.abs(first.biggestFall - 0.03) < 1e-9);
  assert.equal(first.debtUsd, 1_000_000);
  assert.equal(first.healthNow, 1.019);
  assert.equal(first.expectedBonusUsd, 25_000);
  assert.equal(first.nominalBonusUsd, 50_000);
  assert.equal(first.nearLine, true);
  assert.ok(first.alert !== null && first.alert.includes('$25,000.00'));

  const second = result.shortList[1];
  assert.ok(second);
  assert.equal(second.address, B);
  assert.equal(second.fallWindows, 1);
  assert.ok(second.biggestFall !== null && Math.abs(second.biggestFall - 0.01) < 1e-9);
  assert.equal(second.expectedBonusUsd, 50_000);
  assert.equal(second.nearLine, false);
  assert.equal(second.alert, null);

  // D is short-listed by history but its current reads disagree, so no debt, health, bonus or alert.
  const unverified = result.shortList[2];
  assert.ok(unverified);
  assert.equal(unverified.address, D);
  assert.equal(unverified.status, 'UNVERIFIED');
  assert.equal(unverified.fallWindows, 1);
  assert.equal(unverified.debtUsd, null);
  assert.equal(unverified.healthNow, null);
  assert.equal(unverified.expectedBonusUsd, null);
  assert.equal(unverified.nominalBonusUsd, null);
  assert.equal(unverified.nearLine, false);
  assert.equal(unverified.alert, null);

  // C and E are not short-listed; E has NO DATA.
  assert.equal(result.rows[2]?.shortList, false);
  assert.equal(result.rows[4]?.rateStatus, 'NO DATA');
  assert.equal(result.totalWindowsCounted, 8);
  assert.equal(result.totalFallWindows, 4);
});

test('near line needs verified health below 1.02 and the alert line names address, health, debt and bonus', () => {
  const thirtyMillion = 20_000_000;
  assert.equal(nearLineAlert(A, readA(1.02, thirtyMillion), readB(1.02, thirtyMillion)), null);
  assert.equal(nearLineAlert(A, readA(1.019, thirtyMillion), readB(1.0205, thirtyMillion)), null);
  assert.equal(nearLineAlert(A, readA(1.019, thirtyMillion), readB(1.0202, thirtyMillion)), null);
  assert.equal(nearLineAlert(A, { host: HOST_A, method: 'm', healthFactor: 1.019, debtUsd: thirtyMillion }, null), null);
  assert.equal(
    nearLineAlert(A, { host: HOST_A, method: 'm', healthFactor: 1.019, debtUsd: thirtyMillion }, { host: HOST_B, method: 'n', healthFactor: null, debtUsd: null, error: 'HTTP 429' }),
    null,
  );
  const line = nearLineAlert(A, readA(1.019, thirtyMillion), readB(1.0195, thirtyMillion));
  assert.equal(line, `NEAR LINE ${A} health 1.019000 debt $20,000,000.00 bonus $500,000.00 (one send)`);
  assert.equal(line?.includes('1.019250'), false);
  const edge = nearLineAlert(B, readA(1.019999, 1_000_000), readB(1.019999, 1_000_000));
  assert.equal(edge, `NEAR LINE ${B} health 1.019999 debt $1,000,000.00 bonus $25,000.00 (one send)`);
});

test('the watch writes its hourly sample file and a failed write is reported loudly, never lost', () => {
  const dir = mkdtempSync(join(tmpdir(), 'm300-crossing-watch-'));
  try {
    const historyPath = join(dir, 'nested', 'crossing-history-test.json');
    const file: HistoryFile = {
      headBlock: 26_686_657,
      headBlockHash: '0xabc123',
      headBlockTimeUtc: '2026-12-22T14:51:59.000Z',
      readTimeUtc: '2026-12-22T14:55:00.000Z',
      readTimeLa: '2026-12-22 06:55:00 PST',
      windowStartUtc: '2026-11-22T14:51:59.000Z',
      windowEndUtc: '2026-12-22T14:51:59.000Z',
      windowStartLa: '2026-11-22 06:51:59 PST',
      windowEndLa: '2026-12-22 06:51:59 PST',
      focusBlock: 26_686_469,
      focusReadTimeLa: '2026-12-22 06:14:39 PST',
      focusRows: 2,
      unusableSamples: 1,
      failures: [],
      accounts: [
        {
          rank: 1,
          address: A,
          samples: [
            { block: 100, timestampMs: T0, healthFactor: 1.05 },
            { block: 101, timestampMs: T0 + HOUR, healthFactor: 1.019 },
          ],
        },
        {
          rank: 2,
          address: B,
          samples: [
            { block: 100, timestampMs: T0, healthFactor: null },
            { block: 101, timestampMs: T0 + HOUR, healthFactor: 1.06 },
          ],
        },
      ],
    };

    writeHourlySamplesFile(historyPath, file, [HOST_A, HOST_C]);
    assert.equal(existsSync(historyPath), true);
    const raw = readFileSync(historyPath, 'utf8');
    const written: unknown = JSON.parse(raw);
    assert.ok(typeof written === 'object' && written !== null);
    const doc = written as Record<string, unknown>;
    assert.equal(doc.schema, 'crossing-history/v1');
    assert.equal(doc.readOnly, true);
    assert.deepEqual(doc.archiveHosts, [HOST_A, HOST_C]);
    assert.equal(doc.headBlock, 26_686_657);
    assert.equal(doc.window && (doc.window as Record<string, unknown>).hours, HISTORY_WINDOWS);
    assert.deepEqual(doc.accounts, [
      {
        rank: 1,
        address: A,
        samples: [
          [100, T0, 1.05],
          [101, T0 + HOUR, 1.019],
        ],
      },
      {
        rank: 2,
        address: B,
        samples: [
          [100, T0, null],
          [101, T0 + HOUR, 1.06],
        ],
      },
    ]);
    // A failed history read stays null in the file, never zero.
    assert.ok(raw.includes(`[100,${T0},null]`));

    // A failed write must throw a loud error naming the file, never return quietly.
    const directoryPath = join(dir, 'target-is-a-directory');
    mkdirSync(directoryPath);
    assert.throws(
      () => writeHourlySamplesFile(directoryPath, file, [HOST_A]),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.ok(err.message.includes('hourly sample file write FAILED'));
        assert.ok(err.message.includes(directoryPath));
        return true;
      },
    );

    // The runner still calls the tested writer for its hourly sample file.
    const runnerText = read('scripts/crossing-watch.ts');
    assert.ok(runnerText.includes('writeHourlySamplesFile(historyPath, historyFile, ARCHIVE_HOSTS)'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the history file grows by one sample per run with no duplicate or clobbered sample', () => {
  const dir = mkdtempSync(join(tmpdir(), 'm303-crossing-append-'));
  try {
    const historyPath = join(dir, 'history.json');
    const base: HistoryFile = {
      headBlock: 101,
      headBlockHash: '0x101',
      headBlockTimeUtc: new Date(T0 + HOUR).toISOString(),
      readTimeUtc: '2026-11-22T15:05:00.000Z',
      readTimeLa: '2026-11-22 07:05:00 PST',
      windowStartUtc: new Date(T0).toISOString(),
      windowEndUtc: new Date(T0 + HOUR).toISOString(),
      windowStartLa: '2026-11-22 06:00:00 PST',
      windowEndLa: '2026-11-22 07:00:00 PST',
      focusBlock: 26_686_469,
      focusReadTimeLa: '2026-12-22 06:14:39 PST',
      focusRows: 2,
      unusableSamples: 1,
      failures: [],
      accounts: [
        {
          rank: 1,
          address: A,
          samples: [
            { block: 100, timestampMs: T0, healthFactor: 1.05 },
            { block: 101, timestampMs: T0 + HOUR, healthFactor: 1.02 },
          ],
        },
        {
          rank: 2,
          address: B,
          samples: [
            { block: 100, timestampMs: T0, healthFactor: null },
            { block: 101, timestampMs: T0 + HOUR, healthFactor: 1.06 },
          ],
        },
      ],
    };
    writeHourlySamplesFile(historyPath, base, [HOST_A, HOST_C]);
    const readDoc = (): { headBlock: number; unusableSamples: number; accounts: Array<{ address: string; samples: Array<[number | null, number, number | null]> }> } =>
      JSON.parse(readFileSync(historyPath, 'utf8')) as {
        headBlock: number;
        unusableSamples: number;
        accounts: Array<{ address: string; samples: Array<[number | null, number, number | null]> }>;
      };

    // Run 1: one new hourly sample per account; every prior sample stays in order.
    const first = appendHourlySample(base, {
      block: 102,
      blockHash: '0x102',
      timestampMs: T0 + 2 * HOUR,
      readTimeMs: T0 + 2 * HOUR + 5_000,
      healthByAddress: new Map([
        [A.toLowerCase(), 1.03],
        [B.toLowerCase(), null],
      ]),
    });
    assert.equal(first.appended, true);
    writeHourlySamplesFile(historyPath, first.file, [HOST_A, HOST_C]);
    const doc1 = readDoc();
    assert.equal(doc1.headBlock, 102);
    assert.equal(doc1.unusableSamples, 2);
    assert.deepEqual(doc1.accounts[0]?.samples, [
      [100, T0, 1.05],
      [101, T0 + HOUR, 1.02],
      [102, T0 + 2 * HOUR, 1.03],
    ]);
    assert.deepEqual(doc1.accounts[1]?.samples, [
      [100, T0, null],
      [101, T0 + HOUR, 1.06],
      [102, T0 + 2 * HOUR, null],
    ]);

    // Run 2: one more sample per account; the file grows, no earlier sample changes.
    const second = appendHourlySample(first.file, {
      block: 103,
      blockHash: '0x103',
      timestampMs: T0 + 3 * HOUR,
      readTimeMs: T0 + 3 * HOUR + 5_000,
      healthByAddress: new Map([
        [A.toLowerCase(), 1.01],
        [B.toLowerCase(), 1.05],
      ]),
    });
    assert.equal(second.appended, true);
    writeHourlySamplesFile(historyPath, second.file, [HOST_A, HOST_C]);
    const doc2 = readDoc();
    assert.equal(doc2.headBlock, 103);
    assert.equal(doc2.unusableSamples, 2);
    assert.equal(doc2.accounts[0]?.samples.length, 4);
    assert.equal(doc2.accounts[1]?.samples.length, 4);
    assert.deepEqual(doc2.accounts[0]?.samples.slice(0, 3), doc1.accounts[0]?.samples);
    assert.deepEqual(doc2.accounts[1]?.samples.slice(0, 3), doc1.accounts[1]?.samples);
    assert.deepEqual(doc2.accounts[0]?.samples[3], [103, T0 + 3 * HOUR, 1.01]);
    assert.deepEqual(doc2.accounts[1]?.samples[3], [103, T0 + 3 * HOUR, 1.05]);

    // A second run for the same block and timestamp is a no-op, no duplicate and no write.
    const beforeRepeat = readFileSync(historyPath, 'utf8');
    const repeat = appendHourlySample(second.file, {
      block: 103,
      blockHash: '0x103',
      timestampMs: T0 + 3 * HOUR,
      readTimeMs: T0 + 3 * HOUR + 9_000,
      healthByAddress: new Map([
        [A.toLowerCase(), 1.01],
        [B.toLowerCase(), 1.05],
      ]),
    });
    assert.equal(repeat.appended, false);
    assert.equal(repeat.file.accounts[0]?.samples.length, 4);
    if (repeat.appended) writeHourlySamplesFile(historyPath, repeat.file, [HOST_A, HOST_C]);
    assert.equal(readFileSync(historyPath, 'utf8'), beforeRepeat);

    // Same block with a different health value throws loudly: never clobber.
    assert.throws(
      () =>
        appendHourlySample(second.file, {
          block: 103,
          blockHash: '0x103',
          timestampMs: T0 + 3 * HOUR,
          readTimeMs: T0 + 3 * HOUR + 9_000,
          healthByAddress: new Map([
            [A.toLowerCase(), 1.5],
            [B.toLowerCase(), 1.05],
          ]),
        }),
      /refusing to clobber/,
    );
    // A block already recorded throws loudly: never duplicate a sample.
    assert.throws(
      () =>
        appendHourlySample(second.file, {
          block: 102,
          blockHash: '0x102',
          timestampMs: T0 + 2 * HOUR,
          readTimeMs: T0 + 2 * HOUR + 9_000,
          healthByAddress: new Map([
            [A.toLowerCase(), 1.03],
            [B.toLowerCase(), null],
          ]),
        }),
      /refusing duplicate/,
    );
    // An older timestamp throws loudly: never reorder or clobber a sample.
    assert.throws(
      () =>
        appendHourlySample(second.file, {
          block: 99,
          blockHash: '0x99',
          timestampMs: T0 + 30 * 60_000,
          readTimeMs: T0 + 30 * 60_000 + 9_000,
          healthByAddress: new Map([
            [A.toLowerCase(), 1.02],
            [B.toLowerCase(), 1.06],
          ]),
        }),
      /not after the last recorded sample/,
    );
    // A missing account read throws loudly: never drop or zero an account.
    assert.throws(
      () =>
        appendHourlySample(second.file, {
          block: 104,
          blockHash: '0x104',
          timestampMs: T0 + 4 * HOUR,
          readTimeMs: T0 + 4 * HOUR + 9_000,
          healthByAddress: new Map([[A.toLowerCase(), 1.02]]),
        }),
      /no read for history account/,
    );

    // The runner wires the flag to the tested append and writes only after it appends.
    const runnerText = read('scripts/crossing-watch.ts');
    assert.ok(runnerText.includes("argv.includes('--append-history')"));
    assert.ok(runnerText.includes('appendHourlySample(history, {'));
    assert.ok(runnerText.includes('if (append.appended) writeHourlySamplesFile(historyPath, append.file, ARCHIVE_HOSTS)'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the report states block, hosts and California read time, shows NO DATA rows and lists alerts and the short list', () => {
  const accounts: WatchAccountInput[] = [
    { ...account(1, A, 1.019, 10_000_000), history: [sample(0, 1.05), sample(1, 1.04), sample(2, 1.0)] },
    { ...account(2, B, 1.06, 2_000_000), history: [] },
    { rank: 3, address: C, history: [sample(0, 1.05), sample(1, 1.04)], readA: readA(1.019, 500_000), readB: readB(1.03, 500_000) },
  ];
  const result = buildCrossingWatch(accounts);
  const doc = renderCrossingRateMarkdown(reportFor(result));
  assert.ok(doc.startsWith('# Test crossing rate report\n'));
  assert.ok(doc.endsWith('\n'));
  assert.equal(doc.includes(' \n'), false);
  assert.ok(doc.includes('26690000'));
  assert.ok(doc.includes('0xdeadbeef'));
  assert.ok(doc.includes(HOST_A));
  assert.ok(doc.includes(HOST_B));
  assert.ok(doc.includes(HOST_C));
  assert.ok(doc.includes('2026-12-22 08:00:05 PST'));
  assert.ok(doc.includes('NEAR LINE ' + A + ' health 1.019000 debt $10,000,000.00 bonus $250,000.00 (one send)'));

  const shortSection = doc.split('## Short list')[1]?.split('\n## ')[0] ?? '';
  assert.ok(shortSection.includes(`\`${A}\``));
  assert.ok(shortSection.includes('$250,000.00'));
  assert.ok(shortSection.includes(`\`${C}\``));
  assert.equal(shortSection.includes(`\`${B}\``), false);
  assert.ok(shortSection.includes('**Most frequent faller:**'));

  const alertSection = doc.split('## NEAR LINE alerts')[1]?.split('\n## ')[0] ?? '';
  assert.ok(alertSection.includes('NEAR LINE ' + A));
  assert.ok(alertSection.includes('Not alerted because the two reads do not agree'));
  assert.ok(alertSection.includes(C));
  assert.equal(alertSection.includes('NEAR LINE ' + C), false);

  const rateSection = doc.split('## 30-day crossing rate')[1]?.split('\n## ')[0] ?? '';
  const noDataLine = rateSection.split('\n').find((line) => line.includes(`\`${B}\``)) ?? '';
  assert.ok(noDataLine.includes('NO DATA'));
  assert.equal(noDataLine.includes('0.00%'), false);
});

test('the hourly crossing watch schedule entry and the documented command are pinned', () => {
  const service = read('deploy/systemd/aave-keeper-crossing-watch.service');
  const timer = read('deploy/systemd/aave-keeper-crossing-watch.timer');
  const scheduling = read('docs/SCHEDULING.md');
  const crossingDoc = read('docs/aave/CROSSING-RATE-2026-12-22.md');
  const pkg = JSON.parse(read('package.json')) as { scripts?: Record<string, string> };
  const exactCommand = 'npm run crossing:watch -- --append-history';
  const fencedCommand = '```bash\n' + exactCommand + '\n```';

  // The package script and the systemd units that run it every hour.
  assert.equal(pkg.scripts?.['crossing:watch'], 'tsx scripts/crossing-watch.ts');
  assert.equal(service.includes('Type=oneshot'), true, 'the crossing watch service must be a oneshot unit');
  assert.equal(service.includes('WorkingDirectory=%h/aave-keeper-base'), true, 'the service must run in the checkout');
  assert.equal(
    service.includes(`ExecStart=/bin/sh -c '${exactCommand}'`),
    true,
    `the service ExecStart must run: ${exactCommand}`,
  );
  assert.equal(timer.includes('Unit=aave-keeper-crossing-watch.service'), true, 'the timer must start the crossing watch service');
  assert.equal(timer.includes('OnCalendar=hourly'), true, 'the crossing watch timer must run hourly');
  assert.equal(timer.includes('Persistent=true'), true, 'the crossing watch timer must catch up after downtime');
  assert.equal(timer.includes('WantedBy=timers.target'), true, 'the crossing watch timer must be enableable');

  // The documented command and enable line must stay in both docs.
  assert.ok(scheduling.includes(fencedCommand), 'docs/SCHEDULING.md must document the exact one-line crossing watch command');
  assert.ok(
    scheduling.includes('systemctl --user enable --now aave-keeper-crossing-watch.timer'),
    'docs/SCHEDULING.md must document the enable command',
  );
  assert.ok(scheduling.includes('deploy/systemd/aave-keeper-crossing-watch.timer'), 'docs/SCHEDULING.md must name the timer unit');
  assert.ok(crossingDoc.includes(fencedCommand), 'the crossing report doc must document the exact one-line crossing watch command');
  assert.ok(crossingDoc.includes('deploy/systemd/aave-keeper-crossing-watch.timer'), 'the crossing report doc must name the timer unit');
  assert.ok(crossingDoc.includes('aave-keeper-crossing-watch.timer'), 'the crossing report doc must name the enable target');
});

test('the crossing watch and its runner have no send, sign or key path', () => {
  const moduleText = read('src/crossing-watch.ts');
  const runnerText = read('scripts/crossing-watch.ts');
  assert.ok(runnerText.includes('CROSSING-RATE'));
  assert.ok(runnerText.includes('NEAR LINE'));
  const forbidden = /sendTransaction|writeContract|eth_sendRawTransaction|eth_sign|PRIVATE_KEY|privateKey|mnemonic|SUPABASE/;
  assert.equal(forbidden.test(moduleText), false);
  assert.equal(forbidden.test(runnerText), false);
});
