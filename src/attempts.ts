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
  'outcome' | 'quoteTimeLosAngeles' | 'recordedAt' | 'recordedAtLosAngeles'
> & {
  /** Ignored: the writer computes the outcome from netUsd. */
  outcome?: AttemptOutcome;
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
      'reconcile net with the quote-out shortfall and bonus, and refuse when net is below the 30 bps floor or gas is above the 0.05 gwei cap',
  },
  'mainnet:wstETH/WETH_0.01%': {
    attemptId: 'm111-c02',
    code: 'G-C02',
    routeId: 'mainnet:wstETH/WETH_0.01%',
    requirement:
      'include the protocol-fee-adjusted bonus and quote-out shortfall in net, and block when the 20% protocol fee leaves net <= 0 or below the 30 bps floor',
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
      'compute the max gas gwei that can clear the 30 bps floor at this size and refuse when current gas is above it',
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
      'record floorGapBps and refuse when the 20% protocol fee leaves the edge below the 30 bps floor',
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
      `cap-bound: quote clears ${minEdgeBps} bps floor but size $${input.sizeUsd.toFixed(2)} is above MAX_TRADE_USD $${maxTradeUsd.toFixed(2)} by $${overCapByUsd.toFixed(2)}; no send`,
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
  const record: AttemptRecord = {
    ...input,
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
