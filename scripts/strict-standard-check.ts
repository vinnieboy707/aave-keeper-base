// PURPOSE: Operator script that runs strict standard check for aave-keeper-base.
/**
 * Strict-standard gate (m339).
 *
 *   npm run check:strict-standard
 *   tsx scripts/strict-standard-check.ts --root <scratch copy>
 *
 * The strict standard is one place, named in the root AGENTS.md and in
 * docs/STRICT-STANDARD.md, run by one command `npm run verify:strict`. This
 * gate fails when:
 *   1. AGENTS.md does not name docs/STRICT-STANDARD.md, npm run verify:strict,
 *      data/env-canon.json, docs/KNOWN-ERRORS.md and scripts/profit-report.ts;
 *   2. docs/STRICT-STANDARD.md is missing or does not name the four parts;
 *   3. package.json has no verify:strict, or its steps are out of order or
 *      missing lint, strict typecheck, the three new checks, npm test, verify,
 *      check:stats, check:docs and check:strict-standard;
 *   4. docs/KNOWN-ERRORS.md is missing or has no rows.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const index = process.argv.indexOf('--root');
const root = index === -1 ? process.cwd() : resolve(process.argv[index + 1] ?? '');
const problems: string[] = [];
const read = (rel: string): string | undefined => {
  const full = join(root, rel);
  return existsSync(full) ? readFileSync(full, 'utf8') : undefined;
};

const agents = read('AGENTS.md');
const standard = read('docs/STRICT-STANDARD.md');
const pkgText = read('package.json');
const ledger = read('docs/KNOWN-ERRORS.md');

if (agents === undefined) problems.push('AGENTS.md is missing');
else {
  for (const token of ['docs/STRICT-STANDARD.md', 'npm run verify:strict', 'data/env-canon.json', 'docs/KNOWN-ERRORS.md', 'scripts/profit-report.ts', 'npm run check:complete']) {
    if (!agents.includes(token)) problems.push(`AGENTS.md does not name ${token}`);
  }
}
if (standard === undefined) problems.push('docs/STRICT-STANDARD.md is missing');
else {
  for (const token of ['env canon', 'KNOWN-ERRORS', 'profit', 'verify:strict']) {
    if (!standard.toLowerCase().includes(token.toLowerCase())) problems.push(`docs/STRICT-STANDARD.md does not name ${token}`);
  }
}
if (ledger === undefined) problems.push('docs/KNOWN-ERRORS.md is missing');
else if (!/^\| KE-\d+ \|/m.test(ledger)) problems.push('docs/KNOWN-ERRORS.md holds no KE rows');

const REQUIRED_STEPS = [
  'npm run lint',
  'npm run typecheck',
  'npm run check:env-canon',
  'npm run check:known-errors',
  'npm run check:complete',
  'npm run check:profit-track',
  'npm test',
  'npm run verify',
  'npm run check:stats',
  'npm run check:docs',
  'npm run check:strict-standard',
];
if (pkgText === undefined) problems.push('package.json is missing');
else {
  let scripts: Record<string, string> = {};
  try {
    scripts = (JSON.parse(pkgText) as { scripts?: Record<string, string> }).scripts ?? {};
  } catch (error) {
    problems.push(`package.json does not parse: ${error instanceof Error ? error.message : String(error)}`);
  }
  const chain = scripts['verify:strict'];
  if (typeof chain !== 'string' || chain.trim() === '') {
    problems.push('package.json has no verify:strict script');
  } else {
    const steps = chain.split('&&').map((part) => part.trim()).filter((part) => part !== '');
    let previous = -1;
    for (const step of REQUIRED_STEPS) {
      const at = steps.indexOf(step);
      if (at === -1) problems.push(`verify:strict does not run "${step}"`);
      else if (at < previous) problems.push(`verify:strict runs "${step}" out of order`);
      else previous = at;
    }
  }
  for (const name of ['check:env-canon', 'check:known-errors', 'check:complete', 'check:profit-track', 'check:strict-standard']) {
    if (typeof scripts[name] !== 'string') problems.push(`package.json has no ${name} script`);
  }
  const verify = scripts.verify ?? '';
  for (const name of ['check:env-canon', 'check:known-errors', 'check:complete', 'check:profit-track', 'check:strict-standard']) {
    if (!verify.includes(`npm run ${name}`)) problems.push(`verify chain does not run ${name}`);
  }
}

if (problems.length > 0) {
  console.error(`strict-standard FAILED: ${problems.length} problem(s)`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(
  `strict-standard OK: AGENTS.md and docs/STRICT-STANDARD.md name the standard, verify:strict runs ${REQUIRED_STEPS.length} steps in order, ` +
    'the four new checks are wired into verify, and docs/KNOWN-ERRORS.md carries rows',
);

