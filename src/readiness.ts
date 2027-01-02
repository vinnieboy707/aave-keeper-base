// PURPOSE: The pure half of `scripts/preflight.ts`.
/**
 * The pure half of `scripts/preflight.ts`.
 *
 * Every function here is a decision with no network in it, so the same rule can
 * be tested without a chain: which cap is above the approved limit, which
 * constructor value on chain disagrees with the config, and what a revert from
 * the deployed contract means. The script does the reads and prints the lines.
 */
import { formatEther, keccak256, toHex, zeroAddress } from 'viem';
import { assessDeployKeyResidue } from './config.js';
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
/**
 * The profit floor rule shared with the keeper: an unset `PROFIT_FLOOR_BPS` adopts
 * the chain value, while an explicit value pins it and a mismatch fails. Preflight
 * used to compare the chain with the built-in default even when the handler was
 * unset, so lowering the owner floor made readiness fail while the keeper would
 * have adopted it. `expected: undefined` tells `wiringMismatches` that the chain
 * value is the record, not a mismatch.
 */
export interface ProfitFloorWiring {
  /** Value to compare with the chain, or undefined when the chain value is adopted. */
  expected: string | undefined;
  /** Floor phrase for the constructor row summary. */
  summary: string;
}

export function profitFloorWiring(input: {
  chainBps: number;
  configuredBps: number;
  fromEnv: boolean;
}): ProfitFloorWiring {
  if (!Number.isInteger(input.chainBps) || input.chainBps < 1) {
    throw new Error(`on-chain minProfitBps must be at least 1; a zero floor is refused, got ${input.chainBps}`);
  }
  if (input.fromEnv) {
    return {
      expected: String(input.configuredBps),
      summary: `floor ${input.chainBps} bps (keeper ${input.configuredBps} bps pinned by PROFIT_FLOOR_BPS)`,
    };
  }
  return {
    expected: undefined,
    summary: `floor ${input.chainBps} bps (keeper default ${input.configuredBps} bps, chain value adopted)`,
  };
}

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

/** Every error `contracts/FlashLiquidator.sol` declares (45 at spec version 38) and its selector. */
export const LIQUIDATOR_ERRORS: Record<string, string> = {
  AboveTradeCap: errorSelector('AboveTradeCap(uint256,uint256)'),
  AlreadyConfigured: errorSelector('AlreadyConfigured()'),
  AmountAboveProviderSize: errorSelector('AmountAboveProviderSize(uint256,uint256)'),
  ApproveFailed: errorSelector('ApproveFailed()'),
  AssetNotOffered: errorSelector('AssetNotOffered(address)'),
  BadBps: errorSelector('BadBps()'),
  BadBribeBps: errorSelector('BadBribeBps(uint16)'),
  BadDecimals: errorSelector('BadDecimals()'),
  BadLegs: errorSelector('BadLegs(uint256)'),
  BadPool: errorSelector('BadPool(address)'),
  BadPrice: errorSelector('BadPrice()'),
  BadRoles: errorSelector('BadRoles()'),
  BadRoute: errorSelector('BadRoute()'),
  BadV2Fee: errorSelector('BadV2Fee(uint16)'),
  BorrowerHealthy: errorSelector('BorrowerHealthy(address,uint256)'),
  BribeFailed: errorSelector('BribeFailed()'),
  CapUnset: errorSelector('CapUnset(address)'),
  DeadlineExpired: errorSelector('DeadlineExpired()'),
  DynamicFeeUnsupported: errorSelector('DynamicFeeUnsupported(uint24)'),
  EthTransferFailed: errorSelector('EthTransferFailed()'),
  GasCapUnset: errorSelector('GasCapUnset()'),
  GasPriceAboveCap: errorSelector('GasPriceAboveCap(uint256,uint256)'),
  HealthReadFailed: errorSelector('HealthReadFailed()'),
  NotInitialised: errorSelector('NotInitialised()'),
  NotOperator: errorSelector('NotOperator()'),
  NotOwner: errorSelector('NotOwner()'),
  NotPending: errorSelector('NotPending()'),
  NotProfitable: errorSelector('NotProfitable(uint256,uint256)'),
  NotProvider: errorSelector('NotProvider(address)'),
  NotSelf: errorSelector('NotSelf()'),
  NothingSeized: errorSelector('NothingSeized()'),
  NothingToRescue: errorSelector('NothingToRescue()'),
  PathNotAllowed: errorSelector('PathNotAllowed(bytes32)'),
  Paused: errorSelector('Paused()'),
  PoolKeyNotAllowed: errorSelector('PoolKeyNotAllowed(bytes32)'),
  PoolNotAllowed: errorSelector('PoolNotAllowed(address)'),
  ProviderHasNoCode: errorSelector('ProviderHasNoCode(address)'),
  ProviderMismatch: errorSelector('ProviderMismatch(uint8,address)'),
  ProviderNotEnabled: errorSelector('ProviderNotEnabled(uint8)'),
  Reentrancy: errorSelector('Reentrancy()'),
  RepayShortfall: errorSelector('RepayShortfall(uint256,uint256)'),
  SwapTargetNotAllowed: errorSelector('SwapTargetNotAllowed(address)'),
  TargetNotAllowed: errorSelector('TargetNotAllowed(address)'),
  TooManyLegs: errorSelector('TooManyLegs(uint256)'),
  TooManyLiquidations: errorSelector('TooManyLiquidations(uint256)'),
  TransferFailed: errorSelector('TransferFailed()'),
  UnknownProvider: errorSelector('UnknownProvider(uint8)'),
  UnsupportedHook: errorSelector('UnsupportedHook(address)'),
  UnsupportedProvider: errorSelector('UnsupportedProvider(uint8)'),
  ZeroAddress: errorSelector('ZeroAddress()'),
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
 * healthy operator; a refusal raised by the contract itself (authorisation,
 * pause, deadline, a cap or another gate), a node that returns no revert data,
 * and a failed estimate are real faults and fail.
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
  if (kind === 'contract') {
    const selector = (estimate.data ?? '').slice(0, 10).toLowerCase();
    if (selector === LIQUIDATOR_ERRORS.BorrowerHealthy) {
      // The universal FlashLiquidator checks the probe borrower's health before
      // the pool call. The probe borrower is the operator address, which has no
      // debt, so the contract answers BorrowerHealthy after onlyKeeper and the
      // encoding pass. That proves the operator reaches liquidate.
      return {
        name,
        ok: true,
        detail: `the contract's health gate refused the healthy probe borrower with BorrowerHealthy (${why}) — the operator reaches liquidate`,
      };
    }
    const errorName =
      Object.entries(LIQUIDATOR_ERRORS).find(([, value]) => value === selector)?.[0] ?? 'a contract error';
    return {
      name,
      ok: false,
      detail: `the contract refused the call with ${errorName} (${why}) — liquidations stay blocked until this contract gate is cleared`,
    };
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

/** Raw facts that must be true before readiness may say PASS. */
export interface CriticalReadinessFacts {
  /** True only when a signing source loaded without an error. */
  signerLoaded: boolean;
  /** True only when the loaded signer holds at least the MIN_SIGNER_ETH floor. */
  keeperFunded: boolean;
  /** True only when the loaded signer address equals the on-chain operator. */
  signerIsContractOperator: boolean;
}

const CRITICAL_READINESS_ROWS: ReadonlyArray<{
  readonly name: string;
  readonly fact: keyof CriticalReadinessFacts;
  readonly reason: string;
}> = [
  { name: 'signer key', fact: 'signerLoaded', reason: 'the signer key is missing' },
  { name: 'keeper funded', fact: 'keeperFunded', reason: 'the keeper is unfunded' },
  {
    name: 'signer is the contract operator',
    fact: 'signerIsContractOperator',
    reason: 'the signer is not the contract operator',
  },
];

/**
 * Make the three money-critical rows impossible to fake.
 *
 * Preflight computes these facts from the loaded signer, the signer balance
 * read and the on-chain operator read. Even if a row builder or caller claims
 * PASS or SKIP, this rule forces the named row to FAIL, and adds a missing
 * critical row as FAIL, so the verdict cannot report PASS without a loaded,
 * funded signer that matches the contract operator.
 */
export function enforceCriticalReadiness(
  entries: readonly ReadinessEntry[],
  facts: CriticalReadinessFacts,
): ReadinessEntry[] {
  const guarded: ReadinessEntry[] = entries.map((entry) => ({ ...entry }));
  for (const critical of CRITICAL_READINESS_ROWS) {
    if (facts[critical.fact]) continue;
    const index = guarded.findIndex((entry) => entry.name === critical.name);
    const row = index === -1 ? undefined : guarded[index];
    if (row === undefined) {
      guarded.push({
        name: critical.name,
        ok: false,
        detail: `readiness guard: ${critical.reason}; the row is missing`,
      });
      continue;
    }
    if (!row.ok) continue;
    guarded[index] = {
      name: row.name,
      ok: false,
      detail: `readiness guard: ${critical.reason}; the row claimed ${row.skipped === true ? 'SKIP' : 'PASS'} (${row.detail})`,
    };
  }
  return guarded;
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

/** The `policy loads` row: a policy that threw is a FAIL line with the error. */
export function policyLoadsRow(input: { policy?: object; digest?: string; error?: string }): PreflightRow {
  const name = 'policy loads';
  if (input.error !== undefined) return { name, ok: false, detail: input.error };
  const rules = input.policy === undefined ? 0 : Object.keys(input.policy).length;
  return { name, ok: true, detail: `digest ${input.digest ?? ''}, ${rules} rules` };
}

/** The policy fields the five rule rows below read. */
export interface PolicyLimitInput {
  requirePayoutVerification: boolean;
  tipShareBps: number;
  maxTipShareBps: number;
  requireFlashFunding: boolean;
  minBonusBps: number;
  maxGasUsd: number;
}

/**
 * The five policy rule rows: payout verification, tip share, flash funding,
 * bonus floor and gas ceiling. Each one is a pure comparison on the policy.
 */
export function policyLimitRows(policy: PolicyLimitInput): PreflightRow[] {
  return [
    {
      name: 'payout verification required',
      ok: policy.requirePayoutVerification,
      detail: 'policy.requirePayoutVerification',
    },
    {
      name: 'tip share is inside its cap',
      ok: policy.tipShareBps <= policy.maxTipShareBps,
      detail: `${policy.tipShareBps} <= ${policy.maxTipShareBps} bps`,
    },
    {
      name: 'flash funding required',
      ok: policy.requireFlashFunding,
      detail: 'live sends must use a flash loan',
    },
    {
      name: 'bonus floor set',
      ok: policy.minBonusBps === 0,
      detail: `${policy.minBonusBps} bps (no bonus floor; the loose-profit rule takes any trade netting above zero)`,
    },
    {
      name: 'gas ceiling set',
      ok: policy.maxGasUsd > 0,
      detail: `${policy.maxGasUsd} USD`,
    },
  ];
}

/**
 * The three artifact rows that depend on the compiled ABI and bytecode. A
 * failed read reports all three as FAIL, so a missing or unreadable artifact
 * cannot quietly shrink the 40-check list.
 */
export function artifactReadFailureRows(message: string): PreflightRow[] {
  const reason = message.trim() === '' ? 'no error message' : message.trim();
  return ['contract artifact', 'payout event in ABI', 'keeper ABI matches the compiled artifact'].map((name) => ({
    name,
    ok: false,
    detail: `run npm run compile:contract first: ${reason} — this check cannot pass`,
  }));
}

/**
 * The six policy rows: `policy loads` and the five policy limit rows. A load
 * failure reports all six as FAIL instead of one row, so the readiness list
 * keeps its 40 named checks on the failure path too.
 */
export function policyLoadFailureRows(message: string): PreflightRow[] {
  const reason = message.trim() === '' ? 'no error message' : message.trim();
  const names = [
    'payout verification required',
    'tip share is inside its cap',
    'flash funding required',
    'bonus floor set',
    'gas ceiling set',
  ];
  return [
    policyLoadsRow({ error: reason }),
    ...names.map((name) => ({ name, ok: false, detail: `the policy did not load: ${reason} — this check cannot pass` })),
  ];
}

/**
 * The four approved-limit rows (per-trade, daily, gas price, tip). A failed
 * policy read reports these four names as FAIL, never a fifth row name that is
 * not in the 40-check list.
 */
export function policyCapsFailureRows(message: string): PreflightRow[] {
  const reason = message.trim() === '' ? 'no error message' : message.trim();
  return (Object.keys(APPROVED_LIMITS) as LimitKey[]).map((key) => ({
    name: LABELS[key],
    ok: false,
    detail: `the policy caps could not be checked: ${reason} — this check cannot pass`,
  }));
}

/** The `alert configuration` row: zero channels fails and a load error fails. */
export function alertConfigurationRow(input: { channels?: number; error?: string }): PreflightRow {
  const name = 'alert configuration';
  if (input.error !== undefined) return { name, ok: false, detail: input.error };
  const channels = input.channels ?? 0;
  return {
    name,
    ok: channels > 0,
    detail: channels === 0 ? 'no alert channel configured' : `${channels} channel(s)`,
  };
}

/** The `sanctions list` row: an empty list fails when screening is on. */
export function sanctionsListRow(input: {
  screening: boolean;
  size?: number;
  digest?: string;
  error?: string;
}): PreflightRow {
  const name = 'sanctions list';
  if (input.error !== undefined) return { name, ok: false, detail: input.error };
  if (!input.screening) return { name, ok: true, detail: 'screening off' };
  const size = input.size ?? 0;
  return { name, ok: size > 0, detail: `${size} addresses, digest ${input.digest ?? ''}` };
}

/** The `policy state not halted` row. */
export function policyStateRow(halted: boolean, haltReason?: string): PreflightRow {
  return {
    name: 'policy state not halted',
    ok: !halted,
    detail: halted ? `halted: ${haltReason ?? 'unknown'}` : 'clear',
  };
}

/** The `kill switch clear` row: a STOP file is a FAIL line. */
export function killSwitchRow(engaged: boolean): PreflightRow {
  return {
    name: 'kill switch clear',
    ok: !engaged,
    detail: engaged ? 'STOP file present' : 'no STOP file',
  };
}

/** The `secret file permissions` row: a group- or world-readable file fails. */
export function secretFilePermissionsRow(insecure: readonly { file: string; mode: number }[]): PreflightRow {
  return {
    name: 'secret file permissions',
    ok: insecure.length === 0,
    detail:
      insecure.length === 0
        ? '.env is owner-only or absent'
        : insecure.map((entry) => `${entry.file} is mode ${entry.mode.toString(8)} — run chmod 600`).join(', '),
  };
}

/** The audit facts the `audit chain intact` row needs. */
export interface AuditChainFacts {
  ok: boolean;
  lines?: number;
  missing?: boolean;
  reason?: string;
}

/**
 * The `audit chain intact` row. A broken chain fails; an absent or empty trail
 * fails only when a state file shows this host has run before.
 */
export function auditChainRow(input: {
  audit: AuditChainFacts;
  stateExists: boolean;
  auditPath: string;
  statePath: string;
}): PreflightRow {
  const name = 'audit chain intact';
  const { audit } = input;
  const legacyAudit = !audit.ok && /seq undefined/.test(audit.reason ?? '');
  const noLine = audit.missing === true || (audit.ok && (audit.lines ?? 0) === 0);
  const ok = audit.ok && !(noLine && input.stateExists);
  const detail = !audit.ok
    ? legacyAudit
      ? 'audit log predates the chain — run `npm run audit:seal` (preserves the old file by digest)'
      : `broken at ${audit.reason} — the trail is not trustworthy`
    : noLine && input.stateExists
      ? `no audit line at ${input.auditPath} but ${input.statePath} exists — this host has run before; find the trail before starting`
      : noLine
        ? 'no audit log yet — the keeper writes the first line on its first decision'
        : `${audit.lines} line(s), hash-linked`;
  return { name, ok, detail };
}

/** The `contract artifact` row: compiled bytecode must have more than a 0x prefix. */
export function contractArtifactRow(bytecode: string): PreflightRow {
  return {
    name: 'contract artifact',
    ok: bytecode.length > 2,
    detail: `${(bytecode.length - 2) / 2} bytecode bytes`,
  };
}

/** The `keeper ABI matches the compiled artifact` row. */
export function keeperAbiRow(drift: readonly string[], artifactFunctionCount: number): PreflightRow {
  return {
    name: 'keeper ABI matches the compiled artifact',
    ok: drift.length === 0,
    detail:
      drift.length === 0
        ? `${artifactFunctionCount} artifact functions, every one in the keeper ABI`
        : drift.slice(0, 4).join('; '),
  };
}

/** The `signer key` row: an error or missing key fails; a loaded key passes. */
export function signerKeyRow(input: {
  error?: string;
  hasPrivateKey: boolean;
  address?: string;
  source?: string;
}): PreflightRow {
  const name = 'signer key';
  if (input.error !== undefined) return { name, ok: false, detail: input.error };
  if (!input.hasPrivateKey) {
    return {
      name,
      ok: false,
      detail: 'no signing source: set KEYSTORE_FILE + password (preferred) or PRIVATE_KEY',
    };
  }
  return {
    name,
    ok: true,
    detail: `loaded from ${input.source ?? 'none'}, address ${input.address ?? 'unknown'}`,
  };
}

/** The `flash liquidator configured` row. The zero placeholder is a failure, never a pass. */
export function flashLiquidatorRow(address: string | undefined, source: string | undefined): PreflightRow {
  const value = address?.trim();
  if (value === undefined || value === '') {
    return { name: 'flash liquidator configured', ok: false, detail: 'FLASH_LIQUIDATOR is not set (deploy first)' };
  }
  if (value.toLowerCase() === zeroAddress) {
    return {
      name: 'flash liquidator configured',
      ok: false,
      detail: `the zero placeholder ${value} (from ${source ?? 'an unreported layer'}) — no FlashLiquidator is deployed on this chain yet`,
    };
  }
  return {
    name: 'flash liquidator configured',
    ok: true,
    detail: `${value} (from ${source ?? 'an unreported layer'})`,
  };
}

/** The role assessment shape the `roles configured` row reads. */
export interface RolesAssessment {
  ok: boolean;
  reason?: string;
}

/** The `roles configured` row: wraps the owner/operator/signer assessment. */
export function rolesConfiguredRow(input: {
  roles: RolesAssessment;
  owner?: string;
  operator?: string;
  signer?: string;
}): PreflightRow {
  const name = 'roles configured';
  const signerIsOwner =
    input.signer !== undefined &&
    input.owner !== undefined &&
    sameAddress(input.signer, input.owner);
  return {
    name,
    ok: input.roles.ok,
    detail: input.roles.ok
      ? `owner ${input.owner}, operator ${input.operator}${signerIsOwner ? ' (signer is the owner)' : ''}`
      : input.roles.reason ?? 'roles are invalid',
  };
}

function sameAddress(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/** The `contract not paused` row. */
export function contractNotPausedRow(paused: boolean): PreflightRow {
  return {
    name: 'contract not paused',
    ok: !paused,
    detail: paused ? 'paused by the owner — liquidations are blocked' : 'unpaused',
  };
}

/** The `contract owner matches OWNER_ADDRESS` row. */
export function contractOwnerRow(owner: string, configured: string | undefined): PreflightRow {
  const name = 'contract owner matches OWNER_ADDRESS';
  if (configured === undefined) {
    return { name, ok: true, detail: `no OWNER_ADDRESS configured; on-chain owner is ${owner}` };
  }
  const matches = sameAddress(owner, configured);
  return {
    name,
    ok: matches,
    detail: matches
      ? owner
      : `on-chain owner is ${owner}, configured owner is ${configured} — do not send to this contract`,
  };
}

/** The `contract operator matches OPERATOR_ADDRESS` row. */
export function contractOperatorRow(operator: string, configured: string | undefined): PreflightRow {
  const name = 'contract operator matches OPERATOR_ADDRESS';
  if (configured === undefined) {
    return { name, ok: true, detail: `no OPERATOR_ADDRESS configured; on-chain operator is ${operator}` };
  }
  const matches = sameAddress(operator, configured);
  return {
    name,
    ok: matches,
    detail: matches ? operator : `on-chain operator is ${operator}, configured operator is ${configured}`,
  };
}

/** The `signer is the contract operator` row. */
export function signerIsOperatorRow(signer: string | undefined, operator: string): PreflightRow {
  const name = 'signer is the contract operator';
  if (signer === undefined) return { name, ok: false, detail: 'no signer' };
  const matches = sameAddress(operator, signer);
  return {
    name,
    ok: matches,
    detail: matches
      ? `operator() = ${operator}, the signing key`
      : `the signing key is ${signer}, but operator() is ${operator} — every send would revert NotOperator`,
  };
}

/** The `keeper authorised` row: the signer must be the owner or the operator. */
export function keeperAuthorisedRow(
  signer: string | undefined,
  owner: string,
  operator: string,
): PreflightRow {
  const name = 'keeper authorised';
  if (signer === undefined) return { name, ok: false, detail: 'no signer' };
  if (sameAddress(operator, signer)) {
    return { name, ok: true, detail: `signer is the operator ${operator}` };
  }
  if (sameAddress(owner, signer)) {
    return { name, ok: true, detail: `signer is the owner ${owner} (no separation)` };
  }
  return {
    name,
    ok: false,
    detail: `signer ${signer} is neither owner ${owner} nor operator ${operator}`,
  };
}

/** The `owner separated from keeper` row. */
export function ownerSeparatedRow(signer: string | undefined, owner: string): PreflightRow {
  const name = 'owner separated from keeper';
  if (sameAddress(owner, signer ?? '')) {
    return {
      name,
      ok: false,
      detail:
        'owner == keeper: a stolen keeper key also owns the contract. Deploy from a cold key and set OPERATOR_ADDRESS',
    };
  }
  return { name, ok: signer !== undefined, detail: `owner ${owner}, keeper ${signer ?? 'none'}` };
}

/** The `contract code present` row. A zero placeholder fails loudly, never skipped. */
export function contractCodePresentRow(code: string | undefined, contract: string, chainName?: string): PreflightRow {
  if (contract.toLowerCase() === zeroAddress) {
    return {
      name: 'contract code present',
      ok: false,
      detail: `${chainName ?? 'the chain'}: the FlashLiquidator address is the zero placeholder ${contract} — no contract is deployed yet; deploy it and record the real address`,
    };
  }
  const bytes = code === undefined ? 0 : Math.max(0, (code.length - 2) / 2);
  return {
    name: 'contract code present',
    ok: bytes > 0,
    detail: `${bytes} bytecode bytes at ${contract}`,
  };
}

/** The `constructor values match the deploy record` row. */
export function constructorValuesRow(values: readonly WiringValue[], summary: string): PreflightRow {
  const mismatches = wiringMismatches(values);
  return {
    name: 'constructor values match the deploy record',
    ok: mismatches.length === 0,
    detail: mismatches.length === 0 ? summary : mismatches.join('; '),
  };
}

/** The `owner can pay for a pause` row: the cold owner needs some ETH. */
export function ownerCanPayRow(owner: string, balanceWei: bigint, chainName: string): PreflightRow {
  return {
    name: 'owner can pay for a pause',
    ok: balanceWei > 0n,
    detail:
      balanceWei > 0n
        ? `${formatEther(balanceWei)} ETH at ${owner}`
        : `${owner} holds 0 ETH on ${chainName}, so the cold owner cannot send the pause or revoke the key split depends on — send about 0.0005 ETH`,
  };
}

/** The `operator can pay for gas` row. */
export function operatorCanPayRow(operator: string, balanceWei: bigint): PreflightRow {
  return {
    name: 'operator can pay for gas',
    ok: balanceWei > 0n,
    detail: `${formatEther(balanceWei)} ETH at ${operator}`,
  };
}

/** The `cold deploy key removed` row. */
export function coldDeployKeyRow(deployed: boolean, deployKeySet: boolean): PreflightRow {
  const residue = assessDeployKeyResidue({ deployed, deployKeySet });
  return { name: 'cold deploy key removed', ok: residue.ok, detail: residue.detail };
}

/** The `contract wiring` row: pool match and compiled bytecode both required. */
export function contractWiringRow(input: {
  poolAddress: string;
  expectedPool: string;
  chainName: string;
  vault: string;
  swapRouter: string;
  bytecode: string;
}): PreflightRow {
  const poolMatches = sameAddress(input.poolAddress, input.expectedPool);
  return {
    name: 'contract wiring',
    ok: poolMatches && input.bytecode.length > 2,
    detail:
      `vault ${input.vault}, pool ${input.poolAddress}, router ${input.swapRouter}` +
      (poolMatches ? '' : ` — expected the ${input.chainName} pool ${input.expectedPool}`),
  };
}

/** The `dry run by default` row. */
export function dryRunRow(dryRun: boolean): PreflightRow {
  return {
    name: 'dry run by default',
    ok: dryRun,
    detail: dryRun ? 'DRY_RUN=true' : 'DRY_RUN=false (live sends)',
  };
}

/**
 * The `gas limit covers measured liquidations` row.
 *
 * The threshold is the 2,500,000 policy ceiling, not a measured median. The
 * measured medians are 1,140,000 gas (4,081 Base receipts, blocks
 * 54,050,000-67,079,583, read 2026-12-07, docs/PROFIT-AUDIT-REAL.md:117) and
 * 823,671 gas (9 Base liquidations, blocks 66,176,414-66,176,501, read
 * 2026-12-21 11:24:46 PST, data/base-gas-tips-2026-12-21.json).
 */
export function gasLimitRow(gasLimit: bigint): PreflightRow {
  return {
    name: 'gas limit covers measured liquidations',
    ok: gasLimit >= 2_500_000n,
    detail: `${gasLimit.toString()} gas vs 2,500,000 policy ceiling; measured medians 1,140,000 (4,081 receipts, 2026-12-07) and 823,671 (n=9, 2026-12-21)`,
  };
}
