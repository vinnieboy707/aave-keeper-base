// PURPOSE: Test file that checks lock.test for aave-keeper-base.
/**
 * The single-instance lock: two keepers must never sign against one key.
 *
 * The daily caps live in a state file each process holds in memory, so a second
 * keeper is a second full budget. These tests pin the three cases that decide
 * whether a start is safe: a free lock, a lock held by a live process, and a lock
 * left behind by a process that no longer exists (a SIGKILL), which must be taken
 * over rather than turning one crash into an outage.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { acquireLock, isProcessAlive, releaseLock } from '../src/lock.js';

const dirs: string[] = [];
function tempLock(): string {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-lock-'));
  dirs.push(dir);
  return join(dir, 'state', 'keeper.lock');
}

after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('the keeper lock', () => {
  it('creates the lock with its own pid and releases it', () => {
    const file = tempLock();
    const handle = acquireLock({ file, pid: 4242 });

    assert.equal(handle.pid, 4242);
    assert.equal(handle.tookOver, false);
    assert.equal(readFileSync(file, 'utf8').trim(), '4242');

    releaseLock(handle);
    assert.equal(existsSync(file), false);
  });

  it('refuses a second keeper while the holder is alive', () => {
    const file = tempLock();
    const alive = (pid: number): boolean => pid === 1111;
    acquireLock({ file, pid: 1111, isAlive: alive });

    assert.throws(() => acquireLock({ file, pid: 2222, isAlive: alive }), /another keeper \(pid 1111\) holds/);
    // The refused process must not have damaged the holder's file.
    assert.equal(readFileSync(file, 'utf8').trim(), '1111');
  });

  it('takes over a lock left by a dead process, and says so', () => {
    const file = tempLock();
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, '999999\n');

    const handle = acquireLock({ file, pid: 3333, isAlive: () => false });

    assert.equal(handle.tookOver, true);
    assert.equal(readFileSync(file, 'utf8').trim(), '3333');
  });

  it('takes over a lock whose contents are not a pid', () => {
    const file = tempLock();
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, 'not a pid\n');

    const handle = acquireLock({ file, pid: 4444, isAlive: () => true });

    assert.equal(handle.tookOver, true);
    assert.equal(readFileSync(file, 'utf8').trim(), '4444');
  });

  it('does not delete a newer owner\'s lock on exit', () => {
    const file = tempLock();
    const handle = acquireLock({ file, pid: 5555, isAlive: () => false });
    mkdirSync(dirname(file), { recursive: true });
    // Another process took over after ours exited.
    writeFileSync(file, '6666\n');

    releaseLock(handle);

    assert.equal(readFileSync(file, 'utf8').trim(), '6666');
  });

  it('answers liveness without signalling the process', () => {
    assert.equal(isProcessAlive(0), false);
    assert.equal(isProcessAlive(-1), false);
    assert.equal(isProcessAlive(process.pid), true);
  });
});
