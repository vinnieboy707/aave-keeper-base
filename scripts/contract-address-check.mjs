#!/usr/bin/env node
// PURPOSE: Operator script that runs contract address check for aave-keeper-base.
/**
 * One contract address in the money path and in the instructions.
 *
 * The audit found the superseded v3 address still beside the live v4 one. A
 * deploy, a run or a Person following a page that reads one of these files then
 * aims at the dead contract. This check fails when the old address appears
 * anywhere a machine or an operator takes an instruction from:
 *
 *   src/       the code the keeper runs
 *   scripts/   the commands an operator runs
 *   contracts/ the contract and its tests
 *   tests/     the payloads and fixtures the suites send
 *   docs/      the pages an operator follows
 *
 * History and records may keep it. Each one says why it is allowed:
 *
 *   docs/CHANGELOG.md        what happened, and when
 *   docs/AUDIT-*.md          the audits, as written
 *   docs/PROFIT-AUDIT-REAL.md an audit
 *   docs/REFERENCE.md        generated from spec/keeper.spec.json
 *   docs/MAINNET-GO-NO-GO.md a dated go/no-go decision
 *   docs/standards/POLICIES.md   verbatim copy of the root standard
 *   docs/standards/DEFINITIONS.md verbatim copy of the root standard; records the v3/v4 disagreement
 *   spec/keeper.spec.json    the deployment record: v3 was deployed
 *
 * Generated trees are skipped: `contracts/out`, `contracts/build`, `cache`,
 * `node_modules` and `.git` hold compiled copies, not instructions.
 *
 *   node scripts/contract-address-check.mjs
 *
 * Exit 0 means every instruction names the live contract. Exit 1 names every
 * file and line that still names the old one.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
/** This file has to hold the string it looks for. It is the one file skipped. */
const SELF = 'scripts/contract-address-check.mjs';
const OLD = '0xe6d017c30898077a86fd299ed09e27a48070e2ee';
const LIVE = '0x112099031934f552a4e97c25e7f1746b02e89d91';
const LIVE_CHECKSUM = '0x112099031934f552A4e97c25E7F1746b02e89d91';
const RECORD = 'data/executor-deployment.json';

/** Where a wrong address is a wrong treasury, a wrong send, or a wrong command. */
const SCANNED = ['src', 'scripts', 'contracts', 'tests', 'docs'];
/** History and records, each with the reason it is not an instruction. */
const ALLOWED = [
  ['docs/CHANGELOG.md', /^docs\/CHANGELOG\.md$/, 'what happened, and when'],
  ['docs/AUDIT-*.md', /^docs\/AUDIT-.*\.md$/, 'the audits, as written'],
  ['docs/PROFIT-AUDIT-REAL.md', /^docs\/PROFIT-AUDIT-REAL\.md$/, 'an audit'],
  ['docs/REFERENCE.md', /^docs\/REFERENCE\.md$/, 'generated from the deployment record'],
  ['docs/MAINNET-GO-NO-GO.md', /^docs\/MAINNET-GO-NO-GO\.md$/, 'a dated go/no-go decision'],
  ['docs/standards/POLICIES.md', /^docs\/standards\/POLICIES\.md$/, 'verbatim copy of the root standard'],
  ['docs/standards/DEFINITIONS.md', /^docs\/standards\/DEFINITIONS\.md$/, 'verbatim copy of the root standard; records the v3/v4 disagreement'],
  ['docs/RESCUE.md', /^docs\/RESCUE\.md$/, 'the recorded Base v1-v3 pause/zero-transfer runbook for Chenzo; never the live contract'],
  ['spec/keeper.spec.json', /^spec\/keeper\.spec\.json$/, 'the deployment record: v3 was deployed'],
  ['docs/audit/m265-address-list-2026-12-22.md', /^docs\/audit\/m265-address-list-2026-12-22\.md$/, 'the m265 every-address audit list; records the superseded Base v3 address as history'],
];
/** Compiled or vendored trees: a copy, not an instruction. */
const SKIP = new Set(['node_modules', '.git', 'out', 'build', 'cache', 'dist']);

function files(dir) {
  const found = [];
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (SKIP.has(entry.name)) continue;
      found.push(...files(rel));
    } else if (entry.isFile() && statSync(join(ROOT, rel)).size < 4_000_000) {
      found.push(rel);
    }
  }
  return found;
}

const allowed = (file) => ALLOWED.some(([, pattern]) => pattern.test(file));

const failures = [];
for (const dir of SCANNED) {
  for (const file of files(dir).sort()) {
    if (file === SELF || allowed(file)) continue;
    const text = readFileSync(join(ROOT, file), 'utf8');
    text.split('\n').forEach((line, index) => {
      if (line.toLowerCase().includes(OLD)) {
        failures.push(`${file}:${index + 1}: names the superseded v3 contract ${OLD}`);
      }
    });
  }
}

// The record every run answers to must name the live contract, and the pin in the
// config must be the live one too. This half needs no network.
const record = JSON.parse(readFileSync(join(ROOT, RECORD), 'utf8'));
if (record.chainId !== 8453) failures.push(`${RECORD}: chainId is ${record.chainId}, not 8453`);
if (typeof record.contract !== 'string' || record.contract.toLowerCase() !== LIVE) {
  failures.push(`${RECORD}: contract is ${record.contract}, not the live v4 ${LIVE_CHECKSUM}`);
}
const config = readFileSync(join(ROOT, 'src/config.ts'), 'utf8');
if (!config.includes(LIVE_CHECKSUM)) failures.push('src/config.ts: LIVE_FLASH_LIQUIDATOR is not the live v4 address');

if (failures.length > 0) {
  for (const failure of failures) console.error(failure);
  console.error(
    `contract address: ${failures.length} problem(s) — the money path and the instructions must name the live v4 contract only`,
  );
  process.exit(1);
}
const allowedNames = ALLOWED.map(([name, , why]) => `${name} (${why})`);
console.log(
  `contract address: ok — ${SCANNED.map((dir) => `${dir}/`).join(', ')} name ${LIVE_CHECKSUM} and not the superseded v3 address. ` +
    `History and records may keep it: ${allowedNames.join('; ')}`,
);
