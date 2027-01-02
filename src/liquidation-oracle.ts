// PURPOSE: Pure prediction, drop detection and scorecard rules for the always-on liquidation oracle.
/**
 * Pure prediction, drop detection and scorecard rules for the always-on
 * liquidation oracle.
 *
 * A prediction is written only for an account with debt, health between 1.00
 * and the danger zone (default 1.05), and a measured fall from recent reads.
 * The estimate is linear: estimated hours to 1.00 = (health - 1) / fall per
 * hour. Confidence is a stated formula, never a free number.
 *
 * A drop is scored HIT, EARLY, LATE or MISS. A MISS feeds back into the rule:
 * a jump from above the zone widens the zone, a too-small trend lowers the
 * fall floor, and too few samples lengthens the history window. Every change
 * is named in the rule version stored with later predictions.
 *
 * Nothing here reads the network, the filesystem or a key, and nothing sends.
 */
import { formatLosAngelesTime } from './health-exact.js';

export const ORACLE_RULE_VERSION = 'liquidation-oracle/v1';
export const ORACLE_DANGER_ZONE = 1.05;
export const ORACLE_DROP_HEALTH = 1.0;
export const ORACLE_MAX_DANGER_ZONE = 1.1;
export const ORACLE_MIN_FALL_PER_HOUR_FLOOR = 0.00001;
export const ORACLE_MAX_HISTORY_HOURS = 72;

export interface OracleSample {
  block: number;
  readAtMs: number;
  health: number;
}

export interface OracleRule {
  version: string;
  dangerZone: number;
  minFallPerHour: number;
  minSamples: number;
  minWindowHours: number;
  maxHistoryHours: number;
  hitToleranceFraction: number;
  hitToleranceMinHours: number;
}

export const DEFAULT_ORACLE_RULE: OracleRule = {
  version: ORACLE_RULE_VERSION,
  dangerZone: ORACLE_DANGER_ZONE,
  minFallPerHour: 0.0002,
  minSamples: 2,
  minWindowHours: 1 / 60,
  maxHistoryHours: 24,
  hitToleranceFraction: 0.25,
  hitToleranceMinHours: 0.5,
};

export interface OracleFeedback {
  missCounts: Record<string, number>;
  adjustments: string[];
}

export interface AccountPredictionInput {
  chain: string;
  chainId: number;
  account: string;
  block: number;
  readAtMs: number;
  health: number;
  debtUsd: number;
  collateralUsd: number | null;
  collMix: readonly string[];
  debtMix: readonly string[];
  history: readonly OracleSample[];
}

export interface PredictionRecord {
  chain: string;
  chainId: number;
  account: string;
  block: number;
  readAtMs: number;
  timePt: string;
  health: number;
  debtUsd: number;
  collateralUsd: number | null;
  collMix: string[];
  debtMix: string[];
  trendPerHour: number;
  trendWindowHours: number;
  samples: number;
  estimatedHoursToDrop: number;
  estimatedDropAtMs: number;
  estimatedDropTimePt: string;
  confidence: number;
  ruleVersion: string;
}

export interface PredictionOutcome {
  prediction: PredictionRecord | null;
  reason: string | null;
}

export interface OracleDropInput {
  eventKey: string;
  chain: string;
  account: string;
  block: number;
  occurredAtMs: number;
  missHint?: string | null;
}

export interface ScoredPrediction {
  id?: number | string;
  chain: string;
  account: string;
  block: number;
  readAtMs: number;
  timePt?: string;
  estimatedDropAtMs: number;
  estimatedHoursToDrop: number;
  ruleVersion: string;
}

export interface ScoreRow {
  dropKey: string;
  chain: string;
  account: string;
  dropBlock: number;
  actualDropAtMs: number;
  dropTimePt: string;
  predictionId: number | string | null;
  predictionBlock: number | null;
  predictionTimePt: string | null;
  predictedDropAtMs: number | null;
  predictedHoursToDrop: number | null;
  leadTimeHours: number | null;
  score: 'HIT' | 'EARLY' | 'LATE' | 'MISS';
  missReason: string | null;
  ruleVersion: string;
}

export interface OracleAccuracy {
  total: number;
  hits: number;
  early: number;
  late: number;
  misses: number;
  hitRate: number | null;
  averageLeadHoursHit: number | null;
  averageLeadHoursMatched: number | null;
  hitSamples: number;
  matchedSamples: number;
  missReasons: Record<string, number>;
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

/** Dedupes by block keeping the latest read, sorts by time, and bounds the window. */
function recentSamples(history: readonly OracleSample[], maxHistoryHours: number): OracleSample[] {
  const byBlock = new Map<number, OracleSample>();
  for (const sample of history) {
    if (!finite(sample.block) || !finite(sample.readAtMs) || !finite(sample.health)) continue;
    if (sample.health <= 0) continue;
    byBlock.set(sample.block, sample);
  }
  const ordered = [...byBlock.values()].sort((a, b) => a.readAtMs - b.readAtMs || a.block - b.block);
  if (ordered.length === 0) return [];
  const latest = ordered[ordered.length - 1];
  if (latest === undefined) return [];
  const cutoff = latest.readAtMs - maxHistoryHours * 3_600_000;
  return ordered.filter((sample) => sample.readAtMs >= cutoff);
}

export interface TrendReading {
  ok: boolean;
  reason: string | null;
  samples: number;
  windowHours: number;
  fallPerHour: number | null;
  firstHealth: number | null;
  lastHealth: number | null;
}

/** Linear fall per hour over recent reads. A failed or short history says why. */
export function computeTrend(
  history: readonly OracleSample[],
  rule: OracleRule = DEFAULT_ORACLE_RULE,
): TrendReading {
  const samples = recentSamples(history, rule.maxHistoryHours);
  if (samples.length < rule.minSamples) {
    return {
      ok: false,
      reason: 'insufficient_samples',
      samples: samples.length,
      windowHours: 0,
      fallPerHour: null,
      firstHealth: samples[0]?.health ?? null,
      lastHealth: samples[samples.length - 1]?.health ?? null,
    };
  }
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (first === undefined || last === undefined) {
    return { ok: false, reason: 'insufficient_samples', samples: 0, windowHours: 0, fallPerHour: null, firstHealth: null, lastHealth: null };
  }
  const windowHours = (last.readAtMs - first.readAtMs) / 3_600_000;
  if (!(windowHours > 0) || windowHours < rule.minWindowHours) {
    return {
      ok: false,
      reason: 'window_too_short',
      samples: samples.length,
      windowHours: Math.max(0, windowHours),
      fallPerHour: null,
      firstHealth: first.health,
      lastHealth: last.health,
    };
  }
  const fallPerHour = (first.health - last.health) / windowHours;
  if (!Number.isFinite(fallPerHour) || fallPerHour <= 0) {
    return {
      ok: false,
      reason: 'not_falling',
      samples: samples.length,
      windowHours,
      fallPerHour: Number.isFinite(fallPerHour) ? fallPerHour : 0,
      firstHealth: first.health,
      lastHealth: last.health,
    };
  }
  return {
    ok: true,
    reason: null,
    samples: samples.length,
    windowHours,
    fallPerHour,
    firstHealth: first.health,
    lastHealth: last.health,
  };
}

/**
 * Confidence 0..1 from four stated parts: sample count, window length, fall
 * size and proximity to 1.00. Weights sum to one.
 */
export function predictionConfidence(
  input: { health: number; samples: number; windowHours: number; fallPerHour: number },
  rule: OracleRule = DEFAULT_ORACLE_RULE,
): number {
  const sampleScore = clamp01((input.samples - 1) / 4);
  const windowScore = clamp01(input.windowHours / 4);
  const fallScore = clamp01(input.fallPerHour / 0.005);
  const zoneWidth = Math.max(rule.dangerZone - 1, 1e-9);
  const proximityScore = clamp01(1 - (input.health - 1) / zoneWidth);
  const raw = 0.25 * sampleScore + 0.35 * windowScore + 0.25 * fallScore + 0.15 * proximityScore;
  return round(clamp01(raw), 4);
}

/** Writes one prediction only for a debt account in the danger zone with a measured fall. */
export function buildPrediction(
  input: AccountPredictionInput,
  rule: OracleRule = DEFAULT_ORACLE_RULE,
): PredictionOutcome {
  if (!finite(input.health) || input.health <= 0) return { prediction: null, reason: 'failed_read' };
  if (!finite(input.debtUsd) || input.debtUsd <= 0) return { prediction: null, reason: 'no_debt' };
  if (input.health <= ORACLE_DROP_HEALTH) return { prediction: null, reason: 'already_below_one' };
  if (input.health >= rule.dangerZone) return { prediction: null, reason: 'outside_danger_zone' };
  const history: OracleSample[] = [
    ...input.history,
    { block: input.block, readAtMs: input.readAtMs, health: input.health },
  ];
  const trend = computeTrend(history, rule);
  if (!trend.ok || trend.fallPerHour === null) {
    return { prediction: null, reason: trend.reason ?? 'no_trend' };
  }
  if (trend.fallPerHour < rule.minFallPerHour) {
    return { prediction: null, reason: 'trend_too_small' };
  }
  const estimatedHoursToDrop = (input.health - 1) / trend.fallPerHour;
  if (!Number.isFinite(estimatedHoursToDrop) || estimatedHoursToDrop <= 0) {
    return { prediction: null, reason: 'invalid_estimate' };
  }
  const estimatedDropAtMs = Math.round(input.readAtMs + estimatedHoursToDrop * 3_600_000);
  const confidence = predictionConfidence(
    { health: input.health, samples: trend.samples, windowHours: trend.windowHours, fallPerHour: trend.fallPerHour },
    rule,
  );
  const prediction: PredictionRecord = {
    chain: input.chain,
    chainId: input.chainId,
    account: input.account.toLowerCase(),
    block: input.block,
    readAtMs: input.readAtMs,
    timePt: formatLosAngelesTime(input.readAtMs),
    health: input.health,
    debtUsd: input.debtUsd,
    collateralUsd: input.collateralUsd,
    collMix: [...input.collMix],
    debtMix: [...input.debtMix],
    trendPerHour: trend.fallPerHour,
    trendWindowHours: round(trend.windowHours, 6),
    samples: trend.samples,
    estimatedHoursToDrop: round(estimatedHoursToDrop, 6),
    estimatedDropAtMs,
    estimatedDropTimePt: formatLosAngelesTime(estimatedDropAtMs),
    confidence,
    ruleVersion: rule.version,
  };
  return { prediction, reason: null };
}

/** True when a read crosses strictly below 1.00, or is the first below-1 read. */
export function crossedBelowOne(previousHealth: number | null | undefined, currentHealth: number): boolean {
  if (!finite(currentHealth) || currentHealth >= ORACLE_DROP_HEALTH) return false;
  if (!finite(previousHealth)) return true;
  return previousHealth >= ORACLE_DROP_HEALTH;
}

export interface RuleWithFeedback {
  rule: OracleRule;
  feedback: OracleFeedback;
}

/**
 * Turns every recorded MISS into a rule input. Actionable misses widen the
 * danger zone, lower the fall floor or lengthen the history window; each
 * change is named in the rule version. A miss that no trend can foresee
 * (sudden jump with no read, flat then drop) is still counted and reported.
 */
export function deriveRuleWithFeedback(
  scoreRows: readonly Pick<ScoreRow, 'score' | 'missReason'>[],
  base: OracleRule = DEFAULT_ORACLE_RULE,
): RuleWithFeedback {
  const missCounts: Record<string, number> = {};
  for (const row of scoreRows) {
    if (row.score !== 'MISS') continue;
    const reason = row.missReason ?? 'unknown';
    missCounts[reason] = (missCounts[reason] ?? 0) + 1;
  }
  const jumpMisses = (missCounts.jump_from_above_zone ?? 0) + (missCounts.outside_danger_zone ?? 0);
  const slowMisses = missCounts.trend_too_small ?? 0;
  const shortMisses = (missCounts.insufficient_samples ?? 0) + (missCounts.window_too_short ?? 0);

  const dangerZone = round(Math.min(ORACLE_MAX_DANGER_ZONE, ORACLE_DANGER_ZONE + 0.01 * jumpMisses), 4);
  const minFallPerHour = Math.max(ORACLE_MIN_FALL_PER_HOUR_FLOOR, base.minFallPerHour / 2 ** slowMisses);
  const maxHistoryHours = Math.min(ORACLE_MAX_HISTORY_HOURS, base.maxHistoryHours + 12 * shortMisses);

  const adjustments: string[] = [];
  if (dangerZone !== base.dangerZone) adjustments.push(`danger_zone=${dangerZone}`);
  if (minFallPerHour !== base.minFallPerHour) adjustments.push(`min_fall_per_hour=${minFallPerHour}`);
  if (maxHistoryHours !== base.maxHistoryHours) adjustments.push(`max_history_hours=${maxHistoryHours}`);
  const version =
    adjustments.length === 0
      ? ORACLE_RULE_VERSION
      : `${ORACLE_RULE_VERSION}+feedback(${adjustments.join(',')};${jumpMisses}jump,${slowMisses}slow,${shortMisses}short)`;

  return {
    rule: { ...base, version, dangerZone, minFallPerHour, maxHistoryHours },
    feedback: { missCounts, adjustments },
  };
}

/** Reason a drop had no prior prediction, using the reads that came before it. */
export function missReasonForDrop(
  drop: Pick<OracleDropInput, 'chain' | 'account' | 'block'>,
  history: readonly OracleSample[],
  rule: OracleRule = DEFAULT_ORACLE_RULE,
): string {
  const before = history
    .filter((sample) => finite(sample.block) && sample.block < drop.block && finite(sample.readAtMs) && finite(sample.health))
    .sort((a, b) => a.readAtMs - b.readAtMs || a.block - b.block);
  const last = before[before.length - 1];
  if (last === undefined) return 'no_prior_read';
  if (last.health <= ORACLE_DROP_HEALTH) return 'already_below_one';
  if (last.health >= rule.dangerZone) return 'jump_from_above_zone';
  const outcome = buildPrediction(
    {
      chain: drop.chain,
      chainId: 0,
      account: drop.account,
      block: last.block,
      readAtMs: last.readAtMs,
      health: last.health,
      debtUsd: 1,
      collateralUsd: null,
      collMix: [],
      debtMix: [],
      history: before,
    },
    rule,
  );
  return outcome.reason ?? 'no_prediction';
}

/**
 * Matches one drop to the latest earlier prediction for the same chain and
 * account. Timing within max(0.5 h, 25% of the predicted hours) is HIT;
 * earlier than that is EARLY, later is LATE, and no prediction is MISS.
 */
export function scoreDrop(
  drop: OracleDropInput,
  predictions: readonly ScoredPrediction[],
  rule: OracleRule = DEFAULT_ORACLE_RULE,
): ScoreRow {
  const account = drop.account.toLowerCase();
  const before = predictions
    .filter((row) => row.chain === drop.chain && row.account.toLowerCase() === account && row.block < drop.block)
    .sort((a, b) => b.block - a.block || b.readAtMs - a.readAtMs);
  const matched = before[0];
  const dropTimePt = formatLosAngelesTime(drop.occurredAtMs);
  if (matched === undefined) {
    return {
      dropKey: drop.eventKey,
      chain: drop.chain,
      account,
      dropBlock: drop.block,
      actualDropAtMs: drop.occurredAtMs,
      dropTimePt,
      predictionId: null,
      predictionBlock: null,
      predictionTimePt: null,
      predictedDropAtMs: null,
      predictedHoursToDrop: null,
      leadTimeHours: null,
      score: 'MISS',
      missReason: drop.missHint ?? 'no_prediction',
      ruleVersion: rule.version,
    };
  }
  const diffHours = (matched.estimatedDropAtMs - drop.occurredAtMs) / 3_600_000;
  const toleranceHours = Math.max(rule.hitToleranceMinHours, rule.hitToleranceFraction * matched.estimatedHoursToDrop);
  const score: ScoreRow['score'] =
    Math.abs(diffHours) <= toleranceHours ? 'HIT' : diffHours < 0 ? 'EARLY' : 'LATE';
  const leadTimeHours = round((drop.occurredAtMs - matched.readAtMs) / 3_600_000, 6);
  return {
    dropKey: drop.eventKey,
    chain: drop.chain,
    account,
    dropBlock: drop.block,
    actualDropAtMs: drop.occurredAtMs,
    dropTimePt,
    predictionId: matched.id ?? null,
    predictionBlock: matched.block,
    predictionTimePt: matched.timePt ?? formatLosAngelesTime(matched.readAtMs),
    predictedDropAtMs: matched.estimatedDropAtMs,
    predictedHoursToDrop: matched.estimatedHoursToDrop,
    leadTimeHours,
    score,
    missReason: null,
    ruleVersion: matched.ruleVersion,
  };
}

function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sum = values.reduce((total, value) => total + value, 0);
  return round(sum / values.length, 2);
}

/** Hits vs misses, average lead time before the drop, and why each miss was missed. */
export function summarizeAccuracy(
  rows: readonly Pick<ScoreRow, 'score' | 'leadTimeHours' | 'missReason'>[],
): OracleAccuracy {
  const hits = rows.filter((row) => row.score === 'HIT');
  const early = rows.filter((row) => row.score === 'EARLY');
  const late = rows.filter((row) => row.score === 'LATE');
  const misses = rows.filter((row) => row.score === 'MISS');
  const matched = rows.filter((row) => row.score !== 'MISS');
  const missReasons: Record<string, number> = {};
  for (const row of misses) {
    const reason = row.missReason ?? 'unknown';
    missReasons[reason] = (missReasons[reason] ?? 0) + 1;
  }
  const hitLead = hits.map((row) => row.leadTimeHours).filter(finite);
  const matchedLead = matched.map((row) => row.leadTimeHours).filter(finite);
  return {
    total: rows.length,
    hits: hits.length,
    early: early.length,
    late: late.length,
    misses: misses.length,
    hitRate: rows.length === 0 ? null : round(hits.length / rows.length, 4),
    averageLeadHoursHit: mean(hitLead),
    averageLeadHoursMatched: mean(matchedLead),
    hitSamples: hitLead.length,
    matchedSamples: matchedLead.length,
    missReasons,
  };
}

export function confidenceLabel(confidence: number): 'high' | 'medium' | 'low' {
  if (confidence >= 0.75) return 'high';
  if (confidence >= 0.5) return 'medium';
  return 'low';
}
