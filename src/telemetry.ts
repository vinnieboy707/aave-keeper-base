// PURPOSE: Telemetry: which key did the work, how long it took, and whether it worked.
/**
 * Telemetry: which key did the work, how long it took, and whether it worked.
 *
 * Three rules make this safe to put next to money code.
 *
 * 1. A key is a *name*, never a value. `usageKey` refuses anything that looks
 *    like a credential, so a careless caller cannot turn a bearer token into a
 *    log line. The lane ("rpc", "ai", "db", "alert", "signer") is the only
 *    thing recorded about the credential itself.
 * 2. Telemetry never breaks the thing it observes. `recordUsage` returns a
 *    result instead of throwing: a full disk must not turn a delivered alert
 *    into a failed one. The failure is visible in the return value and in the
 *    caller's own record, which is the whole point.
 * 3. Reading is total. `readUsage` decodes instead of casting: a line that is
 *    not a usage record is counted as skipped, never guessed at.
 *
 * The file is append-only JSON lines, the same shape as the audit chain, so it
 * can be tailed with `npm run telemetry -- --follow`.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const TELEMETRY_FILE = 'logs/telemetry.jsonl';

/** What kind of credential or channel a call went through. */
export type UsageLane = 'rpc' | 'ai' | 'db' | 'alert' | 'signer' | 'report';

const LANES: readonly UsageLane[] = ['rpc', 'ai', 'db', 'alert', 'signer', 'report'];

/**
 * Anything that must never reach a log. Kept deliberately broad: a false
 * positive costs one renamed usage key, a false negative costs the key.
 */
const SECRET_SHAPES: readonly RegExp[] = [
  /\b0x[0-9a-fA-F]{64}\b/,
  /\bsk-[A-Za-z0-9_-]{16,}\b/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/,
  /\b\d{8,10}:[A-Za-z0-9_-]{30,}\b/,
  /\bpostgres(?:ql)?:\/\/[^\s:@]+:[^\s@]+@/,
  /\bhttps:\/\/[^\s/]*@/,
];

export interface UsageKey {
  lane: UsageLane;
  /** A non-secret identifier such as "operator", "base", "chronos", "gpt-4o-mini". */
  name: string;
}

export interface UsageRecord {
  event: 'usage';
  ts: string;
  lane: UsageLane;
  key: string;
  op: string;
  ok: boolean;
  ms: number;
}

export interface UsageSummaryRow {
  lane: UsageLane;
  key: string;
  calls: number;
  failures: number;
  medianMs: number;
  maxMs: number;
  lastOp: string;
  lastAt: string;
}

export interface UsageSummary {
  records: number;
  failures: number;
  successRate: number;
  lanes: UsageLane[];
  rows: UsageSummaryRow[];
  lastAt: string | undefined;
}

export interface RecordResult {
  ok: boolean;
  detail: string;
}

/**
 * Throws when the text contains a credential. The thrown message names the
 * shape, never the value: an error printed to a terminal is still a log.
 */
export function assertNoSecretLeak(text: string): void {
  for (const shape of SECRET_SHAPES) {
    if (shape.test(text)) {
      throw new Error(`refusing to record telemetry: the value matches a credential shape (${shape.source.slice(0, 12)}...)`);
    }
  }
}

/** Validates a lane and a key name. A name is a label, not a token. */
export function usageKey(lane: string, name: string): UsageKey {
  const known = LANES.find((candidate) => candidate === lane);
  if (known === undefined) throw new Error(`unknown telemetry lane "${lane}"; expected one of ${LANES.join(', ')}`);
  const trimmed = name.trim();
  // The secret check runs first so a credential is refused for what it is, not
  // reported as a badly formatted label.
  assertNoSecretLeak(trimmed);
  if (!/^[a-z0-9][a-z0-9._:-]{0,63}$/i.test(trimmed)) {
    throw new Error(`usage key is not a label: use lowercase letters, digits, dot, colon, dash or underscore`);
  }
  return { lane: known, name: trimmed };
}

/** Clamps a duration into something a dashboard can trust. */
export function clampMs(ms: number): number {
  if (!Number.isFinite(ms) || ms < 0) return 0;
  return Math.min(Math.round(ms), 86_400_000);
}

export function usageRecord(input: {
  key: UsageKey;
  op: string;
  ok: boolean;
  ms: number;
  at?: Date;
}): UsageRecord {
  const op = input.op.trim().slice(0, 120);
  if (op === '') throw new Error('a usage record needs an operation name');
  assertNoSecretLeak(op);
  assertNoSecretLeak(input.key.name);
  return {
    event: 'usage',
    ts: (input.at ?? new Date()).toISOString(),
    lane: input.key.lane,
    key: input.key.name,
    op,
    ok: input.ok,
    ms: clampMs(input.ms),
  };
}

/**
 * Appends one record. Never throws: the caller gets the reason instead, so a
 * telemetry problem can be reported without becoming an alert failure.
 */
export function recordUsage(file: string, record: UsageRecord): RecordResult {
  try {
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, `${JSON.stringify(record)}\n`, 'utf8');
    return { ok: true, detail: `recorded ${record.lane}:${record.key} ${record.op}` };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : String(err) };
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
}

function decodeUsage(value: unknown): UsageRecord | undefined {
  const line = asRecord(value);
  if (line === undefined || line.event !== 'usage') return undefined;
  const lane = typeof line.lane === 'string' ? line.lane : '';
  const key = typeof line.key === 'string' ? line.key : '';
  const op = typeof line.op === 'string' ? line.op : '';
  const ts = typeof line.ts === 'string' ? line.ts : '';
  if (!LANES.includes(lane as UsageLane)) return undefined;
  if (key === '' || op === '' || ts === '') return undefined;
  if (typeof line.ok !== 'boolean' || typeof line.ms !== 'number') return undefined;
  return { event: 'usage', ts, lane: lane as UsageLane, key, op, ok: line.ok, ms: clampMs(line.ms) };
}

/** Reads the file, counting what it could not decode instead of dropping it. */
export function readUsage(file: string): { records: UsageRecord[]; skipped: number; present: boolean } {
  if (!existsSync(file)) return { records: [], skipped: 0, present: false };
  const records: UsageRecord[] = [];
  let skipped = 0;
  for (const raw of readFileSync(file, 'utf8').split('\n')) {
    if (raw.trim() === '') continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      skipped += 1;
      continue;
    }
    const record = decodeUsage(parsed);
    if (record === undefined) {
      skipped += 1;
      continue;
    }
    records.push(record);
  }
  return { records, skipped, present: true };
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] ?? 0;
  return Math.round(((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2);
}

/** Groups by lane+key and keeps the latency distribution, not just an average. */
export function summarize(records: readonly UsageRecord[]): UsageSummary {
  const groups = new Map<string, UsageRecord[]>();
  for (const record of records) {
    const id = `${record.lane}:${record.key}`;
    groups.set(id, [...(groups.get(id) ?? []), record]);
  }
  const rows: UsageSummaryRow[] = [];
  for (const [, group] of groups) {
    const sorted = [...group].sort((a, b) => a.ts.localeCompare(b.ts));
    const last = sorted[sorted.length - 1];
    const first = sorted[0];
    if (last === undefined || first === undefined) continue;
    rows.push({
      lane: first.lane,
      key: first.key,
      calls: group.length,
      failures: group.filter((record) => !record.ok).length,
      medianMs: median(group.map((record) => record.ms)),
      maxMs: Math.max(...group.map((record) => record.ms)),
      lastOp: last.op,
      lastAt: last.ts,
    });
  }
  rows.sort((a, b) => b.calls - a.calls || a.key.localeCompare(b.key));
  const failures = records.filter((record) => !record.ok).length;
  return {
    records: records.length,
    failures,
    successRate: records.length === 0 ? 1 : (records.length - failures) / records.length,
    lanes: [...new Set(records.map((record) => record.lane))],
    rows,
    lastAt: records.map((record) => record.ts).sort().pop(),
  };
}

/** A fixed-width bar. Used by the CLI and by the report's activation section. */
export function gauge(percent: number, width = 24): string {
  const clamped = Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : 0;
  const filled = Math.round((clamped / 100) * width);
  // Rounded caps so a gauge never claims a full bar at 99 percent.
  const head = clamped >= 100 ? width : Math.min(filled, width - 1);
  return `${'#'.repeat(Math.max(0, head))}${'.'.repeat(Math.max(0, width - head))} ${clamped.toFixed(0).padStart(3)}%`;
}

/** One line per key, the way the report and `npm run telemetry` show it. */
export function renderUsage(summary: UsageSummary): string {
  const lines = [`${summary.records} call(s), ${summary.failures} failure(s), success ${(summary.successRate * 100).toFixed(1)}%`];
  for (const row of summary.rows) {
    lines.push(
      `  ${row.lane.padEnd(6)} ${row.key.padEnd(18)} ${String(row.calls).padStart(4)} call(s) ` +
        `${String(row.failures).padStart(3)} fail  p50 ${String(row.medianMs).padStart(5)} ms  max ${String(row.maxMs).padStart(6)} ms  ${row.lastOp}`,
    );
  }
  return lines.join('\n');
}
