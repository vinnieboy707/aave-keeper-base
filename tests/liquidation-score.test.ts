// PURPOSE: Test file that checks liquidation score.test for aave-keeper-base.
/**
 * Liquidation target scoring (m335, m330 section 12).
 *
 * Each test pins one rule of the weighted model or the UNSCORED rule: a missing
 * or failed read is never entered as zero. The four worked scores reproduce the
 * m330 table exactly at one decimal.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  INDICATOR_WEIGHTS,
  MAX_24H_FALL_PCT,
  MAX_USABLE_NET_RATE_PCT,
  scoreLiquidationTarget,
  type ComponentScore,
  type IndicatorId,
  type LiquidationScoreInput,
  type LiquidationScoreResult,
  type OracleScoreInput,
} from '../src/liquidation-score.js';

function input(overrides: Partial<LiquidationScoreInput> = {}): LiquidationScoreInput {
  return {
    netRatePct: 4.0,
    swapShortfallPct: 1.059,
    moveGroup: 'ETH',
    requiredMovePct: 7.03,
    oracle: { status: 'OK', ageSeconds: 60, ageBelowHeartbeat: true, adapterSource: false, midGapBps: 2 },
    eModeCutsBonus: false,
    chosenCollateralFrozen: false,
    reservePaused: false,
    sameAsset: false,
    debtStable: true,
    collateralVolMeasured: true,
    bothEthCorrelated: false,
    basisVolMeasured: false,
    triggeredAccounts: 5,
    plannedNetUsd: 1500,
    sameBlockBundleArmed: true,
    debtChangePct: 17.47,
    lastActivityDays: null,
    positiveAtLiveGas: true,
    positiveAt30Gwei: true,
    governance: 'none',
    ...overrides,
  };
}

function scored(result: LiquidationScoreResult): Extract<LiquidationScoreResult, { status: 'SCORED' }> {
  assert.equal(result.status, 'SCORED');
  return result;
}

function component(result: LiquidationScoreResult, id: IndicatorId): ComponentScore {
  const found = scored(result).components.find((item) => item.id === id);
  assert.ok(found !== undefined, `component ${id} missing`);
  return found;
}

function rawFor(overrides: Partial<LiquidationScoreInput>, id: IndicatorId): number {
  return component(scoreLiquidationTarget(input(overrides)), id).raw;
}

test('indicator weights match m330 section 12 in rank order and sum to 100', () => {
  assert.equal(INDICATOR_WEIGHTS.reduce((sum, item) => sum + item.weight, 0), 100);
  assert.deepEqual(
    INDICATOR_WEIGHTS.map((item) => [item.id, item.weight]),
    [
      ['s_swap', 18],
      ['s_bonus', 14],
      ['s_move', 14],
      ['s_oracle', 10],
      ['s_mech', 10],
      ['s_debtcoll', 7],
      ['s_conc', 6],
      ['s_comp', 6],
      ['s_dorm', 5],
      ['s_cost', 5],
      ['s_gov', 5],
    ],
  );
  assert.equal(MAX_USABLE_NET_RATE_PCT, 6.75);
  assert.deepEqual(MAX_24H_FALL_PCT, { ETH: 20.734, BTC: 20.963, LINK: 19.179, BASIS_ETH_PROXY: 20.734 });
});

test('worked score 0xc70ad21c 1,000 WETH reproduces 77.2', () => {
  const result = scored(
    scoreLiquidationTarget(
      input({
        netRatePct: 4.0,
        swapShortfallPct: 1.06,
        moveGroup: 'ETH',
        requiredMovePct: 7.03,
        oracle: { status: 'OK', ageSeconds: 45, ageBelowHeartbeat: true, adapterSource: false, midGapBps: 2 },
        eModeCutsBonus: false,
        chosenCollateralFrozen: false,
        reservePaused: false,
        debtStable: true,
        collateralVolMeasured: true,
        triggeredAccounts: 5,
        plannedNetUsd: 43536,
        sameBlockBundleArmed: true,
        debtChangePct: 17.47,
        governance: 'none',
      }),
    ),
  );
  assert.equal(result.score, 77.2);
  assert.equal(component(result, 's_swap').raw, 0.735);
  assert.equal(component(result, 's_conc').raw, 1);
  assert.equal(component(result, 's_comp').raw, 0.4);
  assert.equal(component(result, 's_dorm').raw, 0.2);
  assert.equal(result.components.reduce((sum, item) => sum + item.points, 0), result.total);
});

test('worked score 0x5fbfd828 0.5 tBTC reproduces 71.0', () => {
  const result = scored(
    scoreLiquidationTarget(
      input({
        netRatePct: 6.75,
        swapShortfallPct: 3.779,
        moveGroup: 'BTC',
        requiredMovePct: 15.5,
        oracle: { status: 'OK', ageSeconds: 120, ageBelowHeartbeat: true, adapterSource: false, midGapBps: 3 },
        eModeCutsBonus: false,
        chosenCollateralFrozen: true,
        reservePaused: false,
        debtStable: true,
        collateralVolMeasured: true,
        triggeredAccounts: 1,
        plannedNetUsd: 596.63,
        sameBlockBundleArmed: true,
        debtChangePct: 0.06,
        governance: 'none',
      }),
    ),
  );
  assert.equal(result.score, 71.0);
  assert.equal(component(result, 's_bonus').raw, 1);
  assert.equal(component(result, 's_mech').raw, 0.8);
  assert.equal(component(result, 's_comp').raw, 0.7);
  assert.equal(component(result, 's_dorm').raw, 1);
});

test('worked score 0xca686974 1,000 weETH reproduces 63.4', () => {
  const ok: OracleScoreInput = {
    status: 'FAILED',
    ageSeconds: null,
    ageBelowHeartbeat: null,
    adapterSource: true,
    midGapBps: 8.4,
  };
  const result = scored(
    scoreLiquidationTarget(
      input({
        netRatePct: 0.9,
        swapShortfallPct: 0.297,
        moveGroup: 'BASIS_ETH_PROXY',
        requiredMovePct: 1.85,
        oracle: ok,
        eModeCutsBonus: true,
        chosenCollateralFrozen: false,
        reservePaused: false,
        sameAsset: false,
        debtStable: false,
        collateralVolMeasured: false,
        bothEthCorrelated: true,
        basisVolMeasured: false,
        triggeredAccounts: 5,
        plannedNetUsd: 10195.21,
        sameBlockBundleArmed: true,
        debtChangePct: 0.5,
        lastActivityDays: null,
        governance: 'none',
      }),
    ),
  );
  assert.equal(result.score, 63.4);
  assert.equal(component(result, 's_oracle').raw, 0.6);
  assert.equal(component(result, 's_mech').raw, 0.7);
  assert.equal(component(result, 's_debtcoll').raw, 0.4);
  assert.equal(component(result, 's_dorm').raw, 0.5);
});

test('worked score 0xee282645 1,000 weETH reproduces 61.8', () => {
  const result = scored(
    scoreLiquidationTarget(
      input({
        netRatePct: 0.9,
        swapShortfallPct: 0.297,
        moveGroup: 'BASIS_ETH_PROXY',
        requiredMovePct: 1.96,
        oracle: { status: 'FAILED', ageSeconds: null, ageBelowHeartbeat: null, adapterSource: true, midGapBps: 11.6 },
        eModeCutsBonus: true,
        chosenCollateralFrozen: false,
        reservePaused: false,
        sameAsset: false,
        debtStable: false,
        collateralVolMeasured: false,
        bothEthCorrelated: true,
        basisVolMeasured: false,
        triggeredAccounts: 5,
        plannedNetUsd: 16944.4,
        sameBlockBundleArmed: true,
        debtChangePct: 3.86,
        governance: 'none',
      }),
    ),
  );
  assert.equal(result.score, 61.8);
  assert.equal(component(result, 's_move').raw, Math.min(1, Math.max(0, 1 - 1.96 / 20.734)));
});

test('an unarmed bundle removes 2.4 points from entries above $1,000', () => {
  const armed = scored(scoreLiquidationTarget(input({ plannedNetUsd: 43536, sameBlockBundleArmed: true })));
  const unarmed = scored(scoreLiquidationTarget(input({ plannedNetUsd: 43536, sameBlockBundleArmed: false })));
  assert.equal(armed.score, 77.2);
  assert.equal(unarmed.score, 74.8);
  assert.equal(component(unarmed, 's_comp').raw, 0);
});

test('same-asset pairs score s_move 0 and s_debtcoll 0 without a price move read', () => {
  const result = scored(
    scoreLiquidationTarget(
      input({
        sameAsset: true,
        moveGroup: null,
        requiredMovePct: null,
        debtStable: null,
        collateralVolMeasured: null,
        bothEthCorrelated: null,
        basisVolMeasured: null,
      }),
    ),
  );
  assert.equal(component(result, 's_move').raw, 0);
  assert.equal(component(result, 's_debtcoll').raw, 0);
  assert.equal(component(result, 's_move').points, 0);
  assert.equal(component(result, 's_debtcoll').points, 0);
});

test('a missing swap read marks the target UNSCORED with the read and fix, never zero', () => {
  const result = scoreLiquidationTarget(input({ swapShortfallPct: null }));
  assert.equal(result.status, 'UNSCORED');
  assert.equal('score' in result, false);
  const missing = result.missing.find((item) => item.component === 's_swap');
  assert.ok(missing !== undefined);
  assert.equal(missing.field, 'swapShortfallPct');
  assert.equal(missing.status, 'NOT_READ');
  assert.match(missing.fix, /quote the swap shortfall/);
});

test('failed reads are reported FAILED and a direct oracle failure is UNSCORED', () => {
  const result = scoreLiquidationTarget(
    input({
      oracle: { status: 'FAILED', ageSeconds: null, ageBelowHeartbeat: null, adapterSource: false, midGapBps: null },
      swapShortfallPct: null,
      failedReads: ['oracle.status', 'swapShortfallPct'],
    }),
  );
  assert.equal(result.status, 'UNSCORED');
  const oracleMissing = result.missing.find((item) => item.component === 's_oracle');
  assert.ok(oracleMissing !== undefined);
  assert.equal(oracleMissing.status, 'FAILED');
  assert.match(oracleMissing.fix, /direct feed read FAILED/);
  const swapMissing = result.missing.find((item) => item.component === 's_swap');
  assert.ok(swapMissing !== undefined);
  assert.equal(swapMissing.status, 'FAILED');
});

test('an adapter oracle failure scores 0.6 within 50 bps and 0.3 over 50 bps, and needs the mid read', () => {
  const adapter = (midGapBps: number | null): OracleScoreInput => ({
    status: 'FAILED',
    ageSeconds: null,
    ageBelowHeartbeat: null,
    adapterSource: true,
    midGapBps,
  });
  assert.equal(rawFor({ oracle: adapter(50) }, 's_oracle'), 0.6);
  assert.equal(rawFor({ oracle: adapter(-50) }, 's_oracle'), 0.6);
  assert.equal(rawFor({ oracle: adapter(51) }, 's_oracle'), 0.3);
  const missing = scoreLiquidationTarget(input({ oracle: adapter(null) }));
  assert.equal(missing.status, 'UNSCORED');
  assert.equal(missing.missing[0]?.field, 'oracle.midGapBps');
});

test('oracle status rules: direct OK 1, UNKNOWN young 0.5, UNKNOWN old 0.3, stale or deviating 0.3', () => {
  const oracle = (overrides: Partial<OracleScoreInput>): OracleScoreInput => ({
    status: 'OK',
    ageSeconds: 100,
    ageBelowHeartbeat: true,
    adapterSource: false,
    midGapBps: 3,
    ...overrides,
  });
  assert.equal(rawFor({ oracle: oracle({}) }, 's_oracle'), 1);
  assert.equal(rawFor({ oracle: oracle({ status: 'UNKNOWN', ageSeconds: 299 }) }, 's_oracle'), 0.5);
  assert.equal(rawFor({ oracle: oracle({ status: 'UNKNOWN', ageSeconds: 300 }) }, 's_oracle'), 0.3);
  assert.equal(rawFor({ oracle: oracle({ status: 'STALE' }) }, 's_oracle'), 0.3);
  assert.equal(rawFor({ oracle: oracle({ status: 'DEVIATING' }) }, 's_oracle'), 0.3);
  const missingAge = scoreLiquidationTarget(input({ oracle: oracle({ status: 'UNKNOWN', ageSeconds: null }) }));
  assert.equal(missingAge.status, 'UNSCORED');
  assert.equal(missingAge.missing[0]?.field, 'oracle.ageSeconds');
});

test('mechanics, competition, cost and governance rules follow section 12', () => {
  assert.ok(Math.abs(rawFor({ eModeCutsBonus: true, chosenCollateralFrozen: true }, 's_mech') - 0.5) < 1e-12);
  assert.ok(Math.abs(rawFor({ reservePaused: true, eModeCutsBonus: true }, 's_mech') - 0.2) < 1e-12);
  assert.ok(Math.abs(rawFor({ reservePaused: true }, 's_mech') - 0.5) < 1e-12);
  assert.equal(rawFor({ triggeredAccounts: 2 }, 's_conc'), 0.5);
  assert.equal(rawFor({ triggeredAccounts: 1 }, 's_conc'), 0.2);
  assert.equal(rawFor({ positiveAtLiveGas: true, positiveAt30Gwei: false }, 's_cost'), 0.5);
  assert.equal(rawFor({ positiveAtLiveGas: false, positiveAt30Gwei: false }, 's_cost'), 0);
  assert.equal(rawFor({ governance: 'changed' }, 's_gov'), 0.5);
  assert.equal(rawFor({ governance: 'unknown' }, 's_gov'), 0.5);
  assert.equal(rawFor({ governance: 'none' }, 's_gov'), 1);
  const missing = scoreLiquidationTarget(input({ governance: null }));
  assert.equal(missing.status, 'UNSCORED');
  assert.equal(missing.missing[0]?.field, 'governance');
});

test('dormancy rules: 7 days or debt change <= 0.1% dormant, unknown 0.5, growth over 1% active', () => {
  assert.equal(rawFor({ lastActivityDays: 7, debtChangePct: null }, 's_dorm'), 1);
  assert.equal(rawFor({ debtChangePct: 0.1 }, 's_dorm'), 1);
  assert.equal(rawFor({ debtChangePct: 0.5 }, 's_dorm'), 0.5);
  assert.equal(rawFor({ debtChangePct: 1.0 }, 's_dorm'), 0.5);
  assert.equal(rawFor({ debtChangePct: 1.01 }, 's_dorm'), 0.2);
  assert.equal(rawFor({ debtChangePct: null, lastActivityDays: null }, 's_dorm'), 0.5);
  assert.equal(rawFor({ debtChangePct: -5 }, 's_dorm'), 1);
});

test('fixed net bands: $10, $1,000 and armed or unarmed above $1,000', () => {
  assert.equal(rawFor({ plannedNetUsd: 10 }, 's_comp'), 1);
  assert.equal(rawFor({ plannedNetUsd: 10.01 }, 's_comp'), 0.7);
  assert.equal(rawFor({ plannedNetUsd: 1000 }, 's_comp'), 0.7);
  assert.equal(rawFor({ plannedNetUsd: 1000.01, sameBlockBundleArmed: true }, 's_comp'), 0.4);
  assert.equal(rawFor({ plannedNetUsd: 1000.01, sameBlockBundleArmed: false }, 's_comp'), 0);
  const missing = scoreLiquidationTarget(input({ plannedNetUsd: 1500, sameBlockBundleArmed: null }));
  assert.equal(missing.status, 'UNSCORED');
  assert.equal(missing.missing[0]?.field, 'sameBlockBundleArmed');
});

test('swap and bonus clamp to 0-1 and a zero net rate does not divide by zero', () => {
  assert.equal(rawFor({ netRatePct: 4, swapShortfallPct: 0 }, 's_swap'), 1);
  assert.equal(rawFor({ netRatePct: 4, swapShortfallPct: 5 }, 's_swap'), 0);
  assert.equal(rawFor({ netRatePct: 0, swapShortfallPct: 0 }, 's_swap'), 0);
  assert.equal(rawFor({ netRatePct: 0 }, 's_bonus'), 0);
  assert.equal(rawFor({ netRatePct: 9 }, 's_bonus'), 1);
  assert.equal(rawFor({ requiredMovePct: 25, moveGroup: 'ETH' }, 's_move'), 0);
  assert.equal(rawFor({ requiredMovePct: 0, moveGroup: 'LINK' }, 's_move'), 1);
  const negative = scoreLiquidationTarget(input({ requiredMovePct: -1 }));
  assert.equal(negative.status, 'UNSCORED');
  assert.equal(negative.missing[0]?.field, 'requiredMovePct');
});

test('debt-collateral rules: stable measured 1, ETH-correlated unmeasured 0.4, other 0.5', () => {
  assert.equal(rawFor({ debtStable: true, collateralVolMeasured: true }, 's_debtcoll'), 1);
  assert.equal(
    rawFor(
      { debtStable: false, collateralVolMeasured: false, bothEthCorrelated: true, basisVolMeasured: false },
      's_debtcoll',
    ),
    0.4,
  );
  assert.equal(
    rawFor(
      { debtStable: false, collateralVolMeasured: false, bothEthCorrelated: false, basisVolMeasured: false },
      's_debtcoll',
    ),
    0.5,
  );
  const missing = scoreLiquidationTarget(input({ collateralVolMeasured: null }));
  assert.equal(missing.status, 'UNSCORED');
  assert.ok(missing.missing.some((item) => item.field === 'collateralVolMeasured'));
});
