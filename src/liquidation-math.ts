// PURPOSE: Exact integer sizing for a liquidation, independent of the keeper's float.
/**
 * Exact integer sizing for a liquidation, independent of the keeper's float
 * estimates. Used by the replay tool to price historical positions.
 *
 * The subtle part is that the liquidation bonus is paid in *value*, but the
 * seized amount is denominated in the collateral asset, which has its own
 * decimals and price. Scaling the debt amount by the bonus and calling it
 * collateral is the bug this function exists to make impossible.
 */

export interface SizingInput {
  /** Debt asset units to repay. */
  debtToCover: bigint;
  debtDecimals: number;
  collateralDecimals: number;
  /** Aave prices: pool base currency, 8 decimals. */
  debtPrice8: bigint;
  collateralPrice8: bigint;
  /** Aave liquidation bonus in bps, e.g. 10500 for 5%. */
  liquidationBonusBps: number;
}

export interface Sizing {
  /** Repaid debt in 8-decimal USD. */
  debtToCoverUsd8: bigint;
  /** Collateral value seized in 8-decimal USD. */
  seizedUsd8: bigint;
  /** Collateral units seized, in collateral decimals. */
  seizedAmount: bigint;
  /** Bonus above the debt value, in bps. */
  bonusBps: number;
}

/** Aave V3: at or below this health factor the whole reserve debt may be taken. */
export const CLOSE_FACTOR_HF_THRESHOLD = 0.95;
/** Aave V3: positions this small (either side, in base currency) may be taken whole. */
export const SMALL_POSITION_USD = 2000;
/** Aave V3 LiquidationLogic.MIN_LEFTOVER_BASE = 1000e8 base units, read 2026-12-26 22:55 PST. */
export const MIN_LEFTOVER_BASE_USD8 = 1000n * 10n ** 8n;
/** Bit offset of liquidationProtocolFee in the Aave V3 ReserveConfigurationMap word. */
export const LIQUIDATION_PROTOCOL_FEE_SHIFT = 152n;

/** Decode the liquidation protocol fee in bps from Pool.getConfiguration(asset). */
export function decodeLiquidationProtocolFeeBps(configWord: bigint): number {
  if (configWord < 0n) throw new Error(`reserve configuration word must be non-negative, got ${String(configWord)}`);
  const bps = Number((configWord >> LIQUIDATION_PROTOCOL_FEE_SHIFT) & 0xffffn);
  if (!Number.isFinite(bps) || bps < 0 || bps > 10_000) {
    throw new Error(`liquidationProtocolFee ${bps} bps is outside 0..10000; refusing to guess a fee`);
  }
  return bps;
}

export interface NetBonus {
  grossBonusBps: number;
  protocolFeeBps: number;
  netBonusBps: number;
  netLiquidationBonusBps: number;
}

/** Deduct Aave's protocol fee share from the bonus; 5% bonus with 20% fee is 4% net. */
export function netLiquidationBonus(input: {
  liquidationBonusBps: number;
  protocolFeeBps: number;
}): NetBonus {
  if (!Number.isInteger(input.liquidationBonusBps) || input.liquidationBonusBps < 10_000) {
    throw new Error(`liquidationBonusBps ${String(input.liquidationBonusBps)} must be an integer >= 10000`);
  }
  if (!Number.isInteger(input.protocolFeeBps) || input.protocolFeeBps < 0 || input.protocolFeeBps > 10_000) {
    throw new Error(`protocolFeeBps ${String(input.protocolFeeBps)} must be an integer in 0..10000`);
  }
  const grossBonusBps = input.liquidationBonusBps - 10_000;
  const feeOnBonusBps = (grossBonusBps * input.protocolFeeBps) / 10_000;
  const netBonusBps = grossBonusBps - feeOnBonusBps;
  return {
    grossBonusBps,
    protocolFeeBps: input.protocolFeeBps,
    netBonusBps,
    netLiquidationBonusBps: 10_000 + netBonusBps,
  };
}

export type DustVerdict = { ok: true } | { ok: false; code: 'dust_leftover'; rule: 'dust-rule'; reason: string };

/**
 * Aave V3.3+ dust guard: a partial liquidation must leave both the reserve's
 * remaining debt and remaining collateral at or above MIN_LEFTOVER_BASE (1000e8).
 * A full debt or full collateral close is always allowed.
 */
export function dustRuleRefusal(input: {
  debtBeforeUsd8: bigint;
  debtCoveredUsd8: bigint;
  collateralBeforeUsd8: bigint;
  /** Liquidator collateral plus the protocol fee, as Aave compares it. */
  collateralRemovedUsd8: bigint;
  minLeftoverUsd8?: bigint;
}): DustVerdict {
  const min = input.minLeftoverUsd8 ?? MIN_LEFTOVER_BASE_USD8;
  if (min <= 0n) {
    return { ok: false, code: 'dust_leftover', rule: 'dust-rule', reason: `minLeftoverUsd8 must be positive, got ${String(min)}` };
  }
  if (
    input.debtBeforeUsd8 < 0n || input.debtCoveredUsd8 < 0n ||
    input.collateralBeforeUsd8 < 0n || input.collateralRemovedUsd8 < 0n
  ) {
    return { ok: false, code: 'dust_leftover', rule: 'dust-rule', reason: 'dust inputs must be non-negative base-currency values' };
  }
  if (input.debtCoveredUsd8 >= input.debtBeforeUsd8 || input.collateralRemovedUsd8 >= input.collateralBeforeUsd8) {
    return { ok: true };
  }
  const debtLeft = input.debtBeforeUsd8 - input.debtCoveredUsd8;
  const collateralLeft = input.collateralBeforeUsd8 - input.collateralRemovedUsd8;
  if (debtLeft < min || collateralLeft < min) {
    return {
      ok: false,
      code: 'dust_leftover',
      rule: 'dust-rule',
      reason: `partial liquidation leaves debt ${String(debtLeft)} and collateral ${String(collateralLeft)} base8; both must be >= ${String(min)} or one side must close fully`,
    };
  }
  return { ok: true };
}

/**
 * The largest amount Aave will actually liquidate for one reserve, which is not
 * simply `debt * closeFactor`.
 *
 * `LiquidationLogic` starts from the whole reserve debt and only applies the
 * 50% close factor when the position is large enough on *both* sides and its
 * health factor is above 0.95. Below 0.95, or when either the reserve debt or
 * the reserve collateral is under 2,000 base units, the entire reserve debt can
 * be liquidated. Asking for less than this leaves money on the table; asking for
 * more is silently capped by the protocol.
 *
 * Returns a debt amount in the debt asset's own units.
 */
export function maxLiquidatableDebt(input: {
  healthFactor: number;
  /** Debt in this reserve, in debt-asset units. */
  reserveDebt: bigint;
  reserveDebtUsd: number;
  reserveCollateralUsd: number;
  totalDebtUsd: number;
  /** Aave DEFAULT_LIQUIDATION_CLOSE_FACTOR, in bps (5000 on Base). */
  closeFactorBps: bigint;
}): bigint {
  if (input.reserveDebt === 0n) return 0n;

  const largeOnBothSides =
    input.reserveDebtUsd >= SMALL_POSITION_USD && input.reserveCollateralUsd >= SMALL_POSITION_USD;
  if (!largeOnBothSides || input.healthFactor <= CLOSE_FACTOR_HF_THRESHOLD) return input.reserveDebt;

  if (input.reserveDebtUsd <= 0) return input.reserveDebt;

  // 50% of *total* debt, expressed as a share of this reserve's debt. Scaled to
  // 1e6 so the multiplication stays exact in bigint, and floored so the keeper
  // never asks for more than the protocol allows.
  const totalCapUsd = (input.totalDebtUsd * Number(input.closeFactorBps)) / 10_000;
  if (input.reserveDebtUsd <= totalCapUsd) return input.reserveDebt;

  const scale = 1_000_000n;
  const ratio = BigInt(Math.floor((totalCapUsd / input.reserveDebtUsd) * Number(scale)));
  return (input.reserveDebt * ratio) / scale;
}

export function sizeLiquidation(input: SizingInput): Sizing {
  if (input.debtPrice8 <= 0n) throw new Error('debt price must be positive');
  if (input.collateralPrice8 <= 0n) throw new Error('collateral price must be positive');
  if (input.liquidationBonusBps < 10_000) {
    throw new Error(`liquidationBonusBps ${input.liquidationBonusBps} must be >= 10000`);
  }

  const debtToCoverUsd8 = (input.debtToCover * input.debtPrice8) / 10n ** BigInt(input.debtDecimals);
  const seizedUsd8 = (debtToCoverUsd8 * BigInt(input.liquidationBonusBps)) / 10_000n;
  const seizedAmount = (seizedUsd8 * 10n ** BigInt(input.collateralDecimals)) / input.collateralPrice8;

  return {
    debtToCoverUsd8,
    seizedUsd8,
    seizedAmount,
    bonusBps: input.liquidationBonusBps - 10_000,
  };
}
