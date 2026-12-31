// PURPOSE: Test file that checks arb spray measure.test for aave-keeper-base.
/**
 * Small flash-loan spray measurement summary (src/arb-spray-measure.ts) and
 * its read-only CLI wiring. Every test guards one rule: grouping with n and the
 * California window, executable versus quote-only labels, the cost/break-even
 * gap math, best/worst net and the clear flag, FAILED routes never zeroed,
 * malformed reads refused loud, formatted lines carrying the numbers, and the
 * CLI staying read-only with no signer, send or --confirm.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  collectMeasurementRows,
  formatSprayMeasurement,
  summarizeSprayMeasurements,
  type ScannerChainReport,
} from '../src/arb-spray-measure.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');

function net(overrides: Partial<Record<'gapUsd' | 'swapFeeUsd' | 'flashFeeUsd' | 'gasUsd' | 'l1FeeUsd' | 'slippageUsd' | 'netUsd', number>> = {}) {
  return {
    gapUsd: -0.0309,
    swapFeeUsd: 0.0646,
    flashFeeUsd: 0.05,
    gasUsd: 0.003,
    l1FeeUsd: 0.000001,
    slippageUsd: 0.3,
    netUsd: -0.4485,
    ...overrides,
  };
}

function report(overrides: Partial<ScannerChainReport> = {}): ScannerChainReport {
  return {
    chain: 'base',
    chainId: 8453,
    pair: 'base:WETH/USDC',
    block: 100,
    rpcHost: 'base-rpc.publicnode.com',
    readAtUtc: '2026-12-27T21:57:26.143Z',
    readAtLosAngeles: '2026-12-27 01:57 PM PST',
    sizeUsd: 100,
    flashFeeBps: 5,
    routes: [
      {
        status: 'OK',
        direction: 'base-uniswap-v3-weth-usdc-500->base-aerodrome-slipstream-weth-usdc-ts100',
        net: net(),
      },
    ],
    ...overrides,
  };
}

test('measure: groups samples by size, chain, pair and direction with n, window, blocks, RPC and source', () => {
  const summary = summarizeSprayMeasurements(
    [
      report({ block: 100, readAtUtc: '2026-12-27T21:57:26.143Z', readAtLosAngeles: '2026-12-27 01:57 PM PST' }),
      report({ block: 101, readAtUtc: '2026-12-27T21:57:38.455Z', readAtLosAngeles: '2026-12-27 01:57 PM PST' }),
      report({
        block: 102,
        readAtUtc: '2026-12-27T21:58:02.000Z',
        readAtLosAngeles: '2026-12-27 01:58 PM PST',
        rpcHost: 'base-rpc.publicnode.com',
      }),
    ],
    { sampleFiles: 3, source: 'test samples', generatedAtMs: Date.UTC(2026, 11, 27, 22, 5, 0) },
  );
  assert.equal(summary.readOnly, true);
  assert.equal(summary.routes.length, 1);
  const row = summary.routes[0];
  assert.ok(row);
  if (!row) return;
  assert.equal(summary.sampleFiles, 3);
  assert.equal(row.n, 3);
  assert.equal(row.failed, 0);
  assert.equal(row.sizeUsd, 100);
  assert.equal(row.chain, 'base');
  assert.deepEqual(row.blocks, ['100', '101', '102']);
  assert.deepEqual(row.rpcHosts, ['base-rpc.publicnode.com']);
  assert.equal(row.windowStartUtc, '2026-12-27T21:57:26.143Z');
  assert.equal(row.windowEndUtc, '2026-12-27T21:58:02.000Z');
  assert.equal(row.windowStartLosAngeles, '2026-12-27 01:57 PM PST');
  assert.equal(row.windowEndLosAngeles, '2026-12-27 01:58 PM PST');
  assert.equal(summary.windowStartLosAngeles, '2026-12-27 01:57 PM PST');
  assert.equal(summary.windowEndLosAngeles, '2026-12-27 01:58 PM PST');
  assert.equal(summary.generatedAtLosAngeles, '2026-12-27 02:05 PM PST');
  assert.equal(summary.source, 'test samples');
  const direct = collectMeasurementRows([report({ block: 100 }), report({ block: 101 }), report({ block: 102 })]);
  assert.equal(direct.rows.length, 3);
  assert.equal(direct.failedRows.length, 0);
});

test('measure: executable routes are labelled executable and quote-only routes stay quote-only', () => {
  const summary = summarizeSprayMeasurements([
    report({
      routes: [
        {
          status: 'OK',
          direction: 'base-uniswap-v3-weth-usdc-500->base-aerodrome-slipstream-weth-usdc-ts100',
          net: net(),
        },
        {
          status: 'OK',
          direction: 'base-uniswap-v3-weth-usdc-3000-exec->base-uniswap-v3-weth-usdc-500-exec',
          net: net(),
        },
        {
          status: 'OK',
          direction: 'ethereum-uniswap-v3-weth-usdc-3000->ethereum-uniswap-v3-weth-usdc-500',
          net: net(),
        },
        {
          status: 'OK',
          direction: 'arb-uniswap-v3-weth-usdc-500->arb-pancake-v3-weth-usdc-500',
          net: net(),
        },
      ],
    }),
  ]);
  const byDirection = new Map(summary.routes.map((row) => [row.direction, row.executable]));
  assert.equal(byDirection.get('base-uniswap-v3-weth-usdc-500->base-aerodrome-slipstream-weth-usdc-ts100'), false);
  assert.equal(byDirection.get('base-uniswap-v3-weth-usdc-3000-exec->base-uniswap-v3-weth-usdc-500-exec'), true);
  assert.equal(byDirection.get('ethereum-uniswap-v3-weth-usdc-3000->ethereum-uniswap-v3-weth-usdc-500'), true);
  assert.equal(byDirection.get('arb-uniswap-v3-weth-usdc-500->arb-pancake-v3-weth-usdc-500'), false);
});

test('measure: break-even gap sums swap, flash, gas, L1 and slippage and reports bps and improvement needed', () => {
  const summary = summarizeSprayMeasurements([
    report({
      routes: [
        {
          status: 'OK',
          direction: 'base-uniswap-v3-weth-usdc-500->base-aerodrome-slipstream-weth-usdc-ts100',
          net: net({
            gapUsd: -0.03090007,
            swapFeeUsd: 0.06462062,
            flashFeeUsd: 0.05,
            gasUsd: 0.0030579,
            l1FeeUsd: 0.00000083,
            slippageUsd: 0.3,
            netUsd: -0.44857942,
          }),
        },
      ],
    }),
  ]);
  const row = summary.routes[0];
  assert.ok(row);
  if (!row) return;
  assert.equal(row.latestGapUsd, -0.03090007);
  assert.equal(row.latestSwapFeeUsd, 0.06462062);
  assert.equal(row.latestFlashFeeUsd, 0.05);
  assert.equal(row.latestGasUsd, 0.0030579);
  assert.equal(row.latestL1FeeUsd, 0.00000083);
  assert.equal(row.latestSlippageUsd, 0.3);
  assert.equal(row.latestNetUsd, -0.44857942);
  assert.equal(row.requiredGapUsd, 0.41767935);
  assert.equal(row.gapImprovementNeededUsd, 0.44857942);
  assert.equal(row.requiredGapBps, 41.767935);
  assert.equal(row.clears, false);
  assert.equal(summary.sufficient, false);
  assert.match(summary.answer, /^NO: not enough arbitrage to keep the fire lit/);
});

test('measure: best and worst net come from every OK sample and clears is true only on a positive BEST net', () => {
  const losing = summarizeSprayMeasurements([
    report({ routes: [{ status: 'OK', direction: 'ethereum-uniswap-v3-weth-usdc-3000->ethereum-uniswap-v3-weth-usdc-500', net: net({ netUsd: -0.9 }) }] }),
    report({ routes: [{ status: 'OK', direction: 'ethereum-uniswap-v3-weth-usdc-3000->ethereum-uniswap-v3-weth-usdc-500', net: net({ netUsd: -0.7 }) }] }),
  ]);
  const losingRow = losing.routes[0];
  assert.ok(losingRow);
  if (!losingRow) return;
  assert.equal(losingRow.bestNetUsd, -0.7);
  assert.equal(losingRow.worstNetUsd, -0.9);
  assert.equal(losingRow.clears, false);
  assert.equal(losing.sufficient, false);

  const winning = summarizeSprayMeasurements([
    report({ routes: [{ status: 'OK', direction: 'ethereum-uniswap-v3-weth-usdc-3000->ethereum-uniswap-v3-weth-usdc-500', net: net({ netUsd: -0.4 }) }] }),
    report({ routes: [{ status: 'OK', direction: 'ethereum-uniswap-v3-weth-usdc-3000->ethereum-uniswap-v3-weth-usdc-500', net: net({ netUsd: 0.2 }) }] }),
  ]);
  const winningRow = winning.routes[0];
  assert.ok(winningRow);
  if (!winningRow) return;
  assert.equal(winningRow.bestNetUsd, 0.2);
  assert.equal(winningRow.worstNetUsd, -0.4);
  assert.equal(winningRow.clears, true);
  assert.equal(winning.sufficient, true);
  assert.ok(winning.answer.startsWith('YES: best net $0.20000000 above zero'));
});

test('measure: a FAILED route is kept as FAILED and never counted as a zero net', () => {
  const summary = summarizeSprayMeasurements([
    report({
      routes: [
        { status: 'FAILED', direction: 'base-uniswap-v3-weth-usdc-500->base-aerodrome-slipstream-weth-usdc-ts100', reason: 'quote read failed' },
        {
          status: 'OK',
          direction: 'base-uniswap-v3-weth-usdc-500->base-aerodrome-slipstream-weth-usdc-ts100',
          net: net({ netUsd: -0.4485 }),
        },
      ],
    }),
  ]);
  const row = summary.routes[0];
  assert.ok(row);
  if (!row) return;
  assert.equal(row.failed, 1);
  assert.equal(row.n, 1);
  assert.equal(row.bestNetUsd, -0.4485);
  assert.equal(summary.failedRows.length, 1);
  assert.equal(summary.failedRows[0]?.reason, 'quote read failed');
  assert.equal(summary.sufficient, false);
  assert.equal(summary.routeRows, 1);
});

test('measure: all-FAILED samples refuse instead of producing a zero', () => {
  assert.throws(
    () =>
      summarizeSprayMeasurements([
        report({ routes: [{ status: 'FAILED', direction: 'base-uniswap-v3-weth-usdc-500->base-aerodrome-slipstream-weth-usdc-ts100', reason: 'quote read failed' }] }),
      ]),
    /no OK route rows in the samples; FAILED reads are not zero/,
  );
});

test('measure: malformed or missing cost fields refuse loud instead of assuming zero', () => {
  assert.throws(() => summarizeSprayMeasurements([report({ routes: [] })]), /has no routes; FAILED read is not zero/);
  assert.throws(
    () =>
      summarizeSprayMeasurements([
        report({
          routes: [
            {
              status: 'OK',
              direction: 'base-uniswap-v3-weth-usdc-500->base-aerodrome-slipstream-weth-usdc-100',
              net: { gapUsd: Number.NaN, swapFeeUsd: 0.06, flashFeeUsd: 0.05, gasUsd: 0.003, l1FeeUsd: 0, slippageUsd: 0.3, netUsd: -0.4 },
            },
          ],
        }),
      ]),
    /gapUsd is missing or not finite; a failed or malformed read is never zero/,
  );
  assert.throws(
    () =>
      summarizeSprayMeasurements([
        report({
          readAtUtc: '',
          routes: [{ status: 'OK', direction: 'base-uniswap-v3-weth-usdc-500->base-aerodrome-slipstream-weth-usdc-ts100', net: net() }],
        }),
      ]),
    /base readAtUtc is missing or empty/,
  );
});

test('measure: format prints source, n, California window, cost breakdown and does-not-clear verdict', () => {
  const summary = summarizeSprayMeasurements(
    [report()],
    { sampleFiles: 1, source: 'arb:scan test source', generatedAtMs: Date.UTC(2026, 11, 27, 22, 5, 0) },
  );
  const text = formatSprayMeasurement(summary).join('\n');
  assert.match(text, /read-only/);
  assert.match(text, /source: arb:scan test source/);
  assert.match(text, /window 2026-12-27 01:57 PM PST to 2026-12-27 01:57 PM PST/);
  assert.match(text, /n=1 failed=0/);
  assert.ok(text.includes('gap $-0.03090000 - swap $0.06460000 - flash $0.05000000 - gas $0.00300000'));
  assert.ok(text.includes('required gap $0.41760100 (41.76 bps)'));
  assert.match(text, /DOES NOT CLEAR/);
  assert.match(text, /NO: not enough arbitrage to keep the fire lit/);
});

test('measure: CLI and package scripts are read-only measurement wiring with no signer, send or confirm', () => {
  const src = read('scripts/arb-spray-measure.ts');
  const pkg = read('package.json');
  assert.ok(pkg.includes('"spray:measure": "tsx scripts/arb-spray-measure.ts"'));
  assert.ok(src.includes("summarizeSprayMeasurements(loaded.reports"), 'the CLI must use the tested summary module');
  assert.ok(src.includes("'arb:scan'"), 'live samples must come from the read-only scanner');
  assert.ok(src.includes("'--sample-dir'"), 'saved samples must be readable');
  assert.ok(src.includes("'--live'"), 'live read-only sampling must be available');
  assert.ok(src.includes("'--out'"), 'the summary must be writable to data');
  assert.ok(src.includes('writeFileSync(args.out'), 'the CLI must write the summary artifact');
  assert.ok(!src.includes('resolveSigner'), 'measurement must not load a signer');
  assert.ok(!src.includes('sendTransaction'), 'measurement must not send a transaction');
  assert.ok(!src.includes('writeContract'), 'measurement must not call a contract writer');
  assert.ok(!src.includes("'--confirm'"), 'measurement is read-only and has no confirm send path');
  assert.ok(!src.includes('privateKey'), 'measurement must not touch a private key');
  assert.ok(!src.includes('console.log(process.env'), 'measurement must not print environment secrets');
});
