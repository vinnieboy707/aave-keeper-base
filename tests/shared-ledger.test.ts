import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  LOOP_MONITORED_KEEPER_PROJECT,
  LOOP_WRITER_PROJECT,
  PROJECT_LEDGER,
  RELAY_EXPECTED_ROUTES,
  SHARED_TABLES,
  aggregateLearning,
  checkLedgerContract,
  citeRules,
  reconcileLedgerAndRelay,
  recordLesson,
  type WorkspaceLiveSnapshot,
} from '../src/shared-ledger.js';

const AT = '2026-12-21 12:50 PT';
const LIVE_AT = '2026-12-30 17:49 PST';

function healthySnapshot(): WorkspaceLiveSnapshot {
  return {
    readAtPt: LIVE_AT,
    source: 'supabase cgahfflzotplqsanetbb + honeycomb-relay probe',
    existingPublicTables: [...SHARED_TABLES],
    loopProjects: [LOOP_WRITER_PROJECT, 'chronos', 'honeycomb', 'relay'],
    eventProjects: [LOOP_WRITER_PROJECT, 'chronos', 'honeycomb', 'relay'],
    relayProbes: RELAY_EXPECTED_ROUTES.map((route) => ({
      method: route.method,
      path: route.path,
      status: route.expectedUnauthStatus,
    })),
    tableRowCounts: {
      shared_project_registry: 8,
      shared_rules: 1,
    },
    relayDevicesQuiet: 0,
  };
}

describe('shared ledger', () => {
  it('maps all eight projects with writes, reads and status', () => {
    assert.equal(PROJECT_LEDGER.length, 8);
    const names = PROJECT_LEDGER.map((row) => row.project);
    for (const name of ['aave-keeper-base', 'Honeycomb', 'chronos-console', 'chronos-arb-contracts', 'property leads', 'honeycomb-research', 'cloud-brain', 'relay']) assert.ok(names.includes(name), name);
    for (const row of PROJECT_LEDGER) {
      assert.ok(row.writes.length > 0 && row.reads.length > 0, row.project);
      assert.ok(['LIVE', 'PARTIAL', 'NOT BUILT', 'FAILED'].includes(row.status));
    }
    assert.equal(SHARED_TABLES.length, 8);
  });

  it('fails when a write is never read or a read was never written', () => {
    assert.deepEqual(checkLedgerContract(), []);
    const unread = checkLedgerContract([{ project: 'a', role: 'r', writes: ['only_written'], reads: [], status: 'PARTIAL' }]);
    assert.ok(unread.some((e) => e.includes('write never read: only_written')));
    const unwritten = checkLedgerContract([{ project: 'a', role: 'r', writes: [], reads: ['never_written'], status: 'PARTIAL' }]);
    assert.ok(unwritten.some((e) => e.includes('read never written: never_written')));
  });

  it('records every win or loss with cause and lesson and refuses a blank cause', () => {
    const lesson = recordLesson({ project: 'aave-keeper-base', outcome: 'loss', cause: 'stale quote', lesson: 'refresh quote before send', source: 'replay', readAtPt: AT });
    assert.equal(lesson.cause, 'stale quote');
    assert.throws(() => recordLesson({ project: 'x', outcome: 'win', cause: ' ', lesson: 'l', source: 's', readAtPt: AT }), /cause is required/);
    assert.throws(() => recordLesson({ project: 'x', outcome: 'win', cause: 'c', lesson: ' ', source: 's', readAtPt: AT }), /lesson is required/);
    assert.throws(() => recordLesson({ project: 'x', outcome: 'win', cause: 'c', lesson: 'l', source: 's', readAtPt: 'tomorrow' }), /Pacific/);
  });

  it('aggregates lessons into shared rules and indicators and requires a citation before acting', () => {
    const lessons = [
      recordLesson({ project: 'Honeycomb', outcome: 'win', cause: 'fresh quote', lesson: 'replay only with fresh quote', source: 'bus', readAtPt: AT }),
      recordLesson({ project: 'aave-keeper-base', outcome: 'loss', cause: 'stale quote', lesson: 'skip stale quote', source: 'replay', readAtPt: AT }),
      recordLesson({ project: 'aave-keeper-base', outcome: 'loss', cause: 'stale quote', lesson: 'skip stale quote and log cost', source: 'replay', readAtPt: AT }),
    ];
    const { rules, indicators } = aggregateLearning(lessons);
    assert.equal(rules.length, 2);
    assert.equal(rules.find((r) => r.cause === 'stale quote')?.version, 2);
    assert.equal(indicators.find((i) => i.indicatorKey === 'lessons:win')?.value.count, 1);
    assert.equal(indicators.find((i) => i.indicatorKey === 'lessons:loss')?.value.count, 2);
    assert.equal(citeRules('aave-keeper-base', [], AT, 'trade-1').ok, false);
    const cited = citeRules('aave-keeper-base', rules, AT, 'trade-1');
    assert.equal(cited.ok, true);
  });

  it('returns zero drift findings for an aligned shared ledger and relay snapshot', () => {
    assert.deepEqual(reconcileLedgerAndRelay(healthySnapshot()), []);
  });

  it('flags missing shared tables and refuses an unreadable empty table list', () => {
    const missingBrain = healthySnapshot();
    const findings = reconcileLedgerAndRelay({
      ...missingBrain,
      existingPublicTables: SHARED_TABLES.filter((table) => table !== 'brain_memory'),
    });
    assert.equal(findings.length, 1);
    assert.equal(findings[0]?.kind, 'missing-table');
    assert.equal(findings[0]?.target, 'public.brain_memory');

    const unreadable = reconcileLedgerAndRelay({
      ...missingBrain,
      existingPublicTables: [],
    });
    assert.ok(unreadable.some((f) => f.kind === 'snapshot-unreadable' && f.target === 'public.tables'));
  });

  it('flags loop_projects mismatch when keeper is monitored while project_events uses block_recovery', () => {
    const findings = reconcileLedgerAndRelay({
      ...healthySnapshot(),
      loopProjects: [LOOP_MONITORED_KEEPER_PROJECT, 'chronos', 'honeycomb', 'relay'],
      eventProjects: [LOOP_WRITER_PROJECT, 'chronos', 'honeycomb', 'relay'],
    });
    assert.equal(findings.length, 1);
    assert.equal(findings[0]?.kind, 'loop-project-mismatch');
    assert.equal(findings[0]?.target, 'public.loop_projects');
  });

  it('flags undeployed 404 routes, unauthenticated 200 leaks, and failed relay probes', () => {
    const probes = RELAY_EXPECTED_ROUTES.map((route) => {
      if (route.path === '/errors') return { method: route.method, path: route.path, status: 404 };
      if (route.path === '/notes') return { method: route.method, path: route.path, status: 200 };
      if (route.path === '/health') return { method: route.method, path: route.path, status: 503 };
      return { method: route.method, path: route.path, status: route.expectedUnauthStatus };
    });
    const findings = reconcileLedgerAndRelay({
      ...healthySnapshot(),
      relayProbes: probes,
    });
    assert.ok(findings.some((f) => f.kind === 'undeployed-route' && f.target === 'GET /errors'));
    assert.ok(findings.some((f) => f.kind === 'unauthenticated-exposure' && f.target === 'GET /notes'));
    assert.ok(findings.some((f) => f.kind === 'probe-failed' && f.target === 'GET /health'));
  });

  it('refuses a non-Pacific readAtPt or blank source on live reconciliation snapshots', () => {
    assert.throws(
      () => reconcileLedgerAndRelay({ ...healthySnapshot(), readAtPt: '2026-12-31T01:49:00Z' }),
      /Pacific/,
    );
    assert.throws(
      () => reconcileLedgerAndRelay({ ...healthySnapshot(), source: '   ' }),
      /source is required/,
    );
  });

  it('reproduces the exact 2026-12-30 live Supabase and relay drift set without false alarms', () => {
    const live20261230: WorkspaceLiveSnapshot = {
      readAtPt: LIVE_AT,
      source: 'supabase cgahfflzotplqsanetbb + honeycomb-relay unauth probe',
      existingPublicTables: [
        'project_events',
        'shared_runbook',
        'shared_project_registry',
        'shared_lessons',
        'shared_rules',
        'shared_indicators',
        'shared_rule_citations',
      ],
      loopProjects: ['keeper', 'honeycomb', 'research', 'relay', 'portal', 'chronos', 'cascade'],
      eventProjects: ['chronos', 'block_recovery', 'relay', 'honeycomb'],
      relayProbes: [
        { method: 'GET', path: '/health', status: 200 },
        { method: 'GET', path: '/keeper', status: 401 },
        { method: 'POST', path: '/keeper', status: 401 },
        { method: 'GET', path: '/keeper/history', status: 401 },
        { method: 'GET', path: '/notes', status: 401 },
        { method: 'GET', path: '/errors', status: 404 },
        { method: 'GET', path: '/price', status: 404 },
        { method: 'POST', path: '/price', status: 404 },
        { method: 'GET', path: '/agent', status: 404 },
        { method: 'POST', path: '/agent', status: 404 },
      ],
      tableRowCounts: {
        shared_project_registry: 0,
        shared_rules: 0,
      },
      relayDevicesQuiet: 4,
    };
    const findings = reconcileLedgerAndRelay(live20261230);
    const keys = findings.map((f) => `${f.kind}:${f.target}`).sort();
    assert.deepEqual(keys, [
      'loop-project-mismatch:public.loop_projects',
      'missing-table:public.brain_memory',
      'quiet-relay-devices:public.relay_devices',
      'undeployed-route:GET /agent',
      'undeployed-route:GET /errors',
      'undeployed-route:GET /price',
      'undeployed-route:POST /agent',
      'undeployed-route:POST /price',
      'unseeded-table:public.shared_project_registry',
      'unseeded-table:public.shared_rules',
    ]);
  });
});
