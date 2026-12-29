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
import {
  SCOUT_APIS,
  SCOUT_FAILED_DOC_READS,
  SCOUT_FLASH_LENDERS,
  SCOUT_SCAN_CHAINS,
  SCOUT_VENUES,
  SOLANA_NO_FLASH_LENDER,
  UNISWAP_V4_FLASH_ID_GAP,
  buildScoutPlan,
  scoutLenderRows,
  unquotedVenueGaps,
  validateScoutRegistry,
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
