// PURPOSE: Pure parts of the balance report: target parsing, the status word and the.
/**
 * Pure parts of the balance report: target parsing, the status word and the
 * output lines.
 *
 * They live in `src/` rather than in `scripts/balance.ts` so the two rules an
 * operator depends on can be pinned by tests without an RPC call:
 *
 *   1. A malformed address is an input error, never an empty wallet.
 *   2. A wallet with tokens but no ETH says so, instead of "empty".
 *
 * Both were real defects (see `docs/INCIDENTS.md`, INC-001): the command used to
 * print `0 ETH ... empty, never used` for an address it could not parse, which
 * is indistinguishable from a genuine zero balance.
 */
import { formatEther, formatUnits, getAddress, isAddress, type Address } from 'viem';

export interface TargetParse {
  /** Checksummed, readable addresses, in input order. */
  valid: Address[];
  /** One human-readable reason per rejected entry, including its true length. */
  invalid: string[];
}

/**
 * Splits targets into readable addresses and rejected entries.
 *
 * Rejection is explicit: the original string, whether the `0x` prefix is
 * missing, and how many hex characters it actually has. "39 hex chars, expected
 * 40" is the message that would have caught INC-001 immediately.
 */
export function parseTargets(raw: readonly string[]): TargetParse {
  const valid: Address[] = [];
  const invalid: string[] = [];
  for (const entry of raw) {
    if (isAddress(entry, { strict: false })) {
      valid.push(getAddress(entry.toLowerCase()));
      continue;
    }
    const prefix = /^0x/i.test(entry) ? '' : 'missing 0x prefix, ';
    invalid.push(`${entry} — ${prefix}${entry.replace(/^0x/i, '').length} hex chars, expected 40`);
  }
  return { valid, invalid };
}

/**
 * The word after the balance.
 *
 * Native ETH is what pays gas, so it decides "funded". Tokens are real value but
 * cannot send a transaction, and saying "empty" for them is the exact confusion
 * this report exists to avoid.
 */
export function describeBalance(input: { balanceWei: bigint; nonce: number; tokenCount: number }): string {
  if (input.balanceWei > 0n) return 'funded with ETH';
  if (input.tokenCount > 0) return 'no ETH, tokens only (cannot pay gas)';
  return input.nonce === 0 ? 'empty, never used' : 'empty, used before';
}

/**
 * A token balance as read from the pool's reserve list. `amount` is in the
 * token's own base units, paired with the decimals needed to render it.
 */
export interface HoldingToken {
  symbol: string;
  amount: bigint;
  decimals: number;
}

/**
 * Measured cost of one full-limit liquidation send, in wei: `2,500,000` gas at a
 * `0.0066` gwei base fee plus a `0.3` gwei tip (Base head `66,241,874`). Used to
 * turn a shortfall into a quantity an operator can act on instead of a ratio.
 * See `docs/POLICY.md`, "What the floor buys".
 */
export const MEASURED_SEND_COST_WEI = 766_000_000_000_000n;

/**
 * Why the signer is short, in the terms that decide the next action.
 *
 * Three cases, deliberately distinct, because the fix differs:
 *   - no ETH and no tokens: the funding went to another address or another
 *     chain, or a previous keeper spent it;
 *   - no ETH but reserve tokens: the money arrived, it is just not gas — swap or
 *     send ETH, do not send more of the same token;
 *   - some ETH below the floor: it can pay for part of a send, so top up rather
 *     than start over.
 * This is the same rule `npm run balance` enforces, applied to a `MIN_SIGNER_ETH`
 * shortfall.
 */
export function describeFundingFailure(input: {
  balanceWei: bigint;
  nonce: number;
  requiredWei: bigint;
  tokens: readonly HoldingToken[];
}): string {
  if (input.balanceWei >= input.requiredWei) return 'funded with ETH';
  const cost = formatEther(MEASURED_SEND_COST_WEI);

  if (input.balanceWei === 0n) {
    if (input.tokens.length === 0) {
      return input.nonce === 0
        ? `no ETH and no reserve tokens: nothing has ever arrived at this address (nonce 0) — check the network and the address that was funded; one full-limit send costs ~${cost} ETH`
        : `no ETH and no reserve tokens, though this address has sent before — the gas budget has been spent; one full-limit send costs ~${cost} ETH`;
    }
    const shown = input.tokens
      .slice(0, 3)
      .map((token) => `${token.symbol} ${formatUnits(token.amount, token.decimals)}`)
      .join(', ');
    const more = input.tokens.length > 3 ? ` +${input.tokens.length - 3} more` : '';
    return `no ETH at all — only reserve tokens (${shown}${more}), and tokens cannot pay gas; send Base ETH to the signer (one full-limit send costs ~${cost} ETH)`;
  }

  const sends = input.balanceWei / MEASURED_SEND_COST_WEI;
  if (sends >= 1n) {
    return `holds ${formatEther(input.balanceWei)} ETH, below the ${formatEther(input.requiredWei)} ETH floor — one full-limit send costs ~${cost} ETH, so this balance can pay for about ${sends} normal send${sends === 1n ? '' : 's'}; top up to the ${formatEther(input.requiredWei)} ETH floor`;
  }
  return `holds ${formatEther(input.balanceWei)} ETH, below the ${formatEther(input.requiredWei)} ETH floor — one full-limit send costs ~${cost} ETH, so this balance cannot pay for a normal send`;
}

/** `0xAddr   0 ETH  nonce   0  <status>` — the line an operator reads first. */
export function formatSummaryLine(input: { address: Address; balanceWei: bigint; nonce: number; status: string }): string {
  return `${input.address}  ${formatEther(input.balanceWei).padStart(12)} ETH  nonce ${String(input.nonce).padStart(3)}  ${input.status}`;
}

/**
 * One reserve holding. `symbol` falls back to the token address when the symbol
 * call fails, so an unreadable symbol hides an amount instead of dropping it.
 */
export function formatTokenLine(input: { symbol: string; amount: bigint; decimals: number }): string {
  return `  ${input.symbol.padEnd(10)} ${formatUnits(input.amount, input.decimals)}`;
}
