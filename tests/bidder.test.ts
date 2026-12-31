// PURPOSE: Test file that checks bidder.test for aave-keeper-base.
/**
 * The bidder: every refusal by name, and the ceiling as a hard edge.
 *
 * A bid is a money decision, so each rule here is a way the keeper must refuse
 * rather than a way it must succeed. The five refusals the doc names are each
 * exercised, plus the arithmetic that decides the tip.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_ROUTE_REVERTS, computeBid, highestWorthPayingWei, type BidRequest } from '../src/bidder.js';

const GWEI = 1_000_000_000n;

/** A trade that clears its floor comfortably: 55 USD profit, 5 USD floor. */
function request(overrides: Partial<BidRequest> = {}): BidRequest {
  return {
    netProfitUsd: 55,
    floorUsd: 5,
    gasLimit: 350_000n,
    baseFeeWei: 10_000_000n, // 0.01 gwei
    ethUsd: 3_000,
    desiredTipWei: GWEI / 10n, // 0.1 gwei
    ceilingTipWei: 15n * GWEI,
    gasEstimateAgeMs: 100,
    maxGasEstimateAgeMs: 1_000,
    balanceWei: 10_000_000_000_000_000n, // 0.01 ETH
    routeReverts: 0,
    ...overrides,
  };
}

describe('the bid', () => {
  it('pays the ask when the profit can afford it', () => {
    const outcome = computeBid(request());
    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    assert.equal(outcome.bid.tipWei, GWEI / 10n);
    assert.equal(outcome.bid.clampedByProfit, false);
    assert.equal(outcome.bid.atCeiling, false);
    assert.ok(outcome.bid.netAfterBidUsd >= 5, `net after bid ${outcome.bid.netAfterBidUsd}`);
  });

  it('clamps the tip to what the floor leaves and says so', () => {
    const outcome = computeBid(request({ netProfitUsd: 5.05, desiredTipWei: 10n * GWEI }));
    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    assert.equal(outcome.bid.clampedByProfit, true);
    assert.ok(outcome.bid.tipWei < 10n * GWEI);
    assert.ok(outcome.bid.netAfterBidUsd >= 5, `leaves ${outcome.bid.netAfterBidUsd}`);
  });

  it('reports the ceiling when the ask lands exactly on it', () => {
    const outcome = computeBid(request({ desiredTipWei: 15n * GWEI }));
    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    assert.equal(outcome.bid.atCeiling, true);
    assert.equal(outcome.bid.tipWei, 15n * GWEI);
  });

  it('never produces a tip above the ceiling, for any profit', () => {
    for (const profit of [5, 6, 10, 55, 500, 5_000]) {
      const outcome = computeBid(request({ netProfitUsd: profit, desiredTipWei: 15n * GWEI }));
      if (!outcome.ok) continue;
      assert.ok(outcome.bid.tipWei <= 15n * GWEI, `tip ${outcome.bid.tipWei} over the ceiling at profit ${profit}`);
    }
  });
});

describe('the refusals', () => {
  it('refuses a route that reverted twice', () => {
    const outcome = computeBid(request({ routeReverts: MAX_ROUTE_REVERTS }));
    assert.equal(outcome.ok, false);
    if (outcome.ok) return;
    assert.equal(outcome.refusal, 'route_reverted_twice');
    assert.match(outcome.reason, /reverted 2 times/);
  });

  it('still bids after one revert', () => {
    assert.equal(computeBid(request({ routeReverts: 1 })).ok, true);
  });

  it('refuses a stale gas estimate', () => {
    const outcome = computeBid(request({ gasEstimateAgeMs: 5_000 }));
    assert.equal(outcome.ok, false);
    if (outcome.ok) return;
    assert.equal(outcome.refusal, 'gas_estimate_stale');
  });

  it('refuses a gas limit or price that cannot be priced', () => {
    for (const bad of [request({ gasLimit: 0n }), request({ ethUsd: 0 })]) {
      const outcome = computeBid(bad);
      assert.equal(outcome.ok, false);
      if (outcome.ok) return;
      assert.equal(outcome.refusal, 'gas_estimate_stale');
    }
  });

  it('refuses an ask above the ceiling instead of quietly lowering it', () => {
    const outcome = computeBid(request({ desiredTipWei: 20n * GWEI }));
    assert.equal(outcome.ok, false);
    if (outcome.ok) return;
    assert.equal(outcome.refusal, 'bid_over_ceiling');
    assert.match(outcome.reason, /above the 15000000000 wei ceiling/);
  });

  it('refuses when the floor cannot survive even a zero tip', () => {
    const outcome = computeBid(request({ netProfitUsd: 5, floorUsd: 5 }));
    assert.equal(outcome.ok, false);
    if (outcome.ok) return;
    assert.equal(outcome.refusal, 'profit_below_floor_after_bid');
  });

  it('refuses when the balance cannot cover the worst-case gas', () => {
    const outcome = computeBid(request({ balanceWei: 1_000n }));
    assert.equal(outcome.ok, false);
    if (outcome.ok) return;
    assert.equal(outcome.refusal, 'gas_unaffordable');
  });

  it('checks the route before the money, so a dead route is refused as dead', () => {
    const outcome = computeBid(request({ routeReverts: 3, netProfitUsd: 1 }));
    assert.equal(outcome.ok, false);
    if (outcome.ok) return;
    assert.equal(outcome.refusal, 'route_reverted_twice');
  });
});

describe('the highest tip worth paying', () => {
  it('divides the profit headroom by the per-gas cost', () => {
    const highest = highestWorthPayingWei(request({ netProfitUsd: 55, floorUsd: 5 }));
    assert.notEqual(highest, null);
    // 50 USD over 350,000 gas at 3,000 USD per ETH.
    const expected = (50 * 1e18) / (350_000 * 3_000);
    assert.ok(Math.abs(Number(highest ?? 0n) - expected) / expected < 0.001);
  });

  it('returns null when the headroom is gone', () => {
    assert.equal(highestWorthPayingWei(request({ netProfitUsd: 4 })), null);
    assert.equal(highestWorthPayingWei(request({ gasLimit: 0n })), null);
  });
});
