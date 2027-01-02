// PURPOSE: Log accountability: known-issue tracker and VP reports.
/**
 * Log accountability: known-issue tracker and VP reports.
 *
 * Rules:
 * - No mute and no dedupe suppression: every issue row is merged by signature,
 *   open rows are never dropped, and every VP report lists every open issue.
 * - known_issues is a fix tracker: status only moves to fixed/verified with a
 *   fix_ref and proof. Existing rows are loaded first, so pre-existing issues
 *   are tracked too.
 * - A failed read is FAILED. It is never zero and never an empty report.
 * - Solomon has no code in this repo (grep Solomon = 0). The feedback link is
 *   the explicit reference from vp_reports.open_issues[].id to
 *   known_issues.id, known_issues.fix_ref and known_issues.proof.
 */
export type IssueSeverity = 'info' | 'warn' | 'error' | 'critical';
export type IssueStatus = 'open' | 'fixing' | 'fixed' | 'verified';

export interface LogRow {
  id?: string | number;
  ts?: string;
  project?: string;
  kind?: string;
  severity?: string;
  subject?: string;
  detail?: Record<string, unknown>;
}

export interface KnownIssue {
  id?: number;
  signature: string;
  source: string;
  severity: IssueSeverity;
  status: IssueStatus;
  title: string;
  detail: Record<string, unknown>;
  first_seen: string;
  last_seen: string;
  fixed_at?: string | null;
  fix_ref?: string | null;
  proof?: string | null;
  solomon_feedback_ref?: string | null;
}

export interface FailedRead {
  source: string;
  reason: string;
}

export type AccountabilityFetch = (input: string, init: RequestInit) => Promise<Pick<Response, 'status' | 'text'>>;

export interface AccountabilityEnv {
  [name: string]: string | undefined;
  SUPABASE_URL?: string;
  NEXT_PUBLIC_SUPABASE_URL?: string;
  SUPABASE_SERVICE_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_SECRET_KEY?: string;
  SUPABASE_KEY?: string;
}

export interface AccountabilityOptions {
  env?: AccountabilityEnv;
  fetchImpl?: AccountabilityFetch;
  timeoutMs?: number;
}

export type Result<T = undefined> = ({ ok: true } & (T extends undefined ? unknown : { value: T })) | { ok: false; reason: string };

const URL_NAMES = ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'] as const;
const KEY_NAMES = ['SUPABASE_SERVICE_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY', 'SUPABASE_KEY'] as const;
const DEFAULT_TIMEOUT_MS = 5_000;
import { budgetedFetch } from './rate-budget.js';

const defaultFetch: AccountabilityFetch = (input, init) => budgetedFetch('supabase-rest', input, init);

function firstSet(env: AccountabilityEnv, names: readonly string[]): string | undefined {
  for (const name of names) {
    const value = env[name]?.trim();
    if (value !== undefined && value !== '') return value;
  }
  return undefined;
}

function target(env: AccountabilityEnv): { ok: true; url: string; key: string } | { ok: false; reason: string } {
  const raw = firstSet(env, URL_NAMES);
  if (raw === undefined) return { ok: false, reason: `no-url: set ${URL_NAMES.join(' or ')}` };
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, reason: 'bad-url: Supabase URL is not a URL' };
  }
  if (parsed.protocol !== 'https:') return { ok: false, reason: 'bad-url: Supabase URL must be https' };
  const key = firstSet(env, KEY_NAMES);
  if (key === undefined) return { ok: false, reason: `no-key: set ${KEY_NAMES.join(', ')}` };
  return { ok: true, url: parsed.origin, key };
}

function safeText(text: string, key: string): string {
  return text.split(key).join('[redacted]').slice(0, 240);
}

async function requestJson<T>(
  name: string,
  url: string,
  init: RequestInit,
  key: string,
  fetchImpl: AccountabilityFetch,
  timeoutMs: number,
): Promise<{ ok: true; value: T } | { ok: false; reason: string }> {
  let response: Pick<Response, 'status' | 'text'>;
  try {
    response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    return { ok: false, reason: `${name}: FAILED unreachable: ${safeText(error instanceof Error ? error.message : String(error), key)}` };
  }
  const body = await response.text();
  if (response.status < 200 || response.status >= 300) {
    return { ok: false, reason: `${name}: FAILED http ${response.status}: ${safeText(body, key)}` };
  }
  if (body.trim() === '') return { ok: true, value: undefined as T };
  try {
    return { ok: true, value: JSON.parse(body) as T };
  } catch {
    return { ok: false, reason: `${name}: FAILED invalid JSON` };
  }
}

const headers = (key: string, extra: Record<string, string> = {}): Record<string, string> => ({
  apikey: key,
  authorization: `Bearer ${key}`,
  accept: 'application/json',
  ...extra,
});

/** A stable identity for an issue. Same source, title and subject share one row. */
export function issueSignature(issue: Pick<LogRow, 'subject' | 'kind'> & { source: string }): string {
  return `${issue.source}:${issue.kind ?? 'error'}:${(issue.subject ?? 'unknown').trim().toLowerCase().slice(0, 160)}`;
}

/** Converts error/fatal log rows into issues. Pre-existing rows are accepted too. */
export function issuesFromRows(source: string, rows: readonly LogRow[], readAt: string): KnownIssue[] {
  const out: KnownIssue[] = [];
  for (const row of rows) {
    const severity = row.severity === 'critical' || row.severity === 'fatal' || row.severity === 'error' ? 'error' : row.severity === 'warn' ? 'warn' : undefined;
    if (severity === undefined) continue;
    const signature = issueSignature({ source, kind: row.kind, subject: row.subject });
    out.push({
      signature,
      source,
      severity,
      status: 'open',
      title: (row.subject ?? 'unknown issue').slice(0, 200),
      detail: { log_id: row.id ?? null, kind: row.kind ?? null, project: row.project ?? null, ts: row.ts ?? null, ...(row.detail ?? {}) },
      first_seen: row.ts ?? readAt,
      last_seen: row.ts ?? readAt,
    });
  }
  return out;
}

/** Merge new issue rows into the known-issues list. Nothing is deleted or muted. */
export function mergeKnownIssues(
  existing: readonly KnownIssue[],
  observed: readonly KnownIssue[],
  readAt: string,
): { next: KnownIssue[]; added: KnownIssue[] } {
  const bySignature = new Map<string, KnownIssue>();
  for (const row of existing) bySignature.set(row.signature, { ...row });
  const added: KnownIssue[] = [];
  for (const row of observed) {
    const old = bySignature.get(row.signature);
    if (old === undefined) {
      const created = { ...row, first_seen: row.first_seen || readAt, last_seen: row.last_seen || readAt };
      bySignature.set(row.signature, created);
      added.push(created);
    } else {
      old.last_seen = row.last_seen || readAt;
      old.detail = { ...old.detail, ...row.detail };
      // A fixed issue that is seen again reopens. No mute and no suppression.
      if (old.status === 'fixed' || old.status === 'verified') {
        old.status = 'open';
        old.fixed_at = null;
        old.proof = null;
      }
    }
  }
  return { next: [...bySignature.values()].sort((a, b) => a.signature.localeCompare(b.signature)), added };
}

/** Every open or fixing issue, with no filter that could hide one. */
export function openIssues(issues: readonly KnownIssue[]): KnownIssue[] {
  return issues.filter((row) => row.status === 'open' || row.status === 'fixing');
}

/** Applies a fix proof. A fixed/verified status without both ref and proof is refused. */
export function applyFixProof(
  issues: readonly KnownIssue[],
  signature: string,
  fix: { status: 'fixed' | 'verified'; fix_ref: string; proof: string; solomon_feedback_ref?: string; at: string },
): KnownIssue[] {
  if (fix.fix_ref.trim() === '' || fix.proof.trim() === '') throw new Error('known_issues: fixed or verified requires fix_ref and proof');
  return issues.map((row) =>
    row.signature === signature
      ? { ...row, status: fix.status, fix_ref: fix.fix_ref, proof: fix.proof, fixed_at: fix.at, solomon_feedback_ref: fix.solomon_feedback_ref ?? row.solomon_feedback_ref ?? null }
      : row,
  );
}

export function buildVpReport(input: {
  reportKey: string;
  readAt: string;
  source: string;
  issues: readonly KnownIssue[];
  newIssues: readonly KnownIssue[];
  failedReads: readonly FailedRead[];
}): {
  report_key: string;
  read_at: string;
  source: string;
  status: 'PASS' | 'FAILED';
  open_issues: KnownIssue[];
  new_issues: KnownIssue[];
  failed_reads: FailedRead[];
  solomon_link: { ref: string; issue_ids: number[]; feedback_fields: string[] };
  summary: { open: number; new: number; failed_reads: number; note: string };
} {
  const open = openIssues(input.issues);
  const failed = [...input.failedReads];
  const status = failed.length > 0 ? 'FAILED' : 'PASS';
  return {
    report_key: input.reportKey,
    read_at: input.readAt,
    source: input.source,
    status,
    open_issues: open,
    new_issues: [...input.newIssues],
    failed_reads: failed,
    solomon_link: {
      ref: `vp_report:${input.reportKey}`,
      issue_ids: open.map((row) => row.id).filter((id): id is number => typeof id === 'number'),
      feedback_fields: ['known_issues.fix_ref', 'known_issues.proof', 'known_issues.solomon_feedback_ref'],
    },
    summary: {
      open: open.length,
      new: input.newIssues.length,
      failed_reads: failed.length,
      note: failed.length > 0 ? 'FAILED read: counts for that source are not zero' : 'every open issue is listed',
    },
  };
}

/** Reads all `public.known_issues` rows and all source rows; never turns a failure into empty. */
export async function loadAccountability(
  source: string,
  options: AccountabilityOptions = {},
): Promise<{ ok: true; known: KnownIssue[]; sourceRows: LogRow[] } | { ok: false; reason: string }> {
  const cfg = target(options.env ?? process.env);
  if (!cfg.ok) return { ok: false, reason: cfg.reason };
  const fetchImpl = options.fetchImpl ?? defaultFetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const knownRes = await requestJson<KnownIssue[]>(
    'known_issues read',
    `${cfg.url}/rest/v1/known_issues?select=*&order=signature.asc`,
    { method: 'GET', headers: headers(cfg.key) },
    cfg.key,
    fetchImpl,
    timeoutMs,
  );
  if (!knownRes.ok) return { ok: false, reason: knownRes.reason };
  if (!Array.isArray(knownRes.value)) return { ok: false, reason: 'known_issues read: FAILED response is not an array' };
  const rowsRes = await requestJson<LogRow[]>(
    `${source} read`,
    `${cfg.url}/rest/v1/${source}?select=*&order=ts.desc&limit=500`,
    { method: 'GET', headers: headers(cfg.key) },
    cfg.key,
    fetchImpl,
    timeoutMs,
  );
  if (!rowsRes.ok) return { ok: false, reason: rowsRes.reason };
  if (!Array.isArray(rowsRes.value)) return { ok: false, reason: `${source} read: FAILED response is not an array` };
  return { ok: true, known: knownRes.value, sourceRows: rowsRes.value };
}

async function upsertRows<T>(table: string, rows: readonly T[], conflict: string, cfg: { url: string; key: string }, options: AccountabilityOptions): Promise<Result> {
  const fetchImpl = options.fetchImpl ?? defaultFetch;
  const res = await requestJson<unknown>(
    `${table} write`,
    `${cfg.url}/rest/v1/${table}?on_conflict=${encodeURIComponent(conflict)}`,
    {
      method: 'POST',
      headers: headers(cfg.key, { 'content-type': 'application/json', prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify(rows),
    },
    cfg.key,
    fetchImpl,
    options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );
  return res.ok ? { ok: true } : res;
}

/** One pass: load, merge pre-existing and new rows, write known_issues, then write a VP report listing every open issue. */
export async function runAccountabilityPass(input: {
  source: string;
  readAt: string;
  reportKey: string;
  options?: AccountabilityOptions;
}): Promise<{ ok: true; report: ReturnType<typeof buildVpReport>; added: number } | { ok: false; reason: string }> {
  const options = input.options ?? {};
  const cfg = target(options.env ?? process.env);
  if (!cfg.ok) return { ok: false, reason: cfg.reason };
  const loaded = await loadAccountability(input.source, options);
  if (!loaded.ok) {
    const failedReport = buildVpReport({
      reportKey: input.reportKey,
      readAt: input.readAt,
      source: input.source,
      issues: [],
      newIssues: [],
      failedReads: [{ source: input.source, reason: loaded.reason }],
    });
    const wrote = await upsertRows('vp_reports', [failedReport], 'report_key', cfg, options);
    return { ok: false, reason: wrote.ok ? loaded.reason : `${loaded.reason}; ${wrote.reason}` };
  }
  const observed = issuesFromRows(input.source, loaded.sourceRows, input.readAt);
  const { next, added } = mergeKnownIssues(loaded.known, observed, input.readAt);
  if (next.length > 0) {
    const wroteIssues = await upsertRows('known_issues', next, 'signature', cfg, options);
    if (!wroteIssues.ok) return { ok: false, reason: wroteIssues.reason };
  }
  const report = buildVpReport({
    reportKey: input.reportKey,
    readAt: input.readAt,
    source: input.source,
    issues: next,
    newIssues: added,
    failedReads: [],
  });
  const wroteReport = await upsertRows('vp_reports', [report], 'report_key', cfg, options);
  if (!wroteReport.ok) return { ok: false, reason: wroteReport.reason };
  return { ok: true, report, added: added.length };
}
