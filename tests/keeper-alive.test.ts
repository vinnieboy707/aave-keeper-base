// PURPOSE: Test file that checks keeper alive.test for aave-keeper-base.
/**
 * The read-only keeper alive check.
 *
 * The command reads the real lock file path and heartbeat file path, checks
 * process liveness with signal 0, and compares the heartbeat age with the
 * self-repair threshold. Alive prints UP, the last heartbeat and the age, each
 * with its source and California read time, and exits 0. Dead, stale,
 * unreadable or mismatched prints a loud FAILED line with the reason and exits
 * non-zero, never a zero or none value for a missing read.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { formatPacific, STALE_AFTER_MS } from '../scripts/keeper-alive.js';
import { DEFAULT_REPAIR_CONFIG } from '../src/self-repair.js';

const ROOT = resolve('.');
const SCRIPT = resolve('scripts/keeper-alive.ts');

function absentPid(): number {
  let pid = 2_000_000;
  while (existsSync(`/proc/${pid}`)) pid -= 1;
  return pid;
}

function tempPaths(): { dir: string; lockFile: string; heartbeatFile: string } {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-alive-'));
  mkdirSync(join(dir, 'state'), { recursive: true });
  return {
    dir,
    lockFile: join(dir, 'state', 'keeper.lock'),
    heartbeatFile: join(dir, 'state', 'keeper-heartbeat.json'),
  };
}

function runCheck(paths: { lockFile: string; heartbeatFile: string }): {
  status: number | null;
  output: string;
} {
  const result = spawnSync(process.execPath, ['--import', 'tsx', SCRIPT], {
    cwd: ROOT,
    env: {
      ...process.env,
      KEEPER_LOCK_FILE: paths.lockFile,
      KEEPER_HEARTBEAT_FILE: paths.heartbeatFile,
    },
    encoding: 'utf8',
    timeout: 60_000,
  });
  return {
    status: result.status,
    output: `${result.stdout ?? ''}${result.stderr ?? ''}`,
  };
}

function writeHeartbeat(
  file: string,
  beat: { pid: number; at: number; pass: number; dryRun: boolean },
): void {
  writeFileSync(file, `${JSON.stringify(beat)}\n`);
}

describe('keeper alive check', () => {
  it('reports an alive keeper with the heartbeat time, age and source of every value', () => {
    assert.equal(STALE_AFTER_MS, DEFAULT_REPAIR_CONFIG.restartAfterMs, 'the check must use the self-repair threshold');
    assert.match(formatPacific(Date.now()), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} (PST|PDT)$/);
    const paths = tempPaths();
    try {
      const now = Date.now();
      writeFileSync(paths.lockFile, `${process.pid}\n`);
      writeHeartbeat(paths.heartbeatFile, { pid: process.pid, at: now - 1_500, pass: 12, dryRun: false });
      const result = runCheck(paths);
      assert.equal(result.status, 0, result.output);
      assert.match(result.output, new RegExp(`keeper process\\s+: UP — pid ${process.pid}`));
      assert.match(result.output, new RegExp(`source ${paths.lockFile.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} read \\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}:\\d{2} (PST|PDT)`));
      assert.match(result.output, /signal 0 on this host/);
      assert.match(result.output, /last heartbeat\s+: \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} (PST|PDT) \(at=\d+ ms\) — source /);
      assert.match(result.output, /heartbeat age\s+: \d+ ms \(\d+\.\d s\) — source local clock /);
      assert.match(result.output, /threshold 120000 ms from src\/self-repair\.ts DEFAULT_REPAIR_CONFIG\.restartAfterMs/);
      assert.match(result.output, /heartbeat detail\s+: pid \d+, pass 12, mode LIVE — source /);
      assert.match(result.output, /result\s+: ALIVE — keeper process pid \d+ is up and the heartbeat is fresh/);
      assert.equal(result.output.includes('FAILED'), false, 'an alive keeper must not print FAILED');
    } finally {
      rmSync(paths.dir, { recursive: true, force: true });
    }
  });

  it('prints FAILED and exits non-zero when the keeper process is dead', () => {
    const paths = tempPaths();
    try {
      const pid = absentPid();
      writeFileSync(paths.lockFile, `${pid}\n`);
      writeHeartbeat(paths.heartbeatFile, { pid, at: Date.now() - 500, pass: 4, dryRun: true });
      const result = runCheck(paths);
      assert.notEqual(result.status, 0, `a dead keeper must exit non-zero: ${result.output}`);
      assert.match(result.output, new RegExp(`FAILED: keeper process is dead — pid ${pid} from .*keeper\\.lock is not alive \\(signal 0\\)`));
      assert.match(result.output, /keeper process\s+: FAILED — /);
      assert.match(result.output, /last heartbeat\s+: \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} (PST|PDT)/);
      assert.equal(/result\s+: ALIVE/.test(result.output), false, 'a dead keeper must not report ALIVE');
    } finally {
      rmSync(paths.dir, { recursive: true, force: true });
    }
  });

  it('prints FAILED and exits non-zero when the heartbeat is stale', () => {
    const paths = tempPaths();
    try {
      const at = Date.now() - 180_000;
      writeFileSync(paths.lockFile, `${process.pid}\n`);
      writeHeartbeat(paths.heartbeatFile, { pid: process.pid, at, pass: 8, dryRun: true });
      const result = runCheck(paths);
      assert.notEqual(result.status, 0, `a stale heartbeat must exit non-zero: ${result.output}`);
      assert.match(result.output, new RegExp(`keeper process\\s+: UP — pid ${process.pid}`));
      const age = /heartbeat age\s+: (\d+) ms/.exec(result.output)?.[1];
      assert.ok(age !== undefined && Number(age) > STALE_AFTER_MS, `the age line must show a stale age: ${result.output}`);
      assert.match(result.output, /FAILED: heartbeat is stale — age \d+ ms is above threshold 120000 ms/);
      assert.match(result.output, /result\s+: FAILED — the keeper is not confirmed alive and beating/);
    } finally {
      rmSync(paths.dir, { recursive: true, force: true });
    }
  });

  it('prints a loud FAILED line and never zero or none when the process or heartbeat is unreadable', () => {
    const paths = tempPaths();
    try {
      // Missing lock file: the process state is unknown, not dead and not zero.
      writeHeartbeat(paths.heartbeatFile, { pid: process.pid, at: Date.now() - 500, pass: 1, dryRun: true });
      let result = runCheck(paths);
      assert.notEqual(result.status, 0, `a missing lock must exit non-zero: ${result.output}`);
      assert.match(result.output, /FAILED: keeper process state is UNKNOWN — .*keeper\.lock cannot be read: file is missing/);
      assert.match(result.output, /keeper process\s+: FAILED — /);
      assert.equal(/\bnone\b/i.test(result.output), false, 'a missing lock must not print none');
      assert.equal(/keeper process\s+:\s+(0|UP)/.test(result.output), false, 'a missing lock must not print 0 or UP');

      // Damaged lock file: an unreadable pid is named, never guessed.
      writeFileSync(paths.lockFile, 'not a pid\n');
      result = runCheck(paths);
      assert.notEqual(result.status, 0, `a damaged lock must exit non-zero: ${result.output}`);
      assert.match(result.output, /FAILED: keeper process state is UNKNOWN — .*keeper\.lock cannot be read: does not hold a positive integer pid/);

      // Missing heartbeat file: heartbeat is unknown and no age is printed.
      writeFileSync(paths.lockFile, `${process.pid}\n`);
      rmSync(paths.heartbeatFile, { force: true });
      result = runCheck(paths);
      assert.notEqual(result.status, 0, `a missing heartbeat must exit non-zero: ${result.output}`);
      assert.match(result.output, /FAILED: heartbeat is UNKNOWN — .*keeper-heartbeat\.json cannot be read: file is missing/);
      assert.match(result.output, /last heartbeat\s+: FAILED — /);
      assert.equal(/heartbeat age\s+:/.test(result.output), false, 'a missing heartbeat must not print an age');
      assert.equal(/\bnone\b/i.test(result.output), false, 'a missing heartbeat must not print none');

      // Damaged heartbeat file: invalid JSON is named and the age is not guessed.
      writeFileSync(paths.heartbeatFile, 'not json\n');
      result = runCheck(paths);
      assert.notEqual(result.status, 0, `a damaged heartbeat must exit non-zero: ${result.output}`);
      assert.match(result.output, /FAILED: heartbeat is UNKNOWN — .*keeper-heartbeat\.json cannot be read: is not valid JSON/);
      assert.equal(/heartbeat age\s+:/.test(result.output), false, 'a damaged heartbeat must not print an age');
      assert.equal(/\bnone\b/i.test(result.output), false, 'a damaged heartbeat must not print none');
    } finally {
      rmSync(paths.dir, { recursive: true, force: true });
    }
  });

  it('prints FAILED and exits non-zero when the heartbeat pid does not match the lock pid', () => {
    const paths = tempPaths();
    try {
      const other = absentPid();
      writeFileSync(paths.lockFile, `${process.pid}\n`);
      writeHeartbeat(paths.heartbeatFile, { pid: other, at: Date.now() - 500, pass: 2, dryRun: true });
      const result = runCheck(paths);
      assert.notEqual(result.status, 0, `a mismatched heartbeat pid must exit non-zero: ${result.output}`);
      assert.match(
        result.output,
        new RegExp(`FAILED: heartbeat pid ${other} from .*keeper-heartbeat\\.json does not match keeper lock pid ${process.pid} from .*keeper\\.lock`),
      );
    } finally {
      rmSync(paths.dir, { recursive: true, force: true });
    }
  });
});
