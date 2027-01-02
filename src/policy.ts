// PURPOSE: Policy — keeper module. Its exported behavior is guarded by tests and by callers in src/.
/**
 * policy — keeper module. Its exported behavior is guarded by tests and by callers in src/.
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { getAddress, isAddress, type Address } from 'viem';
import { log, redactSecrets } from './logger.js';
import type { Opportunity } from './market.js';
import { MIN_PROFIT_OVER_GAS_RULE, profitFloorVerdict } from './profit-floor.js';

/**
 * Machine-enforced risk policy. Every limit here is checked before anything is
 * signed; a missing or malformed value stops the keeper rather than defaulting.
 * Parameters live in policy.json, not in code, so they can be reviewed in a diff.
 */
export interface Policy {
  version: number;
  /** Refuse a single liquidation whose debt repayment would exceed this. */
  maxDebtToCoverUsd: number;
  /** Largest WETH collateral slice per pool, in WETH units (m341 depth-capped sizing). */
  maxSliceWethUnits: number;
  /** Largest weETH collateral slice per pool, in weETH units (m341 depth-capped sizing). */
  maxSliceWeethUnits: number;
  /** Largest slice in units for collateral other than WETH and weETH. */
  maxSliceDefaultUnits: number;
  /** Same-block bundle is required for an entry whose net is above this USD amount (m341). */
  bundleAboveNetUsd: number;
  /** Refuse once cumulative repayment for the UTC day would exceed this. */
  maxDailyRepayUsd: number;
  /**
   * Cumulative worst-case gas the keeper may spend per UTC day, in USD. A
   * circuit breaker against a loop that keeps sending small losing trades.
   */
  maxDailyGasUsd: number;
  /**
   * Removed floor above the zero line (m321, Chenzo, 2026-12-23). Must be 0:
   * the keeper refuses only a net that is zero or below after gas and swap cost.
   */
  minProfitOverGasUsd: number;
  /** Hard ceiling on gas price; above it the keeper waits. */
  maxGasPriceGwei: number;
  /**
   * Hard ceiling on the priority fee (tip) the keeper will bid. The tip is what
   * reorders us inside a block, so this is a competition limit as much as a
   * cost limit: a bid below the market loses the race, a bid above it is paid
   * to the SequencerFeeVault whether or not the block included us first.
   */
  maxPriorityFeeGwei: number;
  /** Only act at this health factor or below; above 1.00 a position is not liquidatable yet. */
  maxHealthFactor: number;
  /**
   * Refuse a reading below this as suspect data. A position does not become
   * half-collateralised without a real crash or a broken price; acting on a
   * reads-like-zero health factor is how a keeper liquidates on bad data.
   */
  minHealthFactor: number;
  /** Reject if the configured slippage assumption exceeds this. */
  maxSlippageBps: number;
  /**
   * Removed bonus floor (loose-profit rule, Chenzo, 2027-01-02). Must be 0:
   * no minimum bonus may refuse a trade whose net after gas and swap cost is
   * above zero. Any positive value is refused at policy load.
   */
  minBonusBps: number;
  /** Reject a trade whose estimated gas cost, in USD, exceeds this. */
  maxGasUsd: number;
  /** Starting share of the profit headroom the keeper may spend on the tip. */
  tipShareBps: number;
  /** Ceiling on that share after lost-race escalation. */
  maxTipShareBps: number;
  /** Share added for each consecutive lost race. */
  tipEscalationStepBps: number;
  /** Reject a flash-loan fee above this, in bps of the borrowed amount. */
  maxFlashFeeBps: number;
  /** Treat an unverifiable payout as an execution fault (can halt the keeper). */
  requirePayoutVerification: boolean;
  /**
   * Refuse any borrower on the OFAC designated-address list. Fail-closed: with
   * this on and no list loaded, every opportunity is refused.
   */
  blockSanctionedBorrowers: boolean;
  /** Consecutive execution failures before the keeper halts. */
  maxConsecutiveFailures: number;
  /** Minimum spacing between live sends. */
  cooldownMs: number;
  /** Empty = any asset the pool exposes. */
  allowedDebtAssets: Address[];
  allowedCollateralAssets: Address[];
  /** Live mode must use flash funding (no working capital in the hot wallet). */
  requireFlashFunding: boolean;
  /**
   * Live mode must sign as the operator, not the immutable owner, and the two
   * roles must be different addresses. Enforced at startup, not just preflight.
   */
  requireOperatorSeparation: boolean;
}

/** Survives restarts, so a crash loop cannot reset the daily cap. */
export interface PolicyState {
  day: string;
  repaidUsdToday: number;
  /** Worst-case gas charged by sends today, in USD. Survives restarts like the repay budget. */
  gasUsdToday: number;
  consecutiveFailures: number;
  /** Lost races: another keeper got there first. Never halts the keeper. */
  raceLosses: number;
  lastSendAt: number;
  halted: boolean;
  haltReason?: string;
}

export type FundingMode = 'flash' | 'direct';

export interface Decision {
  allowed: boolean;
  reason?: string;
  /**
   * Stable identifier for the rule that decided. Log throttling keys on this
   * rather than `reason`, because the reason interpolates values that change on
   * every read (health factor, gas price).
   */
  rule?: string;
}

export interface PolicyContext {
  gwei: number;
  now: number;
  funding: FundingMode;
  /** Dry runs cannot sign, so rules about capital and funding are not applied. */
  dryRun: boolean;
  /** Present only when a sanctions list was loaded; `undefined` fails closed. */
  sanctioned?: (address: Address) => boolean;
}

export const STATE_PATH = process.env.POLICY_STATE_FILE ?? 'state/policy-state.json';
export const AUDIT_PATH = process.env.AUDIT_LOG ?? 'logs/audit.jsonl';
const KILL_SWITCH = process.env.KILL_SWITCH_FILE ?? 'STOP';

export function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

function readNumber(source: Record<string, unknown>, key: string, min: number, max: number): number {
  const raw = source[key];
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    throw new Error(`policy.${key} must be a number`);
  }
  if (raw < min || raw > max) throw new Error(`policy.${key} must be between ${min} and ${max}`);
  return raw;
}

function readAddresses(source: Record<string, unknown>, key: string): Address[] {
  const raw = source[key];
  if (!Array.isArray(raw)) throw new Error(`policy.${key} must be an array of addresses`);
  return raw.map((value) => {
    if (typeof value !== 'string' || !isAddress(value, { strict: false })) {
      throw new Error(`policy.${key} contains an invalid address: ${String(value)}`);
    }
    return getAddress(value.toLowerCase());
  });
}

/** Loads and validates policy.json. Any gap is fatal: a money system must not guess. */
export function loadPolicy(file = process.env.POLICY_FILE ?? 'policy.json'): Policy {
  if (!existsSync(file)) throw new Error(`policy file not found: ${file}`);
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (parsed === null || typeof parsed !== 'object') throw new Error('policy file must contain a JSON object');
  const source = parsed as Record<string, unknown>;

  const policy: Policy = {
    version: readNumber(source, 'version', 1, 1000),
    maxDebtToCoverUsd: readNumber(source, 'maxDebtToCoverUsd', 1, 1e9),
    maxDailyRepayUsd: readNumber(source, 'maxDailyRepayUsd', 1, 1e9),
    maxDailyGasUsd: readNumber(source, 'maxDailyGasUsd', 1, 1e9),
    minProfitOverGasUsd: readNumber(source, 'minProfitOverGasUsd', 0, 1e9),
    maxGasPriceGwei: readNumber(source, 'maxGasPriceGwei', 0.0001, 1000),
    maxPriorityFeeGwei: readNumber(source, 'maxPriorityFeeGwei', 0, 1000),
    maxHealthFactor: readNumber(source, 'maxHealthFactor', 0.5, 1),
    minHealthFactor: readNumber(source, 'minHealthFactor', 0.5, 1),
    maxSlippageBps: readNumber(source, 'maxSlippageBps', 0, 5000),
    minBonusBps: readNumber(source, 'minBonusBps', 0, 10_000),
    maxGasUsd: readNumber(source, 'maxGasUsd', 0, 1_000_000),
    tipShareBps: readNumber(source, 'tipShareBps', 0, 10_000),
    maxTipShareBps: readNumber(source, 'maxTipShareBps', 0, 10_000),
    tipEscalationStepBps: readNumber(source, 'tipEscalationStepBps', 0, 10_000),
    maxFlashFeeBps: readNumber(source, 'maxFlashFeeBps', 0, 1000),
    requirePayoutVerification: source.requirePayoutVerification === true,
    blockSanctionedBorrowers: source.blockSanctionedBorrowers === true,
    maxConsecutiveFailures: readNumber(source, 'maxConsecutiveFailures', 1, 100),
    cooldownMs: readNumber(source, 'cooldownMs', 0, 3_600_000),
    allowedDebtAssets: readAddresses(source, 'allowedDebtAssets'),
    allowedCollateralAssets: readAddresses(source, 'allowedCollateralAssets'),
    requireFlashFunding: source.requireFlashFunding === true,
    requireOperatorSeparation: source.requireOperatorSeparation === true,
    maxSliceWethUnits: readNumber(source, 'maxSliceWethUnits', 1, 1_000_000),
    maxSliceWeethUnits: readNumber(source, 'maxSliceWeethUnits', 1, 1_000_000),
    maxSliceDefaultUnits: readNumber(source, 'maxSliceDefaultUnits', 1, 1_000_000),
    bundleAboveNetUsd: readNumber(source, 'bundleAboveNetUsd', 0, 1e9),
  };

  /**
   * The caps an operator has to change most often, overridable from the
   * environment so the phone can raise one without editing a JSON file on it.
   * `policy.json` stays the record of the value; the environment wins when set,
   * and an unparseable override is fatal rather than silently ignored.
   */
  const capFromEnv = (name: string, current: number, min: number): number => {
    const raw = process.env[name]?.trim();
    if (raw === undefined || raw === '') return current;
    const value = Number(raw);
    if (!Number.isFinite(value) || value < min) {
      throw new Error(`${name} must be a number of at least ${min}, got "${raw}"`);
    }
    return value;
  };
  policy.maxDebtToCoverUsd = capFromEnv('MAX_DEBT_TO_COVER_USD', policy.maxDebtToCoverUsd, 1);
  policy.maxDailyRepayUsd = capFromEnv('MAX_DAILY_REPAY_USD', policy.maxDailyRepayUsd, 1);
  policy.maxDailyGasUsd = capFromEnv('MAX_DAILY_GAS_USD', policy.maxDailyGasUsd, 1);
  policy.minProfitOverGasUsd = capFromEnv(
    'MIN_PROFIT_OVER_GAS_USD',
    policy.minProfitOverGasUsd,
    0,
  );
  // m321 (Chenzo, 2026-12-23): remove the profit floor above the zero line.
  // Any positive margin would bring the removed floor back, so policy.json and
  // the env override may only give 0.
  if (policy.minProfitOverGasUsd !== 0) {
    throw new Error(
      'policy.minProfitOverGasUsd must be 0 (MIN_PROFIT_OVER_GAS_USD must be 0 or unset); a profit floor above zero is refused',
    );
  }
  // Loose-profit rule (Chenzo, 2027-01-02): any trade that nets above zero is
  // taken, so no bonus floor may refuse it. policy.minBonusBps must be 0.
  if (policy.minBonusBps !== 0) {
    throw new Error(
      'policy.minBonusBps must be 0; the loose-profit rule refuses a bonus floor that would stop a trade netting above zero',
    );
  }

  if (policy.maxDebtToCoverUsd > policy.maxDailyRepayUsd) {
    throw new Error('policy.maxDebtToCoverUsd cannot exceed policy.maxDailyRepayUsd');
  }
  if (policy.minHealthFactor > policy.maxHealthFactor) {
    throw new Error('policy.minHealthFactor cannot exceed policy.maxHealthFactor (that band would refuse every position)');
  }
  // A daily gas cap below one trade's cap would refuse every trade: at startup
  // that is a broken configuration, not a conservative one.
  if (policy.maxDailyGasUsd < policy.maxGasUsd) {
    throw new Error('policy.maxDailyGasUsd cannot be below policy.maxGasUsd (no single trade could ever pass)');
  }
  // A tip above the total per-gas ceiling could never be expressed as a valid
  // EIP-1559 transaction, so refuse the configuration instead of silently
  // clamping every bid at send time.
  if (policy.maxPriorityFeeGwei > policy.maxGasPriceGwei) {
    throw new Error('policy.maxPriorityFeeGwei cannot exceed policy.maxGasPriceGwei');
  }
  // Escalation must be allowed to raise the share, and neither may exceed 100%
  // of the headroom: past that, the tip would eat the profit floor.
  if (policy.tipShareBps > policy.maxTipShareBps) {
    throw new Error('policy.tipShareBps cannot exceed policy.maxTipShareBps');
  }
  if (policy.maxTipShareBps > 10_000) {
    throw new Error('policy.maxTipShareBps cannot exceed 10000 (100% of the profit headroom)');
  }
  return policy;
}

/** Short fingerprint so audit lines show which policy was in force. */
export function policyDigest(policy: Policy): string {
  return createHash('sha256').update(JSON.stringify(policy)).digest('hex').slice(0, 12);
}

export function freshState(now = Date.now()): PolicyState {
  return {
    day: utcDay(now),
    repaidUsdToday: 0,
    gasUsdToday: 0,
    consecutiveFailures: 0,
    raceLosses: 0,
    lastSendAt: 0,
    halted: false,
  };
}

export function loadState(file = STATE_PATH, now = Date.now()): PolicyState {
  if (!existsSync(file)) return freshState(now);
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (parsed === null || typeof parsed !== 'object') throw new Error(`policy state is not an object: ${file}`);
  const parsedState = parsed as PolicyState;
  // State files written before fields existed must still load: a restart is not
  // allowed to look like a fresh budget, but a missing counter is zero.
  const state: PolicyState = {
    ...parsedState,
    raceLosses: parsedState.raceLosses ?? 0,
    gasUsdToday: parsedState.gasUsdToday ?? 0,
  };

  // The daily counters are wall-clock scoped: a new UTC day starts a new budget.
  if (state.day !== utcDay(now)) {
    return { ...state, day: utcDay(now), repaidUsdToday: 0, gasUsdToday: 0 };
  }
  return state;
}

export function saveState(state: PolicyState, file = STATE_PATH): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`);
  renameSync(tmp, file);
}

/**
 * The single gate every live action passes through. Pure: it reads nothing and
 * writes nothing, so it can be tested directly and reasoned about in review.
 */
export function evaluate(policy: Policy, opp: Opportunity, state: PolicyState, ctx: PolicyContext): Decision {
  if (state.halted) {
    return {
      allowed: false,
      rule: 'halted',
      reason: `halted after repeated failures: ${state.haltReason ?? 'unknown'}`,
    };
  }

  // Screening comes before anything else: a sanctioned borrower is refused even
  // in a dry run, so the decision is never only discovered at send time.
  if (policy.blockSanctionedBorrowers) {
    if (ctx.sanctioned === undefined) {
      return {
        allowed: false,
        rule: 'sanctionsUnavailable',
        reason: 'policy.blockSanctionedBorrowers is on but no sanctions list was loaded',
      };
    }
    if (ctx.sanctioned(opp.user)) {
      return {
        allowed: false,
        rule: 'sanctionedBorrower',
        reason: `${opp.user} is on the OFAC designated-address list`,
      };
    }
  }

  if (!ctx.dryRun && policy.requireFlashFunding && ctx.funding === 'direct') {
    return {
      allowed: false,
      rule: 'requireFlashFunding',
      reason: 'policy requires flash funding, but FLASH_LIQUIDATOR is not configured',
    };
  }

  // An unaffordable position is a configuration limit, not an execution failure.
  // Rejecting it here keeps it out of the send path, so it can never trip the
  // consecutive-failure breaker and halt the keeper.
  if (!ctx.dryRun && ctx.funding === 'direct' && !opp.affordable) {
    return {
      allowed: false,
      rule: 'unaffordableDirect',
      reason: `wallet holds no ${opp.debtAsset.symbol} to repay ${opp.debtToCoverUsd.toFixed(2)} USD; direct funding needs the debt asset`,
    };
  }

  if (policy.allowedDebtAssets.length > 0 && !policy.allowedDebtAssets.includes(opp.debtAsset.address)) {
    return { allowed: false, rule: 'debtAssetNotAllowed', reason: `debt asset ${opp.debtAsset.symbol} is not on the allowlist` };
  }
  if (
    policy.allowedCollateralAssets.length > 0 &&
    !policy.allowedCollateralAssets.includes(opp.collateralAsset.address)
  ) {
    return { allowed: false, rule: 'collateralNotAllowed', reason: `collateral ${opp.collateralAsset.symbol} is not on the allowlist` };
  }

  // A reading below the floor is treated as bad data before it is treated as an
  // opportunity. The alternative is a keeper that sizes a real liquidation from
  // a broken oracle read and loses the owner's money to it.
  if (opp.healthFactor < policy.minHealthFactor) {
    return {
      allowed: false,
      rule: 'minHealthFactor',
      reason: `health factor ${opp.healthFactor.toFixed(5)} below policy.minHealthFactor ${policy.minHealthFactor} — suspect reading, not an opportunity`,
    };
  }

  if (opp.healthFactor > policy.maxHealthFactor) {
    return {
      allowed: false,
      rule: 'maxHealthFactor',
      reason: `health factor ${opp.healthFactor.toFixed(5)} above policy.maxHealthFactor ${policy.maxHealthFactor}`,
    };
  }

  // Loose-profit rule (Chenzo, 2027-01-02): no bonus floor. A trade whose net
  // after gas and swap cost is above zero is taken whatever its bonus is.

  if (opp.gasUsd > policy.maxGasUsd) {
    return {
      allowed: false,
      rule: 'maxGasUsd',
      reason: `gas ${opp.gasUsd.toFixed(2)} USD above policy.maxGasUsd ${policy.maxGasUsd}`,
    };
  }

  if (opp.debtToCoverUsd > policy.maxDebtToCoverUsd) {
    return {
      allowed: false,
      rule: 'maxDebtToCoverUsd',
      reason: `repayment ${opp.debtToCoverUsd.toFixed(2)} USD above policy.maxDebtToCoverUsd ${policy.maxDebtToCoverUsd}`,
    };
  }

  if (state.repaidUsdToday + opp.debtToCoverUsd > policy.maxDailyRepayUsd) {
    return {
      allowed: false,
      rule: 'maxDailyRepayUsd',
      reason: `daily budget exhausted (${state.repaidUsdToday.toFixed(2)} + ${opp.debtToCoverUsd.toFixed(2)} > ${policy.maxDailyRepayUsd})`,
    };
  }

  // Gas is the one cost a losing streak keeps paying. This cap is separate from
  // the per-trade `maxGasUsd` so a loop cannot drain the day in small sends.
  if ((state.gasUsdToday ?? 0) + opp.gasUsd > policy.maxDailyGasUsd) {
    return {
      allowed: false,
      rule: 'maxDailyGasUsd',
      reason: `daily gas budget exhausted (${(state.gasUsdToday ?? 0).toFixed(2)} + ${opp.gasUsd.toFixed(2)} > ${policy.maxDailyGasUsd})`,
    };
  }

  // Zero line (m321, Chenzo, 2026-12-23): net after gas and swap cost must be
  // above zero. Zero or below is a failed attempt and is refused.
  const floor = profitFloorVerdict({
    netUsd: opp.netUsd,
    gasCostUsd: opp.gasUsd + (opp.l1FeeUsd ?? 0),
    minProfitOverGasUsd: policy.minProfitOverGasUsd,
  });
  if (!floor.ok) {
    return {
      allowed: false,
      rule: MIN_PROFIT_OVER_GAS_RULE,
      reason: floor.reason,
    };
  }

  if (ctx.gwei > policy.maxGasPriceGwei) {
    return {
      allowed: false,
      rule: 'maxGasPriceGwei',
      reason: `gas ${ctx.gwei.toFixed(5)} gwei above policy.maxGasPriceGwei ${policy.maxGasPriceGwei}`,
    };
  }

  const slippageBps = opp.debtToCoverUsd > 0 ? (opp.slippageUsd / opp.debtToCoverUsd) * 10_000 : 0;
  if (slippageBps > policy.maxSlippageBps) {
    return {
      allowed: false,
      rule: 'maxSlippageBps',
      reason: `slippage ${slippageBps.toFixed(1)} bps above policy.maxSlippageBps ${policy.maxSlippageBps}`,
    };
  }

  if (ctx.now - state.lastSendAt < policy.cooldownMs) {
    const remaining = policy.cooldownMs - (ctx.now - state.lastSendAt);
    return { allowed: false, rule: 'cooldownMs', reason: `cooldown active for another ${remaining}ms` };
  }

  return { allowed: true };
}

export function recordSend(state: PolicyState, opp: Opportunity, now: number, gasUsd = opp.gasUsd): PolicyState {
  return {
    ...state,
    repaidUsdToday: state.repaidUsdToday + opp.debtToCoverUsd,
    gasUsdToday: (state.gasUsdToday ?? 0) + gasUsd,
    lastSendAt: now,
  };
}

export function recordSuccess(state: PolicyState): PolicyState {
  return { ...state, consecutiveFailures: 0 };
}

/**
 * A lost race is not a fault: another keeper liquidated first, or the borrower
 * repaid. It is counted for visibility and never reaches the failure breaker,
 * because three lost races in a busy block must not stop a working keeper.
 */
export function recordRaceLoss(state: PolicyState): PolicyState {
  return { ...state, raceLosses: (state.raceLosses ?? 0) + 1 };
}

export function recordFailure(policy: Policy, state: PolicyState): PolicyState {
  const consecutiveFailures = state.consecutiveFailures + 1;
  if (consecutiveFailures >= policy.maxConsecutiveFailures) {
    return {
      ...state,
      consecutiveFailures,
      halted: true,
      haltReason: `${consecutiveFailures} consecutive execution failures`,
    };
  }
  return { ...state, consecutiveFailures };
}

/** Genesis link: the `prev` of the first audit line. */
const AUDIT_GENESIS = '0'.repeat(64);

export interface AuditCheck {
  ok: boolean;
  lines: number;
  /**
   * The file does not exist. An absent chain verifies vacuously, so this is
   * reported separately: a fresh checkout has nothing to verify yet, but a host
   * that should have a trail must be able to treat its absence as a failure.
   */
  missing?: boolean;
  reason?: string;
}

/**
 * One audit line's hash: sequence, timestamp, previous hash, and the event.
 *
 * The event is serialized separately and explicitly so adding a field to an
 * event never silently changes the digest of the fields around it.
 */
function auditDigest(input: {
  seq: number;
  ts: string;
  prev: string;
  event: Record<string, unknown>;
}): string {
  return createHash('sha256')
    .update(`${input.seq}|${input.ts}|${input.prev}|${JSON.stringify(input.event)}`)
    .digest('hex');
}

/** The last line's seq and hash, or the genesis link. */
function auditHead(file: string): { seq: number; hash: string } {
  if (!existsSync(file)) return { seq: 0, hash: AUDIT_GENESIS };
  const lines = readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '');
  const last = lines[lines.length - 1];
  if (last === undefined) return { seq: 0, hash: AUDIT_GENESIS };

  let parsed: { seq?: unknown; hash?: unknown };
  try {
    parsed = JSON.parse(last) as { seq?: unknown; hash?: unknown };
  } catch {
    throw new Error(
      `audit log ${file} ends with a line that is not JSON; refusing to append to a chain it cannot continue`,
    );
  }
  if (typeof parsed.seq !== 'number' || typeof parsed.hash !== 'string') {
    throw new Error(`audit log ${file} ends with a line that has no seq/hash; refusing to append`);
  }
  return { seq: parsed.seq, hash: parsed.hash };
}

/**
 * Append-only audit trail, hash-chained.
 *
 * Every line carries `seq`, `prev` (the previous line's hash) and `hash` (the
 * digest of seq, ts, prev and the event). Deleting a line, reordering lines or
 * editing any field breaks the chain, so `verifyAuditChain` can prove the file
 * is the one that was written rather than a plausible reconstruction. A failure
 * to write is itself a fatal error: silence in this file is treated as a fault.
 */
/**
 * A copy of an audit event that is safe to keep forever.
 *
 * The chain outlives the process and leaves the host, so a string in an event is
 * redacted before it is hashed and written. Redacting before hashing keeps
 * `verifyAuditChain` valid for every new line; the hash of a line is the hash of
 * what the file actually contains. Bigints become strings, because a bigint event
 * would otherwise throw inside `JSON.stringify` while the keeper is failing.
 */
function redactEvent(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return redactSecrets(value);
  if (typeof value === 'bigint') return value.toString();
  if (Array.isArray(value)) return value.map((item) => redactEvent(item, depth + 1));
  if (value !== null && typeof value === 'object') {
    if (depth >= 6) return '[deep]';
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) out[key] = redactEvent(item, depth + 1);
    return out;
  }
  return value;
}

export function appendAudit(event: Record<string, unknown>, file = AUDIT_PATH, ts = new Date().toISOString()): void {
  mkdirSync(dirname(file), { recursive: true });
  const head = auditHead(file);
  const seq = head.seq + 1;
  const clean = redactEvent(event) as Record<string, unknown>;
  const hash = auditDigest({ seq, ts, prev: head.hash, event: clean });
  appendFileSync(file, `${JSON.stringify({ seq, ts, prev: head.hash, ...clean, hash })}\n`);
}

/**
 * Recomputes the whole chain. Returns the first broken line, not just a boolean,
 * because "the audit log is untrustworthy from line 41" is the actionable fact.
 */
/**
 * Seals an audit file written before the hash chain existed.
 *
 * The old lines cannot be retroactively chained without rewriting history, which
 * is exactly what an audit trail must never do. Instead the file is renamed to a
 * timestamped copy, its SHA-256 is written as the first line of a new chain, and
 * the chain then continues. Nothing is deleted and the old file's exact bytes
 * are anchored by a digest that any verifier can recompute.
 *
 * Returns undefined when there is nothing to seal (no file, or already chained).
 */
export function sealLegacyAudit(file = AUDIT_PATH): { moved: string; digest: string; lines: number } | undefined {
  if (!existsSync(file)) return undefined;
  const text = readFileSync(file, 'utf8');
  if (text.trim() === '') return undefined;

  const lines = text.split('\n').filter((line) => line.trim() !== '');
  const last = lines[lines.length - 1];
  let alreadyChained = false;
  try {
    const parsed = JSON.parse(last ?? '') as { seq?: unknown; hash?: unknown };
    alreadyChained = typeof parsed.seq === 'number' && typeof parsed.hash === 'string';
  } catch (err) {
    alreadyChained = false;
    log.warn(
      `audit chain: the last line of ${file} is not a chain record (${err instanceof Error ? err.message.split('\n')[0] : String(err)}); sealing the legacy log whole (${lines.length} line(s))`,
    );
  }
  if (alreadyChained) return undefined;

  const digest = createHash('sha256').update(text).digest('hex');
  const moved = `${file}.legacy-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  renameSync(file, moved);

  appendAudit(
    { event: 'chain-start', legacyFile: moved, legacyDigest: digest, legacyLines: lines.length },
    file,
  );

  return { moved, digest, lines: lines.length };
}

/**
 * Repairs a broken chain by sealing it whole, never by editing or deleting a
 * line. The broken file is renamed, its exact bytes are anchored by SHA-256 in
 * a new chain-start line, and the new chain verifies from sequence 1.
 *
 * Returns undefined when the file is missing, empty, or already verifies.
 */
export function repairAuditChain(
  file = AUDIT_PATH,
): { moved: string; digest: string; lines: number; reason: string } | undefined {
  if (!existsSync(file)) return undefined;
  const text = readFileSync(file, 'utf8');
  if (text.trim() === '') return undefined;
  const check = verifyAuditChain(file);
  if (check.ok) return undefined;

  const lines = text.split('\n').filter((line) => line.trim() !== '').length;
  const digest = createHash('sha256').update(text).digest('hex');
  const reason = check.reason ?? 'unknown audit chain failure';
  const moved = `${file}.broken-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  renameSync(file, moved);

  appendAudit(
    {
      event: 'chain-start',
      repairedFile: moved,
      repairedDigest: digest,
      repairedLines: lines,
      brokenReason: reason,
    },
    file,
  );

  return { moved, digest, lines, reason };
}

export function verifyAuditChain(file = AUDIT_PATH): AuditCheck {
  if (!existsSync(file)) return { ok: true, lines: 0, missing: true };

  let expectedSeq = 1;
  let prev = AUDIT_GENESIS;
  let lines = 0;

  for (const [index, rawLine] of readFileSync(file, 'utf8').split('\n').entries()) {
    const line = rawLine.trim();
    if (line === '') continue;
    lines += 1;

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(line) as Record<string, unknown>;
    } catch {
      return { ok: false, lines, reason: `line ${index + 1} is not JSON` };
    }

    const { seq, ts, prev: link, hash, ...event } = parsed;
    if (seq !== expectedSeq) {
      return { ok: false, lines, reason: `line ${index + 1} has seq ${String(seq)}, expected ${expectedSeq}` };
    }
    if (link !== prev) {
      return { ok: false, lines, reason: `line ${index + 1} does not link to the previous hash` };
    }
    if (typeof ts !== 'string' || typeof hash !== 'string') {
      return { ok: false, lines, reason: `line ${index + 1} is missing ts or hash` };
    }

    const digest = auditDigest({ seq: expectedSeq, ts, prev, event });
    if (digest !== hash) {
      return { ok: false, lines, reason: `line ${index + 1} was modified after it was written` };
    }

    prev = hash;
    expectedSeq += 1;
  }

  return { ok: true, lines };
}

export function killSwitchEngaged(file = KILL_SWITCH): boolean {
  return existsSync(file);
}
