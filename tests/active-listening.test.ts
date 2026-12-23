import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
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
});
