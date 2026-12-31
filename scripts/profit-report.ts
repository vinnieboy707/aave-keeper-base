// PURPOSE: Operator script that runs profit report for aave-keeper-base.
/**
 * Profit tracking report (m339).
 *
 *   npm run profit:report
 *   npm run profit:report -- --ledger state/profit-track.jsonl --json
 *
 * Reads the profit ledger (state/profit-track.jsonl, else state/attempts.jsonl
 * and builds the rows) and prints attempts, wins, losses, net and break-even
 * since the last consolidation marker. Read-only: it signs nothing and writes
 * no file. A missing ledger prints zero attempts, never a failed read.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { losAngelesTime } from '../src/clock.js';
import {
  parseJsonLines,
  profitRowFromAttempt,
  rowsSinceConsolidation,
  summarizeProfit,
  type AttemptProfitSource,
  type ProfitLedgerRow,
} from '../src/profit-track.js';

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : Number.NaN;
}

function attemptSourceFromRow(row: Record<string, unknown>): AttemptProfitSource {
  const source: AttemptProfitSource = {
    id: text(row.id),
    chain: num(row.chain),
    route: text(row.route),
    size: text(row.size),
    entryAmount: text(row.entryAmount),
    exitAmount: text(row.exitAmount),
    swapFeeUsd: num(row.swapFeeUsd),
    flashFeeUsd: num(row.flashFeeUsd),
    gasUsd: num(row.gasUsd),
    l1FeeUsd: num(row.l1FeeUsd),
    netUsd: num(row.netUsd),
    recordedAtLosAngeles: text(row.recordedAtLosAngeles),
  };
  if (typeof row.expectedNetUsd === 'number' && Number.isFinite(row.expectedNetUsd)) {
    source.expectedNetUsd = row.expectedNetUsd;
  }
  return source;
}

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

const json = process.argv.includes('--json');
const ledgerArg = arg('--ledger');
const profitPath = resolve(ledgerArg ?? 'state/profit-track.jsonl');
const attemptsPath = resolve('state/attempts.jsonl');

let source = '';
let rows: ProfitLedgerRow[] = [];

if (existsSync(profitPath)) {
  source = profitPath;
  const parsed = parseJsonLines(readFileSync(profitPath, 'utf8'));
  if (parsed.badLines.length > 0) {
    console.error(`profit report FAILED: ${profitPath} has unreadable line(s) ${parsed.badLines.join(', ')}`);
    process.exit(1);
  }
  rows = rowsSinceConsolidation(parsed.rows);
} else if (ledgerArg === undefined && existsSync(attemptsPath)) {
  source = attemptsPath;
  const parsed = parseJsonLines(readFileSync(attemptsPath, 'utf8'));
  if (parsed.badLines.length > 0) {
    console.error(`profit report FAILED: ${attemptsPath} has unreadable line(s) ${parsed.badLines.join(', ')}`);
    process.exit(1);
  }
  rows = parsed.rows
    .filter((row) => typeof row.id === 'string' && typeof row.recordedAtLosAngeles === 'string')
    .map((row) => profitRowFromAttempt(attemptSourceFromRow(row)));
} else {
  source = profitPath;
}

const summary = summarizeProfit(rows);
const readAtPt = losAngelesTime(new Date());

if (json) {
  console.log(JSON.stringify({ source, readAtPt, ...summary }, null, 2));
} else {
  console.log('profit report — read-only; nothing is signed or sent');
  console.log(`source          ${source}${existsSync(source) ? '' : ' (no ledger file yet)'}`);
  console.log(`attempts        ${summary.attempts}`);
  console.log(`wins            ${summary.wins}`);
  console.log(`losses          ${summary.losses}`);
  console.log(`net USD         ${summary.netUsd.toFixed(6)}`);
  console.log(
    summary.attempts === 0
      ? 'break-even      no attempts recorded yet'
      : summary.breakEven
        ? 'break-even      yes (net above zero since consolidation)'
        : `break-even      no, need ${summary.breakEvenUsd.toFixed(6)} USD to reach zero since consolidation`,
  );
  console.log(`read at         ${readAtPt}`);
}
