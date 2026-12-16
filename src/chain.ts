import { createPublicClient, createWalletClient, fallback, http, webSocket } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { getWebSocketRpcClient, socketClientCache } from 'viem/utils';
import { BASE_CHAIN_ID, chainEntry } from './chains.js';
import type { Config } from './config.js';

/**
 * True when an error is Node's `Sent before connected.` WebSocket send race
 * (also reported as ERR_SOCKET_NOT_CONNECTED), including inside a cause chain.
 * Kept in this Tier 0 module so the transport does not depend on the fatal
 * handler; fatal.ts re-exports it for its own callers.
 */
export function socketSendBeforeOpen(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < 6 && current !== undefined && current !== null; depth += 1) {
    const message = current instanceof Error ? current.message : typeof current === 'string' ? current : '';
    const cause = current instanceof Error ? (current as Error & { cause?: unknown }).cause : undefined;
    const code = typeof current === 'object' && current !== null ? (current as { code?: unknown }).code : undefined;
    if (/sent before connected/i.test(message) || code === 'ERR_SOCKET_NOT_CONNECTED') return true;
    current = cause;
  }
  return false;
}

/** One cached viem socket client: the URL it belongs to and the close that ends it. */
interface CachedSocketClient {
  readonly url: string;
  close(): void;
}

type WebSocketTransportFactory = ReturnType<typeof webSocket>;

/**
 * The websocket transport with the startup race closed.
 *
 * `Sent before connected.` is a synchronous send on a socket that is still
 * CONNECTING. Viem's fallback would normally try the next HTTP endpoint, but the
 * error can escape before it does, and the fatal handler then treats it as a
 * crash. Converting that one error into a normal transport failure makes the
 * fallback reach the HTTP endpoint instead.
 */
function guardedWebSocket(url: string): WebSocketTransportFactory {
  const inner = webSocket(url, { retryCount: 1 });
  return ((params: Parameters<WebSocketTransportFactory>[0]) => {
    const transport = inner(params);
    return {
      ...transport,
      async request(...args: Parameters<typeof transport.request>) {
        try {
          return await transport.request(...args);
        } catch (err) {
          if (socketSendBeforeOpen(err)) {
            throw new Error('websocket RPC send before connected; falling back to HTTP');
          }
          throw err;
        }
      },
    };
  }) as WebSocketTransportFactory;
}

/**
 * Waits for the websocket RPC socket to open before the first read.
 *
 * Called before `client.getChainId()` so a slow or refused socket cannot be hit
 * by an immediate read. A failure is reported, never thrown: the HTTP fallback
 * behind the websocket carries startup when the socket does not open.
 */
export interface WarmRpcResult {
  ready: boolean;
  error?: string;
}

export async function prewarmRpcSocket(
  url: string | undefined,
  options: { timeoutMs?: number; open?: (target: string) => Promise<unknown> } = {},
): Promise<WarmRpcResult> {
  if (url === undefined) return { ready: false, error: 'no websocket URL configured' };
  const open = options.open ?? ((target: string) => getWebSocketRpcClient(target));
  const timeoutMs = options.timeoutMs ?? 5_000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      open(url),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`the websocket did not open within ${timeoutMs} ms`));
        }, timeoutMs);
        timer.unref?.();
      }),
    ]);
    return { ready: true };
  } catch (err) {
    return {
      ready: false,
      error: err instanceof Error ? err.message.split('\n')[0] ?? err.name : String(err),
    };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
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
    return fallback([guardedWebSocket(cfg.wsRpcUrl), ...endpoints], { rank: false });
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
