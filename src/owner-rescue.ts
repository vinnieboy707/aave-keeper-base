// PURPOSE: The owner-only ERC-20 rescue rules.
/**
 * The owner-only ERC-20 rescue rules.
 *
 * The live contract's `rescueToken(token, to, amount)` accepts any recipient,
 * so the script must not give that choice to a caller or to an environment
 * variable: the destination is always the cold owner wallet. Every refusal here
 * is tested offline and against a mock chain in `tests/owner-rescue.test.ts`.
 *
 * Native ETH is not rescueable on the current contract. A future-version plan
 * lives in `docs/RESCUE.md`; nothing here adds a contract surface.
 */
import { encodeFunctionData, getAddress, isAddress, parseAbi, type Address, type Hex } from 'viem';

/** The only wallet rescued tokens may go to: the cold owner wallet. */
export const RESCUE_OWNER = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a' as const;

/** Owner tooling's own narrow ABI; the keeper's ABI is not widened for it. */
export const RESCUE_ABI = parseAbi([
  'function rescueToken(address token, address to, uint256 amount)',
  'function owner() view returns (address)',
]);

export type RescueDestination = { ok: true; address: Address } | { ok: false; error: string };

/**
 * Resolves the optional `--to` argument. No argument means the cold owner;
 * any other address, including a contract or the operator, is refused.
 */
export function resolveRescueDestination(input: { raw?: string | undefined }): RescueDestination {
  const owner = getAddress(RESCUE_OWNER.toLowerCase());
  const raw = input.raw?.trim();
  if (raw === undefined || raw === '') return { ok: true, address: owner };
  if (!isAddress(raw, { strict: false })) {
    return { ok: false, error: `refusing to rescue: destination "${raw}" is not an address. Nothing was signed.` };
  }
  const destination = getAddress(raw.toLowerCase());
  if (destination !== owner) {
    return {
      ok: false,
      error: `refusing to rescue: destination ${destination} is not the cold owner ${owner}; rescueToken is locked to the cold owner. Nothing was signed.`,
    };
  }
  return { ok: true, address: owner };
}

export interface RescueBalance {
  token: Address;
  symbol: string;
  decimals: number;
  amount: bigint;
}

export interface RescueCall {
  token: Address;
  symbol: string;
  decimals: number;
  to: Address;
  amount: bigint;
  data: Hex;
}

/**
 * Builds one `rescueToken(token, cold owner, amount)` call. There is no
 * recipient argument: the caller passes only the token and the balance, and
 * the encoded recipient is always `RESCUE_OWNER`.
 */
export function rescueCall(input: { token: Address; amount: bigint }): { token: Address; to: Address; amount: bigint; data: Hex } {
  if (input.amount <= 0n) {
    throw new Error(`refusing to build rescueToken for ${input.token}: amount is zero. Nothing was signed.`);
  }
  const owner = getAddress(RESCUE_OWNER.toLowerCase());
  const token = getAddress(input.token.toLowerCase());
  return {
    token,
    to: owner,
    amount: input.amount,
    data: encodeFunctionData({ abi: RESCUE_ABI, functionName: 'rescueToken', args: [token, owner, input.amount] }),
  };
}

/** Keeps only tokens the contract actually holds, and plans one call for each. */
export function planRescue(input: { balances: readonly RescueBalance[] }): { calls: RescueCall[]; skipped: RescueBalance[] } {
  const calls: RescueCall[] = [];
  const skipped: RescueBalance[] = [];
  for (const balance of input.balances) {
    if (balance.amount <= 0n) {
      skipped.push(balance);
      continue;
    }
    const call = rescueCall({ token: balance.token, amount: balance.amount });
    calls.push({
      token: call.token,
      symbol: balance.symbol,
      decimals: balance.decimals,
      to: call.to,
      amount: call.amount,
      data: call.data,
    });
  }
  return { calls, skipped };
}

/**
 * After a rescue receipt, the contract must hold none of that token and the
 * cold owner must have gained the rescued amount. A receipt alone is not proof
 * of where the tokens went.
 */
export function rescueReadbackRefusal(input: {
  label: string;
  contractBalanceAfter: bigint;
  ownerBalanceBefore: bigint;
  ownerBalanceAfter: bigint;
  amount: bigint;
}): string | undefined {
  if (input.contractBalanceAfter !== 0n) {
    return `${input.label}: ${input.contractBalanceAfter} units remain in the contract after the rescue receipt.`;
  }
  if (input.ownerBalanceAfter < input.ownerBalanceBefore + input.amount) {
    return (
      `${input.label}: the cold owner balance rose from ${input.ownerBalanceBefore} to ${input.ownerBalanceAfter}, ` +
      `not by the rescued ${input.amount} units.`
    );
  }
  return undefined;
}
