#!/usr/bin/env node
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
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createPublicClient, http, parseAbi } from 'viem';
import { mainnet } from 'viem/chains';
import { WATCH_OUTPUT_PATH, WATCH_OUTPUT_SCHEMA, writeWatchOutput } from '../src/watch-output.mjs';

const POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2';
const WATCHLIST = join('data', 'liquidation-scout', 'watchlist.json');
const HOSTS = ['https://ethereum-rpc.publicnode.com', 'https://mainnet.gateway.tenderly.co'];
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
    console.error(`FAILED reading ${WATCHLIST}: ${error instanceof Error ? error.message : String(error)} — run \`npm run scout:mainnet\` first`);
    process.exit(2);
  }
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed.accounts)) {
    console.error(`FAILED ${WATCHLIST} holds no accounts array — run \`npm run scout:mainnet\``);
    process.exit(2);
  }
  return parsed;
}

const watchlist = readWatchlist();
if (watchlist.pool?.toLowerCase() !== POOL.toLowerCase()) {
  console.error(`FAILED ${WATCHLIST} was built for pool ${String(watchlist.pool)}, not ${POOL}`);
  process.exit(2);
}
if (watchlist.accounts.length === 0) {
  console.error(`watch: the list is empty (${WATCHLIST}); nothing to check`);
  process.exit(0);
}

const clients = HOSTS.map((host) => ({ host, client: createPublicClient({ chain: mainnet, transport: http(host, { timeout: 20_000, retryCount: 1 }) }) }));

/** The same call on the first host that answers, then the other host once. */
async function read(what, call) {
  let last;
  for (const entry of clients) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return { value: await call(entry.client), host: entry.host };
      } catch (error) {
        // strict: the error is kept in last and thrown if every host fails
        last = error;
        if (attempt === 0) await new Promise((done) => setTimeout(done, 1_000));
      }
    }
  }
  const message = last instanceof Error ? last.message : String(last);
  throw new Error(`${what}: ${message}`);
}

const started = Date.now();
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
  console.error(`watch: ${failures.length} failed read(s); this run is not a clean pass; ${WATCH_OUTPUT_PATH} was not written`);
  process.exit(1);
}

writeWatchOutput({
  schema: WATCH_OUTPUT_SCHEMA,
  chain: { name: 'ethereum', id: mainnet.id },
  pool: POOL,
  readOnly: true,
  source: 'scripts/liquidation-watch.mjs',
  watchlist: 'data/liquidation-scout/watchlist.json',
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
});
console.error(`watch: wrote ${WATCH_OUTPUT_PATH} at block ${head}`);
