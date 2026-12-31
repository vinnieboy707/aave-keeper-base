// PURPOSE: Test file that checks headstart state.test for aave-keeper-base.
/**
 * Resume rules for the head-start measurement.
 *
 * The point of these tests is that a restart cannot quietly reset the evidence:
 * the clock is anchored to the saved start, a finished run refuses to run again,
 * and a missing or unreadable checkpoint starts clean *visibly*.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Address } from 'viem';
import {
  decodeObservations,
  emptyCounters,
  encodeObservations,
  endsAtOf,
  newState,
  parseState,
  planStart,
  serializeState,
  type Observation,
} from '../src/headstart.js';

const HOUR = 3_600_000;
const USER = '0x00000000000000000000000000000000000000aa' as Address;

function stateStartedHoursAgo(hours: number, durationMs = 72 * HOUR) {
  return newState(Date.now() - hours * HOUR, durationMs);
}

describe('planStart', () => {
  it('resumes the same clock instead of starting a new one', () => {
    const now = Date.now();
    const saved = newState(now - 2 * HOUR, 72 * HOUR);
    const plan = planStart({ resume: true, raw: serializeState(saved), now, durationMs: 72 * HOUR, durationGiven: false });

    assert.equal(plan.kind, 'resume');
    if (plan.kind !== 'resume') return;
    // 70 hours left, and the end is the original start plus 72 hours.
    assert.equal(plan.remainingMs, 70 * HOUR);
    assert.equal(plan.endsAt, saved.startedAt + 72 * HOUR);
    assert.equal(plan.state.startedAt, saved.startedAt);
    assert.equal(endsAtOf(plan.state), plan.endsAt);
  });

  it('measures --hours from the saved start, not from now', () => {
    const now = Date.now();
    const saved = newState(now - 5 * HOUR, 72 * HOUR);
    const plan = planStart({ resume: true, raw: serializeState(saved), now, durationMs: 72 * HOUR, durationGiven: true });

    assert.equal(plan.kind, 'resume');
    if (plan.kind !== 'resume') return;
    assert.equal(plan.remainingMs, 67 * HOUR);
    assert.equal(plan.endsAt, saved.startedAt + 72 * HOUR);
  });

  it('carries the saved duration when no flag is given on resume', () => {
    const now = Date.now();
    const saved = newState(now - HOUR, 3 * HOUR);
    const plan = planStart({ resume: true, raw: serializeState(saved), now, durationMs: 72 * HOUR, durationGiven: false });
    assert.equal(plan.kind, 'resume');
    if (plan.kind !== 'resume') return;
    assert.equal(plan.remainingMs, 2 * HOUR);
  });

  it('refuses to restart a run that already finished', () => {
    const saved = stateStartedHoursAgo(80);
    saved.finishedAt = saved.startedAt + 72 * HOUR;
    const plan = planStart({ resume: true, raw: serializeState(saved), now: Date.now(), durationMs: 72 * HOUR, durationGiven: false });

    assert.equal(plan.kind, 'completed');
    if (plan.kind !== 'completed') return;
    assert.equal(plan.finishedAt, saved.finishedAt);
  });

  it('refuses a run whose window has elapsed even without a finish mark', () => {
    const saved = stateStartedHoursAgo(73);
    const plan = planStart({ resume: true, raw: serializeState(saved), now: Date.now(), durationMs: 72 * HOUR, durationGiven: false });
    assert.equal(plan.kind, 'completed');
    if (plan.kind !== 'completed') return;
    assert.equal(plan.finishedAt, null);
  });

  it('refuses when a shorter --hours is already used up', () => {
    const saved = stateStartedHoursAgo(3, 72 * HOUR);
    const plan = planStart({ resume: true, raw: serializeState(saved), now: Date.now(), durationMs: 2 * HOUR, durationGiven: true });
    assert.equal(plan.kind, 'completed');
  });

  it('starts clean and says so when there is no state file', () => {
    const now = Date.now();
    const plan = planStart({ resume: true, raw: undefined, now, durationMs: 72 * HOUR, durationGiven: false });

    assert.equal(plan.kind, 'start');
    if (plan.kind !== 'start') return;
    assert.match(plan.note, /no saved state/i);
    assert.match(plan.note, /clean/i);
    assert.equal(plan.state.startedAt, now);
    assert.equal(plan.state.cursor, '0');
  });

  it('starts clean and says so when the state file is corrupt', () => {
    for (const raw of ['{"version":1,"startedAt":', 'not json at all', '{"version":99}']) {
      const plan = planStart({ resume: true, raw, now: Date.now(), durationMs: 72 * HOUR, durationGiven: false });
      assert.equal(plan.kind, 'start');
      if (plan.kind !== 'start') continue;
      assert.match(plan.note, /unusable/i);
      assert.match(plan.note, /clean/i);
      assert.equal(plan.state.cursor, '0');
    }
  });

  it('starts a new clock without --resume and says the saved state is replaced', () => {
    const saved = stateStartedHoursAgo(2);
    const now = Date.now();
    const plan = planStart({ resume: false, raw: serializeState(saved), now, durationMs: 72 * HOUR, durationGiven: true });

    assert.equal(plan.kind, 'start');
    if (plan.kind !== 'start') return;
    assert.match(plan.note, /replaced/i);
    assert.equal(plan.state.startedAt, now);
  });
});

describe('state file', () => {
  it('round-trips the cursor, watchlist, borrower index, observations and counters', () => {
    const state = newState(1_800_000_000_000, 72 * HOUR);
    state.cursor = '66790000';
    state.watchlist = [USER];
    state.borrowers = [USER, '0x00000000000000000000000000000000000000bb' as Address];
    state.observations = encodeObservations(
      new Map<string, Observation>([[USER.toLowerCase(), { block: 66_790_001n, healthFactor: 0.98, debtUsd: 410.5 }]]),
    );
    state.counters = { ...emptyCounters(), sweeps: 900, events: 40, smallEvents: 33, readErrors: 2 };
    state.counters.byVerdictSmall.early = 4;

    const parsed = parseState(serializeState(state));
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;

    assert.equal(parsed.state.cursor, '66790000');
    assert.deepEqual(parsed.state.watchlist, [USER]);
    assert.equal(parsed.state.borrowers.length, 2);
    assert.equal(parsed.state.counters.byVerdictSmall.early, 4);
    assert.equal(parsed.state.counters.sweeps, 900);
    // Block numbers survive as exact bigints, not rounded JSON numbers.
    const observations = decodeObservations(parsed.state.observations);
    assert.equal(observations.get(USER.toLowerCase())?.block, 66_790_001n);
  });

  it('keeps the start time exact across a save and load', () => {
    const state = newState(1_800_000_000_123, 72 * HOUR);
    const parsed = parseState(serializeState(state));
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.state.startedAt, 1_800_000_000_123);
    assert.equal(endsAtOf(parsed.state), 1_800_000_000_123 + 72 * HOUR);
  });

  it('rejects a file with a bad cursor or half-written arrays', () => {
    const state = newState(1_800_000_000_000, HOUR);
    const badCursor = { ...state, cursor: '0x10' };
    const badWatchlist = { ...state, watchlist: 'nope' };
    assert.equal(parseState(JSON.stringify(badCursor)).ok, false);
    assert.equal(parseState(JSON.stringify(badWatchlist)).ok, false);
  });
});
