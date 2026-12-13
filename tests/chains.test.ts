/**
 * Chain entries, the five address checks, and the deploy guards.
 *
 * The chain-id, zero-address, constructor and gas-floor guards are each proven
 * here with the input they exist to refuse. Remove one and this file fails;
 * `npm run test:mutation` proves that independently by deleting each guard in
 * the source and requiring this suite to go red.
 *
 * `verifyChainEntry` is driven by a scripted viem transport, so the address
 * checks are exercised without a network: a wrong address, a missing contract
 * or a router wired to another WETH must all throw.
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
import { balancerVaultAbi, erc20Abi, poolAbi, swapRouter02Abi } from '../src/abi.js';
import {
  BASE_CHAIN_ID,
  chainEntries,
  chainEntry,
  chainIdRefusal,
  constructorRefusal,
  deployRefusals,
  ETHEREUM_CHAIN_ID,
  gasFloorRefusal,
  verifyChainEntry,
  zeroAddressRefusal,
  zeroEntryFields,
} from '../src/chains.js';
import { loadConfig } from '../src/config.js';

const MAINNET_POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2' as Address;
const MAINNET_VAULT = '0xBA12222222228d8Ba445958a75a0704d566BF2C8' as Address;
const MAINNET_ROUTER = '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45' as Address;
const MAINNET_WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2' as Address;
const MAINNET_USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' as Address;
const BASE_POOL = '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5' as Address;
const AWETH = '0x4d5F47FA6A74757f35C14fD3a6Ef8E3C9BC514E8' as Address;
const AUSDC = '0x98C23E9d8f34FEFb1B7BD6a91B7FF122F4e16F5c' as Address;
const OTHER = '0x00000000000000000000000000000000000000ff' as Address;

interface FakeOptions {
  chainId?: number;
  /** This address answers eth_getCode with 0x. */
  emptyCodeAt?: Address;
  /** What the router's WETH9() answers. */
  routerWeth?: Address;
  /** What the pool's getReserveData(USDC) reports as the aToken. */
  aToken?: Address;
}

function fakeClient(options: FakeOptions = {}) {
  const entry = chainEntry(ETHEREUM_CHAIN_ID);
  const lower = (value: string) => value.toLowerCase();
  const transport = custom({
    async request({ method, params }: { method: string; params?: unknown }) {
      if (method === 'eth_chainId') return numberToHex(options.chainId ?? entry.chainId);
      if (method === 'eth_getCode') {
        // eth_getCode carries the address bare; eth_call carries a call object.
        const first = (params as [Address | { address?: Address; to?: Address; data?: string }])[0];
        const target = typeof first === 'string' ? first : (first?.address ?? '0x');
        if (options.emptyCodeAt !== undefined && lower(target) === lower(options.emptyCodeAt)) return '0x';
        return '0x6080604052';
      }
      if (method === 'eth_call') {
        const call = (params as [{ to: Address; data: string }])[0];

        const selector = call.data.slice(0, 10);
        if (lower(call.to) === lower(entry.pool) && selector === toFunctionSelector('getReserveData(address)')) {
          return encodeFunctionResult({
            abi: poolAbi,
            functionName: 'getReserveData',
            result: [
              0n,
              0n,
              0n,
              0n,
              0n,
              0n,
              0,
              0,
              options.aToken ?? AWETH,
              OTHER,
              aUSDCVarDebt(),
              OTHER,
              0n,
              0n,
              0n,
            ],
          });
        }
        if (lower(call.to) === lower(entry.balancerVault) && selector === toFunctionSelector('getProtocolFeesCollector()')) {
          return encodeFunctionResult({ abi: balancerVaultAbi, functionName: 'getProtocolFeesCollector', result: OTHER });
        }
        if (lower(call.to) === lower(entry.swapRouter) && selector === toFunctionSelector('WETH9()')) {
          return encodeFunctionResult({ abi: swapRouter02Abi, functionName: 'WETH9', result: options.routerWeth ?? entry.weth });
        }
        if (lower(call.to) === lower(entry.weth) && selector === toFunctionSelector('name()')) {
          return encodeFunctionResult({ abi: erc20Abi, functionName: 'name', result: 'Wrapped Ether' });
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

function aUSDCVarDebt(): Address {
  return '0x72E95b8931767C79bA4EeE721354d6E99a61D004' as Address;
}

describe('chain entries', () => {
  it('keeps Base exactly as the keeper ran it', () => {
    const baseEntry = chainEntry(BASE_CHAIN_ID);
    assert.equal(baseEntry.name, 'base');
    assert.equal(baseEntry.pool, '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5');
    assert.equal(baseEntry.balancerVault, '0xBA12222222228d8Ba445958a75a0704d566BF2C8');
    assert.equal(baseEntry.swapRouter, '0x2626664c2603336E57B271c5C0b26F421741e481');
    assert.equal(baseEntry.weth, '0x4200000000000000000000000000000000000006');
    assert.equal(baseEntry.dataProvider, '0x2d8A3C5677189723C4cB8873CfC9C8976FDF38Ac');
    assert.equal(baseEntry.oracle, '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156');
    assert.equal(baseEntry.swapFactory, '0x33128a8fC17869897dcE68Ed026d694621f6FDfD');
    assert.equal(baseEntry.rpcUrl, 'https://base-rpc.publicnode.com,https://mainnet.base.org');
    assert.equal(baseEntry.scanBlocks, 432_000n);
    assert.equal(baseEntry.defaultGasLimit, 2_500_000n);
  });

  it('names the five mainnet addresses, and USDC, that were read on chain', () => {
    const mainnet = chainEntry(ETHEREUM_CHAIN_ID);
    assert.equal(mainnet.name, 'ethereum');
    assert.equal(mainnet.pool, MAINNET_POOL);
    assert.equal(mainnet.balancerVault, MAINNET_VAULT);
    assert.equal(mainnet.swapRouter, MAINNET_ROUTER);
    assert.equal(mainnet.weth, MAINNET_WETH);
    assert.equal(mainnet.usdc, MAINNET_USDC);
  });

  it('leaves mainnet runtime addresses absent rather than copying Base ones', () => {
    const mainnet = chainEntry(ETHEREUM_CHAIN_ID);
    assert.equal(mainnet.dataProvider, undefined);
    assert.equal(mainnet.oracle, undefined);
    assert.equal(mainnet.swapFactory, undefined);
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
    assert.equal(byName.get('pool')?.address, MAINNET_POOL);
    assert.match(byName.get('pool')?.read ?? '', /getReserveData\(USDC\)\.aToken = 0x/);
    assert.equal(byName.get('balancerVault')?.address, MAINNET_VAULT);
    assert.match(byName.get('balancerVault')?.read ?? '', /getProtocolFeesCollector\(\) = 0x/);
    assert.equal(byName.get('swapRouter')?.address, MAINNET_ROUTER);
    assert.match(byName.get('swapRouter')?.read ?? '', /WETH9\(\) = 0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2/);
    assert.equal(byName.get('weth')?.address, MAINNET_WETH);
    assert.match(byName.get('weth')?.read ?? '', /name\(\) = Wrapped Ether, decimals\(\) = 18/);
    assert.equal(byName.get('usdc')?.address, MAINNET_USDC);
    assert.match(byName.get('usdc')?.read ?? '', /symbol\(\) = USDC, decimals\(\) = 6/);
  });

  it('fails when the RPC is another chain', async () => {
    await assert.rejects(() => verifyChainEntry(fakeClient({ chainId: BASE_CHAIN_ID }), chainEntry(ETHEREUM_CHAIN_ID)), /chain 8453, expected 1/);
  });

  it('fails when an address has no code', async () => {
    await assert.rejects(
      () => verifyChainEntry(fakeClient({ emptyCodeAt: MAINNET_ROUTER }), chainEntry(ETHEREUM_CHAIN_ID)),
      /no code at swapRouter 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45/,
    );
  });

  it('fails when the pool holds no USDC reserve', async () => {
    await assert.rejects(
      () => verifyChainEntry(fakeClient({ aToken: zeroAddress }), chainEntry(ETHEREUM_CHAIN_ID)),
      /returns no USDC reserve/,
    );
  });

  it('fails when the router is wired to a different WETH', async () => {
    await assert.rejects(
      () => verifyChainEntry(fakeClient({ routerWeth: MAINNET_USDC }), chainEntry(ETHEREUM_CHAIN_ID)),
      /router .* answers WETH9\(\) = .*A0b86991.* expected 0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2/,
    );
  });
});

describe('deploy guards', () => {
  const mainnet = chainEntry(ETHEREUM_CHAIN_ID);
  const mainnetArgs = [MAINNET_VAULT, MAINNET_POOL, MAINNET_ROUTER] as const;

  it('refuses an RPC that is not the requested chain', () => {
    assert.match(chainIdRefusal(BASE_CHAIN_ID, ETHEREUM_CHAIN_ID) ?? '', /RPC answers as chain 8453, but CHAIN_ID requested chain 1/);
    assert.equal(chainIdRefusal(ETHEREUM_CHAIN_ID, ETHEREUM_CHAIN_ID), undefined);
  });

  it('refuses a zero constructor address', () => {
    assert.match(zeroAddressRefusal([MAINNET_VAULT, zeroAddress, MAINNET_ROUTER], mainnet) ?? '', /zero address/);
    assert.equal(zeroAddressRefusal(mainnetArgs, mainnet), undefined);
  });

  it('refuses constructor arguments that are not the chain entry', () => {
    // The original failure: Base addresses sent to a chain-1 deploy.
    assert.match(constructorRefusal([MAINNET_VAULT, BASE_POOL, MAINNET_ROUTER], mainnet) ?? '', /constructor pool is .*A238Dd80.* the ethereum chain entry says 0x87870Bca/);
    assert.match(constructorRefusal([BASE_POOL, MAINNET_POOL, MAINNET_ROUTER], mainnet) ?? '', /constructor balancerVault is/);
    assert.equal(constructorRefusal(mainnetArgs, mainnet), undefined);
  });

  it('refuses a deployer below the chain gas floor', () => {
    const below = gasFloorRefusal({ balanceWei: 1_000n, requiredWei: 1_000n, floorWei: mainnet.minDeployerEthWei, chainName: 'ethereum' });
    assert.match(below ?? '', /the deployer holds 0\.000000000000001 ETH, the gas floor is 0\.01 ETH/);
    const atFloor = gasFloorRefusal({ balanceWei: mainnet.minDeployerEthWei, requiredWei: 0n, floorWei: mainnet.minDeployerEthWei, chainName: 'ethereum' });
    assert.equal(atFloor, undefined);
  });

  it('uses the stricter of the deploy cost and the chain floor', () => {
    const short = gasFloorRefusal({ balanceWei: 20_000_000_000_000_000n, requiredWei: 30_000_000_000_000_000n, floorWei: 1n, chainName: 'base' });
    assert.match(short ?? '', /this deploy needs 0\.03\)/);
  });

  it('collects every refusal, so one pass shows all four', () => {
    const refusals = deployRefusals({
      requestedChainId: ETHEREUM_CHAIN_ID,
      rpcChainId: BASE_CHAIN_ID,
      entry: mainnet,
      constructorArgs: [BASE_POOL, zeroAddress, MAINNET_ROUTER],
      balanceWei: 0n,
      requiredWei: 1n,
    });
    assert.equal(refusals.length, 4);
    assert.match(refusals.join('\n'), /RPC answers as chain 8453/);
    assert.match(refusals.join('\n'), /zero address/);
    assert.match(refusals.join('\n'), /constructor balancerVault is/);
    assert.match(refusals.join('\n'), /gas floor is/);
  });

  it('passes a correct, funded mainnet deploy', () => {
    assert.deepEqual(
      deployRefusals({
        requestedChainId: ETHEREUM_CHAIN_ID,
        rpcChainId: ETHEREUM_CHAIN_ID,
        entry: mainnet,
        constructorArgs: mainnetArgs,
        balanceWei: mainnet.minDeployerEthWei,
        requiredWei: 0n,
      }),
      [],
    );
  });
});

describe('loadConfig is chain-aware', () => {
  it('defaults to Base and keeps its addresses', () => {
    const saved = process.env.CHAIN_ID;
    delete process.env.CHAIN_ID;
    try {
      const cfg = loadConfig();
      assert.equal(cfg.chainId, BASE_CHAIN_ID);
      assert.equal(cfg.poolAddress, BASE_POOL);
      assert.equal(cfg.balancerVault, chainEntry(BASE_CHAIN_ID).balancerVault);
      assert.equal(cfg.dataProvider, chainEntry(BASE_CHAIN_ID).dataProvider);
    } finally {
      if (saved !== undefined) process.env.CHAIN_ID = saved;
    }
  });

  it('refuses to run a keeper on a chain whose runtime addresses are unverified', () => {
    const saved = process.env.CHAIN_ID;
    process.env.CHAIN_ID = '1';
    try {
      assert.throws(() => loadConfig(), /chain 1 \(ethereum\) has no verified Aave data provider/);
    } finally {
      if (saved === undefined) delete process.env.CHAIN_ID;
      else process.env.CHAIN_ID = saved;
    }
  });

  it('gives a deploy the mainnet constructor addresses and no live-run fallbacks', () => {
    const saved = process.env.CHAIN_ID;
    process.env.CHAIN_ID = '1';
    try {
      const cfg = loadConfig({ purpose: 'deploy' });
      assert.equal(cfg.chainId, ETHEREUM_CHAIN_ID);
      assert.equal(cfg.poolAddress, MAINNET_POOL);
      assert.equal(cfg.balancerVault, MAINNET_VAULT);
      assert.equal(cfg.swapRouter, MAINNET_ROUTER);
      assert.equal(cfg.weth, MAINNET_WETH);
      // Not silently inherited from Base: the deploy never reads these, and a
      // keeper started from this config is refused above.
      assert.equal(cfg.dataProvider, zeroAddress);
      assert.equal(cfg.oracle, zeroAddress);
      assert.equal(cfg.swapFactory, zeroAddress);
    } finally {
      if (saved === undefined) delete process.env.CHAIN_ID;
      else process.env.CHAIN_ID = saved;
    }
  });

  it('refuses an unknown CHAIN_ID', () => {
    const saved = process.env.CHAIN_ID;
    process.env.CHAIN_ID = '424242';
    try {
      assert.throws(() => loadConfig(), /chain 424242 has no entry/);
    } finally {
      if (saved === undefined) delete process.env.CHAIN_ID;
      else process.env.CHAIN_ID = saved;
    }
  });
});
