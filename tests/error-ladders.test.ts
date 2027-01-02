// PURPOSE: Test file that checks error ladders.test for aave-keeper-base.
/**
 * m260: one error path, Solomon, the four ladders and the error-ladder gate.
 *
 * Every rule has a red case that must fail: a dropped error row, a closed
 * error with no lesson, a skipped ladder rung, a local-only error file, a
 * missing error_log table that must fall back to cell_log, and Solomon writing
 * the lesson, the known_issues link and the agent board row.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { buildErrorRow, errorSignature, readErrorsSince, writeError } from '../src/error-log.mjs';
import {
  LADDER_END_TABLES,
  LADDER_NAMES,
  buildLessonRow,
  pacificTime,
  validateLadderVocabulary,
  validateRecordDocument,
  validateTrail,
} from '../src/ladders.mjs';
import { runSolomon } from '../src/solomon.mjs';
import { validateBoards } from '../src/agent-boards.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const AT = '2026-12-22T02:00:00Z';
const PT = '2026-12-21 18:00:00 PST';

function runCheck(args: string[], env: NodeJS.ProcessEnv = {}): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [join(ROOT, 'scripts', 'check-error-ladders.mjs'), ...args], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    encoding: 'utf8',
  });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

function tempFile(contents: string, name: string): { dir: string; file: string } {
  const dir = mkdtempSync(join(tmpdir(), 'error-ladders-'));
  const file = join(dir, name);
  writeFileSync(file, contents);
  return { dir, file };
}

const FULL_TRAIL = ['info', 'warn', 'error', 'critical', 'solomon_review'];

describe('one error path schema', () => {
  it('builds one row shape with source, California time and signature', () => {
    const row = buildErrorRow({
      project: 'aave-keeper-base',
      kind: 'rpc',
      severity: 'error',
      subject: 'RPC down',
      detail: { host: 'example' },
      source: 'test',
      readAt: AT,
    });
    assert.equal(row.project, 'aave-keeper-base');
    assert.equal(row.severity, 'error');
    assert.equal(row.read_at_pt, PT);
    assert.equal(row.status, 'new');
    assert.equal(row.signature, 'aave-keeper-base:rpc:rpc down');
    assert.equal(errorSignature('aave-keeper-base', 'rpc', ' RPC down '), row.signature);
    assert.throws(() => buildErrorRow({ project: 'p', kind: 'rpc', severity: 'bogus' as 'error', subject: 'x', source: 's', readAt: AT }), /severity/);
    assert.throws(() => buildErrorRow({ project: 'p', kind: 'rpc', severity: 'error', subject: 'x', source: 's', readAt: AT, detail: { private_key: 'x' } }), /secret/);
  });

  it('writes public.error_log and falls back to public.cell_log only when error_log is missing', async () => {
    const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SECRET_KEY: 'k' };
    const seen: string[] = [];
    const ok = await writeError(
      { project: 'aave-keeper-base', kind: 'rpc', severity: 'error', subject: 'down', source: 'test', readAt: AT },
      { env, fetchImpl: async (url) => { seen.push(url); return { status: 201, text: async () => '' }; } },
    );
    assert.equal(ok.ok, true);
    if (ok.ok) assert.equal(ok.table, 'error_log');
    assert.match(seen[0] ?? '', /\/rest\/v1\/error_log$/);

    const fallbackCalls: string[] = [];
    const fallback = await writeError(
      { project: 'aave-keeper-base', kind: 'rpc', severity: 'error', subject: 'down', source: 'test', readAt: AT },
      {
        env,
        fetchImpl: async (url) => {
          fallbackCalls.push(url);
          if (url.endsWith('/error_log')) return { status: 404, text: async () => '{"code":"PGRST205","message":"Could not find the table"}' };
          return { status: 201, text: async () => '' };
        },
      },
    );
    assert.equal(fallback.ok, true);
    if (fallback.ok) assert.equal(fallback.table, 'cell_log');
    assert.match(fallbackCalls[1] ?? '', /\/rest\/v1\/cell_log$/);

    const hardFail = await writeError(
      { project: 'aave-keeper-base', kind: 'rpc', severity: 'error', subject: 'down', source: 'test', readAt: AT },
      { env, fetchImpl: async () => ({ status: 503, text: async () => 'down' }) },
    );
    assert.equal(hardFail.ok, false);
    assert.match(hardFail.ok ? '' : hardFail.reason, /FAILED error_log http 503/);

    const noUrl = await writeError({ project: 'p', kind: 'rpc', severity: 'error', subject: 'x', source: 's', readAt: AT }, { env: {} });
    assert.equal(noUrl.ok, false);
    assert.match(noUrl.ok ? '' : noUrl.reason, /no-url/);
  });

  it('reads new errors since a timestamp and falls back to cell_log', async () => {
    const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
    const since = '2026-12-22T01:00:00Z';
    const seen: string[] = [];
    const read = await readErrorsSince(since, {
      env,
      fetchImpl: async (url) => {
        seen.push(url);
        return { status: 200, text: async () => JSON.stringify([{ id: 1, subject: 'down', severity: 'error' }]) };
      },
    });
    assert.equal(read.ok, true);
    if (read.ok) {
      assert.equal(read.table, 'error_log');
      assert.equal(read.rows.length, 1);
    }
    assert.match(seen[0] ?? '', /ts=gt\.2026-12-22T01%3A00%3A00\.000Z/);
    const fallback = await readErrorsSince(since, {
      env,
      fetchImpl: async (url) =>
        url.includes('/error_log')
          ? { status: 404, text: async () => '{"code":"PGRST205"}' }
          : { status: 200, text: async () => '[]' },
    });
    assert.equal(fallback.ok, true);
    if (fallback.ok) assert.equal(fallback.table, 'cell_log');
    const badSince = await readErrorsSince('not-a-time', { env });
    assert.equal(badSince.ok, false);
    assert.match(badSince.ok ? '' : badSince.reason, /bad-since/);
  });

  it('reads errors when the Supabase key is named SUPABASE_SERVICE_PRIVATE', async () => {
    const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_PRIVATE: 'private-key-name-only' };
    const read = await readErrorsSince('2026-12-22T01:00:00Z', {
      env,
      fetchImpl: async () => ({ status: 200, text: async () => '[]' }),
    });
    assert.equal(read.ok, true, read.ok ? '' : read.reason);
    if (read.ok) assert.equal(read.table, 'error_log');
  });
});

describe('shared ladder vocabulary', () => {
  it('defines error, success, money and decisions once from info to solomon_review and ends in both shared tables', () => {
    assert.deepEqual([...LADDER_NAMES], ['error', 'success', 'money', 'decisions']);
    assert.deepEqual([...LADDER_END_TABLES], ['shared_lessons', 'known_issues']);
    assert.deepEqual(validateLadderVocabulary(), []);
    for (const name of LADDER_NAMES) {
      const trail = buildLessonRow({
        project: 'aave-keeper-base',
        ladder: name,
        trail: name === 'error'
          ? FULL_TRAIL
          : name === 'success'
            ? ['info', 'win', 'notable', 'milestone', 'solomon_review']
            : name === 'money'
              ? ['info', 'expected', 'pending', 'confirmed', 'solomon_review']
              : ['info', 'proposed', 'reviewed', 'applied', 'solomon_review'],
        cause: 'cause',
        lesson: 'lesson',
        source: 'test',
        readAt: AT,
      });
      assert.equal(trail.read_at_pt, PT);
      assert.equal(pacificTime(AT), PT);
      assert.deepEqual(trail.payload.end_tables, ['shared_lessons', 'known_issues']);
      assert.deepEqual(validateTrail(name, trail.payload.trail), []);
    }
    assert.throws(() => pacificTime('nope'), /valid time/);
  });

  it('fails when a ladder rung is skipped or the trail does not end at solomon_review', () => {
    assert.ok(validateTrail('error', ['info', 'error', 'critical', 'solomon_review']).some((error: string) => error.includes('rung skipped')));
    assert.ok(validateTrail('error', ['warn', 'error', 'critical', 'solomon_review']).some((error: string) => error.includes('starts at warn')));
    assert.ok(validateTrail('error', ['info', 'warn', 'error', 'critical']).some((error: string) => error.includes('missing solomon_review')));
    assert.throws(
      () => buildLessonRow({ project: 'p', ladder: 'error', trail: ['info', 'critical', 'solomon_review'], cause: 'c', lesson: 'l', source: 's', readAt: AT }),
      /rung skipped/,
    );
  });

  it('rejects a dropped error row, a closed error with no lesson and a missing source or Pacific time', () => {
    const good = {
      errors: [{ id: 1, signature: 'aave-keeper-base:rpc:down' }],
      records: [{ error_id: 1, ladder: 'error', trail: FULL_TRAIL, status: 'closed', lesson_ref: 'shared_lessons:7', known_issue_signature: 'aave-keeper-base:rpc:down' }],
      lessons: [{ ref: 'shared_lessons:7', cause: 'down', lesson: 'fix', source: 'solomon:error_log:1', read_at_pt: PT, payload: { end_tables: ['shared_lessons', 'known_issues'] } }],
      known_issues: [{ signature: 'aave-keeper-base:rpc:down', solomon_feedback_ref: 'shared_lessons:7' }],
    };
    assert.deepEqual(validateRecordDocument(good), []);

    const dropped = { ...good, records: [] };
    assert.ok(validateRecordDocument(dropped).some((error: string) => error.includes('error row dropped')));

    const markedDrop = { ...good, records: [{ ...good.records[0], status: 'dropped' }] };
    assert.ok(validateRecordDocument(markedDrop).some((error: string) => error.includes('status dropped')));

    const noLesson = { ...good, lessons: [] };
    assert.ok(validateRecordDocument(noLesson).some((error: string) => error.includes('lesson missing for closed error')));

    const skipped = { ...good, records: [{ ...good.records[0], trail: ['info', 'error', 'critical', 'solomon_review'] }] };
    assert.ok(validateRecordDocument(skipped).some((error: string) => error.includes('rung skipped')));

    const badTime = { ...good, lessons: [{ ...good.lessons[0], read_at_pt: '2026-12-22 18:00:00 UTC' }] };
    assert.ok(validateRecordDocument(badTime).some((error: string) => error.includes('California time')));

    const noSource = { ...good, lessons: [{ ...good.lessons[0], source: '' }] };
    assert.ok(validateRecordDocument(noSource).some((error: string) => error.includes('has no source')));
  });
});

describe('Solomon pass', () => {
  it('reads new errors, writes a lesson, fills known_issues.solomon_feedback_ref and posts needs_help and needs_approval', async () => {
    const tempBoards = tempFile(readFileSync(join(ROOT, 'data', 'agent-boards.json'), 'utf8'), 'agent-boards.json');
    const agentsText = readFileSync(join(ROOT, 'AGENTS.md'), 'utf8');
    const calls: Array<{ method: string; url: string; body: unknown; prefer: string }> = [];
    const errors = [
      { id: 11, ts: AT, project: 'aave-keeper-base', kind: 'rpc', severity: 'error', subject: 'RPC read failed', signature: 'aave-keeper-base:rpc:rpc read failed' },
      { id: 12, ts: AT, project: 'aave-keeper-base', kind: 'money', severity: 'critical', subject: 'payout balance unknown', signature: 'aave-keeper-base:money:payout balance unknown' },
    ];
    const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SECRET_KEY: 'secret-key' };
    const fetchImpl = async (url: string, init: RequestInit) => {
      const headers = init.headers as Record<string, string>;
      calls.push({ method: init.method ?? 'GET', url, body: init.body ? JSON.parse(String(init.body)) : undefined, prefer: headers.prefer ?? '' });
      if ((init.method ?? 'GET') === 'GET' && url.includes('/error_log')) {
        return { status: 200, text: async () => JSON.stringify(errors) };
      }
      if (url.includes('/shared_lessons')) return { status: 201, text: async () => JSON.stringify([{ id: 7 }]) };
      if (url.includes('/known_issues')) return { status: 201, text: async () => '' };
      return { status: 404, text: async () => 'unexpected' };
    };
    try {
      const result = await runSolomon({
        since: '2026-12-22T00:00:00Z',
        now: AT,
        env,
        fetchImpl,
        boardsFile: tempBoards.file,
        agentsText,
      });
      assert.equal(result.ok, true, result.ok ? '' : result.reason);
      if (!result.ok) return;
      assert.equal(result.read, 2);
      assert.equal(result.lessons, 2);
      assert.equal(result.known_issues, 2);
      assert.equal(result.boards_posted, 2);

      const lessonCalls = calls.filter((call) => call.url.includes('/shared_lessons'));
      assert.equal(lessonCalls.length, 2);
      for (const call of lessonCalls) {
        const row = call.body as Record<string, unknown>;
        assert.equal(row.project, 'aave-keeper-base');
        assert.equal(row.outcome, 'loss');
        const payload = row.payload as { detail?: { error_id?: unknown } };
        assert.equal(row.source, `solomon:error_log:${String(payload.detail?.error_id)}`);
        assert.match(String(row.read_at_pt), /PST$/);
        assert.deepEqual((row.payload as Record<string, unknown>).end_tables, ['shared_lessons', 'known_issues']);
        assert.deepEqual((row.payload as Record<string, unknown>).trail, FULL_TRAIL);
      }
      const issueCalls = calls.filter((call) => call.url.includes('/known_issues'));
      assert.equal(issueCalls.length, 2);
      for (const call of issueCalls) {
        const row = (call.body as Array<Record<string, unknown>>)[0] ?? {};
        assert.equal(row.solomon_feedback_ref, 'shared_lessons:7');
        assert.equal(row.status, 'open');
        assert.match(call.url, /on_conflict=signature/);
        assert.match(call.prefer, /merge-duplicates/);
      }
      const boards = JSON.parse(readFileSync(tempBoards.file, 'utf8'));
      const tier1 = (boards.boards as Array<{ tier: number; rows: Array<{ agent: string; status: string; question?: string }> }>).find((b) => b.tier === 1);
      const tier2 = (boards.boards as Array<{ tier: number; rows: Array<{ task: string; agent: string; status: string }> }>).find((b) => b.tier === 2);
      assert.ok(tier1 !== undefined && tier2 !== undefined);
      assert.equal(tier1.rows.filter((row) => row.agent === 'solomon' && row.status === 'needs_help').length, 1);
      assert.equal(tier1.rows.filter((row) => row.agent === 'solomon' && row.status === 'needs_approval').length, 1);
      assert.equal(tier2?.rows.filter((row) => row.task.startsWith('solomon:') && row.status === 'needs_approval').length, 1);
      for (const row of tier1.rows.filter((entry) => entry.agent === 'solomon')) {
        assert.match(JSON.stringify(row), /shared_lessons:7/);
      }
      assert.deepEqual(validateBoards(boards, agentsText), []);
      assert.equal(calls.some((call) => JSON.stringify(call).includes('secret-key')), false);
    } finally {
      rmSync(tempBoards.dir, { recursive: true, force: true });
    }
  });

  it('reports FAILED and writes nothing when the URL or key is missing or the table write fails', async () => {
    const missing = await runSolomon({ env: {}, now: AT });
    assert.equal(missing.ok, false);
    assert.match(missing.ok ? '' : missing.reason, /no-url/);
    const failed = await runSolomon({
      env: { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SECRET_KEY: 'k' },
      now: AT,
      fetchImpl: async () => ({ status: 503, text: async () => 'down' }),
    });
    assert.equal(failed.ok, false);
    assert.match(failed.ok ? '' : failed.reason, /FAILED error_log http 503/);
  });
});

describe('error-ladders gate', () => {
  it('passes the real gate and names its wiring', () => {
    const gate = runCheck([]);
    assert.equal(gate.status, 0, gate.output);
    assert.match(gate.output, /error ladders OK: 4 ladders/);
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
    assert.equal(pkg.scripts?.['check:error-ladders'], 'node scripts/check-error-ladders.mjs');
    assert.equal(pkg.scripts?.solomon, 'node scripts/solomon.mjs');
    assert.match(pkg.scripts?.verify ?? '', /npm run check:error-ladders/);
    assert.match(pkg.scripts?.['test:relay'] ?? '', /keeper-webhook\.test\.mjs/);
    assert.match(pkg.scripts?.test ?? '', /tests\/\*\.test\.ts/);
  });

  it('exits 1 when an error row is dropped, a closed error has no lesson, or a rung is skipped; exits 0 on the good records', () => {
    const good = {
      errors: [{ id: 1 }],
      records: [{ error_id: 1, ladder: 'error', trail: FULL_TRAIL, status: 'closed', lesson_ref: 'shared_lessons:1', known_issue_signature: 'sig' }],
      lessons: [{ ref: 'shared_lessons:1', cause: 'c', lesson: 'l', source: 's', read_at_pt: PT, payload: { end_tables: ['shared_lessons', 'known_issues'] } }],
      known_issues: [{ signature: 'sig', solomon_feedback_ref: 'shared_lessons:1' }],
    };
    const cases: Array<[string, unknown, RegExp]> = [
      ['good', good, /error ladders OK/],
      ['dropped', { ...good, records: [] }, /error row dropped/],
      ['no-lesson', { ...good, lessons: [] }, /lesson missing for closed error/],
      ['skipped', { ...good, records: [{ ...good.records[0], trail: ['info', 'error', 'critical', 'solomon_review'] }] }, /rung skipped/],
    ];
    for (const [name, doc, pattern] of cases) {
      const temp = tempFile(JSON.stringify(doc, null, 2), `${name}.json`);
      try {
        const result = runCheck([temp.file]);
        assert.equal(result.status, name === 'good' ? 0 : 1, `${name}: ${result.output}`);
        assert.match(result.output, pattern, name);
      } finally {
        rmSync(temp.dir, { recursive: true, force: true });
      }
    }
  });
});
