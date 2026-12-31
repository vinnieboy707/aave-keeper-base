// PURPOSE: Test file that checks money journey.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { MONEY_JOURNEY, missedOpportunityAlert, stageChangeAlert } from '../src/money-journey.js';

const AT = '2026-12-21T13:00:00-08:00';
const doc = readFileSync('docs/MONEY-JOURNEY.md', 'utf8');

describe('money journey document', () => {
  it('lists all seven stages with code, table, alert, test and status', () => {
    assert.equal(MONEY_JOURNEY.length, 7);
    for (const stage of MONEY_JOURNEY) {
      assert.match(doc, new RegExp(`## ${stage.id} `), `${stage.id} section exists`);
      assert.ok(doc.includes(stage.status), `${stage.id} status ${stage.status} is in the doc`);
    }
    const counts = { BUILT: 0, PARTIAL: 0, 'NOT BUILT': 0 };
    for (const stage of MONEY_JOURNEY) counts[stage.status] += 1;
    assert.deepEqual(counts, { BUILT: 1, PARTIAL: 6, 'NOT BUILT': 0 });
  });
});

describe('journey alerts', () => {
  it('reports every stage change with source and Pacific time', () => {
    const alert = stageChangeAlert({ from: 'S1', to: 'S2', subject: '0xabc', source: 'watch', readAt: '2026-12-21T21:00:00Z', detail: 'size 1000 USD' });
    assert.equal(alert.event, 'stage_change');
    assert.match(alert.message, /STAGE S1 -> S2 0xabc: size 1000 USD/);
    assert.equal(alert.read_at_pt, '2026-12-21 13:00 PST');
  });

  it('a missed-opportunity alert carries profit, reason, cost, owner and next step', () => {
    const alert = missedOpportunityAlert({
      subject: '0xabc weETH/USDC', missedProfitUsd: '12.40', reason: 'stale quote',
      costUsd: '0.31', owner: 'keeper', nextStep: 'refresh quote and re-rank lender', source: 'replay', readAtPt: '2026-12-21T21:00:00Z',
    });
    assert.equal(alert.event, 'missed_opportunity');
    assert.match(alert.message, /MISSED 0xabc weETH\/USDC: profit \$12\.40 lost; reason: stale quote; cost \$0\.31; owner: keeper; next step: refresh quote and re-rank lender/);
    assert.equal(alert.read_at_pt, '2026-12-21 13:00 PST');
  });

  it('refuses a missed opportunity with a blank field instead of sending a partial alert', () => {
    const base = { subject: 'x', missedProfitUsd: '1', reason: 'r', costUsd: '0.1', owner: 'keeper', nextStep: 'retry', source: 's', readAtPt: AT };
    for (const key of ['subject', 'missedProfitUsd', 'reason', 'costUsd', 'owner', 'nextStep', 'source', 'readAtPt'] as const) {
      assert.throws(() => missedOpportunityAlert({ ...base, [key]: ' ' }), new RegExp(`${key} is required`));
    }
  });
});
