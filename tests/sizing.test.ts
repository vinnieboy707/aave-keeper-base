// PURPOSE: Test file that checks sizing.test for aave-keeper-base.
/**
 * Sizing: the ticket is a floor, the smallest measured limit is the size.
 *
 * Pure arithmetic, so every number here is the module's own decision — depth
 * share, hard cap, lender capacity, protocol max — rather than a mock of it.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_DEPTH_SHARE_BPS,
  depthLimitUsd,
  peakUsd,
  sizeRefusalLine,
  sizeTrade,
  type SizeCosts,
  type SizeLimits,
} from '../src/sizing.js';

/** cbBTC at block 68,568,292: a 750 bps bonus and a 6.25M USD exit side. */
const COSTS: SizeCosts = {
  bonusBps: 750,
  poolFeeBps: 5,
  flashFeeBps: 0,
  slippageBps: 30,
  floorBps: 10,
  gasUsd: 0.05,
};

const LIMITS: SizeLimits = {
  protocolMaxUsd: 5_000_000,
  ticketUsd: 100_000,
  depthUsd: 6_251_370,
  depthShareBps: DEFAULT_DEPTH_SHARE_BPS,
  hardCapUsd: 1_000_000,
  lenderUsd: 10_000_000,
};

describe('sizeTrade', () => {
  it('sizes to the hard cap when the cap is the smallest measured limit', () => {
    const verdict = sizeTrade({ limits: LIMITS, costs: COSTS });
    assert.equal(verdict.ok, true);
    if (!verdict.ok) return;
    assert.equal(verdict.debtUsd, 1_000_000);
    assert.equal(verdict.binding, 'hard-cap');
    // 704 bps net of the 10 bps floor, less five cents of gas.
    assert.equal(verdict.marginBps, 705);
    assert.equal(Math.round(verdict.netUsd * 100) / 100, 70_499.95);
  });

  it('sizes past the old 100,000 ticket, up to half the measured depth', () => {
    const verdict = sizeTrade({ limits: { ...LIMITS, hardCapUsd: 10_000_000 }, costs: COSTS });
    assert.equal(verdict.ok, true);
    if (!verdict.ok) return;
    assert.equal(verdict.debtUsd, 3_125_685);
    assert.equal(verdict.binding, 'measured-depth');
    // The ticket is a floor, so a size 31x the ticket is not refused.
    assert.ok(verdict.debtUsd > LIMITS.ticketUsd);
  });

  it('sizes a $3M trade down to half the measured depth instead of refusing it', () => {
    // Mainnet wstETH/WETH 0.01% exit pool held $2,078,879 at block 26645964.
    const verdict = sizeTrade({
      limits: {
        ...LIMITS,
        protocolMaxUsd: 3_000_000,
        ticketUsd: 10_000,
        depthUsd: 2_078_879.26,
        hardCapUsd: 5_000_000,
        lenderUsd: 5_000_000,
      },
      costs: COSTS,
    });
    assert.equal(verdict.ok, true);
    if (!verdict.ok) return;
    assert.equal(verdict.binding, 'measured-depth');
    assert.ok(Math.abs(verdict.debtUsd - 1_039_439.63) < 0.01, `sized ${verdict.debtUsd}`);
    assert.ok(verdict.debtUsd < 3_000_000);
  });

  it('takes a size below the measured ticket when the net is above zero', () => {
    // Loose-profit rule (Chenzo, 2027-01-02): the ticket is not a minimum size.
    const verdict = sizeTrade({ limits: { ...LIMITS, depthUsd: 8_000 }, costs: COSTS });
    assert.equal(verdict.ok, true, verdict.ok ? '' : verdict.reason);
    if (!verdict.ok) return;
    assert.equal(verdict.binding, 'measured-depth');
    assert.equal(verdict.debtUsd, 4_000);
    assert.ok(verdict.netUsd > 0, `net ${verdict.netUsd}`);
    assert.equal(sizeRefusalLine('cbBTC', verdict), undefined);
  });

  it('still refuses a size below the ticket when the net is zero or below', () => {
    const verdict = sizeTrade({ limits: { ...LIMITS, depthUsd: 8_000 }, costs: { ...COSTS, gasUsd: 500 } });
    assert.equal(verdict.ok, false);
    if (verdict.ok) return;
    assert.equal(verdict.binding, 'gas');
    assert.match(verdict.reason, /zero or below/);
  });

  it('takes the protocol max when the position is smaller than the ticket', () => {
    const verdict = sizeTrade({ limits: { ...LIMITS, protocolMaxUsd: 6_000 }, costs: COSTS });
    assert.equal(verdict.ok, true);
    if (!verdict.ok) return;
    assert.equal(verdict.debtUsd, 6_000);
    assert.equal(verdict.binding, 'protocol-max');
  });

  it('refuses a route whose costs exceed the bonus, and names every term', () => {
    const verdict = sizeTrade({
      limits: LIMITS,
      costs: { bonusBps: 100, poolFeeBps: 5, flashFeeBps: 5, slippageBps: 30, floorBps: 200, gasUsd: 0.05 },
    });
    assert.equal(verdict.ok, false);
    if (verdict.ok) return;
    assert.equal(verdict.binding, 'fee');
    assert.match(verdict.reason, /bonus 100 - pool 5 - flash 5 - slippage 30 - floor 200 = -140 bps/);
  });

  it('refuses a size whose net does not cover gas', () => {
    const verdict = sizeTrade({
      limits: { ...LIMITS, protocolMaxUsd: 500 },
      costs: { ...COSTS, gasUsd: 50 },
    });
    assert.equal(verdict.ok, false);
    if (verdict.ok) return;
    assert.equal(verdict.binding, 'gas');
    assert.match(verdict.reason, /net -\$15/);
    assert.match(verdict.reason, /\$50 of gas/);
  });

  it('refuses a non-finite input rather than comparing it', () => {
    const verdict = sizeTrade({ limits: { ...LIMITS, depthUsd: Number.NaN }, costs: COSTS });
    assert.equal(verdict.ok, false);
    if (verdict.ok) return;
    assert.match(verdict.reason, /depthUsd must be a finite, non-negative number/);
  });

  it('refuses an asset with no measured ticket', () => {
    const verdict = sizeTrade({ limits: { ...LIMITS, ticketUsd: 0 }, costs: COSTS });
    assert.equal(verdict.ok, false);
    if (verdict.ok) return;
    assert.match(verdict.reason, /no measured ticket/);
  });

  it('lets the lender capacity bind when the vault cannot fill the cap', () => {
    const verdict = sizeTrade({ limits: { ...LIMITS, lenderUsd: 750_000 }, costs: COSTS });
    assert.equal(verdict.ok, true);
    if (!verdict.ok) return;
    assert.equal(verdict.debtUsd, 750_000);
    assert.equal(verdict.binding, 'lender-capacity');
  });
});

describe('depth maths', () => {
  it('takes the configured share of the measured exit side', () => {
    assert.equal(depthLimitUsd(6_251_370, DEFAULT_DEPTH_SHARE_BPS), 3_125_685);
    assert.equal(depthLimitUsd(19_445, 5_000), 9_722.5);
  });

  it('returns the size at which gas is paid for', () => {
    assert.equal(peakUsd(0.05, 705), (0.05 * 10_000) / 705);
    assert.equal(peakUsd(1, 0), Number.POSITIVE_INFINITY);
    assert.equal(peakUsd(0, 705), 0);
  });

  it('returns no line for a size that is taken', () => {
    assert.equal(sizeRefusalLine('cbBTC', sizeTrade({ limits: LIMITS, costs: COSTS })), undefined);
  });
});
