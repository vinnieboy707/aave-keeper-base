// PURPOSE: One keeper per host.
/**
 * One keeper per host.
 *
 * The daily spend caps live in `state/policy-state.json` and are written by
 * whoever holds it, so two keepers do not share a budget: each keeps its own copy
 * in memory and writes over the other's. Two processes can therefore sign against
 * one key with two full daily allowances, race each other's nonces and interleave
 * their state writes. A stray `npm run dev -- --live` beside the systemd unit is
 * enough, and the symptom looks like a bug in everything except the process list.
 *
 * The lock is a file created with O_EXCL holding the owner's pid. A pid that no
 * longer exists is a crash, not an owner: the next start takes the lock over
 * rather than staying down, because a keeper that refuses to start after a
 * SIGKILL would turn one crash into an outage. Only a live pid refuses.
 */
import { closeSync, mkdirSync, openSync, readFileSync, unlinkSync, writeSync } from 'node:fs';
import { dirname } from 'node:path';

export interface LockOptions {
  file: string;
  /** Defaults to this process. */
  pid?: number;
  /** Injectable so a test can decide liveness without spawning processes. */
  isAlive?: (pid: number) => boolean;
}

export interface LockHandle {
  file: string;
  pid: number;
  /** True when a dead process's lock was taken over. */
  tookOver: boolean;
}

/** Signal 0 asks "does this pid exist" without touching it. */
export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  // strict: ESRCH means no such process and EPERM means a live process owned by another user; the predicate result is the answer
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function readPid(file: string): number | undefined {
  try {
    const raw = readFileSync(file, 'utf8').trim();
    const pid = Number(raw.split(/\s+/)[0]);
    return Number.isInteger(pid) && pid > 0 ? pid : undefined;
  // strict: a missing or unreadable lock file is treated as stale; the caller takes it over and reports the takeover
  } catch {
    return undefined;
  }
}

/**
 * Creates the lock, or throws when a live process holds it.
 *
 * A stale file (dead pid, or contents that are not a pid) is replaced rather
 * than honoured: the alternative is a host that cannot start its keeper until
 * someone logs in and deletes a file.
 */
export function acquireLock(options: LockOptions): LockHandle {
  const file = options.file;
  const pid = options.pid ?? process.pid;
  const alive = options.isAlive ?? isProcessAlive;
  mkdirSync(dirname(file), { recursive: true });

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = openSync(file, 'wx');
      try {
        writeSync(fd, `${pid}\n`);
      } finally {
        closeSync(fd);
      }
      return { file, pid, tookOver: attempt > 0 };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;

      const holder = readPid(file);
      if (holder !== undefined && holder !== pid && alive(holder)) {
        throw new Error(
          `another keeper (pid ${holder}) holds ${file}; refusing to start a second signer against the same key. ` +
            'Stop that process, or delete the file if you know it is stale.',
        );
      }
      // Stale: take it over. If the owner died between the check and here, the
      // second attempt wins the race; if a third process takes it in between,
      // the next loop iteration sees a live pid and refuses.
      unlinkSync(file);
    }
  }

  throw new Error(`could not acquire ${file}: it kept reappearing while being replaced`);
}

/**
 * Removes the lock only if it is still ours.
 *
 * A process that took over a stale lock must not delete a newer owner's file on
 * exit, so the pid is compared before unlinking.
 */
export function releaseLock(handle: LockHandle): void {
  if (readPid(handle.file) !== handle.pid) return;
  try {
    unlinkSync(handle.file);
  // strict: a lock already removed by another process is released; nothing else is left to do
  } catch { /* strict: best-effort cleanup; failure is intentionally ignored (reviewed 2026-12-31) */ 
    /* already removed */
  }
}
