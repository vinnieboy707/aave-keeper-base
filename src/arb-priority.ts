// PURPOSE: Arbitrum One's write fee rule.
/**
 * Arbitrum One's write fee rule.
 *
 * Arbitrum One orders transactions by Priority Gas Auction: a standard
 * EIP-1559 type 2 transaction carries `maxPriorityFeePerGas`, and the higher
 * tip wins the round (two 125 ms rounds per 250 ms block). Timeboost and its
 * express lane are decommissioned, so there is no separate auction slot.
 *
 * Source read 2026-12-23 22:02 PT:
 *   https://docs.arbitrum.io/how-arbitrum-works/priority-gas-auction/pga
 *
 * The hard rule: the priority fee paid over the whole gas limit must be
 * strictly below the expected net profit after gas for the attempt. The
 * configured `maxPriorityFeePerGas` is also a ceiling. If the cap cannot be met
 * (zero headroom, unpriced gas, or an offered tip over the cap), the send is
 * refused by name and nothing is signed or broadcast.
 */

/** The transaction type the Arbitrum write path uses. */
export const ARBITRUM_TRANSACTION_TYPE = 'eip1559' as const;

export interface ArbitrumPriorityFeeInput {
  /** Configurable maximum tip per gas (for example PRIORITY_FEE_GWEI on Arbitrum). */
  configuredMaxPriorityFeeWei: bigint;
  /** The tip per gas the attempt would sign. */
  offeredPriorityFeeWei: bigint;
  gasLimit: bigint;
  ethUsd: number;
  /** Expected net profit after gas for this attempt, in USD. */
  expectedNetProfitAfterGasUsd: number;
  /** policy.maxPriorityFeeGwei in wei. */
  policyMaxPriorityFeeWei?: bigint;
}

export type ArbitrumPriorityFeeResult =
  | {
      ok: true;
      type: typeof ARBITRUM_TRANSACTION_TYPE;
      maxPriorityFeePerGas: bigint;
      priorityFeeCostUsd: number;
      strictCapWei: bigint;
    }
  | { ok: false; rule: string; reason: string };

const MICRO_SCALE = 1_000_000_000_000_000_000n;

/** Positive USD amount floored to micro-dollars (1e-6 USD), or 0n when unpriced. */
function usdMicros(value: number): bigint {
  if (!Number.isFinite(value) || value <= 0) return 0n;
  const scaled = Math.floor(value * 1e6);
  if (!Number.isFinite(scaled) || scaled <= 0) return 0n;
  return BigInt(scaled);
}

/**
 * Largest tip per gas whose total cost over `gasLimit` is strictly below the
 * expected net profit after gas, floored to whole wei. Integer arithmetic:
 *   tipWei * gasLimit * ethUsdMicros < netUsdMicros * 1e18
 * The `- 1n` on the right is what makes the inequality strict.
 */
export function strictPriorityFeeCapWei(input: {
  gasLimit: bigint;
  ethUsd: number;
  expectedNetProfitAfterGasUsd: number;
}): bigint {
  const netMicros = usdMicros(input.expectedNetProfitAfterGasUsd);
  const ethMicros = usdMicros(input.ethUsd);
  if (input.gasLimit <= 0n || netMicros === 0n || ethMicros === 0n) return 0n;
  const maxFeeSpendWei = (netMicros * MICRO_SCALE - 1n) / ethMicros;
  return maxFeeSpendWei / input.gasLimit;
}

/** USD cost of the priority fee over the whole gas limit. */
export function priorityFeeCostUsd(tipWei: bigint, gasLimit: bigint, ethUsd: number): number {
  return (Number(tipWei) * Number(gasLimit) * ethUsd) / 1e18;
}

/**
 * Checks the Arbitrum priority fee for one attempt. Returns the EIP-1559 fee
 * fields only when the tip is at or below the configurable maximum, within the
 * policy maximum when given, and strictly below the expected net profit after
 * gas. Otherwise it returns a named refusal and the caller must not send.
 */
export function arbitrumPriorityFee(input: ArbitrumPriorityFeeInput): ArbitrumPriorityFeeResult {
  const { configuredMaxPriorityFeeWei, offeredPriorityFeeWei, gasLimit, ethUsd, expectedNetProfitAfterGasUsd } =
    input;
  if (gasLimit <= 0n) {
    return {
      ok: false,
      rule: 'priority_fee_cap',
      reason: 'gas limit is zero, so the cap cannot be met and no priority fee can be priced; not sending',
    };
  }
  if (!Number.isFinite(ethUsd) || ethUsd <= 0) {
    return {
      ok: false,
      rule: 'priority_fee_cap',
      reason: 'ETH/USD is unavailable, so the cap cannot be met and the priority fee cannot be priced; not sending',
    };
  }
  if (!Number.isFinite(expectedNetProfitAfterGasUsd) || expectedNetProfitAfterGasUsd <= 0) {
    return {
      ok: false,
      rule: 'priority_fee_cap',
      reason: `expected net profit after gas is ${expectedNetProfitAfterGasUsd} USD, which leaves no priority-fee headroom; not sending`,
    };
  }
  if (configuredMaxPriorityFeeWei < 0n) {
    return { ok: false, rule: 'priority_fee_cap', reason: 'configured maxPriorityFeePerGas is negative' };
  }
  if (offeredPriorityFeeWei < 0n) {
    return { ok: false, rule: 'priority_fee_cap', reason: 'priority fee is negative' };
  }
  if (offeredPriorityFeeWei > configuredMaxPriorityFeeWei) {
    return {
      ok: false,
      rule: 'priority_fee_above_config',
      reason:
        `offered priority fee ${offeredPriorityFeeWei} wei is above the configured maxPriorityFeePerGas ` +
        `${configuredMaxPriorityFeeWei} wei; not sending`,
    };
  }
  if (input.policyMaxPriorityFeeWei !== undefined && offeredPriorityFeeWei > input.policyMaxPriorityFeeWei) {
    return {
      ok: false,
      rule: 'priority_fee_above_policy',
      reason:
        `offered priority fee ${offeredPriorityFeeWei} wei is above the policy maxPriorityFeePerGas ` +
        `${input.policyMaxPriorityFeeWei} wei; not sending`,
    };
  }
  const capWei = strictPriorityFeeCapWei({ gasLimit, ethUsd, expectedNetProfitAfterGasUsd });
  if (capWei === 0n) {
    return {
      ok: false,
      rule: 'priority_fee_cap',
      reason:
        `expected net profit after gas ${expectedNetProfitAfterGasUsd} USD leaves less than 1 wei per gas ` +
        'of priority-fee headroom; the cap cannot be met, not sending',
    };
  }
  if (offeredPriorityFeeWei > capWei) {
    const cost = priorityFeeCostUsd(offeredPriorityFeeWei, gasLimit, ethUsd);
    const capCost = priorityFeeCostUsd(capWei, gasLimit, ethUsd);
    return {
      ok: false,
      rule: 'priority_fee_cap',
      reason:
        `offered priority fee costs ${cost.toFixed(4)} USD (cap ${capWei} wei costs ${capCost.toFixed(4)} USD), ` +
        `not strictly below the expected net profit after gas ${expectedNetProfitAfterGasUsd.toFixed(2)} USD; ` +
        'the cap cannot be met, not sending',
    };
  }
  return {
    ok: true,
    type: ARBITRUM_TRANSACTION_TYPE,
    maxPriorityFeePerGas: offeredPriorityFeeWei,
    priorityFeeCostUsd: priorityFeeCostUsd(offeredPriorityFeeWei, gasLimit, ethUsd),
    strictCapWei: capWei,
  };
}
