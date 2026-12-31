#!/usr/bin/env node
// PURPOSE: Operator script that runs controls check for aave-keeper-base.
/**
 * The control register, enforced.
 *
 *   npm run check:controls          verify (exit 1 on any gap)
 *   npm run controls:sync           regenerate the table in docs/CONTROLS.md
 *
 * `controls.json` is the bridge between the prose ("nothing moves outside
 * policy", "the key is owner-only") and the code. Every control names:
 *
 *   - the trait and tier it belongs to,
 *   - the exact anchor in the code that enforces it,
 *   - the policy key it automates, when it automates one,
 *   - the test or gate that proves it,
 *   - what happens when it fires.
 *
 * This checker makes the register impossible to drift:
 *
 *   1. shape        unique ids, known traits, valid tiers and outcomes
 *   2. enforcement  the file exists and still contains the named anchor
 *   3. evidence     the test or npm script exists; a Tier 0/1 control's test
 *                   imports the module that enforces it
 *   4. policy       every key in policy.json is covered, and no control names
 *                   a key that is not in policy.json
 *   5. strictness   every strictness.json key is read by the strict checker
 *   6. environment  every variable documented in .env.example is referenced by
 *                   src/ or scripts/
 *   7. traits       every trait and every tier has at least one control
 *   8. doc          the generated table in docs/CONTROLS.md is fresh
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const WRITE = process.argv.includes('--write');
const DOC = 'docs/CONTROLS.md';
const OUTCOMES = new Set(['refuse', 'refuse-start', 'halt', 'alert', 'record', 'exit-nonzero', 'failure']);
const failures = [];
const fail = (message) => failures.push(message);
const read = (file) => readFileSync(join(ROOT, file), 'utf8');

function walk(dir, out = []) {
  if (!existsSync(join(ROOT, dir))) return out;
  for (const name of readdirSync(join(ROOT, dir))) {
    if (name === 'node_modules' || name === '.git') continue;
    const rel = `${dir}/${name}`;
    if (statSync(join(ROOT, rel)).isDirectory()) walk(rel, out);
    else out.push(rel);
  }
  return out;
}

function load(file) {
  if (!existsSync(join(ROOT, file))) {
    console.error(`${file} is missing: the control register has no source`);
    process.exit(1);
  }
  return JSON.parse(read(file));
}

const register = load('controls.json');
const policy = load('policy.json');
const strictness = load('strictness.json');
const pkg = load('package.json');
const scripts = pkg.scripts ?? {};

// 1. Shape ---------------------------------------------------------------------
if (register.version !== 1) fail(`controls.json version ${register.version}, expected 1`);
if (!Array.isArray(register.traits) || register.traits.length === 0) fail('controls.json has no traits');
if (!Array.isArray(register.controls) || register.controls.length === 0) fail('controls.json has no controls');

const traits = new Map();
for (const trait of register.traits ?? []) {
  if (typeof trait.id !== 'string' || !/^[a-z][a-z-]+$/.test(trait.id)) fail(`invalid trait id: ${String(trait.id)}`);
  if (!Number.isInteger(trait.tier) || trait.tier < 0 || trait.tier > 4) fail(`trait ${trait.id} has invalid tier ${trait.tier}`);
  if (typeof trait.statement !== 'string' || trait.statement.trim() === '') fail(`trait ${trait.id} has no statement`);
  if (traits.has(trait.id)) fail(`duplicate trait ${trait.id}`);
  traits.set(trait.id, trait);
}

const ids = new Set();
const covered = new Set();
for (const control of register.controls ?? []) {
  const id = control.id;
  if (typeof id !== 'string' || id.trim() === '') {
    fail('a control has no id');
    continue;
  }
  if (ids.has(id)) fail(`duplicate control id ${id}`);
  ids.add(id);

  if (!traits.has(control.trait)) fail(`${id} names unknown trait ${String(control.trait)}`);
  if (!Number.isInteger(control.tier) || control.tier < 0 || control.tier > 4) fail(`${id} has invalid tier ${control.tier}`);
  else if (traits.has(control.trait) && traits.get(control.trait).tier !== control.tier) {
    fail(`${id} is tier ${control.tier} but its trait ${control.trait} is tier ${traits.get(control.trait).tier}`);
  }
  if (typeof control.statement !== 'string' || control.statement.trim() === '') fail(`${id} has no statement`);
  if (!OUTCOMES.has(control.onFailure)) fail(`${id} has unknown onFailure ${String(control.onFailure)}`);
  if (!Array.isArray(control.policy ?? [])) fail(`${id} policy must be an array`);
}

// 2. Enforcement anchors --------------------------------------------------------
for (const control of register.controls ?? []) {
  const location = control.enforcedIn;
  if (typeof location !== 'string') {
    fail(`${control.id} has no enforcedIn`);
    continue;
  }
  const split = location.indexOf(':');
  if (split < 1 || split === location.length - 1) {
    fail(`${control.id} enforcedIn must be "path:anchor", got "${location}"`);
    continue;
  }
  const file = location.slice(0, split);
  const anchor = location.slice(split + 1);
  if (!existsSync(join(ROOT, file))) {
    fail(`${control.id} is enforced in ${file}, which does not exist`);
    continue;
  }
  if (!read(file).includes(anchor)) {
    fail(`${control.id} names anchor "${anchor}" but ${file} no longer contains it — update the control or the code`);
  }
}

// 3. Evidence -------------------------------------------------------------------
for (const control of register.controls ?? []) {
  const evidence = control.evidence;
  if (typeof evidence !== 'string' || evidence.trim() === '') {
    fail(`${control.id} has no evidence`);
    continue;
  }
  const gate = /^npm run ([\w:-]+)$/.exec(evidence);
  if (gate !== null) {
    if (!(gate[1] in scripts)) fail(`${control.id} evidence runs "npm run ${gate[1]}", which is not a package.json script`);
    continue;
  }
  if (!/^tests\/[\w.-]+\.test\.ts$/.test(evidence)) {
    fail(`${control.id} evidence must be a tests/*.test.ts file or "npm run <script>", got "${evidence}"`);
    continue;
  }
  if (!existsSync(join(ROOT, evidence))) {
    fail(`${control.id} evidence ${evidence} does not exist`);
    continue;
  }
  // A Tier 0/1 control is only evidenced by a test that actually imports the
  // module it claims to pin. Naming a test that exercises something else is how
  // a register starts lying.
  if (control.tier <= 1) {
    const file = String(control.enforcedIn).slice(0, String(control.enforcedIn).indexOf(':'));
    if (file.startsWith('src/')) {
      const spec = `'../${file.replace(/\.ts$/, '.js')}'`;
      if (!read(evidence).includes(spec)) {
        fail(`${control.id} evidence ${evidence} does not import ${file} (expected ${spec})`);
      }
    }
  }
}

// 4. Policy coverage ------------------------------------------------------------
const policyKeys = Object.keys(policy);
for (const control of register.controls ?? []) {
  for (const key of control.policy ?? []) {
    if (!policyKeys.includes(key)) {
      fail(`${control.id} names policy.${key}, which is not in policy.json`);
      continue;
    }
    covered.add(key);
  }
}
for (const key of policyKeys) {
  if (!covered.has(key)) fail(`policy.${key} is not automated by any control in controls.json`);
}

// 5. Strictness keys ------------------------------------------------------------
const strictCheck = read('scripts/strict-check.mjs');
for (const key of Object.keys(strictness)) {
  if (!strictCheck.includes(key)) fail(`strictness.${key} is not read by scripts/strict-check.mjs`);
}

// 6. Environment variables are real ---------------------------------------------
const corpus = [...walk('src'), ...walk('scripts'), ...walk('cloud-brain/src'), ...walk('cloud-brain/scripts')]
  .filter((file) => file.endsWith('.ts'))
  .map((file) => read(file))
  .join('\n');
const envText = read('.env.example');
const variables = new Set();
for (const match of envText.matchAll(/^#?\s*([A-Z][A-Z0-9_]{2,})=/gm)) variables.add(match[1]);
for (const name of variables) {
  if (!corpus.includes(name)) {
    fail(`.env.example documents ${name}, but no src/ or scripts/ file reads it — stale configuration is a lie`);
  }
}

// 7. Every trait and tier is populated ------------------------------------------
for (const trait of register.traits ?? []) {
  if (!register.controls.some((control) => control.trait === trait.id)) fail(`trait ${trait.id} has no controls`);
}
for (let tier = 0; tier <= 4; tier += 1) {
  if (!register.controls.some((control) => control.tier === tier)) fail(`tier ${tier} has no controls`);
}

// 8. The generated table is fresh ------------------------------------------------
function cell(value) {
  return String(value ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\n/g, ' ');
}

function render() {
  const sorted = [...(register.controls ?? [])].sort((a, b) => a.tier - b.tier || a.id.localeCompare(b.id));
  const counts = [0, 1, 2, 3, 4].map((tier) => `T${tier} ${sorted.filter((control) => control.tier === tier).length}`);
  const lines = [];
  lines.push(
    `**${sorted.length} controls · ${counts.join(' · ')} · policy keys ${covered.size}/${policyKeys.length} · ` +
      `env vars ${variables.size} referenced · strictness keys ${Object.keys(strictness).length} enforced**`,
    '',
  );
  lines.push('| ID | Tier | Control | Enforced in | Evidence | On failure |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const control of sorted) {
    const [file, anchor] = String(control.enforcedIn).split(/:(.*)/s);
    lines.push(
      `| ${control.id} | T${control.tier} | ${cell(control.statement)} | \`${file}\` — \`${cell(anchor)}\` | \`${control.evidence}\` | ${control.onFailure} |`,
    );
  }
  lines.push('');
  return lines.join('\n');
}

if (!existsSync(join(ROOT, DOC))) {
  fail(`${DOC} is missing — it holds the generated control table`);
} else {
  const current = read(DOC);
  const start = '<!-- controls:start -->';
  const end = '<!-- controls:end -->';
  const from = current.indexOf(start);
  const to = current.indexOf(end);
  if (from < 0 || to < 0 || to < from) {
    fail(`${DOC} is missing the controls:start / controls:end markers`);
  } else {
    const next = `${current.slice(0, from + start.length)}\n${render()}\n${current.slice(to)}`;
    if (next !== current) {
      if (WRITE) {
        writeFileSync(join(ROOT, DOC), next);
        console.log(`updated ${DOC}`);
      } else {
        fail(`${DOC} is stale — run \`npm run controls:sync\` and commit the result`);
      }
    }
  }
}

// Report -------------------------------------------------------------------------
if (failures.length > 0) {
  console.error(`\n${failures.length} control-register violation(s):`);
  for (const message of failures) console.error(`- ${message}`);
  process.exitCode = 1;
} else {
  console.log(
    `controls OK: ${register.controls.length} controls, ${policyKeys.length}/${policyKeys.length} policy keys automated, ` +
      `${variables.size} env vars referenced, ${Object.keys(strictness).length} strictness keys enforced, doc fresh`,
  );
}
