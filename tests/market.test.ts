/**
 * MarketReader: the read path that turns pool state into a priced opportunity.
 *
 * Driven by a scripted fake client, so every number here is the module's own
 * arithmetic — unit scaling, the close factor, the bonus, the seize cap and the
 * best-pair choice — rather than a mock of the answer.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Address } from 'viem';
import { clearsProfitFloor, floorDisagreement, MarketReader, refuseAboveTicket, ticketFor } from '../src/market.js';
import type { KeeperClient } from '../src/chain.js';
import type { Config } from '../src/config.js';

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
  /** Liquidation threshold in bps; defaults to 8000, so only a dead reserve says 0. */
  thresholdBps?: number;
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
  gasPriceWei?: bigint;
}

function fake(script: Script) {
  const calls: string[] = [];
  const byAsset = new Map(script.reserves.map((r) => [r.asset.toLowerCase(), r]));
  const client = {
    readContract: async (args: { address: Address; functionName: string; args?: readonly unknown[] }) => {
      const fn = args.functionName;
      calls.push(fn);
      if (fn === 'getReservesList') return script.reserves.map((r) => r.asset);
      if (fn === 'getUserAccountData') {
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
        ];
      }
      // `symbol` and `getAssetPrice` carry the asset as the call target; the
      // reserve-scoped reads pass it as the first argument.
      const target = (
        fn === 'symbol' ? args.address : (args.args?.[0] as Address | undefined)
      )?.toLowerCase();
      if (script.broken?.some((b) => b.toLowerCase() === target)) throw new Error('reserve unreadable');

      if (fn === 'getReserveConfigurationData') {
        const r = byAsset.get(target ?? '');
        if (r === undefined) throw new Error(`unknown reserve ${target}`);
        return [
          BigInt(r.decimals),
          0n,
          BigInt(r.thresholdBps ?? 8000),
          BigInt(r.bonusBps),
          0n,
          0n,
          0n,
          0n,
          0n,
          0n,
        ];
      }
      if (fn === 'symbol') return byAsset.get(target ?? '')?.symbol ?? '???';
      if (fn === 'getAssetPrice') {
        const r = byAsset.get(target ?? '');
        if (r === undefined) throw new Error(`no price for ${target}`);
        return BigInt(Math.round(r.priceUsd * Number(USD_8)));
      }
      if (fn === 'getUserReserveData') {
        const r = byAsset.get(target ?? '');
        if (r === undefined) throw new Error(`unknown reserve ${target}`);
        return [r.collateral, 0n, r.debt, 0n, 0n, 0n, 0n, 0n, true];
      }
      throw new Error(`unscripted call ${fn}`);
    },
    getGasPrice: async () => script.gasPriceWei ?? 10_000_000n,
  };
  return { client: client as unknown as KeeperClient, calls };
}

const cfg = {
  poolAddress: POOL,
  dataProvider: DATA_PROVIDER,
  oracle: ORACLE,
  weth: WETH,
  gasLimit: 1_000_000n,
  slippageBps: 30,
  closeFactorBps: 5_000n,
} as unknown as Config;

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
};

/** A reader sized with the test table, in the argument order production uses. */
function marketReader(client: KeeperClient, maxDebtToCoverUsd?: number): MarketReader {
  return new MarketReader(client, cfg, undefined, maxDebtToCoverUsd, TEST_TICKETS);
}

describe('the per-asset ticket', () => {
  it('clamps a seize above the ticket and still returns the opportunity', async () => {
    const { client } = fake({
      healthFactor: 0.5,
      reserves: [
        // 100,000 USDC of debt against 2,000,000 USD of cbETH: the protocol allows
        // the whole reserve, but the cbETH ticket is 10,000 USD of debt repaid.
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

  it('refuses an attempt above the ticket before any route is built', () => {
    // Above cbETH's 10,000 USD ticket the swap pays the bonus away in slippage, so
    // the attempt stops here with the asset and both numbers in the message.
    assert.throws(
      () => refuseAboveTicket('cbETH', 20_000),
      (err: Error) => err.message.includes('cbETH') && err.message.includes('10000'),
    );
    // Inside the ticket nothing happens.
    assert.doesNotThrow(() => refuseAboveTicket('cbETH', 9_000));
    // An asset with no ticket is refused by `ticketFor`, not by this guard.
    assert.doesNotThrow(() => refuseAboveTicket('GHO', 1_000_000));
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
    reader.setProfitFloor(0);
    assert.ok((await reader.assess(USER)) !== undefined, 'priced without a floor');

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
    // The dead reserve cost one configuration read and no price or position read.
    assert.equal(calls.filter((c) => c === 'getAssetPrice').length, 1);
    assert.equal(calls.filter((c) => c === 'getUserReserveData').length, 1);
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

    // The same position with one allowed path is priced.
    const allowed = marketReader(client);
    allowed.setPathAllowlist({
      resolve: (a: Address, b: Address) => (a === WETH && b === USDC ? { bytes: '0x' } : undefined),
    } as never);
    const opp = await allowed.assess(USER);
    assert.ok(opp !== undefined);
    assert.equal(opp.collateralAsset.symbol, 'WETH');
    assert.equal(opp.debtAsset.symbol, 'USDC');
  });
});
