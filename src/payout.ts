// PURPOSE: Payout reconciliation.
/**
 * Payout reconciliation.
 *
 * A liquidation is not done when the transaction succeeds: the flash loan has to
 * be repaid in full inside that same transaction (Aave and Balancer both revert
 * otherwise), and the profit has to arrive in the owner's wallet. Both are
 * checked against the chain, not against the estimate:
 *
 *  - the `Liquidated` event carries numbers the contract measured while the
 *    transaction ran — debt actually covered, collateral seized, flash fee,
 *    profit paid;
 *  - the owner's debt-asset balance is read before the send and again after the
 *    receipt, and the increase must cover the profit the event reports.
 *
 * `verifyPayout` is pure so every rule can be tested directly.
 */
import { decodeEventLog, type Address, type Hex } from 'viem';
import { flashLiquidatorAbi } from './abi.js';

export interface Payout {
  user: Address;
  debtAsset: Address;
  collateralAsset: Address;
  debtCovered: bigint;
  collateralSeized: bigint;
  flashFee: bigint;
  profit: bigint;
}

export interface RawLog {
  address: Address;
  data: Hex;
  topics: readonly Hex[];
}

/**
 * Finds the `Liquidated` event for this user and contract. Returns undefined when
 * the receipt does not contain one, which is itself a failed verification: a
 * successful flash send with no payout event means the payout cannot be proven.
 */
export function findPayout(logs: readonly RawLog[], contract: Address, user: Address): Payout | undefined {
  for (const log of logs) {
    if (log.address.toLowerCase() !== contract.toLowerCase()) continue;
    try {
      const decoded = decodeEventLog({
        abi: flashLiquidatorAbi,
        data: log.data,
        topics: [...log.topics] as [Hex, ...Hex[]],
      });
      if (decoded.eventName !== 'Liquidated') continue;
      const { args } = decoded;
      if (args.user.toLowerCase() !== user.toLowerCase()) continue;
      return {
        user: args.user,
        debtAsset: args.debtAsset,
        collateralAsset: args.collateralAsset,
        debtCovered: args.debtCovered,
        collateralSeized: args.collateralSeized,
        flashFee: args.flashFee,
        profit: args.profit,
      };
    // strict: a log that is not our payout event (another topic, or a shape we do not decode) is skipped; the caller reports "event missing" when no payout matches
    } catch {
      // Not one of our events (or a topic shape we do not know): skip it. The
      // "event missing" case is reported by the caller, not swallowed here.
      continue;
    }
  }
  return undefined;
}

export interface PayoutCheck {
  name: string;
  ok: boolean;
  detail: string;
}

export interface PayoutVerdict {
  ok: boolean;
  checks: PayoutCheck[];
  /** First failing check, for the log line and the audit trail. */
  reason?: string;
}

export interface VerifyPayoutInput {
  payout: Payout | undefined;
  /** What we asked Aave to cover. */
  requestedDebt: bigint;
  /** Profit floor the keeper expects, in debt-asset units. */
  minProfit: bigint;
  /** Owner's debt-asset balance before the send and after the receipt. */
  balanceBefore: bigint;
  balanceAfter: bigint;
  /** Profit from other confirmed transactions included in the same balance delta. */
  otherProfit?: bigint;
  maxFlashFeeBps: number;
  /** The address whose balance was read, when the caller knows it. */
  payee?: Address;
  /** The owner address the operator configured, when it is known. */
  expectedOwner?: Address;
}

/**
 * Checks that describe money the owner was owed, not how the protocol behaved.
 *
 * A shortfall is money already earned or already lost: the transaction is final,
 * so nothing can be undone and halting over it only forfeits the next
 * liquidation — three successful trades would end the run. A zero-cover receipt
 * is the same class: the transaction is final and no debt was covered, so it
 * alerts without tripping the breaker. A *structural* failure (no event, more
 * debt covered than was signed, a fee above the cap) means the receipt does not
 * describe the transaction we sent, which is a fault.
 */
const SHORTFALL_CHECKS = new Set(['debtCovered', 'paidToOwner', 'profitAboveMin']);

export interface PayoutOutcome {
  /** Always true when the verdict failed: a human has to see it either way. */
  alert: boolean;
  /** Whether this counts as an execution fault for the failure breaker. */
  fault: boolean;
  /** Names of the failing checks, for the log line and the audit record. */
  failed: string[];
  reason?: string;
}

/**
 * Decides what a failed verification means. Pure, so the rule that a shortfall
 * must not halt the keeper is tested directly rather than inferred from a log.
 */
export function payoutOutcome(verdict: PayoutVerdict): PayoutOutcome {
  if (verdict.ok) return { alert: false, fault: false, failed: [] };
  const failed = verdict.checks.filter((check) => !check.ok).map((check) => check.name);
  const structural = failed.filter((name) => !SHORTFALL_CHECKS.has(name));
  return { alert: true, fault: structural.length > 0, failed, reason: verdict.reason };
}

export function verifyPayout(input: VerifyPayoutInput): PayoutVerdict {
  const checks: PayoutCheck[] = [];

  const payout = input.payout;
  checks.push({
    name: 'event',
    ok: payout !== undefined,
    detail: payout === undefined ? 'no Liquidated event in the receipt' : 'Liquidated event found',
  });

  if (payout === undefined) {
    return { ok: false, checks, reason: 'no Liquidated event in the receipt' };
  }

  if (input.expectedOwner !== undefined) {
    const expected = input.expectedOwner.toLowerCase();
    const matches = input.payee !== undefined && input.payee.toLowerCase() === expected;
    checks.push({
      name: 'ownerIsExpected',
      ok: matches,
      detail: `payee ${input.payee ?? 'missing'} vs expected owner ${expected}`,
    });
  }

  checks.push({
    name: 'debtCovered',
    ok: payout.debtCovered > 0n,
    detail: `covered ${payout.debtCovered.toString()} of ${input.requestedDebt.toString()} requested`,
  });

  // Aave only caps down, so a covered amount above the request means the call
  // did something other than what was signed.
  checks.push({
    name: 'notOverRequested',
    ok: payout.debtCovered <= input.requestedDebt,
    detail: `requested ${input.requestedDebt.toString()}, covered ${payout.debtCovered.toString()}`,
  });

  const feeCap = (input.requestedDebt * BigInt(Math.max(0, Math.floor(input.maxFlashFeeBps)))) / 10_000n;
  checks.push({
    name: 'flashFee',
    ok: payout.flashFee <= feeCap,
    detail: `fee ${payout.flashFee.toString()} vs cap ${feeCap.toString()}`,
  });

  const profitAboveFloor = payout.profit >= input.minProfit;
  checks.push({
    name: 'profitAboveMin',
    ok: profitAboveFloor,
    detail: `profit ${payout.profit.toString()} vs minProfit ${input.minProfit.toString()}`,
  });

  const increase = input.balanceAfter > input.balanceBefore ? input.balanceAfter - input.balanceBefore : 0n;
  const otherProfit = input.otherProfit ?? 0n;
  const ownIncrease = increase > otherProfit ? increase - otherProfit : 0n;
  const paidOut = ownIncrease >= payout.profit;
  checks.push({
    name: 'paidToOwner',
    ok: paidOut,
    detail: `owner balance +${ownIncrease.toString()} (own delta after ${otherProfit.toString()} from other confirmed payouts) vs profit ${payout.profit.toString()}`,
  });

  const failed = checks.find((check) => !check.ok);
  return failed === undefined
    ? { ok: true, checks }
    : { ok: false, checks, reason: `${failed.name}: ${failed.detail}` };
}

/**
 * The profit the books may count. Profit counts only after the before-and-after
 * read of the owner wallet proves the gain is the owner's: a failed verdict, or
 * a receipt with no payout event, books zero.
 */
export function bookedProfit(payout: Payout | undefined, verdict: PayoutVerdict): bigint {
  if (!verdict.ok || payout === undefined) return 0n;
  return payout.profit;
}
