// PURPOSE: Test file that checks head prices.test for aave-keeper-base.
/**
 * One block, one call: the accounts and the reserve prices ride one Multicall3.
 *
 * The rule this file exists for: a head read must not cost a second request for
 * prices, and a price read that answers nothing must never be read as a price of
 * zero or as a market that did not move. Each test fails if that rule breaks.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { encodeAbiParameters, parseAbi, type Address, type Hex } from 'viem';
import { PriceWatch } from '../src/oracle-feed.js';
import { realClient, testConfig, withOverrides } from './helpers/chain-double.js';
import { MULTICALL3, decodeAssetPrices, decodeHealthFactors, readAccountsAtHead } from '../src/triggers.js';

const POOL = '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5' as Address;
const ORACLE = '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156' as Address;
const USER = '0x1111111111111111111111111111111111111111' as Address;
const OTHER = '0x2222222222222222222222222222222222222222' as Address;

/** Fifteen reserves, the number Base's pool actually has. */
const ASSETS = Array.from({ length: 15 }, (_, index) => {
  const hex = (index + 1).toString(16).padStart(2, '0');
  return `0x${hex.repeat(20)}` as Address;
});

const accountDataAbi = parseAbi([
  'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)',
]);

/** One aggregate3 answer: account rows first, then one row per price. */
function answer(input: {
  healthFactors: readonly bigint[];
  prices: readonly (bigint | null)[];
  failed?: readonly ('account' | 'price')[];
}): Hex {
  const rows: { success: boolean; returnData: Hex }[] = [];
  for (const healthFactor of input.healthFactors) {
    rows.push({
      success: !(input.failed ?? []).includes('account'),
      returnData: encodeAbiParameters(
        [
          { type: 'uint256' },
          { type: 'uint256' },
          { type: 'uint256' },
          { type: 'uint256' },
          { type: 'uint256' },
          { type: 'uint256' },
        ],
        [1n, 1n, 1n, 8_000n, 7_000n, healthFactor],
      ),
    });
  }
  for (const price of input.prices) {
    rows.push({
      success: price !== null && !(input.failed ?? []).includes('price'),
      returnData: price === null ? '0x' : encodeAbiParameters([{ type: 'uint256' }], [price]),
    });
  }
  return encodeAbiParameters(
    [
      {
        type: 'tuple[]',
        components: [
          { name: 'success', type: 'bool' },
          { name: 'returnData', type: 'bytes' },
        ],
      },
    ],
    [rows],
  );
}

const PRICES = ASSETS.map((_, index) => BigInt(index + 1) * 10n ** 8n);

describe('one block costs one call', () => {
  it('puts every account and every price in one aggregate3 on Multicall3', async () => {
    const calls: { to: Address; block: bigint; data: Hex }[] = [];
    const report = await readAccountsAtHead({
      block: 70_172_938,
      users: [USER, OTHER],
      pool: POOL,
      accountDataAbi,
      oracle: ORACLE,
      assets: ASSETS,
      call: async (to, data, block) => {
        calls.push({ to, block, data });
        return answer({ healthFactors: [2n * 10n ** 18n, 9n * 10n ** 17n], prices: PRICES });
      },
      now: () => 1_000,
      transport: 'ws',
      seenAt: 990,
      armHealthFactor: 1.02,
    });
    assert.equal(calls.length, 1, 'two accounts and fifteen prices must cost one request');
    assert.equal(calls[0]?.to, MULTICALL3);
    assert.equal(calls[0]?.block, 70_172_938n);
    assert.equal(report.status, 'ok');
    assert.equal(report.accountsRead, 2, 'only the account rows are account reads');
    assert.equal(report.prices.length, 15);
    assert.equal(report.prices[0]?.price, 10n ** 8n);
    assert.equal(report.crossed.length, 1, 'the 0.9 account is a crossing');
  });

  it('still reads prices when the watchlist is empty', async () => {
    let calls = 0;
    const report = await readAccountsAtHead({
      block: 1,
      users: [],
      pool: POOL,
      accountDataAbi,
      oracle: ORACLE,
      assets: ASSETS,
      call: async () => {
        calls += 1;
        return answer({ healthFactors: [], prices: PRICES });
      },
      now: () => 0,
      transport: 'ws',
      seenAt: 0,
      armHealthFactor: 1.02,
    });
    assert.equal(calls, 1, 'an empty hot list must not skip the price read');
    assert.equal(report.prices.length, 15);
    assert.equal(report.accountsRead, 0);
    assert.equal(report.status, 'ok');
  });

  it('makes no call at all when there is no account and no asset to ask about', async () => {
    let calls = 0;
    const report = await readAccountsAtHead({
      block: 1,
      users: [],
      pool: POOL,
      accountDataAbi,
      oracle: ORACLE,
      assets: [],
      call: async () => {
        calls += 1;
        return '0x' as Hex;
      },
      now: () => 0,
      transport: 'ws',
      seenAt: 0,
      armHealthFactor: 1.02,
    });
    assert.equal(calls, 0);
    assert.equal(report.status, 'ok');
    assert.deepEqual(report.prices, []);
  });

  it('prices nothing when no oracle is given, as on a keeper with no price watch', async () => {
    let calls = 0;
    const report = await readAccountsAtHead({
      block: 1,
      users: [USER],
      pool: POOL,
      accountDataAbi,
      assets: ASSETS,
      call: async () => {
        calls += 1;
        return answer({ healthFactors: [2n * 10n ** 18n], prices: [] });
      },
      now: () => 0,
      transport: 'ws',
      seenAt: 0,
      armHealthFactor: 1.02,
    });
    assert.equal(calls, 1);
    assert.deepEqual(report.prices, []);
  });
});

describe('a price row that answered nothing is not a price of zero', () => {
  it('drops a failed row and a zero row, and keeps the head ok', () => {
    const raw = answer({ healthFactors: [2n * 10n ** 18n, 9n * 10n ** 17n], prices: PRICES });
    const rows = decodeHealthFactors({ raw, accountDataAbi, limit: 2 });
    assert.equal(rows.length, 2, 'the price rows are not decoded as account data');

    const withZero = answer({
      healthFactors: [],
      prices: [PRICES[0] ?? 0n, 0n, ...PRICES.slice(2)],
    });
    const prices = decodeAssetPrices({ raw: withZero, assets: ASSETS, from: 0 });
    assert.equal(prices.length, 14, 'the zero row is dropped, never stored as zero');
    assert.ok(!prices.some((point) => point.price === 0n));
    assert.equal(prices[0]?.asset, ASSETS[0]);

    const withFailure = answer({ healthFactors: [], prices: PRICES, failed: ['price'] });
    const dropped = decodeAssetPrices({ raw: withFailure, assets: ASSETS, from: 0 });
    assert.equal(dropped.length, 0, 'a failed row answers for no asset');
  });

  it('keeps the health factors of the account rows when prices follow them', () => {
    const raw = answer({ healthFactors: [2n * 10n ** 18n, 5n * 10n ** 17n], prices: PRICES });
    assert.equal(decodeHealthFactors({ raw, accountDataAbi, limit: 2 })[1]?.healthFactor, 5n * 10n ** 17n);
    // Without the limit the price rows would be decoded as account data and throw.
    assert.throws(() => decodeHealthFactors({ raw, accountDataAbi }));
  });
});

describe('the price watch detects a move without a second read', () => {
  function watch(prices: Map<Address, bigint>): { priceWatch: PriceWatch; calls: () => number } {
    let count = 0;
    const client = withOverrides(realClient(), {
      multicall: async (args: { contracts: { args: readonly [Address] }[] }) => {
        count += 1;
        return args.contracts.map((contract) => ({
          status: 'success' as const,
          result: prices.get(contract.args[0]) ?? 0n,
        }));
      },
      readContract: async () => [],
    });
    const cfg = testConfig({ poolAddress: POOL, oracle: ORACLE });
    return { priceWatch: new PriceWatch(client, cfg), calls: () => count };
  }

  it('takes the head prices as its reading, with no RPC of its own', async () => {
    const prices = new Map<Address, bigint>([[ASSETS[0] as Address, 10n ** 8n]]);
    const { priceWatch, calls } = watch(prices);
    assert.equal(await priceWatch.seed([ASSETS[0] as Address]), 1);
    assert.deepEqual(priceWatch.watchlist, [ASSETS[0]]);
    const before = calls();

    const moves = priceWatch.observe([{ asset: ASSETS[0] as Address, price: 11n * 10n ** 7n }]);
    assert.equal(calls(), before, 'observe must not touch the RPC');
    assert.equal(moves.length, 1);
    assert.equal(moves[0]?.from, 10n ** 8n);
    assert.equal(moves[0]?.bps, 1_000);
  });

  it('treats an empty list as a read that said nothing, and keeps the baseline', async () => {
    const prices = new Map<Address, bigint>([[ASSETS[0] as Address, 10n ** 8n]]);
    const { priceWatch } = watch(prices);
    await priceWatch.seed([ASSETS[0] as Address]);
    assert.deepEqual(priceWatch.observe([]), [], 'no prices is not a move');
    assert.equal(priceWatch.observe([{ asset: ASSETS[0] as Address, price: 10n ** 8n }]).length, 0);
    // The baseline is still 1e8, so a move to 2e8 is measured from it.
    const up = priceWatch.observe([{ asset: ASSETS[0] as Address, price: 2n * 10n ** 8n }]);
    assert.equal(up[0]?.bps, 10_000);
  });
});

describe('the keeper reads the prices the head carried', () => {
  it('uses the head prices, and falls back to the oracle only when the head had none', () => {
    const keeper = readFileSync('src/keeper.ts', 'utf8');
    assert.match(keeper, /opts\.push\?\.prices\?\.\(\)/, 'the loop asks the head for its prices');
    assert.match(keeper, /prices\.observe\(points\)/, 'the loop takes a reading, not a new read');
    assert.match(keeper, /points\.length > 0/, 'empty prices fall back to a read');
    const index = readFileSync('src/index.ts', 'utf8');
    assert.match(index, /assets: \(\) => reserves\.list/, 'the head read is given the reserve list');
    assert.match(index, /prices: \(\) => triggers\.prices/, 'the loop is given the head prices');
  });
});
