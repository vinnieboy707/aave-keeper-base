// PURPOSE: The contest policy: what we are willing to pay to win a liquidation, and when.
/**
 * The contest policy: what we are willing to pay to win a liquidation, and when
 * we stop paying.
 *
 * This module exists because "win every contested liquidation" is not a policy,
 * it is a wish. A liquidation is a race between transactions for the same block
 * against bots the keeper cannot see, on a sequencer whose mempool is private.
 * What can be decided in advance, and is decided here:
 *
 * 1. **The fee we will pay**, bounded by the profit floor and the policy cap.
 *    A bid is never allowed to spend the money the trade exists to make.
 * 2. **The ladder**: one escalation step per confirmed lost race, capped, so a
 *    keeper that keeps losing raises its bid instead of repeating itself.
 * 3. **The stop**: after `MAX_CHASE_ATTEMPTS` confirmed races on the same
 *    position, we stop chasing it. Every further attempt is a transaction that
 *    lands second and pays gas for nothing — a competitor with private orderflow
 *    will win those regardless of our tip.
 * 4. **The latency budget**: the sum of the stages on the send path, compared
 *    against a Base block. A keeper that needs two blocks has already lost.
 *
 * The numbers below are targets set by policy, not measurements. They are
 * checked against the configured values (`npm run timeline -- --check`), so a
 * configuration that cannot meet the budget fails the gate instead of quietly
 * making the keeper slow.
 */
import { escalatedShareBps, tipFromShare } from './gas-bid.js';
import type { Policy } from './policy.js';
import { profitFloorVerdict } from './profit-floor.js';

/** Base produces a block every 2 seconds. A send that misses this is a block late. */
export const BASE_BLOCK_MS = 2_000;

/**
 * Target milliseconds per stage of the send path, in execution order. Each is a
 * ceiling on what that stage may cost, not a promise about what it does cost.
 */
export const LATENCY_BUDGET = {
  detect: { targetMs: 200, what: 'hot watchlist tick finds the position', knob: 'POLL_MS', maxKnob: 250 },
  account: { targetMs: 90, what: 'one accountData read', knob: undefined, maxKnob: undefined },
  assess: { targetMs: 170, what: 'one Multicall3 reserve scan', knob: undefined, maxKnob: undefined },
  decide: { targetMs: 5, what: 'policy evaluate, in memory', knob: undefined, maxKnob: undefined },
  bid: { targetMs: 130, what: 'base fee and ETH price, two reads', knob: undefined, maxKnob: undefined },
  sign: { targetMs: 120, what: 'local signature, no chain probe', knob: 'ARM_TTL_MS', maxKnob: 5_000 },
  broadcast: { targetMs: 90, what: 'eth_sendRawTransaction', knob: undefined, maxKnob: undefined },
} as const;

export type Stage = keyof typeof LATENCY_BUDGET;

/** Stage order. The array is the law; `budgetVerdict` reports it in this order. */
export const STAGE_ORDER: readonly Stage[] = ['detect', 'account', 'assess', 'decide', 'bid', 'sign', 'broadcast'];

export interface BudgetVerdict {
  ok: boolean;
  totalMs: number;
  headroomMs: number;
  blockMs: number;
  /** Stages whose configured knob exceeds the target. */
  breaches: { stage: Stage; knob: string; configured: number; max: number }[];
  reason: string;
}

/**
 * Total of the per-stage targets, plus any configured knob that breaks them.
 * A breach is reported with the knob and the number, because "too slow" is not
 * something an operator can act on.
 */
export function budgetVerdict(
  config: { pollMs: number; armTtlMs: number },
  blockMs: number = BASE_BLOCK_MS,
): BudgetVerdict {
  const totalMs = STAGE_ORDER.reduce((sum, stage) => sum + LATENCY_BUDGET[stage].targetMs, 0);
  const breaches: BudgetVerdict['breaches'] = [];
  const detect = LATENCY_BUDGET.detect;
  if (config.pollMs > detect.maxKnob) {
    breaches.push({ stage: 'detect', knob: 'POLL_MS', configured: config.pollMs, max: detect.maxKnob });
  }
  const sign = LATENCY_BUDGET.sign;
  if (config.armTtlMs > sign.maxKnob) {
    breaches.push({ stage: 'sign', knob: 'ARM_TTL_MS', configured: config.armTtlMs, max: sign.maxKnob });
  }
  const headroomMs = blockMs - totalMs;
  if (breaches.length > 0) {
    const first = breaches[0];
    return {
      ok: false,
      totalMs,
      headroomMs,
      blockMs,
      breaches,
      reason:
        first === undefined
          ? 'a configured knob breaks the latency budget'
          : `${first.knob}=${first.configured} exceeds ${first.max} for stage ${first.stage}`,
    };
  }
  if (headroomMs < 0) {
    return {
      ok: false,
      totalMs,
      headroomMs,
      blockMs,
      breaches,
      reason: `the send path budgets ${totalMs}ms against a ${blockMs}ms block: every send lands a block late`,
    };
  }
  return {
    ok: true,
    totalMs,
    headroomMs,
    blockMs,
    breaches,
    reason: `budget ${totalMs}ms inside a ${blockMs}ms block leaves ${headroomMs}ms of headroom`,
  };
}

/**
 * How many confirmed races on one position before we stop chasing it. A race
 * loss is only counted when the position is still liquidatable afterwards, so
 * this cannot be tripped by an unreadable RPC. Two is deliberate: the second
 * attempt is the escalation, the third would be a donation.
 */
export const MAX_CHASE_ATTEMPTS = 2;

export interface ContestInput {
  /** True when a signed payload for this position is already in hand. */
  armed: boolean;
  /** Net after gas, the L1 fee and slippage, in USD. */
  netUsd: number;
  /** Gas cost the trade paid, in USD, including L1 when present. */
  gasCostUsd: number;
  /** Required net over gas in USD: policy.minProfitOverGasUsd. */
  minProfitOverGasUsd: number;
  /** Consecutive confirmed race losses across the keeper: drives the ladder. */
  raceLosses: number;
  /**
   * Confirmed races on this one position: drives the stop. Separate, because a
   * keeper that lost two races elsewhere has no reason to abandon this position.
   */
  chaseAttempts?: number;
}

export interface ContestPlan {
  pursue: boolean;
  /** `broadcast` is one call; `simulate` pays for a simulation and a signature. */
  stage: 'broadcast' | 'simulate' | 'abandon';
  shareBps: number;
  reason: string;
}

/**
 * The decision to contest, and how. Pure: same inputs, same answer, which is
 * what lets the tests pin the ladder and the stop.
 */
export function contestPlan(policy: Policy, input: ContestInput): ContestPlan {
  const floor = profitFloorVerdict({
    netUsd: input.netUsd,
    gasCostUsd: input.gasCostUsd,
    minProfitOverGasUsd: input.minProfitOverGasUsd,
  });
  if (!floor.ok) {
    return {
      pursue: false,
      stage: 'abandon',
      shareBps: 0,
      reason: `net ${input.netUsd.toFixed(2)} USD does not clear the profit floor $${floor.floorUsd.toFixed(2)} (${floor.reason})`,
    };
  }
  const attempts = input.chaseAttempts ?? input.raceLosses;
  if (attempts >= MAX_CHASE_ATTEMPTS) {
    return {
      pursue: false,
      stage: 'abandon',
      shareBps: 0,
      reason: `${attempts} confirmed race losses on this position; a faster orderflow owns it`,
    };
  }
  const shareBps = escalatedShareBps(
    policy.tipShareBps,
    policy.tipEscalationStepBps,
    input.raceLosses,
    policy.maxTipShareBps,
  );
  return {
    pursue: true,
    stage: input.armed ? 'broadcast' : 'simulate',
    shareBps,
    reason: input.armed
      ? `broadcast an armed payload, bidding ${shareBps} bps of the headroom`
      : `simulate then sign, bidding ${shareBps} bps of the headroom`,
  };
}

export interface TipPlan {
  /** The tip to offer: the larger of the ladder share and the operator floor. */
  desiredTipWei: bigint;
  shareBps: number;
  stage: ContestPlan['stage'];
  pursue: boolean;
  reason: string;
}

/**
 * Turns the contest plan into the tip handed to `computeFeeBid`. The operator's
 * configured tip is a floor, never a ceiling: a fat opportunity may bid above
 * it, and the policy cap in `computeFeeBid` still applies.
 */
export function contestTip(
  policy: Policy,
  input: ContestInput & { gasLimit: bigint; ethUsd: number; operatorTipWei: bigint },
): TipPlan {
  const plan = contestPlan(policy, input);
  if (!plan.pursue) {
    return { desiredTipWei: 0n, shareBps: plan.shareBps, stage: plan.stage, pursue: false, reason: plan.reason };
  }
  const shared = tipFromShare({
    netUsd: input.netUsd,
    minProfitOverGasUsd: input.minProfitOverGasUsd,
    gasLimit: input.gasLimit,
    ethUsd: input.ethUsd,
    shareBps: plan.shareBps,
  });
  return {
    desiredTipWei: shared > input.operatorTipWei ? shared : input.operatorTipWei,
    shareBps: plan.shareBps,
    stage: plan.stage,
    pursue: true,
    reason: plan.reason,
  };
}

