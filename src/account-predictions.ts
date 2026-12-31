// PURPOSE: Account predictions, ordered indicators and the multi-trigger acceptance rule.
/**
 * Account predictions, ordered indicators and the multi-trigger acceptance rule.
 *
 * The score is cross-sectional, not a price forecast. It matches the 92-account
 * snapshot in `jobs/account-predictions.json` on 2026-12-17:
 *
 *   riskScore = 100 * (
 *     0.55 * midrankPercentile(health gap, lower is worse) +
 *     0.25 * midrankPercentile(carry-only days to 1.00, lower is worse) +
 *     0.20 * midrankPercentile(debt USD, higher is worse)
 *   )
 *
 * The mid-rank percentile is `(n - rank + 0.5) / n * 100` when lower is worse
 * and `(rank - 0.5) / n * 100` when higher is worse. Ties share the average
 * rank. Tiers are fixed by health: critical below 1.01, high below 1.02,
 * medium below 1.05, low at 1.05 and above.
 *
 * The indicator order and the acceptance gate order are configuration, not
 * prose. Nothing in this file signs, sends or reads a key.
 */
import { readFileSync } from 'node:fs';
import type { Address } from 'viem';

export const PREDICTION_CONFIG_FILE = 'data/prediction-config.json';
export const WATCH_DATA_FILE = 'data/liquidation-scout/watchlist.json';

export const INDICATOR_ORDER = [
  'health_gap',
  'oracle_gap_two_pools',
  'carry_days_to_1',
  'debt_usd',
  'collateral_debt_mix',
  'health_velocity_24h',
  'triggers_1.05_1.02_1.00',
] as const;

export const IGNORED_INDICATORS = [
  'health_velocity_under_24h',
  'single_pool_oracle_gap',
  'old_engine_alerts_as_trade_signals',
] as const;

export const CONFIRMATION_TRIGGERS = [
  'oracle_gap_two_pools',
  'collateral_price_drop',
  'rival_liquidation',
  'crossing_block',
  'health_velocity_24h_negative',
] as const;

export const SAFETY_GATES = [
  'fresh_quote',
  'net_profit_above_floor',
  'gas_ok',
  'caps_ok',
  'operator_funded',
  'contract_not_paused',
  'signer_matches_operator',
] as const;

export type PredictionTier = 'critical' | 'high' | 'medium' | 'low';
export type IndicatorId = (typeof INDICATOR_ORDER)[number];
export type ConfirmationTrigger = (typeof CONFIRMATION_TRIGGERS)[number];
export type SafetyGate = (typeof SAFETY_GATES)[number];

export interface PredictionConfig {
  version: number;
  source: string;
  readAt: string;
  score: {
    method: string;
    weights: { healthGap: number; carryDaysTo1: number; debtUsd: number };
    decimals: number;
  };
  tiers: { criticalBelow: number; highBelow: number; mediumBelow: number };
  indicators: { order: string[]; ignore: string[]; evidence: string };
  oracleGap: { requiredPools: number; thresholdBps: number; refuseBadRead: boolean };
  velocity: { minimumHours: number };
  triggerLevels: { warn: number; arm: number; decide: number };
  acceptance: {
    maxHealth: number;
    minConfirmations: number;
    maxQuoteAgeMs: number;
    confirmationTriggers: string[];
    safetyGates: string[];
  };
  defaultNetAnnual: number;
}

export interface WatchAccount {
  address: string;
  healthFactor: number;
  debtUsd: number;
  collUsd: number;
  thresholdBps: number;
  netAnnual: number;
  carryDaysTo1: number;
  collMix: string[];
  debtMix: string[];
}

export interface PredictionRow extends WatchAccount {
  healthGap: number;
  tier: PredictionTier;
  riskScore: number;
  percentiles: { healthGap: number; carryDaysTo1: number; debtUsd: number };
}

export interface OraclePoolRead {
  pool: string;
  gapBps: number;
  ok?: boolean;
  error?: string;
}

export interface IndicatorInput {
  healthFactor: number;
  debtUsd: number;
  carryDaysTo1: number;
  collMix?: readonly string[];
  debtMix?: readonly string[];
  oracleGap?: {
    pools?: readonly OraclePoolRead[];
    thresholdBps?: number;
  };
  collateralPriceDrop?: { dropPct: number; accountDropPct: number };
  rivalLiquidation?: boolean;
  crossingBlock?: boolean;
  healthVelocity?: { value: number; windowHours: number };
}

export interface IndicatorReading {
  id: IndicatorId;
  status: 'ok' | 'ignored' | 'refused' | 'missing';
  value: number | string | boolean | string[] | null;
  confirmed: boolean;
  detail: string;
}

export interface AcceptanceInput {
  healthFactor: number;
  freshChainRead: boolean;
  confirmations: Partial<Record<ConfirmationTrigger, boolean>>;
  safety: {
    freshQuoteAgeMs?: number;
    netProfitUsd: number;
    floorUsd: number;
    gasOk: boolean;
    capsOk: boolean;
    operatorFunded: boolean;
    contractNotPaused: boolean;
    signerMatchesOperator: boolean;
  };
}

export interface SafetyCheck {
  id: SafetyGate;
  ok: boolean;
  detail: string;
}

export interface AcceptanceDecision {
  accepted: boolean;
  mandatory: { ok: boolean; detail: string };
  confirmations: {
    ok: boolean;
    count: number;
    required: number;
    agreed: ConfirmationTrigger[];
    missing: ConfirmationTrigger[];
    detail: string;
  };
  safety: { ok: boolean; checks: SafetyCheck[]; failed: SafetyGate[] };
  refusals: string[];
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function sameList(actual: unknown, expected: readonly string[]): boolean {
  return (
    Array.isArray(actual) &&
    actual.length === expected.length &&
    actual.every((item, index) => item === expected[index])
  );
}

function requireObject(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`prediction config ${label} must be an object`);
  }
  return value as Record<string, unknown>;
}

function requireNumber(value: unknown, label: string): number {
  if (!finite(value)) throw new Error(`prediction config ${label} must be a finite number`);
  return value;
}

/** Loads and validates the prediction config. A changed order or broken score refuses. */
export function loadPredictionConfig(file: string = PREDICTION_CONFIG_FILE): PredictionConfig {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`prediction config ${file} could not be read: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
  }
  const raw = requireObject(parsed, 'file');
  if (raw.version !== 1) throw new Error('prediction config version must be 1');
  const score = requireObject(raw.score, 'score');
  const weights = requireObject(score.weights, 'score.weights');
  const healthGap = requireNumber(weights.healthGap, 'score.weights.healthGap');
  const carryDaysTo1 = requireNumber(weights.carryDaysTo1, 'score.weights.carryDaysTo1');
  const debtUsd = requireNumber(weights.debtUsd, 'score.weights.debtUsd');
  const sum = healthGap + carryDaysTo1 + debtUsd;
  if (Math.abs(sum - 1) > 1e-9) throw new Error(`prediction config score weights must sum to 1, got ${sum}`);
  if (healthGap < 0 || carryDaysTo1 < 0 || debtUsd < 0) throw new Error('prediction config score weights must not be negative');
  if (score.method !== 'cross_sectional_midrank_percentile') {
    throw new Error(`prediction config score.method must be cross_sectional_midrank_percentile, got ${String(score.method)}`);
  }
  const decimals = requireNumber(score.decimals, 'score.decimals');
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 6) {
    throw new Error('prediction config score.decimals must be an integer from 0 to 6');
  }
  const tiers = requireObject(raw.tiers, 'tiers');
  const criticalBelow = requireNumber(tiers.criticalBelow, 'tiers.criticalBelow');
  const highBelow = requireNumber(tiers.highBelow, 'tiers.highBelow');
  const mediumBelow = requireNumber(tiers.mediumBelow, 'tiers.mediumBelow');
  if (!(criticalBelow < highBelow && highBelow < mediumBelow)) {
    throw new Error('prediction config tier thresholds must be increasing: critical < high < medium');
  }
  const indicators = requireObject(raw.indicators, 'indicators');
  if (!sameList(indicators.order, INDICATOR_ORDER)) {
    throw new Error('prediction config indicator order does not match the fixed seven-indicator order');
  }
  if (!sameList(indicators.ignore, IGNORED_INDICATORS)) {
    throw new Error('prediction config ignored indicator list does not match the study');
  }
  if (typeof indicators.evidence !== 'string' || indicators.evidence === '') {
    throw new Error('prediction config indicators.evidence must name the study');
  }
  const oracleGap = requireObject(raw.oracleGap, 'oracleGap');
  if (oracleGap.requiredPools !== 2) throw new Error('prediction config oracleGap.requiredPools must be 2');
  if (oracleGap.refuseBadRead !== true) throw new Error('prediction config oracleGap.refuseBadRead must be true');
  if (requireNumber(oracleGap.thresholdBps, 'oracleGap.thresholdBps') <= 0) {
    throw new Error('prediction config oracleGap.thresholdBps must be above zero');
  }
  const velocity = requireObject(raw.velocity, 'velocity');
  if (velocity.minimumHours !== 24) throw new Error('prediction config velocity.minimumHours must be 24');
  const triggerLevels = requireObject(raw.triggerLevels, 'triggerLevels');
  const warn = requireNumber(triggerLevels.warn, 'triggerLevels.warn');
  const arm = requireNumber(triggerLevels.arm, 'triggerLevels.arm');
  const decide = requireNumber(triggerLevels.decide, 'triggerLevels.decide');
  if (!(decide < arm && arm < warn)) throw new Error('prediction config trigger levels must be increasing: decide < arm < warn');
  const acceptance = requireObject(raw.acceptance, 'acceptance');
  const maxHealth = requireNumber(acceptance.maxHealth, 'acceptance.maxHealth');
  if (maxHealth !== 1) throw new Error('prediction config acceptance.maxHealth must be 1.00');
  const minConfirmations = requireNumber(acceptance.minConfirmations, 'acceptance.minConfirmations');
  if (minConfirmations !== 2) throw new Error('prediction config acceptance.minConfirmations must be 2');
  const maxQuoteAgeMs = requireNumber(acceptance.maxQuoteAgeMs, 'acceptance.maxQuoteAgeMs');
  if (maxQuoteAgeMs !== 900_000) throw new Error('prediction config acceptance.maxQuoteAgeMs must be 900000 (15 minutes)');
  if (!sameList(acceptance.confirmationTriggers, CONFIRMATION_TRIGGERS)) {
    throw new Error('prediction config acceptance.confirmationTriggers do not match the five triggers');
  }
  if (!sameList(acceptance.safetyGates, SAFETY_GATES)) {
    throw new Error('prediction config acceptance.safetyGates do not match the seven gates');
  }
  const defaultNetAnnual = requireNumber(raw.defaultNetAnnual, 'defaultNetAnnual');
  if (defaultNetAnnual <= 0) throw new Error('prediction config defaultNetAnnual must be above zero');

  return {
    version: 1,
    source: String(raw.source ?? ''),
    readAt: String(raw.readAt ?? ''),
    score: {
      method: 'cross_sectional_midrank_percentile',
      weights: { healthGap, carryDaysTo1, debtUsd },
      decimals,
    },
    tiers: { criticalBelow, highBelow, mediumBelow },
    indicators: {
      order: [...INDICATOR_ORDER],
      ignore: [...IGNORED_INDICATORS],
      evidence: indicators.evidence,
    },
    oracleGap: {
      requiredPools: 2,
      thresholdBps: requireNumber(oracleGap.thresholdBps, 'oracleGap.thresholdBps'),
      refuseBadRead: true,
    },
    velocity: { minimumHours: 24 },
    triggerLevels: { warn, arm, decide },
    acceptance: {
      maxHealth,
      minConfirmations,
      maxQuoteAgeMs,
      confirmationTriggers: [...CONFIRMATION_TRIGGERS],
      safetyGates: [...SAFETY_GATES],
    },
    defaultNetAnnual,
  };
}

/** Carry-only days until health reaches 1.00 from the net annual carry rate. */
export function carryDaysTo1(healthFactor: number, netAnnual: number): number {
  if (!finite(healthFactor) || healthFactor <= 0) throw new Error('healthFactor must be a positive finite number');
  if (!finite(netAnnual) || netAnnual <= 0) throw new Error('netAnnual must be a positive finite number');
  if (healthFactor <= 1) return 0;
  return ((healthFactor - 1) * 365) / netAnnual;
}

/** critical < 1.01, high < 1.02, medium < 1.05, low >= 1.05. */
export function tierForHealth(healthFactor: number, config: PredictionConfig = loadPredictionConfig()): PredictionTier {
  if (!finite(healthFactor) || healthFactor <= 0) throw new Error('healthFactor must be a positive finite number');
  if (healthFactor < config.tiers.criticalBelow) return 'critical';
  if (healthFactor < config.tiers.highBelow) return 'high';
  if (healthFactor < config.tiers.mediumBelow) return 'medium';
  return 'low';
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

/**
 * Reads the current watch data file: the fixed watchlist format or the
 * prediction snapshot format. Zero-debt rows are excluded, as the method says.
 */
export function readWatchData(
  file: string = WATCH_DATA_FILE,
  config: PredictionConfig = loadPredictionConfig(),
): WatchAccount[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`watch data ${file} could not be read: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
  }
  const raw = requireObject(parsed, 'watch data');
  if (!Array.isArray(raw.accounts)) throw new Error(`watch data ${file} holds no accounts array`);
  const accounts: WatchAccount[] = [];
  for (const [index, entry] of raw.accounts.entries()) {
    const row = requireObject(entry, `account ${index}`);
    const healthValue = row.health ?? row.healthFactor;
    const debtValue = row.debtUsd ?? row.totalDebtUsd;
    if (!finite(healthValue) || healthValue <= 0) throw new Error(`watch data account ${index} has no valid health factor`);
    if (!finite(debtValue) || debtValue < 0) throw new Error(`watch data account ${index} has no valid debt USD`);
    if (debtValue === 0) continue;
    const netAnnualValue = row.netAnnual === undefined ? config.defaultNetAnnual : row.netAnnual;
    if (!finite(netAnnualValue) || netAnnualValue <= 0) throw new Error(`watch data account ${index} has no valid netAnnual`);
    const carryValue =
      row.carryDaysTo1 === undefined ? carryDaysTo1(healthValue, netAnnualValue) : row.carryDaysTo1;
    if (!finite(carryValue) || carryValue < 0) throw new Error(`watch data account ${index} has no valid carry days`);
    const collValue = row.collUsd ?? row.totalCollateralUsd ?? 0;
    if (!finite(collValue) || collValue < 0) throw new Error(`watch data account ${index} has no valid collateral USD`);
    const thresholdValue = row.thresholdBps ?? row.liquidationThresholdBps ?? 0;
    if (!finite(thresholdValue) || thresholdValue < 0) throw new Error(`watch data account ${index} has no valid threshold BPS`);
    const address = typeof row.address === 'string' && row.address !== '' ? row.address.toLowerCase() : `account-${index}`;
    accounts.push({
      address,
      healthFactor: healthValue,
      debtUsd: debtValue,
      collUsd: collValue,
      thresholdBps: thresholdValue,
      netAnnual: netAnnualValue,
      carryDaysTo1: carryValue,
      collMix: stringList(row.collMix),
      debtMix: stringList(row.debtMix),
    });
  }
  return accounts;
}

function averageRankPercentile(values: readonly number[], higherIsWorse: boolean): number[] {
  const n = values.length;
  const order = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value);
  const ranks = new Array<number>(n).fill(0);
  let cursor = 0;
  while (cursor < n) {
    let end = cursor + 1;
    while (end < n && order[end]?.value === order[cursor]?.value) end += 1;
    const average = (cursor + 1 + end) / 2;
    for (let at = cursor; at < end; at += 1) {
      const item = order[at];
      if (item !== undefined) ranks[item.index] = average;
    }
    cursor = end;
  }
  return ranks.map((rank) => (higherIsWorse ? ((rank - 0.5) / n) * 100 : ((n - rank + 0.5) / n) * 100));
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/** Computes the same risk score and tier for every debt account in the batch. */
export function computePredictions(
  accounts: readonly WatchAccount[],
  config: PredictionConfig = loadPredictionConfig(),
): PredictionRow[] {
  const rows = accounts.filter((account) => account.debtUsd > 0);
  if (rows.length === 0) return [];
  const healthGap = rows.map((row) => row.healthFactor - 1);
  const carry = rows.map((row) => row.carryDaysTo1);
  const debt = rows.map((row) => row.debtUsd);
  const healthPct = averageRankPercentile(healthGap, false);
  const carryPct = averageRankPercentile(carry, false);
  const debtPct = averageRankPercentile(debt, true);
  const weights = config.score.weights;
  const predictions = rows.map((row, index) => {
    const hp = healthPct[index] ?? 0;
    const cp = carryPct[index] ?? 0;
    const dp = debtPct[index] ?? 0;
    const rawScore = weights.healthGap * hp + weights.carryDaysTo1 * cp + weights.debtUsd * dp;
    return {
      ...row,
      healthGap: healthGap[index] ?? 0,
      tier: tierForHealth(row.healthFactor, config),
      riskScore: roundTo(rawScore, config.score.decimals),
      percentiles: { healthGap: hp, carryDaysTo1: cp, debtUsd: dp },
    };
  });
  return predictions.sort((a, b) => b.riskScore - a.riskScore);
}

/**
 * The seven indicators in the exact configured order. Bad oracle reads refuse;
 * a single-pool gap and a short-window velocity are ignored, not guessed.
 */
export function evaluateIndicators(
  input: IndicatorInput,
  config: PredictionConfig = loadPredictionConfig(),
): IndicatorReading[] {
  const out: IndicatorReading[] = [];
  for (const id of config.indicators.order) {
    switch (id as IndicatorId) {
      case 'health_gap': {
        const gap = input.healthFactor - 1;
        out.push({
          id: 'health_gap',
          status: 'ok',
          value: gap,
          confirmed: gap <= 0,
          detail: `health gap ${gap.toExponential(6)} to 1.00`,
        });
        break;
      }
      case 'oracle_gap_two_pools': {
        const pools = input.oracleGap?.pools ?? [];
        const bad = pools.filter((pool) => pool.ok === false || pool.error !== undefined || !finite(pool.gapBps));
        if (bad.length > 0 && config.oracleGap.refuseBadRead) {
          out.push({
            id: 'oracle_gap_two_pools',
            status: 'refused',
            value: null,
            confirmed: false,
            detail: `bad oracle read refused (${bad.length} failed pool read(s))`,
          });
          break;
        }
        if (pools.length < config.oracleGap.requiredPools) {
          out.push({
            id: 'oracle_gap_two_pools',
            status: 'refused',
            value: null,
            confirmed: false,
            detail: `single-pool oracle gap ignored: ${pools.length} pool read(s), ${config.oracleGap.requiredPools} required`,
          });
          break;
        }
        const valid = pools.slice(0, config.oracleGap.requiredPools);
        const average = valid.reduce((sum, pool) => sum + pool.gapBps, 0) / valid.length;
        const threshold = input.oracleGap?.thresholdBps ?? config.oracleGap.thresholdBps;
        const confirmed = Math.abs(average) >= threshold;
        out.push({
          id: 'oracle_gap_two_pools',
          status: 'ok',
          value: average,
          confirmed,
          detail: `two-pool oracle gap ${average.toFixed(2)} bps against ${threshold} bps threshold`,
        });
        break;
      }
      case 'carry_days_to_1': {
        out.push({
          id: 'carry_days_to_1',
          status: 'ok',
          value: input.carryDaysTo1,
          confirmed: false,
          detail: `carry-only ${input.carryDaysTo1.toFixed(2)} days to 1.00`,
        });
        break;
      }
      case 'debt_usd': {
        out.push({
          id: 'debt_usd',
          status: 'ok',
          value: input.debtUsd,
          confirmed: false,
          detail: `debt $${input.debtUsd.toFixed(2)}`,
        });
        break;
      }
      case 'collateral_debt_mix': {
        const coll = new Set((input.collMix ?? []).map((item) => item.toLowerCase()));
        const debtMix = new Set((input.debtMix ?? []).map((item) => item.toLowerCase()));
        const spreads: string[] = [];
        if (coll.has('weeth') && debtMix.has('weth')) spreads.push('weETH/WETH');
        if (coll.has('wsteth') && debtMix.has('weth')) spreads.push('wstETH/WETH');
        out.push({
          id: 'collateral_debt_mix',
          status: 'ok',
          value: spreads,
          confirmed: spreads.length > 0,
          detail: spreads.length === 0 ? 'no key collateral/debt spread' : `key spreads ${spreads.join(', ')}`,
        });
        break;
      }
      case 'health_velocity_24h': {
        const velocity = input.healthVelocity;
        if (velocity === undefined || !finite(velocity.value) || !finite(velocity.windowHours)) {
          out.push({
            id: 'health_velocity_24h',
            status: 'missing',
            value: null,
            confirmed: false,
            detail: 'no 24-hour health velocity reading',
          });
          break;
        }
        if (velocity.windowHours < config.velocity.minimumHours) {
          out.push({
            id: 'health_velocity_24h',
            status: 'ignored',
            value: null,
            confirmed: false,
            detail: `short-window health velocity under ${config.velocity.minimumHours} hours ignored (${velocity.windowHours} h)`,
          });
          break;
        }
        out.push({
          id: 'health_velocity_24h',
          status: 'ok',
          value: velocity.value,
          confirmed: velocity.value < 0,
          detail: `24-hour health velocity ${velocity.value.toFixed(6)} over ${velocity.windowHours} h`,
        });
        break;
      }
      case 'triggers_1.05_1.02_1.00': {
        const level =
          input.healthFactor <= config.triggerLevels.decide
            ? 'decide'
            : input.healthFactor <= config.triggerLevels.arm
              ? 'arm'
              : input.healthFactor <= config.triggerLevels.warn
                ? 'warn'
                : 'none';
        out.push({
          id: 'triggers_1.05_1.02_1.00',
          status: 'ok',
          value: level,
          confirmed: level !== 'none',
          detail: `health ${input.healthFactor.toFixed(4)} trigger level ${level} (warn ${config.triggerLevels.warn}, arm ${config.triggerLevels.arm}, decide ${config.triggerLevels.decide})`,
        });
        break;
      }
    }
  }
  return out;
}

/**
 * The multi-trigger liquidation acceptance rule: health at or below 1.00 on a
 * fresh read is mandatory, at least two independent confirmations must agree,
 * and all seven safety gates must pass. Any failure refuses loudly with a code.
 */
export function evaluateAcceptance(
  input: AcceptanceInput,
  config: PredictionConfig = loadPredictionConfig(),
): AcceptanceDecision {
  const refusals: string[] = [];
  const freshHealth = finite(input.healthFactor);
  const mandatoryOk = input.freshChainRead && freshHealth && input.healthFactor <= config.acceptance.maxHealth;
  let mandatoryDetail: string;
  if (!input.freshChainRead) {
    mandatoryDetail = 'health read is not fresh';
    refusals.push('health_read_not_fresh');
  } else if (!freshHealth) {
    mandatoryDetail = 'health factor is missing or not finite';
    refusals.push('health_read_failed');
  } else if (input.healthFactor > config.acceptance.maxHealth) {
    mandatoryDetail = `health ${input.healthFactor.toFixed(6)} is above ${config.acceptance.maxHealth.toFixed(2)}`;
    refusals.push('health_above_one');
  } else {
    mandatoryDetail = `health ${input.healthFactor.toFixed(6)} is at or below ${config.acceptance.maxHealth.toFixed(2)}`;
  }

  const agreed: ConfirmationTrigger[] = [];
  const missing: ConfirmationTrigger[] = [];
  for (const trigger of CONFIRMATION_TRIGGERS) {
    if (input.confirmations[trigger] === true) agreed.push(trigger);
    else missing.push(trigger);
  }
  const required = config.acceptance.minConfirmations;
  const confirmationsOk = agreed.length >= required;
  if (!confirmationsOk) refusals.push('confirmations_insufficient');

  const checks: SafetyCheck[] = [];
  for (const gate of SAFETY_GATES) {
    let ok = false;
    let detail = '';
    switch (gate) {
      case 'fresh_quote': {
        const age = input.safety.freshQuoteAgeMs;
        ok = finite(age) && age >= 0 && age < config.acceptance.maxQuoteAgeMs;
        detail = finite(age) ? `quote age ${age} ms (limit ${config.acceptance.maxQuoteAgeMs} ms)` : 'quote age is missing';
        if (!ok) refusals.push('fresh_quote_not_under_15m');
        break;
      }
      case 'net_profit_above_floor': {
        ok = finite(input.safety.netProfitUsd) && finite(input.safety.floorUsd) && input.safety.netProfitUsd > input.safety.floorUsd;
        detail = `net $${input.safety.netProfitUsd.toFixed(2)} vs floor $${input.safety.floorUsd.toFixed(2)}`;
        if (!ok) refusals.push('net_profit_not_above_floor');
        break;
      }
      case 'gas_ok': {
        ok = input.safety.gasOk === true;
        detail = ok ? 'gas within policy limit' : 'gas check failed';
        if (!ok) refusals.push('gas_not_ok');
        break;
      }
      case 'caps_ok': {
        ok = input.safety.capsOk === true;
        detail = ok ? 'caps within policy limit' : 'caps check failed';
        if (!ok) refusals.push('caps_not_ok');
        break;
      }
      case 'operator_funded': {
        ok = input.safety.operatorFunded === true;
        detail = ok ? 'operator funded' : 'operator not funded';
        if (!ok) refusals.push('operator_not_funded');
        break;
      }
      case 'contract_not_paused': {
        ok = input.safety.contractNotPaused === true;
        detail = ok ? 'contract not paused' : 'contract is paused or pause state unknown';
        if (!ok) refusals.push('contract_paused');
        break;
      }
      case 'signer_matches_operator': {
        ok = input.safety.signerMatchesOperator === true;
        detail = ok ? 'signer matches operator' : 'signer does not match operator';
        if (!ok) refusals.push('signer_not_operator');
        break;
      }
    }
    checks.push({ id: gate, ok, detail });
  }
  const failed = checks.filter((check) => !check.ok).map((check) => check.id);
  const safetyOk = failed.length === 0;
  return {
    accepted: mandatoryOk && confirmationsOk && safetyOk,
    mandatory: { ok: mandatoryOk, detail: mandatoryDetail },
    confirmations: {
      ok: confirmationsOk,
      count: agreed.length,
      required,
      agreed,
      missing,
      detail: `${agreed.length} of ${required} required confirmation trigger(s) agree`,
    },
    safety: { ok: safetyOk, checks, failed },
    refusals,
  };
}

/** Reads the current watch file and returns its scored predictions. */
export function predictFromWatch(
  file: string = WATCH_DATA_FILE,
  config: PredictionConfig = loadPredictionConfig(),
): { config: PredictionConfig; rows: PredictionRow[] } {
  return { config, rows: computePredictions(readWatchData(file, config), config) };
}

/** Address keys for the scored predictions, lowercase, for alert enrichment. */
export function predictionScoresByAddress(rows: readonly PredictionRow[]): Map<Address, number> {
  const map = new Map<Address, number>();
  for (const row of rows) map.set(row.address.toLowerCase() as Address, row.riskScore);
  return map;
}
