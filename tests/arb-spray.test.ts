// PURPOSE: Test file that checks arb spray.test for aave-keeper-base.
/**
 * Rapid small flash-loan spray runner policies (src/arb-spray.ts).
 *
 * Each rule has its own test so a broken guard turns one named test red:
 * defaults and bounds, fresh quote for every attempt, zero-line floor, shared
 * policy caps, the send gate (dry run by default), two reverts in a row with a
 * success reset, the ordering position check from the committed latency sweep,
 * and the per-leg minOut floor in the route builder. The last test pins the CLI
 * wiring so the live command cannot skip the gate, the signer check or the
 * private mainnet write path.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { ARB_EXECUTABLE_PAIRS, type ArbExecutablePair } from '../src/arbitrage.js';
import {
  buildSprayRoute,
  ceilFlashFeeRaw,
  ETHEREUM_BLOCK_MS,
  formatSprayAttempt,
  measuredP95FromSweep,
  runArbSpray,
  sprayAttemptRecord,
  SPRAY_DEFAULT_BURST,
  SPRAY_DEFAULT_SIZE_USD,
  SPRAY_MAX_BURST,
  sprayOptions,
  sprayPositionVerdict,
  type HostLatencySweep,
  type SprayDeps,
  type SprayQuote,
  type SprayQuoteOk,
} from '../src/arb-spray.js';
import { loadPolicy, type PolicyState } from '../src/policy.js';
import { SIGN_BUDGET_MS } from '../src/rounds.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');
const POLICY = loadPolicy(join(ROOT, 'policy.json'));
const PAIR = ARB_EXECUTABLE_PAIRS[0] as ArbExecutablePair;
const EDGE = 'ethereum:WETH/USDC|ethereum-uniswap-v3-weth-usdc-500->ethereum-uniswap-v3-weth-usdc-3000';
const ETH_NOW = 1_700_000_000_000;
const BASE_NOW = 2_000 * 1000; // aligned start of a Base 2,000 ms block
const ARB_NOW = 125 * 1000; // aligned start of an Arbitrum 125 ms round
const ZERO_STATE: PolicyState = {
  day: '2026-12-27',
  repaidUsdToday: 0,
  gasUsdToday: 0,
  consecutiveFailures: 0,
  raceLosses: 0,
  lastSendAt: 0,
  halted: false,
};

function profitableQuote(seq: number, overrides: Partial<SprayQuoteOk> = {}, nowMs = ETH_NOW): SprayQuoteOk {
  return {
    ok: true,
    edgeId: EDGE,
    quoteId: `q${seq}`,
    block: String(1000 + seq),
    readAtMs: nowMs,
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

interface Counter {
  quotes: number;
  sends: number;
}

function deps(
  counter: Counter,
  overrides: Partial<SprayDeps> = {},
  quoteOverrides: Partial<SprayQuoteOk> = {},
  nowMs = ETH_NOW,
): SprayDeps {
  return {
    edgeId: EDGE,
    chain: 'ethereum',
    rpcHost: 'eth.drpc.org',
    policy: POLICY,
    state: () => ZERO_STATE,
    gate: { allowed: false, dryRun: true, reason: 'DRY_RUN is true (the default)' },
    latency: { p95Ms: 10, source: 'test sweep p95 10 ms' },
    now: () => nowMs,
    freshQuote: async () => {
      counter.quotes += 1;
      return profitableQuote(counter.quotes, { ...quoteOverrides, readAtMs: nowMs }, nowMs);
    },
    send: async () => {
      counter.sends += 1;
      return 'success';
    },
    ...overrides,
  };
}

test('options: defaults are $100 and a 100 attempt burst; invalid values refuse by name', () => {
  const parsed = sprayOptions();
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.options.sizeUsd, SPRAY_DEFAULT_SIZE_USD);
  assert.equal(parsed.options.burst, SPRAY_DEFAULT_BURST);
  assert.equal(parsed.options.burst, SPRAY_MAX_BURST);
  assert.equal(parsed.options.burst, 100);
  assert.equal(parsed.options.slippageBps, 30);
  assert.equal(sprayOptions({ burst: 0 }).ok, false);
  assert.equal(sprayOptions({ burst: 101 }).ok, false);
  assert.equal(sprayOptions({ burst: 1.5 }).ok, false);
  assert.equal(sprayOptions({ sizeUsd: 0 }).ok, false);
  assert.equal(sprayOptions({ sizeUsd: Number.NaN }).ok, false);
  assert.equal(sprayOptions({ slippageBps: -1 }).ok, false);
  assert.equal(sprayOptions({ slippageBps: 101 }).ok, false);
  assert.equal(sprayOptions({ deadlineSeconds: 0 }).ok, false);
});

test('floor: a fresh quote below the zero line stops before the send gate and before any send', async () => {
  const counter: Counter = { quotes: 0, sends: 0 };
  const result = await runArbSpray(
    deps(
      counter,
      { gate: { allowed: true, dryRun: false } },
      { netUsd: 0, gasUsd: 0.02, worstCaseGasUsd: 0.01 },
    ),
  );
  assert.equal(result.stop, 'floor');
  assert.equal(result.attempts, 0);
  assert.equal(result.quotes, 1);
  assert.equal(counter.sends, 0);
  assert.match(result.detail, /below the floor/);
});

test('burst cap: after a success the spray repeats the same edge with a fresh quote until the 100 cap', async () => {
  const counter: Counter = { quotes: 0, sends: 0 };
  const result = await runArbSpray(deps(counter, { gate: { allowed: true, dryRun: false } }));
  assert.equal(result.stop, 'burst_limit');
  assert.equal(result.attempts, 100);
  assert.equal(result.successes, 100);
  assert.equal(result.quotes, 100);
  assert.equal(counter.sends, 100);
  assert.equal(result.trail.length, 100);
  assert.equal(new Set(result.trail.map((row) => row.quoteId)).size, 100);
});

test('burst cap honours a smaller configured burst and stops exactly there', async () => {
  const counter: Counter = { quotes: 0, sends: 0 };
  const result = await runArbSpray(
    deps(counter, { gate: { allowed: true, dryRun: false }, options: { sizeUsd: 100, burst: 3, slippageBps: 30 } }),
  );
  assert.equal(result.stop, 'burst_limit');
  assert.equal(result.attempts, 3);
  assert.equal(counter.sends, 3);
  assert.match(result.detail, /3 attempt cap/);
});

test('policy caps: daily gas cap stops before the second send and counts the first attempt gas', async () => {
  const counter: Counter = { quotes: 0, sends: 0 };
  const remaining = 0.006;
  const state: PolicyState = { ...ZERO_STATE, gasUsdToday: POLICY.maxDailyGasUsd - remaining };
  const result = await runArbSpray(
    deps(
      counter,
      { gate: { allowed: true, dryRun: false }, state: () => state },
      { worstCaseGasUsd: 0.005 },
    ),
  );
  assert.equal(result.stop, 'cap');
  assert.equal(result.attempts, 1);
  assert.equal(counter.sends, 1);
  assert.match(result.detail, /maxDailyGasUsd/);
});

test('policy caps: per-trade debt cap stops before any send', async () => {
  const counter: Counter = { quotes: 0, sends: 0 };
  const result = await runArbSpray(
    deps(counter, {
      gate: { allowed: true, dryRun: false },
      policy: { ...POLICY, maxDebtToCoverUsd: 50 },
    }),
  );
  assert.equal(result.stop, 'cap');
  assert.equal(result.attempts, 0);
  assert.equal(counter.sends, 0);
  assert.match(result.detail, /maxDebtToCoverUsd/);
});

test('send gate: DRY_RUN=true (the default) stops at the signing gate with no send', async () => {
  const counter: Counter = { quotes: 0, sends: 0 };
  const result = await runArbSpray(deps(counter));
  assert.equal(result.stop, 'send_blocked');
  assert.equal(result.attempts, 0);
  assert.equal(counter.sends, 0);
  assert.equal(counter.quotes, 1);
  assert.match(result.detail, /DRY_RUN is true/);
});

test('send gate: gate passed without --confirm refuses the send', async () => {
  const counter: Counter = { quotes: 0, sends: 0 };
  const result = await runArbSpray(
    deps(counter, { gate: { allowed: false, dryRun: false, reason: 'every send needs --confirm' } }),
  );
  assert.equal(result.stop, 'send_blocked');
  assert.equal(counter.sends, 0);
  assert.match(result.detail, /--confirm/);
});

test('fresh quote: a repeated quote id is stale and stops after one sent attempt', async () => {
  const counter: Counter = { quotes: 0, sends: 0 };
  const result = await runArbSpray(
    deps(counter, {
      gate: { allowed: true, dryRun: false },
      freshQuote: async () => {
        counter.quotes += 1;
        return profitableQuote(1, {}, ETH_NOW);
      },
    }),
  );
  assert.equal(result.stop, 'stale_quote');
  assert.equal(result.attempts, 1);
  assert.equal(result.quotes, 2);
  assert.equal(counter.sends, 1);
  assert.match(result.detail, /repeated quote id q1/);
});

test('fresh quote: an aged quote is stale and is never sent', async () => {
  const counter: Counter = { quotes: 0, sends: 0 };
  let clock = ETH_NOW;
  const result = await runArbSpray(
    deps(counter, {
      gate: { allowed: true, dryRun: false },
      now: () => clock,
      freshQuote: async () => {
        counter.quotes += 1;
        clock = ETH_NOW + 4_001;
        return profitableQuote(1, { readAtMs: ETH_NOW }, ETH_NOW);
      },
    }),
  );
  assert.equal(result.stop, 'stale_quote');
  assert.equal(counter.sends, 0);
  assert.equal(result.attempts, 0);
  assert.match(result.detail, /age 4001 ms/);
});

test('fresh quote: a quote for another edge is refused as edge_changed', async () => {
  const counter: Counter = { quotes: 0, sends: 0 };
  const result = await runArbSpray(
    deps(counter, { gate: { allowed: true, dryRun: false } }, { edgeId: 'base:WETH/USDC|other' }),
  );
  assert.equal(result.stop, 'edge_changed');
  assert.equal(counter.sends, 0);
  assert.match(result.detail, /not the detected edge/);
});

test('fresh quote: a failed quote stops loud and is never treated as zero', async () => {
  const counter: Counter = { quotes: 0, sends: 0 };
  const failed: SprayQuote = { ok: false, reason: 'quoter reverted: no liquidity' };
  const result = await runArbSpray(
    deps(counter, {
      gate: { allowed: true, dryRun: false },
      freshQuote: async () => {
        counter.quotes += 1;
        return failed;
      },
    }),
  );
  assert.equal(result.stop, 'quote_failed');
  assert.equal(counter.sends, 0);
  assert.match(result.detail, /FAILED: quoter reverted/);
});

test('two reverts: two consecutive reverts stop the spray and never send a third', async () => {
  const counter: Counter = { quotes: 0, sends: 0 };
  const result = await runArbSpray(
    deps(counter, {
      gate: { allowed: true, dryRun: false },
      options: { sizeUsd: 100, burst: 10, slippageBps: 30 },
      send: async () => {
        counter.sends += 1;
        return 'revert';
      },
    }),
  );
  assert.equal(result.stop, 'two_reverts');
  assert.equal(result.attempts, 2);
  assert.equal(result.reverts, 2);
  assert.equal(counter.sends, 2);
  assert.match(result.detail, /2 reverts in a row/);
});

test('two reverts: a success resets the consecutive revert count', async () => {
  const counter: Counter = { quotes: 0, sends: 0 };
  const outcomes: ('success' | 'revert')[] = ['revert', 'success', 'revert', 'success'];
  const result = await runArbSpray(
    deps(counter, {
      gate: { allowed: true, dryRun: false },
      options: { sizeUsd: 100, burst: 4, slippageBps: 30 },
      send: async () => {
        counter.sends += 1;
        return outcomes[counter.sends - 1] ?? 'success';
      },
    }),
  );
  assert.equal(result.stop, 'burst_limit');
  assert.equal(result.attempts, 4);
  assert.equal(result.reverts, 2);
  assert.equal(result.successes, 2);
});

test('two reverts: revert, success, revert, revert stops on the fourth attempt with two consecutive', async () => {
  const counter: Counter = { quotes: 0, sends: 0 };
  const outcomes: ('success' | 'revert')[] = ['revert', 'success', 'revert', 'revert', 'success'];
  const result = await runArbSpray(
    deps(counter, {
      gate: { allowed: true, dryRun: false },
      options: { sizeUsd: 100, burst: 10, slippageBps: 30 },
      send: async () => {
        counter.sends += 1;
        return outcomes[counter.sends - 1] ?? 'success';
      },
    }),
  );
  assert.equal(result.stop, 'two_reverts');
  assert.equal(result.attempts, 4);
  assert.equal(result.reverts, 3);
  assert.equal(result.successes, 1);
  assert.equal(counter.sends, 4);
});

test('position: missing or failed latency refuses the send; it is never zero latency', async () => {
  const counter: Counter = { quotes: 0, sends: 0 };
  const result = await runArbSpray(
    deps(counter, { gate: { allowed: true, dryRun: false }, latency: {} }),
  );
  assert.equal(result.stop, 'position_refused');
  assert.equal(result.attempts, 0);
  assert.equal(counter.sends, 0);
  assert.match(result.detail, /latency_unknown/);
  const missing = sprayPositionVerdict({ chain: 'base', rpcHost: 'unknown.host', nowMs: BASE_NOW, p95Ms: undefined });
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.code, 'latency_unknown');
});

test('position: Base next-block front fits at p95 + 40 ms <= 2,000 ms and refuses slower hosts', () => {
  const fit = sprayPositionVerdict({
    chain: 'base',
    rpcHost: 'base.drpc.org',
    nowMs: BASE_NOW,
    p95Ms: 1_959,
    p95Source: 'test',
  });
  assert.equal(fit.ok, true);
  if (fit.ok) {
    assert.equal(fit.position, 'next_block_front');
    assert.equal(fit.unitMs, 2000);
    assert.equal(fit.budgetMs, SIGN_BUDGET_MS);
  }
  const slow = sprayPositionVerdict({
    chain: 'base',
    rpcHost: 'base.drpc.org',
    nowMs: BASE_NOW,
    p95Ms: 1_961,
    p95Source: 'test',
  });
  assert.equal(slow.ok, false);
  if (!slow.ok) {
    assert.equal(slow.code, 'latency_too_slow');
    assert.equal(slow.unitMs, 2000);
  }
  const runner = { quotes: 0, sends: 0 };
  return runArbSpray(
    deps(
      runner,
      {
        chain: 'base',
        rpcHost: 'base.drpc.org',
        now: () => BASE_NOW,
        gate: { allowed: true, dryRun: false },
        latency: { p95Ms: 1_961, source: 'test' },
      },
      {},
      BASE_NOW,
    ),
  ).then((result) => {
    assert.equal(result.stop, 'position_refused');
    assert.match(result.detail, /latency_too_slow/);
    assert.equal(runner.sends, 0);
  });
});

test('position: Arbitrum round front uses the 125 ms round and refuses a host at 86 ms p95', () => {
  const atStart = sprayPositionVerdict({
    chain: 'arbitrum',
    rpcHost: 'arb1.arbitrum.io',
    nowMs: ARB_NOW,
    p95Ms: 85,
    p95Source: 'test',
  });
  assert.equal(atStart.ok, false);
  if (!atStart.ok) assert.equal(atStart.code, 'window_closed');
  const slow = sprayPositionVerdict({
    chain: 'arbitrum',
    rpcHost: 'arb1.arbitrum.io',
    nowMs: ARB_NOW,
    p95Ms: 86,
    p95Source: 'test',
  });
  assert.equal(slow.ok, false);
  if (!slow.ok) {
    assert.equal(slow.code, 'latency_too_slow');
    assert.equal(slow.unitMs, 125);
  }
  const fit = sprayPositionVerdict({
    chain: 'arbitrum',
    rpcHost: 'arb1.arbitrum.io',
    nowMs: ARB_NOW + 10,
    p95Ms: 50,
    p95Source: 'test',
  });
  assert.equal(fit.ok, true);
  if (fit.ok) {
    assert.equal(fit.position, 'round_front');
    assert.equal(fit.unitMs, 125);
  }
});

test('position: Base window closed waits for the next block, then sends with a fresh quote', async () => {
  const counter: Counter = { quotes: 0, sends: 0 };
  let clock = BASE_NOW + 1_900; // 100 ms left in this 2,000 ms block
  const slept: number[] = [];
  const result = await runArbSpray(
    deps(
      counter,
      {
        chain: 'base',
        rpcHost: 'base.drpc.org',
        gate: { allowed: true, dryRun: false },
        latency: { p95Ms: 100, source: 'test' },
        options: { sizeUsd: 100, burst: 1, slippageBps: 30 },
        now: () => clock,
        sleep: async (ms: number) => {
          slept.push(ms);
          clock += ms;
        },
      },
      {},
      clock,
    ),
  );
  assert.equal(result.stop, 'burst_limit');
  assert.equal(result.attempts, 1);
  assert.equal(result.waits, 1);
  assert.equal(counter.sends, 1);
  assert.deepEqual(slept, [101]);
});

test('position: a signature crossing the Base or Arbitrum unit boundary is dropped', () => {
  const baseCross = sprayPositionVerdict({
    chain: 'base',
    rpcHost: 'base.drpc.org',
    nowMs: BASE_NOW,
    p95Ms: 10,
    p95Source: 'test',
    signedAtMs: BASE_NOW + 1_999,
    sendAtMs: BASE_NOW + 2_001,
  });
  assert.equal(baseCross.ok, false);
  if (!baseCross.ok) assert.equal(baseCross.code, 'signature_crossed');
  const arbCross = sprayPositionVerdict({
    chain: 'arbitrum',
    rpcHost: 'arb1.arbitrum.io',
    nowMs: ARB_NOW,
    p95Ms: 10,
    p95Source: 'test',
    signedAtMs: ARB_NOW + 124,
    sendAtMs: ARB_NOW + 126,
  });
  assert.equal(arbCross.ok, false);
  if (!arbCross.ok) assert.equal(arbCross.code, 'signature_crossed');
});

test('position: Ethereum uses the private backrun against the 12 s block', async () => {
  const ok = sprayPositionVerdict({
    chain: 'ethereum',
    rpcHost: 'eth.drpc.org',
    nowMs: ETH_NOW,
    p95Ms: 11_000,
    p95Source: 'test',
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.position, 'private_backrun');
    assert.equal(ok.unitMs, ETHEREUM_BLOCK_MS);
    assert.equal(ok.unitMs, 12_000);
  }
  const slow = sprayPositionVerdict({
    chain: 'ethereum',
    rpcHost: 'eth.drpc.org',
    nowMs: ETH_NOW,
    p95Ms: 11_961,
    p95Source: 'test',
  });
  assert.equal(slow.ok, false);
  if (!slow.ok) assert.equal(slow.code, 'latency_too_slow');
  const counter: Counter = { quotes: 0, sends: 0 };
  const result = await runArbSpray(
    deps(counter, {
      chain: 'ethereum',
      rpcHost: 'rpc.flashbots.net',
      gate: { allowed: true, dryRun: false },
      latency: { p95Ms: 11_000, source: 'test' },
    }),
  );
  assert.equal(result.stop, 'burst_limit');
  assert.equal(counter.sends, 100);
});

test('latency sweep: a measured OK host returns its p95 and read time; missing, failed or untimed hosts refuse', () => {
  const sweep = JSON.parse(read('data/host-latency-2026-12-23.json')) as HostLatencySweep;
  const base = measuredP95FromSweep(sweep, 'base.drpc.org');
  assert.ok(base !== undefined, 'base.drpc.org must have an OK measured row in the committed sweep');
  assert.equal(base?.p95Ms, 56.1);
  assert.equal(base?.n, 10);
  assert.equal(base?.readAtPt, '2026-12-24 02:33:53 PST');
  assert.match(base?.source ?? '', /committed latency sweep/);
  assert.equal(measuredP95FromSweep(sweep, 'no-such-host.invalid'), undefined);
  assert.equal(measuredP95FromSweep(sweep, ''), undefined);
  assert.equal(measuredP95FromSweep({ probes: [{ host: 'x.test', status: 'FAILED', rttMs: { n: 10, p95: 12 }, readAtPt: 'x' }] }, 'x.test'), undefined);
  assert.equal(measuredP95FromSweep({ probes: [{ host: 'x.test', status: 'OK', rttMs: { n: 0, p95: 12 }, readAtPt: 'x' }] }, 'x.test'), undefined);
  assert.equal(measuredP95FromSweep({ probes: [{ host: 'x.test', status: 'OK', rttMs: { n: 10, p95: 12 }, readAtPt: '' }] }, 'x.test'), undefined);
  const byUrl = measuredP95FromSweep({ probes: [{ url: 'https://x.test/rpc', status: 'OK', rttMs: { n: 5, p95: 9 }, readAtPt: '2026-12-24 01:00 PST' }] }, 'x.test');
  assert.equal(byUrl?.p95Ms, 9);
});

test('route: minOut is the larger of the contract floor and quoted output less slippage, never below the loan', () => {
  const amountIn = 1_000_000_000_000_000_000n; // 1 WETH
  const quote = profitableQuote(1, {
    amountIn,
    expectedOut: 1_001_600_000_000_000_000n,
    netUsd: 0.1,
  });
  const floorRoute = buildSprayRoute({
    pair: PAIR,
    fromVenueId: PAIR.venueA.id,
    quote,
    contractMinProfitBps: 10n,
    deadline: 2_000_000_000n,
    slippageBps: 30,
  });
  assert.equal(floorRoute.ok, true);
  if (floorRoute.ok) {
    const fee = ceilFlashFeeRaw(amountIn, 5); // 0.0005 WETH
    const contractFloor = amountIn + fee + (amountIn * 10n) / 10_000n;
    assert.equal(fee, 500_000_000_000_000n);
    assert.equal(floorRoute.contractMinOut, contractFloor);
    assert.equal(floorRoute.minOut, contractFloor, 'contract floor is higher than expectedOut minus 30 bps');
    assert.equal(floorRoute.route.minOut, contractFloor);
    assert.equal(floorRoute.route.legs[1]?.minOut, contractFloor);
    assert.equal(floorRoute.route.legs[0]?.minOut, 0n);
    assert.equal(floorRoute.route.provider, 1);
    assert.equal(floorRoute.route.minProfitUsd, 0n);
  }
  const highOut = buildSprayRoute({
    pair: PAIR,
    fromVenueId: PAIR.venueA.id,
    quote: { ...quote, expectedOut: 2_000_000_000_000_000_000n },
    contractMinProfitBps: 1n,
    deadline: 2_000_000_000n,
    slippageBps: 100,
  });
  assert.equal(highOut.ok, true);
  if (highOut.ok) {
    assert.equal(highOut.minOut, 1_980_000_000_000_000_000n);
    assert.equal(highOut.route.legs[1]?.minOut, 1_980_000_000_000_000_000n);
  }
  const short = buildSprayRoute({
    pair: PAIR,
    fromVenueId: PAIR.venueA.id,
    quote: { ...quote, expectedOut: amountIn + 499_999_999_999_999n },
    contractMinProfitBps: 10n,
    deadline: 2_000_000_000n,
  });
  assert.equal(short.ok, false);
  if (!short.ok) assert.match(short.reason, /below the contract floor/);
  const badSlippage = buildSprayRoute({
    pair: PAIR,
    fromVenueId: PAIR.venueA.id,
    quote,
    contractMinProfitBps: 1n,
    deadline: 2_000_000_000n,
    slippageBps: 101,
  });
  assert.equal(badSlippage.ok, false);
});

test('attempt log: every attempt record and line carries result, profit and gas; the CLI appends each attempt to the log', () => {
  const attempt = {
    attempt: 1,
    quoteId: 'q1',
    block: '1001',
    amountInUsd: 100,
    netUsd: 0.5,
    gasUsd: 0.02,
    worstCaseGasUsd: 0.01,
    outcome: 'success' as const,
    atUtc: '2026-12-27T22:00:00.000Z',
    atLosAngeles: '2026-12-27 02:00 PM PST',
  };
  const record = sprayAttemptRecord('ethereum', EDGE, attempt);
  assert.equal(record.outcome, 'success');
  assert.equal(record.profitUsd, 0.5);
  assert.equal(record.gasUsd, 0.02);
  assert.equal(record.worstCaseGasUsd, 0.01);
  assert.equal(record.edgeId, EDGE);
  assert.equal(record.atLosAngeles, '2026-12-27 02:00 PM PST');
  const line = formatSprayAttempt(attempt);
  assert.match(line, /attempt 1: SUCCESS/);
  assert.match(line, /quote q1/);
  assert.match(line, /net \$0\.5/);
  assert.match(line, /gas \$0\.02/);
  assert.match(line, /worst-case gas \$0\.01/);
  const src = read('scripts/arb-spray.ts');
  assert.ok(src.includes("const ATTEMPT_LOG_FILE = 'state/arb-spray/attempts.jsonl'"), 'the CLI must name its durable attempt log');
  assert.ok(src.includes('console.log(formatSprayAttempt(attempt))'), 'every attempt must print result, profit and gas');
  assert.ok(src.includes('appendFileSync(ATTEMPT_LOG_FILE'), 'every attempt must append to the durable log');
  assert.ok(src.includes('JSON.stringify(sprayAttemptRecord(args.chain, edgeId, attempt))'), 'the durable record must carry result, profit and gas');
  assert.ok(!src.includes('console.log(signer.privateKey'), 'the key must never be printed');
});

test('CLI wiring: gate, operator match, simulation, pinned fees, private mainnet transport and no printed key', () => {
  const src = read('scripts/arb-spray.ts');
  const pkg = read('package.json');
  assert.match(pkg, /"arb:spray": "tsx scripts\/arb-spray\.ts"/);
  assert.match(pkg, /"spray:fork": "node --import tsx scripts\/arb-spray-fork\.ts"/);
  assert.ok(src.includes('arbSendGate({ argv, env: process.env })'), 'the CLI must use the shared send gate');
  assert.ok(src.includes("resolveSigner('keeper')"), 'the CLI must resolve the keeper signer');
  assert.ok(src.includes('gate.allowed ? resolveSigner'), 'the signer must be read only after the gate allows');
  assert.ok(src.includes('signer.address.toLowerCase() !== readiness.operator.toLowerCase()'), 'the signer must match operator()');
  assert.ok(src.includes('client.call({ account: wallet.account, to: target, data })'), 'a live send must simulate first');
  assert.ok(src.includes('readPinnedFees({ context: \'arb spray\''), 'a live send must pin fees');
  assert.ok(src.includes('...pinnedSendFields(fees)'), 'a live send must carry the pinned fees');
  assert.ok(src.includes('mainnetWriteTransport(30_000)'), 'Ethereum writes must use the private Flashbots Protect transport');
  assert.ok(src.includes('DRY_RUN') || src.includes('arbSendGate'), 'the gate must enforce DRY_RUN by default');
  assert.ok(src.includes('ARB_SPRAY_FORK_LOOPBACK'), 'the loopback exception must be explicit and named');
  assert.ok(!src.includes('console.log(signer.privateKey'), 'the key must never be printed');
  assert.ok(!src.includes('PRIVATE_KEY='), 'the CLI must not write a key');
  assert.ok(src.includes('runArbSpray('), 'the CLI must call the tested runner');
  assert.ok(src.includes('freshQuote: async'), 'the CLI must supply a fresh quote callback');
  assert.ok(src.includes('quoteSeq += 1'), 'each fresh quote needs a unique id');
});

for (const chain of ['ethereum', 'base', 'arbitrum'] as const) {
  test(`position: every supported chain has a named position (${chain})`, () => {
    const now = chain === 'ethereum' ? ETH_NOW : chain === 'base' ? BASE_NOW : ARB_NOW + 10;
    const p95 = chain === 'ethereum' ? 100 : chain === 'base' ? 100 : 50;
    const verdict = sprayPositionVerdict({ chain, rpcHost: 'host.test', nowMs: now, p95Ms: p95, p95Source: 'test' });
    assert.equal(verdict.ok, true);
    if (!verdict.ok) return;
    assert.equal(
      verdict.position,
      chain === 'ethereum' ? 'private_backrun' : chain === 'base' ? 'next_block_front' : 'round_front',
    );
  });
}
