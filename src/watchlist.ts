import raw from "./data/watchlist.json";
import type { FeedSource } from "./aave";
import { CHAIN } from "./config";
import { formatCalifornia } from "./format";

interface WatchlistFile {
  readonly chain: { readonly name: string; readonly id: number };
  readonly pool: string;
  readonly block: string;
  readonly readAt: string;
  readonly rule: { readonly minDebtUsd: number; readonly maxHealthFactor: number };
  readonly accounts: readonly { readonly address: string }[];
}

const file = raw as WatchlistFile;

function validateWatchlist(input: WatchlistFile): readonly string[] {
  if (input.chain.id !== CHAIN.chainId) {
    throw new Error(`watchlist chain id is ${input.chain.id}; expected ${CHAIN.chainId}`);
  }
  if (input.pool.toLowerCase() !== CHAIN.pool.toLowerCase()) {
    throw new Error(`watchlist pool is ${input.pool}; expected ${CHAIN.pool}`);
  }
  if (input.accounts.length === 0) throw new Error("watchlist has no accounts");
  const seen = new Set<string>();
  const addresses: string[] = [];
  for (const account of input.accounts) {
    const lower = account.address.toLowerCase();
    if (!/^0x[0-9a-f]{40}$/.test(lower)) throw new Error(`watchlist address is invalid: ${account.address}`);
    if (seen.has(lower)) throw new Error(`watchlist has a duplicate address: ${account.address}`);
    seen.add(lower);
    addresses.push(account.address);
  }
  return addresses;
}

export const WATCHLIST_ADDRESSES = validateWatchlist(file);

export const WATCHLIST_BY_ADDRESS = new Map<string, string>(
  WATCHLIST_ADDRESSES.map((address) => [address.toLowerCase(), address]),
);

/**
 * Copied from aave-keeper-base main, data/liquidation-scout/watchlist.json,
 * fetched 2026-12-30. The count was 95 at the 2026-12-20 Base and Arbitrum
 * scan and 97 after the part 4 mainnet addition (docs/audit/discovery-aave-
 * base-arbitrum-2026-12-20.md). Base and Arbitrum had 0 qualifying accounts.
 */
export const FEED_SOURCE: FeedSource = {
  chain: CHAIN.name,
  chainId: CHAIN.chainId,
  pool: CHAIN.pool,
  multicall3: CHAIN.multicall3,
  watchlist: {
    size: WATCHLIST_ADDRESSES.length,
    builtAtBlock: file.block,
    builtAt: file.readAt,
    builtAtCalifornia: formatCalifornia(new Date(file.readAt)),
    rule: {
      minDebtUsd: file.rule.minDebtUsd,
      maxHealthFactor: file.rule.maxHealthFactor,
    },
    copiedFrom: "vinnieboy707/aave-keeper-base main data/liquidation-scout/watchlist.json",
  },
};
