// PURPOSE: Operator script that runs profit track check for aave-keeper-base.
/**
 * Profit tracking check (m339).
 *
 *   npm run check:profit-track
 *   tsx scripts/profit-track-check.ts --root <scratch copy> [--ledger <path>] [--profit <path>] [--audit <path>]
 *
 * Fails when:
 *   1. any attempt row in state/attempts.jsonl is incomplete (chain, route,
 *      size, expected net, fees, gas, actual net or PT time missing);
 *   2. any profit ledger row in state/profit-track.jsonl is incomplete;
 *   3. a failed attempt (actual net zero or below) has no audit line with a
 *      cause and a code or policy change in logs/audit.jsonl.
 *
 * A missing ledger prints 0 attempts and passes: no attempt has been recorded
 * yet, so nothing is called complete or failed. Exit 1 on any problem.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  attemptRowProblems,
  failedAttemptHasAudit,
  parseJsonLines,
  profitRowProblems,
  type AuditEventRow,
  type ProfitLedgerRow,
} from '../src/profit-track.js';

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

const root = arg('--root') === undefined ? process.cwd() : resolve(arg('--root') ?? '');
const ledgerPath = resolve(root, arg('--ledger') ?? 'state/attempts.jsonl');
const profitPath = resolve(root, arg('--profit') ?? 'state/profit-track.jsonl');
const auditPath = resolve(root, arg('--audit') ?? 'logs/audit.jsonl');

const problems: string[] = [];
const auditEvents: AuditEventRow[] = [];
if (existsSync(auditPath)) {
  const parsed = parseJsonLines(readFileSync(auditPath, 'utf8'));
  for (const line of parsed.badLines) problems.push(`audit line ${line} in ${auditPath} is not JSON`);
  auditEvents.push(...(parsed.rows as AuditEventRow[]));
}

let attemptCount = 0;
if (existsSync(ledgerPath)) {
  const parsed = parseJsonLines(readFileSync(ledgerPath, 'utf8'));
  for (const line of parsed.badLines) problems.push(`attempt line ${line} in ${ledgerPath} is not JSON`);
  for (const row of parsed.rows) {
    attemptCount += 1;
    const rowProblems = attemptRowProblems(row);
    for (const problem of rowProblems) problems.push(`attempt row ${problem}`);
    if (rowProblems.length > 0) continue;
    const id = String(row.id);
    const net = Number(row.netUsd);
    if (!failedAttemptHasAudit({ id, actualNetUsd: net }, auditEvents)) {
      problems.push(
        `attempt ${id}: failed attempt (actual net ${net} USD, zero or below) has no audit line with a cause and change in ${auditPath}`,
      );
    }
  }
}

let profitCount = 0;
if (existsSync(profitPath)) {
  const parsed = parseJsonLines(readFileSync(profitPath, 'utf8'));
  for (const line of parsed.badLines) problems.push(`profit line ${line} in ${profitPath} is not JSON`);
  for (const row of parsed.rows) {
    if (row.event === 'consolidation') continue;
    profitCount += 1;
    const rowProblems = profitRowProblems(row as Partial<ProfitLedgerRow>);
    for (const problem of rowProblems) problems.push(`profit row ${problem}`);
    if (rowProblems.length > 0) continue;
    const id = String(row.id);
    const net = Number(row.actualNetUsd);
    if (!failedAttemptHasAudit({ id, actualNetUsd: net }, auditEvents)) {
      problems.push(
        `profit row ${id}: failed attempt (actual net ${net} USD, zero or below) has no audit line with a cause and change in ${auditPath}`,
      );
    }
  }
}

if (problems.length > 0) {
  console.error(`profit-track FAILED: ${problems.length} problem(s) across ${attemptCount} attempt row(s) and ${profitCount} profit row(s)`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(
  `profit-track OK: ${attemptCount} attempt row(s), ${profitCount} profit row(s), 0 incomplete, every failed attempt has an audit line`,
);
