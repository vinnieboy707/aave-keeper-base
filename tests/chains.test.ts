/**
 * Chain entries, the five deploy guards, and the address verification.
 *
 * Each guard is proven with the input it exists to refuse. Remove one and this
 * file fails; `npm run test:mutation` proves that by deleting each guard in the
 * source and requiring this suite to go red.
 *
 * The gas floor is judged on the wallet that signs and pays. The test below
 * funds the owner and empties the deployer, then requires a refusal: a guard
 * that read the owner's balance would pass that input and fail here.
 *
 * `verifyChainEntry` is driven by a scripted viem transport, so every address
 * check is exercised without a network.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { privateKeyToAccount } from 'viem/accounts';
import {
  createPublicClient,
  custom,
  encodeFunctionResult,
  getAddress,
  numberToHex,
  toFunctionSelector,
  zeroAddress,
  type Address,
} from 'viem';
import { erc20Abi, poolAbi } from '../src/abi.js';
import {
  ARBITRUM_CHAIN_ID,
  BASE_CHAIN_ID,
  assertChecksummedEntry,
  chainEntries,
  chainEntry,
  chainIdRefusal,
  checksumRefusal,
  constructorRefusal,
  contractChainRefusal,
  contractSignerRefusal,
  deployEntryRefusal,
  deployerRefusal,
  deployRefusals,
  ETHEREUM_CHAIN_ID,
  gasFloorRefusal,
  operatorRefusal,
  verifyChainEntry,
  zeroAddressRefusal,
  zeroEntryFields,
} from '../src/chains.js';

const MAINNET_POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2' as Address;
const MAINNET_VAULT = '0xBA12222222228d8Ba445958a75a0704d566BF2C8' as Address;
const MAINNET_ROUTER = '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45' as Address;
const MAINNET_ORACLE = '0x54586bE62E3c3580375aE3723C145253060Ca0C2' as Address;
const MAINNET_WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2' as Address;
const MAINNET_USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' as Address;
const MAINNET_DATA_PROVIDER = '0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD' as Address;
const BASE_POOL = '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5' as Address;
const ARBITRUM_POOL = '0x794a61358D6845594F94dc1DB02A252b5b4814aD' as Address;
const ARBITRUM_DATA_PROVIDER = '0x243Aa95cAC2a25651eda86e80bEe66114413c43b' as Address;
const ARBITRUM_ORACLE = '0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7' as Address;
const ARBITRUM_WETH = '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1' as Address;
const ARBITRUM_USDC = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831' as Address;
const PROVIDER = '0x2f39d218133AFaB8F2B819B1066c7E434Ad94E9e' as Address;
const OTHER = '0x00000000000000000000000000000000000000ff' as Address;
/** The cold owner. It receives profit and controls roles, and pays no gas. */
const OWNER = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a' as Address;
/** The hot keeper. It liquidates and can never move funds to itself. */
const OPERATOR = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f' as Address;
/**
 * The phone operator: the funded wallet that signs the deploy. It owns nothing.
 * Read on chain 1 on 2026-12-13: no code, 0.00672103 ETH, nonce 0.
 */
const DEPLOYER = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f' as Address;
/**
 * The Camelot V2 router on Arbitrum. It holds 1.79 ETH on chain 1 and has no
 * private key, so it can never sign: the docs named it as a deployer once.
 */
const ROUTER_NOT_A_WALLET = '0xc873fEcbd354f5A56E00E710B90EF4201db2448d' as Address;
const BPS = 1n;

interface FakeOptions {
  chainId?: number;
  /** This address answers eth_getCode with 0x. */
  emptyCodeAt?: Address;
  /** What the router's WETH9() answers. */
  routerWeth?: Address;
  /** Whether the pool's reserve list includes USDC. */
  includesUsdc?: boolean;
  /** What the factory's feeAmountTickSpacing(500) answers. */
  spacing?: number;
  /** What the oracle's getAssetPrice(USDC) answers, in 8 decimals. */
  usdcPrice?: bigint;
  /** What the contract's operator() answers. */
  contractOperator?: Address;
  /** What the contract's pool() answers; wrong means a contract wired elsewhere. */
  contractPool?: Address;
  /** What the provider's getPoolDataProvider() answers; wrong means the keeper calls the wrong contract. */
  dataProvider?: Address;
}

function fakeClient(options: FakeOptions = {}) {
  const entry = chainEntry(ETHEREUM_CHAIN_ID);
  const lower = (value: string) => value.toLowerCase();
  const transport = custom({
    async request({ method, params }: { method: string; params?: unknown }) {
      if (method === 'eth_chainId') return numberToHex(options.chainId ?? entry.chainId);
      if (method === 'eth_getCode') {
        const first = (params as [Address | { address?: Address; to?: Address }])[0];
        const target = typeof first === 'string' ? first : (first?.address ?? '0x');
        if (options.emptyCodeAt !== undefined && lower(target) === lower(options.emptyCodeAt)) return '0x';
        return '0x6080604052';
      }
      if (method === 'eth_call') {
        const call = (params as [{ to: Address; data: string }])[0];
        const selector = call.data.slice(0, 10);
        if (lower(call.to) === lower(entry.pool) && selector === toFunctionSelector('getReservesList()')) {
          return encodeFunctionResult({
            abi: poolAbi,
            functionName: 'getReservesList',
            result: options.includesUsdc === false ? [MAINNET_WETH] : [MAINNET_USDC, MAINNET_WETH],
          });
        }
        if (lower(call.to) === lower(entry.balancerVault)) {
          return encodeFunctionResult({ abi: [{ type: 'function', name: 'getProtocolFeesCollector', inputs: [], outputs: [{ type: 'address' }], stateMutability: 'view' }], functionName: 'getProtocolFeesCollector', result: OTHER });
        }
        if (lower(call.to) === lower(entry.swapRouter)) {
          return encodeFunctionResult({ abi: [{ type: 'function', name: 'WETH9', inputs: [], outputs: [{ type: 'address' }], stateMutability: 'view' }], functionName: 'WETH9', result: options.routerWeth ?? entry.weth });
        }
        if (lower(call.to) === lower(entry.swapFactory) && selector === toFunctionSelector('feeAmountTickSpacing(uint24)')) {
          return encodeFunctionResult({
            abi: [{ type: 'function', name: 'feeAmountTickSpacing', inputs: [{ type: 'uint24' }], outputs: [{ type: 'int24' }], stateMutability: 'view' }],
            functionName: 'feeAmountTickSpacing',
            result: options.spacing ?? 10,
          });
        }
        if (lower(call.to) === lower(entry.oracle) && selector === toFunctionSelector('getAssetPrice(address)')) {
          return encodeFunctionResult({
            abi: [{ type: 'function', name: 'getAssetPrice', inputs: [{ type: 'address' }], outputs: [{ type: 'uint256' }], stateMutability: 'view' }],
            functionName: 'getAssetPrice',
            result: options.usdcPrice ?? 100_000_000n,
          });
        }
        if (lower(call.to) === lower(entry.flashLiquidator)) {
          const answers: Record<string, Address> = {
            [toFunctionSelector('owner()')]: OWNER,
            [toFunctionSelector('operator()')]: options.contractOperator ?? OPERATOR,
            [toFunctionSelector('vault()')]: MAINNET_VAULT,
            [toFunctionSelector('pool()')]: options.contractPool ?? entry.pool,
            [toFunctionSelector('router()')]: MAINNET_ROUTER,
            [toFunctionSelector('oracle()')]: MAINNET_ORACLE,
          };
          const answer = answers[selector];
          if (answer === undefined) throw new Error(`unscripted contract read ${selector}`);
          return encodeFunctionResult({
            abi: [{ type: 'function', name: 'read', inputs: [], outputs: [{ type: 'address' }], stateMutability: 'view' }],
            functionName: 'read',
            result: answer,
          });
        }
        if (lower(call.to) === lower(entry.oracle)) {
          return encodeFunctionResult({ abi: [{ type: 'function', name: 'ADDRESSES_PROVIDER', inputs: [], outputs: [{ type: 'address' }], stateMutability: 'view' }], functionName: 'ADDRESSES_PROVIDER', result: PROVIDER });
        }
        if (lower(call.to) === lower(PROVIDER)) {
          if (selector === toFunctionSelector('getPool()')) {
            return encodeFunctionResult({ abi: [{ type: 'function', name: 'getPool', inputs: [], outputs: [{ type: 'address' }], stateMutability: 'view' }], functionName: 'getPool', result: entry.pool });
          }
          if (selector === toFunctionSelector('getPoolDataProvider()')) {
            return encodeFunctionResult({ abi: [{ type: 'function', name: 'getPoolDataProvider', inputs: [], outputs: [{ type: 'address' }], stateMutability: 'view' }], functionName: 'getPoolDataProvider', result: options.dataProvider ?? entry.dataProvider });
          }
          return encodeFunctionResult({ abi: [{ type: 'function', name: 'getPriceOracle', inputs: [], outputs: [{ type: 'address' }], stateMutability: 'view' }], functionName: 'getPriceOracle', result: entry.oracle });
        }
        if (lower(call.to) === lower(entry.weth) && selector === toFunctionSelector('symbol()')) {
          return encodeFunctionResult({ abi: erc20Abi, functionName: 'symbol', result: 'WETH' });
        }
        if (lower(call.to) === lower(entry.weth) && selector === toFunctionSelector('decimals()')) {
          return encodeFunctionResult({ abi: erc20Abi, functionName: 'decimals', result: 18 });
        }
        if (lower(call.to) === lower(entry.usdc) && selector === toFunctionSelector('symbol()')) {
          return encodeFunctionResult({ abi: erc20Abi, functionName: 'symbol', result: 'USDC' });
        }
        if (lower(call.to) === lower(entry.usdc) && selector === toFunctionSelector('decimals()')) {
          return encodeFunctionResult({ abi: erc20Abi, functionName: 'decimals', result: 6 });
        }
      }
      throw new Error(`unscripted request ${method}`);
    },
  });
  return createPublicClient({ transport });
}

describe('chain entries', () => {
  it('names every mainnet address the keeper loads, each read on chain', () => {
    const mainnet = chainEntry(ETHEREUM_CHAIN_ID);
    assert.equal(mainnet.name, 'ethereum');
    assert.equal(mainnet.pool, MAINNET_POOL);
    assert.equal(mainnet.dataProvider, MAINNET_DATA_PROVIDER);
    assert.notEqual(mainnet.dataProvider, PROVIDER, 'the data provider is not the PoolAddressesProvider: it has getUserReserveData, not getPool');
    assert.equal(mainnet.balancerVault, MAINNET_VAULT);
    assert.equal(mainnet.swapRouter, MAINNET_ROUTER);
    assert.equal(mainnet.swapFactory, '0x1F98431c8aD98523631AE4a59f267346ea31F984');
    assert.equal(mainnet.oracle, MAINNET_ORACLE);
    assert.equal(mainnet.flashLiquidator, '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa');
    assert.equal(mainnet.weth, MAINNET_WETH);
    assert.equal(mainnet.usdc, MAINNET_USDC);
  });

  it('leaves Base exactly as the keeper runs it', () => {
    const baseEntry = chainEntry(BASE_CHAIN_ID);
    assert.equal(baseEntry.pool, BASE_POOL);
    assert.equal(baseEntry.balancerVault, MAINNET_VAULT);
    assert.equal(baseEntry.swapRouter, '0x2626664c2603336E57B271c5C0b26F421741e481');
    assert.equal(baseEntry.oracle, '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156');
    assert.equal(baseEntry.weth, '0x4200000000000000000000000000000000000006');
    assert.equal(baseEntry.dataProvider, '0x0F43731EB8d45A581f4a36DD74F5f358bc90C73A');
    assert.equal(baseEntry.swapFactory, '0x33128a8fC17869897dcE68Ed026d694621f6FDfD');
    // The live v4 contract: the deploy record, the spec and this entry agree.
    assert.equal(baseEntry.flashLiquidator, '0xb157626af1AFC4438222895540Fad665D97C807d');
  });

  it('resolves Arbitrum One on chain 42161 with its official addresses', () => {
    const arbitrum = chainEntry(ARBITRUM_CHAIN_ID);
    assert.equal(arbitrum.chainId, 42161);
    assert.equal(arbitrum.name, 'arbitrum');
    assert.equal(arbitrum.pool, ARBITRUM_POOL);
    assert.equal(arbitrum.dataProvider, ARBITRUM_DATA_PROVIDER);
    assert.equal(arbitrum.oracle, ARBITRUM_ORACLE);
    assert.equal(arbitrum.weth, ARBITRUM_WETH);
    assert.equal(arbitrum.usdc, ARBITRUM_USDC);
    assert.equal(arbitrum.balancerVault, MAINNET_VAULT);
    assert.equal(arbitrum.swapRouter, MAINNET_ROUTER);
    assert.equal(arbitrum.swapFactory, '0x1F98431c8aD98523631AE4a59f267346ea31F984');
    assert.equal(arbitrum.flashLiquidator, zeroAddress, 'no FlashLiquidator is deployed on Arbitrum One yet');
    assert.deepEqual(zeroEntryFields(arbitrum), ['flashLiquidator']);
  });

  it('verifies every address in every chain entry is EIP-55 checksummed', () => {
    for (const entry of chainEntries()) {
      assert.equal(checksumRefusal(entry), undefined, `${entry.name} must pass the checksum guard`);
      for (const field of [
        'pool',
        'dataProvider',
        'balancerVault',
        'swapRouter',
        'swapFactory',
        'oracle',
        'flashLiquidator',
        'weth',
        'usdc',
      ] as const) {
        assert.equal(getAddress(entry[field]), entry[field], `${entry.name}.${field} must be EIP-55 checksummed`);
      }
    }
  });

  it('refuses a wrong chain id and a wrong checksum loudly', () => {
    assert.throws(
      () => chainEntry(9999),
      /chain 9999 has no entry: known chains: 8453 \(base\), 1 \(ethereum\), 42161 \(arbitrum\)/,
    );
    const arbitrum = chainEntry(ARBITRUM_CHAIN_ID);
    const badChecksum = { ...arbitrum, pool: arbitrum.pool.toLowerCase() as Address };
    assert.match(
      checksumRefusal(badChecksum) ?? '',
      /arbitrum: pool 0x794a61358d6845594f94dc1db02a252b5b4814ad is not EIP-55 checksummed; use 0x794a61358D6845594F94dc1DB02A252b5b4814aD/,
    );
    assert.throws(() => assertChecksummedEntry(badChecksum), /not EIP-55 checksummed/);
  });

  it('detects a zero address in an entry', () => {
    const baseEntry = chainEntry(BASE_CHAIN_ID);
    assert.deepEqual(zeroEntryFields(baseEntry), []);
    assert.deepEqual(zeroEntryFields({ ...baseEntry, pool: zeroAddress }), ['pool']);
  });

  it('has a deploy gas floor on every chain', () => {
    for (const entry of chainEntries()) {
      assert.ok(entry.minDeployerEthWei > 0n, `${entry.name} has no deploy floor`);
    }
  });

  it('pins the approved Ethereum floor at 0.005 ETH, about 55x the measured deploy', () => {
    // The owner approved this value on 2026-12-13: it was 0.01 ETH, the phone
    // holds 0.00672103 ETH, and the deploy costs 0.000091537146 ETH. The floor
    // is a gas budget, so the test that matters is the coverage it gives. Move
    // the number either way and this test fails, which makes the move a new
    // decision instead of an edit.
    const measuredCostWei = 1_176_570n * 77_800_000n; // gas at block 26,623,749 * 0.0778 gwei
    assert.equal(measuredCostWei, 91_537_146_000_000n); // 0.000091537146 ETH

    const ethereumFloorWei = chainEntry(ETHEREUM_CHAIN_ID).minDeployerEthWei;
    assert.equal(ethereumFloorWei, 5_000_000_000_000_000n);

    const coverage = ethereumFloorWei / measuredCostWei;
    assert.ok(coverage >= 50n, `the floor covers only ${coverage}x the measured deploy cost`);
  });
});

describe('keeper guards', () => {
  it("routes the contract per chain and refuses the other chain's", () => {
    const mainnet = chainEntry(ETHEREUM_CHAIN_ID);
    const baseEntry = chainEntry(BASE_CHAIN_ID);
    assert.equal(contractChainRefusal(mainnet.flashLiquidator, ETHEREUM_CHAIN_ID), undefined);
    assert.equal(contractChainRefusal(baseEntry.flashLiquidator, BASE_CHAIN_ID), undefined);

    const baseProcess = contractChainRefusal(mainnet.flashLiquidator, BASE_CHAIN_ID) ?? '';
    assert.match(baseProcess, /is the FlashLiquidator on ethereum \(chain 1\)/);
    assert.match(baseProcess, /configured for chain 8453/);
    assert.match(baseProcess, new RegExp(baseEntry.flashLiquidator));

    const mainnetProcess = contractChainRefusal(baseEntry.flashLiquidator, ETHEREUM_CHAIN_ID) ?? '';
    assert.match(mainnetProcess, /is the FlashLiquidator on base \(chain 8453\)/);
    assert.match(mainnetProcess, /configured for chain 1/);
    assert.match(mainnetProcess, new RegExp(mainnet.flashLiquidator));

    // An address the entries do not know is not guessed at: the contract reads
    // that follow (owner, operator, wiring) decide it.
    assert.equal(contractChainRefusal(OTHER, ETHEREUM_CHAIN_ID), undefined);
  });

  it('refuses a signer that is not the contract operator, and names both', () => {
    const contract = chainEntry(ETHEREUM_CHAIN_ID).flashLiquidator;
    assert.equal(
      operatorRefusal({ signer: DEPLOYER, contractOperator: DEPLOYER, contract, chainName: 'ethereum' }),
      undefined,
    );

    // The old Base operator: a real keeper key, refused on a contract it does
    // not operate. It would sign, pay gas, and revert NotOperator every time.
    const oldBaseOperator = '0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0' as Address;
    const refusal = operatorRefusal({ signer: oldBaseOperator, contractOperator: DEPLOYER, contract, chainName: 'ethereum' }) ?? '';
    assert.match(refusal, /refusing to start on ethereum/);
    assert.match(refusal, new RegExp(oldBaseOperator));
    assert.match(refusal, new RegExp(DEPLOYER));
    assert.match(refusal, /operator\(\)/);
    assert.match(refusal, /setOperator/);
  });
});

describe('verifyChainEntry', () => {
  it('logs one identifying read per address when every address is right', async () => {
    const entry = chainEntry(ETHEREUM_CHAIN_ID);
    const checks = await verifyChainEntry(fakeClient(), entry);
    const byName = new Map(checks.map((check) => [check.name, check]));
    assert.match(byName.get('pool')?.read ?? '', /getReservesList\(\) includes USDC/);
    assert.match(byName.get('balancerVault')?.read ?? '', /getProtocolFeesCollector\(\) = 0x/);
    assert.match(byName.get('swapRouter')?.read ?? '', /WETH9\(\) = 0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2/);
    assert.match(byName.get('oracle')?.read ?? '', /ADDRESSES_PROVIDER\(\) = 0x2f39d218.*getPool\(\) = 0x87870Bca/);
    assert.equal(byName.get('weth')?.read, 'symbol() = WETH, decimals() = 18');
    assert.equal(byName.get('usdc')?.read, 'symbol() = USDC, decimals() = 6');
    assert.equal(
      byName.get('dataProvider')?.read,
      'getPoolDataProvider() = 0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD',
    );
    assert.equal(byName.get('swapFactory')?.read, 'feeAmountTickSpacing(500) = 10');
    assert.match(byName.get('flashLiquidator')?.read ?? '', /owner\(\) = 0xbdf5.*operator\(\) = 0x7e0E/);
    assert.match(byName.get('oracle')?.read ?? '', /getAssetPrice\(USDC\) = 100000000/);
  });

  it('fails when the provider names a different AaveProtocolDataProvider', async () => {
    await assert.rejects(
      () => verifyChainEntry(fakeClient({ dataProvider: OTHER }), chainEntry(ETHEREUM_CHAIN_ID)),
      /DATA_PROVIDER 0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD is not the AaveProtocolDataProvider of provider 0x2f39d218.*which reports 0x00000000000000000000000000000000000000ff/,
    );
  });

  it('fails when the factory has the keeper fee tier turned off', async () => {
    await assert.rejects(
      () => verifyChainEntry(fakeClient({ spacing: 0 }), chainEntry(ETHEREUM_CHAIN_ID)),
      /SWAP_FACTORY 0x1F98431c8aD98523631AE4a59f267346ea31F984 answers feeAmountTickSpacing\(500\) = 0/,
    );
  });

  it('fails when the oracle does not price USDC sanely', async () => {
    await assert.rejects(
      () => verifyChainEntry(fakeClient({ usdcPrice: 1n }), chainEntry(ETHEREUM_CHAIN_ID)),
      /getAssetPrice\(USDC\) = 1, outside the 0\.50-2\.00 USD band/,
    );
  });

  it("fails when the keeper's contract is wired to another pool", async () => {
    await assert.rejects(
      () => verifyChainEntry(fakeClient({ contractPool: BASE_POOL }), chainEntry(ETHEREUM_CHAIN_ID)),
      /FLASH_LIQUIDATOR 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa reports pool\(\) = 0xA238Dd80/,
    );
  });

  it('fails when the contract names one key as owner and operator', async () => {
    await assert.rejects(
      () => verifyChainEntry(fakeClient({ contractOperator: OWNER }), chainEntry(ETHEREUM_CHAIN_ID)),
      /reports owner == operator/,
    );
  });

  it('fails when the RPC is another chain', async () => {
    await assert.rejects(
      () => verifyChainEntry(fakeClient({ chainId: BASE_CHAIN_ID }), chainEntry(ETHEREUM_CHAIN_ID)),
      /chain 8453, expected 1/,
    );
    await assert.rejects(
      () => verifyChainEntry(fakeClient({ chainId: ETHEREUM_CHAIN_ID }), chainEntry(ARBITRUM_CHAIN_ID)),
      /arbitrum: the RPC answers as chain 1, expected 42161/,
    );
  });

  it('fails when an address has no code', async () => {
    await assert.rejects(
      () => verifyChainEntry(fakeClient({ emptyCodeAt: MAINNET_ROUTER }), chainEntry(ETHEREUM_CHAIN_ID)),
      /no code at swapRouter 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45/,
    );
  });

  it('fails when the pool holds no USDC reserve', async () => {
    await assert.rejects(
      () => verifyChainEntry(fakeClient({ includesUsdc: false }), chainEntry(ETHEREUM_CHAIN_ID)),
      /returns no USDC reserve/,
    );
  });

  it('fails when the router is wired to a different WETH', async () => {
    await assert.rejects(
      () => verifyChainEntry(fakeClient({ routerWeth: MAINNET_USDC }), chainEntry(ETHEREUM_CHAIN_ID)),
      /answers WETH9\(\) = 0xA0b86991.* expected 0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2/,
    );
  });
});

describe('deploy guards', () => {
  const mainnet = chainEntry(ETHEREUM_CHAIN_ID);
  const args = [OWNER, OPERATOR, MAINNET_VAULT, MAINNET_POOL, MAINNET_ROUTER, MAINNET_ORACLE, BPS] as const;
  const ready = {
    requestedChainId: ETHEREUM_CHAIN_ID,
    rpcChainId: ETHEREUM_CHAIN_ID,
    entry: mainnet,
    constructorArgs: args,
    ownerAddress: OWNER,
    operatorAddress: OPERATOR,
    deployerAddress: DEPLOYER,
    signerCode: '0x' as const,
    expectedBps: BPS,
    signer: DEPLOYER,
    signerBalanceWei: mainnet.minDeployerEthWei,
    ownerBalanceWei: 0n,
    requiredWei: 0n,
  } as const;

  it('refuses an RPC that is not the requested chain', () => {
    assert.match(chainIdRefusal(BASE_CHAIN_ID, ETHEREUM_CHAIN_ID) ?? '', /RPC answers as chain 8453, but CHAIN_ID requested chain 1/);
    assert.equal(chainIdRefusal(ETHEREUM_CHAIN_ID, ETHEREUM_CHAIN_ID), undefined);
  });

  it('refuses a signer that is not the configured deployer', () => {
    assert.match(deployerRefusal(OWNER, DEPLOYER) ?? '', /the signer 0xbdf5.* is not the configured deployer 0x7e0E/);
    assert.match(deployerRefusal(DEPLOYER, undefined) ?? '', /DEPLOYER_ADDRESS is not set/);
    assert.equal(deployerRefusal(DEPLOYER, DEPLOYER), undefined);
  });

  it('refuses a signing address that is a contract', () => {
    // A contract address has code and no private key. This is the mistake that
    // cost a day: the docs named a router as the deployer.
    assert.match(
      contractSignerRefusal(ROUTER_NOT_A_WALLET, '0x6080604052') ?? '',
      /has 5 bytes of code on this chain.*can never sign/,
    );
    // viem reports an account with no code as `undefined`, and a raw empty
    // result as `0x`; both are a wallet, and both must pass.
    assert.equal(contractSignerRefusal(DEPLOYER, undefined), undefined);
    assert.equal(contractSignerRefusal(DEPLOYER, '0x'), undefined);
  });

  it('refuses a zero constructor address', () => {
    assert.match(
      zeroAddressRefusal([OWNER, OPERATOR, MAINNET_VAULT, zeroAddress, MAINNET_ROUTER, MAINNET_ORACLE, BPS], mainnet) ?? '',
      /zero address/,
    );
    assert.equal(zeroAddressRefusal(args, mainnet), undefined);
  });

  it('allows a first deploy on Arbitrum with the zero placeholder and refuses a zero placeholder elsewhere', () => {
    const arbitrum = chainEntry(ARBITRUM_CHAIN_ID);
    // A first real deploy on Arbitrum is allowed while its entry still holds the
    // explicit zero placeholder; the deploy script records the new address and
    // readiness keeps reporting the placeholder as a loud FAIL until then.
    assert.equal(deployEntryRefusal(arbitrum), undefined, 'the first Arbitrum deploy must pass the entry guard');
    assert.equal(deployEntryRefusal(mainnet), undefined);
    assert.equal(deployEntryRefusal({ ...arbitrum, flashLiquidator: MAINNET_VAULT }), undefined);

    // Anything that is not the approved first Arbitrum deploy still refuses:
    // the zero placeholder on another chain is not a deploy target.
    const base = chainEntry(BASE_CHAIN_ID);
    const zeroOnEthereum = deployEntryRefusal({ ...mainnet, flashLiquidator: zeroAddress }) ?? '';
    assert.match(zeroOnEthereum, /refusing to deploy on ethereum: no real deployed FlashLiquidator is recorded/);
    assert.match(zeroOnEthereum, /zero placeholder 0x0000000000000000000000000000000000000000/);
    const zeroOnBase = deployEntryRefusal({ ...base, flashLiquidator: zeroAddress }) ?? '';
    assert.match(zeroOnBase, /refusing to deploy on base: no real deployed FlashLiquidator is recorded/);
    assert.match(zeroOnBase, /zero placeholder 0x0000000000000000000000000000000000000000/);

    // A recorded address must never be the zero address: the constructor zero
    // guard still refuses a zero argument on the Arbitrum first deploy.
    const arbitrumArgs = [OWNER, OPERATOR, arbitrum.balancerVault, arbitrum.pool, arbitrum.swapRouter, arbitrum.oracle, BPS] as const;
    assert.equal(zeroAddressRefusal(arbitrumArgs, arbitrum), undefined);
    assert.match(
      zeroAddressRefusal([OWNER, OPERATOR, arbitrum.balancerVault, zeroAddress, arbitrum.swapRouter, arbitrum.oracle, BPS], arbitrum) ?? '',
      /zero address/,
    );

    // The first Arbitrum deploy still runs every other guard: ready passes and a
    // short signer is refused, exactly as on the other chains.
    assert.deepEqual(
      deployRefusals({
        ...ready,
        requestedChainId: ARBITRUM_CHAIN_ID,
        rpcChainId: ARBITRUM_CHAIN_ID,
        entry: arbitrum,
        constructorArgs: arbitrumArgs,
        signerBalanceWei: arbitrum.minDeployerEthWei,
      }),
      [],
    );
    const shortArbitrum = deployRefusals({
      ...ready,
      requestedChainId: ARBITRUM_CHAIN_ID,
      rpcChainId: ARBITRUM_CHAIN_ID,
      entry: arbitrum,
      constructorArgs: arbitrumArgs,
      signerBalanceWei: 0n,
    });
    assert.ok(shortArbitrum.some((line) => /the signing wallet 0x7e0E/.test(line)), shortArbitrum.join('\n'));
  });

  it('refuses constructor arguments from another chain', () => {
    // The original failure: Base addresses sent to a chain-1 deploy.
    assert.match(
      constructorRefusal([OWNER, OPERATOR, MAINNET_VAULT, BASE_POOL, MAINNET_ROUTER, MAINNET_ORACLE, BPS], mainnet, OWNER, OPERATOR, BPS) ?? '',
      /constructor pool is 0xA238Dd80.* expected 0x87870Bca/,
    );
    assert.match(
      constructorRefusal([OWNER, OPERATOR, MAINNET_VAULT, MAINNET_POOL, MAINNET_ROUTER, OTHER, BPS], mainnet, OWNER, OPERATOR, BPS) ?? '',
      /constructor oracle is/,
    );
    assert.equal(constructorRefusal(args, mainnet, OWNER, OPERATOR, BPS), undefined);
  });

  it('refuses a constructor that would lose a role or the floor', () => {
    assert.match(constructorRefusal([OWNER, OPERATOR, MAINNET_VAULT], mainnet, OWNER, OPERATOR, BPS) ?? '', /but 3 argument/);
    assert.match(
      constructorRefusal([MAINNET_WETH, OPERATOR, MAINNET_VAULT, MAINNET_POOL, MAINNET_ROUTER, MAINNET_ORACLE, BPS], mainnet, OWNER, OPERATOR, BPS) ?? '',
      /constructor owner is 0xC02aaA39/,
    );
    assert.match(
      constructorRefusal([OWNER, OPERATOR, MAINNET_VAULT, MAINNET_POOL, MAINNET_ROUTER, MAINNET_ORACLE, 500n], mainnet, OWNER, OPERATOR, BPS) ?? '',
      /constructor minProfitBps is 500, expected 1/,
    );
    assert.match(constructorRefusal(args, mainnet, undefined, OPERATOR, BPS) ?? '', /OWNER_ADDRESS or OPERATOR_ADDRESS is not set/);
  });

  it('refuses a deployer below the chain gas floor', () => {
    const below = gasFloorRefusal({
      signer: DEPLOYER,
      signerBalanceWei: 1_000n,
      owner: OWNER,
      ownerBalanceWei: 0n,
      requiredWei: 1_000n,
      floorWei: mainnet.minDeployerEthWei,
      chainName: 'ethereum',
    });
    assert.match(below ?? '', /the signing wallet 0x7e0E.*holds 0\.000000000000001 ETH/);
    const atFloor = gasFloorRefusal({
      signer: DEPLOYER,
      signerBalanceWei: mainnet.minDeployerEthWei,
      owner: OWNER,
      ownerBalanceWei: 0n,
      requiredWei: 0n,
      floorWei: mainnet.minDeployerEthWei,
      chainName: 'ethereum',
    });
    assert.equal(atFloor, undefined);
  });

  it('judges the signing wallet, not the cold owner', () => {
    // The owner is rich and pays nothing; the deployer is empty. A guard that
    // read the owner's balance would pass this and let a gasless key sign.
    const refusals = deployRefusals({ ...ready, signerBalanceWei: 0n, ownerBalanceWei: 100n * 10n ** 18n });
    assert.equal(refusals.length, 1, refusals.join('\n'));
    assert.match(refusals[0] ?? '', /the signing wallet 0x7e0E/);
    assert.match(refusals[0] ?? '', /the cold owner 0xbdf5.*pays no gas/);

    // The reverse: a funded deployer and a cold owner with no ETH on any chain
    // is ready, because the owner signs nothing here.
    assert.deepEqual(deployRefusals({ ...ready, signerBalanceWei: mainnet.minDeployerEthWei, ownerBalanceWei: 0n }), []);
  });

  it('uses the stricter of the deploy cost and the chain floor', () => {
    const short = gasFloorRefusal({
      signer: DEPLOYER,
      signerBalanceWei: 20_000_000_000_000_000n,
      owner: OWNER,
      ownerBalanceWei: 0n,
      requiredWei: 30_000_000_000_000_000n,
      floorWei: 1n,
      chainName: 'base',
    });
    assert.match(short ?? '', /this deploy needs 0\.03\)/);
  });

  it('collects every refusal, so one pass shows all five', () => {
    const refusals = deployRefusals({
      requestedChainId: ETHEREUM_CHAIN_ID,
      rpcChainId: BASE_CHAIN_ID,
      entry: mainnet,
      constructorArgs: [BASE_POOL, zeroAddress, MAINNET_VAULT],
      ownerAddress: undefined,
      operatorAddress: OPERATOR,
      deployerAddress: DEPLOYER,
      signerCode: '0x' as const,
      expectedBps: BPS,
      signer: OWNER,
      signerBalanceWei: 0n,
      ownerBalanceWei: 0n,
      requiredWei: 1n,
    });
    assert.equal(refusals.length, 5, refusals.join('\n'));
    const text = refusals.join('\n');
    assert.match(text, /RPC answers as chain 8453/);
    assert.match(text, /the signer 0xbdf5.* is not the configured deployer/);
    assert.match(text, /zero address/);
    assert.match(text, /takes owner, operator, vault, pool, router, oracle and minProfitBps, but 3/);
    assert.match(text, /gas floor is/);
  });

  it('passes a correct, funded mainnet deploy', () => {
    assert.deepEqual(deployRefusals(ready), []);
  });

  it('runs the preflight end to end and prints the estimated cost', async () => {
    // The script itself, against a mock chain-1 RPC: it must print the cost and
    // stop before sending. The key is a throwaway with no funds; the deployer
    // address is its own, because the real phone key is not on this host.
    const gas = 1_176_570n;
    const gasPrice = 77_800_000n;
    const balance = 6_721_030_000_000_000n;
    const hex = (value: bigint): string => `0x${value.toString(16)}`;
    const server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk: Buffer) => {
        body += chunk.toString();
      });
      request.on('end', () => {
        const call = JSON.parse(body) as { id: number; method: string };
        const word = (byte: string): string => `0x${byte.repeat(32)}`;
        const results: Record<string, unknown> = {
          eth_chainId: '0x1',
          eth_getCode: '0x',
          eth_estimateGas: hex(gas),
          eth_gasPrice: hex(gasPrice),
          eth_getBalance: hex(balance),
          eth_getTransactionCount: '0x0',
          // viem reads the pending block to fill fee fields before estimating.
          eth_getBlockByNumber: {
            number: '0x1',
            hash: word('11'),
            parentHash: word('22'),
            nonce: '0x0000000000000000',
            sha3Uncles: word('33'),
            logsBloom: `0x${'00'.repeat(256)}`,
            transactionsRoot: word('44'),
            stateRoot: word('55'),
            receiptsRoot: word('66'),
            miner: `0x${'00'.repeat(20)}`,
            difficulty: '0x0',
            totalDifficulty: '0x0',
            extraData: '0x',
            size: '0x0',
            gasLimit: '0x1c9c380',
            gasUsed: '0x0',
            timestamp: '0x1',
            transactions: [],
            uncles: [],
            baseFeePerGas: hex(gasPrice),
            mixHash: word('77'),
          },
        };
        const result =
          call.method === 'eth_call'
            ? `0x${(154_080_000_000n).toString(16).padStart(64, '0')}`
            : results[call.method];
        response.setHeader('content-type', 'application/json');
        response.end(
          JSON.stringify(
            result === undefined
              ? { jsonrpc: '2.0', id: call.id, error: { code: -32601, message: `mock has no ${call.method}` } }
              : { jsonrpc: '2.0', id: call.id, result },
          ),
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    const key = `0x${'0'.repeat(63)}1` as const;
    const signer = privateKeyToAccount(key).address;
    try {
      // `spawn`, not `spawnSync`: the mock server lives in this process, so a
      // synchronous wait would block the event loop and every RPC call would
      // time out.
      const child = spawn('node', ['--import', 'tsx', 'scripts/deploy.ts'], {
        env: {
          ...process.env,
          CHAIN_ID: '1',
          RPC_URL: `http://127.0.0.1:${port}`,
          DEPLOY_KEY: key,
          DEPLOYER_ADDRESS: signer,
          OWNER_ADDRESS: OWNER,
          OPERATOR_ADDRESS: signer,
          DEPLOY_MAX_USD: '',
        },
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString();
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString();
      });
      const status = await new Promise<number | null>((resolve) => child.on('close', resolve));
      assert.equal(status, 0, stderr);
      // viem estimates the EIP-1559 max fee at 1.2 x baseFee plus the tip: 93,360,000 wei.
      assert.match(stdout, /max fee\s+: 0\.09336 gwei \(tip 0 gwei\)/);
      assert.match(stdout, /estimated cost\s+: 0\.0001098445752 ETH/);
      assert.match(stdout, /gas price\s+: 0\.09336 gwei max fee, 0 gwei tip \(pinned for the send\)/);
      assert.match(stdout, /estimated cost USD: \$0\.1692 at the pinned max fee/);
      assert.match(stdout, /cost ceiling\s+: none/);
      assert.match(stdout, /signer code\s+: none/);
      assert.match(stdout, /preflight only — nothing was sent/);
      assert.doesNotMatch(stdout, /deploy tx sent/);
    } finally {
      server.close();
    }
  });

  it('deploy guards: refuses a send without --confirm, honours DRY_RUN=true and refuses a failed fresh balance read', async () => {
    // Behavioural guard on the real deploy script against a local mock RPC.
    // DEPLOY_SCRIPT_PATH exists only so a scratch-copy mutation proof can point
    // this test at a broken copy; the default is the real scripts/deploy.ts.
    const deployScript = process.env.DEPLOY_SCRIPT_PATH ?? 'scripts/deploy.ts';
    const gas = 9_750_182n;
    const gasPrice = 6_000_000n;
    const balance = 5_009_860_812_694_344n;
    const hex = (value: bigint): string => `0x${value.toString(16)}`;
    const calls: string[] = [];
    let sent = 0;
    let failBalance = false;
    const key = `0x${'0'.repeat(63)}1` as const;
    const signer = privateKeyToAccount(key).address;
    const server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk: Buffer) => {
        body += chunk.toString();
      });
      request.on('end', () => {
        const call = JSON.parse(body) as { id: number; method: string; params?: unknown[] };
        calls.push(call.method);
        const word = (byte: string): string => `0x${byte.repeat(32)}`;
        const results: Record<string, unknown> = {
          eth_chainId: '0x2105',
          eth_getCode: '0x',
          eth_estimateGas: hex(gas),
          eth_gasPrice: hex(gasPrice),
          eth_maxPriorityFeePerGas: '0x0',
          eth_getTransactionCount: '0x1',
          eth_getBlockByNumber: {
            number: '0x1',
            hash: word('11'),
            parentHash: word('22'),
            nonce: '0x0000000000000000',
            sha3Uncles: word('33'),
            logsBloom: `0x${'00'.repeat(256)}`,
            transactionsRoot: word('44'),
            stateRoot: word('55'),
            receiptsRoot: word('66'),
            miner: `0x${'00'.repeat(20)}`,
            difficulty: '0x0',
            totalDifficulty: '0x0',
            extraData: '0x',
            size: '0x0',
            gasLimit: '0x1c9c380',
            gasUsed: '0x0',
            timestamp: '0x1',
            transactions: [],
            uncles: [],
            baseFeePerGas: hex(gasPrice),
            mixHash: word('77'),
          },
          eth_getTransactionReceipt: {
            transactionHash: `0x${'ab'.repeat(32)}`,
            transactionIndex: '0x0',
            blockHash: word('88'),
            blockNumber: '0x1',
            from: `0x${'00'.repeat(20)}`,
            to: null,
            cumulativeGasUsed: hex(gas),
            gasUsed: hex(gas),
            effectiveGasPrice: hex(gasPrice),
            logs: [],
            logsBloom: `0x${'00'.repeat(256)}`,
            status: '0x0',
            type: '0x2',
            contractAddress: null,
          },
        };
        if (call.method === 'eth_call') {
          response.setHeader('content-type', 'application/json');
          response.end(
            JSON.stringify({ jsonrpc: '2.0', id: call.id, result: `0x${(154_080_000_000n).toString(16).padStart(64, '0')}` }),
          );
          return;
        }
        if (call.method === 'eth_getBalance') {
          const address = Array.isArray(call.params) && typeof call.params[0] === 'string' ? call.params[0].toLowerCase() : '';
          if (failBalance && address === signer.toLowerCase()) {
            response.setHeader('content-type', 'application/json');
            response.end(
              JSON.stringify({ jsonrpc: '2.0', id: call.id, error: { code: -32000, message: 'mock balance read failed' } }),
            );
            return;
          }
          response.setHeader('content-type', 'application/json');
          response.end(JSON.stringify({ jsonrpc: '2.0', id: call.id, result: hex(balance) }));
          return;
        }
        if (call.method === 'eth_sendRawTransaction') {
          sent += 1;
          response.setHeader('content-type', 'application/json');
          response.end(JSON.stringify({ jsonrpc: '2.0', id: call.id, result: `0x${'ab'.repeat(32)}` }));
          return;
        }
        const result = results[call.method];
        response.setHeader('content-type', 'application/json');
        response.end(
          JSON.stringify(
            result === undefined
              ? { jsonrpc: '2.0', id: call.id, error: { code: -32601, message: `mock has no ${call.method}` } }
              : { jsonrpc: '2.0', id: call.id, result },
          ),
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    const dir = mkdtempSync(join(tmpdir(), 'deploy-guard-'));
    const marker = join(dir, 'npm-called');
    const fakeNpm = join(dir, process.platform === 'win32' ? 'npm.cmd' : 'npm');
    writeFileSync(
      fakeNpm,
      process.platform === 'win32'
        ? `@echo off\r\necho %*>>"${marker}"\r\nexit /b 42\r\n`
        : `#!/bin/sh\necho "$@" >> "${marker}"\nexit 42\n`,
    );
    chmodSync(fakeNpm, 0o755);
    const runDeploy = async (
      args: string[],
      extraEnv: Record<string, string>,
    ): Promise<{ status: number | null; stdout: string; stderr: string }> => {
      const child = spawn(process.execPath, ['--import', 'tsx', deployScript, ...args], {
        env: {
          ...process.env,
          PATH: `${dir}${delimiter}${process.env.PATH ?? ''}`,
          CHAIN_ID: '8453',
          BASE_RPC_URL: `http://127.0.0.1:${port}`,
          RPC_URL: `http://127.0.0.1:${port}`,
          BASE_WS_RPC_URL: '',
          WS_RPC_URL: '',
          DEPLOY_KEY: key,
          PRIVATE_KEY: '',
          KEYSTORE_FILE: '',
          DEPLOY_KEYSTORE_FILE: '',
          DEPLOY_KEYSTORE_PASSWORD: '',
          DEPLOY_KEYSTORE_PASSWORD_FILE: '',
          DEPLOYER_ADDRESS: signer,
          OWNER_ADDRESS: OWNER,
          OPERATOR_ADDRESS: signer,
          DRY_RUN: '',
          DEPLOY_MAX_USD: '',
          AUDIT_LOG: join(dir, 'audit.jsonl'),
          ...extraEnv,
        },
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString();
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString();
      });
      const status = await new Promise<number | null>((resolve) => child.on('close', resolve));
      return { status, stdout, stderr };
    };
    try {
      // 1. No --confirm: preflight only, fresh balance read made, no send, no gate.
      const preflight = await runDeploy([], {});
      assert.equal(preflight.status, 0, preflight.stderr + preflight.stdout);
      assert.match(preflight.stdout, /preflight only — nothing was sent/);
      assert.match(preflight.stdout, /gas estimate\s+: 9750182/);
      assert.equal(sent, 0, 'a deploy without --confirm must never send');
      assert.ok(calls.includes('eth_getBalance'), 'the preflight must read a fresh balance');
      assert.equal(existsSync(marker), false, 'the deploy gate must not run without --confirm');

      // 2. DRY_RUN=true with --confirm: still a dry run, no gate, no send.
      const forced = await runDeploy(['--confirm'], { DRY_RUN: 'true' });
      assert.equal(forced.status, 0, forced.stderr + forced.stdout);
      assert.match(forced.stdout, /DRY_RUN forces a dry run/);
      assert.match(forced.stdout, /preflight only — nothing was sent/);
      assert.equal(sent, 0, 'DRY_RUN=true must never send even with --confirm');
      assert.equal(existsSync(marker), false, 'a forced dry run must not run the deploy gate');

      // 3. A failed fresh balance read refuses before any send.
      failBalance = true;
      const balanceCallsBefore = calls.length;
      const failed = await runDeploy([], {});
      failBalance = false;
      assert.notEqual(failed.status, 0, 'a failed balance read must refuse');
      assert.match(failed.stderr + failed.stdout, /balance read failed/);
      assert.equal(sent, 0, 'a failed balance read must never send');
      assert.ok(calls.slice(balanceCallsBefore).includes('eth_getBalance'), 'the guard must attempt a fresh balance read');
    } finally {
      server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('passes the real mainnet command and prints its cost', () => {
    // The command in docs/MAINNET-DEPLOY.md, with the numbers read on chain on
    // 2026-12-13: the phone operator signs, the cold owner owns, the operator is
    // the same phone key, and the gas price is 0.0778 gwei.
    const gas = 1_176_570n;
    const gasPrice = 77_800_000n; // 0.0778 gwei
    const cost = gas * gasPrice;
    const balance = 6_721_030_000_000_000n; // 0.00672103 ETH
    const required = cost * 2n > mainnet.minDeployerEthWei ? cost * 2n : mainnet.minDeployerEthWei;

    assert.equal(cost, 91_537_146_000_000n);
    assert.equal(required, mainnet.minDeployerEthWei);
    assert.ok(balance >= required, 'the phone balance must clear the floor');
    assert.deepEqual(
      deployRefusals({
        ...ready,
        signer: DEPLOYER,
        signerBalanceWei: balance,
        requiredWei: required,
      }),
      [],
    );
  });

  it('phone deploy path: deploy-base.sh always passes --confirm, refreshes the stage row, refuses a stale row, a short balance, a cost over the ceiling and a failed fresh balance read', async () => {
    // The phone wrapper deploy/termux/deploy-base.sh is the one phone Base
    // deploy path. This runs it end to end against a mock Base RPC, a mock
    // public.completed_stages endpoint and a fake npm whose deploy:contract
    // branch forwards whatever the wrapper passed to scripts/deploy.ts.
    // DEPLOY_BASE_WRAPPER and DEPLOY_SCRIPT_PATH exist only so a scratch-copy
    // mutation proof can point this test at a broken copy.
    const wrapper = process.env.DEPLOY_BASE_WRAPPER ?? 'deploy/termux/deploy-base.sh';
    const deployScript = resolve(process.env.DEPLOY_SCRIPT_PATH ?? 'scripts/deploy.ts');
    const gas = 9_750_182n;
    const gasPrice = 6_000_000n;
    const startBalance = 5_009_860_812_694_344n;
    const oracleBase = '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156';
    const contractAddress = '0x112099031934f552A4e97c25E7F1746b02e89d91';
    const key = `0x${'0'.repeat(63)}1` as const;
    const signer = privateKeyToAccount(key).address;
    const hex = (value: bigint): string => `0x${value.toString(16)}`;
    const word = (value: bigint): string => `0x${value.toString(16).padStart(64, '0')}`;
    const addressWord = (value: string): string => `0x${value.slice(2).toLowerCase().padStart(64, '0')}`;
    const callResults: Record<string, string> = {
      [toFunctionSelector('function owner() view returns (address)')]: addressWord(OWNER),
      [toFunctionSelector('function operator() view returns (address)')]: addressWord(signer),
      [toFunctionSelector('function paused() view returns (bool)')]: word(0n),
      [toFunctionSelector('function vault() view returns (address)')]: addressWord('0xBA12222222228d8Ba445958a75a0704d566BF2C8'),
      [toFunctionSelector('function pool() view returns (address)')]: addressWord('0xA238Dd80C259a72e81d7e4664a9801593F98d1c5'),
      [toFunctionSelector('function router() view returns (address)')]: addressWord('0x2626664c2603336E57B271c5C0b26F421741e481'),
      [toFunctionSelector('function oracle() view returns (address)')]: addressWord(oracleBase),
      [toFunctionSelector('function minProfitBps() view returns (uint256)')]: word(1n),
    };
    let sent = 0;
    let signerBalanceReads = 0;
    let signerBalance = startBalance;
    let oraclePrice = 154_080_000_000n;
    let failSecondBalanceRead = false;
    let stageFetches = 0;
    let stageCompletedAt = new Date().toISOString();
    const server = createServer((request, response) => {
      if (request.method === 'GET' && request.url !== undefined && request.url.startsWith('/rest/v1/completed_stages')) {
        stageFetches += 1;
        response.setHeader('content-type', 'application/json');
        response.end(
          JSON.stringify([
            {
              id: 9001,
              stage: 'deploy-base-test',
              piece: 'contracts/FlashLiquidator.sol',
              repo: 'vinnieboy707/aave-keeper-base',
              evidence: 'mock real stage row for the phone wrapper test',
              source: 'mock public.completed_stages',
              completed_at: stageCompletedAt,
            },
          ]),
        );
        return;
      }
      let body = '';
      request.on('data', (chunk: Buffer) => {
        body += chunk.toString();
      });
      request.on('end', () => {
        const call = JSON.parse(body) as { id: number; method: string; params?: unknown[] };
        const respond = (payload: unknown): void => {
          response.setHeader('content-type', 'application/json');
          response.end(JSON.stringify(payload));
        };
        const blockWord = (byte: string): string => `0x${byte.repeat(32)}`;
        if (call.method === 'eth_getBalance') {
          const address = Array.isArray(call.params) && typeof call.params[0] === 'string' ? call.params[0].toLowerCase() : '';
          if (address === signer.toLowerCase()) {
            signerBalanceReads += 1;
            if (failSecondBalanceRead && signerBalanceReads === 2) {
              respond({ jsonrpc: '2.0', id: call.id, error: { code: -32000, message: 'mock fresh balance read failed' } });
              return;
            }
            respond({ jsonrpc: '2.0', id: call.id, result: hex(signerBalance) });
            return;
          }
          respond({ jsonrpc: '2.0', id: call.id, result: hex(1_361_236_485_031_348n) });
          return;
        }
        if (call.method === 'eth_call') {
          const tx =
            Array.isArray(call.params) && typeof call.params[0] === 'object' && call.params[0] !== null
              ? (call.params[0] as { to?: string; data?: string })
              : {};
          const to = (tx.to ?? '').toLowerCase();
          const data = (tx.data ?? '').toLowerCase();
          if (to === oracleBase.toLowerCase()) {
            respond({ jsonrpc: '2.0', id: call.id, result: word(oraclePrice) });
            return;
          }
          const found = to === contractAddress.toLowerCase() ? callResults[data.slice(0, 10)] : undefined;
          respond(
            found === undefined
              ? {
                  jsonrpc: '2.0',
                  id: call.id,
                  error: { code: -32601, message: `mock eth_call has no result for ${data.slice(0, 10)}` },
                }
              : { jsonrpc: '2.0', id: call.id, result: found },
          );
          return;
        }
        if (call.method === 'eth_getCode') {
          const address = Array.isArray(call.params) && typeof call.params[0] === 'string' ? call.params[0].toLowerCase() : '';
          respond({ jsonrpc: '2.0', id: call.id, result: address === contractAddress.toLowerCase() ? '0x6080' : '0x' });
          return;
        }
        if (call.method === 'eth_sendRawTransaction') {
          sent += 1;
          respond({ jsonrpc: '2.0', id: call.id, result: `0x${'ab'.repeat(32)}` });
          return;
        }
        const results: Record<string, unknown> = {
          eth_chainId: '0x2105',
          eth_blockNumber: '0x1',
          eth_estimateGas: hex(gas),
          eth_gasPrice: hex(gasPrice),
          eth_maxPriorityFeePerGas: '0x0',
          eth_getTransactionCount: '0x1',
          eth_getBlockByNumber: {
            number: '0x1',
            hash: blockWord('11'),
            parentHash: blockWord('22'),
            nonce: '0x0000000000000000',
            sha3Uncles: blockWord('33'),
            logsBloom: `0x${'00'.repeat(256)}`,
            transactionsRoot: blockWord('44'),
            stateRoot: blockWord('55'),
            receiptsRoot: blockWord('66'),
            miner: `0x${'00'.repeat(20)}`,
            difficulty: '0x0',
            totalDifficulty: '0x0',
            extraData: '0x',
            size: '0x0',
            gasLimit: '0x1c9c380',
            gasUsed: '0x0',
            timestamp: '0x1',
            transactions: [],
            uncles: [],
            baseFeePerGas: hex(gasPrice),
            mixHash: blockWord('77'),
          },
          eth_getTransactionReceipt: {
            transactionHash: `0x${'ab'.repeat(32)}`,
            transactionIndex: '0x0',
            blockHash: blockWord('88'),
            blockNumber: '0x1',
            from: signer,
            to: null,
            cumulativeGasUsed: hex(gas),
            gasUsed: hex(gas),
            effectiveGasPrice: hex(gasPrice),
            logs: [],
            logsBloom: `0x${'00'.repeat(256)}`,
            status: '0x1',
            type: '0x2',
            contractAddress,
          },
        };
        const result = results[call.method];
        respond(
          result === undefined
            ? { jsonrpc: '2.0', id: call.id, error: { code: -32601, message: `mock has no ${call.method}` } }
            : { jsonrpc: '2.0', id: call.id, result },
        );
      });
    });
    await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
    const port = (server.address() as AddressInfo).port;
    const dir = mkdtempSync(join(tmpdir(), 'phone-deploy-'));
    const marker = join(dir, 'gate-called');
    const fakeNpm = join(dir, 'npm');
    writeFileSync(
      fakeNpm,
      `#!/bin/sh\ncase "$*" in\n  *"run deploy:gate"*) echo "$@" >> "${marker}"; exit 0 ;;\n  *"deploy:universal"*) exit 0 ;;\n  *"deploy:contract"*)\n    seen=0; forwarded=""\n    for a in "$@"; do\n      if [ "$seen" = "1" ]; then forwarded="$forwarded $a"; fi\n      if [ "$a" = "--" ]; then seen=1; fi\n    done\n    exec node --import tsx "${deployScript}" $forwarded\n    ;;\n  *) echo "unexpected npm: $*" >&2; exit 43 ;;\nesac\n`,
    );
    chmodSync(fakeNpm, 0o755);
    const xdg = join(dir, 'xdg');
    mkdirSync(join(xdg, 'aave-keeper'), { recursive: true, mode: 0o700 });
    const secretsFile = join(xdg, 'aave-keeper', 'secrets.env');
    writeFileSync(
      secretsFile,
      `PRIVATE_KEY=${key}\nSUPABASE_URL=http://127.0.0.1:${String(port)}\nSUPABASE_SERVICE_KEY=test-service-key\n`,
      { mode: 0o600 },
    );
    chmodSync(secretsFile, 0o600);
    const stageFile = join(dir, 'deploy-gate-stage.json');
    const baseEnv: NodeJS.ProcessEnv = {
      PATH: `${dir}${delimiter}${process.env.PATH ?? ''}`,
      HOME: dir,
      XDG_CONFIG_HOME: xdg,
      TERMUX_VERSION: '1',
      BASE_RPC_URL: `http://127.0.0.1:${String(port)}`,
      RPC_URL: `http://127.0.0.1:${String(port)}`,
      BASE_WS_RPC_URL: '',
      WS_RPC_URL: '',
      DEPLOYER_ADDRESS: signer,
      OWNER_ADDRESS: OWNER,
      OPERATOR_ADDRESS: signer,
      DEPLOY_MAX_USD: '',
      DRY_RUN: '',
      PRIVATE_KEY: '',
      DEPLOY_KEY: '',
      KEYSTORE_FILE: '',
      KEYSTORE_PASSWORD: '',
      DEPLOY_KEYSTORE_FILE: '',
      DEPLOY_KEYSTORE_PASSWORD: '',
      DEPLOY_KEYSTORE_PASSWORD_FILE: '',
      SUPABASE_URL: '',
      NEXT_PUBLIC_SUPABASE_URL: '',
      SUPABASE_SECRET_KEY: '',
      SERVICE_ROLE_KEY: '',
      SUPABASE_SERVICE_ROLE_KEY: '',
      SUPABASE_SERVICE_KEY: '',
      SUPABASE_KEY: '',
      DEPLOY_GATE_STAGE_FILE: stageFile,
      AUDIT_LOG: join(dir, 'audit.jsonl'),
    };
    const runWrapper = async (
      extraEnv: Record<string, string> = {},
    ): Promise<{ status: number | null; stdout: string; stderr: string }> => {
      const child = spawn('bash', [resolve(wrapper)], { cwd: process.cwd(), env: { ...baseEnv, ...extraEnv } });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString();
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString();
      });
      const status = await new Promise<number | null>((resolveClose) => child.on('close', resolveClose));
      return { status, stdout, stderr };
    };
    try {
      // 1. Not on Termux: refuses with the exact phone-only message and sends nothing.
      const notPhone = await runWrapper({ TERMUX_VERSION: '', PREFIX: '/usr' });
      assert.equal(notPhone.status, 1);
      assert.match(
        notPhone.stderr,
        /This command is for PHONE \(Termux\) only\. This machine is not Termux\. See docs\/TERMINALS\.md\./,
      );
      assert.equal(sent, 0, 'a laptop run must never send');

      // 2. No phone secret file: refuses and names the file and the key names.
      const emptyXdg = join(dir, 'empty-xdg');
      mkdirSync(emptyXdg, { recursive: true });
      const noSecrets = await runWrapper({ XDG_CONFIG_HOME: emptyXdg });
      assert.equal(noSecrets.status, 1);
      assert.match(noSecrets.stderr, /no phone secret file at .*aave-keeper\/secrets\.env/);
      assert.match(noSecrets.stderr, /PRIVATE_KEY/);
      assert.equal(sent, 0, 'a missing phone secret file must never send');

      // 3. Stale completed_stages row: deploy-stage refuses before npm runs.
      stageCompletedAt = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
      const stale = await runWrapper();
      assert.notEqual(stale.status, 0);
      assert.match(stale.stderr, /is stale: completed_at/);
      assert.equal(sent, 0, 'a stale stage row must never send');
      assert.equal(existsSync(marker), false, 'a stale stage row must stop before the deploy gate');
      stageCompletedAt = new Date().toISOString();

      // 4. Dollar cost above DEPLOY_MAX_USD=1.00: refuses and names both numbers.
      oraclePrice = 154_080_000_000_000n;
      const overCeiling = await runWrapper();
      assert.notEqual(overCeiling.status, 0);
      assert.match(overCeiling.stderr + overCeiling.stdout, /is above the DEPLOY_MAX_USD ceiling of \$1\.00/);
      assert.match(overCeiling.stdout, /estimated cost USD: \$108\./);
      assert.equal(sent, 0, 'a cost above the dollar ceiling must never send');
      oraclePrice = 154_080_000_000n;

      // 5. Balance below the floor: guard 6 refuses and says why.
      signerBalance = 4_000_000_000_000_000n;
      const short = await runWrapper();
      assert.notEqual(short.status, 0);
      assert.match(short.stderr + short.stdout, /the signing wallet .*holds 0\.004 ETH/);
      assert.match(short.stderr + short.stdout, /floor/);
      assert.equal(sent, 0, 'a short balance must never send');
      signerBalance = startBalance;

      // 6. Failed fresh balance read at the signing boundary: refused, no send.
      signerBalanceReads = 0;
      failSecondBalanceRead = true;
      const freshFailed = await runWrapper();
      failSecondBalanceRead = false;
      assert.notEqual(freshFailed.status, 0);
      assert.match(freshFailed.stderr + freshFailed.stdout, /deploy signer \(fresh before send\)|mock fresh balance read failed/);
      assert.equal(sent, 0, 'a failed fresh balance read must never send');
      assert.equal(
        signerBalanceReads,
        2,
        'the wrapper path must read the signer balance in preflight and again at the signing boundary',
      );

      // 7. Green: wrapper passes --confirm, refreshes the stage row, reads the
      //    fresh balance, sends once and prints the cost in dollars and address.
      sent = 0;
      signerBalanceReads = 0;
      const freshFile = join(dir, 'fresh-stage.json');
      const green = await runWrapper({ DEPLOY_GATE_STAGE_FILE: freshFile });
      assert.equal(green.status, 0, green.stderr + green.stdout);
      assert.equal(sent, 1, 'the phone deploy path must send exactly once');
      assert.equal(existsSync(marker), true, 'the phone deploy path must run npm run deploy:gate before the key is read');
      assert.match(readFileSync(marker, 'utf8'), /deploy:gate/);
      assert.equal(statSync(freshFile).mode & 0o777, 0o600);
      assert.match(readFileSync(freshFile, 'utf8'), /"id": 9001/);
      assert.ok(stageFetches >= 1, 'the wrapper must refresh state/deploy-gate-stage.json from public.completed_stages');
      assert.match(green.stdout, /signer balance\s+: 0\.005009860812694344 ETH/);
      assert.match(green.stdout, /gas price\s+: 0\.0072 gwei max fee, 0 gwei tip/);
      assert.match(green.stdout, /estimated cost USD: \$0\.1082 at the pinned max fee/);
      assert.match(green.stdout, /fresh balance\s+: 0\.005009860812694344 ETH/);
      assert.match(green.stdout, new RegExp(`contract address: ${contractAddress}`));
      assert.equal(green.stdout.includes(key), false, 'the operator key value must never be printed');
      assert.equal(green.stdout.includes('test-service-key'), false, 'the Supabase key value must never be printed');
    } finally {
      server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
