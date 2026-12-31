// PURPOSE: Test file that checks route encode.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PROVIDER, encodeExecuteRoute, encodeRoute, providerIdForKind, singleLegRoute, type ExecutableRoute } from '../src/route-encode.js';

interface RouteFixtureLeg {
  kind: number;
  tokenIn: `0x${string}`;
  tokenOut: `0x${string}`;
  pool: `0x${string}`;
  fee: number;
  tickSpacing: number;
  hooks: `0x${string}`;
  zeroForOne: boolean;
  sqrtPriceLimitX96: string;
  minOut: string;
}

interface RouteFixture {
  provider: number;
  providerAddress: `0x${string}`;
  asset: `0x${string}`;
  amount: string;
  minOut: string;
  minProfitUsd: string;
  deadline: string;
  legs: RouteFixtureLeg[];
}

interface Fixture {
  route: RouteFixture;
  routeAbi: `0x${string}`;
  data: `0x${string}`;
}

const fixture = JSON.parse(readFileSync('fixtures/route.json', 'utf8')) as Fixture;

function routeFromFixture(): ExecutableRoute {
  const raw = fixture.route;
  return {
    provider: raw.provider,
    providerAddress: raw.providerAddress,
    asset: raw.asset,
    amount: BigInt(raw.amount),
    minOut: BigInt(raw.minOut),
    minProfitUsd: BigInt(raw.minProfitUsd),
    deadline: BigInt(raw.deadline),
    legs: raw.legs.map((leg) => ({
      ...leg,
      sqrtPriceLimitX96: BigInt(leg.sqrtPriceLimitX96),
      minOut: BigInt(leg.minOut),
    })),
  };
}

test('the fixture route re-encodes to the bytes the contract test also checks', () => {
  const route = routeFromFixture();
  assert.equal(encodeRoute(route).toLowerCase(), fixture.routeAbi.toLowerCase());
  assert.equal(encodeExecuteRoute(route).toLowerCase(), fixture.data.toLowerCase());
  assert.equal(fixture.data.slice(0, 10), '0xd27c67b3', 'execute selector moved');
});

test('the fixture describes two legs across two fee tiers financed by Aave', () => {
  const route = routeFromFixture();
  assert.equal(route.provider, 1);
  assert.equal(route.legs.length, 2);
  assert.deepEqual(
    route.legs.map((leg) => leg.fee),
    [500, 100],
  );
  assert.equal(route.legs[0]?.tokenOut, route.legs[1]?.tokenIn);
  assert.equal(route.legs[1]?.tokenOut, route.asset);
});

test('a planned provider becomes the contract provider id, not a name', () => {
  const base = routeFromFixture();
  const planned = singleLegRoute({
    providerKind: 'aave-v3',
    asset: base.asset,
    amount: 10n ** 18n,
    tokenIn: base.legs[0]!.tokenIn,
    tokenOut: base.asset,
    pool: base.legs[0]!.pool,
    feeBps: 5,
    minOut: 1n,
    minProfitUsd: 1n,
    deadline: 1_800_000_000n,
  });
  assert.equal(planned.provider, 1);
  assert.equal(planned.legs[0]?.fee, 500);
  assert.equal(planned.legs.length, 1);
});

test('every FlashLiquidator provider id is mapped, all eighteen families', () => {
  assert.deepEqual(PROVIDER, {
    aave: 1,
    balancer: 2,
    morpho: 3,
    uniswapV3: 4,
    compound: 5,
    euler: 6,
    spark: 7,
    uniswapV2: 8,
    equalizer: 9,
    solo: 10,
    dssFlash: 11,
    aaveBatch: 12,
    balancerV3: 13,
    uniswapV4: 14,
    pancakeV2: 15,
    pancakeV3: 16,
    dodo: 17,
    fluid: 18,
  });
  assert.equal(providerIdForKind('aave-v3'), 1);
  assert.equal(providerIdForKind('balancer-v2'), 2);
  assert.equal(providerIdForKind('morpho-blue'), 3);
  assert.equal(providerIdForKind('uniswap-v3'), 4);
  assert.equal(providerIdForKind('compound-v3'), 5);
  assert.equal(providerIdForKind('euler-v2'), 6);
  assert.equal(providerIdForKind('spark'), 7);
  assert.equal(providerIdForKind('uniswap-v2'), 8);
  assert.equal(providerIdForKind('equalizer'), 9);
  assert.equal(providerIdForKind('solo-margin'), 10);
  assert.equal(providerIdForKind('dss-flash'), 11);
  assert.equal(providerIdForKind('uniswap-v4'), 14);
});

test('a Uniswap V4 loan is planned as provider id 14, funded through the PoolManager unlock', () => {
  const base = routeFromFixture();
  const planned = singleLegRoute({
    providerKind: 'uniswap-v4',
    providerAddress: base.legs[0]!.pool,
    asset: base.asset,
    amount: 1n,
    tokenIn: base.legs[0]!.tokenIn,
    tokenOut: base.asset,
    pool: base.legs[0]!.pool,
    feeBps: 5,
    minOut: 1n,
    minProfitUsd: 1n,
    deadline: 1n,
  });
  assert.equal(planned.provider, 14);
  assert.equal(planned.providerAddress, base.legs[0]!.pool);
});

test('a kind the universe does not know is refused by name instead of encoded', () => {
  assert.throws(
    () =>
      singleLegRoute({
        providerKind: 'not-a-venue' as never,
        asset: routeFromFixture().asset,
        amount: 1n,
        tokenIn: routeFromFixture().asset,
        tokenOut: routeFromFixture().asset,
        pool: routeFromFixture().legs[0]!.pool,
        feeBps: 5,
        minOut: 1n,
        minProfitUsd: 1n,
        deadline: 1n,
      }),
    /no FlashLiquidator provider id/,
  );
});

test('a route with zero amount, minOut or minProfitUsd is refused, never encoded', () => {
  const base = routeFromFixture();
  const input = {
    providerKind: 'aave-v3' as const,
    asset: base.asset,
    amount: 10n ** 18n,
    tokenIn: base.legs[0]!.tokenIn,
    tokenOut: base.asset,
    pool: base.legs[0]!.pool,
    feeBps: 5,
    minOut: 1n,
    minProfitUsd: 1n,
    deadline: 1_800_000_000n,
  };
  assert.throws(() => singleLegRoute({ ...input, amount: 0n }), /amount must be positive/);
  assert.throws(() => singleLegRoute({ ...input, minOut: 0n }), /minOut must be positive/);
  assert.throws(() => singleLegRoute({ ...input, minProfitUsd: 0n }), /minProfitUsd must be positive/);
});
