// PURPOSE: Test file that checks account predictions.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Address } from 'viem';
import {
  CONFIRMATION_TRIGGERS,
  IGNORED_INDICATORS,
  INDICATOR_ORDER,
  PREDICTION_CONFIG_FILE,
  SAFETY_GATES,
  carryDaysTo1,
  computePredictions,
  evaluateAcceptance,
  evaluateIndicators,
  loadPredictionConfig,
  predictFromWatch,
  predictionScoresByAddress,
  readWatchData,
  tierForHealth,
  type WatchAccount,
} from '../src/account-predictions.js';

const EXPECTED_ORDER = [
  'health_gap',
  'oracle_gap_two_pools',
  'carry_days_to_1',
  'debt_usd',
  'collateral_debt_mix',
  'health_velocity_24h',
  'triggers_1.05_1.02_1.00',
];

const ALL_PASS = {
  healthFactor: 0.995,
  freshChainRead: true,
  confirmations: {
    oracle_gap_two_pools: true,
    collateral_price_drop: true,
  },
  safety: {
    freshQuoteAgeMs: 60_000,
    netProfitUsd: 120,
    floorUsd: 5,
    gasOk: true,
    capsOk: true,
    operatorFunded: true,
    contractNotPaused: true,
    signerMatchesOperator: true,
  },
};

test('the prediction config pins the score weights, tiers, indicator order and acceptance rule', () => {
  const raw = JSON.parse(readFileSync(PREDICTION_CONFIG_FILE, 'utf8')) as {
    score: { weights: Record<string, number>; method: string; decimals: number };
    tiers: Record<string, number>;
    indicators: { order: string[]; ignore: string[]; evidence: string };
    oracleGap: { requiredPools: number; thresholdBps: number; refuseBadRead: boolean };
    velocity: { minimumHours: number };
    triggerLevels: Record<string, number>;
    acceptance: {
      maxHealth: number;
      minConfirmations: number;
      maxQuoteAgeMs: number;
      confirmationTriggers: string[];
      safetyGates: string[];
    };
  };
  assert.deepEqual(raw.score.weights, { healthGap: 0.55, carryDaysTo1: 0.25, debtUsd: 0.2 });
  assert.equal(raw.score.method, 'cross_sectional_midrank_percentile');
  assert.equal(raw.score.decimals, 2);
  assert.deepEqual(raw.tiers, { criticalBelow: 1.01, highBelow: 1.02, mediumBelow: 1.05 });
  assert.deepEqual(raw.indicators.order, EXPECTED_ORDER);
  assert.deepEqual(raw.indicators.order, [...INDICATOR_ORDER]);
  assert.deepEqual(raw.indicators.ignore, [
    'health_velocity_under_24h',
    'single_pool_oracle_gap',
    'old_engine_alerts_as_trade_signals',
  ]);
  assert.deepEqual(raw.indicators.ignore, [...IGNORED_INDICATORS]);
  assert.equal(raw.indicators.evidence, 'jobs/backlog-indicators.md');
  assert.deepEqual(raw.oracleGap, { requiredPools: 2, thresholdBps: 10, refuseBadRead: true });
  assert.deepEqual(raw.velocity, { minimumHours: 24 });
  assert.deepEqual(raw.triggerLevels, { warn: 1.05, arm: 1.02, decide: 1 });
  assert.equal(raw.acceptance.maxHealth, 1);
  assert.equal(raw.acceptance.minConfirmations, 2);
  assert.equal(raw.acceptance.maxQuoteAgeMs, 900_000);
  assert.deepEqual(raw.acceptance.confirmationTriggers, [...CONFIRMATION_TRIGGERS]);
  assert.deepEqual(raw.acceptance.safetyGates, [...SAFETY_GATES]);
  const loaded = loadPredictionConfig();
  assert.deepEqual(loaded.indicators.order, EXPECTED_ORDER);
});

test('all 92 attached accounts keep the same risk score and tier', () => {
  const config = loadPredictionConfig();
  const fixture = JSON.parse(readFileSync('tests/fixtures/account-predictions.json', 'utf8')) as {
    accounts: { address: string; healthFactor: number; carryDaysTo1: number; debtUsd: number; riskScore: number; tier: string }[];
  };
  assert.equal(fixture.accounts.length, 92);
  const accounts: WatchAccount[] = fixture.accounts.map((row) => ({
    address: row.address,
    healthFactor: row.healthFactor,
    debtUsd: row.debtUsd,
    collUsd: 0,
    thresholdBps: 9500,
    netAnnual: 0.019621808689168064,
    carryDaysTo1: row.carryDaysTo1,
    collMix: [],
    debtMix: [],
  }));
  const computed = computePredictions(accounts, config);
  assert.equal(computed.length, 92);
  for (const [index, expected] of fixture.accounts.entries()) {
    const actual = computed[index];
    assert.ok(actual !== undefined, `missing row ${index}`);
    assert.equal(actual.riskScore, expected.riskScore, `risk score changed for account ${expected.address}`);
    assert.equal(actual.tier, expected.tier, `tier changed for account ${expected.address}`);
  }
  const counts = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const row of computed) counts[row.tier] += 1;
  assert.deepEqual(counts, { critical: 18, high: 5, medium: 33, low: 36 });
  assert.equal(computed[0]?.riskScore, 93.37);
  assert.equal(computed[91]?.riskScore, 1.09);
});

test('tier boundaries are exact at 1.01, 1.02 and 1.05', () => {
  const config = loadPredictionConfig();
  assert.equal(tierForHealth(1.009999, config), 'critical');
  assert.equal(tierForHealth(1.01, config), 'high');
  assert.equal(tierForHealth(1.019999, config), 'high');
  assert.equal(tierForHealth(1.02, config), 'medium');
  assert.equal(tierForHealth(1.049999, config), 'medium');
  assert.equal(tierForHealth(1.05, config), 'low');
  assert.equal(tierForHealth(1.2, config), 'low');
});

test('carry-only days to 1.00 matches the snapshot formula', () => {
  const days = carryDaysTo1(1.000667805939159, 0.019621808689168064);
  assert.ok(Math.abs(days - 12.422359816787472) < 1e-9, `carry days changed: ${days}`);
  assert.equal(carryDaysTo1(0.99, 0.0196), 0);
});

test('readWatchData reads current watch data and excludes zero-debt accounts', () => {
  const config = loadPredictionConfig();
  const current = readWatchData(undefined, config);
  assert.ok(current.length > 0, 'the committed watchlist must yield debt accounts');
  assert.ok(current.every((row) => row.debtUsd > 0));
  const fixture = readWatchData('tests/fixtures/account-predictions.json', config);
  assert.equal(fixture.length, 92);
  assert.ok(Math.abs((fixture[0]?.carryDaysTo1 ?? 0) - 12.422359816787472) < 1e-9);

  const dir = mkdtempSync(join(tmpdir(), 'watch-data-'));
  const file = join(dir, 'watch.json');
  writeFileSync(
    file,
    JSON.stringify({
      accounts: [
        { address: '0x0000000000000000000000000000000000000001', healthFactor: 1.02, totalDebtUsd: 1000, totalCollateralUsd: 1100, liquidationThresholdBps: 9500 },
        { address: '0x0000000000000000000000000000000000000002', healthFactor: 1.01, totalDebtUsd: 0, totalCollateralUsd: 0, liquidationThresholdBps: 9500 },
      ],
    }),
  );
  const rows = readWatchData(file, config);
  rmSync(dir, { recursive: true, force: true });
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.debtUsd, 1000);
  assert.equal(rows[0]?.netAnnual, config.defaultNetAnnual);
});

test('indicators stay in the fixed seven-step order and refuse or ignore bad inputs', () => {
  const config = loadPredictionConfig();
  const readings = evaluateIndicators(
    {
      healthFactor: 1.015,
      debtUsd: 2_000_000,
      carryDaysTo1: 30,
      collMix: ['weETH'],
      debtMix: ['WETH'],
      oracleGap: { pools: [{ pool: 'p1', gapBps: 20 }, { pool: 'p2', gapBps: 26 }] },
      healthVelocity: { value: -0.001, windowHours: 24 },
    },
    config,
  );
  assert.deepEqual(readings.map((item) => item.id), EXPECTED_ORDER);
  assert.equal(readings[0]?.id, 'health_gap');
  assert.equal(readings[1]?.id, 'oracle_gap_two_pools');
  assert.equal(readings[1]?.status, 'ok');
  assert.equal(readings[1]?.confirmed, true);
  assert.equal(readings[4]?.value instanceof Array ? (readings[4].value as string[]).join(',') : '', 'weETH/WETH');
  assert.equal(readings[5]?.status, 'ok');
  assert.equal(readings[5]?.confirmed, true);
  assert.equal(readings[6]?.value, 'arm');

  const badOracle = evaluateIndicators(
    {
      healthFactor: 1.0,
      debtUsd: 1000,
      carryDaysTo1: 10,
      oracleGap: { pools: [{ pool: 'p1', gapBps: 20 }, { pool: 'p2', gapBps: 0, ok: false, error: 'read failed' }] },
    },
    config,
  );
  const oracle = badOracle.find((item) => item.id === 'oracle_gap_two_pools');
  assert.equal(oracle?.status, 'refused');
  assert.equal(oracle?.confirmed, false);
  assert.match(oracle?.detail ?? '', /bad oracle read refused/);

  const singlePool = evaluateIndicators(
    {
      healthFactor: 1.04,
      debtUsd: 1000,
      carryDaysTo1: 10,
      oracleGap: { pools: [{ pool: 'p1', gapBps: 40 }] },
    },
    config,
  );
  const single = singlePool.find((item) => item.id === 'oracle_gap_two_pools');
  assert.equal(single?.status, 'refused');
  assert.match(single?.detail ?? '', /single-pool oracle gap ignored/);

  const shortVelocity = evaluateIndicators(
    { healthFactor: 1.04, debtUsd: 1000, carryDaysTo1: 10, healthVelocity: { value: -0.01, windowHours: 4.67 } },
    config,
  );
  const velocity = shortVelocity.find((item) => item.id === 'health_velocity_24h');
  assert.equal(velocity?.status, 'ignored');
  assert.equal(velocity?.confirmed, false);
  assert.match(velocity?.detail ?? '', /under 24 hours ignored/);
  assert.equal(shortVelocity.find((item) => item.id === 'triggers_1.05_1.02_1.00')?.value, 'warn');
});

test('acceptance passes only when health, two confirmations and every safety gate pass', () => {
  const config = loadPredictionConfig();
  const pass = evaluateAcceptance(ALL_PASS, config);
  assert.equal(pass.accepted, true);
  assert.deepEqual(pass.refusals, []);
  assert.equal(pass.confirmations.count, 2);
  assert.equal(pass.safety.checks.length, 7);
  assert.deepEqual(pass.safety.checks.map((check) => check.id), [...SAFETY_GATES]);

  const above = evaluateAcceptance({ ...ALL_PASS, healthFactor: 1.0001 }, config);
  assert.equal(above.accepted, false);
  assert.deepEqual(above.refusals, ['health_above_one']);

  const staleRead = evaluateAcceptance({ ...ALL_PASS, freshChainRead: false }, config);
  assert.equal(staleRead.accepted, false);
  assert.ok(staleRead.refusals.includes('health_read_not_fresh'));

  const oneTrigger = evaluateAcceptance(
    { ...ALL_PASS, confirmations: { oracle_gap_two_pools: true, collateral_price_drop: false } },
    config,
  );
  assert.equal(oneTrigger.accepted, false);
  assert.ok(oneTrigger.refusals.includes('confirmations_insufficient'));

  const staleQuote = evaluateAcceptance(
    { ...ALL_PASS, safety: { ...ALL_PASS.safety, freshQuoteAgeMs: 900_000 } },
    config,
  );
  assert.equal(staleQuote.accepted, false);
  assert.ok(staleQuote.refusals.includes('fresh_quote_not_under_15m'));

  const missingQuote = evaluateAcceptance(
    { ...ALL_PASS, safety: { ...ALL_PASS.safety, freshQuoteAgeMs: undefined } },
    config,
  );
  assert.equal(missingQuote.accepted, false);
  assert.ok(missingQuote.refusals.includes('fresh_quote_not_under_15m'));

  const atFloor = evaluateAcceptance(
    { ...ALL_PASS, safety: { ...ALL_PASS.safety, netProfitUsd: 5, floorUsd: 5 } },
    config,
  );
  assert.ok(atFloor.refusals.includes('net_profit_not_above_floor'));

  const allGatesFail = evaluateAcceptance(
    {
      ...ALL_PASS,
      confirmations: {},
      safety: {
        freshQuoteAgeMs: 900_001,
        netProfitUsd: 1,
        floorUsd: 5,
        gasOk: false,
        capsOk: false,
        operatorFunded: false,
        contractNotPaused: false,
        signerMatchesOperator: false,
      },
    },
    config,
  );
  assert.equal(allGatesFail.accepted, false);
  assert.deepEqual(allGatesFail.safety.failed, [...SAFETY_GATES]);
  for (const code of [
    'confirmations_insufficient',
    'fresh_quote_not_under_15m',
    'net_profit_not_above_floor',
    'gas_not_ok',
    'caps_not_ok',
    'operator_not_funded',
    'contract_paused',
    'signer_not_operator',
  ]) {
    assert.ok(allGatesFail.refusals.includes(code), `missing refusal ${code}`);
  }
});

test('predictFromWatch scores the current watch data and maps scores by address', () => {
  const result = predictFromWatch();
  assert.ok(result.rows.length > 0);
  assert.deepEqual(result.config, loadPredictionConfig());
  const first = result.rows[0];
  assert.ok(first !== undefined);
  const map = predictionScoresByAddress(result.rows);
  assert.equal(map.get(first.address.toLowerCase() as Address), first.riskScore);
});

test('the keeper feeds prediction tier and score into health alerts and trigger arm level', () => {
  const webhook = readFileSync('src/webhook.ts', 'utf8');
  const keeper = readFileSync('src/keeper.ts', 'utf8');
  const index = readFileSync('src/index.ts', 'utf8');
  assert.match(webhook, /tier\?: 'critical'/);
  assert.match(webhook, /riskScore\?: number/);
  assert.match(keeper, /warnHealth[\s\S]*tierForHealth/);
  assert.match(keeper, /predictionScoresByAddress|predictionScores/);
  assert.match(index, /predictFromWatch/);
  assert.match(index, /triggerLevels\.arm/);
});
