// PURPOSE: Deciding what a profit sweep should move.
/**
 * Deciding what a profit sweep should move.
 *
 * Payouts are forwarded to the owner in the **debt asset** of each liquidation
 * (`FlashLiquidator._liquidateAndMeasure`), so the keeper EOA accumulates
 * ERC-20s while gas drains its ETH. A sweep therefore has two halves: every
 * non-zero token balance, and ETH above a gas reserve. The reserve is what keeps
 * the keeper able to bid tomorrow; sweeping to zero would strand it.
 *
 * Kept pure so the arithmetic is testable without an RPC.
 */
import { getAddress, isAddress, type Address } from 'viem';

/** The only wallet a profit sweep may send to: the cold owner wallet. */
export const SWEEP_OWNER = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a' as const;

export type SweepDestination = { ok: true; address: Address } | { ok: false; error: string };

/** Resolves the sweep destination and refuses anything but the owner wallet. */
export function resolveSweepDestination(input: { raw: string | undefined; keeper: Address }): SweepDestination {
  const raw = input.raw?.trim();
  if (raw === undefined || raw === '') {
    return {
      ok: false,
      error: 'no destination: pass --to 0x... or set SWEEP_TO. Nothing is sent without an explicit address',
    };
  }
  if (!isAddress(raw, { strict: false })) {
    return { ok: false, error: `destination is not an address: ${raw}` };
  }
  const destination = getAddress(raw.toLowerCase());
  const keeper = getAddress(input.keeper.toLowerCase());
  if (destination === keeper) {
    return { ok: false, error: 'destination is the keeper itself, so a sweep would only cost gas' };
  }
  const owner = getAddress(SWEEP_OWNER.toLowerCase());
  if (destination !== owner) {
    return {
      ok: false,
      error: `destination ${destination} is not the owner wallet ${owner}; refusing to sweep anywhere else`,
    };
  }
  return { ok: true, address: destination };
}

export interface TokenBalance {
  address: Address;
  symbol: string;
  decimals: number;
  amount: bigint;
}

export interface SweepPlan {
  /** Tokens to transfer, largest first. */
  tokens: TokenBalance[];
  /** ETH to send, after the gas reserve is kept back. */
  ethWei: bigint;
  /** Human-readable notes about what was held back and why. */
  notes: string[];
}

export function planSweep(input: {
  tokens: TokenBalance[];
  ethBalanceWei: bigint;
  keepWei: bigint;
}): SweepPlan {
  const notes: string[] = [];

  const tokens = input.tokens
    .filter((token) => token.amount > 0n)
    .sort((a, b) => (a.amount > b.amount ? -1 : a.amount < b.amount ? 1 : 0));

  const empty = input.tokens.length - tokens.length;
  if (empty > 0) notes.push(`${empty} token balance(s) already zero`);

  let ethWei = 0n;
  if (input.ethBalanceWei > input.keepWei) {
    ethWei = input.ethBalanceWei - input.keepWei;
  } else {
    notes.push('ETH is at or below the gas reserve, so none is swept');
  }

  if (tokens.length === 0 && ethWei === 0n) notes.push('nothing to sweep');

  return { tokens, ethWei, notes };
}

/** Refuses a sweep gas reserve that is zero or negative: the keeper must keep ETH for gas. */
export function sweepKeepRefusal(input: { keepWei: bigint }): string | undefined {
  if (input.keepWei > 0n) return undefined;
  return (
    `refusing to sweep: the gas reserve must be greater than 0 wei, got ${input.keepWei} wei ` +
    '(--keep / SWEEP_KEEP_ETH 0 would leave the keeper with no ETH). Nothing was signed.'
  );
}

/**
 * Gas money check for a sweep.
 *
 * The plan keeps the reserve back from ETH, but every transfer's gas is paid
 * from the same balance. A sweep must refuse before it signs unless the balance
 * covers all estimated gas plus the reserve it promised to keep.
 */
export function sweepGasRefusal(input: {
  ethBalanceWei: bigint;
  keepWei: bigint;
  gasCostWei: bigint;
}): string | undefined {
  const neededWei = input.gasCostWei + input.keepWei;
  if (input.ethBalanceWei >= neededWei) return undefined;
  return (
    `refusing to sweep: the keeper holds ${input.ethBalanceWei} wei, but the sweep needs ${neededWei} wei ` +
    `(${input.gasCostWei} wei of estimated gas plus the ${input.keepWei} wei reserve). Nothing was signed.`
  );
}

/** ETH to send after the estimated gas is paid out of the excess above the reserve. */
export function sweepEthSendWei(input: {
  ethBalanceWei: bigint;
  keepWei: bigint;
  gasCostWei: bigint;
}): bigint {
  const excessWei = input.ethBalanceWei > input.keepWei ? input.ethBalanceWei - input.keepWei : 0n;
  return excessWei > input.gasCostWei ? excessWei - input.gasCostWei : 0n;
}

/** A failed receipt is a failed sweep: throw a plain error that names the transfer and its hash. */
export function assertSweepReceiptConfirmed(input: {
  label: string;
  hash: string;
  status: string;
  blockNumber: bigint;
}): void {
  if (input.status === 'success') return;
  throw new Error(
    `sweep transfer ${input.label} failed: receipt status ${input.status} for ${input.hash} in block ${input.blockNumber}. ` +
      'The sweep stopped.',
  );
}
