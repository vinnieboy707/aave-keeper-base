#!/usr/bin/env node
// PURPOSE: Operator script that runs definitions check for aave-keeper-base.
/**
 * Definition workflow, schema and GitHub workflow coverage gate.
 *
 *   npm run check:definitions
 *   npm run check:definitions -- --root <scratch copy>
 *
 * Fails when:
 *   1. docs/definitions-registry.json is missing, malformed or has no entries;
 *   2. a workflow, schema or GitHub workflow entry has no doc section or no
 *      guarding test that exists and names the test;
 *   3. a db/*.sql file or .github/workflows/*.yml file has no registry entry;
 *   4. a registry file path does not exist;
 *   5. a table, view or function created by a schema SQL file is not named in
 *      its schema documentation page.
 *
 * Reads only, writes nothing, needs no dependencies.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

function argValue(flag) {
  const index = process.argv.indexOf(flag);
  return index === -1 ? undefined : process.argv[index + 1];
}

const ROOT = argValue('--root') ?? process.cwd();
const registryPath = join(ROOT, 'docs', 'definitions-registry.json');
const failures = [];
const fail = (message) => failures.push(message);

function readText(rel) {
  const full = join(ROOT, rel);
  if (!existsSync(full) || !statSync(full).isFile()) return null;
  return readFileSync(full, 'utf8');
}

let registry;
try {
  registry = JSON.parse(readFileSync(registryPath, 'utf8'));
} catch (err) {
  console.error(`definitions FAILED: docs/definitions-registry.json cannot be read: ${err.message}`);
  process.exit(1);
}

const groups = [
  ['workflows', 'workflow'],
  ['schemas', 'schema'],
  ['github', 'GitHub workflow'],
];

let checkedEntries = 0;
let checkedTests = 0;
let checkedObjects = 0;

function checkEntry(kind, entry, index) {
  const label = `${kind} entry ${index + 1} (${entry?.id ?? entry?.file ?? 'no id'})`;
  if (!entry || typeof entry !== 'object') {
    fail(`${label}: entry is not an object`);
    return;
  }
  checkedEntries += 1;
  if (kind === 'schema' || kind === 'GitHub workflow') {
    if (typeof entry.file !== 'string' || !existsSync(join(ROOT, entry.file))) {
      fail(`${label}: file ${String(entry.file)} does not exist`);
    }
  }
  if (typeof entry.doc !== 'string') {
    fail(`${label}: no doc page`);
    return;
  }
  const doc = readText(entry.doc);
  if (doc === null) {
    fail(`${label}: doc ${entry.doc} does not exist`);
  } else if (typeof entry.anchor !== 'string' || entry.anchor.trim() === '') {
    fail(`${label}: no doc anchor`);
  } else if (!doc.includes(entry.anchor)) {
    fail(`${label}: ${entry.doc} has no section "${entry.anchor}"`);
  }
  if (!Array.isArray(entry.tests) || entry.tests.length === 0) {
    fail(`${label}: no guarding test`);
    return;
  }
  for (const test of entry.tests) {
    checkedTests += 1;
    const where = `${label} → ${test?.file ?? '(no file)'}`;
    if (!test || typeof test.file !== 'string' || typeof test.name !== 'string' || test.name.trim() === '') {
      fail(`${where}: needs a file and a test name`);
      continue;
    }
    const source = readText(test.file);
    if (source === null) {
      fail(`${where}: test file ${test.file} does not exist`);
    } else if (!source.includes(test.name)) {
      fail(`${where}: ${test.file} has no test named "${test.name}"`);
    }
  }
}

for (const [key, kind] of groups) {
  const entries = registry[key];
  if (!Array.isArray(entries) || entries.length === 0) {
    fail(`docs/definitions-registry.json: "${key}" must be a non-empty array`);
    continue;
  }
  entries.forEach((entry, index) => checkEntry(kind, entry, index));
}

const dbDir = join(ROOT, 'db');
const sqlFiles = existsSync(dbDir)
  ? readdirSync(dbDir).filter((name) => name.endsWith('.sql')).sort().map((name) => `db/${name}`)
  : [];
const schemaFiles = new Set((registry.schemas ?? []).map((entry) => entry.file));
for (const file of sqlFiles) {
  if (!schemaFiles.has(file)) fail(`db/${file.slice(3)} has no schema entry in docs/definitions-registry.json`);
}

const workflowsDir = join(ROOT, '.github', 'workflows');
const workflowFiles = existsSync(workflowsDir)
  ? readdirSync(workflowsDir)
      .filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'))
      .sort()
      .map((name) => `.github/workflows/${name}`)
  : [];
const githubFiles = new Set((registry.github ?? []).map((entry) => entry.file));
for (const file of workflowFiles) {
  if (!githubFiles.has(file)) fail(`${file} has no GitHub workflow entry in docs/definitions-registry.json`);
}

for (const entry of registry.schemas ?? []) {
  if (!entry || typeof entry.file !== 'string' || typeof entry.doc !== 'string') continue;
  const sql = readText(entry.file);
  const doc = readText(entry.doc);
  if (sql === null || doc === null) continue;
  const objectPattern = /create\s+(?:or\s+replace\s+)?(table|view|function)\s+(?:if\s+not\s+exists\s+)?([a-zA-Z_][\w.]*)/gi;
  for (const match of sql.matchAll(objectPattern)) {
    const objectName = match[2];
    if (objectName === undefined) continue;
    checkedObjects += 1;
    if (!doc.includes(objectName)) {
      fail(`${entry.file}: ${match[1]} ${objectName} is not named in ${entry.doc}`);
    }
  }
}

if (failures.length > 0) {
  console.error(`definitions FAILED: ${failures.length} problem(s)`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(
  `definitions OK: ${checkedEntries} entries, ${checkedTests} guarding test reference(s), ` +
    `${sqlFiles.length} schema file(s), ${workflowFiles.length} GitHub workflow file(s), ${checkedObjects} SQL object(s) documented`,
);
