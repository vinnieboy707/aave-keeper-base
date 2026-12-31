// PURPOSE: Test file that checks active listening.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import {
  ACTIVE_LISTENING_AUTO_RESTART,
  ACTIVE_LISTENING_MAX_AGE_MS,
  ACTIVE_LISTENING_RETRY_BACKOFF_MS,
  ACTIVE_LISTENING_RETRY_COUNT,
  LISTENER_PARTS,
  checkActiveListening,
  formatListeningFailure,
} from '../src/active-listening.js';

describe('active listening gate', () => {
  it('passes when every part has a fresh heartbeat', () => {
    const now = 1_000_000;
    const heartbeats = LISTENER_PARTS.map((part) => ({ part, lastSeenMs: now - 1_000, lastSeenPt: '2026-12-23 01:00:00 PST' }));
    const result = checkActiveListening(heartbeats, now);
    assert.equal(result.ok, true);
    assert.equal(result.failures.length, 0);
  });

  it('fails loudly with part name and last seen PT when a heartbeat is missing', () => {
    const now = 1_000_000;
    const heartbeats = LISTENER_PARTS.slice(1).map((part) => ({ part, lastSeenMs: now - 1_000, lastSeenPt: '2026-12-23 01:00:00 PST' }));
    const result = checkActiveListening(heartbeats, now);
    assert.equal(result.ok, false);
    assert.ok(result.failures.some((f) => f.part === 'eth-block-watch'));
    const f = result.failures.find((x) => x.part === 'eth-block-watch')!;
    assert.equal(f.lastSeenPt, 'never');
    assert.match(formatListeningFailure(f), /eth-block-watch/);
  });

  it('fails when a heartbeat is stale, naming the part and PT time', () => {
    const now = 1_000_000;
    const heartbeats = LISTENER_PARTS.map((part) => ({
      part,
      lastSeenMs: now - (part === 'queue-poller' ? 60_000 : 1_000),
      lastSeenPt: part === 'queue-poller' ? '2026-12-23 00:59:00 PST' : '2026-12-23 01:00:00 PST',
    }));
    const result = checkActiveListening(heartbeats, now);
    assert.equal(result.ok, false);
    const f = result.failures.find((x) => x.part === 'queue-poller')!;
    assert.equal(f.lastSeenPt, '2026-12-23 00:59:00 PST');
    assert.match(formatListeningFailure(f), /queue-poller/);
  });

  it('keeps the strict settings in place', () => {
    assert.equal(ACTIVE_LISTENING_MAX_AGE_MS, 30000);
    assert.equal(ACTIVE_LISTENING_RETRY_COUNT, 5);
    assert.equal(ACTIVE_LISTENING_RETRY_BACKOFF_MS, 250);
    assert.equal(ACTIVE_LISTENING_AUTO_RESTART, true);
  });

  it('the active-listening check passes on the current tree', () => {
    const result = spawnSync(process.execPath, ['scripts/active-listening-check.mjs'], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr || result.stdout);
  });

  it('the always-on gate fails when a restart, lock, dry-run, dead-report or death-loop rule is removed', () => {
    const root = resolve('.');
    const script = resolve('scripts/active-listening-check.mjs');
    const files = [
      'package.json',
      'AGENTS.md',
      'docs/ACTIVE-LISTENING.md',
      'docs/FIRE-GUARDRAILS.md',
      'docs/FLASH-LENDER-CHARTS.md',
      'docs/REVERT-TAXONOMY.md',
      'src/active-listening.ts',
      'src/continuous-runner.ts',
      'src/fire-guardrails.ts',
      'src/runner-health.ts',
      'scripts/continuous-runner.ts',
      'deploy/systemd/keeper.service',
      'deploy/termux/install-autostart.sh',
      'deploy/termux/install-boot.sh',
      'deploy/termux/keeper-supervisor.sh',
    ];
    const mutations: { file: string; token: string }[] = [
      { file: 'deploy/systemd/keeper.service', token: 'Restart=always' },
      { file: 'scripts/continuous-runner.ts', token: 'acquireRunnerLock' },
      { file: 'scripts/continuous-runner.ts', token: "const allowSubmit = process.env.DRY_RUN === 'false'" },
      { file: 'src/continuous-runner.ts', token: 'reportToChenzo' },
      { file: 'deploy/termux/keeper-supervisor.sh', token: 'DEATH LOOP' },
      { file: 'src/fire-guardrails.ts', token: 'OPERATOR_HARD_CEILING_USD = 150' },
      { file: 'AGENTS.md', token: 'Fire guardrails (m374)' },
    ];
    for (const mutation of mutations) {
      const dir = mkdtempSync(join(tmpdir(), 'always-on-gate-'));
      try {
        for (const file of files) {
          const to = join(dir, file);
          mkdirSync(dirname(to), { recursive: true });
          copyFileSync(join(root, file), to);
        }
        const target = join(dir, mutation.file);
        const before = readFileSync(target, 'utf8');
        assert.ok(before.includes(mutation.token), `${mutation.file} must contain ${mutation.token} before mutation`);
        writeFileSync(target, before.split(mutation.token).join('REMOVED_BY_TEST'));
        const result = spawnSync(process.execPath, [script, dir], { encoding: 'utf8' });
        assert.equal(result.status, 1, `${mutation.file} without ${mutation.token} must fail the gate`);
        assert.match(result.stderr, /check failed/);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });
});
