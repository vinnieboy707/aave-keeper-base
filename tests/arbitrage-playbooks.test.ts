// PURPOSE: Test file that checks arbitrage playbooks.test for aave-keeper-base.
/**
 * Guards for cross-chain batch 2/3 ingest, THORChain rebalancing math, KuCoin
 * cost lines and minimum size, SpreadScan shape, scan cadence, Hummingbot
 * pre-check, per-chain playbooks, bottleneck facts and the Base backrun call.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  CROSS_CHAIN_CLAIMS,
  CROSS_CHAIN_DATASET_CHECK,
  CROSS_CHAIN_FAILED_DOC_READS,
  CROSS_CHAIN_SOURCES,
  EMPTY_BLOCK_SHARE_PCT,
  GAS_BELOW_GROSS_SHARE_PCT,
  HUMMINGBOT_MIN_PROFITABILITY_BPS,
  INVENTORY_FUNDS_NEED,
  KUCOIN_COST_FORMULA,
  KUCOIN_MIN_SIZE_USD_HIGH,
  KUCOIN_MIN_SIZE_USD_LOW,
  MEAN_NO_ARB_BLOCKS,
  OPPORTUNITY_LIFETIME_BLOCKS,
  SPREADSCAN_COLUMNS,
  SPREADSCAN_GAS_BY_CHAIN,
  THORCHAIN_FEE_NOTE,
  THORCHAIN_INFINITE_DRAIN_SHARE,
  THORCHAIN_REBALANCE_HIGH,
  THORCHAIN_REBALANCE_LOW,
  buildCrossChainRouteReport,
  buildSpreadScanTable,
  crossChainDirectedPairs,
  hummingbotPrecheck,
  priceCrossChainRoute,
  scanCadenceForChain,
  thorChainCascade,
  thorChainSlip,
  validateCrossChainRegistry,
  type CrossChainBridgeQuoteRow,
  type CrossChainPriceRead,
} from '../src/cross-chain-radar.js';
import {
  BASE_BACKRUN_MEASUREMENT,
  BOTTLENECK_SOURCES,
  CHAIN_PLAYBOOKS,
  PLAYBOOK_CHAINS,
  SMALL_BOT_EDGES,
  canBaseBackrun,
  validateArbitragePlaybooks,
} from '../src/arbitrage-playbooks.js';

test('cross-chain batch 2/3: 13 sources, 6 failed docs, hard numbers and ACM treated as the same work as arXiv 2501.17335', () => {
  const result = validateCrossChainRegistry();
  assert.deepEqual(result.problems, []);
  assert.equal(result.counts.sources, 13);
  assert.equal(result.counts.failedDocs, 6);
  assert.ok(result.counts.claims >= 100);
  const bySource = new Map(CROSS_CHAIN_SOURCES.map((source) => [source.id, source]));
  const acm = bySource.get('acm-pomacs-3771566');
  assert.ok(acm);
  assert.equal(acm?.sameWorkAs, 'arxiv-2501-17335');
  assert.match(acm?.url ?? '', /^https:\/\/dl\.acm\.org\/doi\/10\.1145\/3771566$/);
  for (const id of [
    'thorchain-arbitrageurs',
    'dexanalytics-cross-chain-tldr',
    'kucoin-cross-chain-arbitrage',
    'acm-pomacs-3771566',
    'genesis-arbitrage-education',
    'binance-square-arbitrage-ways',
    'spreadscan-cex-dex',
    'hummingbot-arbitrage-executor',
    'arxiv-2507-08302',
  ]) {
    const source = bySource.get(id);
    assert.ok(source, `missing source ${id}`);
    assert.equal(source?.status, 'READ');
    assert.match(source?.readAtPt ?? '', /^2026-12-28 \d{2}:\d{2} PST$/);
  }
  const byClaim = new Map(CROSS_CHAIN_CLAIMS.map((item) => [item.id, item]));
  const value = (id: string): string => {
    const row = byClaim.get(id);
    assert.ok(row, `missing claim ${id}`);
    assert.match(row.sourceUrl, /^https:\/\/\S+$/);
    assert.match(row.readAtPt, /^2026-12-28 \d{2}:\d{2} PST$/);
    assert.ok(row.bound.trim().length > 0, `claim ${id} has no bound`);
    return row.value;
  };
  assert.equal(value('thorchain-rebalance-low'), '40');
  assert.equal(value('thorchain-rebalance-high'), '50');
  assert.equal(value('thorchain-example-before'), '1.20');
  assert.equal(value('thorchain-example-after'), '1.00');
  assert.equal(value('thorchain-example-realized'), '1.10');
  assert.equal(value('thorchain-example-slip'), '833.33');
  assert.equal(value('thorchain-example-profit'), '10');
  assert.equal(value('dexanalytics-single-mb'), '108.9');
  assert.equal(value('dexanalytics-cross-mb'), '156.7');
  assert.equal(value('dexanalytics-chains'), '3');
  assert.equal(value('dexanalytics-month'), 'Nov 2024');
  assert.equal(value('dexanalytics-github-bytes'), '5905114');
  assert.equal(value('dexanalytics-github-records'), '3199');
  assert.equal(value('dexanalytics-github-profit'), '103971.63');
  assert.equal(value('kucoin-min-low'), '500');
  assert.equal(value('kucoin-min-high'), '1000');
  assert.equal(value('kucoin-bridge-example'), '20');
  assert.equal(value('acm-same-work'), 'arXiv 2501.17335');
  assert.equal(value('acm-trades'), '242535');
  assert.equal(value('acm-volume'), '868.64');
  assert.equal(value('acm-chains'), '9');
  assert.equal(value('genesis-sections'), '7');
  assert.equal(value('genesis-lessons'), '25');
  assert.equal(value('genesis-glossary'), '56');
  assert.equal(value('genesis-price'), '0');
  assert.equal(value('binance-methods'), '2');
  assert.equal(value('binance-funding-interval'), '8');
  assert.equal(value('binance-funding-rate'), '0.17');
  assert.equal(value('binance-sol-size'), '2');
  assert.equal(value('binance-sol-gap'), '0.0034');
  assert.equal(value('spreadscan-signals'), '8');
  assert.equal(value('spreadscan-average-minutes'), '43.1');
  assert.equal(value('spreadscan-estimate'), '10000');
  assert.equal(value('spreadscan-refresh'), '30');
  assert.equal(value('spreadscan-snapshot'), '2026-12-19 18:00 UTC');
  assert.equal(value('spreadscan-eth-swap'), '0.017');
  assert.equal(value('spreadscan-arbitrum-swap'), '0.031');
  assert.equal(value('spreadscan-optimism-swap'), '0');
  assert.equal(value('spreadscan-base-gwei'), '0.01');
  assert.equal(value('spreadscan-base-swap'), '0.002');
  assert.equal(value('hummingbot-order-size'), '50');
  assert.equal(value('hummingbot-min-profitability'), '0.004');
  assert.equal(value('arxiv-2507-empty-blocks'), '96.5');
  assert.equal(value('arxiv-2507-lifetime'), '1.5');
  assert.equal(value('arxiv-2507-no-arb-duration'), '44.3');
  assert.equal(value('arxiv-2507-gas-below-gross'), '82.971');
  assert.equal(value('arxiv-2507-fee'), '0.3');
  assert.equal(value('arxiv-2507-mode-gas'), '107176');
  const spreadDown = CROSS_CHAIN_FAILED_DOC_READS.find((doc) => doc.id === 'spreadscan-dex-source-down');
  assert.ok(spreadDown);
  assert.equal(spreadDown?.status, 'FAILED');
  const spreadReason = spreadDown?.reason ?? '';
  assert.match(spreadReason, /^FAILED: DEX source was temporarily unavailable/);
  assert.ok(spreadReason.includes('No data yet'));
  assert.equal(CROSS_CHAIN_DATASET_CHECK.free, true);
  assert.equal(CROSS_CHAIN_DATASET_CHECK.httpStatus, 200);
  assert.equal(CROSS_CHAIN_DATASET_CHECK.bytes, 5905114);
  assert.equal(CROSS_CHAIN_DATASET_CHECK.records, 3199);
  assert.equal(CROSS_CHAIN_DATASET_CHECK.rawPipeline.startsWith('NEEDS_KEY:'), true);
  assert.ok(CROSS_CHAIN_DATASET_CHECK.rawPipeline.includes('Allium'));
  assert.ok(CROSS_CHAIN_DATASET_CHECK.driveFolderUrl.includes('1JrzFDDcEy-UCH3ZwxrdbJBWMsFsYf5hM'));
  const badAcm = validateCrossChainRegistry({
    sources: CROSS_CHAIN_SOURCES.map((source) => (source.id === 'acm-pomacs-3771566' ? { ...source, sameWorkAs: 'emergentmind-cross-chain' } : source)),
  });
  assert.equal(badAcm.ok, false);
  assert.ok(badAcm.problems.some((problem) => problem.includes('same work as arXiv 2501.17335')));
});

test('cross-chain pricing: KuCoin cost lines and $500/$1,000 minimum gate', () => {
  assert.equal(KUCOIN_MIN_SIZE_USD_LOW, 500);
  assert.equal(KUCOIN_MIN_SIZE_USD_HIGH, 1000);
  assert.match(KUCOIN_COST_FORMULA, /sell minus buy.*gas on both chains.*bridge fee.*slippage/);
  const tooSmall = priceCrossChainRoute({
    sizeUsd: 400,
    grossSpreadBps: 200,
    bridgeFeeBps: 10,
    bridgeFixedUsd: 0,
    dexFeeBps: 10,
    slippageBps: 30,
    gasOriginUsd: 1,
    gasDestinationUsd: 1,
  });
  assert.equal(tooSmall.ok, true);
  if (!tooSmall.ok) return;
  assert.equal(tooSmall.pricing.netUsd > 0, true);
  assert.equal((tooSmall.pricing.multipleOfBreakeven ?? 0) >= 1.5, true);
  assert.equal(tooSmall.pricing.meetsKuCoinMinimum, false);
  assert.equal(tooSmall.pricing.shot, false);
  assert.match(tooSmall.pricing.verdictReason, /under the KuCoin \$500 minimum/);
  assert.match(tooSmall.pricing.kuCoinMinimumReason, /\$1,000 is recommended/);
  const atLow = priceCrossChainRoute({
    sizeUsd: 500,
    grossSpreadBps: 200,
    bridgeFeeBps: 10,
    bridgeFixedUsd: 0,
    dexFeeBps: 10,
    slippageBps: 30,
    gasOriginUsd: 1,
    gasDestinationUsd: 1,
  });
  assert.equal(atLow.ok, true);
  if (!atLow.ok) return;
  assert.equal(atLow.pricing.meetsKuCoinMinimum, true);
  assert.equal(atLow.pricing.shot, true);
  assert.match(atLow.pricing.kuCoinMinimumReason, /\$500 minimum/);
  assert.equal(atLow.pricing.costLines.gasBothChainsUsd, 2);
  assert.equal(atLow.pricing.costLines.bridgeFeeUsd, 0.5);
  assert.equal(atLow.pricing.costLines.dexFeeUsd, 0.5);
  assert.equal(atLow.pricing.costLines.slippageUsd, 1.5);
  assert.equal(atLow.pricing.costLines.grossUsd, 10);
  assert.equal(atLow.pricing.costLines.netUsd, atLow.pricing.netUsd);
  assert.equal(
    Math.round(
      (atLow.pricing.costLines.grossUsd -
        atLow.pricing.costLines.gasBothChainsUsd -
        atLow.pricing.costLines.bridgeFeeUsd -
        atLow.pricing.costLines.dexFeeUsd -
        atLow.pricing.costLines.slippageUsd) *
        1e6,
    ) / 1e6,
    atLow.pricing.netUsd,
  );
  const high = priceCrossChainRoute({
    sizeUsd: 1000,
    grossSpreadBps: 200,
    bridgeFeeBps: 10,
    bridgeFixedUsd: 0,
    dexFeeBps: 10,
    slippageBps: 30,
    gasOriginUsd: 1,
    gasDestinationUsd: 1,
  });
  assert.equal(high.ok, true);
  if (high.ok) assert.match(high.pricing.kuCoinMinimumReason, /recommended minimum/);
});

test('cross-chain THORChain check: 40% to 50% rebalancing, slip average math and FAILED fee never profitable', () => {
  assert.equal(THORCHAIN_REBALANCE_LOW, 0.4);
  assert.equal(THORCHAIN_REBALANCE_HIGH, 0.5);
  assert.equal(THORCHAIN_INFINITE_DRAIN_SHARE, 0.2);
  const slip = thorChainSlip(1.2, 1.0, 1.0);
  assert.equal(slip.ok, true);
  if (!slip.ok) return;
  assert.equal(slip.value.realizedPriceUsd, 1.1);
  assert.equal(slip.value.slipBps, 833.3333);
  assert.equal(slip.value.profitVsExternalPct, 10);
  const cascade = thorChainCascade({ poolPriceUsd: 1.2, externalPriceUsd: 1.0 });
  assert.equal(cascade.ok, true);
  if (!cascade.ok) return;
  assert.equal(cascade.value.steps.length, 6);
  assert.equal(cascade.value.fractionOfImbalance, 0.45);
  const first = cascade.value.steps[0];
  assert.ok(first);
  assert.equal(first?.beforePriceUsd, 1.2);
  assert.equal(first?.afterPriceUsd, 1.11);
  assert.equal(first?.realizedPriceUsd, 1.155);
  assert.equal(first?.slipBps, 375);
  const last = cascade.value.steps[5];
  assert.ok(last);
  assert.equal((last?.beforePriceUsd ?? 2) < 1.2, true);
  assert.equal((last?.realizedPriceUsd ?? 0) > 1.0, true);
  assert.equal(cascade.value.feeStatus, 'FAILED');
  assert.equal(cascade.value.feeBps, null);
  assert.equal(cascade.value.profitable, false);
  assert.match(cascade.value.reason, /no pool fee number/);
  assert.equal(cascade.value.feeNote, THORCHAIN_FEE_NOTE);
  const low = thorChainCascade({ poolPriceUsd: 1.2, externalPriceUsd: 1.0, fractionOfImbalance: 0.4, steps: 1 });
  assert.equal(low.ok, true);
  if (low.ok) assert.equal(low.value.steps[0]?.afterPriceUsd, 1.12);
  const high = thorChainCascade({ poolPriceUsd: 1.2, externalPriceUsd: 1.0, fractionOfImbalance: 0.5, steps: 1 });
  assert.equal(high.ok, true);
  if (high.ok) assert.equal(high.value.steps[0]?.afterPriceUsd, 1.1);
  const badFraction = thorChainCascade({ poolPriceUsd: 1.2, externalPriceUsd: 1.0, fractionOfImbalance: 0.3 });
  assert.equal(badFraction.ok, false);
  if (!badFraction.ok) assert.match(badFraction.reason, /40% to 50% of the imbalance/);
  const badSlip = thorChainSlip(0, 1, 1);
  assert.equal(badSlip.ok, false);
});

test('cross-chain SpreadScan: table shape, per-chain gas table and FAILED empty table while DEX source is down', () => {
  assert.deepEqual([...SPREADSCAN_COLUMNS], [
    'Pair',
    'CEX price',
    'DEX price',
    'Raw spread (gross)',
    'Fee-adjusted spread (after fee)',
    'Estimate for $10,000 (all-in)',
    'Gas cost',
    'Direction',
    'DEX / Chain',
    'Liquidity',
    'Volume 24h',
    '24h Δ',
  ]);
  assert.equal(SPREADSCAN_GAS_BY_CHAIN.length, 8);
  const gas = new Map(SPREADSCAN_GAS_BY_CHAIN.map((row) => [row.chain, row]));
  assert.equal(gas.get('Ethereum')?.swapUsd, 0.017);
  assert.equal(gas.get('Arbitrum')?.swapUsd, 0.031);
  assert.equal(gas.get('Base')?.swapUsd, 0.002);
  assert.equal(gas.get('Optimism')?.gasPrice, 0);
  assert.equal(gas.get('Solana')?.gasPrice, 5000);
  assert.equal(gas.get('Solana')?.gasPriceUnit, 'lamports per signature');
  const down = buildSpreadScanTable();
  assert.equal(down.status, 'FAILED');
  assert.deepEqual(down.rows, []);
  assert.match(down.reason, /^FAILED: SpreadScan DEX source was temporarily unavailable/);
  assert.equal(down.live.signals24h, 8);
  assert.equal(down.live.averageMinutes, 43.1);
  assert.equal(down.live.dexSource, 'UNAVAILABLE');
  assert.equal(down.live.rows, 0);
  const emptyAvailable = buildSpreadScanTable({ dexSourceAvailable: true, rows: [] });
  assert.equal(emptyAvailable.status, 'FAILED');
  assert.match(emptyAvailable.reason, /no rows were supplied/);
  const row = {
    pair: 'ETH/USDC',
    cexPriceUsd: 3000,
    dexPriceUsd: 3003,
    rawSpreadPct: 0.1,
    feeAdjustedSpreadPct: 0.05,
    estimate10kUsd: 5,
    gasUsd: 0.016,
    direction: 'buy CEX sell DEX',
    dexChain: 'Base',
    liquidityUsd: 100000,
    volume24hUsd: 500000,
    change24hPct: 1.2,
  };
  const ok = buildSpreadScanTable({ dexSourceAvailable: true, rows: [row] });
  assert.equal(ok.status, 'OK');
  assert.equal(ok.rows.length, 1);
  assert.equal(ok.rows[0]?.rawSpreadPct, 0.1);
  const bad = buildSpreadScanTable({ dexSourceAvailable: true, rows: [{ ...row, estimate10kUsd: Number.NaN }] });
  assert.equal(bad.status, 'FAILED');
  assert.match(bad.reason, /estimate10kUsd/);
  assert.equal(bad.rows.length, 0);
});

test('cross-chain scan cadence: 96.5% empty blocks and 1.5-block lifetime set the poll budget', () => {
  assert.equal(EMPTY_BLOCK_SHARE_PCT, 96.5);
  assert.equal(OPPORTUNITY_LIFETIME_BLOCKS, 1.5);
  assert.equal(MEAN_NO_ARB_BLOCKS, 44.3);
  assert.equal(GAS_BELOW_GROSS_SHARE_PCT, 82.971);
  const eth = scanCadenceForChain('ethereum', 12);
  assert.equal(eth.status, 'OK');
  assert.equal(eth.maxPollSeconds, 18);
  assert.equal(eth.recommendedPollSeconds, 6);
  assert.equal(eth.lifetimeSeconds, 18);
  assert.match(eth.reason, /96\.5%/);
  assert.match(eth.reason, /1\.5 blocks/);
  const base = scanCadenceForChain('base', 2);
  assert.equal(base.maxPollSeconds, 3);
  assert.equal(base.recommendedPollSeconds, 1);
  const arb = scanCadenceForChain('arbitrum', 0.25);
  assert.equal(arb.maxPollSeconds, 0.375);
  assert.equal(arb.recommendedPollSeconds, 0.125);
  const sol = scanCadenceForChain('solana', 0.4);
  assert.equal(sol.maxPollSeconds, 0.6);
  assert.equal(sol.recommendedPollSeconds, 0.2);
  for (const bad of [null, undefined, 0, -2, Number.NaN]) {
    const failed = scanCadenceForChain('base', bad);
    assert.equal(failed.status, 'FAILED');
    assert.equal(failed.maxPollSeconds, null);
    assert.equal(failed.recommendedPollSeconds, null);
    assert.match(failed.reason, /^FAILED:/);
  }
});

function routeReads(withBalances: boolean): CrossChainPriceRead[] {
  return [
    { chain: 'ethereum', asset: 'WETH', referencePriceUsd: 3000, buyPriceUsd: 3001, sellPriceUsd: 2999, dexFeeBps: 5, gasUsd: 1, ...(withBalances ? { buyVenueBalanceUsd: 10000, sellVenueBalanceUsd: 10000 } : {}), readAtUtc: '2026-12-29T05:00:00.000Z', detail: 'test read' },
    { chain: 'base', asset: 'WETH', referencePriceUsd: 3000, buyPriceUsd: 3001, sellPriceUsd: 2999, dexFeeBps: 5, gasUsd: 0.1, ...(withBalances ? { buyVenueBalanceUsd: 10000, sellVenueBalanceUsd: 10000 } : {}), readAtUtc: '2026-12-29T05:00:00.000Z', detail: 'test read' },
    { chain: 'arbitrum', asset: 'WETH', referencePriceUsd: 3040.5, buyPriceUsd: 3041.5, sellPriceUsd: 3039.5, dexFeeBps: 5, gasUsd: 1, ...(withBalances ? { buyVenueBalanceUsd: 10000, sellVenueBalanceUsd: 10000 } : {}), readAtUtc: '2026-12-29T05:00:00.000Z', detail: 'test read' },
    { chain: 'solana', asset: null, referencePriceUsd: null, buyPriceUsd: null, sellPriceUsd: null, dexFeeBps: null, gasUsd: null, readAtUtc: '2026-12-29T05:00:00.000Z', detail: 'SOL/USDC only on Solana' },
  ];
}

function routeQuotes(): CrossChainBridgeQuoteRow[] {
  const rows: CrossChainBridgeQuoteRow[] = [];
  for (const { from, to } of crossChainDirectedPairs()) {
    rows.push({ bridge: 'zerox', from, to, asset: 'WETH', ok: false, feeBps: null, bridgeFixedUsd: null, feeUsd: null, estimatedSeconds: null, livePriceRiskBps: null, reason: 'NEEDS_KEY' });
    rows.push({ bridge: 'across', from, to, asset: 'WETH', ok: false, feeBps: null, bridgeFixedUsd: null, feeUsd: null, estimatedSeconds: null, livePriceRiskBps: null, reason: 'NEEDS_KEY' });
    if ((from === 'ethereum' && to === 'arbitrum') || (from === 'arbitrum' && to === 'ethereum')) {
      rows.push({ bridge: 'chainflip', from, to, asset: 'ETH', ok: true, feeBps: 4.05, bridgeFixedUsd: 0, feeUsd: 0.02, estimatedSeconds: 60, livePriceRiskBps: 100 });
    }
  }
  return rows;
}

test('cross-chain Hummingbot pre-check fails closed on pair, venue balances, min_profitability and blocks the route send gate', () => {
  assert.equal(HUMMINGBOT_MIN_PROFITABILITY_BPS, 40);
  const base = { pairValid: true, buyVenueBalanceUsd: 10000, sellVenueBalanceUsd: 10000, tradeSizeUsd: 1000, netUsd: 5 };
  assert.equal(hummingbotPrecheck(base).ok, true);
  const badPair = hummingbotPrecheck({ ...base, pairValid: false });
  assert.equal(badPair.ok, false);
  assert.match(badPair.reason, /pair is not valid/);
  const noBuy = hummingbotPrecheck({ ...base, buyVenueBalanceUsd: null });
  assert.equal(noBuy.ok, false);
  assert.match(noBuy.reason, /buy venue balance/);
  const noSell = hummingbotPrecheck({ ...base, sellVenueBalanceUsd: undefined });
  assert.equal(noSell.ok, false);
  assert.match(noSell.reason, /sell venue balance/);
  const shortBuy = hummingbotPrecheck({ ...base, buyVenueBalanceUsd: 999 });
  assert.equal(shortBuy.ok, false);
  assert.match(shortBuy.reason, /buy venue balance \$999 is under trade size \$1000/);
  const shortSell = hummingbotPrecheck({ ...base, sellVenueBalanceUsd: 500 });
  assert.equal(shortSell.ok, false);
  assert.match(shortSell.reason, /sell venue balance/);
  const atFloor = hummingbotPrecheck({ ...base, netUsd: 4 });
  assert.equal(atFloor.ok, false);
  assert.match(atFloor.reason, /is not above min_profitability 40 bps/);
  const belowFloor = hummingbotPrecheck({ ...base, netUsd: 3.99 });
  assert.equal(belowFloor.ok, false);
  const noNet = hummingbotPrecheck({ ...base, netUsd: null });
  assert.equal(noNet.ok, false);
  assert.match(noNet.reason, /net after costs is missing/);
  const custom = hummingbotPrecheck({ ...base, netUsd: 5, minProfitabilityBps: 60 });
  assert.equal(custom.ok, false);
  const missingMin = hummingbotPrecheck({ ...base, minProfitabilityBps: Number.NaN });
  assert.equal(missingMin.ok, false);
  const okNet = hummingbotPrecheck({ ...base, netUsd: 4.01 });
  assert.equal(okNet.ok, true);
  assert.equal(okNet.netBps, 40.1);

  const noBalances = buildCrossChainRouteReport({
    sizeUsd: 500,
    reads: routeReads(false),
    bridgeQuotes: routeQuotes(),
    slippageBps: 30,
    readAtPt: '2026-12-28 22:50 PST',
  });
  const forwardNoBal = noBalances.routes.find((route) => route.key === 'ethereum->arbitrum');
  assert.ok(forwardNoBal);
  assert.equal(forwardNoBal?.status, 'OK');
  assert.equal(forwardNoBal?.shot, false);
  assert.equal(forwardNoBal?.precheck.ok, false);
  assert.match(forwardNoBal?.precheck.reason ?? '', /buy venue balance is missing/);
  assert.equal(forwardNoBal?.sendGate.open, false);
  assert.equal(forwardNoBal?.sendGate.sends, false);
  assert.match(forwardNoBal?.verdictReason ?? '', /^NO SHOT: Hummingbot pre-check FAILED/);
  assert.equal(noBalances.passed, 0);

  const withBalances = buildCrossChainRouteReport({
    sizeUsd: 500,
    reads: routeReads(true),
    bridgeQuotes: routeQuotes(),
    slippageBps: 30,
    readAtPt: '2026-12-28 22:50 PST',
  });
  const forward = withBalances.routes.find((route) => route.key === 'ethereum->arbitrum');
  assert.ok(forward);
  assert.equal(forward?.shot, true);
  assert.equal(forward?.precheck.ok, true);
  assert.equal(forward?.precheck.netBps, 50.95);
  assert.equal(forward?.sendGate.open, false);
  assert.equal(forward?.sendGate.sends, false);
  assert.equal(withBalances.sendGate.open, false);
  assert.equal(withBalances.sendGate.sends, false);
  assert.equal(withBalances.passed, 1);
  assert.ok(withBalances.sendGate.reason.includes('SHADOW keeps sends:false'));
});

test('arbitrage playbooks: five grounded chains, KuCoin minimum, measured nets, FAILED gaps and Solana/Optimism limits', () => {
  const result = validateArbitragePlaybooks();
  assert.deepEqual(result.problems, []);
  assert.equal(result.ok, true);
  assert.deepEqual([...PLAYBOOK_CHAINS], ['ethereum', 'base', 'arbitrum', 'solana', 'optimism']);
  assert.equal(result.counts.chains, 5);
  assert.equal(result.counts.bottlenecks, 3);
  assert.equal(result.counts.edges, 3);
  const byChain = new Map(CHAIN_PLAYBOOKS.map((playbook) => [playbook.chain, playbook]));
  const eth = byChain.get('ethereum');
  const base = byChain.get('base');
  const arb = byChain.get('arbitrum');
  const sol = byChain.get('solana');
  const op = byChain.get('optimism');
  assert.ok(eth && base && arb && sol && op);
  assert.ok((eth?.lenders.length ?? 0) >= 10);
  assert.ok(eth?.lenders.some((lender) => lender.name.includes('Balancer V2 Vault')));
  assert.ok(eth?.lenders.some((lender) => lender.name.includes('Aave V3')));
  assert.ok(eth?.profitTypes.some((item) => item.includes('big-ticket liquidations')));
  assert.ok(eth?.profitTypes.some((item) => item.includes('large cross-chain routes')));
  assert.ok(base?.venues.some((venue) => venue.includes('Aerodrome')));
  assert.ok(base?.venues.some((venue) => venue.includes('Uniswap V4')));
  assert.ok(base?.profitTypes.some((item) => item.includes('small and medium')));
  assert.ok(base?.facts.some((fact) => fact.includes('$0.005')));
  assert.ok(base?.facts.some((fact) => fact.includes('$0.00081953')));
  assert.ok(arb?.venues.some((venue) => venue.includes('Camelot')));
  assert.ok(arb?.profitTypes.some((item) => item.includes('time-sensitive routes')));
  assert.ok(arb?.measuredBestNet.note.includes('$142/day'));
  assert.ok(arb?.measuredBestNet.note.includes('median $0.00 net'));
  assert.ok(arb?.measuredBestNet.note.includes('2026-12-28 21:24 PT'));
  assert.deepEqual(
    sol?.venues.slice(0, 3),
    ['Jupiter Swap', 'Raydium', 'Orca Whirlpool'],
  );
  assert.equal(sol?.lenders.length, 0);
  assert.equal(sol?.profitTypes.some((item) => item.includes('inventory-style')), true);
  assert.equal(sol?.profitTypes.some((item) => item.includes('CEX-DEX')), true);
  assert.equal(sol?.measuredBestNet.status, 'BLOCKED');
  assert.equal(op?.venues.includes('Velodrome'), true);
  assert.equal(op?.measuredBestNet.status, 'OUTSIDE_SCANNER');
  for (const playbook of CHAIN_PLAYBOOKS) {
    assert.equal(playbook.minimumSize.usd, KUCOIN_MIN_SIZE_USD_LOW);
    assert.equal(playbook.minimumSize.recommendedUsd, KUCOIN_MIN_SIZE_USD_HIGH);
    assert.ok(playbook.gaps.length > 0);
    for (const gap of playbook.gaps) assert.match(gap, /^FAILED:/);
    if (playbook.measuredBestNet.status === 'MEASURED') {
      for (const row of playbook.measuredBestNet.atSize ?? []) {
        assert.equal(Number.isFinite(row.netUsd), true);
      }
    }
  }
  assert.equal(eth?.measuredBestNet.atSize?.find((row) => row.sizeUsd === 10000)?.netUsd, -32.116922);
  assert.equal(base?.measuredBestNet.atSize?.find((row) => row.sizeUsd === 10000)?.netUsd, -53.184905);
  assert.equal(arb?.measuredBestNet.atSize?.find((row) => row.sizeUsd === 10000)?.netUsd, -33.070505);
  assert.ok(INVENTORY_FUNDS_NEED.includes('Chenzo'));
});

test('arbitrage bottlenecks and small-bot edges: 81% to builders, 73% top-3 CEX-DEX, 15 gwei Base priority and three named edges', () => {
  const bitquery = BOTTLENECK_SOURCES.find((source) => source.id === 'bitquery-builders');
  const dagstuhl = BOTTLENECK_SOURCES.find((source) => source.id === 'dagstuhl-aft-2025');
  const flashbots = BOTTLENECK_SOURCES.find((source) => source.id === 'flashbots-base-flashblocks');
  assert.ok(bitquery && dagstuhl && flashbots);
  assert.equal(bitquery?.buildersSharePct, 81);
  assert.equal(bitquery?.botKeptPct, 9);
  assert.equal(bitquery?.grossEth, 3047);
  assert.equal(bitquery?.keptEth, 263);
  assert.equal(bitquery?.titanProfitPct, 93);
  assert.equal(bitquery?.titanBlocksPct, 51);
  assert.equal(bitquery?.verified, '2026-12-12');
  assert.equal(dagstuhl?.top3SharePct, 73);
  assert.equal(dagstuhl?.top3UsdM, 170.8);
  assert.equal(dagstuhl?.totalUsdM, 233.8);
  assert.equal(dagstuhl?.searchers, 19);
  assert.equal(dagstuhl?.arbitrages, 7203560);
  assert.equal(dagstuhl?.verified, '2025-10-06');
  assert.equal(flashbots?.priorityGwei, 15);
  assert.equal(flashbots?.priorityProfitPct, 76);
  assert.ok(flashbots?.dealsPerDayLeaders.includes('2,079'));
  assert.ok(flashbots?.dealsPerDayLeaders.includes('2,108'));
  assert.ok(flashbots?.revertsLeaders.includes('0 and 3'));
  assert.ok(flashbots?.survivedOpportunities.includes('0 of 3,199'));
  assert.equal(flashbots?.verified, '2026-11-03');
  for (const source of BOTTLENECK_SOURCES) {
    assert.match(source.url, /^https:\/\//);
    assert.match(source.readAtPt, /^2026-12-28 \d{2}:\d{2} PST$/);
  }
  assert.deepEqual(SMALL_BOT_EDGES.map((edge) => edge.edge), ['quiet pools', 'small gaps under $10', 'low-priority Base trades']);
  assert.ok(SMALL_BOT_EDGES.every((edge) => edge.why.length > 0 && edge.bound.length > 0));
  assert.ok(SMALL_BOT_EDGES[2]?.bound.includes('$0.005'));
});

test('Base backrun: stack cannot see a pending swap, verdict says NO and ranks below liquidations', () => {
  assert.equal(BASE_BACKRUN_MEASUREMENT.canSeePendingSwap, false);
  assert.equal(BASE_BACKRUN_MEASUREMENT.canLandNextBlock, false);
  assert.equal(BASE_BACKRUN_MEASUREMENT.rank, 'BELOW_LIQUIDATIONS');
  assert.match(BASE_BACKRUN_MEASUREMENT.answer, /^NO: our stack cannot see a pending Base swap and land in the next block\.$/);
  assert.ok(BASE_BACKRUN_MEASUREMENT.evidence.some((line) => line.includes('newHeads')));
  assert.ok(BASE_BACKRUN_MEASUREMENT.evidence.some((line) => line.includes('newPendingTransactions')));
  assert.ok(BASE_BACKRUN_MEASUREMENT.evidence.some((line) => line.includes('base.drpc.org')));
  assert.ok(BASE_BACKRUN_MEASUREMENT.evidence.some((line) => line.includes('0 of 3,199')));
  assert.match(BASE_BACKRUN_MEASUREMENT.rankReason, /BELOW_LIQUIDATIONS/);
  const no = canBaseBackrun({ seesPendingSwap: false, landsNextBlock: true });
  assert.equal(no.can, false);
  assert.equal(no.rank, 'BELOW_LIQUIDATIONS');
  assert.match(no.reason, /no pending swap feed/);
  const noLand = canBaseBackrun({ seesPendingSwap: true, landsNextBlock: false });
  assert.equal(noLand.can, false);
  assert.match(noLand.reason, /no next-block landing path/);
  const yes = canBaseBackrun({ seesPendingSwap: true, landsNextBlock: true });
  assert.equal(yes.can, true);
  assert.equal(yes.rank, 'CANDIDATE');
  const triggers = readFileSync(new URL('../src/triggers.ts', import.meta.url), 'utf8');
  assert.ok(triggers.includes('newHeads'));
  assert.equal(triggers.includes('newPendingTransactions'), false);
  assert.equal(/flashblocks/i.test(triggers), false);
});

test('playbooks script wiring: live radar validates playbooks, prints SpreadScan FAILED table, cadence and backrun, keeps sends:false', () => {
  const script = readFileSync(new URL('../scripts/scout-radar.ts', import.meta.url), 'utf8');
  for (const token of [
    'validateArbitragePlaybooks',
    'CHAIN_PLAYBOOKS',
    'BASE_BACKRUN_MEASUREMENT',
    'canBaseBackrun',
    'buildSpreadScanTable',
    'scanCadenceForChain',
    'CROSS_CHAIN_DATASET_CHECK',
    'playbooks:',
    'sends: false',
    'readOnly: true',
  ]) {
    assert.ok(script.includes(token), `scripts/scout-radar.ts must include ${token}`);
  }
  assert.equal(/writeContract|sendTransaction|privateKey|PRIVATE_KEY|mnemonic/i.test(script), false);
});
