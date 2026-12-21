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
 * - The on-chain profit guard is an owner-set, oracle-priced floor held in the
 *   contract, not a number in this calldata: a route that went thin reverts the
 *   swap instead of losing money, and a compromised signer cannot lower it.
 *   A revert costs gas, which is why the TTL is short and the guards below are
 *   checked against the same read that decided to act.
 *
 * Nothing here is used for direct (non-flash) funding: the wallet would have to
 * hold the debt asset and grant an allowance, and policy requires flash funding
 * for live sends.
 */
import {
  encodeFunctionData, keccak256, type Address, type Hex } from 'viem';
import { flashLiquidatorAbi } from './abi.js';
import type { AuthorizedLiquidation } from './caps.js';
import type { Config } from './config.js';
import type { FeeBid } from './gas-bid.js';
import type { Opportunity } from './market.js';
import type { Policy } from './policy.js';
import { requiredNetProfitUsd } from './profit-floor.js';
import type { KeeperClient, KeeperWallet } from './chain.js';

/**
 * How long a signed liquidation may wait before it expires, in seconds.
 *
 * The contract treats `deadline` as Unix seconds, checks it at the front door and
 * again before the swap, and passes it to `router.multicall`, which enforces it
 * itself: swap-router02 has no deadline in `ExactInputParams`. It bounds
 * staleness, not price — the contract's oracle-priced floor covers price.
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
  swapPath: Hex;
  deadline: bigint;
}

export interface PreparedLiquidation {
  user: Address;
  /** keccak256 of the swap path in the calldata, so the allowlist can be re-read. */
  swapPathHash: Hex;
  /** Signed, encoded EIP-1559 transaction, ready for eth_sendRawTransaction. */
  serialized: Hex;
  /** Transaction hash: keccak256 of the signed bytes, so it is fixed at signing. */
  digest: Hex;
  nonce: number;
  debtToCover: bigint;
  debtToCoverUsd: number;
  bid: FeeBid;
  signedAt: number;
  /** The block the position was read at. The payload is valid for the next one. */
  signedBlock?: number;
  /** The route's own gas bid, when the bundle path sized it. */
  gasBid?: bigint;
  /** The calldata that was signed, so the bundle path can simulate it. */
  data?: Hex;
}

export interface ArmCheck {
  healthFactor: number;
  debtToCoverUsd: number;
  /** The contract's allowlist for this payload's path, read just before the send. */
  pathAllowed: boolean;
}

export type ArmVerdict = { ok: true } | { ok: false; rule: string; reason: string };

/**
 * Converts the policy's dollar profit floor into debt-asset units. The floor is
 * gas cost + policy.minProfitOverGasUsd (one cent by default). The contract's
 * own guard is an oracle-priced percentage it computes on chain; this value is
 * the independent floor the payout reconciliation compares the receipt against.
 */
export function minProfitUnits(policy: Policy, opp: Opportunity): bigint {
  if (!(policy.minProfitOverGasUsd > 0)) {
    throw new Error('minProfitUnits refused: policy.minProfitOverGasUsd must be greater than 0');
  }
  const floorUsd = requiredNetProfitUsd(
    opp.gasUsd + (opp.l1FeeUsd ?? 0),
    policy.minProfitOverGasUsd,
  );
  if (floorUsd <= 0) {
    throw new Error('minProfitUnits refused: the profit floor is zero');
  }
  if (opp.debtToCoverUsd <= 0) return 0n;
  const bps = BigInt(Math.ceil((floorUsd / opp.debtToCoverUsd) * 10_000));
  return (opp.debtToCover * bps) / 10_000n;
}

export function liquidateParams(opp: Opportunity, swapPath: Hex, deadline: bigint): LiquidateParams {
  return {
    collateralAsset: opp.collateralAsset.address,
    debtAsset: opp.debtAsset.address,
    user: opp.user,
    debtToCover: opp.debtToCover,
    swapPath,
    deadline,
  };
}

/** Positional arguments for `FlashLiquidator.liquidate`, in ABI order. */
export function liquidateArgs(params: LiquidateParams) {
  return [
    params.collateralAsset,
    params.debtAsset,
    params.user,
    params.debtToCover,
    params.swapPath,
    params.deadline,
  ] as const;
}

/** Calldata for FlashLiquidator.liquidate. Pure: the tests decode it back. */
export function liquidateData(params: LiquidateParams): Hex {
  return encodeFunctionData({ abi: flashLiquidatorAbi, functionName: 'liquidate', args: [liquidateArgs(params)] });
}

/**
 * Whether a signed transaction may still be broadcast. Every rule is about the
 * transaction becoming invalid, not about it becoming unprofitable — the
 * contract's oracle-priced floor covers profit.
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
  // The owner can revoke a path between signing and sending. The contract would
  // refuse it `PathNotAllowed` after the flash loan was live, so a payload whose
  // path is no longer allowed is dropped and the reason is named.
  if (!check.pathAllowed) {
    return {
      ok: false,
      rule: 'path-revoked',
      reason: `the owner has revoked this payload's swap path since it was signed`,
    };
  }
  return { ok: true };
}

/**
 * Whether the contract still allows a signed payload's swap path.
 *
 * A read that fails is not a yes: the whole point of the check is to prove the
 * path is allowed, and an unreadable allowlist proves nothing, so the payload is
 * dropped rather than sent into a `PathNotAllowed` revert.
 */
export async function armedPathAllowed(
  client: KeeperClient,
  cfg: Config,
  armed: PreparedLiquidation,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const target = cfg.flashLiquidator;
  if (target === undefined) return { ok: false, reason: 'no FLASH_LIQUIDATOR configured' };
  try {
    const allowed = await client.readContract({
      address: target,
      abi: flashLiquidatorAbi,
      functionName: 'allowedPath',
      args: [armed.swapPathHash],
    });
    return allowed === true
      ? { ok: true }
      : { ok: false, reason: `the owner revoked path ${armed.swapPathHash} after this payload was signed` };
  } catch (err) {
    const message = err instanceof Error ? err.message.split('\n')[0] ?? err.name : String(err);
    return { ok: false, reason: `cannot read the allowed-path list (${message}); not sending an unproven path` };
  }
}

/**
 * Signs one liquidation. Pure apart from the local signature: the caller reads
 * the swap path and the nonce, so the only thing this function can do wrong is
 * sign the wrong bytes.
 *
 * It cannot sign an amount no policy allowed. The third parameter is an
 * `AuthorizedLiquidation`, which `authorizedLiquidation()` in `src/caps.ts` is
 * the only constructor of, and that constructor throws on a per-transaction or
 * daily cap breach unless the caller passed `override: true` explicitly. An
 * over-cap payload is therefore not merely refused at runtime — it cannot be
 * expressed as an argument to this function.
 */
export async function signLiquidation(
  wallet: KeeperWallet,
  cfg: Config,
  authorized: AuthorizedLiquidation,
  bid: FeeBid,
  swapPath: Hex,
  nonce: number,
  signedAt: number,
  options?: { gas?: bigint; signedBlock?: number },
): Promise<PreparedLiquidation> {
  const target = cfg.flashLiquidator;
  if (target === undefined) throw new Error('flash mode without FLASH_LIQUIDATOR');
  // A transaction signed for one chain must never reach another: the config
  // chooses the chain, and the wallet must have been built for the same one.
  const signingChainId = wallet.chain?.id;
  if (signingChainId !== cfg.chainId) {
    throw new Error(
      `chain id mismatch: CHAIN_ID is ${cfg.chainId} but the signing wallet is for chain ${signingChainId ?? 'unknown'}; refusing to sign`,
    );
  }
  const opp = authorized.opportunity;

  // Computed from the moment of signing, so the payload's life is the deadline,
  // not whatever the node's clock says when it is finally included.
  const params = liquidateParams(opp, swapPath, swapDeadline(signedAt));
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
    // The flat ceiling stays the default. A measured per-route estimate is used
    // only when the caller passes one, which is the bundle path.
    gas: options?.gas ?? cfg.gasLimit,
    maxFeePerGas: bid.maxFeePerGas,
    maxPriorityFeePerGas: bid.maxPriorityFeePerGas,
    nonce,
    chainId: cfg.chainId,
    type: 'eip1559',
    value: 0n,
  });

  return {
    user: opp.user,
    serialized,
    digest: keccak256(serialized),
    nonce,
    swapPathHash: keccak256(swapPath),
    debtToCover: opp.debtToCover,
    debtToCoverUsd: opp.debtToCoverUsd,
    bid,
    signedAt,
    signedBlock: options?.signedBlock,
    gasBid: options?.gas,
    data,
  };
}
