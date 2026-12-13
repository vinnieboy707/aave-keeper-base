#!/usr/bin/env node
/**
 * One contract address in the money path.
 *
 * The audit found the superseded v3 address still sitting in `src/`, `scripts/`
 * and `contracts/` beside the live v4 one. A deploy or a run that reads one of
 * those files then aims at the dead contract. This check fails when the old
 * address appears anywhere a machine or an operator takes an instruction from:
 *
 *   src/       the code the keeper runs
 *   scripts/   the commands an operator runs
 *   contracts/ the contract and its tests
 *
 * History may keep it. `docs/CHANGELOG.md`, `docs/AUDIT-*` and the deployment
 * record in `spec/keeper.spec.json` say what happened and when; they are not
 * scanned, and the run prints them as allowed.
 *
 * Generated trees are skipped: `contracts/out`, `contracts/build`, `cache`,
 * `node_modules` and `.git` hold compiled copies, not instructions.
 *
 *   node scripts/contract-address-check.mjs
 *
 * Exit 0 means the money path names one contract. Exit 1 names every file and
 * line that still names the old one.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
/** This file has to hold the string it looks for. It is the one file skipped. */
const SELF = 'scripts/contract-address-check.mjs';
const OLD = '0xe6d017c30898077a86fd299ed09e27a48070e2ee';
const LIVE = '0xb157626af1afc4438222895540fad665d97c807d';
const LIVE_CHECKSUM = '0xb157626af1AFC4438222895540Fad665D97C807d';
const RECORD = 'data/executor-deployment.json';

/** Where a wrong address is a wrong treasury, or a command that deploys the wrong thing. */
const SCANNED = ['src', 'scripts', 'contracts'];
/** Where the old address is history: the record, the changelog, the audits. */
const HISTORY = ['docs/CHANGELOG.md', 'docs/AUDIT-*', 'spec/keeper.spec.json'];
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

const failures = [];
for (const dir of SCANNED) {
  for (const file of files(dir).sort()) {
    if (file === SELF) continue;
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
  console.error(`contract address: ${failures.length} problem(s) — the money path must name the live v4 contract only`);
  process.exit(1);
}
console.log(
  `contract address: ok — src/, scripts/ and contracts/ name ${LIVE_CHECKSUM} and not the superseded v3 address. ` +
    `History may keep it: ${HISTORY.join(', ')}`,
);
