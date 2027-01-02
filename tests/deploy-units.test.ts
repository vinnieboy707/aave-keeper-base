// PURPOSE: Test file that checks deploy units.test for aave-keeper-base.
/**
 * The always-on deployment contract.
 *
 * Three units run this system on a host: the keeper, the 72-hour measurement and
 * the dashboard. A unit file is configuration nothing type-checks, and it fails
 * silently: a lost `Restart=`, an `ExecStart` naming the one-shot runner instead
 * of the resuming wrapper, a key pasted into the unit, a write path the sandbox
 * forbids. These tests read the shipped units and fail on those shapes here,
 * rather than on a host at 03:00.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { newState, planStart, serializeState } from '../src/headstart.js';

const DIR = 'deploy/systemd';
const HOUR = 3_600_000;
/** The units that must stay up, as opposed to the oneshot review unit. */
const SERVICES = ['keeper-dashboard.service', 'keeper-headstart.service', 'keeper.service'];
/** Every service the deploy directory ships, including the oneshot review pass. */
const ALL_SERVICES = [...SERVICES, 'keeper-review.service', 'aave-keeper-jobs.service', 'aave-keeper-crossing-watch.service', 'aave-keeper-liquidation-oracle.service'].sort();

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts?: Record<string, string> };
const unit = (name: string): string => readFileSync(`${DIR}/${name}`, 'utf8');

/** `Key=value` pairs outside comments and section headers. Later keys do not win here; these units do not repeat one. */
function directives(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#') || line.startsWith('[')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    out.set(line.slice(0, eq), line.slice(eq + 1).trim());
  }
  return out;
}

/** Every relative path named on an ExecStart line, so a renamed script fails here. */
function execTargets(exec: string): string[] {
  return exec
    .split(/\s+/)
    .filter((part) => /^(scripts|src|dist)\//.test(part))
    .map((part) => part.replace(/^--?\w+=/, ''));
}

describe('always-on units', () => {
  it('ships exactly the three services the runbook documents', () => {
    const services = readdirSync(DIR).filter((file) => file.endsWith('.service'));
    assert.deepEqual(services.sort(), ALL_SERVICES);
  });

  it('every service starts at boot, restarts, and stops on SIGTERM', () => {
    for (const name of SERVICES) {
      const text = unit(name);
      const keys = directives(text);
      const where = `${name}: `;
      assert.equal(keys.get('Type'), 'simple', `${where}Type must be simple, not a forking guess`);
      assert.equal(keys.get('User'), 'keeper', `${where}service must not run as root`);
      assert.equal(keys.get('WorkingDirectory'), '/srv/keeper', `${where}needs an absolute checkout`);
      assert.equal(keys.get('EnvironmentFile'), '/etc/keeper/keeper.env', `${where}secrets belong in one root-owned file`);
      assert.ok((keys.get('ExecStart') ?? '').startsWith('/usr/bin/env '), `${where}ExecStart must not depend on a shell or npm shim`);
      assert.ok(['always', 'on-failure'].includes(keys.get('Restart') ?? ''), `${where}a unit with no restart policy is not always-on`);
      assert.equal(keys.get('KillSignal'), 'SIGTERM', `${where}the keeper must be allowed to finish its tick`);
      assert.match(keys.get('TimeoutStopSec') ?? '', /^\d+$/, `${where}a stop timeout must be a number of seconds`);
      assert.match(text, /\[Install\][\s\S]*WantedBy=multi-user\.target/, `${where}must be enableable for boot`);
      assert.match(text, /ProtectSystem=strict/, `${where}the filesystem must be read-only by default`);
    }
  });

  it('the keeper runs the compiled entry point that `npm start` runs', () => {
    const keys = directives(unit('keeper.service'));
    assert.equal(keys.get('ExecStart'), `/usr/bin/env ${pkg.scripts?.start ?? ''}`);
    assert.match(keys.get('ExecStart') ?? '', /dist\/index\.js$/, 'the keeper runs the build, not tsx');
    assert.equal(keys.get('Restart'), 'always', 'a keeper stops on a signal, not on a bad night');
  });

  it('the measurement restarts the resuming wrapper, never the runner', () => {
    const exec = directives(unit('keeper-headstart.service')).get('ExecStart') ?? '';
    assert.match(exec, /scripts\/headstart-go\.mjs$/, 'the unit must start the chunking wrapper');
    assert.doesNotMatch(exec, /headstart\.ts/, 'starting scripts/headstart.ts directly resets the 72-hour clock');
    assert.equal(directives(unit('keeper-headstart.service')).get('Restart'), 'on-failure', 'exit 0 means the window is complete');
    for (const target of execTargets(exec)) {
      assert.ok(existsSync(target), `ExecStart names a missing file: ${target}`);
    }
  });

  it('the wrapper pauses on the signal systemd actually sends', () => {
    // Found by running `systemctl stop`'s signal against the wrapper: it
    // forwarded SIGINT only, so SIGTERM killed the parent, orphaned the chunk
    // and left logs/headstart.lock for the next start to trip over.
    const wrapper = readFileSync('scripts/headstart-go.mjs', 'utf8');
    assert.match(wrapper, /process\.once\('SIGTERM', forward\)/, 'the wrapper must forward SIGTERM to the chunk');
    assert.match(wrapper, /process\.once\('SIGINT', forward\)/, 'SIGINT must keep working for an interactive run');
  });

  it('no unit carries a secret in an Environment= line', () => {
    for (const name of SERVICES) {
      for (const line of unit(name).split('\n')) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('Environment=')) continue;
        assert.doesNotMatch(trimmed, /(KEY|TOKEN|SECRET|PASSWORD)=/i, `${name} embeds a secret: ${trimmed.split('=')[0]}`);
      }
    }
  });

  it('writes are granted to logs and state, and to nothing else', () => {
    for (const name of ['keeper.service', 'keeper-headstart.service']) {
      const paths = directives(unit(name)).get('ReadWritePaths') ?? '';
      assert.deepEqual(paths.split(/\s+/).filter((part) => part !== ''), ['/srv/keeper/logs', '/srv/keeper/state'], `${name} writes outside its two directories`);
    }
    assert.equal(directives(unit('keeper-dashboard.service')).get('ReadWritePaths'), undefined, 'the dashboard is read-only');
  });

  it('a restart continues the saved clock instead of starting a new window', () => {
    const now = Date.now();
    const saved = newState(now - 30 * HOUR, 72 * HOUR);
    const plan = planStart({ resume: true, raw: serializeState(saved), now, durationMs: 72 * HOUR, durationGiven: false });
    assert.equal(plan.kind, 'resume');
    if (plan.kind !== 'resume') return;
    assert.equal(plan.state.startedAt, saved.startedAt, 'the start is anchored to the checkpoint');
    assert.equal(plan.remainingMs, 42 * HOUR, 'a restart 30 hours in leaves 42 hours, not 72');
  });
});

describe('systemd timers', () => {
  it('every timer names a service that ships with it', () => {
    const timers = readdirSync(DIR).filter((file) => file.endsWith('.timer'));
    assert.ok(timers.length > 0, 'no timer units found');
    for (const timer of timers) {
      const target = directives(unit(timer)).get('Unit');
      assert.ok(target !== undefined && target !== '', `${timer} has no Unit=`);
      assert.ok(existsSync(`${DIR}/${target}`), `${timer} starts ${target}, which does not exist`);
      assert.match(unit(timer), /\[Install\][\s\S]*WantedBy=timers\.target/, `${timer} cannot be enabled`);
    }
  });
});
