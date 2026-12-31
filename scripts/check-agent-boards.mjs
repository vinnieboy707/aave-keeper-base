#!/usr/bin/env node
// PURPOSE: Operator script that runs check agent boards for aave-keeper-base.
/**
 * Tiered agent board gate.
 *
 *   npm run check:agent-boards
 *   node scripts/check-agent-boards.mjs [store-path]
 *
 * Fails when:
 *   1. a tier 1..3 board is missing or has no overseer (in the store or in root
 *      AGENTS.md);
 *   2. a tier link is missing (Tier 1 -> Tier 2 -> Tier 3, Tier 3 sees all);
 *   3. a lower tier can skip a Tier 2 approval, or a non-main-VP closes a
 *      Tier 2 refusal;
 *   4. a row is missing agent, task, status, message and at, or a needs_help
 *      row has no exact question.
 *
 * The store is AGENT_BOARDS_FILE or the positional path, default
 * `data/agent-boards.json`. Reads only: no key, no network, no money path and
 * no write.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { validateBoards } from '../src/agent-boards.mjs';

const ROOT = process.cwd();
const arg = process.argv[2];
const envPath = typeof process.env.AGENT_BOARDS_FILE === 'string' ? process.env.AGENT_BOARDS_FILE.trim() : '';
const storePath = arg !== undefined && arg !== '' ? resolve(arg) : envPath !== '' ? resolve(envPath) : join(ROOT, 'data', 'agent-boards.json');
const agentsPath = join(ROOT, 'AGENTS.md');

const failures = [];

if (!existsSync(agentsPath)) {
  failures.push('AGENTS.md is missing: tier overseer roles cannot be proved');
}
if (!existsSync(storePath)) {
  failures.push(`${storePath} is missing: no board store`);
}

let store;
if (existsSync(storePath)) {
  try {
    store = JSON.parse(readFileSync(storePath, 'utf8'));
  } catch (error) {
    const message = `${storePath} does not parse as JSON: ${error instanceof Error ? error.message : String(error)}`;
    console.error(message);
    failures.push(message);
  }
}

if (store !== undefined) {
  const agentsText = existsSync(agentsPath) ? readFileSync(agentsPath, 'utf8') : '';
  for (const error of validateBoards(store, agentsText)) failures.push(`${storePath}: ${error}`);
}

if (failures.length > 0) {
  console.error(`agent boards check failed: ${failures.length} problem(s)\n`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

const rows = (Array.isArray(store.boards) ? store.boards : []).reduce(
  (sum, board) => sum + (Array.isArray(board.rows) ? board.rows.length : 0),
  0,
);
const decisions = Array.isArray(store.decisions) ? store.decisions.length : 0;
const closures = Array.isArray(store.closures) ? store.closures.length : 0;
console.log(
  `agent boards OK: ${store.boards.length} linked tier(s), every tier has an overseer in the store and AGENTS.md, ` +
    `${rows} row(s), ${decisions} Tier 2 decision(s), ${closures} refusal closure(s); no lower tier can skip an approval`,
);
