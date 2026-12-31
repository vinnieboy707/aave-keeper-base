#!/usr/bin/env node
// PURPOSE: Operator script that runs keeper alive for aave-keeper-base.
/**
 * Read-only keeper liveness check for the phone.
 *
 *   npm run keeper:alive
 *
 * Reads state/keeper.lock (the pid the keeper holds) and
 * state/keeper-heartbeat.json (the heartbeat the keeper writes at most every
 * 5 s). Prints whether the process is alive, the last heartbeat time and its
 * age, and the source and California read time of every value. The stale
 * threshold is the self-repair restart threshold in src/self-repair.ts.
 *
 * Any unreadable file, dead process, mismatched pid or stale heartbeat prints a
 * loud FAILED line with the reason and exits 1. A missing read is never shown
 * as zero or as none, and no age is guessed. This command signs nothing, sends
 * nothing and writes nothing.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { heartbeatAgeMs, heartbeatPath, readHeartbeat, type Heartbeat } from '../src/heartbeat.js';
import { isProcessAlive } from '../src/lock.js';
import { DEFAULT_REPAIR_CONFIG } from '../src/self-repair.js';

const DEFAULT_LOCK_FILE = 'state/keeper.lock';
export const STALE_AFTER_MS = DEFAULT_REPAIR_CONFIG.restartAfterMs;
const THRESHOLD_SOURCE = 'src/self-repair.ts DEFAULT_REPAIR_CONFIG.restartAfterMs';
const LIVENESS_SOURCE = 'src/lock.ts isProcessAlive (signal 0 on this host)';

type LockRead =
  | { ok: true; file: string; pid: number; readAt: number }
  | { ok: false; file: string; readAt: number; reason: string };

type BeatRead =
  | { ok: true; file: string; beat: Heartbeat; readAt: number }
  | { ok: false; file: string; readAt: number; reason: string };

interface KeeperAliveInput {
  lock: LockRead;
  heartbeat: BeatRead;
  now: number;
  isAlive: (pid: number) => boolean;
  thresholdMs?: number;
}

interface KeeperAliveReport {
  status: 'ALIVE' | 'FAILED';
  lines: string[];
  failures: string[];
}

const PACIFIC = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  timeZoneName: 'short',
});

/** A California time with the PST or PDT label, used on every line. */
export function formatPacific(ms: number): string {
  const parts = PACIFIC.formatToParts(new Date(ms));
  const get = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')} ${get('timeZoneName')}`;
}

function firstLine(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.split(/\r?\n/)[0] ?? text;
}

/** `KEEPER_LOCK_FILE`, or state/keeper.lock. The supervisor uses the same name. */
function lockPath(env: NodeJS.ProcessEnv = process.env): string {
  const value = env.KEEPER_LOCK_FILE?.trim();
  return value === undefined || value === '' ? DEFAULT_LOCK_FILE : value;
}

function readLockFile(file: string): LockRead {
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    const reason = code === 'ENOENT' ? 'file is missing' : `could not be read: ${firstLine(error)}`;
    return { ok: false, file, readAt: Date.now(), reason };
  }
  const text = raw.trim();
  const pid = Number(text.split(/\s+/)[0]);
  if (!Number.isInteger(pid) || pid <= 0) {
    return {
      ok: false,
      file,
      readAt: Date.now(),
      reason: `does not hold a positive integer pid (contents: ${JSON.stringify(text.slice(0, 40))})`,
    };
  }
  return { ok: true, file, pid, readAt: Date.now() };
}

function parseJsonText(raw: string): { ok: true } | { ok: false; error: string } {
  try {
    JSON.parse(raw);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: firstLine(error) };
  }
}

function readBeatFile(file: string): BeatRead {
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    const reason = code === 'ENOENT' ? 'file is missing' : `could not be read: ${firstLine(error)}`;
    return { ok: false, file, readAt: Date.now(), reason };
  }
  const beat = readHeartbeat(file);
  if (beat === undefined) {
    const parsed = parseJsonText(raw);
    const reason = parsed.ok
      ? 'is not a valid heartbeat (needs a positive integer pid, a finite at, a numeric pass and a boolean dryRun)'
      : `is not valid JSON: ${parsed.error}`;
    return { ok: false, file, readAt: Date.now(), reason };
  }
  return { ok: true, file, beat, readAt: Date.now() };
}

function evaluateKeeperAlive(input: KeeperAliveInput): KeeperAliveReport {
  const thresholdMs = input.thresholdMs ?? STALE_AFTER_MS;
  const failures: string[] = [];
  const lines: string[] = [
    'keeper alive check: read-only — reads the keeper lock and heartbeat files; signs nothing, sends nothing, writes nothing. All times are California time.',
  ];
  const lock = input.lock;
  const beatRead = input.heartbeat;
  let beat: Heartbeat | undefined;
  let ageMs: number | undefined;

  if (!lock.ok) {
    failures.push(`keeper process state is UNKNOWN — ${lock.file} cannot be read: ${lock.reason}`);
    lines.push(
      `keeper process    : FAILED — ${lock.file} cannot be read: ${lock.reason} — source ${lock.file} read ${formatPacific(lock.readAt)}; liveness check not run`,
    );
  } else {
    const alive = input.isAlive(lock.pid);
    if (!alive) {
      failures.push(`keeper process is dead — pid ${lock.pid} from ${lock.file} is not alive (signal 0)`);
      lines.push(
        `keeper process    : FAILED — pid ${lock.pid} from ${lock.file} is not alive — source ${lock.file} read ${formatPacific(lock.readAt)}; liveness ${LIVENESS_SOURCE} checked ${formatPacific(input.now)}`,
      );
    } else {
      lines.push(
        `keeper process    : UP — pid ${lock.pid} — source ${lock.file} read ${formatPacific(lock.readAt)}; liveness ${LIVENESS_SOURCE} checked ${formatPacific(input.now)}`,
      );
    }
  }

  if (!beatRead.ok) {
    failures.push(`heartbeat is UNKNOWN — ${beatRead.file} cannot be read: ${beatRead.reason}`);
    lines.push(
      `last heartbeat    : FAILED — ${beatRead.file} cannot be read: ${beatRead.reason} — source ${beatRead.file} read ${formatPacific(beatRead.readAt)}`,
    );
  } else {
    beat = beatRead.beat;
    ageMs = heartbeatAgeMs(beat, input.now);
    lines.push(
      `last heartbeat    : ${formatPacific(beat.at)} (at=${beat.at} ms) — source ${beatRead.file} read ${formatPacific(beatRead.readAt)}`,
    );
    lines.push(
      `heartbeat age     : ${ageMs} ms (${(ageMs / 1000).toFixed(1)} s) — source local clock ${formatPacific(input.now)} minus heartbeat at ${beat.at}; threshold ${thresholdMs} ms from ${THRESHOLD_SOURCE}`,
    );
    lines.push(
      `heartbeat detail  : pid ${beat.pid}, pass ${beat.pass}, mode ${beat.dryRun ? 'DRY RUN' : 'LIVE'} — source ${beatRead.file} read ${formatPacific(beatRead.readAt)}`,
    );
    if (lock.ok && beat.pid !== lock.pid) {
      failures.push(
        `heartbeat pid ${beat.pid} from ${beatRead.file} does not match keeper lock pid ${lock.pid} from ${lock.file}`,
      );
    }
    if (ageMs > thresholdMs) {
      failures.push(
        `heartbeat is stale — age ${ageMs} ms is above threshold ${thresholdMs} ms (heartbeat source ${beatRead.file} read ${formatPacific(beatRead.readAt)}; age source local clock ${formatPacific(input.now)} minus heartbeat at ${beat.at})`,
      );
    }
  }

  if (failures.length === 0 && lock.ok && beatRead.ok && beat !== undefined && ageMs !== undefined) {
    lines.push(
      `result            : ALIVE — keeper process pid ${lock.pid} is up and the heartbeat is fresh (age ${ageMs} ms at or below threshold ${thresholdMs} ms)`,
    );
    return { status: 'ALIVE', lines, failures };
  }
  for (const failure of failures) lines.push(`FAILED: ${failure}`);
  lines.push(`result            : FAILED — the keeper is not confirmed alive and beating`);
  return { status: 'FAILED', lines, failures };
}

function runKeeperAliveCheck(
  env: NodeJS.ProcessEnv = process.env,
  now: number = Date.now(),
): KeeperAliveReport {
  const lock = readLockFile(lockPath(env));
  const heartbeat = readBeatFile(heartbeatPath(env));
  return evaluateKeeperAlive({ lock, heartbeat, now, isAlive: isProcessAlive });
}

function main(): void {
  const report = runKeeperAliveCheck(process.env, Date.now());
  for (const line of report.lines) console.log(line);
  if (report.status !== 'ALIVE') process.exitCode = 1;
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main();
}
