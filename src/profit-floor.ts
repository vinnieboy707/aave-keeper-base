// PURPOSE: The dollar profit floor is gone above the zero line (m321, Chenzo, 2026-12-23).
/**
 * The dollar profit floor is gone above the zero line (m321, Chenzo, 2026-12-23).
 *
 * Chenzo: "he does not want a profit floor, and he wants the bonus as high as
 * possible". This supersedes the earlier m122 floor (Chenzo, 2026-12-17 22:29 PT).
 * The superseded m122 rule was an operator assumption dated 2026-12-17 22:29 PT.
 * No source URL or stored message exists for it. The keeper still refuses to send when net after gas and swap cost
 * is zero or below, because his rule is that an attempt with net not above zero
 * is a failed attempt. There is no extra margin above that zero line.
 *
 * Every floor check (policy, sizing, fee bid, tip share, bundle, payout) calls
 * this module so they cannot drift apart. `minProfitOverGasUsd` is kept in the
 * signatures for callers, but it cannot raise the line: the floor is always 0
 * and any positive configured margin is refused when policy loads.
 */

/** No margin over the zero line. m321, Chenzo, 2026-12-23. */
export const DEFAULT_MIN_PROFIT_OVER_GAS_USD = 0;

/** Named rule code carried by every zero-or-below refusal. */
export const MIN_PROFIT_OVER_GAS_RULE = 'minProfitOverGasUsd';

function assertNonNegative(name: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${name} must be a finite, non-negative number, got ${String(value)}`);
  }
}

/**
 * The net the trade must keep above zero: nothing. The zero line itself is
 * checked by `profitFloorVerdict`, which refuses zero or below.
 */
export function requiredNetProfitUsd(
  gasCostUsd: number,
  minProfitOverGasUsd: number = DEFAULT_MIN_PROFIT_OVER_GAS_USD,
): number {
  assertNonNegative('gasCostUsd', gasCostUsd);
  assertNonNegative('minProfitOverGasUsd', minProfitOverGasUsd);
  return 0;
}

/**
 * How much gas a net can spend and still finish above the zero line.
 * The gas ceiling is half of the net; there is no margin to subtract first.
 */
export function gasBudgetUsd(
  netUsd: number,
  minProfitOverGasUsd: number = DEFAULT_MIN_PROFIT_OVER_GAS_USD,
): number {
  assertNonNegative('minProfitOverGasUsd', minProfitOverGasUsd);
  if (!Number.isFinite(netUsd)) return 0;
  return netUsd / 2;
}

export type ProfitFloorVerdict =
  | { ok: true; floorUsd: number }
  | { ok: false; rule: typeof MIN_PROFIT_OVER_GAS_RULE; floorUsd: number; reason: string };

/**
 * The one zero-line test. Refuses when net after gas and swap cost is not
 * above zero. Any margin argument is validated but cannot raise the line.
 */
export function profitFloorVerdict(input: {
  netUsd: number;
  gasCostUsd: number;
  minProfitOverGasUsd?: number;
}): ProfitFloorVerdict {
  assertNonNegative('gasCostUsd', input.gasCostUsd);
  assertNonNegative('minProfitOverGasUsd', input.minProfitOverGasUsd ?? DEFAULT_MIN_PROFIT_OVER_GAS_USD);
  const floorUsd = 0;
  if (!Number.isFinite(input.netUsd) || !(input.netUsd > 0)) {
    return {
      ok: false,
      rule: MIN_PROFIT_OVER_GAS_RULE,
      floorUsd,
      reason:
        `net ${Number.isFinite(input.netUsd) ? input.netUsd.toFixed(2) : 'invalid'} USD is zero or below ` +
        `after gas and swap cost; a failed attempt must not be sent`,
    };
  }
  return { ok: true, floorUsd };
}
