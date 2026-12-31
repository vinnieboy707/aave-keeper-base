// PURPOSE: Spend caps, enforced where a transaction is built rather than only where it.
/**
 * Spend caps, enforced where a transaction is built rather than only where it
 * is chosen.
 *
 * `evaluate()` in `src/policy.ts` decides whether an *opportunity* is worth
 * acting on. That is a different question from whether a *transaction* may be
 * signed: a pre-signed payload is built from one read and broadcast against
 * another, and a caller that skipped `evaluate` (a script, a future code path, a
 * test) would otherwise be able to sign an amount no policy allowed.
 *
 * So the limits are checked a second time at the signing boundary, against the
 * same numbers in `policy.json`, and the two kinds of cap are deliberately
 * different:
 *
 * - **Per-transaction** (`maxDebtToCoverUsd`, `maxGasUsd`) may be exceeded by an
 *   explicit `override: true`. It is an operator decision, it is visible in the
 *   type of every call that carries it, and the caller records it.
 * - **Per-day** (`maxDailyRepayUsd`, `maxDailyGasUsd`) can never be overridden
 *   here. A day's budget is a commitment about how much this keeper may put at
 *   risk in total; an escape hatch on it would be an escape hatch on the only
 *   limit that survives a loop.
 *
 * An override is never implicit: there is no environment variable, no default
 * and no truthy coercion. `override` is `true` or absent.
 */
import type { Opportunity } from './market.js';
import type { Policy, PolicyState } from './policy.js';

export interface SpendProposal {
  /** Debt repayment this transaction would make, in USD. */
  debtUsd: number;
  /** Worst-case gas this transaction can burn, in USD. */
  gasUsd: number;
}

export type CapVerdict =
  | { ok: true }
  | {
      ok: false;
      rule: string;
      reason: string;
      /** Whether an explicit override would have changed the answer. */
      overridable: boolean;
    };

/** What a signing path must know to authorise a movement. */
export interface SigningAuthority {
  policy: Policy;
  state: PolicyState;
  /** Explicit, per-transaction only. Never lifts a daily cap. */
  override?: boolean;
}

export class CapRefusal extends Error {
  readonly rule: string;

  constructor(rule: string, reason: string) {
    super(reason);
    this.name = 'CapRefusal';
    this.rule = rule;
  }
}

const usd = (value: number): string => `$${value.toFixed(2)}`;

/**
 * The one cap decision. Pure: it reads the policy and the state it is given and
 * nothing else, so a test can pin every branch without a clock or a network.
 */
export function checkCaps(
  policy: Policy,
  spend: SpendProposal,
  state: PolicyState,
  override = false,
): CapVerdict {
  // A NaN or a negative amount is not "small": it would compare false against
  // every ceiling and pass. Refuse it before any comparison.
  for (const [name, value] of [
    ['debtUsd', spend.debtUsd],
    ['gasUsd', spend.gasUsd],
  ] as const) {
    if (!Number.isFinite(value) || value < 0) {
      return {
        ok: false,
        rule: 'invalidProposal',
        reason: `proposal ${name} must be a finite, non-negative USD amount, got ${String(value)}`,
        overridable: false,
      };
    }
  }

  if (spend.debtUsd > policy.maxDebtToCoverUsd && !override) {
    return {
      ok: false,
      rule: 'maxDebtToCoverUsd',
      reason: `repayment ${usd(spend.debtUsd)} above policy.maxDebtToCoverUsd ${usd(policy.maxDebtToCoverUsd)} — pass an explicit override to sign it`,
      overridable: true,
    };
  }

  if (spend.gasUsd > policy.maxGasUsd && !override) {
    return {
      ok: false,
      rule: 'maxGasUsd',
      reason: `worst-case gas ${usd(spend.gasUsd)} above policy.maxGasUsd ${usd(policy.maxGasUsd)} — pass an explicit override to sign it`,
      overridable: true,
    };
  }

  // Daily caps are checked last and are never overridable: an override exists to
  // authorise one unusually large trade, not to lift the day's total.
  if (state.repaidUsdToday + spend.debtUsd > policy.maxDailyRepayUsd) {
    return {
      ok: false,
      rule: 'maxDailyRepayUsd',
      reason: `daily repayment budget would be exceeded (${usd(state.repaidUsdToday)} already sent + ${usd(spend.debtUsd)} > ${usd(policy.maxDailyRepayUsd)}); no override lifts a daily cap`,
      overridable: false,
    };
  }

  if ((state.gasUsdToday ?? 0) + spend.gasUsd > policy.maxDailyGasUsd) {
    return {
      ok: false,
      rule: 'maxDailyGasUsd',
      reason: `daily gas budget would be exceeded (${usd(state.gasUsdToday ?? 0)} already charged + ${usd(spend.gasUsd)} > ${usd(policy.maxDailyGasUsd)}); no override lifts a daily cap`,
      overridable: false,
    };
  }

  return { ok: true };
}

/**
 * A liquidation that has passed the cap gate, and the authority that let it.
 *
 * `signLiquidation` accepts this type and nothing else, so a signed liquidation
 * cannot exist without `authorizedLiquidation` having run: the constraint is the
 * parameter type, not a convention or a comment.
 */
export interface AuthorizedLiquidation {
  readonly opportunity: Opportunity;
  readonly authority: SigningAuthority;
}

/**
 * The only constructor of an `AuthorizedLiquidation`. It is the cap gate, and it
 * runs before the calldata is built rather than after it is signed.
 */
export function authorizedLiquidation(
  authority: SigningAuthority,
  opp: Opportunity,
): AuthorizedLiquidation {
  requireCaps(authority.policy, { debtUsd: opp.debtToCoverUsd, gasUsd: opp.gasUsd }, authority.state, authority.override);
  return { opportunity: opp, authority };
}

/** `checkCaps` as a throw, for a path that has nothing useful to do with a refusal. */
export function requireCaps(
  policy: Policy,
  spend: SpendProposal,
  state: PolicyState,
  override = false,
): void {
  const verdict = checkCaps(policy, spend, state, override);
  if (!verdict.ok) throw new CapRefusal(verdict.rule, verdict.reason);
}
