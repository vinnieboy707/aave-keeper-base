#!/usr/bin/env node
// PURPOSE: Operator script that runs headstart go for aave-keeper-base.
/**
 * The 72-hour head-start measurement as one command.
 *
 *   npm run headstart:go
 *
 * Runs the measurement in bounded chunks — four hours by default — and resumes
 * the same clock after each one, so it does not need a host that stays up for
 * three days. Progress and the checkpoint live in `logs/`; the runner already
 * refuses to start a second chunk via `logs/headstart.lock`, and this wrapper
 * checks the same lock before spending anything. Ctrl-C ends the current chunk
 * cleanly; running the command again continues where it stopped.
 *
 * Nothing is signed and nothing is sent: the runner refuses to start unless
 * DRY_RUN is true.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const STATE = 'logs/headstart-state.json';
const SUMMARY = 'logs/headstart-summary.json';
const LOCK = 'logs/headstart.lock';
const HOUR_MS = 3_600_000;
/** 4 h chunks: long enough to keep downtime small, short enough to survive a host. */
const CHUNK_MS = Math.max(10 * 60_000, Number(process.env.HEADSTART_CHUNK_MINUTES ?? 240) * 60_000);
const MAX_CHUNKS = 40;

function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  // strict: a signal-0 failure means the lock holder is gone; main then starts a fresh chunk for that lock
  } catch {
    return false;
  }
}

function readState() {
  if (!existsSync(STATE)) return undefined;
  try {
    return JSON.parse(readFileSync(STATE, 'utf8'));
  } catch (err) {
    console.error(`[headstart:go] state file unreadable (${err instanceof Error ? err.message : String(err)}); starting a clean measurement`);
    return undefined;
  }
}

function hours(ms) {
  return `${(Math.max(0, ms) / HOUR_MS).toFixed(2)} h`;
}

/** Set when Ctrl-C arrives: pause this chunk, then stop instead of starting another. */
let interrupted = false;

function runChunk(resume, limitMs) {
  return new Promise((resolve) => {
    const args = ['--import', 'tsx', 'scripts/headstart.ts', '--hours', '72'];
    if (resume) args.push('--resume');
    const child = spawn(process.execPath, args, { stdio: 'inherit' });
    const timer = setTimeout(() => {
      console.log(`\n[headstart:go] chunk time is up; pausing cleanly (SIGTERM)`);
      child.kill('SIGTERM');
    }, limitMs);
    const forward = () => {
      interrupted = true;
      child.kill('SIGTERM');
    };
    // A terminal stops a chunk with SIGINT; systemd stops a unit with SIGTERM.
    // Forwarding only SIGINT orphaned the child on `systemctl stop`, which left
    // the lock behind and let the next start race the dying chunk.
    process.once('SIGINT', forward);
    process.once('SIGTERM', forward);
    child.on('exit', (code, signal) => {
      clearTimeout(timer);
      process.removeListener('SIGINT', forward);
      process.removeListener('SIGTERM', forward);
      resolve(code ?? (signal === null ? 1 : 0));
    });
  });
}

async function main() {
  if (existsSync(LOCK)) {
    const pid = Number(readFileSync(LOCK, 'utf8').trim());
    if (alive(pid)) {
      console.log(`A chunk is already running (pid ${pid}). Nothing started.`);
      console.log('Check it with: npm run status');
      return;
    }
  }

  let previous = undefined;
  for (let chunk = 1; chunk <= MAX_CHUNKS; chunk += 1) {
    const state = readState();
    if (state?.finishedAt) break;
    const remaining = state === undefined ? undefined : state.startedAt + state.durationMs - Date.now();
    if (remaining !== undefined && remaining <= 0) break;

    const resume = state !== undefined;
    const limit = Math.min(CHUNK_MS, remaining ?? CHUNK_MS);
    console.log(`\n[headstart:go] chunk ${chunk}: ${resume ? 'resuming' : 'starting'} — up to ${hours(limit)} this chunk`);
    if (remaining !== undefined) console.log(`[headstart:go] ${hours(remaining)} left in the 72-hour window`);

    const code = await runChunk(resume, limit);
    if (code !== 0) {
      console.error(`[headstart:go] the chunk exited ${code}; stopping. Run "npm run status" to see why.`);
      process.exitCode = code;
      return;
    }

    if (interrupted) {
      console.log('[headstart:go] interrupted: the chunk was paused. Run the same command again to continue; the clock does not restart.');
      return;
    }

    const after = readState();
    if (after?.finishedAt) break;
    if (previous !== undefined && after !== undefined && after.counters?.sweeps === previous.counters?.sweeps) {
      console.error('[headstart:go] the chunk made no progress; stopping instead of looping. Run "npm run status".');
      process.exitCode = 1;
      return;
    }
    previous = after;
  }

  const state = readState();
  if (state?.finishedAt) {
    console.log(`\n[headstart:go] the 72-hour window is complete. Read ${SUMMARY} — byVerdictSmall is the answer.`);
  } else {
    console.log('\n[headstart:go] stopped before the window ended. Run the same command again to continue; the clock does not restart.');
  }
}

main().catch((err) => {
  console.error(`[headstart:go] ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
