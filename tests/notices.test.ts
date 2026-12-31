// PURPOSE: Test file that checks notices.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  blockedNotice,
  idleNotice,
  noticeText,
  resolvedNotice,
  shouldSend,
  stableNotice,
  windowFor,
  type SentNotice,
} from '../src/notices.js';

const AT = new Date('2026-12-05T12:00:00.000Z');
const EARLIER = new Date('2026-12-05T06:00:00.000Z');

test('idle says what was scanned and that silence is a result', () => {
  const notice = idleNotice({ at: AT, passes: 4, scanned: 500, candidates: 0, since: EARLIER });
  assert.equal(notice.kind, 'idle');
  assert.equal(notice.level, 'info');
  assert.match(notice.message, /500 borrower\(s\)/);
  assert.match(notice.message, /nothing sent/);
  assert.match(notice.message, /not something broken/);
  assert.match(notice.next, /No action/);
});

test('stability is informational only when nothing was unrecorded', () => {
  const clean = stableNotice({ at: AT, hours: 24, passes: 86_400, executions: 2, failures: 0, unrecorded: 0 });
  assert.equal(clean.level, 'info');
  assert.match(clean.title, /Stable for 24h/);
  assert.match(clean.message, /chain verifies end to end/);
  const dirty = stableNotice({ at: AT, hours: 24, passes: 10, executions: 0, failures: 2, unrecorded: 1 });
  assert.equal(dirty.level, 'warn');
  assert.match(dirty.message, /1 unrecorded/);
  assert.match(dirty.next, /playbook/);
});

test('a resolution names the attempts, the time and the playbook that applied', () => {
  const notice = resolvedNotice({ at: AT, failure: 'rpc_unreachable', attempts: 2, resolvedInMs: 90_000, playbook: 'rpc_unreachable', step: 'dryrun' });
  assert.equal(notice.kind, 'resolved');
  assert.match(notice.title, /Recovered/);
  assert.match(notice.message, /2 automatic attempt/);
  assert.match(notice.message, /1.5m/);
  assert.match(notice.message, /step "dryrun"/);
  assert.match(notice.message, /spend twice/);
});

test('a blocked step reports the ramp position and the resume command', () => {
  const notice = blockedNotice({ at: AT, step: 'fund', reason: 'operator is 0.004 ETH short', playbook: 'insufficient_gas', doneSteps: 4, totalSteps: 16 });
  assert.equal(notice.kind, 'blocked');
  assert.equal(notice.level, 'warn');
  assert.match(notice.message, /4\/16 steps are done/);
  assert.match(notice.message, /every step that does not depend on "fund" has already run/);
  assert.match(notice.next, /--from fund/);
  assert.match(noticeText(notice), /^\[WARN\] Blocked at "fund"/);
});

test('throttling uses the last notice with the same key inside the window', () => {
  const notice = idleNotice({ at: AT, passes: 1, scanned: 10, candidates: 0, since: EARLIER });
  const history: SentNotice[] = [{ key: 'idle', at: EARLIER.toISOString() }];
  assert.equal(shouldSend([], notice, 6 * 3_600_000, AT), true);
  assert.equal(shouldSend(history, notice, 6 * 3_600_000, AT), true);
  assert.equal(shouldSend([{ key: 'idle', at: '2026-12-05T10:00:00.000Z' }], notice, 6 * 3_600_000, AT), false);
  assert.equal(shouldSend(history, notice, 0, AT), true);
  assert.throws(() => shouldSend(history, notice, -1, AT), /non-negative/);
});

test('the cadence is ordered: resolution is fastest, stability slowest', () => {
  assert.ok(windowFor('resolved') < windowFor('blocked'));
  assert.ok(windowFor('blocked') < windowFor('idle'));
  assert.ok(windowFor('idle') < windowFor('stable'));
});
