import { createPublicClient, createWalletClient, fallback, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { chainEntry } from './chains.js';
import type { Config } from './config.js';

function transport(cfg: Config, timeout: number) {
  const endpoints = cfg.rpcUrls.map((url) => http(url, { retryCount: 2, retryDelay: 400, timeout }));
  const first = endpoints[0];
  if (first === undefined) throw new Error('no RPC endpoints configured');
  // With more than one endpoint, fail over instead of dying on a 429.
  return endpoints.length === 1 ? first : fallback(endpoints, { rank: false });
}

export function createClient(cfg: Config) {
  const chain = chainEntry(cfg.chainId);
  return createPublicClient({
    chain: chain.viemChain,
    transport: transport(cfg, 20_000),
    batch: { multicall: true },
    // Base seals a block every 200ms; a 4s (viem default) poll would make the
    // watchlist miss ~20 blocks and the receipt wait needlessly slow. Mainnet is
    // 12s, so its entry sets a slower cadence.
    pollingInterval: chain.pollingIntervalMs,
  });
}

export function createWallet(cfg: Config) {
  if (cfg.privateKey === undefined) throw new Error('PRIVATE_KEY is required to build a wallet');
  const account = privateKeyToAccount(cfg.privateKey);
  return createWalletClient({
    account,
    chain: chainEntry(cfg.chainId).viemChain,
    transport: transport(cfg, 30_000),
  });
}

export type KeeperClient = ReturnType<typeof createClient>;
export type KeeperWallet = ReturnType<typeof createWallet>;
