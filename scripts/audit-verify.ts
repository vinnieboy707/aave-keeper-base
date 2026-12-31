// PURPOSE: Operator script that runs audit verify for aave-keeper-base.
/**
 * Verifies the hash-chained audit trail.
 *
 *   npm run audit:verify               report what is there; a missing log is empty
 *   npm run audit:verify -- --require  a missing log is a failure
 *
 * Exit 0 means every line present links to the one before it and no field was
 * changed after it was written. A missing file (and a file with no line at all)
 * says nothing about the chain, so without `--require` both are reported as
 * empty and exit 0: a fresh checkout has nothing to prove yet. With `--require`
 * either state is a failure, because on a host that should have a trail it means
 * the evidence is gone — the review loop and the activation ramp use that form.
 *
 * Exit 1 names the first line that broke or the missing file, which is the only
 * actionable fact: everything from there on is unproven. Exit 2 is a caller
 * mistake, not a verdict.
 */
import { verifyAuditChain } from '../src/policy.js';

const args = process.argv.slice(2);
const unknown = args.filter((arg) => arg !== '--require');

if (unknown.length > 0) {
  console.error(`audit:verify: unknown argument ${unknown[0]} (only --require is understood)`);
  process.exitCode = 2;
} else {
  const file = process.env.AUDIT_LOG ?? 'logs/audit.jsonl';
  const result = verifyAuditChain(file);

  if (!result.ok) {
    console.error(`audit chain BROKEN: ${file}, ${result.lines} line(s) read — ${result.reason}`);
    console.error('Treat every line from that point on as unproven. Do not delete the file to make this pass.');
    process.exitCode = 1;
  } else if (result.missing) {
    if (args.includes('--require')) {
      console.error(`audit chain MISSING: ${file}, no audit log at that path — there is no trail to verify`);
      console.error('The keeper writes the first line on its first decision. Find out where the log went before deleting anything.');
      process.exitCode = 1;
    } else {
      console.log(`audit chain EMPTY: ${file}, no log yet — nothing to verify (pass --require on a host that should have one)`);
    }
  } else if (result.lines === 0 && args.includes('--require')) {
    console.error(`audit chain EMPTY: ${file}, no audit line — the file exists but nothing has been written to it (truncated, or never appended)`);
    console.error('A required trail with no line proves nothing. Find the file that had the lines before deleting anything.');
    process.exitCode = 1;
  } else {
    console.log(`audit chain OK: ${file}, ${result.lines} line(s), hash-linked`);
  }
}
