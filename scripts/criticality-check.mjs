#!/usr/bin/env node
// PURPOSE: Operator script that runs criticality check for aave-keeper-base.
/**
 * Criticality ledger checks.
 *
 *   node scripts/criticality-check.mjs          verify (exit 1 on any violation)
 *   node scripts/criticality-check.mjs --write  regenerate the doc blocks
 *
 * The ledger (criticality.json) assigns every file in the repo to a tier. This
 * script is what makes the assignment true rather than aspirational:
 *
 *   1. inventory     every source file is in the ledger, and every ledger entry
 *                    still matches a real file
 *   2. evidence      every Tier 0/1 module is pinned by a test that imports it,
 *                    and every pin in the ledger is a real import (both ways)
 *   3. direction     a Tier 0/1 module may only depend on Tier 0/1 modules, so
 *                    runtime plumbing and tooling can never be load-bearing for
 *                    a send; src/ may never import scripts/ or tests/
 *   4. purity        a module declared pure contains no env, fs, network or
 *                    console access
 *   5. freshness     the generated tier inventory and connection matrix in
 *                    docs/CRITICALITY.md match the code and the ledger
 *   6. coverage      every tier has at least one member
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const WRITE = process.argv.includes('--write');
const DOC = 'docs/CRITICALITY.md';
const TIER_COUNT = 5;

/** Which tier may depend on which. Tier 0 is the most critical. */
const ALLOWED = { 0: [0, 1], 1: [0, 1], 2: [0, 1, 2], 3: [0, 1, 2, 3], 4: [] };
const PURE_BANNED = [
  'process.env',
  'readFileSync',
  'writeFileSync',
  'appendFileSync',
  'existsSync',
  'mkdirSync',
  'createPublicClient',
  'createWalletClient',
  'fetch(',
  'http(',
  'console.',
];
const SKIP_DIRS = new Set(['node_modules', '.git', 'build', 'cache', 'out', 'dist']);

const failures = [];

function fail(message) {
  failures.push(message);
}

function load() {
  const path = join(ROOT, 'criticality.json');
  if (!existsSync(path)) {
    console.error('criticality.json is missing');
    process.exit(1);
  }
  return JSON.parse(readFileSync(path, 'utf8'));
}

function walk(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full.split('\\').join('/'));
  }
  return out;
}

/** Supports exact paths and a trailing `/**` prefix glob. */
function matches(entryPath, file) {
  if (entryPath.endsWith('/**')) return file.startsWith(entryPath.slice(0, -2));
  return entryPath === file;
}

function tierOf(ledger, file) {
  const exact = ledger.files.find((f) => !f.path.endsWith('/**') && f.path === file);
  if (exact !== undefined) return exact.tier;
  const glob = ledger.files.find((f) => f.path.endsWith('/**') && matches(f.path, file));
  return glob?.tier;
}

function inventory() {
  const root = [
    'controls.json',
    'policy.json',
    'package.json',
    'foundry.toml',
    'tsconfig.json',
    '.env.example',
    'README.md',
    'criticality.json',
  ];
  return [
    ...walk('src').filter((f) => f.endsWith('.ts')),
    ...walk('contracts').filter((f) => f.endsWith('.sol')),
    ...walk('scripts'),
    ...walk('tests').filter((f) => f.endsWith('.test.ts')),
    ...walk('tests-red'),
    ...walk('data'),
    ...walk('.github/workflows'),
    ...root.filter((f) => existsSync(join(ROOT, f))),
  ];
}

function srcEdges() {
  const edges = [];
  for (const file of walk('src').filter((f) => f.endsWith('.ts'))) {
    const text = readFileSync(join(ROOT, file), 'utf8');
    for (const match of text.matchAll(/from\s+'(\.[^']+)'/g)) {
      const spec = match[1];
      if (spec.startsWith('../')) {
        fail(`${file} imports outside src/ (${spec}) — tooling may never be load-bearing for the keeper`);
        continue;
      }
      const dep = `src/${spec.replace(/^\.\//, '').replace(/\.js$/, '.ts')}`;
      edges.push({ from: file, to: dep });
    }
  }
  // One row per distinct edge, even when a file imports the same module twice.
  return [...new Map(edges.map((e) => [`${e.from}->${e.to}`, e])).values()];
}

function checkInventory(ledger) {
  for (const file of inventory()) {
    if (tierOf(ledger, file) === undefined) fail(`untiered file: ${file} — add it to criticality.json`);
  }
  for (const entry of ledger.files) {
    const hits = entry.path.endsWith('/**')
      ? walk(entry.path.slice(0, -2)).length
      : existsSync(join(ROOT, entry.path))
        ? 1
        : 0;
    if (hits === 0) fail(`stale ledger entry: ${entry.path} matches nothing on disk`);
  }
}

function checkTestPins(ledger) {
  const pinned = new Map();
  for (const entry of ledger.files.filter((f) => f.kind === 'test')) {
    if (!Array.isArray(entry.pins) || entry.pins.length === 0) {
      fail(`${entry.path} has no pins — a test that pins nothing is not evidence`);
      continue;
    }
    const text = readFileSync(join(ROOT, entry.path), 'utf8');
    for (const pin of entry.pins) {
      pinned.set(pin, [...(pinned.get(pin) ?? []), entry.path]);
      if (!existsSync(join(ROOT, pin))) {
        fail(`${entry.path} pins missing file ${pin}`);
        continue;
      }
      if (pin.endsWith('.sol')) {
        const contract = pin.split('/').pop().replace(/\.sol$/, '');
        if (!text.includes(contract)) fail(`${entry.path} claims to pin ${pin} but never names ${contract}`);
        continue;
      }
      const spec = `'../${pin.replace(/\.ts$/, '.js')}'`;
      const rawSpec = `'../${pin}'`;
      if (!text.includes(spec) && !text.includes(rawSpec)) {
        fail(`${entry.path} claims to pin ${pin} but does not import it (expected ${spec})`);
      }
    }
  }

  for (const entry of ledger.files) {
    if (entry.tier > 1) continue;
    if (entry.kind !== 'code' && entry.kind !== 'contract') continue;
    if (!pinned.has(entry.path)) {
      fail(`Tier ${entry.tier} module has no test pin: ${entry.path} — add or extend a test that imports it`);
    }
  }
  return pinned;
}

function checkDirection(ledger, edges) {
  for (const edge of edges) {
    const fromTier = tierOf(ledger, edge.from);
    const toTier = tierOf(ledger, edge.to);
    if (fromTier === undefined || toTier === undefined) continue;
    const allowed = ALLOWED[fromTier] ?? [];
    if (!allowed.includes(toTier)) {
      fail(
        `illegal dependency: ${edge.from} (Tier ${fromTier}) -> ${edge.to} (Tier ${toTier}). ` +
          `A Tier ${fromTier} module may only depend on Tier ${allowed.join('/')}. ` +
          `Promote the dependency or remove it; runtime plumbing must not be load-bearing for a send.`,
      );
    }
  }
}

function checkPurity(ledger) {
  for (const entry of ledger.files) {
    if (entry.pure !== true) continue;
    const text = readFileSync(join(ROOT, entry.path), 'utf8');
    for (const token of PURE_BANNED) {
      if (text.includes(token)) fail(`${entry.path} is declared pure but contains "${token}"`);
    }
  }
}

function checkTiers(ledger) {
  for (const tier of ledger.tiers) {
    const count = ledger.files.filter((f) => f.tier === tier.id).length;
    if (count === 0) fail(`Tier ${tier.id} (${tier.name}) has no members`);
  }
  const declared = ledger.tiers.map((t) => t.id).sort().join(',');
  const expected = Array.from({ length: TIER_COUNT }, (_, i) => i).join(',');
  if (declared !== expected) fail(`ledger must declare exactly tiers ${expected}; found ${declared}`);
}

function cell(value) {
  return String(value ?? '—')
    .replace(/\|/g, '\\|')
    .replace(/\n/g, ' ');
}

function renderTiers(ledger, pinned) {
  const lines = [];
  for (const tier of ledger.tiers) {
    const members = ledger.files.filter((f) => f.tier === tier.id).sort((a, b) => a.path.localeCompare(b.path));
    lines.push(`### Tier ${tier.id} — ${tier.name} (${members.length})`, '');
    lines.push('| Module | Kind | Responsibility | Tests | Known gap |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const member of members) {
      const tests = (pinned.get(member.path) ?? [])
        .map((t) => `\`${t.split('/').pop()}\``)
        .join('<br>');
      lines.push(
        `| \`${member.path}\` | ${member.kind} | ${cell(member.role)} | ${tests === '' ? '—' : tests} | ${cell(member.gaps)} |`,
      );
    }
    lines.push('');
  }
  return lines.join('\n');
}

function renderMatrix(ledger, edges) {
  const lines = [];
  lines.push('Every import edge inside `src/`, with the tier on each side. All of these pass the rule above.', '');
  lines.push('| From | T | → | To | T | Verdict |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  const sorted = [...edges].sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  for (const edge of sorted) {
    const fromTier = tierOf(ledger, edge.from);
    const toTier = tierOf(ledger, edge.to);
    lines.push(
      `| \`${edge.from}\` | ${fromTier} | → | \`${edge.to}\` | ${toTier} | ${
        fromTier === toTier
          ? 'same tier'
          : fromTier < toTier
            ? `Tier ${toTier} is load-bearing for Tier ${fromTier}`
            : `Tier ${fromTier} consumes money code`
      } |`,
    );
  }
  lines.push('');

  const inbound = new Map();
  for (const edge of sorted) inbound.set(edge.to, [...(inbound.get(edge.to) ?? []), edge.from]);
  const ranked = [...inbound.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  lines.push('Fan-in: a module many others depend on carries their failures. Tier 0/1 importers are listed', '');
  lines.push('| Module | Tier | Imported by | From Tier 0/1 |');
  lines.push('| --- | --- | --- | --- |');
  for (const [module, importers] of ranked) {
    const critical = importers.filter((i) => (tierOf(ledger, i) ?? 9) <= 1);
    lines.push(
      `| \`${module}\` | ${tierOf(ledger, module)} | ${importers.length} | ${
        critical.length === 0 ? '—' : critical.map((c) => `\`${c}\``).join('<br>')
      } |`,
    );
  }
  return lines.join('\n');
}

function replaceBlock(text, name, body) {
  const start = `<!-- criticality:${name}:start -->`;
  const end = `<!-- criticality:${name}:end -->`;
  const from = text.indexOf(start);
  const to = text.indexOf(end);
  if (from < 0 || to < 0 || to < from) return undefined;
  return `${text.slice(0, from + start.length)}\n${body}\n${text.slice(to)}`;
}

function checkDoc(ledger, pinned, edges) {
  if (!existsSync(join(ROOT, DOC))) {
    fail(`${DOC} is missing — it holds the generated inventory and matrix`);
    return;
  }
  const current = readFileSync(join(ROOT, DOC), 'utf8');
  const tiersBlock = renderTiers(ledger, pinned);
  const matrixBlock = renderMatrix(ledger, edges);

  let next = replaceBlock(current, 'tiers', tiersBlock);
  if (next === undefined) fail(`${DOC} is missing the criticality:tiers markers`);
  else next = replaceBlock(next, 'matrix', matrixBlock) ?? next;

  if (next === undefined) return;
  if (next === current) return;

  if (WRITE) {
    writeFileSync(join(ROOT, DOC), next);
    console.log(`updated ${DOC}`);
    return;
  }
  fail(`${DOC} is stale — run \`npm run criticality:sync\` and commit the result`);
}

function main() {
  const ledger = load();
  const pinned = checkTestPins(ledger);
  const edges = srcEdges();

  checkInventory(ledger);
  checkDirection(ledger, edges);
  checkPurity(ledger);
  checkTiers(ledger);
  checkDoc(ledger, pinned, edges);

  const counts = ledger.tiers.map((t) => {
    const n = ledger.files.filter((f) => f.tier === t.id).length;
    return `T${t.id} ${t.name}: ${n}`;
  });
  console.log(`criticality: ${ledger.files.length} entries, ${edges.length} src edges`);
  console.log(`  ${counts.join(' · ')}`);

  if (failures.length > 0) {
    console.error(`\n${failures.length} criticality violation(s):`);
    for (const message of failures) console.error(`- ${message}`);
    process.exitCode = 1;
    return;
  }
  console.log('criticality OK: inventory complete, evidence two-way, dependency law holds, doc fresh');
}

main();
