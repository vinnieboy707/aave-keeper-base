#!/usr/bin/env node
// PURPOSE: Operator script that runs watch dive for aave-keeper-base.
/**
 * watch:dive — run the mainnet dive board every minute and write marks.
 *
 * Marks only go to a local file and stdout; no webhook and no phone push is
 * sent from here. A later cron or phone step can read the marks file.
 *
 *   state/dive-board/marks.jsonl      one JSON mark per line (append only)
 *   state/dive-board/watch-state.json last gap and last marked gap per account
 *
 * Mark kinds:
 *   first_fall  gap to trigger narrowed since the previous cycle
 *   gap_step    gap shrank by at least --step-pct (default 0.25 percentage points)
 *               since the last mark for that account
 *   gap_closed  gap reached 0 or below (market at or below the trigger price)
 *
 * The board script runs at a paced request rate (about 12-16 s per full sweep,
 * far under the RPC host limit) and backs off and switches host on the first
 * 429 or limit error. This watcher waits the rest of the interval after the
 * board finishes. Three board failures in a row with the same error stop the
 * watcher with a named DEATH LOOP message instead of spinning.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  DEFAULT_INTERVAL_MS,
  DEFAULT_STEP_PCT,
  DIVE_BOARD_SCHEMA,
  WATCH_MARKS_PATH,
  WATCH_STATE_PATH,
  applyDiveWatch,
  formatMarkLine,
  parseDiveWatchState,
  serializeDiveMark,
  serializeDiveWatchState,
  summarizeBoard,
} from '../src/dive-board.mjs';

const ROOT = process.cwd();
const MAX_SAME_FAILURES = 3;

function arg(name, fallback) {
  const hit = process.argv.find((value) => value.startsWith(`--${name}=`));
  if (hit !== undefined) return hit.slice(name.length + 3);
  const index = process.argv.indexOf(`--${name}`);
  if (index !== -1 && process.argv[index + 1] !== undefined && !process.argv[index + 1].startsWith('--')) return process.argv[index + 1];
  return fallback;
}

const once = process.argv.includes('--once');
const stepPct = arg('step-pct', DEFAULT_STEP_PCT);
const intervalMs = Number(arg('interval-ms', String(DEFAULT_INTERVAL_MS)));
const maxCycles = Number(arg('max-cycles', '0'));
if (!Number.isFinite(intervalMs) || intervalMs < 5_000) {
  console.error(`FAILED watch:dive: --interval-ms must be at least 5000, got ${String(intervalMs)}`);
  process.exit(2);
}
if (!Number.isInteger(maxCycles) || maxCycles < 0) {
  console.error(`FAILED watch:dive: --max-cycles must be a non-negative integer, got ${String(maxCycles)}`);
  process.exit(2);
}
try {
  // Validate the step before the first board run.
  applyDiveWatch(null, { block: '0', readAtUtc: new Date().toISOString(), accounts: [] }, { stepPct });
} catch (error) {
  console.error(`FAILED watch:dive: invalid --step-pct ${stepPct}: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
}

const statePath = join(ROOT, WATCH_STATE_PATH);
const marksPath = join(ROOT, WATCH_MARKS_PATH);

function loadState() {
  if (!existsSync(statePath)) return null;
  const raw = readFileSync(statePath, 'utf8');
  try {
    return parseDiveWatchState(raw);
  } catch (error) {
    console.error(`${error instanceof Error ? error.message : String(error)} — refusing to overwrite ${WATCH_STATE_PATH}; inspect or remove it`);
    process.exit(1);
  }
}

function lastLine(text) {
  const lines = text.trim().split('\n').filter((line) => line.trim() !== '');
  return lines.length === 0 ? '' : lines[lines.length - 1];
}

function runBoardOnce() {
  const started = Date.now();
  const result = spawnSync(process.execPath, [join(ROOT, 'scripts/dive-board.mjs')], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 240_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return {
    ok: result.status === 0 && result.error === undefined,
    status: result.status,
    signal: result.signal ?? null,
    error: result.error ? String(result.error.message ?? result.error) : null,
    stderr: result.stderr ?? '',
    elapsedMs: Date.now() - started,
  };
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

let previousState = loadState();
let sameFailureSignature = null;
let sameFailureCount = 0;
let cycles = 0;

for (;;) {
  if (once) cycles = 1;
  else if (maxCycles > 0 && cycles >= maxCycles) break;
  else cycles += 1;
  const cycleStarted = Date.now();
  const boardRun = runBoardOnce();
  if (!boardRun.ok) {
    const detail = lastLine(boardRun.stderr) || boardRun.error || `exit status ${String(boardRun.status)}`;
    const line = `FAILED watch:dive: board run failed (exit ${String(boardRun.status)}${boardRun.signal ? `, signal ${boardRun.signal}` : ''}): ${detail}`;
    console.error(line);
    if (detail === sameFailureSignature) sameFailureCount += 1;
    else {
      sameFailureSignature = detail;
      sameFailureCount = 1;
    }
    if (sameFailureCount >= MAX_SAME_FAILURES) {
      console.error(`DEATH LOOP watch:dive: board failed ${sameFailureCount} times in a row with the same error: ${detail}; stopping, no mark written, last state kept`);
      process.exit(2);
    }
    if (once) process.exit(1);
    const waitMs = Math.max(0, intervalMs - (Date.now() - cycleStarted));
    await sleep(waitMs);
    continue;
  }
  sameFailureSignature = null;
  sameFailureCount = 0;

  let board;
  try {
    board = JSON.parse(readFileSync(join(ROOT, 'jobs/dive-board/latest.json'), 'utf8'));
  } catch (error) {
    console.error(`FAILED watch:dive: cannot read jobs/dive-board/latest.json: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
  if (!board || board.schema !== DIVE_BOARD_SCHEMA || typeof board.block !== 'string' || !Array.isArray(board.accounts)) {
    console.error(`FAILED watch:dive: jobs/dive-board/latest.json is not a ${DIVE_BOARD_SCHEMA} board`);
    process.exit(1);
  }
  let applied;
  try {
    applied = applyDiveWatch(previousState, board, { stepPct });
  } catch (error) {
    console.error(`FAILED watch:dive: cannot apply marks: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
  mkdirSync(dirname(statePath), { recursive: true });
  mkdirSync(dirname(marksPath), { recursive: true });
  writeFileSync(statePath, serializeDiveWatchState(applied.state));
  if (applied.marks.length > 0) {
    appendFileSync(marksPath, applied.marks.map((mark) => serializeDiveMark(mark)).join(''));
    for (const mark of applied.marks) console.log(formatMarkLine(mark));
  }
  previousState = applied.state;
  console.log(`${summarizeBoard(board)}; marks ${applied.marks.length} (step ${stepPct}%); marks file ${WATCH_MARKS_PATH}`);
  if (once) break;
  const waitMs = Math.max(0, intervalMs - (Date.now() - cycleStarted));
  await sleep(waitMs);
}
