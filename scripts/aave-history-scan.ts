#!/usr/bin/env node
// PURPOSE: Operator script that runs aave history scan for aave-keeper-base.
/**
 * Resumable Aave V3 Ethereum mainnet Borrow-log history scan runner.
 *
 * Reads every Aave V3 Pool Borrow event from the deployment block through a
 * pinned head in fixed block chunks. Each chunk is written to the checkpoint
 * with its block range, host, UTC read time and Pacific read time. The primary
 * host rotates by chunk parity; a failed host attempt is retried on the other
 * host. A chunk that fails on every host is recorded FAILED with null counts
 * (never zero) and stops the run with exit 1. A rerun resumes from the last
 * checkpoint and fetches only unfinished chunks.
 *
 *   set -a; . ./.env.local; set +a
 *   npm run history:scan
 *   npm run history:scan -- --max-chunks=20
 *
 * Read-only: no transaction is signed or sent, no money moves, no key is
 * printed. The full checkpoint and borrower journal live under gitignored
 * state/; the committed manifest under data/discovery/ holds every chunk
 * record and the aggregate counts and digest, and the committed borrower
 * list is gzip-compressed under data/discovery/ so a clean clone can use it.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  AAVE_V3_DEPLOYMENT_BLOCK,
  AAVE_V3_POOL,
  BORROW_EVENT_SIGNATURE,
  BORROW_TOPIC,
  DEFAULT_CHUNK_BLOCKS,
  HISTORY_CHECKPOINT_SCHEMA,
  HISTORY_SCAN_HOSTS,
  HISTORY_SCAN_SCHEMA,
  SECOND_HOST_MAX_RANGE,
  digestBorrowers,
  formatPacificTime,
  pendingChunkRanges,
  planHistoryScan,
  runHistoryScan,
  validateCheckpoint,
  validateCompletedCheckpoint,
} from '../src/aave-history-scan.js';
import type { ChunkRecord, ChunkRange, HistoryScanPlan } from '../src/aave-history-scan.js';

const ETHERSCAN_URL = 'https://api.etherscan.io/v2/api';
const TENDERLY_URL = 'https://mainnet.gateway.tenderly.co';
const RPC_HOSTS = [
  { name: 'mainnet.gateway.tenderly.co', url: TENDERLY_URL },
  { name: 'eth.drpc.org', url: 'https://eth.drpc.org' },
];
const HOSTS: string[] = [...HISTORY_SCAN_HOSTS];

interface CheckpointFile {
  schema: string;
  chainId: number;
  pool: string;
  event: string;
  topic0: string;
  fromBlock: number;
  toBlock: number;
  chunkBlocks: number;
  chunkCount: number;
  pinnedHead: { block: number; hash: string; timestampUtc: string; timestampPt: string };
  hosts: string[];
  startedAtUtc: string;
  startedAtPt: string;
  updatedAtUtc: string;
  updatedAtPt: string;
  chunks: unknown[];
}

interface JournalEntry {
  index: number;
  fromBlock: number;
  toBlock: number;
  borrowers: string[];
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

async function etherscanCall(query: string, label: string): Promise<Record<string, unknown>> {
  const key = process.env.ETHERSCAN_API_KEY;
  if (key === undefined || key === '') {
    throw new Error('ETHERSCAN_API_KEY is not set; load the env before the scan');
  }
  const url = `${ETHERSCAN_URL}?chainid=1&${query}&apikey=${encodeURIComponent(key)}`;
  let lastMessage = 'no attempt';
  for (let attempt = 0; attempt < 4; attempt += 1) {
    let response: Response;
    let textBody: string;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      textBody = await response.text();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      lastMessage = message;
      if (attempt < 3) {
        await sleep(700 * (attempt + 1));
        continue;
      }
      throw new Error(`etherscan request failed after 4 attempts for ${label}: ${message}`);
    }
    if (response.status === 429 || response.status >= 500) {
      lastMessage = `HTTP ${response.status}`;
      if (attempt < 3) {
        await sleep(900 * (attempt + 1));
        continue;
      }
      throw new Error(`etherscan HTTP ${response.status} after 4 attempts for ${label}`);
    }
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
    if (/rate limit|too many|max calls/i.test(`${messageText} ${resultText}`)) {
      if (attempt < 3) {
        lastMessage = `rate limited: ${`${messageText} ${resultText}`.trim().slice(0, 120)}`;
        await sleep(1200 * (attempt + 1));
        continue;
      }
      throw new Error(`etherscan rate limited after 4 attempts for ${label}: ${`${messageText} ${resultText}`.trim().slice(0, 120)}`);
    }
    if (!response.ok) throw new Error(`etherscan HTTP ${response.status} for ${label}`);
    return body;
  }
  throw new Error(`etherscan request failed for ${label}: ${lastMessage}`);
}

async function fetchEtherscanRange(from: number, to: number): Promise<unknown[]> {
  const logs: unknown[] = [];
  for (let page = 1; page <= 12; page += 1) {
    const query = `module=logs&action=getLogs&address=${AAVE_V3_POOL}&topic0=${BORROW_TOPIC}&fromBlock=${from}&toBlock=${to}&offset=1000&page=${page}`;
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
    await sleep(150);
  }
  throw new Error(`etherscan range ${from}..${to} returned more than 12,000 logs; second host must read it`);
}

async function rpcCall(url: string, label: string, method: string, params: unknown[]): Promise<unknown> {
  let lastMessage = 'no attempt';
  for (let attempt = 0; attempt < 4; attempt += 1) {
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
      lastMessage = message;
      if (attempt < 3) {
        await sleep(600 * (attempt + 1));
        continue;
      }
      throw new Error(`${label} request failed after 4 attempts: ${message}`);
    }
    if (response.status === 429 || response.status >= 500) {
      lastMessage = `HTTP ${response.status}`;
      if (attempt < 3) {
        await sleep(700 * (attempt + 1));
        continue;
      }
      throw new Error(`${label} HTTP ${response.status} after 4 attempts`);
    }
    let body: unknown;
    try {
      body = JSON.parse(textBody);
    } catch (error) {
      throw new Error(
        `${label} returned unreadable JSON (HTTP ${response.status}): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (!isObject(body)) throw new Error(`${label} returned a non-object body (HTTP ${response.status})`);
    const rpcError = body.error;
    if (rpcError !== undefined && rpcError !== null) {
      const code = isObject(rpcError) ? rpcError.code : undefined;
      const message = isObject(rpcError) ? String(rpcError.message ?? 'no message') : String(rpcError);
      if (/rate limit|too many|limit exceeded/i.test(message) && attempt < 3) {
        lastMessage = message;
        await sleep(800 * (attempt + 1));
        continue;
      }
      throw new Error(`${label} rpc error ${String(code ?? '')}: ${message}`.trim());
    }
    if (!response.ok) throw new Error(`${label} HTTP ${response.status}`);
    if (body.result === undefined) throw new Error(`${label} returned no result field`);
    return body.result;
  }
  throw new Error(`${label} request failed: ${lastMessage}`);
}

async function fetchTenderlyRange(from: number, to: number): Promise<unknown[]> {
  const logs: unknown[] = [];
  for (let start = from; start <= to; start += SECOND_HOST_MAX_RANGE) {
    const end = Math.min(to, start + SECOND_HOST_MAX_RANGE - 1);
    const result = await rpcCall(TENDERLY_URL, `tenderly blocks ${start}..${end}`, 'eth_getLogs', [
      { address: AAVE_V3_POOL, topics: [BORROW_TOPIC], fromBlock: toHex(start), toBlock: toHex(end) },
    ]);
    if (!Array.isArray(result)) throw new Error(`tenderly returned no log array for blocks ${start}..${end}`);
    logs.push(...result);
    await sleep(15);
  }
  return logs;
}

async function fetchHostChunk(range: ChunkRange, host: string): Promise<unknown[]> {
  if (host === 'etherscan-v2') return fetchEtherscanRange(range.fromBlock, range.toBlock);
  if (host === 'tenderly-rpc') return fetchTenderlyRange(range.fromBlock, range.toBlock);
  throw new Error(`unknown history scan host ${host}`);
}

async function readHead(targetArg: string): Promise<{ block: number; hash: string; timestampUtc: string; timestampPt: string }> {
  let block: number;
  if (targetArg !== '') {
    block = Number(targetArg);
  } else {
    let blockHex: string | null = null;
    let lastMessage = '';
    for (const host of RPC_HOSTS) {
      try {
        const result = await rpcCall(host.url, `${host.name} eth_blockNumber`, 'eth_blockNumber', []);
        if (typeof result !== 'string' || !/^0x[0-9a-fA-F]+$/.test(result)) {
          throw new Error(`eth_blockNumber returned ${String(result)}`);
        }
        blockHex = result;
        break;
      } catch (error) {
        lastMessage = error instanceof Error ? error.message : String(error);
        console.error(`[history-scan] head read on ${host.name} failed: ${lastMessage}; trying the next RPC host`);
      }
    }
    if (blockHex === null) throw new Error(`no RPC host returned a head block: ${lastMessage}`);
    block = Number(BigInt(blockHex));
  }
  let lastMessage = '';
  for (const host of RPC_HOSTS) {
    try {
      const result = await rpcCall(host.url, `${host.name} eth_getBlockByNumber`, 'eth_getBlockByNumber', [toHex(block), false]);
      if (!isObject(result)) throw new Error(`no block ${block} returned`);
      const hash = result.hash;
      const timestamp = result.timestamp;
      if (typeof hash !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new Error(`block ${block} has no hash`);
      if (typeof timestamp !== 'string' || !/^0x[0-9a-fA-F]+$/.test(timestamp)) throw new Error(`block ${block} has no timestamp`);
      const at = new Date(Number(BigInt(timestamp)) * 1000);
      return { block, hash, timestampUtc: at.toISOString(), timestampPt: formatPacificTime(at) };
    } catch (error) {
      lastMessage = error instanceof Error ? error.message : String(error);
      console.error(`[history-scan] block ${block} read on ${host.name} failed: ${lastMessage}; trying the next RPC host`);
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

function saveCheckpoint(path: string, checkpoint: CheckpointFile, at: Date): void {
  checkpoint.updatedAtUtc = at.toISOString();
  checkpoint.updatedAtPt = formatPacificTime(at);
  writeJsonAtomic(path, checkpoint);
}

function readCheckpoint(path: string): CheckpointFile | null {
  if (!existsSync(path)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`checkpoint ${path} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!isObject(parsed)) throw new Error(`checkpoint ${path} is not an object`);
  const bad = (why: string): Error => new Error(`checkpoint ${path} ${why}; refusing to resume`);
  if (parsed.schema !== HISTORY_CHECKPOINT_SCHEMA) {
    throw bad(`schema is ${String(parsed.schema)}, expected ${HISTORY_CHECKPOINT_SCHEMA}`);
  }
  if (parsed.chainId !== 1) throw bad(`chainId is ${String(parsed.chainId)}, expected 1`);
  if (parsed.pool !== AAVE_V3_POOL) throw bad(`pool is ${String(parsed.pool)}, expected ${AAVE_V3_POOL}`);
  if (parsed.event !== BORROW_EVENT_SIGNATURE) throw bad('event signature does not match the Borrow event');
  if (parsed.topic0 !== BORROW_TOPIC) throw bad('topic0 does not match the Borrow topic');
  const fromBlock = parsed.fromBlock;
  if (!isWhole(fromBlock)) throw bad('fromBlock is not a whole number');
  const toBlock = parsed.toBlock;
  if (!isWhole(toBlock)) throw bad('toBlock is not a whole number');
  const chunkBlocks = parsed.chunkBlocks;
  if (!isWhole(chunkBlocks)) throw bad('chunkBlocks is not a whole number');
  const chunkCount = parsed.chunkCount;
  if (!isWhole(chunkCount)) throw bad('chunkCount is not a whole number');
  const hostsRaw = parsed.hosts;
  if (!Array.isArray(hostsRaw) || hostsRaw.length === 0) throw bad('hosts must be a non-empty array');
  const hosts: string[] = [];
  for (const host of hostsRaw) {
    if (typeof host !== 'string' || host.trim() === '') throw bad('hosts must hold non-empty strings');
    hosts.push(host);
  }
  const startedAtUtc = parsed.startedAtUtc;
  if (typeof startedAtUtc !== 'string' || startedAtUtc.trim() === '') throw bad('startedAtUtc is missing');
  const startedAtPt = parsed.startedAtPt;
  if (typeof startedAtPt !== 'string' || startedAtPt.trim() === '') throw bad('startedAtPt is missing');
  const updatedAtUtc = parsed.updatedAtUtc;
  if (typeof updatedAtUtc !== 'string' || updatedAtUtc.trim() === '') throw bad('updatedAtUtc is missing');
  const updatedAtPt = parsed.updatedAtPt;
  if (typeof updatedAtPt !== 'string' || updatedAtPt.trim() === '') throw bad('updatedAtPt is missing');
  const head = parsed.pinnedHead;
  if (!isObject(head)) throw bad('pinnedHead is not an object');
  const headBlock = head.block;
  if (!isWhole(headBlock)) throw bad('pinnedHead.block is not a whole number');
  const headHash = head.hash;
  if (typeof headHash !== 'string' || !/^0x[0-9a-f]{64}$/.test(headHash)) throw bad('pinnedHead.hash is not 0x + 64 lowercase hex');
  const headTimestampUtc = head.timestampUtc;
  if (typeof headTimestampUtc !== 'string' || headTimestampUtc.trim() === '') throw bad('pinnedHead.timestampUtc is missing');
  const headTimestampPt = head.timestampPt;
  if (typeof headTimestampPt !== 'string' || headTimestampPt.trim() === '') throw bad('pinnedHead.timestampPt is missing');
  const chunks = parsed.chunks;
  if (!Array.isArray(chunks)) throw bad('chunks must be an array');
  return {
    schema: HISTORY_CHECKPOINT_SCHEMA,
    chainId: 1,
    pool: AAVE_V3_POOL,
    event: BORROW_EVENT_SIGNATURE,
    topic0: BORROW_TOPIC,
    fromBlock,
    toBlock,
    chunkBlocks,
    chunkCount,
    pinnedHead: { block: headBlock, hash: headHash, timestampUtc: headTimestampUtc, timestampPt: headTimestampPt },
    hosts,
    startedAtUtc,
    startedAtPt,
    updatedAtUtc,
    updatedAtPt,
    chunks,
  };
}

function readJournal(path: string): Map<number, JournalEntry> {
  const entries = new Map<number, JournalEntry>();
  if (!existsSync(path)) return entries;
  const lines = readFileSync(path, 'utf8').split('\n');
  for (const [lineIndex, line] of lines.entries()) {
    if (line.trim() === '') continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (error) {
      throw new Error(`borrower journal ${path} line ${lineIndex + 1} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!isObject(parsed)) throw new Error(`borrower journal ${path} line ${lineIndex + 1} is not an object`);
    const index = parsed.index;
    const fromBlock = parsed.fromBlock;
    const toBlock = parsed.toBlock;
    const rawBorrowers = parsed.borrowers;
    if (!isWhole(index) || !isWhole(fromBlock) || !isWhole(toBlock) || !Array.isArray(rawBorrowers)) {
      throw new Error(`borrower journal ${path} line ${lineIndex + 1} has a missing or malformed field`);
    }
    const borrowers: string[] = [];
    for (const raw of rawBorrowers) {
      if (typeof raw !== 'string' || !/^0x[0-9a-f]{40}$/.test(raw)) {
        throw new Error(`borrower journal ${path} line ${lineIndex + 1} holds a malformed borrower address`);
      }
      borrowers.push(raw);
    }
    entries.set(index, { index, fromBlock, toBlock, borrowers });
  }
  return entries;
}

function journalBorrowersForDoneChunks(
  records: readonly ChunkRecord[],
  journal: Map<number, JournalEntry>,
): Map<number, string[]> {
  const borrowersByChunk = new Map<number, string[]>();
  for (const record of records) {
    if (record.status !== 'done') continue;
    const entry = journal.get(record.index);
    if (entry === undefined) {
      throw new Error(
        `checkpoint marks chunk ${record.index} (${record.fromBlock}..${record.toBlock}) done, but the borrower journal has no entry; refusing to redo or skip a finished chunk`,
      );
    }
    if (entry.fromBlock !== record.fromBlock || entry.toBlock !== record.toBlock) {
      throw new Error(
        `borrower journal chunk ${record.index} covers ${entry.fromBlock}..${entry.toBlock}, checkpoint says ${record.fromBlock}..${record.toBlock}`,
      );
    }
    if (new Set(entry.borrowers).size !== entry.borrowers.length) {
      throw new Error(`borrower journal chunk ${record.index} repeats an address`);
    }
    if (entry.borrowers.length !== record.borrowerCount) {
      throw new Error(`borrower journal chunk ${record.index} has ${entry.borrowers.length} borrowers, checkpoint says ${record.borrowerCount}`);
    }
    if (digestBorrowers(entry.borrowers) !== record.borrowerDigest) {
      throw new Error(`borrower journal chunk ${record.index} digest does not match the checkpoint digest`);
    }
    borrowersByChunk.set(record.index, [...entry.borrowers].sort());
  }
  return borrowersByChunk;
}

async function main(): Promise<number> {
  const fromArg = wholeArg('from', AAVE_V3_DEPLOYMENT_BLOCK);
  if (fromArg < 0) throw new Error(`--from must be non-negative, got ${fromArg}`);
  const toArg = arg('to', '');
  if (toArg !== '') {
    const parsed = Number(toArg);
    if (!Number.isInteger(parsed) || parsed < 0) throw new Error(`--to must be a non-negative whole number, got ${toArg}`);
  }
  const chunkBlocks = wholeArg('chunk-blocks', DEFAULT_CHUNK_BLOCKS);
  if (chunkBlocks <= 0) throw new Error(`--chunk-blocks must be a positive whole number, got ${chunkBlocks}`);
  const maxChunksRaw = arg('max-chunks', '');
  const maxChunks = maxChunksRaw === '' ? undefined : wholeArg('max-chunks', 0);
  if (maxChunks !== undefined && maxChunks <= 0) throw new Error(`--max-chunks must be a positive whole number, got ${maxChunks}`);
  const checkpointPath = arg('checkpoint', 'state/aave-history-scan/checkpoint.json');
  const journalPath = arg('journal', 'state/aave-history-scan/borrowers.jsonl');
  const borrowersPath = arg('borrowers-out', 'data/discovery/aave-history-borrowers-2026-12-23.txt.gz');
  const outPath = arg('out', 'data/discovery/aave-history-scan-2026-12-23.json');

  const existing = readCheckpoint(checkpointPath);
  let checkpoint: CheckpointFile;
  let plan: HistoryScanPlan;
  if (existing !== null) {
    if (toArg !== '' && Number(toArg) !== existing.toBlock) {
      throw new Error(`checkpoint target block ${existing.toBlock} differs from --to ${toArg}; resume must keep the pinned target`);
    }
    if (fromArg !== existing.fromBlock) {
      throw new Error(`checkpoint starts at block ${existing.fromBlock}, but --from is ${fromArg}; refusing to change the range on resume`);
    }
    if (chunkBlocks !== existing.chunkBlocks) {
      throw new Error(`checkpoint uses ${existing.chunkBlocks}-block chunks, but --chunk-blocks is ${chunkBlocks}; refusing to change the chunk grid on resume`);
    }
    if (existing.hosts.join(',') !== HOSTS.join(',')) {
      throw new Error(`checkpoint hosts ${existing.hosts.join(', ')} differ from ${HOSTS.join(', ')}; refusing to continue with different hosts`);
    }
    plan = planHistoryScan({ fromBlock: existing.fromBlock, toBlock: existing.toBlock, chunkBlocks: existing.chunkBlocks });
    if (plan.chunkCount !== existing.chunkCount) {
      throw new Error(`checkpoint chunkCount ${existing.chunkCount} differs from the planned ${plan.chunkCount}`);
    }
    checkpoint = existing;
  } else {
    const head = await readHead(toArg);
    if (head.block < fromArg) throw new Error(`head block ${head.block} is below fromBlock ${fromArg}`);
    plan = planHistoryScan({ fromBlock: fromArg, toBlock: head.block, chunkBlocks });
    const startedAt = new Date();
    checkpoint = {
      schema: HISTORY_CHECKPOINT_SCHEMA,
      chainId: 1,
      pool: AAVE_V3_POOL,
      event: BORROW_EVENT_SIGNATURE,
      topic0: BORROW_TOPIC,
      fromBlock: plan.fromBlock,
      toBlock: plan.toBlock,
      chunkBlocks: plan.chunkBlocks,
      chunkCount: plan.chunkCount,
      pinnedHead: { block: head.block, hash: head.hash, timestampUtc: head.timestampUtc, timestampPt: head.timestampPt },
      hosts: HOSTS,
      startedAtUtc: startedAt.toISOString(),
      startedAtPt: formatPacificTime(startedAt),
      updatedAtUtc: startedAt.toISOString(),
      updatedAtPt: formatPacificTime(startedAt),
      chunks: [],
    };
    saveCheckpoint(checkpointPath, checkpoint, startedAt);
  }

  const validated = validateCheckpoint(plan, checkpoint.chunks);
  const journal = readJournal(journalPath);
  const borrowersByChunk = journalBorrowersForDoneChunks(validated, journal);
  const doneCount = validated.filter((record) => record.status === 'done').length;
  const failedCount = validated.filter((record) => record.status === 'FAILED').length;
  const pending = pendingChunkRanges(plan, validated);
  if (existing !== null) {
    console.log(
      `[history-scan] resume ${checkpointPath}: ${doneCount}/${plan.chunkCount} chunks done, ${failedCount} FAILED, ${pending.length} pending; target ${plan.fromBlock}..${plan.toBlock}, pinned head ${checkpoint.pinnedHead.block} ${checkpoint.pinnedHead.hash}`,
    );
  } else {
    console.log(
      `[history-scan] start: ${plan.chunkCount} chunks of ${plan.chunkBlocks} blocks over ${plan.fromBlock}..${plan.toBlock} (${plan.toBlock - plan.fromBlock + 1} blocks); pinned head ${checkpoint.pinnedHead.block} ${checkpoint.pinnedHead.hash} (${checkpoint.pinnedHead.timestampUtc} / ${checkpoint.pinnedHead.timestampPt}); hosts ${HOSTS.join(', ')}`,
    );
  }

  const run = await runHistoryScan({
    plan,
    existing: validated,
    hosts: HOSTS,
    fetchChunk: fetchHostChunk,
    now: () => new Date(),
    ...(maxChunks !== undefined ? { maxChunks } : {}),
    onAttemptFailed: (range, attempt) => {
      console.error(
        `[history-scan] FAILED attempt chunk ${range.index} blocks ${range.fromBlock}..${range.toBlock} on ${attempt.host} at ${attempt.readAtPt}: ${attempt.error}`,
      );
    },
    onRecord: (record, borrowers, chunks) => {
      const at = new Date();
      checkpoint.chunks = chunks;
      if (record.status === 'done') {
        if (borrowers === null) throw new Error(`done chunk ${record.index} has no borrower list`);
        const entry: JournalEntry = { index: record.index, fromBlock: record.fromBlock, toBlock: record.toBlock, borrowers };
        mkdirSync(dirname(journalPath), { recursive: true });
        appendFileSync(journalPath, `${JSON.stringify(entry)}\n`);
        borrowersByChunk.set(record.index, [...borrowers]);
        saveCheckpoint(checkpointPath, checkpoint, at);
        if (record.attempts.length > 0) {
          console.log(
            `[history-scan] chunk ${record.index}/${plan.chunkCount - 1} done on ${record.host} at ${record.readAtPt} after ${record.attempts.length} failed host attempt(s): ${record.logCount} logs, ${record.borrowerCount} borrowers`,
          );
        } else if (record.index % 10 === 0 || record.index === plan.chunkCount - 1) {
          console.log(
            `[history-scan] chunk ${record.index}/${plan.chunkCount - 1} done on ${record.host} at ${record.readAtPt}: ${record.logCount} logs, ${record.borrowerCount} borrowers`,
          );
        }
      } else {
        saveCheckpoint(checkpointPath, checkpoint, at);
        console.error(`[history-scan] FAILED chunk ${record.index} blocks ${record.fromBlock}..${record.toBlock}: ${record.error}`);
      }
    },
  });

  if (run.failed !== null) {
    const failed = run.failed;
    console.error(
      `[history-scan] STOPPED: chunk ${failed.index} blocks ${failed.fromBlock}..${failed.toBlock} is FAILED on every host; logCount and borrowerCount are null, never zero. Checkpoint saved at ${checkpointPath}. Fix the failed host and rerun the same command to resume from chunk ${failed.index}.`,
    );
    return 1;
  }
  const recordedDone = run.chunks.filter((record) => record.status === 'done').length;
  if (run.chunks.length < plan.chunkCount || recordedDone < plan.chunkCount) {
    console.log(
      `[history-scan] partial: ${recordedDone}/${plan.chunkCount} chunks done, ${run.chunks.length} recorded; run the same command again to resume from the checkpoint.`,
    );
    return 0;
  }

  const completed = validateCompletedCheckpoint(plan, run.chunks);
  const allBorrowers = new Set<string>();
  for (const record of completed) {
    const list = borrowersByChunk.get(record.index);
    if (list === undefined) throw new Error(`completed chunk ${record.index} has no borrower list in memory`);
    if (list.length !== record.borrowerCount) {
      throw new Error(`completed chunk ${record.index} borrower list has ${list.length} entries, checkpoint says ${record.borrowerCount}`);
    }
    if (digestBorrowers(list) !== record.borrowerDigest) {
      throw new Error(`completed chunk ${record.index} borrower digest does not match the checkpoint`);
    }
    for (const borrower of list) allBorrowers.add(borrower);
  }
  const sortedBorrowers = [...allBorrowers].sort();
  const blocksCovered = completed.reduce((sum, record) => sum + (record.toBlock - record.fromBlock + 1), 0);
  const totalBlocks = plan.toBlock - plan.fromBlock + 1;
  if (blocksCovered !== totalBlocks) {
    throw new Error(`coverage mismatch: chunks cover ${blocksCovered} blocks, plan has ${totalBlocks}`);
  }
  const borrowLogs = completed.reduce((sum, record) => sum + record.logCount, 0);
  const chunksByHost: Record<string, number> = {};
  for (const record of completed) chunksByHost[record.host] = (chunksByHost[record.host] ?? 0) + 1;
  const retriedChunks = completed.filter((record) => record.attempts.length > 0);
  const failedAttempts = completed.reduce((sum, record) => sum + record.attempts.length, 0);
  const completedAt = new Date();
  const manifest = {
    schema: HISTORY_SCAN_SCHEMA,
    chainId: 1,
    network: 'ethereum-mainnet',
    pool: AAVE_V3_POOL,
    event: BORROW_EVENT_SIGNATURE,
    topic0: BORROW_TOPIC,
    mode: 'read-only',
    deploymentBlock: AAVE_V3_DEPLOYMENT_BLOCK,
    fromBlock: plan.fromBlock,
    toBlock: plan.toBlock,
    chunkBlocks: plan.chunkBlocks,
    chunkCount: plan.chunkCount,
    pinnedHead: checkpoint.pinnedHead,
    hosts: HOSTS,
    hostRule:
      'Each chunk is read whole on its recorded host. A failed host attempt is recorded FAILED and retried on the other host. The chunk is FAILED with null counts only after every host fails. A genuine empty log array is done with logCount 0.',
    coverage: {
      plannedChunks: plan.chunkCount,
      doneChunks: completed.length,
      failedChunks: 0,
      blocksCovered,
      totalBlocks,
      coveragePct: Number(((blocksCovered / totalBlocks) * 100).toFixed(4)),
      gaps: 0,
    },
    counts: {
      borrowLogs,
      uniqueBorrowers: sortedBorrowers.length,
      chunksByHost,
      retriedChunks: retriedChunks.length,
      failedAttempts,
      failedChunks: 0,
    },
    borrowerSetSha256: digestBorrowers(sortedBorrowers),
    borrowerListFile: borrowersPath,
    startedAtUtc: checkpoint.startedAtUtc,
    startedAtPt: checkpoint.startedAtPt,
    completedAtUtc: completedAt.toISOString(),
    completedAtPt: formatPacificTime(completedAt),
    failures: [],
    chunks: completed,
  };
  writeJsonAtomic(outPath, manifest);
  mkdirSync(dirname(borrowersPath), { recursive: true });
  const borrowerListText = sortedBorrowers.length === 0 ? '' : `${sortedBorrowers.join('\n')}\n`;
  writeFileSync(
    borrowersPath,
    borrowersPath.endsWith('.gz') ? gzipSync(Buffer.from(borrowerListText, 'utf8'), { level: 9 }) : borrowerListText,
  );
  saveCheckpoint(checkpointPath, checkpoint, completedAt);
  console.log(
    `[history-scan] COMPLETE: ${completed.length} chunks, blocks ${plan.fromBlock}..${plan.toBlock} (${blocksCovered}/${totalBlocks}, 100.0000%), ${borrowLogs} Borrow logs, ${sortedBorrowers.length} unique borrowers; hosts ${Object.entries(chunksByHost)
      .map(([host, count]) => `${host}=${count}`)
      .join(', ')}; retried chunks ${retriedChunks.length}; failed attempts ${failedAttempts}; manifest ${outPath}; borrower list ${borrowersPath}.`,
  );
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(`[history-scan] FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
