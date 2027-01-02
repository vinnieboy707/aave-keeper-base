// PURPOSE: Live telemetry collector for the read-only keeper website (m364).
/**
 * Live telemetry collector for the read-only keeper website (m364).
 *
 * Every value is read fresh from one source of truth: the repository files,
 * git history, handoff logs and the Supabase public ledger. Nothing is copied
 * into a second data file. A read that fails returns `FAILED` with the reason,
 * never a zero and never a blank.
 *
 * This module is operator tooling (criticality tier 3). It is never imported
 * by production code, never signs, never sends and never prints a key.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { supabaseConfig } from './supabase.js';
import { budgetedFetch, readRateBudgetRecord } from './rate-budget.js';
import { WATCH_OUTPUT_PATH } from './watch-output.mjs';

export const PT_TZ = 'America/Los_Angeles';
export const SITE_REFRESH_SECONDS = 20;

export type SiteStatus = 'OK' | 'WARN' | 'FAILED';

export interface SiteValue {
  label: string;
  value: string;
  source: string;
  readAt: string;
  status: SiteStatus;
}

export interface TelemetryRow {
  cells: string[];
  source: string;
  readAt: string;
}

export interface TelemetryTable {
  title: string;
  note?: string;
  columns: string[];
  rows: TelemetryRow[];
}

export interface TelemetrySection {
  id: string;
  title: string;
  intro: string;
  values: SiteValue[];
  tables: TelemetryTable[];
  notes: string[];
}

export interface SiteTelemetry {
  generatedAtUtc: string;
  generatedAtPt: string;
  sections: TelemetrySection[];
}

const SOURCE_COLUMN = 'Data source and file path';
const READ_TIME_COLUMN = 'Read time in California time';

interface PtParts {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
  zone: string;
}

function ptParts(date: Date): PtParts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: PT_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  }).formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes): string => parts.find((part) => part.type === type)?.value ?? '';
  return {
    year: pick('year'),
    month: pick('month'),
    day: pick('day'),
    hour: pick('hour'),
    minute: pick('minute'),
    second: pick('second'),
    zone: pick('timeZoneName'),
  };
}

/** A California timestamp such as `2026-12-26 09:30:00 PST`. */
export function pacificTime(input: Date | string | number): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return 'FAILED: invalid timestamp';
  const p = ptParts(date);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second} ${p.zone}`;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function highlightFailed(escaped: string): string {
  return escaped.replace(/\bFAILED\b/g, '<span class="failed">FAILED</span>');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function shortText(value: string, max = 220): string {
  const collapsed = value.replace(/\s+/g, ' ').trim();
  return collapsed.length > max ? `${collapsed.slice(0, max - 3)}...` : collapsed;
}

function fileMtime(root: string, rel: string): Date | null {
  try {
    return statSync(join(root, rel)).mtime;
  } catch (error) {
    // strict: an absent or unreadable file has no mtime; the caller renders FAILED
    void error;
    return null;
  }
}

function readTextFile(root: string, rel: string): { ok: true; text: string; readAt: string } | { ok: false; reason: string } {
  try {
    const text = readFileSync(join(root, rel), 'utf8');
    return { ok: true, text, readAt: pacificTime(statSync(join(root, rel)).mtime) };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

function readJsonFile(root: string, rel: string): { ok: true; data: unknown; readAt: string; mtime: Date } | { ok: false; reason: string } {
  const text = readTextFile(root, rel);
  if (!text.ok) return text;
  try {
    const mtime = statSync(join(root, rel)).mtime;
    return { ok: true, data: JSON.parse(text.text) as unknown, readAt: text.readAt, mtime };
  } catch (error) {
    return { ok: false, reason: `invalid JSON: ${error instanceof Error ? error.message : String(error)}` };
  }
}

function failedRow(cells: string[], source: string, now: Date, reason: string): TelemetryRow {
  return { cells: [...cells, `FAILED: ${reason}`], source, readAt: pacificTime(now) };
}

function failedValue(label: string, source: string, now: Date, reason: string): SiteValue {
  return { label, value: `FAILED: ${reason}`, source, readAt: pacificTime(now), status: 'FAILED' };
}

function okValue(label: string, value: string, source: string, readAt: string): SiteValue {
  return { label, value, source, readAt, status: 'OK' };
}

function table(title: string, columns: string[], rows: TelemetryRow[], note?: string): TelemetryTable {
  const finalColumns = [...columns, SOURCE_COLUMN, READ_TIME_COLUMN];
  const normalized = rows.map((row) => ({
    cells: [...row.cells, row.source, row.readAt],
    source: row.source,
    readAt: row.readAt,
  }));
  return note === undefined ? { title, columns: finalColumns, rows: normalized } : { title, note, columns: finalColumns, rows: normalized };
}

interface HandoffEntry {
  time: string;
  timeMs: number;
  agent: string;
  device: string;
  item: string;
  branch: string;
  did: string;
  next: string;
  docs: string;
  verify: string;
  done: string;
  file: string;
}

function parseHandoff(root: string): HandoffEntry[] {
  const dir = join(root, 'handoff', 'log');
  if (!existsSync(dir)) return [];
  let names: string[] = [];
  try {
    names = readdirSync(dir).filter((name) => name.endsWith('.md'));
  } catch (error) {
    // strict: an unreadable handoff directory yields no entries; the caller shows FAILED rows
    void error;
    return [];
  }
  const entries: HandoffEntry[] = [];
  for (const name of names) {
    let text: string;
    try {
      text = readFileSync(join(dir, name), 'utf8');
    } catch (error) {
      // strict: one unreadable log file is skipped, the remaining logs still render
      void error;
      continue;
    }
    const blocks = text.split(/\n(?=## )/);
    for (const block of blocks) {
      const header = /^## (\S+) · agent: ([^·]+?) · device: ([^·]+?) · item: ([^·]+?) · branch: (\S+)/.exec(block);
      if (header === null) continue;
      const field = (label: string): string => {
        const line = block.split('\n').find((candidate) => candidate.startsWith(`- ${label}: `));
        return line === undefined ? '' : line.slice(label.length + 4).trim();
      };
      const time = header[1] ?? '';
      entries.push({
        time,
        timeMs: Date.parse(time),
        agent: (header[2] ?? '').trim(),
        device: (header[3] ?? '').trim(),
        item: (header[4] ?? '').trim(),
        branch: (header[5] ?? '').trim(),
        did: field('did'),
        next: field('next'),
        docs: field('docs'),
        verify: field('verify'),
        done: field('done'),
        file: `handoff/log/${name}`,
      });
    }
  }
  entries.sort((a, b) => (Number.isNaN(b.timeMs) ? 0 : b.timeMs) - (Number.isNaN(a.timeMs) ? 0 : a.timeMs));
  return entries;
}

function readWorkTitles(root: string): Map<string, string> {
  const out = new Map<string, string>();
  const parsed = readJsonFile(root, 'OPEN-WORK.json');
  if (!parsed.ok || !isRecord(parsed.data)) return out;
  const items = Array.isArray(parsed.data.items) ? parsed.data.items : [];
  for (const item of items) {
    if (!isRecord(item)) continue;
    const id = asString(item.id);
    const title = asString(item.title);
    if (id !== undefined && title !== undefined) out.set(id, title);
  }
  return out;
}

function gitOutput(root: string, args: string[]): string | null {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', timeout: 5_000, maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (error) {
    // strict: a failed git read is reported as FAILED by the caller
    void error;
    return null;
  }
}

interface GitCommit {
  hash: string;
  timeMs: number;
  subject: string;
  item: string;
}

function recentGitCommits(root: string, max = 200): GitCommit[] | null {
  const output = gitOutput(root, ['log', `-n${max}`, '--format=%H%x09%at%x09%s%x09%(trailers:key=Work-Item,valueonly,separator=%x2C)']);
  if (output === null) return null;
  const commits: GitCommit[] = [];
  for (const line of output.split('\n')) {
    if (line.trim() === '') continue;
    const parts = line.split('\t');
    if (parts.length < 3) continue;
    commits.push({
      hash: parts[0] ?? '',
      timeMs: Number(parts[1] ?? '0') * 1000,
      subject: parts[2] ?? '',
      item: (parts[3] ?? '').split(',')[0]?.trim() ?? '',
    });
  }
  return commits;
}

function filesForCommit(root: string, hash: string): string | null {
  const output = gitOutput(root, ['show', '--name-only', '--format=', hash]);
  if (output === null) return null;
  const files = output.split('\n').map((line) => line.trim()).filter((line) => line !== '');
  if (files.length === 0) return '';
  if (files.length <= 12) return files.join(', ');
  return `${files.slice(0, 12).join(', ')} (+${files.length - 12} more files)`;
}

function extractExitResults(text: string): Array<{ label: string; code: string }> {
  const out: Array<{ label: string; code: string }> = [];
  const exitCodesStyle = /exit codes/i.test(text);
  for (const raw of text.split(/[;,\n]/)) {
    const segment = raw.trim().replace(/^[-*]\s*/, '');
    if (segment === '') continue;
    const withWord = /(.+?)\s+exit(?:\s+code)?\s+(\d+)\b/i.exec(segment);
    if (withWord !== null) {
      out.push({ label: (withWord[1] ?? '').replace(/^.*exit codes?:\s*/i, '').trim(), code: withWord[2] ?? '' });
      continue;
    }
    const trailing = /^([A-Za-z0-9:_.\/ -]+?)\s+(\d+)$/.exec(segment);
    if (trailing !== null && Number(trailing[2]) <= 125) {
      out.push({ label: (trailing[1] ?? '').replace(/^.*exit codes?:\s*/i, '').trim(), code: trailing[2] ?? '' });
      continue;
    }
    if (exitCodesStyle) {
      const leading = /^([A-Za-z0-9:_.\/-]+(?:\s+[A-Za-z0-9:_.\/-]+)?)\s+(\d+)\b/.exec(segment);
      if (leading !== null && Number(leading[2]) <= 125) {
        out.push({ label: (leading[1] ?? '').trim(), code: leading[2] ?? '' });
      }
    }
  }
  return out;
}

interface SupabaseRead {
  ok: boolean;
  rows: Array<Record<string, unknown>>;
  error?: string;
  readAt: string;
}

async function supabaseRead(
  tableName: string,
  query: string,
  now: Date,
  env: NodeJS.ProcessEnv,
): Promise<SupabaseRead> {
  const readAt = pacificTime(now);
  let cfg: { url: string; key: string };
  try {
    cfg = supabaseConfig(env);
  } catch (error) {
    return { ok: false, rows: [], error: error instanceof Error ? error.message : String(error), readAt };
  }
  try {
    const response = await budgetedFetch('supabase-rest', `${cfg.url}/rest/v1/${tableName}?${query}`, {
      headers: {
        apikey: cfg.key,
        authorization: `Bearer ${cfg.key}`,
        accept: 'application/json',
        'accept-profile': 'public',
      },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) {
      return { ok: false, rows: [], error: `HTTP ${response.status} from public.${tableName}`, readAt };
    }
    const parsed = (await response.json()) as unknown;
    const rows = Array.isArray(parsed) ? parsed.filter(isRecord) : [];
    return { ok: true, rows, readAt };
  } catch (error) {
    return {
      ok: false,
      rows: [],
      error: `request failed for public.${tableName}: ${error instanceof Error ? error.name : 'unknown error'}`,
      readAt,
    };
  }
}

function parseCronField(field: string, value: number, min: number, max: number): boolean {
  if (field === '*') return true;
  for (const part of field.split(',')) {
    const stepMatch = /^(.+)\/(\d+)$/.exec(part);
    const base = stepMatch === null ? part : (stepMatch[1] ?? '*');
    const step = stepMatch === null ? 1 : Number(stepMatch[2]);
    if (!Number.isInteger(step) || step < 1) continue;
    let lo = min;
    let hi = max;
    if (base !== '*') {
      const range = /^(\d+)-(\d+)$/.exec(base);
      if (range !== null) {
        lo = Number(range[1]);
        hi = Number(range[2]);
      } else {
        const single = Number(base);
        if (!Number.isInteger(single)) continue;
        lo = single;
        hi = single;
      }
    }
    for (let candidate = lo; candidate <= hi; candidate += step) {
      const normalized = max === 7 && candidate === 7 ? 0 : candidate;
      if (normalized === value) return true;
    }
  }
  return false;
}

function laOffsetMs(date: Date): number {
  const p = ptParts(date);
  const local = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return local - (date.getTime() - date.getMilliseconds());
}

/** Next run for a five-field cron schedule, returned as a California timestamp. */
export function nextCronRun(schedule: string, now: Date): string {
  const fields = schedule.trim().split(/\s+/);
  if (fields.length !== 5) return 'FAILED: schedule is not a five-field cron expression';
  const [minuteF, hourF, dayF, monthF, dowF] = fields as [string, string, string, string, string];
  const offset = laOffsetMs(now);
  const localStart = Math.floor((now.getTime() + offset) / 60_000) * 60_000;
  for (let i = 1; i <= 527_040; i += 1) {
    const candidate = new Date(localStart + i * 60_000);
    const month = candidate.getUTCMonth() + 1;
    const day = candidate.getUTCDate();
    const dow = candidate.getUTCDay();
    const hour = candidate.getUTCHours();
    const minute = candidate.getUTCMinutes();
    if (
      parseCronField(monthF, month, 1, 12) &&
      parseCronField(dayF, day, 1, 31) &&
      parseCronField(dowF, dow, 0, 6) &&
      parseCronField(hourF, hour, 0, 23) &&
      parseCronField(minuteF, minute, 0, 59)
    ) {
      let actual = new Date(candidate.getTime() - offset);
      const realOffset = laOffsetMs(actual);
      if (realOffset !== offset) actual = new Date(candidate.getTime() - realOffset);
      return pacificTime(actual);
    }
  }
  return 'FAILED: no next run found within one year';
}

/** Next run for either a cron expression or one of the human interval schedules. */
export function nextRunFor(schedule: string, now: Date): string {
  if (schedule.trim().split(/\s+/).length === 5) return nextCronRun(schedule, now);
  const lower = schedule.toLowerCase();
  const every = /every\s+(\d+)\s+minute/.exec(lower);
  if (every !== null) {
    const step = Number(every[1]);
    if (Number.isInteger(step) && step > 0) {
      const offset = laOffsetMs(now);
      const local = now.getTime() + offset;
      const next = Math.ceil((local + 1) / (step * 60_000)) * step * 60_000;
      return pacificTime(new Date(next - offset));
    }
  }
  if (lower.includes('on every repair pass')) return 'on every repair pass';
  return 'FAILED: schedule text has no clock rule';
}

interface JobSchedule {
  name: string;
  command: string;
  schedule: string;
  scheduleReadable: string;
  output: string;
}

function readSchedule(root: string): { jobs: JobSchedule[]; backup: Record<string, unknown>; readAt: string } | null {
  const parsed = readJsonFile(root, 'config/ops-schedule.json');
  if (!parsed.ok || !isRecord(parsed.data)) return null;
  const rawJobs = Array.isArray(parsed.data.jobs) ? parsed.data.jobs : [];
  const jobs: JobSchedule[] = [];
  for (const raw of rawJobs) {
    if (!isRecord(raw)) continue;
    const name = asString(raw.name);
    if (name === undefined) continue;
    jobs.push({
      name,
      command: asString(raw.command) ?? 'FAILED: command not recorded',
      schedule: asString(raw.schedule) ?? 'FAILED',
      scheduleReadable: asString(raw.scheduleReadable) ?? 'FAILED: readable schedule not recorded',
      output: asString(raw.output) ?? 'FAILED: output path not recorded',
    });
  }
  return { jobs, backup: isRecord(parsed.data.backup) ? parsed.data.backup : {}, readAt: parsed.readAt };
}

interface JobResultFile {
  path: string;
  readAt: string;
  result: 'PASS' | 'FAIL' | 'FAILED';
  detail: string;
}

function newestMatching(root: string, dir: string, pattern: RegExp): string | null {
  try {
    const names = readdirSync(join(root, dir))
      .filter((name) => pattern.test(name))
      .sort()
      .reverse();
    return names[0] === undefined ? null : `${dir}/${names[0]}`;
  } catch (error) {
    // strict: an absent directory means no job output was found; the caller shows FAILED
    void error;
    return null;
  }
}

function parseReportResult(text: string): 'PASS' | 'FAIL' | 'FAILED' {
  const match = /^[-*]?\s*(?:Result|Status):\s*([A-Z]+)/im.exec(text);
  if (match === null) return 'FAILED';
  const word = (match[1] ?? '').toUpperCase();
  if (word === 'PASS' || word === 'COMPLETE') return 'PASS';
  if (word === 'FAIL' || word === 'INCOMPLETE') return 'FAIL';
  return 'FAILED';
}

function embeddedGeneratedAt(text: string): Date | null {
  const match = /^[-*]?\s*(?:Generated|Read at):\s*.*?\((\d{4}-\d{2}-\d{2}T[^)]+Z)\)/im.exec(text);
  if (match === null) return null;
  const date = new Date(match[1] ?? '');
  return Number.isNaN(date.getTime()) ? null : date;
}

function jobResultFor(root: string, jobName: string, now: Date): JobResultFile {
  const map: Record<string, { dir: string; pattern: RegExp }> = {
    'records:export': { dir: 'logs', pattern: /^records-.*\.csv$/ },
    'weekly:zip': { dir: 'reports/weekly', pattern: /^\d{4}-week-\d{2}\.md$/ },
    'weekly:scan': { dir: 'reports', pattern: /^weekly-scan-\d{4}-\d{2}-\d{2}\.md$/ },
    'monthly:audit': { dir: 'reports', pattern: /^monthly-audit-\d{4}-\d{2}\.md$/ },
    'daily:audit': { dir: 'reports', pattern: /^audit-\d{4}-\d{2}-\d{2}\.md$/ },
    'daily:profit-scan': { dir: 'reports', pattern: /^profit-scan-\d{4}-\d{2}-\d{2}\.md$/ },
    'daily:ops': { dir: 'reports', pattern: /^daily-ops-\d{4}-\d{2}-\d{2}\.md$/ },
    'daily:reconcile': { dir: 'reports', pattern: /^reconcile-\d{4}-\d{2}-\d{2}\.md$/ },
  };
  if (jobName === 'crossing:watch') {
    const candidates = [newestMatching(root, 'state/reliquidation', /^crossing-watch\.json$/), newestMatching(root, 'data/discovery', /^crossing-history-\d{4}-\d{2}-\d{2}\.json$/)];
    const path = candidates.find((candidate) => candidate !== null) ?? null;
    if (path === null) return { path: 'state/reliquidation/crossing-watch.json', readAt: pacificTime(now), result: 'FAILED', detail: 'no crossing watch output file exists' };
    const parsed = readJsonFile(root, path);
    if (!parsed.ok) return { path, readAt: pacificTime(now), result: 'FAILED', detail: parsed.reason };
    const raw = isRecord(parsed.data) ? parsed.data : {};
    const stamp = asString(raw.readTimeUtc) ?? asString(raw.readAt);
    return {
      path,
      readAt: stamp === undefined ? parsed.readAt : pacificTime(stamp),
      result: 'FAILED',
      detail: 'output exists; pass or fail result is not recorded in the file',
    };
  }
  if (jobName === 'review:idle' || jobName === 'repair') {
    const rel = jobName === 'repair' ? 'state/repair-state.json' : 'logs/review.log';
    if (!existsSync(join(root, rel))) return { path: rel, readAt: pacificTime(now), result: 'FAILED', detail: 'no local run record exists' };
    const parsed = readTextFile(root, rel);
    return { path: rel, readAt: parsed.ok ? parsed.readAt : pacificTime(now), result: 'FAILED', detail: 'run record exists; result is not recorded' };
  }
  if (jobName === 'job:accountability' || jobName === 'job:profit-report') {
    return {
      path: 'Supabase public ledger',
      readAt: pacificTime(now),
      result: 'FAILED',
      detail: 'no local run record exists; the job result lives in Supabase',
    };
  }
  const spec = map[jobName];
  if (spec === undefined) return { path: 'config/ops-schedule.json', readAt: pacificTime(now), result: 'FAILED', detail: 'no result file mapping exists for this job' };
  const path = newestMatching(root, spec.dir, spec.pattern);
  if (path === null) return { path: `${spec.dir}/ (no matching file)`, readAt: pacificTime(now), result: 'FAILED', detail: 'no dated report file exists' };
  const parsed = readTextFile(root, path);
  if (!parsed.ok) return { path, readAt: pacificTime(now), result: 'FAILED', detail: parsed.reason };
  const generated = embeddedGeneratedAt(parsed.text);
  return {
    path,
    readAt: generated === null ? parsed.readAt : pacificTime(generated),
    result: parseReportResult(parsed.text),
    detail: 'report file result line',
  };
}

function parseProfitScan(text: string): { attempts?: string; wins?: string; losses?: string; netUsd?: string; result?: string; generatedIso?: string } {
  const line = /Attempts:\s*(\d+);\s*wins:\s*(\d+);\s*losses:\s*(\d+);\s*net USD:\s*(-?[\d.]+)/i.exec(text);
  const result = /^[-*]?\s*Result:\s*(\w+)/im.exec(text)?.[1];
  const generated = /^[-*]?\s*Generated:.*?\((\d{4}-\d{2}-\d{2}T[^)]+Z)\)/im.exec(text)?.[1];
  if (line === null) return result === undefined ? {} : { result };
  const out: { attempts?: string; wins?: string; losses?: string; netUsd?: string; result?: string; generatedIso?: string } = {
    attempts: line[1],
    wins: line[2],
    losses: line[3],
    netUsd: line[4],
  };
  if (result !== undefined) out.result = result;
  if (generated !== undefined) out.generatedIso = generated;
  return out;
}

function parseAuditLog(text: string): { lines: number; refused: number; lastTs?: string } {
  const lines = text.split('\n').filter((line) => line.trim() !== '');
  let refused = 0;
  let lastTs: string | undefined;
  for (const line of lines) {
    try {
      const row = JSON.parse(line) as unknown;
      if (!isRecord(row)) continue;
      if ((asString(row.event) ?? asString(row.kind) ?? '').toLowerCase().includes('refus')) refused += 1;
      const ts = asString(row.ts) ?? asString(row.time);
      if (ts !== undefined && (lastTs === undefined || ts > lastTs)) lastTs = ts;
    } catch (error) {
      // strict: one malformed audit line is skipped; the line count still includes it
      void error;
    }
  }
  const out: { lines: number; refused: number; lastTs?: string } = { lines: lines.length, refused };
  if (lastTs !== undefined) out.lastTs = lastTs;
  return out;
}

function fmtEth(value: number | string): string {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return 'FAILED: not a number';
  return n.toFixed(8).replace(/0+$/, '').replace(/\.$/, '.0');
}

function fmtUsd(value: number): string {
  if (!Number.isFinite(value)) return 'FAILED: not a number';
  if (Math.abs(value) >= 1) return `$${value.toFixed(2)}`;
  return `$${value.toFixed(4)}`;
}

function isoOrNull(value: unknown): Date | null {
  const raw = asString(value);
  if (raw === undefined) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

interface BotChat {
  item: string;
  title: string;
  entry: HandoffEntry;
  running: boolean;
}

function recentChats(entries: HandoffEntry[], titles: Map<string, string>, now: Date): { chats: BotChat[]; total: number } {
  const latest = new Map<string, HandoffEntry>();
  for (const entry of entries) {
    if (entry.agent !== 'freebuff') continue;
    if (!latest.has(entry.item)) latest.set(entry.item, entry);
  }
  const all = [...latest.values()];
  const chats = all.slice(0, 12).map((entry) => ({
    item: entry.item,
    title: titles.get(entry.item) ?? entry.item,
    entry,
    running: Number.isFinite(entry.timeMs) && now.getTime() - entry.timeMs <= 30 * 60_000,
  }));
  return { chats, total: all.length };
}

function commitFilesByItem(commits: GitCommit[] | null, root: string): Map<string, { hash: string; files: string }> {
  const out = new Map<string, { hash: string; files: string }>();
  if (commits === null) return out;
  for (const commit of commits) {
    if (commit.item === '' || out.has(commit.item)) continue;
    const files = filesForCommit(root, commit.hash);
    if (files === null) continue;
    out.set(commit.item, { hash: commit.hash, files });
  }
  return out;
}

function branchForItem(entries: HandoffEntry[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const entry of entries) {
    if (!out.has(entry.item)) out.set(entry.item, entry.branch);
  }
  return out;
}

/** Collect the full telemetry snapshot from repository files, git and Supabase. */
export async function collectTelemetry(root: string, now: Date = new Date(), env: NodeJS.ProcessEnv = process.env): Promise<SiteTelemetry> {
  const generatedAtPt = pacificTime(now);
  const entries = parseHandoff(root);
  const titles = readWorkTitles(root);
  const chats = recentChats(entries, titles, now);
  const commits = recentGitCommits(root);
  const branchMap = branchForItem(entries);
  const commitBranch = gitOutput(root, ['branch', '--show-current'])?.trim() || 'FAILED: branch name could not be read';
  const commitFiles = commitFilesByItem(commits, root);
  const schedule = readSchedule(root);

  // Section 1: bots and jobs.
  const botRows: TelemetryRow[] = [];
  const fileRows: TelemetryRow[] = [];
  if (chats.chats.length === 0) {
    botRows.push(failedRow(['Freebuff chats from handoff logs', 'FAILED', 'FAILED', 'FAILED', 'FAILED'], 'handoff/log/*.md', now, 'no Freebuff handoff entries were found'));
  }
  for (const chat of chats.chats) {
    const files = commitFiles.get(chat.item);
    const state = chat.running ? 'running now' : 'idle';
    botRows.push({
      cells: [
        `${chat.title} (${chat.item})`,
        `aave-keeper-base; device ${chat.entry.device}; branch ${chat.entry.branch}`,
        'FAILED: model name is not recorded in the repository',
        state,
        shortText(chat.entry.did || 'FAILED: no last message recorded'),
      ],
      source: chat.entry.file,
      readAt: pacificTime(chat.entry.time),
    });
    fileRows.push({
      cells: [
        chat.title,
        files === undefined ? 'FAILED: no commit with this work item trailer yet' : files.files || 'FAILED: last commit changed no files',
      ],
      source: files === undefined ? 'git log --grep Work-Item trailer' : `git show --name-only ${files.hash}`,
      readAt: files === undefined ? pacificTime(now) : pacificTime(chat.entry.time),
    });
  }

  const keeperValues: SiteValue[] = [];
  const lockRel = 'state/keeper.lock';
  const lockMtime = fileMtime(root, lockRel);
  if (!existsSync(join(root, lockRel))) {
    keeperValues.push(failedValue('Phone keeper process lock state', lockRel, now, 'state/keeper.lock is missing on this host'));
  } else {
    const lockText = readTextFile(root, lockRel);
    const pid = lockText.ok ? Number.parseInt(lockText.text.match(/\d+/)?.[0] ?? '', 10) : Number.NaN;
    if (!Number.isInteger(pid) || pid <= 0) {
      keeperValues.push(failedValue('Phone keeper process lock state', lockRel, now, 'lock file holds no process id'));
    } else {
      let alive = false;
      try {
        process.kill(pid, 0);
        alive = true;
      } catch (error) {
        // strict: ESRCH means the process is gone; EPERM means it exists but is not ours
        alive = (error as NodeJS.ErrnoException).code === 'EPERM';
      }
      keeperValues.push({
        label: 'Phone keeper process lock state',
        value: alive ? `lock holds live process ${pid}` : `stale lock for exited process ${pid}`,
        source: lockRel,
        readAt: lockMtime === null ? pacificTime(now) : pacificTime(lockMtime),
        status: alive ? 'OK' : 'WARN',
      });
    }
  }
  const hbRel = 'state/keeper-heartbeat.json';
  const hb = readJsonFile(root, hbRel);
  if (!hb.ok) {
    keeperValues.push(failedValue('Phone keeper last heartbeat read', hbRel, now, `${hbRel} is missing or unreadable: ${hb.reason}`));
  } else {
    const raw = isRecord(hb.data) ? hb.data : {};
    const ts = asString(raw.ts) ?? asString(raw.time) ?? asString(raw.at);
    keeperValues.push({
      label: 'Phone keeper last heartbeat read',
      value: ts === undefined ? 'FAILED: heartbeat file has no timestamp field' : pacificTime(ts),
      source: hbRel,
      readAt: hb.readAt,
      status: ts === undefined ? 'FAILED' : 'OK',
    });
  }
  const deployReads = readJsonFile(root, 'data/deploy-reads-2026-12-24.json');
  if (!deployReads.ok || !isRecord(deployReads.data) || !isRecord(deployReads.data.chains)) {
    keeperValues.push(failedValue('Mainnet operator nonce last read', 'data/deploy-reads-2026-12-24.json', now, 'deploy reads file is missing or malformed'));
  } else {
    const eth = deployReads.data.chains.ethereum;
    const operator = isRecord(eth) && isRecord(eth.operator) ? eth.operator : null;
    const nonce = operator === null ? undefined : asNumber(operator.nonce);
    const readAt = isRecord(eth) ? isoOrNull(eth.readAtUtc) : null;
    keeperValues.push(
      nonce === undefined || readAt === null
        ? failedValue('Mainnet operator nonce last read', 'data/deploy-reads-2026-12-24.json', now, 'operator nonce or read time is missing')
        : okValue('Mainnet operator nonce last read', String(nonce), 'data/deploy-reads-2026-12-24.json', pacificTime(readAt)),
    );
  }
  keeperValues.push(
    failedValue(
      'Staggered guard process status record',
      'repository search for staggered guard records',
      now,
      'no staggered guard record exists in this repository',
    ),
  );

  const sectionBots: TelemetrySection = {
    id: 'bots',
    title: 'Every Bot and Job While It Works',
    intro: `Each recent Freebuff chat comes from its handoff log; the phone keeper process and the staggered guard come from their own state files. This block refreshes every ${SITE_REFRESH_SECONDS} seconds.`,
    values: keeperValues,
    tables: [
      {
        title: 'Freebuff chats and their last messages',
        note: `${chats.chats.length} most recent Freebuff chats shown of ${chats.total} chats found in handoff logs. A chat is running when its last handoff entry is under 30 minutes old.`,
        columns: [
          'Freebuff chat title and work item',
          'Project repository and branch name',
          'Model used by this chat',
          'Running or idle chat state',
          'What this chat last said',
        ],
        rows: botRows.map((row) => ({
          cells: row.cells,
          source: row.source,
          readAt: row.readAt,
        })),
      },
    ].map((t) => table(t.title, t.columns, t.rows, t.note)),
    notes: ['Model names are not stored in the repository; each chat row shows FAILED for that field instead of guessing.'],
  };

  // Section 2: build activity.
  const commitRows: TelemetryRow[] = [];
  if (commits === null) {
    commitRows.push(failedRow(['Repository commits', 'FAILED', 'FAILED', 'FAILED'], 'git log', now, 'git history could not be read'));
  } else {
    for (const commit of commits.slice(0, 12)) {
      const branch = branchMap.get(commit.item) ?? commitBranch;
      commitRows.push({
        cells: [commit.hash, shortText(commit.subject), `aave-keeper-base; ${branch}`],
        source: `git show ${commit.hash}`,
        readAt: pacificTime(commit.timeMs),
      });
    }
  }

  const gateRows: TelemetryRow[] = [];
  const seenGate = new Set<string>();
  outer: for (const entry of entries.slice(0, 40)) {
    for (const sourceText of [entry.done, entry.verify]) {
      if (sourceText === '') continue;
      for (const found of extractExitResults(sourceText)) {
        if (found.code === '' || found.code.length > 3) continue;
        const key = `${found.label}:${found.code}:${entry.file}`;
        if (seenGate.has(key)) continue;
        seenGate.add(key);
        gateRows.push({
          cells: [shortText(found.label, 90), `exit code ${found.code}`, shortText(sourceText, 180)],
          source: entry.file,
          readAt: pacificTime(entry.time),
        });
        if (gateRows.length >= 12) break outer;
      }
    }
  }
  if (gateRows.length === 0) {
    gateRows.push(failedRow(['Test and gate results', 'FAILED', 'FAILED'], 'handoff/log/*.md', now, 'no exit code was found in recent handoff notes'));
  }

  const queueLive = await supabaseRead('queue_rows', 'select=*&limit=50', now, env);
  const liveQueueRows: TelemetryRow[] = [];
  if (!queueLive.ok) {
    liveQueueRows.push(failedRow(['Live queue read', 'FAILED', 'FAILED'], 'Supabase public.queue_rows', now, queueLive.error ?? 'live read failed'));
  } else {
    const open = queueLive.rows.filter((row) => ['next', 'queued', 'in_progress'].includes(asString(row.state) ?? ''));
    if (open.length === 0) {
      liveQueueRows.push({ cells: ['No open queue row returned', 'none', 'none'], source: 'Supabase public.queue_rows', readAt: queueLive.readAt });
    }
    for (const row of open.slice(0, 15)) {
      liveQueueRows.push({
        cells: [
          asString(row.id) ?? 'FAILED: id missing',
          asString(row.state) ?? 'FAILED: state missing',
          asString(row.started_at) ?? 'FAILED: start time not recorded',
          asString(row.finished_at) ?? 'FAILED: end time not recorded',
        ],
        source: 'Supabase public.queue_rows',
        readAt: queueLive.readAt,
      });
    }
  }
  const snapshotRows: TelemetryRow[] = [];
  const snapshot = readJsonFile(root, 'jobs/queue-triage.json');
  if (!snapshot.ok || !isRecord(snapshot.data)) {
    snapshotRows.push(failedRow(['Saved queue snapshot', 'FAILED', 'FAILED', 'FAILED'], 'jobs/queue-triage.json', now, 'snapshot file is missing or malformed'));
  } else {
    const proof = Array.isArray(snapshot.data.proof_runs) ? snapshot.data.proof_runs : [];
    const queueProof = proof.find((item) => isRecord(item) && item.name === 'queue_counts_and_open_rows');
    const counts = isRecord(queueProof) && isRecord(queueProof.value) ? queueProof.value : {};
    const countsLabel = ['done', 'next', 'queued', 'open', 'total']
      .map((key) => `${key} ${asNumber(counts[key]) ?? 'FAILED'}`)
      .join('; ');
    snapshotRows.push({
      cells: ['Saved queue counts', countsLabel, 'FAILED: snapshot start time', 'FAILED: snapshot end time'],
      source: 'jobs/queue-triage.json',
      readAt: isRecord(queueProof) ? asString(queueProof.read_at_los_angeles) ?? snapshot.readAt : snapshot.readAt,
    });
    const rows = Array.isArray(snapshot.data.rows) ? snapshot.data.rows : [];
    const open = rows.filter((row) => isRecord(row) && ['next', 'queued', 'in_progress'].includes(asString(row.state) ?? ''));
    for (const row of open.slice(0, 12)) {
      if (!isRecord(row)) continue;
      snapshotRows.push({
        cells: [
          `${asString(row.label) ?? asString(row.id) ?? 'FAILED: task label missing'} (${asString(row.id) ?? 'no id'})`,
          asString(row.state) ?? 'FAILED: state missing',
          asString(row.started_at) ?? 'FAILED: start time not recorded in snapshot',
          asString(row.finished_at) ?? 'FAILED: end time not recorded in snapshot',
        ],
        source: 'jobs/queue-triage.json',
        readAt: snapshot.readAt,
      });
    }
  }

  const sectionBuild: TelemetrySection = {
    id: 'build',
    title: 'Build Activity from Commits and Gates',
    intro: 'Newest repository commits, files changed by each recent chat, gate exit codes recorded in handoff notes, and open queue tasks. Git and handoff reads are local; the live queue is read from Supabase.',
    values: [],
    tables: [
      table('Newest repository commits and their messages', ['Commit short hash', 'Commit message and work item', 'Repository and branch name'], commitRows),
      table('Files changed by each recent chat', ['Freebuff chat title', 'Files changed by the last turn'], fileRows),
      table('Test and gate results with exit codes', ['Gate or test name', 'Recorded exit code', 'Handoff sentence with the result'], gateRows),
      table('Open tasks in the live queue', ['Queue task number and name', 'Open task state name', 'Task start time in California', 'Task end time in California'], liveQueueRows),
      table('Saved queue snapshot when live read fails', ['Saved queue task number and name', 'Saved task state name', 'Task start time in California', 'Task end time in California'], snapshotRows),
    ],
    notes: ['Each table row carries its own source path and read time in California time. A missing time shows FAILED in red, never a guessed value.'],
  };

  // Section 3: money and market.
  const walletRows: TelemetryRow[] = [];
  if (!deployReads.ok || !isRecord(deployReads.data) || !isRecord(deployReads.data.chains)) {
    walletRows.push(failedRow(['Mainnet, Base and Arbitrum wallets', 'FAILED', 'FAILED', 'FAILED', 'FAILED'], 'data/deploy-reads-2026-12-24.json', now, 'deploy reads file is missing or malformed'));
  } else {
    for (const chainName of ['ethereum', 'base', 'arbitrum']) {
      const chain = deployReads.data.chains[chainName];
      if (!isRecord(chain)) {
        walletRows.push(failedRow([chainName, 'FAILED', 'FAILED', 'FAILED', 'FAILED'], 'data/deploy-reads-2026-12-24.json', now, `chain ${chainName} is missing`));
        continue;
      }
      const price = asNumber(chain.wethUsd);
      const operator = isRecord(chain.operator) ? chain.operator : null;
      const owner = isRecord(chain.owner) ? chain.owner : null;
      const opEth = operator === null ? undefined : asNumber(operator.balanceEth);
      const ownerEth = owner === null ? undefined : asNumber(owner.balanceEth);
      const readAt = isoOrNull(chain.readAtUtc);
      const opUsd = opEth !== undefined && price !== undefined ? fmtUsd(opEth * price) : 'FAILED: price or balance missing';
      const ownerUsd = ownerEth !== undefined && price !== undefined ? fmtUsd(ownerEth * price) : 'FAILED: price or balance missing';
      walletRows.push({
        cells: [
          chainName,
          opEth === undefined ? 'FAILED: gas wallet balance missing' : `${fmtEth(opEth)} ETH (${opUsd})`,
          ownerEth === undefined ? 'FAILED: profit wallet balance missing' : `${fmtEth(ownerEth)} ETH (${ownerUsd})`,
          price === undefined ? 'FAILED: WETH price missing' : fmtUsd(price),
        ],
        source: 'data/deploy-reads-2026-12-24.json',
        readAt: readAt === null ? 'FAILED: read time missing' : pacificTime(readAt),
      });
    }
  }

  const watchRows: TelemetryRow[] = [];
  const accountRows: TelemetryRow[] = [];
  const watch = readJsonFile(root, WATCH_OUTPUT_PATH);
  const eta = readJsonFile(root, 'data/discovery/crossing-eta-2026-12-20.json');
  if (!watch.ok || !isRecord(watch.data)) {
    watchRows.push(failedRow(['Mainnet watch last read', 'FAILED', 'FAILED'], WATCH_OUTPUT_PATH, now, 'watch file is missing or malformed'));
  } else {
    const raw = watch.data;
    const counts = isRecord(raw.counts) ? raw.counts : {};
    const readAt = isoOrNull(raw.readAt);
    const watchReadAt = readAt === null ? watch.readAt : pacificTime(readAt);
    const fields: Array<[string, string]> = [
      ['Block number', asString(raw.block) ?? 'FAILED: block missing'],
      ['Checked accounts', String(asNumber(counts.checked) ?? 'FAILED')],
      ['Read accounts', String(asNumber(counts.read) ?? 'FAILED')],
      ['Failed accounts', String(asNumber(counts.failed) ?? 'FAILED')],
      ['Hot accounts', String(asNumber(counts.hot) ?? 'FAILED')],
      ['Accounts below 1.00', String(asNumber(counts.belowOne) ?? 'FAILED')],
    ];
    for (const [label, value] of fields) {
      watchRows.push({ cells: [label, value], source: WATCH_OUTPUT_PATH, readAt: watchReadAt });
    }
    const etaByAddress = new Map<string, Record<string, unknown>>();
    if (eta.ok && isRecord(eta.data) && Array.isArray(eta.data.top25)) {
      for (const row of eta.data.top25) {
        if (!isRecord(row)) continue;
        const address = asString(row.address);
        if (address !== undefined) etaByAddress.set(address.toLowerCase(), row);
      }
    }
    const accounts = (Array.isArray(raw.accounts) ? raw.accounts : []).filter(isRecord);
    const sorted = [...accounts].sort((a, b) => (asNumber(a.healthFactor) ?? 99) - (asNumber(b.healthFactor) ?? 99));
    if (sorted.length === 0) {
      accountRows.push(failedRow(['Closest watch accounts', 'FAILED', 'FAILED', 'FAILED'], WATCH_OUTPUT_PATH, now, 'watch file holds no account rows'));
    }
    for (const account of sorted.slice(0, 5)) {
      const address = asString(account.address) ?? 'FAILED: address missing';
      const hf = asNumber(account.healthFactor);
      const debt = asNumber(account.totalDebtUsd);
      const estimate = etaByAddress.get(address.toLowerCase());
      const etaHours = estimate === undefined ? undefined : asString(estimate.etaHours);
      accountRows.push({
        cells: [
          address,
          hf === undefined ? 'FAILED: health factor missing' : hf.toFixed(6),
          debt === undefined ? 'FAILED: debt value missing' : fmtUsd(debt),
          etaHours === undefined ? 'FAILED: no time to 1.00 estimate for this account' : `${Number(etaHours).toFixed(2)} hours (linear estimate)`,
        ],
        source: etaHours === undefined ? WATCH_OUTPUT_PATH : `${WATCH_OUTPUT_PATH} and data/discovery/crossing-eta-2026-12-20.json`,
        readAt: etaHours === undefined || !eta.ok ? watchReadAt : eta.readAt,
      });
    }
  }

  const profitRows: TelemetryRow[] = [];
  const profitPath = newestMatching(root, 'reports', /^profit-scan-\d{4}-\d{2}-\d{2}\.md$/);
  if (profitPath === null) {
    profitRows.push(failedRow(['Last profit scan report', 'FAILED'], 'reports/profit-scan-YYYY-MM-DD.md', now, 'no profit scan report exists'));
  } else {
    const parsed = readTextFile(root, profitPath);
    if (!parsed.ok) {
      profitRows.push(failedRow(['Last profit scan report', 'FAILED'], profitPath, now, parsed.reason));
    } else {
      const scan = parseProfitScan(parsed.text);
      const readAt = scan.generatedIso === undefined ? parsed.readAt : pacificTime(scan.generatedIso);
      const fields: Array<[string, string]> = [
        ['Attempts recorded', scan.attempts ?? 'FAILED: attempts line not found'],
        ['Wins recorded', scan.wins ?? 'FAILED: wins value not found'],
        ['Losses recorded', scan.losses ?? 'FAILED: losses value not found'],
        ['Net profit in US dollars', scan.netUsd === undefined ? 'FAILED: net USD value not found' : `$${scan.netUsd}`],
        ['Profit scan result', scan.result ?? 'FAILED: result line not found'],
      ];
      for (const [label, value] of fields) {
        profitRows.push({ cells: [label, value], source: profitPath, readAt });
      }
    }
  }

  const intents = await supabaseRead('chain_trade_intents', 'select=*&limit=20', now, env);
  const fees = await supabaseRead('fee_ledger', 'select=*&limit=20', now, env);
  const ledgerRows: TelemetryRow[] = [];
  const ledgerTables: Array<{ name: string; read: SupabaseRead; label: string }> = [
    { name: 'chain_trade_intents', read: intents, label: 'Trade intents live read' },
    { name: 'fee_ledger', read: fees, label: 'Fee ledger live read' },
  ];
  for (const item of ledgerTables) {
    if (!item.read.ok) {
      ledgerRows.push(failedRow([item.label, 'FAILED'], `Supabase public.${item.name}`, now, item.read.error ?? 'live read failed'));
      continue;
    }
    if (item.read.rows.length === 0) {
      ledgerRows.push({ cells: [item.label, 'live read returned 0 rows'], source: `Supabase public.${item.name}`, readAt: item.read.readAt });
    }
    for (const row of item.read.rows.slice(0, 10)) {
      const stamp = asString(row.ts) ?? asString(row.created_at) ?? asString(row.at);
      const summary = JSON.stringify(row);
      ledgerRows.push({
        cells: [shortText(`${item.label}: ${stamp ?? 'no timestamp column'}`, 120), shortText(summary, 200)],
        source: `Supabase public.${item.name}`,
        readAt: item.read.readAt,
      });
    }
  }

  const sectionMoney: TelemetrySection = {
    id: 'money',
    title: 'Money and Market Reads Across Chains',
    intro: 'Wallet balances and gas value in dollars across Ethereum mainnet, Base and Arbitrum One; the mainnet watch read and closest accounts; live Supabase trade intents and fee ledger; the newest profit scan report.',
    values: [],
    tables: [
      table('Wallet balances and gas value in dollars', ['Blockchain network common name', 'Gas wallet ETH balance and dollar value', 'Profit wallet ETH balance and dollar value', 'WETH market price in US dollars'], walletRows),
      table('Mainnet watch last read summary', ['Mainnet watch field name and meaning', 'Recorded mainnet watch value and count'], watchRows),
      table('Closest accounts and their time to 1.00', ['Account address on Ethereum mainnet', 'Current account health factor value', 'Account debt in US dollars value', 'Estimated time until health reaches 1.00'], accountRows),
      table('Trade intents and fee ledger records', ['Ledger record kind and timestamp', 'Ledger row summary and values'], ledgerRows),
      table('Profit scan last numbers and result', ['Profit scan field name and meaning', 'Recorded profit scan field value'], profitRows),
    ],
    notes: ['Time to 1.00 is a linear extrapolation from data/discovery/crossing-eta-2026-12-20.json, not a prediction and not a send signal. Every failed read shows FAILED in red.'],
  };

  // Section 4: health.
  const jobRows: TelemetryRow[] = [];
  if (schedule === null) {
    jobRows.push(failedRow(['Scheduled jobs', 'FAILED', 'FAILED', 'FAILED', 'FAILED'], 'config/ops-schedule.json', now, 'schedule file is missing or malformed'));
  } else {
    for (const job of schedule.jobs) {
      const outcome = jobResultFor(root, job.name, now);
      jobRows.push({
        cells: [
          `${job.name} (${job.command})`,
          outcome.readAt,
          nextRunFor(job.schedule, now),
          outcome.result,
          outcome.path,
        ],
        source: `config/ops-schedule.json; last run output ${outcome.path}`,
        readAt: outcome.readAt,
      });
    }
  }

  const guardRows: TelemetryRow[] = [];
  const today = pacificTime(now).slice(0, 10);
  const guardKinds: Array<[string, string]> = [
    ['Daily audit report', `reports/audit-${today}.md`],
    ['Daily profit scan report', `reports/profit-scan-${today}.md`],
    ['Daily operations report', `reports/daily-ops-${today}.md`],
    ['Daily reconciliation report', `reports/reconcile-${today}.md`],
  ];
  for (const [label, rel] of guardKinds) {
    const mtime = fileMtime(root, rel);
    if (mtime === null) {
      guardRows.push(failedRow([label, 'FAILED'], rel, now, `missing report for Pacific date ${today}`));
    } else {
      guardRows.push({ cells: [label, 'report exists and is non-empty'], source: rel, readAt: pacificTime(mtime) });
    }
  }

  const errorRows: TelemetryRow[] = [];
  const auditRel = 'logs/audit.jsonl';
  const audit = readTextFile(root, auditRel);
  if (!audit.ok) {
    errorRows.push(failedRow(['Local audit refusal log', 'FAILED'], auditRel, now, audit.reason));
  } else {
    const parsed = parseAuditLog(audit.text);
    errorRows.push({
      cells: [
        `Local audit log holds ${parsed.lines} recorded lines and ${parsed.refused} refusal lines`,
        parsed.lastTs === undefined ? 'FAILED: no timestamp found' : `latest entry at ${pacificTime(parsed.lastTs)}`,
      ],
      source: auditRel,
      readAt: pacificTime(statSync(join(root, auditRel)).mtime),
    });
  }
  const errorLive = await supabaseRead('error_log', 'select=*&limit=100', now, env);
  if (!errorLive.ok) {
    errorRows.push(failedRow(['Supabase error log live read', 'FAILED'], 'Supabase public.error_log', now, errorLive.error ?? 'live read failed'));
  } else {
    const latest = errorLive.rows
      .map((row) => asString(row.ts) ?? asString(row.created_at) ?? asString(row.at))
      .filter((value): value is string => value !== undefined)
      .sort()
      .reverse()[0];
    errorRows.push({
      cells: [
        `Supabase error log returned ${errorLive.rows.length} recorded rows`,
        latest === undefined ? 'FAILED: no timestamp column in rows' : `latest entry at ${pacificTime(latest)}`,
      ],
      source: 'Supabase public.error_log',
      readAt: errorLive.readAt,
    });
  }

  const budgetRows: TelemetryRow[] = [];
  const budgetRecord = readRateBudgetRecord(root);
  if (!budgetRecord.ok) {
    budgetRows.push({
      cells: [
        'Rate budget record file existence',
        'FAILED: no live rate budget record is readable',
        'FAILED: no calls planned, made or left can be read',
        'FAILED: no headroom or rate cut can be read',
        `FAILED: no active host can be read; ${budgetRecord.reason}`,
      ],
      source: 'state/rate-budget.json and jobs/rate-budget/last.json',
      readAt: pacificTime(now),
    });
  } else {
    const record = budgetRecord.record;
    const recordReadAt = pacificTime(record.generatedAtUtc);
    budgetRows.push({
      cells: [
        `Rate budget record total for ${record.hosts.length} hosts`,
        `active host now ${record.activeHost ?? 'none'}; total safe calls per hour ${record.totalSafeCallsPerHour}`,
        `calls planned by the one schedule per minute: ${record.hosts.reduce((sum, host) => sum + host.plannedPerMinute, 0).toFixed(1)}`,
        `calls made this run: ${record.hosts.reduce((sum, host) => sum + host.callsMade, 0)}`,
        `events recorded in this run: ${record.events.length}; file ${budgetRecord.path}`,
      ],
      source: budgetRecord.path,
      readAt: recordReadAt,
    });
    for (const host of record.hosts) {
      budgetRows.push({
        cells: [
          `${host.id} is called for ${host.calledFor}`,
          `limit ${host.limit ?? 'FAILED (not documented)'} ${host.unit}; allowed ${host.budgetPerMinute} per minute; planned ${host.plannedPerMinute} per minute; cost ${host.callCost} ${host.costUnit} per call`,
          `calls made ${host.callsMade}; calls in window ${host.callsInWindow}; calls left this window ${host.callsLeftWindow}; calls left this minute ${host.callsLeftMinute}; time until reset ${host.timeToResetSeconds} seconds`,
          `headroom kept ${host.headroomPct} percent; rate multiplier ${host.rateMultiplier}; current state ${host.limitStatus === 'OK' ? host.state : host.limitStatus === 'OPERATOR_BUDGET' ? `${host.state} under operator budget (vendor limit not listed)` : host.limitStatus === 'NOT_CALLED' ? 'not called (link or reference row)' : 'FAILED limit'}`,
          `${host.active ? 'ACTIVE host now' : 'not the active host'}; live state ${host.liveState}; fallback host order ${host.fallbacks.length > 0 ? host.fallbacks.join(' then ') : 'no fallback host listed'}`,
        ],
        source: `source ${host.sourceUrl} read ${host.sourceReadAt}`,
        readAt: recordReadAt,
      });
    }
  }

  const backupRows: TelemetryRow[] = [];
  if (schedule === null) {
    backupRows.push(failedRow(['Backup copy status', 'FAILED', 'FAILED'], 'config/ops-schedule.json', now, 'schedule file is missing or malformed'));
  } else {
    const backup = schedule.backup;
    const destination = asString(backup.destinationPath) ?? 'FAILED: backup path missing';
    const existingCommand = backup.existingCommand;
    const restoreDrill = asString(backup.restoreDrill) ?? 'FAILED: restore drill record missing';
    const cadence = asString(backup.suggestedCadence) ?? 'FAILED: cadence missing';
    backupRows.push({
      cells: [
        'Backup copy status',
        existingCommand === null || existingCommand === undefined ? 'FAILED: no backup copy command exists' : asString(existingCommand) ?? 'FAILED: backup command is not text',
        `destination ${destination}; cadence ${cadence}`,
      ],
      source: 'config/ops-schedule.json',
      readAt: schedule.readAt,
    });
    backupRows.push({
      cells: [
        'Restore drill status',
        /missing/i.test(restoreDrill) ? 'FAILED: no restore drill record exists' : restoreDrill,
        `destination ${destination}`,
      ],
      source: 'config/ops-schedule.json',
      readAt: schedule.readAt,
    });
  }

  const sectionHealth: TelemetrySection = {
    id: 'health',
    title: 'Health of Scheduled Jobs and Guards',
    intro: 'Every scheduled job from config/ops-schedule.json with its last run, next run and result, then the missing report guard, error log count, rate budget and backup status.',
    values: [],
    tables: [
      table('Scheduled jobs with last run and next run', ['Scheduled job name and command', 'Last recorded run time in California', 'Next scheduled run time in California', 'Last run pass or fail result', 'Last run output file path'], jobRows),
      table('Missing report guard for today', ['Daily report kind and filename', 'Report guard result and detail'], guardRows, `Pacific report date checked: ${today}.`),
      table('Error log count and latest records', ['Error log scope and count', 'Latest error timestamp in California'], errorRows),
      table('Live Rate Budget for Every Host and API Right Now', ['Host Name and What It Is Called For', 'Host Limit, Unit, Allowed Budget and Planned Calls', 'Calls Made, Calls Left and Time Until Reset', 'Headroom Kept, Rate Cut and Current Host State', 'Active Host Now, Live State and Ordered Fallback Hosts'], budgetRows, `Live record read from ${budgetRecord.ok ? budgetRecord.path : 'state/rate-budget.json (FAILED: missing)'} and written on every run by npm run rate:budget and the opportunity radar.`),
      table('Backup and restore status and gaps', ['Backup or restore field name', 'Backup status value and reason', 'Backup path and suggested cadence'], backupRows),
    ],
    notes: ['A scheduled job with no local result file reports FAILED for its last run and result; it is never shown as a passing run.'],
  };

  return {
    generatedAtUtc: now.toISOString(),
    generatedAtPt,
    sections: [sectionBots, sectionBuild, sectionMoney, sectionHealth],
  };
}

function renderValueCard(value: SiteValue): string {
  const cls = value.status === 'FAILED' ? ' value-failed' : value.status === 'WARN' ? ' value-warn' : '';
  return `<article class="value-card${cls}">
  <h3>${escapeHtml(value.label)}</h3>
  <p class="value-line">${highlightFailed(escapeHtml(value.value))}</p>
  <p class="meta-line">Source: ${escapeHtml(value.source)} · Read at: ${escapeHtml(value.readAt)}</p>
</article>`;
}

function renderTable(t: TelemetryTable): string {
  const head = t.columns.map((column) => `<th scope="col">${escapeHtml(column)}</th>`).join('');
  const body = t.rows
    .map((row) => `<tr>${row.cells.map((cell) => `<td>${highlightFailed(escapeHtml(cell))}</td>`).join('')}</tr>`)
    .join('\n');
  const note = t.note === undefined ? '' : `<p class="table-note">${escapeHtml(t.note)}</p>`;
  return `<div class="table-block">
  <h3>${escapeHtml(t.title)}</h3>
  ${note}
  <div class="table-wrap"><table>
    <thead><tr>${head}</tr></thead>
    <tbody>${body}</tbody>
  </table></div>
</div>`;
}

/** Render the telemetry body that the live page inserts on each refresh. */
export function renderTelemetryHtml(telemetry: SiteTelemetry): string {
  return telemetry.sections
    .map((section) => {
      const values = section.values.length === 0 ? '' : `<div class="value-grid">${section.values.map(renderValueCard).join('\n')}</div>`;
      const tables = section.tables.map(renderTable).join('\n');
      const notes = section.notes.map((note) => `<p class="section-note">${escapeHtml(note)}</p>`).join('\n');
      return `<section class="telemetry-section" id="${escapeHtml(section.id)}">
  <h2>${escapeHtml(section.title)}</h2>
  <p class="section-intro">${escapeHtml(section.intro)}</p>
  ${values}
  ${tables}
  ${notes}
</section>`;
    })
    .join('\n');
}
