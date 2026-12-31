// PURPOSE: Test file that checks contract connections.test for aave-keeper-base.
/**
 * Contract connection guards (m308).
 *
 * Every test reads the pinned chain evidence in
 * `data/contract-connections-2026-12-23.json` (block 26,691,911, read
 * 2026-12-23 00:31:31 PST from ethereum-rpc.publicnode.com) and the chain 1
 * config. A wrong address, a wrong function signature, a wrong chain id or a
 * missing approval makes the test fail.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { toFunctionSelector } from 'viem';
import { chainEntry } from '../src/chains.js';

const ROOT = process.cwd();
const json = <T>(path: string): T => JSON.parse(readFileSync(`${ROOT}/${path}`, 'utf8'));
const text = (path: string): string => readFileSync(`${ROOT}/${path}`, 'utf8');
interface ReadEntry {
  id: string; kind: string; role: string; address: string; signature?: string; value?: JsonValue;
  codeBytes?: number; codeHash?: string; ok: boolean; reverted?: boolean; selector?: string;
  selectorPresent?: boolean; expected?: boolean; block: number; blockHash: string;
}
type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
interface Evidence {
  chainId: number; chainName: string; block: number; blockHash: string; blockTimeUtc: string;
  readAtUtc: string; readAtPt: string; rpcHost: string; backoffCount: number; failedReads: string[];
  unexpectedSelectors: string[]; reads: ReadEntry[];
  fixedVersion: { deployedAddress: string | null; sameBytecodeAsLive: boolean; liveCodeBytes: number; runtimeBytes: number; liveCodeHash: string; runtimeCodeHash: string; forgeCreationBytes: number; abiFunctionCount: number };
}
interface ProviderEvidence { id: number; family: string; enabled: boolean; address: string | null; codeBytes: number | null }
interface ChainConfig {
  chainId: number;
  constructor: { owner: string; operator: string; minProfitBps: number; vault: { address: string }; pool: { address: string }; router: { address: string }; oracle: { address: string } };
  configureUniversal: { morpho: { address: string }; poolManager: { address: string }; weth: { address: string }; usdc: { address: string }; swapFee: number; providers: number[]; providerEvidence: ProviderEvidence[] };
  swapPools: { address: string }[];
}
interface AbiItem { type: string; name?: string; inputs?: { name: string }[] }

const EV = json<Evidence>('data/contract-connections-2026-12-23.json');
const CFG = json<ChainConfig>('config/chains/ethereum.json');
const SRC = text('contracts/FlashLiquidator.sol');
const ABI: AbiItem[] = json<AbiItem[]>('contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator.abi');

const LIVE = '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa';
const POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2';
const PROVIDER = '0x2f39d218133AFaB8F2B819B1066c7E434Ad94E9e';
const ORACLE = '0x54586bE62E3c3580375aE3723C145253060Ca0C2';
const DATA_PROVIDER = '0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD';
const VAULT = '0xBA12222222228d8Ba445958a75a0704d566BF2C8';
const ROUTER = '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45';
const OWNER = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a';
const OPERATOR = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f';
const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const DAI = '0x6B175474E89094C44Da98b954EedeAC495271d0F';
const FIXED_RUNTIME_HASH = '0x07af55d47ae5cc46987175244369fa98572382c9aa97a5ac21675b50cf69e871';
const LIVE_CODE_HASH = '0xd27317611a102d5648e88f5ec59dbea449801357da64578054a886452adcda47';

const low = (value: unknown): string => String(value ?? '').toLowerCase();
const same = (actual: unknown, expected: unknown, message: string): void =>
  assert.equal(low(actual), low(expected), message);
const read = (id: string): ReadEntry => {
  const found = EV.reads.find((entry) => entry.id === id);
  assert.ok(found, `connection read ${id} is missing from the evidence`);
  assert.equal(found.ok, true, `connection read ${id} failed; a failed read is not a value`);
  return found;
};
const value = (id: string): JsonValue => read(id).value ?? null;
const obj = (id: string): Record<string, string> => value(id) as Record<string, string>;
const arr = (id: string): string[] => value(id) as string[];
const codeAt = (address: unknown): ReadEntry | undefined =>
  EV.reads.find((entry) => entry.kind === 'code' && entry.ok && low(entry.address) === low(address));
const between = (source: string, start: string, end: string, message: string): string => {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, `${message}: start marker not found: ${start}`);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(to, -1, `${message}: end marker not found: ${end}`);
  return source.slice(from, to + end.length);
};
const flat = (source: string): string => source.replace(/\s+/g, ' ');

test('contract connection: chain id is 1 in the evidence, the config and the chain table', () => {
  assert.equal(EV.chainId, 1, 'evidence chain id must be 1');
  assert.equal(CFG.chainId, 1, 'config/chains/ethereum.json chain id must be 1');
  assert.equal(EV.chainName, 'ethereum');
  const mainnet = chainEntry(1);
  assert.equal(mainnet.chainId, 1, 'chainEntry(1) must be Ethereum mainnet');
  assert.equal(low(mainnet.flashLiquidator), low(LIVE), 'chainEntry(1).flashLiquidator must be the live mainnet address');
  const chains = text('src/chains.ts');
  assert.match(chains, /flashLiquidator: '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa'/, 'chain 1 entry must hold the live mainnet address');
  assert.match(chains, /flashLiquidator: '0x112099031934f552A4e97c25E7F1746b02e89d91'/, 'Base 8453 entry must hold the live Base universal address');
  for (const entry of EV.reads) {
    assert.equal(entry.block, EV.block, `read ${entry.id} was taken at block ${entry.block}, not the pinned block ${EV.block}`);
    assert.equal(entry.blockHash, EV.blockHash, `read ${entry.id} has a block hash that differs from the pinned block hash`);
  }
});

test('contract connection: every read is pinned, recorded in PT, and none failed', () => {
  assert.equal(EV.failedReads.length, 0, 'the evidence lists failed reads');
  assert.equal(EV.unexpectedSelectors.length, 0, 'the evidence lists unexpected selectors');
  assert.equal(EV.backoffCount, 0, 'the read hit a rate limit; the evidence is not a clean paced run');
  assert.equal(EV.rpcHost, 'ethereum-rpc.publicnode.com');
  assert.ok(EV.reads.length >= 200, `expected at least 200 reads, got ${EV.reads.length}`);
  assert.match(EV.blockHash, /^0x[0-9a-f]{64}$/, 'block hash must be a 32-byte hex value');
  assert.match(EV.blockTimeUtc, /^2026-12-23T\d\d:\d\d:\d\d\.000Z$/, 'block time must be recorded in UTC');
  assert.match(EV.readAtUtc, /^2026-12-23T\d\d:\d\d:\d\d\.\d{3}Z$/, 'read time must be recorded in UTC');
  assert.match(EV.readAtPt, /^2026-12-23 \d\d:\d\d:\d\d P[SD]T$/, 'read time must be recorded in PT');
  const utc = new Date(EV.readAtUtc);
  assert.ok(Number.isFinite(utc.getTime()), 'readAtUtc must parse');
  const pt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(utc);
  const get = (type: string) => pt.find((part) => part.type === type)?.value ?? '';
  const expectedPt = `${get('year')}-${get('month')}-${get('day')} ${get('hour') === '24' ? '00' : get('hour')}:${get('minute')}:${get('second')} ${get('timeZoneName') === 'PDT' ? 'PDT' : 'PST'}`;
  assert.equal(EV.readAtPt, expectedPt, 'readAtPt must match readAtUtc in America/Los_Angeles');
  for (const entry of EV.reads) {
    assert.equal(entry.ok, true, `read ${entry.id} is not ok (FAILED must never be shown as a value)`);
  }
  for (const id of ['live-max-loan-weth', 'live-max-loan-usdc', 'euler-hook']) {
    const entry = read(id);
    assert.equal(entry.reverted, true, `read ${id} is expected to revert on the legacy bytecode; a value means the ABI changed`);
    assert.match(String(entry.value), /^reverted \(expected/, `read ${id} must say the revert is expected, not report zero`);
  }
});

test('contract connection: live FlashLiquidator address, code and ABI answers', () => {
  const code = read('live-flash-liquidator');
  same(code.address, LIVE, 'live FlashLiquidator address changed');
  assert.equal(code.codeBytes, 7678, 'live FlashLiquidator code size must be 7,678 bytes');
  same(code.codeHash, LIVE_CODE_HASH, 'live FlashLiquidator runtime code hash changed');
  same(value('live-owner'), OWNER, 'live owner() must be the cold owner');
  same(value('live-operator'), OPERATOR, 'live operator() must be the hot keeper');
  assert.notEqual(low(value('live-owner')), low(value('live-operator')), 'owner and operator must be two different wallets');
  assert.equal(read('owner-wallet').codeBytes, 0, 'cold owner must be an EOA (no code)');
  assert.equal(read('operator-wallet').codeBytes, 0, 'operator must be an EOA (no code)');
  assert.equal(value('live-paused'), false, 'live contract must be unpaused');
  assert.equal(value('live-min-profit-bps'), '10', 'live profit floor must be 10 bps');
  same(value('live-pool'), POOL, 'live pool() must be the Aave V3 Pool');
  same(value('live-vault'), VAULT, 'live vault() must be the Balancer V2 Vault');
  same(value('live-router'), ROUTER, 'live router() must be SwapRouter02');
  same(value('live-oracle'), ORACLE, 'live oracle() must be the Aave oracle');
  assert.equal(value('live-swap-target-router'), true, 'live swapTargetAllowed(router) must be true');
  same(CFG.constructor.owner, OWNER, 'config constructor owner must be the cold owner');
  same(CFG.constructor.operator, OPERATOR, 'config constructor operator must be the hot keeper');
  assert.equal(CFG.constructor.minProfitBps, 1, 'config minProfitBps must be 1 (m355 live read 2026-12-25 11:54 PST)');
  same(CFG.constructor.vault.address, VAULT, 'config vault address changed');
  same(CFG.constructor.pool.address, POOL, 'config pool address changed');
  same(CFG.constructor.router.address, ROUTER, 'config router address changed');
  same(CFG.constructor.oracle.address, ORACLE, 'config oracle address changed');
});

test('contract connection: Aave V3 Pool and PoolAddressesProvider', () => {
  assert.ok((read('aave-pool').codeBytes ?? 0) > 0, 'Aave Pool must have code');
  assert.ok((read('pool-addresses-provider').codeBytes ?? 0) > 0, 'PoolAddressesProvider must have code');
  same(value('pool-provider'), PROVIDER, 'Pool.ADDRESSES_PROVIDER() must be the provider');
  same(value('provider-pool'), POOL, 'provider.getPool() must be the Pool');
  same(value('provider-oracle'), ORACLE, 'provider.getPriceOracle() must be the oracle');
  same(value('provider-data-provider'), DATA_PROVIDER, 'provider.getPoolDataProvider() must be the data provider');
  assert.equal(arr('pool-reserves-count').length, 69, 'Pool.getReservesList() must hold 69 reserves');
  const reserves: string[] = arr('pool-reserves-count').map(low);
  assert.ok(reserves.includes(low(WETH)), 'Pool reserves must include WETH');
  assert.ok(reserves.includes(low(USDC)), 'Pool reserves must include USDC');
  assert.deepEqual(value('pool-reserves-usdc-weth'), { reserves: 69, hasUsdc: true, hasWeth: true });
  assert.equal(value('pool-premium'), '5', 'Pool.FLASHLOAN_PREMIUM_TOTAL() must be 5 bps');
  const wethReserve = obj('pool-reserve-data-weth');
  const usdcReserve = obj('pool-reserve-data-usdc');
  assert.notEqual(low(wethReserve.aTokenAddress), '0x0000000000000000000000000000000000000000');
  assert.notEqual(low(usdcReserve.aTokenAddress), '0x0000000000000000000000000000000000000000');
  assert.equal(wethReserve.variableDebtTokenAddress, '0xeA51d7853EEFb32b6ee06b1C12E6dcCA88Be0fFE');
});

test('contract connection: Aave oracle and data provider', () => {
  assert.ok((read('aave-oracle').codeBytes ?? 0) > 0, 'oracle must have code');
  assert.ok((read('aave-data-provider').codeBytes ?? 0) > 0, 'data provider must have code');
  same(value('oracle-provider'), PROVIDER, 'oracle.ADDRESSES_PROVIDER() must be the provider');
  assert.equal(value('oracle-unit'), '100000000', 'oracle base currency unit must be 1e8 (USD, 8 decimals)');
  const wethPrice = Number(value('oracle-weth-price'));
  const usdcPrice = Number(value('oracle-usdc-price'));
  assert.ok(Number.isFinite(wethPrice) && wethPrice > 100e8 && wethPrice < 100000e8, `WETH oracle price out of sane range: ${value('oracle-weth-price')}`);
  assert.ok(Number.isFinite(usdcPrice) && usdcPrice > 0.5e8 && usdcPrice < 2e8, `USDC oracle price out of sane range: ${value('oracle-usdc-price')}`);
  const tokens = arr('data-provider-weth');
  assert.equal(tokens.length, 3, 'getReserveTokensAddresses(WETH) must return aToken, stable debt, variable debt');
  same(tokens[0], obj('pool-reserve-data-weth').aTokenAddress, 'data provider aToken must equal Pool reserve aToken');
  same(tokens[2], obj('pool-reserve-data-weth').variableDebtTokenAddress, 'data provider variable debt token must equal Pool reserve variable debt');
  same(value('data-provider-weth-config'), ['18', '8100', '8400', '10500', '1500', true, true, false, true, false], 'WETH reserve config changed');
});

test('contract connection: Balancer V2 Vault', () => {
  const vault = read('balancer-v2-vault');
  same(vault.address, VAULT, 'Balancer V2 Vault address changed');
  assert.ok((vault.codeBytes ?? 0) > 0, 'Balancer V2 Vault must have code');
  same(value('vault-collector'), '0xce88686553686DA562CE7Cea497CE749DA109f9F', 'Vault protocol fee collector changed');
  assert.ok(BigInt(String(value('vault-weth-balance'))) > 0n, 'Vault must hold WETH for flash loans');
});

test('contract connection: SwapRouter02, Uniswap V3 factory and WETH/USDC pool', () => {
  assert.ok((read('swap-router02').codeBytes ?? 0) > 0, 'SwapRouter02 must have code');
  same(value('router-weth9'), WETH, 'SwapRouter02.WETH9() must be WETH');
  same(value('router-factory'), '0x1F98431c8aD98523631AE4a59f267346ea31F984', 'SwapRouter02 factory must be the Uniswap V3 factory');
  same(value('router-factory-v2'), '0x5C69bEe701ef814a2B6a3EDD4B1652CB9cc5aA6f', 'SwapRouter02 V2 factory must be the Uniswap V2 factory');
  assert.ok((read('uniswap-v3-factory').codeBytes ?? 0) > 0, 'Uniswap V3 factory must have code');
  assert.equal(value('factory-spacing-500'), 10, 'Uniswap V3 fee 500 tick spacing must be 10');
  same(value('factory-pool-weth-usdc'), '0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640', 'V3 factory WETH/USDC 500 pool changed');
  const pool = read('uniswap-v3-pool');
  same(pool.address, value('factory-pool-weth-usdc'), 'V3 pool address must equal the factory answer');
  same(value('uni-v3-token0'), USDC, 'V3 pool token0 must be USDC');
  same(value('uni-v3-token1'), WETH, 'V3 pool token1 must be WETH');
  assert.equal(value('uni-v3-fee'), 500, 'V3 pool fee must be 500');
  same(value('uni-v3-factory'), value('router-factory'), 'V3 pool factory must equal router factory');
  assert.ok(BigInt(String(value('uni-v3-liquidity'))) > 0n, 'V3 pool must have liquidity');
  same(CFG.swapPools[0]?.address, value('factory-pool-weth-usdc'), 'config swap pool must be the factory pool');
  assert.equal(CFG.configureUniversal.swapFee, 500, 'config swapFee must be 500');
  assert.equal(CFG.configureUniversal.swapFee, value('uni-v3-fee'), 'config swapFee must equal the pool fee read');
});

test('contract connection: tokens WETH, USDC and DAI', () => {
  for (const id of ['weth', 'usdc', 'dai']) assert.ok((read(id).codeBytes ?? 0) > 0, `${id} must have code`);
  same(read('weth').address, WETH, 'WETH address changed');
  same(read('usdc').address, USDC, 'USDC address changed');
  same(read('dai').address, DAI, 'DAI address changed');
  assert.equal(value('weth-symbol'), 'WETH');
  assert.equal(value('weth-decimals'), 18);
  assert.equal(value('usdc-symbol'), 'USDC');
  assert.equal(value('usdc-decimals'), 6);
  assert.equal(value('dai-symbol'), 'DAI');
  assert.equal(value('dai-decimals'), 18);
  same(CFG.configureUniversal.weth.address, WETH, 'config WETH changed');
  same(CFG.configureUniversal.usdc.address, USDC, 'config USDC changed');
});

test('contract connection: all 18 provider ids map to the config and on-chain code', () => {
  const expectedIds = [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18];
  assert.deepEqual([...CFG.configureUniversal.providers].sort((a, b) => a - b), expectedIds, 'config providers must be the 17 enabled ids (9 disabled)');
  const evidence = CFG.configureUniversal.providerEvidence;
  assert.equal(evidence.length, 18, 'providerEvidence must cover all 18 ids');
  const enabled = evidence.filter((p) => p.enabled);
  assert.equal(enabled.length, 17, '17 providers must be enabled on chain 1');
  for (const provider of enabled) {
    const code = codeAt(provider.address);
    assert.ok(code, `provider ${provider.id} (${provider.family}) has no code read at ${provider.address}`);
    assert.equal(code.codeBytes, provider.codeBytes, `provider ${provider.id} code size differs from the config`);
    assert.ok(code.codeBytes > 0, `provider ${provider.id} (${provider.family}) has no code on chain 1`);
  }
  const equalizer = evidence.find((p) => p.id === 9);
  assert.ok(equalizer, 'Equalizer id 9 must be in providerEvidence');
  assert.equal(equalizer.enabled, false, 'Equalizer id 9 must stay disabled on chain 1');
  assert.equal(equalizer.address, null, 'Equalizer id 9 must not be wired to an address');
});

test('contract connection: Morpho, Uniswap V4 PoolManager and Balancer V3 Vault', () => {
  same(read('morpho').address, CFG.configureUniversal.morpho.address, 'Morpho address must match config');
  same(read('morpho').address, '0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb', 'Morpho address changed');
  assert.ok((read('morpho').codeBytes ?? 0) > 0);
  same(value('morpho-owner'), '0xcBa28b38103307Ec8dA98377ffF9816C164f9AFa', 'Morpho owner changed');
  assert.ok((read('morpho-owner').codeBytes ?? 0) > 0 || (codeAt(value('morpho-owner'))?.codeBytes ?? 0) > 0, 'Morpho owner address must be recorded');

  same(read('pool-manager').address, CFG.configureUniversal.poolManager.address, 'V4 PoolManager must match config');
  same(read('pool-manager').address, '0x000000000004444c5dc75cB358380D2e3dE08A90', 'V4 PoolManager address changed');
  assert.ok((read('pool-manager').codeBytes ?? 0) > 0);
  same(value('v4-owner'), '0x1a9C8182C09F50C8318d769245beA52c32BE35BC', 'V4 PoolManager owner changed');
  assert.ok((read('v4-owner').codeBytes ?? 0) > 0 || (codeAt(value('v4-owner'))?.codeBytes ?? 0) > 0, 'V4 owner address must be recorded');

  assert.ok((read('balancer-v3-vault').codeBytes ?? 0) > 0, 'Balancer V3 Vault must have code');
  same(value('balancer-v3-fee-controller'), '0x212F884252792ebaaA811FB0678444b21c7C2879', 'Balancer V3 fee controller changed');
  const evidenceByAddress = new Map<string, ProviderEvidence>(CFG.configureUniversal.providerEvidence.map((p) => [low(p.address), p] as const));
  for (const [id, address] of [['morpho', CFG.configureUniversal.morpho.address], ['pool-manager', CFG.configureUniversal.poolManager.address], ['balancer-v3-vault', CFG.configureUniversal.providers.includes(13) ? '0xbA1333333333a1BA1108E8412f11850A5C319bA9' : '']] as const) {
    const provider = evidenceByAddress.get(low(address));
    assert.ok(provider, `${id} must appear in providerEvidence`);
    assert.equal(read(id).codeBytes, provider.codeBytes, `${id} code size must match providerEvidence`);
  }
});

test('contract connection: Compound, Euler, Spark, Uniswap V2, Solo, DssFlash, Pancake, DODO and Fluid', () => {
  // Compound V3 Comet (id 5) is a proof provider: it has no flashLoan.
  assert.ok((read('compound-comet').codeBytes ?? 0) > 0);
  same(value('comet-base-token'), WETH, 'Compound Comet base token must be WETH');
  // Euler V2 EVault (id 6) holds WETH and has no `hook()` getter.
  assert.ok((read('euler-evault').codeBytes ?? 0) > 0);
  same(value('euler-asset'), WETH, 'Euler EVault asset must be WETH');
  assert.ok(BigInt(String(value('euler-total-assets'))) > 0n, 'Euler EVault total assets must be positive');
  // Spark (id 7).
  assert.ok((read('spark-pool').codeBytes ?? 0) > 0);
  same(value('spark-provider'), '0x02C3eA4e34C0cBd694D2adFa2c690EECbC1793eE', 'Spark provider changed');
  assert.notEqual(low(obj('spark-reserve-weth').aTokenAddress), '0x0000000000000000000000000000000000000000', 'Spark WETH aToken must exist');
  // Uniswap V2 pair (id 8).
  assert.ok((read('uniswap-v2-pair').codeBytes ?? 0) > 0);
  same(value('uni-v2-token0'), USDC, 'Uniswap V2 pair token0 must be USDC');
  same(value('uni-v2-token1'), WETH, 'Uniswap V2 pair token1 must be WETH');
  assert.ok(BigInt(arr('uni-v2-reserves')[0] ?? '0') > 0n && BigInt(arr('uni-v2-reserves')[1] ?? '0') > 0n, 'Uniswap V2 pair must hold both tokens');
  same(value('uni-v2-factory'), '0x5C69bEe701ef814a2B6a3EDD4B1652CB9cc5aA6f', 'Uniswap V2 pair factory changed');
  // dYdX Solo Margin (id 10): market 0 is WETH, market 1 is closing.
  assert.ok((read('solo-margin').codeBytes ?? 0) > 0);
  assert.equal(value('solo-markets'), '4', 'Solo Margin must report 4 markets');
  same(value('solo-market-0-token'), WETH, 'Solo market 0 must be WETH');
  assert.equal(value('solo-market-0-closing'), true, 'Solo market 0 is expected to be closing for borrow');
  // Maker DssFlash (id 11).
  assert.ok((read('dss-flash').codeBytes ?? 0) > 0);
  assert.ok(BigInt(String(value('dss-max-flash-dai'))) > 0n, 'DssFlash maxFlashLoan(DAI) must be positive');
  same(value('dss-vat'), '0x35D1b3F3D7966A1DFe207aa4514C12a259A0492B', 'DssFlash vat changed');
  // PancakeSwap V2 (id 15) and V3 (id 16).
  assert.ok((read('pancake-v2-pair').codeBytes ?? 0) > 0);
  same(value('pancake-v2-token0'), USDC, 'Pancake V2 pair token0 must be USDC');
  same(value('pancake-v2-token1'), WETH, 'Pancake V2 pair token1 must be WETH');
  assert.ok(BigInt(arr('pancake-v2-reserves')[0] ?? '0') > 0n && BigInt(arr('pancake-v2-reserves')[1] ?? '0') > 0n, 'Pancake V2 pair must hold both tokens');
  assert.ok((read('pancake-v3-pool').codeBytes ?? 0) > 0);
  same(value('pancake-v3-token0'), USDC, 'Pancake V3 pool token0 must be USDC');
  same(value('pancake-v3-token1'), WETH, 'Pancake V3 pool token1 must be WETH');
  assert.equal(value('pancake-v3-fee'), 500, 'Pancake V3 pool fee must be 500');
  same(value('pancake-v3-factory'), '0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865', 'Pancake V3 factory changed');
  // DODO (id 17).
  assert.ok((read('dodo-pool').codeBytes ?? 0) > 0);
  same(value('dodo-base'), DAI, 'DODO base token must be DAI');
  same(value('dodo-quote'), '0xdAC17F958D2ee523a2206206994597C13D831ec7', 'DODO quote token must be USDT');
  // Fluid (id 18).
  assert.ok((read('fluid-aggregator').codeBytes ?? 0) > 0);
  assert.equal(value('fluid-instafee-bps'), 5, 'Fluid InstaFeeBPS must be 5');
  assert.equal(value('fluid-route-9-fee'), '5', 'Fluid route 9 fee must be 5');
});

test('contract connection: live contract holds no allowance to Pool or router', () => {
  for (const id of ['allowance-live-pool-weth', 'allowance-live-pool-usdc', 'allowance-live-router-weth', 'allowance-live-router-usdc']) {
    assert.equal(value(id), '0', `${id} must be zero: a leftover live approval would be an open risk`);
  }
  for (const entry of EV.reads.filter((x) => x.kind === 'call')) {
    assert.equal(entry.ok, true, `call read ${entry.id} failed`);
  }
});

test('contract connection: every external call selector matches its signature', () => {
  const EXPECTED: Record<string, { selector: string; present: boolean }> = {
    'sel-vault-flash': { selector: '0x5c38449e', present: true },
    'sel-router-exact-input': { selector: '0xb858183f', present: true },
    'sel-router-multicall': { selector: '0x5ae401dc', present: true },
    'sel-morpho-flash': { selector: '0xe0232b42', present: true },
    'sel-uni-v3-flash': { selector: '0x490e6cbc', present: true },
    'sel-comet-flash-absent': { selector: '0xd9d98ce4', present: false },
    'sel-uni-v2-swap': { selector: '0x022c0d9f', present: true },
    'sel-solo-operate': { selector: '0xa67a6a45', present: true },
    'sel-dss-flash': { selector: '0x5cffe9de', present: true },
    'sel-balancer-v3-unlock': { selector: '0x48c89491', present: true },
    'sel-v4-unlock': { selector: '0x48c89491', present: true },
    'sel-v4-swap': { selector: '0xf3cd914c', present: true },
    'sel-pancake-v2-swap': { selector: '0x022c0d9f', present: true },
    'sel-pancake-v3-flash': { selector: '0x490e6cbc', present: true },
    'sel-live-legacy-liquidate': { selector: '0xd8aafea4', present: true },
    'sel-live-execute-absent': { selector: '0x56781bb7', present: false },
  };
  const seen = new Set<string>();
  for (const entry of EV.reads.filter((x) => x.kind === 'selector')) {
    const expected = EXPECTED[entry.id];
    assert.ok(expected, `unexpected selector read ${entry.id}`);
    seen.add(entry.id);
    const computed = toFunctionSelector(entry.signature ?? '');
    assert.equal(computed, entry.selector, `${entry.id}: the signature ${entry.signature} computes ${computed}, not ${entry.selector}`);
    assert.equal(entry.selector, expected.selector, `${entry.id}: selector changed from ${expected.selector}`);
    assert.equal(entry.selectorPresent, expected.present, `${entry.id}: selector presence on chain changed`);
    assert.equal(entry.selectorPresent, entry.expected, `${entry.id}: selector presence differs from the expected value`);
  }
  assert.deepEqual([...seen].sort(), Object.keys(EXPECTED).sort(), 'the evidence must hold every expected selector read');
  assert.equal(toFunctionSelector('liquidationCall(address,address,address,uint256,bool)'), '0x00a718a9', 'Aave liquidationCall selector changed');
  assert.equal(toFunctionSelector('flashLoanSimple(address,address,uint256,bytes,uint16)'), '0x42b0b77c', 'Aave flashLoanSimple selector changed');
  assert.equal(toFunctionSelector('flashLoan(address,address[],uint256[],uint256[],address,bytes,uint16)'), '0xab9c4b5d', 'Aave batch flashLoan selector changed');
  // The contract must call these exact signatures, not a lookalike.
  const source = flat(SRC);
  const CALLS: Array<[string, string]> = [
    ['Aave liquidation', 'function liquidationCall( address collateralAsset, address debtAsset, address user, uint256 debtToCover, bool receiveAToken ) external;'],
    ['Aave flashLoanSimple', 'function flashLoanSimple(address receiver, address asset, uint256 amount, bytes calldata params, uint16 referralCode) external;'],
    ['Balancer V2 flashLoan', 'function flashLoan( address recipient, address[] calldata tokens, uint256[] calldata amounts, bytes calldata userData ) external;'],
    ['Pool liquidationCall use', 'pool.liquidationCall(collateralAsset, debtAsset, user, amount, false)'],
    ['Pool flashLoanSimple use', 'pool.flashLoanSimple(address(this), asset, amount, data, 0);'],
    ['Pool flashLoan use', 'pool.flashLoan(address(this), assets, amounts, modes, address(this), data, 0);'],
    ['Vault flashLoan use', 'vault.flashLoan(address(this), tokens, amounts, data);'],
    ['Morpho flashLoan use', 'IMorphoRoute(morpho).flashLoan(asset, amount, data);'],
    ['Euler flashLoan use', 'IEulerVaultRoute(providerAddress).flashLoan(amount, data);'],
    ['DssFlash flashLoan use', 'IDssFlashRoute(providerAddress).flashLoan(address(this), asset, amount, data)'],
    ['Fluid flashLoan use', 'IFluidFlashRoute(providerAddress).flashLoan(ft, fa, 9, data, "");'],
  ];
  for (const [label, needle] of CALLS) {
    assert.ok(source.includes(needle), `${label}: contract source must contain the exact call: ${needle}`);
  }
});

test('contract connection: approvals are set before calls and revoked after', () => {
  const liquidation = between(
    SRC,
    '_approve(debtAsset, address(pool), debtToCover);',
    '_approve(debtAsset, address(pool), 0);',
    'Aave liquidation approval pair',
  );
  assert.ok(
    liquidation.includes('_attemptLiquidation(collateralAsset, debtAsset, user, debtToCover, 1)'),
    'the 90% retry helper must sit between the debt approval and its revoke',
  );
  const attempt = between(SRC, 'function _attemptLiquidation(', 'function _swapPackedPath(', '90% retry helper');
  assert.ok(
    attempt.includes('try pool.liquidationCall(collateralAsset, debtAsset, user, amount, false)'),
    'pool.liquidationCall must run in the retry helper between the debt approval and its revoke',
  );

  const v3Swap = between(
    SRC,
    '_approve(q.collateralAsset, address(router), amountIn);',
    '_approve(q.collateralAsset, address(router), 0);',
    'SwapRouter02 approval pair',
  );
  assert.ok(v3Swap.includes('router.multicall(q.deadline, calls);'), 'the router multicall must sit between the router approval and its revoke');
  assert.ok(flat(v3Swap).includes('ISwapRouter02Route.exactInput'), 'the swap call must use exactInput');

  const legSwap = between(
    SRC,
    '_approve(leg.tokenIn, address(router), amountIn);',
    '_approve(leg.tokenIn, address(router), 0);',
    'leg router approval pair',
  );
  assert.ok(legSwap.includes('router.'), 'the leg swap must call the router between approval and revoke');

  assert.equal((SRC.match(/_approve\(q\.asset, provider, owed\);/g) ?? []).length, 2, 'both settlement paths must approve the puller exactly once');
  assert.equal((SRC.match(/_transfer\(q\.asset, provider, owed\);/g) ?? []).length, 2, 'both settlement paths must transfer to the non-puller');
  const settle = flat(SRC);
  const pullerBlock = 'if (_pulls(q.provider)) { _approve(q.asset, provider, owed); } else { _transfer(q.asset, provider, owed); }';
  assert.equal(settle.split(pullerBlock).length - 1, 2, 'route and liquidation settlement must choose allowance for pullers and transfer otherwise');
});

test('contract connection: provider ids and puller set match the lender families', () => {
  const ids: Record<string, number> = {};
  for (const match of SRC.matchAll(/uint8 internal constant PROVIDER_([A-Z0-9_]+) = (\d+);/g)) {
    ids[match[1] ?? ''] = Number(match[2] ?? '0');
  }
  assert.deepEqual(ids, {
    AAVE: 1, BALANCER: 2, MORPHO: 3, UNISWAP_V3: 4, COMPOUND: 5, EULER: 6, SPARK: 7, UNISWAP_V2: 8,
    EQUALIZER: 9, SOLO: 10, DSS_FLASH: 11, AAVE_BATCH: 12, BALANCER_V3: 13, UNISWAP_V4: 14,
    PANCAKE_V2: 15, PANCAKE_V3: 16, DODO: 17, FLUID: 18,
  }, 'provider id table changed');
  const pulls = between(SRC, 'function _pulls(uint8 provider)', '\n    }', 'puller table');
  const names = [...pulls.matchAll(/provider == (PROVIDER_[A-Z0-9_]+)/g)].map((match) => match[1]).sort();
  assert.deepEqual(names, [
    'PROVIDER_AAVE', 'PROVIDER_AAVE_BATCH', 'PROVIDER_COMPOUND', 'PROVIDER_DSS_FLASH',
    'PROVIDER_EQUALIZER', 'PROVIDER_MORPHO', 'PROVIDER_SOLO', 'PROVIDER_SPARK',
  ].sort(), 'puller set changed: Comet, Equalizer, DssFlash, Aave, Aave batch, Morpho, Solo and Spark pull; Euler and the transfer families do not');
  for (const name of ['PROVIDER_EULER', 'PROVIDER_BALANCER', 'PROVIDER_UNISWAP_V3', 'PROVIDER_UNISWAP_V2', 'PROVIDER_BALANCER_V3', 'PROVIDER_UNISWAP_V4', 'PROVIDER_PANCAKE_V2', 'PROVIDER_PANCAKE_V3', 'PROVIDER_DODO', 'PROVIDER_FLUID']) {
    assert.ok(!pulls.includes(name), `${name} must not be in _pulls (it is repaid by transfer or the provider checks its own balance)`);
  }
});

test('contract connection: F1-F4 fixes are in the source and the fixed bytecode is not deployed', () => {
  assert.ok(SRC.includes('if (_pulls(r.provider)) _approve(r.debtAsset, provider, 0);'), 'F1: liquidateRoute must revoke against the provider');
  assert.ok(SRC.includes('if (_pulls(route.provider)) _approve(route.asset, provider, 0);'), 'F1: execute must revoke against the provider');
  assert.ok(!/_approve\([^;]*_activeProvider[^;]*, 0\)/.test(SRC), 'F1: no allowance revoke may use the cleared _activeProvider slot');
  assert.ok(SRC.includes('if (p.debtToCover == 0) revert BadRoute();'), 'F2: liquidate must refuse a zero debtToCover');
  assert.ok(SRC.includes('if (minProfitUsd == 0) return fromBps;'), 'F3: _floor must skip the oracle when minProfitUsd is zero');
  assert.ok(SRC.includes('_close(q, q.amount, 2);'), 'F4: Solo must repay amount + 2');
  assert.ok(SRC.includes('amount + 2'), 'F4: Solo must deposit and approve amount + 2');

  const fixed = EV.fixedVersion;
  assert.equal(fixed.deployedAddress, null, 'the fixed source must not be recorded as deployed');
  assert.equal(fixed.sameBytecodeAsLive, false, 'the fixed runtime must differ from the live legacy runtime');
  assert.equal(fixed.liveCodeBytes, 7678, 'live code size recorded in fixedVersion must be 7,678 bytes');
  assert.equal(fixed.runtimeBytes, 22702, 'fixed runtime size must be 22,702 bytes');
  same(fixed.liveCodeHash, LIVE_CODE_HASH, 'fixedVersion live code hash must equal the live code read');
  same(fixed.runtimeCodeHash, FIXED_RUNTIME_HASH, 'fixed runtime hash changed; rebuild and update this guard');
  same(fixed.liveCodeHash, read('live-flash-liquidator').codeHash, 'fixedVersion live hash must equal the code read');
  assert.notEqual(low(fixed.runtimeCodeHash), low(fixed.liveCodeHash), 'fixed and live bytecode must differ');
  assert.equal(fixed.forgeCreationBytes, 48886, 'forge creation size must be 48,886 bytes');
  assert.equal(fixed.abiFunctionCount, ABI.filter((item) => item.type === 'function').length, 'ABI function count must match the fixed artifact');
  const ctor = ABI.find((item) => item.type === 'constructor');
  assert.ok(ctor && ctor.inputs, 'ABI constructor must exist');
  assert.deepEqual(ctor.inputs.map((input) => input.name), ['owner_', 'operator_', 'vault_', 'pool_', 'router_', 'oracle_', 'minProfitBps_'], 'constructor input names changed');
  assert.equal(read('sel-live-execute-absent').selectorPresent, false, 'execute is not on the live legacy bytecode');
});
