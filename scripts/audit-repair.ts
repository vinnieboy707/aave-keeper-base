// PURPOSE: Operator script that seals a broken audit chain whole and starts a new anchored chain.
/**
 * Repairs a broken audit chain without deleting or editing a single old byte.
 *
 *   npm run audit:repair
 *
 * A healthy chain is left untouched. A broken chain is renamed to a timestamped
 * sibling, its exact SHA-256 is written as the first line of a new chain, and
 * the broken reason is recorded in that line. Exit 0 means the chain verifies
 * end to end after the run.
 */
import { repairAuditChain, verifyAuditChain } from '../src/policy.js';

const file = process.env.AUDIT_LOG ?? 'logs/audit.jsonl';
const repaired = repairAuditChain(file);

if (repaired === undefined) {
  const check = verifyAuditChain(file);
  if (!check.ok) {
    console.error(`audit chain still BROKEN: ${file}, ${check.lines} line(s) — ${check.reason}`);
    process.exitCode = 1;
  } else {
    console.log(`nothing to repair: ${file} verifies (${check.lines} line(s), hash-linked)`);
  }
} else {
  console.log(`sealed broken chain: ${repaired.lines} line(s) moved to ${repaired.moved}`);
  console.log(`sha256 of the sealed file: ${repaired.digest}`);
  console.log(`broken reason: ${repaired.reason}`);
  console.log(`new chain started at ${file}, first line anchored to that digest`);
  const check = verifyAuditChain(file);
  if (!check.ok) {
    console.error(`audit chain BROKEN after repair: ${check.reason}`);
    process.exitCode = 1;
  } else {
    console.log(`audit chain OK after repair: ${file}, ${check.lines} line(s), hash-linked`);
  }
}
