// PURPOSE: Test file that checks arb heartbeat.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { arbExecutablePairForChain, type ArbDirectionOk, type ArbPair, type ArbPairScanResult, type ArbQuoteOk } from '../src/arbitrage.js';
import {
  ARBITRAGE_REQUIRED_TERMS,
  buildArbHeartbeat,
  canonicalArbNet,
  compareVenuePrices,
  formatArbHeartbeat,
  venuePricesFromRouteScan,
  type ArbHeartbeatRouteInput,
  type VenuePriceProbe,
} from '../src/arb-heartbeat.js';

const ROOT = new URL('..', import.meta.url).pathname;

function pair(): ArbPair {
  return arbExecutablePairForChain(8453) as ArbPair;
}

function quoteOk(overrides: Partial<ArbQuoteOk> & { venueId: string; amountIn: string; amountOut: string }): ArbQuoteOk {
  return {
    ok: true,
    chainId: 8453,
    tokenIn: '0x4200000000000000000000000000000000000006',
    tokenOut: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    feeBps: 5,
    gasUnits: '100000',
    source: 'fake quote read',
    readAtUtc: '2026-12-27T00:00:00.000Z',
    readAtLosAngeles: '2026-12-26 16:00:00 PST',
    ...overrides,
  };
}

function profitableRoute(overrides: Partial<ArbDirectionOk> = {}): ArbDirectionOk {
  const p = pair();
  return {
    status: 'OK',
    chainId: 8453,
    pair: p.id,
    direction: `${p.venueA.id}->${p.venueB.id}`,
    leg1: quoteOk({ venueId: p.venueA.id, amountIn: '1000000000000000000', amountOut: '2000000000', tokenIn: p.base, tokenOut: p.quote }),
    leg2: quoteOk({
      venueId: p.venueB.id,
      amountIn: '2000000000',
      amountOut: '1005000000000000000',
      tokenIn: p.quote,
      tokenOut: p.base,
      feeBps: 5,
    }),
    net: { gapUsd: 10, swapFeeUsd: 2, flashFeeUsd: 0.5, gasUsd: 0.2, l1FeeUsd: 0.01, slippageUsd: 1.5, netUsd: 5.79 },
    floorUsd: 0,
    floor: { ok: true, floorUsd: 0 },
    gasUnits: '200000',
    ...overrides,
  };
}

function routeInput(overrides: Partial<ArbHeartbeatRouteInput> = {}): ArbHeartbeatRouteInput {
  const p = pair();
  return {
    pair: p,
    route: profitableRoute(),
    prices: { baseUsd: 2000, quoteUsd: 1 },
    amountIn: 1_000_000_000_000_000_000n,
    amountInUsd: 2000,
    flashFeeBps: 5,
    contractAddress: '0x00000000000000000000000000000000000000aA',
    deadline: 1_800_000_000n,
    ...overrides,
  };
}

function priceRow(overrides: Partial<VenuePriceProbe> = {}): VenuePriceProbe {
  return {
    chain: 'base',
    chainId: 8453,
    pairId: 'base:WETH/USDC',
    baseSymbol: 'WETH',
    quoteSymbol: 'USDC',
    venueId: 'venue-a',
    venueName: 'Venue A',
    side: 'sell-base',
    priceQuotePerBase: 2000,
    status: 'OK',
    source: 'fake read',
    readAtUtc: '2026-12-27T00:00:00.000Z',
    readAtLosAngeles: '2026-12-26 16:00:00 PST',
    ...overrides,
  };
}

test('canonical arbitrage net subtracts all eight required terms and counts positive dust as profit', () => {
  const net = canonicalArbNet({
    grossOutputUsd: 1050,
    inputUsd: 1000,
    flashLenderFeeUsd: 0.5,
    swapFeeLeg1Usd: 0.5,
    swapFeeLeg2Usd: 0.5,
    l2L1DataFeeUsd: 0.01,
    baseFeeUsd: 0.2,
    priorityFeeBidUsd: 0.1,
    slippageAllowanceUsd: 1.5,
  });
  assert.equal(net.mandatoryNetUsd, 48.19);
  assert.equal(net.netUsd, 46.69);
  assert.deepEqual(Object.keys(net.terms).sort(), [...ARBITRAGE_REQUIRED_TERMS].sort());

  const dust = canonicalArbNet({
    grossOutputUsd: 1000.00000001,
    inputUsd: 1000,
    flashLenderFeeUsd: 0,
    swapFeeLeg1Usd: 0,
    swapFeeLeg2Usd: 0,
    l2L1DataFeeUsd: 0,
    baseFeeUsd: 0,
    priorityFeeBidUsd: 0,
  });
  assert.equal(dust.netUsd > 0, true, 'dust above zero counts as arbitrage');

  const termToField: Record<string, string> = {
    gross_output_usd: 'grossOutputUsd',
    input_usd: 'inputUsd',
    flash_lender_fee_usd: 'flashLenderFeeUsd',
    swap_fee_leg_1_usd: 'swapFeeLeg1Usd',
    swap_fee_leg_2_usd: 'swapFeeLeg2Usd',
    l2_l1_data_fee_usd: 'l2L1DataFeeUsd',
    base_fee_usd: 'baseFeeUsd',
    priority_fee_bid_usd: 'priorityFeeBidUsd',
  };
  for (const id of ARBITRAGE_REQUIRED_TERMS) {
    const input = {
      grossOutputUsd: 1050,
      inputUsd: 1000,
      flashLenderFeeUsd: 0.5,
      swapFeeLeg1Usd: 0.5,
      swapFeeLeg2Usd: 0.5,
      l2L1DataFeeUsd: 0.01,
      baseFeeUsd: 0.2,
      priorityFeeBidUsd: 0.1,
    };
    (input as Record<string, number>)[termToField[id] ?? id] = Number.NaN;
    assert.throws(() => canonicalArbNet(input), new RegExp(id));
  }
  const missing = {
    grossOutputUsd: 1050,
    inputUsd: 1000,
    flashLenderFeeUsd: 0.5,
    swapFeeLeg1Usd: 0.5,
    swapFeeLeg2Usd: 0.5,
    l2L1DataFeeUsd: 0.01,
    baseFeeUsd: 0.2,
  };
  // @ts-expect-error the priority fee term is omitted on purpose to prove the guard
  assert.throws(() => canonicalArbNet(missing), /priority_fee_bid_usd/);
});

test('compareVenuePrices compares every same-chain pair and never treats a failed read as zero', () => {
  const comparisons = compareVenuePrices([
    priceRow({ venueId: 'a', priceQuotePerBase: 2000 }),
    priceRow({ venueId: 'b', priceQuotePerBase: 2010 }),
    priceRow({ venueId: 'c', priceQuotePerBase: 1990, side: 'buy-base' }),
    priceRow({ pairId: 'base:cbBTC/USDC', baseSymbol: 'cbBTC', venueId: 'd', priceQuotePerBase: 100000, block: '1' }),
    priceRow({ chain: 'arbitrum', chainId: 42161, pairId: 'base:WETH/USDC', venueId: 'e', priceQuotePerBase: 5000 }),
    priceRow({ pairId: 'base:cbETH/WETH', baseSymbol: 'cbETH', quoteSymbol: 'WETH', venueId: 'f', status: 'FAILED', side: 'failed', priceQuotePerBase: undefined, reason: 'rpc timeout' }),
  ]);
  const wethBase = comparisons.find((row) => row.chainId === 8453 && row.pairId === 'base:WETH/USDC');
  assert.equal(wethBase?.status, 'OK');
  assert.equal(wethBase?.venuesCompared, 3);
  assert.equal(wethBase?.minPriceQuotePerBase, 1990);
  assert.equal(wethBase?.maxPriceQuotePerBase, 2010);
  assert.equal(wethBase?.minVenueId, 'c');
  assert.equal(wethBase?.maxVenueId, 'b');
  assert.equal(wethBase?.discrepancyBps, 100.50251256);
  const arbitrum = comparisons.find((row) => row.chainId === 42161 && row.pairId === 'base:WETH/USDC');
  assert.equal(arbitrum?.status, 'INSUFFICIENT_VENUES', 'same pair on another chain is not compared across chains');
  const failed = comparisons.find((row) => row.pairId === 'base:cbETH/WETH');
  assert.equal(failed?.status, 'INSUFFICIENT_VENUES');
  assert.equal(failed?.failedPrices, 1);
  assert.match(failed?.reason ?? '', /FAILED/);
  assert.equal(failed?.minPriceQuotePerBase, undefined);
});

test('venuePricesFromRouteScan returns every observed venue price and FAILED rows without a zero', () => {
  const p = pair();
  const scan: ArbPairScanResult = {
    source: 'arbitrage',
    readOnly: true,
    chainId: 8453,
    pair: p.id,
    readAtUtc: '2026-12-27T00:00:00.000Z',
    readAtLosAngeles: '2026-12-26 16:00:00 PST',
    status: 'OK',
    routes: [
      {
        status: 'OK',
        chainId: 8453,
        pair: p.id,
        direction: `${p.venueA.id}->${p.venueB.id}`,
        leg1: quoteOk({ venueId: p.venueA.id, amountIn: '1000000000000000000', amountOut: '2000000000' }),
        leg2: quoteOk({ venueId: p.venueB.id, amountIn: '2000000000', amountOut: '1000000000000000000', feeBps: 30 }),
        net: { gapUsd: 0, swapFeeUsd: 0.3, flashFeeUsd: 0.05, gasUsd: 0.01, l1FeeUsd: 0, slippageUsd: 0.03, netUsd: -0.39 },
        floorUsd: 0,
        floor: { ok: false, rule: 'minProfitOverGasUsd', floorUsd: 0, reason: 'net is zero or below after gas and swap cost' },
        gasUnits: '200000',
      },
      {
        status: 'FAILED',
        chainId: 8453,
        pair: p.id,
        direction: `${p.venueB.id}->${p.venueA.id}`,
        leg: 2,
        reason: 'leg 2 quote reverted',
        quotes: [],
        readAtUtc: '2026-12-27T00:00:00.000Z',
        readAtLosAngeles: '2026-12-26 16:00:00 PST',
      },
    ],
  };
  const rows = venuePricesFromRouteScan(p, scan, '123');
  assert.equal(rows.filter((row) => row.status === 'OK').length, 2);
  const sells = rows.find((row) => row.venueId === p.venueA.id && row.side === 'sell-base');
  const buys = rows.find((row) => row.venueId === p.venueB.id && row.side === 'buy-base');
  assert.equal(sells?.priceQuotePerBase, 2000);
  assert.equal(buys?.priceQuotePerBase, 2000);
  const failed = rows.find((row) => row.status === 'FAILED');
  assert.ok(failed !== undefined);
  assert.equal(failed?.priceQuotePerBase, undefined);
  assert.match(failed?.reason ?? '', /reverted/);
  assert.equal(failed?.block, '123');
});

test('heartbeat returns all prices, compares all pairs, builds unsigned plans for profitable executable routes and refuses quote-only pairs', () => {
  const prices = [
    priceRow({ pairId: pair().id, venueId: pair().venueA.id, priceQuotePerBase: 2000 }),
    priceRow({ pairId: pair().id, venueId: pair().venueB.id, priceQuotePerBase: 2020 }),
    priceRow({ chain: 'arbitrum', chainId: 42161, pairId: 'arbitrum:WETH/USDC', venueId: 'arb-a', priceQuotePerBase: 2000 }),
    priceRow({ chain: 'arbitrum', chainId: 42161, pairId: 'arbitrum:WETH/USDC', venueId: 'arb-b', priceQuotePerBase: 2001 }),
  ];
  const report = buildArbHeartbeat({
    prices,
    routes: [routeInput()],
    now: Date.parse('2026-12-27T00:00:00.000Z'),
    argv: [],
    env: { DRY_RUN: 'false' },
  });
  assert.equal(report.kind, 'arb-heartbeat');
  assert.equal(report.definition, 'docs/definitions/arbitrage.md');
  assert.equal(report.readOnly, true);
  assert.equal(report.chains.join(','), 'arbitrum,base');
  assert.equal(report.prices.length, 4);
  assert.equal(report.failedPrices, 0);
  assert.equal(report.comparisons.length, 2);
  assert.equal(report.status, 'OPPORTUNITY');
  assert.equal(report.exitCode, 0);
  assert.equal(report.candidates.length, 1);
  const candidate = report.candidates[0];
  assert.ok(candidate !== undefined);
  assert.equal(candidate.netUsd, 5.79);
  assert.equal(candidate.terms.priority_fee_bid_usd, 0);
  assert.equal(candidate.priceDiscrepancyBps, 100);
  const plan = report.plans[0];
  assert.ok(plan !== undefined);
  assert.equal(plan.prepared, true);
  assert.equal(plan.to, '0x00000000000000000000000000000000000000aA');
  assert.equal(plan.selector, '0x' + (plan.calldata ?? '').slice(2, 10));
  assert.match(plan.calldata ?? '', /^0x[0-9a-f]+$/);
  assert.equal(plan.minOut, (1_000_000_000_000_000_000n + 500_000_000_000_000n + 100_000_000_000_000n).toString());
  assert.equal(report.send.allowed, false, 'no --confirm means no send gate');
  assert.equal(report.send.dryRun, false);
  assert.equal(report.send.sent.length, 0);
  assert.match(formatArbHeartbeat(report), /PRICES \(4, failed 0\)/);

  const confirmed = buildArbHeartbeat({ prices, routes: [routeInput()], argv: ['--confirm'], env: { DRY_RUN: 'false' } });
  assert.equal(confirmed.send.allowed, true);
  assert.equal(confirmed.send.sent.length, 0, 'even an allowed gate never signs in the pure heartbeat');
  assert.match(confirmed.send.reason, /no signer/);

  const quoteOnlyPair: ArbPair = {
    ...pair(),
    id: 'base:quote-only-test',
    venueA: { ...pair().venueA, id: 'qa', kind: 'aerodrome-slipstream' },
    venueB: { ...pair().venueB, id: 'qb', kind: 'uniswap-v3' },
  };
  const quoteOnlyRoute: ArbDirectionOk = {
    ...profitableRoute(),
    pair: quoteOnlyPair.id,
    direction: 'qa->qb',
    leg1: quoteOk({ venueId: 'qa', amountIn: '1000000000000000000', amountOut: '2000000000', tokenIn: quoteOnlyPair.base, tokenOut: quoteOnlyPair.quote }),
    leg2: quoteOk({ venueId: 'qb', amountIn: '2000000000', amountOut: '1005000000000000000', tokenIn: quoteOnlyPair.quote, tokenOut: quoteOnlyPair.base }),
  };
  const quoteOnly = buildArbHeartbeat({
    prices: [priceRow({ pairId: quoteOnlyPair.id, venueId: 'qa' }), priceRow({ pairId: quoteOnlyPair.id, venueId: 'qb', priceQuotePerBase: 2020 })],
    routes: [routeInput({ pair: quoteOnlyPair, route: quoteOnlyRoute })],
  });
  assert.equal(quoteOnly.candidates.length, 1);
  assert.equal(quoteOnly.plans[0]?.prepared, false);
  assert.match(quoteOnly.plans[0]?.reason ?? '', /quote-only/);
  assert.equal(quoteOnly.status, 'OPPORTUNITY');
});

test('heartbeat refuses cross-chain routes, negative net after every cost, priority-fee-eroded net and failed prices', () => {
  const crossChain = buildArbHeartbeat({
    prices: [priceRow()],
    routes: [routeInput({ route: profitableRoute({ chainId: 1, pair: pair().id }) })],
  });
  assert.equal(crossChain.status, 'FAILED');
  assert.equal(crossChain.exitCode, 1);
  assert.equal(crossChain.candidates.length, 0);
  assert.match(crossChain.evaluatedRoutes[0]?.reason ?? '', /cross-chain/);

  const negative = buildArbHeartbeat({
    prices: [priceRow()],
    routes: [
      routeInput({
        route: profitableRoute({
          leg2: quoteOk({
            venueId: pair().venueB.id,
            amountIn: '2000000000',
            amountOut: '990000000000000000',
            tokenIn: pair().quote,
            tokenOut: pair().base,
            feeBps: 5,
          }),
          net: { gapUsd: -10, swapFeeUsd: 2, flashFeeUsd: 0.5, gasUsd: 0.2, l1FeeUsd: 0.01, slippageUsd: 0.1, netUsd: -12.81 },
        }),
      }),
    ],
  });
  assert.equal(negative.candidates.length, 0);
  assert.equal(negative.status, 'NO_OPPORTUNITY');
  assert.equal(negative.evaluatedRoutes[0]?.status, 'NOT_PROFITABLE');

  const priority = buildArbHeartbeat({
    prices: [priceRow()],
    routes: [routeInput({ priorityFeeBidUsd: 7 })],
  });
  assert.equal(priority.candidates.length, 0, 'priority-fee bid is part of the required net');
  assert.equal(priority.plans.length, 0);
  assert.match(priority.evaluatedRoutes[0]?.reason ?? '', /eight required cost terms/);

  const failed = buildArbHeartbeat({
    prices: [
      priceRow({ venueId: 'a' }),
      priceRow({ venueId: 'b', status: 'FAILED', side: 'failed', priceQuotePerBase: undefined, reason: 'quote FAILED' }),
    ],
    routes: [],
  });
  assert.equal(failed.status, 'FAILED');
  assert.equal(failed.exitCode, 1);
  assert.equal(failed.failedPrices, 1);
  assert.equal(failed.comparisons[0]?.status, 'INSUFFICIENT_VENUES');
  assert.equal(failed.prices[1]?.priceQuotePerBase, undefined);
  assert.match(formatArbHeartbeat(failed), /FAILED/);
});

test('heartbeat uses the live 1 bps floor on Base and Arbitrum, allowing net between 1 and 10 bps', () => {
  for (const chainId of [8453, 42161] as const) {
    const p = arbExecutablePairForChain(chainId);
    assert.ok(p, `no executable pair for chain ${chainId}`);
    const amountIn = 1_000_000_000_000_000_000n;
    // Gross return is +9 bps on the loan. The contract floor is loan + 5 bps
    // flash fee + minProfitBps: 1.0006 at the live 1 bps (passes) and 1.0015 at
    // the old 10 bps fallback (would refuse).
    const leg2Out = 1_000_900_000_000_000_000n;
    const route: ArbDirectionOk = {
      status: 'OK',
      chainId,
      pair: p.id,
      direction: `${p.venueA.id}->${p.venueB.id}`,
      leg1: quoteOk({
        chainId,
        venueId: p.venueA.id,
        amountIn: amountIn.toString(),
        amountOut: '2000000000',
        tokenIn: p.base,
        tokenOut: p.quote,
        feeBps: 0,
      }),
      leg2: quoteOk({
        chainId,
        venueId: p.venueB.id,
        amountIn: '2000000000',
        amountOut: leg2Out.toString(),
        tokenIn: p.quote,
        tokenOut: p.base,
        feeBps: 0,
      }),
      net: { gapUsd: 1.8, swapFeeUsd: 0, flashFeeUsd: 0.5, gasUsd: 0, l1FeeUsd: 0, slippageUsd: 0, netUsd: 1.3 },
      floorUsd: 0,
      floor: { ok: true, floorUsd: 0 },
      gasUnits: '200000',
    };
    const report = buildArbHeartbeat({
      prices: [
        priceRow({ chain: p.chainName, chainId, pairId: p.id, venueId: p.venueA.id, priceQuotePerBase: 2000 }),
        priceRow({ chain: p.chainName, chainId, pairId: p.id, venueId: p.venueB.id, priceQuotePerBase: 2020 }),
      ],
      routes: [
        {
          pair: p,
          route,
          prices: { baseUsd: 2000, quoteUsd: 1 },
          amountIn,
          amountInUsd: 2000,
          flashFeeBps: 5,
          contractAddress: '0x00000000000000000000000000000000000000aA',
          deadline: 1_800_000_000n,
        },
      ],
    });
    assert.equal(report.plans.length, 1);
    const plan = report.plans[0];
    assert.ok(plan !== undefined);
    assert.equal(plan.prepared, true, `${p.chainName} net between 1 and 10 bps must be allowed`);
    assert.equal(plan.contractMinProfitBps, '1');
    assert.equal(plan.minOut, '1000600000000000000', 'minOut is loan + 5 bps fee + 1 bps floor');
  }
  const scanSource = readFileSync(join(ROOT, 'scripts/arbitrage-scan.ts'), 'utf8');
  assert.equal(scanSource.includes('chainId === 1 ? 1n : 10n'), false, 'arbitrage-scan must not fall back to 10 bps');
  assert.match(scanSource, /const contractMinProfitBps = 1n;/);
});

test('the arbitrage vocabulary and glossary define the term and the code points to the same definition', () => {
  const vocabulary = readFileSync(join(ROOT, 'docs/VOCABULARY.md'), 'utf8');
  const glossary = readFileSync(join(ROOT, 'docs/GLOSSARY.md'), 'utf8');
  const definition = readFileSync(join(ROOT, 'docs/definitions/arbitrage.md'), 'utf8');
  const canon = JSON.parse(readFileSync(join(ROOT, 'data/canon/arbitrage.json'), 'utf8')) as {
    definition: { required_term_ids: string[] };
  };
  for (const term of ['arbitrage', 'price discrepancy', 'price heartbeat', 'venue', 'executable route']) {
    assert.match(vocabulary, new RegExp(`\\|[^\\n]*\\| ${term} \\|[^\\n]*\\|`), `docs/VOCABULARY.md must define ${term}`);
    assert.match(glossary, new RegExp(`\\*\\*${term[0]?.toUpperCase() ?? ''}${term.slice(1)}[^\\n]*\\*\\*`, 'i'), `docs/GLOSSARY.md must explain ${term}`);
  }
  assert.match(vocabulary, /\| 61 \| arbitrage \| `arbitrage` \|/);
  assert.match(vocabulary, /docs\/definitions\/arbitrage\.md/);
  for (const id of ARBITRAGE_REQUIRED_TERMS) {
    assert.ok(canon.definition.required_term_ids.includes(id), `canonical definition must keep ${id}`);
    assert.ok(definition.includes(id), `prose definition must name ${id}`);
    assert.ok(existsSync(join(ROOT, 'docs/definitions/arbitrage.md')));
  }
  const heartbeatSource = readFileSync(join(ROOT, 'src/arb-heartbeat.ts'), 'utf8');
  const scriptSource = readFileSync(join(ROOT, 'scripts/arb-heartbeat.ts'), 'utf8');
  assert.match(heartbeatSource, /docs\/definitions\/arbitrage\.md/);
  assert.match(heartbeatSource, /Cross-chain moves, overnight inventory, liquidation bonuses and unpriced/);
  assert.match(heartbeatSource, /legs are not arbitrage/);
  assert.match(scriptSource, /docs\/definitions\/arbitrage\.md/);
  assert.match(scriptSource, /buildArbHeartbeat/);
  assert.match(scriptSource, /report\.send\.allowed/);
});
