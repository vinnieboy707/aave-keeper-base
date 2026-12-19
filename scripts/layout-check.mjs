#!/usr/bin/env node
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
  'README.md',
  '.env',
  '.env.example',
  '.github',
  '.gitignore',
  'cloud-brain',
  'contracts',
  'controls.json',
  'criticality.json',
  'data',
  // Generated and gitignored: the compiler's output, read by `npm start`.
  'dist',
  'docs',
  'foundry.toml',
  'logs',
  'node_modules',
  'package-lock.json',
  'package.json',
  'policy.json',
  'scripts',
  'src',
  // Runtime state, written by the keeper at POLICY_STATE_FILE's default.
  'state',
  'strictness.json',
  'tests',
  'tests-red',
  'tsconfig.json',
  // Typechecks the operational scripts, which the build config deliberately
  // leaves out of `dist`.
  'tsconfig.scripts.json',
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
  if (!scriptValues.includes(`scripts/${file}`)) {
    fail(`scripts/${file} is not invocable: no package.json script references it`);
  }
}

// 4. Every script target exists --------------------------------------------------
for (const [name, value] of Object.entries(scripts)) {
  for (const match of value.matchAll(/(?:^|\s)((?:scripts|tests|src|contracts)\/[^\s&|;]+)/g)) {
    const target = match[1];
    if (target.includes('*')) continue; // test globs are expanded by the shell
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

// Report -------------------------------------------------------------------------
if (failures.length > 0) {
  console.error(`\n${failures.length} organization violation(s):`);
  for (const message of failures) console.error(`- ${message}`);
  process.exitCode = 1;
} else {
  console.log('layout OK: root allowlisted, scripts reachable and resolvable, docs linked, README map fresh');
}
