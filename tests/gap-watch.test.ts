import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import test from 'node:test';
import {
  gapWatchAlertLine,
  gapWatchAlertLines,
  gapWatchBestByChain,
  gapWatchExitCode,
  gapWatchIsClear,
  gapWatchLastState,
  gapWatchRateLimitError,
  gapWatchRowsFromEyes,
} from '../src/gap-watch.js';
import type { EyesRow } from '../src/eyes.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');
const STAMP = { readAtUtc: '2026-12-22T15:00:00.000Z', readAtLosAngeles: '2026-12-22 07:00:00 PST' };
const ROUTE = 'base:WETH/USDC base-uniswap-v3-weth-usdc-500->base-aerodrome-slipstream-weth-usdc-ts100';

function okEyesRow(input: Partial<EyesRow> = {}): EyesRow {
  return {
    chain: 'base',
    chainId: 8453,
    route: ROUTE,
    sizeProbed: '$500',
    status: 'OK',
    gapUsd: -0.2,
    swapFeeUsd: 0.06,
    flashFeeUsd: 0.05,
    gasUsd: 0.006,
    l1FeeUsd: 0.001,
    slippageUsd: 1.5,
    netUsd: -1.817,
    floorUsd: 0.016,
    verdict: 'DOES NOT CLEAR',
    block: '73900000',
    ...STAMP,
    source: 'test',
    ...input,
  };
}

test('a FAILED read is never counted as a clear', () => {
  const failed = okEyesRow({
    status: 'FAILED',
    verdict: 'CLEARS',
    reason: 'FAILED: HTTP 429 Too Many Requests from base.drpc.org',
    netUsd: 99,
    gasUsd: 0.001,
    floorUsd: 0.01,
  });
  const ok = okEyesRow({ route: 'base:WETH/USDC base-uniswap-v3-weth-usdc-500->base-aerodrome-slipstream-weth-usdc-ts100' });
  const rows = gapWatchRowsFromEyes({ chain: 'base', host: 'base.drpc.org', sample: 1, sizeUsd: 500, rows: [failed, ok] });
  assert.equal(rows.length, 2);
  const failedRow = rows[0];
  assert.ok(failedRow !== undefined);
  assert.equal(failedRow.status, 'FAILED');
  assert.equal(failedRow.verdict, 'FAILED');
  assert.equal(failedRow.netUsd, null);
  assert.equal(failedRow.gasUsd, null);
  assert.equal(failedRow.floorUsd, null);
  assert.equal(failedRow.host, 'base.drpc.org');
  assert.match(failedRow.reason ?? '', /429 Too Many Requests/);
  assert.notEqual(failedRow.netUsd, 0);
  assert.equal(gapWatchIsClear(failedRow), false);
  assert.equal(gapWatchAlertLine(failedRow), null);
  assert.deepEqual(gapWatchAlertLines(rows), []);
  assert.equal(gapWatchRateLimitError(failedRow.reason ?? ''), true);
  assert.equal(gapWatchRateLimitError('execution reverted: Unexpected error'), false);

  const last = gapWatchLastState({ rows, chains: ['base'], samplesTaken: { base: 1 } });
  assert.equal(last.anyRowClears, false);
  assert.equal(last.clearCount, 0);
  assert.equal(last.clearLines.length, 0);
  assert.equal(last.failedCount, 1);
  assert.equal(last.bestNetPerChain.base?.netUsd, -1.817, 'the best net comes from the OK row, never the FAILED row');
  assert.equal(gapWatchExitCode(rows), 1);
  assert.equal(gapWatchBestByChain(rows, ['base']).base?.netUsd, -1.817);

  // Even a FAILED object with numbers and a CLEARS verdict is not a clear.
  assert.equal(
    gapWatchIsClear({
      sample: 1,
      chain: 'base',
      pair: 'base:WETH/USDC',
      direction: 'a->b',
      size: '$500',
      sizeUsd: 500,
      status: 'FAILED',
      verdict: 'CLEARS',
      netUsd: 5,
      gasUsd: 0.001,
      block: '1',
      host: 'base.drpc.org',
      readAt: STAMP.readAtLosAngeles,
      readAtUtc: STAMP.readAtUtc,
      floorUsd: 0.01,
      reason: 'FAILED: host timeout',
    }),
    false,
  );
});

test('a clear row prints the alert line and exits 0', () => {
  const eyes = okEyesRow({ netUsd: 0.51234567, floorUsd: 0.016, verdict: 'CLEARS', block: '73900123' });
  const rows = gapWatchRowsFromEyes({ chain: 'base', host: 'base-rpc.publicnode.com', sample: 1, sizeUsd: 500, rows: [eyes] });
  const clear = rows[0];
  assert.ok(clear !== undefined);
  assert.equal(gapWatchIsClear(clear), true);
  const lines = gapWatchAlertLines(rows);
  assert.equal(lines.length, 1);
  const line = lines[0] ?? '';
  assert.ok(line.startsWith('GAP CLEARS'), `alert must start with GAP CLEARS: ${line}`);
  for (const part of [
    'chain=base',
    'pair=base:WETH/USDC',
    'direction=base-uniswap-v3-weth-usdc-500->base-aerodrome-slipstream-weth-usdc-ts100',
    'size=$500',
    'netUsd=0.51234567',
    'block=73900123',
  ]) {
    assert.ok(line.includes(part), `alert line must name ${part}: ${line}`);
  }
  assert.equal(gapWatchExitCode(rows), 0);

  const last = gapWatchLastState({ rows, chains: ['base'], samplesTaken: { base: 1 } });
  assert.equal(last.anyRowClears, true);
  assert.equal(last.clearCount, 1);
  assert.deepEqual(last.clearLines, lines);
  assert.equal(last.bestNetPerChain.base?.netUsd, 0.51234567);
  assert.equal(last.bestNetPerChain.base?.verdict, 'CLEARS');
  assert.equal(gapWatchExitCode(rows), 0);

  // The monitor script reuses the shared quote engine and carries no send/sign words.
  const script = read('scripts/gap-watch.ts');
  assert.ok(script.includes('createEvmQuoteFn'), 'gap-watch must reuse the shared EVM quote engine');
  assert.ok(script.includes('runEyesScan'), 'gap-watch must reuse the eyes scan orchestration');
  assert.ok(script.includes('gapWatchAlertLines'), 'gap-watch must print the alert line in src/gap-watch.ts');
  for (const forbidden of ['sendTransaction', 'writeContract', 'privateKey', 'signMessage', 'signTypedData']) {
    assert.equal(script.includes(forbidden), false, `scripts/gap-watch.ts must not contain ${forbidden}`);
  }
  const pkg = JSON.parse(read('package.json')) as { scripts?: Record<string, string> };
  assert.equal(pkg.scripts?.['gap:watch'], 'tsx scripts/gap-watch.ts');
});
