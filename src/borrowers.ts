// PURPOSE: Borrowers — keeper module. Its exported behavior is guarded by tests and by callers in src/.
/**
 * borrowers — keeper module. Its exported behavior is guarded by tests and by callers in src/.
 */
import { createPublicClient, http, type Address } from 'viem';
import { borrowEvent } from './abi.js';
import type { KeeperClient } from './chain.js';
import { BASE_CHAIN_ID, chainEntry, ETHEREUM_CHAIN_ID } from './chains.js';
import type { Config } from './config.js';
import { log, redactSecrets } from './logger.js';
import { evmScoutTargets, type ScoutBorrowLog } from './scout-targets.mjs';
import { budgetedFetch } from './rate-budget.js';

/**
 * Preferred window in blocks, by chain.
 *
 * Base makes a native block every 200ms and base-rpc.publicnode.com answered a
 * 40,000-block window (278 Borrow logs, 296KB) in 135ms, so a day of history
 * (432,000 blocks) costs 11 calls.
 *
 * Mainnet free hosts cap historical eth_getLogs much lower. Measured on
 * 2026-12-18 over the real Aave Pool at 26,242,168..26,242,792 (625 blocks):
 * eth.drpc.org refused over 100 blocks ("ranges over 100 blocks are not
 * supported on free plan"), ethereum-rpc.publicnode.com returned HTTP 403
 * "Archive requests require a personal token", rpc.flashbots.net returned
 * "pruned history unavailable" on a 125-block call, while
 * mainnet.gateway.tenderly.co and cloudflare-eth.com answered all 625 blocks.
 * A 100-block window answered on drpc (14 logs), Flashbots (14 logs), Tenderly
 * and Cloudflare (14 logs), so mainnet scans use 100-block chunks.
 *
 * Live keeper log, 2026-12-18: rpc.flashbots.net answered HTTP 429 "over rate
 * limit" for every 100-block Borrow chunk, and ethereum-rpc.publicnode.com
 * answered HTTP 403 "Invalid parameters were provided to the RPC method" for
 * every chunk. Flashbots is therefore not asked for Borrow log ranges; the
 * other hosts stay in the list, and a host that answers 403 or 429 is cooled
 * down after one refusal instead of being called again on every chunk.
 */
/**
 * The per-chain Borrow log window and fallback hosts come from
 * config/scout-targets.json. An unknown chain or a FAILED-READ window throws:
 * it never silently inherits Base's window.
 */
function confirmedBorrowLog(chainId: number): ScoutBorrowLog {
  const log = evmScoutTargets(chainId).borrowLog;
  if (log.status !== 'CONFIRMED' || log.chunkBlocks === null) {
    throw new Error(
      `FAILED-READ borrowLog on chain ${chainId}: ${log.reason ?? 'not confirmed'}. Fix: ${log.fix ?? 'confirm the log window'}`,
    );
  }
  return log;
}

/** Never split finer than this; below it a rate limit is not a range problem. */
const MIN_CHUNK_BLOCKS = 25n;
/**
 * Hosts measured to rate-limit mainnet Borrow log ranges. The log scan skips
 * them. They stay in the HTTP read list: only log ranges skip them.
 */
export const BORROW_LOG_SKIP_HOSTS: ReadonlySet<string> = new Set(['rpc.flashbots.net']);
/** A host that answered one of these statuses is not called again until the cooldown ends. */
const COOLDOWN_STATUSES: ReadonlySet<number> = new Set([403, 429]);
/** How long a host that answered 403 or 429 sits out of the Borrow log scan. */
export const DEFAULT_HOST_COOLDOWN_MS = 5 * 60_000;

/**
 * Extra public hosts tried after the configured URLs for the mainnet Borrow
 * log scan. Both answered the full 625-block historical range on 2026-12-18;
 * drpc, Flashbots and publicnode are still tried first from cfg.rpcUrls.
 */
function fallbackHostsFor(chainId: number): readonly string[] {
  return confirmedBorrowLog(chainId).fallbackHosts;
}

export const BORROW_LOG_FALLBACK_URLS: Readonly<Record<number, readonly string[]>> = {
  [ETHEREUM_CHAIN_ID]: fallbackHostsFor(ETHEREUM_CHAIN_ID),
  [BASE_CHAIN_ID]: fallbackHostsFor(BASE_CHAIN_ID),
  [42161]: fallbackHostsFor(42161),
};

/** The chunk size for one chain's Borrow scan, from the scout target registry. */
export function defaultBorrowChunkBlocks(chainId: number): bigint {
  const blocks = confirmedBorrowLog(chainId).chunkBlocks;
  if (blocks === null) throw new Error(`FAILED-READ borrowLog chunkBlocks on chain ${chainId}`);
  return BigInt(blocks);
}

/** One HTTP host for the Borrow log scan; the name is safe to log. */
export interface BorrowLogHost {
  readonly name: string;
  /** Full URL, kept only to scrub it from errors. It is never printed. */
  readonly url?: string;
  getBorrowers(fromBlock: bigint, toBlock: bigint): Promise<readonly Address[]>;
}

/** The log calls this module uses; a test can pass a recorder. */
export interface BorrowLogLogger {
  debug(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export interface BorrowerIndexOptions {
  /** Explicit hosts for a test or a caller that already built clients. */
  hosts?: readonly BorrowLogHost[];
  /** Override the per-chain chunk size. */
  chunkBlocks?: bigint;
  /** Override the smallest split before failing closed. */
  minChunkBlocks?: bigint;
  /** How long a host that answered 403 or 429 is skipped. Default 5 minutes. */
  hostCooldownMs?: number;
  /** Clock for the cooldown; a test can advance it. */
  now?: () => number;
  logger?: BorrowLogLogger;
}

function hostLabel(url: string): string {
  if (!URL.canParse(url)) return 'an unparseable RPC URL';
  return new URL(url).host;
}

/** The configured URLs first, then the measured mainnet fallbacks, deduplicated. */
export function borrowLogHostUrls(cfg: Pick<Config, 'chainId' | 'rpcUrls'>): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string): void => {
    const url = raw.trim();
    if (url === '' || seen.has(url)) return;
    if (BORROW_LOG_SKIP_HOSTS.has(hostLabel(url))) return;
    seen.add(url);
    urls.push(url);
  };
  for (const url of cfg.rpcUrls) add(url);
  for (const url of fallbackHostsFor(cfg.chainId ?? BASE_CHAIN_ID)) add(url);
  return urls;
}

interface HostFailure {
  readonly kind: 'cooldown' | 'failed';
  readonly status: number | undefined;
  readonly message: string;
}

/**
 * Turn a host error into one short line. An HTTP status 403 or 429 is a host
 * refusal, so it becomes a cooldown; the request body some clients append is
 * never kept in the line, and the URL is scrubbed before the message is built.
 */
function failureSummary(err: unknown, url: string, name: string): HostFailure {
  const raw = err instanceof Error ? err.message : String(err);
  const withoutUrl = url === '' ? raw : raw.split(url).join(name);
  const scrubbed = redactSecrets(withoutUrl);
  const statusMatch = /\b(?:Status|HTTP|status)\s*:?\s*(\d{3})\b/.exec(scrubbed);
  const status = statusMatch?.[1] === undefined ? undefined : Number(statusMatch[1]);
  const statusText = status === undefined ? undefined : status;
  if (statusText !== undefined) {
    const details = /^Details:\s*(.+)$/im.exec(scrubbed)?.[1]?.trim();
    const firstLine = scrubbed
      .split(/\r?\n/)
      .map((part) => part.trim())
      .find(
        (part) =>
          part !== '' &&
          /^(?:Status|URL|Request body|Version):/i.test(part) === false,
      );
    const short = details !== undefined && details !== ''
      ? details.slice(0, 160)
      : firstLine !== undefined && new RegExp(`\\b${statusText}\\b`).test(firstLine)
        ? firstLine.slice(0, 160)
        : '';
    const message =
      short === '' ? `HTTP ${statusText}` : short.startsWith(`HTTP ${statusText}`) ? short : `HTTP ${statusText}: ${short}`;
    return { kind: COOLDOWN_STATUSES.has(statusText) ? 'cooldown' : 'failed', status: statusText, message };
  }
  const withoutBody = scrubbed.replace(/Request body:[^\r\n]*/g, '');
  const line = withoutBody
    .split(/\r?\n/)
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .join(' | ');
  return { kind: 'failed', status: undefined, message: line.length > 320 ? `${line.slice(0, 317)}...` : line };
}

function defaultHosts(
  callerClient: KeeperClient,
  cfg: Config,
  pool: Address,
  timeoutMs: number,
): BorrowLogHost[] {
  const chain = chainEntry(cfg.chainId ?? BASE_CHAIN_ID).viemChain;
  const configured = cfg.rpcUrls.map((url) => url.trim()).filter((url) => url !== '').length;
  return borrowLogHostUrls(cfg).map((url, index) => {
    const name = hostLabel(url);
    // With one configured endpoint the caller's client is that host. This
    // keeps an injected client (and its transport) in charge; the measured
    // public fallbacks behind it still use their own HTTP clients.
    if (index === 0 && configured === 1) {
      return {
        name,
        url,
        async getBorrowers(fromBlock: bigint, toBlock: bigint): Promise<readonly Address[]> {
          const logs = await callerClient.getLogs({
            address: pool,
            event: borrowEvent,
            fromBlock,
            toBlock,
          });
          const owners: Address[] = [];
          for (const entry of logs) {
            const owner = entry.args.onBehalfOf;
            if (owner !== undefined) owners.push(owner);
          }
          return owners;
        },
      };
    }
    const client = createPublicClient({
      chain,
      transport: http(url, { retryCount: 0, timeout: timeoutMs, fetchFn: ((input: string | URL | Request, init?: RequestInit) => budgetedFetch(chain.id === BASE_CHAIN_ID ? 'keeper-rpc-base' : chain.id === ETHEREUM_CHAIN_ID ? 'keeper-rpc-mainnet' : 'keeper-rpc-arbitrum', typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url, init)) as typeof fetch }),
    });
    return {
      name,
      url,
      async getBorrowers(fromBlock: bigint, toBlock: bigint): Promise<readonly Address[]> {
        const logs = await client.getLogs({
          address: pool,
          event: borrowEvent,
          fromBlock,
          toBlock,
        });
        const owners: Address[] = [];
        for (const entry of logs) {
          const owner = entry.args.onBehalfOf;
          if (owner !== undefined) owners.push(owner);
        }
        return owners;
      },
    };
  });
}

/**
 * Tracks wallets that currently owe something to the pool.
 *
 * There is no on-chain list of borrowers, so the keeper rebuilds one from Borrow
 * events and keeps it topped up with new blocks. The set only grows during a
 * run; repaid positions simply stop being liquidatable and cost one extra
 * `getUserAccountData` call per pass.
 */
export class BorrowerIndex {
  readonly borrowers = new Set<Address>();
  private nextBlock: bigint;
  private readonly client: KeeperClient;
  private readonly maxBorrowers: number;
  private readonly chunkBlocks: bigint;
  private readonly minChunkBlocks: bigint;
  private readonly hosts: readonly BorrowLogHost[];
  private readonly logger: BorrowLogLogger;
  private readonly hostCooldownMs: number;
  private readonly now: () => number;
  private readonly cooldownUntil = new Map<string, number>();
  private capLogged = false;

  constructor(client: KeeperClient, cfg: Config, startBlock: bigint, options: BorrowerIndexOptions = {}) {
    this.client = client;
    this.maxBorrowers = cfg.maxBorrowers;
    this.nextBlock = startBlock < 0n ? 0n : startBlock;
    this.chunkBlocks = options.chunkBlocks ?? defaultBorrowChunkBlocks(cfg.chainId);
    this.minChunkBlocks = options.minChunkBlocks ?? MIN_CHUNK_BLOCKS;
    this.hosts = options.hosts ?? defaultHosts(this.client, cfg, cfg.poolAddress, 15_000);
    this.logger = options.logger ?? log;
    this.hostCooldownMs = options.hostCooldownMs ?? DEFAULT_HOST_COOLDOWN_MS;
    this.now = options.now ?? (() => Date.now());
    if (this.chunkBlocks <= 0n) throw new Error('Borrow log chunk size must be at least 1 block');
    if (this.minChunkBlocks <= 0n) throw new Error('Borrow log minimum chunk size must be at least 1 block');
    if (this.hostCooldownMs < 0) throw new Error('Borrow log host cooldown must not be negative');
    if (this.hosts.length === 0) throw new Error('no RPC hosts configured for the Borrow log scan');
  }

  add(address: Address): void {
    if (this.borrowers.size >= this.maxBorrowers) return;
    this.borrowers.add(address);
  }

  /** Fetch Borrow events up to the latest block. Returns how many borrowers were added. */
  async refresh(): Promise<number> {
    const latest = await this.client.getBlockNumber();
    if (this.nextBlock > latest) return 0;

    const from = this.nextBlock;
    const startedAt = this.now();
    let added = 0;

    // Advance the cursor only after each chunk is fully read. A failure leaves
    // nextBlock on the first block not yet read, so a retry never skips a range.
    while (this.nextBlock <= latest) {
      const start = this.nextBlock;
      const end = start + this.chunkBlocks - 1n > latest ? latest : start + this.chunkBlocks - 1n;
      added += await this.scanRange(start, end);
      this.nextBlock = end + 1n;
    }

    const elapsedMs = Math.max(0, this.now() - startedAt);
    this.logger.debug(`scanned ${from}..${latest} for Borrow events in ${elapsedMs} ms`, {
      added,
      tracked: this.borrowers.size,
      elapsedMs,
    });
    return added;
  }

  /**
   * Fetch one range. If every host refuses it, split in half and read both
   * halves; fail closed when the range is too small to split. No range is ever
   * skipped, and every host failure names the host, the range and the error.
   */
  private async scanRange(fromBlock: bigint, toBlock: bigint): Promise<number> {
    try {
      const owners = await this.fetchChunk(fromBlock, toBlock);
      let added = 0;
      let skipped = 0;
      for (const owner of owners) {
        if (this.borrowers.has(owner)) continue;
        if (this.borrowers.size >= this.maxBorrowers) {
          skipped += 1;
          continue;
        }
        this.borrowers.add(owner);
        added += 1;
      }
      if (skipped > 0 && !this.capLogged) {
        this.capLogged = true;
        this.logger.warn(
          `borrower cap reached at ${this.maxBorrowers}; the full Borrow log range is still read so no block is skipped`,
          { skippedInRange: skipped },
        );
      }
      return added;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const span = toBlock - fromBlock;
      if (span < this.minChunkBlocks) {
        throw new Error(
          `Borrow log range ${fromBlock}..${toBlock} (${span + 1n} blocks) was refused by every host and cannot be split below ${this.minChunkBlocks} blocks: ${message}`,
        );
      }
      if (this.allHostsCooling()) {
        throw new Error(
          `every host refused Borrow logs for range ${fromBlock}..${toBlock} (${span + 1n} blocks) and every host is in cooldown; no block was skipped and the cursor stays at ${fromBlock}: ${message}`,
        );
      }
      const mid = fromBlock + span / 2n;
      this.logger.warn(`splitting Borrow log range ${fromBlock}..${toBlock} after every host refused: ${message}`);
      const left = await this.scanRange(fromBlock, mid);
      const right = await this.scanRange(mid + 1n, toBlock);
      return left + right;
    }
  }

  /** True when every configured host is inside its cooldown window. */
  private allHostsCooling(): boolean {
    const now = this.now();
    return this.hosts.every((host) => {
      const until = this.cooldownUntil.get(host.name);
      return until !== undefined && now < until;
    });
  }

  /** The next host that is not cooling down, for the failure line only. */
  private nextAvailableHostName(index: number): string | undefined {
    const now = this.now();
    for (let candidate = index + 1; candidate < this.hosts.length; candidate += 1) {
      const host = this.hosts[candidate];
      if (host === undefined) continue;
      const until = this.cooldownUntil.get(host.name);
      if (until === undefined || now >= until) return host.name;
    }
    return undefined;
  }

  /**
   * Try each host in order for one chunk; throw only when every host refuses.
   * A host that answers 403 or 429 is put in cooldown immediately, so later
   * chunks skip it. A host refused for the range alone is not cooled down, so
   * the range split below can retry it on smaller windows.
   */
  private async fetchChunk(fromBlock: bigint, toBlock: bigint): Promise<readonly Address[]> {
    const failures: string[] = [];
    const blocks = toBlock - fromBlock + 1n;
    for (let index = 0; index < this.hosts.length; index += 1) {
      const host = this.hosts[index];
      if (host === undefined) continue;
      const coolingUntil = this.cooldownUntil.get(host.name);
      if (coolingUntil !== undefined) {
        if (this.now() < coolingUntil) {
          failures.push(`${host.name}: host is in cooldown`);
          continue;
        }
        this.cooldownUntil.delete(host.name);
      }
      try {
        return await host.getBorrowers(fromBlock, toBlock);
      } catch (err) {
        const failure = failureSummary(err, host.url ?? '', host.name);
        const error: string = failure.message;
        failures.push(`${host.name}: ${error}`);
        if (failure.kind === 'cooldown') {
          const until = this.now() + this.hostCooldownMs;
          this.cooldownUntil.set(host.name, until);
          const nextName = this.nextAvailableHostName(index);
          const next = nextName === undefined ? 'no host left' : `trying next host ${nextName}`;
          const cooldownSeconds = Math.round(this.hostCooldownMs / 1000);
          this.logger.error(
            `Borrow log host in cooldown: host=${host.name} status=${failure.status} cooldown=${cooldownSeconds}s range=${fromBlock}..${toBlock} error=${error}; ${next}`,
          );
          continue;
        }
        const nextName = this.nextAvailableHostName(index);
        const next = nextName === undefined ? 'no host left' : `trying next host ${nextName}`;
        this.logger.error(
          `Borrow log chunk failed: host=${host.name} range=${fromBlock}..${toBlock} (${blocks} blocks) error=${error}; ${next}`,
        );
      }
    }
    throw new Error(
      `every host refused Borrow logs for range ${fromBlock}..${toBlock} (${blocks} blocks): ${failures.join('; ')}`,
    );
  }
}
