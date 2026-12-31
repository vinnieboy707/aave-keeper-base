// PURPOSE: Read-only resumable Aave V3 Ethereum mainnet health sweep and.
/**
 * Read-only resumable Aave V3 Ethereum mainnet health sweep and
 * LiquidationCall history scan.
 *
 * Health sweep: the committed borrower list is split into fixed, disjoint
 * address chunks. Each chunk is read whole at one pinned head block through
 * Multicall3 aggregate3 of Pool.getUserAccountData. Every chunk record carries
 * its address range, pinned block number and hash, host, UTC and Pacific read
 * times, the number of addresses read and the number below health 1.00, and a
 * SHA-256 digest of the row values. A host failure or any failed address read
 * inside the multicall is a FAILED attempt and the same chunk is retried on the
 * second host. A chunk is recorded FAILED with null counts only after every
 * host failed; a failed chunk is never recorded as zero addresses read or zero
 * accounts below 1.00. A genuine zero below 1.00 in a done chunk is allowed.
 *
 * Liquidation history: Pool LiquidationCall logs are read from the deployment
 * block through the same pinned head in fixed block chunks. Each chunk record
 * carries its block range, host, read times, event count, liquidated-account
 * count and event digest. A failed host or malformed log response is recorded
 * FAILED and retried on the second host; a chunk that fails on every host is
 * FAILED with null counts, never zero.
 *
 * Checkpoint validation refuses a failed chunk with a numeric count, a skipped
 * planned range, a repeated range and a retry on the same host. Resume keeps
 * every finished chunk and returns only unfinished chunks to fetch.
 *
 * Pure functions only: no filesystem, network, environment or console access.
 */
import { createHash } from 'node:crypto';
import { keccak256, toBytes } from 'viem';
import { formatLosAngelesTime, formatScaled } from './health-exact.js';

export const AAVE_V3_POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2';
export const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';
export const AAVE_V3_DEPLOYMENT_BLOCK = 16291127;
export const HEALTH_ONE_RAW = 10n ** 18n;
export const HEALTH_DECIMALS = 18;
export const USD_BASE_DECIMALS = 8;
export const DEFAULT_ACCOUNT_CHUNK_SIZE = 250;
export const DEFAULT_LIQUIDATION_CHUNK_BLOCKS = 50000;
/** Tenderly public RPC refuses eth_getLogs ranges above 1500 blocks. */
export const SECOND_HOST_MAX_RANGE = 1500;
export const HEALTH_SWEEP_SCHEMA = 'aave-health-sweep/v1';
export const HEALTH_CHECKPOINT_SCHEMA = 'aave-health-sweep-checkpoint/v1';
export const LIQUIDATION_HISTORY_SCHEMA = 'aave-liquidation-history/v1';
export const LIQUIDATION_CHECKPOINT_SCHEMA = 'aave-liquidation-history-checkpoint/v1';
export const HEALTH_SWEEP_HOSTS = [
  'eth.drpc.org',
  'mainnet.gateway.tenderly.co',
  'ethereum-rpc.publicnode.com',
] as const;
export const LIQUIDATION_SCAN_HOSTS = ['etherscan-v2', 'tenderly-rpc'] as const;
export const LIQUIDATION_EVENT_SIGNATURE =
  'LiquidationCall(address,address,address,uint256,uint256,address,bool)';
export const LIQUIDATION_TOPIC = keccak256(toBytes(LIQUIDATION_EVENT_SIGNATURE));

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isWholeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

function isLowerAddress(value: unknown): value is string {
  return typeof value === 'string' && /^0x[0-9a-f]{40}$/.test(value);
}

function isHash64(value: unknown): value is string {
  return typeof value === 'string' && /^0x[0-9a-f]{64}$/.test(value);
}

function sha256Hex(text: string): string {
  return `0x${createHash('sha256').update(text).digest('hex')}`;
}

/** SHA-256 over the sorted unique lowercase addresses, one per line. */
export function digestAddressList(addresses: readonly string[]): string {
  const canonical = [...new Set(addresses.map((address) => address.toLowerCase()))].sort();
  return sha256Hex(canonical.join('\n'));
}

/** Validate the committed borrower list: lowercase, sorted, unique, digest. */
export function validateAddressList(
  addresses: unknown,
  expected: { count?: number; digest?: string } = {},
): string[] {
  if (!Array.isArray(addresses)) throw new Error('address list is not an array');
  const out: string[] = [];
  for (const [index, raw] of addresses.entries()) {
    if (!isLowerAddress(raw)) {
      throw new Error(`address list line ${index + 1} is not a lowercase 0x address: ${String(raw)}`);
    }
    const previous = out[index - 1];
    if (previous !== undefined) {
      if (raw === previous) throw new Error(`address list repeats ${raw} at line ${index + 1}`);
      if (raw < previous) throw new Error(`address list is not sorted at line ${index + 1}: ${raw} follows ${previous}`);
    }
    out.push(raw);
  }
  if (expected.count !== undefined && out.length !== expected.count) {
    throw new Error(`address list has ${out.length} addresses, expected ${expected.count}`);
  }
  if (expected.digest !== undefined && digestAddressList(out) !== expected.digest) {
    throw new Error(`address list digest ${digestAddressList(out)} does not match expected ${expected.digest}`);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Health sweep
// ---------------------------------------------------------------------------

export interface AccountChunkRange {
  index: number;
  fromIndex: number;
  toIndex: number;
  addressCount: number;
}

export interface HealthSweepPlan {
  addressCount: number;
  chunkSize: number;
  chunkCount: number;
  chunks: AccountChunkRange[];
}

/** Build the fixed, disjoint address chunk grid that covers every address once. */
export function planHealthSweep(input: { addressCount: number; chunkSize: number }): HealthSweepPlan {
  const { addressCount, chunkSize } = input;
  if (!isWholeNumber(addressCount) || addressCount <= 0) {
    throw new Error(`addressCount must be a positive whole number, got ${String(addressCount)}`);
  }
  if (!isWholeNumber(chunkSize) || chunkSize <= 0) {
    throw new Error(`chunkSize must be a positive whole number, got ${String(chunkSize)}`);
  }
  const chunks: AccountChunkRange[] = [];
  for (let from = 0; from < addressCount; from += chunkSize) {
    const to = Math.min(addressCount - 1, from + chunkSize - 1);
    chunks.push({ index: chunks.length, fromIndex: from, toIndex: to, addressCount: to - from + 1 });
  }
  return { addressCount, chunkSize, chunkCount: chunks.length, chunks };
}

/** The exact address slice a planned chunk covers. */
export function addressesForChunk(range: AccountChunkRange, addresses: readonly string[]): string[] {
  if (range.fromIndex < 0 || range.toIndex >= addresses.length || range.toIndex < range.fromIndex) {
    throw new Error(
      `chunk ${range.index} range ${range.fromIndex}..${range.toIndex} is outside the ${addresses.length}-address list`,
    );
  }
  return addresses.slice(range.fromIndex, range.toIndex + 1);
}

export interface RawAccountData {
  collateralBase: bigint;
  totalDebtBase: bigint;
  availableBorrowsBase: bigint;
  liquidationThreshold: bigint;
  ltv: bigint;
  healthFactor: bigint;
}

/** Decode the six 32-byte words returned by getUserAccountData. */
export function decodeAccountData(raw: unknown): RawAccountData {
  if (typeof raw !== 'string' || !/^0x[0-9a-fA-F]{384}$/.test(raw)) {
    const detail = typeof raw === 'string' ? `${raw.length} chars` : typeof raw;
    throw new Error(`getUserAccountData returned ${detail}, expected 6 32-byte words (0x + 384 hex chars)`);
  }
  const body = raw.slice(2);
  const word = (index: number): bigint => BigInt(`0x${body.slice(index * 64, index * 64 + 64)}`);
  return {
    collateralBase: word(0),
    totalDebtBase: word(1),
    availableBorrowsBase: word(2),
    liquidationThreshold: word(3),
    ltv: word(4),
    healthFactor: word(5),
  };
}

export interface AccountRow {
  address: string;
  collateralBase: string;
  totalDebtBase: string;
  availableBorrowsBase: string;
  liquidationThreshold: string;
  ltv: string;
  healthFactorRaw: string;
  healthFactor: string;
  debtUsd: string;
  belowOne: boolean;
}

/** Build one full-precision account row from one raw getUserAccountData result. */
export function buildAccountRow(address: string, raw: unknown): AccountRow {
  if (!isLowerAddress(address)) {
    throw new Error(`account address must be lowercase 0x + 40 hex, got ${String(address)}`);
  }
  const data = decodeAccountData(raw);
  const belowOne = data.totalDebtBase > 0n && data.healthFactor < HEALTH_ONE_RAW;
  return {
    address,
    collateralBase: data.collateralBase.toString(),
    totalDebtBase: data.totalDebtBase.toString(),
    availableBorrowsBase: data.availableBorrowsBase.toString(),
    liquidationThreshold: data.liquidationThreshold.toString(),
    ltv: data.ltv.toString(),
    healthFactorRaw: data.healthFactor.toString(),
    healthFactor: formatScaled(data.healthFactor, HEALTH_DECIMALS),
    debtUsd: formatScaled(data.totalDebtBase, USD_BASE_DECIMALS),
    belowOne,
  };
}

/**
 * Validate and decode the Multicall3 aggregate3 result for one chunk. Any
 * failed inner call, short array, malformed entry or repeated address throws,
 * so the chunk attempt is FAILED and never becomes zero.
 */
export function parseAggregate3Results(addresses: readonly string[], results: unknown): AccountRow[] {
  if (!Array.isArray(results)) throw new Error(`multicall response is not an array (${typeof results})`);
  if (results.length !== addresses.length) {
    throw new Error(`multicall returned ${results.length} result(s) for ${addresses.length} address(es)`);
  }
  const rows: AccountRow[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < addresses.length; index += 1) {
    const address = addresses[index];
    if (address === undefined) throw new Error(`addresses[${index}] is missing`);
    const raw = results[index];
    if (!isObject(raw) || typeof raw.success !== 'boolean' || typeof raw.returnData !== 'string') {
      throw new Error(`multicall result ${index} for ${address} is malformed`);
    }
    if (!raw.success) {
      throw new Error(`address read FAILED for ${address}: getUserAccountData reverted inside the multicall`);
    }
    if (seen.has(address)) throw new Error(`address ${address} appears twice in one chunk`);
    seen.add(address);
    rows.push(buildAccountRow(address, raw.returnData));
  }
  return rows;
}

/** SHA-256 over the canonical account row values, sorted by address. */
export function digestAccountRows(rows: readonly AccountRow[]): string {
  const lines = rows
    .map((row) =>
      [
        row.address,
        row.collateralBase,
        row.totalDebtBase,
        row.availableBorrowsBase,
        row.liquidationThreshold,
        row.ltv,
        row.healthFactorRaw,
      ].join('|'),
    )
    .sort();
  return sha256Hex(lines.join('\n'));
}

export interface FailedAttempt {
  host: string;
  status: 'FAILED';
  readAtUtc: string;
  readAtPt: string;
  error: string;
}

export interface HealthChunkDone extends AccountChunkRange {
  status: 'done';
  blockNumber: number;
  blockHash: string;
  host: string;
  readAtUtc: string;
  readAtPt: string;
  okCount: number;
  belowCount: number;
  resultDigest: string;
  attempts: FailedAttempt[];
}

export interface HealthChunkFailed extends AccountChunkRange {
  status: 'FAILED';
  blockNumber: number;
  blockHash: string;
  host: null;
  readAtUtc: string;
  readAtPt: string;
  okCount: null;
  belowCount: null;
  resultDigest: null;
  attempts: FailedAttempt[];
  error: string;
}

export type HealthChunkRecord = HealthChunkDone | HealthChunkFailed;

function checkChunkRange(range: AccountChunkRange, raw: Record<string, unknown>, label: string, faults: string[]): void {
  if (
    raw.index !== range.index ||
    raw.fromIndex !== range.fromIndex ||
    raw.toIndex !== range.toIndex ||
    raw.addressCount !== range.addressCount
  ) {
    faults.push(
      `${label} record has index/range ${String(raw.index)} ${String(raw.fromIndex)}..${String(raw.toIndex)} of ${String(raw.addressCount)}, expected ${range.index} ${range.fromIndex}..${range.toIndex} of ${range.addressCount}`,
    );
  }
}

function readAttempts(raw: Record<string, unknown>, label: string, faults: string[]): FailedAttempt[] {
  const attempts: FailedAttempt[] = [];
  if (!Array.isArray(raw.attempts)) {
    faults.push(`${label} attempts must be an array`);
    return attempts;
  }
  for (const [index, rawAttempt] of raw.attempts.entries()) {
    if (!isObject(rawAttempt)) {
      faults.push(`${label} attempt ${index} is not an object`);
      continue;
    }
    const { host, status, readAtUtc, readAtPt, error } = rawAttempt;
    if (
      typeof host !== 'string' ||
      host.trim() === '' ||
      status !== 'FAILED' ||
      typeof readAtUtc !== 'string' ||
      readAtUtc.trim() === '' ||
      typeof readAtPt !== 'string' ||
      readAtPt.trim() === '' ||
      typeof error !== 'string' ||
      error.trim() === ''
    ) {
      faults.push(`${label} attempt ${index} needs host, status FAILED, readAtUtc, readAtPt and error`);
      continue;
    }
    attempts.push({ host, status: 'FAILED', readAtUtc, readAtPt, error });
  }
  return attempts;
}

/** Record one successful health chunk with its host, reads, counts and digest. */
export function recordHealthChunkDone(
  range: AccountChunkRange,
  host: string,
  blockNumber: number,
  blockHash: string,
  rows: readonly AccountRow[],
  at: Date,
  attempts: readonly FailedAttempt[] = [],
): { record: HealthChunkDone; rows: AccountRow[] } {
  if (typeof host !== 'string' || host.trim() === '') throw new Error(`chunk ${range.index} done record needs a host`);
  if (!isWholeNumber(blockNumber) || blockNumber <= 0) {
    throw new Error(`chunk ${range.index} done record needs a positive whole block number`);
  }
  if (!isHash64(blockHash)) throw new Error(`chunk ${range.index} done record needs a 0x + 64 hex block hash`);
  if (rows.length !== range.addressCount) {
    throw new Error(`chunk ${range.index} returned ${rows.length} row(s) for ${range.addressCount} address(es)`);
  }
  const seen = new Set<string>();
  let belowCount = 0;
  for (const row of rows) {
    if (seen.has(row.address)) throw new Error(`chunk ${range.index} repeats address ${row.address}`);
    seen.add(row.address);
    if (row.belowOne) belowCount += 1;
  }
  const record: HealthChunkDone = {
    index: range.index,
    fromIndex: range.fromIndex,
    toIndex: range.toIndex,
    addressCount: range.addressCount,
    status: 'done',
    blockNumber,
    blockHash,
    host,
    readAtUtc: at.toISOString(),
    readAtPt: formatLosAngelesTime(at),
    okCount: rows.length,
    belowCount,
    resultDigest: digestAccountRows(rows),
    attempts: attempts.map((attempt) => ({ ...attempt })),
  };
  return { record, rows: rows.map((row) => ({ ...row })) };
}

/** Record one health chunk that failed on every host. Counts stay null, never zero. */
export function recordHealthChunkFailed(
  range: AccountChunkRange,
  blockNumber: number,
  blockHash: string,
  attempts: readonly FailedAttempt[],
  error: string,
  at: Date,
): HealthChunkFailed {
  if (attempts.length === 0) throw new Error(`chunk ${range.index} FAILED record needs at least one failed host attempt`);
  if (!isWholeNumber(blockNumber) || blockNumber <= 0) {
    throw new Error(`chunk ${range.index} FAILED record needs a positive whole block number`);
  }
  if (!isHash64(blockHash)) throw new Error(`chunk ${range.index} FAILED record needs a 0x + 64 hex block hash`);
  const message = error.trim() === '' ? 'chunk read failed' : error;
  return {
    index: range.index,
    fromIndex: range.fromIndex,
    toIndex: range.toIndex,
    addressCount: range.addressCount,
    status: 'FAILED',
    blockNumber,
    blockHash,
    host: null,
    readAtUtc: at.toISOString(),
    readAtPt: formatLosAngelesTime(at),
    okCount: null,
    belowCount: null,
    resultDigest: null,
    attempts: attempts.map((attempt) => ({ ...attempt })),
    error: message,
  };
}

function inspectHealthChunkRecord(
  range: AccountChunkRange,
  raw: unknown,
): { record: HealthChunkRecord | null; faults: string[] } {
  const faults: string[] = [];
  const label = `chunk ${range.index} (addresses ${range.fromIndex}..${range.toIndex})`;
  if (!isObject(raw)) return { record: null, faults: [`${label} is not an object`] };
  checkChunkRange(range, raw, label, faults);
  const readAtUtc = typeof raw.readAtUtc === 'string' && raw.readAtUtc.trim() !== '' ? raw.readAtUtc : null;
  const readAtPt = typeof raw.readAtPt === 'string' && raw.readAtPt.trim() !== '' ? raw.readAtPt : null;
  if (readAtUtc === null) faults.push(`${label} has no readAtUtc time`);
  if (readAtPt === null) faults.push(`${label} has no readAtPt time`);
  const blockNumber = isWholeNumber(raw.blockNumber) && raw.blockNumber > 0 ? raw.blockNumber : null;
  if (blockNumber === null) faults.push(`${label} has no positive whole blockNumber`);
  const blockHash = isHash64(raw.blockHash) ? raw.blockHash : null;
  if (blockHash === null) faults.push(`${label} has no 0x + 64 lowercase hex blockHash`);
  const attempts = readAttempts(raw, label, faults);
  if (raw.status === 'done') {
    const { host, okCount, belowCount, resultDigest } = raw;
    if (typeof host !== 'string' || host.trim() === '') faults.push(`${label} done record has no host`);
    if (!isWholeNumber(okCount) || okCount < 0) faults.push(`${label} done record okCount must be a non-negative whole number`);
    else if (okCount !== range.addressCount) {
      faults.push(`${label} done record okCount ${okCount} does not equal the ${range.addressCount} addresses in the chunk`);
    }
    if (!isWholeNumber(belowCount) || belowCount < 0) {
      faults.push(`${label} done record belowCount must be a non-negative whole number`);
    } else if (isWholeNumber(okCount) && belowCount > okCount) {
      faults.push(`${label} belowCount ${belowCount} exceeds okCount ${okCount}`);
    }
    if (!isHash64(resultDigest)) faults.push(`${label} done record resultDigest must be 0x + 64 lowercase hex`);
    if (typeof host === 'string' && attempts.some((attempt) => attempt.host === host)) {
      faults.push(`${label} done record names ${host} after that host already FAILED; a retry must use the second host`);
    }
    if (
      faults.length === 0 &&
      typeof host === 'string' &&
      isWholeNumber(okCount) &&
      isWholeNumber(belowCount) &&
      isHash64(resultDigest) &&
      blockNumber !== null &&
      blockHash !== null &&
      readAtUtc !== null &&
      readAtPt !== null
    ) {
      return {
        record: {
          index: range.index,
          fromIndex: range.fromIndex,
          toIndex: range.toIndex,
          addressCount: range.addressCount,
          status: 'done',
          blockNumber,
          blockHash,
          host,
          readAtUtc,
          readAtPt,
          okCount,
          belowCount,
          resultDigest,
          attempts,
        },
        faults,
      };
    }
    return { record: null, faults };
  }
  if (raw.status === 'FAILED') {
    if (raw.host !== null) faults.push(`${label} FAILED record host must be null, got ${String(raw.host)}`);
    if (raw.okCount === 0) faults.push(`${label} failed chunk must record okCount null, never 0`);
    else if (raw.okCount !== null) faults.push(`${label} failed chunk must record okCount null, never ${String(raw.okCount)}`);
    if (raw.belowCount === 0) faults.push(`${label} failed chunk must record belowCount null, never 0`);
    else if (raw.belowCount !== null) {
      faults.push(`${label} failed chunk must record belowCount null, never ${String(raw.belowCount)}`);
    }
    if (raw.resultDigest !== null) faults.push(`${label} failed chunk must record resultDigest null`);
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
      blockNumber !== null &&
      blockHash !== null &&
      readAtUtc !== null &&
      readAtPt !== null
    ) {
      return {
        record: {
          index: range.index,
          fromIndex: range.fromIndex,
          toIndex: range.toIndex,
          addressCount: range.addressCount,
          status: 'FAILED',
          blockNumber,
          blockHash,
          host: null,
          readAtUtc,
          readAtPt,
          okCount: null,
          belowCount: null,
          resultDigest: null,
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
 * Validate a health checkpoint prefix against the plan. With no faults the
 * records cover planned chunk indexes 0..n-1 exactly once, in order. A skipped
 * range, a repeated index, a wrong range or a failed chunk recorded with a
 * numeric count is refused loudly.
 */
export function validateHealthCheckpoint(plan: HealthSweepPlan, records: readonly unknown[]): HealthChunkRecord[] {
  if (!Array.isArray(records)) throw new Error('invalid health sweep checkpoint: chunks must be an array');
  const faults: string[] = [];
  const byIndex = new Map<number, HealthChunkRecord>();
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
      faults.push(`checkpoint repeats chunk index ${index} (addresses ${range.fromIndex}..${range.toIndex})`);
      continue;
    }
    seen.add(index);
    const inspected = inspectHealthChunkRecord(range, raw);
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
  if (faults.length > 0) throw new Error(`invalid health sweep checkpoint: ${faults.join('; ')}`);
  const normalized: HealthChunkRecord[] = [];
  for (const index of [...byIndex.keys()].sort((a, b) => a - b)) {
    const record = byIndex.get(index);
    if (record !== undefined) normalized.push(record);
  }
  return normalized;
}

/** Return only chunks that are not done: absent chunks and failed chunks. */
export function pendingHealthChunkRanges(plan: HealthSweepPlan, records: readonly unknown[]): AccountChunkRange[] {
  const valid = validateHealthCheckpoint(plan, records);
  const done = new Set<number>();
  for (const record of valid) {
    if (record.status === 'done') done.add(record.index);
  }
  return plan.chunks.filter((range) => !done.has(range.index));
}

/** A completed health sweep has every planned chunk once, every one done. */
export function validateCompletedHealthCheckpoint(plan: HealthSweepPlan, records: readonly unknown[]): HealthChunkDone[] {
  const valid = validateHealthCheckpoint(plan, records);
  if (valid.length !== plan.chunkCount) {
    const missing = plan.chunks.slice(valid.length).map((range) => range.index);
    const tail = missing.length > 5 ? `${missing.slice(0, 5).join(', ')}, ...` : missing.join(', ');
    throw new Error(
      `health sweep is not complete: ${valid.length} of ${plan.chunkCount} chunks recorded; missing chunk index ${tail}`,
    );
  }
  const completed: HealthChunkDone[] = [];
  const failed: HealthChunkFailed[] = [];
  for (const record of valid) {
    if (record.status === 'done') completed.push(record);
    else failed.push(record);
  }
  if (failed.length > 0) {
    const first = failed[0];
    throw new Error(
      `health sweep is not complete: ${failed.length} chunk(s) FAILED, first chunk ${first?.index ?? '?'} (addresses ${first?.fromIndex ?? '?'}..${first?.toIndex ?? '?'})`,
    );
  }
  return completed;
}

/** Primary host rotates by chunk parity; the second host is the retry host. */
export function hostOrderForChunk(range: { index: number }, hosts: readonly string[]): string[] {
  const unique = [...new Set(hosts)];
  if (unique.length === 0) throw new Error('at least one scan host is required');
  const start = range.index % unique.length;
  return [...unique.slice(start), ...unique.slice(0, start)];
}

export type FetchHealthChunk = (
  range: AccountChunkRange,
  addresses: readonly string[],
  host: string,
) => Promise<unknown>;

export interface ScanHealthChunkOptions {
  range: AccountChunkRange;
  addresses: readonly string[];
  blockNumber: number;
  blockHash: string;
  hosts: readonly string[];
  fetchChunk: FetchHealthChunk;
  now: () => Date;
  onAttemptFailed?: (range: AccountChunkRange, attempt: FailedAttempt) => void;
}

export interface HealthChunkScanResult {
  record: HealthChunkRecord;
  rows: AccountRow[] | null;
}

/**
 * Read one pending health chunk. A failed host attempt, a failed inner address
 * read or a malformed response is recorded FAILED and the chunk is retried on
 * the next host. Only a complete array of successful reads reaches
 * recordHealthChunkDone.
 */
export async function scanPendingHealthChunk(options: ScanHealthChunkOptions): Promise<HealthChunkScanResult> {
  const { range, addresses, blockNumber, blockHash, hosts, fetchChunk, now, onAttemptFailed } = options;
  if (addresses.length !== range.addressCount) {
    throw new Error(`chunk ${range.index} was given ${addresses.length} address(es), plan says ${range.addressCount}`);
  }
  const order = hostOrderForChunk(range, hosts);
  const attempts: FailedAttempt[] = [];
  for (const host of order) {
    try {
      const results = await fetchChunk(range, addresses, host);
      const rows = parseAggregate3Results(addresses, results);
      const at = now();
      const { record, rows: stored } = recordHealthChunkDone(range, host, blockNumber, blockHash, rows, at, attempts);
      return { record, rows: stored };
    } catch (error) {
      const at = now();
      const rawMessage = error instanceof Error ? error.message : String(error);
      const message = rawMessage.trim() === '' ? 'unknown error' : rawMessage;
      const attempt: FailedAttempt = {
        host,
        status: 'FAILED',
        readAtUtc: at.toISOString(),
        readAtPt: formatLosAngelesTime(at),
        error: message,
      };
      attempts.push(attempt);
      if (onAttemptFailed !== undefined) onAttemptFailed(range, attempt);
    }
  }
  const at = now();
  const error = `all ${attempts.length} host(s) failed: ${attempts.map((attempt) => `${attempt.host}: ${attempt.error}`).join(' | ')}`;
  return { record: recordHealthChunkFailed(range, blockNumber, blockHash, attempts, error, at), rows: null };
}

export interface HealthSweepRunOptions {
  plan: HealthSweepPlan;
  addresses: readonly string[];
  blockNumber: number;
  blockHash: string;
  existing: readonly unknown[];
  hosts: readonly string[];
  fetchChunk: FetchHealthChunk;
  now: () => Date;
  maxChunks?: number;
  onAttemptFailed?: (range: AccountChunkRange, attempt: FailedAttempt) => void;
  onRecord?: (record: HealthChunkRecord, rows: AccountRow[] | null, chunks: HealthChunkRecord[]) => void;
}

export interface HealthSweepRunResult {
  chunks: HealthChunkRecord[];
  fetched: number[];
  failed: HealthChunkFailed | null;
  rowsByChunk: Map<number, AccountRow[]>;
}

/**
 * Resume from a validated checkpoint prefix. Finished chunks are carried
 * forward unchanged and are never fetched again. Unfinished chunks are fetched
 * in plan order; a chunk that fails on every host is recorded FAILED with null
 * counts and stops the run. A legal done chunk with zero below 1.00 is allowed.
 */
export async function runHealthSweep(options: HealthSweepRunOptions): Promise<HealthSweepRunResult> {
  const { plan, addresses, blockNumber, blockHash, existing, hosts, fetchChunk, now, maxChunks, onAttemptFailed, onRecord } = options;
  if (plan.addressCount !== addresses.length) {
    throw new Error(`health plan covers ${plan.addressCount} addresses, list has ${addresses.length}`);
  }
  if (maxChunks !== undefined && (!isWholeNumber(maxChunks) || maxChunks <= 0)) {
    throw new Error(`maxChunks must be a positive whole number, got ${String(maxChunks)}`);
  }
  const valid = validateHealthCheckpoint(plan, existing);
  const byIndex = new Map<number, HealthChunkRecord>();
  for (const record of valid) byIndex.set(record.index, record);
  const pending = pendingHealthChunkRanges(plan, valid);
  const limited = maxChunks === undefined ? pending : pending.slice(0, maxChunks);
  const fetched: number[] = [];
  const rowsByChunk = new Map<number, AccountRow[]>();
  let failed: HealthChunkFailed | null = null;

  const snapshot = (): HealthChunkRecord[] => {
    const out: HealthChunkRecord[] = [];
    for (let index = 0; index < plan.chunkCount; index += 1) {
      const record = byIndex.get(index);
      if (record !== undefined) out.push(record);
    }
    return out;
  };

  for (const range of limited) {
    const chunkAddresses = addressesForChunk(range, addresses);
    const result = await scanPendingHealthChunk({
      range,
      addresses: chunkAddresses,
      blockNumber,
      blockHash,
      hosts,
      fetchChunk,
      now,
      ...(onAttemptFailed === undefined ? {} : { onAttemptFailed }),
    });
    fetched.push(range.index);
    byIndex.set(range.index, result.record);
    if (result.record.status === 'done') {
      const rows = result.rows ?? [];
      rowsByChunk.set(range.index, rows);
      const chunks = snapshot();
      validateHealthCheckpoint(plan, chunks);
      if (onRecord !== undefined) onRecord(result.record, rows, chunks);
    } else {
      failed = result.record;
      const chunks = snapshot();
      validateHealthCheckpoint(plan, chunks);
      if (onRecord !== undefined) onRecord(result.record, null, chunks);
      break;
    }
  }
  const chunks = snapshot();
  validateHealthCheckpoint(plan, chunks);
  return { chunks, fetched, failed, rowsByChunk };
}

// ---------------------------------------------------------------------------
// LiquidationCall history scan
// ---------------------------------------------------------------------------

export interface BlockChunkRange {
  index: number;
  fromBlock: number;
  toBlock: number;
}

export interface LiquidationHistoryPlan {
  fromBlock: number;
  toBlock: number;
  chunkBlocks: number;
  chunkCount: number;
  chunks: BlockChunkRange[];
}

/** Build the fixed, disjoint block chunk grid that covers every block once. */
export function planLiquidationHistory(input: {
  fromBlock: number;
  toBlock: number;
  chunkBlocks: number;
}): LiquidationHistoryPlan {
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
  const chunks: BlockChunkRange[] = [];
  for (let from = fromBlock; from <= toBlock; from += chunkBlocks) {
    const to = Math.min(toBlock, from + chunkBlocks - 1);
    chunks.push({ index: chunks.length, fromBlock: from, toBlock: to });
  }
  return { fromBlock, toBlock, chunkBlocks, chunkCount: chunks.length, chunks };
}

export interface LiquidationEvent {
  user: string;
  blockNumber: number;
  transactionHash: string;
  logIndex: number;
}

export interface LiquidationChunkDone extends BlockChunkRange {
  status: 'done';
  host: string;
  readAtUtc: string;
  readAtPt: string;
  logCount: number;
  liquidatedCount: number;
  eventDigest: string;
  attempts: FailedAttempt[];
}

export interface LiquidationChunkFailed extends BlockChunkRange {
  status: 'FAILED';
  host: null;
  readAtUtc: string;
  readAtPt: string;
  logCount: null;
  liquidatedCount: null;
  eventDigest: null;
  attempts: FailedAttempt[];
  error: string;
}

export type LiquidationChunkRecord = LiquidationChunkDone | LiquidationChunkFailed;

function parseLogQuantity(value: unknown, label: string): number {
  let parsed: number;
  if (isWholeNumber(value) && value >= 0) {
    parsed = value;
  } else if (typeof value === 'string' && /^0x[0-9a-fA-F]+$/.test(value)) {
    parsed = Number(BigInt(value));
  } else {
    throw new Error(`${label} is not a whole number or 0x hex quantity`);
  }
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error(`${label} is out of range`);
  return parsed;
}

/**
 * Validate LiquidationCall logs and return the liquidated accounts (indexed
 * topic 3) with their event identity. Any malformed log, wrong contract,
 * wrong event, block outside the chunk or repeated log throws.
 */
export function liquidationEventsFromLogs(
  pool: string,
  topic: string,
  range: BlockChunkRange,
  logs: unknown,
): LiquidationEvent[] {
  if (!Array.isArray(logs)) {
    throw new Error(`host response for blocks ${range.fromBlock}..${range.toBlock} is not a log array`);
  }
  const poolLower = pool.toLowerCase();
  const topicLower = topic.toLowerCase();
  const events: LiquidationEvent[] = [];
  const seen = new Set<string>();
  for (const [index, raw] of logs.entries()) {
    if (!isObject(raw)) {
      throw new Error(`log ${index} for blocks ${range.fromBlock}..${range.toBlock} is not an object`);
    }
    const address = raw.address;
    const topics = raw.topics;
    if (typeof address !== 'string' || address.toLowerCase() !== poolLower) {
      throw new Error(`log ${index} for blocks ${range.fromBlock}..${range.toBlock} is not from the Aave V3 Pool`);
    }
    if (!Array.isArray(topics) || typeof topics[0] !== 'string' || topics[0].toLowerCase() !== topicLower) {
      throw new Error(`log ${index} for blocks ${range.fromBlock}..${range.toBlock} is not a LiquidationCall event`);
    }
    if (topics.length < 4) {
      throw new Error(`log ${index} for blocks ${range.fromBlock}..${range.toBlock} has no liquidated user topic`);
    }
    const userTopic = topics[3];
    if (typeof userTopic !== 'string' || !/^0x0{24}[0-9a-fA-F]{40}$/.test(userTopic)) {
      throw new Error(`log ${index} for blocks ${range.fromBlock}..${range.toBlock} has a malformed user topic`);
    }
    const blockNumber = parseLogQuantity(raw.blockNumber, `log ${index} block number`);
    if (blockNumber < range.fromBlock || blockNumber > range.toBlock) {
      throw new Error(`log ${index} block ${blockNumber} is outside chunk ${range.fromBlock}..${range.toBlock}`);
    }
    const transactionHash = raw.transactionHash;
    if (typeof transactionHash !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(transactionHash)) {
      throw new Error(`log ${index} for blocks ${range.fromBlock}..${range.toBlock} has no transaction hash`);
    }
    const logIndex = parseLogQuantity(raw.logIndex, `log ${index} log index`);
    const key = `${transactionHash.toLowerCase()}:${logIndex}`;
    if (seen.has(key)) {
      throw new Error(`log ${key} for blocks ${range.fromBlock}..${range.toBlock} appears twice`);
    }
    seen.add(key);
    events.push({
      user: `0x${userTopic.slice(-40).toLowerCase()}`,
      blockNumber,
      transactionHash: transactionHash.toLowerCase(),
      logIndex,
    });
  }
  return events.sort(
    (a, b) =>
      a.user.localeCompare(b.user) ||
      a.blockNumber - b.blockNumber ||
      a.logIndex - b.logIndex ||
      a.transactionHash.localeCompare(b.transactionHash),
  );
}

/** SHA-256 over the canonical LiquidationCall event lines. */
export function digestLiquidationEvents(events: readonly LiquidationEvent[]): string {
  const lines = events
    .map((event) => `${event.user}|${event.blockNumber}|${event.transactionHash.toLowerCase()}|${event.logIndex}`)
    .sort();
  return sha256Hex(lines.join('\n'));
}

/** Record one successful LiquidationCall chunk. */
export function recordLiquidationChunkDone(
  range: BlockChunkRange,
  host: string,
  logs: readonly unknown[],
  at: Date,
  attempts: readonly FailedAttempt[] = [],
): { record: LiquidationChunkDone; events: LiquidationEvent[] } {
  if (typeof host !== 'string' || host.trim() === '') throw new Error(`chunk ${range.index} done record needs a host`);
  const events = liquidationEventsFromLogs(AAVE_V3_POOL, LIQUIDATION_TOPIC, range, logs);
  const users = new Set(events.map((event) => event.user));
  const record: LiquidationChunkDone = {
    index: range.index,
    fromBlock: range.fromBlock,
    toBlock: range.toBlock,
    status: 'done',
    host,
    readAtUtc: at.toISOString(),
    readAtPt: formatLosAngelesTime(at),
    logCount: events.length,
    liquidatedCount: users.size,
    eventDigest: digestLiquidationEvents(events),
    attempts: attempts.map((attempt) => ({ ...attempt })),
  };
  return { record, events };
}

/** Record one LiquidationCall chunk that failed on every host. Counts stay null, never zero. */
export function recordLiquidationChunkFailed(
  range: BlockChunkRange,
  attempts: readonly FailedAttempt[],
  error: string,
  at: Date,
): LiquidationChunkFailed {
  if (attempts.length === 0) throw new Error(`chunk ${range.index} FAILED record needs at least one failed host attempt`);
  const message = error.trim() === '' ? 'chunk read failed' : error;
  return {
    index: range.index,
    fromBlock: range.fromBlock,
    toBlock: range.toBlock,
    status: 'FAILED',
    host: null,
    readAtUtc: at.toISOString(),
    readAtPt: formatLosAngelesTime(at),
    logCount: null,
    liquidatedCount: null,
    eventDigest: null,
    attempts: attempts.map((attempt) => ({ ...attempt })),
    error: message,
  };
}

function inspectLiquidationChunkRecord(
  range: BlockChunkRange,
  raw: unknown,
): { record: LiquidationChunkRecord | null; faults: string[] } {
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
  const attempts = readAttempts(raw, label, faults);
  if (raw.status === 'done') {
    const { host, logCount, liquidatedCount, eventDigest } = raw;
    if (typeof host !== 'string' || host.trim() === '') faults.push(`${label} done record has no host`);
    if (!isWholeNumber(logCount) || logCount < 0) {
      faults.push(`${label} done record logCount must be a non-negative whole number`);
    }
    if (!isWholeNumber(liquidatedCount) || liquidatedCount < 0) {
      faults.push(`${label} done record liquidatedCount must be a non-negative whole number`);
    }
    if (isWholeNumber(logCount) && isWholeNumber(liquidatedCount) && liquidatedCount > logCount) {
      faults.push(`${label} liquidatedCount ${liquidatedCount} exceeds logCount ${logCount}`);
    }
    if (!isHash64(eventDigest)) faults.push(`${label} done record eventDigest must be 0x + 64 lowercase hex`);
    if (typeof host === 'string' && attempts.some((attempt) => attempt.host === host)) {
      faults.push(`${label} done record names ${host} after that host already FAILED; a retry must use the second host`);
    }
    if (
      faults.length === 0 &&
      typeof host === 'string' &&
      isWholeNumber(logCount) &&
      isWholeNumber(liquidatedCount) &&
      isHash64(eventDigest) &&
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
          liquidatedCount,
          eventDigest,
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
    if (raw.liquidatedCount === 0) faults.push(`${label} failed chunk must record liquidatedCount null, never 0`);
    else if (raw.liquidatedCount !== null) {
      faults.push(`${label} failed chunk must record liquidatedCount null, never ${String(raw.liquidatedCount)}`);
    }
    if (raw.eventDigest !== null) faults.push(`${label} failed chunk must record eventDigest null`);
    const errorText = typeof raw.error === 'string' && raw.error.trim() !== '' ? raw.error : null;
    if (errorText === null) faults.push(`${label} failed chunk has no error text`);
    if (attempts.length < 2) {
      faults.push(`${label} failed chunk must be retried on a second host; attempts name ${attempts.length} host(s)`);
    } else if (new Set(attempts.map((attempt) => attempt.host)).size < 2) {
      faults.push(
        `${label} failed chunk must be retried on a second host; attempts repeat ${attempts.map((attempt) => attempt.host).join(', ')}`,
      );
    }
    if (faults.length === 0 && errorText !== null && readAtUtc !== null && readAtPt !== null) {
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
          liquidatedCount: null,
          eventDigest: null,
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

export function validateLiquidationCheckpoint(
  plan: LiquidationHistoryPlan,
  records: readonly unknown[],
): LiquidationChunkRecord[] {
  if (!Array.isArray(records)) throw new Error('invalid liquidation history checkpoint: chunks must be an array');
  const faults: string[] = [];
  const byIndex = new Map<number, LiquidationChunkRecord>();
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
    const inspected = inspectLiquidationChunkRecord(range, raw);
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
  if (faults.length > 0) throw new Error(`invalid liquidation history checkpoint: ${faults.join('; ')}`);
  const normalized: LiquidationChunkRecord[] = [];
  for (const index of [...byIndex.keys()].sort((a, b) => a - b)) {
    const record = byIndex.get(index);
    if (record !== undefined) normalized.push(record);
  }
  return normalized;
}

export function pendingLiquidationChunkRanges(
  plan: LiquidationHistoryPlan,
  records: readonly unknown[],
): BlockChunkRange[] {
  const valid = validateLiquidationCheckpoint(plan, records);
  const done = new Set<number>();
  for (const record of valid) {
    if (record.status === 'done') done.add(record.index);
  }
  return plan.chunks.filter((range) => !done.has(range.index));
}

export function validateCompletedLiquidationCheckpoint(
  plan: LiquidationHistoryPlan,
  records: readonly unknown[],
): LiquidationChunkDone[] {
  const valid = validateLiquidationCheckpoint(plan, records);
  if (valid.length !== plan.chunkCount) {
    const missing = plan.chunks.slice(valid.length).map((range) => range.index);
    const tail = missing.length > 5 ? `${missing.slice(0, 5).join(', ')}, ...` : missing.join(', ');
    throw new Error(
      `liquidation history is not complete: ${valid.length} of ${plan.chunkCount} chunks recorded; missing chunk index ${tail}`,
    );
  }
  const completed: LiquidationChunkDone[] = [];
  const failed: LiquidationChunkFailed[] = [];
  for (const record of valid) {
    if (record.status === 'done') completed.push(record);
    else failed.push(record);
  }
  if (failed.length > 0) {
    const first = failed[0];
    throw new Error(
      `liquidation history is not complete: ${failed.length} chunk(s) FAILED, first chunk ${first?.index ?? '?'} (${first?.fromBlock ?? '?'}..${first?.toBlock ?? '?'})`,
    );
  }
  return completed;
}

export type FetchLiquidationChunk = (range: BlockChunkRange, host: string) => Promise<unknown>;

export interface ScanLiquidationChunkOptions {
  range: BlockChunkRange;
  hosts: readonly string[];
  fetchChunk: FetchLiquidationChunk;
  now: () => Date;
  onAttemptFailed?: (range: BlockChunkRange, attempt: FailedAttempt) => void;
}

export interface LiquidationChunkScanResult {
  record: LiquidationChunkRecord;
  events: LiquidationEvent[] | null;
}

async function scanPendingLiquidationChunk(
  options: ScanLiquidationChunkOptions,
): Promise<LiquidationChunkScanResult> {
  const { range, hosts, fetchChunk, now, onAttemptFailed } = options;
  const order = [...new Set(hosts)];
  if (order.length === 0) throw new Error('at least one scan host is required');
  const attempts: FailedAttempt[] = [];
  for (const host of order) {
    try {
      const logs = await fetchChunk(range, host);
      if (!Array.isArray(logs)) {
        throw new Error(`host response for blocks ${range.fromBlock}..${range.toBlock} is not a log array`);
      }
      const at = now();
      const { record, events } = recordLiquidationChunkDone(range, host, logs, at, attempts);
      return { record, events };
    } catch (error) {
      const at = now();
      const rawMessage = error instanceof Error ? error.message : String(error);
      const message = rawMessage.trim() === '' ? 'unknown error' : rawMessage;
      const attempt: FailedAttempt = {
        host,
        status: 'FAILED',
        readAtUtc: at.toISOString(),
        readAtPt: formatLosAngelesTime(at),
        error: message,
      };
      attempts.push(attempt);
      if (onAttemptFailed !== undefined) onAttemptFailed(range, attempt);
    }
  }
  const at = now();
  const error = `all ${attempts.length} host(s) failed: ${attempts.map((attempt) => `${attempt.host}: ${attempt.error}`).join(' | ')}`;
  return { record: recordLiquidationChunkFailed(range, attempts, error, at), events: null };
}

export interface LiquidationRunOptions {
  plan: LiquidationHistoryPlan;
  existing: readonly unknown[];
  hosts: readonly string[];
  fetchChunk: FetchLiquidationChunk;
  now: () => Date;
  maxChunks?: number;
  onAttemptFailed?: (range: BlockChunkRange, attempt: FailedAttempt) => void;
  onRecord?: (record: LiquidationChunkRecord, events: LiquidationEvent[] | null, chunks: LiquidationChunkRecord[]) => void;
}

export interface LiquidationRunResult {
  chunks: LiquidationChunkRecord[];
  fetched: number[];
  failed: LiquidationChunkFailed | null;
  eventsByChunk: Map<number, LiquidationEvent[]>;
}

export async function runLiquidationHistory(options: LiquidationRunOptions): Promise<LiquidationRunResult> {
  const { plan, existing, hosts, fetchChunk, now, maxChunks, onAttemptFailed, onRecord } = options;
  if (maxChunks !== undefined && (!isWholeNumber(maxChunks) || maxChunks <= 0)) {
    throw new Error(`maxChunks must be a positive whole number, got ${String(maxChunks)}`);
  }
  const valid = validateLiquidationCheckpoint(plan, existing);
  const byIndex = new Map<number, LiquidationChunkRecord>();
  for (const record of valid) byIndex.set(record.index, record);
  const pending = pendingLiquidationChunkRanges(plan, valid);
  const limited = maxChunks === undefined ? pending : pending.slice(0, maxChunks);
  const fetched: number[] = [];
  const eventsByChunk = new Map<number, LiquidationEvent[]>();
  let failed: LiquidationChunkFailed | null = null;

  const snapshot = (): LiquidationChunkRecord[] => {
    const out: LiquidationChunkRecord[] = [];
    for (let index = 0; index < plan.chunkCount; index += 1) {
      const record = byIndex.get(index);
      if (record !== undefined) out.push(record);
    }
    return out;
  };

  for (const range of limited) {
    const result = await scanPendingLiquidationChunk({
      range,
      hosts,
      fetchChunk,
      now,
      ...(onAttemptFailed === undefined ? {} : { onAttemptFailed }),
    });
    fetched.push(range.index);
    byIndex.set(range.index, result.record);
    if (result.record.status === 'done') {
      const events = result.events ?? [];
      eventsByChunk.set(range.index, events);
      const chunks = snapshot();
      validateLiquidationCheckpoint(plan, chunks);
      if (onRecord !== undefined) onRecord(result.record, events, chunks);
    } else {
      failed = result.record;
      const chunks = snapshot();
      validateLiquidationCheckpoint(plan, chunks);
      if (onRecord !== undefined) onRecord(result.record, null, chunks);
      break;
    }
  }
  const chunks = snapshot();
  validateLiquidationCheckpoint(plan, chunks);
  return { chunks, fetched, failed, eventsByChunk };
}

export interface LatestLiquidation {
  blockNumber: number;
  transactionHash: string;
  logIndex: number;
}

/** Latest LiquidationCall per liquidated user across every scanned chunk. */
export function summariseLiquidations(events: readonly LiquidationEvent[]): Map<string, LatestLiquidation> {
  const out = new Map<string, LatestLiquidation>();
  for (const event of events) {
    const current = out.get(event.user);
    if (
      current === undefined ||
      event.blockNumber > current.blockNumber ||
      (event.blockNumber === current.blockNumber && event.logIndex > current.logIndex)
    ) {
      out.set(event.user, {
        blockNumber: event.blockNumber,
        transactionHash: event.transactionHash.toLowerCase(),
        logIndex: event.logIndex,
      });
    }
  }
  return out;
}
