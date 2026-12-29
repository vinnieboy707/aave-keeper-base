/**
 * Guard for the gas-saving opportunity ranking (2026-12-29).
 *
 * The test fails if Arbitrum opportunities are ranked without a fresh and large
 * measured gap, or if mainnet tip-war arbitrage is ranked ahead of a mainnet
 * liquidation.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  DEFAULT_RANKING_CONFIG,
  arbitrumGapVerdict,
  rankOpportunities,
  type OpportunityCandidate,
} from '../src/opportunity-ranking.js';

const NOW = 1_000_000;

function gap(overrides: Partial<NonNullable<OpportunityCandidate['gap']>> = {}) {
  return {
    measured: true,
    netUsd: 250,
    floorUsd: 50,
    readAtMs: NOW - 5_000,
    block: 100,
    ...overrides,
  };
}

describe('the Arbitrum measured-gap gate', () => {
  it('skips a missing, unmeasured, stale or small Arbitrum gap', () => {
    const cfg = DEFAULT_RANKING_CONFIG;
    assert.equal(arbitrumGapVerdict(undefined, cfg, NOW).ok, false);
    const unmeasured = arbitrumGapVerdict({ measured: false, netUsd: 250, floorUsd: 50, readAtMs: NOW - 1_000 }, cfg, NOW);
    assert.equal(unmeasured.ok, false);
    if (!unmeasured.ok) assert.equal(unmeasured.rule, 'arbitrum_no_measured_gap');
    const stale = arbitrumGapVerdict(gap({ readAtMs: NOW - cfg.maxArbGapAgeMs - 1 }), cfg, NOW);
    assert.equal(stale.ok, false);
    if (!stale.ok) assert.equal(stale.rule, 'arbitrum_gap_stale');
    const small = arbitrumGapVerdict(gap({ netUsd: cfg.minArbGapNetUsd - 1 }), cfg, NOW);
    assert.equal(small.ok, false);
    if (!small.ok) assert.equal(small.rule, 'arbitrum_gap_small');
    const thin = arbitrumGapVerdict(gap({ netUsd: 60, floorUsd: 50 }), cfg, NOW);
    assert.equal(thin.ok, false);
    if (!thin.ok) assert.equal(thin.rule, 'arbitrum_gap_small');
    assert.equal(arbitrumGapVerdict(gap(), cfg, NOW).ok, true);
    assert.ok(cfg.maxArbGapAgeMs > 0);
    assert.ok(cfg.minArbGapNetUsd >= 1);
    assert.ok(cfg.minArbGapOverFloorUsd >= 1);
  });

  it('drops Arbitrum opportunities in the ranking unless the measured gap is fresh and large', () => {
    const candidates: OpportunityCandidate[] = [
      { id: 'arb-stale', chain: 'arbitrum', kind: 'arbitrage', netUsd: 9_000, gap: gap({ readAtMs: NOW - 120_000 }) },
      { id: 'arb-missing', chain: 'arbitrum', kind: 'arbitrage', netUsd: 8_000 },
      { id: 'arb-small', chain: 'arbitrum', kind: 'arbitrage', netUsd: 20, gap: gap({ netUsd: 20 }) },
      { id: 'arb-good', chain: 'arbitrum', kind: 'arbitrage', netUsd: 400, gap: gap() },
      { id: 'main-liq', chain: 'ethereum', kind: 'liquidation', netUsd: 80 },
    ];
    const result = rankOpportunities(candidates, { nowMs: NOW });
    const ids = result.ranked.map((entry) => entry.id);
    assert.ok(ids.includes('arb-good'));
    assert.ok(ids.includes('main-liq'));
    assert.equal(ids.includes('arb-stale'), false);
    assert.equal(ids.includes('arb-missing'), false);
    assert.equal(ids.includes('arb-small'), false);
    assert.deepEqual(
      result.skipped.map((entry) => entry.id).sort(),
      ['arb-missing', 'arb-small', 'arb-stale'],
    );
    for (const skipped of result.skipped) assert.match(skipped.rule, /^arbitrum_/);
  });
});

describe('the mainnet liquidation preference', () => {
  it('ranks a mainnet liquidation ahead of a larger mainnet tip-war arbitrage', () => {
    const result = rankOpportunities(
      [
        { id: 'tip-war', chain: 'ethereum', kind: 'arbitrage', netUsd: 5_000 },
        { id: 'liquidation', chain: 'ethereum', kind: 'liquidation', netUsd: 50 },
      ],
      { nowMs: NOW },
    );
    assert.deepEqual(result.ranked.map((entry) => entry.id), ['liquidation', 'tip-war']);
    assert.equal(result.ranked[0]?.tier, 0);
    assert.ok((result.ranked[1]?.tier ?? 0) > (result.ranked[0]?.tier ?? 0));
    assert.equal(result.skipped.length, 0, 'a mainnet arbitrage is deferred, not silently dropped');
  });

  it('keeps other chains and keeps net descending inside a tier', () => {
    const result = rankOpportunities(
      [
        { id: 'base-arb', chain: 'base', kind: 'arbitrage', netUsd: 300 },
        { id: 'eth-arb-1', chain: 'ethereum', kind: 'arbitrage', netUsd: 400 },
        { id: 'eth-arb-2', chain: 'ethereum', kind: 'arbitrage', netUsd: 900 },
        { id: 'base-liq', chain: 'base', kind: 'liquidation', netUsd: 100 },
      ],
      { nowMs: NOW },
    );
    const ids = result.ranked.map((entry) => entry.id);
    assert.equal(ids[0], 'base-liq');
    assert.ok(ids.indexOf('eth-arb-2') < ids.indexOf('eth-arb-1'));
    assert.ok(ids.includes('base-arb'));
    assert.equal(result.counts.ranked, 4);
    assert.equal(result.counts.skipped, 0);
  });

  it('holds no send or signing code', () => {
    const source = readFileSync('src/opportunity-ranking.ts', 'utf8');
    for (const forbidden of ['sendTransaction', 'sendRawTransaction', 'signTransaction', 'privateKey', 'fetch(']) {
      assert.equal(source.includes(forbidden), false, `src/opportunity-ranking.ts must not contain ${forbidden}`);
    }
  });
});
