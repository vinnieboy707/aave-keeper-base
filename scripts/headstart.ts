/**
 * Head-start measurement — the 72-hour test in docs/PROFIT-OPTIONS.md.
 *
 * One question, logged continuously: when a liquidation lands on Base, had this
 * keeper already priced that position as liquidatable, and how many blocks
 * before the winning transaction? It reads only: it never signs, never sends,
 * and refuses to start unless DRY_RUN is on.
 *
 *   npm run headstart -- --hours 72
 *   npm run headstart -- --minutes 2        smoke run
 *
 * A position is `early` when a sweep recorded it liquidatable at a block
 * strictly before the liquidation's block, `same-block` when both touched the
 * same block, `missed` when the first observation came after, and `not-watched`
 * when the borrower was never in the measured set. The last two are the answer
 * the memo asks for: if every event is one of them, four-block latency is not
 * winning anything and the $10 should stay unspent.
 *
 * Output: logs/headstart.jsonl (observations, sweeps, events) and
 * logs/headstart-summary.json (counts by verdict, refreshed after each event).
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { parseAbiItem, type Address } from 'viem';
import { dataProviderAbi, oracleAbi, poolAbi } from '../src/abi.js';
import { BorrowerIndex } from '../src/borrowers.js';
import { createClient, type KeeperClient } from '../src/chain.js';
import { loadConfig, type Config } from '../src/config.js';
import { log, sleep } from '../src/logger.js';
import { MarketReader } from '../src/market.js';
import { loadPolicy } from '../src/policy.js';

const LIQUIDATED = parseAbiItem(
  'event Liquidated(address indexed collateralAsset, address indexed debtAsset, address indexed user, uint256 debtRepaid, uint256 liquidatedCollateralAmount, address liquidator, bool receiveAToken)',
);


const JOURNAL = 'logs/headstart.jsonl';
const SUMMARY = 'logs/headstart-summary.json';
/** Watchlist size: small enough to sweep in seconds on a public endpoint. */
const WATCHLIST = 200;
const CONCURRENCY = 10;
const EVENT_POLL_MS = 1_000;

type Verdict = 'early' | 'same-block' | 'missed' | 'not-watched';

interface Observation {
  block: bigint;
  healthFactor: number;
  debtUsd: number;
}

interface Summary {
  startedAt: string;
  endsAt: string;
  watched: number;
  sweeps: number;
  observations: number;
  events: number;
  smallEvents: number;
  byVerdict: Record<Verdict, number>;
  byVerdictSmall: Record<Verdict, number>;
  readErrors: number;
}

function emptyVerdicts(): Record<Verdict, number> {
  return { early: 0, 'same-block': 0, missed: 0, 'not-watched': 0 };
}

/** Bounded concurrency, the same shape the keeper uses. */
async function mapLimit<T>(items: readonly T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let index = 0;
  const worker = async (): Promise<void> => {
    while (index < items.length) {
      const item = items[index];
      index += 1;
      if (item === undefined) continue;
      await fn(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, Math.max(1, items.length)) }, worker));
}

function append(line: Record<string, unknown>): void {
  appendFileSync(JOURNAL, `${JSON.stringify(line)}\n`);
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  if (!cfg.dryRun) throw new Error('headstart measures detection only; set DRY_RUN=true');
  mkdirSync('logs', { recursive: true });

  const endsAt = endTime(process.argv.slice(2));
  const policy = loadPolicy();
  const client = createClient(cfg);
  const head = await client.getBlockNumber();
  const startBlock = head > cfg.scanBlocks ? head - cfg.scanBlocks : 0n;
  const index = new BorrowerIndex(client, cfg, startBlock);
  await index.refresh();

  // Size and price are read at the policy cap so the ranking matches what the
  // keeper would act on, but detection itself is uncapped: an observation is
  // "this position is liquidatable", whether or not policy would take it.
  const reader = new MarketReader(client, cfg);
  const prices = new PriceCache(client, cfg);

  const observations = new Map<string, Observation>();
  const summary: Summary = {
    startedAt: new Date().toISOString(),
    endsAt: new Date(endsAt).toISOString(),
    watched: 0,
    sweeps: 0,
    observations: 0,
    events: 0,
    smallEvents: 0,
    byVerdict: emptyVerdicts(),
    byVerdictSmall: emptyVerdicts(),
    readErrors: 0,
  };

  let watchlist: Address[] = [];
  let cursor = head;
  let lastSweep = 0;
  let lastRank = 0;
  let lastIndexRefresh = Date.now();

  const rank = async (): Promise<void> => {
    watchlist = await selectWatchlist(client, cfg, Array.from(index.borrowers), summary);
    lastRank = Date.now();
  };

  const sweep = async (): Promise<void> => {
    const block = await client.getBlockNumber();
    const started = Date.now();
    let unhealthy = 0;
    await mapLimit(watchlist, CONCURRENCY, async (user) => {
      try {
        const opp = await reader.assess(user);
        if (opp === undefined) return;
        unhealthy += 1;
        const seen = observations.get(user.toLowerCase());
        if (seen === undefined || block < seen.block) {
          observations.set(user.toLowerCase(), {
            block,
            healthFactor: opp.healthFactor,
            debtUsd: opp.debtToCoverUsd,
          });
          summary.observations += 1;
          append({
            kind: 'obs',
            t: new Date().toISOString(),
            block: Number(block),
            user,
            healthFactor: opp.healthFactor,
            debtUsd: opp.debtToCoverUsd,
            pair: `${opp.debtAsset.symbol}/${opp.collateralAsset.symbol}`,
          });
        }
      } catch {
        summary.readErrors += 1;
      }
    });
    summary.sweeps += 1;
    summary.watched = watchlist.length;
    log.info(`sweep ${summary.sweeps}: ${unhealthy} liquidatable of ${watchlist.length} watched`, {
      block: Number(block),
      ms: Date.now() - started,
    });
    append({
      kind: 'sweep',
      t: new Date().toISOString(),
      block: Number(block),
      watched: watchlist.length,
      unhealthy,
      ms: Date.now() - started,
    });
  };

  const collect = async (): Promise<void> => {
    const latest = await client.getBlockNumber();
    if (latest < cursor) return;
    const logs = await client.getLogs({
      address: cfg.poolAddress,
      event: LIQUIDATED,
      fromBlock: cursor,
      toBlock: latest,
    });
    cursor = latest + 1n;

    for (const entry of logs) {
      const user = entry.args.user;
      if (user === undefined || entry.blockNumber === null) continue;
      const debtAsset = entry.args.debtAsset;
      const debtRepaid = entry.args.debtRepaid ?? 0n;
      const debtUsd = debtAsset === undefined ? undefined : await prices.usd(debtAsset, debtRepaid);
      const small = debtUsd !== undefined && debtUsd <= policy.maxDebtToCoverUsd;
      const observed = observations.get(user.toLowerCase());
      let verdict: Verdict;
      if (!watchlist.some((watched) => watched.toLowerCase() === user.toLowerCase())) {
        verdict = 'not-watched';
      } else if (observed === undefined) {
        verdict = 'missed';
      } else if (observed.block < entry.blockNumber) {
        verdict = 'early';
      } else if (observed.block === entry.blockNumber) {
        verdict = 'same-block';
      } else {
        verdict = 'missed';
      }

      summary.events += 1;
      if (small) summary.smallEvents += 1;
      summary.byVerdict[verdict] += 1;
      if (small) summary.byVerdictSmall[verdict] += 1;
      append({
        kind: 'liq',
        t: new Date().toISOString(),
        block: Number(entry.blockNumber),
        tx: entry.transactionHash,
        user,
        debtAsset,
        debtRepaid: debtRepaid.toString(),
        debtUsd: debtUsd === undefined ? null : Number(debtUsd.toFixed(2)),
        small,
        liquidator: entry.args.liquidator ?? null,
        verdict,
        headStartBlocks: observed === undefined ? null : Number(entry.blockNumber - observed.block),
      });
      log.info(`LIQUIDATED ${user} ${verdict}${small ? ' (small)' : ''}`, {
        block: Number(entry.blockNumber),
        debtUsd: debtUsd === undefined ? null : Number(debtUsd.toFixed(2)),
      });
      writeFileSync(SUMMARY, `${JSON.stringify(summary, null, 2)}\n`);
    }
  };

  const finish = (): void => {
    writeFileSync(SUMMARY, `${JSON.stringify(summary, null, 2)}\n`);
    log.info(`headstart finished: ${summary.events} events, ${summary.smallEvents} small`, summary.byVerdictSmall);
    process.exit(0);
  };
  process.on('SIGINT', finish);
  process.on('SIGTERM', finish);

  log.info('headstart measurement running', {
    minutes: Math.round((endsAt - Date.now()) / 60_000),
    borrowers: index.borrowers.size,
  });
  writeFileSync(SUMMARY, `${JSON.stringify(summary, null, 2)}\n`);
  await rank();
  append({ kind: 'rank', t: new Date().toISOString(), watched: watchlist.length, borrowers: index.borrowers.size });

  while (Date.now() < endsAt) {
    try {
      await collect();
    } catch (err) {
      // A dropped log query is retried from the same cursor next tick.
      summary.readErrors += 1;
      log.warn(`log query failed, retrying from block ${cursor}: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
    }
    if (Date.now() - lastSweep >= cfg.sweepMs) {
      lastSweep = Date.now();
      await sweep().catch((err: unknown) => {
        summary.readErrors += 1;
        log.warn(`sweep failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
      });
    }
    if (Date.now() - lastRank >= 15 * 60_000) await rank();
    if (Date.now() - lastIndexRefresh >= 60_000) {
      lastIndexRefresh = Date.now();
      await index.refresh().catch((err: unknown) => {
        log.warn(`borrower index refresh failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
        return 0;
      });
    }
    await sleep(EVENT_POLL_MS);
  }
  finish();
}

/** `--hours 72` (default) or `--minutes N` for a smoke run. */
function endTime(args: string[]): number {
  const read = (flag: string): number | undefined => {
    const at = args.indexOf(flag);
    if (at === -1) return undefined;
    const value = Number(args[at + 1]);
    if (!Number.isFinite(value) || value <= 0) throw new Error(`${flag} needs a positive number`);
    return value;
  };
  const minutes = read('--minutes');
  if (minutes !== undefined) return Date.now() + minutes * 60_000;
  return Date.now() + (read('--hours') ?? 72) * 3_600_000;
}

/**
 * The measured set: the borrowers with the largest debt, which is where a
 * liquidation of any size comes from. Reading 5,000 account balances through
 * Multicall3 takes seconds; sweeping them one by one would not.
 */
async function selectWatchlist(client: KeeperClient, cfg: Config, borrowers: Address[], summary: Summary): Promise<Address[]> {
  if (borrowers.length === 0) return [];
  const contracts = borrowers.map((user) => ({
    address: cfg.poolAddress,
    abi: poolAbi,
    functionName: 'getUserAccountData' as const,
    args: [user] as const,
  }));
  try {
    const results = await client.multicall({ contracts, allowFailure: true });
    const ranked: { user: Address; debtUsd: number }[] = [];
    for (let i = 0; i < results.length; i += 1) {
      const result = results[i];
      const user = borrowers[i];
      if (result === undefined || user === undefined || result.status !== 'success') continue;
      const debtUsd = Number(result.result[1]) / 1e8;
      if (debtUsd > 0) ranked.push({ user, debtUsd });
    }
    ranked.sort((a, b) => b.debtUsd - a.debtUsd);
    return ranked.slice(0, WATCHLIST).map((entry) => entry.user);
  } catch (err) {
    summary.readErrors += 1;
    log.warn(`watchlist ranking failed, using the first ${WATCHLIST}: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
    return borrowers.slice(0, WATCHLIST);
  }
}

/** Debt-asset prices for classifying an event as small, cached for a minute. */
class PriceCache {
  private readonly client: KeeperClient;
  private readonly cfg: Config;
  private readonly cache = new Map<string, { at: number; decimals: number; price: number }>();

  constructor(client: KeeperClient, cfg: Config) {
    this.client = client;
    this.cfg = cfg;
  }

  async usd(asset: Address, amount: bigint): Promise<number | undefined> {
    const key = asset.toLowerCase();
    let entry = this.cache.get(key);
    if (entry === undefined || Date.now() - entry.at > 60_000) {
      try {
        const [config, price] = await Promise.all([
          this.client.readContract({
            address: this.cfg.dataProvider,
            abi: dataProviderAbi,
            functionName: 'getReserveConfigurationData',
            args: [asset],
          }),
          this.client.readContract({
            address: this.cfg.oracle,
            abi: oracleAbi,
            functionName: 'getAssetPrice',
            args: [asset],
          }),
        ]);
        entry = { at: Date.now(), decimals: Number(config[0]), price: Number(price) / 1e8 };
        this.cache.set(key, entry);
      } catch (err) {
        log.warn(`debt-asset price unreadable for ${key}: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
        return undefined;
      }
    }
    if (entry.price <= 0) return undefined;
    return (Number(amount) / 10 ** entry.decimals) * entry.price;
  }
}

main().catch((err: unknown) => {
  log.error(`headstart refused: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
