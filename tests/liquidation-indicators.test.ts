// PURPOSE: Test file that checks liquidation indicators.test for aave-keeper-base.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyIndicatorFeedback,
  computeChainIndicators,
  indicatorSummaryText,
  type LiquidationEventInput,
} from '../src/liquidation-indicators.js';

const NOW = Date.UTC(2027, 0, 2, 0, 0, 0);

function event(overrides: Partial<LiquidationEventInput> = {}): LiquidationEventInput {
  return {
    chain: 'base',
    account: '0xabc0000000000000000000000000000000000001',
    block: 1000,
    occurredAtMs: NOW,
    collateralAsset: '0xweth',
    debtAsset: '0xusdc',
    liquidator: '0xliq',
    receiveAToken: false,
    ...overrides,
  };
}

test('indicators: empty input yields zero counts and a full 24-hour distribution', () => {
  const indicators = computeChainIndicators('base', []);
  assert.equal(indicators.totalLiquidations, 0);
  assert.equal(indicators.distinctAccounts, 0);
  assert.equal(indicators.distinctLiquidators, 0);
  assert.deepEqual(indicators.collateralAssets, []);
  assert.deepEqual(indicators.debtAssets, []);
  assert.equal(indicators.hourDistribution.length, 24);
  assert.ok(indicators.hourDistribution.every((bucket) => bucket.count === 0));
});

test('indicators: counts assets, accounts and liquidators and buckets hours', () => {
  const events = [
    event({ account: '0xa', collateralAsset: 'WETH', debtAsset: 'USDC', liquidator: '0xl1', occurredAtMs: Date.UTC(2027, 0, 2, 3, 0, 0) }),
    event({ account: '0xb', collateralAsset: 'WETH', debtAsset: 'WETH', liquidator: '0xl1', occurredAtMs: Date.UTC(2027, 0, 2, 3, 0, 0) }),
    event({ account: '0xa', collateralAsset: 'USDC', debtAsset: 'USDC', liquidator: '0xl2', occurredAtMs: Date.UTC(2027, 0, 2, 15, 0, 0) }),
  ];
  const indicators = computeChainIndicators('base', events);
  assert.equal(indicators.totalLiquidations, 3);
  assert.equal(indicators.distinctAccounts, 2);
  assert.equal(indicators.distinctLiquidators, 2);
  assert.deepEqual(indicators.collateralAssets, [{ asset: 'WETH', count: 2 }, { asset: 'USDC', count: 1 }]);
  assert.deepEqual(indicators.debtAssets, [{ asset: 'USDC', count: 2 }, { asset: 'WETH', count: 1 }]);
  assert.equal(indicators.hourDistribution[3]?.count, 2);
  assert.equal(indicators.hourDistribution[15]?.count, 1);
});

test('indicators: only events for the requested chain are counted', () => {
  const events = [event({ chain: 'base' }), event({ chain: 'arbitrum' })];
  const base = computeChainIndicators('base', events);
  const arb = computeChainIndicators('arbitrum', events);
  assert.equal(base.totalLiquidations, 1);
  assert.equal(arb.totalLiquidations, 1);
});

test('indicators: null assets and liquidators are skipped, not counted as a label', () => {
  const indicators = computeChainIndicators('base', [event({ collateralAsset: null, debtAsset: null, liquidator: null })]);
  assert.deepEqual(indicators.collateralAssets, []);
  assert.deepEqual(indicators.debtAssets, []);
  assert.equal(indicators.distinctLiquidators, 0);
});

test('indicators: no liquidations leaves the rule unchanged', () => {
  const indicators = computeChainIndicators('base', []);
  const adjusted = applyIndicatorFeedback(indicators);
  assert.equal(adjusted.feedback.adjustments.length, 0);
  assert.equal(adjusted.rule.dangerZone, 1.05);
});

test('indicators: five or more liquidations widen the danger zone', () => {
  const events = Array.from({ length: 5 }, (_, index) => event({ account: `0x${index}` }));
  const indicators = computeChainIndicators('base', events, {
    fromBlock: 1,
    toBlock: 10,
    fromMs: Date.UTC(2027, 0, 1),
    toMs: Date.UTC(2027, 0, 2),
  });
  const adjusted = applyIndicatorFeedback(indicators);
  assert.ok(adjusted.feedback.adjustments.includes('danger_zone=1.055'));
  assert.equal(adjusted.rule.dangerZone, 1.055);
});

test('indicators: a dense liquidation window lowers the fall floor', () => {
  const events = Array.from({ length: 10 }, (_, index) => event({ account: `0x${index}` }));
  const indicators = computeChainIndicators('base', events, {
    fromBlock: 1,
    toBlock: 10,
    fromMs: Date.UTC(2027, 0, 1),
    toMs: Date.UTC(2027, 0, 2),
  });
  const adjusted = applyIndicatorFeedback(indicators);
  assert.ok(adjusted.feedback.adjustments.some((a) => a.startsWith('min_fall_per_hour=')));
  assert.ok(adjusted.rule.minFallPerHour < 0.0002);
});

test('indicators: summary text names counts and top assets', () => {
  const events = [event({ collateralAsset: 'WETH', debtAsset: 'USDC' }), event({ collateralAsset: 'WETH', debtAsset: 'USDC' })];
  const indicators = computeChainIndicators('base', events);
  const text = indicatorSummaryText(indicators);
  assert.match(text, /liquidations=2/);
  assert.match(text, /WETH=2/);
  assert.match(text, /USDC=2/);
});
