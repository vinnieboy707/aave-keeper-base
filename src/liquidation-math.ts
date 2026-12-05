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
