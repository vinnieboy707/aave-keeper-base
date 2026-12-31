// PURPOSE: Test file that checks daily ops.test for aave-keeper-base.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  addDays,
  assertReportExists,
  auditRecordCount,
  buildZip,
  collectWeeklyInputs,
  completedWeekForRunDate,
  createWeeklyArchive,
  crc32,
  dailyReportRelativePath,
  dayOfWeek,
  pacificDate,
  parseDateStamp,
  recordsCsvForWeek,
  renderWeeklyMarkdown,
  weekForDate,
  weeklyReportPaths,
  writeReportAtomic,
} from '../src/daily-ops.js';

function tempRoot(): string {
  return mkdtempSync(join(tmpdir(), 'daily-ops-'));
}

function seedWeek(root: string, dates: readonly string[], kinds = ['audit', 'profit-scan', 'reconcile']): void {
  for (const kind of kinds) {
    for (const date of dates) {
      writeReportAtomic(root, dailyReportRelativePath(kind as 'audit' | 'profit-scan' | 'reconcile', date), `# ${kind} ${date}\n`);
    }
  }
}

function storedZipNames(zip: Buffer): string[] {
  const names: string[] = [];
  let offset = 0;
  while (offset + 30 <= zip.length && zip.readUInt32LE(offset) === 0x04034b50) {
    assert.equal(zip.readUInt16LE(offset + 8), 0, 'stored method');
    const size = zip.readUInt32LE(offset + 18);
    const nameLen = zip.readUInt16LE(offset + 26);
    const extraLen = zip.readUInt16LE(offset + 28);
    names.push(zip.subarray(offset + 30, offset + 30 + nameLen).toString('utf8'));
    const crc = zip.readUInt32LE(offset + 14);
    const data = zip.subarray(offset + 30 + nameLen + extraLen, offset + 30 + nameLen + extraLen + size);
    assert.equal(crc32(data), crc, `CRC for ${names[names.length - 1]}`);
    offset += 30 + nameLen + extraLen + size;
  }
  return names;
}

test('week rules: Monday to Sunday, Week 1 = 2026-12-28 to 2027-01-03', () => {
  const week = weekForDate('2027-01-01');
  assert.deepEqual(week, {
    year: 2027,
    week: 1,
    label: '2027-week-01',
    monday: '2026-12-28',
    sunday: '2027-01-03',
    dates: ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'],
  });
  assert.equal(weekForDate('2026-12-28').label, '2027-week-01');
  assert.equal(weekForDate('2026-12-27').label, '2026-week-52');
  assert.equal(weekForDate('2026-12-27').monday, '2026-12-21');
  assert.equal(completedWeekForRunDate('2027-01-04').label, '2027-week-01');
  assert.equal(completedWeekForRunDate('2026-12-28').label, '2026-week-52');
  assert.equal(completedWeekForRunDate('2026-12-26').label, '2026-week-51');
  assert.equal(completedWeekForRunDate('2026-12-27').label, '2026-week-51');
  assert.equal(weekForDate('2026-01-01').week, 1);
  assert.equal(weekForDate('2026-01-01').monday, '2025-12-29');
  assert.equal(weekForDate('2026-12-31').week, 1);
  assert.equal(weekForDate('2026-12-20').week, 51);
});

test('date validation refuses impossible dates and computes days', () => {
  assert.throws(() => parseDateStamp('2026-02-30'), /not a real calendar date/);
  assert.throws(() => parseDateStamp('26-01-01'), /YYYY-MM-DD/);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(dayOfWeek('2026-12-28'), 1);
  assert.equal(dayOfWeek('2027-01-03'), 0);
});

test('report guard passes for a non-empty report and fails loudly for missing or empty', () => {
  const root = tempRoot();
  try {
    const written = writeReportAtomic(root, 'reports/audit-2026-12-26.md', '# Audit\n');
    assert.ok(written.bytes > 0);
    assert.equal(assertReportExists(written.path), written.bytes);
    assert.throws(() => assertReportExists(join(root, 'reports/missing.md')), /report guard FAILED/);
    writeFileSync(written.path, '');
    assert.throws(() => assertReportExists(written.path), /not a non-empty file/);
    assert.throws(() => writeReportAtomic(root, 'reports/empty.md', '   \n'), /refusing to write an empty report/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('daily report writes are idempotent for the same day and stay inside the reports directory', () => {
  const root = tempRoot();
  try {
    const rel = dailyReportRelativePath('profit-scan', '2026-12-26');
    assert.equal(rel, 'reports/profit-scan-2026-12-26.md');
    const first = writeReportAtomic(root, rel, '# run 1\n');
    const second = writeReportAtomic(root, rel, '# run 2\n');
    assert.equal(first.path, second.path);
    assert.equal(readFileSync(second.path, 'utf8'), '# run 2\n');
    assert.throws(() => dailyReportRelativePath('audit', 'not-a-date'), /YYYY-MM-DD/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('weekly archive holds 21 daily reports, records export and summary with sizes and PT time', () => {
  const root = tempRoot();
  try {
    const week = weekForDate('2027-01-03');
    seedWeek(root, week.dates);
    mkdirSync(join(root, 'logs'), { recursive: true });
    writeFileSync(
      join(root, 'logs/audit.jsonl'),
      [
        JSON.stringify({ ts: '2027-01-01T12:00:00Z', seq: 1, event: 'executed', hash: '0xabc', block: 10, user: '0x1', profit: '5' }),
        JSON.stringify({ ts: '2026-12-20T12:00:00Z', seq: 2, event: 'refused', hash: '', block: 9, user: '0x2' }),
        'not json',
      ].join('\n') + '\n',
    );
    assert.throws(() => recordsCsvForWeek(root, week), /unreadable line/);
    writeFileSync(
      join(root, 'logs/audit.jsonl'),
      [
        JSON.stringify({ ts: '2027-01-01T12:00:00Z', seq: 1, event: 'executed', hash: '0xabc', block: 10, user: '0x1', profit: '5' }),
        JSON.stringify({ ts: '2026-12-20T12:00:00Z', seq: 2, event: 'refused', hash: '', block: 9, user: '0x2' }),
      ].join('\n') + '\n',
    );
    const generated = new Date('2027-01-04T08:05:00Z');
    const result = createWeeklyArchive(root, week, generated);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.files.length, 23);
    const zip = readFileSync(result.zipPath);
    const names = storedZipNames(zip);
    assert.equal(names.length, 23);
    for (const date of week.dates) {
      for (const kind of ['audit', 'profit-scan', 'reconcile']) assert.ok(names.includes(`${kind}-${date}.md`));
    }
    assert.ok(names.includes('records-export.csv'));
    assert.ok(names.includes('summary.md'));
    const summary = readFileSync(join(root, 'reports/weekly/2027-week-01.md'), 'utf8');
    assert.match(summary, /2026-12-28 to 2027-01-03/);
    assert.match(summary, /America\/Los_Angeles|PST|PDT/);
    assert.match(summary, /\| audit-2027-01-03\.md \| \d+ \|/);
    assert.match(summary, /COMPLETE/);
    assert.match(readFileSync(join(root, 'reports/weekly/2027-week-01.md'), 'utf8'), /Generated: 2027-01-04 12:05 AM PST/);
    const csv = readFileSync(join(root, 'reports/weekly/2027-week-01.md'), 'utf8');
    assert.match(csv, /1 row\(s\) from logs\/audit\.jsonl/);
    const zipFirst = Buffer.from(zip);
    const again = createWeeklyArchive(root, week, generated);
    assert.equal(again.ok, true);
    if (again.ok) assert.deepEqual(Buffer.from(readFileSync(again.zipPath)), zipFirst, 'archive is deterministic on a repeat run');
    assertReportExists(result.zipPath);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('weekly archive names missing dates loudly, writes no zip, and reports every missing kind', () => {
  const root = tempRoot();
  try {
    const week = weekForDate('2027-01-03');
    seedWeek(root, week.dates.slice(0, 5));
    const result = createWeeklyArchive(root, week, new Date('2027-01-04T08:05:00Z'));
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.missing.length, 6);
    assert.deepEqual(
      [...new Set(result.missing.map((item) => item.date))],
      ['2027-01-02', '2027-01-03'],
    );
    assert.match(result.reason, /missing daily report date\(s\): 2027-01-02, 2027-01-03/);
    assert.equal(existsSync(join(root, 'reports/weekly/2027-week-01.zip')), false);
    const md = readFileSync(result.markdownPath, 'utf8');
    assert.match(md, /INCOMPLETE/);
    assert.match(md, /MISSING 2027-01-02 audit/);
    assert.match(md, /MISSING 2027-01-03 reconcile/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('weekly archive removes a stale zip when the week becomes incomplete', () => {
  const root = tempRoot();
  try {
    const week = weekForDate('2027-01-03');
    seedWeek(root, week.dates);
    const ok = createWeeklyArchive(root, week);
    assert.equal(ok.ok, true);
    rmSync(join(root, 'reports/reconcile-2027-01-03.md'));
    const bad = createWeeklyArchive(root, week);
    assert.equal(bad.ok, false);
    assert.equal(existsSync(join(root, 'reports/weekly/2027-week-01.zip')), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('records export without an audit log is explicit and CSV-safe; zip builder rejects unsafe names', () => {
  const root = tempRoot();
  try {
    const week = weekForDate('2027-01-03');
    const records = recordsCsvForWeek(root, week);
    assert.equal(records.rows, 0);
    assert.match(records.csv, /no audit log/);
    assert.throws(() => buildZip([{ name: '../escape', data: Buffer.from('x') }]), /unsafe ZIP entry/);
    assert.throws(() => buildZip([]), /empty ZIP/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('collectWeeklyInputs lists every missing file for an empty week', () => {
  const root = tempRoot();
  try {
    const inputs = collectWeeklyInputs(root, weekForDate('2027-01-03'));
    assert.equal(inputs.present.length, 0);
    assert.equal(inputs.missing.length, 21);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('pacificDate, weeklyReportPaths, renderWeeklyMarkdown and auditRecordCount hold their rules', () => {
  assert.equal(pacificDate('2027-01-01T07:59:00Z'), '2026-12-31');
  assert.equal(pacificDate('2027-01-01T08:00:00Z'), '2027-01-01');
  assert.throws(() => pacificDate('not-a-date'), /invalid date/);
  const week = weekForDate('2027-01-03');
  const paths = weeklyReportPaths('/tmp/root', week);
  assert.equal(paths.markdownRel, 'reports/weekly/2027-week-01.md');
  assert.equal(paths.zipRel, 'reports/weekly/2027-week-01.zip');
  const report = renderWeeklyMarkdown({
    week, generatedAt: new Date('2027-01-04T08:05:00Z'), files: [{ name: 'a.md', bytes: 10 }],
    missing: [], recordsRows: 2, recordsSource: 'logs/audit.jsonl', zipBytes: 99,
  });
  assert.match(report, /Status: COMPLETE/);
  assert.match(report, /\| a\.md \| 10 \|/);
  const missing = renderWeeklyMarkdown({
    week, generatedAt: new Date('2027-01-04T08:05:00Z'), files: [],
    missing: [{ relPath: 'reports/audit-2027-01-02.md', date: '2027-01-02', kind: 'audit' }], recordsRows: 0, recordsSource: 'none',
  });
  assert.match(missing, /INCOMPLETE: 1 missing report/);
  assert.match(missing, /MISSING 2027-01-02 audit/);
  const row = (hash: string, block: number): string => JSON.stringify({ event: 'executed', txHash: hash, block, user: '0xabc' });
  const count = auditRecordCount([row('0xaa', 2), row('0xaa', 2), 'bad', row('0xbb', 1)].join('\n'));
  assert.equal(count.records, 2);
  assert.equal(count.duplicates, 1);
  assert.equal(count.skipped, 1);
});
