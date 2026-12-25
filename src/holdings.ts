/**
 * Reserve holdings for one address, read from the Aave pool itself.
 *
 * Walking `Pool.getReservesList()` instead of a hardcoded token list means a
 * reserve that becomes profit, or a token that arrives by mistake, is reported
 * without a code change. Both `npm run balance` and `npm run preflight` use this
 * one reader, so the two commands cannot disagree about what a wallet holds.
 */
import { parseAbi, type Address } from 'viem';
import type { HoldingToken } from './balance-report.js';

/**
 * The one method this reader uses.
 *
 * A chain-specific client (`createPublicClient({ chain: base })`) is not
 * assignable to the bare `PublicClient` type, because the chain changes the
 * decoded block shape. This helper needs `readContract` and nothing else, so it
 * asks for that instead of a client type it would have to fight.
 */
export interface ContractReader {
  readContract(args: {
    address: Address;
    abi: readonly unknown[];
    functionName: string;
    args?: readonly unknown[];
  }): Promise<unknown>;
}

const POOL = parseAbi(['function getReservesList() view returns (address[])']);
const ERC20 = parseAbi([
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function balanceOf(address) view returns (uint256)',
]);

export interface ReserveHoldings {
  /** Size of the pool's reserve list, whether or not this owner holds any. */
  reserveCount: number;
  /** Only the non-zero balances, in reserve order. */
  tokens: HoldingToken[];
}

export async function readReserveHoldings(
  client: ContractReader,
  pool: Address,
  owner: Address,
): Promise<ReserveHoldings> {
  const reserves = (await client.readContract({
    address: pool,
    abi: POOL,
    functionName: 'getReservesList',
  })) as readonly Address[];

  const tokens: HoldingToken[] = [];
  for (const token of reserves) {
    const amount = (await client.readContract({
      address: token,
      abi: ERC20,
      functionName: 'balanceOf',
      args: [owner],
    })) as bigint;
    if (amount === 0n) continue;
    // A reserve whose symbol cannot be read still reports its amount: hiding a
    // balance because a metadata call failed is the original INC-001 bug.
    let symbol: string = token.slice(0, 8);
    let decimals = 18;
    try {
      symbol = (await client.readContract({ address: token, abi: ERC20, functionName: 'symbol' })) as string;
      decimals = Number(await client.readContract({ address: token, abi: ERC20, functionName: 'decimals' }));
    // strict: metadata is display-only; a failed call keeps the address label and 18 decimals so the balance is still reported (INC-001)
    } catch {
      /* keep the address label and 18 decimals rather than hide a balance */
    }
    tokens.push({ symbol, amount, decimals });
  }

  return { reserveCount: reserves.length, tokens };
}
