// PURPOSE: Test file that checks gap watch.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import test from 'node:test';
import {
  createGapWatchHostScheduler,
  GAP_WATCH_HOST_SPACING_MS,
  GAP_WATCH_RATE_LIMIT_BACKOFF_MS,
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

test('the GAP CLEARS alert fires only when net is strictly above the floor', () => {
  const makeRow = (netUsd: number, floorUsd: number, block: string) => {
    const rows = gapWatchRowsFromEyes({
      chain: 'base',
      host: 'base.drpc.org',
      sample: 1,
      sizeUsd: 500,
      rows: [okEyesRow({ netUsd, floorUsd, verdict: 'CLEARS', block })],
    });
    const row = rows[0];
    assert.ok(row !== undefined);
    return row;
  };

  // Case 1: net below the floor is silent.
  const belowFloor = makeRow(0.01599999, 0.016, '73900200');
  assert.equal(belowFloor.verdict, 'CLEARS', 'the raw verdict says CLEARS; the alert must still check the net floor');
  assert.equal(gapWatchIsClear(belowFloor), false, 'net below the floor must not be a clear');
  assert.equal(
    gapWatchAlertLine(belowFloor),
    null,
    'a below-floor row with verdict CLEARS must stay silent: the alert must check net against the floor',
  );
  assert.deepEqual(gapWatchAlertLines([belowFloor]), [], 'no GAP CLEARS line may print when net is below the floor');
  const belowLast = gapWatchLastState({ rows: [belowFloor], chains: ['base'], samplesTaken: { base: 1 } });
  assert.equal(belowLast.anyRowClears, false);
  assert.equal(belowLast.clearCount, 0);
  assert.deepEqual(belowLast.clearLines, []);
  assert.equal(gapWatchExitCode([belowFloor]), 0, 'a completed scan with no clear and no FAILED row exits 0');

  // Case 2: net exactly equal to the floor is silent.
  const atFloor = makeRow(0.016, 0.016, '73900201');
  assert.equal(atFloor.netUsd, atFloor.floorUsd, 'this row is exactly at the floor');
  assert.equal(atFloor.verdict, 'CLEARS', 'the raw verdict says CLEARS; the alert must still require net strictly above the floor');
  assert.equal(
    gapWatchIsClear(atFloor),
    false,
    'net equal to the floor must stay silent: at equal, after any slippage the trade earns nothing',
  );
  assert.equal(
    gapWatchAlertLine(atFloor),
    null,
    'an at-floor row with verdict CLEARS must stay silent: the alert must require net strictly above the floor',
  );
  assert.deepEqual(gapWatchAlertLines([atFloor]), [], 'no GAP CLEARS line may print when net equals the floor');
  const atLast = gapWatchLastState({ rows: [atFloor], chains: ['base'], samplesTaken: { base: 1 } });
  assert.equal(atLast.anyRowClears, false);
  assert.equal(atLast.clearCount, 0);
  assert.deepEqual(atLast.clearLines, []);
  assert.equal(gapWatchExitCode([atFloor]), 0, 'a completed scan with no clear and no FAILED row exits 0');

  // Case 3: net strictly above the floor alerts.
  const aboveFloor = makeRow(0.01600001, 0.016, '73900202');
  assert.equal(gapWatchIsClear(aboveFloor), true, 'net above the floor must be a clear');
  const aboveFloorLines = gapWatchAlertLines([aboveFloor]);
  assert.equal(aboveFloorLines.length, 1, 'net above the floor must alert');
  assert.ok((aboveFloorLines[0] ?? '').startsWith('GAP CLEARS'), `net above the floor must print the alert: ${aboveFloorLines[0] ?? ''}`);
  assert.equal(gapWatchExitCode([aboveFloor]), 0);
  const aboveLast = gapWatchLastState({ rows: [aboveFloor], chains: ['base'], samplesTaken: { base: 1 } });
  assert.equal(aboveLast.anyRowClears, true);
  assert.equal(aboveLast.clearCount, 1);
  assert.deepEqual(aboveLast.clearLines, aboveFloorLines);
  assert.equal(aboveLast.bestNetPerChain.base?.netUsd, 0.01600001);
});

test('the GAP-WATCH doc sentence matches the strict greater-than clear code', () => {
  const source = read('src/gap-watch.ts');
  const doc = read('docs/GAP-WATCH.md');
  const sourceLines = source.split('\n');
  assert.equal(source.includes('netUsd >= floorUsd'), false, 'src/gap-watch.ts must not use >= for the clear rule');
  const helperLine =
    sourceLines.findIndex((line) =>
      line.includes('function gapWatchNetClearsFloor(netUsd: number, floorUsd: number): boolean'),
    ) + 1;
  const returnLine = sourceLines.findIndex((line) => line.trim() === 'return netUsd > floorUsd;') + 1;
  const clearLine = sourceLines.findIndex((line) => line.startsWith('export function gapWatchIsClear(')) + 1;
  const callLine = sourceLines.findIndex((line) => line.trim() === 'gapWatchNetClearsFloor(row.netUsd, row.floorUsd)') + 1;
  assert.ok(helperLine > 0, 'the named strict comparison gapWatchNetClearsFloor must exist');
  assert.equal(returnLine, helperLine + 1, 'the named comparison body must be the strict > on netUsd vs floorUsd');
  assert.ok(clearLine > helperLine && callLine > clearLine, 'gapWatchIsClear must call the named comparison');
  const clearEnd = callLine + 2;
  assert.equal(sourceLines[clearEnd - 1]?.trim(), '}', 'gapWatchIsClear ends two lines after the named comparison call');

  const ruleStart = doc.indexOf('## 3. Clear alert and exit code');
  const ruleEnd = doc.indexOf('On any clear row', ruleStart);
  assert.ok(ruleStart >= 0 && ruleEnd > ruleStart, 'docs/GAP-WATCH.md must keep the clear rule section');
  const rule = doc.slice(ruleStart, ruleEnd).replace(/\s+/g, ' ');
  assert.ok(rule.includes('and `netUsd` is strictly above `floorUsd`.'), 'docs/GAP-WATCH.md must state net strictly above floor');
  assert.equal(rule.includes('at or above'), false, 'docs/GAP-WATCH.md rule must not say at or above the floor');
  assert.equal(rule.includes('>='), false, 'docs/GAP-WATCH.md rule must not show >= as the clear rule');
  assert.ok(
    rule.includes(
      `\`gapWatchNetClearsFloor\` (\`src/gap-watch.ts:${helperLine}-${helperLine + 2}\`, \`return netUsd > floorUsd;\` at line ${returnLine})`,
    ),
    'docs/GAP-WATCH.md must cite the helper lines and the strict return line',
  );
  assert.ok(
    rule.includes(`\`gapWatchIsClear\` (\`src/gap-watch.ts:${clearLine}-${clearEnd}\`, call at line ${callLine})`),
    'docs/GAP-WATCH.md must cite the gapWatchIsClear lines and call line',
  );
  assert.match(
    doc,
    /Rule text checked against the source at\s+`\d{4}-\d{2}-\d{2} \d{2}:\d{2} [AP]M PST`/,
    'docs/GAP-WATCH.md must carry a PT read time for the rule text',
  );
});

test('a 429 or rate-limit error backs off that host for 300 seconds', async () => {
  assert.equal(GAP_WATCH_RATE_LIMIT_BACKOFF_MS, 300_000, 'live backoff default must stay 5 minutes');
  assert.equal(GAP_WATCH_HOST_SPACING_MS, 60_000, 'live per-host spacing default must stay 60 seconds');
  let clock = 2_000_000;
  const waits: number[] = [];
  const logs: string[] = [];
  const scheduler = createGapWatchHostScheduler({
    pools: { base: ['https://base.drpc.org'] },
    now: () => clock,
    sleep: async (ms) => {
      waits.push(ms);
      clock += ms;
    },
    log: (line) => logs.push(line),
  });
  const first = await scheduler.pickHost('base');
  assert.equal(first.url, 'https://base.drpc.org');
  assert.equal(first.host, 'base.drpc.org');
  assert.equal(
    scheduler.markRateLimited('base', first.url, 'execution reverted: Unexpected error'),
    false,
    'a plain revert is not a rate-limit error and must not start a backoff',
  );
  assert.equal(
    scheduler.markRateLimited('base', first.url, 'HTTP 429 Too Many Requests from base.drpc.org'),
    true,
    'the first 429 must start the host backoff',
  );
  clock += GAP_WATCH_HOST_SPACING_MS;
  const second = await scheduler.pickHost('base');
  assert.equal(second.url, first.url);
  assert.equal(
    clock,
    2_000_000 + GAP_WATCH_RATE_LIMIT_BACKOFF_MS,
    'the same host must not be requested again before 300 seconds have passed since the 429',
  );
  assert.deepEqual(waits, [240_000], 'normal 60 s spacing is over at +60 s, so backoff must add the remaining 240 s');
  assert.ok(
    logs.some((line) => line.includes('GAP WATCH wait chain=base seconds=240 reason=per-host-60s-spacing-or-backoff')),
    `a backoff wait must be logged loudly: ${logs.join(' | ')}`,
  );
  const script = read('scripts/gap-watch.ts');
  assert.ok(script.includes('createGapWatchHostScheduler'), 'the monitor script must use the tested host scheduler');
});

test('a second request to the same host inside 60 seconds is delayed', async () => {
  let clock = 5_000_000;
  const waits: number[] = [];
  const logs: string[] = [];
  const scheduler = createGapWatchHostScheduler({
    pools: { ethereum: ['https://ethereum-rpc.publicnode.com'] },
    now: () => clock,
    sleep: async (ms) => {
      waits.push(ms);
      clock += ms;
    },
    log: (line) => logs.push(line),
  });
  const first = await scheduler.pickHost('ethereum');
  assert.equal(first.url, 'https://ethereum-rpc.publicnode.com');
  assert.equal(first.host, 'ethereum-rpc.publicnode.com');
  clock += 30_000;
  const second = await scheduler.pickHost('ethereum');
  assert.equal(second.url, first.url);
  assert.equal(
    clock,
    5_000_000 + GAP_WATCH_HOST_SPACING_MS,
    'a second request to the same host inside 60 seconds must be delayed until 60 seconds after the first',
  );
  assert.deepEqual(waits, [30_000], 'the scheduler must wait the remaining 30 s of the 60 s host window');
  assert.ok(
    logs.some((line) => line.includes('GAP WATCH wait chain=ethereum seconds=30 reason=per-host-60s-spacing-or-backoff')),
    `a spacing wait must be logged loudly: ${logs.join(' | ')}`,
  );
  clock += 60_000;
  const third = await scheduler.pickHost('ethereum');
  assert.equal(third.url, first.url);
  assert.deepEqual(waits, [30_000], 'no extra wait once the 60 s spacing window has passed');
});
