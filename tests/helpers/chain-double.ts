// PURPOSE: Test file that checks chain double for aave-keeper-base.
/**
 * Typed test seams for the chain client and wallet.
 *
 * The old tests pushed partial mock objects through an unchecked double cast.
 * That hid wrong shapes from the compiler. These helpers build the REAL viem
 * client and wallet through `src/chain.ts`, then replace only the methods a
 * test scripts, through a Proxy that keeps the real type. A method the test
 * does not script still runs the real client and reaches the network-free
 * fetch below, which refuses loudly.
 */
import type { Address, Hex } from 'viem';
import { zeroAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { createClient, createWallet, type KeeperClient, type KeeperWallet } from '../../src/chain.js';
import type { Config } from '../../src/config.js';

/** A public Hardhat test key. It holds no funds and is never used on a network. */
export const TEST_PRIVATE_KEY: Hex = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';

/** One complete Config with the required fields; a test overrides what it reads. */
export function testConfig(overrides: Partial<Config> = {}): Config {
  const base: Config = {
    chainId: 8453,
    rpcUrls: ['http://127.0.0.1:1'],
    poolAddress: zeroAddress,
    dataProvider: zeroAddress,
    oracle: zeroAddress,
    profitFloorBps: 10,
    profitFloorFromEnv: false,
    autoMaxTradeUsd: 0,
    depthShareBps: 0,
    swapRouter: zeroAddress,
    swapFactory: zeroAddress,
    swapFeeTiers: [],
    weethDeeperPool: false,
    weth: zeroAddress,
    scanBlocks: 1n,
    refreshMs: 1_000,
    pollMs: 1_000,
    sweepMs: 60_000,
    oraclePaceMs: 1_000,
    oracleMoveBps: 10,
    sanctionsFile: 'state/sanctions.json',
    hotHealthFactor: 1.05,
    armHealthFactor: 1.01,
    armTtlMs: 5_000,
    armedSends: false,
    hotMax: 25,
    decisionLogRepeatMs: 60_000,
    dryRun: true,
    triggers: { socket: true, multicall: true, oracle: true, rival: true },
    minSignerEthWei: 0n,
    closeFactorBps: 5_000n,
    slippageBps: 30,
    gasLimit: 2_500_000n,
    bundleSend: false,
    bundleAboveNetUsd: 1_000,
    bundleMaxBidWei: 0n,
    bundleProfitShareBps: 0,
    bundleGasBound: 9_229_457n,
    priorityFeeGwei: 0.3,
    maxBorrowers: 100,
    concurrency: 4,
    tuning: [],
    debug: false,
  };
  return { ...base, ...overrides };
}

/** The fetch used when an unscripted client method is reached: it refuses. */
export const refusingFetch: typeof fetch = async () => {
  throw new Error('unexpected RPC read in a test: script this client method or use a local fake');
};

/** A real KeeperClient whose unscripted methods refuse before any network I/O. */
export function realClient(cfg: Config = testConfig()): KeeperClient {
  return createClient(cfg, { fetchImpl: refusingFetch });
}

/** A real KeeperWallet built by the repository code from a public test key. */
export function realWallet(cfg: Config = testConfig({ privateKey: TEST_PRIVATE_KEY })): KeeperWallet {
  return createWallet(cfg);
}

/** Keeps the real type while replacing only the named methods with scripted ones. */
export function withOverrides<T extends object>(base: T, overrides: Readonly<Record<string, unknown>>): T {
  return new Proxy(base, {
    get(target, property, receiver) {
      if (typeof property === 'string' && Object.hasOwn(overrides, property)) return overrides[property];
      const value: unknown = Reflect.get(target, property, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

/** The test wallet's address, for assertions that read account.address. */
export const TEST_WALLET_ADDRESS: Address = privateKeyToAccount(TEST_PRIVATE_KEY).address;
