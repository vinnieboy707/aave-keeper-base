#!/usr/bin/env node
// PURPOSE: Operator script that runs dive board for aave-keeper-base.
/**
 * dive:board — fast dive board for mainnet Aave V3 liquidations.
 *
 * Read-only: no key, no signing, no send. It reads every account on the fixed
 * mainnet watchlist (`data/liquidation-scout/watchlist.json`, the same list
 * `watch:mainnet` reads) at one pinned head block.
 *
 * For every account with debt it writes, per collateral asset:
 *   - the amount at full token decimals and the effective liquidation threshold,
 *   - the oracle price of that asset that puts the account at health 1.00,
 *   - the live Uniswap V3 market mid in USD (quote WETH/USDC/USDT, chain read),
 *   - the Aave oracle price (and its Chainlink source when it is an AggregatorV3),
 *   - the gap in percent between market and trigger, and between market and feed.
 * Every zero-debt account is listed with a plain reason, never as zero health.
 * A collateral with no market pool keeps its row with an explicit NO_POOL status.
 *
 * Output: jobs/dive-board/latest.json and jobs/dive-board/latest.md. Any failed
 * read is printed as FAILED with the reason, retried on another host, and exits
 * 1 without overwriting the last clean output. Rate limit: paced requests, and
 * backoff plus a named host switch on the first 429 or limit error.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createPublicClient, http, parseAbi, encodeFunctionData, decodeFunctionResult } from 'viem';
import { mainnet } from 'viem/chains';
import {
  MAINNET_DATA_PROVIDER,
  MAINNET_MULTICALL3,
  MAINNET_ORACLE,
  MAINNET_POOL,
  OUTPUT_JSON_PATH,
  OUTPUT_TABLE_PATH,
  QUOTE_TOKEN_SYMBOLS,
  UNISWAP_V3_FACTORY,
  UNISWAP_V3_FEE_TIERS,
  WATCHLIST_PATH,
  buildDiveBoard,
  parseWatchlist,
  renderDiveTable,
  summarizeBoard,
} from '../src/dive-board.mjs';
import { backoffMs, formatLosAngelesPst, hostSwitchLine, isLimitError } from '../src/watch-near-core.mjs';

const ROOT = process.cwd();
const HOSTS = ['https://ethereum-rpc.publicnode.com', 'https://mainnet.gateway.tenderly.co'];
const ZERO = '0x0000000000000000000000000000000000000000';
const MULTICALL_CHUNK = 300;
const PACING_MS = 120;
const SYMBOL_FALLBACK = new Map([['0x9f8f72aa9304c8b593d555f12ef6589cc3a579a2', 'MKR']]);

const POOL_ABI = parseAbi([
  'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)',
  'function getReservesList() view returns (address[])',
  'function getReservesCount() view returns (uint256)',
  'function getReserveAddressById(uint16 id) view returns (address)',
  'function getUserEMode(address user) view returns (uint256)',
  'function getEModeCategoryCollateralBitmap(uint8 id) view returns (uint128)',
]);
const DP_ABI = parseAbi([
  'function getUserReserveData(address asset, address user) view returns (uint256 currentATokenBalance, uint256 currentStableDebt, uint256 currentVariableDebt, uint256 principalStableDebt, uint256 scaledVariableDebt, uint256 stableBorrowRate, uint256 liquidityRate, uint40 stableRateLastUpdated, bool usageAsCollateralEnabled)',
  'function getReserveConfigurationData(address asset) view returns (uint256 decimals, uint256 ltv, uint256 liquidationThreshold, uint256 liquidationBonus, uint256 reserveFactor, bool usageAsCollateralEnabled, bool borrowingEnabled, bool stableBorrowRateEnabled, bool isActive, bool isFrozen)',
]);
const ORACLE_ABI = parseAbi([
  'function getAssetPrice(address asset) view returns (uint256)',
  'function getSourceOfAsset(address asset) view returns (address)',
]);
const ERC20_ABI = parseAbi(['function symbol() view returns (string)']);
const CHAINLINK_ABI = parseAbi([
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
  'function decimals() view returns (uint8)',
]);
const FACTORY_ABI = parseAbi(['function getPool(address tokenA, address tokenB, uint24 fee) view returns (address)']);
const POOLV3_ABI = parseAbi([
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
  'function liquidity() view returns (uint128)',
  'function token0() view returns (address)',
  'function token1() view returns (address)',
]);
const MC_ABI = parseAbi([
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
]);
const CONFIG_SELECTOR_ABI = parseAbi(['function getConfiguration(address asset) view returns (uint256)']);
const EMODE_SELECTOR_ABI = parseAbi([
  'function getEModeCategoryData(uint8 id) view returns (uint16 ltv, uint16 liquidationThreshold, uint16 liquidationBonus, address priceSource, string label)',
]);

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const errorText = (error) => (error instanceof Error ? error.message : String(error));
function shortError(error) {
  const text = errorText(error).replace(/Request body:[\s\S]*/i, '').replace(/\s+/g, ' ').trim();
  return text.length > 300 ? `${text.slice(0, 300)}...` : text;
}

function arg(name, fallback) {
  const hit = process.argv.find((value) => value.startsWith(`--${name}=`));
  if (hit !== undefined) return hit.slice(name.length + 3);
  const index = process.argv.indexOf(`--${name}`);
  if (index !== -1 && process.argv[index + 1] !== undefined && !process.argv[index + 1].startsWith('--')) return process.argv[index + 1];
  return fallback;
}

function readWatchlistFile() {
  let raw;
  try {
    raw = readFileSync(join(ROOT, WATCHLIST_PATH), 'utf8');
  } catch (error) {
    console.error(`FAILED reading ${WATCHLIST_PATH}: ${errorText(error)} — run npm run scout:mainnet first`);
    process.exit(2);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    console.error(`FAILED ${WATCHLIST_PATH}: invalid JSON: ${errorText(error)}`);
    process.exit(2);
  }
  try {
    return parseWatchlist(parsed);
  } catch (error) {
    console.error(`FAILED ${WATCHLIST_PATH}: ${errorText(error)}`);
    process.exit(2);
  }
}

const watchlist = readWatchlistFile();
const clients = HOSTS.map((host) => ({
  host,
  client: createPublicClient({ chain: mainnet, transport: http(host, { timeout: 30_000, retryCount: 0 }) }),
}));
const hostSwitches = [];
let hostCursor = 0;
let pacingMs = PACING_MS;
const failures = [];
const fail = (what, error, extra = {}) => {
  const message = shortError(error);
  failures.push({ what, error: message, ...extra });
  console.error(`FAILED ${what}: ${message}`);
};

/** One RPC request: rotate hosts, retry on the other host, back off and switch on a limit error. */
async function rpc(method, params) {
  let last = { host: 'none', error: 'not tried' };
  const maxAttempts = HOSTS.length * 2;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const index = hostCursor % clients.length;
    hostCursor += 1;
    const entry = clients[index];
    await sleep(pacingMs);
    try {
      const result = await entry.client.request({ method, params });
      return { result, host: entry.host };
    } catch (error) {
      const fullMessage = errorText(error);
      const message = shortError(error);
      last = { host: entry.host, error: message };
      const nextHost = HOSTS[(index + 1) % HOSTS.length];
      if (isLimitError(fullMessage)) {
        console.error(hostSwitchLine(entry.host, message, nextHost));
        hostSwitches.push({ what: method, from: entry.host, to: nextHost, error: message, at: new Date().toISOString() });
        pacingMs = Math.min(1_000, pacingMs * 2);
      } else {
        console.error(`FAILED ${method} host=${entry.host} error=${message}; switching to host=${nextHost}`);
      }
      await sleep(backoffMs(attempt));
    }
  }
  throw new Error(`${method} failed on every host: ${last.host}: ${last.error}`);
}

/** Multicall3 aggregate3 in chunks; returns every result plus the hosts that answered. */
async function multicallAt(calls, block) {
  const results = [];
  const hosts = new Set();
  const hexBlock = `0x${block.toString(16)}`;
  for (let start = 0; start < calls.length; start += MULTICALL_CHUNK) {
    const chunk = calls.slice(start, start + MULTICALL_CHUNK);
    const data = encodeFunctionData({ abi: MC_ABI, functionName: 'aggregate3', args: [chunk] });
    const run = await rpc('eth_call', [{ to: MAINNET_MULTICALL3, data }, hexBlock]);
    const out = decodeFunctionResult({ abi: MC_ABI, functionName: 'aggregate3', data: run.result });
    if (!Array.isArray(out) || out.length !== chunk.length) {
      throw new Error(`Multicall3 returned ${Array.isArray(out) ? out.length : 'a non-array'} result(s) for ${chunk.length} call(s) at block ${block}`);
    }
    for (const row of out) results.push(row);
    hosts.add(run.host);
  }
  return { results, hosts: [...hosts] };
}

function hitError(hit) {
  if (hit && hit.error !== undefined) return shortError(hit.error);
  return 'multicall call reverted with no error text';
}

async function singleCall(to, abi, functionName, args, block) {
  const data = encodeFunctionData({ abi, functionName, args });
  const run = await rpc('eth_call', [{ to, data }, `0x${block.toString(16)}`]);
  return { value: decodeFunctionResult({ abi, functionName, data: run.result }), host: run.host };
}

function hexToAscii(hex) {
  let out = '';
  for (let i = 0; i + 1 < hex.length; i += 2) {
    const code = Number.parseInt(hex.slice(i, i + 2), 16);
    if (code >= 32 && code < 127) out += String.fromCharCode(code);
  }
  return out;
}

/** Aave Pool getEModeCategoryData returns a dynamic struct: offset, ltv, liquidationThreshold, liquidationBonus, priceSource, labelOffset, labelLength, label bytes. */
async function readEModeCategory(id, block) {
  const data = encodeFunctionData({ abi: EMODE_SELECTOR_ABI, functionName: 'getEModeCategoryData', args: [id] });
  const run = await rpc('eth_call', [{ to: MAINNET_POOL, data }, `0x${block.toString(16)}`]);
  const words = (run.result.slice(2).match(/.{64}/g) ?? []);
  const body = words.length > 0 && BigInt(`0x${words[0]}`) === 32n ? words.slice(1) : words;
  if (body.length < 6) throw new Error(`getEModeCategoryData(${id}) returned ${words.length} word(s), expected at least 7`);
  const ltvBps = Number(BigInt(`0x${body[0]}`));
  const liquidationThresholdBps = Number(BigInt(`0x${body[1]}`));
  const liquidationBonusBps = Number(BigInt(`0x${body[2]}`));
  const priceSource = `0x${body[3].slice(24)}`;
  const labelLength = Number(BigInt(`0x${body[5]}`));
  const label = hexToAscii(body.slice(6).join('').slice(0, labelLength * 2));
  const bitmapData = encodeFunctionData({ abi: POOL_ABI, functionName: 'getEModeCategoryCollateralBitmap', args: [id] });
  const bitmapRun = await rpc('eth_call', [{ to: MAINNET_POOL, data: bitmapData }, `0x${block.toString(16)}`]);
  const collateralBitmap = decodeFunctionResult({ abi: POOL_ABI, functionName: 'getEModeCategoryCollateralBitmap', data: bitmapRun.result });
  return {
    value: { ltvBps, liquidationThresholdBps, liquidationBonusBps, priceSource, label, collateralBitmap: collateralBitmap.toString() },
    host: run.host,
    bitmapHost: bitmapRun.host,
  };
}

const started = Date.now();
const headRead = await rpc('eth_blockNumber', []);
const pinnedArg = arg('block', null);
const head = pinnedArg !== null && /^\d+$/.test(pinnedArg) ? BigInt(pinnedArg) : BigInt(headRead.result);
const blockHex = `0x${head.toString(16)}`;
let blockInfo;
try {
  const blockRun = await rpc('eth_getBlockByNumber', [blockHex, false]);
  blockInfo = blockRun.result;
} catch (error) {
  console.error(`FAILED eth_getBlockByNumber ${head}: ${shortError(error)}`);
  process.exit(1);
}
const blockTimeUtc = new Date(Number(BigInt(blockInfo.timestamp)) * 1000).toISOString();
const readAtUtc = new Date().toISOString();
const readAtPt = formatLosAngelesPst(readAtUtc);
console.error(`dive-board: head block ${head} (${blockTimeUtc} | ${readAtPt}), ${watchlist.accounts.length} watchlist accounts, ${HOSTS.length} hosts`);

// ---- 1. reserves, configuration, symbols -----------------------------------------
let reserves = [];
try {
  const reserveRead = await singleCall(MAINNET_POOL, POOL_ABI, 'getReservesList', [], head);
  reserves = reserveRead.value;
} catch (error) {
  fail('getReservesList', error);
}

const configCalls = [];
for (const asset of reserves) {
  configCalls.push({ target: MAINNET_DATA_PROVIDER, allowFailure: true, callData: encodeFunctionData({ abi: DP_ABI, functionName: 'getReserveConfigurationData', args: [asset] }) });
  configCalls.push({ target: MAINNET_POOL, allowFailure: true, callData: encodeFunctionData({ abi: CONFIG_SELECTOR_ABI, functionName: 'getConfiguration', args: [asset] }) });
  configCalls.push({ target: asset, allowFailure: true, callData: encodeFunctionData({ abi: ERC20_ABI, functionName: 'symbol' }) });
}
let configHits = { results: [], hosts: [] };
if (reserves.length > 0) {
  try {
    configHits = await multicallAt(configCalls, head);
  } catch (error) {
    fail('reserve configuration multicall', error);
  }
}
// Reserve index used by eMode collateral bitmaps (Pool.getReserveAddressById).
const reserveIdByAsset = new Map();
try {
  const countRead = await singleCall(MAINNET_POOL, POOL_ABI, 'getReservesCount', [], head);
  const count = Number(countRead.value);
  if (!Number.isInteger(count) || count <= 0 || count > 128) throw new Error(`getReservesCount returned ${String(countRead.value)}`);
  const idCalls = [];
  for (let id = 0; id < count; id += 1) {
    idCalls.push({ target: MAINNET_POOL, allowFailure: true, callData: encodeFunctionData({ abi: POOL_ABI, functionName: 'getReserveAddressById', args: [id] }) });
  }
  const idHits = await multicallAt(idCalls, head);
  idHits.results.forEach((hit, id) => {
    if (!hit || !hit.success) return;
    try {
      const address = decodeFunctionResult({ abi: POOL_ABI, functionName: 'getReserveAddressById', data: hit.returnData });
      if (address && address.toLowerCase() !== ZERO) reserveIdByAsset.set(address.toLowerCase(), id);
    } catch (error) {
      fail(`decode getReserveAddressById ${id}`, error);
    }
  });
} catch (error) {
  fail('reserve ids for eMode collateral bitmaps', error);
}

const reservesOut = [];
const symbolFallbacks = [];
reserves.forEach((asset, index) => {
  const base = index * 3;
  const cfgHit = configHits.results[base];
  const rawCfgHit = configHits.results[base + 1];
  const symbolHit = configHits.results[base + 2];
  const lowerAsset = asset.toLowerCase();
  let symbol = SYMBOL_FALLBACK.get(lowerAsset) ?? asset.slice(0, 8);
  if (symbolHit && symbolHit.success) {
    try {
      symbol = decodeFunctionResult({ abi: ERC20_ABI, functionName: 'symbol', data: symbolHit.returnData });
    } catch {
      // strict: a display symbol only; an undecodable symbol is shown as its address prefix
      symbolFallbacks.push(lowerAsset);
    }
  } else if (symbolHit) {
    symbolFallbacks.push(lowerAsset);
  }
  if (!cfgHit || !cfgHit.success) {
    fail(`getReserveConfigurationData ${asset}`, hitError(cfgHit), { asset: lowerAsset });
    return;
  }
  if (!rawCfgHit || !rawCfgHit.success) {
    fail(`getConfiguration ${asset}`, hitError(rawCfgHit), { asset: lowerAsset });
    return;
  }
  try {
    const [decimals, ltv, liquidationThreshold, liquidationBonus, reserveFactor, usageAsCollateralEnabled, borrowingEnabled, stableBorrowRateEnabled, isActive, isFrozen] = decodeFunctionResult({
      abi: DP_ABI,
      functionName: 'getReserveConfigurationData',
      data: cfgHit.returnData,
    });
    const rawConfig = BigInt(rawCfgHit.returnData);
    const eModeCategory = Number((rawConfig >> 168n) & 0xffn);
    const id = reserveIdByAsset.get(lowerAsset);
    if (!Number.isInteger(id)) {
      fail(`reserve id ${lowerAsset}`, new Error('asset is in getReservesList but has no reserve id from getReserveAddressById'));
    }
    reservesOut.push({
      asset: lowerAsset,
      id: Number.isInteger(id) ? id : null,
      symbol,
      decimals: Number(decimals),
      ltvBps: Number(ltv),
      liquidationThresholdBps: Number(liquidationThreshold),
      liquidationBonusBps: Number(liquidationBonus),
      reserveFactorBps: Number(reserveFactor),
      usageAsCollateralEnabled,
      borrowingEnabled,
      stableBorrowRateEnabled,
      isActive,
      isFrozen,
      eModeCategory,
    });
  } catch (error) {
    fail(`decode reserve configuration ${asset}`, error, { asset: lowerAsset });
  }
});
const quoteTokens = reservesOut
  .filter((reserve) => QUOTE_TOKEN_SYMBOLS.includes(reserve.symbol))
  .map((reserve) => ({ asset: reserve.asset, symbol: reserve.symbol, decimals: reserve.decimals }));
if (quoteTokens.length === 0) fail('quote tokens', 'none of the Aave reserves has a WETH, USDC or USDT symbol; market price cannot be read');

// ---- 2. account data and eMode for every watchlist account ----------------------
const accountCalls = watchlist.accounts.map((account) => ({
  target: MAINNET_POOL,
  allowFailure: true,
  callData: encodeFunctionData({ abi: POOL_ABI, functionName: 'getUserAccountData', args: [account.address] }),
}));
const eModeCalls = watchlist.accounts.map((account) => ({
  target: MAINNET_POOL,
  allowFailure: true,
  callData: encodeFunctionData({ abi: POOL_ABI, functionName: 'getUserEMode', args: [account.address] }),
}));
let accountHits = { results: [], hosts: [] };
let eModeHits = { results: [], hosts: [] };
try {
  accountHits = await multicallAt(accountCalls, head);
} catch (error) {
  for (const account of watchlist.accounts) fail(`getUserAccountData batch`, error, { address: account.address });
}
try {
  eModeHits = await multicallAt(eModeCalls, head);
} catch (error) {
  for (const account of watchlist.accounts) fail(`getUserEMode batch`, error, { address: account.address });
}
const accountsOut = [];
const debtAccounts = [];
watchlist.accounts.forEach((account, index) => {
  const hit = accountHits.results[index];
  const emHit = eModeHits.results[index];
  if (!hit || !hit.success) {
    const message = hit ? hitError(hit) : 'no multicall result';
    fail(`getUserAccountData ${account.address}`, new Error(message), { address: account.address });
    accountsOut.push({ address: account.address, watchlistIndex: index, ok: false, host: accountHits.hosts.join(','), error: message });
    return;
  }
  if (!emHit || !emHit.success) {
    const message = emHit ? hitError(emHit) : 'no multicall result';
    fail(`getUserEMode ${account.address}`, new Error(message), { address: account.address });
    accountsOut.push({ address: account.address, watchlistIndex: index, ok: false, host: accountHits.hosts.join(','), error: message });
    return;
  }
  try {
    const [collateralBase, debtBase, availableBorrowsBase, liquidationThreshold, ltv, healthFactor] = decodeFunctionResult({
      abi: POOL_ABI,
      functionName: 'getUserAccountData',
      data: hit.returnData,
    });
    const eModeId = Number(decodeFunctionResult({ abi: POOL_ABI, functionName: 'getUserEMode', data: emHit.returnData }));
    const row = {
      address: account.address,
      watchlistIndex: index,
      ok: true,
      host: accountHits.hosts.join(','),
      collateralBase: collateralBase.toString(),
      debtBase: debtBase.toString(),
      availableBorrowsBase: availableBorrowsBase.toString(),
      liquidationThresholdBps: Number(liquidationThreshold),
      ltvBps: Number(ltv),
      healthFactorRaw: healthFactor.toString(),
      eModeId,
      holdings: [],
    };
    accountsOut.push(row);
    if (debtBase > 0n) debtAccounts.push(row);
  } catch (error) {
    fail(`decode getUserAccountData ${account.address}`, error, { address: account.address });
    accountsOut.push({ address: account.address, watchlistIndex: index, ok: false, host: accountHits.hosts.join(','), error: shortError(error) });
  }
});
console.error(`dive-board: account data ${accountsOut.length} read, ${debtAccounts.length} with debt, ${accountsOut.length - debtAccounts.length} zero-debt or failed`);

// ---- 3. holdings for every account with debt ------------------------------------
const collateralReserves = reservesOut.filter((reserve) => reserve.usageAsCollateralEnabled && reserve.liquidationThresholdBps > 0);
const holdingPairs = [];
const holdingCalls = [];
for (const account of debtAccounts) {
  for (const reserve of collateralReserves) {
    holdingPairs.push({ address: account.address, asset: reserve.asset, account });
    holdingCalls.push({
      target: MAINNET_DATA_PROVIDER,
      allowFailure: true,
      callData: encodeFunctionData({ abi: DP_ABI, functionName: 'getUserReserveData', args: [reserve.asset, account.address] }),
    });
  }
}
let holdingHits = { results: [], hosts: [] };
if (holdingCalls.length > 0) {
  try {
    holdingHits = await multicallAt(holdingCalls, head);
  } catch (error) {
    for (const pair of holdingPairs) fail(`getUserReserveData ${pair.address} ${pair.asset}`, error, { address: pair.address, asset: pair.asset });
  }
}
const heldAssets = new Set();
holdingPairs.forEach((pair, index) => {
  const hit = holdingHits.results[index];
  if (!hit || !hit.success) {
    fail(`getUserReserveData ${pair.address} ${pair.asset}`, hit ? new Error(hitError(hit)) : new Error('no multicall result'), { address: pair.address, asset: pair.asset });
    return;
  }
  try {
    const [aToken, , , , , , , , usageAsCollateralEnabled] = decodeFunctionResult({
      abi: DP_ABI,
      functionName: 'getUserReserveData',
      data: hit.returnData,
    });
    if (aToken > 0n && usageAsCollateralEnabled === true) {
      pair.account.holdings.push({ asset: pair.asset, aTokenRaw: aToken.toString(), usageAsCollateralEnabled: true });
      heldAssets.add(pair.asset);
    }
  } catch (error) {
    fail(`decode getUserReserveData ${pair.address} ${pair.asset}`, error, { address: pair.address, asset: pair.asset });
  }
});
// A debt asset held as collateral is valid (same-asset collateral and debt); keep
// any asset that is collateral for at least one account.
for (const account of debtAccounts) for (const holding of account.holdings) heldAssets.add(holding.asset);

// ---- 4. eMode category thresholds ------------------------------------------------
const eModeIds = [...new Set(debtAccounts.map((account) => account.eModeId).filter((id) => Number.isInteger(id) && id !== 0))];
const eModeCategories = {};
for (const id of eModeIds) {
  try {
    const category = await readEModeCategory(id, head);
    eModeCategories[String(id)] = { ...category.value, host: category.host, bitmapHost: category.bitmapHost };
  } catch (error) {
    fail(`getEModeCategoryData ${id}`, error);
  }
}

// ---- 5. Aave oracle prices, Chainlink feed status, pool discovery ----------------
const priceAssets = [...new Set([...heldAssets, ...quoteTokens.map((token) => token.asset)])].sort();
const priceCalls = priceAssets.map((asset) => ({
  target: MAINNET_ORACLE,
  allowFailure: true,
  callData: encodeFunctionData({ abi: ORACLE_ABI, functionName: 'getAssetPrice', args: [asset] }),
}));
const sourceCalls = priceAssets.map((asset) => ({
  target: MAINNET_ORACLE,
  allowFailure: true,
  callData: encodeFunctionData({ abi: ORACLE_ABI, functionName: 'getSourceOfAsset', args: [asset] }),
}));
let priceHits = { results: [], hosts: [] };
let sourceHits = { results: [], hosts: [] };
try {
  priceHits = await multicallAt(priceCalls, head);
} catch (error) {
  for (const asset of priceAssets) fail(`getAssetPrice ${asset}`, error, { asset });
}
try {
  sourceHits = await multicallAt(sourceCalls, head);
} catch (error) {
  for (const asset of priceAssets) fail(`getSourceOfAsset ${asset}`, error, { asset });
}
const prices = {};
const feeds = {};
const feedReads = [];
priceAssets.forEach((asset, index) => {
  const priceHit = priceHits.results[index];
  if (!priceHit || !priceHit.success) {
    const message = priceHit ? hitError(priceHit) : 'no multicall result';
    prices[asset] = { priceRaw: null, host: priceHits.hosts.join(','), error: message };
    fail(`getAssetPrice ${asset}`, new Error(message), { asset });
  } else {
    try {
      const price = decodeFunctionResult({ abi: ORACLE_ABI, functionName: 'getAssetPrice', data: priceHit.returnData });
      if (price <= 0n) {
        prices[asset] = { priceRaw: null, host: priceHits.hosts.join(','), error: 'Aave oracle returned a zero price' };
        fail(`getAssetPrice ${asset}`, new Error('Aave oracle returned a zero price'), { asset });
      } else {
        prices[asset] = { priceRaw: price.toString(), host: priceHits.hosts.join(','), error: null };
      }
    } catch (error) {
      prices[asset] = { priceRaw: null, host: priceHits.hosts.join(','), error: shortError(error) };
      fail(`decode getAssetPrice ${asset}`, error, { asset });
    }
  }
  const sourceHit = sourceHits.results[index];
  if (!sourceHit || !sourceHit.success) {
    const message = sourceHit ? hitError(sourceHit) : 'no multicall result';
    feeds[asset] = { source: null, status: 'FAILED', error: message, host: sourceHits.hosts.join(',') };
    fail(`getSourceOfAsset ${asset}`, new Error(message), { asset });
    return;
  }
  try {
    const source = decodeFunctionResult({ abi: ORACLE_ABI, functionName: 'getSourceOfAsset', data: sourceHit.returnData });
    if (!source || source.toLowerCase() === ZERO) {
      feeds[asset] = { source: null, status: 'NO_SOURCE', error: 'Aave oracle source is the zero address', host: sourceHits.hosts.join(',') };
      return;
    }
    feeds[asset] = { source: source.toLowerCase(), status: 'PENDING', error: null, host: sourceHits.hosts.join(',') };
    feedReads.push({ asset, feed: source.toLowerCase() });
  } catch (error) {
    feeds[asset] = { source: null, status: 'FAILED', error: shortError(error), host: sourceHits.hosts.join(',') };
    fail(`decode getSourceOfAsset ${asset}`, error, { asset });
  }
});
if (feedReads.length > 0) {
  const feedCalls = [];
  for (const item of feedReads) {
    feedCalls.push({ target: item.feed, allowFailure: true, callData: encodeFunctionData({ abi: CHAINLINK_ABI, functionName: 'latestRoundData' }) });
    feedCalls.push({ target: item.feed, allowFailure: true, callData: encodeFunctionData({ abi: CHAINLINK_ABI, functionName: 'decimals' }) });
  }
  let feedHits = { results: [], hosts: [] };
  try {
    feedHits = await multicallAt(feedCalls, head);
  } catch (error) {
    for (const item of feedReads) {
      feeds[item.asset] = { ...feeds[item.asset], status: 'FAILED', error: shortError(error) };
      fail(`Chainlink feed ${item.feed}`, error, { asset: item.asset });
    }
  }
  if (feedHits.results.length > 0) {
    feedReads.forEach((item, index) => {
      const roundHit = feedHits.results[index * 2];
      const decimalsHit = feedHits.results[index * 2 + 1];
      const base = feeds[item.asset];
      if (!roundHit || !roundHit.success) {
        // A revert means the Aave source is an exchange-rate adapter, not a Chainlink AggregatorV3 feed.
        feeds[item.asset] = {
          ...base,
          status: 'NOT_AGGREGATOR',
          error: `latestRoundData reverted: ${roundHit ? hitError(roundHit) : 'no multicall result'}`,
          host: feedHits.hosts.join(','),
        };
        return;
      }
      if (!decimalsHit || !decimalsHit.success) {
        feeds[item.asset] = { ...base, status: 'FAILED', error: `decimals failed: ${decimalsHit ? hitError(decimalsHit) : 'no multicall result'}`, host: feedHits.hosts.join(',') };
        fail(`Chainlink decimals ${item.feed}`, new Error(feeds[item.asset].error), { asset: item.asset });
        return;
      }
      try {
        const [roundId, answer, , updatedAt] = decodeFunctionResult({ abi: CHAINLINK_ABI, functionName: 'latestRoundData', data: roundHit.returnData });
        const decimals = Number(decodeFunctionResult({ abi: CHAINLINK_ABI, functionName: 'decimals', data: decimalsHit.returnData }));
        if (answer <= 0n || updatedAt === 0n) {
          feeds[item.asset] = { ...base, status: 'FAILED', decimals, roundId: roundId.toString(), updatedAt: updatedAt.toString(), error: 'latestRoundData returned a non-positive answer or a zero updatedAt', host: feedHits.hosts.join(',') };
          fail(`Chainlink latestRoundData ${item.feed}`, new Error(feeds[item.asset].error), { asset: item.asset });
          return;
        }
        feeds[item.asset] = {
          ...base,
          status: 'OK',
          priceRaw: answer.toString(),
          decimals,
          roundId: roundId.toString(),
          updatedAt: updatedAt.toString(),
          error: null,
          host: feedHits.hosts.join(','),
        };
      } catch (error) {
        feeds[item.asset] = { ...base, status: 'FAILED', error: shortError(error), host: feedHits.hosts.join(',') };
        fail(`decode Chainlink feed ${item.feed}`, error, { asset: item.asset });
      }
    });
  }
}

// Uniswap V3 factory pools for each held collateral against each quote token and fee tier.
const poolCombos = [];
for (const asset of [...heldAssets].sort()) {
  for (const quote of quoteTokens) {
    if (quote.asset === asset) continue;
    for (const fee of UNISWAP_V3_FEE_TIERS) poolCombos.push({ asset, quote, fee });
  }
}
const getPoolCalls = poolCombos.map((combo) => ({
  target: UNISWAP_V3_FACTORY,
  allowFailure: true,
  callData: encodeFunctionData({ abi: FACTORY_ABI, functionName: 'getPool', args: [combo.asset, combo.quote.asset, combo.fee] }),
}));
let poolHits = { results: [], hosts: [] };
if (getPoolCalls.length > 0) {
  try {
    poolHits = await multicallAt(getPoolCalls, head);
  } catch (error) {
    for (const combo of poolCombos) fail(`Uniswap V3 getPool ${combo.asset} ${combo.quote.symbol} ${combo.fee}`, error, { asset: combo.asset });
  }
}
const poolExists = [];
poolCombos.forEach((combo, index) => {
  const hit = poolHits.results[index];
  if (!hit || !hit.success) {
    if (poolHits.results.length > 0) fail(`Uniswap V3 getPool ${combo.asset} ${combo.quote.symbol} ${combo.fee}`, new Error(hit ? hitError(hit) : 'no multicall result'), { asset: combo.asset });
    return;
  }
  try {
    const pool = decodeFunctionResult({ abi: FACTORY_ABI, functionName: 'getPool', data: hit.returnData });
    if (pool && pool.toLowerCase() !== ZERO) poolExists.push({ ...combo, pool: pool.toLowerCase() });
  } catch (error) {
    fail(`decode Uniswap V3 getPool ${combo.asset}`, error, { asset: combo.asset });
  }
});
const poolStateCalls = [];
for (const item of poolExists) {
  poolStateCalls.push({ target: item.pool, allowFailure: true, callData: encodeFunctionData({ abi: POOLV3_ABI, functionName: 'liquidity' }) });
  poolStateCalls.push({ target: item.pool, allowFailure: true, callData: encodeFunctionData({ abi: POOLV3_ABI, functionName: 'slot0' }) });
}
let poolStateHits = { results: [], hosts: [] };
if (poolStateCalls.length > 0) {
  try {
    poolStateHits = await multicallAt(poolStateCalls, head);
  } catch (error) {
    for (const item of poolExists) fail(`Uniswap V3 pool state ${item.pool}`, error, { asset: item.asset });
  }
}
const usablePools = new Map();
if (poolStateHits.results.length > 0) {
  poolExists.forEach((item, index) => {
    const liqHit = poolStateHits.results[index * 2];
    const slotHit = poolStateHits.results[index * 2 + 1];
    if (!liqHit || !liqHit.success || !slotHit || !slotHit.success) {
      fail(`Uniswap V3 pool state ${item.pool} (${item.asset}/${item.quote.symbol} ${item.fee})`, new Error(`liquidity=${liqHit && liqHit.success ? 'ok' : hitError(liqHit)} slot0=${slotHit && slotHit.success ? 'ok' : hitError(slotHit)}`), { asset: item.asset });
      return;
    }
    try {
      const liquidity = decodeFunctionResult({ abi: POOLV3_ABI, functionName: 'liquidity', data: liqHit.returnData });
      const [sqrtPriceX96] = decodeFunctionResult({ abi: POOLV3_ABI, functionName: 'slot0', data: slotHit.returnData });
      const quotePrice = prices[item.quote.asset];
      const entry = {
        pool: item.pool,
        quoteAsset: item.quote.asset,
        quoteSymbol: item.quote.symbol,
        feeTier: item.fee,
        liquidity: liquidity.toString(),
        sqrtPriceX96: sqrtPriceX96.toString(),
        quotePriceRaw: quotePrice && quotePrice.priceRaw ? quotePrice.priceRaw : null,
        quoteDecimals: item.quote.decimals,
        token0: null,
        token1: null,
        host: poolStateHits.hosts.join(','),
        error: null,
      };
      if (!Array.isArray(usablePools.get(item.asset))) usablePools.set(item.asset, []);
      usablePools.get(item.asset).push(entry);
    } catch (error) {
      fail(`decode Uniswap V3 pool state ${item.pool}`, error, { asset: item.asset });
    }
  });
}
// Pick the best pool per asset, then read token0/token1 to confirm the ordering.
const chosenPools = [];
for (const asset of [...heldAssets].sort()) {
  const list = usablePools.get(asset) ?? [];
  const best = list.slice().sort((a, b) => {
    const la = BigInt(a.liquidity);
    const lb = BigInt(b.liquidity);
    if (la !== lb) return la > lb ? -1 : 1;
    return a.pool.localeCompare(b.pool);
  })[0] ?? null;
  if (best) chosenPools.push({ asset, ...best });
}
const tokenCalls = [];
for (const item of chosenPools) {
  tokenCalls.push({ target: item.pool, allowFailure: true, callData: encodeFunctionData({ abi: POOLV3_ABI, functionName: 'token0' }) });
  tokenCalls.push({ target: item.pool, allowFailure: true, callData: encodeFunctionData({ abi: POOLV3_ABI, functionName: 'token1' }) });
}
let tokenHits = { results: [], hosts: [] };
if (tokenCalls.length > 0) {
  try {
    tokenHits = await multicallAt(tokenCalls, head);
  } catch (error) {
    for (const item of chosenPools) fail(`Uniswap V3 pool tokens ${item.pool}`, error, { asset: item.asset });
  }
}
const pools = {};
if (tokenHits.results.length > 0) {
  chosenPools.forEach((item, index) => {
    const hit0 = tokenHits.results[index * 2];
    const hit1 = tokenHits.results[index * 2 + 1];
    if (!hit0 || !hit0.success || !hit1 || !hit1.success) {
      fail(`Uniswap V3 pool tokens ${item.pool}`, new Error(`token0=${hit0 && hit0.success ? 'ok' : hitError(hit0)} token1=${hit1 && hit1.success ? 'ok' : hitError(hit1)}`), { asset: item.asset });
      return;
    }
    try {
      const token0 = decodeFunctionResult({ abi: POOLV3_ABI, functionName: 'token0', data: hit0.returnData }).toLowerCase();
      const token1 = decodeFunctionResult({ abi: POOLV3_ABI, functionName: 'token1', data: hit1.returnData }).toLowerCase();
      const expected0 = item.asset < item.quoteAsset ? item.asset : item.quoteAsset;
      const expected1 = item.asset < item.quoteAsset ? item.quoteAsset : item.asset;
      if (token0 !== expected0 || token1 !== expected1) {
        fail(`Uniswap V3 pool order ${item.pool}`, new Error(`token0=${token0} token1=${token1}; expected token0=${expected0} token1=${expected1}`), { asset: item.asset });
        return;
      }
      pools[item.asset] = [{ ...item, token0, token1 }];
    } catch (error) {
      fail(`decode Uniswap V3 pool tokens ${item.pool}`, error, { asset: item.asset });
    }
  });
}

// ---- 6. build, check and write --------------------------------------------------
const elapsed = Date.now() - started;
console.error(`dive-board: reads done in ${(elapsed / 1000).toFixed(1)} s, ${failures.length} failed read(s), ${hostSwitches.length} host switch(es)`);
if (failures.length > 0) {
  for (const failure of failures) console.error(`FAILED ${failure.what}: ${failure.error}`);
  console.error(`FAILED dive-board: ${failures.length} failed read(s) at block ${head}; ${OUTPUT_JSON_PATH} was not written`);
  process.exit(1);
}

let board;
try {
  board = buildDiveBoard({
    block: head.toString(),
    blockHash: blockInfo.hash ?? null,
    blockTimeUtc,
    readAtUtc,
    readAtPt,
    hosts: HOSTS,
    hostSwitches,
    watchlist: { path: WATCHLIST_PATH, accounts: watchlist.accounts.length, block: watchlist.block, readAt: watchlist.readAt },
    quoteTokens,
    reserves: reservesOut,
    eModeCategories,
    accounts: accountsOut,
    prices,
    feeds,
    pools,
    failures,
  });
} catch (error) {
  console.error(`FAILED buildDiveBoard: ${shortError(error)}`);
  process.exit(1);
}
if (board.counts.listedAccounts !== watchlist.accounts.length) {
  console.error(`FAILED dive-board: ${board.counts.listedAccounts} listed account(s) for ${watchlist.accounts.length} watchlist account(s); refusing to write`);
  process.exit(1);
}

mkdirSync(dirname(join(ROOT, OUTPUT_JSON_PATH)), { recursive: true });
writeFileSync(join(ROOT, OUTPUT_JSON_PATH), `${JSON.stringify(board, null, 2)}\n`);
const table = renderDiveTable(board);
writeFileSync(join(ROOT, OUTPUT_TABLE_PATH), table);
console.log(summarizeBoard(board));
console.log(table.split('\n').slice(0, 24).join('\n'));
console.log(`... full table: ${OUTPUT_TABLE_PATH}; full JSON: ${OUTPUT_JSON_PATH}`);
console.error(`dive-board: wrote ${OUTPUT_JSON_PATH} and ${OUTPUT_TABLE_PATH} at block ${head}, read ${readAtPt}`);
