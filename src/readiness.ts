/**
 * The pure half of `scripts/preflight.ts`.
 *
 * Every function here is a decision with no network in it, so the same rule can
 * be tested without a chain: which cap is above the approved limit, which
 * constructor value on chain disagrees with the config, and what a revert from
 * the deployed contract means. The script does the reads and prints the lines.
 */
import { keccak256, toHex } from 'viem';

/**
 * The limits the owner approved for this deployment. A policy above one of
 * these is a relocation of risk, not a tuning change, so preflight fails rather
 * than reporting the new number.
 */
export const APPROVED_LIMITS = {
  maxDebtToCoverUsd: 2_500,
  maxDailyRepayUsd: 10_000,
  maxGasPriceGwei: 50,
  maxPriorityFeeGwei: 15,
} as const;

export type LimitKey = keyof typeof APPROVED_LIMITS;

export interface CapCeiling {
  /** The check label, with the approved value in it. */
  label: string;
  key: LimitKey;
  value: number | undefined;
  limit: number;
  ok: boolean;
  detail: string;
}

const LABELS: Record<LimitKey, string> = {
  maxDebtToCoverUsd: 'per-trade cap is $2,500',
  maxDailyRepayUsd: 'daily repayment cap is $10,000',
  maxGasPriceGwei: 'gas price ceiling is 50 gwei',
  maxPriorityFeeGwei: 'tip ceiling is 15 gwei',
};

/**
 * One row per approved limit. A missing or non-numeric value fails: a cap that
 * cannot be read is not a cap.
 */
export function capCeilings(
  policy: Partial<Record<LimitKey, number>>,
  limits: Record<LimitKey, number> = APPROVED_LIMITS,
): CapCeiling[] {
  const rows: CapCeiling[] = [];
  for (const key of Object.keys(limits) as LimitKey[]) {
    const limit = limits[key];
    const value = policy[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      rows.push({ label: LABELS[key], key, value: undefined, limit, ok: false, detail: 'missing or not a number' });
      continue;
    }
    rows.push({
      label: LABELS[key],
      key,
      value,
      limit,
      ok: value <= limit,
      detail: value <= limit ? `${value} <= ${limit}` : `${value} is above the approved ${limit}`,
    });
  }
  return rows;
}

export interface WiringValue {
  /** Constructor argument name, as it appears in the deploy record. */
  label: string;
  actual: string;
  /** Undefined when no configured value exists to compare against. */
  expected: string | undefined;
}

/**
 * Constructor values that do not match the configuration.
 *
 * An unset expected value is not a mismatch: a host that has not been given
 * `OWNER_ADDRESS` still reports what the chain says, without claiming it agrees.
 * Addresses compare case-insensitively because one side is checksummed and the
 * other may not be.
 */
export function wiringMismatches(values: readonly WiringValue[]): string[] {
  const mismatches: string[] = [];
  for (const value of values) {
    if (value.expected === undefined) continue;
    if (value.actual.toLowerCase() !== value.expected.toLowerCase()) {
      mismatches.push(`${value.label}: on chain ${value.actual}, configured ${value.expected}`);
    }
  }
  return mismatches;
}

/** Selector of an error, for decoding a revert the node returned as data. */
export function errorSelector(signature: string): string {
  return keccak256(toHex(signature)).slice(0, 10).toLowerCase();
}

/** Every error `contracts/FlashLiquidator.sol` can revert with. */
export const LIQUIDATOR_ERRORS: Record<string, string> = {
  NotVault: errorSelector('NotVault()'),
  NotOwner: errorSelector('NotOwner()'),
  NotOperator: errorSelector('NotOperator()'),
  Paused: errorSelector('Paused()'),
  ZeroAddress: errorSelector('ZeroAddress()'),
  NotProfitable: errorSelector('NotProfitable(uint256,uint256)'),
  NotPending: errorSelector('NotPending()'),
  DeadlineExpired: errorSelector('DeadlineExpired()'),
  BadPrice: errorSelector('BadPrice()'),
  BadDecimals: errorSelector('BadDecimals()'),
  BadBps: errorSelector('BadBps()'),
  BadRoles: errorSelector('BadRoles()'),
  ApproveFailed: errorSelector('ApproveFailed()'),
  TransferFailed: errorSelector('TransferFailed()'),
};

export type RevertKind = 'success' | 'not-operator' | 'paused' | 'expired' | 'contract' | 'protocol' | 'unknown';

/**
 * What a revert from the deployed `liquidate` means.
 *
 * The distinction that matters: `not-operator`, `paused` and `expired` are
 * faults of this setup, while `protocol` means the call got past every guard
 * and the pool refused the position — which is the expected answer for a
 * borrower that is not liquidatable. `unknown` is a failure, not a pass: a node
 * that returns no revert data cannot prove the operator is authorised.
 */
export function classifyLiquidateRevert(data: string | undefined): RevertKind {
  if (data === undefined || data === '' || data === '0x') return 'unknown';
  const selector = data.slice(0, 10).toLowerCase();
  if (selector === LIQUIDATOR_ERRORS.NotOperator) return 'not-operator';
  if (selector === LIQUIDATOR_ERRORS.Paused) return 'paused';
  if (selector === LIQUIDATOR_ERRORS.DeadlineExpired) return 'expired';
  const known = Object.values(LIQUIDATOR_ERRORS);
  return known.includes(selector) ? 'contract' : 'protocol';
}
