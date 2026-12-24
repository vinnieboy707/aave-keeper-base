/**
 * The mainnet write path.
 *
 * Every mainnet transaction sent by the keeper goes to Flashbots Protect Fast
 * Mode with a two-block range:
 *
 *   https://rpc.flashbots.net/fast?blockRange=2
 *
 * The URL is fixed here, with no `canRevert` (off by default, so a reverted
 * transaction does not land and cost gas) and no `hint=calldata`. Reads stay on
 * the normal read RPC list in `src/chain.ts`; this module is only for writes.
 *
 * The write provider is a single endpoint. It is never wrapped in a fallback
 * provider with a public RPC: if Flashbots Protect fails, the send fails loudly
 * and the transaction is not broadcast to the public mempool.
 *
 * Sources read 2026-12-23 22:02 PT:
 *   https://docs.flashbots.net/flashbots-protect/settings-guide
 *   https://docs.flashbots.net/flashbots-protect/quick-start
 */
import { http, type Transport } from 'viem';

/** Flashbots Protect Fast Mode, two-block protection range. Exact, fixed URL. */
export const MAINNET_WRITE_URL = 'https://rpc.flashbots.net/fast?blockRange=2';

/** The host the mainnet write path must use. */
export const MAINNET_WRITE_HOST = 'rpc.flashbots.net';

/** Why a URL is not the one allowed mainnet write endpoint, or undefined when it is. */
export function mainnetWriteUrlProblem(rawUrl: string): string | undefined {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    // strict: a malformed URL is returned as a named refusal, never used
    return `write URL is not a valid URL: ${rawUrl}`;
  }
  if (url.protocol !== 'https:') return `write URL must use https: ${rawUrl}`;
  if (url.hostname !== MAINNET_WRITE_HOST) {
    return `write URL host must be ${MAINNET_WRITE_HOST}: ${rawUrl}`;
  }
  if (url.pathname !== '/fast') return `write URL must use the /fast path: ${rawUrl}`;
  if (url.username !== '' || url.password !== '') return `write URL must not carry credentials: ${rawUrl}`;
  if (url.hash !== '') return `write URL must not carry a fragment: ${rawUrl}`;
  if (url.searchParams.get('blockRange') !== '2') {
    return `write URL must keep blockRange=2: ${rawUrl}`;
  }
  for (const key of url.searchParams.keys()) {
    if (key === 'blockRange') continue;
    if (key.toLowerCase() === 'canrevert') return `write URL must not set canRevert: ${rawUrl}`;
    if (key.toLowerCase() === 'hint') return `write URL must not set hint: ${rawUrl}`;
    return `write URL carries an unapproved query parameter ${key}: ${rawUrl}`;
  }
  if (/canRevert/i.test(rawUrl)) return `write URL must not mention canRevert: ${rawUrl}`;
  if (/hint\s*=/i.test(rawUrl)) return `write URL must not carry a hint parameter: ${rawUrl}`;
  return undefined;
}

/** Throws unless the URL is exactly the allowed Flashbots Protect write URL. */
export function assertMainnetWriteUrl(rawUrl: string): void {
  const problem = mainnetWriteUrlProblem(rawUrl);
  if (problem !== undefined) throw new Error(`mainnet write refused: ${problem}`);
  if (rawUrl !== MAINNET_WRITE_URL) {
    throw new Error(`mainnet write refused: write URL must equal ${MAINNET_WRITE_URL}: ${rawUrl}`);
  }
}

/**
 * The single-endpoint mainnet write transport.
 *
 * No fallback, no second host, no public RPC. A rejected HTTP or JSON-RPC
 * response throws out of `http(...)`; the caller must treat that as a failed
 * send and must not retry it on another host.
 */
export function mainnetWriteTransport(timeout = 30_000, fetchFn?: typeof fetch): Transport {
  assertMainnetWriteUrl(MAINNET_WRITE_URL);
  return http(MAINNET_WRITE_URL, {
    retryCount: 0,
    retryDelay: 0,
    timeout,
    ...(fetchFn === undefined ? {} : { fetchFn }),
  });
}
