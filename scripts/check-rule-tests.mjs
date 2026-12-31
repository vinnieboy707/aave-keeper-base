#!/usr/bin/env node
// PURPOSE: Operator script that runs check rule tests for aave-keeper-base.
// check-rule-tests.mjs — every rule this repo carries needs a test that can fail.
//
// Run with no arguments from the repository root:
//
//     node scripts/check-rule-tests.mjs
//     node scripts/check-rule-tests.mjs --list
//
// Exit 0 means every rule this repo carries and every safety policy in the root
// AGENTS.md has at least one executable test named in docs/skills/rule-tests.json,
// and the checker's own canaries fail as they must. Exit 1 means it does not, and
// every failure prints as `path: message`.
//
// It fails when:
//   1. docs/skills/rule-tests.json is missing or does not parse;
//   2. a rule this repo carries (docs/skills/R<n>-*.md) has no entry;
//   3. an entry names a rule this repo does not carry;
//   4. the rule file of an entry is missing, or `covers` is not a verbatim line
//      of that file;
//   5. a named test file is missing, or its test name does not appear in it;
//   6. `command` or `fails` is empty;
//   7. a safety policy bullet in the root AGENTS.md has no entry: an R rule
//      must be in `rules`, and a named policy such as the dollar profit floor
//      must be in `policies` with a verbatim `covers` line and a test;
//   8. the canaries do not fail: deliberately broken rule and policy entries
//      (unknown rule, missing file, invented quote, unmapped AGENTS.md policy)
//      are passed to the same validators, and the validators must reject them.
//      A checker that accepts a bad entry proves nothing about the good ones.
//
// It reads. It writes nothing. It needs no dependencies. It never runs a test:
// running the suite is the repo's own gate, and this file proves the map is
// complete and that every named test exists.

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const SKILLS = 'docs/skills';
const MAP = 'docs/skills/rule-tests.json';
const AGENTS = 'AGENTS.md';
const LIST = process.argv.includes('--list');

function carriedRules() {
  if (!existsSync(join(ROOT, SKILLS))) return [];
  return readdirSync(join(ROOT, SKILLS))
    .map((name) => /^R([1-8])-[\w.-]+\.md$/.exec(name))
    .filter(Boolean)
    .map((match) => `R${match[1]}`)
    .sort();
}

/** Every bold safety policy bullet under `## Chenzo safety rules` in AGENTS.md. */
function carriedPolicies() {
  if (!existsSync(join(ROOT, AGENTS))) return [];
  const text = readFileSync(join(ROOT, AGENTS), 'utf8');
  const start = text.indexOf('## Chenzo safety rules');
  if (start === -1) return [];
  const after = text.slice(start);
  const next = after.indexOf('\n## ', 1);
  const section = next === -1 ? after : after.slice(0, next);
  const out = [];
  for (const line of section.split('\n')) {
    const match = /^- \*\*([^*]+)\*\*/.exec(line);
    if (match === null) continue;
    const headline = match[1] ?? '';
    const rule = /^R([1-8])\b/.exec(headline);
    out.push({ id: rule ? `R${rule[1]}` : null, headline });
  }
  return out;
}

// The validator. `carried` is the set of rule ids the repo carries; `readFile`
// is handed in so the canary can run against a fixed, fake tree.
function validate(map, carried, readFile, exists) {
  const failures = [];
  if (!map || typeof map !== 'object' || !Array.isArray(map.rules)) {
    return ['docs/skills/rule-tests.json: no "rules" array'];
  }
  const seen = new Set();
  for (const entry of map.rules) {
    const where = `${MAP}: ${entry && entry.id ? entry.id : '(entry with no id)'}`;
    if (!entry || typeof entry.id !== 'string') {
      failures.push(`${where}: no rule id`);
      continue;
    }
    if (!carried.includes(entry.id)) {
      failures.push(`${where}: this repo does not carry ${entry.id}`);
    }
    if (seen.has(entry.id)) failures.push(`${where}: listed twice`);
    seen.add(entry.id);
    if (typeof entry.covers !== 'string' || entry.covers.trim().length < 8) {
      failures.push(`${where}: "covers" must be one line quoted from the rule file`);
    }
    let body = null;
    if (typeof entry.ruleFile !== 'string' || !entry.ruleFile.startsWith('docs/skills/')) {
      failures.push(`${where}: "ruleFile" must be a path under docs/skills/`);
    } else if (!exists(entry.ruleFile)) {
      failures.push(`${where}: ${entry.ruleFile} does not exist`);
    } else {
      body = readFile(entry.ruleFile);
      if (typeof entry.covers === 'string' && !body.includes(entry.covers)) {
        failures.push(`${where}: "covers" is not a verbatim line of ${entry.ruleFile}`);
      }
    }
    if (!Array.isArray(entry.tests) || entry.tests.length === 0) {
      failures.push(`${where}: no test`);
      continue;
    }
    for (const test of entry.tests) {
      const label = `${where} → ${test && test.name ? test.name : '(test with no name)'}`;
      if (!test || typeof test.file !== 'string' || typeof test.name !== 'string') {
        failures.push(`${label}: needs "file" and "name"`);
        continue;
      }
      if (!exists(test.file)) {
        failures.push(`${label}: ${test.file} does not exist`);
      } else if (!readFile(test.file).includes(test.name)) {
        failures.push(`${label}: ${test.file} has no test named ${test.name}`);
      }
      if (typeof test.command !== 'string' || test.command.trim() === '') {
        failures.push(`${label}: no command`);
      }
      if (typeof test.fails !== 'string' || test.fails.trim().length < 8) {
        failures.push(`${label}: "fails" must say what a red run looks like`);
      }
    }
  }
  for (const id of carried) {
    if (!seen.has(id)) failures.push(`${MAP}: ${id} is carried but has no entry`);
  }
  return failures;
}

// The named-policy validator: a non-R safety policy in AGENTS.md is quoted in
// `covers` and carries at least one test that can fail.
function validatePolicies(map, agentPolicies, readFile, exists) {
  const failures = [];
  const policies = Array.isArray(map.policies) ? map.policies : [];
  const seen = new Set();
  for (const entry of policies) {
    const where = `${MAP}: policy ${entry && typeof entry.id === 'string' ? entry.id : '(entry with no id)'}`;
    if (!entry || typeof entry.id !== 'string') {
      failures.push(`${where}: no policy id`);
      continue;
    }
    if (seen.has(entry.id)) failures.push(`${where}: listed twice`);
    seen.add(entry.id);
    if (typeof entry.covers !== 'string' || entry.covers.trim().length < 8) {
      failures.push(`${where}: "covers" must be one line quoted from the policy file`);
    }
    let body = null;
    if (typeof entry.policyFile !== 'string' || !exists(entry.policyFile)) {
      failures.push(`${where}: "policyFile" must name an existing file`);
    } else {
      body = readFile(entry.policyFile);
      if (typeof entry.covers === 'string' && !body.includes(entry.covers)) {
        failures.push(`${where}: "covers" is not a verbatim line of ${entry.policyFile}`);
      }
    }
    if (!Array.isArray(entry.tests) || entry.tests.length === 0) {
      failures.push(`${where}: no test`);
      continue;
    }
    for (const test of entry.tests) {
      const label = `${where} → ${test && test.name ? test.name : '(test with no name)'}`;
      if (!test || typeof test.file !== 'string' || typeof test.name !== 'string') {
        failures.push(`${label}: needs "file" and "name"`);
        continue;
      }
      if (!exists(test.file)) {
        failures.push(`${label}: ${test.file} does not exist`);
      } else if (!readFile(test.file).includes(test.name)) {
        failures.push(`${label}: ${test.file} has no test named ${test.name}`);
      }
      if (typeof test.command !== 'string' || test.command.trim() === '') {
        failures.push(`${label}: no command`);
      }
      if (typeof test.fails !== 'string' || test.fails.trim().length < 8) {
        failures.push(`${label}: "fails" must say what a red run looks like`);
      }
    }
  }
  for (const policy of agentPolicies) {
    if (policy.id !== null) {
      if (!(map.rules || []).some((row) => row && row.id === policy.id)) {
        failures.push(`${MAP}: ${AGENTS} names ${policy.id} but rules has no entry`);
      }
      continue;
    }
    const covered = policies.some(
      (entry) => entry && typeof entry.covers === 'string' && policy.headline.includes(entry.covers),
    );
    if (!covered) {
      failures.push(`${MAP}: ${AGENTS} policy "${policy.headline}" has no entry in policies`);
    }
  }
  return failures;
}

// ---- the canaries ----------------------------------------------------------
// One entry that must be rejected three ways. If the validator accepts it, the
// validator is broken and every green run below is worthless.
const CANARY = {
  rules: [{
    id: 'R9',
    ruleFile: 'docs/skills/R9-this-rule-does-not-exist.md',
    covers: 'a line that no rule file contains',
    tests: [{ file: 'tests/test_this_does_not_exist.py', name: 'test_nothing', command: 'true', fails: 'it would fail' }],
  }],
};
const canaryFailures = validate(CANARY, carriedRules(), () => 'not the canary', () => false);
if (canaryFailures.length < 3) {
  console.error('rule-tests: the canary passed, so this checker proves nothing:');
  for (const line of canaryFailures) console.error(`  ${line}`);
  process.exit(1);
}

// The policy canary must be rejected three ways: a quote the file does not
// carry, a test file that does not exist, and an AGENTS.md policy with no entry.
const POLICY_CANARY = {
  rules: [],
  policies: [{
    id: 'canary-policy',
    policyFile: AGENTS,
    covers: 'a line that no policy file contains',
    tests: [{ file: 'tests/test_this_does_not_exist.py', name: 'test_nothing', command: 'true', fails: 'it would fail' }],
  }],
};
const policyCanaryFailures = validatePolicies(
  POLICY_CANARY,
  [{ id: null, headline: 'A safety policy AGENTS.md really carries' }],
  () => 'not the canary',
  () => false,
);
if (policyCanaryFailures.length < 3) {
  console.error('rule-tests: the policy canary passed, so this checker proves nothing:');
  for (const line of policyCanaryFailures) console.error(`  ${line}`);
  process.exit(1);
}

// ---- the map ---------------------------------------------------------------
if (!existsSync(join(ROOT, MAP))) {
  console.error(`rule-tests: docs/skills/rule-tests.json is missing`);
  process.exit(1);
}
let map;
try {
  map = JSON.parse(readFileSync(join(ROOT, MAP), 'utf8'));
} catch (error) {
  console.error(`rule-tests: docs/skills/rule-tests.json does not parse: ${error.message}`);
  process.exit(1);
}

const carried = carriedRules();
const readFile = (file) => readFileSync(join(ROOT, file), 'utf8');
const exists = (file) => existsSync(join(ROOT, file));
const agentPolicies = carriedPolicies();
if (agentPolicies.length === 0) {
  console.error(`rule-tests: ${AGENTS} has no Chenzo safety policy bullets, so policy coverage cannot be proved`);
  process.exit(1);
}
const failures = validate(map, carried, readFile, exists);
for (const failure of validatePolicies(map, agentPolicies, readFile, exists)) failures.push(failure);

if (LIST) {
  for (const id of carried) {
    const entry = (map.rules || []).find((row) => row && row.id === id);
    if (!entry) {
      console.log(`${id}  NO ENTRY`);
      continue;
    }
    const tests = Array.isArray(entry.tests) ? entry.tests : [];
    console.log(`${id}  ${tests.length} test(s)  ${tests.map((t) => `${t.file} :: ${t.name}`).join(' | ')}`);
  }
  for (const entry of map.policies || []) {
    const tests = Array.isArray(entry.tests) ? entry.tests : [];
    console.log(`${entry.id}  ${tests.length} test(s)  ${tests.map((t) => `${t.file} :: ${t.name}`).join(' | ')}`);
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(failure);
  console.error(`rule-tests: ${failures.length} failure(s)`);
  process.exit(1);
}

// ---- the money path names one contract --------------------------------------
// Local to this repo: the audit found the superseded v3 address beside the live
// one in src/, scripts/ and contracts/. The scan is its own file so `npm run
// verify` and this gate ask the same question and print the same answer.
const addressCheck = spawnSync(process.execPath, [join(ROOT, 'scripts', 'contract-address-check.mjs')], {
  cwd: ROOT,
  encoding: 'utf8',
});
if (addressCheck.status !== 0) {
  const output = `${addressCheck.stdout ?? ''}${addressCheck.stderr ?? ''}`.trim();
  for (const line of output.split('\n')) console.error(line);
  console.error('rule-tests: the money path names a contract that is not the live one');
  process.exit(1);
}

const tested = carried.filter((id) => (map.rules || []).some((row) => row && row.id === id));
const testCount = (map.rules || []).reduce((sum, row) => sum + (Array.isArray(row.tests) ? row.tests.length : 0), 0);
const policies = Array.isArray(map.policies) ? map.policies : [];
const policyTestCount = policies.reduce((sum, row) => sum + (Array.isArray(row.tests) ? row.tests.length : 0), 0);
console.log(
  `rule-tests: ok — ${carried.length} rule(s), ${tested.length} with a test, ${carried.length - tested.length} without, ` +
  `${policies.length} AGENTS.md policy(ies), ${policyTestCount} policy test(s), ${testCount} rule test(s) mapped; canaries rejected as they must`,
);
