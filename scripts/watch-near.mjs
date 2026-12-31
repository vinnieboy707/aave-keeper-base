#!/usr/bin/env node
// PURPOSE: Operator script that runs watch near for aave-keeper-base.
/**
 * watch:near — read-only crossing watch for the near-line Aave V3 Ethereum set.
 *
 * Reads `data/liquidation-scout/watch-near.json` (Table 2 and Table 3 of the
 * targets-below-1 audit: 2,593 accounts at or below HF 1.05), reads every
 * account's health and debt with Multicall3 at one pinned head block, writes
 * `state/watch-near/last.json`, and exits non-zero on any failed read.
 *
 * It prints every account now strictly below 1.00 with debt of at least
 * $10,000, with address, full-precision health, debt and 5% bonus. A failed
 * read is printed as FAILED with its host and error and is never shown as zero.
 *
 * Limits: 400 calls per Multicall3 batch, at most 2 requests in flight, and a
 * backoff on any limit answer. A host that answers with a limit error is named
 * and skipped for the next host. No key, no signing, no send, no live Supabase
 * write, and no edit to the existing watchlist.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createPublicClient, decodeFunctionResult, encodeFunctionData, http, parseAbi } from 'viem';
import { mainnet } from 'viem/chains';
import {
  ALERT_HEALTH_RAW,
  ALERT_MIN_DEBT_BASE,
  BONUS_PERCENT,
  MAINNET_POOL,
  WATCH_NEAR_BATCH_SIZE,
  WATCH_NEAR_MAX_IN_FLIGHT,
  WATCH_NEAR_SCHEMA,
  backoffMs,
  evaluateReadings,
  formatAlertLine,
  formatFailureLine,
  formatLosAngelesPst,
  formatScaled,
  hostSwitchLine,
  isLimitError,
  readingFromMulticall,
  validateWatchNearFile,
} from '../src/watch-near-core.mjs';

const ROOT = process.cwd();
const POOL = MAINNET_POOL;
const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';
const INPUT = 'data/liquidation-scout/watch-near.json';
const OUTPUT = 'state/watch-near/last.json';
const HOSTS = [
  'https://mainnet.gateway.tenderly.co',
  'https://eth.drpc.org',
  'https://ethereum-rpc.publicnode.com',
];
const POOL_ABI = parseAbi([
  'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)',
]);
const MULTICALL_ABI = parseAbi([
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
]);

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const errorMessage = (error) => (error instanceof Error ? error.message : String(error));
/** Keep the host error, drop the giant request body viem can attach to an HTTP error. */
function shortError(error) {
  const text = errorMessage(error).replace(/Request body:[\s\S]*/i, '').replace(/\s+/g, ' ').trim();
  return text.length > 300 ? `${text.slice(0, 300)}...` : text;
}

function loadInput() {
  let raw;
  try {
    raw = readFileSync(join(ROOT, INPUT), 'utf8');
  } catch (error) {
    console.error(`FAILED reading ${INPUT}: ${errorMessage(error)}`);
    process.exit(2);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    console.error(`FAILED ${INPUT}: invalid JSON: ${errorMessage(error)}`);
    process.exit(2);
  }
  try {
    return validateWatchNearFile(parsed);
  } catch (error) {
    console.error(`FAILED ${INPUT}: ${errorMessage(error)}`);
    process.exit(2);
  }
}

const input = loadInput();
const accounts = input.accounts;
const clients = HOSTS.map((host) => ({
  host,
  client: createPublicClient({ chain: mainnet, transport: http(host, { timeout: 30_000, retryCount: 0 }) }),
}));
const hostSwitches = [];
let hostCursor = 0;
function nextHostIndex() {
  const index = hostCursor % clients.length;
  hostCursor += 1;
  return index;
}

/** Single read: try hosts in rotation, back off on a limit answer and name the switch. */
async function readOne(what, call) {
  let last = { host: 'none', error: 'not tried' };
  const maxAttempts = HOSTS.length * 2;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const index = nextHostIndex();
    const { host, client } = clients[index];
    try {
      return { value: await call(client), host };
    } catch (error) {
      const fullMessage = errorMessage(error);
      const message = shortError(error);
      last = { host, error: message };
      const nextHost = HOSTS[(index + 1) % HOSTS.length];
      if (isLimitError(fullMessage)) {
        console.error(hostSwitchLine(host, message, nextHost));
        hostSwitches.push({ what, from: host, to: nextHost, error: message, at: new Date().toISOString() });
      } else {
        console.error(`FAILED ${what} host=${host} error=${message}; switching to host=${nextHost}`);
      }
      await sleep(backoffMs(attempt));
    }
  }
  return { failed: true, host: last.host, error: last.error };
}

console.error(`watch:near: loaded ${accounts.length} account(s) from ${INPUT} (block ${input.block}, read ${input.readAt})`);

const headRead = await readOne('eth_blockNumber', (client) => client.getBlockNumber());
if (headRead.failed) {
  console.error(`FAILED block read host=${headRead.host} error=${headRead.error}`);
  process.exit(2);
}
const head = headRead.value;
const blockRead = await readOne('eth_getBlockByNumber', (client) => client.getBlock({ blockNumber: head }));
if (blockRead.failed) {
  console.error(`FAILED block ${head} read host=${blockRead.host} error=${blockRead.error}`);
  process.exit(2);
}
const block = blockRead.value;
console.error(`watch:near: pinned block ${head} from ${headRead.host}`);

const batches = [];
for (let start = 0; start < accounts.length; start += WATCH_NEAR_BATCH_SIZE) {
  batches.push({ start, batch: accounts.slice(start, start + WATCH_NEAR_BATCH_SIZE) });
}

/** Run one Multicall3 batch; switch host and back off on any limit answer. */
async function readBatch(entry, batchIndex) {
  const { start, batch } = entry;
  const calls = batch.map((account) => ({
    target: POOL,
    allowFailure: true,
    callData: encodeFunctionData({ abi: POOL_ABI, functionName: 'getUserAccountData', args: [account.address] }),
  }));
  const data = encodeFunctionData({ abi: MULTICALL_ABI, functionName: 'aggregate3', args: [calls] });
  let last = { host: 'none', error: 'not tried' };
  const maxAttempts = HOSTS.length * 2;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const index = nextHostIndex();
    const { host, client } = clients[index];
    try {
      // One direct eth_call per 400-account batch. Do not use viem's multicall helper here:
      // its default 1024-byte batchSize splits one 400-call batch into many HTTP requests
      // and can put more than 2 requests in flight.
      const raw = await client.request({ method: 'eth_call', params: [{ to: MULTICALL3, data }, `0x${head.toString(16)}`] });
      const aggregate = decodeFunctionResult({ abi: MULTICALL_ABI, functionName: 'aggregate3', data: raw });
      if (!Array.isArray(aggregate) || aggregate.length !== batch.length) {
        throw new Error(`Multicall3 returned ${Array.isArray(aggregate) ? aggregate.length : 'a non-array'} result(s) for ${batch.length} call(s)`);
      }
      const results = aggregate.map((entryResult) => {
        if (!entryResult || entryResult.success !== true) {
          return { status: 'failure', error: new Error('getUserAccountData failed inside Multicall3') };
        }
        try {
          return {
            status: 'success',
            result: decodeFunctionResult({ abi: POOL_ABI, functionName: 'getUserAccountData', data: entryResult.returnData }),
          };
        } catch (error) {
          return { status: 'failure', error: new Error(`getUserAccountData decode failed: ${shortError(error)}`) };
        }
      });
      return { host, results };
    } catch (error) {
      const fullMessage = errorMessage(error);
      const message = shortError(error);
      last = { host, error: message };
      const nextHost = HOSTS[(index + 1) % HOSTS.length];
      if (isLimitError(fullMessage)) {
        console.error(hostSwitchLine(host, message, nextHost));
        hostSwitches.push({
          what: `multicall batch ${batchIndex} (${start}..${start + batch.length - 1})`,
          from: host,
          to: nextHost,
          error: message,
          at: new Date().toISOString(),
        });
      } else {
        console.error(`FAILED batch ${batchIndex} host=${host} error=${message}; switching to host=${nextHost}`);
      }
      await sleep(backoffMs(attempt));
    }
  }
  console.error(`FAILED batch ${batchIndex} host=${last.host} error=${last.error}`);
  return { failed: true, host: last.host, error: last.error };
}

const readings = [];
let nextBatch = 0;

async function worker() {
  for (;;) {
    const batchIndex = nextBatch;
    nextBatch += 1;
    if (batchIndex >= batches.length) return;
    const entry = batches[batchIndex];
    const result = await readBatch(entry, batchIndex);
    if (result.failed) {
      for (const account of entry.batch) {
        readings.push({ ok: false, address: account.address, host: result.host, error: result.error });
      }
      continue;
    }
    result.results.forEach((hit, offset) => {
      const account = entry.batch[offset];
      readings.push(readingFromMulticall(account, hit, result.host, head));
    });
  }
}
await Promise.all(Array.from({ length: WATCH_NEAR_MAX_IN_FLIGHT }, () => worker()));

const readAtUtc = new Date().toISOString();
const readAtPst = formatLosAngelesPst(readAtUtc);
const { rows, alerts, failures } = evaluateReadings(readings);

if (alerts.length > 0) {
  console.log(`watch:near: ${alerts.length} alert(s) at block ${head}, read ${readAtPst}`);
  for (const row of alerts) console.log(formatAlertLine(row));
} else if (failures.length === 0) {
  console.log(`watch:near: no account below 1.00 with debt at least $10,000 at block ${head}, read ${readAtPst}`);
}

console.error(
  `watch:near: checked ${accounts.length}, read ${rows.length}, failed ${failures.length}, alerts ${alerts.length}, host switches ${hostSwitches.length}, block ${head}, read ${readAtPst}`,
);

if (failures.length > 0) {
  for (const failure of failures) console.error(formatFailureLine(failure));
  console.error(`FAILED watch:near: ${failures.length} failed read(s) at block ${head}; ${OUTPUT} was not written`);
  process.exit(1);
}

const serialize = (row) => ({
  address: row.address,
  host: row.host,
  block: row.block,
  healthRaw: row.healthRaw.toString(),
  healthFactor: row.healthFactor,
  debtBase: row.debtBase.toString(),
  debtUsd: row.debtUsd,
  bonusUsd: row.bonusUsd,
  alert: row.alert,
});
const output = {
  schema: WATCH_NEAR_SCHEMA,
  readOnly: true,
  source: 'scripts/watch-near.mjs',
  input: INPUT,
  chain: { name: 'ethereum', id: mainnet.id },
  pool: POOL,
  block: head.toString(),
  blockHash: block.hash,
  blockTimeUtc: new Date(Number(block.timestamp) * 1000).toISOString(),
  readAt: readAtUtc,
  readAtAmericaLosAngeles: readAtPst,
  hosts: HOSTS,
  hostSwitches,
  alertRule: {
    healthBelow: formatScaled(ALERT_HEALTH_RAW, 18),
    minDebtUsd: formatScaled(ALERT_MIN_DEBT_BASE, 8),
    bonusPercent: Number(BONUS_PERCENT),
  },
  counts: {
    accounts: accounts.length,
    read: rows.length,
    failed: failures.length,
    alerts: alerts.length,
    hostSwitches: hostSwitches.length,
  },
  alerts: alerts.map(serialize),
  accounts: rows.map(serialize),
};
mkdirSync(dirname(join(ROOT, OUTPUT)), { recursive: true });
writeFileSync(join(ROOT, OUTPUT), `${JSON.stringify(output, null, 2)}\n`);
console.error(`watch:near: wrote ${OUTPUT} at block ${head}, read ${readAtPst}`);
