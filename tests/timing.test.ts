// PURPOSE: Test file that checks timing.test for aave-keeper-base.
/**
 * Timing policy: the clocks must not be interchangeable.
 *
 * A duration is measured on the monotonic clock, evidence is located by block
 * and block timestamp, a stale read cannot date an observation, and a negative
 * lead is an anomaly rather than a head start. The checkpoint must also accept
 * the older file shape, because the running measurement predates these fields.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Address } from 'viem';
import { emptyCounters, newState, parseState, serializeState } from '../src/headstart.js';
import { clockSkewMs, headStartMs, hostOf, leadStats, median, observationStaleness, TIMING } from '../src/timing.js';

const USER = '0x00000000000000000000000000000000000000aa' as Address;

describe('timing constants', () => {
  it('pins every documented timing constant to its value', () => {
    // docs/TIMING.md states these. A change here is a measurement change, so it
    // must arrive with an edit to that page and to this test together.
    assert.equal(TIMING.blockTimeMs, 200);
    assert.equal(TIMING.maxClockSkewMs, 2_500);
    assert.equal(TIMING.maxObservationLagMs, 4_000);
    assert.equal(TIMING.eventPollMs, 1_000);
    assert.equal(TIMING.sampleCap, 5_000);
  });
});

describe('clock policy', () => {
  it('reports skew in both directions against the block seal time', () => {
    const blockTs = 1_800_000_000;
    assert.equal(clockSkewMs(blockTs * 1_000 + 120, blockTs), 120);
    assert.equal(clockSkewMs(blockTs * 1_000 - 300, blockTs), -300);
  });

  it('marks a block stale only beyond the policy limit', () => {
    const blockTs = 1_800_000_000;
    const fresh = observationStaleness({ localNowMs: blockTs * 1_000 + TIMING.maxObservationLagMs, blockTimestampSec: blockTs });
    assert.equal(fresh.stale, false);
    assert.equal(fresh.ageMs, TIMING.maxObservationLagMs);

    const stale = observationStaleness({ localNowMs: blockTs * 1_000 + TIMING.maxObservationLagMs + 1, blockTimestampSec: blockTs });
    assert.equal(stale.stale, true);

    // A clock behind the chain is just as suspect as one ahead of it.
    const behind = observationStaleness({ localNowMs: blockTs * 1_000 - TIMING.maxObservationLagMs - 1, blockTimestampSec: blockTs });
    assert.equal(behind.stale, true);
  });
});

describe('millisecond head start', () => {
  it('measures between block timestamps', () => {
    assert.equal(headStartMs(1_800_000_000, 1_800_000_002), 2_000);
    assert.equal(headStartMs(1_800_000_000, 1_800_000_000), 0);
  });

  it('refuses a negative or missing lead instead of reporting it', () => {
    assert.equal(headStartMs(1_800_000_002, 1_800_000_000), null);
    assert.equal(headStartMs(undefined, 1_800_000_000), null);
    assert.equal(headStartMs(1_800_000_000, undefined), null);
  });
});

describe('statistics', () => {
  it('medians even and odd samples and reports the range', () => {
    assert.equal(median([]), 0);
    assert.equal(median([300]), 300);
    assert.equal(median([1_000, 400, 600]), 600);
    assert.equal(median([1_000, 400]), 700);
    assert.deepEqual(leadStats([1_000, 400, 600]), { n: 3, min: 400, median: 600, max: 1_000 });
    assert.equal(leadStats([]), null);
  });

  it('keeps the host and drops a key-bearing path', () => {
    assert.equal(hostOf('https://base-mainnet.g.alchemy.com/v2/secret'), 'base-mainnet.g.alchemy.com');
    assert.equal(hostOf('not a url'), null);
    assert.equal(hostOf(undefined), null);
  });
});

describe('checkpoint compatibility', () => {
  it('loads a state file written before the timing fields existed', () => {
    const state = newState(1_800_000_000_123, 3_600_000);
    state.watchlist = [USER];
    const legacy = JSON.parse(serializeState(state)) as Record<string, unknown>;
    delete legacy.clockSkewMs;
    delete legacy.rpcHost;
    delete legacy.leadSamples;
    delete (legacy.counters as Record<string, unknown>).staleObservations;

    const parsed = parseState(JSON.stringify(legacy));
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.state.clockSkewMs, null);
    assert.equal(parsed.state.rpcHost, null);
    assert.deepEqual(parsed.state.leadSamples, []);
    assert.equal(parsed.state.counters.staleObservations, 0);
    assert.equal(parsed.state.startedAt, 1_800_000_000_123);
  });

  it('round-trips the timing fields', () => {
    const state = newState(1_800_000_000_000, 3_600_000);
    state.clockSkewMs = -42;
    state.rpcHost = 'base-rpc.publicnode.com';
    state.leadSamples = [400, 1_200];
    state.counters = { ...emptyCounters(), staleObservations: 3 };
    state.observations = { [USER.toLowerCase()]: { block: '66790001', blockTs: 1_800_000_000, healthFactor: 0.98, debtUsd: 410.5 } };

    const parsed = parseState(serializeState(state));
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.state.clockSkewMs, -42);
    assert.equal(parsed.state.rpcHost, 'base-rpc.publicnode.com');
    assert.deepEqual(parsed.state.leadSamples, [400, 1_200]);
    assert.equal(parsed.state.counters.staleObservations, 3);
    assert.equal(parsed.state.observations[USER.toLowerCase()]?.blockTs, 1_800_000_000);
  });

  it('rejects a malformed lead sample or clock field rather than guessing', () => {
    const state = newState(1_800_000_000_000, 3_600_000);
    const badLead = { ...state, leadSamples: [1, 'two'] };
    const badClock = { ...state, clockSkewMs: 'soon' };
    assert.equal(parseState(JSON.stringify(badLead)).ok, false);
    assert.equal(parseState(JSON.stringify(badClock)).ok, false);
  });
});
