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
