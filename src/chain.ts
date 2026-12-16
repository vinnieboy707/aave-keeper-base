import { createPublicClient, createWalletClient, fallback, http, webSocket } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { socketClientCache } from 'viem/utils';
import { BASE_CHAIN_ID, chainEntry } from './chains.js';
import type { Config } from './config.js';

/** One cached viem socket client: the URL it belongs to and the close that ends it. */
interface CachedSocketClient {
  readonly url: string;
  close(): void;
}

function transport(cfg: Config, timeout: number) {
  const endpoints = cfg.rpcUrls.map((url) => http(url, { retryCount: 2, retryDelay: 400, timeout }));
  const first = endpoints[0];
  if (first === undefined) throw new Error('no RPC endpoints configured');
  // A websocket removes the poll interval (and the HTTP round trip) from every
  // read, which is worth a block on a 200ms chain. The http endpoints stay
  // behind it, so a dropped socket degrades to polling instead of stopping the
  // keeper; `rank: false` keeps that order instead of re-sorting by latency.
  if (cfg.wsRpcUrl !== undefined) {
    return fallback([webSocket(cfg.wsRpcUrl, { retryCount: 1 }), ...endpoints], { rank: false });
  }
  // With more than one endpoint, fail over instead of dying on a 429.
  return endpoints.length === 1 ? first : fallback(endpoints, { rank: false });
}

/** The viem chain for the configured id, so every client signs on the right one. */
function chainOf(cfg: Config) {
  return chainEntry(cfg.chainId ?? BASE_CHAIN_ID).viemChain;
}

export function createClient(cfg: Config) {
  const chain = chainOf(cfg);
  return createPublicClient({
    chain,
    transport: transport(cfg, 20_000),
    batch: { multicall: true },
    // Base seals a block every 200ms; a 4s (viem default) poll would make the
    // watchlist miss ~20 blocks and the receipt wait needlessly slow. Ethereum
    // mainnet seals every 12s, so the Base cadence there is 48 wasted polls.
    pollingInterval: chain.id === BASE_CHAIN_ID ? 250 : 4_000,
  });
}

export function createWallet(cfg: Config) {
  if (cfg.privateKey === undefined) throw new Error('PRIVATE_KEY is required to build a wallet');
  const account = privateKeyToAccount(cfg.privateKey);
  return createWalletClient({
    account,
    chain: chainOf(cfg),
    transport: transport(cfg, 30_000),
  });
}

export type KeeperClient = ReturnType<typeof createClient>;
export type KeeperWallet = ReturnType<typeof createWallet>;

/**
 * Closes the viem WebSocket sockets cached for one URL.
 *
 * viem's webSocket transport keeps its socket open and runs a ref'd 30 s
 * keep-alive interval, so a keeper whose loop stopped still never exited: it
 * held state/keeper.lock and the next start was refused as a second keeper.
 * Closing the cached client ends that interval and the socket, so the event loop
 * empties, the exit handler releases the lock and the process ends. Only a
 * cached client is closed: a keeper that read over HTTP only opens nothing here.
 */
export function closeRpcSockets(
  url: string | undefined,
  cache: { values(): Iterable<CachedSocketClient> } = socketClientCache,
): number {
  if (url === undefined) return 0;
  let closed = 0;
  for (const client of [...cache.values()]) {
    if (client.url !== url) continue;
    client.close();
    closed += 1;
  }
  return closed;
}
