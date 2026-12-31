// PURPOSE: Funding arithmetic for deployment and for the keeper's gas budget.
/**
 * Funding arithmetic for deployment and for the keeper's gas budget.
 *
 * Two separate questions, deliberately kept apart:
 *   1. Is there enough ETH for the transaction in front of us? (deploy)
 *   2. Is there enough ETH left to keep bidding tomorrow? (`MIN_SIGNER_ETH`)
 *
 * The answer must be the stricter of the two, never the optimistic one — a
 * deploy that leaves the keeper unable to send its first liquidation is a
 * failure even though the deploy itself succeeded.
 */

/** A transaction's cost in wei, with a safety multiplier applied. */
export function bufferedCost(costWei: bigint, multiplier = 2n): bigint {
  return costWei * multiplier;
}

/** What a deploy/operation must have: its own buffered cost, or the floor. */
export function requiredBalance(costWei: bigint, minimumWei: bigint, multiplier = 2n): bigint {
  const buffered = bufferedCost(costWei, multiplier);
  return buffered > minimumWei ? buffered : minimumWei;
}

/**
 * What a deploy actually requires from the signer.
 *
 * `MIN_SIGNER_ETH` is the keeper's gas budget: it exists so a deploy cannot
 * leave the *running* keeper unable to send. When the deployer is a separate
 * cold owner, that budget is not the owner's problem — the owner only needs the
 * deploy itself, buffered. Applying the keeper floor to a separated owner is a
 * category error that demands 20x the gas the deploy uses and blocks a perfectly
 * safe deploy.
 */
export function deployRequirement(costWei: bigint, minimumWei: bigint, separated: boolean): bigint {
  return separated ? bufferedCost(costWei) : requiredBalance(costWei, minimumWei);
}

export interface FundingAssessment {
  ok: boolean;
  requiredWei: bigint;
  shortfallWei: bigint;
}

export function assessFunding(input: { balanceWei: bigint; requiredWei: bigint }): FundingAssessment {
  const shortfallWei = input.requiredWei > input.balanceWei ? input.requiredWei - input.balanceWei : 0n;
  return { ok: shortfallWei === 0n, requiredWei: input.requiredWei, shortfallWei };
}
