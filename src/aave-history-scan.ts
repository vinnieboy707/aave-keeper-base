// PURPOSE: Resumable Aave V3 Ethereum mainnet Borrow-log history scan.
/**
 * Resumable Aave V3 Ethereum mainnet Borrow-log history scan.
 *
 * The scan is split into fixed, disjoint block chunks. Each chunk is read
 * whole from one host and recorded with its block range, host, UTC read time
 * and Pacific read time. A host failure is recorded as a FAILED attempt and
 * the same chunk is retried on the second host. A chunk is recorded FAILED
 * with null counts only after every host failed; a failed chunk is never
 * recorded as zero logs or zero borrowers. A genuine empty log array is a
 * successful chunk with logCount 0.
 *
 * Checkpoint validation refuses a failed chunk with a numeric count, a skipped
 * planned range, a repeated range and a retry on the same host. Resume keeps
 * every finished chunk and returns only unfinished chunks to fetch.
 *
 * Pure functions only: no filesystem, network, environment or console access.
 */
import { createHash } from 'node:crypto';

export const AAVE_V3_POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2';
export const AAVE_V3_DEPLOYMENT_BLOCK = 16291127;
export const BORROW_TOPIC = '0xb3d084820fb1a9decffb176436bd02558d15fac9b0ddfed8c465bc7359d7dce0';
export const BORROW_EVENT_SIGNATURE = 'Borrow(address,address,address,uint256,uint256,uint256,uint16)';
export const DEFAULT_CHUNK_BLOCKS = 50000;
/** Tenderly public RPC refuses eth_getLogs ranges above 1500 blocks. */
export const SECOND_HOST_MAX_RANGE = 1500;
export const HISTORY_CHECKPOINT_SCHEMA = 'aave-history-scan-checkpoint/v1';
export const HISTORY_SCAN_SCHEMA = 'aave-history-scan/v1';
export const HISTORY_SCAN_HOSTS = ['etherscan-v2', 'tenderly-rpc'] as const;

export interface ChunkRange {
  index: number;
  fromBlock: number;
  toBlock: number;
}

export interface HistoryScanPlan {
  fromBlock: number;
  toBlock: number;
  chunkBlocks: number;
  chunkCount: number;
  chunks: ChunkRange[];
}

export interface ChunkAttempt {
  host: string;
  status: 'FAILED';
  readAtUtc: string;
  readAtPt: string;
  error: string;
}

export interface ChunkDone extends ChunkRange {
  status: 'done';
  host: string;
  readAtUtc: string;
  readAtPt: string;
  logCount: number;
  borrowerCount: number;
  borrowerDigest: string;
  attempts: ChunkAttempt[];
}

export interface ChunkFailed extends ChunkRange {
  status: 'FAILED';
  host: null;
  readAtUtc: string;
  readAtPt: string;
  logCount: null;
  borrowerCount: null;
  borrowerDigest: null;
  attempts: ChunkAttempt[];
  error: string;
}

export type ChunkRecord = ChunkDone | ChunkFailed;

export type FetchHistoryChunk = (range: ChunkRange, host: string) => Promise<unknown[]>;

export interface ChunkScanResult {
  record: ChunkRecord;
  borrowers: string[] | null;
}

export interface ScanChunkOptions {
  range: ChunkRange;
  hosts: readonly string[];
  fetchChunk: FetchHistoryChunk;
  now: () => Date;
  onAttemptFailed?: (range: ChunkRange, attempt: ChunkAttempt) => void;
}

export interface HistoryScanRunOptions {
  plan: HistoryScanPlan;
  existing: readonly ChunkRecord[];
  hosts: readonly string[];
  fetchChunk: FetchHistoryChunk;
  now: () => Date;
  maxChunks?: number;
  onAttemptFailed?: (range: ChunkRange, attempt: ChunkAttempt) => void;
  onRecord?: (record: ChunkRecord, borrowers: string[] | null, chunks: ChunkRecord[]) => void;
}

export interface HistoryScanRunResult {
  chunks: ChunkRecord[];
  fetched: number[];
  failed: ChunkFailed | null;
  borrowersByChunk: Map<number, string[]>;
}

const PACIFIC_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  timeZoneName: 'short',
});

/** Format one moment as `YYYY-MM-DD HH:mm:ss PST|PDT` in America/Los_Angeles. */
export function formatPacificTime(date: Date): string {
  if (Number.isNaN(date.getTime())) throw new Error('cannot format an invalid date as Pacific time');
  const parts = PACIFIC_FORMAT.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes): string => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')} ${get('timeZoneName')}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isWholeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

/** Build the fixed, disjoint chunk grid that covers every block once. */
export function planHistoryScan(input: { fromBlock: number; toBlock: number; chunkBlocks: number }): HistoryScanPlan {
  const { fromBlock, toBlock, chunkBlocks } = input;
  if (!isWholeNumber(fromBlock) || fromBlock < 0) {
    throw new Error(`fromBlock must be a non-negative whole number, got ${String(fromBlock)}`);
  }
  if (!isWholeNumber(toBlock) || toBlock < 0) {
    throw new Error(`toBlock must be a non-negative whole number, got ${String(toBlock)}`);
  }
  if (toBlock < fromBlock) throw new Error(`toBlock ${toBlock} is below fromBlock ${fromBlock}`);
  if (!isWholeNumber(chunkBlocks) || chunkBlocks <= 0) {
    throw new Error(`chunkBlocks must be a positive whole number, got ${String(chunkBlocks)}`);
  }
  const chunks: ChunkRange[] = [];
  for (let from = fromBlock; from <= toBlock; from += chunkBlocks) {
    const to = Math.min(toBlock, from + chunkBlocks - 1);
    chunks.push({ index: chunks.length, fromBlock: from, toBlock: to });
  }
  return { fromBlock, toBlock, chunkBlocks, chunkCount: chunks.length, chunks };
}

/**
 * Validate the raw log response and return the sorted unique `onBehalfOf`
 * addresses. Any malformed log throws, so a bad response is a FAILED host
 * attempt and is never mistaken for zero logs.
 */
export function borrowersFromLogs(pool: string, topic: string, range: { fromBlock: number; toBlock: number }, logs: unknown): string[] {
  if (!Array.isArray(logs)) {
    throw new Error(`host response for blocks ${range.fromBlock}..${range.toBlock} is not a log array`);
  }
  const poolLower = pool.toLowerCase();
  const topicLower = topic.toLowerCase();
  const found = new Set<string>();
  for (const [index, raw] of logs.entries()) {
    if (!isObject(raw)) throw new Error(`log ${index} for blocks ${range.fromBlock}..${range.toBlock} is not an object`);
    const address = raw.address;
    const topics = raw.topics;
    const blockNumber = raw.blockNumber;
    if (typeof address !== 'string' || address.toLowerCase() !== poolLower) {
      throw new Error(`log ${index} for blocks ${range.fromBlock}..${range.toBlock} is not from the Aave V3 Pool`);
    }
    if (!Array.isArray(topics) || typeof topics[0] !== 'string' || topics[0].toLowerCase() !== topicLower) {
      throw new Error(`log ${index} for blocks ${range.fromBlock}..${range.toBlock} is not a Borrow event`);
    }
    if (topics.length < 3) {
      throw new Error(`log ${index} for blocks ${range.fromBlock}..${range.toBlock} has no onBehalfOf topic`);
    }
    const onBehalfOf = topics[2];
    if (typeof onBehalfOf !== 'string' || !/^0x0{24}[0-9a-fA-F]{40}$/.test(onBehalfOf)) {
      throw new Error(`log ${index} for blocks ${range.fromBlock}..${range.toBlock} has a malformed onBehalfOf topic`);
    }
    let block: number;
    if (typeof blockNumber === 'number') {
      block = blockNumber;
    } else if (typeof blockNumber === 'string' && /^0x[0-9a-fA-F]+$/.test(blockNumber)) {
      block = Number(BigInt(blockNumber));
    } else {
      throw new Error(`log ${index} for blocks ${range.fromBlock}..${range.toBlock} has no block number`);
    }
    if (!Number.isInteger(block) || block < range.fromBlock || block > range.toBlock) {
      throw new Error(`log ${index} block ${block} is outside chunk ${range.fromBlock}..${range.toBlock}`);
    }
    found.add(`0x${onBehalfOf.slice(-40).toLowerCase()}`);
  }
  return [...found].sort();
}

/** SHA-256 over the sorted unique lowercase addresses, one per line. */
export function digestBorrowers(addresses: readonly string[]): string {
  const canonical = [...new Set(addresses.map((address) => address.toLowerCase()))].sort();
  return `0x${createHash('sha256').update(canonical.join('\n')).digest('hex')}`;
}

/** Record one successful chunk with its host, PT read time and derived borrower digest. */
export function recordChunkDone(
  range: ChunkRange,
  host: string,
  logs: readonly unknown[],
  at: Date,
  attempts: readonly ChunkAttempt[] = [],
): { record: ChunkDone; borrowers: string[] } {
  if (typeof host !== 'string' || host.trim() === '') throw new Error(`chunk ${range.index} done record needs a host`);
  const borrowers = borrowersFromLogs(AAVE_V3_POOL, BORROW_TOPIC, range, logs);
  const record: ChunkDone = {
    index: range.index,
    fromBlock: range.fromBlock,
    toBlock: range.toBlock,
    status: 'done',
    host,
    readAtUtc: at.toISOString(),
    readAtPt: formatPacificTime(at),
    logCount: logs.length,
    borrowerCount: borrowers.length,
    borrowerDigest: digestBorrowers(borrowers),
    attempts: attempts.map((attempt) => ({ ...attempt })),
  };
  return { record, borrowers };
}

/** Record one chunk that failed on every host. Counts stay null, never zero. */
export function recordChunkFailed(
  range: ChunkRange,
  attempts: readonly ChunkAttempt[],
  error: string,
  at: Date,
): ChunkFailed {
  if (attempts.length === 0) throw new Error(`chunk ${range.index} FAILED record needs at least one failed host attempt`);
  const message = error.trim() === '' ? 'chunk read failed' : error;
  return {
    index: range.index,
    fromBlock: range.fromBlock,
    toBlock: range.toBlock,
    status: 'FAILED',
    host: null,
    readAtUtc: at.toISOString(),
    readAtPt: formatPacificTime(at),
    logCount: null,
    borrowerCount: null,
    borrowerDigest: null,
    attempts: attempts.map((attempt) => ({ ...attempt })),
    error: message,
  };
}

/** Primary host rotates by chunk parity; the second host is the retry host. */
export function hostOrderForChunk(range: ChunkRange, hosts: readonly string[]): string[] {
  const unique = [...new Set(hosts)];
  if (unique.length === 0) throw new Error('at least one history scan host is required');
  const start = range.index % unique.length;
  return [...unique.slice(start), ...unique.slice(0, start)];
}

function inspectChunkRecord(range: ChunkRange, raw: unknown): { record: ChunkRecord | null; faults: string[] } {
  const faults: string[] = [];
  const label = `chunk ${range.index} (${range.fromBlock}..${range.toBlock})`;
  if (!isObject(raw)) return { record: null, faults: [`${label} is not an object`] };
  if (raw.index !== range.index || raw.fromBlock !== range.fromBlock || raw.toBlock !== range.toBlock) {
    faults.push(
      `${label} record has index/range ${String(raw.index)} ${String(raw.fromBlock)}..${String(raw.toBlock)}, expected ${range.index} ${range.fromBlock}..${range.toBlock}`,
    );
  }
  const readAtUtc = typeof raw.readAtUtc === 'string' && raw.readAtUtc.trim() !== '' ? raw.readAtUtc : null;
  const readAtPt = typeof raw.readAtPt === 'string' && raw.readAtPt.trim() !== '' ? raw.readAtPt : null;
  if (readAtUtc === null) faults.push(`${label} has no readAtUtc time`);
  if (readAtPt === null) faults.push(`${label} has no readAtPt time`);
  const attempts: ChunkAttempt[] = [];
  if (!Array.isArray(raw.attempts)) {
    faults.push(`${label} attempts must be an array`);
  } else {
    for (const [index, rawAttempt] of raw.attempts.entries()) {
      if (!isObject(rawAttempt)) {
        faults.push(`${label} attempt ${index} is not an object`);
        continue;
      }
      const { host, status, readAtUtc: attemptUtc, readAtPt: attemptPt, error } = rawAttempt;
      if (
        typeof host !== 'string' ||
        host.trim() === '' ||
        status !== 'FAILED' ||
        typeof attemptUtc !== 'string' ||
        attemptUtc.trim() === '' ||
        typeof attemptPt !== 'string' ||
        attemptPt.trim() === '' ||
        typeof error !== 'string' ||
        error.trim() === ''
      ) {
        faults.push(`${label} attempt ${index} needs host, status FAILED, readAtUtc, readAtPt and error`);
        continue;
      }
      attempts.push({ host, status: 'FAILED', readAtUtc: attemptUtc, readAtPt: attemptPt, error });
    }
  }
  if (raw.status === 'done') {
    const { host, logCount, borrowerCount, borrowerDigest } = raw;
    if (typeof host !== 'string' || host.trim() === '') faults.push(`${label} done record has no host`);
    if (!isWholeNumber(logCount) || logCount < 0) faults.push(`${label} done record logCount must be a non-negative whole number`);
    if (!isWholeNumber(borrowerCount) || borrowerCount < 0) {
      faults.push(`${label} done record borrowerCount must be a non-negative whole number`);
    }
    if (typeof borrowerDigest !== 'string' || !/^0x[0-9a-f]{64}$/.test(borrowerDigest)) {
      faults.push(`${label} done record borrowerDigest must be 0x + 64 lowercase hex`);
    }
    if (typeof host === 'string' && attempts.some((attempt) => attempt.host === host)) {
      faults.push(`${label} done record names ${host} after that host already FAILED; a retry must use the second host`);
    }
    if (isWholeNumber(logCount) && isWholeNumber(borrowerCount) && borrowerCount > logCount) {
      faults.push(`${label} borrowerCount ${borrowerCount} exceeds logCount ${logCount}`);
    }
    if (
      faults.length === 0 &&
      typeof host === 'string' &&
      isWholeNumber(logCount) &&
      isWholeNumber(borrowerCount) &&
      typeof borrowerDigest === 'string' &&
      readAtUtc !== null &&
      readAtPt !== null
    ) {
      return {
        record: {
          index: range.index,
          fromBlock: range.fromBlock,
          toBlock: range.toBlock,
          status: 'done',
          host,
          readAtUtc,
          readAtPt,
          logCount,
          borrowerCount,
          borrowerDigest,
          attempts,
        },
        faults,
      };
    }
    return { record: null, faults };
  }
  if (raw.status === 'FAILED') {
    if (raw.host !== null) faults.push(`${label} FAILED record host must be null, got ${String(raw.host)}`);
    if (raw.logCount === 0) faults.push(`${label} failed chunk must record logCount null, never 0`);
    else if (raw.logCount !== null) faults.push(`${label} failed chunk must record logCount null, never ${String(raw.logCount)}`);
    if (raw.borrowerCount === 0) faults.push(`${label} failed chunk must record borrowerCount null, never 0`);
    else if (raw.borrowerCount !== null) {
      faults.push(`${label} failed chunk must record borrowerCount null, never ${String(raw.borrowerCount)}`);
    }
    if (raw.borrowerDigest !== null) faults.push(`${label} failed chunk must record borrowerDigest null`);
    const errorText = typeof raw.error === 'string' && raw.error.trim() !== '' ? raw.error : null;
    if (errorText === null) faults.push(`${label} failed chunk has no error text`);
    if (attempts.length < 2) {
      faults.push(`${label} failed chunk must be retried on a second host; attempts name ${attempts.length} host(s)`);
    } else if (new Set(attempts.map((attempt) => attempt.host)).size < 2) {
      faults.push(
        `${label} failed chunk must be retried on a second host; attempts repeat ${attempts.map((attempt) => attempt.host).join(', ')}`,
      );
    }
    if (
      faults.length === 0 &&
      errorText !== null &&
      readAtUtc !== null &&
      readAtPt !== null
    ) {
      return {
        record: {
          index: range.index,
          fromBlock: range.fromBlock,
          toBlock: range.toBlock,
          status: 'FAILED',
          host: null,
          readAtUtc,
          readAtPt,
          logCount: null,
          borrowerCount: null,
          borrowerDigest: null,
          attempts,
          error: errorText,
        },
        faults,
      };
    }
    return { record: null, faults };
  }
  faults.push(`${label} has unknown status ${String(raw.status)}`);
  return { record: null, faults };
}

/**
 * Validate a checkpoint prefix against the plan. With no faults the records
 * cover planned chunk indexes 0..n-1 exactly once, in order. A skipped range,
 * a repeated index, a wrong range or a failed chunk recorded with a number is
 * refused loudly.
 */
export function validateCheckpoint(plan: HistoryScanPlan, records: readonly unknown[]): ChunkRecord[] {
  if (!Array.isArray(records)) throw new Error('invalid history scan checkpoint: chunks must be an array');
  const faults: string[] = [];
  const byIndex = new Map<number, ChunkRecord>();
  const seen = new Set<number>();
  for (const raw of records) {
    if (!isObject(raw) || !isWholeNumber(raw.index)) {
      faults.push('checkpoint chunk has no whole-number index');
      continue;
    }
    const index = raw.index;
    const range = plan.chunks[index];
    if (range === undefined) {
      faults.push(`checkpoint chunk index ${index} is outside the plan of ${plan.chunkCount} chunks`);
      continue;
    }
    if (seen.has(index)) {
      faults.push(`checkpoint repeats chunk index ${index} (${range.fromBlock}..${range.toBlock})`);
      continue;
    }
    seen.add(index);
    const inspected = inspectChunkRecord(range, raw);
    if (inspected.faults.length > 0) {
      faults.push(...inspected.faults);
      continue;
    }
    if (inspected.record !== null) byIndex.set(index, inspected.record);
  }
  if (faults.length === 0) {
    const indexes = [...byIndex.keys()].sort((a, b) => a - b);
    for (let expected = 0; expected < indexes.length; expected += 1) {
      const actual = indexes[expected];
      if (actual !== expected) {
        faults.push(`checkpoint skips planned chunk index ${expected} before chunk index ${String(actual)}`);
        break;
      }
    }
  }
  if (faults.length > 0) throw new Error(`invalid history scan checkpoint: ${faults.join('; ')}`);
  const normalized: ChunkRecord[] = [];
  for (const index of [...byIndex.keys()].sort((a, b) => a - b)) {
    const record = byIndex.get(index);
    if (record !== undefined) normalized.push(record);
  }
  return normalized;
}

/** Return only chunks that are not done: absent chunks and failed chunks. */
export function pendingChunkRanges(plan: HistoryScanPlan, records: readonly unknown[]): ChunkRange[] {
  const valid = validateCheckpoint(plan, records);
  const done = new Set<number>();
  for (const record of valid) {
    if (record.status === 'done') done.add(record.index);
  }
  return plan.chunks.filter((range) => !done.has(range.index));
}

/** A completed scan has every planned chunk once, every one done. */
export function validateCompletedCheckpoint(plan: HistoryScanPlan, records: readonly unknown[]): ChunkDone[] {
  const valid = validateCheckpoint(plan, records);
  if (valid.length !== plan.chunkCount) {
    const missing = plan.chunks.slice(valid.length).map((range) => range.index);
    const tail = missing.length > 5 ? `${missing.slice(0, 5).join(', ')}, ...` : missing.join(', ');
    throw new Error(
      `history scan is not complete: ${valid.length} of ${plan.chunkCount} chunks recorded; missing chunk index ${tail}`,
    );
  }
  const completed: ChunkDone[] = [];
  const failed: ChunkFailed[] = [];
  for (const record of valid) {
    if (record.status === 'done') completed.push(record);
    else failed.push(record);
  }
  if (failed.length > 0) {
    const first = failed[0];
    throw new Error(
      `history scan is not complete: ${failed.length} chunk(s) FAILED, first chunk ${first?.index ?? '?'} (${first?.fromBlock ?? '?'}..${first?.toBlock ?? '?'})`,
    );
  }
  return completed;
}

/**
 * Read one pending chunk. A failed host attempt or a malformed response is
 * recorded FAILED and the chunk is retried on the next host. Only a genuine
 * log array reaches recordChunkDone.
 */
export async function scanPendingChunk(options: ScanChunkOptions): Promise<ChunkScanResult> {
  const { range, hosts, fetchChunk, now, onAttemptFailed } = options;
  const order = hostOrderForChunk(range, hosts);
  const attempts: ChunkAttempt[] = [];
  for (const host of order) {
    try {
      const logs = await fetchChunk(range, host);
      const at = now();
      const { record, borrowers } = recordChunkDone(range, host, logs, at, attempts);
      return { record, borrowers };
    } catch (error) {
      const at = now();
      const rawMessage = error instanceof Error ? error.message : String(error);
      const message = rawMessage.trim() === '' ? 'unknown error' : rawMessage;
      const attempt: ChunkAttempt = {
        host,
        status: 'FAILED',
        readAtUtc: at.toISOString(),
        readAtPt: formatPacificTime(at),
        error: message,
      };
      attempts.push(attempt);
      if (onAttemptFailed !== undefined) onAttemptFailed(range, attempt);
    }
  }
  const at = now();
  const error = `all ${attempts.length} host(s) failed: ${attempts.map((attempt) => `${attempt.host}: ${attempt.error}`).join(' | ')}`;
  return { record: recordChunkFailed(range, attempts, error, at), borrowers: null };
}

/**
 * Resume from a validated checkpoint prefix. Finished chunks are carried
 * forward unchanged and are never fetched again. Unfinished chunks are fetched
 * in plan order; a chunk that fails on every host is recorded FAILED with null
 * counts and stops the run. A legal empty chunk is done with logCount 0.
 */
export async function runHistoryScan(options: HistoryScanRunOptions): Promise<HistoryScanRunResult> {
  const { plan, existing, hosts, fetchChunk, now, maxChunks, onAttemptFailed, onRecord } = options;
  if (maxChunks !== undefined && (!isWholeNumber(maxChunks) || maxChunks <= 0)) {
    throw new Error(`maxChunks must be a positive whole number, got ${String(maxChunks)}`);
  }
  const valid = validateCheckpoint(plan, existing);
  const byIndex = new Map<number, ChunkRecord>();
  for (const record of valid) byIndex.set(record.index, record);
  const pending = pendingChunkRanges(plan, valid);
  const limited = maxChunks === undefined ? pending : pending.slice(0, maxChunks);
  const fetched: number[] = [];
  const borrowersByChunk = new Map<number, string[]>();
  let failed: ChunkFailed | null = null;

  const snapshot = (): ChunkRecord[] => {
    const out: ChunkRecord[] = [];
    for (let index = 0; index < plan.chunkCount; index += 1) {
      const record = byIndex.get(index);
      if (record !== undefined) out.push(record);
    }
    return out;
  };

  for (const range of limited) {
    const result = await scanPendingChunk({ range, hosts, fetchChunk, now, onAttemptFailed });
    fetched.push(range.index);
    byIndex.set(range.index, result.record);
    if (result.record.status === 'done') {
      const borrowers = result.borrowers ?? [];
      borrowersByChunk.set(range.index, borrowers);
      const chunks = snapshot();
      validateCheckpoint(plan, chunks);
      if (onRecord !== undefined) onRecord(result.record, borrowers, chunks);
    } else {
      failed = result.record;
      const chunks = snapshot();
      validateCheckpoint(plan, chunks);
      if (onRecord !== undefined) onRecord(result.record, null, chunks);
      break;
    }
  }
  const chunks = snapshot();
  validateCheckpoint(plan, chunks);
  return { chunks, fetched, failed, borrowersByChunk };
}
