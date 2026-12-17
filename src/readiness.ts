/**
 * The pure half of `scripts/preflight.ts`.
 *
 * Every function here is a decision with no network in it, so the same rule can
 * be tested without a chain: which cap is above the approved limit, which
 * constructor value on chain disagrees with the config, and what a revert from
 * the deployed contract means. The script does the reads and prints the lines.
 */
import { formatEther, keccak256, toHex } from 'viem';
import { assessFunding } from './funding.js';

/**
 * The limits the owner approved for this deployment. A policy above one of
 * these is a relocation of risk, not a tuning change, so preflight fails rather
 * than reporting the new number.
 *
 * Raised on 2026-12-11 from $2,500 / $10,000 to the numbers `policy.json` has
 * enforced since a8740ec, which traded the fixed $2,500 ticket for sizing at the
 * measured exit depth (docs/PROVIDER-AUDIT.md: cbBTC/USDC holds 6,251,370 USD, so
 * the cap is the ceiling above a measured trade, not the size that decides it).
 * The ceiling was the stale side: `npm run ready` had failed on it ever since.
 * `tests/readiness.test.ts` pins these numbers to `policy.json`, so the next raise
 * is a build failure until it is made here on purpose.
 */
export const APPROVED_LIMITS = {
  maxDebtToCoverUsd: 5_000_000,
  maxDailyRepayUsd: 25_000_000,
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
  maxDebtToCoverUsd: 'per-trade cap is $5,000,000',
  maxDailyRepayUsd: 'daily repayment cap is $25,000,000',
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
  RepayShortfall: errorSelector('RepayShortfall(uint256,uint256)'),
  NotPending: errorSelector('NotPending()'),
  DeadlineExpired: errorSelector('DeadlineExpired()'),
  BadPrice: errorSelector('BadPrice()'),
  BadDecimals: errorSelector('BadDecimals()'),
  BadBps: errorSelector('BadBps()'),
  BadRoles: errorSelector('BadRoles()'),
  ApproveFailed: errorSelector('ApproveFailed()'),
  TransferFailed: errorSelector('TransferFailed()'),
  PathNotAllowed: errorSelector('PathNotAllowed(bytes32)'),
  SwapTargetNotAllowed: errorSelector('SwapTargetNotAllowed(address)'),
  NothingSeized: errorSelector('NothingSeized()'),
  BadRoute: errorSelector('BadRoute()'),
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

export interface PreflightRow {
  name: string;
  ok: boolean;
  detail: string;
}

/** A raw read-only RPC answer, kept whole so the revert data is not lost. */
export interface RevertOutcome {
  ok: boolean;
  result?: unknown;
  message?: string;
  data?: string;
}

/** The chain row: the RPC must answer the chain the config names. */
export function chainMainnetRow(entryName: string, rpcChainId: number, configuredChainId: number): PreflightRow {
  return {
    name: `chain is ${entryName} mainnet`,
    ok: rpcChainId === configuredChainId,
    detail: `chain ${rpcChainId}, configured ${configuredChainId}`,
  };
}

/**
 * The operator dry-call row. A protocol revert is the expected answer for a
 * healthy operator; any authorisation or encoding refusal is a real fault, and
 * a node that returns no revert data proves nothing and fails.
 */
export function operatorEstimateRow(operator: string, estimate: RevertOutcome): PreflightRow {
  const name = 'liquidate estimateGas from the operator';
  if (estimate.ok) {
    const gas = typeof estimate.result === 'string' ? BigInt(estimate.result).toString() : 'unknown';
    return { name, ok: true, detail: `${gas} gas from ${operator} — no key, no send` };
  }
  const kind = classifyLiquidateRevert(estimate.data);
  const why = estimate.message ?? 'no message';
  if (kind === 'not-operator') {
    return { name, ok: false, detail: `${operator} is not the operator on chain — liquidate reverts NotOperator` };
  }
  if (kind === 'paused') {
    return { name, ok: false, detail: 'the contract is paused, so no liquidation can run — see the paused line above' };
  }
  if (kind === 'expired') {
    return { name, ok: false, detail: 'the call was refused as expired, which means the encoding is wrong' };
  }
  if (kind === 'unknown') {
    return { name, ok: false, detail: `the RPC returned no revert data (${why}), so the operator cannot be proven — use another endpoint` };
  }
  return { name, ok: true, detail: `revert from the protocol step (${why}), not an authorisation refusal — the operator reaches liquidate` };
}

/** The stranger row: a random address must be refused with NotOperator. */
export function strangerRefusalRow(stranger: string, call: RevertOutcome): PreflightRow {
  const name = 'a stranger is refused by liquidate';
  if (call.ok) {
    return { name, ok: false, detail: `${stranger} can call liquidate — stop and do not fund this contract` };
  }
  const kind = classifyLiquidateRevert(call.data);
  return {
    name,
    ok: kind === 'not-operator',
    detail:
      kind === 'not-operator'
        ? `NotOperator for ${stranger}`
        : kind === 'unknown'
          ? 'the RPC returned no revert data, so the guard cannot be proven'
          : `refused as ${kind}, not NotOperator (${call.message ?? 'no message'})`,
  };
}

/** Inputs for the `keeper funded` preflight row: one balance and one floor. */
export interface KeeperFundedInput {
  balanceWei: bigint;
  requiredWei: bigint;
  address: string;
  chainName: string;
  diagnosis?: string;
  elsewhere?: string;
  scanNote?: string;
}

/**
 * The `keeper funded` preflight row.
 *
 * A balance exactly at the floor passes; one wei below fails and names the
 * shortfall, the floor and the signing address. A failed row also carries the
 * diagnosis computed by preflight and any balances or scan notes it found.
 */
export function keeperFundedRow(input: KeeperFundedInput): PreflightRow {
  const funding = assessFunding({ balanceWei: input.balanceWei, requiredWei: input.requiredWei });
  if (funding.ok) {
    return {
      name: 'keeper funded',
      ok: true,
      detail: `${formatEther(input.balanceWei)} ETH on ${input.chainName} (floor ${formatEther(funding.requiredWei)} ETH)`,
    };
  }
  const extra =
    input.diagnosis === undefined
      ? ''
      : ` — ${input.diagnosis}${input.elsewhere === undefined || input.elsewhere === '' ? '' : `; ${input.elsewhere}`}${input.scanNote ?? ''}`;
  return {
    name: 'keeper funded',
    ok: false,
    detail: `${formatEther(input.balanceWei)} ETH at ${input.address}, short ${formatEther(
      funding.shortfallWei,
    )} ETH of the ${formatEther(funding.requiredWei)} ETH floor${extra}`,
  };
}

/**
 * The `payout event in ABI` preflight row.
 *
 * A missing `Liquidated` event fails and says the event is missing. The old row
 * passed a constant "Liquidated event present" detail even on FAIL, so the one
 * line an operator reads claimed the opposite of the verdict.
 */
export function payoutEventRow(hasEvent: boolean): PreflightRow {
  return {
    name: 'payout event in ABI',
    ok: hasEvent,
    detail: hasEvent
      ? 'Liquidated event present'
      : 'no Liquidated event in the artifact ABI — payout verification cannot work; run npm run compile:contract',
  };
}

/**
 * The six role checks that depend on reading owner(), operator() and paused()
 * from the deployed contract. A failed read reports all six as FAIL rows, so a
 * chain failure cannot quietly shrink the 40-check list to 37.
 */
export function contractReadFailureRows(message: string): PreflightRow[] {
  const reason = message.trim() === '' ? 'no error message' : message.trim();
  return [
    'contract not paused',
    'contract owner matches OWNER_ADDRESS',
    'contract operator matches OPERATOR_ADDRESS',
    'signer is the contract operator',
    'keeper authorised',
    'owner separated from keeper',
  ].map((name) => ({
    name,
    ok: false,
    detail: `the contract role read failed: ${reason} — this check cannot pass`,
  }));
}

/** One preflight line. `skipped` is a third state, not a quiet pass. */
export interface ReadinessEntry {
  name: string;
  ok: boolean;
  detail: string;
  /** The check could not run, so it proves nothing either way. */
  skipped?: boolean;
}

export interface ReadinessSummary {
  state: 'PASS' | 'FAIL';
  passed: number;
  failed: number;
  skipped: number;
  total: number;
}

/**
 * The verdict line, counted from the entries rather than from their length.
 *
 * A check that cannot run reports SKIPPED and is excluded from the numerator:
 * "39/40" where nine of the 39 never touched the chain is a claim the run did
 * not make. One failure fails the verdict whatever the skips are.
 */
export function readinessSummary(entries: readonly ReadinessEntry[]): ReadinessSummary {
  const skipped = entries.filter((entry) => entry.ok && entry.skipped === true).length;
  const failed = entries.filter((entry) => !entry.ok).length;
  const passed = entries.filter((entry) => entry.ok && entry.skipped !== true).length;
  return { state: failed === 0 ? 'PASS' : 'FAIL', passed, failed, skipped, total: entries.length };
}

/** The minimum shape of an ABI entry this module needs to read. */
export interface AbiFunctionLike {
  type: string;
  name?: string;
}

/**
 * Function names that one ABI declares and the other does not.
 *
 * This is what "the ABI matches" has to mean: the artifact is compiled from the
 * source, the keeper calls the hand-kept ABI in `src/abi.ts`, and a rename on one
 * side without the other produces a selector that reverts on chain. A non-empty
 * file proves none of that.
 */
export function abiDrift(
  artifact: readonly AbiFunctionLike[],
  keeper: readonly AbiFunctionLike[],
): string[] {
  const names = (items: readonly AbiFunctionLike[]): string[] =>
    items.filter((item) => item.type === 'function' && item.name !== undefined).map((item) => item.name as string);
  const artifactNames = new Set(names(artifact));
  const keeperNames = new Set(names(keeper));
  const problems: string[] = [];
  for (const name of artifactNames) {
    if (!keeperNames.has(name)) problems.push(`${name} is in the artifact, not in the keeper ABI`);
  }
  for (const name of keeperNames) {
    if (!artifactNames.has(name)) problems.push(`${name} is in the keeper ABI, not in the artifact`);
  }
  return problems.sort();
}
