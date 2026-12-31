// PURPOSE: Test file that checks command deck.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const SNAP_RAW = readFileSync(new URL('../docs/dashboard/snapshot.json', import.meta.url), 'utf8');
const HTML = readFileSync(new URL('../docs/dashboard/index.html', import.meta.url), 'utf8');
const REFRESH = readFileSync(new URL('../scripts/dashboard-refresh.mjs', import.meta.url), 'utf8');
const BUILD = readFileSync(new URL('../scripts/dashboard-build.mjs', import.meta.url), 'utf8');

type Item = {
  id?: string;
  name: string;
  priority: number;
  state: string[];
  next: string;
  source: string;
  readAtPt: string;
  readAtUtc: string;
  missingFields?: string;
  due?: string;
  daysLeft?: number;
};

type Snapshot = {
  schema: number;
  generatedAt: { utc: string; pt: string };
  topLine: { status: string; realMoneyInUsd: number | null; source: string; readAtPt: string; tables: Record<string, { status: string; count: number | null }> };
  singleNextAction: { action: string; due: string; daysLeft: number; why: string; source: string; readAtPt: string };
  sources: Array<{ id: string; name: string; status: string; readAtPt: string }>;
  projects: Item[];
  jobs: Item[];
  grants: Item[];
  leads: Item[];
  funding: Item[];
};

const snapshot = JSON.parse(SNAP_RAW) as Snapshot;
const LISTS: Array<[string, Item[]]> = [
  ['projects', snapshot.projects],
  ['jobs', snapshot.jobs],
  ['grants', snapshot.grants],
  ['leads', snapshot.leads],
  ['funding', snapshot.funding],
];

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

test('the top line reports real money in and a verified zero only when every money table read succeeded', () => {
  assert.match(snapshot.generatedAt.pt, /(PST|PDT)$/);
  assert.match(snapshot.topLine.readAtPt, /(PST|PDT)$/);
  assert.ok(snapshot.topLine.source.includes('Supabase'));
  const tables = Object.entries(snapshot.topLine.tables);
  assert.ok(tables.length >= 10, 'money tables were not read');
  if (snapshot.topLine.status === 'verified') {
    assert.equal(snapshot.topLine.realMoneyInUsd, 0);
    for (const [name, t] of tables) {
      assert.equal(t.status, 'ok', `${name} failed but the top line claims verified`);
      assert.equal(t.count, 0, `${name} has rows`);
    }
  } else {
    assert.equal(snapshot.topLine.realMoneyInUsd, null, 'an unverified money line must not report a number');
    assert.ok(tables.some(([, t]) => t.status === 'FAILED'), 'a FAILED status needs a failed table read');
  }
});

test('the single next action names the NLnet deadline and its source', () => {
  assert.match(snapshot.singleNextAction.action, /NLnet/);
  assert.equal(snapshot.singleNextAction.due, '2027-01-03');
  assert.ok(snapshot.singleNextAction.why.length > 20);
  assert.ok(snapshot.singleNextAction.source.includes('Chenzo brief'));
  assert.match(snapshot.singleNextAction.readAtPt, /(PST|PDT)$/);
});

test('every requested project is present with a source and a California read time', () => {
  const ids = new Set(snapshot.projects.map((p) => p.id));
  for (const id of [
    'aave-keeper-base',
    'chronos-console',
    'chronos-console-v2',
    'chronos-api-product',
    'honeycomb',
    'honeycomb-cells',
    'honeycomb-mcp-server',
    'honeycomb-research',
    'property-leads',
    'secretary-app',
    'command-board',
    'sidequests',
    'hydra-termux',
  ]) {
    assert.ok(ids.has(id), `project row missing: ${id}`);
  }
  assert.ok(snapshot.projects.some((p) => /property leads/i.test(p.name)));
});

test('the jobs list names the three roles and the missing fields honestly', () => {
  assert.equal(snapshot.jobs.length, 3);
  const roles = snapshot.jobs.map((j) => j.name).join(' | ');
  assert.match(roles, /Supabase API Engineer/);
  assert.match(roles, /ClickHouse Senior Console Core API Engineer/);
  assert.match(roles, /Resend Backend Engineer Trust and Safety/);
  for (const job of snapshot.jobs) {
    assert.ok(job.missingFields && job.missingFields.length > 10, `job ${job.name} has no missing-fields line`);
    assert.match(job.missingFields, /Not recorded in any source read/);
  }
});

test('the grants list carries NLnet with its due date and the other six as unnamed', () => {
  const nlnet = snapshot.grants.find((g) => g.name === 'NLnet');
  assert.ok(nlnet, 'NLnet grant row missing');
  assert.equal(nlnet?.due, '2027-01-03');
  assert.equal(typeof nlnet?.daysLeft, 'number');
  assert.ok(snapshot.grants.some((g) => /Other 6 grants/.test(g.name)));
});

test('every list is ranked by priority and every row has a named source and a California read time', () => {
  const seen = new Set<string>();
  for (const [label, list] of LISTS) {
    assert.ok(list.length > 0, `${label} is empty`);
    let last = -1;
    for (const row of list) {
      assert.ok([0, 1, 2].includes(row.priority), `${label}/${row.name} has bad priority ${row.priority}`);
      assert.ok(row.priority >= last, `${label} is not sorted by priority at ${row.name}`);
      last = row.priority;
      for (const key of ['name', 'source', 'readAtPt', 'readAtUtc'] as const) {
        assert.ok(typeof row[key] === 'string' && row[key].length > 0, `${label}/${row.name} lost ${key}`);
      }
      assert.match(row.readAtPt, /(PST|PDT)$/, `${label}/${row.name} read time is not California time`);
      assert.ok(Array.isArray(row.state) && row.state.length > 0, `${label}/${row.name} has no state`);
      assert.ok(row.next && row.next.length > 0, `${label}/${row.name} has no next action`);
      seen.add(`${label}:${row.id ?? row.name}`);
    }
  }
  assert.ok(snapshot.funding.some((f) => /Paid API/.test(f.name)));
  assert.ok(snapshot.leads.some((l) => /Property leads/.test(l.name)));
});

test('the dashboard page carries the top line, the next action, every row and its read time', () => {
  assert.match(HTML, /Real money in so far/);
  if (snapshot.topLine.status === 'verified') assert.ok(HTML.includes('$0.00'));
  else assert.ok(HTML.includes('UNVERIFIED'));
  assert.ok(HTML.includes(esc(snapshot.singleNextAction.action)));
  assert.ok(HTML.includes('Single next action most likely to earn'));
  let cards = 0;
  for (const [label, list] of LISTS) {
    for (const row of list) {
      assert.ok(HTML.includes(esc(row.name)), `${label}/${row.name} is not rendered`);
      assert.ok(HTML.includes(esc(row.readAtPt)), `${label}/${row.name} read time is not rendered`);
      assert.match(row.readAtPt, /(PST|PDT)$/);
      cards += 1;
    }
  }
  const rendered = HTML.match(/<article class="card/g) || [];
  assert.ok(rendered.length >= cards, 'fewer cards rendered than snapshot rows');
  const attrs = [...HTML.matchAll(/data-read-pt="([^"]+)"/g)].map((m) => m[1] ?? '');
  assert.ok(attrs.length >= cards);
  for (const a of attrs) assert.match(a, /(PST|PDT)$/);
});

test('a failed source is shown as FAILED, and the scripts keep that rule', () => {
  for (const src of snapshot.sources) {
    assert.ok(src.status === 'ok' || src.status === 'FAILED', `unexpected source status ${src.status}`);
    assert.match(src.readAtPt, /(PST|PDT)$/);
    if (src.status === 'FAILED') assert.ok(/FAILED/.test(HTML), 'a failed source is not shown as FAILED');
  }
  assert.ok(REFRESH.includes('A failed read is recorded as FAILED'), 'D-05 anchor left the refresh script');
  assert.ok(REFRESH.includes("status: 'FAILED'"), 'refresh no longer marks failed reads');
  assert.ok(BUILD.includes('data-priority'), 'build lost the priority attribute');
  assert.ok(BUILD.includes('data-read-pt'), 'build lost the read-time attribute');
});

test('the snapshot and page do not leak a token or key shaped secret', () => {
  const patterns = [
    /eyJ[A-Za-z0-9_-]{12,}/,
    /gh[pousr]_[A-Za-z0-9]{20,}/,
    /github_pat_[A-Za-z0-9_]{20,}/,
    /sk-[A-Za-z0-9]{20,}/,
    /xox[baprs]-[A-Za-z0-9-]{10,}/,
    /SUPABASE_SERVICE_PRIVATE\s*=/,
    /GITHUB_TOKEN\s*=/,
  ];
  for (const pattern of patterns) {
    assert.ok(!pattern.test(SNAP_RAW), `snapshot matches secret pattern ${pattern}`);
    assert.ok(!pattern.test(HTML), `dashboard HTML matches secret pattern ${pattern}`);
  }
});
