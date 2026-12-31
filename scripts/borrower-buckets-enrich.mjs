#!/usr/bin/env node
// PURPOSE: Operator script that runs borrower buckets enrich for aave-keeper-base.
/**
 * borrower-buckets:enrich — read-only Aave V3 mainnet enrichment at the scan
 * current block B1 for the 91,750 committed borrowers.
 *
 * Reads the Pool reserve list, reserve configurations, Aave oracle prices and
 * sources, Chainlink source status, eMode category data, the governance log
 * window on PoolConfigurator, and for every account in buckets A, B or C:
 * getUserConfiguration, getUserEMode and getUserReserveData for the reserves in
 * its collateral or borrowing bitmap.
 *
 * Every read is pinned at block B1 from state/borrowers-buckets/scan-checkpoint.json.
 * Requests rotate over four hosts, are paced, and back off on the first limit
 * answer. Every step is checkpointed under state/borrowers-buckets/.
 * A failed read is recorded FAILED and never as zero. No key, no signing, no send.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { createPublicClient, decodeFunctionResult, encodeFunctionData, http, parseAbi, toBytes, keccak256 } from 'viem';
import { mainnet } from 'viem/chains';
import { backoffMs, isLimitError } from '../src/watch-near-core.mjs';
import { formatLosAngelesPst } from './borrower-buckets-lib.mjs';

const ROOT = process.cwd();
const LIST_GZ = 'data/discovery/aave-history-borrowers-2026-12-23.txt.gz';
const EXPECTED_DIGEST = '0x2303e8c056ff0e9abcac345f945bb98bad922f126a26cb8ca72374ed350ab388';
const POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2';
const ORACLE = '0x54586bE62E3c3580375aE3723C145253060Ca0C2';
const DATA_PROVIDER = '0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD';
const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';
const HOSTS = [
  'https://mainnet.gateway.tenderly.co',
  'https://eth.drpc.org',
  'https://eth-mainnet.public.blastapi.io',
  'https://ethereum-rpc.publicnode.com',
];
const BUCKET_A_MAX_HF = 10n ** 18n;
const SCAN_CHECKPOINT = 'state/borrowers-buckets/scan-checkpoint.json';
const ENRICH_CHECKPOINT = 'state/borrowers-buckets/enrich-checkpoint.json';
const BATCH_CALLS = 350;

const POOL_ABI = parseAbi([
  'function getReservesList() view returns (address[])',
  'function getConfiguration(address asset) view returns (uint256 data)',
  'function getUserConfiguration(address user) view returns (uint256 data)',
  'function getUserEMode(address user) view returns (uint256)',
  'function getEModeCategoryData(uint8 id) view returns (uint16 ltv, uint16 liquidationThreshold, uint16 liquidationBonus, address priceSource, string label)',
]);
const ORACLE_ABI = parseAbi([
  'function getAssetPrice(address asset) view returns (uint256)',
  'function getSourceOfAsset(address asset) view returns (address)',
]);
const DP_ABI = parseAbi([
  'function getUserReserveData(address asset, address user) view returns (uint256 currentATokenBalance, uint256 currentStableDebt, uint256 currentVariableDebt, uint256 principalStableDebt, uint256 scaledVariableDebt, uint256 stableBorrowRate, uint256 liquidityRate, uint40 stableRateLastUpdated, bool usageAsCollateralEnabled)',
]);
const ERC20_ABI = parseAbi(['function symbol() view returns (string)', 'function decimals() view returns (uint8)']);
const CHAINLINK_ABI = parseAbi([
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
  'function decimals() view returns (uint8)',
]);
const MULTICALL_ABI = parseAbi([
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
]);
const PROVIDER = '0x2f39d218133AFaB8F2B819B1066c7E434Ad94E9e';
const PROVIDER_ABI = parseAbi(['function getPoolConfigurator() view returns (address)']);
const GOV_TOPICS = [
  'CollateralConfigurationChanged(address,uint256,uint256,uint256)',
  'LiquidationProtocolFeeChanged(address,uint256,uint256)',
  'ReserveFrozen(address,bool)',
  'ReservePaused(address,bool)',
  'EModeCategoryAdded(uint8,uint256,uint256,uint256,address,string)',
  'AssetCollateralInEModeChanged(address,uint8,bool)',
  'AssetBorrowableInEModeChanged(address,uint8,bool)',
  'ReserveActive(address,bool)',
  'ReserveBorrowing(address,bool)',
  'BorrowCapChanged(address,uint256,uint256)',
  'SupplyCapChanged(address,uint256,uint256)',
  'DebtCeilingChanged(address,uint256,uint256)',
  'SiloedBorrowingChanged(address,bool)',
];
const AFFECTING = new Set([
  'CollateralConfigurationChanged',
  'LiquidationProtocolFeeChanged',
  'ReserveFrozen',
  'ReservePaused',
  'EModeCategoryAdded',
  'AssetCollateralInEModeChanged',
  'AssetBorrowableInEModeChanged',
  'ReserveActive',
]);
const GOV_LOOKBACK_BLOCKS = 7200;

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const errorMessage = (error) => (error instanceof Error ? error.message : String(error));
function shortError(error) {
  const text = errorMessage(error).replace(/Request body:[\s\S]*/i, '').replace(/\s+/g, ' ').trim();
  return text.length > 240 ? `${text.slice(0, 240)}...` : text;
}

const clients = HOSTS.map((host) => ({
  host,
  client: createPublicClient({ chain: mainnet, transport: http(host, { timeout: 30_000, retryCount: 0 }) }),
  intervalMs: 120,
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

async function rpcCall(method, params, label) {
  let last = { host: 'none', error: 'not tried' };
  const maxAttempts = clients.length * 4;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const entry = await acquireHost();
    try {
      const value = await entry.client.request({ method, params });
      entry.ok += 1;
      entry.failures = 0;
      return { ok: true, value, host: entry.host };
    } catch (error) {
      const full = errorMessage(error);
      last = { host: entry.host, error: shortError(error) };
      if (isLimitError(full)) {
        const next = HOSTS[(HOSTS.indexOf(entry.host) + 1) % HOSTS.length];
        console.error(`LIMIT host=${entry.host} error=${last.error}; switching to host=${next}`);
        hostSwitches.push({ what: label, from: entry.host, to: next, error: last.error, at: new Date().toISOString() });
      }
      entry.failures += 1;
      const cooldownMs = Math.min(30_000, 3_000 * 2 ** Math.min(4, entry.failures - 1));
      entry.cooldownUntil = Date.now() + cooldownMs;
      console.error(`${label} host=${entry.host} error=${last.error} (cooldown ${cooldownMs} ms)`);
      await sleep(backoffMs(attempt));
    }
  }
  return { ok: false, host: last.host, error: last.error };
}

function encodeCall(target, abi, functionName, args = []) {
  return { target, callData: encodeFunctionData({ abi, functionName, args }) };
}

async function multiCall(blockNumber, calls, label) {
  const data = encodeFunctionData({ abi: MULTICALL_ABI, functionName: 'aggregate3', args: [calls.map((call) => ({ target: call.target, allowFailure: true, callData: call.callData }))] });
  const run = await rpcCall('eth_call', [{ to: MULTICALL3, data }, `0x${blockNumber.toString(16)}`], label);
  if (!run.ok) return { ok: false, host: run.host, error: run.error };
  try {
    const aggregate = decodeFunctionResult({ abi: MULTICALL_ABI, functionName: 'aggregate3', data: run.value });
    if (!Array.isArray(aggregate) || aggregate.length !== calls.length) {
      throw new Error(`Multicall3 returned ${Array.isArray(aggregate) ? aggregate.length : 'non-array'} result(s) for ${calls.length} call(s)`);
    }
    return { ok: true, host: run.host, results: aggregate };
  } catch (error) {
    return { ok: false, host: run.host, error: shortError(error) };
  }
}

function checkpointWrite(path, state) {
  const full = join(ROOT, path);
  mkdirSync(dirname(full), { recursive: true });
  const tmp = `${full}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(state)}\n`);
  renameSync(tmp, full);
}

function loadScan() {
  const cp = JSON.parse(readFileSync(join(ROOT, SCAN_CHECKPOINT), 'utf8'));
  if (cp.digest !== EXPECTED_DIGEST) throw new Error('FAILED scan checkpoint digest mismatch');
  const raw = gunzipSync(readFileSync(join(ROOT, LIST_GZ))).toString('utf8');
  const addrs = [...new Set(raw.split('\n').map((line) => line.trim().toLowerCase()).filter((line) => line !== ''))].sort();
  if (addrs.length !== cp.count) throw new Error(`FAILED borrower count ${addrs.length} vs checkpoint ${cp.count}`);
  const digest = `0x${createHash('sha256').update(addrs.join('\n')).digest('hex')}`;
  if (digest !== EXPECTED_DIGEST) throw new Error(`FAILED borrower digest ${digest}`);
  const BATCH = 250;
  const rows = (pass) => {
    const done = cp.passes[String(pass)].done;
    const out = {};
    for (const [key, entry] of Object.entries(done)) {
      const start = Number(key) * BATCH;
      entry.rows.forEach((row, offset) => {
        out[addrs[start + offset]] = row;
      });
    }
    return out;
  };
  return { cp, addrs, r0: rows(0), r1: rows(1) };
}

function bucketOf(scan, address) {
  const a0 = scan.r0[address];
  const a1 = scan.r1[address];
  if (!a0 || !a1 || a0.ok !== true || a1.ok !== true) return 'FAILED';
  const debt = BigInt(a1.d);
  const h1 = BigInt(a1.h);
  const h0 = BigInt(a0.h);
  if (debt === 0n) return 'D_zero_debt';
  if (h1 < BUCKET_A_MAX_HF) return 'A';
  if (h0 <= h1) return 'D_flat_or_rising';
  const etaHours = Number(h1 - BUCKET_A_MAX_HF) / Number(h0 - h1);
  if (etaHours <= 168) return 'B7';
  if (etaHours <= 720) return 'B30';
  return 'C';
}

function decodeUint(entry, abi, functionName) {
  if (!entry || entry.success !== true) return null;
  try {
    return decodeFunctionResult({ abi, functionName, data: entry.returnData });
  // strict: a decode failure returns null; callers print it as a missing value in the summary counts
  } catch {
    return null;
  }
}

async function main() {
  const scan = loadScan();
  const blockNumber = scan.cp.b1.number;
  const blockHash = scan.cp.b1.hash;
  const blockTs = scan.cp.b1.timestamp;
  const scanReadAt = scan.cp.completedAtUtc ?? new Date().toISOString();
  console.log(`borrower-buckets:enrich: pinned block B1=${blockNumber} (${blockHash}) ts=${blockTs}`);

  const accounts = scan.addrs.filter((address) => bucketOf(scan, address) !== 'D_zero_debt' && bucketOf(scan, address) !== 'D_flat_or_rising' && bucketOf(scan, address) !== 'FAILED');
  const buckets = {};
  for (const address of accounts) {
    const b = bucketOf(scan, address);
    buckets[b] = (buckets[b] ?? 0) + 1;
  }
  console.log(`borrower-buckets:enrich: ${accounts.length} accounts in A/B/C candidates: ${JSON.stringify(buckets)}`);

  let state = existsSync(join(ROOT, ENRICH_CHECKPOINT)) ? JSON.parse(readFileSync(join(ROOT, ENRICH_CHECKPOINT), 'utf8')) : null;
  if (state === null || state.block !== blockNumber || state.digest !== EXPECTED_DIGEST) {
    state = {
      schema: 'borrower-buckets-enrich/v1',
      digest: EXPECTED_DIGEST,
      block: blockNumber,
      blockHash,
      blockTimestamp: blockTs,
      readAtUtc: new Date().toISOString(),
      scans: { scanReadAt, bucketCounts: buckets, accountCount: accounts.length },
      globals: {},
      accounts: {},
      reserveData: {},
      failures: [],
      hostSwitches: [],
    };
  }

  // ---- globals ----
  if (!state.globals.reserves) {
    const run = await rpcCall('eth_call', [{ to: POOL, data: encodeFunctionData({ abi: POOL_ABI, functionName: 'getReservesList' }) }, `0x${blockNumber.toString(16)}`], 'getReservesList');
    if (!run.ok) throw new Error(`FAILED getReservesList: ${run.error}`);
    const reserves = decodeFunctionResult({ abi: POOL_ABI, functionName: 'getReservesList', data: run.value });
    const calls = [];
    const meta = [];
    for (const asset of reserves) {
      calls.push(encodeCall(POOL, POOL_ABI, 'getConfiguration', [asset]));
      calls.push(encodeCall(ORACLE, ORACLE_ABI, 'getAssetPrice', [asset]));
      calls.push(encodeCall(ORACLE, ORACLE_ABI, 'getSourceOfAsset', [asset]));
      calls.push(encodeCall(asset, ERC20_ABI, 'symbol'));
      calls.push(encodeCall(asset, ERC20_ABI, 'decimals'));
      for (let i = 0; i < 5; i += 1) meta.push({ asset, kind: i });
    }
    const res = await multiCall(blockNumber, calls, 'reserve globals');
    if (!res.ok) throw new Error(`FAILED reserve globals: ${res.error}`);
    const rows = [];
    let cursor = 0;
    for (const asset of reserves) {
      const conf = decodeUint(res.results[cursor++], POOL_ABI, 'getConfiguration');
      const price = decodeUint(res.results[cursor++], ORACLE_ABI, 'getAssetPrice');
      const source = decodeUint(res.results[cursor++], ORACLE_ABI, 'getSourceOfAsset');
      const symbol = decodeUint(res.results[cursor++], ERC20_ABI, 'symbol');
      const decimals = decodeUint(res.results[cursor++], ERC20_ABI, 'decimals');
      rows.push({
        asset,
        symbol: typeof symbol === 'string' ? symbol : null,
        decimals: typeof decimals === 'number' ? decimals : null,
        configRaw: conf === null ? null : conf.toString(),
        price8: price === null ? null : price.toString(),
        source: typeof source === 'string' ? source : null,
      });
    }
    state.globals.reserves = rows;
    state.globals.reserveHost = res.host;
    checkpointWrite(ENRICH_CHECKPOINT, state);
    console.log(`reserves: ${rows.length} rows, missing config ${rows.filter((r) => r.configRaw === null).length}, missing price ${rows.filter((r) => r.price8 === null).length}, missing symbol ${rows.filter((r) => r.symbol === null).length}`);
  } else {
    console.log(`reserves: loaded ${state.globals.reserves.length} from checkpoint`);
  }

  if (!state.globals.blocks) {
    const run = await rpcCall('eth_getBlockByNumber', [`0x${blockNumber.toString(16)}`, false], 'getBlockByNumber');
    if (!run.ok) throw new Error(`FAILED block read: ${run.error}`);
    state.globals.block = { number: blockNumber, hash: run.value.hash, timestamp: Number(BigInt(run.value.timestamp)), host: run.host };
    // PoolConfigurator address.
    const pcRun = await rpcCall('eth_call', [{ to: PROVIDER, data: encodeFunctionData({ abi: PROVIDER_ABI, functionName: 'getPoolConfigurator' }) }, `0x${blockNumber.toString(16)}`], 'getPoolConfigurator');
    if (!pcRun.ok) throw new Error(`FAILED getPoolConfigurator: ${pcRun.error}`);
    state.globals.poolConfigurator = decodeFunctionResult({ abi: PROVIDER_ABI, functionName: 'getPoolConfigurator', data: pcRun.value });
    state.globals.blocks = true;
    checkpointWrite(ENRICH_CHECKPOINT, state);
  }

  // eMode categories 0..45
  if (!state.globals.emodes) {
    const calls = [];
    for (let id = 0; id <= 45; id += 1) calls.push(encodeCall(POOL, POOL_ABI, 'getEModeCategoryData', [id]));
    const res = await multiCall(blockNumber, calls, 'eMode categories');
    if (!res.ok) throw new Error(`FAILED eMode categories: ${res.error}`);
    const emodes = {};
    res.results.forEach((entry, id) => {
      const decoded = decodeUint(entry, POOL_ABI, 'getEModeCategoryData');
      if (decoded !== null) {
        // The Pool returns the EModeCategory struct with a leading offset word (32), so the
        // flat decode lands on [32, ltv, liquidationThreshold, liquidationBonus, priceSource, label].
        emodes[String(id)] = { ltv: Number(decoded[1]), liquidationThreshold: Number(decoded[2]), liquidationBonus: Number(BigInt(decoded[3])) };
      }
    });
    state.globals.emodes = emodes;
    state.globals.emodeHost = res.host;
    checkpointWrite(ENRICH_CHECKPOINT, state);
    console.log(`emode categories read: ${Object.keys(emodes).length}`);
  }

  // Chainlink source reads (unique sources).
  if (!state.globals.feeds) {
    const sources = [...new Set(state.globals.reserves.map((row) => row.source).filter((s) => typeof s === 'string'))];
    const calls = [];
    for (const source of sources) {
      calls.push(encodeCall(source, CHAINLINK_ABI, 'latestRoundData'));
      calls.push(encodeCall(source, CHAINLINK_ABI, 'decimals'));
    }
    const res = await multiCall(blockNumber, calls, 'chainlink sources');
    if (!res.ok) throw new Error(`FAILED chainlink sources: ${res.error}`);
    const feeds = {};
    sources.forEach((source, index) => {
      const round = decodeUint(res.results[index * 2], CHAINLINK_ABI, 'latestRoundData');
      const decimals = decodeUint(res.results[index * 2 + 1], CHAINLINK_ABI, 'decimals');
      feeds[source.toLowerCase()] = {
        source,
        readOk: round !== null,
        roundId: round === null ? null : round[0].toString(),
        answer: round === null ? null : round[1].toString(),
        updatedAt: round === null ? null : round[3].toString(),
        decimals: typeof decimals === 'number' ? decimals : null,
        error: round === null ? 'latestRoundData revert or decode failure' : null,
      };
    });
    state.globals.feeds = feeds;
    state.globals.feedHost = res.host;
    state.globals.feedReadAtUtc = new Date().toISOString();
    checkpointWrite(ENRICH_CHECKPOINT, state);
    console.log(`chainlink sources read: ${Object.keys(feeds).length}, ok ${Object.values(feeds).filter((f) => f.readOk).length}`);
  }

  // Governance logs over the lookback window.
  if (!state.globals.governance) {
    const topicMap = new Map(GOV_TOPICS.map((sig) => [keccak256(toBytes(sig)), sig.split('(')[0]]));
    const topics = [...topicMap.keys()];
    const fromBlock = blockNumber - GOV_LOOKBACK_BLOCKS + 1;
    const events = [];
    const chunkFailures = [];
    for (let start = fromBlock; start <= blockNumber; start += 500) {
      const end = Math.min(blockNumber, start + 499);
      const run = await rpcCall('eth_getLogs', [{ address: state.globals.poolConfigurator, fromBlock: `0x${start.toString(16)}`, toBlock: `0x${end.toString(16)}`, topics: [topics] }], `gov logs ${start}-${end}`);
      if (!run.ok) {
        chunkFailures.push({ fromBlock: start, toBlock: end, error: run.error, host: run.host });
        continue;
      }
      for (const log of run.value) {
        const name = topicMap.get(log.topics[0]);
        events.push({
          name,
          asset: log.topics[1] ?? null,
          txHash: log.transactionHash,
          block: Number(BigInt(log.blockNumber)),
          topics: log.topics,
          data: log.data,
        });
      }
    }
    state.globals.governance = {
      lookbackBlocks: GOV_LOOKBACK_BLOCKS,
      fromBlock,
      toBlock: blockNumber,
      events,
      chunkFailures,
      affecting: events.filter((event) => AFFECTING.has(event.name)),
    };
    checkpointWrite(ENRICH_CHECKPOINT, state);
    console.log(`governance logs: ${events.length} events, ${chunkFailures.length} failed chunks, affecting ${state.globals.governance.affecting.length}`);
  }

  // ---- account user configuration + eMode ----
  const acctDone = state.accounts;
  const pendingConfigs = accounts.filter((address) => acctDone[address] === undefined);
  for (let start = 0; start < pendingConfigs.length; start += BATCH_CALLS) {
    const slice = pendingConfigs.slice(start, start + BATCH_CALLS);
    const calls = [];
    for (const address of slice) {
      calls.push(encodeCall(POOL, POOL_ABI, 'getUserConfiguration', [address]));
      calls.push(encodeCall(POOL, POOL_ABI, 'getUserEMode', [address]));
    }
    const res = await multiCall(blockNumber, calls, `account configs ${start}..${start + slice.length}`);
    if (!res.ok) {
      state.failures.push({ phase: 'accountConfig', start, count: slice.length, error: res.error });
      checkpointWrite(ENRICH_CHECKPOINT, state);
      continue;
    }
    slice.forEach((address, index) => {
      const cfg = decodeUint(res.results[index * 2], POOL_ABI, 'getUserConfiguration');
      const emode = decodeUint(res.results[index * 2 + 1], POOL_ABI, 'getUserEMode');
      if (cfg === null || emode === null) {
        state.accounts[address] = { ok: false, error: 'getUserConfiguration or getUserEMode failed' };
        state.failures.push({ phase: 'accountConfig', address, error: 'decode/entry failure' });
        return;
      }
      state.accounts[address] = { ok: true, config: cfg.toString(), emode: Number(emode), host: res.host };
    });
    if ((start / BATCH_CALLS) % 5 === 0) checkpointWrite(ENRICH_CHECKPOINT, state);
  }
  checkpointWrite(ENRICH_CHECKPOINT, state);
  const configOk = Object.values(state.accounts).filter((entry) => entry.ok === true).length;
  console.log(`account configs: ${configOk}/${accounts.length} ok, ${state.failures.filter((f) => f.phase === 'accountConfig').length} failures`);

  // ---- reserve balances for bitmap reserves ----
  const reserveDone = state.reserveData;
  const calls = [];
  const callMeta = [];
  for (const address of accounts) {
    const info = state.accounts[address];
    if (!info || info.ok !== true) continue;
    const config = BigInt(info.config);
    const indices = [];
    for (let i = 0; i < 128; i += 1) {
      if (((config >> BigInt(2 * i)) & 3n) !== 0n) indices.push(i);
    }
    for (const i of indices) {
      const asset = state.globals.reserves[i]?.asset;
      if (!asset) continue;
      const key = `${address.toLowerCase()}:${i}`;
      if (reserveDone[key] !== undefined) continue;
      calls.push(encodeCall(DATA_PROVIDER, DP_ABI, 'getUserReserveData', [asset, address]));
      callMeta.push({ address: address.toLowerCase(), index: i, asset, key });
    }
  }
  console.log(`reserve balance calls needed: ${calls.length}`);
  for (let start = 0; start < calls.length; start += BATCH_CALLS) {
    const slice = calls.slice(start, start + BATCH_CALLS);
    const metaSlice = callMeta.slice(start, start + BATCH_CALLS);
    const res = await multiCall(blockNumber, slice, `reserve data ${start}..${start + slice.length}`);
    if (!res.ok) {
      state.failures.push({ phase: 'reserveData', start, count: slice.length, error: res.error });
      checkpointWrite(ENRICH_CHECKPOINT, state);
      continue;
    }
    metaSlice.forEach((meta, index) => {
      const row = decodeUint(res.results[index], DP_ABI, 'getUserReserveData');
      if (row === null) {
        state.reserveData[meta.key] = { ok: false, error: 'getUserReserveData failed' };
        return;
      }
      state.reserveData[meta.key] = {
        ok: true,
        aToken: row[0].toString(),
        stableDebt: row[1].toString(),
        variableDebt: row[2].toString(),
        usageAsCollateral: row[8],
        host: res.host,
      };
    });
    if ((start / BATCH_CALLS) % 10 === 0) checkpointWrite(ENRICH_CHECKPOINT, state);
  }
  state.hostSwitches = [...(state.hostSwitches ?? []), ...hostSwitches];
  const nowIso = new Date().toISOString();
  state.completedAtUtc = nowIso;
  checkpointWrite(ENRICH_CHECKPOINT, state);
  const reserveFailed = Object.values(state.reserveData).filter((entry) => entry.ok !== true).length;
  console.log(`borrower-buckets:enrich: done at ${nowIso} (${formatLosAngelesPst(nowIso)}); accounts config ok ${configOk}; reserve rows ${Object.keys(state.reserveData).length} (${reserveFailed} failed); host switches ${hostSwitches.length}`);
  process.exitCode = reserveFailed === 0 && state.failures.length === 0 ? 0 : 1;
}

main().catch((error) => {
  console.error(`borrower-buckets:enrich FAILED: ${shortError(error)}`);
  process.exitCode = 1;
});
