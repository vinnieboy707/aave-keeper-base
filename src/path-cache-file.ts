// PURPOSE: The swap path build, kept on disk between processes.
/**
 * The swap path build, kept on disk between processes.
 *
 * An in-process cache helps a restart inside one process. A real restart pays the
 * whole burst again: about forty reads of the reserve list, symbols and pools. So
 * the build is written to a small state file, keyed by chain, contract and block,
 * with a short expiry. A restart reads one file and one block number instead.
 *
 * The file is never trusted blindly. It is refused when it is stale, when it was
 * written for another chain or another contract, when its version is not this
 * version, or when it cannot be parsed. A refusal is a reason string, never an
 * empty plan: a keeper that starts from an empty plan is the failure this repo
 * exists to remove.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';
import type { Address } from 'viem';
import type { BuiltPath, ChainPathsResult } from './chain-paths.js';
import type { TokenFailure } from './chain-paths.js';

/** Bumped when the shape changes, so an old file is refused, not misread. */
export const PATH_CACHE_VERSION = 1;

/** Six hours: long enough to skip a restart storm, short enough to follow an allowlist. */
export const PATH_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export interface PathCacheKey {
  chainId: number;
  contract: Address;
  /** The block the build was read at. A build is valid only for its own block. */
  block: bigint;
  /**
   * Which path list was built, such as the WEETH_DEEPER_POOL flag state. A build
   * for one list is not reused for another; absent means the default list.
   */
  variant?: string;
}

export interface PathCacheEntry extends Omit<PathCacheKey, 'block'> {
  /** JSON has no bigint: the file stores the block as a number. */
  block: number;
  version: number;
  builtAt: number;
  paths: BuiltPath[];
  dropped: { label: string; reason: string }[];
  failures: TokenFailure[];
}

export type PathCacheRead =
  { ok: true; entry: PathCacheEntry } | { ok: false; reason: string };

/** Where the file lives. `state/` is runtime output and is never committed. */
export function pathCachePath(stateDir: string): string {
  return `${stateDir}/swap-paths.json`;
}

/**
 * Why a file cannot be used, or the entry when it can.
 *
 * `expect` says which chain and contract this start needs. `now` is a real time in
 * milliseconds, passed in so a test can hold it still.
 */
export function readPathCache(
  text: string,
  expect: PathCacheKey,
  now: number,
): PathCacheRead {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'the cache file is not valid JSON' };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, reason: 'the cache file is not an object' };
  }
  const entry = parsed as Partial<PathCacheEntry>;
  if (entry.version !== PATH_CACHE_VERSION) {
    return {
      ok: false,
      reason: `the cache file has version ${String(entry.version)}; this build reads ${PATH_CACHE_VERSION}`,
    };
  }
  if (entry.chainId !== expect.chainId) {
    return {
      ok: false,
      reason: `the cache file was built on chain ${String(entry.chainId)}, not ${expect.chainId}`,
    };
  }
  if (String(entry.contract).toLowerCase() !== expect.contract.toLowerCase()) {
    return {
      ok: false,
      reason: `the cache file was built for contract ${String(entry.contract)}, not ${expect.contract}`,
    };
  }
  if (typeof entry.block !== 'number' || BigInt(entry.block) !== expect.block) {
    return {
      ok: false,
      reason: `the cache file was built at block ${String(entry.block)}, not ${expect.block}`,
    };
  }
  if ((entry.variant ?? '') !== (expect.variant ?? '')) {
    return {
      ok: false,
      reason: `the cache file was built for path list "${entry.variant ?? 'default'}", not "${expect.variant ?? 'default'}"`,
    };
  }
  if (typeof entry.builtAt !== 'number' || !Number.isFinite(entry.builtAt)) {
    return { ok: false, reason: 'the cache file has no build time' };
  }
  const age = now - entry.builtAt;
  if (age > PATH_CACHE_TTL_MS) {
    return {
      ok: false,
      reason: `the cache file is stale: built ${Math.round(age / 60_000)} minutes ago`,
    };
  }
  if (age < 0) {
    return {
      ok: false,
      reason:
        'the cache file is stamped in the future; the clock or the file is wrong',
    };
  }
  if (!Array.isArray(entry.paths) || entry.paths.length === 0) {
    return { ok: false, reason: 'the cache file holds no paths' };
  }
  for (const path of entry.paths) {
    if (
      typeof path?.hash !== 'string' ||
      typeof path?.bytes !== 'string' ||
      typeof path?.label !== 'string'
    ) {
      return { ok: false, reason: 'a cached path is malformed' };
    }
  }
  return {
    ok: true,
    entry: {
      version: PATH_CACHE_VERSION,
      chainId: entry.chainId,
      contract: entry.contract as Address,
      block: entry.block,
      ...(entry.variant === undefined ? {} : { variant: entry.variant }),
      builtAt: entry.builtAt,
      paths: entry.paths,
      dropped: Array.isArray(entry.dropped) ? entry.dropped : [],
      failures: Array.isArray(entry.failures) ? entry.failures : [],
    },
  };
}

/** The text to write. A failure means the build is not cached: it is incomplete. */
export function serialisePathCache(
  plan: ChainPathsResult,
  failures: TokenFailure[],
  key: PathCacheKey,
  now: number,
): string {
  const entry: PathCacheEntry = {
    version: PATH_CACHE_VERSION,
    chainId: key.chainId,
    contract: key.contract,
    block: Number(key.block),
    ...(key.variant === undefined || key.variant === '' ? {} : { variant: key.variant }),
    builtAt: now,
    paths: plan.paths,
    dropped: plan.dropped,
    failures,
  };
  return `${JSON.stringify(entry, null, 1)}\n`;
}

/** Writes through a temporary file, so a killed start leaves no half file. */
export function writePathCache(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  writeFileSync(temporary, text, 'utf8');
  renameSync(temporary, file);
}

/** The file this process writes and reads. Runtime state, never committed. */
export function swapPathCacheFile(): string {
  return pathCachePath('state');
}

/**
 * Loads the file for this chain, contract and block, or says why not.
 *
 * A missing file is a reason, not an error: the first start has no cache and
 * must build. A file that cannot be read is also a reason, because a broken
 * state file must not stop a keeper that could simply rebuild.
 */
export function loadPathCache(
  file: string,
  key: PathCacheKey,
  now: number,
): PathCacheRead {
  let text: string | undefined;
  try {
    text = readCacheFile(file);
  } catch (error) {
    return {
      ok: false,
      reason: `the cache file could not be read: ${String(error).slice(0, 120)}`,
    };
  }
  if (text === undefined)
    return { ok: false, reason: 'there is no cache file yet' };
  return readPathCache(text, key, now);
}

/**
 * Writes a good build to the file. A build with a failed read is not cached: it
 * is incomplete, and the next start must read the chain again.
 */
export function savePathCache(
  file: string,
  plan: ChainPathsResult,
  failures: TokenFailure[],
  key: PathCacheKey,
  now: number,
): boolean {
  if (failures.length > 0) return false;
  writePathCache(file, serialisePathCache(plan, failures, key, now));
  return true;
}

/** The file's text, or undefined when it is not there. A read error is thrown. */
function readCacheFile(file: string): string | undefined {
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
}
