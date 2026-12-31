// PURPOSE: Fee pinning for the owner and deploy scripts.
/**
 * Fee pinning for the owner and deploy scripts.
 *
 * A script that prices the gas at one fee and sends at another can fail or
 * underpay when the fee rises between the estimate and the signature. These
 * helpers share one rule for `scripts/set-operator.ts`,
 * `scripts/allow-paths.ts` and `scripts/deploy.ts`:
 *
 * 1. the fee comes from `estimateFeesPerGas` and must carry a positive
 *    `maxFeePerGas` and a non-negative tip no higher than it;
 * 2. a failed estimate or a failed balance read is a loud refusal, never zero;
 * 3. the cost is gas times the pinned `maxFeePerGas`, and the send carries the
 *    exact `maxFeePerGas` and `maxPriorityFeePerGas` that the balance check was
 *    made against.
 */

export interface PinnedFees {
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
}

export interface FeeEstimate {
  maxFeePerGas?: bigint | null;
  maxPriorityFeePerGas?: bigint | null;
}

/** The fee fields a send must carry, so a fee rise cannot change the signed price. */
export function pinnedSendFields(fees: PinnedFees): PinnedFees {
  return { maxFeePerGas: fees.maxFeePerGas, maxPriorityFeePerGas: fees.maxPriorityFeePerGas };
}

/** Refuse an estimate with a missing or impossible fee field. */
export function feeFieldsRefusal(input: { context: string; fees: FeeEstimate }): string | undefined {
  const { maxFeePerGas, maxPriorityFeePerGas } = input.fees;
  if (typeof maxFeePerGas !== 'bigint' || maxFeePerGas <= 0n) {
    return `refusing to sign: the ${input.context} fee estimate has no positive maxFeePerGas. Nothing was signed.`;
  }
  if (typeof maxPriorityFeePerGas !== 'bigint' || maxPriorityFeePerGas < 0n) {
    return `refusing to sign: the ${input.context} fee estimate has no usable maxPriorityFeePerGas. Nothing was signed.`;
  }
  if (maxPriorityFeePerGas > maxFeePerGas) {
    return `refusing to sign: the ${input.context} fee estimate has a tip above maxFeePerGas. Nothing was signed.`;
  }
  return undefined;
}

/** Read the fee estimate loudly: a failed read or a missing field refuses. */
export async function readPinnedFees(input: {
  context: string;
  estimate: () => Promise<FeeEstimate>;
}): Promise<PinnedFees> {
  let fees: FeeEstimate;
  try {
    fees = await input.estimate();
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(`refusing to sign: the ${input.context} fee estimate failed: ${reason}. Nothing was signed.`);
  }
  const refusal = feeFieldsRefusal({ context: input.context, fees });
  if (refusal !== undefined) throw new Error(refusal);
  if (typeof fees.maxFeePerGas !== 'bigint' || typeof fees.maxPriorityFeePerGas !== 'bigint') {
    // Unreachable: feeFieldsRefusal refuses both. This narrows without a cast.
    throw new Error(`refusing to sign: the ${input.context} fee estimate is incomplete. Nothing was signed.`);
  }
  return pinnedSendFields({
    maxFeePerGas: fees.maxFeePerGas,
    maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
  });
}

/** Read the signer balance loudly: a failed read refuses, never zero. */
export async function readBalanceLoudly(input: {
  context: string;
  read: () => Promise<bigint | null | undefined>;
}): Promise<bigint> {
  let balanceWei: bigint | null | undefined;
  try {
    balanceWei = await input.read();
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(`refusing to sign: the ${input.context} balance read failed: ${reason}. Nothing was signed.`);
  }
  if (typeof balanceWei !== 'bigint') {
    throw new Error(`refusing to sign: the ${input.context} balance read returned no balance. Nothing was signed.`);
  }
  return balanceWei;
}

/** The worst-case gas cost at the pinned max fee: gas times maxFeePerGas. */
export function gasCostAtMaxFee(input: { gas: bigint; fees: PinnedFees }): bigint {
  return input.gas * input.fees.maxFeePerGas;
}
