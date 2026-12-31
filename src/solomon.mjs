// PURPOSE: Solomon: read every new error row, write a fix lesson, link known_issues and.
/**
 * Solomon: read every new error row, write a fix lesson, link known_issues and
 * post to the agent boards.
 *
 * One pass:
 *   1. read new rows from `public.error_log` (fallback `public.cell_log`) since
 *      the cursor time;
 *   2. write one `public.shared_lessons` row per error (error ladder ends at
 *      solomon_review, shared_lessons and known_issues);
 *   3. upsert `public.known_issues` by signature and fill `solomon_feedback_ref`;
 *   4. post to the Tier 1 board: `needs_help` for a normal error and
 *      `needs_approval` (escalated to Tier 2) for a critical or money/decision
 *      error.
 *
 * A failed read or write is FAILED and is never zero. The key is never printed.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readErrorsSince, errorSignature } from './error-log.mjs';
import { buildLessonRow } from './ladders.mjs';
import { escalate, postNeedsHelp, startTask, validateBoards } from './agent-boards.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const URL_NAMES = ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'];
const KEY_NAMES = ['SUPABASE_SECRET_KEY', 'SERVICE_ROLE_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SERVICE_KEY', 'SUPABASE_KEY'];
const APPROVAL_KINDS = new Set(['money', 'decision', 'decisions', 'deploy', 'send', 'policy', 'cap', 'caps']);

function firstSet(env, names) {
  for (const name of names) {
    const value = env ? env[name] : undefined;
    if (typeof value === 'string' && value.trim() !== '') return value.trim();
  }
  return undefined;
}

function target(env) {
  const raw = firstSet(env, URL_NAMES);
  if (raw === undefined) return { ok: false, reason: 'FAILED no-url: set SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL' };
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, reason: 'FAILED bad-url: Supabase URL is not a URL' };
  }
  if (parsed.protocol !== 'https:') return { ok: false, reason: 'FAILED bad-url: Supabase URL must be https' };
  const key = firstSet(env, KEY_NAMES);
  if (key === undefined) return { ok: false, reason: `FAILED no-key: set ${KEY_NAMES.join(', ')}` };
  return { ok: true, url: parsed.origin, key };
}

function safe(text, key) {
  return String(text).split(key).join('[redacted]').slice(0, 200);
}

async function postJson(url, body, key, fetchImpl, prefer) {
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        apikey: key,
        authorization: `Bearer ${key}`,
        'content-type': 'application/json',
        accept: 'application/json',
        prefer,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5_000),
    });
  } catch (error) {
    const why = error && error.message ? error.message : String(error);
    return { ok: false, reason: `FAILED unreachable: ${safe(why, key)}` };
  }
  const text = await response.text();
  if (response.status < 200 || response.status >= 300) {
    return { ok: false, reason: `FAILED http ${response.status}: ${safe(text, key)}` };
  }
  return { ok: true, text };
}

function fixLessonFor(row) {
  const subject = String(row.subject ?? 'unknown error').slice(0, 300);
  const kind = String(row.kind ?? 'error');
  const fix = `Find the cause of ${kind} "${subject}", add a test that fails on it, fix the cause, then re-run npm run verify.`;
  return { cause: subject, lesson: fix };
}

function boardQuestionFor(row, ref) {
  return `Solomon found ${String(row.severity ?? 'error')} error "${String(row.subject ?? 'unknown')}" (${String(row.kind ?? 'error')}). Approve the fix from ${ref} or name the owner?`;
}

function loadBoards(file) {
  if (!existsSync(file)) throw new Error(`FAILED board store not found: ${file}`);
  return JSON.parse(readFileSync(file, 'utf8'));
}

export async function runSolomon(input) {
  const options = input ?? {};
  const nowIso = options.now ?? new Date().toISOString();
  const since = options.since ?? new Date(Date.parse(nowIso) - 24 * 3600 * 1000).toISOString();
  const cfg = target(options.env ?? process.env);
  if (!cfg.ok) return { ok: false, reason: cfg.reason };
  const fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));

  const read = await readErrorsSince(since, { env: options.env ?? process.env, fetchImpl });
  if (!read.ok) return { ok: false, reason: read.reason };

  const boardsFile = options.boardsFile ?? (process.env.AGENT_BOARDS_FILE?.trim() || join(ROOT, 'data', 'agent-boards.json'));
  const agentsFile = options.agentsFile ?? join(ROOT, 'AGENTS.md');
  const agentsText = options.agentsText ?? (existsSync(agentsFile) ? readFileSync(agentsFile, 'utf8') : '');
  let store;
  try {
    store = loadBoards(boardsFile);
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }

  let lessonsWritten = 0;
  let knownIssuesWritten = 0;
  let boardsPosted = 0;
  let boardsSkipped = 0;
  const processed = [];

  for (const row of read.rows) {
    const subject = typeof row.subject === 'string' && row.subject.trim() !== '' ? row.subject.trim() : 'unknown error';
    const kind = typeof row.kind === 'string' && /^[a-z][a-z0-9_]{0,62}$/.test(row.kind) ? row.kind : 'error';
    const project = typeof row.project === 'string' && row.project.trim() !== '' ? row.project.trim() : 'aave-keeper-base';
    const severity = ['info', 'warn', 'error', 'critical'].includes(row.severity) ? row.severity : 'error';
    const signature = typeof row.signature === 'string' && row.signature !== '' ? row.signature : errorSignature(project, kind, subject);
    const errorId = row.id === undefined ? signature : String(row.id);
    const { cause, lesson } = fixLessonFor({ ...row, subject, kind });
    const trail = ['info', 'warn', 'error', 'critical', 'solomon_review'];
    let lessonRow;
    try {
      lessonRow = buildLessonRow({
        project,
        ladder: 'error',
        trail,
        outcome: 'loss',
        cause,
        lesson,
        source: `solomon:${read.table}:${errorId}`,
        readAt: nowIso,
        ref: `error:${errorId}`,
        detail: { error_id: row.id ?? null, severity, kind, signature, error_table: read.table },
      });
    } catch (error) {
      return { ok: false, reason: `FAILED ${error instanceof Error ? error.message : String(error)}` };
    }

    const lessonPost = await postJson(
      `${cfg.url}/rest/v1/shared_lessons`,
      lessonRow,
      cfg.key,
      fetchImpl,
      'return=representation',
    );
    if (!lessonPost.ok) return { ok: false, reason: `FAILED shared_lessons write: ${lessonPost.reason}` };
    let lessonId = null;
    try {
      const parsed = JSON.parse(lessonPost.text || '[]');
      if (Array.isArray(parsed) && parsed[0] && parsed[0].id !== undefined) lessonId = parsed[0].id;
    } catch {
      lessonId = null;
    }
    const feedbackRef = lessonId !== null ? `shared_lessons:${lessonId}` : `shared_lessons:error:${errorId}`;
    lessonRow.payload.ref = feedbackRef;
    lessonsWritten += 1;

    const issueRow = {
      signature,
      source: read.table,
      severity,
      status: 'open',
      title: subject.slice(0, 200),
      detail: { error_id: row.id ?? null, kind, ladder: 'error', trail, lesson_ref: feedbackRef },
      first_seen: typeof row.ts === 'string' && !Number.isNaN(Date.parse(row.ts)) ? row.ts : nowIso,
      last_seen: typeof row.ts === 'string' && !Number.isNaN(Date.parse(row.ts)) ? row.ts : nowIso,
      solomon_feedback_ref: feedbackRef,
    };
    const issuePost = await postJson(
      `${cfg.url}/rest/v1/known_issues?on_conflict=signature`,
      [issueRow],
      cfg.key,
      fetchImpl,
      'resolution=merge-duplicates,return=minimal',
    );
    if (!issuePost.ok) return { ok: false, reason: `FAILED known_issues write: ${issuePost.reason}` };
    knownIssuesWritten += 1;

    const task = `solomon:${signature}`.slice(0, 160);
    const question = boardQuestionFor({ ...row, subject, kind, severity }, feedbackRef);
    const existing = (Array.isArray(store.boards) ? store.boards : [])
      .flatMap((board) => (Array.isArray(board.rows) ? board.rows : []))
      .filter((entry) => entry && entry.task === task && entry.agent === 'solomon');
    if (existing.length > 0) {
      boardsSkipped += 1;
    } else {
      const at = nowIso;
      try {
        startTask(store, { tier: 1, agent: 'solomon', task, message: `Solomon review for ${subject.slice(0, 120)} (lesson ${feedbackRef})`, at });
        if (severity === 'critical' || APPROVAL_KINDS.has(kind)) {
          escalate(store, { tier: 1, agent: 'solomon', task, question, at });
        } else {
          postNeedsHelp(store, { tier: 1, agent: 'solomon', task, question, message: `blocked: ${question}`, at });
        }
      } catch (error) {
        return { ok: false, reason: `FAILED agent board: ${error instanceof Error ? error.message : String(error)}` };
      }
      boardsPosted += 1;
    }
    processed.push({ error_id: row.id ?? null, signature, lesson_ref: feedbackRef, severity, task });
  }

  const boardErrors = validateBoards(store, agentsText);
  if (boardErrors.length > 0) {
    return { ok: false, reason: `FAILED board store invalid after write: ${boardErrors.join('; ')}` };
  }
  if (boardsPosted > 0) writeFileSync(boardsFile, `${JSON.stringify(store, null, 2)}\n`);

  return {
    ok: true,
    since,
    read_at: nowIso,
    table: read.table,
    read: read.rows.length,
    lessons: lessonsWritten,
    known_issues: knownIssuesWritten,
    boards_posted: boardsPosted,
    boards_skipped: boardsSkipped,
    processed,
  };
}
