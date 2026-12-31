// PURPOSE: Test file that checks replay loop.test for aave-keeper-base.
/**
 * Continuous replay loop: repeat the winning trade while it still pays.
 *
 * Every stop condition has its own test: the policy floor (zero line),
 * each cap (trade, gas, daily gas, daily repay), the operator reserve,
 * two reverts in a row, a failed quote, a stale/reused quote, a changed chain,
 * venue, route or size, and the hard attempt limit. The loop must use a fresh
 * quote on every pass, record every attempt, and never send after two reverts.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Address } from 'viem';
import type { FeeBid } from '../src/gas-bid.js';
import type { Opportunity } from '../src/market.js';
import type { Policy, PolicyState } from '../src/policy.js';
import { hotRoute, REPLAY_BACKOFF_MS, type HotRoute } from '../src/replay.js';
import {
  replayStopReasonFromGate,
  replayStopReasonFromPolicy,
  replayStopReasonFromRefusal,
  replayStopReasonFromVerdict,
  runReplayLoop,
  type FreshReplayQuote,
  type ReplayAttemptResult,
  type ReplayLoopAttempt,
  type ReplayLoopDeps,
  type ReplayLoopQuote,
  type ReplayStopRecord,
} from '../src/replay-loop.js';
import { writeAttempt } from '../src/attempts.js';

const USER = '0x00000000000000000000000000000000000000a1' as Address;
const DEBT = '0x00000000000000000000000000000000000000b1' as Address;
const COLLATERAL = '0x00000000000000000000000000000000000000c1' as Address;
const NOW = Date.parse('2026-12-18T04:03:00.000Z');

function policy(overrides: Partial<Policy> = {}): Policy {
  return {
    version: 2,
    maxDebtToCoverUsd: 2500,
    maxDailyRepayUsd: 10_000,
    maxDailyGasUsd: 100,
    minProfitOverGasUsd: 0,
    maxGasPriceGwei: 50,
    maxPriorityFeeGwei: 1.5,
    maxHealthFactor: 1.0,
    minHealthFactor: 0.5,
    maxSlippageBps: 100,
    minBonusBps: 300,
    maxGasUsd: 25,
    tipShareBps: 2000,
    maxTipShareBps: 8000,
    tipEscalationStepBps: 2000,
    maxFlashFeeBps: 10,
    requirePayoutVerification: true,
    blockSanctionedBorrowers: true,
    maxConsecutiveFailures: 3,
    cooldownMs: 1000,
    allowedDebtAssets: [],
    allowedCollateralAssets: [],
    requireFlashFunding: true,
    requireOperatorSeparation: true,
    maxSliceWethUnits: 4000,
    maxSliceWeethUnits: 2000,
    maxSliceDefaultUnits: 1000000,
    bundleAboveNetUsd: 1000,
    ...overrides,
  };
}

const freshState = (overrides: Partial<PolicyState> = {}): PolicyState => ({
  day: '2026-12-17',
  repaidUsdToday: 0,
  gasUsdToday: 0,
  consecutiveFailures: 0,
  raceLosses: 0,
  lastSendAt: 0,
  halted: false,
  ...overrides,
});

const SIZE = '500000000';

function route(overrides: Partial<HotRoute> = {}): HotRoute {
  return {
    ...hotRoute(
      {
        user: USER,
        debtAsset: DEBT,
        collateralAsset: COLLATERAL,
        debtSymbol: 'USDC',
        collateralSymbol: 'WETH',
        netUsd: 40,
        chainId: 1,
        venue: 'Balancer',
        size: SIZE,
      },
      NOW,
    ),
    ...overrides,
  };
}

function opp(overrides: Partial<Opportunity> = {}): Opportunity {
  return {
    user: USER,
    healthFactor: 0.98,
    debtAsset: { symbol: 'USDC', address: DEBT },
    collateralAsset: { symbol: 'WETH', address: COLLATERAL },
    debtToCover: BigInt(SIZE),
    debtToCoverUsd: 500,
    bonusBps: 500,
    grossBonusUsd: 25,
    gasUsd: 1,
    slippageUsd: 2,
    netUsd: 40,
    walletBalance: 0n,
    affordable: true,
    loanSource: 'Balancer',
    ...overrides,
  };
}

function bid(overrides: Partial<FeeBid> = {}): FeeBid {
  return {
    maxFeePerGas: 10n,
    maxPriorityFeePerGas: 1n,
    worstCaseGasUsd: 5,
    worstCaseNetUsd: 35,
    ethUsd: 3000,
    ...overrides,
  };
}

interface QuoteOverrides {
  id?: string;
  readAt?: string;
  chainId?: number;
  routeKey?: string;
  venue?: string;
  size?: string;
  debtUsd?: number;
  netUsd?: number;
  worstCaseGasUsd?: number;
  operatorBalanceWei?: bigint;
  gasCostWei?: bigint;
  reserveWei?: bigint;
}

function quote(
  loop: number,
  overrides: QuoteOverrides = {},
): ReplayLoopQuote {
  const r = route();
  const netUsd = overrides.netUsd ?? 40;
  const debtUsd = overrides.debtUsd ?? 500;
  return {
    id: overrides.id ?? `q-${loop}`,
    readAt: overrides.readAt ?? new Date(NOW + loop * 1000).toISOString(),
    chainId: overrides.chainId ?? 1,
    routeKey: overrides.routeKey ?? r.key,
    venue: overrides.venue ?? 'Balancer',
    size: overrides.size ?? SIZE,
    debtUsd,
    netUsd,
    worstCaseGasUsd: overrides.worstCaseGasUsd ?? 5,
    operatorBalanceWei: overrides.operatorBalanceWei ?? 10_000_000_000_000_000_000n,
    gasCostWei: overrides.gasCostWei ?? 1n,
    reserveWei: overrides.reserveWei ?? 1n,
    opp: opp({ netUsd, debtToCoverUsd: debtUsd }),
    bid: bid(),
  };
}

function makeDeps(
  fresh: (loop: number) => Promise<FreshReplayQuote> | FreshReplayQuote,
  send: (q: ReplayLoopQuote) => Promise<ReplayAttemptResult> | ReplayAttemptResult,
  overrides: Partial<ReplayLoopDeps> = {},
): {
  deps: ReplayLoopDeps;
  stops: ReplayStopRecord[];
  attempts: ReplayLoopAttempt[];
  quoteCalls: number[];
  sends: ReplayLoopQuote[];
  waits: number[];
} {
  const stops: ReplayStopRecord[] = [];
  const attempts: ReplayLoopAttempt[] = [];
  const quoteCalls: number[] = [];
  const sends: ReplayLoopQuote[] = [];
  const waits: number[] = [];
  let loop = 0;
  const deps: ReplayLoopDeps = {
    route: route(),
    policy: policy(),
    state: () => freshState(),
    freshQuote: async () => {
      loop += 1;
      quoteCalls.push(loop);
      return fresh(loop);
    },
    send: async (q) => {
      sends.push(q);
      return send(q);
    },
    wait: async (ms) => {
      waits.push(ms);
    },
    onStop: (record) => stops.push(record),
    onAttempt: (attempt) => attempts.push(attempt),
    now: () => NOW,
    ...overrides,
  };
  return { deps, stops, attempts, quoteCalls, sends, waits };
}

test('the loop repeats while profitable with a fresh quote every pass and records every attempt', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'replay-loop-'));
  try {
    const file = join(dir, 'attempts.jsonl');
    const auditEvents: Record<string, unknown>[] = [];
    const { deps, stops, attempts, quoteCalls, sends } = makeDeps(
      (loop) =>
        loop <= 3
          ? { ok: true, quote: quote(loop, { netUsd: 40 }) }
          : // net at or below zero: below the zero line.
            { ok: true, quote: quote(loop, { netUsd: 0, worstCaseGasUsd: 0 }) },
      () => ({ kind: 'success', netUsd: 35, txHash: '0xabc' }),
      {
        policy: policy({ minProfitOverGasUsd: 0 }),
        onAttempt: (attempt) => {
          attempts.push(attempt);
          writeAttempt(
            {
              path: 'simulated',
              route: 'WETH->USDC',
              chain: attempt.route.chainId,
              size: attempt.route.size,
              block: attempt.loop,
              quoteTime: attempt.quote.readAt,
              entryAmount: '500.00',
              exitAmount: '520.00',
              priceImpactBps: 10,
              swapFeeUsd: 0.1,
              flashFeeUsd: 0.1,
              gasUsd: 5,
              l1FeeUsd: 0,
              netUsd: attempt.result.netUsd ?? -1,
              id: attempt.quote.id,
            },
            { file, audit: (event) => auditEvents.push(event), now: new Date(attempt.atUtc) },
          );
        },
      },
    );

    const stop = await runReplayLoop(deps);
    assert.equal(sends.length, 3, 'the profitable route repeats three times');
    assert.equal(quoteCalls.length, 4, 'a fourth fresh quote is read before the stop');
    assert.deepEqual(
      sends.map((q) => q.id),
      ['q-1', 'q-2', 'q-3'],
    );
    assert.equal(new Set(sends.map((q) => q.id)).size, 3, 'every loop uses a different quote');
    assert.equal(attempts.length, 3, 'every attempted send has an attempt record callback');
    assert.equal(stop.reason, 'policy_floor');
    assert.equal(stops.length, 1, 'one stop record with the final reason');
    assert.equal(stops[0]?.loop, 4);
    assert.equal(stops[0]?.route.attempts, 3);
    assert.equal(stops[0]?.atUtc, '2026-12-18T04:03:00.000Z');
    assert.equal(stops[0]?.atLosAngeles, '2026-12-17 08:03 PM PST');

    const lines = readFileSync(file, 'utf8').trim().split('\n');
    assert.equal(lines.length, 3, 'one attempt record for each of the three sends');
    const records = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    assert.deepEqual(
      records.map((r) => r.id),
      ['q-1', 'q-2', 'q-3'],
    );
    for (const record of records) {
      assert.equal(record.outcome, 'SUCCESS');
      assert.match(String(record.recordedAt), /^2026-12-18T04:03:00\.000Z$/);
      assert.equal(record.recordedAtLosAngeles, '2026-12-17 08:03 PM PST');
      assert.match(String(record.quoteTimeLosAngeles), /^2026-12-17 08:03 PM PST$/);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the loop stops at the policy floor before a send', async () => {
  const { deps, stops, sends, quoteCalls } = makeDeps(
    () => ({ ok: true, quote: quote(1, { netUsd: 0 }) }),
    () => ({ kind: 'success', netUsd: 1 }),
  );
  const stop = await runReplayLoop(deps);
  assert.equal(stop.reason, 'policy_floor');
  assert.equal(sends.length, 0);
  assert.equal(quoteCalls.length, 1);
  assert.equal(stops[0]?.reason, 'policy_floor');
});

test('m324: the loop no longer stops at 30 bps; a quote above zero replays', async () => {
  const { deps, sends } = makeDeps(
    () => ({ ok: true, quote: quote(1, { netUsd: 1.2, worstCaseGasUsd: 0 }) }),
    () => ({ kind: 'success', netUsd: 1 }),
    { policy: policy({ minProfitOverGasUsd: 0 }), maxAttempts: 1 },
  );
  const stop = await runReplayLoop(deps);
  assert.equal(sends.length, 1);
  assert.equal(stop.reason, 'attempt_limit');
});

test('the loop stops when net profit is zero or below', async () => {
  const { deps, stops, sends } = makeDeps(
    () => ({ ok: true, quote: quote(1, { netUsd: 0, worstCaseGasUsd: 0 }) }),
    () => ({ kind: 'success', netUsd: 1 }),
    { policy: policy({ minProfitOverGasUsd: 0 }) },
  );
  const stop = await runReplayLoop(deps);
  assert.equal(stop.reason, 'policy_floor');
  assert.equal(sends.length, 0);
  assert.match(stops[0]?.detail ?? '', /0\.00 USD is zero or below/);
});

test('the loop stops when the trade cap, gas cap, daily gas cap or daily repay cap is hit', async () => {
  const cases: {
    name: string;
    expected: ReplayStopRecord['reason'];
    quoteOverrides: QuoteOverrides;
    stateOverrides?: Partial<PolicyState>;
  }[] = [
    {
      name: 'trade cap',
      expected: 'trade_cap',
      quoteOverrides: { debtUsd: 2600, netUsd: 200 },
    },
    {
      name: 'gas cap',
      expected: 'gas_cap',
      quoteOverrides: { worstCaseGasUsd: 25.01 },
    },
    {
      name: 'daily gas cap',
      expected: 'daily_gas_cap',
      quoteOverrides: {},
      stateOverrides: { gasUsdToday: 98 },
    },
    {
      name: 'daily repay cap',
      expected: 'daily_repay_cap',
      quoteOverrides: {},
      stateOverrides: { repaidUsdToday: 9800 },
    },
  ];
  for (const c of cases) {
    const { deps, sends } = makeDeps(
      () => ({ ok: true, quote: quote(1, c.quoteOverrides) }),
      () => ({ kind: 'success', netUsd: 35 }),
      { state: () => freshState(c.stateOverrides) },
    );
    const stop = await runReplayLoop(deps);
    assert.equal(stop.reason, c.expected, c.name);
    assert.equal(sends.length, 0, `${c.name} stops before a send`);
  }
});

test('the loop stops on the operator reserve before a send', async () => {
  const { deps, sends } = makeDeps(
    () => ({
      ok: true,
      quote: quote(1, { operatorBalanceWei: 100n, gasCostWei: 40n, reserveWei: 70n }),
    }),
    () => ({ kind: 'success', netUsd: 35 }),
  );
  const stop = await runReplayLoop(deps);
  assert.equal(stop.reason, 'reserve');
  assert.equal(sends.length, 0);
});

test('two reverts in a row stop the loop and it never sends a third time', async () => {
  const { deps, attempts, sends, quoteCalls, waits, stops } = makeDeps(
    (loop) => ({ ok: true, quote: quote(loop) }),
    () => ({ kind: 'revert', reason: 'reverted in block 12' }),
  );
  const stop = await runReplayLoop(deps);
  assert.equal(stop.reason, 'two_reverts');
  assert.equal(sends.length, 2, 'only the first and second attempts are sent');
  assert.equal(quoteCalls.length, 2, 'no third quote is requested');
  assert.equal(attempts.length, 2);
  assert.deepEqual(waits, [REPLAY_BACKOFF_MS], 'one revert waits once before the second try');
  assert.equal(stops.length, 1);
  assert.equal(stop.route.reverts, 2);
  assert.equal(stop.route.attempts, 2);
});

test('a success resets the consecutive revert count so two non-adjacent reverts do not stop the loop', async () => {
  const results: ReplayAttemptResult[] = [
    { kind: 'revert' },
    { kind: 'success', netUsd: 35 },
    { kind: 'revert' },
    { kind: 'success', netUsd: 35 },
  ];
  let sent = 0;
  const { deps, sends, stops } = makeDeps(
    (loop) =>
      loop <= 4
        ? { ok: true, quote: quote(loop) }
        : { ok: true, quote: quote(loop, { netUsd: 0, worstCaseGasUsd: 0 }) },
    () => results[sent++] ?? { kind: 'success', netUsd: 35 },
    { policy: policy({ minProfitOverGasUsd: 0 }) },
  );
  const stop = await runReplayLoop(deps);
  assert.equal(sends.length, 4, 'both non-adjacent reverts were retried after a success');
  assert.equal(stop.reason, 'policy_floor');
  assert.equal(stops.length, 1);
  assert.equal(stop.route.reverts, 0, 'the last win reset the streak');
});

test('a failed fresh quote stops the loop without sending', async () => {
  const { deps, sends } = makeDeps(
    () => ({ ok: false, reason: 'the reserve read failed' }),
    () => ({ kind: 'success', netUsd: 35 }),
  );
  const stop = await runReplayLoop(deps);
  assert.equal(stop.reason, 'quote_failed');
  assert.match(stop.detail, /reserve read failed/);
  assert.equal(sends.length, 0);
});

test('a reused quote id or an older read time stops the loop as a stale quote', async () => {
  const sameId = makeDeps(
    (loop) =>
      loop === 1
        ? { ok: true, quote: quote(1, { id: 'q-dup' }) }
        : { ok: true, quote: quote(2, { id: 'q-dup', readAt: new Date(NOW + 2000).toISOString() }) },
    () => ({ kind: 'success', netUsd: 35 }),
  );
  const stopSame = await runReplayLoop(sameId.deps);
  assert.equal(stopSame.reason, 'stale_quote');
  assert.equal(sameId.sends.length, 1);
  assert.equal(sameId.quoteCalls.length, 2, 'no further quote after a reused id');

  const older = makeDeps(
    (loop) =>
      loop === 1
        ? { ok: true, quote: quote(1, { readAt: new Date(NOW + 5000).toISOString() }) }
        : { ok: true, quote: quote(2, { id: 'q-fresh-id', readAt: new Date(NOW + 4000).toISOString() }) },
    () => ({ kind: 'success', netUsd: 35 }),
  );
  const stopOlder = await runReplayLoop(older.deps);
  assert.equal(stopOlder.reason, 'stale_quote');
  assert.equal(older.sends.length, 1);
});

test('the loop stops when the fresh quote changes chain, route, venue or size', async () => {
  const cases: {
    overrides: QuoteOverrides;
    expected: ReplayStopRecord['reason'];
  }[] = [
    { overrides: { chainId: 8453 }, expected: 'chain_changed' },
    { overrides: { routeKey: 'other-route' }, expected: 'route_changed' },
    { overrides: { venue: 'Morpho' }, expected: 'venue_changed' },
    { overrides: { size: '999' }, expected: 'size_changed' },
  ];
  for (const c of cases) {
    const { deps, sends } = makeDeps(
      () => ({ ok: true, quote: quote(1, c.overrides) }),
      () => ({ kind: 'success', netUsd: 35 }),
    );
    const stop = await runReplayLoop(deps);
    assert.equal(stop.reason, c.expected);
    assert.equal(sends.length, 0, `${c.expected} stops before a send`);
  }
});

test('a success with zero net or a failed send stops the loop as attempt_failed', async () => {
  const zero = makeDeps(
    () => ({ ok: true, quote: quote(1) }),
    () => ({ kind: 'success', netUsd: 0 }),
  );
  assert.equal((await runReplayLoop(zero.deps)).reason, 'attempt_failed');
  assert.equal(zero.sends.length, 1);

  const failed = makeDeps(
    () => ({ ok: true, quote: quote(1) }),
    () => ({ kind: 'failed', reason: 'simulation lost the race' }),
  );
  const stop = await runReplayLoop(failed.deps);
  assert.equal(stop.reason, 'attempt_failed');
  assert.match(stop.detail, /lost the race/);
});

test('the loop stops at the attempt hard limit instead of sending forever', async () => {
  const { deps, sends, stops } = makeDeps(
    (loop) => ({ ok: true, quote: quote(loop) }),
    () => ({ kind: 'success', netUsd: 35 }),
    { maxAttempts: 2 },
  );
  const stop = await runReplayLoop(deps);
  assert.equal(stop.reason, 'attempt_limit');
  assert.equal(sends.length, 2);
  assert.equal(stops.length, 1);
  assert.equal(stop.route.attempts, 2);
});

test('every stop record carries UTC and the same Los Angeles time', async () => {
  const { deps, stops } = makeDeps(
    () => ({ ok: true, quote: quote(1, { netUsd: 0.5 }) }),
    () => ({ kind: 'success', netUsd: 1 }),
  );
  const stop = await runReplayLoop(deps);
  assert.equal(stop.atUtc, '2026-12-18T04:03:00.000Z');
  assert.equal(stop.atLosAngeles, '2026-12-17 08:03 PM PST');
  assert.equal(stops[0]?.atUtc, stop.atUtc);
  assert.equal(stops[0]?.atLosAngeles, stop.atLosAngeles);
});

test('stop reason mapping names each floor, cap, reserve and revert rule', () => {
  assert.equal(replayStopReasonFromVerdict('floor', 'below policy'), 'policy_floor');
  assert.equal(replayStopReasonFromVerdict('cap', 'above maxDebtToCoverUsd 2500'), 'trade_cap');
  assert.equal(replayStopReasonFromVerdict('cap', 'above maxGasUsd 25'), 'gas_cap');
  assert.equal(replayStopReasonFromVerdict('cap', 'daily gas budget maxDailyGasUsd'), 'daily_gas_cap');
  assert.equal(replayStopReasonFromVerdict('cap', 'daily repayment maxDailyRepayUsd'), 'daily_repay_cap');
  assert.equal(replayStopReasonFromVerdict('cap', 'something else'), 'cap');
  assert.equal(replayStopReasonFromVerdict('reserve', 'short reserve'), 'reserve');
  assert.equal(replayStopReasonFromVerdict('revertedTwice', 'two reverts'), 'two_reverts');
  assert.equal(replayStopReasonFromVerdict('attemptLimit', 'limit'), 'attempt_limit');
  assert.equal(replayStopReasonFromVerdict('staleQuote', 'reused'), 'stale_quote');
  assert.equal(replayStopReasonFromVerdict('mystery', 'unknown'), 'quote_failed');

  assert.equal(replayStopReasonFromRefusal('maxDebtToCoverUsd', 'x'), 'trade_cap');
  assert.equal(replayStopReasonFromRefusal('maxGasUsd', 'x'), 'gas_cap');
  assert.equal(replayStopReasonFromRefusal('maxDailyGasUsd', 'x'), 'daily_gas_cap');
  assert.equal(replayStopReasonFromRefusal('maxDailyRepayUsd', 'x'), 'daily_repay_cap');
  assert.equal(replayStopReasonFromRefusal('minNetProfitUsd', 'x'), 'policy_floor');
  assert.equal(replayStopReasonFromRefusal('profitFloor', 'x'), 'policy_floor');
  assert.equal(
    replayStopReasonFromRefusal('feeBudget', 'operator balance 1 wei leaves no gas headroom above the 2 wei reserve'),
    'reserve',
  );
  assert.equal(replayStopReasonFromRefusal('feeBudget', 'below minNetProfitUsd 5'), 'policy_floor');
  assert.equal(replayStopReasonFromRefusal('feeCapBelowBaseFee', 'base fee'), 'quote_failed');

  assert.equal(replayStopReasonFromPolicy('maxDebtToCoverUsd', 'x'), 'trade_cap');
  assert.equal(replayStopReasonFromPolicy('maxGasUsd', 'x'), 'gas_cap');
  assert.equal(replayStopReasonFromPolicy('maxDailyGasUsd', 'x'), 'daily_gas_cap');
  assert.equal(replayStopReasonFromPolicy('maxDailyRepayUsd', 'x'), 'daily_repay_cap');
  assert.equal(replayStopReasonFromPolicy('minNetProfitUsd', 'x'), 'policy_floor');
  assert.equal(replayStopReasonFromPolicy('gas_unavailable', 'x'), 'quote_failed');
  assert.equal(replayStopReasonFromPolicy('cooldownMs', 'wait'), 'policy_gate');

  assert.equal(replayStopReasonFromGate('send_failed', 'x'), 'attempt_failed');
  assert.equal(replayStopReasonFromGate('maxGasPriceGwei', 'too high'), 'policy_gate');
  assert.equal(replayStopReasonFromGate('feeBudget', 'operator reserve short'), 'reserve');
  assert.equal(replayStopReasonFromGate('profitFloor', 'no profit'), 'policy_floor');
});

test('the loop counts consecutive hits back to back, resets the streak on a revert and stops when the profit floor is missed', async () => {
  const results: ReplayAttemptResult[] = [
    { kind: 'success', netUsd: 35 },
    { kind: 'success', netUsd: 34 },
    { kind: 'revert', reason: 'reverted once' },
    { kind: 'success', netUsd: 33 },
    { kind: 'success', netUsd: 32 },
  ];
  let sent = 0;
  const { deps, attempts, sends } = makeDeps(
    (loop) =>
      loop <= 5
        ? { ok: true, quote: quote(loop) }
        : { ok: true, quote: quote(loop, { netUsd: 0, worstCaseGasUsd: 0 }) },
    () => results[sent++] ?? { kind: 'success', netUsd: 30 },
    { policy: policy({ minProfitOverGasUsd: 0 }), maxAttempts: 10 },
  );
  const stop = await runReplayLoop(deps);
  assert.equal(stop.reason, 'policy_floor');
  assert.equal(sends.length, 5);
  assert.equal(attempts.length, 5);
  assert.deepEqual(attempts.map((attempt) => attempt.consecutiveHits), [1, 2, 0, 1, 2]);
  assert.deepEqual(attempts.map((attempt) => attempt.totalHits), [1, 2, 2, 3, 4]);
  assert.equal(stop.consecutiveHits, 2);
  assert.equal(stop.totalHits, 4);

  const twice = makeDeps(
    (loop) => ({ ok: true, quote: quote(loop) }),
    () => ({ kind: 'revert', reason: 'reverted' }),
  );
  const revertStop = await runReplayLoop(twice.deps);
  assert.equal(revertStop.reason, 'two_reverts');
  assert.equal(revertStop.consecutiveHits, 0);
  assert.equal(revertStop.totalHits, 0);
  assert.deepEqual(twice.attempts.map((attempt) => attempt.consecutiveHits), [0, 0]);

  const capped = makeDeps(
    (loop) => ({ ok: true, quote: quote(loop) }),
    () => ({ kind: 'success', netUsd: 35 }),
    { maxAttempts: 2 },
  );
  const capStop = await runReplayLoop(capped.deps);
  assert.equal(capStop.reason, 'attempt_limit');
  assert.equal(capStop.consecutiveHits, 2);
  assert.equal(capStop.totalHits, 2);
});
