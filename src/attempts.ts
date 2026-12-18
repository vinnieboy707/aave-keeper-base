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
