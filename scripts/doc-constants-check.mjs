#!/usr/bin/env node
// PURPOSE: Operator script that runs doc constants check for aave-keeper-base.
/**
 * Doc constants: a number in a page and the number in the code are one fact.
 *
 *   npm run check:constants
 *
 * This repository has already shipped a page that said 2,500 USD while the policy
 * enforced 5,000,000, and pages that called a superseded contract live. Nothing
 * failed: the docs gate checks links and fences, the policy test checks one table,
 * and every other number was a copy with no owner. A reader relied on those
 * numbers, which makes a stale copy a money defect, not a typo.
 *
 * The register is `data/doc-claims.json`. Each row names one page, one claim, the
 * pattern that finds the documented value, and its source:
 *
 *   - `policy:<key>`  the value in `policy.json`, compared as a number;
 *   - `file:<path>`   the documented value must appear in that file, compared as
 *                     text (an address, a refusal code, a version floor).
 *
 * Two failures, both hard:
 *
 *   1. the documented value differs from its source — the page and the code have
 *      drifted apart;
 *   2. the pattern no longer matches its page — the claim was reworded or deleted,
 *      so nothing pins it any more and the row is a lie about coverage.
 *
 * Exit 0 prints one line with the counts. Exit 1 lists every drift by page and
 * claim. There is no write mode: the fix is a person deciding which side is right.
 */
import { existsSync, readFileSync } from 'node:fs';

const REGISTER = 'data/doc-claims.json';
const failures = [];
const fail = (message) => failures.push(message);

let register;
try {
  register = JSON.parse(readFileSync(REGISTER, 'utf8'));
} catch (err) {
  console.error(`cannot read ${REGISTER}: ${err.message}`);
  process.exit(2);
}

const claims = Array.isArray(register.claims) ? register.claims : [];
if (claims.length === 0) fail(`${REGISTER} holds no claims, so this check proves nothing`);

let policy;
try {
  policy = JSON.parse(readFileSync('policy.json', 'utf8'));
} catch (err) {
  fail(`policy.json cannot be read, so no policy claim can be checked: ${err.message}`);
  policy = {};
}

const fileCache = new Map();

/** The value a claim is compared against, as text. */
function sourceValue(source, claimId) {
  const separator = source.indexOf(':');
  if (separator < 1) {
    fail(`${REGISTER}: claim "${claimId}" has source "${source}", which has no kind`);
    return null;
  }
  const kind = source.slice(0, separator);
  const name = source.slice(separator + 1);

  if (kind === 'policy') {
    if (!Object.hasOwn(policy, name)) {
      fail(`${REGISTER}: claim "${claimId}" names policy.${name}, which policy.json does not declare`);
      return null;
    }
    return String(policy[name]);
  }

  if (kind === 'file') {
    if (!fileCache.has(name)) {
      if (!existsSync(name)) {
        fail(`${REGISTER}: claim "${claimId}" names ${name}, which does not exist`);
        return null;
      }
      fileCache.set(name, readFileSync(name, 'utf8'));
    }
    return fileCache.get(name);
  }

  fail(`${REGISTER}: claim "${claimId}" has source kind "${kind}"; use policy or file`);
  return null;
}

const documents = new Set();

for (const claim of claims) {
  const id = typeof claim.claim === 'string' ? claim.claim : '(unnamed)';
  if (typeof claim.doc !== 'string' || typeof claim.pattern !== 'string' || typeof claim.source !== 'string') {
    fail(`${REGISTER}: claim "${id}" needs doc, pattern and source`);
    continue;
  }
  documents.add(claim.doc);

  if (!existsSync(claim.doc)) {
    fail(`${claim.doc}: claim "${id}" names a page that does not exist`);
    continue;
  }

  const text = readFileSync(claim.doc, 'utf8');
  let match;
  try {
    match = new RegExp(claim.pattern, 'm').exec(text);
  } catch (err) {
    fail(`${claim.doc}: claim "${id}" has a pattern that does not compile: ${err.message}`);
    continue;
  }
  if (match === null) {
    fail(`${claim.doc}: claim "${id}" is not found by /${claim.pattern}/; the claim was reworded or removed, so nothing pins it`);
    continue;
  }

  const documented = (match[1] ?? '').trim();
  if (documented === '') {
    fail(`${claim.doc}: claim "${id}" captured no value; the pattern needs one group`);
    continue;
  }

  const expected = sourceValue(claim.source, id);
  if (expected === null) continue;

  const agrees = claim.source.startsWith('file:')
    ? expected.includes(documented)
    : Number(documented) === Number(expected) && Number.isFinite(Number(documented));

  if (!agrees) {
    fail(`${claim.doc}: claim "${id}" says ${documented}; ${claim.source} says ${claim.source.startsWith('file:') ? 'it holds a different value' : expected}`);
  }
}

if (failures.length > 0) {
  console.error(`\n${failures.length} doc constant violation(s):`);
  for (const message of failures) console.error(`- ${message}`);
  process.exitCode = 1;
} else {
  console.log(`constants OK: ${claims.length} claims in ${documents.size} documents agree with policy.json and the files they name`);
}
