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
import { describe, it } from 'node:test';
import {
  createPublicClient,
  custom,
  encodeFunctionResult,
  numberToHex,
  toFunctionSelector,
  zeroAddress,
  type Address,
} from 'viem';
import { erc20Abi, poolAbi } from '../src/abi.js';
import {
  BASE_CHAIN_ID,
  chainEntries,
  chainEntry,
  chainIdRefusal,
  constructorRefusal,
  deployerRefusal,
  deployRefusals,
  ETHEREUM_CHAIN_ID,
  gasFloorRefusal,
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
const BASE_POOL = '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5' as Address;
const PROVIDER = '0x2f39d218133AFaB8F2B819B1066c7E434Ad94E9e' as Address;
const OTHER = '0x00000000000000000000000000000000000000ff' as Address;
/** The cold owner. It receives profit and controls roles, and pays no gas. */
const OWNER = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a' as Address;
/** The hot keeper. It liquidates and can never move funds to itself. */
const OPERATOR = '0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0' as Address;
/** The funded wallet that signs the deploy. It owns nothing. */
const DEPLOYER = '0xc873fEcbd354f5A56E00E710B90EF4201db2448d' as Address;
const BPS = 10n;

interface FakeOptions {
  chainId?: number;
  /** This address answers eth_getCode with 0x. */
  emptyCodeAt?: Address;
  /** What the router's WETH9() answers. */
  routerWeth?: Address;
  /** Whether the pool's reserve list includes USDC. */
  includesUsdc?: boolean;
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
        if (lower(call.to) === lower(entry.oracle)) {
          return encodeFunctionResult({ abi: [{ type: 'function', name: 'ADDRESSES_PROVIDER', inputs: [], outputs: [{ type: 'address' }], stateMutability: 'view' }], functionName: 'ADDRESSES_PROVIDER', result: PROVIDER });
        }
        if (lower(call.to) === lower(PROVIDER)) {
          if (selector === toFunctionSelector('getPool()')) {
            return encodeFunctionResult({ abi: [{ type: 'function', name: 'getPool', inputs: [], outputs: [{ type: 'address' }], stateMutability: 'view' }], functionName: 'getPool', result: entry.pool });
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
  it('names the five mainnet addresses and USDC, each read on chain', () => {
    const mainnet = chainEntry(ETHEREUM_CHAIN_ID);
    assert.equal(mainnet.name, 'ethereum');
    assert.equal(mainnet.pool, MAINNET_POOL);
    assert.equal(mainnet.balancerVault, MAINNET_VAULT);
    assert.equal(mainnet.swapRouter, MAINNET_ROUTER);
    assert.equal(mainnet.oracle, MAINNET_ORACLE);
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
  });

  it('refuses an unknown chain and names the ones that exist', () => {
    assert.throws(() => chainEntry(9999), /known chains: 8453 \(base\), 1 \(ethereum\)/);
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
  });

  it('fails when the RPC is another chain', async () => {
    await assert.rejects(
      () => verifyChainEntry(fakeClient({ chainId: BASE_CHAIN_ID }), chainEntry(ETHEREUM_CHAIN_ID)),
      /chain 8453, expected 1/,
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
    assert.match(deployerRefusal(OWNER, DEPLOYER) ?? '', /the signer 0xbdf5.* is not the configured deployer 0xc873/);
    assert.match(deployerRefusal(DEPLOYER, undefined) ?? '', /DEPLOYER_ADDRESS is not set/);
    assert.equal(deployerRefusal(DEPLOYER, DEPLOYER), undefined);
  });

  it('refuses a zero constructor address', () => {
    assert.match(
      zeroAddressRefusal([OWNER, OPERATOR, MAINNET_VAULT, zeroAddress, MAINNET_ROUTER, MAINNET_ORACLE, BPS], mainnet) ?? '',
      /zero address/,
    );
    assert.equal(zeroAddressRefusal(args, mainnet), undefined);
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
      /constructor minProfitBps is 500, expected 10/,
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
    assert.match(below ?? '', /the signing wallet 0xc873.*holds 0\.000000000000001 ETH/);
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
    assert.match(refusals[0] ?? '', /the signing wallet 0xc873/);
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
});
