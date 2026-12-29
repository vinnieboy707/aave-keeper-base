/**
 * Reconciliation: do the books and the chain say the same thing?
 *
 * Pure arithmetic, in `src/` rather than in the command, so the tolerance is a
 * tested rule rather than a number typed into a script. `npm run reconcile`
 * reads the real Base balances and feeds them here; a difference beyond the
 * stated tolerance is a failed command, not a warning.
 *
 * The tolerance exists because a wallet is not a ledger: dust arrives from a
 * swap, an airdrop lands, a token rounds. Stating it is the point — a reconcile
 * that always passes because the tolerance is "a bit" is decoration.
 *
 *   allowed = max(|chain| × bps / 10 000, one millionth of a unit)
 *
 * Ten basis points is 0.1%. The dust floor is expressed in the currency's own
 * base units, so it is scale-free: 1 base unit for USDC (6 decimals) and 10^12
 * wei (0.000001 ETH) for an 18-decimal asset.
 */
import type { Address } from 'viem';

export interface CustodyAddresses {
  /** Holds the profit the contract pays out: its immutable owner. */
  profitAt: Address;
  /** Holds the ETH that pays gas: the keeper's signing address. */
  gasAt: Address;
  /** True when one address holds both (single-key setup). */
  same: boolean;
}

/**
 * Which address each part of the books is reconciled against.
 *
 * The contract pays its immutable owner; the keeper signs from the operator.
 * With `policy.requireOperatorSeparation` on, those are different addresses, so
 * reconciling only the signer reports every earned profit as missing from the
 * chain and reconciling only the owner loses the gas wallet. The split lives in
 * one pure function so `ledger:open` and `reconcile` cannot disagree about it.
 *
 * `undefined` means there is no signer, which is the caller's error to report.
 */
export function custodyAddresses(input: { owner?: Address; signer?: Address }): CustodyAddresses | undefined {
  const { owner, signer } = input;
  if (signer === undefined) return undefined;
  const profitAt = owner ?? signer;
  return { profitAt, gasAt: signer, same: profitAt.toLowerCase() === signer.toLowerCase() };
}

/**
 * Turns an RPC setting into a URL an HTTP JSON-RPC client can read.
 *
 * `ws://` and `wss://` become `https://` with the same host, path and query;
 * `http://` and `https://` are returned as given. A missing or unsupported
 * value throws an error that names the setting and never prints the value,
 * because a keyed endpoint URL can carry a secret in its path or query.
 */
export function httpRpcUrl(raw: string | undefined, name = 'BASE_RPC_URL'): string {
  const value = raw?.trim() ?? '';
  if (value === '') throw new Error(`${name} is not set: reconcile needs an HTTP or WebSocket RPC URL`);
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name} is not a valid URL (value not printed)`);
  }
  const scheme = parsed.protocol.toLowerCase();
  if (scheme === 'ws:' || scheme === 'wss:') return `https://${value.slice(value.indexOf('//') + 2)}`;
  if (scheme === 'http:' || scheme === 'https:') return value;
  throw new Error(`${name} must be an HTTP or WebSocket URL; got scheme ${scheme} (value not printed)`);
}

export interface BalanceLine {
  currency: string;
  /** Base units of the currency (wei, 6-decimal units, …). */
  amount: bigint;
  decimals: number;
}

export interface Tolerance {
  /** Basis points of the on-chain balance that count as agreement. */
  bps: number;
  /** Decimal places below which the dust floor is one base unit. */
  dustDecimals: number;
}

export interface Discrepancy {
  currency: string;
  /** What the ledger says the keeper holds. */
  books: bigint;
  /** What the chain says the keeper holds. */
  chain: bigint;
  /** books − chain, so a positive number means the books are optimistic. */
  difference: bigint;
  /** The largest difference that would still have been accepted. */
  allowed: bigint;
  kind: 'books-high' | 'books-low' | 'missing-from-books' | 'missing-on-chain';
  reason: string;
}

export interface ReconcileResult {
  ok: boolean;
  checked: number;
  discrepancies: Discrepancy[];
}

export const DEFAULT_TOLERANCE: Tolerance = { bps: 10, dustDecimals: 6 };

const abs = (value: bigint): bigint => (value < 0n ? -value : value);

/** The largest difference between books and chain that still counts as agreement. */
export function allowanceFor(chainAmount: bigint, decimals: number, tolerance: Tolerance): bigint {
  const proportional = (abs(chainAmount) * BigInt(tolerance.bps)) / 10_000n;
  const dust = 10n ** BigInt(Math.max(0, decimals - tolerance.dustDecimals));
  return proportional > dust ? proportional : dust;
}

function index(lines: readonly BalanceLine[]): Map<string, BalanceLine> {
  const out = new Map<string, BalanceLine>();
  for (const line of lines) {
    if (out.has(line.currency)) {
      throw new Error(`two balance lines for ${line.currency}; sum them before comparing`);
    }
    out.set(line.currency, line);
  }
  return out;
}

/**
 * Compares one set of books with one chain reading.
 *
 * A currency present on only one side is a discrepancy unless the amount on the
 * other side is inside the dust floor: "the chain holds a token the books have
 * never heard of" is exactly the failure a reconcile is for.
 */
export function compareBooks(
  books: readonly BalanceLine[],
  chain: readonly BalanceLine[],
  tolerance: Tolerance = DEFAULT_TOLERANCE,
): ReconcileResult {
  if (!Number.isInteger(tolerance.bps) || tolerance.bps < 0 || tolerance.bps > 10_000) {
    throw new Error(`tolerance.bps must be an integer between 0 and 10000, got ${String(tolerance.bps)}`);
  }

  const bookIndex = index(books);
  const chainIndex = index(chain);
  const currencies = [...new Set([...bookIndex.keys(), ...chainIndex.keys()])].sort();
  const discrepancies: Discrepancy[] = [];

  for (const currency of currencies) {
    const book = bookIndex.get(currency);
    const onChain = chainIndex.get(currency);
    const decimals = onChain?.decimals ?? book?.decimals ?? 18;
    const bookAmount = book?.amount ?? 0n;
    const chainAmount = onChain?.amount ?? 0n;
    const allowed = allowanceFor(chainAmount, decimals, tolerance);
    const difference = bookAmount - chainAmount;

    if (abs(difference) <= allowed) continue;

    const kind: Discrepancy['kind'] =
      onChain === undefined
        ? 'missing-on-chain'
        : book === undefined
          ? 'missing-from-books'
          : difference > 0n
            ? 'books-high'
            : 'books-low';

    discrepancies.push({
      currency,
      books: bookAmount,
      chain: chainAmount,
      difference,
      allowed,
      kind,
      reason:
        kind === 'missing-from-books'
          ? `the chain holds ${currency} the ledger has never recorded`
          : kind === 'missing-on-chain'
            ? `the ledger holds ${currency} the chain does not`
            : `the books are ${difference > 0n ? 'higher' : 'lower'} than the chain by ${abs(difference).toString()} base units, beyond the ${allowed.toString()} allowed`,
    });
  }

  return { ok: discrepancies.length === 0, checked: currencies.length, discrepancies };
}
