// PURPOSE: Test file that checks attempt.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  attemptOutcome,
  BATCH4_SWEEP_GUARDS,
  buildAttemptContext,
  MAINNET_FAILED_ATTEMPT_GUARDS,
  M125_BATCH_GUARDS,
  mainnetAttemptGate,
  mainnetCurrentFloorGate,
  mainnetSweepGate,
  writeAttempt,
  type AttemptInput,
  type AttemptRecord,
  type MainnetAttemptInput,
  type MainnetCurrentFloorInput,
  type MainnetSweepInput,
} from '../src/attempts.js';

const dir = mkdtempSync(join(tmpdir(), 'attempt-test-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));

function attempt(overrides: Partial<AttemptInput> = {}): AttemptInput {
  return {
    path: 'simulated',
    route: 'USDC->WETH',
    chain: 1,
    size: '100000000000000000000',
    block: 100,
    quoteTime: '2026-01-01T00:00:00.000Z',
    entryAmount: '100.00',
    exitAmount: '105.00',
    priceImpactBps: 10,
    swapFeeUsd: 0.05,
    flashFeeUsd: 0.02,
    gasUsd: 1,
    l1FeeUsd: 0.1,
    netUsd: 10,
    id: '0xabc',
    ...overrides,
  };
}

test('a failed attempt with no audit is refused at write time and nothing is written', () => {
  const file = join(dir, 'no-audit.jsonl');
  const auditEvents: Record<string, unknown>[] = [];
  assert.throws(
    () => writeAttempt(attempt({ netUsd: 0 }), { file, audit: (event) => auditEvents.push(event) }),
    /audit cause and a code or policy change are required/,
  );
  assert.equal(existsSync(file), false, 'no attempt line is written on refusal');
  assert.equal(auditEvents.length, 0, 'no audit line is written on refusal');
});

test('a failed attempt with no change record is refused at write time', () => {
  const file = join(dir, 'no-change.jsonl');
  assert.throws(
    () =>
      writeAttempt(attempt({ netUsd: -2, audit: { cause: 'net was negative', change: '   ' } }), {
        file,
      }),
    /audit cause and a code or policy change are required/,
  );
  assert.equal(existsSync(file), false);
});

test('a failed attempt with an empty cause is refused at write time', () => {
  assert.throws(
    () =>
      writeAttempt(attempt({ netUsd: -2, audit: { cause: '', change: 'added a guard' } }), {
        audit: () => undefined,
      }),
    /audit cause and a code or policy change are required/,
  );
});

test('attemptOutcome marks net zero or below FAILED and positive net SUCCESS', () => {
  assert.equal(attemptOutcome(0.0001), 'SUCCESS');
  assert.equal(attemptOutcome(0), 'FAILED');
  assert.equal(attemptOutcome(-0.01), 'FAILED');
  assert.equal(attemptOutcome(Number.NaN), 'FAILED');
});

test('a profitable attempt is marked SUCCESS even when the caller passes FAILED', () => {
  const file = join(dir, 'success.jsonl');
  const auditEvents: Record<string, unknown>[] = [];
  const record = writeAttempt(
    attempt({
      netUsd: 4.2,
      outcome: 'FAILED',
      audit: { cause: 'caller mistake', change: 'none' },
    }),
    { file, audit: (event) => auditEvents.push(event) },
  );
  assert.equal(record.outcome, 'SUCCESS');
  assert.equal(record.audit, undefined, 'a successful attempt carries no failure audit');
  const lines = readFileSync(file, 'utf8').trim().split('\n');
  assert.equal(lines.length, 1);
  const written = JSON.parse(lines[0] ?? '{}') as AttemptRecord & { recordedAt: string };
  assert.equal(written.outcome, 'SUCCESS');
  assert.equal(written.netUsd, 4.2);
  assert.equal(typeof written.recordedAt, 'string');
  assert.equal(written.quoteTime, '2026-01-01T00:00:00.000Z');
  assert.equal(written.quoteTimeLosAngeles, '2025-12-31 04:00 PM PST');
  assert.match(written.recordedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.match(written.recordedAtLosAngeles, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} (AM|PM) (PST|PDT)$/);
  assert.equal(auditEvents.length, 1, 'one attempt audit line');
  assert.equal(auditEvents[0]?.quoteTimeLosAngeles, '2025-12-31 04:00 PM PST');
  assert.equal(auditEvents[0]?.recordedAtLosAngeles, written.recordedAtLosAngeles);
  const fromEventLine = auditEvents[0] as { recordedAt?: string };
  assert.equal(fromEventLine.recordedAt, written.recordedAt);
  assert.equal(auditEvents[0]?.event, 'attempt');
});

test('a failed attempt with a cause and change writes both records and the audit pair', () => {
  const file = join(dir, 'failed.jsonl');
  const auditEvents: Record<string, unknown>[] = [];
  const record = writeAttempt(
    attempt({
      path: 'bundle',
      netUsd: -1.5,
      outcome: 'SUCCESS',
      audit: {
        cause: 'builder payment exceeded the bonus',
        change: 'policy lowered the bundle bid share to 40 bps',
      },
    }),
    { file, audit: (event) => auditEvents.push(event) },
  );
  assert.equal(record.outcome, 'FAILED');
  assert.deepEqual(record.audit, {
    cause: 'builder payment exceeded the bonus',
    change: 'policy lowered the bundle bid share to 40 bps',
  });
  const written = JSON.parse(readFileSync(file, 'utf8').trim()) as AttemptRecord;
  assert.equal(written.outcome, 'FAILED');
  assert.equal(written.path, 'bundle');
  assert.deepEqual(
    auditEvents.map((event) => event.event),
    ['attempt', 'attempt-audit'],
  );
  const failureAudit = auditEvents[1];
  assert.equal(failureAudit?.cause, 'builder payment exceeded the bonus');
  assert.equal(failureAudit?.change, 'policy lowered the bundle bid share to 40 bps');
});

test('the shared quote context carries every required attempt field', () => {
  const context = buildAttemptContext({
    path: 'direct',
    chain: 8453,
    block: 55,
    quoteTime: '2026-01-01T00:00:00.000Z',
    gasUsd: 1.2,
    l1FeeUsd: 0.3,
    user: '0x00000000000000000000000000000000000000aa',
    debtSymbol: 'WETH',
    collateralSymbol: 'USDC',
    debtToCover: 10n ** 18n,
    debtToCoverUsd: 3000,
    grossBonusUsd: 150,
    slippageUsd: 9,
    flashFeeBps: 2,
    swapFeeBps: 5,
  });
  assert.equal(context.path, 'direct');
  assert.equal(context.route, 'USDC->WETH');
  assert.equal(context.chain, 8453);
  assert.equal(context.size, '1000000000000000000');
  assert.equal(context.block, 55);
  assert.equal(context.quoteTime, '2026-01-01T00:00:00.000Z');
  assert.equal(context.entryAmount, '3000.00');
  assert.equal(context.exitAmount, '3150.00');
  assert.equal(context.priceImpactBps, 30);
  assert.equal(context.swapFeeUsd, 1.5);
  assert.equal(context.flashFeeUsd, 0.6);
  assert.equal(context.gasUsd, 1.2);
  assert.equal(context.l1FeeUsd, 0.3);
});

const mainnetBase: MainnetAttemptInput = {
  routeId: 'mainnet:weETH/WETH_0.01%',
  sizeUsd: 50,
  quoteOutUsd: 49.952904998683834,
  bonusAfterProtocolUsd: 0.44598612487611494,
  swapFeeUsd: 0.005,
  priceImpactCostUsd: 0.0000032005205404317912,
  gasUsd: 0.08045816888764071,
  l1FeeUsd: 0,
  gasGwei: 0.048211183,
  slippageReserveUsd: 0.1498587149960515,
  revertReserveUsd: 0.08045816888764071,
  flashFeeUsd: 0,
  allowlisted: true,
};

test('m111-c01 G-C01 refuses the 16.6 bps mainnet weETH/WETH attempt and gas above cap', () => {
  const result = mainnetAttemptGate(mainnetBase);
  assert.equal(result.guard?.code, 'G-C01');
  assert.equal(result.guard?.attemptId, 'm111-c01');
  assert.equal(result.guard?.routeId, MAINNET_FAILED_ATTEMPT_GUARDS['mainnet:weETH/WETH_0.01%']?.routeId);
  assert.ok(Math.abs(result.costsUsd - 0.31577825329187337) < 1e-9);
  assert.ok(Math.abs(result.netUsd - 0.08311287026807695) < 1e-9);
  assert.ok(Math.abs(result.edgeBps - 16.62257405361539) < 1e-9);
  assert.equal(result.decision, 'REFUSE');
  assert.equal(result.pass, false);
  assert.match(result.reasons.join('; '), /below MIN_EDGE_BPS 30/);
  const highGas = mainnetAttemptGate({ ...mainnetBase, gasGwei: 0.050618203 });
  assert.equal(highGas.decision, 'REFUSE');
  assert.match(highGas.reasons.join('; '), /above MAX_GAS_GWEI 0.05/);
});

test('m111-c02 G-C02 includes the quote-out shortfall and 20% protocol fee in net', () => {
  const result = mainnetAttemptGate({
    ...mainnetBase,
    routeId: 'mainnet:wstETH/WETH_0.01%',
    quoteOutUsd: 49.95384681346513,
    bonusAfterProtocolUsd: 0.3968253968253968,
    swapFeeUsd: 0.005,
    priceImpactCostUsd: 0.00000033306573690723734,
    slippageReserveUsd: 0.14986154044039537,
  });
  assert.equal(result.guard?.code, 'G-C02');
  assert.equal(result.guard?.attemptId, 'm111-c02');
  assert.ok(Math.abs(result.netUsd - 0.034893999009108716) < 1e-9);
  assert.ok(Math.abs(result.sourceReportedNetUsd - 0.08104718554398312) < 1e-9);
  assert.ok(result.quoteOutShortfallUsd > 0.046);
  assert.ok(Math.abs(result.sourceReportedNetUsd - result.netUsd - result.quoteOutShortfallUsd) < 1e-9);
  assert.equal(result.decision, 'REFUSE');
  assert.match(result.reasons.join('; '), /below MIN_EDGE_BPS 30/);
  const missingQuote = mainnetAttemptGate({ ...mainnetBase, quoteOutUsd: Number.NaN });
  assert.equal(missingQuote.decision, 'REFUSE');
  assert.match(missingQuote.reasons.join('; '), /quote out USD is required/);
});

test('m111-c03 G-C03 refuses the non-allowlisted 5 bps weETH/WETH pool', () => {
  const result = mainnetAttemptGate({
    ...mainnetBase,
    routeId: 'mainnet:weETH/WETH_0.05%',
    quoteOutUsd: 49.92252587802496,
    swapFeeUsd: 0.025,
    priceImpactCostUsd: 0.0000014416841004972973,
    slippageReserveUsd: 0.1497675776340749,
    allowlisted: false,
  });
  assert.equal(result.guard?.code, 'G-C03');
  assert.equal(result.guard?.attemptId, 'm111-c03');
  assert.ok(Math.abs(result.netUsd - 0.03282664580762195) < 1e-9);
  assert.equal(result.decision, 'REFUSE');
  assert.match(result.reasons.join('; '), /not allowlisted on FlashLiquidator/);
  assert.match(result.reasons.join('; '), /below MIN_EDGE_BPS 30/);
  const allowlisted = mainnetAttemptGate({
    ...mainnetBase,
    routeId: 'mainnet:weETH/WETH_0.05%',
    quoteOutUsd: 49.92252587802496,
    swapFeeUsd: 0.025,
    priceImpactCostUsd: 0.0000014416841004972973,
    slippageReserveUsd: 0.1497675776340749,
    allowlisted: true,
  });
  assert.equal(allowlisted.guard?.code, 'G-C03');
  assert.doesNotMatch(allowlisted.reasons.join('; '), /not allowlisted/);
  assert.equal(allowlisted.decision, 'REFUSE');
});

const sweepBase: MainnetSweepInput = {
  attemptId: 'm116-d01',
  routeId: 'mainnet:weETH/WETH_0.01%',
  sizeUsd: 25,
  quoteOutUsd: 24.976453298718436,
  bonusAfterProtocolUsd: 0.22299306243805747,
  swapFeeUsd: 0.0025,
  swapFeeBps: 1,
  priceImpactCostUsd: 0.000000800130161531613,
  gasUsd: 0.07107172132572219,
  l1FeeUsd: 0,
  gasGwei: 0.042586748,
  slippageReserveUsd: 0.0749293598961553,
  revertReserveUsd: 0.07107172132572219,
  flashFeeUsd: 0,
  allowlisted: true,
  bonusBps: 10100,
  protocolFeeBps: 1000,
  reviewedFeeBps: 1,
};

test('m116-d01 G-D01 refuses $25 below the floor break-even size', () => {
  const result = mainnetSweepGate(sweepBase);
  assert.equal(result.guard?.code, 'G-D01');
  assert.equal(result.guard?.attemptId, 'm116-d01');
  assert.equal(result.guard?.sizeUsd, BATCH4_SWEEP_GUARDS['m116-d01']?.sizeUsd);
  assert.ok(Math.abs(result.netUsd - -0.02012724152126949) < 1e-9);
  assert.equal(result.sizeBelowFloorSize, true);
  assert.ok((result.floorSizeUsd ?? 0) > 75.58 && (result.floorSizeUsd ?? 0) < 75.59);
  assert.match(result.reasons.join('; '), /below floor size \$75\.58/);
  assert.equal(result.decision, 'REFUSE');
  assert.equal(result.pass, false);
});

test('m116-d02 G-D02 refuses $50 when gas is above max gas for the floor', () => {
  const result = mainnetSweepGate({
    ...sweepBase,
    attemptId: 'm116-d02',
    sizeUsd: 50,
    quoteOutUsd: 49.952904998683834,
    bonusAfterProtocolUsd: 0.44598612487611494,
    swapFeeUsd: 0.005,
    priceImpactCostUsd: 0.0000032005205404317912,
    slippageReserveUsd: 0.1498587149960515,
  });
  assert.equal(result.guard?.code, 'G-D02');
  assert.ok(Math.abs(result.netUsd - 0.10188576539191399) < 1e-9);
  assert.ok(Math.abs(result.edgeBps - 20.3771530783828) < 1e-9);
  assert.ok(result.maxGasGweiForFloor > 0.0281 && result.maxGasGweiForFloor < 0.0282);
  assert.ok(result.gasGwei > result.maxGasGweiForFloor);
  assert.match(result.reasons.join('; '), /above max gas/);
  assert.equal(result.decision, 'REFUSE');
});

test('m116-d03 G-D03 reports the cap overage and refuses $75 just below the floor', () => {
  const result = mainnetSweepGate({
    ...sweepBase,
    attemptId: 'm116-d03',
    sizeUsd: 75,
    quoteOutUsd: 74.92935509989636,
    bonusAfterProtocolUsd: 0.6689791873141725,
    swapFeeUsd: 0.0075,
    priceImpactCostUsd: 0.00000720117098672838,
    slippageReserveUsd: 0.22478806529968906,
  });
  assert.equal(result.guard?.code, 'G-D03');
  assert.ok(Math.abs(result.netUsd - 0.22389557808840402) < 1e-9);
  assert.ok(Math.abs(result.edgeBps - 29.852743745120534) < 1e-9);
  assert.equal(result.overCapByUsd, 25);
  assert.match(result.reasons.join('; '), /over MAX_TRADE_USD \$50\.00 by \$25\.00/);
  assert.equal(result.sizeBelowFloorSize, true);
  assert.equal(result.decision, 'REFUSE');
});

test('m116-d04 G-D04 marks the $100 quote that clears the floor as cap-bound and refuses', () => {
  const d04 = {
    ...sweepBase,
    attemptId: 'm116-d04',
    sizeUsd: 100,
    quoteOutUsd: 99.90580360235614,
    bonusAfterProtocolUsd: 0.8919722497522299,
    swapFeeUsd: 0.01,
    priceImpactCostUsd: 0.000012802081341879388,
    gasUsd: 0.06997465830564448,
    gasGwei: 0.041929379,
    slippageReserveUsd: 0.29971741080706843,
    revertReserveUsd: 0.06997465830564448,
  };
  const result = mainnetSweepGate(d04);
  assert.equal(result.guard?.code, 'G-D04');
  assert.ok(Math.abs(result.netUsd - 0.34809632260867246) < 1e-9);
  assert.ok(Math.abs(result.edgeBps - 34.80963226086725) < 1e-9);
  assert.equal(result.capBlocksPassingQuote, true);
  assert.equal(result.overCapByUsd, 50);
  assert.match(result.reasons.join('; '), /cap-bound: quote clears 30 bps edge/);
  assert.equal(result.decision, 'REFUSE');
  assert.equal(result.pass, false);
  const raisedCap = mainnetSweepGate({ ...d04, maxTradeUsd: 100 });
  assert.equal(raisedCap.decision, 'PASS');
  assert.equal(raisedCap.capBlocksPassingQuote, false);
});

test('m116-d05 G-D05 verifies the 20% protocol-fee-adjusted bonus', () => {
  const d05 = {
    ...sweepBase,
    attemptId: 'm116-d05',
    routeId: 'mainnet:wstETH/WETH_0.01%',
    sizeUsd: 50,
    quoteOutUsd: 49.95382950401639,
    bonusAfterProtocolUsd: 0.3968253968253968,
    swapFeeUsd: 0.005,
    priceImpactCostUsd: 0.00000033306567949562936,
    gasUsd: 0.07718266219332331,
    gasGwei: 0.046248473,
    slippageReserveUsd: 0.14986148851204917,
    revertReserveUsd: 0.07718266219332331,
    protocolFeeBps: 2000,
  };
  const result = mainnetSweepGate(d05);
  assert.equal(result.guard?.code, 'G-D05');
  assert.ok(Math.abs((result.expectedBonusAfterProtocolUsd ?? 0) - 0.3968253968253968) < 1e-9);
  assert.equal(result.protocolFeeBonusMatches, true);
  assert.ok(Math.abs(result.netUsd - 0.04142775487741331) < 1e-9);
  assert.equal(result.decision, 'REFUSE');
  const wrongBonus = mainnetSweepGate({ ...d05, bonusAfterProtocolUsd: 0.45 });
  assert.equal(wrongBonus.protocolFeeBonusMatches, false);
  assert.match(wrongBonus.reasons.join('; '), /protocol-fee-adjusted bonus mismatch/);
  assert.equal(wrongBonus.decision, 'REFUSE');
});

test('m116-d06 G-D06 records the floor gap at $100 with the 20% protocol fee', () => {
  const result = mainnetSweepGate({
    ...sweepBase,
    attemptId: 'm116-d06',
    routeId: 'mainnet:wstETH/WETH_0.01%',
    sizeUsd: 100,
    quoteOutUsd: 99.90765834251654,
    bonusAfterProtocolUsd: 0.7936507936507936,
    swapFeeUsd: 0.01,
    priceImpactCostUsd: 0.0000013322627051279986,
    gasUsd: 0.07670348639296942,
    gasGwei: 0.045961347,
    slippageReserveUsd: 0.29972297502754963,
    revertReserveUsd: 0.07670348639296942,
    protocolFeeBps: 2000,
  });
  assert.equal(result.guard?.code, 'G-D06');
  assert.ok(Math.abs(result.netUsd - 0.23817785609114675) < 1e-9);
  assert.ok(Math.abs(result.edgeBps - 23.817785609114676) < 1e-9);
  assert.ok(Math.abs(result.floorGapBps - 6.182214390885326) < 1e-9);
  assert.match(result.reasons.join('; '), /floor gap 6\.2 bps below MIN_EDGE_BPS 30/);
  assert.equal(result.decision, 'REFUSE');
});

test('m116-d07 G-D07 records the fee-tier penalty and refuses the non-allowlisted pool', () => {
  const result = mainnetSweepGate({
    ...sweepBase,
    attemptId: 'm116-d07',
    routeId: 'mainnet:weETH/WETH_0.05%',
    sizeUsd: 100,
    quoteOutUsd: 99.84504887714954,
    bonusAfterProtocolUsd: 0.8919722497522299,
    swapFeeUsd: 0.05,
    swapFeeBps: 5,
    priceImpactCostUsd: 0.000005766736234775663,
    gasUsd: 0.0795787097509039,
    gasGwei: 0.047684204,
    slippageReserveUsd: 0.29953514663144865,
    revertReserveUsd: 0.0795787097509039,
    allowlisted: false,
  });
  assert.equal(result.guard?.code, 'G-D07');
  assert.equal(result.allowlistBlocked, true);
  assert.equal(result.feeTierPenaltyBps, 4);
  assert.match(result.reasons.join('; '), /fee tier 5 bps is 4\.0 bps above the reviewed 1 bp pool/);
  assert.match(result.reasons.join('; '), /allowlist blocked/);
  assert.equal(result.decision, 'REFUSE');
});

const m125Gas = 0.17694873085572238;
const m125Base: MainnetCurrentFloorInput = {
  attemptId: 'm125-e01',
  routeId: 'mainnet:weETH/WETH_0.01%',
  sizeUsd: 25,
  quoteOutUsd: 24.97608984338008,
  bonusAfterProtocolUsd: 0.22299306243805747,
  swapFeeUsd: 0.0025,
  swapFeeBps: 1,
  priceImpactCostUsd: 7.945727249966614e-07,
  gasUsd: m125Gas,
  l1FeeUsd: 0,
  gasGwei: 0.10529462,
  slippageReserveUsd: 0.07492826953014024,
  revertReserveUsd: m125Gas,
  flashFeeUsd: 0,
  allowlisted: true,
  bonusBps: 10100,
  protocolFeeBps: 1000,
  reviewedFeeBps: 1,
  poolDepthUsd: 2945685.627707492,
  secondRpcMatches: true,
};

test('m125-e01 G-E01 refuses $25 weETH where fixed gas and slippage exceed the bonus', () => {
  const result = mainnetCurrentFloorGate(m125Base);
  assert.equal(result.guard?.code, 'G-E01');
  assert.equal(result.guard?.attemptId, 'm125-e01');
  assert.equal(result.guard?.sizeUsd, M125_BATCH_GUARDS['m125-e01']?.sizeUsd);
  assert.ok(Math.abs(result.netUsd - -0.23224361999617188) < 1e-9);
  assert.ok(Math.abs(result.netBps - -92.89744799846875) < 1e-6);
  assert.equal(result.floorUsd, 0);
  assert.equal(result.floorOk, false);
  assert.equal(result.gasCapOk, false);
  assert.equal(result.sizeBelowFloorSize, true);
  assert.ok((result.floorBreakEvenSizeUsd ?? 0) > 25);
  assert.equal(result.decision, 'REFUSE');
  assert.match(result.reasons.join('; '), /net profit \$-0\.232244 is <= \$0/);
  assert.match(result.reasons.join('; '), /zero or below after gas and swap cost/);
});

test('m125-e02 G-E02 refuses $50 weETH at 0.105295 gwei and records max gas for the live floor', () => {
  const result = mainnetCurrentFloorGate({
    ...m125Base,
    attemptId: 'm125-e02',
    sizeUsd: 50,
    quoteOutUsd: 49.952178099134635,
    bonusAfterProtocolUsd: 0.44598612487611494,
    swapFeeUsd: 0.005,
    priceImpactCostUsd: 3.178290797868031e-6,
    slippageReserveUsd: 0.1498565342974039,
  });
  assert.equal(result.guard?.code, 'G-E02');
  assert.ok(Math.abs(result.netUsd - -0.11059295028889864) < 1e-9);
  assert.ok(Math.abs(result.netBps - -22.118590057779727) < 1e-6);
  assert.equal(result.gasCapOk, false);
  assert.equal(result.gasCapBlocks, true);
  assert.ok(result.maxGasGweiForFloor > 0 && result.maxGasGweiForFloor < 0.10529462);
  assert.equal(result.decision, 'REFUSE');
  assert.match(result.reasons.join('; '), /above MAX_GAS_GWEI 0\.05/);
});

test('m125-e04 G-E04 refuses $100 weETH below the live floor, above the gas cap and over the $50 cap', () => {
  const result = mainnetCurrentFloorGate({
    ...m125Base,
    attemptId: 'm125-e04',
    sizeUsd: 100,
    quoteOutUsd: 99.90434984776775,
    bonusAfterProtocolUsd: 0.8919722497522299,
    swapFeeUsd: 0.01,
    priceImpactCostUsd: 1.271316238315295e-5,
    slippageReserveUsd: 0.29971304954330324,
  });
  assert.equal(result.guard?.code, 'G-E04');
  assert.equal(result.guard?.attemptId, 'm125-e04');
  assert.equal(result.guard?.routeId, 'mainnet:weETH/WETH_0.01%');
  assert.equal(result.guard?.sizeUsd, 100);
  assert.equal(result.guard?.sizeUsd, M125_BATCH_GUARDS['m125-e04']?.sizeUsd);
  assert.match(result.guard?.requirement ?? '', /refuse \$100 that fails the live floor, gas cap and \$50 cap/);
  assert.ok(Math.abs(result.netUsd - 0.13269887310285192) < 1e-9);
  assert.ok(Math.abs(result.netBps - 13.269887310285192) < 1e-6);
  assert.equal(result.floorOk, true, 'm321: positive net clears the zero line');
  assert.equal(result.gasCapBlocks, true);
  assert.equal(result.sizeOverCapBlocks, true);
  assert.equal(result.overCapByUsd, 50);
  assert.equal(result.decision, 'REFUSE');
  assert.equal(result.pass, false);
  assert.doesNotMatch(result.reasons.join('; '), /below the profit floor/);
  assert.match(result.reasons.join('; '), /above MAX_GAS_GWEI 0\.05/);
  assert.match(result.reasons.join('; '), /over MAX_TRADE_USD \$50\.00 by \$50\.00/);
});

test('m125-e05 G-E05 refuses $150 weETH that clears the live floor but fails the gas cap and $50 cap', () => {
  const result = mainnetCurrentFloorGate({
    ...m125Base,
    attemptId: 'm125-e05',
    sizeUsd: 150,
    quoteOutUsd: 149.85651524590057,
    bonusAfterProtocolUsd: 1.337958374628345,
    swapFeeUsd: 0.015,
    priceImpactCostUsd: 2.8604613539061125e-5,
    slippageReserveUsd: 0.4495695457377017,
  });
  assert.equal(result.guard?.code, 'G-E05');
  assert.equal(result.guard?.attemptId, 'm125-e05');
  assert.equal(result.guard?.routeId, 'mainnet:weETH/WETH_0.01%');
  assert.equal(result.guard?.sizeUsd, 150);
  assert.equal(result.guard?.sizeUsd, M125_BATCH_GUARDS['m125-e05']?.sizeUsd);
  assert.match(result.guard?.requirement ?? '', /refuse \$150 that clears the live floor but fails the gas cap and \$50 cap/);
  assert.ok(Math.abs(result.netUsd - 0.37597800846623136) < 1e-9);
  assert.ok(Math.abs(result.netBps - 25.065200564415424) < 1e-6);
  assert.equal(result.floorOk, true);
  assert.equal(result.gasCapBlocks, true);
  assert.equal(result.sizeOverCapBlocks, true);
  assert.equal(result.overCapByUsd, 100);
  assert.equal(result.decision, 'REFUSE');
  assert.equal(result.pass, false);
  assert.doesNotMatch(result.reasons.join('; '), /below the profit floor/);
  assert.match(result.reasons.join('; '), /above MAX_GAS_GWEI 0\.05/);
  assert.match(result.reasons.join('; '), /over MAX_TRADE_USD \$50\.00 by \$100\.00/);
});

test('m125-e06 G-E06 refuses $200 weETH that clears the live floor but fails the gas cap and $50 cap', () => {
  const result = mainnetCurrentFloorGate({
    ...m125Base,
    attemptId: 'm125-e06',
    sizeUsd: 200,
    quoteOutUsd: 199.8086742935343,
    bonusAfterProtocolUsd: 1.7839444995044598,
    swapFeeUsd: 0.02,
    priceImpactCostUsd: 5.085264306030525e-5,
    slippageReserveUsd: 0.5994260228806029,
  });
  assert.equal(result.guard?.code, 'G-E06');
  assert.equal(result.guard?.attemptId, 'm125-e06');
  assert.equal(result.guard?.routeId, 'mainnet:weETH/WETH_0.01%');
  assert.equal(result.guard?.sizeUsd, 200);
  assert.equal(result.guard?.sizeUsd, M125_BATCH_GUARDS['m125-e06']?.sizeUsd);
  assert.match(result.guard?.requirement ?? '', /refuse \$200 that clears the live floor but fails the gas cap and \$50 cap/);
  assert.ok(Math.abs(result.netUsd - 0.619244455803647) < 1e-9);
  assert.ok(Math.abs(result.netBps - 30.96222279018235) < 1e-6);
  assert.equal(result.floorOk, true);
  assert.equal(result.gasCapBlocks, true);
  assert.equal(result.sizeOverCapBlocks, true);
  assert.equal(result.overCapByUsd, 150);
  assert.equal(result.decision, 'REFUSE');
  assert.equal(result.pass, false);
  assert.doesNotMatch(result.reasons.join('; '), /below the profit floor/);
  assert.match(result.reasons.join('; '), /above MAX_GAS_GWEI 0\.05/);
  assert.match(result.reasons.join('; '), /over MAX_TRADE_USD \$50\.00 by \$150\.00/);
});

test('m125-e07 G-E07 refuses $25 wstETH where the 20% protocol fee cuts the bonus', () => {
  const result = mainnetCurrentFloorGate({
    ...m125Base,
    attemptId: 'm125-e07',
    routeId: 'mainnet:wstETH/WETH_0.01%',
    quoteOutUsd: 24.97410830812132,
    bonusAfterProtocolUsd: 0.1984126984126984,
    priceImpactCostUsd: 8.713688349755858e-8,
    slippageReserveUsd: 0.07492232492436396,
    protocolFeeBps: 2000,
    poolDepthUsd: 3110008.4754634495,
  });
  assert.equal(result.guard?.code, 'G-E07');
  assert.equal(result.protocolFeeBonusMatches, true);
  assert.ok(Math.abs(result.netUsd - -0.2587988672386753) < 1e-9);
  assert.ok(Math.abs(result.netBps - -103.51954689547013) < 1e-6);
  assert.equal(result.sizeBelowFloorSize, true);
  assert.equal(result.decision, 'REFUSE');
});

test('m125-e08 G-E08 refuses $50 wstETH at high gas after the 20% protocol fee', () => {
  const result = mainnetCurrentFloorGate({
    ...m125Base,
    attemptId: 'm125-e08',
    routeId: 'mainnet:wstETH/WETH_0.01%',
    sizeUsd: 50,
    quoteOutUsd: 49.94821644214936,
    bonusAfterProtocolUsd: 0.3968253968253968,
    swapFeeUsd: 0.005,
    priceImpactCostUsd: 3.485475311134253e-7,
    slippageReserveUsd: 0.1498446493264481,
    protocolFeeBps: 2000,
    poolDepthUsd: 3110008.4754634495,
  });
  assert.equal(result.guard?.code, 'G-E08');
  assert.ok(Math.abs(result.netUsd - -0.16370062061066518) < 1e-9);
  assert.equal(result.gasCapBlocks, true);
  assert.ok(result.lossShareOfFixedAndSlippage > 1);
  assert.equal(result.decision, 'REFUSE');
});

test('m125-e09 G-E09 refuses $75 wstETH that is over cap and loss-making', () => {
  const result = mainnetCurrentFloorGate({
    ...m125Base,
    attemptId: 'm125-e09',
    routeId: 'mainnet:wstETH/WETH_0.01%',
    sizeUsd: 75,
    quoteOutUsd: 74.92232440208413,
    bonusAfterProtocolUsd: 0.5952380952380952,
    swapFeeUsd: 0.0075,
    priceImpactCostUsd: 7.842319414091957e-7,
    slippageReserveUsd: 0.22476697320625239,
    protocolFeeBps: 2000,
    poolDepthUsd: 3110008.4754634495,
  });
  assert.equal(result.guard?.code, 'G-E09');
  assert.ok(Math.abs(result.netUsd - -0.06860272182741152) < 1e-9);
  assert.equal(result.overCapByUsd, 25);
  assert.equal(result.sizeOverCapBlocks, true);
  assert.equal(result.decision, 'REFUSE');
  assert.match(result.reasons.join('; '), /over MAX_TRADE_USD \$50\.00 by \$25\.00/);
});

test('m125-e10 G-E10 refuses $100 wstETH that clears one cent alone but fails the live floor, gas cap and $50 cap', () => {
  const result = mainnetCurrentFloorGate({
    ...m125Base,
    attemptId: 'm125-e10',
    routeId: 'mainnet:wstETH/WETH_0.01%',
    sizeUsd: 100,
    quoteOutUsd: 99.89643218792563,
    bonusAfterProtocolUsd: 0.7936507936507936,
    swapFeeUsd: 0.01,
    priceImpactCostUsd: 1.3941901129464651e-6,
    slippageReserveUsd: 0.2996892965637769,
    protocolFeeBps: 2000,
    poolDepthUsd: 3110008.4754634495,
  });
  assert.equal(result.guard?.code, 'G-E10');
  assert.equal(result.guard?.attemptId, 'm125-e10');
  assert.equal(result.guard?.routeId, 'mainnet:wstETH/WETH_0.01%');
  assert.equal(result.guard?.sizeUsd, 100);
  assert.equal(result.guard?.sizeUsd, M125_BATCH_GUARDS['m125-e10']?.sizeUsd);
  assert.match(result.guard?.requirement ?? '', /refuse \$100 wstETH that clears one cent alone but fails the live floor, gas cap and \$50 cap/);
  assert.ok(Math.abs(result.netUsd - 0.026494829111088587) < 1e-9);
  assert.ok(Math.abs(result.netBps - 2.6494829111088585) < 1e-6);
  assert.equal(result.floorOk, true, 'm321: positive net clears the zero line');
  assert.equal(result.gasCapBlocks, true);
  assert.equal(result.sizeOverCapBlocks, true);
  assert.equal(result.overCapByUsd, 50);
  assert.equal(result.decision, 'REFUSE');
  assert.equal(result.pass, false);
  assert.doesNotMatch(result.reasons.join('; '), /below the profit floor/);
  assert.match(result.reasons.join('; '), /above MAX_GAS_GWEI 0\.05/);
  assert.match(result.reasons.join('; '), /over MAX_TRADE_USD \$50\.00 by \$50\.00/);
});

test('m125-e11 G-E11 refuses $150 wstETH that clears the live floor but fails the gas cap and $50 cap', () => {
  const result = mainnetCurrentFloorGate({
    ...m125Base,
    attemptId: 'm125-e11',
    routeId: 'mainnet:wstETH/WETH_0.01%',
    sizeUsd: 150,
    quoteOutUsd: 149.84464723732881,
    bonusAfterProtocolUsd: 1.1904761904761905,
    swapFeeUsd: 0.015,
    priceImpactCostUsd: 3.13692772967667e-6,
    slippageReserveUsd: 0.44953394171198646,
    protocolFeeBps: 2000,
    poolDepthUsd: 3110008.4754634495,
  });
  assert.equal(result.guard?.code, 'G-E11');
  assert.equal(result.guard?.attemptId, 'm125-e11');
  assert.equal(result.guard?.routeId, 'mainnet:wstETH/WETH_0.01%');
  assert.equal(result.guard?.sizeUsd, 150);
  assert.equal(result.guard?.sizeUsd, M125_BATCH_GUARDS['m125-e11']?.sizeUsd);
  assert.match(result.guard?.requirement ?? '', /refuse \$150 wstETH that clears the live floor but fails the gas cap and \$50 cap/);
  assert.ok(Math.abs(result.netUsd - 0.21668888745385104) < 1e-9);
  assert.ok(Math.abs(result.netBps - 14.445925830256737) < 1e-6);
  assert.equal(result.floorOk, true);
  assert.equal(result.gasCapBlocks, true);
  assert.equal(result.sizeOverCapBlocks, true);
  assert.equal(result.overCapByUsd, 100);
  assert.equal(result.decision, 'REFUSE');
  assert.equal(result.pass, false);
  assert.doesNotMatch(result.reasons.join('; '), /below the profit floor/);
  assert.match(result.reasons.join('; '), /above MAX_GAS_GWEI 0\.05/);
  assert.match(result.reasons.join('; '), /over MAX_TRADE_USD \$50\.00 by \$100\.00/);
});

test('m125-e12 G-E12 refuses $200 wstETH that clears the live floor but fails the gas cap and $50 cap', () => {
  const result = mainnetCurrentFloorGate({
    ...m125Base,
    attemptId: 'm125-e12',
    routeId: 'mainnet:wstETH/WETH_0.01%',
    sizeUsd: 200,
    quoteOutUsd: 199.79286159035894,
    bonusAfterProtocolUsd: 1.5873015873015872,
    swapFeeUsd: 0.02,
    priceImpactCostUsd: 5.576760371235208e-6,
    slippageReserveUsd: 0.5993785847710769,
    protocolFeeBps: 2000,
    poolDepthUsd: 3110008.4754634495,
  });
  assert.equal(result.guard?.code, 'G-E12');
  assert.equal(result.guard?.attemptId, 'm125-e12');
  assert.equal(result.guard?.routeId, 'mainnet:wstETH/WETH_0.01%');
  assert.equal(result.guard?.sizeUsd, 200);
  assert.equal(result.guard?.sizeUsd, M125_BATCH_GUARDS['m125-e12']?.sizeUsd);
  assert.match(result.guard?.requirement ?? '', /refuse \$200 wstETH that clears the live floor but fails the gas cap and \$50 cap/);
  assert.ok(Math.abs(result.netUsd - 0.40688155441763796) < 1e-9);
  assert.ok(Math.abs(result.netBps - 20.3440777208819) < 1e-6);
  assert.equal(result.floorOk, true);
  assert.equal(result.gasCapBlocks, true);
  assert.equal(result.sizeOverCapBlocks, true);
  assert.equal(result.overCapByUsd, 150);
  assert.equal(result.decision, 'REFUSE');
  assert.equal(result.pass, false);
  assert.doesNotMatch(result.reasons.join('; '), /below the profit floor/);
  assert.match(result.reasons.join('; '), /above MAX_GAS_GWEI 0\.05/);
  assert.match(result.reasons.join('; '), /over MAX_TRADE_USD \$50\.00 by \$150\.00/);
});

test('m125-e13 G-E13 refuses the non-allowlisted 5 bps pool at $25 where fee and gas make net negative', () => {
  const result = mainnetCurrentFloorGate({
    ...m125Base,
    attemptId: 'm125-e13',
    routeId: 'mainnet:weETH/WETH_0.05%',
    quoteOutUsd: 24.962754686004956,
    swapFeeUsd: 0.0125,
    swapFeeBps: 5,
    priceImpactCostUsd: 3.5793096486764214e-7,
    slippageReserveUsd: 0.07488826405801487,
    allowlisted: false,
    poolDepthUsd: 6968166.878286803,
  });
  assert.equal(result.guard?.code, 'G-E13');
  assert.ok(Math.abs(result.netUsd - -0.2555383352574101) < 1e-9);
  assert.equal(result.allowlistBlocked, true);
  assert.equal(result.feeTierPenaltyBps, 4);
  assert.equal(result.decision, 'REFUSE');
  assert.match(result.reasons.join('; '), /not allowlisted/);
});

test('m125-e14 G-E14 refuses the non-allowlisted 5 bps pool at $50 where fee and gas make net negative', () => {
  const result = mainnetCurrentFloorGate({
    ...m125Base,
    attemptId: 'm125-e14',
    routeId: 'mainnet:weETH/WETH_0.05%',
    sizeUsd: 50,
    quoteOutUsd: 49.9255086572145,
    bonusAfterProtocolUsd: 0.44598612487611494,
    swapFeeUsd: 0.025,
    swapFeeBps: 5,
    priceImpactCostUsd: 1.4317238335675118e-6,
    slippageReserveUsd: 0.1497765259716435,
    allowlisted: false,
    poolDepthUsd: 6968166.878286803,
  });
  assert.equal(result.guard?.code, 'G-E14');
  assert.ok(Math.abs(result.netUsd - -0.1571806373163056) < 1e-9);
  assert.equal(result.allowlistBlocked, true);
  assert.equal(result.feeTierPenaltyBps, 4);
  assert.equal(result.decision, 'REFUSE');
});

test('m125-e15 G-E15 refuses $75 on the non-allowlisted 5 bps pool over cap with a negative net', () => {
  const result = mainnetCurrentFloorGate({
    ...m125Base,
    attemptId: 'm125-e15',
    routeId: 'mainnet:weETH/WETH_0.05%',
    sizeUsd: 75,
    quoteOutUsd: 74.88826191362867,
    bonusAfterProtocolUsd: 0.6689791873141725,
    swapFeeUsd: 0.0375,
    swapFeeBps: 5,
    priceImpactCostUsd: 3.2213785773184347e-6,
    slippageReserveUsd: 0.224664785740886,
    allowlisted: false,
    poolDepthUsd: 6968166.878286803,
  });
  assert.equal(result.guard?.code, 'G-E15');
  assert.ok(Math.abs(result.netUsd - -0.05882436788807386) < 1e-9);
  assert.equal(result.overCapByUsd, 25);
  assert.equal(result.allowlistBlocked, true);
  assert.equal(result.decision, 'REFUSE');
});

test('m125-e16 G-E16 refuses $100 on the non-allowlisted 5 bps pool below the live floor and over both caps', () => {
  const result = mainnetCurrentFloorGate({
    ...m125Base,
    attemptId: 'm125-e16',
    routeId: 'mainnet:weETH/WETH_0.05%',
    sizeUsd: 100,
    quoteOutUsd: 99.85101445524747,
    bonusAfterProtocolUsd: 0.8919722497522299,
    swapFeeUsd: 0.05,
    swapFeeBps: 5,
    priceImpactCostUsd: 5.726895163022061e-6,
    slippageReserveUsd: 0.2995530433657424,
    allowlisted: false,
    poolDepthUsd: 6968166.878286803,
  });
  assert.equal(result.guard?.code, 'G-E16');
  assert.equal(result.guard?.attemptId, 'm125-e16');
  assert.equal(result.guard?.routeId, 'mainnet:weETH/WETH_0.05%');
  assert.equal(result.guard?.sizeUsd, 100);
  assert.equal(result.guard?.sizeUsd, M125_BATCH_GUARDS['m125-e16']?.sizeUsd);
  assert.match(result.guard?.requirement ?? '', /refuse \$100 on the non-allowlisted 5 bps pool that clears one cent alone but fails the live floor, gas cap, \$50 cap and allowlist/);
  assert.ok(Math.abs(result.netUsd - 0.0395304730273469) < 1e-9);
  assert.ok(Math.abs(result.netBps - 3.9530473027346895) < 1e-6);
  assert.equal(result.floorOk, true, 'm321: positive net clears the zero line');
  assert.equal(result.gasCapBlocks, true);
  assert.equal(result.sizeOverCapBlocks, true);
  assert.equal(result.overCapByUsd, 50);
  assert.equal(result.allowlistBlocked, true);
  assert.equal(result.feeTierPenaltyBps, 4);
  assert.equal(result.decision, 'REFUSE');
  assert.equal(result.pass, false);
  assert.doesNotMatch(result.reasons.join('; '), /below the profit floor/);
  assert.match(result.reasons.join('; '), /above MAX_GAS_GWEI 0\.05/);
  assert.match(result.reasons.join('; '), /over MAX_TRADE_USD \$50\.00 by \$50\.00/);
  assert.match(result.reasons.join('; '), /route is not allowlisted on FlashLiquidator/);
});

test('m125 gate follows the zero line (m321): positive net clears the floor; caps still refuse', () => {
  const m124Weeth50 = mainnetCurrentFloorGate({
    ...m125Base,
    attemptId: 'm125-e03',
    sizeUsd: 50,
    quoteOutUsd: 49.94846235327932,
    bonusAfterProtocolUsd: 0.44598612487611494,
    swapFeeUsd: 0.005,
    priceImpactCostUsd: 3.205173262746498e-6,
    gasUsd: 0.07815946828347042,
    gasGwei: 0.046904219,
    slippageReserveUsd: 0.14984538705983794,
    revertReserveUsd: 0.07815946828347042,
  });
  assert.ok(Math.abs(m124Weeth50.netUsd - 0.08328094935538986) < 1e-9);
  assert.equal(m124Weeth50.floorUsd, 0);
  assert.equal(m124Weeth50.floorOk, true, 'positive net clears the zero line');
  assert.equal(m124Weeth50.gasCapOk, true);
  assert.equal(m124Weeth50.capOk, true);
  assert.equal(m124Weeth50.decision, 'PASS', 'no extra floor above zero remains to refuse this trade');
  const e03 = mainnetCurrentFloorGate({
    ...m125Base,
    attemptId: 'm125-e03',
    sizeUsd: 75,
    quoteOutUsd: 74.92826476726381,
    bonusAfterProtocolUsd: 0.6689791873141725,
    swapFeeUsd: 0.0075,
    priceImpactCostUsd: 7.1511540675936225e-6,
    slippageReserveUsd: 0.22478479430179144,
  });
  assert.equal(e03.guard?.code, 'G-E03');
  assert.ok(Math.abs(e03.netUsd - 0.01105454741067645) < 1e-9);
  assert.equal(e03.floorOk, true, 'positive net clears the zero line');
  assert.equal(e03.decision, 'REFUSE', 'gas cap and the $50 cap still refuse it');
});

test('every send path uses the attempt writer: direct, simulated and bundle', () => {
  const execute = readFileSync('src/execute.ts', 'utf8');
  const keeper = readFileSync('src/keeper.ts', 'utf8');
  assert.match(execute, /writeAttempt\(/, 'the dry-run send paths write attempts');
  assert.match(keeper, /writeAttempt\(/, 'the live send paths write attempts');
  assert.match(keeper, /path: 'bundle'/, 'the bundle path builds a bundle attempt');
  assert.match(execute, /path: 'simulated'/, 'the simulated path builds a simulated attempt');
  assert.match(execute, /path: 'direct'/, 'the direct path builds a direct attempt');
});
