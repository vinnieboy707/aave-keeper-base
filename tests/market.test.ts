// PURPOSE: Test file that checks market.test for aave-keeper-base.
/**
 * MarketReader: the read path that turns pool state into a priced opportunity.
 *
 * Driven by a scripted fake client, so every number here is the module's own
 * arithmetic — unit scaling, the close factor, the bonus, the seize cap and the
 * best-pair choice — rather than a mock of the answer.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { decodeFunctionData, encodeFunctionResult, parseAbi, zeroAddress, type Address, type Hex } from 'viem';
import {
  clearsProfitFloor,
  floorDisagreement,
  MarketReader,
  rankByBonus,
  refuseOversized,
  seizeFitsCollateral,
  ticketFor,
  type Opportunity,
} from '../src/market.js';
import { excessDepthImpactBps } from '../src/sizing.js';
import { evaluate, freshState, loadPolicy } from '../src/policy.js';
import {
  encodePath,
  decodePathHops,
  pathHash,
  PathAllowlist,
  WEETH_ALLOWED_POOL_LABEL,
  WEETH_DEEPER_POOL_LABEL,
} from '../src/flash.js';
import { BALANCER_V2_VAULT, liveLoanSources } from '../src/loan-source.js';
import type { KeeperClient } from '../src/chain.js';
import type { Config } from '../src/config.js';
import { realClient, testConfig, withOverrides } from './helpers/chain-double.js';

const USER = '0x00000000000000000000000000000000000000aa' as Address;
const POOL = '0x00000000000000000000000000000000000000bb' as Address;
const DATA_PROVIDER = '0x00000000000000000000000000000000000000cc' as Address;
const ORACLE = '0x00000000000000000000000000000000000000dd' as Address;
const WETH = '0x00000000000000000000000000000000000000ee' as Address;
const USDC = '0x00000000000000000000000000000000000000ff' as Address;
const USD_8 = 100_000_000n;

interface Reserve {
  asset: Address;
  symbol: string;
  decimals: number;
  bonusBps: number;
  /** Aave liquidation protocol fee in bps; defaults to 0 for older fixtures. */
  protocolFeeBps?: number;
  /** Liquidation threshold in bps; defaults to 8000, so only a dead reserve says 0. */
  thresholdBps?: number;
  /** Active flag from getReserveConfigurationData; defaults to true. */
  active?: boolean;
  /** Frozen flag from getReserveConfigurationData; defaults to false. */
  frozen?: boolean;
  priceUsd: number;
  /** Collateral supplied as aToken. */
  collateral: bigint;
  /** Variable debt owed. */
  debt: bigint;
}

interface Script {
  healthFactor: number;
  reserves: Reserve[];
  /** Reserve addresses that revert on every read. */
  broken?: Address[];
  /** Reserve addresses whose oracle price read fails (stale or unavailable). */
  priceFailed?: Address[];
  gasPriceWei?: bigint;
  /** The pool the swap route's last hop resolves to. */
  pool?: Address;
  /** What that pool holds of the debt asset: the measured exit depth. */
  exitHeld?: bigint;
  /** What the Balancer Vault holds of the debt asset: the lender capacity. */
  vaultHeld?: bigint;
  /** Per-lender live balances keyed by loan source id; the Aave aToken holds the aave-v3 liquidity. */
  lenderHeld?: Record<string, bigint>;
  /** Per-fee pools for the route-choice tests: the pool and its debt-side balance. */
  poolsByFee?: { fee: number; pool: Address; exitHeld: bigint }[];
  /** Path hashes the fake contract answers `allowedPath` true for. */
  allowedHashes?: string[];
  /** The flash fee the Vault's collector reports, in bps. */
  flashFeeBps?: number;
  /** Make the collector unreadable, to prove the fallback is not zero. */
  flashFeeBroken?: boolean;
  /** The L1 data fee in wei the GasPriceOracle reports on Base. */
  l1FeeWei?: bigint;
  /** Addresses of contract reads in order, when a test asserts the chain wiring. */
  trace?: string[];
}

const AAVE_ATOKEN = '0x00000000000000000000000000000000000000a7' as Address;
const SPARK_ATOKEN = '0x00000000000000000000000000000000000000a8' as Address;
const ALL_LIVE_LENDERS = [
  ...liveLoanSources({ chain: 'base' }),
  ...liveLoanSources({ chain: 'ethereum' }),
  ...liveLoanSources({ chain: 'arbitrum' }),
];

const multicall3Abi = parseAbi([
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
]);
const innerAbi = parseAbi([
  'function getAssetPrice(address asset) view returns (uint256)',
  'function getReserveConfigurationData(address asset) view returns (uint256 decimals, uint256 ltv, uint256 liquidationThreshold, uint256 liquidationBonus, uint256 reserveFactor, bool usageAsCollateralEnabled, bool borrowingEnabled, bool stableBorrowRateEnabled, bool isActive, bool isFrozen)',
  'function getUserReserveData(address asset, address user) view returns (uint256 currentATokenBalance, uint256 currentStableDebt, uint256 currentVariableDebt, uint256 principalStableDebt, uint256 scaledVariableDebt, uint256 stableBorrowRate, uint256 liquidityRate, uint40 stableRateLastUpdated, bool usageAsCollateralEnabled)',
  'function symbol() view returns (string)',
  'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)',
  'function getConfiguration(address asset) view returns (uint256)',
]);

function fake(script: Script) {
  const calls: string[] = [];
  const byAsset = new Map(script.reserves.map((r) => [r.asset.toLowerCase(), r]));
  const broken = (asset: string | undefined): boolean =>
    script.broken?.some((entry) => entry.toLowerCase() === asset) === true;
  const priceFailed = (asset: string | undefined): boolean =>
    script.priceFailed?.some((entry) => entry.toLowerCase() === asset) === true;
  const configOf = (r: Reserve) =>
    [
      BigInt(r.decimals),
      0n,
      BigInt(r.thresholdBps ?? 8000),
      BigInt(r.bonusBps),
      0n,
      false,
      false,
      false,
      r.active ?? true,
      r.frozen ?? false,
    ] as const;
  const positionOf = (r: Reserve) => [r.collateral, 0n, r.debt, 0n, 0n, 0n, 0n, 0, true] as const;
  const configWordOf = (r: Reserve): bigint =>
    (BigInt(r.bonusBps) << 32n) | (BigInt(r.protocolFeeBps ?? 0) << 152n);
  const priceOf = (r: Reserve) => BigInt(Math.round(r.priceUsd * Number(USD_8)));
  const accountOf = () => {
    // Aave reports collateral and total debt in USD base units (8 decimals).
    const usd8 = (amount: bigint, decimals: number, price: number) =>
      (Number(amount) / 10 ** decimals) * price * Number(USD_8);
    const collateralBase = script.reserves.reduce(
      (sum, r) => sum + usd8(r.collateral, r.decimals, r.priceUsd),
      0,
    );
    const debtBase = script.reserves.reduce((sum, r) => sum + usd8(r.debt, r.decimals, r.priceUsd), 0);
    return [
      BigInt(Math.round(collateralBase)),
      BigInt(Math.round(debtBase)),
      0n,
      0n,
      0n,
      BigInt(Math.round(script.healthFactor * 1e18)),
    ] as const;
  };
  const client = {
    // Multicall3 aggregate3: prices, reserve metadata, reserve positions and
    // account health all decode from the same table the single reads use.
    call: async (input: { to: Address; data: Hex; blockNumber?: bigint }) => {
      calls.push('aggregate3');
      void input.blockNumber;
      const decoded = decodeFunctionData({ abi: multicall3Abi, data: input.data });
      if (decoded.functionName !== 'aggregate3') throw new Error(`unexpected aggregate call ${decoded.functionName}`);
      const rows = decoded.args[0].map((row) => {
        try {
          const inner = decodeFunctionData({ abi: innerAbi, data: row.callData });
          if (inner.functionName === 'getAssetPrice') {
            const asset = inner.args[0].toLowerCase();
            const r = byAsset.get(asset);
            if (r === undefined) throw new Error(`no price for ${asset}`);
            if (broken(asset)) throw new Error('reserve unreadable');
            if (priceFailed(asset)) throw new Error('oracle price unreadable');
            return {
              success: true,
              returnData: encodeFunctionResult({ abi: innerAbi, functionName: 'getAssetPrice', result: priceOf(r) }),
            };
          }
          if (inner.functionName === 'getReserveConfigurationData') {
            const asset = inner.args[0].toLowerCase();
            const r = byAsset.get(asset);
            if (r === undefined) throw new Error(`unknown reserve ${asset}`);
            if (broken(asset)) throw new Error('reserve unreadable');
            return {
              success: true,
              returnData: encodeFunctionResult({
                abi: innerAbi,
                functionName: 'getReserveConfigurationData',
                result: configOf(r),
              }),
            };
          }
          if (inner.functionName === 'getUserReserveData') {
            const asset = inner.args[0].toLowerCase();
            const r = byAsset.get(asset);
            if (r === undefined) throw new Error(`unknown reserve ${asset}`);
            if (broken(asset)) throw new Error('reserve unreadable');
            return {
              success: true,
              returnData: encodeFunctionResult({
                abi: innerAbi,
                functionName: 'getUserReserveData',
                result: positionOf(r),
              }),
            };
          }
          if (inner.functionName === 'symbol') {
            const asset = row.target.toLowerCase();
            const r = byAsset.get(asset);
            if (r === undefined) throw new Error(`unknown reserve ${asset}`);
            if (broken(asset)) throw new Error('reserve unreadable');
            return {
              success: true,
              returnData: encodeFunctionResult({ abi: innerAbi, functionName: 'symbol', result: r.symbol }),
            };
          }
          if (inner.functionName === 'getUserAccountData') {
            return {
              success: true,
              returnData: encodeFunctionResult({
                abi: innerAbi,
                functionName: 'getUserAccountData',
                result: accountOf(),
              }),
            };
          }
          throw new Error('unexpected inner call');
        } catch {
          // strict: the inner failure is the answer this test models, and the row carries it
          return { success: false, returnData: '0x' as Hex };
        }
      });
      return { data: encodeFunctionResult({ abi: multicall3Abi, functionName: 'aggregate3', result: rows }) };
    },
    readContract: async (args: { address: Address; functionName: string; args?: readonly unknown[] }) => {
      const fn = args.functionName;
      calls.push(fn);
      script.trace?.push(`${fn}:${args.address.toLowerCase()}`);
      if (fn === 'getReservesList') return script.reserves.map((r) => r.asset);
      if (fn === 'getUserAccountData') return accountOf();
      if (fn === 'getReserveData') {
        const asset = (args.args?.[0] as Address | undefined)?.toLowerCase();
        if (byAsset.get(asset ?? '') === undefined) throw new Error(`unknown reserve ${asset}`);
        if (broken(asset)) throw new Error('reserve unreadable');
        const source = ALL_LIVE_LENDERS.find((entry) => entry.address.toLowerCase() === args.address.toLowerCase());
        const aToken = source?.id === 'spark' ? SPARK_ATOKEN : AAVE_ATOKEN;
        return [0n, 0n, 0n, 0n, 0n, 0n, 0, 0, aToken, zeroAddress, zeroAddress, zeroAddress, 0n, 0n, 0n] as const;
      }
      // `symbol` and `getAssetPrice` carry the asset as the call target; the
      // reserve-scoped reads pass it as the first argument.
      const target = (
        fn === 'symbol' ? args.address : (args.args?.[0] as Address | undefined)
      )?.toLowerCase();
      if (broken(target)) throw new Error('reserve unreadable');

      if (fn === 'getReserveConfigurationData') {
        const r = byAsset.get(target ?? '');
        if (r === undefined) throw new Error(`unknown reserve ${target}`);
        return configOf(r);
      }
      if (fn === 'getConfiguration') {
        const r = byAsset.get(target ?? '');
        if (r === undefined) throw new Error(`unknown reserve ${target}`);
        return configWordOf(r);
      }
      if (fn === 'symbol') return byAsset.get(target ?? '')?.symbol ?? '???';
      if (fn === 'getAssetPrice') {
        const r = byAsset.get(target ?? '');
        if (r === undefined) throw new Error(`no price for ${target}`);
        if (priceFailed(target)) throw new Error('oracle price unreadable');
        return priceOf(r);
      }
      if (fn === 'getUserReserveData') {
        const r = byAsset.get(target ?? '');
        if (r === undefined) throw new Error(`unknown reserve ${target}`);
        return positionOf(r);
      }
      if (fn === 'allowedPath') {
        return (script.allowedHashes ?? []).includes(String(args.args?.[0]));
      }
      if (fn === 'getPool') {
        if (script.poolsByFee !== undefined) {
          const fee = Number(args.args?.[2]);
          return script.poolsByFee.find((entry) => entry.fee === fee)?.pool ?? zeroAddress;
        }
        if (script.pool === undefined) throw new Error('no pool scripted for this route');
        return script.pool;
      }
      if (fn === 'balanceOf') {
        // The holder decides the meaning: a pool's balance of the debt asset is
        // the exit depth, a lender's own address (or its aToken) is what that
        // lender can fill. An unscripted holder is a read this test did not ask
        // for, and it must fail loudly.
        const holder = (args.args?.[0] as Address | undefined)?.toLowerCase();
        const feePool = script.poolsByFee?.find((entry) => entry.pool.toLowerCase() === holder);
        if (feePool !== undefined) return feePool.exitHeld;
        if (script.pool !== undefined && holder === script.pool.toLowerCase()) {
          return script.exitHeld ?? 0n;
        }
        const lenderScripted = script.lenderHeld !== undefined || script.vaultHeld !== undefined;
        if (holder === AAVE_ATOKEN.toLowerCase()) {
          return (
            script.lenderHeld?.['aave-v3'] ??
            script.lenderHeld?.['aave-v3-batch'] ??
            (lenderScripted ? 0n : 10n ** 30n)
          );
        }
        if (holder === SPARK_ATOKEN.toLowerCase()) {
          return script.lenderHeld?.['spark'] ?? 0n;
        }
        if (script.vaultHeld !== undefined && holder === BALANCER_V2_VAULT.toLowerCase()) {
          return script.vaultHeld;
        }
        const lender = ALL_LIVE_LENDERS.find(
          (source) =>
            source.address.toLowerCase() === holder &&
            source.id !== 'aave-v3' &&
            source.id !== 'aave-v3-batch',
        );
        if (lender !== undefined) {
          return (
            script.lenderHeld?.[lender.id] ??
            (lender.id === 'balancer-v2' && !lenderScripted ? 10n ** 30n : 0n)
          );
        }
        throw new Error(`balance holder not scripted: ${String(holder)}`);
      }
      if (fn === 'getProtocolFeesCollector') {
        if (script.flashFeeBroken === true) throw new Error('collector unreadable');
        return '0x00000000000000000000000000000000000000c1' as Address;
      }
      if (fn === 'getFlashLoanFeePercentage') {
        if (script.flashFeeBroken === true) throw new Error('fee unreadable');
        // WAD: one basis point is 1e14.
        return BigInt(Math.round((script.flashFeeBps ?? 0) * 1e14));
      }
      if (fn === 'getL1Fee') return script.l1FeeWei ?? 0n;
      throw new Error(`unscripted call ${fn}`);
    },
    getGasPrice: async () => {
      calls.push('getGasPrice');
      return script.gasPriceWei ?? 10_000_000n;
    },
  };
  return {
    client: withOverrides(realClient(), {
      call: client.call,
      readContract: client.readContract,
      getGasPrice: client.getGasPrice,
    }),
    calls,
  };
}

const SWAP_FACTORY = '0x00000000000000000000000000000000000000f1' as Address;

const cfg = testConfig({
  chainId: 1,
  autoMaxTradeUsd: 10_000_000,
  depthShareBps: 5_000,
  poolAddress: POOL,
  dataProvider: DATA_PROVIDER,
  oracle: ORACLE,
  weth: WETH,
  swapFactory: SWAP_FACTORY,
  gasLimit: 1_000_000n,
  slippageBps: 30,
  closeFactorBps: 5_000n,
});

/**
 * The measured ticket table plus the made-up reserves these tests use. Without
 * the two fictional labels the reader would refuse every pair, which is the
 * production behaviour and would turn every arithmetic test into a skip.
 */
const TEST_TICKETS: Record<string, number> = {
  WETH: 1_000_000,
  USDC: 1_000_000,
  WSTETH: 1_000_000,
  cbETH: 10_000,
  cbBTC: 100_000,
  weETH: 10_000,
};

/** A reader sized with the test table, in the argument order production uses. */
function marketReader(client: KeeperClient, maxDebtToCoverUsd?: number): MarketReader {
  return new MarketReader(client, cfg, undefined, maxDebtToCoverUsd, TEST_TICKETS);
}

describe('the price group', () => {
  it('prices every reserve in one call, and never one per reserve', async () => {
    const { client, calls } = fake({
      healthFactor: 0.5,
      reserves: [
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 1_000_000_000n },
        { asset: WETH, symbol: 'cbETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 1_000_000_000_000_000_000n, debt: 0n },
        { asset: '0x0000000000000000000000000000000000000011' as Address, symbol: 'WSTETH', decimals: 18, bonusBps: 10_600, priceUsd: 2_400, collateral: 1_000_000_000_000_000_000n, debt: 0n },
      ],
    });
    const opp = await marketReader(client).assess(USER);
    assert.ok(opp !== undefined);
    assert.equal(
      calls.filter((name) => name === 'aggregate3').length,
      3,
      'prices, reserve metadata and reserve positions are three batched calls',
    );
    assert.equal(
      calls.filter((name) => name === 'getAssetPrice').length,
      0,
      `no single oracle price call may remain: ${calls.join(',')}`,
    );
    assert.equal(
      calls.filter((name) => name === 'getUserReserveData').length,
      0,
      'positions ride the multicall, never one request per reserve',
    );
  });

  it('priceUsd asks for every reserve in one call, and the next reserve price is served from that cache', async () => {
    const { client, calls } = fake({
      healthFactor: 0.5,
      reserves: [
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 1_000_000_000n },
        { asset: WETH, symbol: 'cbETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 1_000_000_000_000_000_000n, debt: 0n },
        { asset: '0x0000000000000000000000000000000000000011' as Address, symbol: 'WSTETH', decimals: 18, bonusBps: 10_600, priceUsd: 2_400, collateral: 0n, debt: 0n },
      ],
    });
    const reader = marketReader(client);
    assert.equal(await reader.priceUsd(WETH), 2_000);
    assert.equal(await reader.priceUsd(USDC), 1, 'the second price came from the first call cache');
    assert.equal(calls.filter((name) => name === 'aggregate3').length, 1, 'one Multicall3 call covered every reserve price');
    assert.equal(calls.filter((name) => name === 'getAssetPrice').length, 0, 'no single-asset oracle call was made');
  });

  it('skips the account for that block when one oracle price is zero or stale', async () => {
    const healthy = (
      priceZero: boolean,
      priceFailed: boolean,
    ): { client: KeeperClient } =>
      fake({
        healthFactor: 0.5,
        reserves: [
          { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 1_000_000_000n },
          { asset: WETH, symbol: 'cbETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 1_000_000_000_000_000_000n, debt: 0n },
          {
            asset: ORACLE,
            symbol: 'WSTETH',
            decimals: 18,
            bonusBps: 10_800,
            priceUsd: priceZero ? 0 : 2_400,
            collateral: 10n ** 20n,
            debt: 0n,
          },
        ],
        ...(priceFailed ? { priceFailed: [ORACLE] } : {}),
      });

    const baseline = await marketReader(healthy(false, false).client).assess(USER);
    assert.ok(baseline !== undefined, 'the clean account must still be priced');

    const zero = await marketReader(healthy(true, false).client).assess(USER);
    assert.equal(zero, undefined, 'a zero oracle price must skip the account for that block');

    const stale = await marketReader(healthy(false, true).client).assess(USER);
    assert.equal(stale, undefined, 'a stale oracle price must skip the account for that block');
  });

  it('falls back to the single calls when the multicall is dead, and still prices', async () => {
    const scripted = {
      healthFactor: 0.5,
      reserves: [
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 1_000_000_000n },
        { asset: WETH, symbol: 'cbETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 1_000_000_000_000_000_000n, debt: 0n },
      ],
    };
    const { client, calls } = fake(scripted);
    // A client whose eth_call to Multicall3 always fails: the fallback is the
    // only way this pass can still price the position.
    const withoutMulticall = {
      ...client,
      call: async () => {
        calls.push('aggregate3');
        throw new Error('HTTP request failed: 503');
      },
    };
    const opp = await marketReader(withoutMulticall as KeeperClient).assess(USER);
    assert.ok(opp !== undefined, 'a dead multicall must not blind the pass');
    assert.ok(calls.filter((name) => name === 'aggregate3').length >= 1, 'the batch was attempted');
    assert.ok(
      calls.filter((name) => name === 'getAssetPrice').length >= 2,
      `the fallback must read each reserve: ${calls.join(',')}`,
    );
    assert.equal(
      calls.filter((name) => name === 'getUserReserveData').length,
      2,
      'the position fallback reads each active reserve',
    );
  });
});

describe('the per-asset ticket', () => {
  it('takes a position smaller than its ticket at the protocol maximum', async () => {
    const { client } = fake({
      healthFactor: 0.5,
      reserves: [
        // 100,000 USDC of debt against 2,000,000 USD of cbETH: the protocol allows
        // the whole reserve, and the ticket is a floor, so nothing is refused for
        // being smaller than it.
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 100_000_000_000n },
        { asset: WETH, symbol: 'cbETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 1_000_000_000_000_000_000_000n, debt: 0n },
      ],
    });
    const opp = await marketReader(client).assess(USER);
    assert.ok(opp !== undefined);
    // 10,000 USD of seize at a 5% bonus is 10,000 / 1.05 = 9,523.8 USD of debt.
    assert.ok(opp.debtToCoverUsd <= 10_000, `sized ${opp.debtToCoverUsd}`);
    assert.ok(opp.debtToCoverUsd > 9_000, `sized ${opp.debtToCoverUsd}`);
    assert.ok(opp.debtToCover < 100_000_000_000n);
  });

  it('leaves a seize inside the ticket alone', async () => {
    const { client } = fake({
      healthFactor: 0.5,
      reserves: [
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 1_000_000_000n },
        { asset: WETH, symbol: 'cbETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 1_000_000_000_000_000_000n, debt: 0n },
      ],
    });
    const opp = await marketReader(client).assess(USER);
    assert.ok(opp !== undefined);
    assert.equal(opp.debtToCover, 1_000_000_000n);
    assert.equal(opp.debtToCoverUsd, 1_000);
  });

  it('refuses an asset with no measured ticket instead of pricing it', async () => {
    const { client } = fake({
      healthFactor: 0.5,
      reserves: [
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 1_000_000_000n },
        { asset: WETH, symbol: 'GHO', decimals: 18, bonusBps: 10_500, priceUsd: 1, collateral: 1_000_000_000_000_000_000n, debt: 0n },
      ],
    });
    // GHO has no measured ticket, and the default is refuse, not allow.
    assert.equal(await marketReader(client).assess(USER), undefined);
  });

  it('names the asset and the reason when a ticket is missing', () => {
    const missing = ticketFor('GHO');
    assert.equal(missing.ok, false);
    assert.ok(!missing.ok && missing.reason.includes('GHO'));
    assert.ok(!missing.ok && missing.reason.includes('no measured ticket'));
    const measured = ticketFor('cbBTC');
    assert.ok(measured.ok && measured.usd === 100_000);
  });

  it('refuses a repayment the position does not hold the collateral for', () => {
    // Aave seizes `debt x (1 + bonus)`. 100 USD at 5% needs 105 USD of collateral.
    assert.deepEqual(seizeFitsCollateral({ debtUsd: 100, bonusBps: 500, collateralUsd: 106 }), { ok: true });
    // Exactly enough fits: the comparison is `>`, not `>=`.
    assert.deepEqual(seizeFitsCollateral({ debtUsd: 100, bonusBps: 500, collateralUsd: 105 }), { ok: true });
    // 0.1% of slack covers oracle rounding, and no more: 104.9 x 1.001 clears 105,
    // 104.89 does not.
    assert.equal(seizeFitsCollateral({ debtUsd: 100, bonusBps: 500, collateralUsd: 104.9 }).ok, true);
    assert.equal(seizeFitsCollateral({ debtUsd: 100, bonusBps: 500, collateralUsd: 104.89 }).ok, false);

    const short = seizeFitsCollateral({ debtUsd: 100, bonusBps: 500, collateralUsd: 90 });
    assert.equal(short.ok, false);
    // The refusal carries both numbers, so an operator can see why nothing fired.
    assert.ok(!short.ok && short.reason.includes('105') && short.reason.includes('90'), !short.ok ? short.reason : '');

    // A NaN would compare false against the ceiling and pass as "fits".
    const broken = seizeFitsCollateral({ debtUsd: Number.NaN, bonusBps: 500, collateralUsd: 100 });
    assert.equal(broken.ok, false);
    assert.ok(!broken.ok && broken.reason.includes('debtUsd'), !broken.ok ? broken.reason : '');
  });
});

const PASS_POOL = '0x00000000000000000000000000000000000000f3' as Address;

/** A WETH -> USDC 0.05% path, the shape the live allowlist stores. */
const WETH_USDC_PATH = encodePath([WETH, USDC], [500]);

/** An allowlist stub that allows one direction and nothing else. */
function allowlistFor(path: `0x${string}`) {
  return {
    resolve: (from: Address, to: Address) =>
      from === WETH && to === USDC
        ? {
            label: 'WETH -> USDC 0.05%',
            bytes: path,
            hash: pathHash(path),
            tokenIn: WETH,
            tokenOut: USDC,
            fee: 500,
          }
        : undefined,
  } as never;
}

describe('sizing from measured depth', () => {
  it('sizes above the ticket when the measured exit is deep enough', async () => {
    const { client } = fake({
      healthFactor: 0.5,
      reserves: [
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 10_000_000_000_000n },
        { asset: WETH, symbol: 'cbETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 10_000n * 10n ** 18n, debt: 0n },
      ],
      pool: '0x00000000000000000000000000000000000000f2' as Address,
      // 6,251,370 USDC on the exit side: half of it is the depth limit.
      exitHeld: 6_251_370_000_000n,
      // The Vault holds ten times the largest trade here, so it never binds.
      vaultHeld: 60_000_000_000_000n,
    });
    const reader = marketReader(client, 5_000_000);
    reader.setPathAllowlist(allowlistFor(WETH_USDC_PATH));
    const opp = await reader.assess(USER);
    assert.ok(opp !== undefined);
    // The cbETH ticket is 10,000 USD. The depth allows half of 6.25M, and that is
    // what binds, so the trade is 300 times the ticket instead of being capped by it.
    assert.equal(opp.binding, 'measured-depth');
    assert.ok(opp.debtToCoverUsd > opp.ticketUsd!, `sized ${opp.debtToCoverUsd} at ticket ${opp.ticketUsd}`);
    assert.ok(Math.abs(opp.debtToCoverUsd - 3_125_685) < 1, `sized ${opp.debtToCoverUsd}`);
    assert.equal(opp.depthLimitUsd, 3_125_685);
    assert.equal(opp.flashFeeBps, 0);
    assert.ok((opp.loanLine ?? '').includes('balancer-v2'), opp.loanLine);
    assert.ok((opp.loanLine ?? '').includes('0 bps'), opp.loanLine);
  });

  it('takes the ticket on a pool just above it, and the attempt guard agrees', async () => {
    // cbETH's 10,000 USD ticket against a 19,445 USD exit side. Half the pool is
    // 9,722.5, below the ticket the fork quote proved, so the sizer raises its
    // depth ceiling to the ticket. The guard that runs before calldata must read
    // that same ceiling: reading the raw half refused the size the sizer chose.
    const { client } = fake({
      healthFactor: 0.5,
      reserves: [
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 10_000_000_000_000n },
        { asset: WETH, symbol: 'cbETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 10_000n * 10n ** 18n, debt: 0n },
      ],
      pool: '0x00000000000000000000000000000000000000f2' as Address,
      exitHeld: 19_445_000_000n,
      vaultHeld: 60_000_000_000_000n,
    });
    const reader = marketReader(client, 5_000_000);
    reader.setPathAllowlist(allowlistFor(WETH_USDC_PATH));
    const opp = await reader.assess(USER);
    assert.ok(opp !== undefined);
    assert.equal(opp.binding, 'measured-depth');
    assert.equal(opp.depthLimitUsd, 10_000);
    assert.ok(Math.abs(opp.debtToCoverUsd - 10_000) < 1, `sized ${opp.debtToCoverUsd}`);
    assert.doesNotThrow(() => refuseOversized(opp));
  });

  it('takes a pool thinner than the measured ticket when net is above zero', async () => {
    // Loose-profit rule (Chenzo, 2027-01-02): the ticket is not a minimum size.
    const { client } = fake({
      healthFactor: 0.5,
      reserves: [
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 100_000_000_000n },
        { asset: WETH, symbol: 'cbETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 1_000n * 10n ** 18n, debt: 0n },
      ],
      pool: '0x00000000000000000000000000000000000000f2' as Address,
      // Half of 8,000 is 4,000: below cbETH's 10,000 ticket, still worth taking
      // while its net after gas is above zero.
      exitHeld: 8_000_000_000n,
      vaultHeld: 60_000_000_000_000n,
    });
    const reader = marketReader(client, 5_000_000);
    reader.setPathAllowlist(allowlistFor(WETH_USDC_PATH));
    const opp = await reader.assess(USER);
    assert.ok(opp !== undefined);
    assert.equal(opp.binding, 'measured-depth');
    assert.ok(opp.debtToCoverUsd > 0 && opp.debtToCoverUsd <= 4_000, 'sized ' + opp.debtToCoverUsd);
    assert.ok(opp.netUsd > 0, 'net ' + opp.netUsd);
  });

  it('measures each route separately, so a re-route cannot reuse the old pool depth', async () => {
    // The depth cache was keyed by the debt asset, so every collateral paying out
    // into the same debt shared one measurement: cbETH priced with cbBTC's pool.
    // This scripts the same pair twice, re-routed to a pool twenty times thinner.
    const script: Script = {
      healthFactor: 0.5,
      reserves: [
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 10_000_000_000_000n },
        { asset: WETH, symbol: 'cbETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 10_000n * 10n ** 18n, debt: 0n },
      ],
      pool: PASS_POOL,
      exitHeld: 6_251_370_000_000n,
      vaultHeld: 60_000_000_000_000n,
    };
    const { client } = fake(script);
    const reader = marketReader(client, 5_000_000);
    reader.setPathAllowlist(allowlistFor(WETH_USDC_PATH));
    const deep = await reader.assess(USER);
    assert.ok(deep !== undefined);
    assert.equal(deep.depthLimitUsd, 3_125_685);

    script.pool = '0x00000000000000000000000000000000000000f4' as Address;
    script.exitHeld = 19_445_000_000n;
    reader.setPathAllowlist(allowlistFor(encodePath([WETH, USDC], [3000])));
    const narrow = await reader.assess(USER);
    assert.ok(narrow !== undefined);
    assert.equal(narrow.depthLimitUsd, 10_000);
    assert.ok(narrow.debtToCoverUsd <= 10_000, `sized ${narrow.debtToCoverUsd} into a 19,445 USD pool`);
  });

  describe('the flash fee the Vault charges', () => {
    const deepScript = (overrides: Partial<Script> = {}): Script => ({
      healthFactor: 0.5,
      reserves: [
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 10_000_000_000_000n },
        { asset: WETH, symbol: 'cbETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 10_000n * 10n ** 18n, debt: 0n },
      ],
      pool: PASS_POOL,
      exitHeld: 6_251_370_000_000n,
      vaultHeld: 60_000_000_000_000n,
      ...overrides,
    });

    const feeReader = (client: KeeperClient, maxFlashFeeBps = 10): MarketReader => {
      const reader = new MarketReader(client, cfg, undefined, 5_000_000, TEST_TICKETS, {
        measureFlashFee: true,
        maxFlashFeeBps,
      });
      // The fee measurement tests price the measured Balancer fee in isolation:
      // the other Base lenders have their own 0 bps fees and would otherwise win.
      Object.defineProperty(reader, 'sourcesWith', {
        value: (bps: number) => liveLoanSources({ balancerFlashFeeBps: bps }).filter((source) => source.id === 'balancer-v2'),
      });
      return reader;
    };

    it('charges the fee the Vault reported, not the documented 0', async () => {
      const freeReader = feeReader(fake(deepScript({ flashFeeBps: 0 })).client);
      freeReader.setPathAllowlist(allowlistFor(WETH_USDC_PATH));
      const free = await freeReader.assess(USER);

      const paidReader = feeReader(fake(deepScript({ flashFeeBps: 5 })).client);
      paidReader.setPathAllowlist(allowlistFor(WETH_USDC_PATH));
      const paid = await paidReader.assess(USER);

      assert.ok(free !== undefined && paid !== undefined);
      assert.equal(free.flashFeeBps, 0);
      assert.equal(paid.flashFeeBps, 5);
      assert.ok((paid.loanLine ?? '').includes('5 bps'), paid.loanLine);
      // The measured fee comes out of the bonus: 5 bps of the repayment.
      const expected = (paid.debtToCoverUsd * 5) / 10_000;
      assert.ok(Math.abs(free.netUsd - paid.netUsd - expected) < 0.01, `${free.netUsd} vs ${paid.netUsd}`);
    });

    it('refuses a live fee above the policy stop', async () => {
      // 25 bps is above the 10 bps stop: no trade is built, so nothing is sent.
      const reader = feeReader(fake(deepScript({ flashFeeBps: 25 })).client, 10);
      reader.setPathAllowlist(allowlistFor(WETH_USDC_PATH));
      assert.equal(await reader.assess(USER), undefined);
    });

    it('prices an unreadable fee at the stop, never at zero', async () => {
      const reader = feeReader(fake(deepScript({ flashFeeBroken: true })).client, 10);
      reader.setPathAllowlist(allowlistFor(WETH_USDC_PATH));
      const opp = await reader.assess(USER);
      assert.ok(opp !== undefined);
      assert.equal(opp.flashFeeBps, 10);
    });
  });

  it('subtracts the lender fee from the net, so 0 bps beats 5 bps', async () => {
    const reserves: Reserve[] = [
      { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 10_000_000_000_000n },
      { asset: WETH, symbol: 'cbETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 10_000n * 10n ** 18n, debt: 0n },
    ];
    const free = fake({
      healthFactor: 0.5,
      reserves,
      pool: PASS_POOL,
      exitHeld: 6_251_370_000_000n,
      vaultHeld: 60_000_000_000_000n,
    });
    const paid = fake({
      healthFactor: 0.5,
      reserves,
      pool: PASS_POOL,
      exitHeld: 6_251_370_000_000n,
      lenderHeld: { 'aave-v3': 60_000_000_000_000n },
    });

    const freeReader = new MarketReader(free.client, cfg, undefined, 5_000_000, TEST_TICKETS);
    freeReader.setPathAllowlist(allowlistFor(WETH_USDC_PATH));
    const freeOpp = await freeReader.assess(USER);

    // The same trade priced against a contract that can only borrow from Aave.
    const paidSources = liveLoanSources().map((source) => ({
      ...source,
      contractSupport: source.id === 'aave-v3' || source.id === 'aave-v3-batch',
    }));
    const paidReader = new MarketReader(paid.client, cfg, undefined, 5_000_000, TEST_TICKETS, {
      loanSources: paidSources,
    });
    paidReader.setPathAllowlist(allowlistFor(WETH_USDC_PATH));
    const paidOpp = await paidReader.assess(USER);

    assert.ok(freeOpp !== undefined && paidOpp !== undefined);
    assert.equal(freeOpp.flashFeeBps, 0);
    assert.equal(paidOpp.flashFeeBps, 5);
    const difference = freeOpp.netUsd - paidOpp.netUsd;
    assert.ok(Math.abs(difference - (paidOpp.debtToCoverUsd * 5) / 10_000) < 0.5, `difference ${difference}`);
  });

  it('rejects an underfunded lender using its own live balance and ranks the next funded lender', async () => {
    const reserves: Reserve[] = [
      { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 10_000_000_000_000n },
      { asset: WETH, symbol: 'cbETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 10_000n * 10n ** 18n, debt: 0n },
    ];
    const { client, calls } = fake({
      healthFactor: 0.5,
      reserves,
      pool: PASS_POOL,
      exitHeld: 6_251_370_000_000n,
      // Cheapest lender (0 bps) holds only 1,000 USDC; Aave (5 bps) holds 60M.
      // The shared Vault number was large enough before, so this proves the
      // ranking reads Balancer's own balance and rejects it for the shortfall.
      lenderHeld: { 'balancer-v2': 1_000_000_000n, 'aave-v3': 60_000_000_000_000n },
    });
    const reader = new MarketReader(client, cfg, undefined, 5_000_000, TEST_TICKETS);
    reader.setPathAllowlist(allowlistFor(WETH_USDC_PATH));
    const opp = await reader.assess(USER);
    assert.ok(opp !== undefined, 'the funded lender still prices the trade');
    assert.equal(opp.loanSource, 'aave-v3', 'the underfunded 0 bps lender must not win');
    assert.equal(opp.flashFeeBps, 5, 'the chosen lender fee is Aave 5 bps');
    assert.ok((opp.loanLine ?? '').includes('aave-v3'), opp.loanLine);
    assert.ok(calls.includes('getReserveData'), 'Aave capacity came from its aToken reserve read');
    assert.ok(
      calls.filter((name) => name === 'balanceOf').length >= 3,
      `each lender capacity is a separate balanceOf read: ${calls.join(',')}`,
    );
  });

  it('a chain 1 reader measures the mainnet lenders, never the Base pool address', async () => {
    const trace: string[] = [];
    const reserves: Reserve[] = [
      { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 10_000_000_000_000n },
      { asset: WETH, symbol: 'cbETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 10_000n * 10n ** 18n, debt: 0n },
    ];
    const { client } = fake({
      healthFactor: 0.5,
      reserves,
      pool: PASS_POOL,
      exitHeld: 6_251_370_000_000n,
      vaultHeld: 60_000_000_000_000n,
      lenderHeld: { 'aave-v3': 60_000_000_000_000n },
      trace,
    });
    const reader = new MarketReader(client, cfg, undefined, 5_000_000, TEST_TICKETS);
    reader.setPathAllowlist(allowlistFor(WETH_USDC_PATH));
    const opp = await reader.assess(USER);
    assert.ok(opp !== undefined, 'a mainnet lender prices the trade');
    assert.ok(
      trace.includes('getReserveData:0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2'),
      'the mainnet Aave pool is read for capacity',
    );
    assert.ok(
      !trace.includes('getReserveData:0xa238dd80c259a72e81d7e4664a9801593f98d1c5'),
      'the Base Aave pool must never be read on chain 1',
    );
  });

  it('refuses an attempt above the measured depth or the hard cap, naming both numbers', () => {
    const base = {
      collateralAsset: { symbol: 'cbBTC', address: WETH },
      debtAsset: { symbol: 'USDC', address: USDC },
      debtToCoverUsd: 2_000,
      depthLimitUsd: 500,
      hardCapUsd: 1_000,
    };
    assert.throws(
      () => refuseOversized(base as never),
      (err: Error) =>
        err.message.includes('cbBTC') && err.message.includes('measured-depth') && err.message.includes('500'),
    );
    // Inside the depth but above the cap: the cap is the limit that binds.
    assert.throws(
      () => refuseOversized({ ...base, depthLimitUsd: 5_000 } as never),
      (err: Error) => err.message.includes('hard-cap') && err.message.includes('1000'),
    );
    // A size inside both is not refused.
    assert.doesNotThrow(() => refuseOversized({ ...base, debtToCoverUsd: 400 } as never));
  });
});

describe('decodePathHops', () => {
  it('splits a one-hop and a two-hop path, and rejects other lengths', () => {
    const one = decodePathHops(WETH_USDC_PATH);
    assert.equal(one?.length, 1);
    assert.equal(one?.[0]?.tokenIn, WETH);
    assert.equal(one?.[0]?.tokenOut, USDC);
    assert.equal(one?.[0]?.fee, 500);

    const two = decodePathHops(encodePath([WETH, USDC, WETH], [100, 3_000]));
    assert.equal(two?.length, 2);
    assert.equal(two?.[1]?.tokenIn, USDC);
    assert.equal(two?.[1]?.tokenOut, WETH);
    assert.equal(two?.[1]?.fee, 3_000);

    // 87 bytes is not a shape Uniswap V3 defines, so it must not decode.
    assert.equal(decodePathHops(`0x${'11'.repeat(87)}`), undefined);
    assert.equal(decodePathHops('0x'), undefined);
  });
});

describe('MarketReader.assess', () => {
  it('returns undefined for a healthy position without scanning reserves', async () => {
    const { client, calls } = fake({ healthFactor: 1.2, reserves: [] });
    const opp = await marketReader(client).assess(USER);
    assert.equal(opp, undefined);
    assert.deepEqual(calls, ['getUserAccountData']);
  });

  it('prices an unhealthy position just under the threshold with the half close factor', async () => {
    const { client } = fake({
      // Between 0.95 and 1.0, so Aave allows half the reserve debt to be covered.
      healthFactor: 0.98,
      gasPriceWei: 10_000_000n,
      reserves: [
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 10_000_000_000n },
        { asset: WETH, symbol: 'WETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 10_000_000_000_000_000_000n, debt: 0n },
      ],
    });
    const opp = await marketReader(client).assess(USER);
    assert.ok(opp !== undefined);
    // 10,000 USDC debt, both sides over the 2,000 USD small-position line, so
    // the 50% close factor covers 5,000 USDC.
    assert.equal(opp.debtAsset.symbol, 'USDC');
    assert.equal(opp.collateralAsset.symbol, 'WETH');
    assert.equal(opp.debtToCover, 5_000_000_000n);
    assert.equal(opp.debtToCoverUsd, 5_000);
    assert.equal(opp.bonusBps, 500);
    assert.equal(opp.grossBonusUsd, 250);
    assert.ok(Math.abs(opp.netUsd - (250 - opp.gasUsd - 15)) < 1e-9);
  });

  it('subtracts the L1 data fee from net profit on Base', async () => {
    const script: Script = {
      healthFactor: 0.98,
      gasPriceWei: 10_000_000n,
      l1FeeWei: 1_000_000_000_000_000n,
      reserves: [
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 10_000_000_000n },
        { asset: WETH, symbol: 'WETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 10n ** 22n, debt: 0n },
      ],
    };
    const baseOpp = await marketReader(fake(script).client).assess(USER);
    const l1Reader = new MarketReader(fake(script).client, { ...cfg, chainId: 8453 }, undefined, 5_000_000, TEST_TICKETS);
    const l1Opp = await l1Reader.assess(USER);
    assert.ok(baseOpp !== undefined && l1Opp !== undefined);
    const ethUsd = await l1Reader.ethUsd();
    const expected = (Number(script.l1FeeWei) / 1e18) * ethUsd;
    assert.ok(expected > 0, 'the L1 fee is a positive cost');
    assert.equal(l1Opp.l1FeeUsd, expected);
    assert.ok(
      Math.abs(baseOpp.netUsd - l1Opp.netUsd - expected) < 1e-9,
      `Base net ${l1Opp.netUsd} must be ${expected} below the mainnet net ${baseOpp.netUsd}`,
    );
  });

  it('skips a pair whose seize would exceed the collateral actually there', async () => {
    const { client } = fake({
      healthFactor: 0.5,
      reserves: [
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 11_000, priceUsd: 1, collateral: 0n, debt: 1_000_000_000n },
        // 50 USDC of collateral cannot cover a 500 USDC repay plus 10% bonus.
        { asset: WETH, symbol: 'WETH', decimals: 18, bonusBps: 11_000, priceUsd: 2_000, collateral: 25_000_000n, debt: 0n },
      ],
    });
    assert.equal(await marketReader(client).assess(USER), undefined);
  });

  it('throws instead of reporting healthy when every reserve read fails', async () => {
    const { client } = fake({
      healthFactor: 0.8,
      broken: [USDC],
      reserves: [
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 1_000_000_000n },
      ],
    });
    await assert.rejects(() => marketReader(client).assess(USER), /all 1 reserves failed to read/);
  });

  it('picks the debt/collateral pair with the highest net profit', async () => {
    const { client } = fake({
      healthFactor: 0.9,
      reserves: [
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_100, priceUsd: 1, collateral: 0n, debt: 1_000_000_000n },
        { asset: WETH, symbol: 'WETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 0n, debt: 1_000_000_000_000_000_000n },
        { asset: ORACLE, symbol: 'WSTETH', decimals: 18, bonusBps: 10_800, priceUsd: 2_400, collateral: 100_000_000_000_000_000_000n, debt: 0n },
      ],
    });
    const opp = await marketReader(client).assess(USER);
    assert.ok(opp !== undefined);
    // Both debts are 1,000 USD; the 8% bonus beats the 1% bonus.
    assert.equal(opp.debtAsset.symbol, 'WETH');
    assert.equal(opp.collateralAsset.symbol, 'WSTETH');
  });

  it('sizes a position above the policy cap down to the cap instead of skipping it', async () => {
    const { client } = fake({
      healthFactor: 0.5,
      reserves: [
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 100_000_000_000n },
        { asset: WETH, symbol: 'WETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 100_000_000_000_000_000_000n, debt: 0n },
      ],
    });
    // 100,000 USDC at HF 0.5: the protocol allows the whole reserve, the policy
    // cap allows 2,500. The keeper must take the slice, not walk away.
    const capped = await marketReader(client, 2_500).assess(USER);
    assert.ok(capped !== undefined);
    assert.equal(capped.debtToCover, 2_500_000_000n);
    assert.equal(capped.debtToCoverUsd, 2_500);
    assert.equal(capped.grossBonusUsd, 125);

    // Readers without a cap (analytics, replay) still report the protocol maximum.
    const uncapped = await marketReader(client).assess(USER);
    assert.ok(uncapped !== undefined);
    assert.equal(uncapped.debtToCover, 100_000_000_000n);
  });

  it('converts the cap into an 18-decimal debt asset without overshooting it', async () => {
    const { client } = fake({
      healthFactor: 0.5,
      reserves: [
        { asset: WETH, symbol: 'WETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 0n, debt: 20_000_000_000_000_000_000n },
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 1_000_000_000_000n, debt: 0n },
      ],
    });
    // 10 WETH of debt is 20,000 USD; a 2,500 USD cap is 1.25 WETH.
    const opp = await marketReader(client, 2_500).assess(USER);
    assert.ok(opp !== undefined);
    assert.equal(opp.debtToCover, 1_250_000_000_000_000_000n);
    assert.ok(opp.debtToCoverUsd <= 2_500);
  });
});

describe('the contract profit floor', () => {
  // v2: the floor is a share of the debt repaid, and the bonus is too, so a 5%
  // bonus leaves the route `bonus - floor` of room. The v1 rule this replaced -
  // (1 + bonus)(1 - floor) > 1 - is why a 500 bps floor used to reject that class.
  it('admits the live 5% bonus at the live 300 bps floor', () => {
    const verdict = clearsProfitFloor(500, 300, 30);
    assert.equal(verdict.ok, true);
    assert.equal(verdict.marginBps, 170);
  });

  it('refuses a 5% bonus at 500 bps once the route costs anything', () => {
    assert.equal(clearsProfitFloor(500, 500).ok, true, 'equal at zero cost: the contract uses >=');
    assert.equal(clearsProfitFloor(500, 500, 30).ok, false);
    assert.equal(clearsProfitFloor(500, 500, 30).marginBps, -30);
  });

  it('admits a 6% bonus at 500 bps with the 70 bps the audit measured', () => {
    assert.equal(clearsProfitFloor(600, 500, 30).ok, true);
    assert.equal(clearsProfitFloor(600, 500, 30).marginBps, 70);
  });

  it('admits everything when the owner disables the floor', () => {
    assert.equal(clearsProfitFloor(500, 0, 30).ok, true);
    assert.equal(clearsProfitFloor(0, 0, 0).ok, true);
  });

  it('is exact at the boundary: exactly on the floor passes, one bp under does not', () => {
    assert.equal(clearsProfitFloor(530, 500, 30).ok, true);
    assert.equal(clearsProfitFloor(529, 500, 30).ok, false);
  });

  it('rejects a pair the floor blocks from assess, so no send is attempted', async () => {
    const { client } = fake({
      healthFactor: 0.5,
      reserves: [
        { asset: WETH, symbol: 'WETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 0n, debt: 1_000_000_000_000_000_000n },
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 1_000_000_000_000n, debt: 0n },
      ],
    });
    const reader = marketReader(client);
    assert.throws(() => reader.setProfitFloor(0), /at least 1 bps/);

    reader.setProfitFloor(300);
    assert.ok((await reader.assess(USER)) !== undefined, 'a 5% bonus clears the live 300 bps floor');

    reader.setProfitFloor(500);
    assert.equal(
      await reader.assess(USER),
      undefined,
      'a 5% bonus cannot clear 500 bps of debt after a 30 bps route cost',
    );
  });
});

describe('floorDisagreement', () => {
  it('passes only when the keeper and the contract use the same number', () => {
    assert.equal(floorDisagreement(300, 300), undefined);
  });

  it('refuses a keeper floor looser than the contract, and says what to set', () => {
    const reason = floorDisagreement(300, 500);
    assert.match(reason ?? '', /300 bps but the contract enforces 500 bps/);
    assert.match(reason ?? '', /PROFIT_FLOOR_BPS=500/);
    assert.match(reason ?? '', /reverts/);
  });

  it('refuses a keeper floor stricter than the contract, and says why that loses money', () => {
    const reason = floorDisagreement(500, 300);
    assert.match(reason ?? '', /500 bps but the contract enforces 300 bps/);
    assert.match(reason ?? '', /skip trades the contract accepts/);
  });
});

describe('reserves with no liquidation threshold, and pairs with no allowed path', () => {
  it('never prices a reserve whose liquidation threshold is zero', async () => {
    const { client, calls } = fake({
      healthFactor: 0.8,
      reserves: [
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 1_000_000_000n },
        // GHO-shaped: collateral of record, but nobody can ever liquidate it.
        { asset: WETH, symbol: 'GHO', decimals: 18, bonusBps: 0, thresholdBps: 0, priceUsd: 1, collateral: 10n ** 21n, debt: 0n },
      ],
    });
    const reader = marketReader(client);
    assert.equal(await reader.assess(USER), undefined);
    // The dead reserve is configured in the metadata batch and gets no position
    // row. Prices, metadata and positions are three batched calls in total.
    assert.equal(calls.filter((c) => c === 'aggregate3').length, 3);
    assert.equal(calls.filter((c) => c === 'getUserReserveData').length, 0);
  });

  it('reports the inventory it can act on, and which reserves are dead', async () => {
    const { client } = fake({
      healthFactor: 0.8,
      reserves: [
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 1n },
        { asset: WETH, symbol: 'WETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 1n, debt: 0n },
        { asset: ORACLE, symbol: 'SYRUPUSDC', decimals: 6, bonusBps: 0, thresholdBps: 0, priceUsd: 1, collateral: 1n, debt: 0n },
      ],
    });
    const inventory = await marketReader(client).reserveInventory();
    assert.equal(inventory.total, 3);
    assert.equal(inventory.liquidatable, 2);
    assert.deepEqual(inventory.dead, [ORACLE]);
  });

  it('skips a pair with no allowed swap path instead of returning it', async () => {
    const { client } = fake({
      healthFactor: 0.9,
      reserves: [
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 1_000_000_000n },
        { asset: WETH, symbol: 'WETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 10n ** 20n, debt: 0n },
      ],
    });
    const reader = marketReader(client);
    // No path is allowed on chain for WETH -> USDC.
    reader.setPathAllowlist({ resolve: () => undefined } as never);
    assert.equal(await reader.assess(USER), undefined);
    // Called again: still skipped, and the once-only log is not repeated.
    assert.equal(await reader.assess(USER), undefined);

    // The same position with one allowed path is priced, against a pool deep
    // enough that the exit side is not what refuses it.
    const priced = fake({
      healthFactor: 0.9,
      reserves: [
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 1_000_000_000n },
        { asset: WETH, symbol: 'WETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 10n ** 20n, debt: 0n },
      ],
      pool: PASS_POOL,
      exitHeld: 6_251_370_000_000n,
      vaultHeld: 60_000_000_000_000n,
    });
    const allowed = marketReader(priced.client);
    allowed.setPathAllowlist(allowlistFor(WETH_USDC_PATH));
    const opp = await allowed.assess(USER);
    assert.ok(opp !== undefined);
    assert.equal(opp.collateralAsset.symbol, 'WETH');
    assert.equal(opp.debtAsset.symbol, 'USDC');
  });
});

describe('the read budget per mainnet pass', () => {
  it('stays at or below 24 RPC reads for 69 reserves and 64 hot accounts', async () => {
    const reserves: Reserve[] = [];
    for (let i = 0; i < 69; i += 1) {
      const asset = i === 0 ? WETH : i === 1 ? USDC : (`0x${(i + 1).toString(16).padStart(40, '0')}` as Address);
      const dead = i >= 55;
      reserves.push({
        asset,
        symbol: i === 0 ? 'WETH' : i === 1 ? 'USDC' : `R${i}`,
        decimals: i === 1 ? 6 : 18,
        bonusBps: 10_500,
        thresholdBps: dead ? 0 : 8000,
        priceUsd: i === 0 ? 2_000 : i === 1 ? 1 : 10,
        collateral: i === 0 ? 10n ** 20n : 0n,
        debt: i === 1 ? 1_000_000_000n : 0n,
      });
    }
    const { client, calls } = fake({
      healthFactor: 0.9,
      reserves,
      vaultHeld: 60_000_000_000_000n,
    });
    const reader = marketReader(client);
    const users = Array.from(
      { length: 64 },
      (_, i) => `0x${(0x1000 + i).toString(16).padStart(40, '0')}` as Address,
    );
    const pass = async (): Promise<number> => {
      const before = calls.length;
      const user = users[0];
      assert.ok(user !== undefined, 'the hot list must have a first account');
      const batch = await reader.accountDataBatch(users);
      const known = batch.get(user);
      assert.ok(known?.ok === true, 'the unhealthy account must have an account read');
      const opp = await reader.assess(user, known.data);
      assert.ok(opp !== undefined, 'the unhealthy account must be priced');
      return calls.length - before;
    };

    const cold = await pass();
    assert.ok(cold <= 24, `cold pass used ${cold} reads: ${calls.join(',')}`);
    const warm = await pass();
    assert.ok(warm <= 24, `warm pass used ${warm} reads: ${calls.join(',')}`);
  });
});

describe('the per-account weETH/WETH deeper-pool selector', () => {
  const CONTRACT = '0x00000000000000000000000000000000000000c1' as Address;
  const WEETH = '0x0000000000000000000000000000000000000123' as Address;
  const POOL_100 = '0x0000000000000000000000000000000000000111' as Address;
  const POOL_500 = '0x0000000000000000000000000000000000000112' as Address;
  const wethRoutes = () => {
    const bytes100 = encodePath([WEETH, WETH], [100]);
    const bytes500 = encodePath([WEETH, WETH], [500]);
    return [
      { label: WEETH_ALLOWED_POOL_LABEL, bytes: bytes100, hash: pathHash(bytes100), tokenIn: WEETH, tokenOut: WETH, fee: 100 },
      { label: WEETH_DEEPER_POOL_LABEL, bytes: bytes500, hash: pathHash(bytes500), tokenIn: WEETH, tokenOut: WETH, fee: 500 },
    ];
  };
  const cfgWithFlag: Config = { ...cfg, weethDeeperPool: true };
  const reserves: Reserve[] = [
    { asset: WETH, symbol: 'WETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 0n, debt: 9_000n * 10n ** 18n },
    { asset: WEETH, symbol: 'weETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 10_000n * 10n ** 18n, debt: 0n },
  ];

  async function readerFor(
    script: Script,
    deeperPoolEnabled = true,
    flag = true,
  ): Promise<{ reader: MarketReader; list: PathAllowlist }> {
    const { client } = fake({
      ...script,
      allowedHashes: script.allowedHashes ?? wethRoutes().map((path) => path.hash),
    });
    const list = PathAllowlist.fromList(client, CONTRACT, wethRoutes(), { deeperPoolEnabled });
    await list.load();
    const reader = new MarketReader(client, flag ? cfgWithFlag : cfg, undefined, undefined, TEST_TICKETS);
    reader.setPathAllowlist(list);
    return { reader, list };
  }

  it('picks the deeper pool for a gaining account and the allowlisted pool for a losing one', async () => {
    // Gaining account: the deeper 0.05% pool holds 10x the WETH of the 0.01% pool,
    // so its first-call depth is 10x larger and its quoted net is higher.
    const gaining = await readerFor({
      healthFactor: 0.98,
      reserves,
      poolsByFee: [
        { fee: 100, pool: POOL_100, exitHeld: 500n * 10n ** 18n },
        { fee: 500, pool: POOL_500, exitHeld: 5_000n * 10n ** 18n },
      ],
      vaultHeld: 1_000_000n * 10n ** 18n,
    });
    const gainOpp = await gaining.reader.assess(USER);
    assert.ok(gainOpp !== undefined, 'the gaining account is priced');
    assert.equal(gainOpp.swapPath?.label, WEETH_DEEPER_POOL_LABEL);
    assert.equal(gainOpp.swapPath?.fee, 500);
    assert.ok(gainOpp.debtToCoverUsd > 1_000_000, 'the deeper pool raised the first call');

    // Losing account: both pools are deep enough that the 50% close factor binds
    // the same size, so the 0.05% pool 5 bps fee is above the 0.01% pool 1 bp fee
    // and its net is lower. The selector must stay on the allowlisted 0.01% pool.
    const losing = await readerFor({
      healthFactor: 0.98,
      reserves,
      poolsByFee: [
        { fee: 100, pool: POOL_100, exitHeld: 1_000_000n * 10n ** 18n },
        { fee: 500, pool: POOL_500, exitHeld: 1_000_000n * 10n ** 18n },
      ],
      vaultHeld: 1_000_000n * 10n ** 18n,
    });
    const loseOpp = await losing.reader.assess(USER);
    assert.ok(loseOpp !== undefined, 'the losing account is priced');
    assert.equal(loseOpp.swapPath?.label, WEETH_ALLOWED_POOL_LABEL);
    assert.equal(loseOpp.swapPath?.fee, 100);
  });

  it('keeps the allowlisted pool when the flag is off', async () => {
    const off = await readerFor(
      {
        healthFactor: 0.98,
        reserves,
        poolsByFee: [
          { fee: 100, pool: POOL_100, exitHeld: 500n * 10n ** 18n },
          { fee: 500, pool: POOL_500, exitHeld: 5_000n * 10n ** 18n },
        ],
        vaultHeld: 1_000_000n * 10n ** 18n,
      },
      true,
      false,
    );
    const opp = await off.reader.assess(USER);
    assert.ok(opp !== undefined);
    assert.equal(opp.swapPath?.label, WEETH_ALLOWED_POOL_LABEL, 'the flag off never picks the deeper pool');
  });

  it('refuses the deeper path when the chain does not allow it', async () => {
    const allowed = wethRoutes()[0]?.hash ?? '';
    const refused = await readerFor({
      healthFactor: 0.98,
      reserves,
      poolsByFee: [
        { fee: 100, pool: POOL_100, exitHeld: 500n * 10n ** 18n },
        { fee: 500, pool: POOL_500, exitHeld: 5_000n * 10n ** 18n },
      ],
      vaultHeld: 1_000_000n * 10n ** 18n,
      allowedHashes: [allowed],
    });
    assert.equal(refused.list.resolveDeeper(WEETH, WETH), undefined);
    const opp = await refused.reader.assess(USER);
    assert.ok(opp !== undefined, 'the pair still prices through the allowed 0.01% path');
    assert.equal(opp.swapPath?.label, WEETH_ALLOWED_POOL_LABEL, 'the unallowed deeper path is never used');
    assert.equal(opp.swapPath?.fee, 100);
  });

  it('refuses a position above health 1.00 with a loud reason with the flag off and on', async () => {
    const policy = loadPolicy('policy.json');
    const now = 1_700_000_000_000;
    const context = {
      gwei: 0.01,
      now,
      funding: 'flash' as const,
      dryRun: false,
      sanctioned: () => false,
    };
    const healthy: Opportunity = {
      user: USER,
      healthFactor: 1.0001,
      debtAsset: { symbol: 'WETH', address: WETH },
      collateralAsset: { symbol: 'weETH', address: WEETH },
      debtToCover: 1n,
      debtToCoverUsd: 1000,
      bonusBps: 500,
      grossBonusUsd: 50,
      gasUsd: 1,
      slippageUsd: 3,
      netUsd: 46,
      walletBalance: 0n,
      affordable: false,
    };
    for (const flag of [false, true]) {
      const { client, calls } = fake({ healthFactor: 1.0001, reserves: [] });
      const reader = new MarketReader(client, flag ? cfgWithFlag : cfg, undefined, undefined, TEST_TICKETS);
      assert.equal(await reader.assess(USER), undefined, `flag ${flag}: a healthy position is not an opportunity`);
      assert.deepEqual(calls, ['getUserAccountData'], `flag ${flag}: no reserve scan for a healthy position`);
      const decision = evaluate(policy, healthy, freshState(now), context);
      assert.equal(decision.allowed, false, `flag ${flag}: the send gate refuses health above 1.00`);
      assert.equal(decision.rule, 'maxHealthFactor');
      assert.match(decision.reason ?? '', /health factor 1\.00010 above policy\.maxHealthFactor 1/);
    }
  });

  it('refuses a net at or below zero with a loud reason with the flag off and on (m321)', async () => {
    const policy = loadPolicy('policy.json');
    const now = 1_700_000_000_000;
    const context = {
      gwei: 0.01,
      now,
      funding: 'flash' as const,
      dryRun: false,
      sanctioned: () => false,
    };
    const belowFloor: Opportunity = {
      user: USER,
      healthFactor: 0.98,
      debtAsset: { symbol: 'WETH', address: WETH },
      collateralAsset: { symbol: 'weETH', address: WEETH },
      debtToCover: 1n,
      debtToCoverUsd: 1000,
      bonusBps: 500,
      grossBonusUsd: 50,
      gasUsd: 1,
      slippageUsd: 3,
      netUsd: 0,
      walletBalance: 0n,
      affordable: false,
    };
    for (const flag of [false, true]) {
      const { reader } = await readerFor(
        {
          healthFactor: 0.98,
          reserves: [
            { asset: WETH, symbol: 'WETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 0n, debt: 50_000_000_000_000_000n },
            { asset: WEETH, symbol: 'weETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 10n ** 18n, debt: 0n },
          ],
          gasPriceWei: 100_000_000_000n,
          poolsByFee: [
            { fee: 100, pool: POOL_100, exitHeld: 1_000n * 10n ** 18n },
            { fee: 500, pool: POOL_500, exitHeld: 1_000n * 10n ** 18n },
          ],
          vaultHeld: 1_000n * 10n ** 18n,
        },
        flag,
        flag,
      );
      const lines: string[] = [];
      const original = console.log;
      let opp: Opportunity | undefined;
      try {
        console.log = (...args: unknown[]) => {
          lines.push(args.map(String).join(' '));
        };
        opp = await reader.assess(USER);
      } finally {
        console.log = original;
      }
      assert.equal(opp, undefined, `flag ${flag}: a trade with net zero or below is not returned`);
      assert.match(
        lines.join('\n'),
        /skipping weETH: .*zero or below after .* of gas; a failed attempt must not be sent/,
        `flag ${flag}: the refusal must be loud and name the zero line after gas`,
      );
      const decision = evaluate(policy, belowFloor, freshState(now), context);
      assert.equal(decision.allowed, false, `flag ${flag}: the send gate refuses net zero or below`);
      assert.equal(decision.rule, 'minProfitOverGasUsd');
      assert.match(
        decision.reason ?? '',
        /net 0\.00 USD is zero or below after gas and swap cost; a failed attempt must not be sent/,
      );
    }
  });
});


describe('the collateral bonus rule', () => {
  const CBETH = '0x0000000000000000000000000000000000000011' as Address;
  const WEETH = '0x0000000000000000000000000000000000000012' as Address;
  const P_DEEP = '0x00000000000000000000000000000000000000d1' as Address;
  const P_DEEP2 = '0x00000000000000000000000000000000000000d2' as Address;
  const P_THIN = '0x00000000000000000000000000000000000000d3' as Address;
  const WETH_PRICE_RESERVE: Reserve = {
    asset: WETH,
    symbol: 'WETH',
    decimals: 18,
    bonusBps: 10_500,
    priceUsd: 2_000,
    collateral: 0n,
    debt: 0n,
  };

  function bonusAllowlist(entries: { tokenIn: Address; tokenOut: Address; fee: number }[]) {
    return {
      resolve: (from: Address, to: Address) => {
        const hit = entries.find((entry) => entry.tokenIn === from && entry.tokenOut === to);
        if (hit === undefined) return undefined;
        const bytes = encodePath([hit.tokenIn, hit.tokenOut], [hit.fee]);
        return {
          label: `${hit.tokenIn}->${hit.tokenOut}`,
          bytes,
          hash: pathHash(bytes),
          tokenIn: hit.tokenIn,
          tokenOut: hit.tokenOut,
          fee: hit.fee,
        };
      },
    } as never;
  }

  it('picks the higher-bonus collateral that clears costs over a lower-bonus one with a higher net', async () => {
    const { client } = fake({
      healthFactor: 0.5,
      reserves: [
        WETH_PRICE_RESERVE,
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 20_000_000_000n },
        { asset: CBETH, symbol: 'cbETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 1_000n * 10n ** 18n, debt: 0n },
        { asset: WEETH, symbol: 'weETH', decimals: 18, bonusBps: 10_800, priceUsd: 2_000, collateral: 1_000n * 10n ** 18n, debt: 0n },
      ],
      poolsByFee: [
        { fee: 500, pool: P_DEEP, exitHeld: 1_000_000_000_000n },
        { fee: 3_000, pool: P_DEEP2, exitHeld: 20_000_000_000n },
      ],
      vaultHeld: 1_000_000_000_000n,
    });
    const reader = marketReader(client, 5_000_000);
    reader.setPathAllowlist(
      bonusAllowlist([
        { tokenIn: CBETH, tokenOut: USDC, fee: 500 },
        { tokenIn: WEETH, tokenOut: USDC, fee: 3_000 },
      ]),
    );
    const opp = await reader.assess(USER);
    assert.ok(opp !== undefined);
    // cbETH (5% bonus, 1 bp pool, deep) nets more; weETH (8% bonus, 30 bp pool, 10k ticket) also clears gas.
    assert.equal(opp.collateralAsset.symbol, 'weETH', 'the highest bonus that clears costs must win over a higher net');
    assert.equal(opp.bonusBps, 800);
    assert.ok(opp.netUsd > 0, 'the chosen collateral still clears gas');
  });

  it('does not pick a thin pool with a big bonus when its price impact eats the bonus', async () => {
    const { client } = fake({
      healthFactor: 0.5,
      reserves: [
        WETH_PRICE_RESERVE,
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 20_000_000_000n },
        { asset: CBETH, symbol: 'cbETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 1_000n * 10n ** 18n, debt: 0n },
        { asset: WEETH, symbol: 'weETH', decimals: 18, bonusBps: 11_000, priceUsd: 2_000, collateral: 1_000n * 10n ** 18n, debt: 0n },
      ],
      poolsByFee: [
        { fee: 3_000, pool: P_DEEP, exitHeld: 500_000_000_000n },
        { fee: 500, pool: P_THIN, exitHeld: 12_000_000_000n },
      ],
      vaultHeld: 1_000_000_000_000n,
    });
    const reader = marketReader(client, 5_000_000);
    reader.setPathAllowlist(
      bonusAllowlist([
        { tokenIn: CBETH, tokenOut: USDC, fee: 3_000 },
        { tokenIn: WEETH, tokenOut: USDC, fee: 500 },
      ]),
    );
    const opp = await reader.assess(USER);
    assert.ok(opp !== undefined);
    // weETH has the 10% bonus, but its $12,000 pool would take $10,000 (83% of the exit side).
    // The excess over the 50% safe share is 3,333 bps of price impact, more than the bonus.
    assert.equal(opp.collateralAsset.symbol, 'cbETH', 'a thin pool whose price impact eats the bonus must not win');
    assert.equal(opp.bonusBps, 500);
    assert.ok(opp.netUsd > 0, 'the deep pool still clears gas');
  });

  it('ranks targets by bonus first, and the keeper uses that order', async () => {
    assert.equal(
      excessDepthImpactBps({ tradeUsd: 10_000, depthUsd: 12_000, shareBps: 5_000 }),
      3_333,
      'a 10,000 trade on 12,000 depth charges the 3,333 bps above the 50% safe share',
    );
    assert.equal(
      excessDepthImpactBps({ tradeUsd: 10_000, depthUsd: 100_000, shareBps: 5_000 }),
      0,
      'a trade inside the safe share pays no extra impact',
    );
    const ranked = rankByBonus([
      { symbol: 'low', bonusBps: 500, netUsd: 1_000 },
      { symbol: 'high', bonusBps: 800, netUsd: 700 },
      { symbol: 'high2', bonusBps: 800, netUsd: 900 },
    ]);
    assert.deepEqual(ranked.map((row) => row.symbol), ['high2', 'high', 'low']);
    const keeper = readFileSync(new URL('../src/keeper.ts', import.meta.url), 'utf8');
    assert.ok(keeper.includes('rankByBonus('), 'keeper.ts must rank targets with rankByBonus');
  });

  it('does not rank a frozen collateral reserve, even with the highest bonus (m321)', async () => {
    const { client } = fake({
      healthFactor: 0.5,
      reserves: [
        WETH_PRICE_RESERVE,
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 20_000_000_000n },
        { asset: CBETH, symbol: 'cbETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 1_000n * 10n ** 18n, debt: 0n },
        // Frozen 10% collateral: cannot be seized reliably, so it must stay out.
        { asset: WEETH, symbol: 'weETH', decimals: 18, bonusBps: 11_000, priceUsd: 2_000, collateral: 1_000n * 10n ** 18n, debt: 0n, frozen: true },
      ],
      poolsByFee: [
        { fee: 500, pool: P_DEEP, exitHeld: 1_000_000_000_000n },
        { fee: 3_000, pool: P_DEEP2, exitHeld: 20_000_000_000n },
      ],
      vaultHeld: 1_000_000_000_000n,
    });
    const reader = marketReader(client, 5_000_000);
    reader.setPathAllowlist(
      bonusAllowlist([
        { tokenIn: CBETH, tokenOut: USDC, fee: 500 },
        { tokenIn: WEETH, tokenOut: USDC, fee: 3_000 },
      ]),
    );
    const opp = await reader.assess(USER);
    assert.ok(opp !== undefined);
    assert.equal(opp.collateralAsset.symbol, 'cbETH', 'a frozen reserve must not be ranked even with a higher bonus');
    assert.equal(opp.bonusBps, 500);
  });
});

describe('backlog lessons: protocol fee and dust rule', () => {
  it('nets the Aave liquidation protocol fee out of the bonus used for sizing and net', async () => {
    const base = {
      healthFactor: 0.5,
      reserves: [
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 100_000_000_000n },
        { asset: WETH, symbol: 'cbETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 1_000_000_000_000_000_000_000n, debt: 0n },
      ],
    } as const;
    const free = await marketReader(fake({ ...base, reserves: base.reserves.map((r) => ({ ...r })) }).client).assess(USER);
    assert.ok(free !== undefined);
    assert.equal(free.bonusBps, 500, 'no protocol fee: the full 500 bps bonus is used');
    assert.ok(free.grossBonusUsd > 0, `gross bonus ${free.grossBonusUsd}`);

    const { client, calls } = fake({
      ...base,
      reserves: base.reserves.map((r) => (r.symbol === 'USDC' ? { ...r, protocolFeeBps: 2000 } : { ...r })),
    });
    const charged = await marketReader(client).assess(USER);
    assert.ok(charged !== undefined);
    assert.ok(calls.includes('getConfiguration'), 'the fee must come from Pool.getConfiguration');
    assert.equal(charged.bonusBps, 400, 'a 5% bonus with a 20% protocol fee is 4% net');
    assert.ok(free.netUsd - charged.netUsd > 50, `fee must reduce net: ${charged.netUsd} vs ${free.netUsd}`);
    assert.ok(charged.netUsd < free.netUsd, 'the net after the protocol fee cannot exceed the fee-free net');
  });

  it('refuses a pair when the protocol fee cannot be read instead of assuming zero', async () => {
    const script = {
      healthFactor: 0.5,
      reserves: [
        { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 100_000_000_000n },
        { asset: WETH, symbol: 'cbETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral: 1_000_000_000_000_000_000_000n, debt: 0n },
      ],
    };
    const { client: good } = fake(script);
    const brokenClient: KeeperClient = {
      ...good,
      readContract: async (args: { functionName: string }) => {
        if (args.functionName === 'getConfiguration') throw new Error('configuration unreadable');
        return (good.readContract as (a: unknown) => Promise<unknown>)(args);
      },
    } as KeeperClient;
    assert.equal(await marketReader(brokenClient).assess(USER), undefined);
  });

  it('refuses a partial liquidation that would leave reserve collateral below 1000 base units', async () => {
    const reserve = (collateral: bigint) => [
      { asset: USDC, symbol: 'USDC', decimals: 6, bonusBps: 10_500, priceUsd: 1, collateral: 0n, debt: 4_000_000_000n },
      { asset: WETH, symbol: 'cbETH', decimals: 18, bonusBps: 10_500, priceUsd: 2_000, collateral, debt: 0n },
    ];
    // $4,000 debt, $2,300 collateral, HF 0.96: 50% close repays $2,000 and
    // removes $2,100, leaving only $200 of collateral (< 1000): MustNotLeaveDust.
    const dust = await marketReader(fake({ healthFactor: 0.96, reserves: reserve(1_150_000_000_000_000_000n) }).client).assess(USER);
    assert.equal(dust, undefined);

    // $3,200 collateral leaves $1,100 of collateral and $2,000 of debt: allowed.
    const clean = await marketReader(fake({ healthFactor: 0.96, reserves: reserve(1_600_000_000_000_000_000n) }).client).assess(USER);
    assert.ok(clean !== undefined, 'a partial close that leaves >= 1000 on both sides must stay allowed');
    assert.ok(clean.debtToCoverUsd <= 2000 && clean.debtToCoverUsd > 1900);
  });
});
