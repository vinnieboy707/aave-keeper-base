// PURPOSE: Operator script that runs ledger verify for aave-keeper-base.
/**
 * Reads the books and proves they are the ones that were written.
 *
 *   npm run ledger:verify
 *
 * Three questions, in the order that matters:
 *
 *   1. Is the file intact? Every line's hash is recomputed against `seq`, `ts`,
 *      `prev` and the body, so an edited, deleted or reordered line is named by
 *      line number rather than hidden.
 *   2. Is the order right? Every outcome or void must close an intent that was
 *      already written, exactly once.
 *   3. What do the books say the keeper holds, per currency?
 *
 * It does not talk to the chain. `npm run reconcile` is the command that does,
 * because a ledger can be internally perfect and still disagree with reality.
 */
import {
  CUSTODY_ACCOUNT,
  INCOME_ACCOUNT,
  LEDGER_PATH,
  ledgerBalances,
  verifyLedger,
} from '../src/ledger.js';

const check = verifyLedger();

if (!check.ok) {
  console.error(`ledger BROKEN at ${LEDGER_PATH}: ${check.reason ?? 'unknown'}`);
  console.error('The file is append-only evidence. Do not edit it to make this pass:');
  console.error('restore the last known-good copy and record the event in docs/INCIDENTS.md.');
  process.exitCode = 1;
} else if (check.missing) {
  console.log(`ledger: ${LEDGER_PATH} does not exist yet, so there is nothing to verify.`);
  console.log('Open the books against the live balance with `npm run ledger:open`.');
} else {
  console.log(`ledger OK: ${check.lines} lines, hash chain intact, every outcome closes an intent it followed`);
  const balances = ledgerBalances();
  const rows = [...balances.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  if (rows.length === 0) {
    console.log('  (no posted movements yet)');
  } else {
    console.log('  posted balances (debits positive, base units):');
    for (const [key, amount] of rows) {
      const [account, currency] = key.split('|');
      const label = account === CUSTODY_ACCOUNT || account?.startsWith(`${CUSTODY_ACCOUNT}:`) ? 'keeper' : (account ?? '?');
      console.log(`    ${label.padEnd(22)} ${(currency ?? '?').padEnd(8)} ${amount.toString()}`);
    }
    console.log(`  revenue posted to ${INCOME_ACCOUNT} is negative by construction: it is the credit side of the keeper's debit.`);
  }
}
