// PURPOSE: Test file that checks ops.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MONITORED_TABLES, findings, parseProposals, proposalPrompt, unmonitoredTables, type MonitorInput } from '../src/ops.js';
import { TUNABLES } from '../src/tuning.js';

const NOW = Date.parse('2026-12-05T12:00:00.000Z');
const HOURS_AGO = (hours: number): string => new Date(NOW - hours * 3_600_000).toISOString();

function input(overrides: Partial<MonitorInput> = {}): MonitorInput {
  return {
    now: NOW,
    cursorUpdatedAt: HOURS_AGO(1),
    lastAuditTs: HOURS_AGO(1),
    maxDailyGasUsd: 100,
    counts: { executed7d: 1, unverified7d: 0, candidates24h: 1, skips24h: 1 },
    ...overrides,
  };
}

test('a healthy mirror produces no findings', () => {
  assert.deepEqual(findings(input()), []);
});

test('every table in the schema is either covered or exempt with a reason', () => {
  const schema = ['adjustments', 'audit_archives', 'audit_lines', 'executions', 'findings', 'ingest_cursor', 'policy_snapshots'];
  assert.equal(schema.length, MONITORED_TABLES.length + 1);
  assert.deepEqual(unmonitoredTables(schema), []);
  assert.deepEqual(unmonitoredTables([...schema, 'backups']), ['backups']);
  const reported = findings(input({ unmonitoredTables: ['backups'] }));
  assert.equal(reported[0]?.code, 'table_unmonitored');
  assert.equal(reported[0]?.severity, 'error');
  assert.equal(reported[0]?.subject, 'backups');
});

test('no cursor at all is an error, not an empty dashboard', () => {
  const codes = findings(input({ cursorUpdatedAt: undefined })).map((f) => f.code);
  assert.deepEqual(codes, ['sync_missing']);
});

test('a stale cursor and a silent keeper are separate warnings', () => {
  const codes = findings(input({ cursorUpdatedAt: HOURS_AGO(7), lastAuditTs: HOURS_AGO(13) })).map((f) => f.code);
  assert.deepEqual(codes.sort(), ['audit_silent', 'sync_stale']);
});

test('a halt is critical and a streak is an error', () => {
  const halted = findings(
    input({
      snapshot: { day: '2026-12-05', repaidUsdToday: 0, gasUsdToday: 0, consecutiveFailures: 3, raceLosses: 0, halted: true },
    }),
  );
  assert.equal(halted.find((f) => f.code === 'keeper_halted')?.severity, 'critical');
  assert.equal(halted.find((f) => f.code === 'failure_streak')?.severity, 'error');
});

test('gas at 80% of the daily cap warns before it refuses a trade', () => {
  const warned = findings(
    input({ snapshot: { day: '2026-12-05', repaidUsdToday: 0, gasUsdToday: 80, consecutiveFailures: 0, raceLosses: 0, halted: false } }),
  );
  assert.equal(warned.find((f) => f.code === 'gas_budget')?.severity, 'warn');
  const fine = findings(
    input({ snapshot: { day: '2026-12-05', repaidUsdToday: 0, gasUsdToday: 79, consecutiveFailures: 0, raceLosses: 0, halted: false } }),
  );
  assert.equal(fine.find((f) => f.code === 'gas_budget'), undefined);
});

test('an unverified payout is an error and a dormant buyer is informational', () => {
  const codes = findings(
    input({ counts: { executed7d: 0, unverified7d: 1, candidates24h: 5, skips24h: 5 } }),
  ).map((f) => f.code);
  assert.deepEqual(codes.sort(), ['no_execution', 'payout_unverified']);
});

test('one skip rule taking every decision is a warning', () => {
  const warned = findings(
    input({ counts: { executed7d: 0, unverified7d: 0, candidates24h: 0, skips24h: 200, topSkipRule: { rule: 'minProfitOverGasUsd', count: 199 } } }),
  );
  assert.equal(warned.find((f) => f.code === 'skip_dominance')?.severity, 'warn');
  const normal = findings(
    input({ counts: { executed7d: 0, unverified7d: 0, candidates24h: 0, skips24h: 200, topSkipRule: { rule: 'minProfitOverGasUsd', count: 120 } } }),
  );
  assert.equal(normal.find((f) => f.code === 'skip_dominance'), undefined);
});

test('proposals parse from an object, a bare array and a fenced block', () => {
  const one = JSON.stringify({ proposals: [{ knob: 'POLL_MS', value: 200, rationale: 'sweep latency is fine' }] });
  assert.equal(parseProposals(one).length, 1);
  assert.equal(parseProposals(`\`\`\`json\n${one}\n\`\`\``).length, 1);
  assert.equal(parseProposals(JSON.stringify([{ knob: 'HOT_MAX', value: 128, rationale: 'watchlist is truncated' }])).length, 1);
  assert.deepEqual(parseProposals('{"proposals":[]}'), []);
});

test('a money limit, an unknown knob or a missing rationale fails the whole answer', () => {
  assert.throws(
    () => parseProposals(JSON.stringify({ proposals: [{ knob: 'maxDailyGasUsd', value: 1, rationale: 'make it cheaper' }] })),
    /not an adjustable knob/,
  );
  assert.throws(
    () => parseProposals(JSON.stringify({ proposals: [{ knob: 'POLL_MS', value: 5_000, rationale: 'faster' }] })),
    /between 100 and 1000/,
  );
  assert.throws(
    () => parseProposals(JSON.stringify({ proposals: [{ knob: 'POLL_MS', value: 200, rationale: 'short' }] })),
    /no rationale/,
  );
  assert.throws(() => parseProposals('I think you should lower the gas limit.'), /not JSON/);
});

test('more than five proposals is refused rather than truncated', () => {
  const many = Array.from({ length: 6 }, () => ({ knob: 'POLL_MS', value: 200, rationale: 'a long enough reason' }));
  assert.throws(() => parseProposals(JSON.stringify({ proposals: many })), /at most 5/);
});

test('the prompt names only bounded knobs and forbids money limits', () => {
  const messages = proposalPrompt({
    findings: [],
    tunables: Object.entries(TUNABLES).map(([knob, spec]) => ({
      knob,
      current: spec.min,
      min: spec.min,
      max: spec.max,
      what: spec.what,
    })),
  });
  const system = messages[0]?.content ?? '';
  assert.match(system, /policy\.json is not yours to change/);
  for (const knob of Object.keys(TUNABLES)) assert.ok(system.includes(knob), `${knob} missing from the prompt`);
  assert.equal(messages[1]?.role, 'user');
});
