#!/usr/bin/env node
// PURPOSE: Operator script that runs aave health sweep for aave-keeper-base.
/**
 * Read-only resumable Aave V3 Ethereum mainnet health sweep runner.
 *
 * Reads every committed borrower address at one pinned head block through
 * Multicall3 aggregate3 of Pool.getUserAccountData in fixed address chunks,
 * then reads Pool LiquidationCall logs from the deployment block through the
 * same pinned head so each account below health 1.00 is classified as never
 * liquidated or liquidated before. Each chunk is written to its checkpoint
 * with its range, pinned block, host, UTC and Pacific read time and digest. A
 * failed host or any failed address read is logged FAILED and retried on the
 * next host. A chunk that fails on every host is FAILED with null counts
 * (never zero) and stops the run with exit 1. A rerun resumes from the last
 * checkpoint and fetches only unfinished chunks. Requests are paced per host
 * and the first rate-limit error backs off and slows that host.
 *
 *   set -a; . ./.env.local; set +a
 *   npm run health:sweep
 *   npm run health:sweep -- --max-chunks=2
 *
 * Read-only: no signer key is read, no transaction is built, signed or sent,
 * no money moves and no key is printed. Checkpoints and journals live under
 * gitignored state/; the committed manifest and proof list live under
 * data/discovery/ and docs/audit/.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { decodeFunctionResult, encodeFunctionData, parseAbi, type Hex } from 'viem';
import {
  AAVE_V3_DEPLOYMENT_BLOCK,
  AAVE_V3_POOL,
  DEFAULT_ACCOUNT_CHUNK_SIZE,
  DEFAULT_LIQUIDATION_CHUNK_BLOCKS,
  HEALTH_CHECKPOINT_SCHEMA,
  HEALTH_DECIMALS,
  HEALTH_ONE_RAW,
  HEALTH_SWEEP_HOSTS,
  HEALTH_SWEEP_SCHEMA,
  LIQUIDATION_CHECKPOINT_SCHEMA,
  LIQUIDATION_EVENT_SIGNATURE,
  LIQUIDATION_HISTORY_SCHEMA,
  LIQUIDATION_SCAN_HOSTS,
  LIQUIDATION_TOPIC,
  MULTICALL3,
  SECOND_HOST_MAX_RANGE,
  USD_BASE_DECIMALS,
  addressesForChunk,
  digestAccountRows,
  digestAddressList,
  digestLiquidationEvents,
  pendingHealthChunkRanges,
  pendingLiquidationChunkRanges,
  planHealthSweep,
  planLiquidationHistory,
  runHealthSweep,
  runLiquidationHistory,
  summariseLiquidations,
  validateAddressList,
  validateCompletedHealthCheckpoint,
  validateCompletedLiquidationCheckpoint,
  validateHealthCheckpoint,
  validateLiquidationCheckpoint,
} from '../src/aave-health-sweep.js';
import type {
  AccountChunkRange,
  AccountRow,
  BlockChunkRange,
  HealthChunkDone,
  HealthChunkRecord,
  HealthSweepPlan,
  LatestLiquidation,
  LiquidationChunkRecord,
  LiquidationEvent,
  LiquidationHistoryPlan,
} from '../src/aave-health-sweep.js';
import { formatLosAngelesTime, formatScaled } from '../src/health-exact.js';

const ETHERSCAN_URL = 'https://api.etherscan.io/v2/api';
const TENDERLY_URL = 'https://mainnet.gateway.tenderly.co';
const HEALTH_HOST_URLS: Readonly<Record<string, string>> = {
  'eth.drpc.org': 'https://eth.drpc.org',
  'mainnet.gateway.tenderly.co': TENDERLY_URL,
  'ethereum-rpc.publicnode.com': 'https://ethereum-rpc.publicnode.com',
  'tenderly-rpc': TENDERLY_URL,
};
const HEALTH_HOSTS: string[] = [...HEALTH_SWEEP_HOSTS];
const LIQUIDATION_HOSTS: string[] = [...LIQUIDATION_SCAN_HOSTS];
const HOST_BASE_PACE_MS: Readonly<Record<string, number>> = {
  'eth.drpc.org': 300,
  'mainnet.gateway.tenderly.co': 300,
  'ethereum-rpc.publicnode.com': 300,
  'etherscan-v2': 300,
  'tenderly-rpc': 40,
};
const RATE_LIMIT_BASE_BACKOFF_MS = 1_000;
const RATE_LIMIT_MAX_PACE_MS = 4_800;
const ADDRESS_LIST_FILE = 'data/discovery/aave-history-borrowers-2026-12-23.txt.gz';
const HISTORY_MANIFEST_FILE = 'data/discovery/aave-history-scan-2026-12-23.json';
const OUT_JSON = 'data/discovery/aave-health-sweep-2026-12-25.json';
const OUT_DOC = 'docs/audit/below-1-health-sweep-2026-12-25.md';
const POOL_ABI = parseAbi([
  'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)',
]);
const MC_ABI = parseAbi([
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
]);

interface PinnedHead {
  block: number;
  hash: string;
  timestampUtc: string;
  timestampPt: string;
  readAtUtc: string;
  readAtPt: string;
}

interface HealthCheckpointFile {
  schema: string;
  chainId: number;
  pool: string;
  multicall3: string;
  addressListFile: string;
  addressCount: number;
  addressListDigest: string;
  chunkSize: number;
  chunkCount: number;
  pinnedHead: PinnedHead;
  hosts: string[];
  startedAtUtc: string;
  startedAtPt: string;
  updatedAtUtc: string;
  updatedAtPt: string;
  chunks: unknown[];
}

interface LiquidationCheckpointFile {
  schema: string;
  chainId: number;
  pool: string;
  event: string;
  topic0: string;
  fromBlock: number;
  toBlock: number;
  chunkBlocks: number;
  chunkCount: number;
  pinnedHead: PinnedHead;
  hosts: string[];
  startedAtUtc: string;
  startedAtPt: string;
  updatedAtUtc: string;
  updatedAtPt: string;
  chunks: unknown[];
}

interface HealthJournalEntry {
  index: number;
  fromIndex: number;
  toIndex: number;
  rows: AccountRow[];
}

interface LiquidationJournalEntry {
  index: number;
  fromBlock: number;
  toBlock: number;
  events: LiquidationEvent[];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isWhole(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const toHex = (value: number): string => `0x${value.toString(16)}`;

function arg(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  const hit = process.argv.find((value) => value.startsWith(prefix));
  return hit === undefined ? fallback : hit.slice(prefix.length);
}

function wholeArg(name: string, fallback: number): number {
  const raw = arg(name, String(fallback));
  const value = Number(raw);
  if (!Number.isInteger(value)) throw new Error(`--${name} must be a whole number, got ${raw}`);
  return value;
}

interface HostPacer {
  intervalMs: number;
  nextAt: number;
}

const pacers = new Map<string, HostPacer>();

function pacerFor(host: string): HostPacer {
  let pacer = pacers.get(host);
  if (pacer === undefined) {
    pacer = { intervalMs: HOST_BASE_PACE_MS[host] ?? 300, nextAt: 0 };
    pacers.set(host, pacer);
  }
  return pacer;
}

/** Wait until the host's pacing slot is free, then reserve the next slot. */
async function pace(host: string): Promise<void> {
  const pacer = pacerFor(host);
  const wait = pacer.nextAt - Date.now();
  if (wait > 0) await sleep(wait);
  pacer.nextAt = Date.now() + pacer.intervalMs;
}

/** Back off and slow down on the first rate-limit error from a host. */
async function backoffHost(host: string, attempt: number, reason: string): Promise<void> {
  const pacer = pacerFor(host);
  pacer.intervalMs = Math.min(pacer.intervalMs * 2, RATE_LIMIT_MAX_PACE_MS);
  const delay = RATE_LIMIT_BASE_BACKOFF_MS * 2 ** attempt;
  pacer.nextAt = Date.now() + delay;
  console.error(
    `[health-sweep] RATE LIMIT on ${host}${reason === '' ? '' : ` (${reason})`}; backing off ${delay} ms and pacing at ${pacer.intervalMs} ms`,
  );
  await sleep(delay);
}

function isRateLimitText(text: string): boolean {
  return /rate limit|too many|max calls|limit exceeded|exceeded the rate|request limit|429/i.test(text);
}

async function rpcCall(host: string, method: string, params: unknown[]): Promise<unknown> {
  const url = HEALTH_HOST_URLS[host];
  if (url === undefined) throw new Error(`unknown RPC host ${host}`);
  let lastMessage = 'no attempt';
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await pace(host);
    let response: Response;
    let textBody: string;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(30_000),
      });
      textBody = await response.text();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${host} ${method} request failed: ${message}`);
    }
    if (response.status === 429) {
      lastMessage = 'HTTP 429';
      if (attempt < 3) {
        await backoffHost(host, attempt, 'HTTP 429');
        continue;
      }
      throw new Error(`${host} ${method} HTTP 429 rate limited after 4 attempts`);
    }
    if (!response.ok) throw new Error(`${host} ${method} HTTP ${response.status}`);
    let body: unknown;
    try {
      body = JSON.parse(textBody);
    } catch (error) {
      throw new Error(
        `${host} ${method} returned unreadable JSON (HTTP ${response.status}): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (!isObject(body)) throw new Error(`${host} ${method} returned a non-object body (HTTP ${response.status})`);
    const rpcError = body.error;
    if (rpcError !== undefined && rpcError !== null) {
      const errorObject = isObject(rpcError) ? rpcError : null;
      const code = errorObject?.code;
      const message = errorObject !== null ? String(errorObject.message ?? 'no message') : String(rpcError);
      if (isRateLimitText(message) || code === 429 || code === -32005) {
        lastMessage = message;
        if (attempt < 3) {
          await backoffHost(host, attempt, message.slice(0, 120));
          continue;
        }
        throw new Error(`${host} ${method} rate limited after 4 attempts: ${message}`);
      }
      throw new Error(`${host} ${method} rpc error ${String(code ?? '')}: ${message}`.trim());
    }
    if (!('result' in body)) throw new Error(`${host} ${method} returned no result field`);
    return body.result;
  }
  throw new Error(`${host} ${method} failed: ${lastMessage}`);
}

async function etherscanCall(query: string, label: string): Promise<Record<string, unknown>> {
  const key = process.env.ETHERSCAN_API_KEY;
  if (key === undefined || key === '') {
    throw new Error('ETHERSCAN_API_KEY is not set; load the env before the sweep');
  }
  const url = `${ETHERSCAN_URL}?chainid=1&${query}&apikey=${encodeURIComponent(key)}`;
  let lastMessage = 'no attempt';
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await pace('etherscan-v2');
    let response: Response;
    let textBody: string;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      textBody = await response.text();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`etherscan request failed for ${label}: ${message}`);
    }
    if (response.status === 429) {
      lastMessage = 'HTTP 429';
      if (attempt < 3) {
        await backoffHost('etherscan-v2', attempt, 'HTTP 429');
        continue;
      }
      throw new Error(`etherscan HTTP 429 after 4 attempts for ${label}`);
    }
    if (!response.ok) throw new Error(`etherscan HTTP ${response.status} for ${label}`);
    let body: unknown;
    try {
      body = JSON.parse(textBody);
    } catch (error) {
      throw new Error(
        `etherscan returned unreadable JSON (HTTP ${response.status}) for ${label}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (!isObject(body)) throw new Error(`etherscan returned a non-object body (HTTP ${response.status}) for ${label}`);
    const messageText = String(body.message ?? '');
    const resultText = typeof body.result === 'string' ? body.result : '';
    if (isRateLimitText(`${messageText} ${resultText}`)) {
      lastMessage = `${messageText} ${resultText}`.trim().slice(0, 120);
      if (attempt < 3) {
        await backoffHost('etherscan-v2', attempt, lastMessage);
        continue;
      }
      throw new Error(`etherscan rate limited after 4 attempts for ${label}: ${lastMessage}`);
    }
    return body;
  }
  throw new Error(`etherscan request failed for ${label}: ${lastMessage}`);
}

async function fetchEtherscanRange(from: number, to: number): Promise<unknown[]> {
  const logs: unknown[] = [];
  for (let page = 1; page <= 12; page += 1) {
    const query = `module=logs&action=getLogs&address=${AAVE_V3_POOL}&topic0=${LIQUIDATION_TOPIC}&fromBlock=${from}&toBlock=${to}&offset=1000&page=${page}`;
    const body = await etherscanCall(query, `blocks ${from}..${to} page ${page}`);
    const message = String(body.message ?? '');
    const result = body.result;
    const resultText = typeof result === 'string' ? result : '';
    if (body.status === '0' && /no records found|no logs found/i.test(`${message} ${resultText}`)) {
      return logs;
    }
    if (body.status !== '1' || !Array.isArray(result)) {
      throw new Error(`etherscan error for blocks ${from}..${to} page ${page}: ${message} ${resultText}`.trim());
    }
    logs.push(...result);
    if (result.length < 1000) return logs;
  }
  throw new Error(`etherscan range ${from}..${to} returned more than 12,000 logs; second host must read it`);
}

async function fetchTenderlyRange(from: number, to: number): Promise<unknown[]> {
  const logs: unknown[] = [];
  for (let start = from; start <= to; start += SECOND_HOST_MAX_RANGE) {
    const end = Math.min(to, start + SECOND_HOST_MAX_RANGE - 1);
    const result = await rpcCall('tenderly-rpc', 'eth_getLogs', [
      { address: AAVE_V3_POOL, topics: [LIQUIDATION_TOPIC], fromBlock: toHex(start), toBlock: toHex(end) },
    ]);
    if (!Array.isArray(result)) throw new Error(`tenderly returned no log array for blocks ${start}..${end}`);
    logs.push(...result);
  }
  return logs;
}

async function fetchLiquidationChunk(range: BlockChunkRange, host: string): Promise<unknown> {
  if (host === 'etherscan-v2') return fetchEtherscanRange(range.fromBlock, range.toBlock);
  if (host === 'tenderly-rpc') return fetchTenderlyRange(range.fromBlock, range.toBlock);
  throw new Error(`unknown liquidation history host ${host}`);
}

let pinnedBlockNumber = 0;

async function fetchHealthChunk(range: AccountChunkRange, addresses: readonly string[], host: string): Promise<unknown> {
  const calls = addresses.map((address) => ({
    target: AAVE_V3_POOL,
    allowFailure: true,
    callData: encodeFunctionData({ abi: POOL_ABI, functionName: 'getUserAccountData', args: [address] as never }),
  }));
  const data = encodeFunctionData({ abi: MC_ABI, functionName: 'aggregate3', args: [calls] as never });
  const raw = await rpcCall(host, 'eth_call', [{ to: MULTICALL3, data }, toHex(pinnedBlockNumber)]);
  if (typeof raw !== 'string') {
    throw new Error(`multicall response for chunk ${range.index} on ${host} is not a hex string`);
  }
  const decoded: unknown = decodeFunctionResult({ abi: MC_ABI, functionName: 'aggregate3', data: raw as Hex });
  if (!Array.isArray(decoded)) {
    throw new Error(`multicall decode for chunk ${range.index} on ${host} is not an array`);
  }
  return decoded.map((item) => {
    if (!isObject(item)) return null;
    return { success: item.success, returnData: item.returnData };
  });
}

async function readHead(targetArg: string): Promise<PinnedHead> {
  let block: number;
  if (targetArg !== '') {
    block = Number(targetArg);
    if (!Number.isInteger(block) || block <= 0) {
      throw new Error(`--to must be a positive whole number, got ${targetArg}`);
    }
  } else {
    let blockHex: string | null = null;
    let lastMessage = '';
    for (const host of HEALTH_HOSTS) {
      try {
        const result = await rpcCall(host, 'eth_blockNumber', []);
        if (typeof result !== 'string' || !/^0x[0-9a-fA-F]+$/.test(result)) {
          throw new Error(`eth_blockNumber returned ${String(result)}`);
        }
        blockHex = result;
        break;
      } catch (error) {
        lastMessage = error instanceof Error ? error.message : String(error);
        console.error(`[health-sweep] head read on ${host} failed: ${lastMessage}; trying the next RPC host`);
      }
    }
    if (blockHex === null) throw new Error(`no RPC host returned a head block: ${lastMessage}`);
    block = Number(BigInt(blockHex));
  }
  let lastMessage = '';
  for (const host of HEALTH_HOSTS) {
    try {
      const result = await rpcCall(host, 'eth_getBlockByNumber', [toHex(block), false]);
      if (!isObject(result)) throw new Error(`no block ${block} returned`);
      const hash = result.hash;
      const timestamp = result.timestamp;
      if (typeof hash !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new Error(`block ${block} has no hash`);
      if (typeof timestamp !== 'string' || !/^0x[0-9a-fA-F]+$/.test(timestamp)) throw new Error(`block ${block} has no timestamp`);
      const at = new Date(Number(BigInt(timestamp)) * 1000);
      const readAt = new Date();
      return {
        block,
        hash: hash.toLowerCase(),
        timestampUtc: at.toISOString(),
        timestampPt: formatLosAngelesTime(at),
        readAtUtc: readAt.toISOString(),
        readAtPt: formatLosAngelesTime(readAt),
      };
    } catch (error) {
      lastMessage = error instanceof Error ? error.message : String(error);
      console.error(`[health-sweep] block ${block} read on ${host} failed: ${lastMessage}; trying the next RPC host`);
    }
  }
  throw new Error(`no RPC host returned block ${block}: ${lastMessage}`);
}

function writeJsonAtomic(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.tmp-${process.pid}`;
  writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(temp, path);
}

function saveCheckpoint(path: string, checkpoint: HealthCheckpointFile | LiquidationCheckpointFile, at: Date): void {
  checkpoint.updatedAtUtc = at.toISOString();
  checkpoint.updatedAtPt = formatLosAngelesTime(at);
  writeJsonAtomic(path, checkpoint);
}

function requireObject(parsed: unknown, path: string, what: string): Record<string, unknown> {
  if (!isObject(parsed)) throw new Error(`${what} ${path} is not an object`);
  return parsed;
}

function requireString(value: unknown, path: string, what: string, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${what} ${path} ${field} is missing`);
  return value;
}

function requireWhole(value: unknown, path: string, what: string, field: string): number {
  if (!isWhole(value)) throw new Error(`${what} ${path} ${field} is not a whole number`);
  return value;
}

function parsePinnedHead(raw: unknown, path: string): PinnedHead {
  const what = 'checkpoint';
  if (!isObject(raw)) throw new Error(`${what} ${path} pinnedHead is not an object`);
  const block = requireWhole(raw.block, path, what, 'pinnedHead.block');
  const hash = requireString(raw.hash, path, what, 'pinnedHead.hash');
  if (!/^0x[0-9a-f]{64}$/.test(hash)) throw new Error(`${what} ${path} pinnedHead.hash is not 0x + 64 lowercase hex`);
  const timestampUtc = requireString(raw.timestampUtc, path, what, 'pinnedHead.timestampUtc');
  const timestampPt = requireString(raw.timestampPt, path, what, 'pinnedHead.timestampPt');
  const readAtUtc = requireString(raw.readAtUtc, path, what, 'pinnedHead.readAtUtc');
  const readAtPt = requireString(raw.readAtPt, path, what, 'pinnedHead.readAtPt');
  return { block, hash, timestampUtc, timestampPt, readAtUtc, readAtPt };
}

function readStringArray(raw: unknown, path: string, what: string, field: string): string[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new Error(`${what} ${path} ${field} must be a non-empty array`);
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string' || item.trim() === '') throw new Error(`${what} ${path} ${field} must hold non-empty strings`);
    out.push(item);
  }
  return out;
}

function readHealthCheckpoint(path: string): HealthCheckpointFile | null {
  if (!existsSync(path)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`checkpoint ${path} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  const doc = requireObject(parsed, path, 'checkpoint');
  const bad = (why: string): Error => new Error(`checkpoint ${path} ${why}; refusing to resume`);
  if (doc.schema !== HEALTH_CHECKPOINT_SCHEMA) {
    throw bad(`schema is ${String(doc.schema)}, expected ${HEALTH_CHECKPOINT_SCHEMA}`);
  }
  if (doc.chainId !== 1) throw bad(`chainId is ${String(doc.chainId)}, expected 1`);
  if (doc.pool !== AAVE_V3_POOL) throw bad(`pool is ${String(doc.pool)}, expected ${AAVE_V3_POOL}`);
  if (doc.multicall3 !== MULTICALL3) throw bad(`multicall3 is ${String(doc.multicall3)}, expected ${MULTICALL3}`);
  if (!Array.isArray(doc.chunks)) throw bad('chunks must be an array');
  return {
    schema: HEALTH_CHECKPOINT_SCHEMA,
    chainId: 1,
    pool: AAVE_V3_POOL,
    multicall3: MULTICALL3,
    addressListFile: requireString(doc.addressListFile, path, 'checkpoint', 'addressListFile'),
    addressCount: requireWhole(doc.addressCount, path, 'checkpoint', 'addressCount'),
    addressListDigest: requireString(doc.addressListDigest, path, 'checkpoint', 'addressListDigest'),
    chunkSize: requireWhole(doc.chunkSize, path, 'checkpoint', 'chunkSize'),
    chunkCount: requireWhole(doc.chunkCount, path, 'checkpoint', 'chunkCount'),
    pinnedHead: parsePinnedHead(doc.pinnedHead, path),
    hosts: readStringArray(doc.hosts, path, 'checkpoint', 'hosts'),
    startedAtUtc: requireString(doc.startedAtUtc, path, 'checkpoint', 'startedAtUtc'),
    startedAtPt: requireString(doc.startedAtPt, path, 'checkpoint', 'startedAtPt'),
    updatedAtUtc: requireString(doc.updatedAtUtc, path, 'checkpoint', 'updatedAtUtc'),
    updatedAtPt: requireString(doc.updatedAtPt, path, 'checkpoint', 'updatedAtPt'),
    chunks: doc.chunks,
  };
}

function readLiquidationCheckpoint(path: string): LiquidationCheckpointFile | null {
  if (!existsSync(path)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`checkpoint ${path} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  const doc = requireObject(parsed, path, 'checkpoint');
  const bad = (why: string): Error => new Error(`checkpoint ${path} ${why}; refusing to resume`);
  if (doc.schema !== LIQUIDATION_CHECKPOINT_SCHEMA) {
    throw bad(`schema is ${String(doc.schema)}, expected ${LIQUIDATION_CHECKPOINT_SCHEMA}`);
  }
  if (doc.chainId !== 1) throw bad(`chainId is ${String(doc.chainId)}, expected 1`);
  if (doc.pool !== AAVE_V3_POOL) throw bad(`pool is ${String(doc.pool)}, expected ${AAVE_V3_POOL}`);
  if (doc.event !== LIQUIDATION_EVENT_SIGNATURE) throw bad('event signature does not match LiquidationCall');
  if (doc.topic0 !== LIQUIDATION_TOPIC) throw bad('topic0 does not match the LiquidationCall topic');
  if (!Array.isArray(doc.chunks)) throw bad('chunks must be an array');
  return {
    schema: LIQUIDATION_CHECKPOINT_SCHEMA,
    chainId: 1,
    pool: AAVE_V3_POOL,
    event: LIQUIDATION_EVENT_SIGNATURE,
    topic0: LIQUIDATION_TOPIC,
    fromBlock: requireWhole(doc.fromBlock, path, 'checkpoint', 'fromBlock'),
    toBlock: requireWhole(doc.toBlock, path, 'checkpoint', 'toBlock'),
    chunkBlocks: requireWhole(doc.chunkBlocks, path, 'checkpoint', 'chunkBlocks'),
    chunkCount: requireWhole(doc.chunkCount, path, 'checkpoint', 'chunkCount'),
    pinnedHead: parsePinnedHead(doc.pinnedHead, path),
    hosts: readStringArray(doc.hosts, path, 'checkpoint', 'hosts'),
    startedAtUtc: requireString(doc.startedAtUtc, path, 'checkpoint', 'startedAtUtc'),
    startedAtPt: requireString(doc.startedAtPt, path, 'checkpoint', 'startedAtPt'),
    updatedAtUtc: requireString(doc.updatedAtUtc, path, 'checkpoint', 'updatedAtUtc'),
    updatedAtPt: requireString(doc.updatedAtPt, path, 'checkpoint', 'updatedAtPt'),
    chunks: doc.chunks,
  };
}

function rowFromJournal(raw: unknown, path: string, line: number): AccountRow {
  const label = `health journal ${path} line ${line}`;
  if (!isObject(raw)) throw new Error(`${label} row is not an object`);
  const stringField = (field: string): string => {
    const value = raw[field];
    if (typeof value !== 'string') throw new Error(`${label} row ${field} is not a string`);
    return value;
  };
  const address = stringField('address');
  if (!/^0x[0-9a-f]{40}$/.test(address)) throw new Error(`${label} row address is malformed`);
  const belowOne = raw.belowOne;
  if (typeof belowOne !== 'boolean') throw new Error(`${label} row belowOne is not a boolean`);
  return {
    address,
    collateralBase: stringField('collateralBase'),
    totalDebtBase: stringField('totalDebtBase'),
    availableBorrowsBase: stringField('availableBorrowsBase'),
    liquidationThreshold: stringField('liquidationThreshold'),
    ltv: stringField('ltv'),
    healthFactorRaw: stringField('healthFactorRaw'),
    healthFactor: stringField('healthFactor'),
    debtUsd: stringField('debtUsd'),
    belowOne,
  };
}

function readHealthJournal(path: string): Map<number, HealthJournalEntry> {
  const entries = new Map<number, HealthJournalEntry>();
  if (!existsSync(path)) return entries;
  const lines = readFileSync(path, 'utf8').split('\n');
  for (const [lineIndex, line] of lines.entries()) {
    if (line.trim() === '') continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (error) {
      throw new Error(
        `health journal ${path} line ${lineIndex + 1} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (!isObject(parsed)) throw new Error(`health journal ${path} line ${lineIndex + 1} is not an object`);
    const index = parsed.index;
    const fromIndex = parsed.fromIndex;
    const toIndex = parsed.toIndex;
    const rawRows = parsed.rows;
    if (!isWhole(index) || !isWhole(fromIndex) || !isWhole(toIndex) || !Array.isArray(rawRows)) {
      throw new Error(`health journal ${path} line ${lineIndex + 1} has a missing or malformed field`);
    }
    const rows = rawRows.map((rawRow) => rowFromJournal(rawRow, path, lineIndex + 1));
    entries.set(index, { index, fromIndex, toIndex, rows });
  }
  return entries;
}

function journalRowsForDoneChunks(
  records: readonly HealthChunkRecord[],
  addresses: readonly string[],
  plan: HealthSweepPlan,
  journal: Map<number, HealthJournalEntry>,
): Map<number, AccountRow[]> {
  const rowsByChunk = new Map<number, AccountRow[]>();
  for (const record of records) {
    if (record.status !== 'done') continue;
    const entry = journal.get(record.index);
    if (entry === undefined) {
      throw new Error(
        `checkpoint marks chunk ${record.index} (addresses ${record.fromIndex}..${record.toIndex}) done, but the health journal has no entry; refusing to redo or skip a finished chunk`,
      );
    }
    if (entry.fromIndex !== record.fromIndex || entry.toIndex !== record.toIndex) {
      throw new Error(
        `health journal chunk ${record.index} covers addresses ${entry.fromIndex}..${entry.toIndex}, checkpoint says ${record.fromIndex}..${record.toIndex}`,
      );
    }
    if (entry.rows.length !== record.okCount) {
      throw new Error(`health journal chunk ${record.index} has ${entry.rows.length} rows, checkpoint says ${record.okCount}`);
    }
    if (entry.rows.length !== record.addressCount) {
      throw new Error(`health journal chunk ${record.index} has ${entry.rows.length} rows for ${record.addressCount} addresses`);
    }
    const expectedAddresses = addressesForChunk(plan.chunks[record.index] ?? record, addresses);
    for (let offset = 0; offset < entry.rows.length; offset += 1) {
      const row = entry.rows[offset];
      const expected = expectedAddresses[offset];
      if (row === undefined || expected === undefined || row.address !== expected) {
        throw new Error(`health journal chunk ${record.index} row ${offset} address does not match the planned address slice`);
      }
      const rebuilt = {
        address: row.address,
        healthFactor: formatScaled(BigInt(row.healthFactorRaw), HEALTH_DECIMALS),
        debtUsd: formatScaled(BigInt(row.totalDebtBase), USD_BASE_DECIMALS),
        belowOne: BigInt(row.totalDebtBase) > 0n && BigInt(row.healthFactorRaw) < HEALTH_ONE_RAW,
      };
      if (
        rebuilt.healthFactor !== row.healthFactor ||
        rebuilt.debtUsd !== row.debtUsd ||
        rebuilt.belowOne !== row.belowOne
      ) {
        throw new Error(`health journal chunk ${record.index} row ${offset} derived values do not match its raw values`);
      }
    }
    if (digestAccountRows(entry.rows) !== record.resultDigest) {
      throw new Error(`health journal chunk ${record.index} digest does not match the checkpoint digest`);
    }
    const below = entry.rows.filter((row) => row.belowOne).length;
    if (below !== record.belowCount) {
      throw new Error(`health journal chunk ${record.index} has ${below} below 1.00, checkpoint says ${record.belowCount}`);
    }
    rowsByChunk.set(record.index, entry.rows.map((row) => ({ ...row })));
  }
  return rowsByChunk;
}

function eventFromJournal(raw: unknown, path: string, line: number): LiquidationEvent {
  const label = `liquidation journal ${path} line ${line}`;
  if (!isObject(raw)) throw new Error(`${label} event is not an object`);
  const user = raw.user;
  const transactionHash = raw.transactionHash;
  const blockNumber = raw.blockNumber;
  const logIndex = raw.logIndex;
  if (typeof user !== 'string' || !/^0x[0-9a-f]{40}$/.test(user)) throw new Error(`${label} event user is malformed`);
  if (typeof transactionHash !== 'string' || !/^0x[0-9a-f]{64}$/.test(transactionHash)) {
    throw new Error(`${label} event transactionHash is malformed`);
  }
  if (!isWhole(blockNumber) || blockNumber <= 0) throw new Error(`${label} event blockNumber is malformed`);
  if (!isWhole(logIndex) || logIndex < 0) throw new Error(`${label} event logIndex is malformed`);
  return { user, blockNumber, transactionHash, logIndex };
}

function readLiquidationJournal(path: string): Map<number, LiquidationJournalEntry> {
  const entries = new Map<number, LiquidationJournalEntry>();
  if (!existsSync(path)) return entries;
  const lines = readFileSync(path, 'utf8').split('\n');
  for (const [lineIndex, line] of lines.entries()) {
    if (line.trim() === '') continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (error) {
      throw new Error(
        `liquidation journal ${path} line ${lineIndex + 1} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (!isObject(parsed)) throw new Error(`liquidation journal ${path} line ${lineIndex + 1} is not an object`);
    const index = parsed.index;
    const fromBlock = parsed.fromBlock;
    const toBlock = parsed.toBlock;
    const rawEvents = parsed.events;
    if (!isWhole(index) || !isWhole(fromBlock) || !isWhole(toBlock) || !Array.isArray(rawEvents)) {
      throw new Error(`liquidation journal ${path} line ${lineIndex + 1} has a missing or malformed field`);
    }
    const events = rawEvents.map((rawEvent) => eventFromJournal(rawEvent, path, lineIndex + 1));
    entries.set(index, { index, fromBlock, toBlock, events });
  }
  return entries;
}

function journalEventsForDoneChunks(
  records: readonly LiquidationChunkRecord[],
  journal: Map<number, LiquidationJournalEntry>,
): Map<number, LiquidationEvent[]> {
  const eventsByChunk = new Map<number, LiquidationEvent[]>();
  for (const record of records) {
    if (record.status !== 'done') continue;
    const entry = journal.get(record.index);
    if (entry === undefined) {
      throw new Error(
        `checkpoint marks liquidation chunk ${record.index} (${record.fromBlock}..${record.toBlock}) done, but the journal has no entry; refusing to redo or skip a finished chunk`,
      );
    }
    if (entry.fromBlock !== record.fromBlock || entry.toBlock !== record.toBlock) {
      throw new Error(
        `liquidation journal chunk ${record.index} covers ${entry.fromBlock}..${entry.toBlock}, checkpoint says ${record.fromBlock}..${record.toBlock}`,
      );
    }
    if (entry.events.length !== record.logCount) {
      throw new Error(`liquidation journal chunk ${record.index} has ${entry.events.length} events, checkpoint says ${record.logCount}`);
    }
    for (const event of entry.events) {
      if (event.blockNumber < record.fromBlock || event.blockNumber > record.toBlock) {
        throw new Error(`liquidation journal chunk ${record.index} event block ${event.blockNumber} is outside the chunk`);
      }
    }
    const users = new Set(entry.events.map((event) => event.user)).size;
    if (users !== record.liquidatedCount) {
      throw new Error(`liquidation journal chunk ${record.index} has ${users} users, checkpoint says ${record.liquidatedCount}`);
    }
    if (digestLiquidationEvents(entry.events) !== record.eventDigest) {
      throw new Error(`liquidation journal chunk ${record.index} digest does not match the checkpoint digest`);
    }
    eventsByChunk.set(record.index, entry.events.map((event) => ({ ...event })));
  }
  return eventsByChunk;
}

function loadAddresses(path: string, manifestPath: string): { addresses: string[]; digest: string; expectedCount: number } {
  if (!existsSync(path)) throw new Error(`address list ${path} is missing`);
  const raw = readFileSync(path);
  const text = path.endsWith('.gz') ? gunzipSync(raw).toString('utf8') : raw.toString('utf8');
  const lines = text.split('\n').filter((line) => line !== '');
  const manifestRaw: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const manifest = requireObject(manifestRaw, manifestPath, 'history scan manifest');
  const counts = manifest.counts;
  const expectedCount = isObject(counts) ? counts.uniqueBorrowers : undefined;
  const expectedDigest = manifest.borrowerSetSha256;
  if (!isWhole(expectedCount) || typeof expectedDigest !== 'string') {
    throw new Error(`history scan manifest ${manifestPath} has no uniqueBorrowers count or borrowerSetSha256 digest`);
  }
  const addresses = validateAddressList(lines, { count: expectedCount, digest: expectedDigest });
  return { addresses, digest: digestAddressList(addresses), expectedCount };
}

function belowOneEntry(
  row: AccountRow,
  record: HealthChunkDone,
  liquidations: Map<string, LatestLiquidation>,
): Record<string, unknown> {
  const latest = liquidations.get(row.address);
  return {
    address: row.address,
    healthFactor: row.healthFactor,
    healthFactorRaw: row.healthFactorRaw,
    debtUsd: row.debtUsd,
    totalDebtBase: row.totalDebtBase,
    blockNumber: record.blockNumber,
    readAtPt: record.readAtPt,
    chunkIndex: record.index,
    liquidatedBefore: latest !== undefined,
    lastLiquidationBlock: latest?.blockNumber ?? null,
    lastLiquidationTransactionHash: latest?.transactionHash ?? null,
    lastLiquidationLogIndex: latest?.logIndex ?? null,
  };
}

function renderDoc(manifest: SweepManifest): string {
  const lines: string[] = [];
  lines.push('# Aave V3 Ethereum Mainnet Accounts Below Health 1.00: Full Borrower Health Sweep (2026-12-25)');
  lines.push('');
  lines.push('[← docs map](../INDEX.md)');
  lines.push('');
  lines.push(
    `Read-only health sweep of all \`${manifest.addressList.count}\` committed Ethereum mainnet Aave V3 borrower addresses at pinned head block \`${manifest.pinnedHead.block}\` (\`${manifest.pinnedHead.hash}\`), plus a full-history \`LiquidationCall\` log scan at the same pinned head to split accounts that were never liquidated from accounts liquidated before that still owe debt. No transaction was signed or sent, no money moved, no key was printed, and no money path, contract or deploy gate was touched. Pool \`${manifest.pool}\`. All clock times are \`America/Los_Angeles\` (PST, UTC-8).`,
  );
  lines.push('');
  lines.push('## 1. Sources, block and read time');
  lines.push('');
  lines.push('| Item | Value | Source | Read time (PST) |');
  lines.push('| --- | --- | --- | --- |');
  lines.push(
    `| Address list | \`${manifest.addressList.file}\`, \`${manifest.addressList.count}\` lowercase addresses, SHA-256 \`${manifest.addressList.digest}\` | \`data/discovery/aave-history-scan-2026-12-23.json\` | \`${manifest.startedAtPt}\` |`,
  );
  lines.push(
    `| Pinned head block | \`${manifest.pinnedHead.block}\`, hash \`${manifest.pinnedHead.hash}\`, block time \`${manifest.pinnedHead.timestampPt}\` | \`eth_getBlockByNumber\` on \`${manifest.hosts.health[0]}\` | \`${manifest.pinnedHead.readAtPt}\` |`,
  );
  lines.push(
    `| Health read method | Multicall3 \`${manifest.multicall3}\` \`aggregate3\` of Aave V3 Pool \`getUserAccountData\` for every address, decoded from the six raw 32-byte words; health at full 18-decimal precision from the returned raw health factor; debt USD at 8 base-currency decimals | \`src/aave-health-sweep.ts\`, \`scripts/aave-health-sweep.ts\` | \`${manifest.startedAtPt}\` to \`${manifest.completedAtPt}\` |`,
  );
  lines.push(
    `| Health chunks | \`${manifest.healthCoverage.plannedChunks}\` planned chunks of \`${manifest.plan.chunkSize}\` addresses (last chunk \`${manifest.healthCoverage.lastChunkAddresses}\` addresses); \`${manifest.healthCoverage.doneChunks}\` done, \`${manifest.healthCoverage.failedChunks}\` FAILED; \`${manifest.healthCoverage.addressesRead}\` addresses read, \`${manifest.healthCoverage.failedAddressReads}\` failed address reads | Health checkpoint records and journal, digest per chunk | \`${manifest.healthCoverage.startReadAtPt}\` to \`${manifest.healthCoverage.endReadAtPt}\` |`,
  );
  lines.push(
    `| Liquidation history | Pool \`${manifest.pool}\` \`LiquidationCall\` (topic0 \`${manifest.liquidationHistory.topic0}\`) from deployment block \`${manifest.liquidationHistory.fromBlock}\` through \`${manifest.liquidationHistory.toBlock}\`, \`${manifest.liquidationHistory.plannedChunks}\` chunks of \`${manifest.liquidationHistory.chunkBlocks}\` blocks; \`${manifest.liquidationHistory.doneChunks}\` done, \`${manifest.liquidationHistory.failedChunks}\` FAILED; \`${manifest.liquidationHistory.logCount}\` events, \`${manifest.liquidationHistory.uniqueLiquidatedAccounts}\` unique liquidated accounts | Etherscan V2 \`logs/getLogs\` and Tenderly RPC \`eth_getLogs\`, per-chunk records | \`${manifest.liquidationHistory.startReadAtPt}\` to \`${manifest.liquidationHistory.endReadAtPt}\` |`,
  );
  lines.push(
    `| Committed manifest | \`${manifest.manifestFile}\` | Generated by \`npm run health:sweep\` | \`${manifest.completedAtPt}\` |`,
  );
  lines.push('');
  lines.push('## 2. Counts');
  lines.push('');
  lines.push('| Group | Accounts | Total debt USD (exact, 8 decimals) |');
  lines.push('| --- | ---: | ---: |');
  lines.push(
    `| 1a. Never liquidated, health strictly below 1.00 and debt above zero | ${manifest.counts.belowOneNeverLiquidated} | ${manifest.counts.belowOneNeverLiquidatedDebtUsd} |`,
  );
  lines.push(
    `| 1b. Liquidated before, health strictly below 1.00 and debt above zero | ${manifest.counts.belowOneLiquidatedBefore} | ${manifest.counts.belowOneLiquidatedBeforeDebtUsd} |`,
  );
  lines.push(
    `| **All accounts strictly below 1.00** | **${manifest.counts.belowOne}** | **${manifest.counts.belowOneDebtUsd}** |`,
  );
  lines.push('');
  lines.push(
    `Addresses swept: ${manifest.counts.addressesRead} of ${manifest.counts.addressesPlanned}; failed chunks: ${manifest.healthCoverage.failedChunks}; failed address reads: ${manifest.healthCoverage.failedAddressReads}. Below 1.00 means the raw health factor is strictly below \`1${'0'.repeat(18)}\` (1.00 at 18 decimals) and \`totalDebtBase\` is above zero. An account is classified "liquidated before" when it appears as the indexed user (topic 3) of at least one Pool \`LiquidationCall\` event between block \`${manifest.liquidationHistory.fromBlock}\` and the pinned head, and still has debt at the pinned head.`,
  );
  lines.push('');
  lines.push('## 3. Hosts, retries and rate limiting');
  lines.push('');
  lines.push(
    `Health chunks rotate the primary host by chunk parity over ${manifest.hosts.health.map((host) => `\`${host}\``).join(', ')}; a failed attempt is logged and the chunk is retried on the next host. Liquidation chunks always try \`etherscan-v2\` first and retry on \`tenderly-rpc\`. Requests are paced per host (\`eth.drpc.org\`, \`mainnet.gateway.tenderly.co\` and \`ethereum-rpc.publicnode.com\` ${manifest.pacing.healthPaceMs} ms; \`etherscan-v2\` ${manifest.pacing.liquidationPaceMs} ms; \`tenderly-rpc\` ${manifest.pacing.tenderlyPaceMs} ms). The first rate-limit error on any host logs \`RATE LIMIT\`, backs off from ${manifest.pacing.rateLimitBaseBackoffMs} ms with doubling, and doubles that host's pacing up to ${manifest.pacing.rateLimitMaxPaceMs} ms. A chunk that fails on every host is recorded FAILED with null counts, never zero, and stops the run; the next run resumes from the checkpoint.`,
  );
  lines.push('');
  lines.push(
    `Health chunks by host: ${Object.entries(manifest.healthCoverage.chunksByHost)
      .map(([host, count]) => `\`${host}\` ${count}`)
      .join(', ')}. Health retried chunks: ${manifest.healthCoverage.retriedChunks}; failed health host attempts: ${manifest.healthCoverage.failedAttempts}.`,
  );
  lines.push('');
  lines.push(
    `Liquidation chunks by host: ${Object.entries(manifest.liquidationHistory.chunksByHost)
      .map(([host, count]) => `\`${host}\` ${count}`)
      .join(', ')}. Liquidation retried chunks: ${manifest.liquidationHistory.retriedChunks}; failed liquidation host attempts: ${manifest.liquidationHistory.failedAttempts}.`,
  );
  if (manifest.healthAttempts.length > 0 || manifest.liquidationAttempts.length > 0) {
    lines.push('');
    lines.push('| Scan | Chunk | Range | Failed host | Failed at (PST) | Error |');
    lines.push('| --- | ---: | --- | --- | --- | --- |');
    for (const entry of manifest.healthAttempts) {
      lines.push(
        `| health | ${entry.chunk} | addresses ${entry.from}..${entry.to} | \`${entry.host}\` | ${entry.readAtPt} | ${entry.error.replace(/\|/g, '\\|')} |`,
      );
    }
    for (const entry of manifest.liquidationAttempts) {
      lines.push(
        `| liquidation | ${entry.chunk} | blocks ${entry.from}..${entry.to} | \`${entry.host}\` | ${entry.readAtPt} | ${entry.error.replace(/\|/g, '\\|')} |`,
      );
    }
  }
  lines.push('');
  lines.push('## 4. Proof list: accounts strictly below health 1.00');
  lines.push('');
  lines.push(
    `Every address below has health strictly below 1.00 at pinned block \`${manifest.pinnedHead.block}\` and total debt above zero. Health is the exact 18-decimal value returned by the Pool; debt USD is the exact 8-decimal base-currency value. Block number is the pinned head; read time is the Pacific time of the chunk read that returned the row.`,
  );
  lines.push('');
  lines.push(`### 4a. Never liquidated (${manifest.counts.belowOneNeverLiquidated} accounts, $${manifest.counts.belowOneNeverLiquidatedDebtUsd})`);
  lines.push('');
  lines.push('| Address | Health factor | Debt USD | Block | Read time (PST) | Last LiquidationCall |');
  lines.push('| --- | ---: | ---: | ---: | --- | --- |');
  const never = manifest.belowOne.filter((row) => !row.liquidatedBefore);
  for (const row of never) {
    lines.push(
      `| \`${row.address}\` | \`${row.healthFactor}\` | ${row.debtUsd} | ${row.blockNumber} | ${row.readAtPt} | none |`,
    );
  }
  lines.push('');
  lines.push(`### 4b. Liquidated before (${manifest.counts.belowOneLiquidatedBefore} accounts, $${manifest.counts.belowOneLiquidatedBeforeDebtUsd})`);
  lines.push('');
  lines.push('| Address | Health factor | Debt USD | Block | Read time (PST) | Last LiquidationCall |');
  lines.push('| --- | ---: | ---: | ---: | --- | --- |');
  const before = manifest.belowOne.filter((row) => row.liquidatedBefore);
  for (const row of before) {
    lines.push(
      `| \`${row.address}\` | \`${row.healthFactor}\` | ${row.debtUsd} | ${row.blockNumber} | ${row.readAtPt} | block ${String(row.lastLiquidationBlock)} \`${String(row.lastLiquidationTransactionHash)}\` log ${String(row.lastLiquidationLogIndex)} |`,
    );
  }
  lines.push('');
  lines.push('## 5. Files, commands and limits');
  lines.push('');
  lines.push(
    `- Module: [src/aave-health-sweep.ts](../../src/aave-health-sweep.ts). Runner: [scripts/aave-health-sweep.ts](../../scripts/aave-health-sweep.ts). Tests: [tests/aave-health-sweep.test.ts](../../tests/aave-health-sweep.test.ts). Manifest: [${manifest.manifestFile}](../../${manifest.manifestFile}).`,
  );
  lines.push(
    '- Run or resume: load the environment so `ETHERSCAN_API_KEY` is set, then run `npm run health:sweep`. Checkpoints and journals live under gitignored `state/aave-health-sweep/`; `--max-chunks=N` stops after N new health chunks and rerunning the same command resumes. The script prints every failed host attempt and every FAILED chunk, and exits 1 while a chunk is FAILED.',
  );
  lines.push(
    '- Read-only: no signer key is read, no transaction is built, signed or sent, and the only writes are the gitignored checkpoints and journals under `state/`, the manifest under `data/discovery/` and this proof page under `docs/audit/`.',
  );
  lines.push(
    `- Limits: health is a point-in-time read at pinned block \`${manifest.pinnedHead.block}\`; it does not predict future health. "Liquidated before" uses Pool \`LiquidationCall\` events from deployment block \`${manifest.liquidationHistory.fromBlock}\` through the pinned head and does not claim whether an account was liquidated on another Aave pool or market. An account with no debt at the pinned head cannot be liquidated now and is excluded even if its raw health factor is below 1.00. No profit, gas, bonus or net is claimed here.`,
  );
  lines.push('');
  lines.push('## 6. Checks');
  lines.push('');
  lines.push(manifest.checksSection);
  lines.push('');
  return lines.join('\n');
}

interface SweepManifest {
  schema: string;
  chainId: number;
  network: string;
  pool: string;
  multicall3: string;
  mode: string;
  method: string;
  manifestFile: string;
  addressList: { file: string; count: number; digest: string };
  plan: { chunkSize: number; chunkCount: number; addressCount: number };
  pinnedHead: PinnedHead;
  hosts: { health: string[]; liquidation: string[] };
  pacing: {
    healthPaceMs: number;
    liquidationPaceMs: number;
    tenderlyPaceMs: number;
    rateLimitBaseBackoffMs: number;
    rateLimitMaxPaceMs: number;
    rule: string;
  };
  hostRule: string;
  startedAtUtc: string;
  startedAtPt: string;
  completedAtUtc: string;
  completedAtPt: string;
  healthCoverage: {
    plannedChunks: number;
    doneChunks: number;
    failedChunks: number;
    addressesPlanned: number;
    addressesRead: number;
    failedAddressReads: number;
    lastChunkAddresses: number;
    chunksByHost: Record<string, number>;
    retriedChunks: number;
    failedAttempts: number;
    startReadAtPt: string;
    endReadAtPt: string;
  };
  liquidationHistory: {
    schema: string;
    event: string;
    topic0: string;
    fromBlock: number;
    toBlock: number;
    chunkBlocks: number;
    plannedChunks: number;
    doneChunks: number;
    failedChunks: number;
    logCount: number;
    uniqueLiquidatedAccounts: number;
    chunksByHost: Record<string, number>;
    retriedChunks: number;
    failedAttempts: number;
    startReadAtPt: string;
    endReadAtPt: string;
  };
  counts: {
    addressesPlanned: number;
    addressesRead: number;
    belowOne: number;
    belowOneNeverLiquidated: number;
    belowOneLiquidatedBefore: number;
    belowOneDebtUsd: string;
    belowOneNeverLiquidatedDebtUsd: string;
    belowOneLiquidatedBeforeDebtUsd: string;
  };
  healthAttempts: { scan: string; chunk: number; from: number; to: number; host: string; readAtPt: string; error: string }[];
  liquidationAttempts: { scan: string; chunk: number; from: number; to: number; host: string; readAtPt: string; error: string }[];
  failures: unknown[];
  belowOne: Record<string, unknown>[];
  healthChunks: unknown[];
  liquidationChunks: unknown[];
  checksSection: string;
}

async function main(): Promise<number> {
  const expectedAddressCount = 91750;
  const toArg = arg('to', '');
  if (toArg !== '') {
    const parsed = Number(toArg);
    if (!Number.isInteger(parsed) || parsed <= 0) throw new Error(`--to must be a positive whole number, got ${toArg}`);
  }
  const chunkSize = wholeArg('chunk-size', DEFAULT_ACCOUNT_CHUNK_SIZE);
  if (chunkSize <= 0) throw new Error(`--chunk-size must be a positive whole number, got ${chunkSize}`);
  const chunkBlocks = wholeArg('liquidation-chunk-blocks', DEFAULT_LIQUIDATION_CHUNK_BLOCKS);
  if (chunkBlocks <= 0) throw new Error(`--liquidation-chunk-blocks must be a positive whole number, got ${chunkBlocks}`);
  const fromArg = wholeArg('from', AAVE_V3_DEPLOYMENT_BLOCK);
  if (fromArg < 0) throw new Error(`--from must be non-negative, got ${fromArg}`);
  const maxChunksRaw = arg('max-chunks', '');
  const maxChunks = maxChunksRaw === '' ? undefined : wholeArg('max-chunks', 0);
  if (maxChunks !== undefined && maxChunks <= 0) throw new Error(`--max-chunks must be a positive whole number, got ${maxChunks}`);
  const healthCheckpointPath = arg('checkpoint', 'state/aave-health-sweep/checkpoint.json');
  const healthJournalPath = arg('journal', 'state/aave-health-sweep/accounts.jsonl');
  const liquidationCheckpointPath = arg('liquidation-checkpoint', 'state/aave-health-sweep/liquidation-checkpoint.json');
  const liquidationJournalPath = arg('liquidation-journal', 'state/aave-health-sweep/liquidations.jsonl');
  const outPath = arg('out', OUT_JSON);
  const docPath = arg('doc', OUT_DOC);
  const checksSection = arg('checks', 'Pending: filled after npm run lint, npm test, npm run verify and npm run check:stats.');

  const addressListPath = arg('addresses', ADDRESS_LIST_FILE);
  const loaded = loadAddresses(addressListPath, HISTORY_MANIFEST_FILE);
  if (loaded.addresses.length !== expectedAddressCount) {
    throw new Error(`address list has ${loaded.addresses.length} addresses, expected ${expectedAddressCount}`);
  }
  const addresses = loaded.addresses;
  const plan = planHealthSweep({ addressCount: addresses.length, chunkSize });

  const existingHealth = readHealthCheckpoint(healthCheckpointPath);
  let pinnedHead: PinnedHead;
  if (existingHealth !== null) {
    if (toArg !== '' && Number(toArg) !== existingHealth.pinnedHead.block) {
      throw new Error(
        `checkpoint pinned head ${existingHealth.pinnedHead.block} differs from --to ${toArg}; resume must keep the pinned target`,
      );
    }
    if (existingHealth.addressListFile !== addressListPath) {
      throw new Error(`checkpoint address list ${existingHealth.addressListFile} differs from ${addressListPath}`);
    }
    if (existingHealth.addressListDigest !== loaded.digest) {
      throw new Error(`checkpoint address list digest ${existingHealth.addressListDigest} differs from ${loaded.digest}`);
    }
    if (existingHealth.addressCount !== addresses.length) {
      throw new Error(`checkpoint address count ${existingHealth.addressCount} differs from ${addresses.length}`);
    }
    if (existingHealth.chunkSize !== chunkSize) {
      throw new Error(`checkpoint chunk size ${existingHealth.chunkSize} differs from --chunk-size ${chunkSize}`);
    }
    if (existingHealth.chunkCount !== plan.chunkCount) {
      throw new Error(`checkpoint chunkCount ${existingHealth.chunkCount} differs from the planned ${plan.chunkCount}`);
    }
    if (existingHealth.hosts.join(',') !== HEALTH_HOSTS.join(',')) {
      throw new Error(`checkpoint hosts ${existingHealth.hosts.join(', ')} differ from ${HEALTH_HOSTS.join(', ')}`);
    }
    pinnedHead = existingHealth.pinnedHead;
  } else {
    pinnedHead = await readHead(toArg);
  }
  pinnedBlockNumber = pinnedHead.block;

  let healthCheckpoint: HealthCheckpointFile;
  if (existingHealth !== null) {
    healthCheckpoint = existingHealth;
  } else {
    const startedAt = new Date();
    healthCheckpoint = {
      schema: HEALTH_CHECKPOINT_SCHEMA,
      chainId: 1,
      pool: AAVE_V3_POOL,
      multicall3: MULTICALL3,
      addressListFile: addressListPath,
      addressCount: addresses.length,
      addressListDigest: loaded.digest,
      chunkSize,
      chunkCount: plan.chunkCount,
      pinnedHead,
      hosts: HEALTH_HOSTS,
      startedAtUtc: startedAt.toISOString(),
      startedAtPt: formatLosAngelesTime(startedAt),
      updatedAtUtc: startedAt.toISOString(),
      updatedAtPt: formatLosAngelesTime(startedAt),
      chunks: [],
    };
    saveCheckpoint(healthCheckpointPath, healthCheckpoint, startedAt);
  }

  const validatedHealth = validateHealthCheckpoint(plan, healthCheckpoint.chunks);
  const healthJournal = readHealthJournal(healthJournalPath);
  const rowsByChunk = journalRowsForDoneChunks(validatedHealth, addresses, plan, healthJournal);
  const healthDoneCount = validatedHealth.filter((record) => record.status === 'done').length;
  const healthFailedCount = validatedHealth.filter((record) => record.status === 'FAILED').length;
  const healthPending = pendingHealthChunkRanges(plan, validatedHealth);
  if (existingHealth !== null) {
    console.log(
      `[health-sweep] health resume ${healthCheckpointPath}: ${healthDoneCount}/${plan.chunkCount} chunks done, ${healthFailedCount} FAILED, ${healthPending.length} pending; pinned head ${pinnedHead.block} ${pinnedHead.hash}`,
    );
  } else {
    console.log(
      `[health-sweep] health start: ${plan.chunkCount} chunks of ${chunkSize} addresses over ${addresses.length} addresses; pinned head ${pinnedHead.block} ${pinnedHead.hash} (${pinnedHead.timestampUtc} / ${pinnedHead.timestampPt}); hosts ${HEALTH_HOSTS.join(', ')}`,
    );
  }

  const healthAttempts: SweepManifest['healthAttempts'] = [];
  const healthRun = await runHealthSweep({
    plan,
    addresses,
    blockNumber: pinnedHead.block,
    blockHash: pinnedHead.hash,
    existing: validatedHealth,
    hosts: HEALTH_HOSTS,
    fetchChunk: fetchHealthChunk,
    now: () => new Date(),
    ...(maxChunks !== undefined ? { maxChunks } : {}),
    onAttemptFailed: (range, attempt) => {
      healthAttempts.push({
        scan: 'health',
        chunk: range.index,
        from: range.fromIndex,
        to: range.toIndex,
        host: attempt.host,
        readAtPt: attempt.readAtPt,
        error: attempt.error,
      });
      console.error(
        `[health-sweep] FAILED attempt health chunk ${range.index} addresses ${range.fromIndex}..${range.toIndex} on ${attempt.host} at ${attempt.readAtPt}: ${attempt.error}`,
      );
    },
    onRecord: (record: HealthChunkRecord, rows: AccountRow[] | null, chunks: HealthChunkRecord[]) => {
      const at = new Date();
      healthCheckpoint.chunks = chunks;
      if (record.status === 'done') {
        if (rows === null) throw new Error(`done health chunk ${record.index} has no rows`);
        if (digestAccountRows(rows) !== record.resultDigest) {
          throw new Error(`done health chunk ${record.index} rows do not match its digest`);
        }
        const entry: HealthJournalEntry = { index: record.index, fromIndex: record.fromIndex, toIndex: record.toIndex, rows };
        mkdirSync(dirname(healthJournalPath), { recursive: true });
        appendFileSync(healthJournalPath, `${JSON.stringify(entry)}\n`);
        rowsByChunk.set(record.index, [...rows]);
        saveCheckpoint(healthCheckpointPath, healthCheckpoint, at);
        if (record.attempts.length > 0) {
          console.log(
            `[health-sweep] health chunk ${record.index}/${plan.chunkCount - 1} done on ${record.host} at ${record.readAtPt} after ${record.attempts.length} failed host attempt(s): ${record.okCount} addresses read, ${record.belowCount} below 1.00`,
          );
        } else if (record.index % 25 === 0 || record.index === plan.chunkCount - 1) {
          console.log(
            `[health-sweep] health chunk ${record.index}/${plan.chunkCount - 1} done on ${record.host} at ${record.readAtPt}: ${record.okCount} addresses read, ${record.belowCount} below 1.00`,
          );
        }
      } else {
        saveCheckpoint(healthCheckpointPath, healthCheckpoint, at);
        console.error(`[health-sweep] FAILED health chunk ${record.index} addresses ${record.fromIndex}..${record.toIndex}: ${record.error}`);
      }
    },
  });

  if (healthRun.failed !== null) {
    const failed = healthRun.failed;
    console.error(
      `[health-sweep] STOPPED: health chunk ${failed.index} addresses ${failed.fromIndex}..${failed.toIndex} is FAILED on every host; okCount and belowCount are null, never zero. Checkpoint saved at ${healthCheckpointPath}. Fix the failed host and rerun the same command to resume from chunk ${failed.index}.`,
    );
    return 1;
  }
  const recordedHealthDone = healthRun.chunks.filter((record) => record.status === 'done').length;
  if (healthRun.chunks.length < plan.chunkCount || recordedHealthDone < plan.chunkCount) {
    console.log(
      `[health-sweep] partial health: ${recordedHealthDone}/${plan.chunkCount} chunks done, ${healthRun.chunks.length} recorded; run the same command again to resume from the checkpoint.`,
    );
    return 0;
  }
  const completedHealth = validateCompletedHealthCheckpoint(plan, healthRun.chunks);
  for (const record of completedHealth) {
    const rows = rowsByChunk.get(record.index);
    if (rows === undefined) throw new Error(`completed health chunk ${record.index} has no rows in memory`);
    if (rows.length !== record.okCount) {
      throw new Error(`completed health chunk ${record.index} has ${rows.length} rows, checkpoint says ${record.okCount}`);
    }
    if (digestAccountRows(rows) !== record.resultDigest) {
      throw new Error(`completed health chunk ${record.index} rows digest does not match the checkpoint`);
    }
  }

  // Liquidation history checkpoint: pins the same head block.
  const existingLiquidation = readLiquidationCheckpoint(liquidationCheckpointPath);
  let liquidationCheckpoint: LiquidationCheckpointFile;
  let liquidationPlan: LiquidationHistoryPlan;
  if (existingLiquidation !== null) {
    if (existingLiquidation.fromBlock !== fromArg) {
      throw new Error(
        `checkpoint starts at block ${existingLiquidation.fromBlock}, but --from is ${fromArg}; refusing to change the range on resume`,
      );
    }
    if (toArg !== '' && Number(toArg) !== existingLiquidation.toBlock) {
      throw new Error(
        `checkpoint target block ${existingLiquidation.toBlock} differs from --to ${toArg}; resume must keep the pinned target`,
      );
    }
    if (existingLiquidation.toBlock !== pinnedHead.block) {
      throw new Error(
        `liquidation checkpoint target block ${existingLiquidation.toBlock} differs from the pinned head ${pinnedHead.block}; refusing to mix blocks`,
      );
    }
    if (existingLiquidation.chunkBlocks !== chunkBlocks) {
      throw new Error(
        `checkpoint uses ${existingLiquidation.chunkBlocks}-block chunks, but --liquidation-chunk-blocks is ${chunkBlocks}; refusing to change the chunk grid on resume`,
      );
    }
    if (existingLiquidation.hosts.join(',') !== LIQUIDATION_HOSTS.join(',')) {
      throw new Error(`checkpoint hosts ${existingLiquidation.hosts.join(', ')} differ from ${LIQUIDATION_HOSTS.join(', ')}`);
    }
    liquidationPlan = planLiquidationHistory({
      fromBlock: existingLiquidation.fromBlock,
      toBlock: existingLiquidation.toBlock,
      chunkBlocks: existingLiquidation.chunkBlocks,
    });
    if (liquidationPlan.chunkCount !== existingLiquidation.chunkCount) {
      throw new Error(`checkpoint chunkCount ${existingLiquidation.chunkCount} differs from the planned ${liquidationPlan.chunkCount}`);
    }
    liquidationCheckpoint = existingLiquidation;
  } else {
    liquidationPlan = planLiquidationHistory({ fromBlock: fromArg, toBlock: pinnedHead.block, chunkBlocks });
    const startedAt = new Date();
    liquidationCheckpoint = {
      schema: LIQUIDATION_CHECKPOINT_SCHEMA,
      chainId: 1,
      pool: AAVE_V3_POOL,
      event: LIQUIDATION_EVENT_SIGNATURE,
      topic0: LIQUIDATION_TOPIC,
      fromBlock: liquidationPlan.fromBlock,
      toBlock: liquidationPlan.toBlock,
      chunkBlocks: liquidationPlan.chunkBlocks,
      chunkCount: liquidationPlan.chunkCount,
      pinnedHead,
      hosts: LIQUIDATION_HOSTS,
      startedAtUtc: startedAt.toISOString(),
      startedAtPt: formatLosAngelesTime(startedAt),
      updatedAtUtc: startedAt.toISOString(),
      updatedAtPt: formatLosAngelesTime(startedAt),
      chunks: [],
    };
    saveCheckpoint(liquidationCheckpointPath, liquidationCheckpoint, startedAt);
  }

  const validatedLiquidation = validateLiquidationCheckpoint(liquidationPlan, liquidationCheckpoint.chunks);
  const liquidationJournal = readLiquidationJournal(liquidationJournalPath);
  const eventsByChunk = journalEventsForDoneChunks(validatedLiquidation, liquidationJournal);
  const liquidationDoneCount = validatedLiquidation.filter((record) => record.status === 'done').length;
  const liquidationFailedCount = validatedLiquidation.filter((record) => record.status === 'FAILED').length;
  const liquidationPending = pendingLiquidationChunkRanges(liquidationPlan, validatedLiquidation);
  if (existingLiquidation !== null) {
    console.log(
      `[health-sweep] liquidation resume ${liquidationCheckpointPath}: ${liquidationDoneCount}/${liquidationPlan.chunkCount} chunks done, ${liquidationFailedCount} FAILED, ${liquidationPending.length} pending; target ${liquidationPlan.fromBlock}..${liquidationPlan.toBlock}`,
    );
  } else {
    console.log(
      `[health-sweep] liquidation start: ${liquidationPlan.chunkCount} chunks of ${liquidationPlan.chunkBlocks} blocks over ${liquidationPlan.fromBlock}..${liquidationPlan.toBlock}; hosts ${LIQUIDATION_HOSTS.join(', ')}`,
    );
  }

  const liquidationAttempts: SweepManifest['liquidationAttempts'] = [];
  const liquidationRun = await runLiquidationHistory({
    plan: liquidationPlan,
    existing: validatedLiquidation,
    hosts: LIQUIDATION_HOSTS,
    fetchChunk: fetchLiquidationChunk,
    now: () => new Date(),
    onAttemptFailed: (range, attempt) => {
      liquidationAttempts.push({
        scan: 'liquidation',
        chunk: range.index,
        from: range.fromBlock,
        to: range.toBlock,
        host: attempt.host,
        readAtPt: attempt.readAtPt,
        error: attempt.error,
      });
      console.error(
        `[health-sweep] FAILED attempt liquidation chunk ${range.index} blocks ${range.fromBlock}..${range.toBlock} on ${attempt.host} at ${attempt.readAtPt}: ${attempt.error}`,
      );
    },
    onRecord: (record: LiquidationChunkRecord, events: LiquidationEvent[] | null, chunks: LiquidationChunkRecord[]) => {
      const at = new Date();
      liquidationCheckpoint.chunks = chunks;
      if (record.status === 'done') {
        if (events === null) throw new Error(`done liquidation chunk ${record.index} has no events`);
        if (digestLiquidationEvents(events) !== record.eventDigest) {
          throw new Error(`done liquidation chunk ${record.index} events do not match its digest`);
        }
        const entry: LiquidationJournalEntry = {
          index: record.index,
          fromBlock: record.fromBlock,
          toBlock: record.toBlock,
          events,
        };
        mkdirSync(dirname(liquidationJournalPath), { recursive: true });
        appendFileSync(liquidationJournalPath, `${JSON.stringify(entry)}\n`);
        eventsByChunk.set(record.index, [...events]);
        saveCheckpoint(liquidationCheckpointPath, liquidationCheckpoint, at);
        if (record.attempts.length > 0) {
          console.log(
            `[health-sweep] liquidation chunk ${record.index}/${liquidationPlan.chunkCount - 1} done on ${record.host} at ${record.readAtPt} after ${record.attempts.length} failed host attempt(s): ${record.logCount} events, ${record.liquidatedCount} accounts`,
          );
        } else if (record.index % 25 === 0 || record.index === liquidationPlan.chunkCount - 1) {
          console.log(
            `[health-sweep] liquidation chunk ${record.index}/${liquidationPlan.chunkCount - 1} done on ${record.host} at ${record.readAtPt}: ${record.logCount} events, ${record.liquidatedCount} accounts`,
          );
        }
      } else {
        saveCheckpoint(liquidationCheckpointPath, liquidationCheckpoint, at);
        console.error(
          `[health-sweep] FAILED liquidation chunk ${record.index} blocks ${record.fromBlock}..${record.toBlock}: ${record.error}`,
        );
      }
    },
  });

  if (liquidationRun.failed !== null) {
    const failed = liquidationRun.failed;
    console.error(
      `[health-sweep] STOPPED: liquidation chunk ${failed.index} blocks ${failed.fromBlock}..${failed.toBlock} is FAILED on every host; logCount and liquidatedCount are null, never zero. Checkpoint saved at ${liquidationCheckpointPath}. Fix the failed host and rerun the same command to resume from chunk ${failed.index}.`,
    );
    return 1;
  }
  const recordedLiquidationDone = liquidationRun.chunks.filter((record) => record.status === 'done').length;
  if (liquidationRun.chunks.length < liquidationPlan.chunkCount || recordedLiquidationDone < liquidationPlan.chunkCount) {
    console.log(
      `[health-sweep] partial liquidation: ${recordedLiquidationDone}/${liquidationPlan.chunkCount} chunks done, ${liquidationRun.chunks.length} recorded; run the same command again to resume from the checkpoint.`,
    );
    return 0;
  }
  const completedLiquidation = validateCompletedLiquidationCheckpoint(liquidationPlan, liquidationRun.chunks);
  for (const record of completedLiquidation) {
    const events = eventsByChunk.get(record.index);
    if (events === undefined) throw new Error(`completed liquidation chunk ${record.index} has no events in memory`);
    if (events.length !== record.logCount) {
      throw new Error(`completed liquidation chunk ${record.index} has ${events.length} events, checkpoint says ${record.logCount}`);
    }
    if (digestLiquidationEvents(events) !== record.eventDigest) {
      throw new Error(`completed liquidation chunk ${record.index} events digest does not match the checkpoint`);
    }
  }

  // Aggregate rows and liquidation events.
  const allRows = new Map<string, { row: AccountRow; record: HealthChunkDone }>();
  for (const record of completedHealth) {
    const rows = rowsByChunk.get(record.index);
    if (rows === undefined) throw new Error(`completed health chunk ${record.index} has no rows`);
    for (const row of rows) {
      if (allRows.has(row.address)) throw new Error(`address ${row.address} appears in more than one health chunk`);
      allRows.set(row.address, { row, record });
    }
  }
  if (allRows.size !== addresses.length) {
    throw new Error(`health sweep read ${allRows.size} unique addresses, expected ${addresses.length}`);
  }
  for (const address of addresses) {
    if (!allRows.has(address)) throw new Error(`health sweep did not read address ${address}`);
  }
  const allEvents: LiquidationEvent[] = [];
  const eventKeys = new Set<string>();
  for (const record of completedLiquidation) {
    const events = eventsByChunk.get(record.index);
    if (events === undefined) throw new Error(`completed liquidation chunk ${record.index} has no events`);
    for (const event of events) {
      const key = `${event.transactionHash}:${event.logIndex}`;
      if (eventKeys.has(key)) throw new Error(`liquidation event ${key} appears in more than one chunk`);
      eventKeys.add(key);
      allEvents.push(event);
    }
  }
  const latestByUser = summariseLiquidations(allEvents);

  const belowOne: Record<string, unknown>[] = [];
  let neverCount = 0;
  let beforeCount = 0;
  let totalDebt = 0n;
  let neverDebt = 0n;
  let beforeDebt = 0n;
  for (const { row, record } of allRows.values()) {
    if (!row.belowOne) continue;
    const entry = belowOneEntry(row, record, latestByUser);
    const liquidated = entry.liquidatedBefore === true;
    if (liquidated) {
      beforeCount += 1;
      beforeDebt += BigInt(row.totalDebtBase);
    } else {
      neverCount += 1;
      neverDebt += BigInt(row.totalDebtBase);
    }
    totalDebt += BigInt(row.totalDebtBase);
    belowOne.push(entry);
  }
  belowOne.sort((a, b) => {
    const healthA = BigInt(String(a.healthFactorRaw));
    const healthB = BigInt(String(b.healthFactorRaw));
    if (healthA !== healthB) return healthA < healthB ? -1 : 1;
    const debtA = BigInt(String(a.totalDebtBase));
    const debtB = BigInt(String(b.totalDebtBase));
    if (debtA !== debtB) return debtA > debtB ? -1 : 1;
    return String(a.address).localeCompare(String(b.address));
  });

  const healthChunksByHost: Record<string, number> = {};
  for (const record of completedHealth) healthChunksByHost[record.host] = (healthChunksByHost[record.host] ?? 0) + 1;
  const healthRetried = completedHealth.filter((record) => record.attempts.length > 0);
  const healthFailedAttempts = completedHealth.reduce((sum, record) => sum + record.attempts.length, 0);
  const healthAttemptsAll: SweepManifest['healthAttempts'] = [];
  for (const record of completedHealth) {
    for (const attempt of record.attempts) {
      healthAttemptsAll.push({
        scan: 'health',
        chunk: record.index,
        from: record.fromIndex,
        to: record.toIndex,
        host: attempt.host,
        readAtPt: attempt.readAtPt,
        error: attempt.error,
      });
    }
  }
  const liquidationChunksByHost: Record<string, number> = {};
  for (const record of completedLiquidation) {
    liquidationChunksByHost[record.host] = (liquidationChunksByHost[record.host] ?? 0) + 1;
  }
  const liquidationRetried = completedLiquidation.filter((record) => record.attempts.length > 0);
  const liquidationFailedAttempts = completedLiquidation.reduce((sum, record) => sum + record.attempts.length, 0);
  const liquidationAttemptsAll: SweepManifest['liquidationAttempts'] = [];
  for (const record of completedLiquidation) {
    for (const attempt of record.attempts) {
      liquidationAttemptsAll.push({
        scan: 'liquidation',
        chunk: record.index,
        from: record.fromBlock,
        to: record.toBlock,
        host: attempt.host,
        readAtPt: attempt.readAtPt,
        error: attempt.error,
      });
    }
  }

  const completedAt = new Date();
  const manifest: SweepManifest = {
    schema: HEALTH_SWEEP_SCHEMA,
    chainId: 1,
    network: 'ethereum-mainnet',
    pool: AAVE_V3_POOL,
    multicall3: MULTICALL3,
    mode: 'read-only',
    method:
      'Multicall3 aggregate3 of Aave V3 Pool getUserAccountData for every address at the pinned head block; six raw 32-byte words decoded without rounding; health at 18 decimals from the returned raw health factor; debt USD at 8 base-currency decimals; LiquidationCall logs from the deployment block through the pinned head split never-liquidated from liquidated-before accounts',
    manifestFile: outPath,
    addressList: { file: addressListPath, count: addresses.length, digest: loaded.digest },
    plan: { chunkSize, chunkCount: plan.chunkCount, addressCount: addresses.length },
    pinnedHead,
    hosts: { health: HEALTH_HOSTS, liquidation: LIQUIDATION_HOSTS },
    pacing: {
      healthPaceMs: 300,
      liquidationPaceMs: HOST_BASE_PACE_MS['etherscan-v2'] ?? 300,
      tenderlyPaceMs: HOST_BASE_PACE_MS['tenderly-rpc'] ?? 40,
      rateLimitBaseBackoffMs: RATE_LIMIT_BASE_BACKOFF_MS,
      rateLimitMaxPaceMs: RATE_LIMIT_MAX_PACE_MS,
      rule: 'Every request waits for its host pacing slot. The first rate-limit error on a host logs RATE LIMIT, backs off from 1000 ms with doubling and doubles that host pacing up to 4800 ms; after four rate-limited attempts the host attempt is FAILED and the chunk is retried on the next host.',
    },
    hostRule:
      'Each health chunk rotates its primary host by chunk parity over eth.drpc.org, mainnet.gateway.tenderly.co and ethereum-rpc.publicnode.com. Each liquidation chunk tries etherscan-v2 first and retries on tenderly-rpc. A failed host attempt or any failed address read is recorded FAILED and retried on the next host. A chunk is FAILED with null counts only after every host fails. A genuine done chunk with zero accounts below 1.00 is allowed.',
    startedAtUtc: healthCheckpoint.startedAtUtc,
    startedAtPt: healthCheckpoint.startedAtPt,
    completedAtUtc: completedAt.toISOString(),
    completedAtPt: formatLosAngelesTime(completedAt),
    healthCoverage: {
      plannedChunks: plan.chunkCount,
      doneChunks: completedHealth.length,
      failedChunks: 0,
      addressesPlanned: addresses.length,
      addressesRead: allRows.size,
      failedAddressReads: 0,
      lastChunkAddresses: plan.chunks[plan.chunks.length - 1]?.addressCount ?? 0,
      chunksByHost: healthChunksByHost,
      retriedChunks: healthRetried.length,
      failedAttempts: healthFailedAttempts,
      startReadAtPt: completedHealth[0]?.readAtPt ?? healthCheckpoint.startedAtPt,
      endReadAtPt: completedHealth[completedHealth.length - 1]?.readAtPt ?? completedAtPt(completedAt),
    },
    liquidationHistory: {
      schema: LIQUIDATION_HISTORY_SCHEMA,
      event: LIQUIDATION_EVENT_SIGNATURE,
      topic0: LIQUIDATION_TOPIC,
      fromBlock: liquidationPlan.fromBlock,
      toBlock: liquidationPlan.toBlock,
      chunkBlocks: liquidationPlan.chunkBlocks,
      plannedChunks: liquidationPlan.chunkCount,
      doneChunks: completedLiquidation.length,
      failedChunks: 0,
      logCount: allEvents.length,
      uniqueLiquidatedAccounts: latestByUser.size,
      chunksByHost: liquidationChunksByHost,
      retriedChunks: liquidationRetried.length,
      failedAttempts: liquidationFailedAttempts,
      startReadAtPt: completedLiquidation[0]?.readAtPt ?? liquidationCheckpoint.startedAtPt,
      endReadAtPt:
        completedLiquidation[completedLiquidation.length - 1]?.readAtPt ?? formatLosAngelesTime(completedAt),
    },
    counts: {
      addressesPlanned: addresses.length,
      addressesRead: allRows.size,
      belowOne: belowOne.length,
      belowOneNeverLiquidated: neverCount,
      belowOneLiquidatedBefore: beforeCount,
      belowOneDebtUsd: formatScaled(totalDebt, USD_BASE_DECIMALS),
      belowOneNeverLiquidatedDebtUsd: formatScaled(neverDebt, USD_BASE_DECIMALS),
      belowOneLiquidatedBeforeDebtUsd: formatScaled(beforeDebt, USD_BASE_DECIMALS),
    },
    healthAttempts: healthAttemptsAll,
    liquidationAttempts: liquidationAttemptsAll,
    failures: [],
    belowOne,
    healthChunks: completedHealth,
    liquidationChunks: completedLiquidation,
    checksSection,
  };
  writeJsonAtomic(outPath, manifest);
  mkdirSync(dirname(docPath), { recursive: true });
  writeFileSync(docPath, renderDoc(manifest));
  saveCheckpoint(healthCheckpointPath, healthCheckpoint, completedAt);
  saveCheckpoint(liquidationCheckpointPath, liquidationCheckpoint, completedAt);
  console.log(
    `[health-sweep] COMPLETE: ${completedHealth.length} health chunks, ${allRows.size} addresses read, ${belowOne.length} below 1.00 (${neverCount} never liquidated, ${beforeCount} liquidated before); ${completedLiquidation.length} liquidation chunks, ${allEvents.length} events, ${latestByUser.size} unique liquidated accounts; manifest ${outPath}; proof list ${docPath}.`,
  );
  return 0;
}

function completedAtPt(at: Date): string {
  return formatLosAngelesTime(at);
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(`[health-sweep] FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
