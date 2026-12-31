// PURPOSE: Test file that checks eyes.test for aave-keeper-base.
/**
 * m277 the eyes: one read-only cross-chain gap scanner for Ethereum mainnet,
 * Base, Arbitrum and Solana. The tests are offline: the live EVM quote engine
 * and the Solana quote are injected fakes.
 *
 * Rules proven here:
 *   1. one ranked table of real gaps, sorted by net, with CLEARS or DOES NOT CLEAR
 *      from the shared zero-line profit floor (net above zero);
 *   2. a failed leg read prints FAILED for its row and never a zero or a guess;
 *   3. every venue the repo knows on all four chains is in the eyes set;
 *   4. a thrown chain read becomes FAILED rows and the scan exits 1;
 *   5. the scanner reuses the arbitrage and Solana quote code and has no send path.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { ARB_PAIRS, createEvmQuoteFn, type ArbDirectionFailed, type ArbDirectionOk, type ArbNetResult, type ArbPair, type ArbPairScanResult, type ArbQuoteOk, type EvmQuoteEnv } from '../src/arbitrage.js';
import {
  ETHEREUM_EYES_PAIRS,
  ETHEREUM_SINGLE_VENUES,
  ETHEREUM_UNISWAP_V3_QUOTER,
  EYES_EVM_PAIRS,
  eyesExitCode,
  eyesFailedRow,
  eyesRowFromSolana,
  eyesRowsAfterSecondHostRetry,
  eyesRowsFromArbitrage,
  formatEyesTable,
  rankEyesRows,
  runEyesScan,
  type EyesRow,
} from '../src/eyes.js';
import type { SolanaScanResult } from '../src/solana.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');
const PAIR = ARB_PAIRS[0] as ArbPair;
const STAMP = { readAtUtc: '2026-12-22T12:00:00.000Z', readAtLosAngeles: '2026-12-22 04:00:00 PST' };

function okLeg(venueId: string, amountOut: string): ArbQuoteOk {
  return {
    ok: true,
    venueId,
    chainId: PAIR.chainId,
    tokenIn: PAIR.base,
    tokenOut: PAIR.quote,
    amountIn: '1',
    amountOut,
    feeBps: 5,
    gasUnits: '100000',
    source: `test venue ${venueId}`,
    ...STAMP,
  };
}

function okRoute(direction: string, netUsd: number, floorOk: boolean): ArbDirectionOk {
  const net: ArbNetResult = {
    gapUsd: 1,
    swapFeeUsd: 0.3,
    flashFeeUsd: 0.25,
    gasUsd: 0.002,
    l1FeeUsd: 0.000001,
    slippageUsd: 1.5,
    netUsd,
  };
  return {
    status: 'OK',
    chainId: PAIR.chainId,
    pair: PAIR.id,
    direction,
    leg1: okLeg(PAIR.venueA.id, '1005'),
    leg2: okLeg(PAIR.venueB.id, '1008'),
    net,
    floorUsd: floorOk ? 0.012 : 0.012,
    floor: floorOk ? { ok: true, floorUsd: 0.012 } : { ok: false, rule: 'minProfitOverGasUsd', floorUsd: 0.012, reason: 'below floor' },
    gasUnits: '200000',
  };
}

function failedRoute(direction: string, reason: string): ArbDirectionFailed {
  return {
    status: 'FAILED',
    chainId: PAIR.chainId,
    pair: PAIR.id,
    direction,
    leg: 1,
    reason,
    quotes: [],
    ...STAMP,
  };
}

function pairScan(routes: ArbPairScanResult['routes']): ArbPairScanResult {
  return {
    source: 'arbitrage',
    readOnly: true,
    chainId: PAIR.chainId,
    pair: PAIR.id,
    ...STAMP,
    status: routes.some((r) => r.status === 'OK') ? 'OK' : 'FAILED',
    routes,
  };
}

function solanaScan(input: { ok: boolean; netUsd?: number; clears?: boolean; reason?: string }): SolanaScanResult {
  if (!input.ok) {
    return {
      source: 'solana',
      readOnly: true,
      chain: 'solana',
      chainId: '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d',
      ...STAMP,
      status: 'FAILED',
      verdict: 'DOES NOT CLEAR',
      floorCleared: false,
      reason: input.reason ?? 'FAILED: leg 1 FAILED: HTTP 429',
      rpc: null,
      quotes: [],
      sizeLamports: '1000000000',
      slippageBps: 30,
    };
  }
  return {
    source: 'solana',
    readOnly: true,
    chain: 'solana',
    chainId: '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d',
    ...STAMP,
    status: 'OK',
    verdict: input.clears === true ? 'CLEARS' : 'DOES NOT CLEAR',
    floorCleared: input.clears === true,
    rpc: {
      health: 'ok',
      genesisHash: '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d',
      slot: '350000000',
      prioritizationFees: {
        samples: 1,
        minMicroLamports: '0',
        medianMicroLamports: '0',
        maxMicroLamports: '0',
        firstSlot: '1',
        lastSlot: '2',
      },
      source: 'test solana rpc read-only',
      ...STAMP,
    },
    quotes: [],
    solUsd: 57.48,
    sizeLamports: '1000000000',
    slippageBps: 30,
    networkFeeUsd: 0.001,
    net: {
      amountInUsd: 57.48,
      leg1OutUsd: 57.48,
      leg2OutUsd: 57.451,
      gapUsd: -0.029,
      networkFeeUsd: 0.001,
      slippageUsd: 0.17,
      netUsd: -0.2,
    },
    floorUsd: 0.011,
  };
}

test('one ranked table of real gaps: highest net first, CLEARS or DOES NOT CLEAR from the shared floor', () => {
  const scan = pairScan([okRoute('a->b', 0.5, true), okRoute('b->a', 0.2, false)]);
  const rows = eyesRowsFromArbitrage('base', PAIR.chainId, PAIR, scan, 500);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.verdict, 'CLEARS');
  assert.equal(rows[1]?.verdict, 'DOES NOT CLEAR');
  assert.equal(rows[0]?.sizeProbed, '$500');
  assert.equal(rows[0]?.gapUsd, 1);
  assert.equal(rows[0]?.swapFeeUsd, 0.3);
  assert.equal(rows[0]?.flashFeeUsd, 0.25);
  assert.equal(rows[0]?.gasUsd, 0.002);
  assert.equal(rows[0]?.l1FeeUsd, 0.000001);
  assert.equal(rows[0]?.slippageUsd, 1.5);
  assert.equal(rows[0]?.netUsd, 0.5);

  const ranked = rankEyesRows([rows[1] as EyesRow, rows[0] as EyesRow]);
  assert.deepEqual(ranked.map((row) => row.netUsd), [0.5, 0.2]);
  const table = formatEyesTable(ranked);
  const lines = table.split('\n');
  assert.equal(lines.length, 3);
  assert.match(lines[1] ?? '', /CLEARS/);
  assert.match(lines[2] ?? '', /DOES NOT CLEAR/);
  assert.ok(table.indexOf('CLEARS') < table.indexOf('DOES NOT CLEAR'));
  assert.equal(eyesExitCode(rows), 0);
});

test('a failed leg read prints FAILED for that row and never a zero or a guess', () => {
  const scan = pairScan([failedRoute('a->b', 'leg 1 FAILED: execution reverted')]);
  const rows = eyesRowsFromArbitrage('base', PAIR.chainId, PAIR, scan, 500);
  assert.equal(rows.length, 1);
  const row = rows[0] as EyesRow;
  assert.equal(row.status, 'FAILED');
  assert.equal(row.verdict, 'FAILED');
  assert.match(row.reason ?? '', /FAILED: leg 1 FAILED/);
  assert.equal(row.netUsd, undefined);
  assert.equal(row.gapUsd, undefined);
  assert.equal(row.floorUsd, undefined);
  const table = formatEyesTable(rows);
  const line = table.split('\n')[1] ?? '';
  const cells = line.split(' | ');
  for (const index of [4, 5, 6, 7, 8, 9, 10, 11]) {
    assert.equal(cells[index], 'FAILED', `column ${index} must print FAILED for a failed leg`);
  }
  assert.equal(line.includes('0.00000000'), false, 'a failed row must never print a zero');
  assert.equal(eyesExitCode(rows), 1);
  assert.equal(eyesExitCode([]), 1);

  // A failed Solana quote is also a FAILED row, never zero.
  const solFailed = eyesRowFromSolana(solanaScan({ ok: false, reason: 'FAILED: leg 1 FAILED: HTTP 429' }));
  assert.equal(solFailed.status, 'FAILED');
  assert.equal(solFailed.netUsd, undefined);
  assert.match(solFailed.reason ?? '', /HTTP 429/);
  assert.match(formatEyesTable([solFailed]).split('\n')[1] ?? '', /FAILED/);

  // An injected FAILED row builder keeps the reason and has no figures.
  const built = eyesFailedRow({
    chain: 'arbitrum',
    chainId: 42161,
    route: 'x',
    sizeProbed: '$500',
    reason: 'RPC timeout',
    ...STAMP,
    source: 'test',
  });
  assert.match(built.reason ?? '', /^FAILED: RPC timeout/);
  assert.equal(built.netUsd, undefined);
});

test('a sweep row with any failed quote is FAILED and is not scored as zero', () => {
  // One direction quotes OK, the other direction has a failed quote at the same pair and size.
  const scan = pairScan([
    okRoute('a->b', 0.5, true),
    failedRoute('b->a', 'leg 2 FAILED: execution reverted: Unexpected error'),
  ]);
  const rows = eyesRowsFromArbitrage('base', PAIR.chainId, PAIR, scan, 500);
  assert.equal(rows.length, 2);
  const failed = rows.find((row) => row.route.includes('b->a')) as EyesRow;
  assert.equal(failed.status, 'FAILED');
  assert.equal(failed.verdict, 'FAILED');
  assert.match(failed.reason ?? '', /FAILED: leg 2 FAILED/);
  assert.equal(failed.netUsd, undefined);
  assert.equal(failed.gapUsd, undefined);
  assert.equal(failed.swapFeeUsd, undefined);
  assert.equal(failed.gasUsd, undefined);
  assert.equal(failed.slippageUsd, undefined);
  assert.equal(failed.floorUsd, undefined);
  assert.equal(rows.some((row) => row.status === 'FAILED' && (row.netUsd !== undefined || row.gapUsd !== undefined)), false);

  // The failed row ranks last, never as a zero score, and the table prints FAILED in every numeric column.
  const ranked = rankEyesRows(rows);
  assert.equal(ranked[ranked.length - 1]?.route, failed.route);
  const table = formatEyesTable(rows);
  const line = table.split('\n').find((text) => text.includes(failed.route)) ?? '';
  const cells = line.split(' | ');
  for (const index of [4, 5, 6, 7, 8, 9, 10, 11]) {
    assert.equal(cells[index], 'FAILED', `column ${index} must print FAILED for a failed quote`);
  }
  assert.equal(line.includes('0.00000000'), false, 'a failed quote must never be scored as zero');
  assert.equal(eyesExitCode(rows), 1);

  // A route that claims OK but has a non-finite net term is also FAILED with no figure, never zero.
  const broken = okRoute('a->b', 0.5, true);
  broken.net = { ...broken.net, gasUsd: Number.NaN };
  const brokenRows = eyesRowsFromArbitrage('base', PAIR.chainId, PAIR, pairScan([broken]), 100);
  assert.equal(brokenRows[0]?.status, 'FAILED');
  assert.equal(brokenRows[0]?.netUsd, undefined);
  assert.match(brokenRows[0]?.reason ?? '', /finite number/);
});

test('Solana net row shows Jupiter fee as included, no flash path, network fee as gas and the shared verdict', () => {
  const row = eyesRowFromSolana(solanaScan({ ok: true, netUsd: -0.2, clears: false }));
  assert.equal(row.chain, 'solana');
  assert.equal(row.status, 'OK');
  assert.equal(row.verdict, 'DOES NOT CLEAR');
  assert.equal(row.gapUsd, -0.029);
  assert.equal(row.swapFeeUsd, null);
  assert.match(row.swapFeeNote ?? '', /included in Jupiter outAmount/);
  assert.equal(row.flashFeeUsd, null);
  assert.match(row.flashFeeNote ?? '', /no Solana flash-loan path/);
  assert.equal(row.gasUsd, 0.001);
  assert.equal(row.l1FeeUsd, null);
  assert.equal(row.slippageUsd, 0.17);
  assert.equal(row.netUsd, -0.2);
  assert.equal(row.floorUsd, 0.011);
  assert.match(row.sizeProbed, /^1 SOL/);
  const line = formatEyesTable([row]).split('\n')[1] ?? '';
  assert.match(line, /included in Jupiter outAmount/);
  assert.match(line, /DOES NOT CLEAR/);

  const clears = eyesRowFromSolana(solanaScan({ ok: true, netUsd: 0.5, clears: true }));
  assert.equal(clears.verdict, 'CLEARS');
});

test('the eyes pair set covers every venue the repo already knows on Ethereum, Base, Arbitrum and Solana', () => {
  assert.equal(ETHEREUM_UNISWAP_V3_QUOTER, '0x61fFE014bA17989E743c5F6cB21bF9697530B21e');
  const ethVenues = ETHEREUM_EYES_PAIRS.flatMap((pair) => [pair.venueA, pair.venueB]);
  assert.ok(ethVenues.length >= 8);
  for (const pair of ETHEREUM_EYES_PAIRS) {
    assert.equal(pair.chainId, 1);
    assert.equal(pair.chainName, 'ethereum');
    assert.equal(pair.venueA.quoter, ETHEREUM_UNISWAP_V3_QUOTER);
    assert.equal(pair.venueB.quoter, ETHEREUM_UNISWAP_V3_QUOTER);
  }
  const recorded = JSON.parse(read('data/ethereum-venue-fees-2026-12-21.json')) as {
    pools: Array<{ pool: string }>;
  };
  const uniquePools = [...new Set(recorded.pools.map((row) => row.pool.toLowerCase()))];
  const quotedPools = new Set(ethVenues.map((venue) => venue.pool.toLowerCase()));
  const singlePools = new Set(ETHEREUM_SINGLE_VENUES.map((row) => row.pool.toLowerCase()));
  for (const pool of uniquePools) {
    assert.ok(quotedPools.has(pool) || singlePools.has(pool), `Ethereum venue ${pool} must be in the eyes set`);
  }
  for (const single of ETHEREUM_SINGLE_VENUES) {
    assert.equal(single.reason, 'needs two venues');
  }
  for (const pair of ARB_PAIRS) {
    assert.ok(EYES_EVM_PAIRS.some((entry) => entry.id === pair.id), `${pair.id} must be in the eyes set`);
    for (const venue of [pair.venueA, pair.venueB]) {
      assert.ok(
        EYES_EVM_PAIRS.some((entry) => entry.venueA.id === venue.id || entry.venueB.id === venue.id),
        `venue ${venue.id} must be quoted by the eyes scan`,
      );
    }
  }
  const script = read('scripts/eyes-scan.ts');
  assert.ok(script.includes('createEvmQuoteFn'), 'the eyes script must reuse the shared EVM quote engine');
  assert.ok(script.includes('arbOpportunitySource'), 'the eyes script must reuse the arbitrage engine');
  assert.ok(script.includes('scanSolanaQuote'), 'the eyes script must reuse the Solana quote code');
  assert.equal(script.includes('quoteExactInputSingle'), false, 'the eyes script must not fork a second EVM quote engine');
  for (const forbidden of ['sendTransaction', 'signTransaction', 'privateKey', 'secretKey', 'keypair', 'writeContract']) {
    assert.equal(script.includes(forbidden), false, `scripts/eyes-scan.ts must not carry ${forbidden}`);
    assert.equal(read('src/eyes.ts').includes(forbidden), false, `src/eyes.ts must not carry ${forbidden}`);
  }
  const pkg = JSON.parse(read('package.json')) as { scripts?: Record<string, string> };
  assert.equal(pkg.scripts?.['eyes:scan'], 'tsx scripts/eyes-scan.ts');
});

test('runEyesScan turns a thrown chain read into FAILED rows, keeps every other row and exits 1', async () => {
  const [basePair, arbPair] = ARB_PAIRS as [ArbPair, ArbPair];
  const goodPair = async (pair: ArbPair, sizeUsd: number): Promise<EyesRow[]> => {
    if (pair.chainId === arbPair.chainId) throw new Error('RPC 503');
    return eyesRowsFromArbitrage(pair.chainName as 'base', pair.chainId, pair, pairScan([okRoute('a->b', 0.4, true)]), sizeUsd).map((row) => ({
      ...row,
      block: '123456',
    }));
  };
  const report = await runEyesScan({
    sizeUsd: 500,
    pairs: [basePair, arbPair],
    singleVenues: [ETHEREUM_SINGLE_VENUES[0]!],
    scanPair: goodPair,
    scanSolana: async () => {
      throw new Error('SOL_RPC is not set; set SOL_RPC to a Solana mainnet HTTP RPC URL');
    },
  });
  assert.equal(report.readOnly, true);
  assert.equal(report.exitCode, 1);
  assert.equal(report.status, 'FAILED');
  const failed = report.rows.filter((row) => row.status === 'FAILED');
  assert.equal(failed.length, 3, 'two thrown arbitrum routes and one Solana failure');
  for (const row of failed) {
    assert.equal(row.netUsd, undefined);
    assert.match(row.reason ?? '', /^FAILED: /);
  }
  assert.ok(failed.some((row) => /SOL_RPC/.test(row.reason ?? '')));
  assert.ok(failed.some((row) => /RPC 503/.test(row.reason ?? '')));
  assert.ok(report.rows.some((row) => row.status === 'OK' && row.chain === 'base'));
  const skipped = report.rows.filter((row) => row.status === 'SKIPPED');
  assert.equal(skipped.length, 1, 'the single-venue row is SKIPPED, not FAILED');
  assert.equal(skipped[0]?.reason, 'needs two venues');
  assert.equal(report.ranked[report.ranked.length - 1]?.status, 'FAILED');
  assert.ok(report.ranked.findIndex((row) => row.status === 'SKIPPED') < report.ranked.findIndex((row) => row.status === 'FAILED'));

  const clean = await runEyesScan({
    pairs: [],
    scanPair: async () => [],
    scanSolana: async () => eyesRowFromSolana(solanaScan({ ok: true, netUsd: 0.25, clears: true })),
  });
  assert.equal(clean.exitCode, 0);
  assert.equal(clean.rows.length, 1);
  assert.equal(clean.status, 'OK');
});

test('a chain reported OK with no block number is reported FAILED, never OK', async () => {
  const row = eyesRowsFromArbitrage('base', PAIR.chainId, PAIR, pairScan([okRoute('a->b', 0.4, true)]), 500)[0] as EyesRow;
  assert.equal(row.status, 'OK');
  assert.equal(row.block, undefined);
  const report = await runEyesScan({ pairs: [PAIR], scanPair: async () => [row] });
  assert.equal(report.exitCode, 1);
  assert.equal(report.status, 'FAILED');
  assert.equal(report.rows.length, 1);
  const failed = report.rows[0] as EyesRow;
  assert.equal(failed.status, 'FAILED');
  assert.equal(failed.verdict, 'FAILED');
  assert.equal(failed.netUsd, undefined);
  assert.match(failed.reason ?? '', /no block or slot number/);
  assert.match(formatEyesTable(report.rows).split('\n')[1] ?? '', /FAILED/);

  const okReport = await runEyesScan({ pairs: [PAIR], scanPair: async () => [{ ...row, block: '26686188' }] });
  assert.equal(okReport.exitCode, 0);
  assert.equal(okReport.rows[0]?.status, 'OK');
  assert.equal(okReport.rows[0]?.block, '26686188');
});

test('a single-venue pair is SKIPPED with needs two venues and never FAILED or zero', async () => {
  const single = ETHEREUM_SINGLE_VENUES[0]!;
  const report = await runEyesScan({ pairs: [], singleVenues: [single], scanPair: async () => [] });
  assert.equal(report.rows.length, 1);
  const row = report.rows[0] as EyesRow;
  assert.equal(row.status, 'SKIPPED');
  assert.equal(row.verdict, 'SKIPPED');
  assert.equal(row.reason, 'needs two venues');
  assert.equal(row.netUsd, undefined);
  assert.equal(row.gapUsd, undefined);
  assert.equal(row.floorUsd, undefined);
  assert.equal(report.exitCode, 0, 'a SKIPPED row is not a loss and must not fail exit');
  assert.equal(report.status, 'OK');
  assert.equal(eyesExitCode([row]), 0);
  const line = formatEyesTable(report.rows).split('\n')[1] ?? '';
  const cells = line.split(' | ');
  for (const index of [4, 5, 6, 7, 8, 9, 10, 11]) {
    assert.equal(cells[index], 'SKIPPED', `column ${index} must print SKIPPED for a single-venue row`);
  }
  assert.equal(line.includes('FAILED'), false, 'a single-venue row must not print FAILED');
  assert.equal(line.includes('0.00000000'), false, 'a SKIPPED row must never print a zero');
  assert.match(line, /needs two venues/);
});

test('a quote that reverts on both hosts is FAILED with the revert reason and both hosts named', async () => {
  const first = eyesRowsFromArbitrage(
    'ethereum',
    1,
    PAIR,
    pairScan([failedRoute('a->b', 'leg 1 FAILED: The contract function "quoteExactInputSingle" reverted with the following reason: revert')]),
    500,
  );
  let retries = 0;
  const rows = await eyesRowsAfterSecondHostRetry({
    primaryHost: 'ethereum-rpc.publicnode.com',
    secondHost: 'eth.drpc.org',
    firstRows: first,
    runSecond: async () => {
      retries += 1;
      return eyesRowsFromArbitrage(
        'ethereum',
        1,
        PAIR,
        pairScan([failedRoute('a->b', 'leg 1 FAILED: The contract function "quoteExactInputSingle" reverted with the following reason: STF')]),
        500,
      );
    },
  });
  assert.equal(retries, 1, 'the failed quote is retried once on the second host');
  assert.equal(rows.length, 1);
  const row = rows[0] as EyesRow;
  assert.equal(row.status, 'FAILED');
  assert.equal(row.verdict, 'FAILED');
  assert.equal(row.netUsd, undefined);
  assert.equal(row.gapUsd, undefined);
  assert.match(row.reason ?? '', /reverted with the following reason/);
  assert.match(row.reason ?? '', /STF/);
  assert.match(row.reason ?? '', /ethereum-rpc\.publicnode\.com/);
  assert.match(row.reason ?? '', /eth\.drpc\.org/);
  assert.match(row.reason ?? '', /both hosts/);
  assert.equal(eyesExitCode(rows), 1);
  assert.match(formatEyesTable(rows).split('\n')[1] ?? '', /FAILED/);
});

test('the shared EVM quote callback reads fee and quote, paces calls, and fails with a reason on a bad quoter result', async () => {
  let calls = 0;
  let slept = 0;
  const fakeRead = (async (request: { functionName: string }): Promise<unknown> => {
    calls += 1;
    if (request.functionName === 'liquidity') return 10n ** 18n;
    return request.functionName === 'fee' ? 500 : [1005n, 0n, 0n, 120000n];
  }) as EvmQuoteEnv['client']['readContract'];
  const quote = createEvmQuoteFn({
    client: { readContract: fakeRead },
    rpcHost: 'test-host',
    blockNumber: 123n,
    paceMs: 250,
    sleep: async (ms: number) => {
      slept += ms;
    },
  });
  const ok = await quote({ pair: PAIR, venue: PAIR.venueA, tokenIn: PAIR.base, tokenOut: PAIR.quote, amountIn: 1000n });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.amountOut, '1005');
    assert.equal(ok.feeBps, 5);
    assert.equal(ok.gasUnits, '120000');
    assert.match(ok.source, /test-host.*block 123/);
  }
  assert.equal(calls, 3, 'three reads: liquidity, fee and quote');
  assert.equal(slept, 250);

  const badRead = (async (request: { functionName: string }): Promise<unknown> => {
    if (request.functionName === 'liquidity') return 10n ** 18n;
    return request.functionName === 'fee' ? 500 : [0n, 0n, 0n, 120000n];
  }) as EvmQuoteEnv['client']['readContract'];
  const bad = createEvmQuoteFn({
    client: { readContract: badRead },
    rpcHost: 'test-host',
    blockNumber: 123n,
    paceMs: 0,
  });
  const failed = await bad({ pair: PAIR, venue: PAIR.venueA, tokenIn: PAIR.base, tokenOut: PAIR.quote, amountIn: 1000n });
  assert.equal(failed.ok, false);
  if (!failed.ok) assert.match(failed.reason, /quoter returned amountOut 0/);
});

test('eyes docs, runbook and changelog name the scanner and its rules', () => {
  assert.equal(existsSync(join(ROOT, 'docs/EYES.md')), true);
  const doc = read('docs/EYES.md');
  assert.ok(doc.includes('npm run eyes:scan'));
  assert.ok(doc.includes('FAILED'));
  assert.ok(doc.includes('CLEARS'));
  assert.ok(doc.includes('Ethereum'));
  assert.ok(doc.includes('Base'));
  assert.ok(doc.includes('Arbitrum'));
  assert.ok(doc.includes('Solana'));
  assert.ok(read('docs/INDEX.md').includes('EYES.md'));
  assert.ok(read('docs/RUNBOOK.md').includes('npm run eyes:scan'));
  assert.ok(read('CHANGELOG.md').includes('m277'));
});
