// PURPOSE: Test file that checks watch near.test for aave-keeper-base.
/**
 * Near-line watch guards: the committed near set must keep every Table 2 and
 * Table 3 account once, the alert rule must stay strictly below 1.00 and at
 * least $10,000 of debt with a 5% bonus, and a failed read must stay FAILED with
 * its host and error, never a zero row.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  ALERT_HEALTH_RAW,
  ALERT_MIN_DEBT_BASE,
  BONUS_PERCENT,
  WATCH_NEAR_BATCH_SIZE,
  WATCH_NEAR_MAX_IN_FLIGHT,
  bonusUsdExact,
  evaluateReadings,
  formatAlertLine,
  formatFailureLine,
  hostSwitchLine,
  isAlert,
  isLimitError,
  readingFromMulticall,
  validateWatchNearFile,
} from '../src/watch-near-core.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DATA = join(ROOT, 'data', 'liquidation-scout', 'watch-near.json');
const DOC = join(ROOT, 'docs', 'audit', 'targets-below-1-2026-12-20.md');

function tableRows(table: 2 | 3): { address: string; healthFactor: string; debtUsd: string }[] {
  const lines = readFileSync(DOC, 'utf8').split('\n');
  const start4 = lines.findIndex((line) => line.startsWith('## 4.'));
  const start5 = lines.findIndex((line) => line.startsWith('## 5.'));
  const start6 = lines.findIndex((line) => line.startsWith('## 6.'));
  if (start4 < 0 || start5 < 0 || start6 < 0) throw new Error('target doc section headings missing');
  const section = table === 2 ? lines.slice(start4, start5) : lines.slice(start5, start6);
  const row = /^\| `(0x[0-9a-fA-F]{40})` \| `(\d+\.\d{18})` \| ([\d,]+\.\d{8}) \|/;
  const out: { address: string; healthFactor: string; debtUsd: string }[] = [];
  for (const line of section) {
    const match = row.exec(line);
    if (match === null) continue;
    out.push({ address: match[1]!, healthFactor: match[2]!, debtUsd: match[3]!.replaceAll(',', '') });
  }
  return out;
}

function rawWatchFile(): Record<string, unknown> {
  return JSON.parse(readFileSync(DATA, 'utf8')) as Record<string, unknown>;
}

test('committed watch-near file keeps every Table 2 and Table 3 account once, with its source block and read time', () => {
  const validated = validateWatchNearFile(rawWatchFile());
  assert.deepEqual(validated.counts, { table2: 164, table3: 2429, total: 2593 });
  assert.equal(validated.accounts.length, 2593);

  const expected = [...tableRows(2).map((row) => ({ ...row, sourceTable: 2 })), ...tableRows(3).map((row) => ({ ...row, sourceTable: 3 }))];
  assert.equal(expected.length, 2593);
  const byAddress = new Map(validated.accounts.map((account) => [account.address.toLowerCase(), account]));
  const seen = new Set<string>();
  for (const row of expected) {
    const key = row.address.toLowerCase();
    assert.equal(seen.has(key), false, `duplicate address in committed file: ${row.address}`);
    seen.add(key);
    const got = byAddress.get(key);
    assert.ok(got, `committed watch-near file lost ${row.address}`);
    assert.equal(got.healthFactor, row.healthFactor, `health drifted for ${row.address}`);
    assert.equal(got.debtUsd, row.debtUsd, `debt drifted for ${row.address}`);
    assert.equal(got.sourceTable, row.sourceTable, `table drifted for ${row.address}`);
    assert.equal(got.block, '26674736');
    assert.equal(got.readAt, '2026-12-20 16:07:17 PST');
  }
});

test('validate refuses a duplicate address, even with different letter case', () => {
  const raw = rawWatchFile();
  const accounts = raw.accounts as Record<string, unknown>[];
  const first = accounts[0]!;
  accounts.push({ ...first, address: String(first.address).toLowerCase() });
  const counts = raw.counts as { table2: number; table3: number; total: number };
  counts.table3 += 1;
  counts.total += 1;
  assert.throws(() => validateWatchNearFile(raw), /duplicate/i);
});

test('validate refuses declared counts that no longer match the account list', () => {
  const raw = rawWatchFile();
  const accounts = raw.accounts as Record<string, unknown>[];
  raw.accounts = accounts.slice(1);
  assert.throws(() => validateWatchNearFile(raw), /count|total|table3/i);
});

test('alert rule stays strictly below 1.00 and at least $10,000 of debt, with a 5% bonus', () => {
  assert.equal(ALERT_HEALTH_RAW, 1_000_000_000_000_000_000n);
  assert.equal(ALERT_MIN_DEBT_BASE, 10_000n * 100_000_000n);
  assert.equal(BONUS_PERCENT, 5n);
  assert.equal(isAlert(ALERT_HEALTH_RAW - 1n, ALERT_MIN_DEBT_BASE), true);
  assert.equal(isAlert(ALERT_HEALTH_RAW, ALERT_MIN_DEBT_BASE), false, 'health equal to 1.00 is not below 1.00');
  assert.equal(isAlert(ALERT_HEALTH_RAW - 1n, ALERT_MIN_DEBT_BASE - 1n), false, 'debt below $10,000 is not an alert');
  assert.equal(bonusUsdExact(ALERT_MIN_DEBT_BASE), '500.0000000000');
});

test('a failed read stays FAILED with host and error, never a zero row or alert', () => {
  const account = { address: '0x00000000000000000000000000000000000000a1' };
  const failed = readingFromMulticall(
    account,
    { status: 'failure', error: new Error('HTTP 429 rate limit exceeded') },
    'https://host-a.example',
    100n,
  );
  assert.equal(failed.ok, false);
  assert.equal('healthRaw' in failed, false);
  assert.equal('debtBase' in failed, false);
  const failureLine = formatFailureLine(failed);
  assert.match(failureLine, /^FAILED 0x00000000000000000000000000000000000000a1 host=https:\/\/host-a\.example error=.*429/);
  const result = evaluateReadings([failed]);
  assert.equal(result.rows.length, 0);
  assert.equal(result.alerts.length, 0);
  assert.equal(result.failures.length, 1);
  assert.throws(
    () => Reflect.apply(formatAlertLine, undefined, [failed]),
    /failed/i,
    'a failed read must never format as an alert or a zero',
  );
  const missing = readingFromMulticall(account, { status: 'success' }, 'https://host-b.example', 100n);
  assert.equal(missing.ok, false, 'a malformed success result is a failed read, not zero debt');
});

test('a successful reading prints address, full health, debt and 5% bonus, and a limit line names the host switch', () => {
  const account = { address: '0x00000000000000000000000000000000000000a2' };
  const hit = {
    status: 'success',
    result: [0n, 10_000n * 100_000_000n, 0n, 0n, 0n, 999_000_000_000_000_000n],
  };
  const row = readingFromMulticall(account, hit, 'https://host-a.example', 123n);
  assert.equal(row.ok, true);
  if (row.ok) {
    assert.equal(row.healthFactor, '0.999000000000000000');
    assert.equal(row.debtUsd, '10000.00000000');
    assert.equal(row.bonusUsd, '500.0000000000');
    assert.equal(row.alert, true);
    const line = formatAlertLine(row);
    assert.match(line, /0x00000000000000000000000000000000000000a2/);
    assert.match(line, /health 0\.999000000000000000/);
    assert.match(line, /debt \$10000\.00000000/);
    assert.match(line, /bonus5 \$500\.0000000000/);
  }
  const result = evaluateReadings([row]);
  assert.equal(result.alerts.length, 1);
  assert.equal(result.failures.length, 0);
  assert.equal(isLimitError('HTTP 429 Max calls per sec rate limit reached'), true);
  const switchLine = hostSwitchLine('https://host-a.example', 'HTTP 429 rate limit', 'https://host-b.example');
  assert.match(switchLine, /^LIMIT host=https:\/\/host-a\.example error=.*429/);
  assert.match(switchLine, /switching to host=https:\/\/host-b\.example/);
  assert.equal(WATCH_NEAR_BATCH_SIZE, 400);
  assert.equal(WATCH_NEAR_MAX_IN_FLIGHT, 2);
});

test('package exposes watch:near and the script uses the pinned batch and in-flight limits', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
  assert.equal(pkg.scripts?.['watch:near'], 'node scripts/watch-near.mjs');
  const source = readFileSync(join(ROOT, 'scripts', 'watch-near.mjs'), 'utf8');
  assert.match(source, /state['"],\s*['"]watch-near['"],\s*['"]last\.json|state\/watch-near\/last\.json/);
  assert.match(source, /WATCH_NEAR_BATCH_SIZE/);
  assert.match(source, /WATCH_NEAR_MAX_IN_FLIGHT/);
});
