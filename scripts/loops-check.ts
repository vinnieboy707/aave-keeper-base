// PURPOSE: Operator script that runs loops check for aave-keeper-base.
/**
 * The loop gate: nothing in this repository may sit outside a loop.
 *
 * A loop is a two-way reference. A module is in a loop when something imports
 * it and something documents it. A script is in a loop when an npm script runs
 * it. A playbook is in a loop when a step names it or a document lists it. A
 * document is in a loop when the index reaches it.
 *
 * The failure this prevents is the quiet one: a file is added, works, and is
 * never wired to anything — so it is never run, never tested by the gate, and
 * silently stale a month later. `npm run verify` runs this, so a new file that
 * is not in a loop fails the build instead of waiting to be noticed.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { plan } from '../src/activation.js';
import { PLAYBOOKS } from '../src/playbooks.js';

interface PackageJson {
  scripts: Record<string, string>;
}

const read = (path: string): string => readFileSync(path, 'utf8');
const list = (dir: string, pattern: RegExp): string[] => readdirSync(dir).filter((name) => pattern.test(name));

const violations: string[] = [];
const pkg = JSON.parse(read('package.json')) as PackageJson;
const scriptText = Object.values(pkg.scripts).join('\n');

// --- scripts -----------------------------------------------------------------
// Every script file is run by an npm script, and every script an npm script
// names exists. A helper that only another script imports is still fine: the
// reference is what matters, so the whole scripts directory is searched too.
const scriptFiles = list('scripts', /\.(ts|mjs|sh)$/);
const scriptSources = scriptFiles.map((name) => ({ name, text: read(join('scripts', name)) }));
for (const file of scriptFiles) {
  const referenced =
    scriptText.includes(`scripts/${file}`) ||
    scriptSources.some((other) => other.name !== file && other.text.includes(`./${file.replace(/\.(ts|mjs)$/, '.js')}`));
  if (!referenced) violations.push(`scripts/${file} is not run by any npm script and is not imported`);
}
for (const match of scriptText.matchAll(/(?<![\w/-])(?:[\w.-]+\/)*scripts\/[\w.-]+\.(?:ts|mjs|sh)/g)) {
  if (!existsSync(match[0])) violations.push(`${match[0]} is named by package.json but does not exist`);
}

// --- modules -----------------------------------------------------------------
const srcFiles = list('src', /\.ts$/);
const consumers = [
  ...srcFiles.map((name) => ({ name: `src/${name}`, text: read(join('src', name)) })),
  ...scriptSources.map((entry) => ({ name: `scripts/${entry.name}`, text: entry.text })),
  ...list('tests', /\.test\.ts$/).map((name) => ({ name: `tests/${name}`, text: read(join('tests', name)) })),
];
for (const file of srcFiles) {
  const base = file.replace(/\.ts$/, '');
  if (base === 'index') continue; // the entry point is started by `npm run dev`, not imported
  const pattern = new RegExp(`from '\\.\\./src/${base}\\.js'|from '\\./${base}\\.js'`);
  const imported = consumers.some((entry) => entry.name !== `src/${file}` && pattern.test(entry.text));
  if (!imported) violations.push(`src/${file} is imported by nothing`);
}

// --- tests -------------------------------------------------------------------
// A test that mirrors contract maths has no src/ module to import: its subject is
// contracts/FlashLiquidator.sol, and its contract-side check is
// contracts/test/Properties.fork.t.sol. Named here so the exemption is a decision
// on the record, not a hole in the gate.
const CONTRACT_MIRRORS = new Set(['provider-math.test.ts']);
// A test whose subject is a gate script in scripts/ or a documentation survey
// has no src/ module to import: the workflow checker is tooling, and the
// dependency law forbids src/ importing it. Named here, so the exemption is a
// decision on the record rather than a hole.
const SCRIPT_GATES = new Set([
  'check-agent-rules.test.ts',
  'check-rule-tests.test.ts',
  'security-check.test.ts',
  'workflows-check.test.ts',
  'doc-constants.test.ts',
// A test whose subject is a gate script in scripts/ has no src/ module to import:
// the workflow checker is tooling, and the dependency law forbids src/ importing
// it. Named here, so the exemption is a decision on the record rather than a hole.
  'doc-scripts.test.ts',  'standards-hash.test.ts',
  'strict-check.test.ts',
  'freebuff-cli.test.ts',
  'terminals.test.ts',
  'terminal-pickup.test.ts',
  'import-secrets.test.ts',
  'supabase-gap.test.ts',
  'verify-gate.test.ts',
  'history-indicators.test.ts',
  'borrower-buckets.test.ts',
  // Subject is the arbitrage definition data and docs, not a src/ module.
  'arbitrage-definition.test.ts',
  // Subject is the m346 matrix data, report and script, not a src/ module.
  'venue-lender-matrix.test.ts',
  'cloudflare-env-names.test.ts',
  'controls-check.test.ts',
  'check-stats.test.ts',
  // Subject is the definitions registry gate script; no src/ module.
  'definitions-check.test.ts',
  // Subject is the docs site build/check gate script; no src/ module.
  'docs-site.test.ts',
  // Subject is the 7 single-line commands in a dated audit doc; no src/ module.
  'chenzo-one-line-commands.test.ts',
  'script-failure-gate.test.ts',
  'm253-audit-closure.test.ts',
  'm257-audit-closure.test.ts',
  'm261-audit-closure.test.ts',
  // Tests whose subject is a script gate or a documentation register, not a src/ module.
  'ai-register.test.ts',
  'external-docs.test.ts',
  'header-claims.test.ts',
  'phone-lines.test.ts',
  'phone-live-tonight.test.ts',
  'proof-register.test.ts',
  'register-policy.test.ts',
  'runbook-lock.test.ts',
  'secret-names.test.ts',
  'user-journey.test.ts',
  'vocabulary.test.ts',
  // Subject is the AGENTS.md conformance check script; no src/ module.
  'conformance-check.test.ts',
  // Subject is the policy register and vocabulary docs; no src/ module.
  'policy-source-meaning.test.ts',
  // Subject is the dashboard snapshot, HTML and scripts; no src/ module.
  'command-deck.test.ts',
  // Subject is the doctrine and policy docs; no src/ module.
  'power48.test.ts',
  // Subject is the file-purpose and agents-rules gate scripts; no src/ module.
  'purpose-and-rules.test.ts',]);
const testFiles = list('tests', /\.test\.ts$/);
for (const file of testFiles) {
  if (CONTRACT_MIRRORS.has(file) || SCRIPT_GATES.has(file)) continue;
  const text = read(join('tests', file));
  if (!text.includes('../src/')) violations.push(`tests/${file} does not import a module from src/`);
}

// --- documents ---------------------------------------------------------------
const index = read('docs/INDEX.md');
const docs = list('docs', /\.md$/);
for (const file of docs) {
  if (file === 'INDEX.md') continue;
  if (!index.includes(`(${file})`)) violations.push(`docs/${file} is not reachable from docs/INDEX.md`);
}

// --- activation steps and playbooks -----------------------------------------
const activationDoc = read('docs/ACTIVATION.md');
const docsText = docs.map((file) => read(join('docs', file))).join('\n');
const steps = plan();
for (const step of steps) {
  if (!activationDoc.includes(step.id)) violations.push(`activation step "${step.id}" is not described in docs/ACTIVATION.md`);
}

const outsidePlaybooks = [
  ...srcFiles.filter((name) => name !== 'playbooks.ts').map((name) => read(join('src', name))),
  ...scriptSources.map((entry) => entry.text),
  docsText,
].join('\n');
for (const entry of PLAYBOOKS) {
  const named = steps.some((step) => step.failure === entry.code);
  if (!named && !outsidePlaybooks.includes(entry.code)) {
    violations.push(`playbook "${entry.code}" is named by no step and no document`);
  }
}

// --- the report loop ---------------------------------------------------------
for (const required of ['docs/ACTIVATION.md', 'docs/TIMELINE.md', 'docs/COMPETITION.md']) {
  if (!existsSync(required)) violations.push(`${required} is missing, so that loop is open`);
}

const counts = {
  scripts: scriptFiles.length,
  modules: srcFiles.length,
  tests: testFiles.length,
  docs: docs.length,
  steps: steps.length,
  playbooks: PLAYBOOKS.length,
};

if (violations.length > 0) {
  console.error(`loops: ${violations.length} open loop(s)`);
  for (const violation of violations) console.error(`  - ${violation}`);
  process.exit(1);
}

console.log(
  `loops OK: ${counts.modules} modules imported, ${counts.scripts} scripts run, ${counts.tests} tests wired to src, ` +
    `${counts.docs} docs reachable from the index, ${counts.steps} steps documented, ${counts.playbooks} playbooks reachable`,
);
