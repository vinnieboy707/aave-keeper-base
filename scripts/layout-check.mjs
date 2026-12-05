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

// 7. The A–Z reference is generated, not remembered -------------------------------
//
// `docs/REFERENCE.md` answers "what is this name, where is it defined, who uses
// it" for every env var, policy key, config field, script, module, contract,
// endpoint and document. Every cell is derived from the tree, so the index
// cannot describe a name that no longer exists or miss one that does.
const REFERENCE = 'docs/REFERENCE.md';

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

function usedBy(name) {
  const pattern = new RegExp(`\\b${name}\\b`);
  return FILES.filter((entry) => pattern.test(entry.text)).map((entry) => entry.file);
}

function renderReference() {
  const rows = [];

  // Environment variables: the whole configuration surface, including the
  // commented placeholders that are off by default.
  const seen = new Set();
  for (const rawLine of read('.env.example').split('\n')) {
    const match = /^#?\s*([A-Z][A-Z0-9_]{2,})=(.*)$/.exec(rawLine.trim());
    if (match === null) continue;
    const name = match[1];
    if (seen.has(name)) continue;
    seen.add(name);
    const value = match[2].trim();
    rows.push({
      name,
      kind: 'env',
      value: value === '' ? '(empty; set at runtime)' : value,
      where: '.env.example',
      used: usedBy(name).join(', ') || 'no code reads it',
    });
  }

  // Policy parameters, joined to the controls that automate them.
  const register = loadJson('controls.json') ?? { controls: [] };
  for (const [key, value] of Object.entries(loadJson('policy.json') ?? {})) {
    const ids = register.controls.filter((control) => (control.policy ?? []).includes(key)).map((control) => control.id);
    rows.push({
      name: key,
      kind: 'policy',
      value: JSON.stringify(value),
      where: 'policy.json',
      used: ids.join(', ') || 'no control',
    });
  }

  // Config fields, with every module that reads them.
  const config = /export interface Config \{([\s\S]*?)\n\}/.exec(read('src/config.ts'));
  if (config !== null) {
    for (const line of config[1].split('\n')) {
      const field = /^\s{2}(\w+)(\?)?:\s*(.+);\s*$/.exec(line);
      if (field === null) continue;
      const name = field[1];
      const pattern = new RegExp(`cfg\\.${name}\\b`);
      const users = FILES.filter((entry) => entry.file !== 'src/config.ts' && pattern.test(entry.text));
      rows.push({
        name: `cfg.${name}`,
        kind: 'config field',
        value: field[3],
        where: 'src/config.ts',
        used: users.map((entry) => entry.file).join(', ') || 'config only',
      });
    }
  }

  // npm scripts, and whether the one gate runs them.
  const verifyText = String(scripts.verify ?? '');
  for (const [name, command] of Object.entries(scripts)) {
    rows.push({
      name,
      kind: 'npm script',
      value: command.length > 180 ? `${command.slice(0, 177)}…` : command,
      where: 'package.json',
      used: name === 'verify' ? 'the one gate' : verifyText.includes(`npm run ${name}`) ? 'verify' : 'manual',
    });
  }

  // Modules and contracts, with the tests that pin them.
  const ledger = loadJson('criticality.json') ?? { files: [] };
  const pinnedBy = new Map();
  for (const entry of ledger.files) {
    for (const pin of entry.pins ?? []) pinnedBy.set(pin, [...(pinnedBy.get(pin) ?? []), entry.path]);
  }
  for (const entry of ledger.files) {
    if (entry.path.endsWith('/**')) continue;
    if (!entry.path.startsWith('src/') && !entry.path.startsWith('contracts/')) continue;
    if (!entry.path.endsWith('.ts') && !entry.path.endsWith('.sol')) continue;
    rows.push({
      name: entry.path.split('/').pop(),
      kind: entry.kind === 'contract' ? 'contract' : 'module',
      value: entry.role ?? '(no role recorded)',
      where: entry.path,
      used: (pinnedBy.get(entry.path) ?? []).map((pin) => pin.split('/').pop()).join(', ') || 'no pin',
    });
  }

  // Every literal endpoint, with every file that can call it.
  const endpoints = new Map();
  for (const entry of FILES) {
    for (const match of entry.text.matchAll(/(['"`])(https?:\/\/[^'"`\s]+)\1/g)) {
      const url = match[2].replace(/\$\{[^}]*\}/g, '…');
      endpoints.set(url, [...new Set([...(endpoints.get(url) ?? []), entry.file])]);
    }
  }
  for (const [url, files] of endpoints) {
    rows.push({ name: url, kind: 'endpoint', value: url, where: files[0], used: files.join(', ') });
  }

  // Documents, with the map that links them.
  for (const file of readdirSync(join(ROOT, 'docs')).filter((f) => f.endsWith('.md'))) {
    const text = read(`docs/${file}`);
    const title = /^#\s+(.+)$/m.exec(text)?.[1] ?? '(untitled)';
    const linked = [];
    if (readmeText.includes(`docs/${file}`)) linked.push('README');
    if (indexText.includes(`docs/${file}`)) linked.push('INDEX');
    rows.push({
      name: file.replace(/\.md$/, ''),
      kind: 'doc',
      value: title,
      where: `docs/${file}`,
      used: linked.join(', ') || 'unlinked',
    });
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
  fail(`${REFERENCE} is missing — it holds the generated A–Z index`);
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
  console.log('layout OK: root allowlisted, scripts reachable and resolvable, docs linked, README map fresh, reference index fresh');
}
