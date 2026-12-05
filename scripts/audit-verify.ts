/**
 * Verifies the hash-chained audit trail.
 *
 *   npm run audit:verify
 *
 * Exit 0 means every line links to the one before it and no field was changed
 * after it was written. Exit 1 names the first line that broke, which is the
 * only actionable fact: everything from there on is unproven.
 */
import { verifyAuditChain } from '../src/policy.js';

const file = process.env.AUDIT_LOG ?? 'logs/audit.jsonl';
const result = verifyAuditChain(file);

if (result.ok) {
  console.log(`audit chain OK: ${file}, ${result.lines} line(s), hash-linked`);
} else {
  console.error(`audit chain BROKEN: ${file}, ${result.lines} line(s) read — ${result.reason}`);
  console.error('Treat every line from that point on as unproven. Do not delete the file to make this pass.');
  process.exitCode = 1;
}
