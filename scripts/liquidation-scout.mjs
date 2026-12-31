#!/usr/bin/env node
// PURPOSE: Operator script that runs liquidation scout for aave-keeper-base.
/**
 * Aave V3 liquidation scout, Ethereum mainnet. Read-only.
 *
 *   npm run scout:mainnet                 the last 30 days, then every borrower
 *   npm run scout:mainnet -- --days 7     a smaller window when the host refuses
 *
 * It answers one question: where is the first dollar? It reads the Borrow events
 * of the Aave V3 Pool, keeps every unique `onBehalfOf` (topic 2), calls
 * `getUserAccountData` for each in a Multicall3 batch, and ranks the addresses
 * that still owe money by health factor, lowest first.
 *
 * It reads. It holds no key, signs nothing and sends nothing. Every refusal or
 * failed read is printed with its error and counted; a failed address is FAILED,
 * never a zero.
 *
 * Output:
 *   data/liquidation-scout/mainnet.json        the full table and the counts
 *   docs/LIQUIDATION-SCOUT.md                  the summary a person reads
 *   data/liquidation-scout/cache-mainnet.json  the borrower set and the last rows
 *
 * The cache: a re-run at the same block re-reads nothing. A re-run at a new block
 * extends the Borrow scan from the cached block only, then re-reads the account
 * data, because interest moves every health factor every block, so a row is only
 * true at the block it was read.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { formatLosAngelesPst } from './borrower-buckets-lib.mjs';
import { dirname, join } from 'node:path';
import { createPublicClient, http, keccak256, parseAbi, toBytes } from 'viem';
import { arbitrum, base, mainnet } from 'viem/chains';
import { assertScoutChain, evmScoutTargets, requireConfirmed } from '../src/scout-targets.mjs';

const ROOT = process.cwd();

/**
 * Every place this scout reads comes from config/scout-targets.json for the
 * selected chain. No address, host, block time or log window is written here.
 * `--chain` is ethereum (default), base or arbitrum; solana has its own scanner.
 */
const EVM_CHAINS = {
  ethereum: { id: 1, viem: mainnet },
  base: { id: 8453, viem: base },
  arbitrum: { id: 42161, viem: arbitrum },
};
const CHAIN_NAME = arg('chain', 'ethereum');
if (CHAIN_NAME === 'solana') {
  throw new Error('scout: solana is not an EVM Aave V3 chain; use the Solana venue scanner (npm run sol:scan) and config/scout-targets.json solana entry');
}
const SELECTED = EVM_CHAINS[CHAIN_NAME];
if (SELECTED === undefined) {
  throw new Error(`scout: unknown --chain ${CHAIN_NAME}; expected ethereum, base, arbitrum or solana`);
}
const TARGETS = evmScoutTargets(SELECTED.id);
const VIEM_CHAIN = SELECTED.viem;
const POOL = requireConfirmed(TARGETS.lending.pool, 'lending.pool', TARGETS.chain).address;
const CALL_HOSTS = TARGETS.rpc.callHosts;
const LOG_HOSTS = TARGETS.rpc.logHosts;
const BLOCK_SECONDS = TARGETS.blockTimeSeconds;
if (TARGETS.borrowLog.status !== 'CONFIRMED') {
  throw new Error(`FAILED-READ borrowLog on ${TARGETS.chain}: ${TARGETS.borrowLog.reason ?? 'not confirmed'}. Fix: ${TARGETS.borrowLog.fix ?? 'record a confirmed log window'}`);
}
const START_CHUNK = TARGETS.borrowLog.scoutStartChunkBlocks;
const MIN_CHUNK = TARGETS.borrowLog.scoutMinChunkBlocks;
if (START_CHUNK === null || MIN_CHUNK === null) throw new Error(`FAILED-READ borrowLog chunk window on ${TARGETS.chain}`);
const LEGACY = TARGETS.chain === 'ethereum';
const SCOUT_COMMAND = `scout:${LEGACY ? 'mainnet' : TARGETS.chain}`;
const WATCH_COMMAND = `watch:${LEGACY ? 'mainnet' : TARGETS.chain}`;
const OUT = join('data', 'liquidation-scout', LEGACY ? 'mainnet.json' : `${TARGETS.chain}.json`);
const CACHE = join('data', 'liquidation-scout', LEGACY ? 'cache-mainnet.json' : `cache-${TARGETS.chain}.json`);
const DOC = join('docs', LEGACY ? 'LIQUIDATION-SCOUT.md' : `LIQUIDATION-SCOUT-${TARGETS.chain.toUpperCase()}.md`);
/** The fixed set `watch:<chain>` checks: real debt, and close enough to the line to matter. */
const WATCHLIST = join('data', 'liquidation-scout', LEGACY ? 'watchlist.json' : `watchlist-${TARGETS.chain}.json`);
const WATCH_MIN_DEBT_USD = 100_000;
const WATCH_MAX_HEALTH = 1.1;
/** Aave base currency is USD with 8 decimals; health factor is 1e18-scaled. */
const BASE_UNIT = 100_000_000;
const HF_UNIT = 1_000_000_000_000_000_000n;
const MULTICALL_BATCH = 200;

/**
 * `Borrow(address indexed reserve, address user, address indexed onBehalfOf, uint256 amount,
 * uint8 interestRateMode, uint256 borrowRate, uint16 referralCode)`.
 *
 * Topic 2 is `onBehalfOf`: checked against the `onBehalfOf` argument of the
 * borrowing transaction for 8 of 8 borrows on 2026-12-13 before this script was
 * written. The live pool emits one more indexed topic than the published ABI
 * lists, so the log is read by topic, not decoded through the ABI.
 */
const BORROW_TOPIC = keccak256(toBytes('Borrow(address,address,address,uint256,uint8,uint256,uint16)'));
const POOL_ABI = parseAbi([
  'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)',
]);

function arg(name, fallback) {
  const hit = process.argv.find((value) => value.startsWith(`--${name}=`));
  if (hit !== undefined) return hit.slice(name.length + 3);
  const index = process.argv.indexOf(`--${name}`);
  if (index !== -1 && process.argv[index + 1] !== undefined && !process.argv[index + 1].startsWith('--')) {
    return process.argv[index + 1];
  }
  return fallback;
}

const DAYS = Number(arg('days', '30'));
if (!Number.isFinite(DAYS) || DAYS <= 0) throw new Error(`--days must be a positive number, got ${arg('days')}`);

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
/** Dollars with two decimals, so a cent of dust prints as 0.09 and not as 0. */
const usd = (value) => value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/**
 * A short form of an address. The keeper's address rule (src/spec.ts, checkAddresses) refuses a
 * full 40-hex address on a page unless spec/keeper.spec.json knows it, and a borrower changes
 * every run. The full name of every row is in the JSON beside this page.
 */
const short = (address) => `${address.slice(0, 8)}…${address.slice(-6)}`;
const started = Date.now();
const log = (message) => console.error(`[${((Date.now() - started) / 1000).toFixed(1)}s] ${message}`);

/** The rungs: same call once, then the other host, then a named failure. */
const failures = [];
function noteFailure(what, error) {
  const message = error instanceof Error ? error.message : String(error);
  failures.push({ what, error: message });
  log(`FAILED ${what}: ${message}`);
}

const clients = [...new Set([...CALL_HOSTS, ...LOG_HOSTS])].map((host) => ({
  host,
  client: createPublicClient({ chain: VIEM_CHAIN, transport: http(host, { timeout: 40_000, retryCount: 1 }) }),
}));
const forHosts = (hosts) => hosts.map((host) => clients.find((entry) => entry.host === host));

/** Run one read on the first host that answers, retrying each host once after 1 s. */
async function read(what, call, hosts = forHosts(CALL_HOSTS)) {
  const tried = [];
  for (const { host, client } of hosts) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (attempt > 0) await sleep(1000);
      try {
        const value = await call(client, host);
        if (tried.length > 0) log(`${what}: answered by ${host} after ${tried.length} failed attempt(s)`);
        return { value, host, attempts: tried.length + 1 };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        tried.push(`${host}#${attempt + 1}: ${message}`);
      }
    }
  }
  throw new Error(`${what} failed on every host: ${tried.join(' | ')}`);
}

/** Read a JSON file, or a named absence. */
function readJson(file) {
  if (!existsSync(join(ROOT, file))) return undefined;
  return JSON.parse(readFileSync(join(ROOT, file), 'utf8'));
}

function writeJson(file, value) {
  mkdirSync(dirname(join(ROOT, file)), { recursive: true });
  writeFileSync(join(ROOT, file), `${JSON.stringify(value, null, 2)}\n`);
}

async function main() {
  const chainRead = await read('eth_chainId', (client) => client.getChainId());
  assertScoutChain(TARGETS, chainRead.value);
  const headRead = await read('eth_blockNumber', (client) => client.getBlockNumber());
  const head = headRead.value;
  const block = await read('eth_getBlockByNumber(head)', (client) => client.getBlock({ blockNumber: head }));
  const windowBlocks = BigInt(Math.round((DAYS * 86_400) / BLOCK_SECONDS));
  const wantedFrom = head > windowBlocks ? head - windowBlocks : 0n;
  const headIso = new Date(Number(block.value.timestamp) * 1000).toISOString();
  log(`head ${head} (${headIso} | ${formatLosAngelesPst(headIso)}), window ${DAYS}d = ${windowBlocks} blocks`);

  // ---- 1. the borrowers that still owe: Borrow events, unique onBehalfOf ----
  const cache = readJson(CACHE);
  const cacheSameChain = cache?.chainId === TARGETS.chainId && cache?.pool?.toLowerCase() === POOL.toLowerCase();
  const cacheCovers = cacheSameChain && typeof cache.scannedTo === 'string' && BigInt(cache.scannedTo) >= wantedFrom;
  // The cache is only used when it still holds the whole window; an older one would
  // carry a borrower who repaid three weeks ago into today's ranking.
  let borrowers = cacheCovers ? new Map(cache.borrowers.map((a) => [a, true])) : new Map();
  let scanFrom = wantedFrom;
  if (cacheCovers) {
    // The window already covers the last 30 days, so only the new blocks are read.
    scanFrom = BigInt(cache.scannedTo) + 1n;
    log(`borrower cache: ${borrowers.size} address(es) from block ${cache.scannedTo}; reading ${scanFrom}..${head} only`);
  }
  let chunk = Number(cacheSameChain && cache.chunkBlocks ? cache.chunkBlocks : START_CHUNK);
  let logsRead = 0;
  let requests = 0;
  let logHost = 'none';
  let callHost = headRead.host;
  if (scanFrom <= head) {
    for (let from = scanFrom; from <= head; ) {
      const to = from + BigInt(chunk) - 1n > head ? head : from + BigInt(chunk) - 1n;
      try {
        const result = await read(
          `eth_getLogs ${from}..${to}`,
          (client) => client.request({ method: 'eth_getLogs', params: [{ address: POOL, fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}`, topics: [BORROW_TOPIC] }] }),
          forHosts(LOG_HOSTS),
        );
        requests += 1;
        logHost = result.host;
        for (const entry of result.value) {
          if (!Array.isArray(entry.topics) || entry.topics.length < 3) {
            noteFailure(`Borrow log ${entry.transactionHash}:${entry.logIndex}`, new Error(`has ${entry.topics?.length ?? 0} topics, expected 3 or more`));
            continue;
          }
          if (String(entry.topics[0]).toLowerCase() !== BORROW_TOPIC) {
            noteFailure(`Borrow log ${entry.transactionHash}:${entry.logIndex}`, new Error(`topic 0 is ${entry.topics[0]}, not the Borrow signature`));
            continue;
          }
          borrowers.set(`0x${String(entry.topics[2]).slice(26)}`.toLowerCase(), true);
          logsRead += 1;
        }
        from = to + 1n;
        if (requests % 10 === 0) log(`logs: ${requests} request(s), ${logsRead} borrow(s), ${borrowers.size} address(es), chunk ${chunk}`);
      } catch (error) {
        if (chunk <= MIN_CHUNK) throw error;
        chunk = Math.max(MIN_CHUNK, Math.floor(chunk / 2));
        log(`getLogs refused at ${chunk * 2} blocks; trying ${chunk}`);
      }
    }
  }
  const addressList = [...borrowers.keys()].sort();
  log(`borrowers: ${addressList.length} unique onBehalfOf, ${logsRead} Borrow event(s) in this run`);

  // ---- 2. account data for each, batched, at one block ----
  const reuse = cacheSameChain && cache.headBlock === head.toString() && cache.rows !== undefined;
  let rows;
  if (reuse) {
    rows = cache.rows;
    log(`account data: reused ${Object.keys(rows).length} row(s) read at block ${head}`);
  } else {
    rows = {};
    for (let index = 0; index < addressList.length; index += MULTICALL_BATCH) {
      const batch = addressList.slice(index, index + MULTICALL_BATCH);
      const contracts = batch.map((address) => ({ address: POOL, abi: POOL_ABI, functionName: 'getUserAccountData', args: [address] }));
      try {
        const result = await read(`multicall ${index}..${index + batch.length}`, (client) => client.multicall({ contracts, allowFailure: true, blockNumber: head }));
        callHost = result.host;
        batch.forEach((address, offset) => {
          const hit = result.value[offset];
          if (hit.status !== 'success') {
            noteFailure(`getUserAccountData ${address}`, hit.error);
            return;
          }
          const [collateralBase, debtBase, , threshold, , healthFactor] = hit.result;
          rows[address] = {
            totalCollateralUsd: Number(collateralBase) / BASE_UNIT,
            totalDebtUsd: Number(debtBase) / BASE_UNIT,
            liquidationThresholdBps: Number(threshold),
            healthFactor: healthFactor === (2n ** 256n - 1n) ? null : Number((healthFactor * 1_000_000n) / HF_UNIT) / 1_000_000,
            block: head.toString(),
          };
        });
      } catch (error) {
        // Rung 2: one address at a time, so one bad address cannot lose the batch.
        console.error(`batch ${index} failed (${error instanceof Error ? error.message : String(error)}); reading ${batch.length} address(es) one by one`);
        for (const address of batch) {
          try {
            const one = await read(`getUserAccountData ${address}`, (client) => client.readContract({ address: POOL, abi: POOL_ABI, functionName: 'getUserAccountData', args: [address], blockNumber: head }));
            callHost = one.host;
            const [collateralBase, debtBase, , threshold, , healthFactor] = one.value;
            rows[address] = {
              totalCollateralUsd: Number(collateralBase) / BASE_UNIT,
              totalDebtUsd: Number(debtBase) / BASE_UNIT,
              liquidationThresholdBps: Number(threshold),
              healthFactor: healthFactor === (2n ** 256n - 1n) ? null : Number((healthFactor * 1_000_000n) / HF_UNIT) / 1_000_000,
              block: head.toString(),
            };
          } catch (single) {
            const message = single instanceof Error ? single.message : String(single);
            log(`FAILED getUserAccountData ${address} (single): ${message}`);
            failures.push({ what: `getUserAccountData ${address} (single)`, error: message });
          }
        }
      }
      if ((index / MULTICALL_BATCH) % 5 === 0) log(`account data: ${Math.min(index + batch.length, addressList.length)}/${addressList.length}`);
    }
  }

  // ---- 3. rank, band, total ----
  const withDebt = Object.entries(rows)
    .filter(([, row]) => row.totalDebtUsd > 0 && typeof row.healthFactor === 'number')
    .map(([address, row]) => ({ address, ...row }))
    .sort((a, b) => a.healthFactor - b.healthFactor);
  const band = (limit) => {
    const hit = withDebt.filter((row) => row.healthFactor < limit);
    return { count: hit.length, debtUsd: Number(hit.reduce((sum, row) => sum + row.totalDebtUsd, 0).toFixed(2)) };
  };
  const bands = { under100: band(1.0), under105: band(1.05), under110: band(1.1) };
  const readAt = new Date().toISOString();
  const scanMs = Date.now() - started;
  const top = withDebt.slice(0, 10);
  /** A dust position cannot pay for the gas its liquidation costs. */
  const real = withDebt.filter((row) => row.totalDebtUsd >= 1_000);
  const realTop = real.slice(0, 10);
  const liquidatable = real.filter((row) => row.healthFactor < 1);
  const nearest = real[0];

  const report = {
    chain: { name: TARGETS.chain, id: TARGETS.chainId },
    pool: POOL,
    readOnly: true,
    block: head.toString(),
    blockTime: new Date(Number(block.value.timestamp) * 1000).toISOString(),
    blockTimePt: formatLosAngelesPst(new Date(Number(block.value.timestamp) * 1000)),
    readAtPt: formatLosAngelesPst(readAt),
    rpcHost: callHost,
    logHost,
    readAt,
    windowDays: DAYS,
    window: { fromBlock: wantedFrom.toString(), toBlock: head.toString(), chunkBlocks: chunk, requests, scanFrom: scanFrom.toString() },
    scanMs,
    counts: {
      uniqueBorrowers: addressList.length,
      rowsRead: Object.keys(rows).length,
      withDebt: withDebt.length,
      failed: failures.length,
      reusedFromBlock: reuse ? head.toString() : null,
    },
    bands,
    realDebt: { thresholdUsd: 1_000, count: real.length, under100: liquidatable.length },
    rows: withDebt,
    failures,
  };
  writeJson(OUT, report);
  const watchRows = withDebt.filter((row) => row.totalDebtUsd >= WATCH_MIN_DEBT_USD && row.healthFactor < WATCH_MAX_HEALTH);
  writeJson(WATCHLIST, {
    chain: { name: TARGETS.chain, id: TARGETS.chainId },
    pool: POOL,
    readOnly: true,
    block: head.toString(),
    blockTime: report.blockTime,
    readAt,
    rule: { minDebtUsd: WATCH_MIN_DEBT_USD, maxHealthFactor: WATCH_MAX_HEALTH, note: `A fixed set for ${WATCH_COMMAND}. Rebuilt by npm run ${SCOUT_COMMAND}, never by the watch.` },
    accounts: watchRows.map((row) => ({
      address: row.address,
      healthFactor: row.healthFactor,
      totalDebtUsd: row.totalDebtUsd,
      totalCollateralUsd: row.totalCollateralUsd,
      liquidationThresholdBps: row.liquidationThresholdBps,
      block: row.block,
    })),
  });
  writeJson(CACHE, {
    chainId: TARGETS.chainId,
    pool: POOL,
    headBlock: head.toString(),
    scannedTo: head.toString(),
    chunkBlocks: chunk,
    readAt,
    borrowers: addressList,
    rows,
  });

  // ---- 4. the page a person reads ----
  const lines = [
    '# LIQUIDATION-SCOUT.md — where the first real dollar is',
    '',
    `Generated by \`npm run ${SCOUT_COMMAND}\` (\`scripts/liquidation-scout.mjs\`). It is a read-only`,
    `scan of Aave V3 on ${TARGETS.chain} using config/scout-targets.json. It holds no key, signs nothing and sends nothing.`,
    '',
    'Every address on this page is shortened (`0x440d93…86d771`): the keeper\'s address rule',
    'refuses a full address on a page that the spec does not know, and a borrower changes every',
    `run. The full 40-hex address of every row, and the pool, is in \`${OUT}\`.`,
    '',
    '## What it read',
    '',
    '| Item | Value |',
    '| --- | --- |',
    `| Pool | \`${short(POOL)}\` (full address in the JSON) |`,
    `| Block | ${head} (${new Date(Number(block.value.timestamp) * 1000).toISOString()} | ${formatLosAngelesPst(new Date(Number(block.value.timestamp) * 1000))}) |`,
    `| RPC host (account reads) | ${callHost} |`,
    `| RPC host (Borrow logs) | ${logHost} |`,
    `| Read at | ${readAt} | ${formatLosAngelesPst(readAt)} |`,
    `| Borrow window | ${DAYS} days, blocks ${wantedFrom}..${head}, ${chunk}-block chunks, ${requests} request(s)${scanFrom > wantedFrom ? ` read this run, blocks ${scanFrom}..${head}; the rest came from the cache` : ''} |`,
    `| Unique borrowers (Borrow, topic 2 = \`onBehalfOf\`) | ${addressList.length} |`,
    `| Account rows read | ${Object.keys(rows).length} |`,
    `| Addresses with debt > 0 | ${withDebt.length} |`,
    `| Addresses that failed to answer | ${failures.length} |`,
    `| Scan time | ${(scanMs / 1000).toFixed(1)} s |`,
    '',
    'A failed read is FAILED, never zero. Every failure is listed in the JSON under `failures`.',
    '',
    '## Bands',
    '',
    'The bands are cumulative: a row under 1.00 is also counted under 1.05 and 1.10.',
    '',
    '| Health factor | Addresses | Debt (USD) |',
    '| --- | --- | --- |',
    `| under 1.00 | ${bands.under100.count} | ${usd(bands.under100.debtUsd)} |`,
    `| under 1.05 | ${bands.under105.count} | ${usd(bands.under105.debtUsd)} |`,
    `| under 1.10 | ${bands.under110.count} | ${usd(bands.under110.debtUsd)} |`,
    '',
    '## The ten lowest health factors',
    '',
    '| # | Address | Health factor | Debt (USD) | Collateral (USD) | Liquidation threshold |',
    '| --- | --- | --- | --- | --- | --- |',
    ...top.map((row, index) => `| ${index + 1} | \`${short(row.address)}\` | ${row.healthFactor.toFixed(4)} | ${usd(row.totalDebtUsd)} | ${usd(row.totalCollateralUsd)} | ${row.liquidationThresholdBps} bps |`),
    '',
    '## Where the first dollar is',
    '',
    ...(liquidatable.length > 0
      ? [
        `${liquidatable.length} position(s) with debt of at least $1,000 sit under 1.00 at this block,`,
        `holding $${usd(liquidatable.reduce((sum, row) => sum + row.totalDebtUsd, 0))} of debt. That is the first dollar:`,
        'the lowest is the first row of the next table, and it can be liquidated now.',
      ]
      : [
        'No position with debt of at least $1,000 sits under 1.00 at this block. The nearest',
        `is \`${short(nearest.address)}\` at health factor ${nearest.healthFactor.toFixed(4)}, holding`,
        `$${usd(nearest.totalDebtUsd)} of debt: ${((nearest.healthFactor - 1) * 100).toFixed(2)}% above the line.`,
        'A liquidation only pays when one of these crosses 1.00, so this table is the watch list.',
      ]),
    '',
    'The lowest rows overall are dust: a debt of a few cents cannot pay for the gas of a',
    'liquidation. The table below drops every row under $1,000 of debt, which is the size that',
    'can pay for itself.',
    '',
    '| # | Address | Health factor | Debt (USD) | Collateral (USD) | Liquidation threshold |',
    '| --- | --- | --- | --- | --- | --- |',
    ...realTop.map((row, index) => `| ${index + 1} | \`${short(row.address)}\` | ${row.healthFactor.toFixed(4)} | ${usd(row.totalDebtUsd)} | ${usd(row.totalCollateralUsd)} | ${row.liquidationThresholdBps} bps |`),
    '',
    '## How to run it again',
    '',
    '```bash',
    `npm run ${SCOUT_COMMAND}`,
    `npm run ${SCOUT_COMMAND} -- --days 7`,
    '```',
    '',
    'A re-run at the same block re-reads nothing: both files are reused. A re-run at a new block',
    'extends the Borrow scan from the cached block only, then re-reads the account data, because',
    'interest moves every health factor every block, so a row is only true at the block it was read.',
    'If the host refuses a 30-day scan, the script halves the chunk and says which size it used;',
    '`--days 7` is the smaller window, and the table above names the window it actually read.',
    '',
  ];
  mkdirSync(dirname(join(ROOT, DOC)), { recursive: true });
  writeFileSync(join(ROOT, DOC), `${lines.join('\n')}\n`);

  console.log(`scout: ${addressList.length} borrowers, ${withDebt.length} with debt, under 1.00: ${bands.under100.count}, under 1.05: ${bands.under105.count}, under 1.10: ${bands.under110.count}, failed ${failures.length}, ${(scanMs / 1000).toFixed(1)}s`);
  console.log(`wrote ${OUT} and ${DOC}`);
  for (const row of top.slice(0, 10)) console.log(`${row.address} hf ${row.healthFactor.toFixed(4)} debt $${row.totalDebtUsd.toFixed(2)}`);
  console.log(`debt >= $1,000: ${real.length}, under 1.00: ${liquidatable.length}, nearest ${nearest.address} hf ${nearest.healthFactor.toFixed(4)} debt $${nearest.totalDebtUsd.toFixed(2)}`);
  console.log(`watchlist: ${watchRows.length} account(s) with debt >= $${WATCH_MIN_DEBT_USD.toLocaleString('en-US')} and health under ${WATCH_MAX_HEALTH}`);
  if (failures.length > 0) process.exitCode = 1;
}

await main();

