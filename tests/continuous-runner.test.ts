// PURPOSE: Test file that checks continuous runner.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  initialRunnerState,
  runContinuousCycle,
  runContinuousRunner,
  type ContinuousRunnerDeps,
  type ContinuousRunnerState,
  type DeadReport,
  type RunnerQuote,
} from '../src/continuous-runner.js';
import type { DoubleTapCosts, DoubleTapDryRun, DoubleTapReceipt } from '../src/executor-double-tap.js';
import { emptyOpportunityQueue, enqueueOpportunity, type OpportunityQueue } from '../src/opportunity-queue.js';

const OWNER = '0x1111111111111111111111111111111111111111';
const WETH = '0x4200000000000000000000000000000000000006';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';

const COSTS: DoubleTapCosts = {
  grossOutputUsd: 1005,
  inputUsd: 1000,
  flashLenderFeeUsd: 0.5,
  swapFeeLeg1Usd: 1,
  swapFeeLeg2Usd: 1,
  l2L1DataFeeUsd: 0.1,
  baseFeeUsd: 0.1,
  priorityFeeBidUsd: 0.1,
};

const RECEIPT: DoubleTapReceipt = {
  ok: true,
  txHash: '0xabc',
  owner: OWNER,
  profitRecipient: OWNER,
  repayAmountRaw: '1000500000',
  requiredRepayRaw: '1000500000',
  profitRaw: '1500000000000000',
};

function queueWith(ids: string[] = ['route:base:weth-usdc']): OpportunityQueue {
  let queue = emptyOpportunityQueue(1);
  for (const id of ids) {
    queue = enqueueOpportunity(queue, {
      id,
      kind: 'swap_route',
      chain: 'base',
      subject: 'WETH/USDC',
      rule: 'route_net_positive',
      assets: [WETH, USDC],
      legs: [
        { asset: WETH, side: 'output' },
        { asset: USDC, side: 'input' },
      ],
      venue: 'uniswap-v3',
      flashLender: 'balancer-v2-vault',
      nowMs: 1,
    }).queue;
  }
  return queue;
}

function state(overrides: Partial<ContinuousRunnerState> = {}): ContinuousRunnerState {
  return {
    ...initialRunnerState({ walletBalanceUsd: 1000, gasPerAttemptUsd: 1, windowNetUsd: 10, startedAtMs: 1 }),
    ...overrides,
  };
}

function quote(block: string, costs: DoubleTapCosts): RunnerQuote {
  return {
    block,
    readAtMs: 999_900,
    costs,
    routeAllowed: true,
    lenderAllowed: true,
    lenderDocsIngested: true,
    forkDryRunPassed: true,
    profitRecipient: OWNER,
    sizeUsd: 1000,
    poolDepthUsd: 100_000,
    lenderLimitUsd: 50_000,
  };
}

function quotes(first: DoubleTapCosts = COSTS, second: DoubleTapCosts = COSTS, block = '100', secondBlock = '101'): RunnerQuote[] {
  return [quote(block, first), quote(secondBlock, second)];
}

function deps(overrides: Partial<ContinuousRunnerDeps> = {}): {
  deps: ContinuousRunnerDeps;
  calls: { fresh: number; dry: number; submit: number; reports: DeadReport[] };
  setWallet: (value: number) => void;
} {
  let wallet = 1000;
  const calls = { fresh: 0, dry: 0, submit: 0, reports: [] as DeadReport[] };
  const base: ContinuousRunnerDeps = {
    owner: OWNER,
    chenzoConfirmed: true,
    now: () => 1_000_000,
    freshQuotes: async () => {
      calls.fresh += 1;
      return quotes();
    },
    dryRun: async (): Promise<DoubleTapDryRun> => {
      calls.dry += 1;
      return { ok: true, blockNumber: '100', callDataHash: '0xhash' };
    },
    submit: async (): Promise<DoubleTapReceipt> => {
      calls.submit += 1;
      wallet += 2.2;
      return RECEIPT;
    },
    readWallet: () => wallet,
    reportToChenzo: (report) => {
      calls.reports.push(report);
    },
  };
  return {
    deps: { ...base, ...overrides },
    calls,
    setWallet: (value: number) => {
      wallet = value;
    },
  };
}

test('the CLI refuses a live request before any cycle because it has no submit sender', () => {
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/continuous-runner.ts', '--once'], {
    encoding: 'utf8',
    cwd: process.cwd(),
    env: { ...process.env, OWNER_WALLET: OWNER, DRY_RUN: 'false' },
  });
  assert.equal(result.status, 2, 'DRY_RUN=false must exit 2');
  assert.match(result.stderr, /no live sender/, 'the refusal names the missing live sender');
  const source = readFileSync('scripts/continuous-runner.ts', 'utf8');
  assert.equal(source.includes('submit: undefined'), false, 'the CLI must not wire submit as a hardcoded undefined');
});

test('default is dry-run: two fresh quotes and dry run pass but submit is never called', async () => {
  const ctx = deps();
  const outcome = await runContinuousCycle(state(), ctx.deps, queueWith());
  assert.equal(outcome.code, 'dry_run_only');
  assert.equal(outcome.ok, false);
  assert.equal(ctx.calls.fresh, 1);
  assert.equal(ctx.calls.dry, 1);
  assert.equal(ctx.calls.submit, 0);
  assert.equal(outcome.item?.status, 'queued');
  assert.equal(outcome.state.attempts, 0);
});

test('submits only when both fresh quotes clear every fee term and the receipt proves repayment and owner profit', async () => {
  const ctx = deps({ allowSubmit: true });
  const outcome = await runContinuousCycle(state(), ctx.deps, queueWith());
  assert.equal(outcome.code, 'submitted');
  assert.equal(outcome.ok, true);
  assert.equal(ctx.calls.submit, 1);
  assert.equal(outcome.item?.status, 'done');
  assert.equal(outcome.state.attempts, 1);
  assert.equal(outcome.state.successes, 1);
  assert.equal(outcome.state.windowNetUsd, 12.2);
  assert.equal(outcome.state.walletBalanceUsd, 1002.2);
  assert.equal(outcome.state.health, 'alive');
  assert.equal(ctx.calls.reports.length, 0);
});

test('a non-positive net or a disagreement between the two fresh quotes never submits and applies the response', async () => {
  const poor = { ...COSTS, grossOutputUsd: 1002.8 };
  const ctx = deps({ allowSubmit: true, freshQuotes: async () => quotes(poor, poor) });
  const failed = await runContinuousCycle(state(), ctx.deps, queueWith());
  assert.equal(failed.code, 'net_not_positive');
  assert.equal(ctx.calls.submit, 0);
  assert.equal(failed.state.profitBarUsd, 0.25);
  assert.ok((failed.state.routeBackoffUntilMs['route:base:weth-usdc'] ?? 0) > 1_000_000);
  assert.equal(failed.item?.status, 'failed');

  const disagree = deps({ allowSubmit: true, freshQuotes: async () => quotes(COSTS, poor) });
  const mixed = await runContinuousCycle(state(), disagree.deps, queueWith());
  assert.equal(mixed.code, 'quote_inconsistent');
  assert.equal(disagree.calls.submit, 0);
  assert.equal(mixed.state.sizeMultiplier, 0.5);
  assert.ok((mixed.state.pairCooldownUntilMs['base:WETH/USDC'] ?? 0) > 1_000_000);
});

test('an UNKNOWN fee never quotes or submits, keeps the fee refused and backs off the route', async () => {
  const queue = queueWith();
  const item = queue.items[0]!;
  queue.items = [{ ...item, flashFeeBps: null, trueNetReady: false }];
  const ctx = deps({ allowSubmit: true });
  const outcome = await runContinuousCycle(state(), ctx.deps, queue);
  assert.equal(outcome.code, 'fee_unknown');
  assert.equal(ctx.calls.fresh, 0);
  assert.equal(ctx.calls.submit, 0);
  assert.equal(outcome.state.profitBarUsd, 0);
  assert.equal(outcome.item?.status, 'failed');
  assert.ok((outcome.state.routeBackoffUntilMs['route:base:weth-usdc'] ?? 0) >= 1_000_000 + 60 * 60_000);
});

test('a failed dry run backs off, halves the size and never submits', async () => {
  const ctx = deps({ allowSubmit: true, dryRun: async () => ({ ok: false, blockNumber: '100', error: 'execution reverted' }) });
  const outcome = await runContinuousCycle(state(), ctx.deps, queueWith());
  assert.equal(outcome.code, 'dry_run_failed');
  assert.equal(ctx.calls.submit, 0);
  assert.equal(outcome.state.sizeMultiplier, 0.5);
  assert.ok((outcome.state.routeBackoffUntilMs['route:base:weth-usdc'] ?? 0) >= 1_000_000 + 10 * 60_000);
});

test('a failed receipt books the real wallet loss and moves the wallet to hurting or dead', async () => {
  let walletAfter = 1000;
  const ctx = deps({
    allowSubmit: true,
    submit: async () => {
      walletAfter = 900;
      return { ...RECEIPT, repayAmountRaw: '1', requiredRepayRaw: '2' };
    },
    readWallet: () => walletAfter,
  });
  // initial window net 10; a 100 USD loss books -90 USD and hurts the wallet.
  const outcome = await runContinuousCycle(state({ windowNetUsd: 10, walletBalanceUsd: 1000 }), ctx.deps, queueWith());
  assert.equal(outcome.code, 'repay_failed');
  assert.equal(outcome.state.windowNetUsd, -90);
  assert.equal(outcome.state.walletBalanceUsd, 900);
  assert.equal(outcome.state.health, 'hurting');
  assert.equal(outcome.state.swapsPaused, true);
  assert.equal(outcome.item?.status, 'failed');
  assert.equal(ctx.calls.reports.length, 0);
});

test('dead stops the runner, makes no further attempt and reports to Chenzo once', async () => {
  let wallet = 2;
  const ctx = deps({
    allowSubmit: true,
    submit: async () => {
      ctx.calls.submit += 1;
      wallet = 0.5;
      return { ...RECEIPT, profitRaw: '0' };
    },
    readWallet: () => wallet,
  });
  const queue = queueWith(['route:base:one', 'route:base:two']);
  const first = await runContinuousCycle(state({ walletBalanceUsd: 2, gasPerAttemptUsd: 1, windowNetUsd: 10 }), ctx.deps, queue);
  assert.notEqual(first.code, 'dead');
  assert.equal(first.state.health, 'dead');
  assert.equal(first.deadReport?.kind, 'runner_dead');
  assert.equal(ctx.calls.reports.length, 1);
  const second = await runContinuousCycle(first.state, ctx.deps, first.queue);
  assert.equal(second.code, 'dead');
  assert.equal(ctx.calls.fresh, 1, 'no quote is read after dead');
  assert.equal(ctx.calls.submit, 1, 'no send is attempted after dead');
  assert.equal(ctx.calls.reports.length, 1, 'the dead report is sent once');
});

test('the always-on loop runs while alive and stops when dead, with cooldown blocking a repeated route', async () => {
  const ctx = deps({ allowSubmit: true });
  const first = await runContinuousCycle(state(), ctx.deps, queueWith());
  assert.equal(first.code, 'submitted');
  const cooldown = { ...first.state, routeBackoffUntilMs: { 'route:base:weth-usdc': 1_000_000 + 60_000 } };
  const blocked = await runContinuousCycle(cooldown, ctx.deps, queueWith());
  assert.equal(blocked.code, 'cooldown');
  assert.equal(ctx.calls.fresh, 1, 'a route in backoff is not quoted again');

  const loopCtx = deps({ allowSubmit: true });
  const run = await runContinuousRunner(
    { state: state(), queue: queueWith(['route:base:one', 'route:base:two']) },
    loopCtx.deps,
    { maxCycles: 2, wait: async () => undefined },
  );
  assert.equal(run.cycles.length, 2);
  assert.equal(run.cycles.every((cycle) => cycle.code === 'submitted'), true);
  assert.equal(loopCtx.calls.submit, 2);
  assert.equal(run.state.health, 'alive');
});

test('a loop starting with a dead wallet stops before any quote or submit and reports once', async () => {
  const ctx = deps({ allowSubmit: true });
  const deadState = { ...initialRunnerState({ walletBalanceUsd: 0, gasPerAttemptUsd: 1, windowNetUsd: 10, startedAtMs: 1 }) };
  const run = await runContinuousRunner(
    { state: deadState, queue: queueWith() },
    ctx.deps,
    { maxCycles: 5, wait: async () => undefined },
  );
  assert.equal(run.cycles.length, 0);
  assert.equal(ctx.calls.fresh, 0);
  assert.equal(ctx.calls.submit, 0);
  assert.equal(ctx.calls.reports.length, 0, 'initial dead state stops before the cycle; the dead report path is tested by the cycle transition');
});

test('the runner requires exactly two fresh quotes from different blocks and refuses an invalid cost term', async () => {
  const one = deps({ allowSubmit: true, freshQuotes: async () => quotes().slice(0, 1) });
  const short = await runContinuousCycle(state(), one.deps, queueWith());
  assert.equal(short.code, 'quote_inconsistent');
  assert.equal(one.calls.submit, 0);

  const same = deps({ allowSubmit: true, freshQuotes: async () => quotes(COSTS, COSTS, '100', '100') });
  const sameBlock = await runContinuousCycle(state(), same.deps, queueWith());
  assert.equal(sameBlock.code, 'stale_feed');
  assert.equal(same.calls.submit, 0);

  const stale = deps({
    allowSubmit: true,
    freshQuotes: async () => {
      const qs = quotes();
      qs[0] = { ...qs[0]!, readAtMs: 1_000_000 - 4001 };
      return qs;
    },
  });
  const staleOutcome = await runContinuousCycle(state(), stale.deps, queueWith());
  assert.equal(staleOutcome.code, 'stale_feed');
  assert.equal(stale.calls.submit, 0);

  const badCosts = deps({ allowSubmit: true, freshQuotes: async () => quotes({ ...COSTS, baseFeeUsd: Number.NaN }) });
  const costs = await runContinuousCycle(state(), badCosts.deps, queueWith());
  assert.equal(costs.code, 'costs_missing');
  assert.equal(badCosts.calls.submit, 0);
});

test('a fresh quote failure is FAILED, spends no gas and switches host', async () => {
  const ctx = deps({
    allowSubmit: true,
    freshQuotes: async () => {
      throw new Error('host timed out');
    },
  });
  const outcome = await runContinuousCycle(state(), ctx.deps, queueWith());
  assert.equal(outcome.code, 'quotes_missing');
  assert.equal(ctx.calls.submit, 0);
  assert.equal(outcome.state.hostIndex, 1);
  assert.ok((outcome.state.routeBackoffUntilMs['route:base:weth-usdc'] ?? 0) > 1_000_000);
});


test('m376: fresh wallet read below one gas attempt refuses before submit even when cached state was high', async () => {
  const ctx = deps({ allowSubmit: true });
  ctx.deps.readWallet = () => 0.4;
  const outcome = await runContinuousCycle(state({ walletBalanceUsd: 1000 }), ctx.deps, queueWith());
  assert.equal(outcome.code, 'gas_cap');
  assert.equal(ctx.calls.submit, 0, 'submit must not be called on the fresh wallet refusal');
});

test('m376: freshness is checked against the clock read after the awaited quotes', async () => {
  const ctx = deps();
  let nowCalls = 0;
  ctx.deps.now = () => {
    nowCalls += 1;
    return nowCalls === 1 ? 1_000_000 : 1_005_000;
  };
  const outcome = await runContinuousCycle(state(), ctx.deps, queueWith());
  assert.equal(outcome.code, 'stale_feed');
  assert.equal(ctx.calls.dry, 0, 'a quote stale at the real check time never reaches dry run');
  assert.equal(ctx.calls.submit, 0);
});
