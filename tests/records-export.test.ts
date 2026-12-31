// PURPOSE: Test file that checks records export.test for aave-keeper-base.
/**
 * The export is what a filing is built from, so the tests pin the two ways it
 * could lie: dropping a row, and rounding money through a float.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeEventLog, encodeAbiParameters, encodeEventTopics, parseAbi } from 'viem';
import { csvRow, formatUsd8, parseExecutions, renderCsv, sumUsd, usd8 } from '../src/records.js';

/** The exact ABI string scripts/records-export.ts decodes with. */
const liquidationAbi = parseAbi([
  'event LiquidationCall(address indexed collateralAsset, address indexed debtAsset, address indexed user, uint256 debtToCover, uint256 liquidatedCollateralAmount, bool receiveAToken)',
]);

const line = (event: Record<string, unknown>): string =>
  JSON.stringify({ seq: 1, ts: '2026-12-05T00:00:00.000Z', prev: 'x', hash: 'h', ...event });

test('only executed lines become records', () => {
  const parsed = parseExecutions([
    line({ event: 'start', dryRun: true }),
    line({ event: 'skip', user: '0xabc' }),
    line({ event: 'executed', user: '0xabc', hash: '0xdead', block: 100, gasUsed: '10' }),
  ]);
  assert.equal(parsed.records.length, 1);
  assert.equal(parsed.records[0]?.hash, '0xdead');
  assert.equal(parsed.records[0]?.block, 100);
});

test('malformed lines are counted, never dropped silently', () => {
  const parsed = parseExecutions(['{not json', 'null', line({ event: 'executed', user: '0xabc' })]);
  assert.equal(parsed.records.length, 0);
  assert.equal(parsed.skipped, 2, 'the broken line and the executed line without hash/block');
});

test('a repeated hash is counted once', () => {
  const parsed = parseExecutions([
    line({ event: 'executed', user: '0xabc', hash: '0xdead', block: 100 }),
    line({ event: 'executed', user: '0xabc', hash: '0xDEAD', block: 100 }),
  ]);
  assert.equal(parsed.records.length, 1);
  assert.equal(parsed.duplicates, 1);
});

test('records come out in block order regardless of file order', () => {
  const parsed = parseExecutions([
    line({ event: 'executed', user: '0xa', hash: '0x2', block: 200 }),
    line({ event: 'executed', user: '0xb', hash: '0x1', block: 100 }),
  ]);
  assert.deepEqual(parsed.records.map((r) => r.block), [100, 200]);
});

test('USD is exact at 8 decimals and never floats', () => {
  // 1 USDC (6 decimals) at 1.00000000 USD.
  assert.equal(formatUsd8(usd8(1_000_000n, 6, 100_000_000n)), '1.00000000');
  // 1 ETH at 3000.12345678 USD.
  assert.equal(formatUsd8(usd8(10n ** 18n, 18, 300_012_345_678n)), '3000.12345678');
  // A fractional cent survives: 0.5 USDC.
  assert.equal(formatUsd8(usd8(500_000n, 6, 100_000_000n)), '0.50000000');
});

test('negative USD renders with the sign outside the whole part', () => {
  assert.equal(formatUsd8(-150_000_000n), '-1.50000000');
});

test('a CSV field with a comma or quote is escaped, not split', () => {
  assert.equal(csvRow(['a,b', 'say "hi"', 1, null]), '"a,b","say ""hi""",1,');
});

test('spreadsheets get CRLF rows and a header', () => {
  const csv = renderCsv(['a', 'b'], [[1, 2]]);
  assert.equal(csv, 'a,b\r\n1,2\r\n');
});

test('the LiquidationCall ABI decodes the six fields the join reads', () => {
  const collateral = '0x4200000000000000000000000000000000000006' as const;
  const debt = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as const;
  const user = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f' as const;
  const topics = encodeEventTopics({
    abi: liquidationAbi,
    eventName: 'LiquidationCall',
    args: { collateralAsset: collateral, debtAsset: debt, user },
  });
  const data = encodeAbiParameters(
    [{ type: 'uint256' }, { type: 'uint256' }, { type: 'bool' }],
    [1_000_000n, 2_500_000n, false],
  );
  const decoded = decodeEventLog({
    abi: liquidationAbi,
    eventName: 'LiquidationCall',
    topics: topics as [`0x${string}`, ...`0x${string}`[]],
    data,
  });
  assert.equal(decoded.args.collateralAsset, collateral);
  assert.equal(decoded.args.debtAsset, debt);
  assert.equal(decoded.args.user, user);
  assert.equal(decoded.args.debtToCover, 1_000_000n);
  assert.equal(decoded.args.liquidatedCollateralAmount, 2_500_000n);
});

test('totals add only what parsed', () => {
  const totals = sumUsd([{ collateralUsd8: 5n, debtUsd8: 2n }, { collateralUsd8: 1n }]);
  assert.equal(totals.rows, 2);
  assert.equal(totals.collateralUsd8, 6n);
  assert.equal(totals.debtUsd8, 2n);
  assert.equal(totals.gasUsd8, 0n);
});
