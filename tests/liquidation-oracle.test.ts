import { readFileSync } from 'node:fs';
// PURPOSE: Rules, scorecard and miss-feedback regression tests for the liquidation oracle.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPrediction,
  computeTrend,
  confidenceLabel,
  crossedBelowOne,
  DEFAULT_ORACLE_RULE,
  deriveRuleWithFeedback,
  missReasonForDrop,
  predictionConfidence,
  scoreDrop,
  summarizeAccuracy,
  type OracleSample,
  type ScoreRow,
} from '../src/liquidation-oracle.js';
import { dangerListText } from '../scripts/liquidation-oracle.js';

const HOUR = 3_600_000;
const READ_AT = Date.UTC(2027, 0, 2, 0, 0, 0);

function samples(points: Array<[number, number, number]>): OracleSample[] {
  return points.map(([block, hoursAgo, health]) => ({
    block,
    readAtMs: READ_AT - hoursAgo * HOUR,
    health,
  }));
}

function input(overrides: Partial<Parameters<typeof buildPrediction>[0]> = {}) {
  return {
    chain: 'ethereum',
    chainId: 1,
    account: '0xabc0000000000000000000000000000000000001',
    block: 1000,
    readAtMs: READ_AT,
    health: 1.03,
    debtUsd: 500_000,
    collateralUsd: 600_000,
    collMix: ['weETH'],
    debtMix: ['WETH'],
    history: samples([
      [900, 4, 1.033],
      [950, 2, 1.0315],
      [990, 0.5, 1.0305],
    ]),
    ...overrides,
  };
}

test('oracle: a falling debt account in the danger zone yields one prediction with every required field', () => {
  const outcome = buildPrediction(input());
  assert.equal(outcome.reason, null);
  assert.ok(outcome.prediction);
  const p = outcome.prediction;
  assert.equal(p.account, '0xabc0000000000000000000000000000000000001');
  assert.equal(p.chain, 'ethereum');
  assert.equal(p.block, 1000);
  assert.match(p.timePt, /^2027-01-\d{2} \d{2}:\d{2}:\d{2} PST$/);
  assert.equal(p.health, 1.03);
  assert.equal(p.debtUsd, 500_000);
  assert.deepEqual(p.collMix, ['weETH']);
  assert.deepEqual(p.debtMix, ['WETH']);
  assert.ok(p.trendPerHour > 0);
  assert.ok(p.trendWindowHours > 0);
  assert.ok(p.samples >= 3);
  assert.ok(p.estimatedHoursToDrop > 0);
  assert.ok(p.estimatedDropAtMs > p.readAtMs);
  assert.match(p.estimatedDropTimePt, /^2027-01-\d{2} \d{2}:\d{2}:\d{2} PST$/);
  assert.ok(p.confidence >= 0 && p.confidence <= 1);
  assert.equal(p.ruleVersion, DEFAULT_ORACLE_RULE.version);
});

test('oracle: a failed read, no debt, outside-zone or rising health never becomes a prediction', () => {
  assert.deepEqual(buildPrediction(input({ health: Number.NaN })), { prediction: null, reason: 'failed_read' });
  assert.deepEqual(buildPrediction(input({ debtUsd: 0 })), { prediction: null, reason: 'no_debt' });
  assert.deepEqual(buildPrediction(input({ health: 1.06 })), { prediction: null, reason: 'outside_danger_zone' });
  assert.deepEqual(buildPrediction(input({ health: 0.99 })), { prediction: null, reason: 'already_below_one' });
  const rising = buildPrediction(
    input({
      health: 1.03,
      history: samples([
        [900, 4, 1.02],
        [950, 2, 1.025],
        [990, 0.5, 1.029],
      ]),
    }),
  );
  assert.deepEqual(rising, { prediction: null, reason: 'not_falling' });
});

test('oracle: a single read has no trend and a flat trend is not falling', () => {
  const one = computeTrend(samples([[1000, 0, 1.03]]));
  assert.equal(one.ok, false);
  assert.equal(one.reason, 'insufficient_samples');
  const flat = computeTrend(
    samples([
      [900, 2, 1.03],
      [1000, 0, 1.03],
    ]),
  );
  assert.equal(flat.ok, false);
  assert.equal(flat.reason, 'not_falling');
});

test('oracle: confidence is bounded, monotone in evidence and labelled', () => {
  const weak = predictionConfidence({ health: 1.049, samples: 2, windowHours: 0.02, fallPerHour: 0.0002 });
  const strong = predictionConfidence({ health: 1.001, samples: 6, windowHours: 8, fallPerHour: 0.01 });
  assert.ok(weak >= 0 && weak <= 1);
  assert.ok(strong >= 0 && strong <= 1);
  assert.ok(strong > weak);
  assert.equal(confidenceLabel(strong), 'high');
  assert.equal(confidenceLabel(0.1), 'low');
});

test('oracle: a drop below 1.00 is recorded only on the crossing, never twice below the line', () => {
  assert.equal(crossedBelowOne(1.01, 0.999), true);
  assert.equal(crossedBelowOne(1.0, 0.999), true);
  assert.equal(crossedBelowOne(0.99, 0.98), false);
  assert.equal(crossedBelowOne(null, 0.99), true);
  assert.equal(crossedBelowOne(1.01, 1.0), false);
});

test('oracle: scoreDrop grades HIT, EARLY, LATE and MISS against the latest earlier prediction', () => {
  const prediction = {
    id: 7,
    chain: 'ethereum',
    account: '0xabc0000000000000000000000000000000000001',
    block: 1000,
    readAtMs: READ_AT - 10 * HOUR,
    timePt: '2027-01-01 15:00:00 PST',
    estimatedDropAtMs: READ_AT,
    estimatedHoursToDrop: 10,
    ruleVersion: DEFAULT_ORACLE_RULE.version,
  };
  const drop = {
    eventKey: 'crossed_below_one:ethereum:0xabc0000000000000000000000000000000000001:2000',
    chain: 'ethereum',
    account: '0xabc0000000000000000000000000000000000001',
    block: 2000,
    occurredAtMs: READ_AT,
  };
  const hit = scoreDrop(drop, [prediction]);
  assert.equal(hit.score, 'HIT');
  assert.equal(hit.leadTimeHours, 10);
  const early = scoreDrop({ ...drop, occurredAtMs: READ_AT + 6 * HOUR }, [prediction]);
  assert.equal(early.score, 'EARLY');
  const late = scoreDrop({ ...drop, occurredAtMs: READ_AT - 6 * HOUR }, [prediction]);
  assert.equal(late.score, 'LATE');
  const miss = scoreDrop({ ...drop, missHint: 'jump_from_above_zone' }, []);
  assert.equal(miss.score, 'MISS');
  assert.equal(miss.missReason, 'jump_from_above_zone');
  const later = scoreDrop(drop, [prediction, { ...prediction, id: 8, block: 1500, readAtMs: READ_AT - 2 * HOUR, estimatedDropAtMs: READ_AT }]);
  assert.equal(later.predictionId, 8);
});

test('oracle: a plateau then drop miss is reported with its reason', () => {
  const history = samples([
    [800, 6, 1.04],
    [900, 4, 1.04],
    [1000, 2, 1.04],
  ]);
  const reason = missReasonForDrop(
    { chain: 'ethereum', account: '0xabc0000000000000000000000000000000000001', block: 2000 },
    history,
  );
  assert.equal(reason, 'not_falling');
  const jumpReason = missReasonForDrop(
    { chain: 'ethereum', account: '0xabc0000000000000000000000000000000000001', block: 2000 },
    samples([[1000, 0.5, 1.06]]),
  );
  assert.equal(jumpReason, 'jump_from_above_zone');
});

test('oracle: every MISS feeds back into the rule and the jump miss regression turns red without it', () => {
  const accountInput = input({
    health: 1.058,
    history: samples([
      [900, 3, 1.064],
      [950, 2, 1.061],
      [990, 1, 1.059],
    ]),
  });
  // Base rule: 1.058 is outside the 1.05 danger zone, so this is a MISS.
  const before = buildPrediction(accountInput, DEFAULT_ORACLE_RULE);
  assert.equal(before.prediction, null);
  assert.equal(before.reason, 'outside_danger_zone');

  const drop = {
    eventKey: 'crossed_below_one:ethereum:0xabc0000000000000000000000000000000000001:2000',
    chain: 'ethereum',
    account: '0xabc0000000000000000000000000000000000001',
    block: 2000,
    occurredAtMs: READ_AT + 2 * HOUR,
    missHint: 'jump_from_above_zone',
  };
  const miss = scoreDrop(drop, []);
  assert.equal(miss.score, 'MISS');
  const feedback = deriveRuleWithFeedback([miss]);
  assert.deepEqual(feedback.feedback.missCounts, { jump_from_above_zone: 1 });
  assert.equal(feedback.rule.dangerZone, 1.06);
  assert.match(feedback.rule.version, /feedback\(danger_zone=1\.06/);

  const after = buildPrediction(accountInput, feedback.rule);
  assert.ok(after.prediction, 'the widened danger zone must now predict the account');
  assert.equal(after.prediction.ruleVersion, feedback.rule.version);

  const scored = scoreDrop(drop, [{ ...after.prediction, id: 1, estimatedDropAtMs: READ_AT + 2 * HOUR }], feedback.rule);
  assert.equal(scored.score, 'HIT');
});

test('oracle: a slow-trend miss lowers the fall floor and a short-history miss lengthens the window', () => {
  const feedback = deriveRuleWithFeedback([
    { score: 'MISS', missReason: 'trend_too_small' },
    { score: 'MISS', missReason: 'trend_too_small' },
    { score: 'MISS', missReason: 'insufficient_samples' },
  ]);
  assert.equal(feedback.rule.minFallPerHour, DEFAULT_ORACLE_RULE.minFallPerHour / 4);
  assert.equal(feedback.rule.maxHistoryHours, 36);
  assert.equal(feedback.feedback.missCounts.trend_too_small, 2);
  const many = Array.from({ length: 50 }, () => ({ score: 'MISS' as const, missReason: 'jump_from_above_zone' }));
  assert.equal(deriveRuleWithFeedback(many).rule.dangerZone, 1.1);
});

test('oracle: accuracy reports hits vs misses, average lead time and every miss reason', () => {
  const rows: ScoreRow[] = [
    { score: 'HIT', leadTimeHours: 4, missReason: null },
    { score: 'HIT', leadTimeHours: 6, missReason: null },
    { score: 'EARLY', leadTimeHours: 8, missReason: null },
    { score: 'LATE', leadTimeHours: 2, missReason: null },
    { score: 'MISS', leadTimeHours: null, missReason: 'jump_from_above_zone' },
    { score: 'MISS', leadTimeHours: null, missReason: 'jump_from_above_zone' },
    { score: 'MISS', leadTimeHours: null, missReason: 'not_falling' },
  ].map((row, index) => ({
    dropKey: `drop-${index}`,
    chain: 'ethereum',
    account: '0xabc0000000000000000000000000000000000001',
    dropBlock: index + 1,
    actualDropAtMs: READ_AT,
    dropTimePt: '2027-01-01 16:00:00 PST',
    predictionId: row.score === 'MISS' ? null : index,
    predictionBlock: row.score === 'MISS' ? null : 1,
    predictionTimePt: null,
    predictedDropAtMs: null,
    predictedHoursToDrop: null,
    leadTimeHours: row.leadTimeHours,
    score: row.score as ScoreRow['score'],
    missReason: row.missReason,
    ruleVersion: DEFAULT_ORACLE_RULE.version,
  }));
  const accuracy = summarizeAccuracy(rows);
  assert.equal(accuracy.total, 7);
  assert.equal(accuracy.hits, 2);
  assert.equal(accuracy.early, 1);
  assert.equal(accuracy.late, 1);
  assert.equal(accuracy.misses, 3);
  assert.equal(accuracy.hitRate, 0.2857);
  assert.equal(accuracy.averageLeadHoursHit, 5);
  assert.equal(accuracy.averageLeadHoursMatched, 5);
  assert.deepEqual(accuracy.missReasons, { jump_from_above_zone: 2, not_falling: 1 });
  const empty = summarizeAccuracy([]);
  assert.equal(empty.hitRate, null);
  assert.equal(empty.averageLeadHoursHit, null);
});


test('oracle: report-only danger list is NOT READ and never zero when no chain was read', () => {
  assert.equal(dangerListText([]), 'NOT READ (report only; no chain read)');
  assert.equal(dangerListText([{ chain: 'base', danger: 0 }]), '0 (base=0)');
});


test('oracle: runner reads the reserve mix from the confirmed data provider and logs failed mix reads', () => {
  const source = readFileSync(new URL('../scripts/liquidation-oracle.ts', import.meta.url), 'utf8');
  assert.match(source, /targets\.lending\.dataProvider/);
  assert.match(source, /address: dataProvider, abi: USER_RESERVE_ABI/);
  assert.match(source, /mix FAILED/);
});