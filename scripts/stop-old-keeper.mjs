#!/usr/bin/env node
// PURPOSE: Operator script that runs stop old keeper for aave-keeper-base.
/**
 * Stops any old keeper before a live start: pm2 keeper apps, pid files
 * (state/keeper.lock, state/keeper.pid) and raw keeper processes in this repo.
 * SIGTERM first, then SIGKILL after 4 s. A survivor is FAILED and exits 1.
 * --dry-run prints the plan only. No secret value is read or printed.
 */
import { existsSync, readFileSync, readdirSync, readlinkSync, unlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const dry = process.argv.includes('--dry-run');
const self = process.pid;

/** A process belongs to this repo only when its cwd is readable and equals the repo root. */
export function belongsToRepo(cwd, root) {
  if (typeof cwd !== 'string' || cwd.trim() === '') return false;
  return resolve(cwd) === resolve(root);
}

export function isKeeperProcess(cmdline) {
  if (typeof cmdline !== 'string' || cmdline.trim() === '') return false;
  if (/stop-old-keeper|phone-live|tests?[\\/]/.test(cmdline)) return false;
  return /(?:src[\\/]index\.ts|dist[\\/]index\.js|keeper-supervisor\.sh)/.test(cmdline);
}

function procCmdline(pid) {
  try { return readFileSync(`/proc/${pid}/cmdline`, 'utf8').replace(/\0/g, ' ').trim(); } catch {
    // strict: an unreadable /proc cmdline is treated as not a keeper
    return '';
  }
}
function procCwd(pid) {
  try { return readlinkSync(`/proc/${pid}/cwd`); } catch {
    // strict: an unreadable /proc cwd lets cmdline matching decide
    return undefined;
  }
}
function alive(pid) {
  try {
    process.kill(pid, 0);
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const state = stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3);
    return state !== 'Z';
  } catch {
    // strict: a gone or unreadable pid is not alive
    return false;
  }
}
function sleep(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

function keeperPids() {
  const found = new Map();
  for (const pid of readdirSync('/proc')) {
    if (!/^\d+$/.test(pid)) continue;
    const n = Number(pid);
    if (n === self || n <= 1) continue;
    const cwd = procCwd(n);
    // strict: an unreadable cwd belongs to another user or chat, never this repo
    if (!belongsToRepo(cwd, ROOT)) continue;
    if (isKeeperProcess(procCmdline(n))) found.set(n, 'raw');
  }
  const files = [process.env.KEEPER_LOCK_FILE || 'state/keeper.lock', process.env.KEEPER_PID_FILE || 'state/keeper.pid'];
  for (const file of files) {
    if (!existsSync(file)) continue;
    const pid = Number(readFileSync(file, 'utf8').trim().split(/\s+/)[0]);
    if (Number.isSafeInteger(pid) && pid > 1 && pid !== self && alive(pid)) {
      const cmd = procCmdline(pid);
      if (cmd === '' || isKeeperProcess(cmd)) found.set(pid, file);
    }
  }
  return [...found.entries()].map(([pid, source]) => ({ pid, source }));
}

function stopPm2() {
  const probe = spawnSync('pm2', ['jlist'], { encoding: 'utf8', timeout: 15000 });
  if (probe.error !== undefined || probe.status !== 0) return { names: [], failures: [] };
  let apps;
  try { apps = JSON.parse(probe.stdout || '[]'); } catch {
    // strict: the failure is returned in failures as a FAILED line that makes the script exit 1
    return { names: [], failures: ['FAILED pm2 jlist output is not JSON'] };
  }
  const names = apps.map((app) => app?.name).filter((name) => typeof name === 'string' && /keeper/i.test(name));
  const failures = [];
  for (const name of names) {
    if (dry) { console.log(`old keeper pm2 plan: delete ${name}`); continue; }
    const del = spawnSync('pm2', ['delete', name], { encoding: 'utf8', timeout: 30000 });
    if (del.status !== 0) failures.push(`FAILED pm2 delete ${name}: ${String(del.stderr || del.stdout).slice(0, 120)}`);
    else console.log(`old keeper pm2 stopped: ${name}`);
  }
  return { names, failures };
}

function main() {
const pm2 = stopPm2();
const failures = [...pm2.failures];
let pids = keeperPids();
if (dry) {
  for (const { pid, source } of pids) console.log(`old keeper plan: stop pid ${pid} (${source})`);
  if (pids.length === 0 && pm2.names.length === 0) console.log('old keeper: none running');
  process.exit(failures.length > 0 ? 1 : 0);
}
if (pids.length === 0 && pm2.names.length === 0) {
  console.log('old keeper: none running');
} else {
  for (const { pid, source } of pids) {
    try { process.kill(pid, 'SIGTERM'); console.log(`old keeper: SIGTERM pid ${pid} (${source})`); }
    catch (error) {
      failures.push(`FAILED stop pid ${pid}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline && pids.some(({ pid }) => alive(pid))) sleep(100);
  for (const { pid, source } of pids) {
    if (alive(pid)) {
      try { process.kill(pid, 'SIGKILL'); console.log(`old keeper: SIGKILL pid ${pid} (${source})`); }
      catch (error) {
        failures.push(`FAILED kill pid ${pid}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  sleep(200);
  for (const { pid } of pids) if (alive(pid)) failures.push(`FAILED old keeper pid ${pid} is still running after SIGKILL`);
  for (const file of [process.env.KEEPER_LOCK_FILE || 'state/keeper.lock', process.env.KEEPER_PID_FILE || 'state/keeper.pid']) {
    if (!existsSync(file)) continue;
    const pid = Number(readFileSync(file, 'utf8').trim().split(/\s+/)[0]);
    if (!alive(pid)) { try { unlinkSync(file); } catch {
      // strict: the pid file is already gone; nothing is left to remove
    } }
  }
}
// Re-scan after pm2 delete: its child keeper can still hold a raw pid.
const late = keeperPids().filter(({ pid }) => alive(pid));
for (const { pid, source } of late) {
  try { process.kill(pid, 'SIGKILL'); console.log(`old keeper: SIGKILL late pid ${pid} (${source})`); }
  catch (error) {
    failures.push(`FAILED kill late pid ${pid}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
sleep(200);
for (const { pid, source } of late) if (alive(pid)) failures.push(`FAILED old keeper pid ${pid} (${source}) is still running`);
if (failures.length > 0) {
  for (const line of failures) console.error(line);
  process.exit(1);
}
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main();
