/**
 * m293 crossing watch runner (read-only).
 *
 *   npm run crossing:watch
 *   npm run crossing:watch -- --reuse-history
 *
 * For every account in the m286 25-row focus list, records the last 30 days of
 * its health from chain history at hourly targets (Multicall3 aggregate3 of 25
 * getUserAccountData calls per hourly block, paced across three archive hosts)
 * and measures how often health fell by 0.005 or more within any 1-hour window.
 * Reads current health and debt twice at one pinned head block (method A
 * Multicall3 aggregate3, viem decode; method B direct eth_call per account on
 * a different host, raw 6-word decode), emits one "NEAR LINE" stdout line for
 * each account with two agreeing reads and health below 1.02, and writes
 * docs/aave/CROSSING-RATE-2026-12-22.md, the recorded history at
 * data/discovery/crossing-history-2026-12-22.json and
 * state/reliquidation/crossing-watch.json.
 *
 * --reuse-history computes from the recorded history file already in the repo
 * (no archive history reads) and still takes fresh current reads.
 * A failed or missing read stays null, never zero. No signing, no send, no key.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createPublicClient,
  decodeFunctionResult,
  encodeFunctionData,
  http,
  parseAbi,
  type Address,
  type Hex,
} from 'viem';
import { mainnet } from 'viem/chains';
import { formatLosAngelesTime } from '../src/health-exact.js';
import {
  buildCrossingWatch,
  HISTORY_DAYS,
  HISTORY_WINDOWS,
  isUsableHealth,
  NEAR_LINE_HEALTH,
  renderCrossingRateMarkdown,
  WINDOW_MS,
  type CrossingWatchReport,
  type HistorySample,
  type WatchAccountInput,
} from '../src/crossing-watch.js';
import type { HealthRead } from '../src/reliquidation-focus.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const HOST_A = 'https://eth.drpc.org';
const HOST_B = 'https://ethereum-rpc.publicnode.com';
const HOST_TENDERLY = 'https://mainnet.gateway.tenderly.co';
const HOST_BLAST = 'https://eth-mainnet.public.blastapi.io';
const ARCHIVE_HOSTS = [HOST_A, HOST_TENDERLY, HOST_BLAST] as const;
const POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2' as const;
const FOCUS_STATE = 'state/reliquidation/focus.json';
const FOCUS_DOC = 'docs/aave/RELIQUIDATION-FOCUS-2026-12-22.md';
const HISTORY_JSON = 'data/discovery/crossing-history-2026-12-22.json';
const STATE_JSON = 'state/reliquidation/crossing-watch.json';
const OUT_DOC = 'docs/aave/CROSSING-RATE-2026-12-22.md';
const HISTORY_METHOD = 'Multicall3 aggregate3 of 25 getUserAccountData calls per hourly block, viem decode';
const METHOD_A = 'Multicall3 aggregate3 of 25 getUserAccountData calls, viem decode';
const METHOD_A_FALLBACK = '25 direct eth_call getUserAccountData requests, viem decode (multicall3 fallback)';
const METHOD_B = 'direct eth_call getUserAccountData, raw 6-word decode';
const HOUR_MS = 3_600_000;
const BLOCK_RESOLVE_CONCURRENCY = 4;
const HISTORY_READ_CONCURRENCY = 3;
const BLOCK_TS_TOLERANCE_MS = 6_000;
const RPC_TIMEOUT_MS = 30_000;
const MAX_ATTEMPTS = 14;

const poolAbi = parseAbi([
  'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)',
]);

interface HostClient {
  host: string;
  client: ReturnType<typeof makeClient>;
}

/** One paced archive host: a minimum gap between requests and a cooldown after a failure. */
interface PacedHost extends HostClient {
  intervalMs: number;
  nextFreeAt: number;
  cooldownUntil: number;
  failures: number;
  ok: number;
}

interface BlockInfo {
  host: string;
  number: number;
  hash: string;
  timestampMs: number;
}

interface FocusRowRef {
  rank: number;
  address: Address;
}

interface FocusState {
  headBlock: number;
  readTimeLa: string;
  rows: FocusRowRef[];
}

interface HistoryAccountFile {
  rank: number;
  address: Address;
  samples: HistorySample[];
}

interface HistoryFile {
  headBlock: number;
  headBlockHash: string;
  headBlockTimeUtc: string;
  readTimeUtc: string;
  readTimeLa: string;
  windowStartUtc: string;
  windowEndUtc: string;
  windowStartLa: string;
  windowEndLa: string;
  focusBlock: number;
  focusReadTimeLa: string;
  focusRows: number;
  unusableSamples: number;
  failures: string[];
  accounts: HistoryAccountFile[];
}

interface HourResult {
  block: number | null;
  timestampMs: number | null;
  healthByAccount: Array<{ healthFactor: number | null }>;
}

function makeClient(host: string) {
  return createPublicClient({ chain: mainnet, transport: http(host, { retryCount: 0, timeout: RPC_TIMEOUT_MS }) });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function firstLine(err: unknown): string {
  if (err instanceof Error) return (err.message.split('\n')[0] ?? err.name).slice(0, 200);
  return String(err).slice(0, 200);
}

/** Record one retry note or failure in a list. */
function warn(notes: string[], message: string): void {
  notes.push(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAddress(value: string): value is Address {
  return /^0x[0-9a-fA-F]{40}$/.test(value);
}

/** Lowercase a validated 20-byte hex address and keep it typed as an address. */
function lowerAddress(value: Address): Address {
  const lower = value.toLowerCase();
  if (!isAddress(lower)) throw new Error(`address is not 20-byte hex: ${value}`);
  return lower;
}

function isoUtc(ms: number): string {
  return new Date(ms).toISOString();
}

async function runPool<T, R>(items: readonly T[], concurrency: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, async () => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      const item = items[index];
      if (item === undefined) return;
      results[index] = await worker(item, index);
    }
  });
  await Promise.all(runners);
  return results;
}

/** Wait for the next paced host that is out of cooldown, then reserve its next slot. */
async function acquireHost(hosts: readonly PacedHost[], cursorRef: { value: number }): Promise<PacedHost> {
  for (;;) {
    const now = Date.now();
    let earliest = Number.POSITIVE_INFINITY;
    for (let offset = 0; offset < hosts.length; offset += 1) {
      const candidate = hosts[(cursorRef.value + offset) % hosts.length];
      if (candidate === undefined) continue;
      const readyAt = Math.max(candidate.nextFreeAt, candidate.cooldownUntil);
      if (readyAt <= now) {
        cursorRef.value += offset + 1;
        candidate.nextFreeAt = now + candidate.intervalMs;
        return candidate;
      }
      earliest = Math.min(earliest, readyAt);
    }
    const waitMs = Math.max(5, Math.min(1500, earliest - now));
    await sleep(waitMs);
  }
}

function hostFailed(host: PacedHost, retryNotes: string[], label: string, err: unknown): void {
  host.failures += 1;
  const cooldownMs = Math.min(30_000, 4_000 * 2 ** Math.min(4, host.failures - 1));
  host.cooldownUntil = Date.now() + cooldownMs;
  warn(retryNotes, `${label} on ${host.host}: ${firstLine(err)} (cooldown ${cooldownMs} ms)`);
}

function hostOk(host: PacedHost): void {
  host.ok += 1;
  host.failures = 0;
}

function parseFocusState(text: string): FocusState {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed) || !Array.isArray(parsed.rows)) throw new Error('focus.json must hold rows');
  const headBlock = parsed.headBlock;
  const readTimeLa = parsed.readTimeLa;
  if (typeof headBlock !== 'number' || !Number.isInteger(headBlock)) throw new Error('focus.json headBlock is missing');
  const rows: FocusRowRef[] = [];
  for (const row of parsed.rows) {
    if (!isRecord(row)) continue;
    const rank = row.rank;
    const address = row.address;
    if (typeof rank !== 'number' || !Number.isInteger(rank)) continue;
    if (typeof address !== 'string' || !isAddress(address)) continue;
    rows.push({ rank, address: lowerAddress(address) });
  }
  if (rows.length === 0) throw new Error('focus.json has no readable rows');
  return { headBlock, readTimeLa: typeof readTimeLa === 'string' ? readTimeLa : 'unknown', rows };
}

function parseHistoryFile(text: string): HistoryFile {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed) || !Array.isArray(parsed.accounts) || !isRecord(parsed.window)) {
    throw new Error('history file must hold window and accounts');
  }
  const window = parsed.window;
  const headBlock = parsed.headBlock;
  const headBlockHash = parsed.headBlockHash;
  const headBlockTimeUtc = parsed.headBlockTimeUtc;
  const readTimeUtc = parsed.readTimeUtc;
  const readTimeLa = parsed.readTimeLa;
  const windowStartUtc = window.startUtc;
  const windowEndUtc = window.endUtc;
  if (typeof headBlock !== 'number' || typeof headBlockHash !== 'string' || typeof headBlockTimeUtc !== 'string') {
    throw new Error('history file head fields are missing');
  }
  if (typeof readTimeUtc !== 'string' || typeof readTimeLa !== 'string' || typeof windowStartUtc !== 'string' || typeof windowEndUtc !== 'string') {
    throw new Error('history file time fields are missing');
  }
  const accounts: HistoryAccountFile[] = [];
  for (const account of parsed.accounts) {
    if (!isRecord(account)) throw new Error('history file account row is not an object');
    const rank = account.rank;
    const address = account.address;
    const rawSamples = account.samples;
    if (typeof rank !== 'number' || typeof address !== 'string' || !isAddress(address) || !Array.isArray(rawSamples)) {
      throw new Error('history file account row is incomplete');
    }
    const samples: HistorySample[] = [];
    for (const raw of rawSamples) {
      if (!Array.isArray(raw)) throw new Error(`history file sample for ${address} is not an array`);
      const block = raw[0];
      const timestampMs = raw[1];
      const healthFactor = raw[2];
      if (typeof timestampMs !== 'number' || !Number.isFinite(timestampMs)) throw new Error(`history file sample for ${address} has no timestamp`);
      samples.push({
        block: typeof block === 'number' && Number.isInteger(block) ? block : null,
        timestampMs,
        healthFactor: typeof healthFactor === 'number' && Number.isFinite(healthFactor) ? healthFactor : null,
      });
    }
    accounts.push({ rank, address: lowerAddress(address), samples });
  }
  if (accounts.length === 0) throw new Error('history file has no accounts');
  const failureList: string[] = [];
  if (Array.isArray(parsed.failures)) {
    for (const item of parsed.failures) if (typeof item === 'string') failureList.push(item);
  }
  const windowStartMs = Date.parse(windowStartUtc);
  const windowEndMs = Date.parse(windowEndUtc);
  const focusBlock = parsed.focusBlock;
  const unusableSamples = parsed.unusableSamples;
  return {
    headBlock,
    headBlockHash,
    headBlockTimeUtc,
    readTimeUtc,
    readTimeLa,
    windowStartUtc,
    windowEndUtc,
    windowStartLa: formatLosAngelesTime(windowStartMs),
    windowEndLa: formatLosAngelesTime(windowEndMs),
    focusBlock: typeof focusBlock === 'number' && Number.isInteger(focusBlock) ? focusBlock : 0,
    focusReadTimeLa: typeof parsed.focusReadTimeLa === 'string' ? parsed.focusReadTimeLa : 'unknown',
    focusRows: typeof parsed.focusRows === 'number' ? parsed.focusRows : accounts.length,
    unusableSamples: typeof unusableSamples === 'number' && Number.isInteger(unusableSamples) ? unusableSamples : 0,
    failures: failureList,
    accounts,
  };
}

function figuresFromRaw(host: string, method: string, totalDebtBase: bigint, healthFactorRaw: bigint): HealthRead {
  return {
    host,
    method,
    healthFactor: Number(healthFactorRaw) / 1e18,
    debtUsd: Number(totalDebtBase) / 1e8,
  };
}

/** Decode the six 32-byte words of getUserAccountData without a library decoder. */
function decodeRawAccountData(data: Hex | undefined): { totalDebtBase: bigint; healthFactorRaw: bigint } | string {
  if (data === undefined) return 'empty return data';
  const hex = data.startsWith('0x') ? data.slice(2) : data;
  const need = 6 * 64;
  if (hex.length < need) return `short return data (${Math.floor(hex.length / 2)} bytes, expected 192)`;
  const body = hex.slice(0, need);
  if (!/^[0-9a-fA-F]+$/.test(body)) return 'non-hex return data';
  const word = (index: number): bigint => BigInt(`0x${body.slice(index * 64, (index + 1) * 64)}`);
  return { totalDebtBase: word(1), healthFactorRaw: word(5) };
}

function historyJsonOf(file: HistoryFile, archiveHosts: readonly string[]): Record<string, unknown> {
  return {
    schema: 'crossing-history/v1',
    readOnly: true,
    source: 'm293 crossing:watch hourly health history on Ethereum mainnet (Aave V3 Pool getUserAccountData)',
    pool: POOL,
    method: HISTORY_METHOD,
    archiveHosts: [...archiveHosts],
    headBlock: file.headBlock,
    headBlockHash: file.headBlockHash,
    headBlockTimeUtc: file.headBlockTimeUtc,
    readTimeUtc: file.readTimeUtc,
    readTimeLa: file.readTimeLa,
    window: {
      days: HISTORY_DAYS,
      hours: HISTORY_WINDOWS,
      stepSeconds: 3600,
      startUtc: file.windowStartUtc,
      endUtc: file.windowEndUtc,
      startLa: file.windowStartLa,
      endLa: file.windowEndLa,
      sampleShape: '[block|null, blockTimestampMs, healthFactor|null]',
    },
    focusBlock: file.focusBlock,
    focusReadTimeLa: file.focusReadTimeLa,
    focusRows: file.focusRows,
    unusableSamples: file.unusableSamples,
    failures: file.failures,
    accounts: file.accounts.map((account) => ({
      rank: account.rank,
      address: account.address,
      samples: account.samples.map((sample) => [sample.block, sample.timestampMs, sample.healthFactor]),
    })),
  };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const reuseHistory = argv.includes('--reuse-history');
  const focusPath = join(ROOT, FOCUS_STATE);
  const historyPath = join(ROOT, HISTORY_JSON);
  const statePath = join(ROOT, STATE_JSON);
  const outPath = join(ROOT, OUT_DOC);
  const retryNotes: string[] = [];
  const failures: string[] = [];

  const archiveHosts: PacedHost[] = [
    { host: HOST_A, client: makeClient(HOST_A), intervalMs: 300, nextFreeAt: 0, cooldownUntil: 0, failures: 0, ok: 0 },
    { host: HOST_TENDERLY, client: makeClient(HOST_TENDERLY), intervalMs: 360, nextFreeAt: 0, cooldownUntil: 0, failures: 0, ok: 0 },
    { host: HOST_BLAST, client: makeClient(HOST_BLAST), intervalMs: 300, nextFreeAt: 0, cooldownUntil: 0, failures: 0, ok: 0 },
  ];
  const archiveCursor = { value: 0 };
  const clientB: HostClient = { host: HOST_B, client: makeClient(HOST_B) };

  // ---- focus list: state file for fresh history, recorded history file for --reuse-history ----
  let focus: FocusState;
  let historyFile: HistoryFile | null = null;
  if (reuseHistory) {
    if (!existsSync(historyPath)) throw new Error(`${HISTORY_JSON} is missing; run npm run crossing:watch without --reuse-history first`);
    historyFile = parseHistoryFile(readFileSync(historyPath, 'utf8'));
    focus = {
      headBlock: historyFile.focusBlock,
      readTimeLa: historyFile.focusReadTimeLa,
      rows: historyFile.accounts.map((account) => ({ rank: account.rank, address: account.address })),
    };
  } else {
    if (!existsSync(focusPath)) throw new Error(`${FOCUS_STATE} is missing; run npm run focus:reliquidation first to write the focus list`);
    focus = parseFocusState(readFileSync(focusPath, 'utf8'));
  }
  const addresses = focus.rows.map((row) => row.address);
  const contracts = addresses.map((address) => ({
    address: POOL,
    abi: poolAbi,
    functionName: 'getUserAccountData',
    args: [address],
  }) as const);

  // ---- 30-day hourly health history ----
  if (historyFile === null) {
    // Head block for the history window, read from the paced archive hosts.
    const historyHead = await acquireHost(archiveHosts, archiveCursor);
    let historyHeadBlock: BlockInfo | null = null;
    for (let attempt = 0; attempt < MAX_ATTEMPTS && historyHeadBlock === null; attempt += 1) {
      const picked = attempt === 0 ? historyHead : await acquireHost(archiveHosts, archiveCursor);
      try {
        const block = await picked.client.getBlock({ blockTag: 'latest' });
        hostOk(picked);
        historyHeadBlock = { host: picked.host, number: Number(block.number), hash: block.hash, timestampMs: Number(block.timestamp) * 1000 };
      } catch (err) {
        hostFailed(picked, retryNotes, 'history head', err);
      }
    }
    if (historyHeadBlock === null) throw new Error('no archive host returned the head block for the history window');
    const historyHeadMs = historyHeadBlock.timestampMs;
    const headNumber = historyHeadBlock.number;
    const windowEndMs = historyHeadMs;
    const windowStartMs = windowEndMs - HISTORY_DAYS * 86_400_000;
    const targets: number[] = [];
    for (let hour = 0; hour <= HISTORY_WINDOWS; hour += 1) targets.push(windowStartMs + hour * HOUR_MS);
    if (targets[targets.length - 1] !== windowEndMs) throw new Error('hourly grid does not end at the history head time');

    const blockTsCache = new Map<number, number>();
    blockTsCache.set(headNumber, windowEndMs);
    const fetchBlockTs = async (blockNumber: number): Promise<number> => {
      const cached = blockTsCache.get(blockNumber);
      if (cached !== undefined) return cached;
      let lastError = 'not tried';
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
        const picked = await acquireHost(archiveHosts, archiveCursor);
        try {
          const block = await picked.client.getBlock({ blockNumber: BigInt(blockNumber) });
          const timestampMs = Number(block.timestamp) * 1000;
          blockTsCache.set(blockNumber, timestampMs);
          hostOk(picked);
          return timestampMs;
        } catch (err) {
          lastError = `${picked.host}: ${firstLine(err)}`;
          hostFailed(picked, retryNotes, `block ${blockNumber} timestamp`, err);
        }
      }
      throw new Error(`no archive host returned block ${blockNumber}: ${lastError}`);
    };

    // Start block: highest block at or before the window start (binary search).
    const lowFloor = Math.max(0, headNumber - 240_000);
    let low = lowFloor;
    let high = headNumber;
    if ((await fetchBlockTs(low)) > windowStartMs) throw new Error(`block ${low} is already after the 30-day window start; widen the search floor`);
    if ((await fetchBlockTs(high - 1)) <= windowStartMs) throw new Error(`block ${headNumber - 1} is not after the window start`);
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2);
      const midTs = await fetchBlockTs(mid);
      if (midTs <= windowStartMs) low = mid;
      else high = mid;
    }
    const startBlock = low;
    const startTs = await fetchBlockTs(startBlock);
    const avgBlockMs = (windowEndMs - startTs) / Math.max(1, headNumber - startBlock);
    console.log(`history: head ${headNumber} at ${isoUtc(windowEndMs)}; 30-day window ${isoUtc(windowStartMs)} to ${isoUtc(windowEndMs)}; start block ${startBlock} at ${isoUtc(startTs)}`);

    const resolveBlock = async (targetMs: number, estimate: number): Promise<number> => {
      let block = Math.min(headNumber, Math.max(0, Math.round(estimate)));
      let ts = await fetchBlockTs(block);
      for (let step = 0; step < 16; step += 1) {
        const error = ts - targetMs;
        if (Math.abs(error) <= BLOCK_TS_TOLERANCE_MS) break;
        const move = Math.round(error / avgBlockMs);
        const delta = move === 0 ? (error > 0 ? -1 : 1) : -move;
        const next = Math.min(headNumber, Math.max(0, block + delta));
        if (next === block) break;
        block = next;
        ts = await fetchBlockTs(block);
      }
      return block;
    };

    const estimates = targets.map((targetMs, hour) =>
      hour === HISTORY_WINDOWS ? headNumber : startBlock + ((targetMs - startTs) * (headNumber - startBlock)) / Math.max(1, windowEndMs - startTs),
    );
    const resolvedBlocks = await runPool(targets, BLOCK_RESOLVE_CONCURRENCY, async (targetMs, hour) => {
      try {
        return await resolveBlock(targetMs, estimates[hour] ?? headNumber);
      } catch (err) {
        warn(failures, `history hour ${hour} block resolution failed: ${firstLine(err)}`);
        return null;
      }
    });
    const resolvedCount = resolvedBlocks.filter((block) => block !== null).length;
    console.log(`history: resolved ${resolvedCount} of ${targets.length} hourly blocks`);

    interface HourRead {
      values: Array<{ healthFactor: number | null }>;
      unusable: string[];
      error?: string;
    }
    const readHour = async (blockNumber: number): Promise<HourRead> => {
      let lastError = 'not tried';
      let lastValues: Array<{ healthFactor: number | null }> | null = null;
      let lastUnusable: string[] = [];
      let lastEntryFailures: string[] = [];
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
        const picked = await acquireHost(archiveHosts, archiveCursor);
        try {
          const results = await picked.client.multicall({ contracts, blockNumber: BigInt(blockNumber), allowFailure: true });
          const values: Array<{ healthFactor: number | null }> = [];
          const unusable: string[] = [];
          const entryFailures: string[] = [];
          results.forEach((result, index) => {
            const address = addresses[index] ?? 'unknown';
            if (result.status === 'success') {
              const figures = result.result;
              const healthFactor = Number(figures[5]) / 1e18;
              if (!isUsableHealth(healthFactor)) {
                unusable.push(address);
                values.push({ healthFactor: null });
                return;
              }
              values.push({ healthFactor });
              return;
            }
            entryFailures.push(`${address}: ${firstLine(result.error)}`);
            values.push({ healthFactor: null });
          });
          if (entryFailures.length === 0) {
            hostOk(picked);
            return { values, unusable };
          }
          hostFailed(picked, retryNotes, `history block ${blockNumber} multicall (${entryFailures.length} entry failures)`, entryFailures[0] ?? 'entry failure');
          lastValues = values;
          lastUnusable = unusable;
          lastEntryFailures = entryFailures;
        } catch (err) {
          lastError = `${picked.host}: ${firstLine(err)}`;
          hostFailed(picked, retryNotes, `history block ${blockNumber} multicall`, err);
        }
      }
      if (lastValues !== null) {
        return {
          values: lastValues,
          unusable: lastUnusable,
          error: `block ${blockNumber} multicall had entry failures after ${MAX_ATTEMPTS} attempts (${lastEntryFailures.length} of ${addresses.length}; first: ${lastEntryFailures[0] ?? 'n/a'})`,
        };
      }
      return { values: addresses.map(() => ({ healthFactor: null })), unusable: [], error: `block ${blockNumber} multicall failed after ${MAX_ATTEMPTS} attempts: ${lastError}` };
    };

    const hours = await runPool(targets, HISTORY_READ_CONCURRENCY, async (_targetMs, hour): Promise<HourResult> => {
      const block = resolvedBlocks[hour] ?? null;
      if (block === null) return { block: null, timestampMs: null, healthByAccount: addresses.map(() => ({ healthFactor: null })) };
      const outcome = await readHour(block);
      if (outcome.error !== undefined) warn(failures, `history hour ${hour}: ${outcome.error}`);
      let timestampMs: number | null = null;
      try {
        timestampMs = await fetchBlockTs(block);
      } catch (err) {
        warn(failures, `history hour ${hour} block ${block} timestamp failed: ${firstLine(err)}`);
      }
      return { block, timestampMs, healthByAccount: outcome.values };
    });

    const accounts: HistoryAccountFile[] = focus.rows.map((row, accountIndex) => ({
      rank: row.rank,
      address: row.address,
      samples: hours.map((hourResult) => ({
        block: hourResult.block,
        timestampMs: hourResult.timestampMs ?? targets[0] ?? windowStartMs,
        healthFactor: hourResult.healthByAccount[accountIndex]?.healthFactor ?? null,
      })),
    }));
    const unusableSamples = accounts.reduce((sum, account) => sum + account.samples.filter((sample) => sample.healthFactor === null).length, 0);

    const historyReadMs = Date.now();
    historyFile = {
      headBlock: historyHeadBlock.number,
      headBlockHash: historyHeadBlock.hash,
      headBlockTimeUtc: isoUtc(historyHeadMs),
      readTimeUtc: new Date(historyReadMs).toISOString(),
      readTimeLa: formatLosAngelesTime(historyReadMs),
      windowStartUtc: isoUtc(windowStartMs),
      windowEndUtc: isoUtc(windowEndMs),
      windowStartLa: formatLosAngelesTime(windowStartMs),
      windowEndLa: formatLosAngelesTime(windowEndMs),
      focusBlock: focus.headBlock,
      focusReadTimeLa: focus.readTimeLa,
      focusRows: focus.rows.length,
      unusableSamples,
      failures: [...failures],
      accounts,
    };
    mkdirSync(dirname(historyPath), { recursive: true });
    writeFileSync(historyPath, `${JSON.stringify(historyJsonOf(historyFile, ARCHIVE_HOSTS))}\n`);
    console.log(`history: wrote ${HISTORY_JSON} (${historyFile.accounts.length} accounts x ${hours.length} hourly samples; null/unusable ${unusableSamples}; failures ${failures.length})`);
  }
  const history = historyFile;
  console.log(`history: using ${HISTORY_JSON}, head block ${history.headBlock} (${history.headBlockHash}), window ${history.windowStartUtc} to ${history.windowEndUtc}, failures ${history.failures.length}`);
  const hostStats = archiveHosts.map((host) => `${host.host} ok=${host.ok} fail=${host.failures}`).join('; ');

  // ---- fresh head and current dual-method reads at one pinned block ----
  const headCandidates: HostClient[] = [
    { host: HOST_A, client: makeClient(HOST_A) },
    clientB,
    { host: HOST_TENDERLY, client: makeClient(HOST_TENDERLY) },
    { host: HOST_BLAST, client: makeClient(HOST_BLAST) },
  ];
  let head: BlockInfo | null = null;
  for (let attempt = 0; attempt < 8 && head === null; attempt += 1) {
    const hostClient = headCandidates[attempt % headCandidates.length];
    if (hostClient === undefined) continue;
    try {
      if (attempt > 0) await sleep(400 * attempt);
      const block = await hostClient.client.getBlock({ blockTag: 'latest' });
      head = { host: hostClient.host, number: Number(block.number), hash: block.hash, timestampMs: Number(block.timestamp) * 1000 };
    } catch (err) {
      warn(retryNotes, `current head on ${hostClient.host}: ${firstLine(err)}`);
    }
  }
  if (head === null) throw new Error('no host returned the current head block');
  const blockNumber = BigInt(head.number);

  const readMethodA = async (): Promise<{ host: string; method: string; call: string; reads: Map<string, HealthRead> }> => {
    const reads = new Map<string, HealthRead>();
    const methodHosts: PacedHost[] = [
      { host: HOST_A, client: makeClient(HOST_A), intervalMs: 0, nextFreeAt: 0, cooldownUntil: 0, failures: 0, ok: 0 },
      { host: HOST_BLAST, client: makeClient(HOST_BLAST), intervalMs: 0, nextFreeAt: 0, cooldownUntil: 0, failures: 0, ok: 0 },
      { host: HOST_TENDERLY, client: makeClient(HOST_TENDERLY), intervalMs: 0, nextFreeAt: 0, cooldownUntil: 0, failures: 0, ok: 0 },
    ];
    for (let attempt = 0; attempt < methodHosts.length * 2; attempt += 1) {
      const picked = methodHosts[attempt % methodHosts.length];
      if (picked === undefined) continue;
      try {
        await sleep(150 + attempt * 250);
        const results = await picked.client.multicall({ contracts, blockNumber, allowFailure: true });
        const entryFailures = results.filter((result) => result.status === 'failure');
        if (entryFailures.length === 0) {
          results.forEach((result, index) => {
            const address = addresses[index];
            if (address === undefined || result.status !== 'success') return;
            const figures = result.result;
            reads.set(address.toLowerCase(), figuresFromRaw(picked.host, METHOD_A, figures[1], figures[5]));
          });
          return { host: picked.host, method: METHOD_A, call: `one eth_call carrying ${addresses.length} getUserAccountData calls`, reads };
        }
        warn(retryNotes, `method A multicall on ${picked.host}: ${entryFailures.length} entry failure(s); trying next host`);
      } catch (err) {
        warn(retryNotes, `method A multicall on ${picked.host}: ${firstLine(err)}; trying next host`);
      }
    }
    // Fallback: direct calls, one account at a time, rotating across the same hosts.
    let fallbackHost = methodHosts[0];
    if (fallbackHost === undefined) throw new Error('method A fallback host table is empty');
    for (const address of addresses) {
      let done = false;
      for (let attempt = 0; attempt < methodHosts.length && !done; attempt += 1) {
        const picked = methodHosts[(attempt + addresses.indexOf(address)) % methodHosts.length];
        if (picked === undefined) continue;
        try {
          await sleep(150);
          const data = encodeFunctionData({ abi: poolAbi, functionName: 'getUserAccountData', args: [address] });
          const response = await picked.client.call({ to: POOL, data, blockNumber });
          if (response.data === undefined) throw new Error('empty return data');
          const decoded = decodeFunctionResult({ abi: poolAbi, functionName: 'getUserAccountData', data: response.data });
          reads.set(address.toLowerCase(), figuresFromRaw(picked.host, METHOD_A_FALLBACK, decoded[1], decoded[5]));
          fallbackHost = picked;
          done = true;
        } catch (err) {
          warn(retryNotes, `method A fallback ${address} on ${picked.host}: ${firstLine(err)}`);
        }
      }
    }
    return { host: fallbackHost.host, method: METHOD_A_FALLBACK, call: `${addresses.length} eth_calls, one per account (multicall3 fallback)`, reads };
  };

  const readMethodB = async (): Promise<Map<string, HealthRead>> => {
    const reads = new Map<string, HealthRead>();
    for (const address of addresses) {
      let done = false;
      let lastError = 'not tried';
      for (let attempt = 0; attempt < 4 && !done; attempt += 1) {
        try {
          await sleep(120 + attempt * 400);
          const data = encodeFunctionData({ abi: poolAbi, functionName: 'getUserAccountData', args: [address] });
          const response = await clientB.client.call({ to: POOL, data, blockNumber });
          const decoded = decodeRawAccountData(response.data);
          if (typeof decoded === 'string') {
            lastError = decoded;
            warn(retryNotes, `method B ${address} on ${clientB.host}: ${decoded}`);
            continue;
          }
          reads.set(address.toLowerCase(), figuresFromRaw(clientB.host, METHOD_B, decoded.totalDebtBase, decoded.healthFactorRaw));
          done = true;
        } catch (err) {
          lastError = firstLine(err);
          warn(retryNotes, `method B ${address} on ${clientB.host}: ${firstLine(err)}`);
        }
      }
      if (!done) {
        warn(failures, `method B ${address} on ${clientB.host}: ${lastError}`);
        reads.set(address.toLowerCase(), { host: clientB.host, method: METHOD_B, healthFactor: null, debtUsd: null, error: lastError });
      }
    }
    return reads;
  };

  const methodA = await readMethodA();
  const readsB = await readMethodB();
  const readTimeMs = Date.now();
  const readTimeUtc = new Date(readTimeMs).toISOString();
  const readTimeLa = formatLosAngelesTime(readTimeMs);

  // ---- build, write, alert ----
  const accountsByAddress = new Map(history.accounts.map((account) => [account.address.toLowerCase(), account]));
  const watchAccounts: WatchAccountInput[] = focus.rows.map((row) => {
    const historyAccount = accountsByAddress.get(row.address.toLowerCase());
    return {
      rank: row.rank,
      address: row.address,
      history: historyAccount?.samples ?? [],
      readA: methodA.reads.get(row.address.toLowerCase()) ?? null,
      readB: readsB.get(row.address.toLowerCase()) ?? null,
    };
  });
  const watch = buildCrossingWatch(watchAccounts);

  const samplesRecorded = history.accounts.reduce((sum, account) => sum + account.samples.length, 0);
  const samplesValid = history.accounts.reduce((sum, account) => sum + account.samples.filter((sample) => isUsableHealth(sample.healthFactor)).length, 0);
  const report: CrossingWatchReport = {
    title: `Crossing watch: 30-day 1-hour fall rate for the ${focus.rows.length} reliquidation focus accounts, 2026-12-22`,
    focusDoc: FOCUS_DOC,
    focusBlock: focus.headBlock,
    focusReadTimeLa: focus.readTimeLa,
    focusRows: focus.rows.length,
    headBlock: head.number,
    headBlockHash: head.hash,
    headBlockTimeLa: formatLosAngelesTime(head.timestampMs),
    headBlockTimeUtc: isoUtc(head.timestampMs),
    headBlockHost: head.host,
    readTimeLa,
    readTimeUtc,
    historyStartUtc: history.windowStartUtc,
    historyEndUtc: history.windowEndUtc,
    historyStartLa: history.windowStartLa,
    historyEndLa: history.windowEndLa,
    historyHours: HISTORY_WINDOWS,
    historyHosts: [...ARCHIVE_HOSTS],
    historyMethod: HISTORY_METHOD,
    historyDataFile: HISTORY_JSON,
    historySamplesExpected: focus.rows.length * (HISTORY_WINDOWS + 1),
    historySamplesRecorded: samplesRecorded,
    historySamplesValid: samplesValid,
    historyUnusableSamples: history.unusableSamples,
    historyFailures: history.failures,
    methodA: { host: methodA.host, method: methodA.method, call: methodA.call },
    methodB: { host: clientB.host, method: METHOD_B, call: `${addresses.length} eth_calls, one per account` },
    failures,
    result: watch,
  };

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, renderCrossingRateMarkdown(report));
  mkdirSync(dirname(statePath), { recursive: true });
  writeFileSync(
    statePath,
    `${JSON.stringify(
      {
        readTimeUtc,
        readTimeLa,
        headBlock: head.number,
        headBlockHash: head.hash,
        historyFile: HISTORY_JSON,
        historyHeadBlock: history.headBlock,
        historyFailures: history.failures,
        failures,
        counts: watch.counts,
        totalWindowsCounted: watch.totalWindowsCounted,
        totalFallWindows: watch.totalFallWindows,
        alerts: watch.nearLine.map((row) => row.alert),
        shortList: watch.shortList.map((row) => row.address),
        rows: watch.rows,
      },
      null,
      2,
    )}\n`,
  );

  // One stdout alert line for each NEAR LINE account (two agreeing reads, health below 1.02).
  for (const row of watch.nearLine) {
    if (row.alert !== null) console.log(row.alert);
  }
  console.log(`crossing watch: block ${head.number} (${head.hash}) on ${head.host}; read ${readTimeLa} (${readTimeUtc})`);
  console.log(`current reads: method A ${methodA.host} (${methodA.method}); method B ${clientB.host} (${METHOD_B})`);
  console.log(`history: ${history.headBlock} (${history.headBlockHash}); ${HISTORY_WINDOWS} hourly windows per account; recorded ${samplesRecorded} samples, ${samplesValid} usable, ${history.unusableSamples} without usable health, ${history.failures.length} history failures; NEAR LINE threshold health below ${NEAR_LINE_HEALTH}; window ${WINDOW_MS / 60_000} minutes`);
  console.log(`host stats: ${hostStats}`);
  console.log(`accounts ${watch.counts.accounts}: with data ${watch.counts.withData}, NO DATA ${watch.counts.noData}, short list ${watch.counts.shortList}, NEAR LINE ${watch.counts.nearLine}, verified ${watch.counts.verified}, unverified or failed ${watch.counts.notVerified}; windows counted ${watch.totalWindowsCounted}, fall windows ${watch.totalFallWindows}`);
  const topFaller = watch.shortList[0];
  if (topFaller !== undefined) {
    console.log(`most frequent faller: rank ${topFaller.rank} ${topFaller.address} fell >= 0.005 in ${topFaller.fallWindows} of ${topFaller.windowsCounted} counted hours (rate ${topFaller.ratePct === null ? 'NO DATA' : `${topFaller.ratePct.toFixed(2)}%`}), biggest 1-hour fall ${(topFaller.biggestFall ?? 0).toFixed(6)}`);
  }
  console.log(`failures: ${failures.length === 0 ? 'none' : failures.join('; ')}`);
  console.log(`retry notes: ${retryNotes.length}`);
  console.log(`wrote ${OUT_DOC}, ${HISTORY_JSON} and ${STATE_JSON}`);
  process.exitCode = watch.counts.notVerified === 0 && history.failures.length === 0 && failures.length === 0 ? 0 : 1;
}

main().catch((err: unknown) => {
  console.error(`crossing watch FAILED: ${firstLine(err)}`);
  process.exitCode = 1;
});
