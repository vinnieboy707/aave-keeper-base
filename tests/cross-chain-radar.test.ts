// PURPOSE: Test file that checks cross chain radar.test for aave-keeper-base.
/**
 * Guards for cross-chain arbitrage pricing in the scout radar.
 *
 * These tests fail if a source or claim loses its URL or PST read time, if a
 * FAILED page loses its reason, if the breakeven formula drops a cost term or
 * the 1.5x shot gate, if a missing fee or gas term becomes zero, if any chain
 * pair loses a direction, if a bridge claims an unsupported chain or wrong env
 * name, if the 0x or Across clients call out without their key or leak a key,
 * if the Chainflip client invents a fee, or if the live radar script stops
 * calling the cross-chain pricing.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  CROSS_CHAIN_BRIDGES,
  CROSS_CHAIN_CHAINS,
  CROSS_CHAIN_CLAIMS,
  CROSS_CHAIN_FAILED_DOC_READS,
  CROSS_CHAIN_SOURCES,
  INVENTORY_FUNDS_NEED,
  buildCrossChainRouteReport,
  compareCrossChainExecution,
  crossChainDirectedPairs,
  priceCrossChainRoute,
  validateCrossChainRegistry,
  type CrossChainBridge,
  type CrossChainBridgeQuoteRow,
  type CrossChainClaim,
  type CrossChainPriceRead,
} from '../src/cross-chain-radar.js';
import {
  ACROSS_ENV,
  ACROSS_QUOTES_URL,
  CHAINFLIP_QUOTE_URL,
  ZEROEX_ENV,
  ZEROEX_QUOTES_URL,
  ZEROEX_STATUS_URL,
  acrossKeyPresent,
  acrossQuote,
  chainflipQuote,
  zeroExCrossChainQuote,
  zeroExCrossChainStatus,
  zeroExKeyPresent,
} from '../src/cross-chain-bridges.js';

const KEY = 'test-secret-value-never-print-0123456789';

test('cross-chain radar: 13 sources, failed doc reads, hard-number claims and registry validate', () => {
  const result = validateCrossChainRegistry();
  assert.deepEqual(result.problems, []);
  assert.equal(result.ok, true);
  assert.deepEqual([...CROSS_CHAIN_CHAINS], ['ethereum', 'base', 'arbitrum', 'solana']);
  assert.equal(result.counts.sources, 13);
  assert.equal(result.counts.failedDocs, 6);
  assert.ok(result.counts.claims >= 100);
  assert.equal(result.counts.bridges, 3);
  assert.equal(result.counts.directedRoutes, 12);
  assert.deepEqual(
    CROSS_CHAIN_SOURCES.map((source) => source.id),
    [
      'chainflip-pricing',
      '0x-cross-chain-api',
      'arxiv-2501-17335',
      'emergentmind-cross-chain',
      'thorchain-arbitrageurs',
      'dexanalytics-cross-chain-tldr',
      'kucoin-cross-chain-arbitrage',
      'acm-pomacs-3771566',
      'genesis-arbitrage-education',
      'binance-square-arbitrage-ways',
      'spreadscan-cex-dex',
      'hummingbot-arbitrage-executor',
      'arxiv-2507-08302',
    ],
  );
  for (const source of CROSS_CHAIN_SOURCES) {
    assert.equal(source.status, 'READ');
    assert.match(source.url, /^https:\/\//);
    assert.match(source.readAtPt, /^2026-12-28 \d{2}:\d{2} PST$/);
  }
  for (const doc of CROSS_CHAIN_FAILED_DOC_READS) {
    assert.equal(doc.status, 'FAILED');
    assert.ok((doc.reason ?? '').startsWith('FAILED:'));
    assert.match(doc.readAtPt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} PST$/);
  }
  const byId = new Map(CROSS_CHAIN_CLAIMS.map((item) => [item.id, item]));
  const value = (id: string): string => {
    const row = byId.get(id);
    assert.ok(row, `missing claim ${id}`);
    assert.match(row.sourceUrl, /^https:\/\//);
    assert.match(row.readAtPt, /^2026-12-28 \d{2}:\d{2} PST$/);
    return row.value;
  };
  assert.equal(value('chainflip-fee'), '0.10');
  assert.equal(value('stargate-fee'), '0.06');
  assert.equal(value('across-fee-example'), '0.06');
  assert.equal(value('breakeven-example-size'), '10000');
  assert.equal(value('breakeven-example-gas'), '5');
  assert.equal(value('breakeven-example-slippage'), '0.03');
  assert.equal(value('breakeven-example-result'), '0.18');
  assert.equal(value('skip-multiple'), '1.5');
  assert.equal(value('arxiv-trades'), '242535');
  assert.equal(value('arxiv-volume'), '868.64');
  assert.equal(value('arxiv-inventory-share'), '66.96');
  assert.equal(value('arxiv-inventory-settle'), '9');
  assert.equal(value('arxiv-bridge-settle'), '242');
  assert.equal(value('0x-default-slippage'), '100');
  assert.equal(value('0x-default-max-quotes'), '3');
  assert.equal(INVENTORY_FUNDS_NEED.includes('Chenzo'), true);
});

test('cross-chain radar: breakeven formula matches the Chainflip 0.18% example and the 1.5x shot gate', () => {
  const example = priceCrossChainRoute({
    sizeUsd: 10000,
    grossSpreadBps: 18,
    bridgeFeeBps: 10,
    bridgeFixedUsd: 0,
    dexFeeBps: 0,
    slippageBps: 3,
    gasOriginUsd: 5,
    gasDestinationUsd: 0,
  });
  assert.equal(example.ok, true);
  if (!example.ok) return;
  assert.equal(example.pricing.breakevenSpreadBps, 18);
  assert.equal(example.pricing.netUsd, 0);
  assert.equal(example.pricing.shot, false);
  assert.match(example.pricing.verdictReason, /net .* not above zero/);

  const below = priceCrossChainRoute({
    sizeUsd: 10000,
    grossSpreadBps: 25,
    bridgeFeeBps: 10,
    bridgeFixedUsd: 0,
    dexFeeBps: 0,
    slippageBps: 3,
    gasOriginUsd: 5,
    gasDestinationUsd: 0,
  });
  assert.equal(below.ok, true);
  if (!below.ok) return;
  assert.equal(below.pricing.netUsd, 7);
  assert.equal(below.pricing.marginBps, 7);
  assert.equal(below.pricing.multipleOfBreakeven, 1.3889);
  assert.equal(below.pricing.shot, false);
  assert.match(below.pricing.verdictReason, /under 1\.5x/);

  const exact = priceCrossChainRoute({
    sizeUsd: 10000,
    grossSpreadBps: 27,
    bridgeFeeBps: 10,
    bridgeFixedUsd: 0,
    dexFeeBps: 0,
    slippageBps: 3,
    gasOriginUsd: 5,
    gasDestinationUsd: 0,
  });
  assert.equal(exact.ok, true);
  if (!exact.ok) return;
  assert.equal(exact.pricing.netUsd, 9);
  assert.equal(exact.pricing.multipleOfBreakeven, 1.5);
  assert.equal(exact.pricing.shot, true);
  assert.match(exact.pricing.verdictReason, /^SHOT:/);

  const above = priceCrossChainRoute({
    sizeUsd: 1000,
    grossSpreadBps: 135,
    bridgeFeeBps: 4,
    bridgeFixedUsd: 0,
    dexFeeBps: 10,
    slippageBps: 30,
    gasOriginUsd: 0.5,
    gasDestinationUsd: 0.5,
  });
  assert.equal(above.ok, true);
  if (!above.ok) return;
  assert.equal(above.pricing.breakevenSpreadBps, 54);
  assert.equal(above.pricing.marginBps, 81);
  assert.equal(above.pricing.netUsd, 8.1);
  assert.equal(above.pricing.shot, true);
});

test('cross-chain radar: missing or negative cost terms FAIL, never zero', () => {
  const base = {
    sizeUsd: 1000,
    grossSpreadBps: 50,
    bridgeFeeBps: 10,
    bridgeFixedUsd: 0,
    dexFeeBps: 5,
    slippageBps: 30,
    gasOriginUsd: 1,
    gasDestinationUsd: 1,
  };
  const missing = priceCrossChainRoute({ ...base, bridgeFeeBps: Number.NaN });
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.match(missing.reason, /bridgeFeeBps/);
  const infinite = priceCrossChainRoute({ ...base, gasDestinationUsd: Number.POSITIVE_INFINITY });
  assert.equal(infinite.ok, false);
  if (!infinite.ok) assert.match(infinite.reason, /gasDestinationUsd/);
  const negative = priceCrossChainRoute({ ...base, slippageBps: -1 });
  assert.equal(negative.ok, false);
  if (!negative.ok) assert.match(negative.reason, /negative: slippageBps/);
  const zeroSize = priceCrossChainRoute({ ...base, sizeUsd: 0 });
  assert.equal(zeroSize.ok, false);
  if (!zeroSize.ok) assert.match(zeroSize.reason, /above zero/);
  assert.equal('pricing' in missing, false);
});

test('cross-chain radar: every chain pair has both directions and bridge chain support matches docs', () => {
  const pairs = crossChainDirectedPairs();
  assert.equal(pairs.length, 12);
  assert.equal(new Set(pairs.map((pair) => pair.key)).size, 12);
  for (const chain of CROSS_CHAIN_CHAINS) {
    assert.equal(pairs.filter((pair) => pair.from === chain).length, 3);
    assert.equal(pairs.filter((pair) => pair.to === chain).length, 3);
  }
  for (const a of CROSS_CHAIN_CHAINS) {
    for (const b of CROSS_CHAIN_CHAINS) {
      if (a === b) continue;
      assert.ok(pairs.some((pair) => pair.from === a && pair.to === b), `missing ${a}->${b}`);
    }
  }
  const byId = new Map(CROSS_CHAIN_BRIDGES.map((bridge) => [bridge.id, bridge]));
  const zeroEx = byId.get('zerox');
  assert.ok(zeroEx);
  assert.deepEqual([...zeroEx.envNames], [ZEROEX_ENV]);
  assert.deepEqual([...zeroEx.chains], ['ethereum', 'base', 'arbitrum', 'solana']);
  assert.equal(zeroEx.quoteEndpoint, ZEROEX_QUOTES_URL);
  assert.equal(zeroEx.statusEndpoint, ZEROEX_STATUS_URL);
  const across = byId.get('across');
  assert.ok(across);
  assert.deepEqual([...across.envNames], [ACROSS_ENV]);
  assert.equal(across.chains.includes('solana'), false);
  assert.equal(across.quoteEndpoint, ACROSS_QUOTES_URL);
  const chainflip = byId.get('chainflip');
  assert.ok(chainflip);
  assert.deepEqual([...chainflip.envNames], []);
  assert.equal(chainflip.chains.includes('base'), false);
  assert.equal(chainflip.quoteEndpoint, CHAINFLIP_QUOTE_URL);
});

test('cross-chain radar: validator fails loud on a missing claim, wrong env name, invented bridge chain and missing direction', () => {
  const claims = CROSS_CHAIN_CLAIMS.filter((item) => item.id !== 'skip-multiple').map((item) => ({ ...item }));
  const bridges = CROSS_CHAIN_BRIDGES.map((bridge) => ({ ...bridge, envNames: [...bridge.envNames], chains: [...bridge.chains] }));
  const zeroEx = bridges.find((bridge) => bridge.id === 'zerox') as CrossChainBridge;
  zeroEx.envNames = ['OX_API_KEY'];
  const chainflip = bridges.find((bridge) => bridge.id === 'chainflip') as CrossChainBridge;
  chainflip.chains = [...chainflip.chains, 'base'];
  const across = bridges.find((bridge) => bridge.id === 'across') as CrossChainBridge;
  across.chains = [...across.chains, 'solana'];
  const claimsWithBadValue: CrossChainClaim[] = [...claims, { ...(CROSS_CHAIN_CLAIMS[0] as CrossChainClaim), id: 'bad', value: '', sourceUrl: 'http://insecure.example', readAtPt: 'yesterday' }];
  const result = validateCrossChainRegistry({ claims: claimsWithBadValue, bridges });
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((problem) => problem.includes('required claim skip-multiple is missing')));
  assert.ok(result.problems.some((problem) => problem.includes('claim bad must carry a claim, a value and a unit')));
  assert.ok(result.problems.some((problem) => problem.includes('claim bad source URL must be https')));
  assert.ok(result.problems.some((problem) => problem.includes('claim bad readAtPt must be a California PST time')));
  assert.ok(result.problems.some((problem) => problem.includes('0x bridge must read only ZEROEX_API_KEY')));
  assert.ok(result.problems.some((problem) => problem.includes('Chainflip docs do not list Base')));
  assert.ok(result.problems.some((problem) => problem.includes('Across docs mark Solana unsupported')));
  const badSource = validateCrossChainRegistry({
    sources: CROSS_CHAIN_SOURCES.map((source, index) => (index === 0 ? { ...source, readAtPt: 'today', url: 'http://plain' } : source)),
  });
  assert.equal(badSource.ok, false);
  assert.ok(badSource.problems.some((problem) => problem.includes('URL must be https')));
  assert.ok(badSource.problems.some((problem) => problem.includes('readAtPt must be a California PST time')));
  const badFailed = validateCrossChainRegistry({
    failedDocs: [{ ...(CROSS_CHAIN_FAILED_DOC_READS[0] as (typeof CROSS_CHAIN_FAILED_DOC_READS)[number]), reason: 'did not load' }],
  });
  assert.equal(badFailed.ok, false);
  assert.ok(badFailed.problems.some((problem) => problem.includes('must give a FAILED: reason')));
});

function sampleReads(): CrossChainPriceRead[] {
  return [
    { chain: 'ethereum', asset: 'WETH', referencePriceUsd: 3000, buyPriceUsd: 3001, sellPriceUsd: 2999, dexFeeBps: 5, gasUsd: 1, buyVenueBalanceUsd: 10000, sellVenueBalanceUsd: 10000, readAtUtc: '2026-12-29T05:00:00.000Z', detail: 'live test read' },
    { chain: 'base', asset: 'WETH', referencePriceUsd: 3000, buyPriceUsd: 3001, sellPriceUsd: 2999, dexFeeBps: 5, gasUsd: 0.1, buyVenueBalanceUsd: 10000, sellVenueBalanceUsd: 10000, readAtUtc: '2026-12-29T05:00:00.000Z', detail: 'live test read' },
    { chain: 'arbitrum', asset: 'WETH', referencePriceUsd: 3040.5, buyPriceUsd: 3041.5, sellPriceUsd: 3039.5, dexFeeBps: 5, gasUsd: 1, buyVenueBalanceUsd: 10000, sellVenueBalanceUsd: 10000, readAtUtc: '2026-12-29T05:00:00.000Z', detail: 'live test read' },
    { chain: 'solana', asset: null, referencePriceUsd: null, buyPriceUsd: null, sellPriceUsd: null, dexFeeBps: null, gasUsd: null, readAtUtc: '2026-12-29T05:00:00.000Z', detail: 'SOL/USDC only on Solana' },
  ];
}

function sampleBridgeQuotes(): CrossChainBridgeQuoteRow[] {
  const rows: CrossChainBridgeQuoteRow[] = [];
  for (const { from, to } of crossChainDirectedPairs()) {
    const asset = from === 'solana' || to === 'solana' ? 'USDC' : 'WETH';
    rows.push({ bridge: 'zerox', from, to, asset, ok: false, feeBps: null, bridgeFixedUsd: null, feeUsd: null, estimatedSeconds: null, livePriceRiskBps: null, reason: `0x Cross-Chain API quote is NEEDS_KEY: set ${ZEROEX_ENV} in project secrets; no quote was requested` });
    const acrossReason = from === 'solana' || to === 'solana'
      ? awaitReasonAcross()
      : `Across quote is NEEDS_KEY: set ${ACROSS_ENV} in project secrets; no quote was requested`;
    rows.push({ bridge: 'across', from, to, asset, ok: false, feeBps: null, bridgeFixedUsd: null, feeUsd: null, estimatedSeconds: null, livePriceRiskBps: null, reason: acrossReason });
    if ((from === 'ethereum' && to === 'arbitrum') || (from === 'arbitrum' && to === 'ethereum')) {
      rows.push({ bridge: 'chainflip', from, to, asset: 'ETH', ok: true, feeBps: 4.05, bridgeFixedUsd: 0, feeUsd: 0.02, estimatedSeconds: 60, livePriceRiskBps: 100, readAtUtc: '2026-12-29T05:00:00.000Z' });
    } else if (from === 'base' || to === 'base') {
      rows.push({ bridge: 'chainflip', from, to, asset, ok: false, feeBps: null, bridgeFixedUsd: null, feeUsd: null, estimatedSeconds: null, livePriceRiskBps: null, reason: 'Chainflip docs do not list chain base; no quote requested' });
    } else {
      rows.push({ bridge: 'chainflip', from, to, asset: 'USDC', ok: true, feeBps: 11.3, bridgeFixedUsd: 0, feeUsd: 0.57, estimatedSeconds: 80, livePriceRiskBps: 100, readAtUtc: '2026-12-29T05:00:00.000Z' });
    }
  }
  return rows;
}

function awaitReasonAcross(): string {
  return `Across quote is NEEDS_KEY: set ${ACROSS_ENV} in project secrets; no quote was requested`;
}

test('cross-chain radar: route report prices both directions, names bridge gaps, keeps failed routes null and picks the best net', () => {
  const report = buildCrossChainRouteReport({
    sizeUsd: 500,
    reads: sampleReads(),
    bridgeQuotes: sampleBridgeQuotes(),
    slippageBps: 30,
    readAtPt: '2026-12-28 21:00 PST',
  });
  assert.equal(report.routesTested, 12);
  assert.equal(report.routes.length, 12);
  assert.equal(report.priced, 2);
  assert.equal(report.passed, 1);
  assert.ok(report.best);
  assert.equal(report.best?.key, 'ethereum->arbitrum');
  assert.ok((report.best?.netUsd ?? 0) > 0);
  assert.equal(report.best?.shot, true);
  const forward = report.routes.find((route) => route.key === 'ethereum->arbitrum');
  assert.ok(forward);
  assert.equal(forward?.status, 'OK');
  assert.equal(forward?.asset, 'WETH');
  assert.equal(forward?.bridge, 'chainflip');
  assert.equal(forward?.bridgeFeeBps, 4.05);
  assert.equal(forward?.dexFeeBps, 10);
  assert.equal(forward?.slippageBps, 30);
  assert.equal(forward?.gasOriginUsd, 1);
  assert.equal(forward?.gasDestinationUsd, 1);
  assert.equal(forward?.grossSpreadBps, 135);
  assert.equal(forward?.breakevenSpreadBps, 84.05);
  assert.equal(forward?.marginBps, 50.95);
  assert.equal(forward?.netUsd, 2.5475);
  assert.equal(forward?.multipleOfBreakeven, 1.6062);
  assert.equal(forward?.shot, true);
  assert.equal(forward?.precheck.ok, true);
  assert.equal(forward?.sendGate.open, false);
  assert.equal(forward?.sendGate.sends, false);
  assert.equal(report.sendGate.open, false);
  assert.equal(report.sendGate.sends, false);
  assert.equal(forward?.execution?.fits, 'INVENTORY');
  assert.ok((forward?.execution?.inventoryNeed ?? '').includes('funds sitting on each chain'));
  const reverse = report.routes.find((route) => route.key === 'arbitrum->ethereum');
  assert.ok(reverse);
  assert.equal(reverse?.status, 'OK');
  assert.ok((reverse?.grossSpreadBps ?? 0) < 0);
  assert.equal(reverse?.shot, false);
  assert.ok((reverse?.netUsd ?? 0) < 0);
  const baseRoute = report.routes.find((route) => route.key === 'ethereum->base');
  assert.ok(baseRoute);
  assert.equal(baseRoute?.status, 'FAILED');
  assert.equal(baseRoute?.netUsd, null);
  assert.equal(baseRoute?.shot, false);
  assert.match(baseRoute?.reason ?? '', /no live bridge quote/);
  assert.ok((baseRoute?.providers ?? []).some((row) => row.bridge === 'zerox' && row.reason?.includes('NEEDS_KEY')));
  const solanaRoute = report.routes.find((route) => route.key === 'ethereum->solana');
  assert.ok(solanaRoute);
  assert.equal(solanaRoute?.status, 'FAILED');
  assert.equal(solanaRoute?.netUsd, null);
  assert.match(solanaRoute?.reason ?? '', /no common same-asset live price pair/);
  assert.ok((solanaRoute?.providers ?? []).some((row) => row.bridge === 'chainflip' && row.ok === true));
  assert.ok(report.gaps.some((gap) => gap.route === 'ethereum->base' && gap.bridge === 'zerox'));
  assert.ok(report.gaps.some((gap) => gap.route === 'ethereum->base' && gap.bridge === 'chainflip'));
  assert.equal(report.executionNote, INVENTORY_FUNDS_NEED);
});

test('cross-chain radar: failed chain read keeps the route FAILED with its reason, never a zero', () => {
  const reads = sampleReads().map((read) => (read.chain === 'base' ? { ...read, referencePriceUsd: null, gasUsd: null, detail: 'oracle read FAILED' } : read));
  const report = buildCrossChainRouteReport({
    sizeUsd: 500,
    reads,
    bridgeQuotes: [
      { bridge: 'chainflip', from: 'ethereum', to: 'base', asset: 'WETH', ok: true, feeBps: 5, bridgeFixedUsd: 0, feeUsd: 0.25, estimatedSeconds: 60, livePriceRiskBps: 100 },
    ],
    readAtPt: '2026-12-28 21:00 PST',
  });
  const route = report.routes.find((item) => item.key === 'ethereum->base');
  assert.ok(route);
  assert.equal(route?.status, 'FAILED');
  assert.equal(route?.grossSpreadBps, null);
  assert.equal(route?.breakevenSpreadBps, null);
  assert.equal(route?.netUsd, null);
  assert.equal(route?.shot, false);
  assert.match(route?.reason ?? '', /destination chain base read FAILED: oracle read FAILED/);
});

test('cross-chain radar: execution comparison picks bridge only when the shot margin covers live price risk and names inventory funds', () => {
  const bridgeFits = compareCrossChainExecution({ bridgeSeconds: 60, livePriceRiskBps: 100, marginBps: 150, netUsd: 2, shot: true });
  assert.equal(bridgeFits.fits, 'BRIDGE');
  assert.equal(bridgeFits.faster, 'INVENTORY');
  assert.match(bridgeFits.reason, /BRIDGE fits/);
  assert.ok(bridgeFits.inventoryNeed.includes('Chenzo'));
  const riskTooHigh = compareCrossChainExecution({ bridgeSeconds: 60, livePriceRiskBps: 100, marginBps: 50, netUsd: 2, shot: true });
  assert.equal(riskTooHigh.fits, 'INVENTORY');
  assert.match(riskTooHigh.reason, /INVENTORY fits/);
  const notShot = compareCrossChainExecution({ bridgeSeconds: 60, livePriceRiskBps: 100, marginBps: 150, netUsd: -1, shot: false });
  assert.equal(notShot.fits, 'INVENTORY');
  const midnight = compareCrossChainExecution({ bridgeSeconds: null, livePriceRiskBps: 100, marginBps: 150, netUsd: 2, shot: true });
  assert.equal(midnight.fits, 'UNKNOWN');
  assert.match(midnight.reason, /measured bridge time is FAILED or missing/);
  const noRisk = compareCrossChainExecution({ bridgeSeconds: 60, livePriceRiskBps: null, marginBps: 150, netUsd: 2, shot: true });
  assert.equal(noRisk.fits, 'UNKNOWN');
  assert.equal(noRisk.faster, 'INVENTORY');
  const noMargin = compareCrossChainExecution({ bridgeSeconds: 60, livePriceRiskBps: 100, marginBps: null, netUsd: null, shot: false });
  assert.equal(noMargin.fits, 'UNKNOWN');
});

test('cross-chain bridges: 0x client follows docs, refuses without ZEROEX_API_KEY, parses fees and never returns the key', async () => {
  let calls = 0;
  const noCall: typeof fetch = async () => {
    calls += 1;
    return new Response('{}', { status: 200 });
  };
  const envNoKey: NodeJS.ProcessEnv = {};
  assert.equal(zeroExKeyPresent(envNoKey), false);
  const noKey = await zeroExCrossChainQuote({
    env: envNoKey,
    request: { from: 'ethereum', to: 'base', sellToken: '0xWETH', buyToken: '0xWETH', sellAmount: '1000000000000000000', originAddress: '0x1111111111111111111111111111111111111111' },
    fetchImpl: noCall,
  });
  assert.equal(noKey.ok, false);
  if (!noKey.ok) {
    assert.equal(noKey.code, 'NEEDS_KEY');
    assert.ok(noKey.reason.includes('ZEROEX_API_KEY'));
  }
  const noKeyStatus = await zeroExCrossChainStatus({ env: envNoKey, originChain: 'base', originTxHash: `0x${'a'.repeat(64)}`, fetchImpl: noCall });
  assert.equal(noKeyStatus.ok, false);
  if (!noKeyStatus.ok) assert.equal(noKeyStatus.code, 'NEEDS_KEY');
  assert.equal(calls, 0);

  let seenUrl = '';
  let seenHeaders: RequestInit['headers'] | undefined;
  let seenMethod = '';
  const okFetch: typeof fetch = async (input, init) => {
    seenUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    seenHeaders = init?.headers;
    seenMethod = init?.method ?? '';
    return new Response(
      JSON.stringify({
        liquidityAvailable: true,
        zid: 'zid-1',
        quotes: [
          {
            quoteId: 'quote-abc',
            sellAmount: '1000000000000000000',
            buyAmount: '999500000000000000',
            minBuyAmount: '998000000000000000',
            fees: {
              zeroExFee: { amount: '1000', token: '0xUSDC', type: 'volume' },
              integratorFees: [],
              providerAppFee: null,
              bridgeNativeFee: { amount: '1500000000000000', token: '0xeeee', type: 'native' },
            },
            estimatedTimeSeconds: 42,
            gasCosts: { chainType: 'evm', gasPrice: '30000000000', gasLimit: '250000', totalNetworkFee: '7500000000000000' },
            steps: [{ type: 'swap' }, { type: 'bridge', provider: 'across_v4', estimatedTimeSeconds: 30 }],
          },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  const env: NodeJS.ProcessEnv = { [ZEROEX_ENV]: KEY };
  assert.equal(zeroExKeyPresent(env), true);
  const result = await zeroExCrossChainQuote({
    env,
    request: { from: 'ethereum', to: 'base', sellToken: '0xWETH', buyToken: '0xWETH', sellAmount: '1000000000000000000', originAddress: '0x1111111111111111111111111111111111111111', slippageBps: 100 },
    fetchImpl: okFetch,
    now: () => Date.parse('2026-12-29T05:00:00Z'),
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.quoteId, 'quote-abc');
  assert.equal(result.buyAmount, '999500000000000000');
  assert.equal(result.zeroExFee?.amount, '1000');
  assert.equal(result.bridgeNativeFee?.amount, '1500000000000000');
  assert.equal(result.estimatedTimeSeconds, 42);
  assert.equal(result.bridgeProvider, 'across_v4');
  assert.equal(result.totalNetworkFeeRaw, '7500000000000000');
  assert.equal(result.readAtUtc, '2026-12-29T05:00:00.000Z');
  assert.ok(seenUrl.startsWith(`${ZEROEX_QUOTES_URL}?`));
  const params = new URL(seenUrl).searchParams;
  assert.equal(params.get('originChain'), '1');
  assert.equal(params.get('destinationChain'), '8453');
  assert.equal(params.get('sellToken'), '0xWETH');
  assert.equal(params.get('buyToken'), '0xWETH');
  assert.equal(params.get('sellAmount'), '1000000000000000000');
  assert.equal(params.get('originAddress'), '0x1111111111111111111111111111111111111111');
  assert.equal(params.get('destinationAddress'), '0x1111111111111111111111111111111111111111');
  assert.equal(params.get('sortQuotesBy'), 'price');
  assert.equal(params.get('slippageBps'), '100');
  assert.equal(params.get('maxNumQuotes'), '3');
  assert.equal(seenMethod, 'GET');
  assert.equal(new Headers(seenHeaders).get('0x-api-key'), KEY);
  assert.equal(JSON.stringify(result).includes(KEY), false);

  let statusUrl = '';
  const statusFetch: typeof fetch = async (input) => {
    statusUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    return new Response(
      JSON.stringify({ status: 'bridge_filled', zid: 'zid-2', bridge: 'across_v4', transactions: [{}, {}], failure: null, steps: [] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  const status = await zeroExCrossChainStatus({ env, originChain: 'base', originTxHash: `0x${'b'.repeat(64)}`, quoteId: 'quote-abc', fetchImpl: statusFetch });
  assert.equal(status.ok, true);
  if (status.ok) {
    assert.equal(status.status, 'bridge_filled');
    assert.equal(status.transactions, 2);
    assert.equal(status.bridgeProvider, 'across_v4');
  }
  assert.ok(statusUrl.startsWith(`${ZEROEX_STATUS_URL}?`));
  const statusParams = new URL(statusUrl).searchParams;
  assert.equal(statusParams.get('originChain'), '8453');
  assert.equal(statusParams.get('originTxHash'), `0x${'b'.repeat(64)}`);
  assert.equal(statusParams.get('quoteId'), 'quote-abc');

  const noLiquidity: typeof fetch = async () =>
    new Response(JSON.stringify({ liquidityAvailable: false, zid: 'zid-3', quotes: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  const failed = await zeroExCrossChainQuote({
    env,
    request: { from: 'ethereum', to: 'base', sellToken: '0xWETH', buyToken: '0xWETH', sellAmount: '1', originAddress: '0x1111111111111111111111111111111111111111' },
    fetchImpl: noLiquidity,
  });
  assert.equal(failed.ok, false);
  if (!failed.ok) {
    assert.equal(failed.code, 'FAILED');
    assert.match(failed.reason, /liquidityAvailable false/);
    assert.equal(failed.reason.includes(KEY), false);
  }
  const httpError: typeof fetch = async () =>
    new Response(JSON.stringify({ error: { name: 'INPUT_INVALID', message: 'bad sellToken' } }), { status: 400, headers: { 'content-type': 'application/json' } });
  const httpFailed = await zeroExCrossChainQuote({
    env,
    request: { from: 'ethereum', to: 'base', sellToken: '0x', buyToken: '0x', sellAmount: '1', originAddress: '0x1111111111111111111111111111111111111111' },
    fetchImpl: httpError,
  });
  assert.equal(httpFailed.ok, false);
  if (!httpFailed.ok) {
    assert.match(httpFailed.reason, /HTTP 400: INPUT_INVALID: bad sellToken/);
    assert.equal(httpFailed.reason.includes(KEY), false);
  }
});

test('cross-chain bridges: Across client follows docs, refuses Solana, and parses live quote shape without leaking the key', async () => {
  let calls = 0;
  const noCall: typeof fetch = async () => {
    calls += 1;
    return new Response('{}', { status: 200 });
  };
  const noKey = await acrossQuote({
    env: {},
    request: { from: 'ethereum', to: 'base', sellToken: '0xUSDC', buyToken: '0xUSDC', sellAmount: '500000000', depositor: '0x1111111111111111111111111111111111111111' },
    fetchImpl: noCall,
  });
  assert.equal(noKey.ok, false);
  if (!noKey.ok) {
    assert.equal(noKey.code, 'NEEDS_KEY');
    assert.ok(noKey.reason.includes('ACROSS_API_KEY'));
  }
  assert.equal(calls, 0);
  const env: NodeJS.ProcessEnv = { [ACROSS_ENV]: KEY };
  assert.equal(acrossKeyPresent(env), true);
  const solana = await acrossQuote({
    env,
    request: { from: 'ethereum', to: 'solana', sellToken: '0xUSDC', buyToken: 'SOLMINT', sellAmount: '500000000', depositor: '0x1111111111111111111111111111111111111111' },
    fetchImpl: noCall,
  });
  assert.equal(solana.ok, false);
  if (!solana.ok) {
    assert.equal(solana.code, 'FAILED');
    assert.match(solana.reason, /mark Solana unsupported/);
  }
  assert.equal(calls, 0);

  let seenUrl = '';
  let seenInit: RequestInit | undefined;
  const okFetch: typeof fetch = async (input, init) => {
    seenUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    seenInit = init;
    return new Response(
      JSON.stringify({
        orderId: 'order-1',
        expiresAt: '2026-12-29T06:00:00.000Z',
        expectedFillTimeMs: 1252,
        destination: { amount: '499100000', minAmount: '498000000' },
        fee: {
          totalFee: { amount: '900000', amountUsd: '0.9' },
          transferFee: { amount: '900000' },
        },
        gasEstimates: [
          { leg: 'origin', amount: '1000', amountUsd: '0.01', gasUnits: '325000' },
          { leg: 'destination', amount: '500', amountUsd: '0.005', gasUnits: '221560' },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  const result = await acrossQuote({
    env,
    request: { from: 'ethereum', to: 'base', sellToken: '0xUSDC', buyToken: '0xUSDC', sellAmount: '500000000', depositor: '0x1111111111111111111111111111111111111111', recipient: '0x2222222222222222222222222222222222222222' },
    fetchImpl: okFetch,
    now: () => Date.parse('2026-12-29T05:00:00Z'),
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(seenUrl, ACROSS_QUOTES_URL);
  assert.equal(seenInit?.method, 'POST');
  const headers = new Headers(seenInit?.headers);
  assert.equal(headers.get('authorization'), `Bearer ${KEY}`);
  assert.equal(headers.get('content-type'), 'application/json');
  const body = JSON.parse(String(seenInit?.body)) as { origin: { token: { chainId: number; address: string }; amount: string; depositor: string }; destination: { token: { chainId: number; address: string }; recipient: string }; amountType: string };
  assert.equal(body.origin.token.chainId, 1);
  assert.equal(body.origin.token.address, '0xUSDC');
  assert.equal(body.origin.amount, '500000000');
  assert.equal(body.destination.token.chainId, 8453);
  assert.equal(body.destination.recipient, '0x2222222222222222222222222222222222222222');
  assert.equal(body.amountType, 'exact_input');
  assert.equal(result.orderId, 'order-1');
  assert.equal(result.destinationAmount, '499100000');
  assert.equal(result.destinationMinAmount, '498000000');
  assert.equal(result.totalFeeAmount, '900000');
  assert.equal(result.totalFeeUsd, '0.9');
  assert.equal(result.expectedFillTimeMs, 1252);
  assert.equal(result.gasEstimates.length, 2);
  assert.equal(result.gasEstimates[0]?.leg, 'origin');
  assert.equal(JSON.stringify(result).includes(KEY), false);

  const errFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ error: { type: 'request', code: 'request.unsupported_param', message: 'unsupported field: amountTyp' } }), { status: 400, headers: { 'content-type': 'application/json' } });
  const failed = await acrossQuote({
    env,
    request: { from: 'ethereum', to: 'base', sellToken: '0xUSDC', buyToken: '0xUSDC', sellAmount: '1', depositor: '0x1111111111111111111111111111111111111111' },
    fetchImpl: errFetch,
  });
  assert.equal(failed.ok, false);
  if (!failed.ok) {
    assert.match(failed.reason, /HTTP 400: request\.unsupported_param: unsupported field/);
    assert.equal(failed.reason.includes(KEY), false);
  }
});

test('cross-chain bridges: Chainflip client uses the keyless SDK endpoint, parses live fee and time, and refuses Base and empty quotes', async () => {
  let calls = 0;
  const noCall: typeof fetch = async () => {
    calls += 1;
    return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const base = await chainflipQuote({ from: 'ethereum', to: 'base', asset: 'ETH', amountRaw: '1000000000000000000', fetchImpl: noCall });
  assert.equal(base.ok, false);
  if (!base.ok) assert.match(base.reason, /do not list chain base/);
  const sol = await chainflipQuote({ from: 'solana', to: 'ethereum', asset: 'SOL', amountRaw: '1000000000', fetchImpl: noCall });
  assert.equal(sol.ok, false);
  if (!sol.ok) assert.match(sol.reason, /SOL is listed on Solana only/);
  assert.equal(calls, 0);

  let seenUrl = '';
  let seenAuth: string | null = null;
  const okFetch: typeof fetch = async (input, init) => {
    seenUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    seenAuth = new Headers(init?.headers).get('authorization');
    return new Response(
      JSON.stringify([
        {
          type: 'REGULAR',
          egressAmount: '999595432838374684',
          recommendedSlippageTolerancePercent: 0.5,
          recommendedLivePriceSlippageTolerancePercent: 1,
          includedFees: [
            { chain: 'Ethereum', asset: 'ETH', amount: '4971564060000', type: 'INGRESS' },
            { chain: 'Ethereum', asset: 'USDC', amount: '1580394', type: 'NETWORK' },
            { chain: 'Arbitrum', asset: 'ETH', amount: '1603200000000', type: 'EGRESS' },
          ],
          lowLiquidityWarning: false,
          estimatedDurationSeconds: 192,
          estimatedDurationsSeconds: { deposit: 60, swap: 12, egress: 120 },
        },
      ]),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  const result = await chainflipQuote({
    from: 'ethereum',
    to: 'arbitrum',
    asset: 'ETH',
    amountRaw: '1000000000000000000',
    fetchImpl: okFetch,
    now: () => Date.parse('2026-12-29T05:00:00Z'),
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.ok(seenUrl.startsWith(`${CHAINFLIP_QUOTE_URL}?`));
  const params = new URL(seenUrl).searchParams;
  assert.equal(params.get('srcChain'), 'Ethereum');
  assert.equal(params.get('srcAsset'), 'ETH');
  assert.equal(params.get('destChain'), 'Arbitrum');
  assert.equal(params.get('destAsset'), 'ETH');
  assert.equal(params.get('amount'), '1000000000000000000');
  assert.equal(seenAuth, null);
  assert.equal(result.egressAmount, '999595432838374684');
  assert.equal(result.feeRaw, '404567161625316');
  assert.equal(result.includedFees.length, 3);
  assert.equal(result.includedFees[0]?.type, 'INGRESS');
  assert.equal(result.livePriceRiskBps, 100);
  assert.equal(result.estimatedDurationSeconds, 192);
  assert.equal(result.lowLiquidityWarning, false);
  assert.equal(result.readAtUtc, '2026-12-29T05:00:00.000Z');

  const empty = await chainflipQuote({ from: 'ethereum', to: 'arbitrum', asset: 'ETH', amountRaw: '1000000000000000000', fetchImpl: noCall });
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.match(empty.reason, /empty quote array/);

  const httpError: typeof fetch = async () => new Response(JSON.stringify({ code: 'insufficient_liquidity', detail: 'There is currently no quote available for this amount, try a lower amount' }), { status: 400, headers: { 'content-type': 'application/json' } });
  const failed = await chainflipQuote({ from: 'ethereum', to: 'arbitrum', asset: 'ETH', amountRaw: '1000000000000000000', fetchImpl: httpError });
  assert.equal(failed.ok, false);
  if (!failed.ok) assert.match(failed.reason, /HTTP 400: insufficient_liquidity: There is currently no quote available/);

  const tooMuch: typeof fetch = async () => new Response(JSON.stringify([{ type: 'REGULAR', egressAmount: '2000000000000000000' }]), { status: 200, headers: { 'content-type': 'application/json' } });
  const badEgress = await chainflipQuote({ from: 'ethereum', to: 'arbitrum', asset: 'ETH', amountRaw: '1000000000000000000', fetchImpl: tooMuch });
  assert.equal(badEgress.ok, false);
  if (!badEgress.ok) assert.match(badEgress.reason, /not between 1 and the 1000000000000000000 input/);
});

test('cross-chain radar: scout radar script wires the registry, all three bridge clients, sends:false and remaining Chenzo items', () => {
  const script = readFileSync(new URL('../scripts/scout-radar.ts', import.meta.url), 'utf8');
  for (const token of [
    'validateCrossChainRegistry',
    'buildCrossChainRouteReport',
    'zeroExCrossChainQuote',
    'acrossQuote',
    'chainflipQuote',
    'crossChain:',
    'sends: false',
    'readOnly: true',
    'buildScoutPlan',
    'runSystemOnePass',
    'ZEROEX_API_KEY',
    'ACROSS_API_KEY',
    'funds sitting on each chain',
    'validateArbitragePlaybooks',
    'buildSpreadScanTable',
    'scanCadenceForChain',
    'BASE_BACKRUN_MEASUREMENT',
  ]) {
    assert.ok(script.includes(token), `scripts/scout-radar.ts must include ${token}`);
  }
  assert.equal(/writeContract|sendTransaction|privateKey|PRIVATE_KEY|mnemonic/i.test(script), false);
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { scripts: Record<string, string> };
  assert.equal(pkg.scripts['scout:radar'], 'tsx scripts/scout-radar.ts');
});
