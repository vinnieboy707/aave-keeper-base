// PURPOSE: Test file that checks prepared routes.test for aave-keeper-base.
/**
 * Prepared routes: ready before the block, thrown away the moment a fact moves.
 *
 * The test that matters most is the last one: a route is only sent when every
 * input is exactly what it was built from. Each other case removes one input.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  GAS_TOLERANCE_BPS,
  HEALTH_TOLERANCE_BPS,
  PRICE_TOLERANCE_BPS,
  bpsDiff,
  routeVerdict,
  type PreparedRoute,
  type RouteObservation,
} from '../src/prepared-routes.js';

function prepared(overrides: Partial<PreparedRoute> = {}): PreparedRoute {
  return {
    position: '0x00000000000000000000000000000000000000aa',
    calldata: '0xabcdef',
    blockNumber: 68_000_000n,
    priceUsd: 3_000,
    healthFactor: 0.98,
    nonce: 7,
    gasLimit: 350_000n,
    tipWei: 100_000_000n,
    builtAtMs: 1_000,
    ...overrides,
  };
}

function observed(overrides: Partial<RouteObservation> = {}): RouteObservation {
  return {
    exists: true,
    priceUsd: 3_000,
    healthFactor: 0.98,
    nonce: 7,
    gasLimit: 350_000n,
    tipWei: 100_000_000n,
    nowMs: 1_050,
    ...overrides,
  };
}

describe('a route that is still current', () => {
  it('passes and reports its age', () => {
    const verdict = routeVerdict(prepared(), observed());
    assert.equal(verdict.ok, true);
    if (!verdict.ok) return;
    assert.equal(verdict.ageMs, 50);
  });
});

describe('a route that must be thrown away', () => {
  it('refuses a position that is no longer liquidatable', () => {
    const verdict = routeVerdict(prepared(), observed({ exists: false }));
    assert.equal(verdict.ok, false);
    if (verdict.ok) return;
    assert.equal(verdict.reason, 'position_gone');
  });

  it('refuses a spent nonce', () => {
    const verdict = routeVerdict(prepared(), observed({ nonce: 8 }));
    assert.equal(verdict.ok, false);
    if (verdict.ok) return;
    assert.equal(verdict.reason, 'nonce_changed');
    assert.match(verdict.detail, /cannot land/);
  });

  it('refuses a route older than its ttl', () => {
    const verdict = routeVerdict(prepared(), observed({ nowMs: 1_100 }), { ttlMs: 50 });
    assert.equal(verdict.ok, false);
    if (verdict.ok) return;
    assert.equal(verdict.reason, 'expired');
  });

  it('refuses a price that moved more than the tolerance', () => {
    const moved = 3_000 * (1 + PRICE_TOLERANCE_BPS / 10_000 + 0.0001);
    const verdict = routeVerdict(prepared(), observed({ priceUsd: moved }));
    assert.equal(verdict.ok, false);
    if (verdict.ok) return;
    assert.equal(verdict.reason, 'price_moved');
  });

  it('accepts a price that moved inside the tolerance', () => {
    const moved = 3_000 * (1 + PRICE_TOLERANCE_BPS / 10_000 / 2);
    assert.equal(routeVerdict(prepared(), observed({ priceUsd: moved })).ok, true);
  });

  it('refuses a health factor that moved past its tolerance', () => {
    const moved = 0.98 * (1 - HEALTH_TOLERANCE_BPS / 10_000 - 0.0001);
    const verdict = routeVerdict(prepared(), observed({ healthFactor: moved }));
    assert.equal(verdict.ok, false);
    if (verdict.ok) return;
    assert.equal(verdict.reason, 'health_changed');
  });

  it('refuses a gas estimate that moved past its tolerance', () => {
    const moved = 350_000n + 350_000n / 10n; // 10% is far over the 5% limit
    const verdict = routeVerdict(prepared(), observed({ gasLimit: moved }));
    assert.equal(verdict.ok, false);
    if (verdict.ok) return;
    assert.equal(verdict.reason, 'gas_changed');
  });

  it('refuses a tip that changed, even when the gas limit did not', () => {
    const verdict = routeVerdict(prepared(), observed({ tipWei: 101_000_000n }));
    assert.equal(verdict.ok, false);
    if (verdict.ok) return;
    assert.equal(verdict.reason, 'gas_changed');
    assert.ok(GAS_TOLERANCE_BPS > 0);
  });
});

describe('the arithmetic', () => {
  it('measures a move in basis points of the expected value', () => {
    assert.equal(bpsDiff(100, 100), 0);
    assert.equal(bpsDiff(101, 100), 100);
    assert.equal(bpsDiff(99, 100), 100);
    assert.equal(bpsDiff(100, 0), Number.POSITIVE_INFINITY);
  });

  it('takes its ttl from the caller, so it does not read the window code', () => {
    const expired = routeVerdict(prepared(), observed({ nowMs: 1_130 }), { ttlMs: 125 });
    assert.equal(expired.ok, false);
    if (expired.ok) return;
    assert.equal(expired.reason, 'expired');
  });

  it('checks the nonce before the clock, because a wrong nonce cannot land at all', () => {
    const verdict = routeVerdict(prepared(), observed({ nonce: 9, nowMs: 9_999 }), { ttlMs: 10 });
    assert.equal(verdict.ok, false);
    if (verdict.ok) return;
    assert.equal(verdict.reason, 'nonce_changed');
  });
});
