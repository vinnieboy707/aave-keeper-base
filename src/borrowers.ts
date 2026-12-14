import type { Address } from 'viem';
import { borrowEvent } from './abi.js';
import type { KeeperClient } from './chain.js';
import type { Config } from './config.js';
import { log, sleep } from './logger.js';

/**
 * Preferred window in blocks. Base makes a native block every 200ms.
 *
 * Measured against base-rpc.publicnode.com at block 66,517,646: a 2,000-block
 * window answered 10 Borrow logs in 56ms, so a day of history (432,000 blocks)
 * would cost 216 `eth_getLogs` calls. A 40,000-block window answered 278 logs
 * (296KB) in 135ms, so the same day costs 10 calls; 80,000 is refused outright
 * by that endpoint. 40,000 is the largest window that succeeded, and
 * `scanRange` still halves on refusal down to MIN_CHUNK, so a stricter provider
 * degrades instead of failing.
 */
const MAX_CHUNK = 40_000n;
/** Never split finer than this; below it a rate limit is not a range problem. */
const MIN_CHUNK = 250n;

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
  private readonly pool: Address;
  private readonly maxBorrowers: number;

  constructor(client: KeeperClient, cfg: Config, startBlock: bigint) {
    this.client = client;
    this.pool = cfg.poolAddress;
    this.maxBorrowers = cfg.maxBorrowers;
    this.nextBlock = startBlock < 0n ? 0n : startBlock;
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
    let added = 0;

    for (let block = from; block <= latest; block += MAX_CHUNK) {
      const end = block + MAX_CHUNK - 1n > latest ? latest : block + MAX_CHUNK - 1n;
      added += await this.scanRange(block, end);
      if (this.borrowers.size >= this.maxBorrowers) break;
    }

    this.nextBlock = latest + 1n;
    log.debug(`scanned ${from}..${latest} for Borrow events`, {
      added,
      tracked: this.borrowers.size,
    });
    return added;
  }

  /**
   * Fetch one range, splitting it in half if the RPC refuses it. Public
   * endpoints cap both block span and result count with HTTP 429, so shrinking
   * the window is the only way to get the logs out of them.
   */
  private async scanRange(fromBlock: bigint, toBlock: bigint, depth = 0): Promise<number> {
    if (this.borrowers.size >= this.maxBorrowers) return 0;

    try {
      const logs = await this.fetchLogs(fromBlock, toBlock);
      let added = 0;
      for (const entry of logs) {
        const owner = entry.args.onBehalfOf;
        if (owner === undefined || this.borrowers.has(owner)) continue;
        if (this.borrowers.size >= this.maxBorrowers) break;
        this.borrowers.add(owner);
        added += 1;
      }
      return added;
    } catch (err) {
      const span = toBlock - fromBlock;
      if (span < MIN_CHUNK || depth >= 6) {
        const message = err instanceof Error ? err.message.split('\n')[0] : String(err);
        throw new Error(
          `${message} — the Borrow log range ${fromBlock}..${toBlock} (${span} blocks) was refused at every split. ` +
            'Set SCAN_BLOCKS to a smaller window, or use a host that serves eth_getLogs for this range.',
        );
      }

      const mid = fromBlock + span / 2n;
      log.debug(`splitting ${fromBlock}..${toBlock} after RPC refusal`, {
        error: err instanceof Error ? err.message.split('\n')[0] : String(err),
      });
      const left = await this.scanRange(fromBlock, mid, depth + 1);
      const right = await this.scanRange(mid + 1n, toBlock, depth + 1);
      return left + right;
    }
  }

  private async fetchLogs(fromBlock: bigint, toBlock: bigint) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.client.getLogs({
          address: this.pool,
          event: borrowEvent,
          fromBlock,
          toBlock,
        });
      } catch (err) {
        if (attempt >= 3) throw err;
        await sleep(500 * attempt);
      }
    }
  }
}
