/**
 * Head-start measurement — the 72-hour test in docs/PROFIT-OPTIONS.md.
 *
 * One question, logged continuously: when a liquidation lands on Base, had this
 * keeper already priced that position as liquidatable, and how many blocks
 * before the winning transaction? It reads only: it never signs, never sends,
 * and refuses to start unless DRY_RUN is on.
 *
 *   npm run headstart -- --hours 72
 *   npm run headstart -- --hours 72 --resume   continue a checkpointed run
 *   npm run headstart -- --minutes 2           smoke run
 *
 * The 72 hours are the measurement, not one process lifetime. Every sweep and
 * every event writes `logs/headstart-state.json` (clock start, cursor, watchlist,
 * borrower index, observations, counters); `--resume` continues that timer from
 * the saved start rather than starting a new one, so the run can be taken in
 * chunks on a host that does not stay up. The end stays anchored to the saved
 * start: a run that began five hours ago and is resumed with `--hours 72` has 67
 * hours left. A finished run refuses to restart; a missing or unreadable state
 * file starts clean and says so.
 *
 * A position is `early` when a sweep recorded it liquidatable at a block
 * strictly before the liquidation's block, `same-block` when both touched the
 * same block, `missed` when the first observation came after, and `not-watched`
 * when the borrower was never in the measured set. The last two are the answer
 * the memo asks for: if every event is one of them, four-block latency is not
 * winning anything and the $10 should stay unspent.
 *
 * Output: logs/headstart.jsonl (append-only across runs: observations, sweeps,
 * events), logs/headstart-state.json (the checkpoint) and
 * logs/headstart-summary.json (counts by verdict, refreshed after each sweep or
 * event).
 */
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { parseAbiItem, type Address } from 'viem';
import { dataProviderAbi, oracleAbi, poolAbi } from '../src/abi.js';
import { BorrowerIndex } from '../src/borrowers.js';
import { createClient, type KeeperClient } from '../src/chain.js';
import { loadConfig, type Config } from '../src/config.js';
import { classifyLiquidation, rankWatchlist, type AccountRow, type Observation, type Verdict } from '../src/headstart.js';
import {
  decodeObservations,
  emptyCounters,
  encodeObservations,
  endsAtOf,
  formatDuration,
  planStart,
  serializeState,
  type HeadstartCounters,
  type HeadstartState,
} from '../src/headstart-state.js';
import { log, sleep } from '../src/logger.js';
import { MarketReader } from '../src/market.js';
import { loadPolicy } from '../src/policy.js';

const LIQUIDATED = parseAbiItem(
  'event Liquidated(address indexed collateralAsset, address indexed debtAsset, address indexed user, uint256 debtRepaid, uint256 liquidatedCollateralAmount, address liquidator, bool receiveAToken)',
);


const JOURNAL = 'logs/headstart.jsonl';
const SUMMARY = 'logs/headstart-summary.json';
const STATE = 'logs/headstart-state.json';
const LOCK = 'logs/headstart.lock';
/** Watchlist size: small enough to sweep in seconds on a public endpoint. */
const WATCHLIST = 200;
const CONCURRENCY = 10;
const EVENT_POLL_MS = 1_000;

/** The summary on disk: counters plus the window they were counted over. */
interface Summary extends HeadstartCounters {
  startedAt: string;
  endsAt: string;
  /** Left in the window when this process wrote the line (0 once finished). */
  remainingMinutes: number;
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

/**
 * Liquidation keys already in the journal.
 *
 * The cursor is saved with the checkpoint, so a restart may replay the last few
 * seconds of logs. The journal is append-only across runs, which means the
 * replay must not count an event twice — the key is (transaction, user).
 */
function seenLiquidations(): Set<string> {
  const seen = new Set<string>();
  if (!existsSync(JOURNAL)) return seen;
  for (const line of readFileSync(JOURNAL, 'utf8').split('\n')) {
    if (!line.trim().startsWith('{') || !line.includes('"kind":"liq"')) continue;
    try {
      const entry = JSON.parse(line) as { tx?: unknown; user?: unknown };
      if (typeof entry.tx === 'string' && typeof entry.user === 'string') seen.add(`${entry.tx}:${entry.user.toLowerCase()}`);
    } catch {
      // A torn last line from a killed process is ignored; the replay covers it.
    }
  }
  return seen;
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  if (!cfg.dryRun) throw new Error('headstart measures detection only; set DRY_RUN=true');
  mkdirSync('logs', { recursive: true });

  const args = process.argv.slice(2);
  const duration = readDuration(args);
  const plan = planStart({
    resume: args.includes('--resume'),
    raw: existsSync(STATE) ? readFileSync(STATE, 'utf8') : undefined,
    now: Date.now(),
    durationMs: duration.ms,
    durationGiven: duration.given,
  });

  if (plan.kind === 'completed') {
    const ended = new Date(plan.endsAt).toISOString();
    const finished = plan.finishedAt === null ? 'window elapsed' : `finished ${new Date(plan.finishedAt).toISOString()}`;
    throw new Error(`this measurement is already over (${ended}, ${finished}); read logs/headstart-summary.json, or start a new one without --resume`);
  }

  // One writer per checkpoint. Chunking is only safe if two chunks cannot
  // overlap: both would advance the same cursor and save over each other.
  acquireLock();

  const state: HeadstartState = plan.state;
  const counters = state.counters;
  const endsAt = endsAtOf(state);

  if (plan.kind === 'resume') {
    // The gap is evidence: events during it can only grade as missed or
    // not-watched, so the window is checkable for holes afterwards.
    append({
      kind: 'resume',
      t: new Date().toISOString(),
      gapMinutes: Math.max(0, Math.round((Date.now() - state.updatedAt) / 60_000)),
      startedAt: new Date(state.startedAt).toISOString(),
      sweepsBefore: state.counters.sweeps,
      eventsBefore: state.counters.events,
    });
    log.info(`resuming measurement: ${formatDuration(plan.remainingMs)} left of ${formatDuration(state.durationMs)}`, {
      startedAt: new Date(state.startedAt).toISOString(),
      endsAt: new Date(endsAt).toISOString(),
      sweeps: counters.sweeps,
      events: counters.events,
      cursor: state.cursor,
    });
  } else {
    log.info(plan.note, { hours: Number((state.durationMs / 3_600_000).toFixed(2)) });
  }

  const policy = loadPolicy();
  const client = createClient(cfg);
  const head = await client.getBlockNumber();
  const startBlock = head > cfg.scanBlocks ? head - cfg.scanBlocks : 0n;
  const index = new BorrowerIndex(client, cfg, startBlock);
  await index.refresh();
  // The borrower index grows only from Borrow logs. Seeding it from the
  // checkpoint keeps the measured set from depending on how much history this
  // chunk happens to re-scan.
  for (const borrower of state.borrowers) index.add(borrower);

  // Size and price are read at the policy cap so the ranking matches what the
  // keeper would act on, but detection itself is uncapped: an observation is
  // "this position is liquidatable", whether or not policy would take it.
  const reader = new MarketReader(client, cfg);
  const prices = new PriceCache(client, cfg);

  const observations = decodeObservations(state.observations);
  const seen = seenLiquidations();

  let watchlist: Address[] = state.watchlist;
  let cursor = state.cursor === '0' ? head : BigInt(state.cursor);
  let lastSweep = 0;
  let lastRank = 0;
  let lastIndexRefresh = Date.now();

  const snapshot = (): Summary => ({
    startedAt: new Date(state.startedAt).toISOString(),
    endsAt: new Date(endsAt).toISOString(),
    remainingMinutes: Math.max(0, Math.round((endsAt - Date.now()) / 60_000)),
    ...counters,
    byVerdict: { ...counters.byVerdict },
    byVerdictSmall: { ...counters.byVerdictSmall },
  });

  /** Write the checkpoint and the summary. Atomic: a killed write never leaves half a state file. */
  const save = (): void => {
    state.cursor = cursor.toString();
    state.watchlist = [...watchlist];
    state.borrowers = Array.from(index.borrowers);
    state.observations = encodeObservations(observations);
    state.updatedAt = Date.now();
    writeFileSync(`${STATE}.tmp`, serializeState(state));
    renameSync(`${STATE}.tmp`, STATE);
    writeFileSync(SUMMARY, `${JSON.stringify(snapshot(), null, 2)}\n`);
  };

  const rank = async (): Promise<void> => {
    watchlist = await selectWatchlist(client, cfg, Array.from(index.borrowers), counters);
    lastRank = Date.now();
    save();
    append({ kind: 'rank', t: new Date().toISOString(), watched: watchlist.length, borrowers: index.borrowers.size });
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
        const observed = observations.get(user.toLowerCase());
        if (observed === undefined || block < observed.block) {
          observations.set(user.toLowerCase(), {
            block,
            healthFactor: opp.healthFactor,
            debtUsd: opp.debtToCoverUsd,
          });
          counters.observations += 1;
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
        counters.readErrors += 1;
      }
    });
    counters.sweeps += 1;
    counters.watched = watchlist.length;
    log.info(`sweep ${counters.sweeps}: ${unhealthy} liquidatable of ${watchlist.length} watched`, {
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
    save();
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
      const key = `${entry.transactionHash}:${user.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const debtAsset = entry.args.debtAsset;
      const debtRepaid = entry.args.debtRepaid ?? 0n;
      const debtUsd = debtAsset === undefined ? undefined : await prices.usd(debtAsset, debtRepaid);
      const small = debtUsd !== undefined && debtUsd <= policy.maxDebtToCoverUsd;
      const observed = observations.get(user.toLowerCase());
      const { verdict, headStartBlocks } = classifyLiquidation({
        watched: watchlist.some((watched) => watched.toLowerCase() === user.toLowerCase()),
        observed,
        eventBlock: entry.blockNumber,
      });

      counters.events += 1;
      if (small) counters.smallEvents += 1;
      counters.byVerdict[verdict] += 1;
      if (small) counters.byVerdictSmall[verdict] += 1;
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
        headStartBlocks,
      });
      log.info(`LIQUIDATED ${user} ${verdict}${small ? ' (small)' : ''}`, {
        block: Number(entry.blockNumber),
        debtUsd: debtUsd === undefined ? null : Number(debtUsd.toFixed(2)),
      });
      save();
    }
  };

  /** A signal ends this chunk, not the measurement: the clock stays open. */
  const pause = (signal: string): void => {
    save();
    releaseLock(signal);
    log.info(`headstart paused on ${signal}: ${formatDuration(endsAt - Date.now())} left; continue with --resume`, {
      sweeps: counters.sweeps,
      events: counters.events,
    });
    process.exit(0);
  };
  process.on('SIGINT', () => pause('SIGINT'));
  process.on('SIGTERM', () => pause('SIGTERM'));

  const finish = (): void => {
    state.finishedAt = Date.now();
    save();
    releaseLock('finish');
    log.info(`headstart finished: ${counters.events} events, ${counters.smallEvents} small`, counters.byVerdictSmall);
    process.exit(0);
  };

  log.info('headstart measurement running', {
    left: formatDuration(endsAt - Date.now()),
    endsAt: new Date(endsAt).toISOString(),
    borrowers: index.borrowers.size,
    watched: watchlist.length,
  });
  save();
  if (watchlist.length === 0) await rank();
  else append({ kind: 'rank', t: new Date().toISOString(), watched: watchlist.length, borrowers: index.borrowers.size });

  while (Date.now() < endsAt) {
    try {
      await collect();
    } catch (err) {
      // A dropped log query is retried from the same cursor next tick.
      counters.readErrors += 1;
      log.warn(`log query failed, retrying from block ${cursor}: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
    }
    if (Date.now() - lastSweep >= cfg.sweepMs) {
      lastSweep = Date.now();
      await sweep().catch((err: unknown) => {
        counters.readErrors += 1;
        log.warn(`sweep failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
      });
    }
    if (Date.now() - lastRank >= 15 * 60_000) await rank();
    if (Date.now() - lastIndexRefresh >= 60_000) {
      lastIndexRefresh = Date.now();
      await index.refresh().catch((err) => {
        log.warn(`borrower index refresh failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
        return 0;
      });
    }
    await sleep(EVENT_POLL_MS);
  }
  finish();
}

/**
 * Take the single-writer lock, or refuse.
 *
 * A stale lock (host went away without a signal) is detected by pid and
 * removed; a live holder is a hard stop, because two chunks would advance the
 * same cursor and overwrite each other's counters.
 */
let lockHeld = false;

function acquireLock(): void {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = openSync(LOCK, 'wx', 0o600);
      writeFileSync(fd, `${process.pid}\n`);
      closeSync(fd);
      lockHeld = true;
      return;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      const holder = Number(readFileSync(LOCK, 'utf8').trim());
      if (Number.isInteger(holder) && holder > 0 && holder !== process.pid && running(holder)) {
        throw new Error(`another headstart chunk is already running (pid ${holder}); stop it, then start again with --resume`);
      }
      log.warn(`removing a stale headstart lock (pid ${Number.isFinite(holder) ? holder : 'unknown'})`);
      rmSync(LOCK, { force: true });
    }
  }
  throw new Error('could not acquire the headstart lock');
}

function releaseLock(when: string): void {
  if (!lockHeld) return;
  lockHeld = false;
  rmSync(LOCK, { force: true });
  log.debug(`headstart lock released (${when})`);
}

function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    log.debug(`pid ${pid} is not running`, { error: err instanceof Error ? err.message : String(err) });
    return false;
  }
}

/** `--hours 72` (default) or `--minutes N`, plus whether a flag was actually given. */
function readDuration(args: string[]): { ms: number; given: boolean } {
  const read = (flag: string): number | undefined => {
    const at = args.indexOf(flag);
    if (at === -1) return undefined;
    const value = Number(args[at + 1]);
    if (!Number.isFinite(value) || value <= 0) throw new Error(`${flag} needs a positive number`);
    return value;
  };
  const minutes = read('--minutes');
  if (minutes !== undefined) return { ms: minutes * 60_000, given: true };
  const hours = read('--hours');
  return hours === undefined ? { ms: 72 * 3_600_000, given: false } : { ms: hours * 3_600_000, given: true };
}

/**
 * The measured set: the borrowers closest to liquidation, ranked by health
 * factor. Ranking by debt watched the largest positions, which are the ones the
 * $2,500 cap cannot take, so the small liquidations the memo asks about were
 * mostly unwatched. Reading every account through Multicall3 takes seconds;
 * sweeping the whole set one by one would not.
 */
async function selectWatchlist(
  client: KeeperClient,
  cfg: Config,
  borrowers: Address[],
  counters: HeadstartCounters,
): Promise<Address[]> {
  if (borrowers.length === 0) return [];
  const contracts = borrowers.map((user) => ({
    address: cfg.poolAddress,
    abi: poolAbi,
    functionName: 'getUserAccountData' as const,
    args: [user] as const,
  }));
  try {
    const results = await client.multicall({ contracts, allowFailure: true });
    const rows: AccountRow[] = [];
    for (let i = 0; i < results.length; i += 1) {
      const result = results[i];
      const user = borrowers[i];
      if (result === undefined || user === undefined || result.status !== 'success') continue;
      rows.push({ user, debtUsd: Number(result.result[1]) / 1e8, healthFactor: result.result[5] });
    }
    return rankWatchlist(rows, WATCHLIST);
  } catch (err) {
    counters.readErrors += 1;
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
  releaseLock('refused');
  log.error(`headstart refused: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
