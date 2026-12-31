// PURPOSE: Test file that checks arb spray streak.test for aave-keeper-base.
/**
 * Consecutive-hit streak report in the spray runner (src/arb-spray.ts).
 *
 * On a hit the runner keeps hitting the same opportunity with a fresh quote
 * every attempt and reports hits in a row, total paid across the streak, and
 * where it ended: gap closed, cap reached or the second revert. Existing stops
 * stay exactly as before. These tests pin the report and the CLI line.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  formatSprayStreak,
  runArbSpray,
  type SprayDeps,
  type SprayQuote,
  type SprayQuoteOk,
} from '../src/arb-spray.js';
import { loadPolicy, type PolicyState } from '../src/policy.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');
const POLICY = loadPolicy(join(ROOT, 'policy.json'));
const EDGE = 'ethereum:WETH/USDC|ethereum-uniswap-v3-weth-usdc-500->ethereum-uniswap-v3-weth-usdc-3000';
const NOW = 1_700_000_000_000;
const ZERO_STATE: PolicyState = {
  day: '2026-12-27',
  repaidUsdToday: 0,
  gasUsdToday: 0,
  consecutiveFailures: 0,
  raceLosses: 0,
  lastSendAt: 0,
  halted: false,
};

function quote(seq: number, overrides: Partial<SprayQuoteOk> = {}): SprayQuoteOk {
  return {
    ok: true,
    edgeId: EDGE,
    quoteId: `q${seq}`,
    block: String(1000 + seq),
    readAtMs: NOW,
    amountIn: 66_666_666_666_666_667n,
    amountInUsd: 100,
    expectedOut: 67_000_000_000_000_001n,
    expectedOutUsd: 100.5,
    netUsd: 0.5,
    gasUsd: 0.02,
    worstCaseGasUsd: 0.01,
    flashFeeBps: 5,
    ...overrides,
  };
}

type Outcome = 'success' | 'revert' | 'floor' | 'fail';

function scriptedDeps(
  script: Outcome[],
  overrides: Partial<SprayDeps> = {},
): { deps: SprayDeps; sent: SprayQuoteOk[]; quotes: string[] } {
  const sent: SprayQuoteOk[] = [];
  const quotes: string[] = [];
  let index = 0;
  const deps: SprayDeps = {
    edgeId: EDGE,
    chain: 'ethereum',
    rpcHost: 'eth.drpc.org',
    policy: POLICY,
    state: () => ZERO_STATE,
    gate: { allowed: true, dryRun: false },
    latency: { p95Ms: 10, source: 'test sweep p95 10 ms' },
    now: () => NOW,
    options: { sizeUsd: 100, burst: 100, slippageBps: 30 },
    freshQuote: async (): Promise<SprayQuote> => {
      const step = script[index];
      index += 1;
      if (step === undefined) throw new Error('test script exhausted');
      if (step === 'fail') return { ok: false, reason: 'fresh quote FAILED: quoter timeout' };
      if (step === 'floor') return quote(index, { netUsd: 0 });
      quotes.push(`q${index}`);
      return quote(index);
    },
    send: async (fresh) => {
      const step = script[index - 1];
      sent.push(fresh);
      return step === 'revert' ? 'revert' : 'success';
    },
    ...overrides,
  };
  return { deps, sent, quotes };
}

test('streak: consecutive hits with a fresh quote each attempt stop at the missed floor and report gap closed', async () => {
  const runner = scriptedDeps(['success', 'success', 'success', 'floor']);
  const result = await runArbSpray(runner.deps);
  assert.equal(result.stop, 'floor');
  assert.equal(result.attempts, 3);
  assert.equal(result.successes, 3);
  assert.equal(runner.sent.length, 3);
  assert.equal(new Set(runner.sent.map((row) => row.quoteId)).size, 3);
  assert.equal(runner.sent.every((row) => row.edgeId === EDGE), true);
  assert.equal(result.streak.active, true);
  assert.equal(result.streak.hitsInARow, 3);
  assert.equal(result.streak.hitsInStreak, 3);
  assert.equal(result.streak.currentHitsInARow, 3);
  assert.equal(result.streak.sampleCount, 3);
  assert.equal(result.streak.totalPaidUsd, 0.03);
  assert.equal(result.streak.totalQuotedGasUsd, 0.06);
  assert.equal(result.streak.endedBy, 'gap_closed');
  assert.equal(result.streak.stop, 'floor');
  const line = formatSprayStreak(result);
  assert.match(line, /hits in a row 3/);
  assert.match(line, /total paid \$0\.03 across the streak/);
  assert.match(line, /ended by gap closed \(stop floor\)/);
  assert.match(line, /read .*PST/);
  assert.match(line, /n=3/);
});

test('streak: cap reached ends the streak at the burst cap or the policy cap and reports cap reached', async () => {
  const burst = await runArbSpray(
    scriptedDeps(['success', 'success', 'success'], { options: { sizeUsd: 100, burst: 3, slippageBps: 30 } }).deps,
  );
  assert.equal(burst.stop, 'burst_limit');
  assert.equal(burst.streak.endedBy, 'cap_reached');
  assert.equal(burst.streak.hitsInARow, 3);
  assert.equal(burst.streak.totalPaidUsd, 0.03);
  assert.match(formatSprayStreak(burst), /ended by cap reached \(stop burst_limit\)/);

  const state: PolicyState = { ...ZERO_STATE, gasUsdToday: POLICY.maxDailyGasUsd - 0.006 };
  const policyCap = await runArbSpray(
    scriptedDeps(['success', 'success'], {
      state: () => state,
      options: { sizeUsd: 100, burst: 10, slippageBps: 30 },
      freshQuote: (() => {
        let seq = 0;
        return async () => {
          seq += 1;
          return quote(seq, { worstCaseGasUsd: 0.005 });
        };
      })(),
    }).deps,
  );
  assert.equal(policyCap.stop, 'cap');
  assert.equal(policyCap.streak.endedBy, 'cap_reached');
  assert.equal(policyCap.streak.hitsInARow, 1);
  assert.equal(policyCap.streak.totalPaidUsd, 0.005);
  assert.match(formatSprayStreak(policyCap), /ended by cap reached \(stop cap\)/);
});

test('streak: the second revert ends the streak and counts hits in a row plus every attempt paid', async () => {
  const runner = scriptedDeps(['success', 'success', 'revert', 'revert']);
  const result = await runArbSpray(runner.deps);
  assert.equal(result.stop, 'two_reverts');
  assert.equal(result.attempts, 4);
  assert.equal(result.streak.active, true);
  assert.equal(result.streak.hitsInARow, 2);
  assert.equal(result.streak.hitsInStreak, 2);
  assert.equal(result.streak.currentHitsInARow, 0);
  assert.equal(result.streak.sampleCount, 4);
  assert.equal(result.streak.totalPaidUsd, 0.04);
  assert.equal(result.streak.totalQuotedGasUsd, 0.08);
  assert.equal(result.streak.endedBy, 'second_revert');
  assert.equal(result.streak.stop, 'two_reverts');
  const line = formatSprayStreak(result);
  assert.match(line, /hits in a row 2/);
  assert.match(line, /total paid \$0\.04 across the streak/);
  assert.match(line, /ended by second revert \(stop two_reverts\)/);
});

test('streak: a revert before any hit leaves the streak not started with zero paid, and a later missed floor still stops', async () => {
  const runner = scriptedDeps(['revert', 'floor']);
  const result = await runArbSpray(runner.deps);
  assert.equal(result.stop, 'floor');
  assert.equal(result.attempts, 1);
  assert.equal(result.successes, 0);
  assert.equal(result.streak.active, false);
  assert.equal(result.streak.hitsInARow, 0);
  assert.equal(result.streak.hitsInStreak, 0);
  assert.equal(result.streak.sampleCount, 0);
  assert.equal(result.streak.totalPaidUsd, 0);
  assert.equal(result.streak.totalQuotedGasUsd, 0);
  assert.equal(result.streak.endedBy, 'not_started');
  assert.match(formatSprayStreak(result), /no hit, streak did not start/);
});

test('streak: a failed fresh quote after a hit stops loud, keeps the hit count and never treats the failure as zero', async () => {
  const runner = scriptedDeps(['success', 'fail']);
  const result = await runArbSpray(runner.deps);
  assert.equal(result.stop, 'quote_failed');
  assert.match(result.detail, /fresh quote FAILED: quoter timeout/);
  assert.equal(result.attempts, 1);
  assert.equal(result.streak.active, true);
  assert.equal(result.streak.hitsInARow, 1);
  assert.equal(result.streak.sampleCount, 1);
  assert.equal(result.streak.totalPaidUsd, 0.01);
  assert.equal(result.streak.endedBy, 'other');
  assert.match(formatSprayStreak(result), /ended on quote_failed/);
});

test('streak report and CLI wiring carry source, California read time, sample count and print the streak line', async () => {
  const runner = scriptedDeps(['success', 'success', 'floor']);
  const result = await runArbSpray(runner.deps);
  assert.match(result.streak.source, /src\/arb-spray\.ts/);
  assert.equal(result.streak.readAtUtc, result.atUtc);
  assert.equal(result.streak.readAtLosAngeles, result.atLosAngeles);
  assert.equal(result.streak.sampleCount, 2);
  assert.match(result.streak.totalPaidBasis, /worst-case gas plus L1/);
  const line = formatSprayStreak(result);
  assert.match(line, /source arb spray runner fresh quotes/);
  assert.match(line, new RegExp(result.streak.readAtLosAngeles.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(line, /n=2/);
  const script = read('scripts/arb-spray.ts');
  assert.match(script, /formatSprayStreak/);
  assert.match(script, /console\.log\(formatSprayStreak\(result\)\)/);
});
