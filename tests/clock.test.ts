// PURPOSE: Test file that checks clock.test for aave-keeper-base.
/**
 * Dual time: UTC and the same moment in America/Los_Angeles.
 *
 * Chenzo reads times in California, so a timestamp is never UTC-only and never
 * local-only. The example in the policy is pinned here at both sides of the
 * winter/summer boundary.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dualTime, losAngelesTime } from '../src/clock.js';

test('the same moment is reported in UTC and California local time (PST)', () => {
  assert.equal(losAngelesTime('2026-12-18T04:03:00.000Z'), '2026-12-17 08:03 PM PST');
  assert.deepEqual(dualTime('2026-12-18T04:03:00.000Z'), {
    utc: '2026-12-18T04:03:00.000Z',
    losAngeles: '2026-12-17 08:03 PM PST',
  });
});

test('summer uses PDT and keeps the correct local clock', () => {
  assert.equal(losAngelesTime('2026-07-01T19:03:00.000Z'), '2026-07-01 12:03 PM PDT');
});

test('an invalid date fails loudly instead of printing a wrong time', () => {
  assert.throws(() => losAngelesTime('not-a-date'), /invalid date/);
});
