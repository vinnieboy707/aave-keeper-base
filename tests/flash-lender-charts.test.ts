// PURPOSE: Test file that checks flash lender charts.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import {
  FLASH_LENDER_CHART_SCHEMA,
  renderFlashLenderChartsDoc,
  validateFlashLenderCharts,
  type FlashLenderChartRow,
  type FlashLenderChartsFile,
} from '../src/flash-lender-charts.js';

const ROOT = new URL('..', import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, ROOT), 'utf8');
const file = JSON.parse(read('data/flash-lender-charts.json')) as FlashLenderChartsFile;
const contract = read('contracts/FlashLiquidator.sol');
const providerIds = Array.from(contract.matchAll(/uint8 (?:public|internal) constant PROVIDER_\w+ = (\d+);/g)).map((match) => Number(match[1]));
const claims = new Set<string>();
for (const line of read('docs/canon/claims.md').split('\n')) {
  const match = /^\|\s*`?([A-Z][A-Z0-9]*-\d+)`?\s*\|/.exec(line.trim());
  if (match?.[1] !== undefined) claims.add(match[1]);
}

function validate(rows: FlashLenderChartRow[]): string[] {
  return validateFlashLenderCharts(rows, { providerIds, claims });
}

test('the chart file covers every provider id 1..18 with lender-doc URL, California time, claim and combine rule', () => {
  assert.equal(file.schema, FLASH_LENDER_CHART_SCHEMA);
  assert.equal(file.rows.length, 18);
  assert.deepEqual(validate(file.rows), []);
  assert.deepEqual(file.rows.map((row) => row.providerId).sort((a, b) => a - b), Array.from({ length: 18 }, (_, i) => i + 1));
  for (const row of file.rows) {
    assert.equal(row.combine, 'not_stated', `provider ${row.providerId} docs state no combine rule, so keep not_stated`);
    assert.deepEqual(row.allowedCombinations, [], `provider ${row.providerId} must allow no undocumented combination`);
    assert.match(row.url, /^https:\/\//);
    assert.match(row.readAtPt, /PST$/);
  }
});

test('UNKNOWN fee lenders are named in the chart and not disguised as a zero fee', () => {
  const unknown = file.rows.filter((row) => row.feeStatus === 'unknown').map((row) => row.providerId);
  assert.deepEqual(unknown, [4, 6, 7, 9, 10, 11, 13, 14, 17, 18]);
  for (const row of file.rows.filter((item) => item.feeStatus === 'unknown')) {
    assert.match(row.fee, /UNKNOWN/);
    assert.match(row.fee, /refuse until read|keep refusing/);
  }
  const notLender = file.rows.filter((row) => row.feeStatus === 'not_a_lender').map((row) => row.providerId);
  assert.deepEqual(notLender, [5]);
});

test('the chart validator fails when a provider row, combine rule, fee status, citation or read time is removed or changed', () => {
  const missing = file.rows.filter((row) => row.providerId !== 18);
  assert.ok(validate(missing).some((failure) => failure.includes('18 rows')));
  const duplicate = file.rows.map((row) => (row.providerId === 17 ? { ...row, providerId: 16 } : row));
  assert.ok(validate(duplicate).some((failure) => failure.includes('duplicate providerId')));

  const badHost = file.rows.map((row) => (row.providerId === 1 ? { ...row, url: 'https://example.com/flash' } : row));
  assert.ok(validate(badHost).some((failure) => failure.includes('allowed https lender document URL')));

  const badTime = file.rows.map((row) => (row.providerId === 1 ? { ...row, readAtPt: '2026-12-23 15:35:56 UTC' } : row));
  assert.ok(validate(badTime).some((failure) => failure.includes('California read time')));

  const guessedZero = file.rows.map((row) => (row.providerId === 11 ? { ...row, fee: '0 bps', feeStatus: 'known' as const } : row));
  assert.ok(validate(guessedZero).some((failure) => failure.includes('docs state no numeric fee')));

  const unknownWithoutWord = file.rows.map((row) => (row.providerId === 11 ? { ...row, fee: '0 bps' } : row));
  assert.ok(validate(unknownWithoutWord).some((failure) => failure.includes('must say UNKNOWN')));

  const combo = file.rows.map((row) => (row.providerId === 11 ? { ...row, allowedCombinations: ['1 + 11'] } : row));
  assert.ok(validate(combo).some((failure) => failure.includes('allowedCombinations must be empty')));

  const allowedwithoutlist = file.rows.map((row) => (row.providerId === 11 ? { ...row, combine: 'allowed_documented' as const } : row));
  assert.ok(validate(allowedwithoutlist).some((failure) => failure.includes('allowed_documented requires at least one')));

  const badClaim = file.rows.map((row) => (row.providerId === 1 ? { ...row, claim: 'A08-1-REMOVED' } : row));
  assert.ok(validate(badClaim).some((failure) => failure.includes('not in docs/canon/claims.md')));
});

test('every provider row names the contract callback and the generated chart page matches the JSON', () => {
  for (const row of file.rows) assert.ok(row.callback.trim().length > 0, `provider ${row.providerId} needs its callback`);
  const doc = read('docs/FLASH-LENDER-CHARTS.md');
  assert.equal(doc, renderFlashLenderChartsDoc(file), 'docs/FLASH-LENDER-CHARTS.md must match the generated page');
  assert.ok(doc.includes('no cited lender document in the canon states that its loan can be combined or nested'));
  assert.ok(doc.includes('Unknown numeric fee, keep refusing'));
});

test('the flash-chart check command exits 0 on the repository and prints no failure line', () => {
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/flash-lender-charts.ts'], { cwd: new URL('.', ROOT), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.doesNotMatch(result.stdout + result.stderr, /\bFAILED\b/);
  assert.match(result.stdout, /flash-lender-charts OK: 18 provider rows/);
});
