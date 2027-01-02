// PURPOSE: Native balances across the chains an operator might have funded.
/**
 * Native balances across the chains an operator might have funded.
 *
 * Why this exists: the keeper only spends Base ETH, so a Base-only read is
 * correct and still misleading. A user with 0.003 ETH on Arbitrum was told "no
 * ETH at all", which reads as "your money is gone". Both statements were true
 * about Base and false about the question being asked.
 *
 * The rule: never report a single-chain zero without saying what the other
 * chains hold. `formatChainBalances` and `crossChainNote` are pure so the
 * wording is pinned by tests; only `readNativeBalances` touches the network.
 */
import { createPublicClient, formatEther, http, type Address } from 'viem';
import { budgetedFetch } from './rate-budget.js';

export interface ChainRef {
  name: string;
  chainId: number;
  /** Public read-only endpoint. Only used for this report, never for sending. */
  rpcUrl: string;
}

export interface ChainBalance {
  name: string;
  chainId: number;
  balanceWei: bigint;
  /** Set when the endpoint failed; the row is still reported, never dropped. */
  error?: string;
}

/** Base first: it is the only chain this keeper can spend. */
export const NATIVE_CHAINS: readonly ChainRef[] = [
  { name: 'base', chainId: 8453, rpcUrl: 'https://base-rpc.publicnode.com' },
  { name: 'ethereum', chainId: 1, rpcUrl: 'https://ethereum-rpc.publicnode.com' },
  { name: 'arbitrum', chainId: 42161, rpcUrl: 'https://arbitrum-one-rpc.publicnode.com' },
  { name: 'optimism', chainId: 10, rpcUrl: 'https://optimism-rpc.publicnode.com' },
  { name: 'polygon', chainId: 137, rpcUrl: 'https://polygon-bor-rpc.publicnode.com' },
  { name: 'bnb', chainId: 56, rpcUrl: 'https://bsc-rpc.publicnode.com' },
];

/** Reads every chain in parallel. A failed endpoint becomes an error row. */
export async function readNativeBalances(
  address: Address,
  chains: readonly ChainRef[] = NATIVE_CHAINS,
): Promise<ChainBalance[]> {
  return Promise.all(
    chains.map(async (chain): Promise<ChainBalance> => {
      try {
        const client = createPublicClient({
          transport: http(chain.rpcUrl, { timeout: 12_000, retryCount: 0, fetchFn: ((input: string | URL | Request, init?: RequestInit) => budgetedFetch('keeper-rpc-mainnet', typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url, init)) as typeof fetch }),
        });
        const [balanceWei, chainId] = await Promise.all([
          client.getBalance({ address }),
          client.getChainId(),
        ]);
        if (chainId !== chain.chainId) {
          return { name: chain.name, chainId: chain.chainId, balanceWei: 0n, error: `endpoint is chain ${chainId}` };
        }
        return { name: chain.name, chainId: chain.chainId, balanceWei };
      } catch (err) {
        return {
          name: chain.name,
          chainId: chain.chainId,
          balanceWei: 0n,
          error: err instanceof Error ? err.message.split('\n')[0] : String(err),
        };
      }
    }),
  );
}

/**
 * One line per chain. A chain that could not be read says so; it is never
 * rendered as a zero, because "unknown" and "empty" lead to different actions.
 */
export function formatChainBalances(rows: readonly ChainBalance[], baseChainId = 8453): string[] {
  const width = Math.max(...rows.map((row) => row.name.length));
  return rows.map((row) => {
    const label = row.name.padEnd(width);
    if (row.error !== undefined) return `  ${label}  unavailable (${row.error})`;
    // A long balance (18 decimals + " ETH") is already 24 characters; pad past
    // that so the annotation can never fuse onto the number.
    const amount = `${formatEther(row.balanceWei)} ETH`;
    const suffix = row.chainId === baseChainId ? 'spendable by this keeper' : '';
    return `  ${label}  ${amount.padEnd(26)}${suffix}`.trimEnd();
  });
}

/**
 * The sentence that turns a Base zero into an answer.
 *
 * Returns undefined when Base holds something, or when nothing was found
 * anywhere — in that case the honest output is the per-chain list, not a story
 * about bridging.
 */
export function crossChainNote(rows: readonly ChainBalance[], baseChainId = 8453): string | undefined {
  const base = rows.find((row) => row.chainId === baseChainId);
  if (base === undefined) return undefined;
  if (base.error === undefined && base.balanceWei > 0n) return undefined;

  const funded = rows.filter((row) => row.chainId !== baseChainId && row.error === undefined && row.balanceWei > 0n);
  if (funded.length === 0) {
    if (base.error !== undefined) {
      return `Base could not be read (${base.error}); no other chain holds native funds either — retry before concluding anything`;
    }
    return undefined;
  }

  const listed = funded.map((row) => `${row.name} ${formatEther(row.balanceWei)}`).join(', ');
  return `${funded.length} other chain(s) hold native funds (${listed}); none of it can pay Base gas until it is sent to a Base address`;
}
