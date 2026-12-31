// PURPOSE: Rotating the operator role on the FlashLiquidator.
/**
 * Rotating the operator role on the FlashLiquidator.
 *
 * `setOperator(address)` is owner-only, and the contract refuses an operator that
 * is the owner (`BadRoles`) or the zero address. The operator can liquidate and
 * route the proceeds to the owner; it cannot move funds out. That is why the owner
 * key, not the operator key, performs the rotation, and why the new operator may
 * be an operator wallet or a contract that will sign later.
 *
 * The guards live here, apart from the reads and the send, so a test can prove
 * each one fires.
 */
import type { Address, Hex } from 'viem';

/** The address the contract will refuse: it is not an operator. */
export const ZERO_ADDRESS: Address = '0x0000000000000000000000000000000000000000';

export interface RotationInput {
  /** The operator the caller asked for. `undefined` when the flag was absent. */
  newOperator?: Address;
  /** `owner()` read from the contract. */
  owner: Address;
  /** The code at the new operator, when it is meant to be a contract. */
  newOperatorCode?: Hex;
  /** True when the caller says the new operator must be a deployed contract. */
  asContract?: boolean;
  /** The current `operator()`, for the message when nothing would change. */
  current?: Address;
}

/**
 * Every reason a rotation must not be sent, each naming the two values.
 *
 * Order matters for the operator's reading: a missing address first, then the
 * two addresses the contract itself refuses, then the code question.
 */
export function rotationRefusals(input: RotationInput): string[] {
  const refusals: string[] = [];
  if (input.newOperator === undefined) {
    refusals.push('refusing to sign: no --address was given, so there is no new operator. Nothing was signed.');
    return refusals;
  }
  if (input.newOperator.toLowerCase() === ZERO_ADDRESS) {
    refusals.push(
      'refusing to sign: the zero address is not an operator, so setOperator would revert. Give a real address. Nothing was signed.',
    );
  }
  if (input.newOperator.toLowerCase() === input.owner.toLowerCase()) {
    refusals.push(
      `refusing to sign: the new operator ${input.newOperator} is the owner ${input.owner}, and the contract reverts BadRoles. ` +
        'The owner and the operator must be different addresses. Nothing was signed.',
    );
  }
  if (input.asContract === true && (input.newOperatorCode === undefined || input.newOperatorCode === '0x')) {
    refusals.push(
      `refusing to sign: ${input.newOperator} has no code on this chain, but it was given as a contract operator. Nothing was signed.`,
    );
  }
  return refusals;
}

/** What the read back after the send must say, or the rotation failed. */
export function readbackRefusal(input: { readOperator: Address; expected: Address }): string | undefined {
  if (input.readOperator.toLowerCase() === input.expected.toLowerCase()) return undefined;
  return (
    `the rotation did not take: operator() reads ${input.readOperator} after the send, expected ${input.expected}. ` +
    'Read the transaction receipt before trying again.'
  );
}

export interface FundingNote {
  balanceWei: bigint;
  /** What one attempt costs at the current fee and gas limit, in wei. */
  attemptCostWei: bigint;
  /** How many whole attempts the balance pays for. */
  attempts: number;
  /** True when the balance pays for no attempt at all. */
  short: boolean;
}

/**
 * What the new operator's balance buys.
 *
 * A rotation that leaves the new operator unable to pay for one transaction is a
 * half fix, so the count is computed rather than described: the balance divided
 * by one attempt's cost at the fee this run read.
 */
export function fundingNote(input: { balanceWei: bigint; attemptCostWei: bigint }): FundingNote {
  if (input.attemptCostWei <= 0n) {
    return { balanceWei: input.balanceWei, attemptCostWei: input.attemptCostWei, attempts: 0, short: true };
  }
  const attempts = Number(input.balanceWei / input.attemptCostWei);
  return {
    balanceWei: input.balanceWei,
    attemptCostWei: input.attemptCostWei,
    attempts,
    short: attempts < 1,
  };
}
