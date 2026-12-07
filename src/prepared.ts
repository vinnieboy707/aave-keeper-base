/**
 * Pre-signed liquidation sends.
 *
 * The trigger path costs three round trips: read the position, simulate the
 * flash liquidation, then sign and broadcast. A transaction signed in advance
 * removes the simulation and the signing from that path: on the tick the health
 * factor crosses, only `eth_sendRawTransaction` is left.
 *
 * What makes this safe rather than a race with a stale payload:
 *
 * - Aave caps the amount, it does not reject it. `LiquidationLogic` computes
 *   `actualDebtToLiquidate = params.debtToCover > maxLiquidatableDebt ?
 *   maxLiquidatableDebt : params.debtToCover`, so a signed amount that is now
 *   larger than the borrower's remaining debt is simply reduced on chain.
 *   Variable debt also only grows with interest, which pushes the same way.
 * - The signed transaction carries `maxFeePerGas`, so it stays mineable while
 *   the base fee is below that ceiling. It is re-signed every `ARM_TTL_MS`, and
 *   the keep decides whether to use it at all (see `armedStillValid`).
 * - The on-chain `minProfit` guard is inside the signed calldata, so a position
 *   that recovered, or a route that went thin, reverts instead of losing money.
 *   A revert costs gas, which is why the TTL is short and the guards below are
 *   checked against the same read that decided to act.
 *
 * Nothing here is used for direct (non-flash) funding: the wallet would have to
 * hold the debt asset and grant an allowance, and policy requires flash funding
 * for live sends.
 */
import { encodeFunctionData, keccak256, type Address, type Hex } from 'viem';
import { flashLiquidatorAbi } from './abi.js';
import type { Config } from './config.js';
import type { FeeBid } from './gas-bid.js';
import type { Opportunity } from './market.js';
import type { Policy } from './policy.js';
import type { KeeperWallet } from './chain.js';

/** Base mainnet. A transaction signed for another chain must never be sent. */
export const BASE_CHAIN_ID = 8453;

/**
 * How long a signed liquidation may wait before it expires, in seconds.
 *
 * The contract treats `deadline` as Unix seconds and both checks it and hands it
 * to the router, so a payload that is included after this is refused instead of
 * filled against a pool that has moved. It is the swap's staleness bound, not its
 * slippage bound: `minOut` already covers the price.
 */
export const SWAP_DEADLINE_SECONDS = 120;

/** Unix-seconds deadline for a payload signed at `nowMs`. */
export function swapDeadline(nowMs: number): bigint {
  return BigInt(Math.floor(nowMs / 1000) + SWAP_DEADLINE_SECONDS);
}

export interface LiquidateParams {
  collateralAsset: Address;
  debtAsset: Address;
  user: Address;
  debtToCover: bigint;
  minProfit: bigint;
  swapPath: Hex;
  deadline: bigint;
}

export interface PreparedLiquidation {
  user: Address;
  /** Signed, encoded EIP-1559 transaction, ready for eth_sendRawTransaction. */
  serialized: Hex;
  /** Transaction hash: keccak256 of the signed bytes, so it is fixed at signing. */
  digest: Hex;
  nonce: number;
  debtToCover: bigint;
  debtToCoverUsd: number;
  bid: FeeBid;
  signedAt: number;
}

export interface ArmCheck {
  healthFactor: number;
  debtToCoverUsd: number;
}

export type ArmVerdict = { ok: true } | { ok: false; rule: string; reason: string };

/**
 * Converts MIN_PROFIT_USD into debt-asset units, so the on-chain profit guard is
 * denominated in the same money the estimate used.
 *
 * Rounds up, by one base unit when the division lands exactly. This number is the
 * entire economic guarantee inside the signed calldata, and the contract refuses
 * a zero floor — so truncating it to zero would turn a safe trade into calldata
 * that can only revert, and rounding down would sign a slightly weaker floor than
 * the policy states.
 */
export function minProfitUnits(policy: Policy, opp: Opportunity): bigint {
  if (policy.minNetProfitUsd <= 0 || opp.debtToCoverUsd <= 0) return 0n;
  const bps = BigInt(Math.ceil((policy.minNetProfitUsd / opp.debtToCoverUsd) * 10_000));
  return (opp.debtToCover * bps) / 10_000n + 1n;
}

export function liquidateParams(
  policy: Policy,
  opp: Opportunity,
  swapPath: Hex,
  deadline: bigint,
): LiquidateParams {
  const minProfit = minProfitUnits(policy, opp);
  // `FlashLiquidator.liquidate` rejects a zero floor (NoProfitFloor), so a policy
  // floor of zero is a blocker to report, not a trade to sign.
  if (minProfit === 0n) {
    throw new Error(
      'minProfit resolved to zero: policy.minNetProfitUsd must be above zero to sign a liquidation',
    );
  }
  return {
    collateralAsset: opp.collateralAsset.address,
    debtAsset: opp.debtAsset.address,
    user: opp.user,
    debtToCover: opp.debtToCover,
    minProfit,
    swapPath,
    deadline,
  };
}

/** Calldata for FlashLiquidator.liquidate. Pure: the tests decode it back. */
export function liquidateData(params: LiquidateParams): Hex {
  return encodeFunctionData({ abi: flashLiquidatorAbi, functionName: 'liquidate', args: [params] });
}

/**
 * Whether a signed transaction may still be broadcast. Every rule is about the
 * transaction becoming invalid, not about it becoming unprofitable — the
 * on-chain `minProfit` guard covers profit.
 */
export function armedStillValid(
  armed: PreparedLiquidation,
  check: ArmCheck,
  now: number,
  ttlMs: number,
): ArmVerdict {
  const age = now - armed.signedAt;
  if (age > ttlMs) {
    return { ok: false, rule: 'expired', reason: `signed ${age}ms ago, TTL is ${ttlMs}ms` };
  }
  if (age < 0) {
    return { ok: false, rule: 'expired', reason: `signed in the future by ${-age}ms` };
  }
  if (check.healthFactor >= 1) {
    return {
      ok: false,
      rule: 'recovered',
      reason: `health factor ${check.healthFactor.toFixed(5)} is no longer below 1`,
    };
  }
  // Both amounts are the same close-factor slice of total debt, so a lower slice
  // means the borrower repaid and the signed amount may now exceed what is left.
  // Aave would cap it, but the profit guard inside the calldata was sized for the
  // larger amount, so the trade is no longer the one that was signed.
  if (check.debtToCoverUsd < armed.debtToCoverUsd * 0.999) {
    return {
      ok: false,
      rule: 'debtShrank',
      reason: `repayable debt fell from ${armed.debtToCoverUsd.toFixed(2)} to ${check.debtToCoverUsd.toFixed(2)} USD`,
    };
  }
  return { ok: true };
}

/**
 * Signs one liquidation. Pure apart from the local signature: the caller reads
 * the swap path and the nonce, so the only thing this function can do wrong is
 * sign the wrong bytes.
 */
export async function signLiquidation(
  wallet: KeeperWallet,
  cfg: Config,
  policy: Policy,
  opp: Opportunity,
  bid: FeeBid,
  swapPath: Hex,
  nonce: number,
  signedAt: number,
): Promise<PreparedLiquidation> {
  const target = cfg.flashLiquidator;
  if (target === undefined) throw new Error('flash mode without FLASH_LIQUIDATOR');

  // Computed from the moment of signing, so the payload's life is the deadline,
  // not whatever the node's clock says when it is finally included.
  const params = liquidateParams(policy, opp, swapPath, swapDeadline(signedAt));
  const data = liquidateData(params);

  // Sign with the local account, not `wallet.signTransaction`: that action always
  // probes `eth_chainId` first, which would put a round trip back on the trigger
  // path. Every field is explicit here, so nothing is left to estimate, and the
  // chain id is baked into the signature.
  const signer = wallet.account;
  if (!('signTransaction' in signer)) {
    throw new Error('pre-signing needs a local account; an RPC account adds a round trip');
  }
  const serialized = await signer.signTransaction({
    to: target,
    data,
    gas: cfg.gasLimit,
    maxFeePerGas: bid.maxFeePerGas,
    maxPriorityFeePerGas: bid.maxPriorityFeePerGas,
    nonce,
    chainId: BASE_CHAIN_ID,
    type: 'eip1559',
    value: 0n,
  });

  return {
    user: opp.user,
    serialized,
    digest: keccak256(serialized),
    nonce,
    debtToCover: opp.debtToCover,
    debtToCoverUsd: opp.debtToCoverUsd,
    bid,
    signedAt,
  };
}
