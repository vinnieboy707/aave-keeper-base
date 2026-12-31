// PURPOSE: Daily, weekly and monthly operations: date rules, report paths, report.
/**
 * Daily, weekly and monthly operations: date rules, report paths, report
 * existence guards, weekly ZIP archives and weekly records exports.
 *
 * Read-only by construction: this module writes report/archive files under the
 * given root and never signs, sends or reads a key. Every missing required
 * daily report is named by date; no date is silently dropped.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { losAngelesTime } from './clock.js';
import { parseExecutions, renderCsv } from './records.js';

export type DailyReportKind = 'audit' | 'profit-scan' | 'reconcile' | 'daily-ops';
export const DAILY_REPORT_KINDS: readonly DailyReportKind[] = ['audit', 'profit-scan', 'reconcile', 'daily-ops'];

const PT_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Calendar date `YYYY-MM-DD` in America/Los_Angeles for one instant. */
export function pacificDate(input: Date | number | string = new Date()): string {
  const date = input instanceof Date ? input : new Date(input);
  if (!Number.isFinite(date.getTime())) throw new Error(`invalid date: ${String(input)}`);
  return PT_DATE.format(date);
}

/** Parse and validate `YYYY-MM-DD`; refuse impossible calendar dates. */
export function parseDateStamp(value: string): { year: number; month: number; day: number } {
  const match = DATE_RE.exec(value.trim());
  if (match === null) throw new Error(`date must be YYYY-MM-DD, got ${JSON.stringify(value)}`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    !Number.isFinite(check.getTime()) ||
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`date ${value} is not a real calendar date`);
  }
  return { year, month, day };
}

function stampFromUtcDate(date: Date): string {
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Add whole calendar days to a `YYYY-MM-DD` stamp without time-zone drift. */
export function addDays(stamp: string, days: number): string {
  const { year, month, day } = parseDateStamp(stamp);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return stampFromUtcDate(date);
}

/** Day of week for a stamp, 0 = Sunday, 1 = Monday, ... 6 = Saturday. */
export function dayOfWeek(stamp: string): number {
  const { year, month, day } = parseDateStamp(stamp);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export interface WeekInfo {
  /** Week-year label: the year of the Sunday that ends the week. */
  year: number;
  /** 1 to 52. */
  week: number;
  /** `YYYY-week-NN`. */
  label: string;
  monday: string;
  sunday: string;
  dates: string[];
}

function firstSundayOnOrAfterJan1(year: number): string {
  const jan1 = `${String(year).padStart(4, '0')}-01-01`;
  const offset = (7 - dayOfWeek(jan1)) % 7;
  return addDays(jan1, offset);
}

/**
 * Week rules: Monday to Sunday, week 1 is the Monday-to-Sunday week that
 * contains January 1. Week 1 of 2027 is Mon 2026-12-28 to Sun 2027-01-03.
 */
export function weekForDate(stamp: string): WeekInfo {
  const dow = dayOfWeek(stamp);
  const mondayOffset = dow === 0 ? -6 : 1 - dow;
  const monday = addDays(stamp, mondayOffset);
  const sunday = addDays(monday, 6);
  const year = parseDateStamp(sunday).year;
  const firstSunday = firstSundayOnOrAfterJan1(year);
  const diffDays = Math.round(
    (Date.parse(`${sunday}T00:00:00Z`) - Date.parse(`${firstSunday}T00:00:00Z`)) / 86_400_000,
  );
  const week = Math.floor(diffDays / 7) + 1;
  if (week < 1 || week > 52) throw new Error(`week for ${stamp} is ${week}, outside 01 to 52`);
  const dates = Array.from({ length: 7 }, (_, index) => addDays(monday, index));
  return { year, week, label: `${year}-week-${String(week).padStart(2, '0')}`, monday, sunday, dates };
}

/** The Monday-to-Sunday week ending on the most recent Sunday strictly before the run date. */
export function completedWeekForRunDate(runDate: string): WeekInfo {
  parseDateStamp(runDate);
  const dow = dayOfWeek(runDate);
  return weekForDate(addDays(runDate, dow === 0 ? -7 : -dow));
}

export function dailyReportRelativePath(kind: DailyReportKind, date: string): string {
  parseDateStamp(date);
  return `reports/${kind}-${date}.md`;
}

export function weeklyReportPaths(root: string, week: WeekInfo): {
  zip: string;
  markdown: string;
  markdownRel: string;
  zipRel: string;
} {
  const zipRel = `reports/weekly/${week.label}.zip`;
  const mdRel = `reports/weekly/${week.label}.md`;
  return { zip: join(root, zipRel), markdown: join(root, mdRel), zipRel, markdownRel: mdRel };
}

/** Guard: the report exists on disk and is not empty. Throws with the path. */
export function assertReportExists(path: string): number {
  if (!existsSync(path)) throw new Error(`report guard FAILED: ${path} does not exist`);
  const info = statSync(path);
  if (!info.isFile() || info.size <= 0) throw new Error(`report guard FAILED: ${path} is not a non-empty file`);
  return info.size;
}

/** Write a report atomically (temp file + rename), then prove it exists and is non-empty. */
export function writeReportAtomic(root: string, relPath: string, content: string): { path: string; bytes: number } {
  if (content.trim() === '') throw new Error(`refusing to write an empty report to ${relPath}`);
  const path = join(root, relPath);
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.tmp-${process.pid}`;
  writeFileSync(temp, content, 'utf8');
  renameSync(temp, path);
  const bytes = assertReportExists(path);
  return { path, bytes };
}

export interface WeeklyInputs {
  present: { name: string; relPath: string; data: Buffer }[];
  missing: { relPath: string; date: string; kind: string }[];
}

/** Collect the 21 daily reports for a week. Every absent report is named. */
export function collectWeeklyInputs(root: string, week: WeekInfo): WeeklyInputs {
  const present: WeeklyInputs['present'] = [];
  const missing: WeeklyInputs['missing'] = [];
  for (const kind of ['audit', 'profit-scan', 'reconcile'] as const) {
    for (const date of week.dates) {
      const relPath = dailyReportRelativePath(kind, date);
      const path = join(root, relPath);
      if (!existsSync(path)) {
        missing.push({ relPath, date, kind });
        continue;
      }
      const data = readFileSync(path);
      if (data.length === 0) {
        missing.push({ relPath: `${relPath} (empty)`, date, kind });
        continue;
      }
      present.push({ name: `${kind}-${date}.md`, relPath, data });
    }
  }
  return { present, missing };
}

/**
 * CSV of raw audit log lines whose California date falls inside the week.
 * A missing audit log is named in the CSV comment and yields zero data rows;
 * malformed JSON lines throw so the archive cannot silently lose records.
 */
export function recordsCsvForWeek(root: string, week: WeekInfo): { csv: string; rows: number; source: string } {
  const auditPath = join(root, 'logs/audit.jsonl');
  if (!existsSync(auditPath)) {
    return {
      csv: renderCsv(
        ['note'],
        [[`no audit log at logs/audit.jsonl; zero records for ${week.monday} to ${week.sunday}`]],
      ),
      rows: 0,
      source: 'missing logs/audit.jsonl',
    };
  }
  const raw = readFileSync(auditPath, 'utf8').split('\n');
  const rows: (string | number | boolean | null)[][] = [];
  const bad: number[] = [];
  raw.forEach((line, index) => {
    const text = line.trim();
    if (text === '') return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      // strict: unreadable audit line is recorded in bad[] and thrown below, never skipped quietly
      bad.push(index + 1);
      return;
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      bad.push(index + 1);
      return;
    }
    const row = parsed as Record<string, unknown>;
    const ts = typeof row.ts === 'string' ? row.ts : '';
    const stamp = ts === '' ? '' : pacificDate(ts);
    if (stamp === '' || stamp < week.monday || stamp > week.sunday) return;
    rows.push([
      ts,
      stamp,
      typeof row.seq === 'number' ? row.seq : '',
      typeof row.event === 'string' ? row.event : '',
      typeof row.hash === 'string' ? row.hash : '',
      typeof row.block === 'number' ? row.block : '',
      typeof row.user === 'string' ? row.user : '',
      typeof row.symbol === 'string' ? row.symbol : typeof row.asset === 'string' ? row.asset : '',
      typeof row.profit === 'string' || typeof row.profit === 'number' ? row.profit : '',
      typeof row.error === 'string' ? row.error : '',
    ]);
  });
  if (bad.length > 0) throw new Error(`logs/audit.jsonl has unreadable line(s) ${bad.join(', ')}`);
  const csv = renderCsv(
    ['timestamp_utc', 'date_pt', 'seq', 'event', 'hash', 'block', 'user', 'asset', 'profit_raw', 'error'],
    rows,
  );
  return { csv, rows: rows.length, source: 'logs/audit.jsonl' };
}

export interface ZipEntry {
  name: string;
  data: Buffer;
  modified?: Date;
}

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.max(1980, date.getUTCFullYear());
  return {
    time: (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | Math.floor(date.getUTCSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate(),
  };
}

/** Minimal uncompressed ZIP writer (store method) with UTF-8 names and CRC32. */
export function buildZip(entries: readonly ZipEntry[]): Buffer {
  if (entries.length === 0) throw new Error('refusing to build an empty ZIP archive');
  if (entries.length > 0xffff) throw new Error('ZIP has too many entries');
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    if (entry.name.trim() === '' || entry.name.includes('..') || entry.name.startsWith('/')) {
      throw new Error(`unsafe ZIP entry name ${JSON.stringify(entry.name)}`);
    }
    const name = Buffer.from(entry.name, 'utf8');
    const data = entry.data;
    const crc = crc32(data);
    const dos = dosDateTime(entry.modified ?? new Date(Date.UTC(2027, 0, 3)));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(dos.time, 10);
    local.writeUInt16LE(dos.date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(dos.time, 12);
    central.writeUInt16LE(dos.date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

export interface WeeklyFileRow {
  name: string;
  bytes: number;
}

/** One-page week summary, used both as the markdown report and inside the ZIP. */
export function renderWeeklyMarkdown(input: {
  week: WeekInfo;
  generatedAt: Date;
  files: readonly WeeklyFileRow[];
  missing: readonly { relPath: string; date: string; kind: string }[];
  recordsRows: number;
  recordsSource: string;
  zipBytes?: number;
}): string {
  const stamp = losAngelesTime(input.generatedAt);
  const total = input.files.reduce((sum, file) => sum + file.bytes, 0);
  const lines: string[] = [
    `# Weekly operations archive: ${input.week.label}`,
    '',
    `- Week: ${input.week.monday} to ${input.week.sunday} (Monday to Sunday, Pacific time)`,
    `- Generated: ${stamp} (${input.generatedAt.toISOString()})`,
    `- Status: ${input.missing.length === 0 ? 'COMPLETE' : `INCOMPLETE: ${input.missing.length} missing report(s)`}`,
    `- Files in archive: ${input.files.length} (${total} bytes before ZIP${input.zipBytes === undefined ? '' : `, ${input.zipBytes} bytes ZIP`})`,
    `- Records export: ${input.recordsRows} row(s) from ${input.recordsSource}`,
    '',
  ];
  if (input.missing.length > 0) {
    lines.push('## Missing reports (named loudly)', '');
    for (const item of input.missing) lines.push(`- MISSING ${item.date} ${item.kind}: ${item.relPath}`);
    lines.push('');
  }
  lines.push('## Files', '', '| File | Bytes |', '| --- | ---: |');
  for (const file of input.files) lines.push(`| ${file.name} | ${file.bytes} |`);
  lines.push('', 'Read-only archive. No transaction was signed or sent.', '');
  return lines.join('\n');
}

/**
 * Build the week archive. Missing daily reports fail loudly: the markdown names
 * each missing date and no zip is written. On success the zip holds the 21
 * daily reports, records-export.csv and summary.md, and the markdown lists every
 * file with its size and California time.
 */
export function createWeeklyArchive(root: string, week: WeekInfo, generatedAt: Date = new Date()): {
  ok: true;
  zipPath: string;
  markdownPath: string;
  files: WeeklyFileRow[];
  zipBytes: number;
} | {
  ok: false;
  markdownPath: string;
  missing: WeeklyInputs['missing'];
  reason: string;
} {
  const paths = weeklyReportPaths(root, week);
  const collected = collectWeeklyInputs(root, week);
  if (collected.missing.length > 0) {
    const md = renderWeeklyMarkdown({
      week,
      generatedAt,
      files: [],
      missing: collected.missing,
      recordsRows: 0,
      recordsSource: 'not read: missing daily reports',
    });
    writeReportAtomic(root, paths.markdownRel, md);
    if (existsSync(paths.zip)) rmSync(paths.zip);
    const dates = [...new Set(collected.missing.map((item) => item.date))].sort();
    return {
      ok: false,
      markdownPath: paths.markdown,
      missing: collected.missing,
      reason: `weekly zip ${week.label} missing daily report date(s): ${dates.join(', ')}`,
    };
  }
  const records = recordsCsvForWeek(root, week);
  const summaryFile = 'summary.md';
  const preSummaryFiles: WeeklyFileRow[] = [
    ...collected.present.map((item) => ({ name: item.name, bytes: item.data.length })),
    { name: 'records-export.csv', bytes: Buffer.byteLength(records.csv, 'utf8') },
  ];
  const summary = renderWeeklyMarkdown({
    week,
    generatedAt,
    files: [...preSummaryFiles, { name: summaryFile, bytes: 0 }],
    missing: [],
    recordsRows: records.rows,
    recordsSource: records.source,
  });
  const finalSummary = summary.replace(`| ${summaryFile} | 0 |`, `| ${summaryFile} | ${Buffer.byteLength(summary, 'utf8')} |`);
  const entries: ZipEntry[] = [
    ...collected.present.map((item) => ({ name: item.name, data: item.data })),
    { name: 'records-export.csv', data: Buffer.from(records.csv, 'utf8') },
    { name: summaryFile, data: Buffer.from(finalSummary, 'utf8') },
  ];
  const zip = buildZip(entries);
  const zipPath = join(root, paths.zipRel);
  mkdirSync(dirname(zipPath), { recursive: true });
  const tempZip = `${zipPath}.tmp-${process.pid}`;
  writeFileSync(tempZip, zip);
  renameSync(tempZip, zipPath);
  const zipBytes = assertReportExists(zipPath);
  const files: WeeklyFileRow[] = entries.map((entry) => ({ name: entry.name, bytes: entry.data.length }));
  const markdown = renderWeeklyMarkdown({
    week,
    generatedAt,
    files,
    missing: [],
    recordsRows: records.rows,
    recordsSource: records.source,
    zipBytes,
  });
  writeReportAtomic(root, paths.markdownRel, markdown);
  return { ok: true, zipPath, markdownPath: paths.markdown, files, zipBytes };
}

/** Re-exported for callers that need to check the record parser is the shared one. */
export function auditRecordCount(text: string): { records: number; skipped: number; duplicates: number } {
  const parsed = parseExecutions(text.split('\n'));
  return { records: parsed.records.length, skipped: parsed.skipped, duplicates: parsed.duplicates };
}
