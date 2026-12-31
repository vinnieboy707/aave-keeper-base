// PURPOSE: The keeper's own heartbeat, written by the keeper and read by self-repair.
/**
 * The keeper's own heartbeat, written by the keeper and read by self-repair.
 *
 * A repair rule may only act on a measurement, and "the keeper is dead" is not a
 * measurement unless something was written while it was alive. This file is that
 * record: one small JSON object per pass, replaced atomically, holding the pid,
 * the time and the pass number. Self-repair reads the age of this object and the
 * liveness of the pid; it never infers a death from a quiet log, because a quiet
 * market writes nothing to the audit chain either.
 *
 * The write is atomic (temp file, then rename) so a reader never sees half an
 * object. Nothing here signs, sends or contacts the network.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** The default location. `state/` is runtime output and is never committed. */
export const HEARTBEAT_PATH = 'state/keeper-heartbeat.json';

export interface Heartbeat {
  pid: number;
  /** Milliseconds since the epoch, from the writer's clock. */
  at: number;
  pass: number;
  dryRun: boolean;
}

/** `KEEPER_HEARTBEAT_FILE`, or the default. */
export function heartbeatPath(env: NodeJS.ProcessEnv = process.env): string {
  const value = env.KEEPER_HEARTBEAT_FILE?.trim();
  return value === undefined || value === '' ? HEARTBEAT_PATH : value;
}

/** Replaces the heartbeat in one step: a reader sees the old object or the new one. */
export function writeHeartbeat(file: string, beat: Heartbeat): void {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  writeFileSync(temp, `${JSON.stringify(beat)}\n`);
  renameSync(temp, file);
}

/**
 * The heartbeat as it was written, or `undefined` when there is none or it is not
 * a heartbeat. `undefined` is a refusal for every rule that needs it: a damaged
 * file is not evidence that the keeper is alive or dead.
 */
export function readHeartbeat(file: string): Heartbeat | undefined {
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  // strict: a missing heartbeat file is reported as undefined; every rule reads that as absent and fails closed
  } catch {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  // strict: a damaged heartbeat file is reported as undefined, never guessed at
  } catch {
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null) return undefined;
  const record = parsed as Partial<Heartbeat>;
  if (typeof record.pid !== 'number' || typeof record.at !== 'number') return undefined;
  if (typeof record.pass !== 'number' || typeof record.dryRun !== 'boolean') return undefined;
  if (!Number.isInteger(record.pid) || record.pid <= 0) return undefined;
  if (!Number.isFinite(record.at)) return undefined;
  return { pid: record.pid, at: record.at, pass: record.pass, dryRun: record.dryRun };
}

/** How long ago the heartbeat was written. A clock that went backwards reads as 0. */
export function heartbeatAgeMs(beat: Heartbeat, now: number): number {
  return Math.max(0, now - beat.at);
}
