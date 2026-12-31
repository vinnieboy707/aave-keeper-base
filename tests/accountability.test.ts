// PURPOSE: Test file that checks accountability.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyFixProof,
  buildVpReport,
  issueSignature,
  issuesFromRows,
  loadAccountability,
  mergeKnownIssues,
  openIssues,
  runAccountabilityPass,
  type AccountabilityFetch,
  type KnownIssue,
} from '../src/accountability.js';

const AT = '2026-12-21T12:00:00-08:00';

function fakeSupabase(initial: { known?: KnownIssue[]; project_events?: unknown[] } = {}) {
  const db: Record<string, unknown[]> = {
    known_issues: initial.known ?? [],
    project_events: initial.project_events ?? [],
    vp_reports: [],
  };
  const calls: string[] = [];
  const fetchImpl: AccountabilityFetch = async (input, init) => {
    calls.push(`${init.method ?? 'GET'} ${input}`);
    const url = new URL(input);
    const table = url.pathname.split('/').pop() ?? '';
    if ((init.method ?? 'GET') === 'GET') {
      const rows = db[table] ?? [];
      return { status: 200, text: async () => JSON.stringify(rows) };
    }
    const rows = JSON.parse(String(init.body)) as Record<string, unknown>[];
    for (const row of rows) {
      const existing = db[table] as Record<string, unknown>[];
      const key = table === 'known_issues' ? 'signature' : 'report_key';
      const index = existing.findIndex((item) => item[key] === row[key]);
      if (index >= 0) existing[index] = row;
      else existing.push(row);
    }
    return { status: 201, text: async () => '' };
  };
  return { db, calls, fetchImpl };
}

describe('known_issues merge', () => {
  it('tracks pre-existing rows, reopens a fixed row seen again and never mutes', () => {
    const existing: KnownIssue[] = [
      {
        id: 1,
        signature: 'project_events:error:rpc down',
        source: 'project_events',
        severity: 'error',
        status: 'fixed',
        title: 'rpc down',
        detail: {},
        first_seen: '2026-12-20T00:00:00Z',
        last_seen: '2026-12-20T00:00:00Z',
        fix_ref: 'abc',
        proof: 'pass',
      },
      {
        id: 2,
        signature: 'project_events:error:old issue',
        source: 'project_events',
        severity: 'error',
        status: 'open',
        title: 'old issue',
        detail: {},
        first_seen: '2026-12-19T00:00:00Z',
        last_seen: '2026-12-19T00:00:00Z',
      },
    ];
    const observed = issuesFromRows('project_events', [{ id: 9, severity: 'error', subject: 'RPC down', ts: AT }], AT);
    const { next, added } = mergeKnownIssues(existing, observed, AT);
    assert.equal(added.length, 0);
    assert.equal(next.length, 2, 'the old open row is kept');
    assert.equal(next.find((row) => row.id === 1)?.status, 'open', 'a fixed issue seen again reopens');
    assert.equal(next.find((row) => row.id === 1)?.last_seen, AT);
  });

  it('requires a fix_ref and proof before a row can leave open', () => {
    const rows: KnownIssue[] = [{
      signature: 's', source: 'project_events', severity: 'error', status: 'open',
      title: 't', detail: {}, first_seen: AT, last_seen: AT,
    }];
    assert.throws(() => applyFixProof(rows, 's', { status: 'fixed', fix_ref: '', proof: 'x', at: AT }), /requires fix_ref and proof/);
    const fixed = applyFixProof(rows, 's', { status: 'verified', fix_ref: 'commit 123', proof: 'test pass', at: AT, solomon_feedback_ref: 'fb-1' });
    assert.equal(fixed[0]?.status, 'verified');
    assert.equal(fixed[0]?.solomon_feedback_ref, 'fb-1');
  });
});

describe('VP report', () => {
  it('lists every open issue on every run and marks a failed read FAILED, not empty', () => {
    const open: KnownIssue[] = [
      { id: 1, signature: 'a', source: 'project_events', severity: 'error', status: 'open', title: 'a', detail: {}, first_seen: AT, last_seen: AT },
      { id: 2, signature: 'b', source: 'project_events', severity: 'warn', status: 'fixing', title: 'b', detail: {}, first_seen: AT, last_seen: AT },
      { id: 3, signature: 'c', source: 'project_events', severity: 'error', status: 'verified', title: 'c', detail: {}, first_seen: AT, last_seen: AT },
    ];
    const good = buildVpReport({ reportKey: 'r1', readAt: AT, source: 'project_events', issues: open, newIssues: [], failedReads: [] });
    assert.equal(good.status, 'PASS');
    assert.deepEqual(good.open_issues.map((row) => row.id), [1, 2], 'verified issues are closed; all open and fixing rows are listed');
    assert.deepEqual(good.solomon_link.issue_ids, [1, 2]);
    const failed = buildVpReport({
      reportKey: 'r2', readAt: AT, source: 'project_events', issues: open, newIssues: [],
      failedReads: [{ source: 'project_events', reason: 'FAILED unreachable' }],
    });
    assert.equal(failed.status, 'FAILED');
    assert.equal(failed.summary.note, 'FAILED read: counts for that source are not zero');
    assert.equal(failed.open_issues.length, 2, 'the report still lists open issues');
  });
});

describe('accountability pass', () => {
  it('writes known_issues first, then a VP report that holds the pre-existing and new open issues', async () => {
    const fake = fakeSupabase({
      known: [{
        id: 5, signature: 'project_events:error:pre-existing', source: 'project_events', severity: 'error',
        status: 'open', title: 'pre-existing', detail: {}, first_seen: '2026-12-18T00:00:00Z', last_seen: '2026-12-18T00:00:00Z',
      }],
      project_events: [{ id: 1, severity: 'error', kind: 'rpc', subject: 'new failure', ts: AT, project: 'block_recovery' }],
    });
    const result = await runAccountabilityPass({
      source: 'project_events', readAt: AT, reportKey: 'vp-1',
      options: { env: { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'test-key' }, fetchImpl: fake.fetchImpl },
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.added, 1);
    assert.equal(result.report.open_issues.length, 2);
    assert.equal((fake.db.vp_reports ?? []).length, 1);
    assert.ok(fake.calls.some((call) => call.startsWith('POST') && call.includes('/known_issues')));
    assert.ok(fake.calls.some((call) => call.startsWith('POST') && call.includes('/vp_reports')));
  });

  it('reports FAILED when the source read fails and still stores a FAILED report', async () => {
    const calls: string[] = [];
    const fetchImpl: AccountabilityFetch = async (input, init) => {
      calls.push(`${init.method ?? 'GET'} ${input}`);
      if (input.includes('/project_events')) return { status: 503, text: async () => 'down' };
      if ((init.method ?? 'GET') === 'POST') return { status: 201, text: async () => '' };
      return { status: 200, text: async () => '[]' };
    };
    const result = await runAccountabilityPass({
      source: 'project_events', readAt: AT, reportKey: 'vp-fail',
      options: { env: { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'test-key' }, fetchImpl },
    });
    assert.equal(result.ok, false);
    assert.match(result.ok ? '' : result.reason, /FAILED http 503/);
    assert.ok(calls.some((call) => call.includes('/vp_reports')));
  });

  it('refuses a missing URL instead of returning zero issues', async () => {
    const result = await runAccountabilityPass({ source: 'project_events', readAt: AT, reportKey: 'x', options: { env: {} } });
    assert.equal(result.ok, false);
    assert.match(result.ok ? '' : result.reason, /no-url/);
  });
});

describe('accountability helpers', () => {
  it('builds a stable issue signature and lists only open or fixing issues', () => {
    assert.equal(issueSignature({ source: 'project_events', kind: 'rpc', subject: ' Node Down ' }), 'project_events:rpc:node down');
    const rows: KnownIssue[] = [
      { signature: 'a', source: 'project_events', severity: 'error', status: 'open', title: 'a', detail: {}, first_seen: AT, last_seen: AT },
      { signature: 'b', source: 'project_events', severity: 'warn', status: 'fixed', title: 'b', detail: {}, first_seen: AT, last_seen: AT },
      { signature: 'c', source: 'project_events', severity: 'warn', status: 'fixing', title: 'c', detail: {}, first_seen: AT, last_seen: AT },
    ];
    assert.deepEqual(openIssues(rows).map((row) => row.signature), ['a', 'c']);
  });

  it('loads known issues and source rows through an injected fetch', async () => {
    const loaded = await loadAccountability('project_events', {
      env: { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'test-key' },
      fetchImpl: async () => ({ status: 200, text: async () => '[]' }),
    });
    assert.equal(loaded.ok, true);
    if (!loaded.ok) return;
    assert.deepEqual(loaded.known, []);
    assert.deepEqual(loaded.sourceRows, []);
  });
});
