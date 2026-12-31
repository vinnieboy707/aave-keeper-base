// PURPOSE: Test file that checks reliquidation focus.test for aave-keeper-base.
/**
 * m286 reliquidation focus tracker: offline tests for src/reliquidation-focus.ts.
 *
 * Rules proven here:
 *   1. two disagreeing health reads (> 0.001, or a failed read) are UNVERIFIED
 *      or FAILED, keep both values and both hosts, are never averaged and are
 *      not scored and not targets;
 *   2. an account worth less than gas stays in the focus list flagged no and
 *      is not listed as a target;
 *   3. the ranking is debt USD x distance to 1.00 already covered, and an
 *      undefined post-liquidation health is not scored;
 *   4. hours to 1.00 and the one-send 5% bonus use the recorded formulas;
 *   5. the report states block, hosts, California read time and both values of
 *      every unverified row, and the tracker has no send or key path.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  buildFocusTracker,
  candidateScore,
  distanceCovered,
  expectedBonusUsd,
  gasCostUsd,
  GAS_PRICE_GWEI,
  GAS_UNITS_PER_LIQUIDATION,
  healthChangePerHour,
  HF_DISAGREE_LIMIT,
  hoursToLine,
  nominalBonusUsd,
  rankCandidates,
  renderFocusMarkdown,
  verifyHealthReads,
  type FocusCandidate,
  type FocusInput,
  type FocusReadPair,
  type FocusReport,
  type HealthRead,
} from '../src/reliquidation-focus.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');

const BIG = '0x1111111111111111111111111111111111111111';
const SMALL = '0x2222222222222222222222222222222222222222';
const THIRD = '0x3333333333333333333333333333333333333333';
const HOST_A = 'https://eth.drpc.org';
const HOST_B = 'https://ethereum-rpc.publicnode.com';
const ETH_USD = 3000;
const GAS_USD = (GAS_UNITS_PER_LIQUIDATION * GAS_PRICE_GWEI * ETH_USD) / 1e9;

function candidate(overrides: Partial<FocusCandidate> = {}): FocusCandidate {
  return {
    address: BIG,
    totalDebtUsd: 1_000_000,
    healthFactor: 1.05,
    hfAtLastLiquidation: 1.1,
    hoursSinceLastLiquidation: 100,
    lastLiquidationBlock: 26_000_000,
    ...overrides,
  };
}

function readA(overrides: Partial<HealthRead> = {}): HealthRead {
  return { host: HOST_A, method: 'multicall3-aggregate3', healthFactor: 1.05, debtUsd: 1_000_000, ...overrides };
}

function readB(overrides: Partial<HealthRead> = {}): HealthRead {
  return { host: HOST_B, method: 'direct-eth-call', healthFactor: 1.05, debtUsd: 1_000_000, ...overrides };
}

function input(overrides: Partial<FocusInput> = {}): FocusInput {
  return {
    candidates: [candidate()],
    reads: [{ address: BIG, readA: readA(), readB: readB() }],
    snapshotTimeUtc: '2026-12-22T13:00:00.000Z',
    headTimeUtc: '2026-12-22T23:00:00.000Z',
    gasUnits: GAS_UNITS_PER_LIQUIDATION,
    gasPriceGwei: GAS_PRICE_GWEI,
    ethUsd: ETH_USD,
    ...overrides,
  };
}

function reportFor(result: FocusReport['result']): FocusReport {
  return {
    title: 'Test focus report',
    followUpDoc: 'docs/aave/RELIQUIDATION-TARGETS-2026-12-22.md',
    snapshotBlock: 26_686_222,
    snapshotTimeLa: '2026-12-22 05:25:07 PST',
    snapshotTimeUtc: '2026-12-22T13:25:07.000Z',
    sourceNote: 'm283 state/reliquidation/since.json',
    headBlock: 26_687_000,
    headBlockHash: '0xabc123',
    headBlockTimeLa: '2026-12-22 06:00:00 PST',
    headBlockTimeUtc: '2026-12-22T14:00:00.000Z',
    headBlockHost: HOST_A,
    readTimeLa: '2026-12-22 06:00:05 PST',
    readTimeUtc: '2026-12-22T14:00:05.000Z',
    methodA: { host: HOST_A, method: 'Multicall3 aggregate3, viem decode', call: 'one eth_call' },
    methodB: { host: HOST_B, method: 'direct eth_call, raw word decode', call: 'one eth_call per account' },
    ethUsd: ETH_USD,
    ethUsdRaw: '300000000000',
    ethUsdHosts: [HOST_A, HOST_B],
    ethUsdBlock: 26_687_000,
    ethUsdFailures: [],
    gasUnits: GAS_UNITS_PER_LIQUIDATION,
    gasUnitsSource: 'docs/profit/first-liquidation-net-2026-12-19.md',
    gasPriceGwei: GAS_PRICE_GWEI,
    liveGasPriceGwei: 0.05,
    liveGasHost: HOST_A,
    liveGasNote: 'context only',
    failures: [],
    result,
  };
}

test('an account with two disagreeing reads is UNVERIFIED with both values and hosts and is not scored', () => {
  const a = readA({ healthFactor: 1.05 });
  const b = readB({ healthFactor: 1.052 });
  const result = buildFocusTracker(input({ reads: [{ address: BIG, readA: a, readB: b }] }));
  const row = result.rows[0];
  assert.ok(row);
  assert.equal(row.status, 'UNVERIFIED');
  assert.equal(row.healthNow, null);
  assert.equal(row.score, null);
  assert.equal(row.coverage, null);
  assert.equal(row.expectedBonusUsd, null);
  assert.equal(row.hoursToOne, null);
  assert.equal(row.worthGas, null);
  assert.equal(row.isTarget, false);
  assert.equal(row.readA?.healthFactor, 1.05);
  assert.equal(row.readB?.healthFactor, 1.052);
  assert.equal(row.readA?.host, HOST_A);
  assert.equal(row.readB?.host, HOST_B);
  assert.equal(row.readA?.method, 'multicall3-aggregate3');
  assert.equal(row.readB?.method, 'direct-eth-call');
  assert.ok(row.disagreement !== null && Math.abs(row.disagreement - 0.002) < 1e-9);
  assert.equal(result.targets.length, 0);
  assert.equal(result.unverified.length, 1);
  assert.equal(result.counts.verified, 0);
  assert.equal(result.counts.targets, 0);

  const verification = verifyHealthReads(a, b);
  assert.equal(verification.status, 'UNVERIFIED');
  assert.equal(verification.healthFactor, null);
  assert.equal(verification.debtUsd, null);
});

test('the disagreement limit is 0.001 and a verified row carries read A, never the average', () => {
  assert.equal(HF_DISAGREE_LIMIT, 0.001);
  const within = verifyHealthReads(readA({ healthFactor: 1.05 }), readB({ healthFactor: 1.051 }));
  assert.equal(within.status, 'VERIFIED');
  assert.equal(within.healthFactor, 1.05);
  assert.notEqual(within.healthFactor, 1.0505);
  const over = verifyHealthReads(readA({ healthFactor: 1.05 }), readB({ healthFactor: 1.0511 }));
  assert.equal(over.status, 'UNVERIFIED');
  assert.equal(over.healthFactor, null);
  // A failed read is FAILED, keeps its host and error, and is never scored.
  const failedRead: HealthRead = { host: HOST_B, method: 'direct-eth-call', healthFactor: null, debtUsd: null, error: 'HTTP 429' };
  const result = buildFocusTracker(input({ reads: [{ address: BIG, readA: readA(), readB: failedRead }] }));
  const row = result.rows[0];
  assert.ok(row);
  assert.equal(row.status, 'FAILED');
  assert.equal(row.score, null);
  assert.equal(row.isTarget, false);
  assert.equal(row.readB?.error, 'HTTP 429');
  assert.equal(row.readB?.host, HOST_B);
  assert.equal(result.targets.length, 0);
  assert.equal(result.unverified.length, 1);
  const missing = verifyHealthReads(readA(), null);
  assert.equal(missing.status, 'FAILED');
  assert.equal(missing.disagreement, null);
});

test('an account worth less than gas is not listed as a target', () => {
  const big = candidate({ address: BIG, totalDebtUsd: 1_000_000 });
  const small = candidate({ address: SMALL, totalDebtUsd: 4_000 });
  const reads: FocusReadPair[] = [
    { address: BIG, readA: readA(), readB: readB() },
    { address: SMALL, readA: readA({ debtUsd: 4_000 }), readB: readB({ debtUsd: 4_000 }) },
  ];
  const result = buildFocusTracker(input({ candidates: [big, small], reads }));
  assert.ok(Math.abs(result.gasCostUsd - GAS_USD) < 1e-9);
  assert.ok(Math.abs(result.gasCostUsd - 105.25743) < 1e-9);

  const smallRow = result.rows.find((row) => row.address === SMALL);
  assert.ok(smallRow);
  assert.equal(smallRow.status, 'VERIFIED');
  assert.equal(smallRow.rank, 2);
  assert.equal(smallRow.expectedBonusUsd, 100);
  assert.equal(smallRow.worthGas, false);
  assert.equal(smallRow.isTarget, false);
  assert.ok(smallRow.expectedBonusUsd !== null && smallRow.expectedBonusUsd < smallRow.gasCostUsd);

  const bigRow = result.rows.find((row) => row.address === BIG);
  assert.ok(bigRow);
  assert.equal(bigRow.status, 'VERIFIED');
  assert.equal(bigRow.rank, 1);
  assert.equal(bigRow.expectedBonusUsd, 25_000);
  assert.equal(bigRow.worthGas, true);
  assert.equal(bigRow.isTarget, true);

  assert.deepEqual(result.targets.map((row) => row.address), [BIG]);
  assert.deepEqual(result.notWorthGas.map((row) => row.address), [SMALL]);
  assert.equal(result.targets.some((row) => row.address === SMALL), false);
  assert.equal(result.counts.targets, 1);
  assert.equal(result.counts.notWorthGas, 1);

  // Equal to gas is not more than gas: still not a target.
  const breakEven = gasCostUsd(GAS_UNITS_PER_LIQUIDATION, GAS_PRICE_GWEI, ETH_USD) / 0.025;
  const tie = buildFocusTracker(
    input({
      candidates: [candidate({ address: THIRD, totalDebtUsd: breakEven })],
      reads: [{ address: THIRD, readA: readA({ debtUsd: breakEven }), readB: readB({ debtUsd: breakEven }) }],
    }),
  );
  const tieRow = tie.rows[0];
  assert.ok(tieRow);
  assert.equal(tieRow.worthGas, false);
  assert.equal(tieRow.isTarget, false);
  assert.equal(tie.targets.length, 0);
});

test('ranking is debt USD x distance to 1.00 already covered and undefined post-liquidation health is not scored', () => {
  assert.equal(distanceCovered(1.1, 1.05), 0.5);
  assert.equal(distanceCovered(1.1, 0.95), 1);
  assert.equal(distanceCovered(1.1, 1.1), 0);
  assert.equal(distanceCovered(1.1, 1.2), 0);
  assert.equal(distanceCovered(null, 1.05), null);
  assert.equal(distanceCovered(1.0, 1.02), null);
  assert.equal(distanceCovered(10.01, 5), null);
  assert.ok(Math.abs((distanceCovered(10, 5) ?? 0) - 5 / 9) < 1e-12);
  assert.equal(candidateScore({ totalDebtUsd: 3000, healthFactor: 1.08, hfAtLastLiquidation: 1.1 }), 600);

  const ranked = rankCandidates(
    [
      candidate({ address: BIG, totalDebtUsd: 3000, healthFactor: 1.08, hfAtLastLiquidation: 1.1 }),
      candidate({ address: SMALL, totalDebtUsd: 1000, healthFactor: 1.05, hfAtLastLiquidation: 1.1 }),
      candidate({ address: THIRD, totalDebtUsd: 2600, healthFactor: 1.15, hfAtLastLiquidation: 1.2 }),
      candidate({ address: '0x4444444444444444444444444444444444444444', totalDebtUsd: 9_000_000, hfAtLastLiquidation: null }),
      candidate({ address: '0x5555555555555555555555555555555555555555', totalDebtUsd: 9_000_000, healthFactor: 5, hfAtLastLiquidation: 12 }),
      candidate({ address: '0x6666666666666666666666666666666666666666', totalDebtUsd: 9_000_000, healthFactor: 1.12, hfAtLastLiquidation: 1.1 }),
    ],
    2,
  );
  assert.equal(ranked.length, 2);
  assert.deepEqual(ranked.map((entry) => entry.candidate.address), [THIRD, BIG]);
  assert.ok(ranked[0] !== undefined && Math.abs(ranked[0].score - 650) < 1e-9);
  assert.ok(ranked[1] !== undefined && Math.abs(ranked[1].score - 600) < 1e-9);
  assert.equal(rankCandidates([candidate({ hfAtLastLiquidation: null })], 25).length, 0);
});

test('hours to 1.00, health change per hour and the one-send 5% bonus follow the stated formulas', () => {
  assert.ok(Math.abs(healthChangePerHour(1.2, 1.1, 100)! + 0.001) < 1e-12);
  assert.equal(healthChangePerHour(null, 1.1, 100), null);
  assert.equal(healthChangePerHour(1.2, 1.1, 0), null);
  assert.ok(Math.abs((hoursToLine(1.1, -0.001) ?? 0) - 100) < 1e-9);
  assert.equal(hoursToLine(1.1, 0.001), null);
  assert.equal(hoursToLine(1.1, null), null);
  assert.equal(hoursToLine(0.99, -0.001), 0);

  const falling = buildFocusTracker(
    input({
      candidates: [candidate({ address: BIG, healthFactor: 1.1, hfAtLastLiquidation: 1.2, totalDebtUsd: 100_000, hoursSinceLastLiquidation: 100 })],
      reads: [{ address: BIG, readA: readA({ healthFactor: 1.1, debtUsd: 100_000 }), readB: readB({ healthFactor: 1.1, debtUsd: 100_000 }) }],
    }),
  );
  const fallingRow = falling.rows[0];
  assert.ok(fallingRow);
  assert.equal(fallingRow.hoursSinceLastLiquidation, 110);
  assert.ok(fallingRow.healthChangePerHour !== null && Math.abs(fallingRow.healthChangePerHour + 0.1 / 110) < 1e-12);
  assert.ok(fallingRow.hoursToOne !== null && Math.abs(fallingRow.hoursToOne - 110) < 1e-9);
  assert.ok(Math.abs((fallingRow.coverage ?? 0) - 0.5) < 1e-12);
  assert.ok(Math.abs((fallingRow.score ?? 0) - 50_000) < 1e-9);

  // Selection snapshot had health 1.05, but the fresh verified read shows 1.11:
  // health rose above the post-liquidation 1.10, so coverage and score are 0 and hours to 1.00 is n/a.
  const rising = buildFocusTracker(
    input({
      candidates: [candidate({ address: BIG, totalDebtUsd: 100_000, hoursSinceLastLiquidation: 100, healthFactor: 1.05, hfAtLastLiquidation: 1.1 })],
      reads: [{ address: BIG, readA: readA({ healthFactor: 1.11, debtUsd: 100_000 }), readB: readB({ healthFactor: 1.11, debtUsd: 100_000 }) }],
    }),
  );
  const risingRow = rising.rows[0];
  assert.ok(risingRow);
  assert.equal(risingRow.hoursToOne, null);
  assert.equal(risingRow.score, 0);
  assert.equal(risingRow.isTarget, true);

  assert.equal(expectedBonusUsd(1_000_000), 25_000);
  assert.equal(nominalBonusUsd(1_000_000), 50_000);
  assert.ok(Math.abs(gasCostUsd(GAS_UNITS_PER_LIQUIDATION, GAS_PRICE_GWEI, ETH_USD) - 105.25743) < 1e-9);
  assert.throws(() => buildFocusTracker(input({ ethUsd: 0 })));
});

test('the report states block, hosts and California read time, keeps both UNVERIFIED values and lists only targets as targets', () => {
  const reads: FocusReadPair[] = [
    { address: BIG, readA: readA(), readB: readB() },
    { address: SMALL, readA: readA({ debtUsd: 4_000 }), readB: readB({ debtUsd: 4_000 }) },
    { address: THIRD, readA: readA({ healthFactor: 1.05 }), readB: readB({ healthFactor: 1.052 }) },
  ];
  const result = buildFocusTracker(
    input({
      candidates: [candidate({ address: BIG }), candidate({ address: SMALL, totalDebtUsd: 4_000 }), candidate({ address: THIRD })],
      reads,
    }),
  );
  const doc = renderFocusMarkdown(reportFor(result));

  assert.ok(doc.startsWith('# Test focus report\n'));
  assert.ok(doc.endsWith('\n'));
  assert.equal(doc.includes(' \n'), false);
  assert.equal(doc.includes('1.051000'), false);
  assert.ok(doc.includes('26687000'));
  assert.ok(doc.includes('0xabc123'));
  assert.ok(doc.includes(HOST_A));
  assert.ok(doc.includes(HOST_B));
  assert.ok(doc.includes('2026-12-22 06:00:05 PST'));
  assert.ok(doc.includes('UNVERIFIED (A 1.050000 / B 1.052000)'));
  assert.ok(doc.includes('| 2 | `' + THIRD + '` | UNVERIFIED |'));
  assert.ok(doc.includes('$25,000.00'));
  assert.ok(doc.includes('$100.00'));
  assert.ok(doc.includes('**1 of 3**'));

  const targetsSection = doc.split('## Targets worth more than gas')[1]?.split('\n## ')[0] ?? '';
  assert.ok(targetsSection.includes(BIG));
  assert.equal(targetsSection.includes(SMALL), false);
  const notWorthSection = doc.split('## Not worth gas')[1]?.split('\n## ')[0] ?? '';
  assert.ok(notWorthSection.includes(SMALL));
  assert.equal(notWorthSection.includes(BIG), false);
  const unverifiedSection = doc.split('## UNVERIFIED or FAILED rows')[1]?.split('\n## ')[0] ?? '';
  assert.ok(unverifiedSection.includes(THIRD));
  assert.ok(unverifiedSection.includes('1.050000'));
  assert.ok(unverifiedSection.includes('1.052000'));
  assert.ok(unverifiedSection.includes(HOST_A));
  assert.ok(unverifiedSection.includes(HOST_B));
  assert.equal(unverifiedSection.includes('not scored, not a target'), true);
});

test('the tracker and its runner have no send, sign or key path', () => {
  const moduleText = read('src/reliquidation-focus.ts');
  const runnerText = read('scripts/reliquidation-focus.ts');
  assert.ok(runnerText.includes('RELIQUIDATION-FOCUS'));
  const forbidden = /sendTransaction|writeContract|eth_sendRawTransaction|eth_sign|PRIVATE_KEY|privateKey|mnemonic|SUPABASE/;
  assert.equal(forbidden.test(moduleText), false);
  assert.equal(forbidden.test(runnerText), false);
});
