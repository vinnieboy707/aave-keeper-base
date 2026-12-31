// PURPOSE: EIP-1559 fee bidding for a single liquidation.
/**
 * EIP-1559 fee bidding for a single liquidation.
 *
 * Base does not burn the base fee and does not refund it: `baseFee` goes to the
 * BaseFeeVault, `priorityFee` to the SequencerFeeVault, and the L1 calldata fee
 * to the L1FeeVault. A higher tip therefore buys nothing after the fact — it
 * only reorders transactions inside the next block. What it does buy is the
 * block itself: at 200ms per block a keeper that is not in the snapshot the
 * builder takes at build start waits a full block regardless of its bid. The
 * tip is how we win the ordering *within* the block we do reach.
 *
 * Evidence for the default bid: across the 9 Base liquidations in blocks
 * 66,176,414–66,176,501 the tips ranged 0.002–1.085510207 gwei, median
 * 0.217605928 gwei (data/base-gas-tips-2026-12-21.json, read 2026-12-21
 * 11:24:46 PST), while `eth_maxPriorityFeePerGas` on the public RPC answered
 * 0.001 gwei. viem's default tip is that RPC estimate, so it underbids every
 * one of those winners.
 *
 * The hard rule this module enforces: at the worst case — the whole gas limit
 * priced at `maxFeePerGas` — net after gas still covers that gas cost again
 * plus `minProfitOverGasUsd` (zero by default). `maxFeePerGas` is a
 * ceiling, so if the transaction burns every unit of gas at that ceiling the
 * trade still clears the dollar profit floor. Source: Chenzo, 2026-12-17
 * 22:29 PT.
 */
import type { Policy } from './policy.js';
import { gasBudgetUsd, profitFloorVerdict } from './profit-floor.js';

/** Per-gas EIP-1559 fields, fixed before the transaction is signed. */
export interface FeeBid {
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
  /** Worst-case L2 execution cost for the entire gas limit, in USD. */
  worstCaseGasUsd: number;
  /** Profit left if the transaction burns the entire gas limit at maxFeePerGas. */
  worstCaseNetUsd: number;
  /** The ETH price the gas was priced at, so the L1 fee can be priced the same way. */
  ethUsd: number;
  /** Set when the desired tip was cut: by the policy cap, by the profit budget, or by the balance. */
  clampedBy?: 'policy' | 'profit' | 'balance';
}

export interface BidInput {
  /** Estimated profit before this bid, after gas at the quoted price and slippage. */
  netUsd: number;
  /** Net over gas the policy requires, in USD: policy.minProfitOverGasUsd. */
  minProfitOverGasUsd: number;
  gasLimit: bigint;
  ethUsd: number;
  baseFeeWei: bigint;
  /** The tip the operator asked for. */
  desiredTipWei: bigint;
  /** policy.maxPriorityFeeGwei in wei. */
  policyMaxTipWei: bigint;
  /** policy.maxGasPriceGwei in wei — a ceiling on total per-gas price, not on the tip alone. */
  policyMaxFeeWei: bigint;
  /** The operator wallet's ETH balance in wei, read fresh before the bid. */
  operatorBalanceWei: bigint;
  /** ETH kept back in the operator wallet, in wei. */
  operatorReserveWei: bigint;
}

export type BidResult = { ok: true; bid: FeeBid } | { ok: false; rule: string; reason: string };

export function gweiToWei(gwei: number): bigint {
  return BigInt(Math.round(gwei * 1e9));
}

export function weiToGwei(wei: bigint): number {
  return Number(wei) / 1e9;
}

/** USD cost of spending `gasLimit` gas at `priceWei`. */
export function gasUsd(gasLimit: bigint, priceWei: bigint, ethUsd: number): number {
  return (Number(gasLimit) * Number(priceWei) * ethUsd) / 1e18;
}

/** Largest per-gas price a USD budget allows, floored to whole wei. */
function capWei(budgetUsd: number, gasLimit: bigint, ethUsd: number): bigint {
  const perGas = (budgetUsd / ethUsd) * 1e18 / Number(gasLimit);
  if (!Number.isFinite(perGas) || perGas < 1) return 0n;
  return BigInt(Math.floor(perGas));
}

/**
 * Builds the bid, or refuses. Refusing is the normal outcome for a marginal
 * trade: there is no bid that both wins and keeps the profit floor.
 */
export function computeFeeBid(input: BidInput): BidResult {
  if (input.gasLimit <= 0n) {
    return { ok: false, rule: 'feeBudget', reason: 'gas limit is zero, so no per-gas budget exists' };
  }
  if (!(input.ethUsd > 0) || !Number.isFinite(input.ethUsd)) {
    return { ok: false, rule: 'feeBudget', reason: 'ETH price unavailable, refusing to bid blind on gas' };
  }
  if (input.baseFeeWei < 0n) {
    return { ok: false, rule: 'feeBudget', reason: 'negative base fee' };
  }

  // net - gas >= gas + margin, so the whole gas ceiling is half the money left
  // above the margin. One helper sets that budget everywhere.
  const budgetUsd = gasBudgetUsd(input.netUsd, input.minProfitOverGasUsd);
  if (!(budgetUsd > 0)) {
    return {
      ok: false,
      rule: 'profitFloor',
      reason:
        `net ${input.netUsd.toFixed(2)} USD leaves nothing for gas plus ` +
        `minProfitOverGasUsd ${input.minProfitOverGasUsd}`,
    };
  }

  const profitCapWei = capWei(budgetUsd, input.gasLimit, input.ethUsd);
  if (profitCapWei === 0n) {
    return {
      ok: false,
      rule: 'feeBudget',
      reason: `a ${input.netUsd.toFixed(2)} USD net leaves less than 1 wei per gas of headroom`,
    };
  }

  const spendableWei = input.operatorBalanceWei > input.operatorReserveWei
    ? input.operatorBalanceWei - input.operatorReserveWei
    : 0n;
  const balanceCapWei = input.gasLimit > 0n ? spendableWei / input.gasLimit : 0n;
  if (balanceCapWei === 0n) {
    return {
      ok: false,
      rule: 'feeBudget',
      reason:
        `operator balance ${input.operatorBalanceWei} wei leaves no gas headroom above the ` +
        `${input.operatorReserveWei} wei reserve`,
    };
  }

  // Three independent ceilings: what the trade can afford, what the operator
  // allows, and what the wallet can actually pay for the full gas limit with
  // the reserve kept back. `maxFeePerGas` is inclusive of the tip, so it is
  // also the tip's cap.
  const policyCapWei = input.policyMaxFeeWei;
  const maxFeePerGas = profitCapWei < policyCapWei
    ? (profitCapWei < balanceCapWei ? profitCapWei : balanceCapWei)
    : (policyCapWei < balanceCapWei ? policyCapWei : balanceCapWei);
  if (maxFeePerGas <= input.baseFeeWei) {
    return {
      ok: false,
      rule: 'feeCapBelowBaseFee',
      reason:
        `can bid at most ${weiToGwei(maxFeePerGas).toFixed(5)} gwei per gas ` +
        `but the base fee is ${weiToGwei(input.baseFeeWei).toFixed(5)} gwei`,
    };
  }

  // The tip can never exceed what is left above the base fee: a transaction
  // paying baseFee + tip above maxFeePerGas is rejected by the node, and one
  // paying it "successfully" would break the profit guarantee.
  const roomWei = maxFeePerGas - input.baseFeeWei;
  const policyClamped = input.policyMaxTipWei < input.desiredTipWei;
  const allowedTipWei = policyClamped ? input.policyMaxTipWei : input.desiredTipWei;
  const maxPriorityFeePerGas = roomWei < allowedTipWei ? roomWei : allowedTipWei;

  const worstCaseGasUsd = gasUsd(input.gasLimit, maxFeePerGas, input.ethUsd);
  const worstCaseNetUsd = input.netUsd - worstCaseGasUsd;

  // Belt and braces on the invariant the tests pin: rounding must never let the
  // ceiling spend the dollar floor.
  const worstFloor = profitFloorVerdict({
    netUsd: worstCaseNetUsd,
    gasCostUsd: worstCaseGasUsd,
    minProfitOverGasUsd: input.minProfitOverGasUsd,
  });
  if (!worstFloor.ok) {
    return {
      ok: false,
      rule: 'feeBudget',
      reason:
        `worst-case gas ${worstCaseGasUsd.toFixed(4)} USD would leave ` +
        `${worstCaseNetUsd.toFixed(2)} USD, below the profit floor ${worstFloor.floorUsd.toFixed(2)} USD`,
    };
  }

  const balanceClamped = balanceCapWei < profitCapWei && balanceCapWei < policyCapWei;
  const clampedBy: FeeBid['clampedBy'] =
    balanceClamped ? 'balance' : roomWei < allowedTipWei ? 'profit' : policyClamped ? 'policy' : undefined;

  return {
    ok: true,
    bid: { maxFeePerGas, maxPriorityFeePerGas, worstCaseGasUsd, worstCaseNetUsd, ethUsd: input.ethUsd, clampedBy },
  };
}

/**
 * The tip implied by spending `shareBps` of the profit headroom on priority fee.
 *
 * This is the "bid up" half of the strategy: instead of a fixed tip, the keeper
 * offers a slice of the money it is trying to win, so a fat opportunity bids
 * harder than a thin one and neither can cross the floor.
 */
export function tipFromShare(input: {
  netUsd: number;
  minProfitOverGasUsd: number;
  gasLimit: bigint;
  ethUsd: number;
  shareBps: number;
}): bigint {
  const budgetUsd = gasBudgetUsd(input.netUsd, input.minProfitOverGasUsd);
  if (!(budgetUsd > 0) || !(input.ethUsd > 0) || input.gasLimit <= 0n) return 0n;
  const share = Math.min(10_000, Math.max(0, input.shareBps)) / 10_000;
  return capWei(budgetUsd * share, input.gasLimit, input.ethUsd);
}

/**
 * The share to bid this time: the base share plus one step per consecutive lost
 * race, capped. A lost race is the only evidence the keeper gets that its tip
 * was too low, because the sequencer mempool is private.
 */
export function escalatedShareBps(baseBps: number, stepBps: number, losses: number, maxBps: number): number {
  const raw = Math.max(0, baseBps) + Math.max(0, losses) * Math.max(0, stepBps);
  return Math.min(Math.min(10_000, Math.max(0, maxBps)), raw);
}

/** Convenience for the keeper: the operator's desired tip in wei. */
export function desiredTipWei(policy: Policy, tipGwei: number): bigint {
  const wanted = gweiToWei(tipGwei);
  const capped = gweiToWei(policy.maxPriorityFeeGwei);
  return wanted < capped ? wanted : capped;
}
