#!/usr/bin/env node
// PURPOSE: Operator script that runs agent board for aave-keeper-base.
/**
 * The one writer for the tiered agent boards.
 *
 *   npm run agent:board -- open --tier 1
 *   npm run agent:board -- start --tier 1 --agent <id> --task <task> --message "<text>"
 *   npm run agent:board -- needs-help --tier 1 --agent <id> --task <task> --question "<exact question>"
 *   npm run agent:board -- escalate --tier 1 --agent <id> --task <task> --question "<exact question>"
 *   npm run agent:board -- decide --agent tier-2-reviewer --task <task> --outcome approved|refused --reason "<written reason>"
 *   npm run agent:board -- act --agent main-vp --task <task> --status <status> --message "<text>"
 *   npm run agent:board -- close-refusal --agent main-vp --task <task> --message "<text>"
 *
 * The store is `data/agent-boards.json` (override with AGENT_BOARDS_FILE). A
 * write is validated against the same rules as `npm run check:agent-boards`
 * before it lands; a refused write prints FAILED and exits 1 without changing
 * the file. Reads and writes only this local store: no key, no network, no
 * money path and no send.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  actAsVp,
  closeRefusal,
  decide,
  describeBoard,
  escalate,
  postNeedsHelp,
  startTask,
  validateBoards,
} from '../src/agent-boards.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function storePath() {
  const raw = typeof process.env.AGENT_BOARDS_FILE === 'string' ? process.env.AGENT_BOARDS_FILE.trim() : '';
  return raw === '' ? join(ROOT, 'data', 'agent-boards.json') : resolve(raw);
}

function parseFlags(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const part = argv[i] ?? '';
    if (!part.startsWith('--')) {
      positional.push(part);
      continue;
    }
    const key = part.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags[key] = next;
      i += 1;
    } else {
      flags[key] = true;
    }
  }
  return { command: positional[0] ?? '', flags };
}

function requireFlag(flags, name) {
  const value = flags[name];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`REFUSED missing --${name}`);
  }
  return value.trim();
}

function numberFlag(flags, name, fallback) {
  const value = flags[name];
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) throw new Error(`REFUSED --${name} must be an integer`);
  return parsed;
}

function loadStore(file) {
  if (!existsSync(file)) throw new Error(`FAILED board store not found: ${file}`);
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`FAILED board store is not JSON: ${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
  return parsed;
}

function loadAgentsText(file = join(ROOT, 'AGENTS.md')) {
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

function saveStore(file, store) {
  const errors = validateBoards(store, loadAgentsText());
  if (errors.length > 0) {
    for (const error of errors) console.error(`FAILED: ${error}`);
    throw new Error(`REFUSED board write rejected by the board rules (${errors.length} problem(s)); nothing was written`);
  }
  writeFileSync(file, `${JSON.stringify(store, null, 2)}\n`);
}

function printOpen(store, tier) {
  const view = describeBoard(store, tier);
  console.log(`board tier ${tier} — ${view.name ?? 'all boards'} (overseer ${view.overseer ?? 'all tier overseers'})`);
  if (tier === 3) {
    for (const board of view.boards) {
      console.log(`\n[${board.id}] ${board.name} — overseer ${board.overseer}`);
      for (const row of board.rows) {
        console.log(`  ${row.at}  ${row.task}  ${row.status}  ${row.agent}  ${row.message}`);
      }
    }
    console.log(`\nTier 2 decisions (${view.decisions.length}):`);
    for (const decision of view.decisions) {
      console.log(`  ${decision.at}  ${decision.task}  ${decision.outcome}  by ${decision.by}: ${decision.reason}`);
    }
    console.log(`\nTier 2 refusals (${view.refusals.length}), closures (${view.closures.length})`);
    return;
  }
  const open = view.open;
  if (open.length === 0) {
    console.log('open items: none');
    return;
  }
  console.log(`open items (${open.length}):`);
  for (const row of open) {
    console.log(`  ${row.at}  ${row.task}  ${row.status}  ${row.agent}  ${row.message}`);
  }
}

function run() {
  const { command, flags } = parseFlags(process.argv.slice(2));
  const file = storePath();
  if (command === 'open') {
    const tier = numberFlag(flags, 'tier', 1);
    const store = loadStore(file);
    const errors = validateBoards(store, loadAgentsText());
    if (errors.length > 0) {
      for (const error of errors) console.error(`FAILED: ${error}`);
      process.exitCode = 1;
      return;
    }
    printOpen(store, tier);
    return;
  }
  const store = loadStore(file);
  if (command === 'start') {
    const row = startTask(store, {
      tier: numberFlag(flags, 'tier', 1),
      agent: requireFlag(flags, 'agent'),
      task: requireFlag(flags, 'task'),
      message: requireFlag(flags, 'message'),
      at: typeof flags.at === 'string' ? flags.at : undefined,
    });
    saveStore(file, store);
    console.log(`accepted ${row.task} by ${row.agent} on tier 1 at ${row.at}`);
  } else if (command === 'needs-help') {
    const question = requireFlag(flags, 'question');
    const row = postNeedsHelp(store, {
      tier: numberFlag(flags, 'tier', 1),
      agent: requireFlag(flags, 'agent'),
      task: requireFlag(flags, 'task'),
      question,
      message: requireFlag(flags, 'message'),
      at: typeof flags.at === 'string' ? flags.at : undefined,
    });
    saveStore(file, store);
    console.log(`needs_help ${row.task} by ${row.agent} on tier 1: ${row.question}`);
  } else if (command === 'escalate') {
    const result = escalate(store, {
      tier: numberFlag(flags, 'tier', 1),
      agent: requireFlag(flags, 'agent'),
      task: requireFlag(flags, 'task'),
      question: requireFlag(flags, 'question'),
      at: typeof flags.at === 'string' ? flags.at : undefined,
    });
    saveStore(file, store);
    console.log(`escalated ${result.tier1.task} from tier 1 to tier 2; reviewer ${result.tier2.agent}`);
  } else if (command === 'decide') {
    const decision = decide(store, {
      task: requireFlag(flags, 'task'),
      by: requireFlag(flags, 'agent'),
      outcome: requireFlag(flags, 'outcome'),
      reason: requireFlag(flags, 'reason'),
      at: typeof flags.at === 'string' ? flags.at : undefined,
    });
    saveStore(file, store);
    console.log(`Tier 2 ${decision.outcome} ${decision.task} by ${decision.by}: ${decision.reason}`);
  } else if (command === 'act') {
    const row = actAsVp(store, {
      agent: requireFlag(flags, 'agent'),
      task: requireFlag(flags, 'task'),
      status: requireFlag(flags, 'status'),
      message: requireFlag(flags, 'message'),
      question: typeof flags.question === 'string' ? flags.question : undefined,
      at: typeof flags.at === 'string' ? flags.at : undefined,
    });
    saveStore(file, store);
    console.log(`tier 3 ${row.status} ${row.task} by ${row.agent} at ${row.at}`);
  } else if (command === 'close-refusal') {
    const closure = closeRefusal(store, {
      by: requireFlag(flags, 'agent'),
      task: requireFlag(flags, 'task'),
      message: requireFlag(flags, 'message'),
      at: typeof flags.at === 'string' ? flags.at : undefined,
    });
    saveStore(file, store);
    console.log(`main VP closed Tier 2 refusal ${closure.task} at ${closure.at}`);
  } else {
    throw new Error(
      `REFUSED unknown command "${command}"; use open, start, needs-help, escalate, decide, act or close-refusal`,
    );
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    run();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
