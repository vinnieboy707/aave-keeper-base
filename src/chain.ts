import { createPublicClient, createWalletClient, fallback, http, webSocket } from 'viem';
import { base } from 'viem/chains';
import { privateKeyToAccount } from 'viem/accounts';
import type { Config } from './config.js';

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

export function createClient(cfg: Config) {
  return createPublicClient({
    chain: base,
    transport: transport(cfg, 20_000),
    batch: { multicall: true },
    // Base seals a block every 200ms; a 4s (viem default) poll would make the
    // watchlist miss ~20 blocks and the receipt wait needlessly slow.
    pollingInterval: 250,
  });
}

export function createWallet(cfg: Config) {
  if (cfg.privateKey === undefined) throw new Error('PRIVATE_KEY is required to build a wallet');
  const account = privateKeyToAccount(cfg.privateKey);
  return createWalletClient({
    account,
    chain: base,
    transport: transport(cfg, 30_000),
  });
}

export type KeeperClient = ReturnType<typeof createClient>;
export type KeeperWallet = ReturnType<typeof createWallet>;
