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
import {
  catchUpRange,
  catchUpVerdict,
  classifyLiquidation,
  coverageNote,
  coverageOf,
  decodeObservations,
  encodeObservations,
  endsAtOf,
  formatDuration,
  parkUnread,
  planStart,
  rankWatchlist,
  serializeState,
  unreadBlocksOf,
  type AccountRow,
  type BlockWindow,
  type Coverage,
  type HeadstartCounters,
  type HeadstartState,
} from '../src/headstart.js';
import { mapLimit } from '../src/limit.js';
import { log, sleep } from '../src/logger.js';
import { clockSkewMs, headStartMs, hostOf, leadStats, monotonicNowMs, observationStaleness, TIMING } from '../src/timing.js';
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
const EVENT_POLL_MS = TIMING.eventPollMs;
/**
 * Never ask for more than this many blocks in one `eth_getLogs`.
 *
 * The old code asked for `cursor → head` in one call. That works while the
 * keeper is current and fails permanently once it is behind: the range grows
 * until the endpoint refuses it, every retry reuses the same `from` block, and
 * the gap can never close. 2,000 blocks is ~7 minutes of Base and comfortably
 * inside what public endpoints serve; if one refuses it, the backfill halves the
 * window until it answers.
 */
const LOG_WINDOW_BLOCKS = 2_000n;
/** Endpoint calls one catch-up pass may make, so a backlog cannot starve the sweep. */
const MAX_WINDOWS_PER_PASS = 8;
/** The "behind" line is worth repeating, but not every second. */
const BEHIND_WARN_MS = 5 * 60_000;

/** The summary on disk: counters plus the window and timing quality they were counted over. */
interface Summary extends HeadstartCounters {
  startedAt: string;
  endsAt: string;
  /** Left in the window when this process wrote the line (0 once finished). */
  remainingMinutes: number;
  remainingMs: number;
  clockSkewMs: number | null;
  rpcHost: string | null;
  leadMs: { n: number; min: number; median: number; max: number } | null;
  /** Whether the window so far counts as evidence. */
  coverage: Coverage;
  /** The same fact as a sentence, so a blind window cannot be read as a zero. */
  coverageNote: string;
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
    } catch (err) {
      console.warn(
        `headstart: skipped unreadable journal line (${err instanceof Error ? err.message.split('\n')[0] : String(err)})`,
      );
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
  // Clock location: the wall clock is trusted only when it agrees with the
  // chain's newest seal time. Durations never use it; see src/timing.ts.
  const headHeader = await client.getBlock({ blockNumber: head });
  state.clockSkewMs = clockSkewMs(Date.now(), Number(headHeader.timestamp));
  state.rpcHost = hostOf(cfg.rpcUrls[0]);
  append({
    kind: 'clock',
    t: new Date().toISOString(),
    skewMs: state.clockSkewMs,
    host: state.rpcHost,
    block: Number(head),
    blockTs: Number(headHeader.timestamp),
  });
  if (Math.abs(state.clockSkewMs) > TIMING.maxClockSkewMs) {
    log.warn(
      `local wall clock is ${state.clockSkewMs} ms from the newest block seal time (policy ±${TIMING.maxClockSkewMs} ms); timestamps in this chunk are suspect`,
    );
  }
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
  /** Adopted from the endpoint's answer, not assumed: it narrows when one refuses. */
  let logWindow = LOG_WINDOW_BLOCKS;
  let lastBehindWarning = 0;
  // Scheduling runs on the monotonic clock so an NTP step cannot add or skip a
  // sweep. The window's end is pinned to monotonic time once, at process start.
  let lastSweep = 0;
  let lastRank = 0;
  let lastIndexRefresh = monotonicNowMs();
  const windowEndMono = monotonicNowMs() + Math.max(0, endsAt - Date.now());

  const coverageNow = (): Coverage =>
    coverageOf({
      unreadBlocks: counters.unreadBlocks,
      backlogBlocks: counters.backlogBlocks,
      blindAtFinish: counters.blindAtFinish,
      finished: state.finishedAt !== null,
      coverageKnown: counters.coverageKnown,
    });

  const blindNote = (coverage: Coverage): string =>
    coverageNote(coverage, {
      unreadBlocks: counters.unreadBlocks,
      backlogBlocks: counters.backlogBlocks,
      blindAtFinish: counters.blindAtFinish,
      blockTimeMs: TIMING.blockTimeMs,
    });

  const snapshot = (): Summary => {
    const coverage = coverageNow();
    return {
      startedAt: new Date(state.startedAt).toISOString(),
      endsAt: new Date(endsAt).toISOString(),
      remainingMinutes: Math.max(0, Math.round((endsAt - Date.now()) / 60_000)),
      remainingMs: Math.max(0, Math.round(endsAt - Date.now())),
      clockSkewMs: state.clockSkewMs,
      rpcHost: state.rpcHost,
      leadMs: leadStats(state.leadSamples),
      ...counters,
      byVerdict: { ...counters.byVerdict },
      byVerdictSmall: { ...counters.byVerdictSmall },
      coverage,
      coverageNote: blindNote(coverage),
    };
  };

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
    lastRank = monotonicNowMs();
    save();
    append({ kind: 'rank', t: new Date().toISOString(), watched: watchlist.length, borrowers: index.borrowers.size });
  };

  const sweep = async (): Promise<void> => {
    const blockStart = await client.getBlockNumber();
    const began = monotonicNowMs();
    const hits: { user: Address; healthFactor: number; debtUsd: number; pair: string }[] = [];
    await mapLimit(watchlist, CONCURRENCY, async (user) => {
      try {
        const opp = await reader.assess(user);
        if (opp === undefined) return;
        hits.push({
          user,
          healthFactor: opp.healthFactor,
          debtUsd: opp.debtToCoverUsd,
          pair: `${opp.debtAsset.symbol}/${opp.collateralAsset.symbol}`,
        });
      } catch {
        // strict: a failed read is counted, not hidden; the next sweep retries it.
        counters.readErrors += 1;
      }
    });
    // Location of the evidence: the block that was head when the reads finished,
    // not the one they started at. Dating a ~9-block sweep to its first block
    // would overstate the head start; the end block is the earliest moment the
    // result is certainly known. A block already older than the staleness policy
    // cannot date an observation at all, so it is counted and not graded.
    const blockEnd = await client.getBlockNumber();
    let blockTs: number | undefined;
    try {
      const header = await client.getBlock({ blockNumber: blockEnd });
      blockTs = Number(header.timestamp);
    } catch {
      // strict: an unreadable header leaves the block undated, so its hits are counted stale, not graded.
      blockTs = undefined;
    }
    const staleness = blockTs === undefined ? undefined : observationStaleness({ localNowMs: Date.now(), blockTimestampSec: blockTs });
    for (const hit of hits) {
      if (staleness === undefined || staleness.stale) {
        counters.staleObservations += 1;
        continue;
      }
      const key = hit.user.toLowerCase();
      const observed = observations.get(key);
      if (observed !== undefined && blockEnd >= observed.block) continue;
      observations.set(key, { block: blockEnd, blockTs, healthFactor: hit.healthFactor, debtUsd: hit.debtUsd });
      counters.observations += 1;
      append({
        kind: 'obs',
        t: new Date().toISOString(),
        block: Number(blockEnd),
        blockTs: blockTs ?? null,
        ageMs: staleness?.ageMs ?? null,
        user: hit.user,
        healthFactor: hit.healthFactor,
        debtUsd: hit.debtUsd,
        pair: hit.pair,
      });
    }
    counters.sweeps += 1;
    counters.watched = watchlist.length;
    const ms = Math.round(monotonicNowMs() - began);
    log.info(`sweep ${counters.sweeps}: ${hits.length} liquidatable of ${watchlist.length} watched`, {
      blockStart: Number(blockStart),
      block: Number(blockEnd),
      ms,
      ageMs: staleness?.ageMs ?? null,
      stale: staleness === undefined || staleness.stale,
    });
    append({
      kind: 'sweep',
      t: new Date().toISOString(),
      blockStart: Number(blockStart),
      block: Number(blockEnd),
      blockTs: blockTs ?? null,
      ageMs: staleness?.ageMs ?? null,
      watched: watchlist.length,
      unhealthy: hits.length,
      ms,
    });
    save();
  };

  const collect = async (): Promise<void> => {
    const latest = await client.getBlockNumber();
    if (latest < cursor) return;

    // The backlog is measured every pass, so the checkpoint carries it even when
    // nothing else about the pass changes.
    const backlog = Number(latest - cursor) + 1;
    counters.backlogBlocks = backlog;
    counters.coverageKnown = true;
    if (backlog > counters.maxBacklogBlocks) counters.maxBacklogBlocks = backlog;

    // A blind measurement must announce itself rather than sweep quietly.
    const verdict = catchUpVerdict({
      backlogBlocks: backlog,
      remainingMs: Math.max(0, endsAt - Date.now()),
      blockTimeMs: TIMING.blockTimeMs,
    });
    if (verdict.behind && Date.now() - lastBehindWarning >= BEHIND_WARN_MS) {
      lastBehindWarning = Date.now();
      log.error(`headstart is BLIND in ${backlog} unread blocks (${cursor} → ${latest}): ${verdict.reason ?? ''}`);
      append({
        kind: 'behind',
        t: new Date().toISOString(),
        from: Number(cursor),
        to: Number(latest),
        backlog,
        reason: verdict.reason ?? null,
      });
    }

    const fetchWindow = (window: BlockWindow) =>
      client.getLogs({
        address: cfg.poolAddress,
        event: LIQUIDATED,
        fromBlock: window.from,
        toBlock: window.to,
      });

    const result = await catchUpRange({
      from: cursor,
      to: latest,
      maxWindow: logWindow,
      maxWindows: MAX_WINDOWS_PER_PASS,
      fetch: fetchWindow,
    });

    // Adopt what the endpoint will actually serve instead of assuming a width.
    if (result.servedWidth !== null && result.servedWidth < logWindow) {
      logWindow = result.servedWidth;
      log.warn(
        `the endpoint refused a ${LOG_WINDOW_BLOCKS}-block log window; using ${logWindow} blocks for the rest of this chunk`,
      );
      append({ kind: 'window', t: new Date().toISOString(), blocks: Number(logWindow), errors: result.errors });
    }

    counters.readErrors += result.errors;
    const proven = result.cursor;
    let ranges = counters.unreadRanges;
    for (const range of result.unread) ranges = parkUnread(ranges, range, proven);
    counters.unreadRanges = ranges;
    counters.unreadBlocks = unreadBlocksOf(ranges);

    // The cursor advances *after* the logs are graded. A crash mid-batch then
    // re-reads the batch instead of skipping it, and the journal's tx:user keys
    // stop the re-read counting twice.
    for (const entry of result.logs) {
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
      const eventTs = await blockTime(client, entry.blockNumber);
      const { verdict, headStartBlocks } = classifyLiquidation({
        watched: watchlist.some((watched) => watched.toLowerCase() === user.toLowerCase()),
        observed,
        eventBlock: entry.blockNumber,
      });

      const msLead = headStartMs(observed?.blockTs, eventTs);
      if (msLead !== null) {
        state.leadSamples.push(msLead);
        if (state.leadSamples.length > TIMING.sampleCap) state.leadSamples.shift();
      }
      counters.events += 1;
      if (small) counters.smallEvents += 1;
      counters.byVerdict[verdict] += 1;
      if (small) counters.byVerdictSmall[verdict] += 1;
      append({
        kind: 'liq',
        t: new Date().toISOString(),
        block: Number(entry.blockNumber),
        blockTs: eventTs ?? null,
        tx: entry.transactionHash,
        user,
        debtAsset,
        debtRepaid: debtRepaid.toString(),
        debtUsd: debtUsd === undefined ? null : Number(debtUsd.toFixed(2)),
        small,
        liquidator: entry.args.liquidator ?? null,
        verdict,
        headStartBlocks,
        headStartMs: msLead,
      });
      log.info(`LIQUIDATED ${user} ${verdict}${small ? ' (small)' : ''}`, {
        block: Number(entry.blockNumber),
        debtUsd: debtUsd === undefined ? null : Number(debtUsd.toFixed(2)),
      });
      save();
    }

    cursor = proven;
    if (result.logs.length > 0) save();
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
    counters.blindAtFinish = counters.backlogBlocks;
    save();
    releaseLock('finish');
    const coverage = coverageNow();
    if (coverage === 'blind') {
      // The one thing a finished window must never do is turn "unread" into
      // "no opportunities". Say it in the line an operator reads first.
      log.error(
        `headstart finished BLIND: ${blindNote(coverage)}. ` +
          `${counters.events} events were graded, which is not a count of opportunities — do not read the kill criterion off this window.`,
      );
    } else {
      log.info(`headstart finished: ${counters.events} events, ${counters.smallEvents} small`, counters.byVerdictSmall);
    }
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

  while (monotonicNowMs() < windowEndMono) {
    try {
      await collect();
    } catch (err) {
      // A dropped log query is retried from the same cursor next tick.
      counters.readErrors += 1;
      log.warn(`log query failed, retrying from block ${cursor}: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
    }
    if (monotonicNowMs() - lastSweep >= cfg.sweepMs) {
      lastSweep = monotonicNowMs();
      await sweep().catch((err: unknown) => {
        counters.readErrors += 1;
        log.warn(`sweep failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
      });
    }
    if (monotonicNowMs() - lastRank >= 15 * 60_000) await rank();
    if (monotonicNowMs() - lastIndexRefresh >= 60_000) {
      lastIndexRefresh = monotonicNowMs();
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

/**
 * An event block's seal time, cached: the liquidation's own timestamp is its
 * location in chain time, not the moment this process happened to read it.
 */
const blockTimes = new Map<number, number>();

async function blockTime(client: KeeperClient, block: bigint): Promise<number | undefined> {
  const key = Number(block);
  const cached = blockTimes.get(key);
  if (cached !== undefined) return cached;
  try {
    const header = await client.getBlock({ blockNumber: block });
    const ts = Number(header.timestamp);
    blockTimes.set(key, ts);
    if (blockTimes.size > 5_000) blockTimes.clear();
    return ts;
  } catch (err) {
    log.warn(`could not read block ${block} for its timestamp: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
    return undefined;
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
