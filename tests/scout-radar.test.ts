// PURPOSE: Test file that checks scout radar.test for aave-keeper-base.
/**
 * Guard for the arbitrage scout radar registry.
 *
 * These tests fail if a scanner chain loses its venue rows, if a venue the
 * 2026-12-28 matrix marked notRead loses its official doc read or read time, if
 * any of the 18 flash provider ids is dropped or a 19th Uniswap V4 flash id is
 * invented, if an UNKNOWN lender fee becomes zero, if Etherscan V2 stops using
 * the single ETHERSCAN_API_KEY, or if the combination plan drops a direction
 * or a named blocker (including Solana with no flash lender).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { encodeFunctionResult, parseAbi, type Hex } from 'viem';
import { netAfterFees } from '../src/executor-double-tap.js';
import { PRICE_PING_CHAINS } from '../src/price-ping.js';
import {
  SCOUT_APIS,
  SCOUT_CHAIN_RPC_HOSTS,
  SCOUT_FAILED_DOC_READS,
  SCOUT_FLASH_LENDERS,
  SCOUT_MARKETS,
  SCOUT_PING_BACKOFF_MS,
  SCOUT_PING_INTERVAL_MS,
  SCOUT_SCAN_CHAINS,
  SCOUT_VENUES,
  SCOUT_VENUE_LANES,
  SOLANA_NO_FLASH_LENDER,
  UNISWAP_V4_FLASH_ID_GAP,
  buildScoutPlan,
  buildScoutQuote,
  parseScoutOraclePrices,
  pingLiveOpportunity,
  quoteScoutDirection,
  scoutOraclePriceAssets,
  scoutRpcWithHostFailover,
  scoutLenderRows,
  scoutLaneByVenueKey,
  scoutMarketPairs,
  unquotedVenueGaps,
  validateScoutRegistry,
  type ScoutPingQuote,
  type ScoutVenue,
} from '../src/scout-radar.js';
import type { ScoutLender, ScoutPair } from '../src/system-one.js';

const PAIRS: readonly ScoutPair[] = [
  { id: 'WETH/USDC', chain: 'ethereum', chainId: 1, tokenA: 'WETH', tokenB: 'USDC', venues: ['ethereum-uniswap-v3', 'ethereum-curve'] },
  { id: 'WETH/USDC', chain: 'base', chainId: 8453, tokenA: 'WETH', tokenB: 'USDC', venues: ['base-aerodrome-slipstream'] },
  { id: 'WETH/USDC', chain: 'arbitrum', chainId: 42161, tokenA: 'WETH', tokenB: 'USDC', venues: ['arbitrum-camelot-v3', 'arbitrum-camelot-v2'] },
  { id: 'SOL/USDC', chain: 'solana', chainId: 0, tokenA: 'SOL', tokenB: 'USDC', venues: ['solana-jupiter'] },
];

test('scout radar: registry validates every scanner chain, required venue, all 18 lenders and the single-key Etherscan V2 API', () => {
  const result = validateScoutRegistry();
  assert.deepEqual(result.problems, []);
  assert.equal(result.ok, true);
  assert.deepEqual([...SCOUT_SCAN_CHAINS], ['ethereum', 'base', 'arbitrum', 'solana']);
  assert.equal(result.counts.scannerChains, 4);
  assert.equal(result.counts.lenders, 18);
  assert.equal(result.counts.v4FlashIds, 0);
  assert.ok(result.counts.venues >= 25);
  for (const chain of SCOUT_SCAN_CHAINS) {
    assert.ok(SCOUT_VENUES.some((venue) => venue.chain === chain), `chain ${chain} must have at least one venue`);
  }
  const etherscan = SCOUT_APIS.find((api) => api.id === 'etherscan-v2');
  assert.ok(etherscan);
  assert.deepEqual([...etherscan.envNames], ['ETHERSCAN_API_KEY']);
  assert.equal(etherscan.status, 'WIRED');
  assert.ok(etherscan.detail.includes('50+'));
  const failed = SCOUT_FAILED_DOC_READS.filter((doc) => doc.status === 'FAILED');
  assert.equal(failed.length, 2);
  for (const doc of failed) assert.ok((doc.reason ?? '').startsWith('FAILED:'));
});

test('scout radar: every venue matrix notRead venue maps to a READ official doc row and V4 has no invented flash id', () => {
  const matrix = JSON.parse(readFileSync(new URL('../data/venue-matrix-2026-12-28.json', import.meta.url), 'utf8')) as {
    notRead: { chain: string; venue: string; reason: string }[];
  };
  assert.ok(matrix.notRead.length > 0);
  const expected: Record<string, string[]> = {
    'Uniswap V4': ['ethereum-uniswap-v4', 'base-uniswap-v4', 'arbitrum-uniswap-v4'],
    Curve: ['ethereum-curve', 'arbitrum-curve'],
    'Balancer V2': ['ethereum-balancer-v2', 'arbitrum-balancer-v2'],
    '1inch aggregator': ['ethereum-1inch'],
    'Aerodrome V2 (volatile/stable)': ['base-aerodrome-v2'],
    'SushiSwap V2': ['base-sushiswap'],
    Camelot: ['arbitrum-camelot-v2'],
    Velodrome: ['optimism-velodrome'],
  };
  for (const row of matrix.notRead) {
    const venueId = expected[row.venue]?.find((id) => SCOUT_VENUES.some((item) => item.id === id && item.chain === row.chain));
    if (venueId !== undefined) {
      const venue = SCOUT_VENUES.find((item) => item.id === venueId);
      assert.ok(venue, `missing registry row for ${row.chain} ${row.venue}`);
      assert.equal(venue.docs.status, 'READ');
      assert.match(venue.docs.url, /^https:\/\//);
      assert.match(venue.docs.readAtPt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})? PST$/);
    }
  }
  for (const id of ['solana-jupiter', 'solana-raydium', 'solana-orca-whirlpool']) {
    const venue = SCOUT_VENUES.find((item) => item.id === id);
    assert.ok(venue);
    assert.equal(venue.docs.status, 'READ');
  }
  assert.equal(UNISWAP_V4_FLASH_ID_GAP.providerId, null);
  assert.equal(UNISWAP_V4_FLASH_ID_GAP.status, 'NO_FLASH_ID');
  assert.equal(SCOUT_FLASH_LENDERS.some((lender) => lender.providerId > 18), false);
  assert.equal(unquotedVenueGaps().length > 0, true);
});

test('scout radar: validator fails loud on a missing read time, a missing required venue, an invented V4 flash id and a wrong Etherscan env', () => {
  const venues = SCOUT_VENUES.map((venue) => ({ ...venue, docs: { ...venue.docs } }));
  const lenders = SCOUT_FLASH_LENDERS.map((lender) => ({ ...lender }));
  const apis = SCOUT_APIS.map((api) => ({ ...api, envNames: [...api.envNames] }));
  const first = venues[0] as ScoutVenue;
  first.docs.readAtPt = 'yesterday';
  const curve = venues.find((venue) => venue.id === 'ethereum-curve');
  assert.ok(curve);
  curve.docs.status = 'FAILED';
  curve.docs.reason = '';
  lenders.pop();
  lenders.push({
    ...(SCOUT_FLASH_LENDERS[0] as (typeof SCOUT_FLASH_LENDERS)[number]),
    providerId: 19,
    name: 'Uniswap V4 flash pool',
    feeBps: 0,
    feeDetail: 'invented',
  });
  const etherscan = apis.find((api) => api.id === 'etherscan-v2');
  assert.ok(etherscan);
  etherscan.envNames = ['ETHERSCAN_API_KEY', 'BASE_ETHERSCAN_KEY'];
  const result = validateScoutRegistry(venues, lenders, apis);
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((problem) => problem.includes('readAtPt')));
  assert.ok(result.problems.some((problem) => problem.includes('ethereum-curve is FAILED without a reason')));
  assert.ok(result.problems.some((problem) => problem.includes('lender ids must be exactly 1..18')));
  assert.ok(result.problems.some((problem) => problem.includes('no flash id outside 1..18')));
  assert.ok(result.problems.some((problem) => problem.includes('Etherscan V2 must read only ETHERSCAN_API_KEY')));
});

test('scout radar: lender rows keep fee UNKNOWN as null never zero, keep chains and the gaps for 13, 17 and 18', () => {
  const rows = scoutLenderRows();
  assert.equal(rows.length, 18);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const aave = byId.get('provider-1');
  assert.ok(aave);
  assert.equal(aave.feeBps, 5);
  assert.deepEqual(aave.chains, ['ethereum', 'base', 'arbitrum']);
  const compound = byId.get('provider-5');
  assert.ok(compound);
  assert.equal(compound.feeBps, null);
  const equalizer = byId.get('provider-9');
  assert.ok(equalizer);
  assert.equal(equalizer.feeBps, null);
  assert.deepEqual(equalizer.chains, []);
  for (const id of [4, 5, 6, 7, 9, 10, 11, 16, 17]) {
    const row = SCOUT_FLASH_LENDERS.find((lender) => lender.providerId === id);
    assert.ok(row);
    assert.equal(row.feeBps, null, `provider ${id} fee must stay UNKNOWN null`);
    assert.equal(row.feeStatus === 'KNOWN', false);
  }
  for (const id of [13, 17, 18]) {
    const row = SCOUT_FLASH_LENDERS.find((lender) => lender.providerId === id);
    assert.ok(row);
    assert.ok((row.gap ?? '').length > 0, `provider ${id} must keep its gap note`);
    assert.match(row.docUrl, /^https:\/\//);
    assert.match(row.docReadAtPt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})? PST$/);
  }
  const unknownFee = rows.find((row) => row.id === 'provider-4');
  assert.ok(unknownFee);
  assert.equal(unknownFee.feeBps, null);
  assert.notEqual(unknownFee.feeBps, 0);
});

test('scout radar: combination plan covers every pair x lender x venue x both directions and names each blocker including no Solana flash lender', () => {
  const lenders: ScoutLender[] = [
    ...scoutLenderRows(),
    ...(SOLANA_NO_FLASH_LENDER.feeBps === null ? [SOLANA_NO_FLASH_LENDER] : []),
  ];
  const plan = buildScoutPlan(PAIRS, lenders);
  const venueCount = PAIRS.reduce((sum, pair) => sum + pair.venues.length, 0);
  assert.equal(plan.total, venueCount * lenders.length * 2);
  assert.equal(plan.rows.length, plan.total);
  assert.equal(plan.byChain.ethereum, 2 * lenders.length * 2);
  assert.equal(plan.byChain.base, 1 * lenders.length * 2);
  assert.equal(plan.byChain.arbitrum, 2 * lenders.length * 2);
  assert.equal(plan.byChain.solana, 1 * lenders.length * 2);
  for (const pair of PAIRS) {
    for (const venue of pair.venues) {
      const rows = plan.rows.filter((row) => row.pairId === pair.id && row.venue === venue);
      assert.ok(rows.some((row) => row.direction === 'A->B'));
      assert.ok(rows.some((row) => row.direction === 'B->A'));
    }
  }
  const solanaRows = plan.rows.filter((row) => row.chain === 'solana');
  assert.ok(solanaRows.length > 0);
  assert.equal(solanaRows.every((row) => row.eligible === false), true);
  assert.ok(plan.blockers.some((blocker) => blocker.code === 'no_solana_flash_lender'));
  assert.ok(plan.blockers.some((blocker) => blocker.code === 'lender_not_on_chain'));
  assert.ok(plan.blockers.some((blocker) => blocker.code === 'lender_fee_unknown'));
  const solanaBlockers = plan.blockers.filter((blocker) => blocker.chain === 'solana' && blocker.code === 'no_solana_flash_lender');
  assert.equal(solanaBlockers.length, 2);
  assert.match(solanaBlockers[0]?.reason ?? '', /never zero/);
});

test('scout radar: the plan keeps a loss one way as the opposite direction row and counts only eligible combinations', () => {
  const pairs: ScoutPair[] = [
    { id: 'WETH/USDC', chain: 'ethereum', chainId: 1, tokenA: 'WETH', tokenB: 'USDC', venues: ['ethereum-uniswap-v3'] },
  ];
  const lenders: ScoutLender[] = [
    { id: 'provider-1', name: 'Aave V3', chains: ['ethereum'], feeBps: 5 },
    { id: 'provider-4', name: 'Uniswap V3 pool', chains: ['ethereum'], feeBps: null },
    { id: 'provider-2', name: 'Balancer V2', chains: ['base'], feeBps: 0 },
  ];
  const plan = buildScoutPlan(pairs, lenders);
  assert.equal(plan.total, 6);
  assert.equal(plan.eligible, 2);
  assert.deepEqual(
    plan.rows.filter((row) => row.eligible).map((row) => row.direction),
    ['A->B', 'B->A'],
  );
  const eligibleKeys = plan.rows.filter((row) => row.eligible).map((row) => row.key);
  assert.ok(eligibleKeys[0]?.endsWith(':A->B'));
  assert.ok(eligibleKeys[1]?.endsWith(':B->A'));
  const unknown = plan.rows.filter((row) => row.lenderId === 'provider-4');
  assert.equal(unknown.length, 2);
  assert.equal(unknown.every((row) => row.eligible === false && row.blocker === 'lender_fee_unknown'), true);
  const offChain = plan.rows.filter((row) => row.lenderId === 'provider-2');
  assert.equal(offChain.length, 2);
  assert.equal(offChain.every((row) => row.blocker === 'lender_not_on_chain'), true);
  assert.equal(plan.blockers.length, 4);
});

test('scout radar: every confirmed venue matrix pair, venue and fee tier is wired into the market catalog and both directions of the plan', () => {
  const matrix = JSON.parse(readFileSync(new URL('../data/venue-matrix-2026-12-28.json', import.meta.url), 'utf8')) as {
    venues: { chain: string; venueKind: string; feeBps: number | null; status: string; asset: string; token: string; quoteToken: string }[];
  };
  const okRows = matrix.venues.filter((row) => row.status === 'OK' && row.venueKind !== 'aave-oracle');
  assert.ok(okRows.length >= 100);
  for (const row of okRows) {
    const chain = row.chain as 'ethereum' | 'base' | 'arbitrum';
    const pair = SCOUT_MARKETS.find((entry) => entry.chain === chain && entry.tokenA.toLowerCase() === row.token.toLowerCase());
    assert.ok(pair, `missing market for ${row.chain} ${row.asset}/USDC`);
    assert.equal(pair.tokenB.toLowerCase(), row.quoteToken.toLowerCase());
    const lanes = SCOUT_VENUE_LANES[chain].filter((lane) => lane.kind === row.venueKind);
    assert.ok(lanes.length > 0, `missing venue kind ${row.venueKind} on ${chain}`);
    if (row.venueKind === 'uniswap-v3' || row.venueKind === 'pancake-v3') {
      assert.ok(lanes.some((lane) => lane.feeBps === row.feeBps), `missing ${row.venueKind} fee ${String(row.feeBps)} on ${chain}`);
    }
  }
  for (const chain of ['ethereum', 'base', 'arbitrum'] as const) {
    const lanes = SCOUT_VENUE_LANES[chain];
    const pairs = scoutMarketPairs(chain);
    assert.ok(pairs.length > 0);
    const plan = buildScoutPlan(pairs, scoutLenderRows());
    const laneKeys = new Set(plan.rows.filter((row) => row.chain === chain).map((row) => row.venue));
    for (const lane of lanes) assert.ok(laneKeys.has(lane.id), `plan missing lane ${lane.id}`);
    for (const pair of pairs) {
      for (const lane of lanes) {
        const rows = plan.rows.filter((row) => row.chain === chain && row.pairId === pair.id && row.venue === lane.id);
        assert.ok(rows.some((row) => row.direction === 'A->B'), `missing A->B for ${pair.id} ${lane.id}`);
        assert.ok(rows.some((row) => row.direction === 'B->A'), `missing B->A for ${pair.id} ${lane.id}`);
      }
    }
  }
  assert.equal(SCOUT_VENUE_LANES.ethereum.length, 9);
  assert.equal(SCOUT_VENUE_LANES.base.length, 13);
  assert.equal(SCOUT_VENUE_LANES.arbitrum.length, 10);
  assert.equal(SCOUT_MARKETS.length, 25);
  assert.ok(scoutLaneByVenueKey('base-aerodrome-slipstream:100'));
  assert.equal(scoutLaneByVenueKey('base-aerodrome-v2:0'), undefined);
});

test('scout radar: a quote carries real swap fee and gas terms and net is gap minus pool fees, flash fee and gas', () => {
  const quote = buildScoutQuote({
    quoteId: 'q-1',
    readAtUtc: '2026-12-30T00:00:00.000Z',
    block: '100',
    grossOutputUsd: 1005,
    inputUsd: 1000,
    swapFeeLeg1Usd: 0.5,
    swapFeeLeg2Usd: 0.4,
    l2L1DataFeeUsd: 0.1,
    baseFeeUsd: 1.2,
    priorityFeeBidUsd: 0,
  });
  assert.equal(quote.ok, true);
  const flashFeeUsd = (1000 * 5) / 10_000;
  const net = netAfterFees({
    grossOutputUsd: quote.grossOutputUsd as number,
    inputUsd: quote.inputUsd as number,
    flashLenderFeeUsd: flashFeeUsd,
    swapFeeLeg1Usd: quote.swapFeeLeg1Usd as number,
    swapFeeLeg2Usd: quote.swapFeeLeg2Usd as number,
    l2L1DataFeeUsd: quote.l2L1DataFeeUsd as number,
    baseFeeUsd: quote.baseFeeUsd as number,
    priorityFeeBidUsd: quote.priorityFeeBidUsd as number,
  });
  assert.ok(Math.abs(net.netUsd - (5 - 0.5 - 0.4 - 0.1 - 1.2 - 0.5)) < 1e-9);
  assert.throws(() => buildScoutQuote({
    quoteId: 'q-2',
    readAtUtc: '2026-12-30T00:00:00.000Z',
    block: '100',
    grossOutputUsd: 1005,
    inputUsd: 1000,
    swapFeeLeg1Usd: Number.NaN,
    swapFeeLeg2Usd: 0.4,
    l2L1DataFeeUsd: 0,
    baseFeeUsd: 1,
    priorityFeeBidUsd: 0,
  }), /swapFeeLeg1Usd must be a finite non-negative number/);
  assert.throws(() => buildScoutQuote({
    quoteId: '',
    readAtUtc: '2026-12-30T00:00:00.000Z',
    block: '100',
    grossOutputUsd: 1000,
    inputUsd: 1000,
    swapFeeLeg1Usd: 0,
    swapFeeLeg2Usd: 0,
    l2L1DataFeeUsd: 0,
    baseFeeUsd: 0,
    priorityFeeBidUsd: 0,
  }), /quoteId/);
});

test('scout radar: the live quote engine quotes both directions on a venue lane with nonzero swap fees, gas and L1 terms and a fresh quote id each scan', async () => {
  const market = SCOUT_MARKETS.find((entry) => entry.chain === 'ethereum' && entry.tokenASymbol === 'WETH');
  assert.ok(market);
  const lane = SCOUT_VENUE_LANES.ethereum.find((entry) => entry.kind === 'sushi-v2');
  assert.ok(lane);
  const pair = '0x00000000000000000000000000000000000000f1' as const;
  const abi = parseAbi([
    'function getPair(address tokenA, address tokenB) view returns (address)',
    'function token0() view returns (address)',
    'function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)',
  ]);
  const call = async (to: `0x${string}`, data: Hex): Promise<Hex> => {
    if (to.toLowerCase() === lane.factory.toLowerCase()) {
      return encodeFunctionResult({ abi, functionName: 'getPair', result: pair });
    }
    if (to.toLowerCase() === pair.toLowerCase()) {
      const selector = data.slice(0, 10);
      if (selector === '0x0dfe1681') return encodeFunctionResult({ abi, functionName: 'token0', result: market.tokenA });
      if (selector === '0x0902f1ac') {
        return encodeFunctionResult({ abi, functionName: 'getReserves', result: [1_000_000n * 10n ** 18n, 3_000_000n * 10n ** 6n, 0] });
      }
    }
    throw new Error(`unexpected call to ${to} data ${data.slice(0, 10)}`);
  };
  const base = {
    market,
    lane,
    pricesUsd: { [market.tokenA.toLowerCase()]: 3000, [market.tokenB.toLowerCase()]: 1 },
    sizeUsd: 500,
    block: '100',
    gasPriceWei: 10_000_000_000n,
    ethUsd: 3000,
    l1FeeUsd: 0.1,
    readAtUtc: '2026-12-30T00:00:00.000Z',
    call,
  };
  const ab = await quoteScoutDirection({ ...base, direction: 'A->B', quoteSeq: 1 });
  const ba = await quoteScoutDirection({ ...base, direction: 'B->A', quoteSeq: 1 });
  const fresh = await quoteScoutDirection({ ...base, direction: 'A->B', quoteSeq: 2 });
  assert.equal(ab.ok, true);
  assert.equal(ba.ok, true);
  assert.equal(fresh.ok, true);
  assert.match(ab.quoteId ?? '', /ethereum-sushiswap:0:ethereum:WETH\/USDC:A->B:1$/);
  assert.match(ba.quoteId ?? '', /B->A:1$/);
  assert.notEqual(ab.quoteId, fresh.quoteId);
  assert.equal(ab.block, '100');
  assert.ok((ab.swapFeeLeg1Usd ?? 0) > 0);
  assert.ok((ab.swapFeeLeg2Usd ?? 0) > 0);
  assert.ok((ab.baseFeeUsd ?? 0) > 0);
  assert.equal(ab.l2L1DataFeeUsd, 0.1);
  assert.ok((ab.grossOutputUsd ?? 0) < (ab.inputUsd ?? 0), 'a round trip through one pool loses fees and must quote less output than input');
  const net = netAfterFees({
    grossOutputUsd: ab.grossOutputUsd as number,
    inputUsd: ab.inputUsd as number,
    flashLenderFeeUsd: ((ab.inputUsd as number) * 5) / 10_000,
    swapFeeLeg1Usd: ab.swapFeeLeg1Usd as number,
    swapFeeLeg2Usd: ab.swapFeeLeg2Usd as number,
    l2L1DataFeeUsd: ab.l2L1DataFeeUsd as number,
    baseFeeUsd: ab.baseFeeUsd as number,
    priorityFeeBidUsd: ab.priorityFeeBidUsd as number,
  });
  const gap = (ab.grossOutputUsd as number) - (ab.inputUsd as number);
  const expected = gap - (ab.swapFeeLeg1Usd as number) - (ab.swapFeeLeg2Usd as number) - ((ab.inputUsd as number) * 5) / 10_000 - 0.1 - (ab.baseFeeUsd as number);
  assert.ok(Math.abs(net.netUsd - expected) < 1e-6);
  assert.ok(net.netUsd < 0);
});

test('scout radar: ping repeats a live opportunity at a steady interval, backs off once on a rate limit and stops when the gap closes or the floor is missed', async () => {
  const waits: number[] = [];
  const pings: number[] = [];
  const quotes: ScoutPingQuote[] = [
    { ok: true, netUsd: 3.5, quoteId: 'q-1', readAtUtc: '2026-12-30T00:00:00.000Z', block: '100' },
    { ok: false, reason: 'HTTP 429', rateLimited: true },
    { ok: true, netUsd: 2.5, quoteId: 'q-2', readAtUtc: '2026-12-30T00:06:00.000Z', block: '101' },
    { ok: true, netUsd: 1.5, quoteId: 'q-3', readAtUtc: '2026-12-30T00:07:00.000Z', block: '102' },
    { ok: true, netUsd: 0, quoteId: 'q-4', readAtUtc: '2026-12-30T00:08:00.000Z', block: '103' },
  ];
  let index = 0;
  const stops: string[] = [];
  const stop = await pingLiveOpportunity({
    quote: () => quotes[index++] ?? { ok: false, reason: 'ran out of quotes' },
    wait: async (ms) => {
      waits.push(ms);
    },
    now: () => Date.parse('2026-12-30T00:10:00.000Z'),
    onPing: (ping) => pings.push(ping.ping),
    onStop: (record) => stops.push(record.reason),
  });
  assert.equal(stop.reason, 'gap_closed');
  assert.equal(stop.pings, 3);
  assert.equal(stop.backoffs, 1);
  assert.deepEqual(pings, [1, 2, 3]);
  assert.deepEqual(waits, [SCOUT_PING_INTERVAL_MS, SCOUT_PING_BACKOFF_MS, SCOUT_PING_INTERVAL_MS, SCOUT_PING_INTERVAL_MS]);
  assert.equal(stops.length, 1);
  assert.equal(stop.lastNetUsd, 0);
  assert.equal(stop.lastQuoteId, 'q-4');

  const floorWait: number[] = [];
  let floorIndex = 0;
  const floorQuotes: ScoutPingQuote[] = [
    { ok: true, netUsd: 2, quoteId: 'f-1', readAtUtc: '2026-12-30T00:00:00.000Z', block: '100' },
    { ok: true, netUsd: 0.4, quoteId: 'f-2', readAtUtc: '2026-12-30T00:01:00.000Z', block: '101' },
  ];
  const floorStop = await pingLiveOpportunity({
    quote: () => floorQuotes[floorIndex++] ?? { ok: false, reason: 'out' },
    wait: async (ms) => {
      floorWait.push(ms);
    },
    floorUsd: 0.5,
  });
  assert.equal(floorStop.reason, 'profit_floor');
  assert.notEqual(floorStop.reason, 'gap_closed');
  assert.deepEqual(floorWait, [SCOUT_PING_INTERVAL_MS]);

  const rateWaits: number[] = [];
  const rateStop = await pingLiveOpportunity({
    quote: () => ({ ok: false, reason: 'HTTP 429 twice', rateLimited: true }),
    wait: async (ms) => {
      rateWaits.push(ms);
    },
  });
  assert.equal(rateStop.reason, 'rate_limited');
  assert.equal(rateStop.backoffs, 1);
  assert.deepEqual(rateWaits, [SCOUT_PING_BACKOFF_MS], 'only one rate-limit backoff, never a retry loop');

  const cappedWaits: number[] = [];
  const capped = await pingLiveOpportunity({
    quote: () => ({ ok: true, netUsd: 1, quoteId: 'c', readAtUtc: '2026-12-30T00:00:00.000Z', block: '1' }),
    wait: async (ms) => {
      cappedWaits.push(ms);
    },
    maxPings: 2,
  });
  assert.equal(capped.reason, 'max_pings');
  assert.equal(capped.pings, 2);
  assert.deepEqual(cappedWaits, [SCOUT_PING_INTERVAL_MS]);
});

test('scout radar: every market token on each chain comes from one Aave oracle price read and decodes to every pair', () => {
  for (const chain of ['ethereum', 'base', 'arbitrum'] as const) {
    const request = scoutOraclePriceAssets(chain);
    const expected = new Set<string>();
    for (const market of SCOUT_MARKETS.filter((entry) => entry.chain === chain)) {
      expected.add(market.tokenA.toLowerCase());
      expected.add(market.tokenB.toLowerCase());
    }
    assert.equal(request.oracle, PRICE_PING_CHAINS[chain].oracle);
    assert.deepEqual(new Set(request.assets), expected);
    assert.equal(request.assets.length, expected.size, 'no duplicate token addresses');
    const raw = request.assets.map((_, index) => (BigInt(1_000_000 + index) * 10n ** 8n).toString());
    const prices = parseScoutOraclePrices(request, raw);
    for (const asset of request.assets) {
      const price = prices[asset];
      assert.ok(price !== undefined && Number.isFinite(price) && price > 0, `price for ${asset} must be decoded`);
    }
    const zero = raw.map((value, index) => (index === 0 ? '0' : value));
    assert.throws(() => parseScoutOraclePrices(request, zero), /zero price/);
    assert.throws(() => parseScoutOraclePrices(request, raw.slice(1)), /price\(s\) for/);
    const missing = raw.map((value, index) => (index === 0 ? '' : value));
    assert.throws(() => parseScoutOraclePrices(request, missing), /uint256 string/);
  }
});

test('scout radar: chain RPC host list is chain-correct and fails over to the next host on a rate limit', async () => {
  const config = JSON.parse(readFileSync(new URL('../config/rate-budget.json', import.meta.url), 'utf8')) as {
    hosts: { id: string; host: string }[];
  };
  const ids = new Set(config.hosts.map((host) => host.id));
  for (const chain of ['ethereum', 'base', 'arbitrum'] as const) {
    const hosts = SCOUT_CHAIN_RPC_HOSTS[chain];
    assert.ok(hosts.length >= 2, `${chain} needs at least one fallback host`);
    assert.equal(hosts[0]?.hostId, PRICE_PING_CHAINS[chain].hostId);
    for (const host of hosts) assert.ok(ids.has(host.hostId), `${host.hostId} must exist in config/rate-budget.json`);
  }
  const baseHosts = SCOUT_CHAIN_RPC_HOSTS.base;
  assert.equal(baseHosts.find((host) => host.hostId === 'tenderly-base')?.url, 'https://gateway.tenderly.co/public/base');
  assert.ok(baseHosts.every((host) => !host.url.endsWith('gateway.tenderly.co')), 'the Tenderly Base URL needs /public/base');
  assert.ok(SCOUT_CHAIN_RPC_HOSTS.arbitrum.every((host) => host.hostId !== 'tenderly-eth'), 'an Ethereum host must never serve Arbitrum');
  const tried: string[] = [];
  const result = await scoutRpcWithHostFailover(baseHosts, async (host) => {
    tried.push(host.hostId);
    if (tried.length === 1) throw new Error('HTTP 429 rate limit');
    return host.url;
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.hostId, baseHosts[1]?.hostId);
    assert.equal(result.value, baseHosts[1]?.url);
    assert.equal(result.attempts, 2);
    assert.match(result.failures[0] ?? '', /^base-drpc: HTTP 429/);
  }
  const allFail = await scoutRpcWithHostFailover([baseHosts[0]!, baseHosts[1]!], async () => {
    throw new Error('HTTP 503');
  });
  assert.equal(allFail.ok, false);
  assert.equal(allFail.failures.length, 2);
  await assert.rejects(() => scoutRpcWithHostFailover([], async () => 1), /empty host list/);
});
