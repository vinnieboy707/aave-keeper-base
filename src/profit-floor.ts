/**
 * The dollar profit floor: net after gas must cover the gas cost again plus a
 * small margin.
 *
 * Chenzo, 2026-12-17 22:29 PT: "Sety floor as low as possible just to cover gas
 * and make 1 cent". The keeper's floor is therefore not a rate of the debt. It
 * is `netUsd >= gasCostUsd + minProfitOverGasUsd`, where `netUsd` is already
 * after gas, the L1 fee, slippage and pool fees. The policy default for the
 * margin is `DEFAULT_MIN_PROFIT_OVER_GAS_USD` = 0.01 USD in policy.json as
 * `minProfitOverGasUsd`, overridable with `MIN_PROFIT_OVER_GAS_USD`.
 *
 * Source status (m248, 2026-12-21): this is an operator assumption recorded in
 * this repository only. No source URL or stored message exists, so no link is
 * cited. Date: 2026-12-17 22:29 PT.
 *
 * Every floor check (policy, sizing, fee bid, tip share, bundle, payout) calls
 * this module so they cannot drift apart.
 */

/** Default margin over gas: 1 cent, in USD. Chenzo, 2026-12-17 22:29 PT. */
export const DEFAULT_MIN_PROFIT_OVER_GAS_USD = 0.01;

/** Named rule code carried by every refusal from this floor. */
export const MIN_PROFIT_OVER_GAS_RULE = 'minProfitOverGasUsd';

/** Float tolerance for USD values that went through wei division. */
const EPSILON_USD = 1e-9;

function assertNonNegative(name: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${name} must be a finite, non-negative number, got ${String(value)}`);
  }
}

/**
 * The net the trade must keep: gas cost plus the margin. `gasCostUsd` includes
 * the L1 fee when the chain charges one.
 */
export function requiredNetProfitUsd(
  gasCostUsd: number,
  minProfitOverGasUsd: number = DEFAULT_MIN_PROFIT_OVER_GAS_USD,
): number {
  assertNonNegative('gasCostUsd', gasCostUsd);
  assertNonNegative('minProfitOverGasUsd', minProfitOverGasUsd);
  return gasCostUsd + minProfitOverGasUsd;
}

/**
 * How much gas a net can spend and still leave `net - gas >= gas + margin`.
 * The gas ceiling is half of the money left above the margin.
 */
export function gasBudgetUsd(
  netUsd: number,
  minProfitOverGasUsd: number = DEFAULT_MIN_PROFIT_OVER_GAS_USD,
): number {
  assertNonNegative('minProfitOverGasUsd', minProfitOverGasUsd);
  if (!Number.isFinite(netUsd)) return 0;
  return (netUsd - minProfitOverGasUsd) / 2;
}

export type ProfitFloorVerdict =
  | { ok: true; floorUsd: number }
  | { ok: false; rule: typeof MIN_PROFIT_OVER_GAS_RULE; floorUsd: number; reason: string };

/**
 * The one floor test. Refuses when net after gas is under gas cost plus the
 * policy margin. Rounding tolerance is the same as the fee bidder's.
 */
export function profitFloorVerdict(input: {
  netUsd: number;
  gasCostUsd: number;
  minProfitOverGasUsd?: number;
}): ProfitFloorVerdict {
  const floorUsd = requiredNetProfitUsd(input.gasCostUsd, input.minProfitOverGasUsd);
  if (!Number.isFinite(input.netUsd) || input.netUsd + EPSILON_USD < floorUsd) {
    return {
      ok: false,
      rule: MIN_PROFIT_OVER_GAS_RULE,
      floorUsd,
      reason:
        `net ${input.netUsd.toFixed(2)} USD below the profit floor ${floorUsd.toFixed(2)} USD ` +
        `(gas ${input.gasCostUsd.toFixed(2)} USD + minProfitOverGasUsd ${input.minProfitOverGasUsd ?? DEFAULT_MIN_PROFIT_OVER_GAS_USD} USD)`,
    };
  }
  return { ok: true, floorUsd };
}
