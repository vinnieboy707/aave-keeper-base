// PURPOSE: Operator script that runs audit seal for aave-keeper-base.
/**
 * Seals an audit log that predates the hash chain.
 *
 *   npm run audit:seal
 *
 * It never edits or deletes the old lines. The file is renamed to a timestamped
 * sibling, its SHA-256 is written as the first line of a new chain, and the
 * chain continues from there — so the old bytes stay verifiable by digest and
 * the new trail is linked from line one.
 */
import { sealLegacyAudit } from '../src/policy.js';

const file = process.env.AUDIT_LOG ?? 'logs/audit.jsonl';
const sealed = sealLegacyAudit(file);

if (sealed === undefined) {
  console.log(`nothing to seal: ${file} is missing, empty, or already hash-chained`);
} else {
  console.log(`sealed ${sealed.lines} legacy line(s) into ${sealed.moved}`);
  console.log(`sha256 of the sealed file: ${sealed.digest}`);
  console.log(`new chain started at ${file}, first line anchored to that digest`);
}
