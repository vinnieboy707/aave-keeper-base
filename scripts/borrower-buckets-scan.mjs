#!/usr/bin/env node
// PURPOSE: Operator script that runs borrower buckets scan for aave-keeper-base.
/**
 * borrower-buckets:scan — read-only Aave V3 mainnet health read for the 91,750
 * committed borrowers at two pinned blocks about one hour apart.
 *
 * Input: data/discovery/aave-history-borrowers-2026-12-23.txt.gz.
 * The canonical SHA-256 of the sorted unique lowercase address list joined by
 * newlines (no trailing newline) must equal the manifest value; a mismatch stops
 * the run with FAILED before any read.
 *
 * It reads Pool.getUserAccountData for every account through Multicall3
 * aggregate3 at block B0 (the previous read, about 1 hour before B1) and at
 * block B1 (the current read). Every batch is checkpointed under
 * state/borrowers-buckets/ so a long read resumes without losing progress.
 * Requests are paced under the host limit; the first limit answer switches host
 * and backs off. A failed read stays FAILED and is never stored as zero.
 *
 * Read only: no key, no signing, no send, no Supabase write.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { createPublicClient, decodeFunctionResult, encodeFunctionData, http, parseAbi } from 'viem';
import { mainnet } from 'viem/chains';
import { backoffMs, formatLosAngelesPst, isLimitError } from '../src/watch-near-core.mjs';

const ROOT = process.cwd();
const LIST_GZ = 'data/discovery/aave-history-borrowers-2026-12-23.txt.gz';
const EXPECTED_COUNT = 91750;
const EXPECTED_DIGEST = '0x2303e8c056ff0e9abcac345f945bb98bad922f126a26cb8ca72374ed350ab388';
const POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2';
const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';
const HOSTS = [
  'https://mainnet.gateway.tenderly.co',
  'https://ethereum-rpc.publicnode.com',
  'https://eth.drpc.org',
  'https://eth-mainnet.public.blastapi.io',
];
const BATCH_SIZE = 250;
const OUT_DIR = 'state/borrowers-buckets';
const CHECKPOINT = join(OUT_DIR, 'scan-checkpoint.json');

const POOL_ABI = parseAbi([
  'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)',
]);
const MULTICALL_ABI = parseAbi([
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
]);

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const errorMessage = (error) => (error instanceof Error ? error.message : String(error));
function shortError(error) {
  const text = errorMessage(error).replace(/Request body:[\s\S]*/i, '').replace(/\s+/g, ' ').trim();
  return text.length > 240 ? `${text.slice(0, 240)}...` : text;
}

function loadBorrowers() {
  const gz = readFileSync(join(ROOT, LIST_GZ));
  const raw = gunzipSync(gz).toString('utf8');
  const lines = raw.split('\n').map((line) => line.trim()).filter((line) => line !== '');
  const sorted = [...new Set(lines.map((line) => line.toLowerCase()))].sort();
  const digest = `0x${createHash('sha256').update(sorted.join('\n')).digest('hex')}`;
  if (lines.length !== EXPECTED_COUNT || sorted.length !== EXPECTED_COUNT) {
    throw new Error(`FAILED borrower list count ${lines.length} (unique ${sorted.length}), expected ${EXPECTED_COUNT}`);
  }
  if (digest !== EXPECTED_DIGEST) {
    throw new Error(`FAILED borrower list digest ${digest}, expected ${EXPECTED_DIGEST}`);
  }
  for (const address of sorted) {
    if (!/^0x[0-9a-f]{40}$/.test(address)) throw new Error(`FAILED malformed borrower address ${address}`);
  }
  const limit = Number(process.env.BUCKETS_SCAN_LIMIT ?? 0);
  const addresses = limit > 0 ? sorted.slice(0, limit) : sorted;
  return { addresses, digest, lines: lines.length };
}

function makeClient(host) {
  return createPublicClient({ chain: mainnet, transport: http(host, { timeout: 30_000, retryCount: 0 }) });
}

const clients = HOSTS.map((host) => ({
  host,
  client: makeClient(host),
  intervalMs: 150,
  nextFreeAt: 0,
  cooldownUntil: 0,
  failures: 0,
  ok: 0,
}));
let hostCursor = 0;
const hostSwitches = [];

async function acquireHost() {
  for (;;) {
    const now = Date.now();
    let earliest = Number.POSITIVE_INFINITY;
    for (let offset = 0; offset < clients.length; offset += 1) {
      const candidate = clients[(hostCursor + offset) % clients.length];
      const readyAt = Math.max(candidate.nextFreeAt, candidate.cooldownUntil);
      if (readyAt <= now) {
        hostCursor += offset + 1;
        candidate.nextFreeAt = now + candidate.intervalMs;
        return candidate;
      }
      earliest = Math.min(earliest, readyAt);
    }
    await sleep(Math.max(5, Math.min(1000, earliest - now)));
  }
}

function hostFailed(entry, label, error) {
  entry.failures += 1;
  const cooldownMs = Math.min(30_000, 3_000 * 2 ** Math.min(4, entry.failures - 1));
  entry.cooldownUntil = Date.now() + cooldownMs;
  return `${label} host=${entry.host} error=${shortError(error)} (cooldown ${cooldownMs} ms)`;
}

async function callOnce(method, fn) {
  let last = { host: 'none', error: 'not tried' };
  const maxAttempts = clients.length * 3;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const entry = await acquireHost();
    try {
      const value = await fn(entry.client);
      entry.ok += 1;
      entry.failures = 0;
      return { ok: true, value, host: entry.host };
    } catch (error) {
      const full = errorMessage(error);
      last = { host: entry.host, error: shortError(error) };
      if (isLimitError(full)) {
        const next = HOSTS[(HOSTS.indexOf(entry.host) + 1) % HOSTS.length];
        console.error(`LIMIT host=${entry.host} error=${last.error}; switching to host=${next}`);
        hostSwitches.push({ what: method, from: entry.host, to: next, error: last.error, at: new Date().toISOString() });
      } else {
        console.error(`${hostFailed(entry, method, error)}; switching`);
      }
      await sleep(backoffMs(attempt));
    }
  }
  return { ok: false, host: last.host, error: last.error };
}

function loadCheckpoint() {
  if (!existsSync(join(ROOT, CHECKPOINT))) return null;
  const parsed = JSON.parse(readFileSync(join(ROOT, CHECKPOINT), 'utf8'));
  if (parsed.digest !== EXPECTED_DIGEST) throw new Error('FAILED checkpoint digest does not match the manifest');
  return parsed;
}

function saveCheckpoint(state) {
  const path = join(ROOT, CHECKPOINT);
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(state)}\n`);
  // Atomic replace so a kill in the middle never leaves a partial checkpoint.
  renameSync(tmp, path);
}

async function readBlock(blockNumberHex) {
  const run = await callOnce(`eth_getBlockByNumber ${blockNumberHex}`, (client) => client.request({ method: 'eth_getBlockByNumber', params: [blockNumberHex, false] }));
  if (!run.ok) throw new Error(`FAILED block read ${blockNumberHex}: ${run.error}`);
  const block = run.value;
  return { number: Number(BigInt(block.number)), hash: block.hash, timestamp: Number(BigInt(block.timestamp)), host: run.host };
}

async function findBlockAtOrBefore(targetTs, high) {
  let low = Math.max(0, high - 2000);
  let hi = high;
  while (low < hi) {
    const mid = Math.floor((low + hi + 1) / 2);
    const block = await readBlock(`0x${mid.toString(16)}`);
    if (block.timestamp <= targetTs) low = mid;
    else hi = mid - 1;
  }
  return low;
}

async function readBatch(pass, batchIndex, addresses, blockNumber, blockHash) {
  const calls = addresses.map((address) => ({
    target: POOL,
    allowFailure: true,
    callData: encodeFunctionData({ abi: POOL_ABI, functionName: 'getUserAccountData', args: [address] }),
  }));
  const data = encodeFunctionData({ abi: MULTICALL_ABI, functionName: 'aggregate3', args: [calls] });
  const tag = `pass${pass} batch ${batchIndex} block ${blockNumber}`;
  let last = { host: 'none', error: 'not tried' };
  const maxAttempts = clients.length * 3;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const entry = await acquireHost();
    try {
      const raw = await entry.client.request({ method: 'eth_call', params: [{ to: MULTICALL3, data }, `0x${blockNumber.toString(16)}`] });
      const aggregate = decodeFunctionResult({ abi: MULTICALL_ABI, functionName: 'aggregate3', data: raw });
      if (!Array.isArray(aggregate) || aggregate.length !== addresses.length) {
        throw new Error(`Multicall3 returned ${Array.isArray(aggregate) ? aggregate.length : 'non-array'} result(s) for ${addresses.length} call(s)`);
      }
      const rows = aggregate.map((entryResult) => {
        if (!entryResult || entryResult.success !== true) {
          return { ok: false, error: 'getUserAccountData failed inside Multicall3' };
        }
        try {
          const result = decodeFunctionResult({ abi: POOL_ABI, functionName: 'getUserAccountData', data: entryResult.returnData });
          return {
            ok: true,
            c: result[0].toString(),
            d: result[1].toString(),
            t: Number(result[3]),
            l: Number(result[4]),
            h: result[5].toString(),
          };
        } catch (error) {
          return { ok: false, error: `decode failed: ${shortError(error)}` };
        }
      });
      entry.ok += 1;
      entry.failures = 0;
      return { ok: true, host: entry.host, rows, block: blockNumber, blockHash };
    } catch (error) {
      const full = errorMessage(error);
      last = { host: entry.host, error: shortError(error) };
      if (isLimitError(full)) {
        const next = HOSTS[(HOSTS.indexOf(entry.host) + 1) % HOSTS.length];
        console.error(`LIMIT ${tag} host=${entry.host} error=${last.error}; switching to host=${next}`);
        hostSwitches.push({ what: tag, from: entry.host, to: next, error: last.error, at: new Date().toISOString() });
      } else {
        console.error(`${hostFailed(entry, tag, error)}; switching`);
      }
      await sleep(backoffMs(attempt));
    }
  }
  return { ok: false, host: last.host, error: last.error, block: blockNumber, blockHash };
}

async function main() {
  const started = Date.now();
  const borrowers = loadBorrowers();
  console.log(`borrower-buckets:scan: list OK, ${borrowers.lines} lines, ${borrowers.addresses.length} unique, digest ${borrowers.digest}`);

  let headRun = await callOnce('eth_blockNumber', (client) => client.getBlockNumber());
  if (!headRun.ok) throw new Error(`FAILED head block: ${headRun.error}`);
  const head = Number(headRun.value);
  const b1 = await readBlock(`0x${head.toString(16)}`);
  const b0Number = await findBlockAtOrBefore(b1.timestamp - 3600, head);
  const b0 = await readBlock(`0x${b0Number.toString(16)}`);
  if (b1.timestamp - b0.timestamp < 3500 || b1.timestamp - b0.timestamp > 3700) {
    throw new Error(`FAILED window ${b1.timestamp - b0.timestamp} s between blocks ${b0.number} and ${b1.number}; expected about 3600 s`);
  }
  console.log(
    `borrower-buckets:scan: blocks B0=${b0.number} (${b0.hash}) ts=${b0.timestamp} and B1=${b1.number} (${b1.hash}) ts=${b1.timestamp}, window ${b1.timestamp - b0.timestamp} s`,
  );

  let state = loadCheckpoint();
  if (state === null || state.b0.number !== b0.number || state.b1.number !== b1.number || state.count !== borrowers.addresses.length) {
    state = {
      schema: 'borrower-buckets-scan/v1',
      digest: borrowers.digest,
      count: borrowers.addresses.length,
      b0,
      b1,
      startedAtUtc: new Date().toISOString(),
      passes: {
        '0': { done: {}, failed: {} },
        '1': { done: {}, failed: {} },
      },
      hostSwitches: [],
    };
  }
  state.hostSwitches = state.hostSwitches ?? [];

  const batches = [];
  for (let start = 0; start < borrowers.addresses.length; start += BATCH_SIZE) {
    batches.push({ index: batches.length, start, addresses: borrowers.addresses.slice(start, start + BATCH_SIZE) });
  }

  for (const pass of [0, 1]) {
    const blockInfo = pass === 0 ? state.b0 : state.b1;
    let doneCount = 0;
    for (const batch of batches) {
      if (state.passes[String(pass)].done[String(batch.index)] !== undefined) {
        doneCount += 1;
        continue;
      }
      const result = await readBatch(pass, batch.index, batch.addresses, blockInfo.number, blockInfo.hash);
      if (result.ok) {
        state.passes[String(pass)].done[String(batch.index)] = { host: result.host, rows: result.rows };
      } else {
        state.passes[String(pass)].failed[String(batch.index)] = { host: result.host, error: result.error };
        console.error(`FAILED ${tagFor(pass, batch.index)}: ${result.error}`);
      }
      doneCount += 1;
      if (doneCount % 20 === 0 || doneCount === batches.length) {
        saveCheckpoint(state);
        const failedBatches = Object.keys(state.passes[String(pass)].failed).length;
        console.log(
          `pass ${pass}: ${doneCount}/${batches.length} batches at block ${blockInfo.number} (${failedBatches} failed batches), ${((Date.now() - started) / 1000).toFixed(1)} s`,
        );
      }
    }
    saveCheckpoint(state);
    console.log(`pass ${pass}: complete at block ${blockInfo.number}, host stats ${clients.map((c) => `${c.host} ok=${c.ok} fail=${c.failures}`).join('; ')}`);
  }

  // Retry failed batches once more with a smaller batch (25 accounts), checkpointed.
  for (const pass of [0, 1]) {
    const blockInfo = pass === 0 ? state.b0 : state.b1;
    const failedIndexes = Object.keys(state.passes[String(pass)].failed).map(Number).sort((a, b) => a - b);
    for (const batchIndex of failedIndexes) {
      const batch = batches[batchIndex];
      const rows = [];
      let allOk = true;
      for (let start = 0; start < batch.addresses.length; start += 25) {
        const slice = batch.addresses.slice(start, start + 25);
        const result = await readBatch(pass, `${batchIndex}.retry${start}`, slice, blockInfo.number, blockInfo.hash);
        if (!result.ok) {
          allOk = false;
          break;
        }
        rows.push(...result.rows);
      }
      if (allOk) {
        delete state.passes[String(pass)].failed[String(batchIndex)];
        state.passes[String(pass)].done[String(batchIndex)] = { host: 'retry', rows };
        console.log(`pass ${pass}: batch ${batchIndex} recovered on retry`);
      }
      saveCheckpoint(state);
    }
  }

  state.completedAtUtc = new Date().toISOString();
  state.hostSwitches = [...(state.hostSwitches ?? []), ...hostSwitches];
  saveCheckpoint(state);
  const failed0 = Object.keys(state.passes['0'].failed).length;
  const failed1 = Object.keys(state.passes['1'].failed).length;
  console.log(
    `borrower-buckets:scan: done at ${formatLosAngelesPst(new Date().toISOString())}; blocks B0=${b0.number} B1=${b1.number}; failed batches pass0=${failed0} pass1=${failed1}; host switches ${hostSwitches.length}; checkpoint ${CHECKPOINT}`,
  );
  process.exitCode = failed0 === 0 && failed1 === 0 ? 0 : 1;
}

function tagFor(pass, batchIndex) {
  return `pass${pass} batch ${batchIndex}`;
}

main().catch((error) => {
  console.error(`borrower-buckets:scan FAILED: ${shortError(error)}`);
  process.exitCode = 1;
});
