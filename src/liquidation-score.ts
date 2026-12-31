// PURPOSE: Liquidation target scoring (m335), from the m330 weighted model.
/**
 * Liquidation target scoring (m335), from the m330 weighted model.
 *
 * Source: docs/research/indicators-2026-12-23.md section 12 (read 2026-12-23
 * 17:50:49-18:19:50 PST). The model ranks targets for one depth-capped send.
 * It is read-only: it values no position, signs nothing and sends nothing.
 *
 * An account with any required input missing or failed is marked UNSCORED
 * with the missing read and its fix. A failed read is never entered as zero.
 * A component rule that explicitly handles an unknown or failed status (for
 * example the oracle adapter rule) is not a missing read.
 */
export const INDICATOR_WEIGHTS = [
  { id: 's_swap', weight: 18, label: 'swap depth at the planned size' },
  { id: 's_bonus', weight: 14, label: 'net liquidation bonus rate' },
  { id: 's_move', weight: 14, label: 'price move to health 1.00' },
  { id: 's_oracle', weight: 10, label: 'oracle freshness and deviation confidence' },
  { id: 's_mech', weight: 10, label: 'eMode, freeze and pause mechanics' },
  { id: 's_debtcoll', weight: 7, label: 'debt and collateral volatility match' },
  { id: 's_conc', weight: 6, label: 'competition from accounts triggered by the same move' },
  { id: 's_comp', weight: 6, label: 'net size and same-block bundle' },
  { id: 's_dorm', weight: 5, label: 'account dormancy' },
  { id: 's_cost', weight: 5, label: 'net positive at live gas and at 30 gwei' },
  { id: 's_gov', weight: 5, label: 'governance lookback' },
] as const;

export type IndicatorId = (typeof INDICATOR_WEIGHTS)[number]['id'];

/** Highest usable net rate observed in m330 section 12. */
export const MAX_USABLE_NET_RATE_PCT = 6.75;

/** Max 24 h fall by group, from m330 section 4 (read 2026-12-23 18:05:22-18:06:47 PST). */
export const MAX_24H_FALL_PCT = {
  ETH: 20.734,
  BTC: 20.963,
  LINK: 19.179,
  BASIS_ETH_PROXY: 20.734,
} as const;

export type MoveGroup = keyof typeof MAX_24H_FALL_PCT | 'SAME_ASSET';

export type OracleFeedStatus = 'OK' | 'STALE' | 'DEVIATING' | 'FAILED' | 'UNKNOWN';

export interface OracleScoreInput {
  status: OracleFeedStatus;
  ageSeconds: number | null;
  ageBelowHeartbeat: boolean | null;
  adapterSource: boolean;
  midGapBps: number | null;
}

export interface LiquidationScoreInput {
  netRatePct: number | null;
  swapShortfallPct: number | null;
  moveGroup: MoveGroup | null;
  requiredMovePct: number | null;
  oracle: OracleScoreInput | null;
  eModeCutsBonus: boolean | null;
  chosenCollateralFrozen: boolean | null;
  reservePaused: boolean | null;
  sameAsset: boolean | null;
  debtStable: boolean | null;
  collateralVolMeasured: boolean | null;
  bothEthCorrelated: boolean | null;
  basisVolMeasured: boolean | null;
  triggeredAccounts: number | null;
  plannedNetUsd: number | null;
  sameBlockBundleArmed: boolean | null;
  debtChangePct: number | null;
  lastActivityDays: number | null;
  positiveAtLiveGas: boolean | null;
  positiveAt30Gwei: boolean | null;
  governance: 'none' | 'changed' | 'unknown' | null;
  /** Field names that returned FAILED, so UNSCORED can say FAILED not NOT READ. */
  failedReads?: readonly string[];
}

export interface ComponentScore {
  id: IndicatorId;
  weight: number;
  raw: number;
  points: number;
}

export interface MissingRead {
  component: IndicatorId;
  field: string;
  status: 'FAILED' | 'NOT_READ';
  fix: string;
}

export type LiquidationScoreResult =
  | { status: 'SCORED'; score: number; total: number; components: ComponentScore[] }
  | { status: 'UNSCORED'; missing: MissingRead[] };

function isNum(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function scoreLiquidationTarget(input: LiquidationScoreInput): LiquidationScoreResult {
  const failed = new Set(input.failedReads ?? []);
  const missing: MissingRead[] = [];
  const miss = (component: IndicatorId, field: string, fix: string): void => {
    missing.push({ component, field, status: failed.has(field) ? 'FAILED' : 'NOT_READ', fix });
  };
  const raw: Partial<Record<IndicatorId, number>> = {};

  // s_swap: clamp((netRatePct - swapShortfallPct) / netRatePct, 0, 1).
  if (isNum(input.netRatePct) && isNum(input.swapShortfallPct) && input.swapShortfallPct >= 0) {
    raw.s_swap =
      input.netRatePct > 0 ? clamp01((input.netRatePct - input.swapShortfallPct) / input.netRatePct) : 0;
  } else {
    if (!isNum(input.netRatePct)) {
      miss('s_swap', 'netRatePct', 'read the net liquidation bonus rate after the protocol fee');
    }
    if (!isNum(input.swapShortfallPct) || input.swapShortfallPct < 0) {
      miss('s_swap', 'swapShortfallPct', 'quote the swap shortfall in bps at the planned size, divided by 100');
    }
  }

  // s_bonus: clamp(netRatePct / 6.75, 0, 1).
  if (isNum(input.netRatePct)) {
    raw.s_bonus = clamp01(input.netRatePct / MAX_USABLE_NET_RATE_PCT);
  } else {
    miss('s_bonus', 'netRatePct', 'read the net liquidation bonus rate after the protocol fee');
  }

  // s_move: clamp(1 - requiredMovePct / max24hFallPct, 0, 1); same-asset scores 0.
  if (typeof input.sameAsset !== 'boolean') {
    miss('s_move', 'sameAsset', 'read the pair and state whether debt and collateral are the same asset');
  } else if (input.sameAsset) {
    raw.s_move = 0;
  } else if (input.moveGroup === null) {
    miss('s_move', 'moveGroup', 'pick the volatility group ETH, BTC, LINK, BASIS_ETH_PROXY or SAME_ASSET');
  } else if (input.moveGroup === 'SAME_ASSET') {
    raw.s_move = 0;
  } else if (!isNum(input.requiredMovePct) || input.requiredMovePct < 0) {
    miss('s_move', 'requiredMovePct', 'read the price move to health factor 1.00 in percent');
  } else {
    raw.s_move = clamp01(1 - input.requiredMovePct / MAX_24H_FALL_PCT[input.moveGroup]);
  }

  // s_oracle: 1 direct OK below heartbeat; 0.6 adapter FAILED with mid within
  // 50 bps; 0.5 UNKNOWN below 300 s; 0.3 deviation over 50 bps, stale or older UNKNOWN.
  const oracle = input.oracle;
  if (oracle === null) {
    miss('s_oracle', 'oracle', 'read the oracle feed status and the pool mid at the same block');
  } else if (oracle.status === 'OK') {
    if (typeof oracle.ageBelowHeartbeat !== 'boolean') {
      miss('s_oracle', 'oracle.ageBelowHeartbeat', 'compare the feed answer age with the sourced heartbeat');
    } else {
      raw.s_oracle = oracle.ageBelowHeartbeat ? 1 : 0.3;
    }
  } else if (oracle.status === 'DEVIATING' || oracle.status === 'STALE') {
    raw.s_oracle = 0.3;
  } else if (oracle.status === 'FAILED') {
    if (!oracle.adapterSource) {
      miss('s_oracle', 'oracle.status', 'direct feed read FAILED; re-read the feed or read the adapter rate');
    } else if (!isNum(oracle.midGapBps)) {
      miss('s_oracle', 'oracle.midGapBps', 'quote the pool mid and compare it with the Aave oracle price');
    } else {
      raw.s_oracle = Math.abs(oracle.midGapBps) <= 50 ? 0.6 : 0.3;
    }
  } else if (!isNum(oracle.ageSeconds)) {
    miss('s_oracle', 'oracle.ageSeconds', 'read the feed answer age in seconds');
  } else {
    raw.s_oracle = oracle.ageSeconds < 300 ? 0.5 : 0.3;
  }

  // s_mech: 1 base; -0.3 eMode cuts bonus; -0.2 collateral frozen; -0.5 paused.
  if (
    typeof input.eModeCutsBonus === 'boolean' &&
    typeof input.chosenCollateralFrozen === 'boolean' &&
    typeof input.reservePaused === 'boolean'
  ) {
    raw.s_mech = clamp01(
      1 -
        (input.eModeCutsBonus ? 0.3 : 0) -
        (input.chosenCollateralFrozen ? 0.2 : 0) -
        (input.reservePaused ? 0.5 : 0),
    );
  } else {
    if (typeof input.eModeCutsBonus !== 'boolean') {
      miss('s_mech', 'eModeCutsBonus', 'read whether the account eMode sets a bonus below the reserve bonus');
    }
    if (typeof input.chosenCollateralFrozen !== 'boolean') {
      miss('s_mech', 'chosenCollateralFrozen', 'read whether the chosen collateral reserve is frozen');
    }
    if (typeof input.reservePaused !== 'boolean') {
      miss('s_mech', 'reservePaused', 'read whether the reserve is paused');
    }
  }

  // s_debtcoll: same-asset scores 0; USD-stable debt with measured collateral vol scores 1;
  // both sides ETH-correlated with unmeasured basis vol scores 0.4; other unmeasured 0.5.
  if (typeof input.sameAsset !== 'boolean') {
    miss('s_debtcoll', 'sameAsset', 'read the pair and state whether debt and collateral are the same asset');
  } else if (input.sameAsset) {
    raw.s_debtcoll = 0;
  } else if (
    typeof input.debtStable === 'boolean' &&
    typeof input.collateralVolMeasured === 'boolean' &&
    typeof input.bothEthCorrelated === 'boolean' &&
    typeof input.basisVolMeasured === 'boolean'
  ) {
    raw.s_debtcoll =
      input.debtStable && input.collateralVolMeasured
        ? 1
        : input.bothEthCorrelated && !input.basisVolMeasured
          ? 0.4
          : 0.5;
  } else {
    if (typeof input.debtStable !== 'boolean') {
      miss('s_debtcoll', 'debtStable', 'read whether the debt asset is USD-stable');
    }
    if (typeof input.collateralVolMeasured !== 'boolean') {
      miss('s_debtcoll', 'collateralVolMeasured', 'measure the collateral 30-day volatility');
    }
    if (typeof input.bothEthCorrelated !== 'boolean') {
      miss('s_debtcoll', 'bothEthCorrelated', 'state whether both sides are ETH-correlated');
    }
    if (typeof input.basisVolMeasured !== 'boolean') {
      miss('s_debtcoll', 'basisVolMeasured', 'measure the basis volatility or mark it unmeasured');
    }
  }

  // s_conc: 1 for 5 or more triggered accounts, 0.5 for 2-4, 0.2 isolated.
  if (isNum(input.triggeredAccounts) && Number.isInteger(input.triggeredAccounts) && input.triggeredAccounts >= 0) {
    raw.s_conc = input.triggeredAccounts >= 5 ? 1 : input.triggeredAccounts >= 2 ? 0.5 : 0.2;
  } else {
    miss('s_conc', 'triggeredAccounts', 'count the accounts triggered by the same price move');
  }

  // s_comp: net size band and whether a same-block bundle is armed above $1,000.
  if (isNum(input.plannedNetUsd) && input.plannedNetUsd >= 0) {
    if (input.plannedNetUsd <= 10) raw.s_comp = 1;
    else if (input.plannedNetUsd <= 1000) raw.s_comp = 0.7;
    else if (typeof input.sameBlockBundleArmed === 'boolean') {
      raw.s_comp = input.sameBlockBundleArmed ? 0.4 : 0;
    } else {
      miss('s_comp', 'sameBlockBundleArmed', 'read whether a same-block bundle is armed for net above $1,000');
    }
  } else {
    miss('s_comp', 'plannedNetUsd', 'read the planned net USD after gas, flash and swap');
  }

  // s_dorm: 1 dormant (debt change <= 0.1% or no activity for 7 days), 0.5 quiet or
  // activity unknown, 0.2 active (debt grew more than 1%). Unknown activity is a
  // scored 0.5, not a missing read, per the section 12 rule.
  if (input.lastActivityDays !== null && (!isNum(input.lastActivityDays) || input.lastActivityDays < 0)) {
    miss('s_dorm', 'lastActivityDays', 'read days since the last account activity as a non-negative number');
  } else if (typeof input.lastActivityDays === 'number' && input.lastActivityDays >= 7) {
    raw.s_dorm = 1;
  } else if (typeof input.debtChangePct === 'number' && Number.isFinite(input.debtChangePct)) {
    raw.s_dorm = input.debtChangePct <= 0.1 ? 1 : input.debtChangePct > 1 ? 0.2 : 0.5;
  } else if (input.debtChangePct === null) {
    raw.s_dorm = 0.5;
  } else {
    miss('s_dorm', 'debtChangePct', 'read the debt change percent over the last snapshot');
  }

  // s_cost: 1 positive at live gas and 30 gwei, 0.5 positive only at live gas, 0 otherwise.
  if (typeof input.positiveAtLiveGas === 'boolean' && typeof input.positiveAt30Gwei === 'boolean') {
    raw.s_cost = input.positiveAt30Gwei ? 1 : input.positiveAtLiveGas ? 0.5 : 0;
  } else {
    if (typeof input.positiveAtLiveGas !== 'boolean') {
      miss('s_cost', 'positiveAtLiveGas', 'recompute the net at live gas, flash and swap for the planned size');
    }
    if (typeof input.positiveAt30Gwei !== 'boolean') {
      miss('s_cost', 'positiveAt30Gwei', 'recompute the net at 30 gwei for the planned size');
    }
  }

  // s_gov: 1 for no affecting parameter change, 0.5 for changed or unknown.
  if (input.governance === 'none' || input.governance === 'changed' || input.governance === 'unknown') {
    raw.s_gov = input.governance === 'none' ? 1 : 0.5;
  } else {
    miss('s_gov', 'governance', 'scan PoolConfigurator events for the governance lookback');
  }

  if (missing.length > 0) return { status: 'UNSCORED', missing };

  const components: ComponentScore[] = [];
  for (const indicator of INDICATOR_WEIGHTS) {
    const value = raw[indicator.id];
    if (value === undefined) {
      return {
        status: 'UNSCORED',
        missing: [
          {
            component: indicator.id,
            field: indicator.id,
            status: 'NOT_READ',
            fix: 'the scoring model produced no value for this component; read its inputs again',
          },
        ],
      };
    }
    components.push({
      id: indicator.id,
      weight: indicator.weight,
      raw: value,
      points: value * indicator.weight,
    });
  }
  const total = components.reduce((sum, item) => sum + item.points, 0);
  return { status: 'SCORED', score: round1(total), total, components };
}
