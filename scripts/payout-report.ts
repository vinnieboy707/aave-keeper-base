// PURPOSE: Operator script that runs payout report for aave-keeper-base.
/**
 * Payout report (m377).
 *
 *   npm run payout:report
 *   npm run payout:report -- --ledger state/payout-ledger.jsonl --json
 *
 * Reads the payout ledger from state/payout-ledger.jsonl and prints each row:
 * asset, fee, tx hash, owner wallet balance before and after, and the profit
 * that the balance reads proved arrived. A missing ledger prints zero rows,
 * never a proven profit. A bad row exits 1 with its line and reason.
 * Read-only: signs nothing, sends nothing, writes nothing.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { losAngelesTime } from '../src/clock.js';
import { formatPayoutReport, readPayoutRows } from '../src/payout-report.js';

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

const json = process.argv.includes('--json');
const ledgerArg = arg('--ledger');
const path = resolve(ledgerArg ?? 'state/payout-ledger.jsonl');
const readAtLosAngeles = losAngelesTime(new Date());

let rows;
try {
  rows = readPayoutRows(path);
} catch (error) {
  console.error(`payout report FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

if (json) {
  console.log(
    JSON.stringify(
      { ledger: path, exists: existsSync(path), readAtLosAngeles, rows },
      null,
      2,
    ),
  );
} else {
  console.log(`source          ${path}${existsSync(path) ? '' : ' (no payout ledger file yet)'}`);
  console.log(formatPayoutReport(rows, readAtLosAngeles));
}
