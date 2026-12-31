#!/usr/bin/env node
// PURPOSE: Operator script that runs layout check for aave-keeper-base.
/**
 * Repository organization gate.
 *
 *   node scripts/layout-check.mjs          verify
 *   node scripts/layout-check.mjs --write  regenerate the README module map
 *
 * Organization rots silently: a doc nobody links, a script nobody can run, a
 * package.json entry pointing at a file that was renamed. Each rule below turns
 * one of those into a failed build.
 *
 *   1. allowlist      the repository root holds only known entries
 *   2. front door     README.md exists
 *   3. script reach   every file in scripts/ is invoked by a package.json script
 *   4. script targets every path and every `npm run <name>` in a script exists
 *   5. doc reach      every docs/*.md is linked from README.md or docs/INDEX.md
 *   6. map freshness  the module map in README.md matches criticality.json
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const WRITE = process.argv.includes('--write');
const README = 'README.md';
const INDEX = 'docs/INDEX.md';
const failures = [];

const fail = (message) => failures.push(message);
const read = (file) => readFileSync(join(ROOT, file), 'utf8');

/** Everything a bank repo is allowed to have at its root. */
const TOP_LEVEL = new Set([
  'fixtures',
  'README.md',
  '.env',
  '.env.example',
  '.github',
  '.gitignore',
  'cloud-brain',
  // Per-chain settings for the universal contract, checked by `npm run check:chains`.
  'config',
  'contracts',
  // Solana prepare-only liquidation config, interface skeleton and build steps.
  'solana',
  'controls.json',
  'criticality.json',
  'data',
  // The committed Postgres schema for the records mirror.
  'db',
  // systemd units for the unattended idle review loop (RUNBOOK.md).
  'deploy',
  // Generated and gitignored: the compiler's output, read by `npm start`.
  'dist',
  'docs',
  // The one static docs site for aave-keeper-base, Chronos-Console and Honeycomb.
  'docs-site',
  'foundry.toml',
  // The standalone Next.js + Supabase instruments demo app. It is not part of
  // the keeper's build, so it carries its own package.json and lockfile.
  'instruments',
  // Superseded and experimental contracts, quarantined: reference only, never
  // built or deployed. scripts/contracts-check.mjs is what keeps them here.
  'incomplete-contract-pieces',
  // The canonical mainnet watch output lives at jobs/watch-mainnet/last.json.
  'jobs',
  // The 2027 operations schedule and job-home calendar.
  'schedules',
  'logs',
  // Ready-to-send past-auto-heal drafts (reports/lenders/), written by src/past-auto-heal.ts; never sent automatically.
  'reports',
  // The dry-run executor's plan file. Runtime output, gitignored, never code.
  'out',
  'node_modules',
  'AGENTS.md',
  // The shared handoff protocol (AGENTS.md section 0): the community-health files,
  // the release changelog, the work ledger and the per-commit handoff log.
  'CHANGELOG.md',
  'CONTRIBUTING.md',
  'RELEASING.md',
  'SECURITY.md',
  'OPEN-WORK.json',
  // Every task between today and 100/100, verified and timestamped (Claude's readiness pass).
  'READINESS.md',
  'handoff',
  'package-lock.json',
  'package.json',
  'policy.json',
  'scripts',
  // The machine-readable spec that docs/REFERENCE.md and docs/ERRORS.md are
  // generated from. One file, one source of truth (scripts/spec-check.mjs).
  'spec',
  'src',
  // Runtime state, written by the keeper at POLICY_STATE_FILE's default.
  'state',
  'strictness.json',
  'tests',
  // The adversarial suites: they attack the canonical contract and never ship.
  'tests-audit',
  'tests-red',
  'tsconfig.json',
  // Typechecks the operational scripts, which the build config deliberately
  // leaves out of `dist`.
  'tsconfig.scripts.json',
  'tsconfig.tests.json',
]);

const pkg = JSON.parse(read('package.json'));
const scripts = pkg.scripts ?? {};

// 1. Root allowlist ---------------------------------------------------------------
for (const entry of readdirSync(ROOT)) {
  if (entry === '.git') continue;
  // Dotfiles are configuration; a new one is reviewed through the dotfile itself.
  if (entry.startsWith('.') && !TOP_LEVEL.has(entry)) continue;
  if (!TOP_LEVEL.has(entry)) {
    fail(`unexpected top-level entry "${entry}" — put it in a directory and add it to TOP_LEVEL if it is permanent`);
  }
}

// 2. Front door ------------------------------------------------------------------
if (!existsSync(join(ROOT, README))) fail('README.md is missing: there is no entry point to the repository');

// 3. Every script is reachable ---------------------------------------------------
const scriptValues = Object.values(scripts).join('\n');
for (const file of readdirSync(join(ROOT, 'scripts'))) {
  // A Markdown file is documentation, never a command: the agent contract in
  // scripts/AGENTS.md cannot be invoked and does not need to be.
  if (file.endsWith('.md')) continue;
  if (!scriptValues.includes(`scripts/${file}`)) {
    fail(`scripts/${file} is not invocable: no package.json script references it`);
  }
}

// 4. Every script target exists --------------------------------------------------
//
// Compiler output and the built `dist` are gitignored by design, so they are
// absent on a clean clone and in every new worktree. A script that names one as
// an output directory (`compile:contract` writes `contracts/build`) is not a
// reference to a renamed source file, and reporting it as one is a false red on
// a fresh checkout.
const GENERATED_TREES = ['contracts/build', 'contracts/out', 'contracts/cache', 'dist'];
const isGeneratedTree = (target) => GENERATED_TREES.some((tree) => target === tree || target.startsWith(`${tree}/`));
for (const [name, value] of Object.entries(scripts)) {
  for (const match of value.matchAll(/(?:^|\s)((?:scripts|tests|src|contracts)\/[^\s&|;]+)/g)) {
    const target = match[1];
    if (target.includes('*')) continue; // test globs are expanded by the shell
    if (isGeneratedTree(target)) continue; // written by a build, never committed
    if (!existsSync(join(ROOT, target))) fail(`script "${name}" references missing file ${target}`);
  }
  for (const match of value.matchAll(/npm run ([\w:-]+)/g)) {
    if (!(match[1] in scripts)) {
      fail(`script "${name}" runs "npm run ${match[1]}", which does not exist (this is how the preflight entry was lost once)`);
    }
  }
}

// 5. Every document is reachable -------------------------------------------------
const readmeText = existsSync(join(ROOT, README)) ? read(README) : '';
const indexText = existsSync(join(ROOT, INDEX)) ? read(INDEX) : '';
if (!existsSync(join(ROOT, INDEX))) fail('docs/INDEX.md is missing: the documentation has no map');
for (const file of readdirSync(join(ROOT, 'docs')).filter((f) => f.endsWith('.md'))) {
  if (file === 'INDEX.md') continue;
  const linked = readmeText.includes(`docs/${file}`) || indexText.includes(`docs/${file}`);
  if (!linked) fail(`docs/${file} is linked from neither README.md nor docs/INDEX.md`);
}

// 6. README module map is generated ----------------------------------------------
function renderMap() {
  const ledger = JSON.parse(read('criticality.json'));
  const lines = ['| Tier | Name | Members |', '| --- | --- | --- |'];
  for (const tier of ledger.tiers) {
    const members = ledger.files.filter((f) => f.tier === tier.id);
    const listed =
      tier.id <= 2
        ? members.map((m) => `\`${m.path}\``).join(', ')
        : `${members.length} entries — see [docs/CRITICALITY.md](docs/CRITICALITY.md)`;
    lines.push(`| ${tier.id} | ${tier.name} | ${listed} |`);
  }
  return lines.join('\n');
}

function replaceBlock(text, name, body) {
  const start = `<!-- ${name}:start -->`;
  const end = `<!-- ${name}:end -->`;
  const from = text.indexOf(start);
  const to = text.indexOf(end);
  if (from < 0 || to < 0 || to < from) return undefined;
  return `${text.slice(0, from + start.length)}\n${body}\n${text.slice(to)}`;
}

if (readmeText !== '') {
  const current = readmeText;
  const next = replaceBlock(current, 'repo-map', renderMap());
  if (next === undefined) {
    fail('README.md is missing the <!-- repo-map:start --> / <!-- repo-map:end --> markers');
  } else if (next !== current) {
    if (WRITE) {
      writeFileSync(join(ROOT, README), next);
      console.log(`updated ${README}`);
    } else {
      fail(`the module map in ${README} is stale — run \`npm run layout:sync\``);
    }
  }
}

// 7. The A–Z name index is generated, not remembered ------------------------------
//
// `docs/NAMES.md` answers "what is this name, where is it defined, who uses it"
// for every env var, policy key, config field, script, module, contract, endpoint
// and document. Every cell is derived from the tree, so the index cannot describe
// a name that no longer exists or miss one that does. The API reference is a
// different document, `docs/REFERENCE.md`, generated from spec/keeper.spec.json by
// scripts/docs-gen.mjs; this gate does not touch it.
const REFERENCE = 'docs/NAMES.md';

function cell(value) {
  return String(value ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\n/g, ' ');
}

function loadJson(file) {
  return existsSync(join(ROOT, file)) ? JSON.parse(read(file)) : undefined;
}

// Both directories are flat, so these are already the relative paths the
// table cites.
const FILES = [
  ...readdirSync(join(ROOT, 'src'))
    .filter((f) => f.endsWith('.ts'))
    .map((f) => `src/${f}`),
  ...readdirSync(join(ROOT, 'scripts'))
    .filter((f) => f.endsWith('.ts') || f.endsWith('.mjs'))
    .map((f) => `scripts/${f}`),
].map((file) => ({ file, text: read(file) }));

function renderReference() {
  const rows = [];
  const add = (name, kind, value, where, used) => rows.push({ name, kind, value, where, used });
  const readers = (pattern) => FILES.filter((entry) => pattern.test(entry.text)).map((entry) => entry.file);
  const named = (name) => readers(new RegExp(`\\b${name}\\b`));

  // Environment variables, including the commented placeholders.
  const envSeen = new Set();
  for (const line of read('.env.example').split('\n')) {
    const match = /^#?\s*([A-Z][A-Z0-9_]{2,})=(.*)$/.exec(line.trim());
    if (match === null || envSeen.has(match[1])) continue;
    envSeen.add(match[1]);
    add(
      match[1],
      'env',
      match[2].trim() || '(empty; set at runtime)',
      '.env.example',
      named(match[1]).join(', ') || 'no code reads it',
    );
  }

  // Policy parameters, joined to the controls that automate them.
  const register = loadJson('controls.json') ?? { controls: [] };
  for (const [key, value] of Object.entries(loadJson('policy.json') ?? {})) {
    const ids = register.controls.filter((control) => (control.policy ?? []).includes(key)).map((control) => control.id);
    add(key, 'policy', JSON.stringify(value), 'policy.json', ids.join(', ') || 'no control');
  }

  // Config fields, with every module that reads them.
  const config = /export interface Config \{([\s\S]*?)\n\}/.exec(read('src/config.ts'));
  for (const line of (config?.[1] ?? '').split('\n')) {
    const field = /^\s{2}(\w+)\??:\s*(.+);$/.exec(line);
    if (field === null) continue;
    const users = readers(new RegExp(`cfg\\.${field[1]}\\b`)).filter((file) => file !== 'src/config.ts');
    add(`cfg.${field[1]}`, 'config field', field[2], 'src/config.ts', users.join(', ') || 'config only');
  }

  // npm scripts, and whether the one gate runs them. A long chain is clipped on a
  // command boundary, never mid-token: the table is read by docs-check as a list of
  // calls, and half a name (`npm run test:audi…`) reads as a script that does not
  // exist.
  const clip = (command, limit = 180) => {
    if (command.length <= limit) return command;
    const head = command.slice(0, limit - 2);
    const boundary = Math.max(head.lastIndexOf(' && '), head.lastIndexOf(' '));
    return `${head.slice(0, boundary > 0 ? boundary : head.length)}…`;
  };
  const verify = String(scripts.verify ?? '');
  for (const [name, command] of Object.entries(scripts)) {
    add(
      name,
      'npm script',
      clip(command),
      'package.json',
      name === 'verify' ? 'the one gate' : verify.includes(`npm run ${name}`) ? 'verify' : 'manual',
    );
  }

  // Modules, contracts and the schema, with the tests that pin them.
  const ledger = loadJson('criticality.json') ?? { files: [] };
  const pinned = new Map();
  for (const entry of ledger.files) {
    for (const pin of entry.pins ?? []) pinned.set(pin, [...(pinned.get(pin) ?? []), entry.path.split('/').pop()]);
  }
  const kinds = { contract: 'contract', schema: 'schema' };
  for (const entry of ledger.files) {
    if (!/^(src|contracts|db)\/.*\.(ts|sol|sql)$/.test(entry.path)) continue;
    add(
      entry.path.split('/').pop(),
      kinds[entry.kind] ?? 'module',
      entry.role ?? '(no role recorded)',
      entry.path,
      (pinned.get(entry.path) ?? []).join(', ') || 'no pin',
    );
  }

  // Every literal endpoint, with every file that can call it.
  const endpoints = new Map();
  for (const entry of FILES) {
    for (const match of entry.text.matchAll(/(['"`])(https?:\/\/[^'"`\s]+)\1/g)) {
      const url = match[2].replace(/\$\{[^}]*\}/g, '…');
      endpoints.set(url, [...new Set([...(endpoints.get(url) ?? []), entry.file])]);
    }
  }
  for (const [url, files] of endpoints) add(url, 'endpoint', url, files[0], files.join(', '));

  // Documents, with the map that links them.
  for (const file of readdirSync(join(ROOT, 'docs')).filter((f) => f.endsWith('.md'))) {
    const linked = [
      readmeText.includes(`docs/${file}`) ? 'README' : '',
      indexText.includes(`docs/${file}`) ? 'INDEX' : '',
    ].filter((source) => source !== '');
    add(
      file.replace(/\.md$/, ''),
      'doc',
      /^#\s+(.+)$/m.exec(read(`docs/${file}`))?.[1] ?? '(untitled)',
      `docs/${file}`,
      linked.join(', ') || 'unlinked',
    );
  }

  rows.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.kind.localeCompare(b.kind));

  const counts = new Map();
  for (const row of rows) counts.set(row.kind, (counts.get(row.kind) ?? 0) + 1);
  const summary = [...counts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([kind, count]) => `${count} ${kind}`)
    .join(' · ');
  const lines = [
    `**${rows.length} names · ${summary}**`,
    '',
    '| Name | Kind | Value or definition | Where | Used by |',
    '| --- | --- | --- | --- | --- |',
  ];
  for (const row of rows) {
    lines.push(`| \`${cell(row.name)}\` | ${row.kind} | ${cell(row.value)} | \`${cell(row.where)}\` | ${cell(row.used)} |`);
  }
  lines.push('');
  return lines.join('\n');
}

if (!existsSync(join(ROOT, REFERENCE))) {
  fail(`${REFERENCE} is missing — it holds the generated A–Z name index`);
} else {
  const current = read(REFERENCE);
  const next = replaceBlock(current, 'reference:all', renderReference());
  if (next === undefined) {
    fail(`${REFERENCE} is missing the <!-- reference:all:start --> / <!-- reference:all:end --> markers`);
  } else if (next !== current) {
    if (WRITE) {
      writeFileSync(join(ROOT, REFERENCE), next);
      console.log(`updated ${REFERENCE}`);
    } else {
      fail(`${REFERENCE} is stale — run \`npm run layout:sync\` and commit the result`);
    }
  }
}

// Report -------------------------------------------------------------------------
if (failures.length > 0) {
  console.error(`\n${failures.length} organization violation(s):`);
  for (const message of failures) console.error(`- ${message}`);
  process.exitCode = 1;
} else {
      console.log('layout OK: root allowlisted, scripts reachable and resolvable, docs linked, README map fresh, names index fresh');
}
