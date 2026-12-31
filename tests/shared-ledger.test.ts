// PURPOSE: Test file that checks shared ledger.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PROJECT_LEDGER, SHARED_TABLES, aggregateLearning, checkLedgerContract, citeRules, recordLesson } from '../src/shared-ledger.js';

const AT = '2026-12-21 12:50 PT';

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
});
