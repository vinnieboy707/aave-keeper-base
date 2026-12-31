#!/usr/bin/env node
// PURPOSE: Operator script that runs liquidation watch for aave-keeper-base.
/**
 * watch:mainnet — the few accounts that could actually pay.
 *
 * Read only: no key, no signing, no send. It reads the fixed set in
 * `data/liquidation-scout/watchlist.json` (every borrower with debt of at least
 * $100,000 and health under 1.10 at the last scout run), calls
 * `getUserAccountData` for each one at the head block, and prints only the
 * accounts at or under health factor 1.02, lowest first.
 *
 * It prints nothing when there is nothing to say, so a quiet run leaves an empty
 * screen and exit code 0. A failed read is printed as FAILED and exits 1: it is
 * never reported as a healthy account and never as a zero.
 *
 * The watch does not rebuild the list. `npm run scout:mainnet` writes
 * `watchlist.json`; this script only reads it, so the set it checks is fixed and
 * a run is a few multicalls, not a log scan.
 *
 * Output: `jobs/watch-mainnet/last.json` is the one canonical watch output, written
 * through `src/watch-output.mjs`. Every reader resolves that same path. A run
 * with any failed read exits 1 and leaves the last clean output untouched.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createPublicClient, http, parseAbi } from 'viem';
import { arbitrum, base, mainnet } from 'viem/chains';
import { WATCH_OUTPUT_PATH, WATCH_OUTPUT_SCHEMA, writeWatchOutput } from '../src/watch-output.mjs';
import { heldAssetsFromReserveData, classifyFeed, readChainlinkDirectory } from '../src/mainnet-oracle.mjs';
import { assertScoutChain, evmScoutTargets, requireConfirmed } from '../src/scout-targets.mjs';

function arg(name, fallback) {
  const hit = process.argv.find((value) => value.startsWith(`--${name}=`));
  if (hit !== undefined) return hit.slice(name.length + 3);
  const index = process.argv.indexOf(`--${name}`);
  if (index !== -1 && process.argv[index + 1] !== undefined && !process.argv[index + 1].startsWith('--')) {
    return process.argv[index + 1];
  }
  return fallback;
}

/**
 * Every place this watch reads comes from config/scout-targets.json for the
 * selected chain. `--chain` is ethereum (default), base or arbitrum; solana has
 * its own scanner and no Aave V3 Pool.
 */
const EVM_CHAINS = {
  ethereum: { id: 1, viem: mainnet },
  base: { id: 8453, viem: base },
  arbitrum: { id: 42161, viem: arbitrum },
};
const CHAIN_NAME = arg('chain', 'ethereum');
if (CHAIN_NAME === 'solana') {
  throw new Error('watch: solana is not an EVM Aave V3 chain; use the Solana venue scanner and config/scout-targets.json solana entry');
}
const SELECTED = EVM_CHAINS[CHAIN_NAME];
if (SELECTED === undefined) {
  throw new Error(`watch: unknown --chain ${CHAIN_NAME}; expected ethereum, base, arbitrum or solana`);
}
const TARGETS = evmScoutTargets(SELECTED.id);
const VIEM_CHAIN = SELECTED.viem;
const POOL = requireConfirmed(TARGETS.lending.pool, 'lending.pool', TARGETS.chain).address;
const ORACLE = requireConfirmed(TARGETS.lending.oracle, 'lending.oracle', TARGETS.chain).address;
const DATA_PROVIDER = requireConfirmed(TARGETS.lending.dataProvider, 'lending.dataProvider', TARGETS.chain).address;
const HOSTS = TARGETS.rpc.callHosts;
const LEGACY = TARGETS.chain === 'ethereum';
const SCOUT_COMMAND = `scout:${LEGACY ? 'mainnet' : TARGETS.chain}`;
const WATCHLIST = join('data', 'liquidation-scout', LEGACY ? 'watchlist.json' : `watchlist-${TARGETS.chain}.json`);
const OUTPUT_PATH = LEGACY ? WATCH_OUTPUT_PATH : join('jobs', `watch-${TARGETS.chain}`, 'last.json');
const OUTPUT_SCHEMA = LEGACY ? WATCH_OUTPUT_SCHEMA : `watch-${TARGETS.chain}/v1`;
const SOURCE_ABI = parseAbi(['function getSourceOfAsset(address asset) view returns (address)']);
const AAVE_PRICE_ABI = parseAbi(['function getAssetPrice(address asset) view returns (uint256)']);
const RESERVES_ABI = parseAbi(['function getReservesList() view returns (address[])']);
const USER_RESERVE_ABI = parseAbi(['function getUserReserveData(address asset, address user) view returns (uint256 currentATokenBalance, uint256 currentStableDebt, uint256 currentVariableDebt, uint256 principalStableDebt, uint256 scaledVariableDebt, uint256 stableBorrowRate, uint256 liquidityRate, uint40 stableRateLastUpdated, bool usageAsCollateralEnabled)']);
const CHAINLINK_ABI = parseAbi(['function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)', 'function decimals() view returns (uint8)']);
/** Aave base currency is USD with 8 decimals; health factor is 1e18-scaled. */
const BASE_UNIT = 100_000_000;
const HF_UNIT = 1_000_000_000_000_000_000n;
const MULTICALL_BATCH = 200;
const ALERT_AT = 1.02;

const POOL_ABI = parseAbi([
  'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)',
]);
const usd = (value) => value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const healthOf = (raw) => (raw === 2n ** 256n - 1n ? null : Number((raw * 1_000_000n) / HF_UNIT) / 1_000_000);

function readWatchlist() {
  let raw;
  try {
    raw = readFileSync(WATCHLIST, 'utf8');
  } catch (error) {
    console.error(`FAILED reading ${WATCHLIST}: ${error instanceof Error ? error.message : String(error)} — run \`npm run ${SCOUT_COMMAND}\` first`);
    process.exit(2);
  }
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed.accounts)) {
    console.error(`FAILED ${WATCHLIST} holds no accounts array — run \`npm run ${SCOUT_COMMAND}\``);
    process.exit(2);
  }
  return parsed;
}

const watchlist = readWatchlist();
if (watchlist.pool?.toLowerCase() !== POOL.toLowerCase()) {
  console.error(`FAILED ${WATCHLIST} was built for pool ${String(watchlist.pool)}, not ${POOL}`);
  process.exit(2);
}
if (watchlist.chain?.id !== undefined && watchlist.chain.id !== TARGETS.chainId) {
  console.error(`FAILED ${WATCHLIST} was built for chain ${String(watchlist.chain.id)}, not ${TARGETS.chainId} (${TARGETS.chain})`);
  process.exit(2);
}
if (watchlist.accounts.length === 0) {
  console.error(`watch: the list is empty (${WATCHLIST}); nothing to check`);
  process.exit(0);
}

const clients = HOSTS.map((host) => ({ host, client: createPublicClient({ chain: VIEM_CHAIN, transport: http(host, { timeout: 20_000, retryCount: 1 }) }) }));

/** The same call on the first host that answers, then the other host once. */
async function read(what, call) {
  let last;
  for (const entry of clients) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return { value: await call(entry.client), host: entry.host };
      } catch (error) {
        last = error;
        if (attempt === 0) await new Promise((done) => setTimeout(done, 1_000));
      }
    }
  }
  const message = last instanceof Error ? last.message : String(last);
  throw new Error(`${what}: ${message}`);
}

const started = Date.now();
const chainRead = await read('eth_chainId', (client) => client.getChainId());
assertScoutChain(TARGETS, chainRead.value);
const headRead = await read('eth_blockNumber', (client) => client.getBlockNumber());
const head = headRead.value;
const readAt = new Date().toISOString();
const accounts = [];
const zeroDebtAddresses = [];
const failures = [];

for (let index = 0; index < watchlist.accounts.length; index += MULTICALL_BATCH) {
  const batch = watchlist.accounts.slice(index, index + MULTICALL_BATCH);
  const contracts = batch.map((account) => ({ address: POOL, abi: POOL_ABI, functionName: 'getUserAccountData', args: [account.address] }));
  let results;
  try {
    const run = await read(`multicall ${index}..${index + batch.length}`, (client) => client.multicall({ contracts, allowFailure: true, blockNumber: head }));
    results = run.value;
  } catch (error) {
    console.error(`FAILED batch ${index}: ${error instanceof Error ? error.message : String(error)}`);
    for (const account of batch) failures.push({ address: account.address, error: 'batch read failed' });
    continue;
  }
  results.forEach((hit, offset) => {
    const account = batch[offset];
    if (hit.status !== 'success') {
      const message = hit.error instanceof Error ? hit.error.message : String(hit.error);
      console.error(`FAILED ${account.address}: ${message}`);
      failures.push({ address: account.address, error: message });
      return;
    }
    const [collateralBase, debtBase, , threshold, , rawHealth] = hit.result;
    const debtUsd = Number(debtBase) / BASE_UNIT;
    if (debtUsd === 0) {
      zeroDebtAddresses.push(account.address);
      return;
    }
    const healthFactor = healthOf(rawHealth);
    if (healthFactor === null) {
      const message = 'healthFactor is null with debt > 0';
      console.error(`FAILED ${account.address}: ${message}`);
      failures.push({ address: account.address, error: message });
      return;
    }
    accounts.push({
      address: account.address,
      healthFactor,
      totalDebtUsd: debtUsd,
      totalCollateralUsd: Number(collateralBase) / BASE_UNIT,
      liquidationThresholdBps: Number(threshold),
      block: head.toString(),
      hot: healthFactor <= ALERT_AT,
      belowOne: healthFactor <= 1,
    });
  });
}

// Read-only Chainlink oracle indicator for the held assets of the watched accounts.
const nowSeconds = Math.floor(Date.now() / 1000);
let reserves = [];
try {
  const reserveRead = await read('getReservesList', (client) => client.readContract({ address: POOL, abi: RESERVES_ABI, functionName: 'getReservesList' }));
  reserves = reserveRead.value;
} catch (error) {
  console.error(`FAILED getReservesList: ${error instanceof Error ? error.message : String(error)}`);
}
const accountAssets = new Map();
for (const account of watchlist.accounts) {
  if (reserves.length === 0) {
    accountAssets.set(account.address.toLowerCase(), []);
    continue;
  }
  const contracts = reserves.map((asset) => ({ address: DATA_PROVIDER, abi: USER_RESERVE_ABI, functionName: 'getUserReserveData', args: [asset, account.address] }));
  try {
    const run = await read(`reserve data ${account.address}`, (client) => client.multicall({ contracts, allowFailure: true, blockNumber: head }));
    accountAssets.set(account.address.toLowerCase(), heldAssetsFromReserveData(reserves, run.value));
  } catch (error) {
    console.error(`FAILED reserve data ${account.address}: ${error instanceof Error ? error.message : String(error)}`);
    accountAssets.set(account.address.toLowerCase(), []);
  }
}
const uniqueAssets = [...new Set([...accountAssets.values()].flat().map((asset) => String(asset).toLowerCase()))];
// One directory read serves every Chainlink feed row below. A failed read is
// printed and leaves feeds without a static heartbeat UNKNOWN, never guessed.
const chainlinkDirectory = await readChainlinkDirectory();
if (!chainlinkDirectory.ok) {
  console.error(`WARN Chainlink directory read FAILED: ${chainlinkDirectory.error} — feeds without a static heartbeat stay UNKNOWN`);
}
const oracleFeeds = [];
for (const assetLower of uniqueAssets) {
  const asset = reserves.find((item) => String(item).toLowerCase() === assetLower) || assetLower;
  let feed = null;
  let aavePrice = 0n;
  let sourceError = null;
  try {
    const sourceRead = await read(`getSourceOfAsset ${asset}`, (client) => client.readContract({ address: ORACLE, abi: SOURCE_ABI, functionName: 'getSourceOfAsset', args: [asset] }));
    feed = sourceRead.value;
    const priceRead = await read(`getAssetPrice ${asset}`, (client) => client.readContract({ address: ORACLE, abi: AAVE_PRICE_ABI, functionName: 'getAssetPrice', args: [asset] }));
    aavePrice = priceRead.value;
  } catch (error) {
    sourceError = error instanceof Error ? error.message : String(error);
    console.error(`FAILED oracle ${asset}: ${sourceError} — fix: check the Aave oracle and asset address`);
    failures.push({ address: String(asset), error: sourceError });
  }
  if (feed === null) {
    console.error(`FAILED feed ${asset}: ${sourceError || 'getSourceOfAsset returned no feed'} — fix: check the Aave oracle and asset address`);
    oracleFeeds.push({
      asset: String(asset),
      feed: null,
      aavePrice: aavePrice.toString(),
      chainlinkPrice: null,
      roundId: null,
      updatedAt: null,
      decimals: null,
      ageSeconds: null,
      heartbeatSeconds: null,
      heartbeatSource: 'UNKNOWN: no sourced heartbeat or threshold',
      deviationBps: null,
      deviationThresholdPercent: null,
      stale: true,
      status: 'FAILED',
      error: sourceError || 'getSourceOfAsset returned no feed',
    });
    continue;
  }
  let round = null;
  let decimals = null;
  let readError = null;
  try {
    const roundRead = await read(`latestRoundData ${feed}`, (client) => client.readContract({ address: feed, abi: CHAINLINK_ABI, functionName: 'latestRoundData' }));
    const decimalsRead = await read(`decimals ${feed}`, (client) => client.readContract({ address: feed, abi: CHAINLINK_ABI, functionName: 'decimals' }));
    round = roundRead.value;
    decimals = Number(decimalsRead.value);
  } catch (error) {
    readError = error instanceof Error ? error.message : String(error);
    console.error(`FAILED feed ${feed}: ${readError} — fix: this source is not a Chainlink AggregatorV3 feed; read its underlying feed or use the Aave oracle price`);
  }
  const updatedAt = round === null ? 0n : round[3];
  const answer = round === null ? 0n : round[1];
  const roundId = round === null ? null : round[0];
  const classification = classifyFeed({
    readOk: round !== null,
    error: readError,
    updatedAt,
    nowSeconds,
    feed,
    aavePrice8: aavePrice,
    answer,
    decimals: decimals === null ? 0 : decimals,
    ...(chainlinkDirectory.ok ? { directory: chainlinkDirectory.index, directoryReadAtPt: chainlinkDirectory.readAtPt } : {}),
  });
  oracleFeeds.push({
    asset: String(asset),
    feed: String(feed),
    aavePrice: aavePrice.toString(),
    chainlinkPrice: answer === 0n ? null : answer.toString(),
    roundId: roundId === null ? null : roundId.toString(),
    updatedAt: updatedAt === 0n ? null : updatedAt.toString(),
    decimals,
    ageSeconds: classification.ageSeconds,
    heartbeatSeconds: classification.heartbeatSeconds,
    heartbeatSource: classification.heartbeatSource,
    deviationBps: classification.deviationBps,
    deviationThresholdPercent: classification.thresholdPercent,
    stale: classification.stale,
    status: classification.status,
    error: classification.error,
  });
}
const feedByAsset = new Map(oracleFeeds.map((entry) => [String(entry.asset).toLowerCase(), entry]));
for (const account of accounts) {
  const held = accountAssets.get(String(account.address).toLowerCase()) || [];
  const relevant = held
    .map((asset) => feedByAsset.get(String(asset).toLowerCase()))
    .filter((entry) => entry !== undefined);
  const ages = relevant.map((entry) => entry.ageSeconds).filter((value) => typeof value === 'number');
  const deviations = relevant.map((entry) => entry.deviationBps).filter((value) => typeof value === 'number');
  account.oracleAgeSeconds = ages.length === 0 ? null : Math.max(...ages);
  account.oracleDeviationBps = deviations.length === 0 ? null : Math.max(...deviations);
  account.oracleStale = relevant.some((entry) => entry.status === 'FAILED' || entry.stale === true || entry.stale === null);
  account.oracleStatus = relevant.length === 0 ? 'NO_HELD_ASSETS' : (relevant.some((entry) => entry.status !== 'OK') ? 'FAILED_OR_STALE' : 'OK');
  account.oracleFeedAssets = held.map((asset) => String(asset));
}

accounts.sort((a, b) => a.healthFactor - b.healthFactor);
zeroDebtAddresses.sort();
const hotRows = accounts.filter((row) => row.hot);
if (hotRows.length > 0) {
  console.log(`watch: ${hotRows.length} of ${watchlist.accounts.length} account(s) at or under ${ALERT_AT} at block ${head}, read ${readAt}`);
  for (const row of hotRows) {
    console.log(`${row.address} hf ${row.healthFactor.toFixed(4)} debt $${usd(row.totalDebtUsd)} collateral $${usd(row.totalCollateralUsd)} threshold ${row.liquidationThresholdBps} bps`);
  }
}

const elapsed = Date.now() - started;
console.error(`watch: checked ${watchlist.accounts.length} account(s), ${hotRows.length} at or under ${ALERT_AT}, ${failures.length} failed, ${(elapsed / 1000).toFixed(1)} s`);
if (failures.length > 0) {
  console.error(`watch: ${failures.length} failed read(s); this run is not a clean pass; ${OUTPUT_PATH} was not written`);
  process.exit(1);
}

const output = {
  schema: OUTPUT_SCHEMA,
  chain: { name: TARGETS.chain, id: TARGETS.chainId },
  pool: POOL,
  readOnly: true,
  source: 'scripts/liquidation-watch.mjs',
  watchlist: WATCHLIST,
  watchlistBlock: typeof watchlist.block === 'string' ? watchlist.block : String(watchlist.block ?? ''),
  block: head.toString(),
  readAt,
  hosts: HOSTS,
  alertAt: ALERT_AT,
  counts: {
    checked: watchlist.accounts.length,
    read: watchlist.accounts.length - failures.length,
    failed: failures.length,
    withDebt: accounts.length,
    zeroDebt: zeroDebtAddresses.length,
    hot: hotRows.length,
    belowOne: accounts.filter((row) => row.belowOne).length,
  },
  accounts,
  zeroDebtAddresses,
  oracleFeeds,
};
if (LEGACY) {
  writeWatchOutput(output);
} else {
  mkdirSync(dirname(OUTPUT_PATH), { recursive: true });
  writeFileSync(OUTPUT_PATH, `${JSON.stringify(output, null, 2)}\n`);
}
console.error(`watch: wrote ${OUTPUT_PATH} at block ${head}`);
