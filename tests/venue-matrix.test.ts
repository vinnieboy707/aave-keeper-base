// PURPOSE: Test file that checks venue matrix.test for aave-keeper-base.
/**
 * Same-asset venue matrix builder (src/venue-matrix.ts), its read-only CLI
 * wiring and the saved data/venue-matrix-2026-12-28.json file.
 *
 * Each rule is a named test: exact net arithmetic at $100/$1,000/$10,000,
 * same-asset pairs only and failed venues never zero, failed size quotes,
 * top 20 ranking with clears-zero count and best net with n/window/source,
 * cited bridge cost and time, Aave oracle cross-chain gap, first rate-limit
 * backoff, and read-only CLI and data file provenance fields.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  bridgeRouteFor,
  buildVenueMatrix,
  computePairSize,
  isRateLimitText,
  MATRIX_BRIDGE_ROUTES,
  runWithRateLimitBackoff,
  VENUE_MATRIX_OUT_DEFAULT,
  VENUE_MATRIX_RATE_BUDGET_JOB,
  VENUE_MATRIX_RATE_LIMIT_BACKOFF_MS,
  VENUE_MATRIX_SIZES_USD,
  type MatrixChain,
  type MatrixChainCost,
  type MatrixWindow,
  type PairSizeResult,
  type VenuePriceRow,
  type VenueSizeQuote,
} from '../src/venue-matrix.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');
const WINDOW: MatrixWindow = {
  startUtc: '2026-12-28T09:00:00.000Z',
  startPt: '2026-12-28 01:00:00 PST',
  endUtc: '2026-12-28T09:01:00.000Z',
  endPt: '2026-12-28 01:01:00 PST',
};
const SOURCE = 'test source: pinned block live quotes';

function chainCost(chain: MatrixChain, gasPriceWei: string, ethUsd = 2000): MatrixChainCost {
  const chainId = chain === 'ethereum' ? 1 : chain === 'base' ? 8453 : 42161;
  return {
    chain,
    chainId,
    block: 100,
    blockHash: `0x${'1'.repeat(64)}`,
    gasPriceWei,
    ethUsd,
    host: `${chain}.example`,
    readAtPt: '2026-12-28 01:00:00 PST',
    readAtUtc: '2026-12-28T09:00:00.000Z',
  };
}

const CHAIN_COSTS: MatrixChainCost[] = [
  chainCost('ethereum', '100000000'),
  chainCost('base', '10000000'),
  chainCost('arbitrum', '10000000'),
];

function sizeQuotes(
  priceUsd: number,
  feeBps: number,
  impacts: Record<number, number>,
  gasUnits = 100_000,
  status: 'OK' | 'FAILED' = 'OK',
): VenueSizeQuote[] {
  return VENUE_MATRIX_SIZES_USD.map((sizeUsd) => {
    const impact = impacts[sizeUsd] ?? 0;
    const costBps = feeBps + impact;
    return {
      sizeUsd,
      status,
      effectivePriceUsd: status === 'OK' ? priceUsd * (1 - costBps / 10_000) : null,
      buyEffectivePriceUsd: status === 'OK' ? priceUsd * (1 + costBps / 10_000) : null,
      impactBps: status === 'OK' ? impact : null,
      buyImpactBps: status === 'OK' ? impact : null,
      gasUnits: status === 'OK' ? gasUnits : null,
      ...(status === 'FAILED' ? { error: 'quote reverted' } : {}),
    };
  });
}

let poolSeq = 0;
function venue(overrides: Partial<VenuePriceRow> & { asset: string; chain: MatrixChain; venue: string }): VenuePriceRow {
  poolSeq += 1;
  const priceUsd: number = overrides.priceUsd ?? 2000;
  const feeBps: number = overrides.feeBps === undefined || overrides.feeBps === null ? 5 : overrides.feeBps;
  const status = overrides.status ?? (overrides.priceUsd === null ? 'FAILED' : 'OK');
  const effectiveFee: number = status === 'OK' ? feeBps : 0;
  return {
    asset: overrides.asset,
    chain: overrides.chain,
    venue: overrides.venue,
    venueKind: overrides.venueKind ?? 'uniswap-v3',
    pool: overrides.pool ?? `0x${poolSeq.toString(16).padStart(40, '0')}`,
    poolCodeBytes: 1000,
    token: '0x0000000000000000000000000000000000000001',
    quoteToken: '0x0000000000000000000000000000000000000002',
    pair: overrides.pair ?? 'ETH/USDC',
    priceUsd,
    feeBps: status === 'OK' ? feeBps : (overrides.feeBps ?? null),
    feeSource: 'pool.fee() read',
    sizes: overrides.sizes ?? sizeQuotes(priceUsd, effectiveFee, { 100: 1, 1000: 5, 10000: 30 }, 100_000),
    gasUnitsSource: 'quoter gasEstimate at each size',
    block: 100,
    host: `${overrides.chain}.example`,
    readAtUtc: '2026-12-28T09:00:00.000Z',
    readAtPt: '2026-12-28 01:00:00 PST',
    method: 'eth_call quoteExactInputSingle',
    tradable: overrides.tradable ?? true,
    status,
    ...(status === 'FAILED' ? { error: overrides.error ?? 'read FAILED' } : {}),
  };
}

test('matrix: gross gap minus fees, impact, slippage, gas and bridge gives the exact net at each size', () => {
  const buy = venue({
    asset: 'ETH',
    chain: 'ethereum',
    venue: 'Uniswap V3 0.05%',
    priceUsd: 2000,
    feeBps: 5,
    sizes: sizeQuotes(2000, 5, { 100: 1, 1000: 5, 10000: 30 }, 100_000),
  });
  const sell = venue({
    asset: 'ETH',
    chain: 'base',
    venue: 'Aerodrome Slipstream tickSpacing 100',
    venueKind: 'aerodrome-slipstream',
    priceUsd: 2020,
    feeBps: 10,
    sizes: sizeQuotes(2020, 10, { 100: 2, 1000: 8, 10000: 40 }, 80_000),
  });
  const build = buildVenueMatrix([buy, sell], CHAIN_COSTS, { window: WINDOW, source: SOURCE });
  assert.equal(build.pairCount, 1);
  const pair = build.pairs[0];
  assert.ok(pair);
  assert.equal(pair.crossChain, true);
  assert.equal(pair.tradable, true);
  assert.equal(pair.grossGapBps, 100);
  const expected = [
    { size: 100, gross: 1, fee: 0.15, impact: 0.03, slip: 0.3, gas: 0.0216, bridge: 0.04, buyImpact: 1, sellImpact: 2 },
    { size: 1000, gross: 10, fee: 1.5, impact: 1.3, slip: 3, gas: 0.0216, bridge: 0.04, buyImpact: 5, sellImpact: 8 },
    { size: 10000, gross: 100, fee: 15, impact: 70, slip: 30, gas: 0.0216, bridge: 0.04, buyImpact: 30, sellImpact: 40 },
  ];
  for (const row of expected) {
    const sizeRow: PairSizeResult | undefined = pair.sizes.find((item) => item.sizeUsd === row.size);
    assert.ok(sizeRow, `size ${row.size} exists`);
    assert.equal(sizeRow.status, 'OK');
    assert.equal(sizeRow.grossGapUsd, row.gross);
    assert.equal(sizeRow.poolFeeUsd, row.fee);
    assert.equal(sizeRow.poolFeeBps, 15);
    assert.equal(sizeRow.impactUsd, row.impact);
    assert.equal(sizeRow.slippageBps, 30);
    assert.equal(sizeRow.slippageUsd, row.slip);
    assert.equal(sizeRow.gasUsd, row.gas);
    assert.equal(sizeRow.bridgeUsd, row.bridge);
    assert.equal(sizeRow.bridgeMinutes, 4);
    // Executable quotes include fees and impact; they are shown above and not subtracted twice.
    const buyEff = 2000 * (1 + (5 + row.buyImpact) / 10_000);
    const sellEff = 2020 * (1 - (10 + row.sellImpact) / 10_000);
    assert.ok(sizeRow.buyEffectivePriceUsd !== null && sizeRow.sellEffectivePriceUsd !== null);
    assert.ok(Math.abs(sizeRow.buyEffectivePriceUsd - buyEff) < 1e-6);
    assert.ok(Math.abs(sizeRow.sellEffectivePriceUsd - sellEff) < 1e-6);
    const executableGross = Math.round(row.size * (sellEff / buyEff - 1) * 1e6) / 1e6;
    assert.equal(sizeRow.executableGrossUsd, executableGross);
    const net = Math.round((executableGross - row.slip - row.gas - row.bridge) * 1e6) / 1e6;
    assert.equal(sizeRow.netUsd, net);
    assert.equal(sizeRow.netBps, Math.round((net / row.size) * 1e8) / 1e4);
    assert.equal(sizeRow.clearsZero, net > 0);
  }
  // Same-chain pair pays no bridge cost or time.
  const sellSame = venue({ asset: 'ETH', chain: 'ethereum', venue: 'PancakeSwap V3 0.05%', venueKind: 'pancake-v3', priceUsd: 2020, feeBps: 5 });
  const same = computePairSize({ buy, sell: sellSame, sizeUsd: 100, chainCosts: new Map(CHAIN_COSTS.map((c) => [c.chain, c])), slippageBps: 30 });
  assert.equal(same.status, 'OK');
  assert.equal(same.bridgeUsd, 0);
  assert.equal(same.bridgeMinutes, 0);
  // A missing chain gas cost makes the size FAILED, never zero.
  const noBase = computePairSize({
    buy,
    sell,
    sizeUsd: 100,
    chainCosts: new Map([['ethereum', CHAIN_COSTS[0] as MatrixChainCost]]),
    slippageBps: 30,
  });
  assert.equal(noBase.status, 'FAILED');
  assert.equal(noBase.netUsd, null);
});

test('matrix: only same-asset pairs on different venues or chains are compared and a failed venue is never zero', () => {
  const a = venue({ asset: 'ETH', chain: 'ethereum', venue: 'Uniswap V3 0.05%', priceUsd: 2000 });
  const samePool = venue({ asset: 'ETH', chain: 'ethereum', venue: 'Uniswap V3 0.05%', priceUsd: 1999, pool: a.pool });
  const duplicateOnly = buildVenueMatrix([a, samePool], CHAIN_COSTS, { window: WINDOW, source: SOURCE });
  assert.equal(duplicateOnly.pairCount, 0, 'the same pool on the same chain is not paired with itself');
  const b = venue({ asset: 'ETH', chain: 'base', venue: 'Uniswap V3 0.05%', priceUsd: 2010 });
  const usdc = venue({ asset: 'USDC', chain: 'ethereum', venue: 'Aave V3 oracle', venueKind: 'aave-oracle', priceUsd: 1, feeBps: 0, tradable: false });
  const failed = venue({ asset: 'ETH', chain: 'arbitrum', venue: 'Uniswap V3 0.05%', priceUsd: null });
  const build = buildVenueMatrix([a, samePool, b, usdc, failed], CHAIN_COSTS, { window: WINDOW, source: SOURCE });
  assert.equal(build.failedVenueCount, 1);
  assert.equal(build.venueCount, 4);
  assert.equal(build.pairCount, 2);
  const pair = build.pairs[0];
  assert.ok(pair);
  assert.equal(pair.asset, 'ETH');
  assert.equal(pair.buyPriceUsd, 2000);
  assert.equal(pair.sellPriceUsd, 2010);
  assert.equal(pair.grossGapBps, 50);
  const second = build.pairs[1];
  assert.ok(second);
  assert.equal(second.buyPriceUsd, 1999);
  assert.equal(second.sellPriceUsd, 2010);
  // Failed venue never appears as a pair side and is never priced at zero.
  for (const row of build.pairs) {
    assert.notEqual(row.buyPool, failed.pool);
    assert.notEqual(row.sellPool, failed.pool);
    assert.ok(row.buyPriceUsd > 0 && row.sellPriceUsd > 0);
  }
});

test('matrix: a failed size quote makes that pair size FAILED with null net, never zero', () => {
  const buy = venue({ asset: 'ETH', chain: 'ethereum', venue: 'Uniswap V3 0.05%', priceUsd: 2000 });
  const badSize = sizeQuotes(2020, 10, { 100: 2, 10000: 40 }, 80_000);
  const second = badSize[1];
  assert.ok(second);
  second.status = 'FAILED';
  second.effectivePriceUsd = null;
  second.buyEffectivePriceUsd = null;
  second.impactBps = null;
  second.buyImpactBps = null;
  second.gasUnits = null;
  second.error = 'quote reverted';
  const sell = venue({ asset: 'ETH', chain: 'base', venue: 'Aerodrome Slipstream', venueKind: 'aerodrome-slipstream', priceUsd: 2020, sizes: badSize });
  const build = buildVenueMatrix([buy, sell], CHAIN_COSTS, { window: WINDOW, source: SOURCE });
  const pair = build.pairs[0];
  assert.ok(pair);
  const failedSize = pair.sizes.find((s) => s.sizeUsd === 1000);
  assert.ok(failedSize);
  assert.equal(failedSize.status, 'FAILED');
  assert.equal(failedSize.netUsd, null);
  assert.equal(failedSize.clearsZero, false);
  assert.match(failedSize.error ?? '', /quote FAILED at \$1000/);
  const ranking = build.rankings['1000'];
  assert.ok(ranking);
  assert.equal(ranking.pairCount, 0);
  assert.equal(ranking.failedPairRows, 1);
  assert.equal(ranking.clearsZero, 0);
  assert.equal(ranking.best, null);
  const okRanking = build.rankings['100'];
  assert.ok(okRanking);
  assert.equal(okRanking.pairCount, 1);
});

test('matrix: top 20 ranked by net at each size, clears-zero count, best with n, window and source', () => {
  const venues: VenuePriceRow[] = [];
  for (let i = 0; i < 26; i += 1) {
    const chain: MatrixChain = i % 2 === 0 ? 'ethereum' : 'base';
    venues.push(
      venue({
        asset: 'ETH',
        chain,
        venue: `Venue ${String(i).padStart(2, '0')}`,
        venueKind: i % 2 === 0 ? 'uniswap-v3' : 'pancake-v3',
        priceUsd: 2000 + i,
        feeBps: 5,
        sizes: sizeQuotes(2000 + i, 5, { 100: 1, 1000: 5, 10000: 30 }, 100_000),
      }),
    );
  }
  // An untradable oracle row with a huge gap must not enter the tradable ranking.
  venues.push(
    venue({ asset: 'ETH', chain: 'arbitrum', venue: 'Aave V3 oracle', venueKind: 'aave-oracle', priceUsd: 2500, feeBps: 0, tradable: false }),
  );
  const build = buildVenueMatrix(venues, CHAIN_COSTS, { window: WINDOW, source: SOURCE });
  assert.equal(build.tradablePairCount, (26 * 25) / 2);
  for (const sizeUsd of VENUE_MATRIX_SIZES_USD) {
    const ranking = build.rankings[String(sizeUsd)];
    assert.ok(ranking, `ranking ${sizeUsd} exists`);
    assert.equal(ranking.top20.length, 20);
    assert.equal(ranking.n, ranking.pairCount);
    assert.equal(ranking.pairCount, (26 * 25) / 2);
    assert.deepEqual(
      ranking.top20.map((row) => row.rank),
      Array.from({ length: 20 }, (_, i) => i + 1),
    );
    for (let i = 1; i < ranking.top20.length; i += 1) {
      const prev = ranking.top20[i - 1];
      const cur = ranking.top20[i];
      assert.ok(prev && cur);
      assert.ok(prev.netUsd >= cur.netUsd);
    }
    assert.ok(ranking.best);
    assert.equal(ranking.best.rank, 1);
    assert.equal(ranking.best.netUsd, ranking.top20[0]?.netUsd);
    assert.equal(ranking.best.buyVenue !== ranking.best.sellVenue, true);
    assert.equal(ranking.windowStartPt, WINDOW.startPt);
    assert.equal(ranking.windowEndPt, WINDOW.endPt);
    assert.equal(ranking.source, SOURCE);
    assert.equal(ranking.clearsZero, build.pairs.filter((pair) => pair.tradable && (pair.sizes.find((s) => s.sizeUsd === sizeUsd)?.netUsd ?? -1) > 0).length);
    assert.ok(ranking.clearsZero > 0 && ranking.clearsZero < ranking.pairCount);
  }
});

test('matrix: cross-chain bridge cost and time are cited and the Aave oracle cross-chain gap is reported', () => {
  assert.equal(MATRIX_BRIDGE_ROUTES.length, 6);
  for (const from of ['ethereum', 'base', 'arbitrum'] as const) {
    const to = from === 'ethereum' ? 'base' : 'ethereum';
    const route = bridgeRouteFor(from, to);
    assert.ok(route, `${from} -> ${to} exists`);
    assert.equal(route.fixedUsd, 0.04);
    assert.equal(route.minutes, 4);
    assert.match(route.sourceUrl, /^https:\/\/docs\.across\.to\//);
    assert.match(route.readAtPt, /PST$/);
  }
  const eth = venue({ asset: 'ETH', chain: 'ethereum', venue: 'Aave V3 oracle', venueKind: 'aave-oracle', priceUsd: 1581.23, feeBps: 0, tradable: false });
  const base = venue({ asset: 'ETH', chain: 'base', venue: 'Aave V3 oracle', venueKind: 'aave-oracle', priceUsd: 1576.9, feeBps: 0, tradable: false });
  const build = buildVenueMatrix([eth, base], CHAIN_COSTS, { window: WINDOW, source: SOURCE });
  assert.equal(build.pairCount, 1);
  assert.equal(build.tradablePairCount, 0);
  assert.equal(build.oraclePairCount, 1);
  assert.equal(build.oracleGaps.length, 1);
  const gap = build.oracleGaps[0];
  assert.ok(gap);
  assert.equal(gap.asset, 'ETH');
  assert.equal(gap.lowChain, 'base');
  assert.equal(gap.highChain, 'ethereum');
  assert.equal(gap.gapUsd, 4.33);
  assert.equal(gap.gapBps, 27.4589);
  const ranking = build.rankings['100'];
  assert.ok(ranking);
  assert.equal(ranking.pairCount, 0);
  assert.equal(ranking.best, null);
  const pair = build.pairs[0];
  assert.ok(pair);
  assert.equal(pair.sizes.every((s) => s.status === 'OK' && s.netUsd !== null), true);
});

test('matrix: first rate-limit error backs off once then retries once and a second error throws', async () => {
  assert.equal(isRateLimitText('HTTP 429 rate limit'), true);
  assert.equal(isRateLimitText('{"jsonrpc":"2.0","id":1,"result":"0x000000000000000000000000000000000000000000000000000000000000429f"}'), false);
  const state = { backoffUsed: false };
  const sleeps: number[] = [];
  let calls = 0;
  const value = await runWithRateLimitBackoff(
    async () => {
      calls += 1;
      if (calls === 1) throw new Error('HTTP 429 rate limit exceeded');
      return 'ok';
    },
    state,
    async (ms) => {
      sleeps.push(ms);
    },
  );
  assert.equal(value, 'ok');
  assert.equal(calls, 2);
  assert.deepEqual(sleeps, [VENUE_MATRIX_RATE_LIMIT_BACKOFF_MS]);
  assert.equal(state.backoffUsed, true);
  await assert.rejects(
    runWithRateLimitBackoff(async () => { throw new Error('HTTP 429 too many requests'); }, state, async () => undefined),
    /429/,
  );
  const fresh = { backoffUsed: false };
  const noSleep: number[] = [];
  await assert.rejects(
    runWithRateLimitBackoff(async () => { throw new Error('execution reverted'); }, fresh, async (ms) => { noSleep.push(ms); }),
    /execution reverted/,
  );
  assert.equal(noSleep.length, 0);
  assert.equal(fresh.backoffUsed, false);
});

test('matrix CLI: read-only wiring, shared rate budget job and the saved data file carry every required field', () => {
  const script = read('scripts/venue-matrix.ts');
  assert.match(script, /sharedRateBudget\(\)\.fetch/);
  assert.match(script, /VENUE_MATRIX_RATE_BUDGET_JOB/);
  assert.match(script, /runWithRateLimitBackoff/);
  assert.match(script, /getAssetPrice/);
  assert.match(script, /quoteExactInputSingle/);
  assert.doesNotMatch(script, /privateKey|writeContract|sendTransaction|--send\b.*push/);
  assert.match(script, /does not accept --send, --confirm or --live/);
  const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
  assert.equal(pkg.scripts['matrix:venues'], 'tsx scripts/venue-matrix.ts');
  const budget = JSON.parse(read('config/rate-budget.json')) as { jobs: { id: string; hosts: string[] }[] };
  const job = budget.jobs.find((item) => item.id === VENUE_MATRIX_RATE_BUDGET_JOB);
  assert.ok(job, 'venue-matrix job exists in config/rate-budget.json');
  assert.ok(job.hosts.includes('eth-drpc'));
  assert.ok(job.hosts.includes('base-drpc'));
  assert.ok(job.hosts.includes('arbitrum-drpc'));
  assert.equal(VENUE_MATRIX_OUT_DEFAULT, 'data/venue-matrix-2026-12-28.json');
  const path = join(ROOT, VENUE_MATRIX_OUT_DEFAULT);
  assert.equal(existsSync(path), true, `${VENUE_MATRIX_OUT_DEFAULT} exists`);
  interface SavedVenue {
    asset: string;
    chain: string;
    venue: string;
    venueKind: string;
    pool: string;
    pair: string;
    priceUsd: number | null;
    block: number | null;
    host: string;
    readAtPt: string;
    readAtUtc: string;
    status: string;
    tradable: boolean;
    sizes: { sizeUsd: number; status: string; impactBps: number | null }[];
  }
  interface SavedRanking {
    sizeUsd: number;
    n: number;
    pairCount: number;
    clearsZero: number;
    best: { netUsd: number; pairId: string } | null;
    top20: { rank: number; netUsd: number }[];
    windowStartPt: string;
    windowEndPt: string;
    source: string;
  }
  interface SavedFile {
    schema: string;
    readOnly: boolean;
    sizesUsd: number[];
    source: string;
    window: MatrixWindow;
    venues: SavedVenue[];
    oracleGaps: { asset: string; lowChain: string; highChain: string; gapBps: number }[];
    rankings: Record<string, SavedRanking>;
    pairs: { id: string; asset: string; tradable: boolean; sizes: { sizeUsd: number; status: string; netUsd: number | null }[] }[];
    n: { venuesRead: number; venuesOk: number; venuesFailed: number; pairs: number };
  }
  const saved = JSON.parse(read(VENUE_MATRIX_OUT_DEFAULT)) as SavedFile;
  assert.equal(saved.schema, 'venue-matrix/v1');
  assert.equal(saved.readOnly, true);
  assert.deepEqual(saved.sizesUsd, [...VENUE_MATRIX_SIZES_USD]);
  assert.match(saved.source, /read-only live/);
  assert.ok(saved.venues.length > 0);
  assert.equal(saved.n.venuesRead, saved.venues.length);
  assert.equal(saved.n.venuesOk + saved.n.venuesFailed, saved.venues.length);
  assert.equal(saved.n.pairs, saved.pairs.length);
  const chains = new Set(saved.venues.filter((row) => row.status === 'OK').map((row) => row.chain));
  assert.deepEqual([...chains].sort(), ['arbitrum', 'base', 'ethereum']);
  for (const row of saved.venues) {
    assert.ok(row.asset.length > 0);
    assert.ok(['ethereum', 'base', 'arbitrum'].includes(row.chain));
    assert.ok(row.venue.length > 0);
    assert.match(row.pool, /^0x[0-9a-f]{40}$/);
    assert.match(row.pair, /\//);
    assert.ok(typeof row.block === 'number' && row.block > 0);
    assert.ok(row.host.length > 0);
    assert.match(row.readAtPt, /PST$/);
    assert.ok(!Number.isNaN(Date.parse(row.readAtUtc)));
    assert.ok(['OK', 'FAILED'].includes(row.status));
    if (row.status === 'OK') {
      assert.ok(typeof row.priceUsd === 'number' && row.priceUsd > 0);
      assert.deepEqual(row.sizes.map((s) => s.sizeUsd), [...VENUE_MATRIX_SIZES_USD]);
    } else {
      assert.equal(row.priceUsd, null);
    }
  }
  const assets = new Set(saved.venues.filter((row) => row.status === 'OK').map((row) => row.asset));
  for (const needed of ['ETH', 'USDC', 'WBTC', 'cbBTC']) {
    assert.equal(assets.has(needed), true, `${needed} is in the matrix`);
  }
  const oracleRows = saved.venues.filter((row) => row.venueKind === 'aave-oracle' && row.status === 'OK');
  assert.ok(oracleRows.some((row) => row.asset === 'ETH' && row.chain === 'ethereum'));
  assert.ok(oracleRows.some((row) => row.asset === 'ETH' && row.chain === 'base'));
  assert.ok(saved.oracleGaps.some((gap) => gap.asset === 'ETH'));
  assert.ok(saved.pairs.some((pair) => pair.tradable));
  for (const sizeUsd of VENUE_MATRIX_SIZES_USD) {
    const ranking = saved.rankings[String(sizeUsd)];
    assert.ok(ranking, `ranking ${sizeUsd} exists`);
    assert.equal(ranking.sizeUsd, sizeUsd);
    assert.ok(ranking.top20.length <= 20);
    assert.equal(ranking.n, ranking.pairCount);
    assert.match(ranking.windowStartPt, /PST$/);
    assert.match(ranking.windowEndPt, /PST$/);
    assert.ok(ranking.source.length > 0);
    if (ranking.best !== null) assert.equal(ranking.best.netUsd, ranking.top20[0]?.netUsd);
    for (const pair of saved.pairs.filter((item) => item.tradable)) {
      const size = pair.sizes.find((item) => item.sizeUsd === sizeUsd);
      assert.ok(size);
      if (size.status === 'OK') assert.equal(typeof size.netUsd, 'number');
      else assert.equal(size.netUsd, null);
    }
  }
});
