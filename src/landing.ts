// PURPOSE: How long a bid is allowed to sit before it is treated as a loss.
/**
 * How long a bid is allowed to sit before it is treated as a loss.
 *
 * A liquidation is a race for one block. A transaction that has not been mined
 * in its first two blocks is not "still in flight" — the position it priced has
 * been re-read, the base fee has moved, and every keeper that beat us is already
 * done. Letting it ride costs the day's budget and delays the next, possibly
 * better, opportunity.
 *
 * The rule enforced here is deliberately the conservative option:
 *
 * - **Abandon, never replace.** Base's sequencer mempool is private, so a
 *   same-nonce replacement cannot be shown to have displaced the original. Two
 *   live bids for the same opportunity would then both be able to land — the
 *   second reverting and paying gas for nothing. So the keeper stops chasing the
 *   position and leaves the first bid to resolve, which is the only outcome that
 *   cannot double-spend.
 * - **One outstanding bid per opportunity.** Enforced in `src/keeper.ts` by the
 *   `outstanding` map: no send, and no armed signature, for a borrower whose
 *   previous bid is unresolved.
 * - **A lagging head is not staleness.** If the RPC's head is behind the block
 *   the bid was priced against, that is a read that has not caught up, not a bid
 *   that failed to land. The verdict stays `pending` so a slow endpoint cannot
 *   abandon good work.
 */

/** Blocks a bid gets. Two is `LANDING_BLOCK_LIMIT`; the third block is somebody else's. */
export const LANDING_BLOCK_LIMIT = 2;

export type LandingState = 'pending' | 'stale';

export interface LandingVerdict {
  state: LandingState;
  /** Blocks since the bid was priced, floored at zero. */
  ageBlocks: bigint;
  reason: string;
}

export function landingVerdict(input: {
  submittedBlock: bigint;
  headBlock: bigint;
  limit?: number;
}): LandingVerdict {
  const limit = input.limit ?? LANDING_BLOCK_LIMIT;
  if (input.headBlock < input.submittedBlock) {
    return {
      state: 'pending',
      ageBlocks: 0n,
      reason: `head ${input.headBlock} is behind the block the bid was priced against (${input.submittedBlock}); a lagging read is not a lost bid`,
    };
  }
  const ageBlocks = input.headBlock - input.submittedBlock;
  if (ageBlocks < BigInt(limit)) {
    return {
      state: 'pending',
      ageBlocks,
      reason: `bid is ${ageBlocks} block(s) old; it has ${BigInt(limit) - ageBlocks} more to land`,
    };
  }
  return {
    state: 'stale',
    ageBlocks,
    reason: `${ageBlocks} blocks without a receipt (limit ${limit}); abandoning this opportunity rather than re-bidding against the same position`,
  };
}

export interface AutoReplaceInput {
  /** Nonce of the stuck transaction. */
  nonce: number;
  /** The account nonce the chain reports as next; a higher value means the nonce is spent. */
  chainNonce: number;
  /** Blocks the transaction has waited without landing. */
  pendingBlocks: number;
  /** Policy gate: replacement is allowed only when this is true. */
  policyAllowsReplace: boolean;
}

export type AutoReplaceVerdict =
  | { allowed: true; reason: 'stuck_nonce_replace'; nonce: number }
  | {
      allowed: false;
      reason: 'nonce_already_used' | 'nonce_not_current' | 'replace_not_allowed' | 'not_stuck';
      nonce: number;
    };

/**
 * Pure guard for a same-nonce auto-replace. A used nonce is always refused,
 * even when policy allows replacement. A stuck current nonce is replaced only
 * when policy allows it; policy-off or a nonce that is not stuck is refused.
 */
export function autoReplaceVerdict(input: AutoReplaceInput): AutoReplaceVerdict {
  if (input.nonce < input.chainNonce) {
    return { allowed: false, reason: 'nonce_already_used', nonce: input.nonce };
  }
  if (input.nonce > input.chainNonce) {
    return { allowed: false, reason: 'nonce_not_current', nonce: input.nonce };
  }
  if (!input.policyAllowsReplace) {
    return { allowed: false, reason: 'replace_not_allowed', nonce: input.nonce };
  }
  if (input.pendingBlocks < LANDING_BLOCK_LIMIT) {
    return { allowed: false, reason: 'not_stuck', nonce: input.nonce };
  }
  return { allowed: true, reason: 'stuck_nonce_replace', nonce: input.nonce };
}
