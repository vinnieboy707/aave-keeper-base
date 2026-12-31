// PURPOSE: Profit tracking (m339): one ledger row per attempt with chain, route, size,.
/**
 * Profit tracking (m339): one ledger row per attempt with chain, route, size,
 * expected net, fees, gas, actual net and Pacific time, plus the failed-attempt
 * audit rule.
 *
 * A row is WIN when actual net is above zero and LOSS when it is zero or below.
 * A LOSS with no audit line (the attempt-audit record with its cause and code
 * or policy change) is an error. The report gives attempts, wins, losses, net
 * and break-even since consolidation; break-even is the amount still needed to
 * reach zero when net is not above zero.
 */
export interface ProfitLedgerRow {
  id: string;
  chain: number;
  route: string;
  size: string;
  expectedNetUsd: number;
  feesUsd: number;
  gasUsd: number;
  actualNetUsd: number;
  outcome: 'WIN' | 'LOSS';
  ptTime: string;
}

/** The fields an attempt record must carry to make one profit row. */
export interface AttemptProfitSource {
  id: string;
  chain: number;
  route: string;
  size: string;
  entryAmount: string;
  exitAmount: string;
  swapFeeUsd: number;
  flashFeeUsd: number;
  gasUsd: number;
  l1FeeUsd: number;
  netUsd: number;
  recordedAtLosAngeles: string;
  expectedNetUsd?: number;
}

export const PROFIT_TRACK_PATH = 'state/profit-track.jsonl';

const PT_TIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} (AM|PM) (PST|PDT)$/;

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/** Expected net from the quote: exit minus entry minus every fee and gas cost. */
export type ExpectedNetSource = Pick<
  AttemptProfitSource,
  'entryAmount' | 'exitAmount' | 'swapFeeUsd' | 'flashFeeUsd' | 'gasUsd' | 'l1FeeUsd' | 'expectedNetUsd'
>;

export function expectedNetUsdFromAttempt(attempt: ExpectedNetSource): number {
  if (finite(attempt.expectedNetUsd)) return round6(attempt.expectedNetUsd);
  const entry = Number(attempt.entryAmount);
  const exit = Number(attempt.exitAmount);
  if (!Number.isFinite(entry) || !Number.isFinite(exit)) return Number.NaN;
  return round6(
    exit - entry - attempt.swapFeeUsd - attempt.flashFeeUsd - attempt.gasUsd - attempt.l1FeeUsd,
  );
}

/** One profit ledger row from one attempt record. */
export function profitRowFromAttempt(attempt: AttemptProfitSource): ProfitLedgerRow {
  const actualNetUsd = attempt.netUsd;
  return {
    id: attempt.id,
    chain: attempt.chain,
    route: attempt.route,
    size: attempt.size,
    expectedNetUsd: expectedNetUsdFromAttempt(attempt),
    feesUsd: round6(attempt.swapFeeUsd + attempt.flashFeeUsd),
    gasUsd: round6(attempt.gasUsd + attempt.l1FeeUsd),
    actualNetUsd,
    outcome: actualNetUsd > 0 ? 'WIN' : 'LOSS',
    ptTime: attempt.recordedAtLosAngeles,
  };
}

/** Problems in one profit row; an empty list means complete. */
export function profitRowProblems(row: Partial<ProfitLedgerRow>): string[] {
  const problems: string[] = [];
  const label = typeof row.id === 'string' && row.id !== '' ? row.id : '(no id)';
  const fail = (message: string): void => {
    problems.push(`${label}: ${message}`);
  };
  if (typeof row.id !== 'string' || row.id.trim() === '') fail('missing id');
  if (typeof row.chain !== 'number' || !Number.isInteger(row.chain) || row.chain <= 0) fail('missing chain');
  if (typeof row.route !== 'string' || row.route.trim() === '') fail('missing route');
  if (typeof row.size !== 'string' || row.size.trim() === '') fail('missing size');
  if (!finite(row.expectedNetUsd)) fail('missing expected net');
  if (!finite(row.feesUsd) || row.feesUsd < 0) fail('missing fees');
  if (!finite(row.gasUsd) || row.gasUsd < 0) fail('missing gas');
  if (!finite(row.actualNetUsd)) fail('missing actual net');
  if (typeof row.ptTime !== 'string' || !PT_TIME.test(row.ptTime)) fail('missing PT time');
  const expectedOutcome = finite(row.actualNetUsd) && row.actualNetUsd > 0 ? 'WIN' : 'LOSS';
  if (row.outcome !== expectedOutcome) {
    fail(`outcome ${String(row.outcome)} does not match actual net (${expectedOutcome})`);
  }
  return problems;
}

/** Problems in one attempt ledger row: all profit fields must be present. */
export function attemptRowProblems(row: Partial<AttemptProfitSource> & { recordedAtLosAngeles?: string; quoteTimeLosAngeles?: string; outcome?: string }): string[] {
  const problems: string[] = [];
  const label = typeof row.id === 'string' && row.id !== '' ? row.id : '(no id)';
  const fail = (message: string): void => {
    problems.push(`${label}: ${message}`);
  };
  if (typeof row.id !== 'string' || row.id.trim() === '') fail('missing id');
  if (typeof row.chain !== 'number' || !Number.isInteger(row.chain) || row.chain <= 0) fail('missing chain');
  if (typeof row.route !== 'string' || row.route.trim() === '') fail('missing route');
  if (typeof row.size !== 'string' || row.size.trim() === '') fail('missing size');
  if (!finite(row.expectedNetUsd)) fail('missing expected net');
  if (!finite(row.swapFeeUsd) || row.swapFeeUsd < 0) fail('missing swap fee');
  if (!finite(row.flashFeeUsd) || row.flashFeeUsd < 0) fail('missing flash fee');
  if (!finite(row.gasUsd) || row.gasUsd < 0) fail('missing gas');
  if (!finite(row.l1FeeUsd) || row.l1FeeUsd < 0) fail('missing L1 fee');
  if (!finite(row.netUsd)) fail('missing actual net');
  if (typeof row.recordedAtLosAngeles !== 'string' || !PT_TIME.test(row.recordedAtLosAngeles)) fail('missing PT time');
  if (typeof row.quoteTimeLosAngeles !== 'string' || !PT_TIME.test(row.quoteTimeLosAngeles)) fail('missing quote PT time');
  const expectedOutcome = finite(row.netUsd) && row.netUsd > 0 ? 'SUCCESS' : 'FAILED';
  if (row.outcome !== expectedOutcome) fail(`outcome ${String(row.outcome)} does not match actual net (${expectedOutcome})`);
  return problems;
}

/** An audit event row as found in logs/audit.jsonl. */
export interface AuditEventRow {
  event?: unknown;
  id?: unknown;
  cause?: unknown;
  change?: unknown;
  audit?: { cause?: unknown; change?: unknown };
}

/**
 * True when a failed attempt (net zero or below) has an audit line with a cause
 * and a code or policy change: either an `attempt-audit` line or an `attempt`
 * line carrying its audit object, matched by attempt id.
 */
export function failedAttemptHasAudit(
  attempt: { id: string; actualNetUsd: number },
  auditEvents: readonly AuditEventRow[],
): boolean {
  if (!(attempt.actualNetUsd <= 0)) return true;
  const text = (value: unknown): boolean => typeof value === 'string' && value.trim() !== '';
  return auditEvents.some((event) => {
    if (event.id !== attempt.id) return false;
    if (event.event === 'attempt-audit') return text(event.cause) && text(event.change);
    if (event.event === 'attempt') {
      return event.audit !== undefined && text(event.audit.cause) && text(event.audit.change);
    }
    return false;
  });
}

export interface ProfitSummary {
  attempts: number;
  wins: number;
  losses: number;
  netUsd: number;
  breakEvenUsd: number;
  breakEven: boolean;
}

/** Attempts, wins, losses, net and break-even for the rows since consolidation. */
export function summarizeProfit(rows: readonly ProfitLedgerRow[]): ProfitSummary {
  let wins = 0;
  let losses = 0;
  let net = 0;
  for (const row of rows) {
    if (row.actualNetUsd > 0) wins += 1;
    else losses += 1;
    net += row.actualNetUsd;
  }
  const netUsd = round6(net);
  return {
    attempts: rows.length,
    wins,
    losses,
    netUsd,
    breakEvenUsd: netUsd > 0 ? 0 : round6(Math.abs(netUsd)),
    breakEven: netUsd > 0,
  };
}

/** Parse JSON lines, naming bad line numbers instead of dropping them silently. */
export function parseJsonLines(text: string): { rows: Record<string, unknown>[]; badLines: number[] } {
  const rows: Record<string, unknown>[] = [];
  const badLines: number[] = [];
  const lines = text.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const line = (lines[index] ?? '').trim();
    if (line === '') continue;
    try {
      const parsed: unknown = JSON.parse(line);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        rows.push(parsed as Record<string, unknown>);
      } else {
        badLines.push(index + 1);
      }
    } catch (err) {
      badLines.push(index + 1);
    }
  }
  return { rows, badLines };
}

/**
 * Rows after the last consolidation marker in a profit ledger. A marker is a
 * line `{"event":"consolidation", ...}`; without one every row counts.
 */
export function rowsSinceConsolidation(rawLines: readonly Record<string, unknown>[]): ProfitLedgerRow[] {
  let start = 0;
  rawLines.forEach((line, index) => {
    if (line.event === 'consolidation') start = index + 1;
  });
  return rawLines.slice(start).filter((line): line is Record<string, unknown> & ProfitLedgerRow => {
    return line.event === undefined && typeof line.id === 'string';
  });
}
