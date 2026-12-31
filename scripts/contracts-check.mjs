#!/usr/bin/env node
// PURPOSE: Operator script that runs contracts check for aave-keeper-base.
/**
 * One canonical contract.
 *
 * Two files that both plausibly deploy is how the wrong one gets audited: a
 * second FlashLiquidator at another path, a "cleaned up" copy beside the real one,
 * an earlier attempt someone kept. Each reads as a candidate to anyone who has not
 * read this file. So the tree allows exactly three kinds of `.sol` file:
 *
 *   1. the canonical contract, at the path the build compiles and the deploy
 *      script reads its artifact from;
 *   2. test doubles under `contracts/test/` — mocks and fork checks, never
 *      deployed;
 *   3. quarantined attempts under `incomplete-contract-pieces/`, reference only,
 *      each carrying a header that says it is not the canonical contract;
 *   4. the adversarial suites under `tests-audit/`, which attack the canonical
 *      contract and never ship.
 *
 * Anything else fails here, naming the file and the canonical path.
 *
 *   node scripts/contracts-check.mjs
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const CANONICAL = 'contracts/FlashLiquidator.sol';
const UNIVERSAL = 'contracts/UniversalExecutor.sol';
const TEST_DOUBLES = 'contracts/test';
const QUARANTINE = 'incomplete-contract-pieces';
const AUDIT_SUITE = 'tests-audit';
const HEADER_MARK = 'NOT THE CANONICAL CONTRACT';
/** What `npm run compile:contract` writes, and what scripts/deploy.ts reads. */
const ARTIFACT = 'contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator';

// Generated or vendored trees: nothing of ours belongs in them.
const SKIP = new Set(['node_modules', '.git', 'dist', 'logs', 'state', 'build', 'out', 'cache']);

/** Every `.sol` file in the tree, relative to the root. */
function solidityFiles(dir) {
  const found = [];
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const rel = dir === '.' ? entry.name : `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (SKIP.has(entry.name)) continue;
      found.push(...solidityFiles(rel));
    } else if (entry.name.endsWith('.sol')) {
      found.push(rel);
    }
  }
  return found;
}

const failures = [];
const fail = (message) => failures.push(message);
const read = (file) => readFileSync(join(ROOT, file), 'utf8');

const files = solidityFiles('.').sort();

if (!files.includes(CANONICAL)) {
  fail(`${CANONICAL} is missing: there is no canonical contract to deploy`);
}

const doubles = [];
const quarantined = [];
const auditSuites = [];
for (const file of files) {
  if (file === CANONICAL || file === UNIVERSAL) continue;
  if (file.startsWith(`${TEST_DOUBLES}/`)) {
    doubles.push(file);
    continue;
  }
  if (file.startsWith(`${QUARANTINE}/`)) {
    quarantined.push(file);
    continue;
  }
  if (file.startsWith(`${AUDIT_SUITE}/`)) {
    auditSuites.push(file);
    continue;
  }
  fail(
    `${file} is a contract outside the canonical path — move it to ${QUARANTINE}/ with a header, ` +
      `or make it a test double under ${TEST_DOUBLES}/`,
  );
}

// A quarantined file has to say so in its own text, not only in this script.
for (const file of quarantined) {
  if (!read(file).includes(HEADER_MARK)) {
    fail(`${file} has no "${HEADER_MARK}" header saying what it is and why it is not the canonical contract`);
  }
}

// The two pointers that decide what actually gets built and sent.
const pkg = JSON.parse(read('package.json'));
const compile = pkg.scripts?.['compile:contract'] ?? '';
if (!compile.includes(CANONICAL)) {
  fail(`package.json compile:contract does not name ${CANONICAL}: the build would compile something else`);
}
const deploy = read('scripts/deploy.ts');
if (!deploy.includes(ARTIFACT)) {
  fail(`scripts/deploy.ts does not read ${ARTIFACT}: the deploy would send a different artifact`);
}
if (!compile.includes(UNIVERSAL)) {
  fail(`package.json compile:contract does not name ${UNIVERSAL}: the universal executor would not be built`);
}

if (failures.length > 0) {
  console.error(`\n${failures.length} contract organization violation(s):`);
  for (const message of failures) console.error(`- ${message}`);
  console.error(`\nThe canonical contract is ${CANONICAL}. Everything else is reference only.`);
  process.exitCode = 1;
} else {
  console.log(
    `contracts OK: canonical ${CANONICAL} and ${UNIVERSAL}, ${doubles.length} test double(s), ` +
      `${quarantined.length} quarantined piece(s), ${auditSuites.length} audit suite file(s)`,
  );
}
