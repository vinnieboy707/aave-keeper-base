// PURPOSE: Test file that checks route plan.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeFunctionData, type Address } from 'viem';
import type { FlashUniverse } from '../src/flash-universe.js';
import type { PoolOption } from '../src/route-plan.js';
import { costGate, planRoutes } from '../src/route-plan.js';
import { ROUTE_EXECUTOR_ABI, encodeExecuteRoute, type ExecutableRoute } from '../src/route-encode.js';

const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as Address;
const WETH = '0x4200000000000000000000000000000000000006' as Address;

const universe: FlashUniverse = {
  version: 1,
  chainId: 8453,
  block: 1,
  discoveredAt: '2026-12-07T00:00:00.000Z',
  providers: [
    {
      kind: 'balancer-v2',
      name: 'Balancer V2 Vault',
      address: '0xBA12222222228d8Ba445958a75a0704d566BF2C8',
      feeBps: 0,
      proof: { call: 'fee', result: '0 bps' },
      assets: [{ address: USDC, symbol: 'USDC', decimals: 6, availableWei: 10_000_000_000n }],
    },
    {
      kind: 'aave-v3',
      name: 'Aave V3 Pool',
      address: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5',
      feeBps: 5,
      proof: { call: 'fee', result: '5 bps' },
      assets: [{ address: USDC, symbol: 'USDC', decimals: 6, availableWei: 10_000_000_000n }],
    },
    {
      kind: 'uniswap-v3',
      name: 'Uniswap V3 USDC/WETH 5 bps',
      address: '0x00000000000000000000000000000000000000b1',
      feeBps: 5,
      proof: { call: 'pool', result: '5 bps' },
      assets: [{ address: USDC, symbol: 'USDC', decimals: 6, availableWei: 1_000_000n }],
    },
  ],
  excluded: [],
};

function pool(overrides: Partial<PoolOption> = {}): PoolOption {
  return {
    id: '0x00000000000000000000000000000000000000c1',
    venue: 'uniswap-v3',
    pair: 'USDC/WETH',
    feeBps: 5,
    depthUsd: 500_000,
    class: 'quiet',
    priceBpsVsReference: 0,
    impactBps: 10,
    ...overrides,
  };
}

const request = {
  debtAsset: USDC,
  collateralAsset: WETH,
  debtUsd: 2_000,
  bonusBps: 566,
  gasUsd: 55.79,
  floorBpsOfDebt: 530,
};

test('the gate passes a trade that clears its costs and the floor', () => {
  const verdict = costGate({ bonusBps: 566, flashFeeBps: 0, swapFeeBps: 5, slippageBps: 10, gasBps: 279, floorBps: 530 });
  assert.equal(verdict.ok, true);
  assert.equal(verdict.costBps, 294);
  assert.equal(verdict.netBps, 272);
  assert.equal(verdict.floorMarginBps, 21);
});

test('the gate refuses when the swap cannot return the floor, before gas', () => {
  const verdict = costGate({ bonusBps: 476, flashFeeBps: 0, swapFeeBps: 30, slippageBps: 20, gasBps: 1, floorBps: 523 });
  assert.equal(verdict.ok, false);
  assert.ok(verdict.rejections.some((rejection) => rejection.rule === 'floor-unreachable'));
});

test('the gate refuses when costs meet or exceed the bonus', () => {
  const verdict = costGate({ bonusBps: 476, flashFeeBps: 5, swapFeeBps: 30, slippageBps: 20, gasBps: 450, floorBps: 0 });
  assert.equal(verdict.ok, false);
  assert.ok(verdict.rejections.some((rejection) => rejection.rule === 'cost-above-bonus'));
});

test('the gate refuses a missing or non-finite floorBps, never treating it as zero', () => {
  for (const floorBps of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    const verdict = costGate({ bonusBps: 566, flashFeeBps: 0, swapFeeBps: 5, slippageBps: 10, gasBps: 279, floorBps });
    assert.equal(verdict.ok, false);
    assert.ok(verdict.rejections.some((rejection) => rejection.rule === 'floor-bps-invalid'));
  }
});

test('a missing, non-finite or zero gas cap stops planning before any pool is considered', () => {
  for (const maxGasUsd of [0, Number.NaN, Number.POSITIVE_INFINITY]) {
    const plan = planRoutes({ universe, request, amountWei: 1_000n, pools: [pool()], maxGasUsd });
    assert.equal(plan.routes.length, 0);
    assert.equal(plan.rejected[0]?.rule, 'gas-cap-invalid');
    assert.equal(plan.providerRejections.length, 0);
  }
});

test('both failures are reported together, not one at a time', () => {
  const verdict = costGate({ bonusBps: 100, flashFeeBps: 5, swapFeeBps: 30, slippageBps: 20, gasBps: 200, floorBps: 100 });
  assert.equal(verdict.rejections.length, 2);
});

test('routes are ranked with the cheapest provider first', () => {
  const plan = planRoutes({ universe, request, amountWei: 2_000_000_000n, pools: [pool()], maxGasUsd: 60 });
  // Both Balancer (0 bps) and Aave (5 bps) can cover the size; both are valid
  // routes, and the ranking puts the cheaper one first.
  assert.equal(plan.routes.length, 2);
  assert.equal(plan.routes[0]?.provider, 'Balancer V2 Vault');
  assert.equal(plan.routes[0]?.providerFeeBps, 0);
  assert.ok((plan.routes[0]?.netBps ?? 0) > (plan.routes[1]?.netBps ?? 0));
});

test('a provider too small for the trade is not a route, and says why', () => {
  // The Uniswap V3 pool holds 1 USDC; it cannot flash 2,000 and is named.
  const plan = planRoutes({ universe, request, amountWei: 2_000_000_000n, pools: [pool()], maxGasUsd: 60 });
  const small = plan.providerRejections.find((rejection) => rejection.provider.startsWith('Uniswap V3'));
  assert.equal(small?.reason, 'size-too-small');

  const none = planRoutes({ universe, request, amountWei: 20_000_000_000n, pools: [pool()], maxGasUsd: 60 });
  assert.equal(none.routes.length, 0);
  assert.ok(none.providerRejections.every((rejection) => rejection.reason === 'size-too-small'));
});

test('a contested pool is never a route, and the rejection names the pool', () => {
  const plan = planRoutes({ universe, request, amountWei: 1_000n, pools: [pool({ class: 'contested' })], maxGasUsd: 60 });
  assert.equal(plan.routes.length, 0);
  const rejection = plan.rejected.find((entry) => entry.rule === 'pool-contested');
  assert.ok(rejection?.detail.includes('mined'));
});

test('an illiquid pool and a pool too shallow for the trade are distinguished', () => {
  const illiquid = planRoutes({ universe, request, amountWei: 1_000n, pools: [pool({ class: 'illiquid' })], maxGasUsd: 60 });
  assert.ok(illiquid.rejected.some((entry) => entry.rule === 'pool-illiquid'));

  const shallow = planRoutes({ universe, request, amountWei: 1_000n, pools: [pool({ depthUsd: 1_000 })], maxGasUsd: 60 });
  assert.equal(shallow.routes.length, 0);
  assert.ok(shallow.rejected.some((entry) => entry.rule === 'pool-too-shallow'));
});

test('gas above the per-trade cap stops planning before any pool is considered', () => {
  const plan = planRoutes({ universe, request: { ...request, gasUsd: 61 }, amountWei: 1_000n, pools: [pool()], maxGasUsd: 60 });
  assert.equal(plan.routes.length, 0);
  assert.equal(plan.rejected[0]?.rule, 'gas-above-per-trade-cap');
  assert.equal(plan.providerRejections.length, 0);
});

test('negative divergence is paid for as slippage, and enough of it kills the floor', () => {
  const flat = planRoutes({ universe, request, amountWei: 1_000n, pools: [pool()], maxGasUsd: 60 });
  const worse = planRoutes({
    universe,
    request,
    amountWei: 1_000n,
    pools: [pool({ priceBpsVsReference: -20 })],
    maxGasUsd: 60,
  });
  assert.ok(Math.abs((flat.routes[0]?.netBps ?? 0) - (worse.routes[0]?.netBps ?? 0) - 20) < 1e-6);

  // 40 bps of divergence pushes the swap's proceeds below the contract floor:
  // the route disappears with the reason, rather than looking merely worse.
  const belowFloor = planRoutes({
    universe,
    request,
    amountWei: 1_000n,
    pools: [pool({ priceBpsVsReference: -40 })],
    maxGasUsd: 60,
  });
  assert.equal(belowFloor.routes.length, 0);
  assert.ok(belowFloor.rejected.some((entry) => entry.rule === 'floor-unreachable'));
});

test('a thin trade cannot pay for gas and is refused with the arithmetic', () => {
  const plan = planRoutes({
    universe,
    request: { ...request, debtUsd: 100 },
    amountWei: 1_000n,
    pools: [pool({ depthUsd: 500_000 })],
    maxGasUsd: 60,
  });
  assert.equal(plan.routes.length, 0);
  const rejection = plan.rejected.find((entry) => entry.rule === 'cost-above-bonus');
  assert.ok(rejection?.detail.includes('bps'));
});

test('every route carries the pool, provider and bps it used', () => {
  const plan = planRoutes({ universe, request, amountWei: 1_000n, pools: [pool()], maxGasUsd: 60 });
  const route = plan.routes[0];
  assert.ok(route !== undefined);
  assert.equal(route.poolFeeBps, 5);
  assert.equal(route.providerFeeBps, 0);
  assert.ok(route.costBps > 0);
  assert.ok(route.netUsd > 0);
});

/// The planner's calldata is the contract's calldata: the provider is chosen
/// first (Balancer at 0 bps beats Aave at 5), and the leg it encodes is the pool
/// the gate approved, not a name a human has to translate later.
test('the planner emits the exact transaction the contract decodes', () => {
  const execution = {
    contract: '0x00000000000000000000000000000000000000dE' as Address,
    amountWei: 2_000_000_000n,
    minOut: 1_990_000_000n,
    minProfitUsd: 5_000_000n,
    deadline: 1_800_000_000n,
  };
  const plan = planRoutes({
    universe,
    request,
    amountWei: execution.amountWei,
    pools: [pool()],
    maxGasUsd: 60,
    execution,
  });

  const top = plan.routes[0];
  assert.ok(top !== undefined, 'the planner kept no route');
  assert.equal(top.providerId, 2, 'Balancer should be selected before Aave on fee');
  assert.ok(top.executable !== undefined, 'no calldata was emitted');
  assert.equal(top.executable.to, execution.contract);

  const decoded = decodeFunctionData({ abi: ROUTE_EXECUTOR_ABI, data: top.executable.data });
  const route = decoded.args[0] as ExecutableRoute;
  assert.equal(route.provider, 2);
  assert.equal(route.asset, USDC);
  assert.equal(route.amount, execution.amountWei);
  assert.equal(route.minProfitUsd, execution.minProfitUsd);
  assert.equal(route.legs.length, 1);
  assert.equal(route.legs[0]?.tokenIn, WETH);
  assert.equal(route.legs[0]?.tokenOut, USDC);
  assert.equal(route.legs[0]?.pool.toLowerCase(), pool().id.toLowerCase());
  assert.equal(route.legs[0]?.fee, 500);
  // Round-trip: the same struct re-encodes to the same bytes, so the TS fixture,
  // the planner and the contract test all describe one route.
  assert.equal(encodeExecuteRoute(route).toLowerCase(), top.executable.data.toLowerCase());
});
