// PURPOSE: Every real or dry-run send attempt, and the failed-attempt rule.
/**
 * Every real or dry-run send attempt, and the failed-attempt rule.
 *
 * An attempt that does not make money — net USD zero or below after fees, gas,
 * L1 fee and slippage — is FAILED even when the transaction or the code worked.
 * A FAILED attempt is refused at write time unless it carries an audit cause
 * and the code or policy change made because of it. A profitable attempt is
 * always SUCCESS, whatever the caller passed.
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { losAngelesTime } from './clock.js';
import { appendAudit } from './policy.js';
import { MIN_PROFIT_OVER_GAS_RULE, profitFloorVerdict, requiredNetProfitUsd } from './profit-floor.js';
import { PROFIT_TRACK_PATH, expectedNetUsdFromAttempt, profitRowFromAttempt } from './profit-track.js';

export const ATTEMPTS_PATH = process.env.ATTEMPTS_LOG ?? 'state/attempts.jsonl';

export type AttemptPath = 'direct' | 'simulated' | 'bundle';
export type AttemptOutcome = 'SUCCESS' | 'FAILED';

export interface FailedAttemptAudit {
  /** Exact cause of the loss. */
  cause: string;
  /** The code or policy change made because of it. */
  change: string;
}

export interface AttemptRecord {
  /** Which send path made the attempt. */
  path: AttemptPath;
  route: string;
  chain: number;
  /** Debt size in debt-asset base units. */
  size: string;
  block: number;
  /** UTC ISO time the quote was read. */
  quoteTime: string;
  /** The same quote moment in America/Los_Angeles. */
  quoteTimeLosAngeles: string;
  /** Debt USD paid in. */
  entryAmount: string;
  /** Collateral USD expected out. */
  exitAmount: string;
  priceImpactBps: number;
  swapFeeUsd: number;
  flashFeeUsd: number;
  gasUsd: number;
  l1FeeUsd: number;
  /** Expected net from the quote: exit - entry - swap - flash - gas - L1 (m339). */
  expectedNetUsd: number;
  /** Actual net after all costs; zero or below is FAILED. */
  netUsd: number;
  /** Transaction hash or simulation id. */
  id: string;
  outcome: AttemptOutcome;
  /** UTC ISO time the attempt was recorded. */
  recordedAt: string;
  /** The same record moment in America/Los_Angeles. */
  recordedAtLosAngeles: string;
  user?: string;
  reason?: string;
  audit?: FailedAttemptAudit;
}

export type AttemptInput = Omit<
  AttemptRecord,
  'outcome' | 'quoteTimeLosAngeles' | 'recordedAt' | 'recordedAtLosAngeles' | 'expectedNetUsd'
> & {
  /** Ignored: the writer computes the outcome from netUsd. */
  outcome?: AttemptOutcome;
  /** Optional quote expectation; computed from the quote when omitted (m339). */
  expectedNetUsd?: number;
};

/** The quote-derived fields every send path records before it knows the outcome. */
export interface AttemptContext {
  path: AttemptPath;
  route: string;
  chain: number;
  size: string;
  block: number;
  quoteTime: string;
  entryAmount: string;
  exitAmount: string;
  priceImpactBps: number;
  swapFeeUsd: number;
  flashFeeUsd: number;
  gasUsd: number;
  l1FeeUsd: number;
  user?: string;
}

/** Builds the shared quote fields for direct, simulated or bundle paths. */
export function buildAttemptContext(input: {
  path: AttemptPath;
  chain: number;
  block: number;
  quoteTime: string;
  gasUsd: number;
  l1FeeUsd: number;
  user?: string;
  debtSymbol: string;
  collateralSymbol: string;
  debtToCover: bigint;
  debtToCoverUsd: number;
  grossBonusUsd: number;
  slippageUsd: number;
  flashFeeBps?: number;
  swapFeeBps?: number;
}): AttemptContext {
  const priceImpactBps =
    input.debtToCoverUsd > 0 ? Math.round((input.slippageUsd / input.debtToCoverUsd) * 10_000) : 0;
  return {
    path: input.path,
    route: `${input.collateralSymbol}->${input.debtSymbol}`,
    chain: input.chain,
    size: input.debtToCover.toString(),
    block: input.block,
    quoteTime: input.quoteTime,
    entryAmount: input.debtToCoverUsd.toFixed(2),
    exitAmount: (input.debtToCoverUsd + input.grossBonusUsd).toFixed(2),
    priceImpactBps,
    swapFeeUsd: (input.debtToCoverUsd * (input.swapFeeBps ?? 0)) / 10_000,
    flashFeeUsd: (input.debtToCoverUsd * (input.flashFeeBps ?? 0)) / 10_000,
    gasUsd: input.gasUsd,
    l1FeeUsd: input.l1FeeUsd,
    ...(input.user === undefined ? {} : { user: input.user }),
  };
}

export interface WriteAttemptOptions {
  file?: string;
  /** Profit tracking ledger (m339). Default: the attempt file beside it, or state/profit-track.jsonl. */
  profitFile?: string;
  auditFile?: string;
  now?: Date;
  /** Injected for tests; defaults to the hash-chained audit file. */
  audit?: (event: Record<string, unknown>) => void;
}

export function attemptOutcome(netUsd: number): AttemptOutcome {
  return Number.isFinite(netUsd) && netUsd > 0 ? 'SUCCESS' : 'FAILED';
}

/** One guard per failed Ethereum mainnet attempt from m111 batch 3. */
export interface MainnetAttemptGuard {
  attemptId: string;
  code: string;
  routeId: string;
  requirement: string;
}

export const MAINNET_FAILED_ATTEMPT_GUARDS: Record<string, MainnetAttemptGuard> = {
  'mainnet:weETH/WETH_0.01%': {
    attemptId: 'm111-c01',
    code: 'G-C01',
    routeId: 'mainnet:weETH/WETH_0.01%',
    requirement:
      'reconcile net with the quote-out shortfall and bonus, and refuse when net is below the 30 bps edge or gas is above the 0.05 gwei cap',
  },
  'mainnet:wstETH/WETH_0.01%': {
    attemptId: 'm111-c02',
    code: 'G-C02',
    routeId: 'mainnet:wstETH/WETH_0.01%',
    requirement:
      'include the protocol-fee-adjusted bonus and quote-out shortfall in net, and block when the 20% protocol fee leaves net <= 0 or below the 30 bps edge',
  },
  'mainnet:weETH/WETH_0.05%': {
    attemptId: 'm111-c03',
    code: 'G-C03',
    routeId: 'mainnet:weETH/WETH_0.05%',
    requirement:
      'refuse a route that is not allowlisted on FlashLiquidator and keep the 5 bps pool off the send list while the 0.01% pool is the reviewed route',
  },
};

export interface MainnetAttemptInput {
  routeId: string;
  sizeUsd: number;
  quoteOutUsd: number;
  bonusAfterProtocolUsd: number;
  swapFeeUsd: number;
  priceImpactCostUsd: number;
  gasUsd: number;
  l1FeeUsd: number;
  gasGwei: number;
  slippageReserveUsd: number;
  revertReserveUsd: number;
  flashFeeUsd: number;
  allowlisted: boolean;
  minEdgeBps?: number;
  maxGasGwei?: number;
  maxTradeUsd?: number;
  /** Optional guard override for size-sweep attempts on the same route. */
  guard?: MainnetAttemptGuard | null;
}

export interface MainnetAttemptDecision {
  decision: 'PASS' | 'REFUSE';
  pass: boolean;
  sizeUsd: number;
  gasGwei: number;
  netUsd: number;
  netValueUsd: number;
  costsUsd: number;
  edgeBps: number;
  quoteOutShortfallUsd: number;
  sourceReportedNetUsd: number;
  guard: MainnetAttemptGuard | null;
  reasons: string[];
}

/**
 * Mainnet liquidation gate. Net USD includes the quote-out shortfall against
 * the $50 notional, the protocol-fee-adjusted bonus, gas, L1, the 30 bps
 * slippage reserve, the revert reserve, the flash fee, the pool fee and price
 * impact. Any zero or negative net is a failed attempt.
 */
export function mainnetAttemptGate(input: MainnetAttemptInput): MainnetAttemptDecision {
  const minEdgeBps = input.minEdgeBps ?? 30;
  const maxGasGwei = input.maxGasGwei ?? 0.05;
  const maxTradeUsd = input.maxTradeUsd ?? 50;
  const costsUsd =
    input.swapFeeUsd +
    input.priceImpactCostUsd +
    input.gasUsd +
    input.l1FeeUsd +
    input.slippageReserveUsd +
    input.revertReserveUsd +
    input.flashFeeUsd;
  const quoteOutShortfallUsd = input.sizeUsd - input.quoteOutUsd;
  const netUsd = input.quoteOutUsd + input.bonusAfterProtocolUsd - input.sizeUsd - costsUsd;
  const netValueUsd = input.quoteOutUsd + input.bonusAfterProtocolUsd - costsUsd;
  const edgeBps = input.sizeUsd > 0 ? (netUsd / input.sizeUsd) * 10_000 : Number.NaN;
  const sourceReportedNetUsd = input.bonusAfterProtocolUsd - costsUsd;
  const guard =
    input.guard === undefined ? (MAINNET_FAILED_ATTEMPT_GUARDS[input.routeId] ?? null) : input.guard;
  const reasons: string[] = [];
  if (!(input.quoteOutUsd > 0) || !Number.isFinite(input.quoteOutUsd)) {
    reasons.push('quote out USD is required; do not use bonus - costs alone');
  }
  if (!(Number.isFinite(netUsd) && netUsd > 0)) {
    reasons.push(
      `net profit $${Number.isFinite(netUsd) ? netUsd.toFixed(6) : 'invalid'} is <= $0 after gas, L1, slippage, revert, flash, pool fee and impact`,
    );
  }
  if (!(edgeBps >= minEdgeBps)) {
    reasons.push(
      `net edge ${Number.isFinite(edgeBps) ? edgeBps.toFixed(1) : 'invalid'} bps is below MIN_EDGE_BPS ${minEdgeBps}`,
    );
  }
  if (!(input.gasGwei <= maxGasGwei)) {
    reasons.push(`gas ${input.gasGwei} gwei is above MAX_GAS_GWEI ${maxGasGwei}`);
  }
  if (!(input.sizeUsd <= maxTradeUsd)) {
    reasons.push(`size $${input.sizeUsd.toFixed(2)} is above MAX_TRADE_USD $${maxTradeUsd.toFixed(2)}`);
  }
  if (!input.allowlisted) {
    reasons.push('route is not allowlisted on FlashLiquidator');
  }
  if (guard === null) {
    reasons.push(`no failed-attempt guard for route ${input.routeId}`);
  }
  const pass = reasons.length === 0 && netUsd > 0;
  return {
    decision: pass ? 'PASS' : 'REFUSE',
    pass,
    sizeUsd: input.sizeUsd,
    gasGwei: input.gasGwei,
    netUsd,
    netValueUsd,
    costsUsd,
    edgeBps,
    quoteOutShortfallUsd,
    sourceReportedNetUsd,
    guard,
    reasons,
  };
}

/** One guard per failed m116 batch 4 mainnet size-sweep attempt. */
export interface Batch4SweepGuard extends MainnetAttemptGuard {
  sizeUsd: number;
}

export const BATCH4_SWEEP_GUARDS: Record<string, Batch4SweepGuard> = {
  'm116-d01': {
    attemptId: 'm116-d01',
    code: 'G-D01',
    routeId: 'mainnet:weETH/WETH_0.01%',
    sizeUsd: 25,
    requirement:
      'refuse a size below the floor break-even size at current fixed gas and revert costs',
  },
  'm116-d02': {
    attemptId: 'm116-d02',
    code: 'G-D02',
    routeId: 'mainnet:weETH/WETH_0.01%',
    sizeUsd: 50,
    requirement:
      'compute the max gas gwei that can clear the 30 bps edge at this size and refuse when current gas is above it',
  },
  'm116-d03': {
    attemptId: 'm116-d03',
    code: 'G-D03',
    routeId: 'mainnet:weETH/WETH_0.01%',
    sizeUsd: 75,
    requirement:
      'report the over-cap amount and refuse any size above MAX_TRADE_USD without changing the cap',
  },
  'm116-d04': {
    attemptId: 'm116-d04',
    code: 'G-D04',
    routeId: 'mainnet:weETH/WETH_0.01%',
    sizeUsd: 100,
    requirement:
      'classify a quote that clears the floor only above MAX_TRADE_USD as cap-bound and refuse with no send',
  },
  'm116-d05': {
    attemptId: 'm116-d05',
    code: 'G-D05',
    routeId: 'mainnet:wstETH/WETH_0.01%',
    sizeUsd: 50,
    requirement:
      'verify the protocol-fee-adjusted bonus for the 20% wstETH protocol fee before the floor comparison',
  },
  'm116-d06': {
    attemptId: 'm116-d06',
    code: 'G-D06',
    routeId: 'mainnet:wstETH/WETH_0.01%',
    sizeUsd: 100,
    requirement:
      'record floorGapBps and refuse when the 20% protocol fee leaves the edge below the 30 bps edge',
  },
  'm116-d07': {
    attemptId: 'm116-d07',
    code: 'G-D07',
    routeId: 'mainnet:weETH/WETH_0.05%',
    sizeUsd: 100,
    requirement: 'record feeTierPenaltyBps and refuse the non-allowlisted 5 bps pool',
  },
};

export interface MainnetSweepInput extends MainnetAttemptInput {
  attemptId: string;
  bonusBps?: number;
  protocolFeeBps?: number;
  reviewedFeeBps?: number;
  swapFeeBps?: number;
}

export interface MainnetSweepDecision extends MainnetAttemptDecision {
  guard: Batch4SweepGuard | null;
  floorSizeUsd: number | null;
  preFixedEdgeBps: number;
  maxGasGweiForFloor: number;
  overCapByUsd: number;
  capBlocksPassingQuote: boolean;
  sizeBelowFloorSize: boolean;
  expectedBonusAfterProtocolUsd: number | null;
  protocolFeeBonusMatches: boolean;
  floorGapBps: number;
  feeTierPenaltyBps: number;
  allowlistBlocked: boolean;
}

/**
 * Size-sweep gate for m116. It keeps the mainnet floor, gas cap and size cap,
 * adds floor break-even size and max gas for floor, and marks a quote that
 * clears the floor only above MAX_TRADE_USD as cap-bound with no send.
 */
export function mainnetSweepGate(input: MainnetSweepInput): MainnetSweepDecision {
  const minEdgeBps = input.minEdgeBps ?? 30;
  const maxGasGwei = input.maxGasGwei ?? 0.05;
  const maxTradeUsd = input.maxTradeUsd ?? 50;
  const sweepGuard = BATCH4_SWEEP_GUARDS[input.attemptId] ?? null;
  const base = mainnetAttemptGate({ ...input, guard: sweepGuard });
  const floorUsd = input.sizeUsd > 0 ? (input.sizeUsd * minEdgeBps) / 10_000 : Number.NaN;
  const variableCosts =
    input.swapFeeUsd + input.priceImpactCostUsd + input.slippageReserveUsd + input.flashFeeUsd;
  const fixedCosts = input.gasUsd + input.l1FeeUsd + input.revertReserveUsd;
  const preFixedNetUsd =
    input.quoteOutUsd + input.bonusAfterProtocolUsd - input.sizeUsd - variableCosts;
  const preFixedEdgeBps =
    input.sizeUsd > 0 ? (preFixedNetUsd / input.sizeUsd) * 10_000 : Number.NaN;
  const floorSizeUsd =
    preFixedEdgeBps > minEdgeBps
      ? fixedCosts / ((preFixedEdgeBps - minEdgeBps) / 10_000)
      : null;
  const sizeBelowFloorSize = floorSizeUsd !== null && input.sizeUsd < floorSizeUsd;
  const allowedGasEach = (preFixedNetUsd - floorUsd - 2 * input.l1FeeUsd) / 2;
  const maxGasGweiForFloor =
    input.gasUsd > 0 ? input.gasGwei * (allowedGasEach / input.gasUsd) : 0;
  const overCapByUsd = Math.max(0, input.sizeUsd - maxTradeUsd);
  const capBlocksPassingQuote =
    base.netUsd > 0 &&
    base.edgeBps >= minEdgeBps &&
    input.gasGwei <= maxGasGwei &&
    input.allowlisted &&
    input.sizeUsd > maxTradeUsd;
  let expectedBonusAfterProtocolUsd: number | null = null;
  let protocolFeeBonusMatches = true;
  if (input.bonusBps !== undefined && input.protocolFeeBps !== undefined) {
    const grossFrac =
      (100 * (10_000 - input.protocolFeeBps)) /
      (input.bonusBps * 10_000 - 100 * input.protocolFeeBps);
    expectedBonusAfterProtocolUsd = input.sizeUsd * grossFrac;
    protocolFeeBonusMatches =
      Math.abs(expectedBonusAfterProtocolUsd - input.bonusAfterProtocolUsd) <= 1e-9;
  }
  const floorGapBps = minEdgeBps - base.edgeBps;
  const feeTierPenaltyBps = Math.max(
    0,
    (input.swapFeeBps ?? 0) - (input.reviewedFeeBps ?? 1),
  );
  const allowlistBlocked = !input.allowlisted;
  const reasons = [...base.reasons];
  if (sizeBelowFloorSize && floorSizeUsd !== null) {
    reasons.push(
      `size $${input.sizeUsd.toFixed(2)} is below floor size $${floorSizeUsd.toFixed(2)} at current fixed costs`,
    );
  }
  if (input.gasGwei > maxGasGweiForFloor) {
    reasons.push(
      `gas ${input.gasGwei} gwei is above max gas ${maxGasGweiForFloor} gwei for MIN_EDGE_BPS ${minEdgeBps}`,
    );
  }
  if (overCapByUsd > 0) {
    reasons.push(
      `size $${input.sizeUsd.toFixed(2)} is over MAX_TRADE_USD $${maxTradeUsd.toFixed(2)} by $${overCapByUsd.toFixed(2)}`,
    );
  }
  if (capBlocksPassingQuote) {
    reasons.push(
      `cap-bound: quote clears ${minEdgeBps} bps edge but size $${input.sizeUsd.toFixed(2)} is above MAX_TRADE_USD $${maxTradeUsd.toFixed(2)} by $${overCapByUsd.toFixed(2)}; no send`,
    );
  }
  if (floorGapBps > 0) {
    reasons.push(`floor gap ${floorGapBps.toFixed(1)} bps below MIN_EDGE_BPS ${minEdgeBps}`);
  }
  if (feeTierPenaltyBps > 0) {
    reasons.push(
      `fee tier ${input.swapFeeBps ?? 0} bps is ${feeTierPenaltyBps.toFixed(1)} bps above the reviewed ${input.reviewedFeeBps ?? 1} bp pool`,
    );
  }
  if (!protocolFeeBonusMatches) reasons.push('protocol-fee-adjusted bonus mismatch');
  if (allowlistBlocked) {
    reasons.push('allowlist blocked: route is not on the FlashLiquidator allowlist');
  }
  const pass = reasons.length === 0 && base.netUsd > 0;
  return {
    ...base,
    decision: pass ? 'PASS' : 'REFUSE',
    pass,
    guard: sweepGuard,
    reasons,
    floorSizeUsd,
    preFixedEdgeBps,
    maxGasGweiForFloor,
    overCapByUsd,
    capBlocksPassingQuote,
    sizeBelowFloorSize,
    expectedBonusAfterProtocolUsd,
    protocolFeeBonusMatches,
    floorGapBps,
    feeTierPenaltyBps,
    allowlistBlocked,
  };
}

/** One guard per m125 batch 5 mainnet attempt under the live dollar floor. */
export interface CurrentFloorGuard extends MainnetAttemptGuard {
  sizeUsd: number;
  cause: string;
}

export const M125_BATCH_GUARDS: Record<string, CurrentFloorGuard> = {
  'm125-e01': {
    attemptId: 'm125-e01',
    code: 'G-E01',
    routeId: 'mainnet:weETH/WETH_0.01%',
    sizeUsd: 25,
    requirement:
      'refuse $25 when two gas charges, revert reserve and 30 bps slippage exceed the protocol-fee-adjusted bonus and quote-out shortfall; record floorBreakEvenSizeUsd under the live gas + L1 + zero line',
    cause:
      '$25 notional: fixed gas+revert $0.353897 and 30 bps slippage $0.074928 exceed the $0.222993 bonus and $0.023910 quote-out shortfall; net -$0.232244 (-92.90 bps)',
  },
  'm125-e02': {
    attemptId: 'm125-e02',
    code: 'G-E02',
    routeId: 'mainnet:weETH/WETH_0.01%',
    sizeUsd: 50,
    requirement:
      'refuse $50 when gas at 0.105295 gwei makes net negative and above maxGasGweiForFloor; record the gas cap and max gas for the live floor',
    cause:
      '$50 notional at 0.105295 gwei: gas $0.176949 and revert $0.176949 plus $0.149857 slippage exceed bonus $0.445986 and $0.047822 quote-out shortfall; net -$0.110593 (-22.12 bps)',
  },
  'm125-e03': {
    attemptId: 'm125-e03',
    code: 'G-E03',
    routeId: 'mainnet:weETH/WETH_0.01%',
    sizeUsd: 75,
    requirement:
      'refuse $75 when net clears one cent alone but fails the live net >= gas + L1 + zero line, the gas cap and the $50 cap',
    cause: 'net +$0.011055 clears one cent alone but is below the $0.186949 live floor; also over the $50 cap by $25 and above the 0.05 gwei gas cap',
  },
  'm125-e04': {
    attemptId: 'm125-e04',
    code: 'G-E04',
    routeId: 'mainnet:weETH/WETH_0.01%',
    sizeUsd: 100,
    requirement:
      'refuse $100 that fails the live floor, gas cap and $50 cap with no send',
    cause: 'net +$0.132699 is below the $0.186949 live floor; also over the $50 cap by $50 and above the 0.05 gwei gas cap',
  },
  'm125-e05': {
    attemptId: 'm125-e05',
    code: 'G-E05',
    routeId: 'mainnet:weETH/WETH_0.01%',
    sizeUsd: 150,
    requirement:
      'refuse $150 that clears the live floor but fails the gas cap and $50 cap',
    cause: 'net +$0.375978 clears the $0.186949 live floor, but gas 0.105295 is above 0.05 gwei and size is $100 over the $50 cap',
  },
  'm125-e06': {
    attemptId: 'm125-e06',
    code: 'G-E06',
    routeId: 'mainnet:weETH/WETH_0.01%',
    sizeUsd: 200,
    requirement:
      'refuse $200 that clears the live floor but fails the gas cap and $50 cap',
    cause: 'net +$0.619244 clears the $0.186949 live floor, but gas 0.105295 is above 0.05 gwei and size is $150 over the $50 cap',
  },
  'm125-e07': {
    attemptId: 'm125-e07',
    code: 'G-E07',
    routeId: 'mainnet:wstETH/WETH_0.01%',
    sizeUsd: 25,
    requirement:
      'refuse $25 wstETH when the 20% protocol fee cuts the bonus below fixed costs; verify the protocol-fee-adjusted bonus and floor break-even size',
    cause:
      '$25 wstETH: 20% protocol fee cuts bonus to $0.198413; fixed gas+revert $0.353897 plus slippage $0.074922 exceed bonus and $0.025892 shortfall; net -$0.258799 (-103.52 bps)',
  },
  'm125-e08': {
    attemptId: 'm125-e08',
    code: 'G-E08',
    routeId: 'mainnet:wstETH/WETH_0.01%',
    sizeUsd: 50,
    requirement:
      'refuse $50 wstETH at high gas with a negative net after the 20% protocol fee; record the gas cap and the loss share',
    cause:
      '$50 wstETH at 0.105295 gwei: 20% protocol fee bonus $0.396825; gas+revert $0.353897 plus slippage $0.149845 exceed bonus and $0.051784 shortfall; net -$0.163701 (-32.74 bps)',
  },
  'm125-e09': {
    attemptId: 'm125-e09',
    code: 'G-E09',
    routeId: 'mainnet:wstETH/WETH_0.01%',
    sizeUsd: 75,
    requirement:
      'refuse $75 wstETH that is $25 over cap and makes a negative net at the live floor; record overCapByUsd and the loss',
    cause:
      '$75 wstETH is $25 over cap; with 20% fee bonus $0.595238 and gas+revert $0.353897 plus slippage $0.224767 net is -$0.068603 (-9.15 bps)',
  },
  'm125-e10': {
    attemptId: 'm125-e10',
    code: 'G-E10',
    routeId: 'mainnet:wstETH/WETH_0.01%',
    sizeUsd: 100,
    requirement:
      'refuse $100 wstETH that clears one cent alone but fails the live floor, gas cap and $50 cap',
    cause: 'net +$0.026495 clears one cent alone but is below the $0.186949 live floor; also $50 over cap and above the 0.05 gwei gas cap',
  },
  'm125-e11': {
    attemptId: 'm125-e11',
    code: 'G-E11',
    routeId: 'mainnet:wstETH/WETH_0.01%',
    sizeUsd: 150,
    requirement:
      'refuse $150 wstETH that clears the live floor but fails the gas cap and $50 cap',
    cause: 'net +$0.216689 clears the $0.186949 live floor, but gas 0.105295 is above 0.05 gwei and size is $100 over the $50 cap',
  },
  'm125-e12': {
    attemptId: 'm125-e12',
    code: 'G-E12',
    routeId: 'mainnet:wstETH/WETH_0.01%',
    sizeUsd: 200,
    requirement:
      'refuse $200 wstETH that clears the live floor but fails the gas cap and $50 cap',
    cause: 'net +$0.406882 clears the $0.186949 live floor, but gas 0.105295 is above 0.05 gwei and size is $150 over the $50 cap',
  },
  'm125-e13': {
    attemptId: 'm125-e13',
    code: 'G-E13',
    routeId: 'mainnet:weETH/WETH_0.05%',
    sizeUsd: 25,
    requirement:
      'refuse the non-allowlisted 5 bps weETH pool at $25 where fee, high gas and slippage make net negative; record allowlist and fee-tier penalty',
    cause:
      '$25 weETH 0.05% pool is not allowlisted; 5 bps fee $0.012500 plus gas+revert $0.353897 and slippage $0.074888 exceed bonus $0.222993 and $0.037245 shortfall; net -$0.255538 (-102.22 bps)',
  },
  'm125-e14': {
    attemptId: 'm125-e14',
    code: 'G-E14',
    routeId: 'mainnet:weETH/WETH_0.05%',
    sizeUsd: 50,
    requirement:
      'refuse the non-allowlisted 5 bps weETH pool at $50 where fee, high gas and slippage make net negative; record allowlist, fee tier and gas cap',
    cause:
      '$50 weETH 0.05% pool is not allowlisted; 5 bps fee $0.025000 plus gas+revert $0.353897 and slippage $0.149777 exceed bonus $0.445986 and $0.074491 shortfall; net -$0.157181 (-31.44 bps)',
  },
  'm125-e15': {
    attemptId: 'm125-e15',
    code: 'G-E15',
    routeId: 'mainnet:weETH/WETH_0.05%',
    sizeUsd: 75,
    requirement:
      'refuse $75 on the non-allowlisted 5 bps pool where cap overage, fee and high gas combine into a negative net; record overCapByUsd and allowlist',
    cause:
      '$75 weETH 0.05% is $25 over cap and not allowlisted; 5 bps fee $0.037500 plus gas+revert $0.353897 and slippage $0.224665 exceed bonus $0.668979 and $0.111738 shortfall; net -$0.058824 (-7.84 bps)',
  },
  'm125-e16': {
    attemptId: 'm125-e16',
    code: 'G-E16',
    routeId: 'mainnet:weETH/WETH_0.05%',
    sizeUsd: 100,
    requirement:
      'refuse $100 on the non-allowlisted 5 bps pool that clears one cent alone but fails the live floor, gas cap, $50 cap and allowlist',
    cause: 'net +$0.039530 clears one cent alone but is below the $0.186949 live floor; also $50 over cap, above the 0.05 gwei gas cap and not allowlisted',
  },
};

export interface MainnetCurrentFloorInput extends MainnetAttemptInput {
  attemptId: string;
  minProfitOverGasUsd?: number;
  poolDepthUsd?: number;
  secondRpcMatches?: boolean;
  bonusBps?: number;
  protocolFeeBps?: number;
  reviewedFeeBps?: number;
  swapFeeBps?: number;
}

export interface MainnetCurrentFloorDecision extends MainnetAttemptDecision {
  guard: CurrentFloorGuard | null;
  minProfitOverGasUsd: number;
  floorRule: string;
  floorUsd: number;
  floorOk: boolean;
  floorReason: string;
  requiredNetUsd: number;
  netBps: number;
  grossProfitUsd: number;
  profitBeforeGasUsd: number;
  fixedCostsUsd: number;
  variableCostsUsd: number;
  floorBreakEvenSizeUsd: number | null;
  sizeBelowFloorSize: boolean;
  maxGasGweiForFloor: number;
  gasCapOk: boolean;
  gasCapBlocks: boolean;
  capOk: boolean;
  sizeOverCapBlocks: boolean;
  overCapByUsd: number;
  allowlistBlocked: boolean;
  feeTierPenaltyBps: number;
  protocolFeeBonusMatches: boolean;
  lossUsd: number;
  lossShareOfFixedAndSlippage: number;
}

/**
 * Batch 5 gate (m125). Uses the zero line from profit-floor.ts (m321): net
 * after all costs must be above zero. The floor above zero is removed; caps,
 * gas, allowlist and pool-depth gates are unchanged.
 */
export function mainnetCurrentFloorGate(input: MainnetCurrentFloorInput): MainnetCurrentFloorDecision {
  const minProfitOverGasUsd = input.minProfitOverGasUsd ?? 0;
  const maxGasGwei = input.maxGasGwei ?? 0.05;
  const maxTradeUsd = input.maxTradeUsd ?? 50;
  const guard = M125_BATCH_GUARDS[input.attemptId] ?? null;
  const costsUsd =
    input.swapFeeUsd +
    input.priceImpactCostUsd +
    input.gasUsd +
    input.l1FeeUsd +
    input.slippageReserveUsd +
    input.revertReserveUsd +
    input.flashFeeUsd;
  const quoteOutShortfallUsd = input.sizeUsd - input.quoteOutUsd;
  const grossProfitUsd = input.quoteOutUsd + input.bonusAfterProtocolUsd - input.sizeUsd;
  const netUsd = grossProfitUsd - costsUsd;
  const netValueUsd = input.quoteOutUsd + input.bonusAfterProtocolUsd - costsUsd;
  const netBps = input.sizeUsd > 0 ? (netUsd / input.sizeUsd) * 10_000 : Number.NaN;
  const gasCostUsd = input.gasUsd + input.l1FeeUsd;
  const requiredNetUsd = requiredNetProfitUsd(gasCostUsd, minProfitOverGasUsd);
  const floor = profitFloorVerdict({
    netUsd,
    gasCostUsd,
    minProfitOverGasUsd,
  });
  const floorReason = floor.ok ? 'ok' : floor.reason;
  const variableCostsUsd =
    input.swapFeeUsd + input.priceImpactCostUsd + input.slippageReserveUsd + input.flashFeeUsd;
  const fixedCostsUsd = input.gasUsd + input.l1FeeUsd + input.revertReserveUsd;
  const preFixedNetUsd = input.quoteOutUsd + input.bonusAfterProtocolUsd - input.sizeUsd - variableCostsUsd;
  const preFixedEdgeBps = input.sizeUsd > 0 ? (preFixedNetUsd / input.sizeUsd) * 10_000 : Number.NaN;
  const breakEvenNetUsd = fixedCostsUsd + requiredNetUsd;
  const floorBreakEvenSizeUsd =
    preFixedEdgeBps > 0 ? breakEvenNetUsd / (preFixedEdgeBps / 10_000) : null;
  const sizeBelowFloorSize = floorBreakEvenSizeUsd !== null && input.sizeUsd < floorBreakEvenSizeUsd;
  const allowedGasCostUsd = (netUsd + gasCostUsd - minProfitOverGasUsd) / 2;
  const maxGasUsd = allowedGasCostUsd - input.l1FeeUsd;
  const maxGasGweiForFloor = input.gasUsd > 0 ? input.gasGwei * (maxGasUsd / input.gasUsd) : 0;
  const gasCapOk = input.gasGwei <= maxGasGwei;
  const capOk = input.sizeUsd <= maxTradeUsd;
  const overCapByUsd = Math.max(0, input.sizeUsd - maxTradeUsd);
  const allowlistBlocked = !input.allowlisted;
  const feeTierPenaltyBps = Math.max(0, (input.swapFeeBps ?? 0) - (input.reviewedFeeBps ?? 1));
  const poolBlocked = input.poolDepthUsd !== undefined && input.poolDepthUsd < 100_000;
  const secondRpcBlocked = input.secondRpcMatches === false;
  let protocolFeeBonusMatches = true;
  if (input.bonusBps !== undefined && input.protocolFeeBps !== undefined) {
    const grossFrac =
      (100 * (10_000 - input.protocolFeeBps)) /
      (input.bonusBps * 10_000 - 100 * input.protocolFeeBps);
    protocolFeeBonusMatches =
      Math.abs(input.sizeUsd * grossFrac - input.bonusAfterProtocolUsd) <= 1e-9;
  }
  const lossUsd = netUsd < 0 ? -netUsd : 0;
  const lossShareOfFixedAndSlippage =
    lossUsd > 0 ? (fixedCostsUsd + input.slippageReserveUsd) / lossUsd : 0;
  const reasons: string[] = [];
  if (!(input.quoteOutUsd > 0) || !Number.isFinite(input.quoteOutUsd)) {
    reasons.push('quote out USD is required; do not use bonus - costs alone');
  }
  if (!(Number.isFinite(netUsd) && netUsd > 0)) {
    reasons.push(
      `net profit $${Number.isFinite(netUsd) ? netUsd.toFixed(6) : 'invalid'} is <= $0 after gas, L1, slippage, revert, flash, pool fee and impact`,
    );
  }
  if (!floor.ok) reasons.push(floorReason);
  if (!gasCapOk) reasons.push(`gas ${input.gasGwei} gwei is above MAX_GAS_GWEI ${maxGasGwei}`);
  if (!capOk) {
    reasons.push(
      `size $${input.sizeUsd.toFixed(2)} is over MAX_TRADE_USD $${maxTradeUsd.toFixed(2)} by $${overCapByUsd.toFixed(2)}`,
    );
  }
  if (allowlistBlocked) reasons.push('route is not allowlisted on FlashLiquidator');
  if (poolBlocked) reasons.push('pool depth is below $100,000');
  if (secondRpcBlocked) reasons.push('second RPC quote check did not match');
  if (!protocolFeeBonusMatches) reasons.push('protocol-fee-adjusted bonus mismatch');
  if (guard === null) reasons.push(`no m125 guard for attempt ${input.attemptId}`);
  const pass = reasons.length === 0 && netUsd > 0 && floor.ok;
  return {
    decision: pass ? 'PASS' : 'REFUSE',
    pass,
    sizeUsd: input.sizeUsd,
    gasGwei: input.gasGwei,
    netUsd,
    netValueUsd,
    costsUsd,
    edgeBps: netBps,
    quoteOutShortfallUsd,
    sourceReportedNetUsd: input.bonusAfterProtocolUsd - costsUsd,
    guard,
    reasons,
    minProfitOverGasUsd,
    floorRule: MIN_PROFIT_OVER_GAS_RULE,
    floorUsd: floor.floorUsd,
    floorOk: floor.ok,
    floorReason,
    requiredNetUsd,
    netBps,
    grossProfitUsd,
    profitBeforeGasUsd: netUsd + gasCostUsd,
    fixedCostsUsd,
    variableCostsUsd,
    floorBreakEvenSizeUsd,
    sizeBelowFloorSize,
    maxGasGweiForFloor,
    gasCapOk,
    gasCapBlocks: !gasCapOk,
    capOk,
    sizeOverCapBlocks: !capOk,
    overCapByUsd,
    allowlistBlocked,
    feeTierPenaltyBps,
    protocolFeeBonusMatches,
    lossUsd,
    lossShareOfFixedAndSlippage,
  };
}

function nonEmpty(value: string | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Writes one attempt record. A FAILED attempt with no audit cause or no change
 * record is refused before the attempt file or the audit chain is touched.
 */
export function writeAttempt(input: AttemptInput, options: WriteAttemptOptions = {}): AttemptRecord {
  const outcome = attemptOutcome(input.netUsd);
  let audit: FailedAttemptAudit | undefined;
  if (outcome === 'FAILED') {
    const cause = nonEmpty(input.audit?.cause);
    const change = nonEmpty(input.audit?.change);
    if (cause === '' || change === '') {
      throw new Error(
        `attempt ${input.id} is FAILED at net ${input.netUsd} USD: an audit cause and a code or policy change are required`,
      );
    }
    audit = { cause, change };
  }

  const now = options.now ?? new Date();
  const expectedNetUsd = expectedNetUsdFromAttempt(input);
  const record: AttemptRecord = {
    ...input,
    expectedNetUsd,
    outcome,
    quoteTimeLosAngeles: losAngelesTime(input.quoteTime),
    recordedAt: now.toISOString(),
    recordedAtLosAngeles: losAngelesTime(now),
  };
  if (outcome === 'FAILED' && audit !== undefined) record.audit = audit;
  else delete record.audit;
  const file = options.file ?? ATTEMPTS_PATH;
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(record)}\n`);
  // One profit ledger row per attempt (m339): chain, route, size, expected net,
  // fees, gas, actual net and PT time. Failed attempts still carry their audit.
  const profitFile = options.profitFile ?? (options.file === undefined ? PROFIT_TRACK_PATH : `${options.file}.profit.jsonl`);
  mkdirSync(dirname(profitFile), { recursive: true });
  appendFileSync(profitFile, `${JSON.stringify(profitRowFromAttempt(record))}\n`);

  const auditEvent = options.audit ?? ((event: Record<string, unknown>) => appendAudit(event, options.auditFile));
  auditEvent({ event: 'attempt', ...record });
  if (outcome === 'FAILED' && audit !== undefined) {
    auditEvent({
      event: 'attempt-audit',
      id: record.id,
      route: record.route,
      cause: audit.cause,
      change: audit.change,
    });
  }
  return record;
}
