// PURPOSE: From a liquidation to a route, or to a named reason there is none.
/**
 * From a liquidation to a route, or to a named reason there is none.
 *
 * A route is a flash provider plus the swap venue the seized collateral is sold
 * on. Both are constrained by money, and the constraints are different:
 *
 * - **The provider** must lend the debt asset, in the size the trade needs, at a
 *   fee the gate can carry. Cheapest first, but a cheaper provider that cannot
 *   cover the size is unavailable, not cheap.
 * - **The pool** must be quiet enough that the edge is not already gone, deep
 *   enough to absorb the notional, and priced no worse than the reference pool
 *   on the same pair by more than the edge can carry.
 * - **The gate** is arithmetic in bps against the notional: bonus minus flash
 *   fee, pool fee, price impact/divergence and gas. The contract's own floor is
 *   a revert condition, so it is checked separately: if the swap cannot return
 *   the debt plus the floor, the transaction reverts no matter how good the net
 *   looks on paper.
 *
 * Every rejection is returned with a stable rule and a sentence. A planner that
 * silently returns no routes is indistinguishable from a planner that is broken.
 */
import type { FlashUniverse, ProviderRejection } from './flash-universe.js';
import { rankProviders } from './flash-universe.js';
import { encodeExecuteRoute, providerIdForKind, singleLegRoute } from './route-encode.js';
import type { PoolClass } from './pool-board.js';

export interface RouteRequest {
  debtAsset: string;
  collateralAsset: string;
  /** Debt to repay, in USD. */
  debtUsd: number;
  /** Liquidation bonus in bps of the debt (5 % collateral bonus ≈ 476 bps of debt). */
  bonusBps: number;
  /** Worst-case gas for the attempt, in USD. */
  gasUsd: number;
  /** The contract's profit floor, expressed in bps of the debt. */
  floorBpsOfDebt: number;
}

export interface PoolOption {
  id: string;
  venue: 'uniswap-v3' | 'uniswap-v4';
  pair: string;
  feeBps: number;
  depthUsd: number;
  class: PoolClass;
  /** Pool price against the reference pool on the same pair, signed: negative is worse for a seller. */
  priceBpsVsReference?: number;
  /** Measured price impact for this notional, in bps. */
  impactBps: number;
}

export interface RouteRejection {
  stage: 'provider' | 'pool' | 'gate';
  rule: string;
  detail: string;
}

export interface CostInput {
  /** Bonus on the debt, in bps. */
  bonusBps: number;
  flashFeeBps: number;
  swapFeeBps: number;
  /** Price impact plus negative divergence, in bps of notional. */
  slippageBps: number;
  /** Gas in bps of debt: gasUsd / debtUsd × 10 000. */
  gasBps: number;
  /** The contract floor in bps of debt. */
  floorBps: number;
}

export interface CostVerdict {
  ok: boolean;
  /** Everything the trade pays, excluding the floor. */
  costBps: number;
  /** bonus − cost. What is left after gas. */
  netBps: number;
  /**
   * What the swap has left above the floor: bonus − pool fee − slippage − floor.
   * Negative means the contract reverts before gas is even considered.
   */
  floorMarginBps: number;
  rejections: RouteRejection[];
}

/**
 * The cost gate, in bps of debt. Pure arithmetic with named boundaries so the
 * tests can pin each one and an operator can read a rejection without guessing.
 */
export function costGate(input: CostInput): CostVerdict {
  const costBps = input.flashFeeBps + input.swapFeeBps + input.slippageBps + input.gasBps;
  const netBps = input.bonusBps - costBps;
  const floorMarginBps = input.bonusBps - input.swapFeeBps - input.slippageBps - input.floorBps;
  const rejections: RouteRejection[] = [];

  if (!Number.isFinite(input.floorBps) || input.floorBps < 0) {
    rejections.push({
      stage: 'gate',
      rule: 'floor-bps-invalid',
      detail: `the contract floor ${String(input.floorBps)} bps is not a finite non-negative number; refusing to price the route`,
    });
  }
  if (floorMarginBps < 0) {
    rejections.push({
      stage: 'gate',
      rule: 'floor-unreachable',
      detail:
        `bonus ${input.bonusBps} bps cannot cover the ${input.floorBps} bps floor plus ` +
        `${input.swapFeeBps + input.slippageBps} bps of swap cost: the contract reverts`,
    });
  }
  if (netBps <= 0) {
    rejections.push({
      stage: 'gate',
      rule: 'cost-above-bonus',
      detail: `costs ${costBps.toFixed(1)} bps meet or exceed the ${input.bonusBps} bps bonus`,
    });
  }

  return { ok: rejections.length === 0, costBps, netBps, floorMarginBps, rejections };
}

export interface PlannedRoute {
  provider: string;
  /** The universal FlashLiquidator provider id, when the venue has one. */
  providerId?: number;
  providerAddress: string;
  providerFeeBps: number;
  pool: string;
  pair: string;
  poolFeeBps: number;
  costBps: number;
  netBps: number;
  netUsd: number;
  floorMarginBps: number;
  /**
   * The transaction to sign, when the caller supplied an execution context. It
   * is encoded by the same module the contract's fixture test checks, so the
   * planner and the universal `FlashLiquidator` cannot drift apart without a failing test.
   */
  executable?: { to: `0x${string}`; data: `0x${string}` };
}

export interface RoutePlan {
  routes: PlannedRoute[];
  rejected: (RouteRejection & { provider?: string; pool?: string })[];
  providerRejections: ProviderRejection[];
}

export interface PlanInput {
  universe: FlashUniverse;
  request: RouteRequest;
  amountWei: bigint;
  pools: readonly PoolOption[];
  /** The most gas a single attempt may cost, from policy.maxGasUsd. */
  maxGasUsd: number;
  /** Discount applied to a quiet pool's depth before it is trusted, 0-1. */
  depthHaircut?: number;
  /** Everything the calldata needs that the planner does not otherwise know. */
  execution?: {
    /** Deployed universal FlashLiquidator. */
    contract: `0x${string}`;
    amountWei: bigint;
    minOut: bigint;
    minProfitUsd: bigint;
    deadline: bigint;
  };
}

/**
 * Plans every provider × pool pair and keeps the ones that clear every rule.
 * Nothing is filtered silently: each loser carries the stage and rule that
 * removed it, and provider rejections keep their own size/fee detail.
 */
export function planRoutes(input: PlanInput): RoutePlan {
  const { universe, request, amountWei, pools } = input;
  const rejected: RoutePlan['rejected'] = [];

  if (!Number.isFinite(input.maxGasUsd) || input.maxGasUsd <= 0) {
    rejected.push({
      stage: 'gate',
      rule: 'gas-cap-invalid',
      detail: `the per-trade gas cap ${String(input.maxGasUsd)} USD is not a positive finite number`,
    });
    return { routes: [], rejected, providerRejections: [] };
  }
  if (input.request.gasUsd > input.maxGasUsd) {
    rejected.push({
      stage: 'gate',
      rule: 'gas-above-per-trade-cap',
      detail: `worst-case gas $${input.request.gasUsd.toFixed(2)} exceeds the $${input.maxGasUsd.toFixed(2)} per-trade cap`,
    });
    return { routes: [], rejected, providerRejections: [] };
  }

  const { candidates, rejected: providerRejections } = rankProviders(universe, {
    asset: request.debtAsset as `0x${string}`,
    amountWei,
  });

  const usablePools: PoolOption[] = [];
  for (const pool of pools) {
    if (pool.class === 'contested') {
      rejected.push({
        stage: 'pool',
        pool: pool.id,
        rule: 'pool-contested',
        detail: `${pool.pair} ${pool.feeBps} bps is mined by the addresses that win these races`,
      });
      continue;
    }
    if (pool.class === 'illiquid') {
      rejected.push({
        stage: 'pool',
        pool: pool.id,
        rule: 'pool-illiquid',
        detail: `${pool.pair} ${pool.feeBps} bps has no depth for this trade`,
      });
      continue;
    }
    const haircut = 1 - Math.min(0.9, Math.max(0, input.depthHaircut ?? 0.5));
    if (pool.depthUsd * haircut < request.debtUsd) {
      rejected.push({
        stage: 'pool',
        pool: pool.id,
        rule: 'pool-too-shallow',
        detail: `$${Math.round(pool.depthUsd)} of depth cannot carry $${Math.round(request.debtUsd)} after the haircut`,
      });
      continue;
    }
    usablePools.push(pool);
  }

  const routes: PlannedRoute[] = [];
  for (const candidate of candidates) {
    for (const pool of usablePools) {
      const divergenceCost = Math.max(0, -(pool.priceBpsVsReference ?? 0));
      const slippageBps = pool.impactBps + divergenceCost;
      const gasBps = (request.gasUsd / request.debtUsd) * 10_000;
      const verdict = costGate({
        bonusBps: request.bonusBps,
        flashFeeBps: candidate.feeBps,
        swapFeeBps: pool.feeBps,
        slippageBps,
        gasBps,
        floorBps: request.floorBpsOfDebt,
      });
      if (!verdict.ok) {
        for (const rejection of verdict.rejections) {
          rejected.push({
            ...rejection,
            provider: candidate.provider.name,
            pool: pool.id,
            detail: `${candidate.provider.name} / ${pool.pair} ${pool.feeBps} bps: ${rejection.detail}`,
          });
        }
        continue;
      }
      const planned: PlannedRoute = {
        provider: candidate.provider.name,
        providerAddress: candidate.provider.address,
        providerFeeBps: candidate.feeBps,
        pool: pool.id,
        pair: pool.pair,
        poolFeeBps: pool.feeBps,
        costBps: verdict.costBps,
        netBps: verdict.netBps,
        netUsd: (verdict.netBps / 10_000) * request.debtUsd,
        floorMarginBps: verdict.floorMarginBps,
      };
      const providerId = providerIdForKind(candidate.provider.kind);
      if (providerId !== undefined) planned.providerId = providerId;
      if (input.execution !== undefined && providerId !== undefined) {
        const route = singleLegRoute({
          providerKind: candidate.provider.kind,
          providerAddress: candidate.provider.address,
          asset: request.debtAsset as `0x${string}`,
          amount: input.execution.amountWei,
          tokenIn: request.collateralAsset as `0x${string}`,
          tokenOut: request.debtAsset as `0x${string}`,
          pool: pool.id as `0x${string}`,
          feeBps: pool.feeBps,
          minOut: input.execution.minOut,
          minProfitUsd: input.execution.minProfitUsd,
          deadline: input.execution.deadline,
        });
        planned.executable = { to: input.execution.contract, data: encodeExecuteRoute(route) };
      }
      routes.push(planned);
    }
  }

  routes.sort((a, b) => b.netBps - a.netBps || a.provider.localeCompare(b.provider));
  return { routes, rejected, providerRejections };
}
