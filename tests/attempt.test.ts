import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  attemptOutcome,
  buildAttemptContext,
  writeAttempt,
  type AttemptInput,
  type AttemptRecord,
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

test('every send path uses the attempt writer: direct, simulated and bundle', () => {
  const execute = readFileSync('src/execute.ts', 'utf8');
  const keeper = readFileSync('src/keeper.ts', 'utf8');
  assert.match(execute, /writeAttempt\(/, 'the dry-run send paths write attempts');
  assert.match(keeper, /writeAttempt\(/, 'the live send paths write attempts');
  assert.match(keeper, /path: 'bundle'/, 'the bundle path builds a bundle attempt');
  assert.match(execute, /path: 'simulated'/, 'the simulated path builds a simulated attempt');
  assert.match(execute, /path: 'direct'/, 'the direct path builds a direct attempt');
});
