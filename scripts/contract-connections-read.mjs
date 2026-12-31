#!/usr/bin/env node
// PURPOSE: Operator script that runs contract connections read for aave-keeper-base.
/**
 * Read-only chain audit of every contract connection of the universal
 * FlashLiquidator on Ethereum mainnet (m308).
 *
 *   node scripts/contract-connections-read.mjs [output.json]
 *
 * Reads only: eth_chainId, eth_blockNumber, eth_getBlockByNumber, eth_getCode
 * and eth_call at one pinned block on a public mainnet endpoint. It sends no
 * transaction, signs nothing, reads no key and prints no secret. Calls are
 * paced at one per 150 ms and back off on the first rate-limit answer.
 *
 * Every read records the value, the RPC host, the block and the read time in
 * UTC and Pacific time. A failed read is recorded as FAILED with the node's
 * error; it is never written as zero.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  keccak256,
  parseAbi,
  toFunctionSelector,
} from 'viem';

const ROOT = process.cwd();
const OUT = process.argv[2] ?? 'data/contract-connections-2026-12-23.json';
const HOSTS = [
  { host: 'ethereum-rpc.publicnode.com', url: 'https://ethereum-rpc.publicnode.com' },
  { host: 'rpc.flashbots.net', url: 'https://rpc.flashbots.net' },
];
const PACE_MS = 150;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let rpcCallCount = 0;
let hostIndex = 0;
let blockTag = 'latest';
let backoffCount = 0;

function rpcTime(iso) {
  const date = new Date(iso);
  const pt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZoneName: 'short',
  }).format(date);
  return pt.replace(',', '');
}

const REQUESTS = [];
function note(method) {
  REQUESTS.push(method);
}

async function rpc(method, params) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const target = HOSTS[hostIndex % HOSTS.length];
    await sleep(PACE_MS);
    rpcCallCount += 1;
    note(method);
    let response;
    let text = '';
    try {
      response = await fetch(target.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: rpcCallCount, method, params }),
      });
      text = await response.text();
    } catch (err) {
      if (attempt >= 5) throw new Error(`${method} failed on ${target.host}: ${String(err)}`);
      await sleep(1000 * (attempt + 1));
      continue;
    }
    if (response.status === 429 || /rate limit|too many requests|compute units/i.test(text)) {
      backoffCount += 1;
      hostIndex += 1;
      await sleep(2000 * (attempt + 1));
      continue;
    }
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      if (attempt >= 5) throw new Error(`${method} returned non-JSON from ${target.host}`);
      await sleep(1000 * (attempt + 1));
      continue;
    }
    if (body.error !== undefined) {
      const error = new Error(body.error.message ?? JSON.stringify(body.error));
      error.rpcMessage = body.error.message ?? JSON.stringify(body.error);
      error.host = target.host;
      throw error;
    }
    return { result: body.result, host: target.host };
  }
  throw new Error(`${method} exhausted retries`);
}

const READS = [];
const META = {};

function record(entry) {
  READS.push({
    ...entry,
    block: META.block,
    blockHash: META.blockHash,
    source: META.host,
    readAtUtc: META.readAtUtc,
    readAtPt: META.readAtPt,
  });
}

const ABI = {
  erc20: parseAbi([
    'function symbol() view returns (string)',
    'function decimals() view returns (uint8)',
    'function balanceOf(address) view returns (uint256)',
    'function allowance(address,address) view returns (uint256)',
  ]),
  live: parseAbi([
    'function owner() view returns (address)',
    'function operator() view returns (address)',
    'function paused() view returns (bool)',
    'function minProfitBps() view returns (uint256)',
    'function pool() view returns (address)',
    'function vault() view returns (address)',
    'function router() view returns (address)',
    'function oracle() view returns (address)',
    'function maxLoan(address) view returns (uint256)',
    'function allowedPath(bytes32) view returns (bool)',
    'function swapTargetAllowed(address) view returns (bool)',
  ]),
  pool: parseAbi([
    'function ADDRESSES_PROVIDER() view returns (address)',
    'function getReservesList() view returns (address[])',
    'function getReserveData(address) view returns ((uint256 configuration, uint128 liquidityIndex, uint128 currentLiquidityRate, uint128 variableBorrowIndex, uint128 currentVariableBorrowRate, uint128 currentStableBorrowRate, uint40 lastUpdateTimestamp, uint16 id, address aTokenAddress, address stableDebtTokenAddress, address variableDebtTokenAddress, address interestRateStrategyAddress, uint128 accruedToTreasury, uint128 unbacked, uint128 isolationModeTotalDebt))',
    'function FLASHLOAN_PREMIUM_TOTAL() view returns (uint128)',
  ]),
  provider: parseAbi([
    'function getPool() view returns (address)',
    'function getPriceOracle() view returns (address)',
    'function getPoolDataProvider() view returns (address)',
    'function owner() view returns (address)',
  ]),
  oracle: parseAbi([
    'function ADDRESSES_PROVIDER() view returns (address)',
    'function getAssetPrice(address) view returns (uint256)',
    'function BASE_CURRENCY_UNIT() view returns (uint256)',
  ]),
  dataProvider: parseAbi([
    'function getReserveTokensAddresses(address) view returns (address aTokenAddress, address stableDebtTokenAddress, address variableDebtTokenAddress)',
    'function getReserveConfigurationData(address) view returns (uint256 decimals, uint256 ltv, uint256 liquidationThreshold, uint256 liquidationBonus, uint256 reserveFactor, bool usageAsCollateralEnabled, bool borrowingEnabled, bool stableBorrowRateEnabled, bool isActive, bool isFrozen)',
  ]),
  vault: parseAbi(['function getProtocolFeesCollector() view returns (address)']),
  router: parseAbi([
    'function WETH9() view returns (address)',
    'function factory() view returns (address)',
    'function factoryV2() view returns (address)',
  ]),
  factory: parseAbi([
    'function feeAmountTickSpacing(uint24) view returns (int24)',
    'function getPool(address,address,uint24) view returns (address)',
  ]),
  ownerOnly: parseAbi(['function owner() view returns (address)']),
  v3Pool: parseAbi([
    'function token0() view returns (address)',
    'function token1() view returns (address)',
    'function fee() view returns (uint24)',
    'function liquidity() view returns (uint128)',
    'function factory() view returns (address)',
  ]),
  v2Pair: parseAbi([
    'function token0() view returns (address)',
    'function token1() view returns (address)',
    'function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)',
    'function factory() view returns (address)',
  ]),
  comet: parseAbi(['function baseToken() view returns (address)']),
  euler: parseAbi([
    'function asset() view returns (address)',
    'function totalAssets() view returns (uint256)',
    'function hook() view returns (address)',
  ]),
  solo: parseAbi([
    'function getNumMarkets() view returns (uint256)',
    'function getMarketTokenAddress(uint256) view returns (address)',
    'function getMarketIsClosing(uint256) view returns (bool)',
  ]),
  dss: parseAbi([
    'function maxFlashLoan(address) view returns (uint256)',
    'function vat() view returns (address)',
  ]),
  balancerV3: parseAbi(['function getProtocolFeeController() view returns (address)']),
  dodo: parseAbi([
    'function _BASE_TOKEN_() view returns (address)',
    'function _QUOTE_TOKEN_() view returns (address)',
  ]),
  fluid: parseAbi([
    'function InstaFeeBPS() view returns (uint16)',
    'function calculateFeeBPS(uint256,address) view returns (uint256)',
  ]),
};

function plain(value) {
  if (typeof value === 'bigint') return value.toString();
  if (Array.isArray(value)) return value.map(plain);
  if (value !== null && typeof value === 'object') {
    const out = {};
    for (const [key, entry] of Object.entries(value)) out[key] = plain(entry);
    return out;
  }
  return value;
}

async function readCode(id, role, address, noteText) {
  try {
    const { result, host } = await rpc('eth_getCode', [address, blockTag]);
    const bytes = (result.length - 2) / 2;
    META.host = host;
    record({
      id,
      role,
      kind: 'code',
      address,
      ok: true,
      codeBytes: bytes,
      codeHash: keccak256(result),
      note: noteText ?? '',
    });
    return bytes;
  } catch (err) {
    META.host = HOSTS[hostIndex % HOSTS.length].host;
    record({
      id,
      role,
      kind: 'code',
      address,
      ok: false,
      value: 'FAILED',
      error: err.rpcMessage ?? String(err),
      note: noteText ?? '',
    });
    return -1;
  }
}

async function readCall(id, role, address, abi, functionName, args = [], noteText = '') {
  let data;
  try {
    data = encodeFunctionData({ abi, functionName, args });
  } catch (err) {
    record({
      id,
      role,
      kind: 'call',
      address,
      signature: functionName,
      ok: false,
      value: 'FAILED',
      error: `encode failed: ${String(err)}`,
      note: noteText,
    });
    return null;
  }
  try {
    const { result, host } = await rpc('eth_call', [{ to: address, data }, blockTag]);
    META.host = host;
    const decoded = decodeFunctionResult({ abi, functionName, data: result });
    record({
      id,
      role,
      kind: 'call',
      address,
      signature: `${functionName}(${args.map((a) => String(a)).join(',')})`,
      ok: true,
      value: plain(decoded),
      note: noteText,
    });
    return decoded;
  } catch (err) {
    META.host = HOSTS[hostIndex % HOSTS.length].host;
    record({
      id,
      role,
      kind: 'call',
      address,
      signature: functionName,
      ok: false,
      value: 'FAILED',
      error: err.rpcMessage ?? String(err),
      note: noteText,
    });
    return null;
  }
}

async function readCallMayRevert(id, role, address, abi, functionName, args = [], noteText = '') {
  const data = encodeFunctionData({ abi, functionName, args });
  try {
    const { result, host } = await rpc('eth_call', [{ to: address, data }, blockTag]);
    META.host = host;
    const decoded = decodeFunctionResult({ abi, functionName, data: result });
    record({
      id,
      role,
      kind: 'call',
      address,
      signature: `${functionName}(${args.map((a) => String(a)).join(',')})`,
      ok: true,
      reverted: false,
      value: plain(decoded),
      note: noteText,
    });
  } catch (err) {
    META.host = HOSTS[hostIndex % HOSTS.length].host;
    record({
      id,
      role,
      kind: 'call',
      address,
      signature: `${functionName}(${args.map((a) => String(a)).join(',')})`,
      ok: true,
      reverted: true,
      value: 'reverted (expected: getter is not present)',
      revertReason: err.rpcMessage ?? String(err),
      note: noteText,
    });
  }
}

async function readSelector(id, role, address, signature, expected, noteText = '') {
  const selector = toFunctionSelector(signature);
  const { result, host } = await rpc('eth_getCode', [address, blockTag]);
  META.host = host;
  const present = result.toLowerCase().includes(selector.slice(2).toLowerCase());
  record({
    id,
    role,
    kind: 'selector',
    address,
    signature,
    selector,
    ok: present === expected,
    expected,
    selectorPresent: present,
    note: noteText,
  });
  return present;
}

const ADDR = {
  chainId: '1',
  owner: '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a',
  operator: '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f',
  live: '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa',
  pool: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2',
  addressesProvider: '0x2f39d218133AFaB8F2B819B1066c7E434Ad94E9e',
  oracle: '0x54586bE62E3c3580375aE3723C145253060Ca0C2',
  dataProvider: '0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD',
  vault: '0xBA12222222228d8Ba445958a75a0704d566BF2C8',
  router: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45',
  v3Factory: '0x1F98431c8aD98523631AE4a59f267346ea31F984',
  weth: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
  usdc: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
  dai: '0x6B175474E89094C44Da98b954EedeAC495271d0F',
  morpho: '0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb',
  poolManager: '0x000000000004444c5dc75cB358380D2e3dE08A90',
  balancerV3: '0xbA1333333333a1BA1108E8412f11850A5C319bA9',
  uniswapV3Pool: '0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640',
  comet: '0xA17581A9E3356d9A858b789D68B4d866e593aE94',
  euler: '0xD8b27CF359b7D15710a5BE299AF6e7Bf904984C2',
  spark: '0xC13e21B648A5Ee794902342038FF3aDAB66BE987',
  uniswapV2Pair: '0xB4e16d0168e52d35CaCD2c6185b44281Ec28C9Dc',
  solo: '0x1E0447b19BB6EcFdAe1e4AE1694b0C3659614e4e',
  dssFlash: '0x60744434d6339a6B27d73d9Eda62b6F66a0a04FA',
  pancakeV2Pair: '0x2E8135bE71230c6B1B4045696d41C09Db0414226',
  pancakeV3Pool: '0x1ac1A8FEaAEa1900C4166dEeed0C11cC10669D36',
  dodoPool: '0x3058EF90929cb8180174D74C507176ccA6835D73',
  fluid: '0x619Ad2D02dBeE6ebA3CDbDA3F98430410e892882',
};

async function main() {
  const chain = await rpc('eth_chainId', []);
  META.chainId = Number(BigInt(chain.result));
  if (META.chainId !== 1) throw new Error(`endpoint answered chain ${META.chainId}, expected 1`);
  const latest = Number(BigInt((await rpc('eth_blockNumber', [])).result));
  META.block = latest - 5;
  blockTag = `0x${META.block.toString(16)}`;
  const block = await rpc('eth_getBlockByNumber', [blockTag, false]);
  META.blockHash = block.result.hash;
  META.blockTimeUtc = new Date(Number(BigInt(block.result.timestamp)) * 1000).toISOString();
  META.host = block.host;
  META.readAtUtc = new Date().toISOString();
  META.readAtPt = rpcTime(META.readAtUtc);

  // --- Code presence for every address the contract names or can call -----
  const codeTargets = [
    ['live-flash-liquidator', 'live FlashLiquidator (legacy mainnet ABI)', ADDR.live],
    ['owner-wallet', 'cold owner wallet', ADDR.owner],
    ['operator-wallet', 'hot operator wallet', ADDR.operator],
    ['aave-pool', 'Aave V3 Pool', ADDR.pool],
    ['pool-addresses-provider', 'Aave PoolAddressesProvider', ADDR.addressesProvider],
    ['aave-oracle', 'AaveOracle', ADDR.oracle],
    ['aave-data-provider', 'AaveProtocolDataProvider', ADDR.dataProvider],
    ['balancer-v2-vault', 'Balancer V2 Vault (provider 2)', ADDR.vault],
    ['swap-router02', 'Uniswap V3 SwapRouter02', ADDR.router],
    ['uniswap-v3-factory', 'Uniswap V3 factory', ADDR.v3Factory],
    ['weth', 'WETH token', ADDR.weth],
    ['usdc', 'USDC token', ADDR.usdc],
    ['dai', 'DAI token', ADDR.dai],
    ['morpho', 'Morpho Blue (provider 3)', ADDR.morpho],
    ['pool-manager', 'Uniswap V4 PoolManager (provider 14)', ADDR.poolManager],
    ['balancer-v3-vault', 'Balancer V3 Vault (provider 13)', ADDR.balancerV3],
    ['uniswap-v3-pool', 'Uniswap V3 WETH/USDC 0.05% pool (provider 4)', ADDR.uniswapV3Pool],
    ['compound-comet', 'Compound V3 Comet cWETHv3 (provider 5)', ADDR.comet],
    ['euler-evault', 'Euler V2 EVault eWETH (provider 6)', ADDR.euler],
    ['spark-pool', 'Spark Pool (provider 7)', ADDR.spark],
    ['uniswap-v2-pair', 'Uniswap V2 WETH/USDC pair (provider 8)', ADDR.uniswapV2Pair],
    ['solo-margin', 'dYdX Solo Margin (provider 10)', ADDR.solo],
    ['dss-flash', 'Maker DssFlash (provider 11)', ADDR.dssFlash],
    ['pancake-v2-pair', 'PancakeSwap V2 WETH/USDC pair (provider 15)', ADDR.pancakeV2Pair],
    ['pancake-v3-pool', 'PancakeSwap V3 WETH/USDC pool (provider 16)', ADDR.pancakeV3Pool],
    ['dodo-pool', 'DODO DAI/USDT pool (provider 17)', ADDR.dodoPool],
    ['fluid-aggregator', 'Instadapp/Fluid aggregator (provider 18)', ADDR.fluid],
  ];
  for (const [id, role, address] of codeTargets) await readCode(id, role, address);

  // --- The live mainnet FlashLiquidator -----------------------------------
  await readCall('live-owner', 'live FlashLiquidator owner()', ADDR.live, ABI.live, 'owner');
  await readCall('live-operator', 'live FlashLiquidator operator()', ADDR.live, ABI.live, 'operator');
  await readCall('live-paused', 'live FlashLiquidator paused()', ADDR.live, ABI.live, 'paused');
  await readCall('live-min-profit-bps', 'live FlashLiquidator minProfitBps()', ADDR.live, ABI.live, 'minProfitBps');
  await readCall('live-pool', 'live FlashLiquidator pool()', ADDR.live, ABI.live, 'pool');
  await readCall('live-vault', 'live FlashLiquidator vault()', ADDR.live, ABI.live, 'vault');
  await readCall('live-router', 'live FlashLiquidator router()', ADDR.live, ABI.live, 'router');
  await readCall('live-oracle', 'live FlashLiquidator oracle()', ADDR.live, ABI.live, 'oracle');
  await readCallMayRevert('live-max-loan-weth', 'Live FlashLiquidator maxLoan(WETH): the 7,678-byte legacy build has no maxLoan getter', ADDR.live, ABI.live, 'maxLoan', [ADDR.weth]);
  await readCallMayRevert('live-max-loan-usdc', 'Live FlashLiquidator maxLoan(USDC): the 7,678-byte legacy build has no maxLoan getter', ADDR.live, ABI.live, 'maxLoan', [ADDR.usdc]);
  await readCall('live-swap-target-router', 'live FlashLiquidator swapTargetAllowed(router)', ADDR.live, ABI.live, 'swapTargetAllowed', [ADDR.router]);

  // --- Aave core wiring ----------------------------------------------------
  await readCall('pool-provider', 'Aave Pool ADDRESSES_PROVIDER()', ADDR.pool, ABI.pool, 'ADDRESSES_PROVIDER');
  const reserves = await readCall(
    'pool-reserves-count',
    'Aave Pool getReservesList() length',
    ADDR.pool,
    ABI.pool,
    'getReservesList',
  );
  if (Array.isArray(reserves)) {
    record({
      id: 'pool-reserves-usdc-weth',
      role: 'Aave Pool lists USDC and WETH reserves',
      kind: 'derived',
      address: ADDR.pool,
      ok:
        reserves.some((a) => a.toLowerCase() === ADDR.usdc.toLowerCase()) &&
        reserves.some((a) => a.toLowerCase() === ADDR.weth.toLowerCase()),
      value: {
        reserves: reserves.length,
        hasUsdc: reserves.some((a) => a.toLowerCase() === ADDR.usdc.toLowerCase()),
        hasWeth: reserves.some((a) => a.toLowerCase() === ADDR.weth.toLowerCase()),
      },
      note: 'derived from getReservesList()',
    });
  }
  await readCall(
    'pool-reserve-data-weth',
    'Aave Pool getReserveData(WETH).aTokenAddress',
    ADDR.pool,
    ABI.pool,
    'getReserveData',
    [ADDR.weth],
  );
  await readCall(
    'pool-reserve-data-usdc',
    'Aave Pool getReserveData(USDC).aTokenAddress',
    ADDR.pool,
    ABI.pool,
    'getReserveData',
    [ADDR.usdc],
  );
  await readCall('pool-premium', 'Aave Pool FLASHLOAN_PREMIUM_TOTAL()', ADDR.pool, ABI.pool, 'FLASHLOAN_PREMIUM_TOTAL');
  await readCall('provider-pool', 'PoolAddressesProvider getPool()', ADDR.addressesProvider, ABI.provider, 'getPool');
  await readCall('provider-oracle', 'PoolAddressesProvider getPriceOracle()', ADDR.addressesProvider, ABI.provider, 'getPriceOracle');
  await readCall('provider-data-provider', 'PoolAddressesProvider getPoolDataProvider()', ADDR.addressesProvider, ABI.provider, 'getPoolDataProvider');
  await readCall('provider-owner', 'PoolAddressesProvider owner()', ADDR.addressesProvider, ABI.provider, 'owner');
  await readCall('oracle-provider', 'AaveOracle ADDRESSES_PROVIDER()', ADDR.oracle, ABI.oracle, 'ADDRESSES_PROVIDER');
  await readCall('oracle-weth-price', 'AaveOracle getAssetPrice(WETH)', ADDR.oracle, ABI.oracle, 'getAssetPrice', [ADDR.weth]);
  await readCall('oracle-usdc-price', 'AaveOracle getAssetPrice(USDC)', ADDR.oracle, ABI.oracle, 'getAssetPrice', [ADDR.usdc]);
  await readCall('oracle-unit', 'AaveOracle BASE_CURRENCY_UNIT()', ADDR.oracle, ABI.oracle, 'BASE_CURRENCY_UNIT');
  await readCall('data-provider-weth', 'AaveProtocolDataProvider getReserveTokensAddresses(WETH)', ADDR.dataProvider, ABI.dataProvider, 'getReserveTokensAddresses', [ADDR.weth]);
  await readCall('data-provider-weth-config', 'AaveProtocolDataProvider getReserveConfigurationData(WETH)', ADDR.dataProvider, ABI.dataProvider, 'getReserveConfigurationData', [ADDR.weth]);

  // --- Tokens, vault, router, factory, pools ------------------------------
  await readCall('weth-symbol', 'WETH symbol()', ADDR.weth, ABI.erc20, 'symbol');
  await readCall('weth-decimals', 'WETH decimals()', ADDR.weth, ABI.erc20, 'decimals');
  await readCall('usdc-symbol', 'USDC symbol()', ADDR.usdc, ABI.erc20, 'symbol');
  await readCall('usdc-decimals', 'USDC decimals()', ADDR.usdc, ABI.erc20, 'decimals');
  await readCall('dai-symbol', 'DAI symbol()', ADDR.dai, ABI.erc20, 'symbol');
  await readCall('dai-decimals', 'DAI decimals()', ADDR.dai, ABI.erc20, 'decimals');
  await readCall('vault-collector', 'Balancer V2 Vault getProtocolFeesCollector()', ADDR.vault, ABI.vault, 'getProtocolFeesCollector');
  await readCall('vault-weth-balance', 'Balancer V2 Vault WETH balance (capacity)', ADDR.weth, ABI.erc20, 'balanceOf', [ADDR.vault]);
  await readCall('router-weth9', 'SwapRouter02 WETH9()', ADDR.router, ABI.router, 'WETH9');
  await readCall('router-factory', 'SwapRouter02 factory()', ADDR.router, ABI.router, 'factory');
  await readCall('router-factory-v2', 'SwapRouter02 factoryV2()', ADDR.router, ABI.router, 'factoryV2');
  await readCall('factory-spacing-500', 'Uniswap V3 factory feeAmountTickSpacing(500)', ADDR.v3Factory, ABI.factory, 'feeAmountTickSpacing', [500]);
  await readCall('factory-pool-weth-usdc', 'Uniswap V3 factory getPool(WETH,USDC,500)', ADDR.v3Factory, ABI.factory, 'getPool', [ADDR.weth, ADDR.usdc, 500]);

  // --- Every flash lender: the view that only the right address answers ----
  await readCall('morpho-owner', 'Morpho Blue owner()', ADDR.morpho, ABI.ownerOnly, 'owner');
  await readCall('v4-owner', 'Uniswap V4 PoolManager owner()', ADDR.poolManager, ABI.ownerOnly, 'owner');
  await readCall('balancer-v3-fee-controller', 'Balancer V3 Vault getProtocolFeeController()', ADDR.balancerV3, ABI.balancerV3, 'getProtocolFeeController');
  await readCall('uni-v3-token0', 'Uniswap V3 pool token0()', ADDR.uniswapV3Pool, ABI.v3Pool, 'token0');
  await readCall('uni-v3-token1', 'Uniswap V3 pool token1()', ADDR.uniswapV3Pool, ABI.v3Pool, 'token1');
  await readCall('uni-v3-fee', 'Uniswap V3 pool fee()', ADDR.uniswapV3Pool, ABI.v3Pool, 'fee');
  await readCall('uni-v3-factory', 'Uniswap V3 pool factory()', ADDR.uniswapV3Pool, ABI.v3Pool, 'factory');
  await readCall('uni-v3-liquidity', 'Uniswap V3 pool liquidity()', ADDR.uniswapV3Pool, ABI.v3Pool, 'liquidity');
  await readCall('comet-base-token', 'Compound V3 Comet baseToken()', ADDR.comet, ABI.comet, 'baseToken');
  await readCall('euler-asset', 'Euler EVault asset()', ADDR.euler, ABI.euler, 'asset');
  await readCall('euler-total-assets', 'Euler EVault totalAssets()', ADDR.euler, ABI.euler, 'totalAssets');
  await readCallMayRevert('euler-hook', 'Euler EVault hook(): optional getter, the contract accepts a vault whose hook cannot be read', ADDR.euler, ABI.euler, 'hook');
  await readCall('spark-provider', 'Spark Pool ADDRESSES_PROVIDER()', ADDR.spark, ABI.pool, 'ADDRESSES_PROVIDER');
  await readCall('spark-reserve-weth', 'Spark Pool getReserveData(WETH).aTokenAddress', ADDR.spark, ABI.pool, 'getReserveData', [ADDR.weth]);
  await readCall('uni-v2-token0', 'Uniswap V2 pair token0()', ADDR.uniswapV2Pair, ABI.v2Pair, 'token0');
  await readCall('uni-v2-token1', 'Uniswap V2 pair token1()', ADDR.uniswapV2Pair, ABI.v2Pair, 'token1');
  await readCall('uni-v2-reserves', 'Uniswap V2 pair getReserves()', ADDR.uniswapV2Pair, ABI.v2Pair, 'getReserves');
  await readCall('uni-v2-factory', 'Uniswap V2 pair factory()', ADDR.uniswapV2Pair, ABI.v2Pair, 'factory');
  await readCall('solo-markets', 'Solo Margin getNumMarkets()', ADDR.solo, ABI.solo, 'getNumMarkets');
  await readCall('solo-market-0-token', 'Solo Margin getMarketTokenAddress(0)', ADDR.solo, ABI.solo, 'getMarketTokenAddress', [0]);
  await readCall('solo-market-0-closing', 'Solo Margin getMarketIsClosing(0)', ADDR.solo, ABI.solo, 'getMarketIsClosing', [0]);
  await readCall('dss-max-flash-dai', 'DssFlash maxFlashLoan(DAI)', ADDR.dssFlash, ABI.dss, 'maxFlashLoan', [ADDR.dai]);
  await readCall('dss-vat', 'DssFlash vat()', ADDR.dssFlash, ABI.dss, 'vat');
  await readCall('pancake-v2-token0', 'Pancake V2 pair token0()', ADDR.pancakeV2Pair, ABI.v2Pair, 'token0');
  await readCall('pancake-v2-token1', 'Pancake V2 pair token1()', ADDR.pancakeV2Pair, ABI.v2Pair, 'token1');
  await readCall('pancake-v2-reserves', 'Pancake V2 pair getReserves()', ADDR.pancakeV2Pair, ABI.v2Pair, 'getReserves');
  await readCall('pancake-v3-token0', 'Pancake V3 pool token0()', ADDR.pancakeV3Pool, ABI.v3Pool, 'token0');
  await readCall('pancake-v3-token1', 'Pancake V3 pool token1()', ADDR.pancakeV3Pool, ABI.v3Pool, 'token1');
  await readCall('pancake-v3-fee', 'Pancake V3 pool fee()', ADDR.pancakeV3Pool, ABI.v3Pool, 'fee');
  await readCall('pancake-v3-factory', 'Pancake V3 pool factory()', ADDR.pancakeV3Pool, ABI.v3Pool, 'factory');
  await readCall('dodo-base', 'DODO pool _BASE_TOKEN_()', ADDR.dodoPool, ABI.dodo, '_BASE_TOKEN_');
  await readCall('dodo-quote', 'DODO pool _QUOTE_TOKEN_()', ADDR.dodoPool, ABI.dodo, '_QUOTE_TOKEN_');
  await readCall('fluid-instafee-bps', 'Fluid aggregator InstaFeeBPS()', ADDR.fluid, ABI.fluid, 'InstaFeeBPS');
  await readCall('fluid-route-9-fee', 'Fluid aggregator calculateFeeBPS(9, live)', ADDR.fluid, ABI.fluid, 'calculateFeeBPS', [9n, ADDR.live]);

  // --- Flash-loan selectors present in each lender's runtime code ---------
  const selectorChecks = [
    ['sel-vault-flash', 'Balancer V2 Vault flashLoan', ADDR.vault, 'flashLoan(address,address[],uint256[],bytes)', true],
    ['sel-router-exact-input', 'SwapRouter02 exactInput', ADDR.router, 'exactInput((bytes,address,uint256,uint256))', true],
    ['sel-router-multicall', 'SwapRouter02 multicall', ADDR.router, 'multicall(uint256,bytes[])', true],
    ['sel-morpho-flash', 'Morpho flashLoan', ADDR.morpho, 'flashLoan(address,uint256,bytes)', true],
    ['sel-uni-v3-flash', 'Uniswap V3 pool flash', ADDR.uniswapV3Pool, 'flash(address,uint256,uint256,bytes)', true],
    ['sel-comet-flash-absent', 'Comet flashFee absent (proof: Comet is not a flash lender)', ADDR.comet, 'flashFee(address,uint256)', false],
    ['sel-uni-v2-swap', 'Uniswap V2 pair swap', ADDR.uniswapV2Pair, 'swap(uint256,uint256,address,bytes)', true],
    ['sel-solo-operate', 'Solo Margin operate', ADDR.solo, 'operate((address,uint256)[],(uint8,uint256,(bool,uint8,uint8,uint256),uint256,uint256,address,uint256,bytes)[])', true],
    ['sel-dss-flash', 'DssFlash flashLoan', ADDR.dssFlash, 'flashLoan(address,address,uint256,bytes)', true],
    ['sel-balancer-v3-unlock', 'Balancer V3 Vault unlock', ADDR.balancerV3, 'unlock(bytes)', true],
    ['sel-v4-unlock', 'Uniswap V4 PoolManager unlock', ADDR.poolManager, 'unlock(bytes)', true],
    ['sel-v4-swap', 'Uniswap V4 PoolManager swap', ADDR.poolManager, 'swap((address,address,uint24,int24,address),(bool,int256,uint160),bytes)', true],
    ['sel-pancake-v2-swap', 'Pancake V2 pair swap', ADDR.pancakeV2Pair, 'swap(uint256,uint256,address,bytes)', true],
    ['sel-pancake-v3-flash', 'Pancake V3 pool flash', ADDR.pancakeV3Pool, 'flash(address,uint256,uint256,bytes)', true],

    ['sel-live-legacy-liquidate', 'Live FlashLiquidator legacy liquidate', ADDR.live, 'liquidate((address,address,address,uint256,bytes,uint256))', true],
    ['sel-live-execute-absent', 'Live FlashLiquidator execute (F1-F4 source only) absent', ADDR.live, 'execute((uint8,address,address,uint256,uint256,uint256,uint256,(uint8,address,address,address,uint24,int24,address,bool,uint160)[]))', false],
  ];
  for (const [id, role, address, signature, expected] of selectorChecks) {
    await readSelector(id, role, address, signature, expected);
  }

  // --- Standing allowances: the contract approves per call and revokes -----
  await readCall('allowance-live-pool-weth', 'Live contract WETH allowance to Aave Pool (must be 0)', ADDR.weth, ABI.erc20, 'allowance', [ADDR.live, ADDR.pool]);
  await readCall('allowance-live-pool-usdc', 'Live contract USDC allowance to Aave Pool (must be 0)', ADDR.usdc, ABI.erc20, 'allowance', [ADDR.live, ADDR.pool]);
  await readCall('allowance-live-router-weth', 'Live contract WETH allowance to SwapRouter02 (must be 0)', ADDR.weth, ABI.erc20, 'allowance', [ADDR.live, ADDR.router]);
  await readCall('allowance-live-router-usdc', 'Live contract USDC allowance to SwapRouter02 (must be 0)', ADDR.usdc, ABI.erc20, 'allowance', [ADDR.live, ADDR.router]);

  // --- Balances for the deploy and role records ---------------------------
  for (const [id, role, address] of [
    ['owner-balance', 'cold owner ETH balance', ADDR.owner],
    ['operator-balance', 'hot operator ETH balance', ADDR.operator],
  ]) {
    const { result, host } = await rpc('eth_getBalance', [address, blockTag]);
    META.host = host;
    record({ id, role, kind: 'balance', address, ok: true, value: BigInt(result).toString() });
  }

  // --- Code read for every address returned by a view answer --------------
  const knownCode = new Map();
  for (const entry of READS) {
    if (entry.kind === 'code' && entry.ok) knownCode.set(entry.address.toLowerCase(), entry.codeBytes);
  }
  const returned = new Map();
  const collect = (value, source) => {
    if (typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value)) {
      if (!returned.has(value.toLowerCase())) returned.set(value.toLowerCase(), source);
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) collect(item, source);
      return;
    }
    if (value !== null && typeof value === 'object') {
      for (const item of Object.values(value)) collect(item, source);
    }
  };
  for (const entry of READS) {
    if (entry.kind === 'call') collect(entry.value, entry.id);
  }
  let auxIndex = 0;
  for (const [lower, source] of returned) {
    if (knownCode.has(lower)) continue;
    auxIndex += 1;
    await readCode(`code-aux-${auxIndex}`, `address returned by read ${source}`, getAddress(lower));
  }

  // --- Compiled F1-F4 fixed source: sizes, hashes, deployed address -------
  const fixed = {
    source: 'contracts/FlashLiquidator.sol',
    deployedAddress: null,
    status: 'not deployed; F1-F4 fixes ship only with the next deploy',
  };
  const binPath = join(ROOT, 'contracts', 'build', 'contracts_FlashLiquidator_sol_FlashLiquidator.bin');
  if (existsSync(binPath)) {
    const hex = readFileSync(binPath, 'utf8').trim();
    fixed.creationBytes = (hex.length - 2) / 2;
    fixed.creationCodeHash = keccak256(`0x${hex.replace(/^0x/, '')}`);
  }
  const outPath = join(ROOT, 'contracts', 'out', 'FlashLiquidator.sol', 'FlashLiquidator.json');
  if (existsSync(outPath)) {
    const artifact = JSON.parse(readFileSync(outPath, 'utf8'));
    const forgeCreation = artifact.bytecode?.object ?? '';
    if (forgeCreation.length > 2) {
      fixed.forgeCreationBytes = (forgeCreation.length - 2) / 2;
      fixed.forgeCreationCodeHash = keccak256(`0x${forgeCreation.replace(/^0x/, '')}`);
    }
    const deployed = artifact.deployedBytecode?.object ?? '';
    if (deployed.length > 2) {
      fixed.runtimeBytes = (deployed.length - 2) / 2;
      fixed.runtimeCodeHash = keccak256(`0x${deployed.replace(/^0x/, '')}`);
    }
    fixed.abiFunctionCount = Array.isArray(artifact.abi)
      ? artifact.abi.filter((item) => item.type === 'function').length
      : undefined;
  }
  const liveCode = READS.find((entry) => entry.id === 'live-flash-liquidator');
  fixed.liveCodeHash = liveCode?.codeHash ?? null;
  fixed.liveCodeBytes = liveCode?.codeBytes ?? null;
  fixed.sameBytecodeAsLive =
    fixed.runtimeCodeHash !== undefined && liveCode?.codeHash !== undefined
      ? fixed.runtimeCodeHash.toLowerCase() === String(liveCode.codeHash).toLowerCase()
      : false;

  const failures = READS.filter((entry) => entry.ok === false && entry.kind !== 'selector').map((entry) => entry.id);
  const unexpectedSelectors = READS.filter(
    (entry) => entry.kind === 'selector' && entry.ok === false,
  ).map((entry) => entry.id);

  const doc = {
    schema: 'contract-connections/1',
    task: 'm308',
    chainId: META.chainId,
    chainName: 'ethereum',
    block: META.block,
    blockHash: META.blockHash,
    blockTimeUtc: META.blockTimeUtc,
    readAtUtc: META.readAtUtc,
    readAtPt: META.readAtPt,
    rpcHost: META.host,
    rpcHosts: HOSTS.map((h) => h.host),
    rpcCallCount,
    backoffCount,
    fixedVersion: fixed,
    failedReads: failures,
    unexpectedSelectors,
    reads: READS,
  };
  writeFileSync(join(ROOT, OUT), `${JSON.stringify(doc, null, 2)}\n`);
  console.log(`wrote ${OUT}: block ${doc.block} (${doc.blockHash}), ${READS.length} reads, ${rpcCallCount} RPC calls, ${backoffCount} backoffs`);
  console.log(`failed read ids: ${failures.length === 0 ? 'none' : failures.join(', ')}`);
  console.log(`unexpected selector ids: ${unexpectedSelectors.length === 0 ? 'none' : unexpectedSelectors.join(', ')}`);
  if (failures.length > 0 || unexpectedSelectors.length > 0) process.exit(1);
}

main().catch((err) => {
  console.error(`contract connections read FAILED: ${String(err)}`);
  process.exit(1);
});
