// PURPOSE: Test file that checks history indicators.test for aave-keeper-base.
/**
 * Tests for scripts/history-indicators.mjs. A missing value must stay null and
 * render NOT MEASURED; it must never be shown as zero.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  INDICATOR_COLUMNS,
  assertIndicatorShape,
  computeIndicators,
  formatIndicatorCell,
  loadDefaultInputs,
  notMeasured,
} from '../scripts/history-indicators.mjs';

test('a missing outcome stays null, never zero, and renders NOT MEASURED', () => {
  const row = notMeasured('health_factor:below_1.00', 12);
  assert.deepEqual(Object.keys(row).sort(), [...INDICATOR_COLUMNS].sort());
  assert.equal(row.wins, null);
  assert.equal(row.win_pct, null);
  assert.equal(row.revert_pct, null);
  assert.equal(row.median_net_usd, null);
  assert.equal(row.total_net_usd, null);
  assert.ok(row.verdict.startsWith('NOT MEASURED — '));
  assert.equal(formatIndicatorCell(row.wins), 'NOT MEASURED');
  assert.equal(formatIndicatorCell(row.samples), '12');
  assert.ok(!JSON.stringify(row).includes('"wins":0'));
  assert.throws(() => assertIndicatorShape({ ...row, wins: 0 }), /shows an outcome/);
});

test('real saved data produces chain_indicators rows with no outcome filled as zero', () => {
  const result = computeIndicators(loadDefaultInputs());
  assert.ok(result.rows.length > 20);
  for (const row of result.rows) {
    assert.deepEqual(Object.keys(row).sort(), [...INDICATOR_COLUMNS].sort());
    assert.equal(row.wins, null, `${row.key} wins must be null`);
    assert.equal(row.win_pct, null, `${row.key} win_pct must be null`);
    assert.equal(row.revert_pct, null, `${row.key} revert_pct must be null`);
    assert.equal(row.median_net_usd, null, `${row.key} median_net_usd must be null`);
    assert.equal(row.total_net_usd, null, `${row.key} total_net_usd must be null`);
    assert.match(row.verdict, /^NOT MEASURED — /, `${row.key} verdict must state NOT MEASURED`);
    if (row.samples !== null) assert.ok(Number.isInteger(row.samples) && row.samples >= 0, `${row.key} samples must be a non-negative whole number or null`);
  }
  const healthSum = Object.values(result.counts.healthFactorBuckets).reduce((sum, n) => sum + Number(n), 0);
  assert.equal(healthSum, result.sources.full.rows);
  const priorSum = Object.values(result.counts.timeSinceLastPartialLiquidation).reduce((sum, n) => sum + Number(n), 0);
  assert.equal(priorSum, result.sources.watchNear.rows);
  const speedSum = Object.values(result.counts.healthFallSpeed).reduce((sum, n) => sum + Number(n), 0);
  assert.equal(speedSum, result.sources.eta.rows);
  const timeSum = Object.values(result.counts.timeOfDayLA).reduce((sum, n) => sum + Number(n), 0);
  assert.equal(timeSum, result.sources.events.rows);

  const json = JSON.parse(readFileSync('data/discovery/history-indicators-2026-12-21.json', 'utf8')) as typeof result;
  assert.equal(json.schema, 'history-indicators/v1');
  assert.equal(json.rows.length, result.rows.length);
  assert.deepEqual(json.columns, INDICATOR_COLUMNS);
  const gasRow = json.rows.find((row) => row.key.startsWith('gas_price_at_time:'));
  assert.ok(gasRow);
  assert.equal(gasRow.samples, null);
  assert.ok(!JSON.stringify(gasRow).includes('"samples":0'));
});
