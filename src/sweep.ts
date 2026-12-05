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
import type { Address } from 'viem';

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
