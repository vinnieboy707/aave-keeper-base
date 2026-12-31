// PURPOSE: Test file that checks fire guardrails.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  FIRE_GUARDRAILS,
  applyLossStreak,
  clearLossStreak,
  coldMsForCode,
  evaluateAllowlist,
  evaluateGasCaps,
  evaluateKeeperLiveSend,
  evaluateKillSwitch,
  evaluateMoneyMove,
  evaluatePriceFreshness,
  evaluateSize,
  failureRecordFor,
  fireRule,
  restoreSizeAfterWin,
  ruleForOutcome,
  walletFloorRefusal,
  type KeeperLiveSendInput,
  type LossStreakState,
} from '../src/fire-guardrails.js';
import { evaluateRunnerHealth } from '../src/runner-health.js';
import {
  initialRunnerState,
  runContinuousCycle,
  type ContinuousRunnerDeps,
  type RunnerQuote,
} from '../src/continuous-runner.js';
import type { DoubleTapCosts, DoubleTapReceipt } from '../src/executor-double-tap.js';
import { emptyOpportunityQueue, enqueueOpportunity } from '../src/opportunity-queue.js';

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

function quote(block: string, costs: DoubleTapCosts = COSTS, overrides: Partial<RunnerQuote> = {}): RunnerQuote {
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
    ...overrides,
  };
}

function queueWith(ids: string[] = ['route:base:weth-usdc']) {
  let queue = emptyOpportunityQueue(1);
  for (const id of ids) {
    queue = enqueueOpportunity(queue, {
      id,
      kind: 'swap_route',
      chain: 'base',
      subject: 'WETH/USDC',
      rule: 'route_net_positive',
      assets: [WETH, USDC],
      legs: [{ asset: WETH, side: 'output' }, { asset: USDC, side: 'input' }],
      venue: 'uniswap-v3',
      flashLender: 'balancer-v2-vault',
      nowMs: 1,
    }).queue;
  }
  return queue;
}

function deps(overrides: Partial<ContinuousRunnerDeps> = {}) {
  const failures: { code: string; rule: string; reason: string }[] = [];
  let wallet = 1000;
  let now = 1_000_000;
  const base: ContinuousRunnerDeps = {
    owner: OWNER,
    chenzoConfirmed: true,
    now: () => now,
    freshQuotes: async () => [quote('100'), quote('101')],
    dryRun: async () => ({ ok: true, blockNumber: '100', callDataHash: '0xhash' }),
    submit: async () => {
      wallet += 2.2;
      return RECEIPT;
    },
    readWallet: () => wallet,
    reportToChenzo: () => undefined,
    onFailure: (record) => failures.push({ code: record.code, rule: record.rule, reason: record.reason }),
  };
  return {
    deps: { ...base, ...overrides } as ContinuousRunnerDeps,
    failures,
    advance: (ms: number) => { now += ms; },
    nowRef: () => now,
    setWallet: (value: number) => { wallet = value; },
  };
}

test('all ten fire guardrails have a name, parameter, source, read time, code, trip action and test', () => {
  assert.equal(FIRE_GUARDRAILS.length, 10);
  const ids = FIRE_GUARDRAILS.map((rule) => rule.id);
  assert.deepEqual(ids, [
    'wallet-floor',
    'gas-caps',
    'loss-streak',
    'size-discipline',
    'price-freshness',
    'allowlist',
    'chenzo-money-gate',
    'kill-switch',
    'runner-health',
    'no-silent-failure',
  ]);
  for (const rule of FIRE_GUARDRAILS) {
    assert.ok(rule.name.length > 0, `${rule.id} needs a name`);
    assert.ok(rule.parameter.length > 0, `${rule.id} needs a parameter`);
    assert.ok(rule.source.length > 0, `${rule.id} needs a source`);
    assert.match(rule.sourceReadAtPt, /(PST|PT|UTC)/, `${rule.id} needs a California read time`);
    assert.ok(rule.enforcedBy.length > 0, `${rule.id} needs code`);
    assert.ok(rule.onTrip.length > 0, `${rule.id} needs a trip action`);
    assert.ok(rule.test.length > 0, `${rule.id} needs a test`);
    assert.equal(fireRule(rule.id).id, rule.id);
  }
});

test('rule 1 wallet floor refuses when the wallet cannot pay gas for one more attempt', () => {
  assert.equal(walletFloorRefusal({ walletBalanceUsd: 0.99, gasPerAttemptUsd: 1 })?.code, 'wallet_floor');
  assert.equal(walletFloorRefusal({ walletBalanceUsd: 1, gasPerAttemptUsd: 1 }), undefined);
  assert.equal(walletFloorRefusal({ walletBalanceUsd: 0, gasPerAttemptUsd: 1 })?.rule, 'wallet-floor');
  assert.equal(walletFloorRefusal({ walletBalanceUsd: 10, gasPerAttemptUsd: Number.NaN })?.code, 'wallet_floor');
  const dead = evaluateRunnerHealth({ windowNetUsd: -1, walletBalanceUsd: 0.99, gasPerAttemptUsd: 1 });
  assert.equal(dead.state, 'dead');
  assert.equal(dead.reportToChenzo, true);
});

test('rule 2 gas caps use policy 300 per attempt, daily 1000, and the 150 operator hard ceiling', () => {
  const ok = evaluateGasCaps({ attemptGasUsd: 100, gasUsdToday: 0, walletBalanceUsd: 1000 });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.effectivePerAttemptUsd, 150);
    assert.equal(ok.effectiveDailyUsd, 150);
  }
  const tooHigh = evaluateGasCaps({ attemptGasUsd: 151, gasUsdToday: 0, walletBalanceUsd: 1000 });
  assert.equal(tooHigh.ok, false);
  if (!tooHigh.ok) assert.equal(tooHigh.code, 'gas_cap');
  const daily = evaluateGasCaps({ attemptGasUsd: 60, gasUsdToday: 100, walletBalanceUsd: 1000 });
  assert.equal(daily.ok, false);
  if (!daily.ok) assert.equal(daily.code, 'daily_gas_cap');
  const smallWallet = evaluateGasCaps({ attemptGasUsd: 40, gasUsdToday: 0, walletBalanceUsd: 50 });
  assert.equal(smallWallet.ok, true);
  assert.equal(evaluateGasCaps({ attemptGasUsd: 60, gasUsdToday: 0, walletBalanceUsd: 50 }).ok, false);
  assert.equal(evaluateGasCaps({ attemptGasUsd: 10, gasUsdToday: -1, walletBalanceUsd: 100 }).ok, false);
  assert.equal(evaluateGasCaps({ attemptGasUsd: Number.NaN, gasUsdToday: 0, walletBalanceUsd: 100 }).ok, false);
  const released = evaluateGasCaps({ attemptGasUsd: 250, gasUsdToday: 0, walletBalanceUsd: 1000, operatorCeilingUsd: 300 });
  assert.equal(released.ok, true);
});

test('rule 3 three reverts on one route make it cold, and a second cold trip blacklists the pair', () => {
  let state: LossStreakState = { lossStreak: {}, routeColdTrips: {}, pairBlacklist: {}, routeBackoffUntilMs: {} };
  const one = applyLossStreak({ state, routeId: 'route:a', pairKey: 'base:WETH/USDC', code: 'net_not_positive', nowMs: 1_000 });
  assert.equal(one.hit, false);
  const two = applyLossStreak({ state: one.state, routeId: 'route:a', pairKey: 'base:WETH/USDC', code: 'net_not_positive', nowMs: 2_000 });
  assert.equal(two.hit, false);
  const three = applyLossStreak({ state: two.state, routeId: 'route:a', pairKey: 'base:WETH/USDC', code: 'net_not_positive', nowMs: 3_000 });
  assert.equal(three.hit, true);
  assert.equal(three.cold, true);
  assert.equal(three.blacklisted, false);
  assert.ok((three.state.routeBackoffUntilMs['route:a'] ?? 0) >= 3_000 + coldMsForCode('net_not_positive'));
  const cleared = clearLossStreak(three.state, 'route:a');
  assert.equal(cleared.lossStreak['route:a'], 0);
  const four = applyLossStreak({ state: three.state, routeId: 'route:a', pairKey: 'base:WETH/USDC', code: 'net_not_positive', nowMs: 4_000 });
  const five = applyLossStreak({ state: four.state, routeId: 'route:a', pairKey: 'base:WETH/USDC', code: 'net_not_positive', nowMs: 5_000 });
  const six = applyLossStreak({ state: five.state, routeId: 'route:a', pairKey: 'base:WETH/USDC', code: 'net_not_positive', nowMs: 6_000 });
  assert.equal(six.cold, true);
  assert.equal(six.blacklisted, true);
  assert.equal(six.state.pairBlacklist['base:WETH/USDC'], true);
});

test('rule 4 size is bounded by pool depth and lender limit, halves while hurting and restores only after a win', () => {
  assert.equal(evaluateSize({ sizeUsd: 5000, poolDepthUsd: 10_000, lenderLimitUsd: 20_000, sizeMultiplier: 1, health: 'alive' }).ok, true);
  assert.equal(evaluateSize({ sizeUsd: 5001, poolDepthUsd: 10_000, lenderLimitUsd: 20_000, sizeMultiplier: 1, health: 'alive' }).ok, false);
  assert.equal(evaluateSize({ sizeUsd: 2000, poolDepthUsd: 10_000, lenderLimitUsd: 2000, sizeMultiplier: 1, health: 'alive' }).ok, true);
  assert.equal(evaluateSize({ sizeUsd: 2001, poolDepthUsd: 10_000, lenderLimitUsd: 2000, sizeMultiplier: 1, health: 'alive' }).ok, false);
  assert.equal(evaluateSize({ sizeUsd: 2500, poolDepthUsd: 10_000, lenderLimitUsd: 20_000, sizeMultiplier: 1, health: 'hurting' }).ok, true);
  assert.equal(evaluateSize({ sizeUsd: 2501, poolDepthUsd: 10_000, lenderLimitUsd: 20_000, sizeMultiplier: 1, health: 'hurting' }).ok, false);
  assert.equal(evaluateSize({ sizeUsd: 100, poolDepthUsd: Number.NaN, lenderLimitUsd: 20_000, sizeMultiplier: 1, health: 'alive' }).ok, false);
  assert.equal(restoreSizeAfterWin(0.25), 0.5);
  assert.equal(restoreSizeAfterWin(0.5), 1);
  assert.equal(restoreSizeAfterWin(1), 1);
});

test('rule 5 price freshness requires different blocks, fresh read times and agreement inside 100 bps', () => {
  const base = {
    firstBlock: '100',
    secondBlock: '101',
    firstReadAtMs: 999_900,
    secondReadAtMs: 999_950,
    firstNetUsd: 100,
    secondNetUsd: 100.5,
    nowMs: 1_000_000,
  };
  assert.equal(evaluatePriceFreshness(base).ok, true);
  const code = (input: Parameters<typeof evaluatePriceFreshness>[0]): string | undefined => (evaluatePriceFreshness(input) as { code?: string }).code;
  assert.equal(code({ ...base, secondBlock: '100' }), 'stale_feed');
  assert.equal(code({ ...base, firstReadAtMs: undefined }), 'stale_feed');
  assert.equal(code({ ...base, firstReadAtMs: 995_999 }), 'stale_feed');
  assert.equal(code({ ...base, secondNetUsd: 101.5 }), 'quote_inconsistent');
  assert.equal(code({ ...base, firstReadAtMs: 1_000_001 }), 'stale_feed');
});

test('rule 6 allowlist requires allowed route and lender, ingested docs, fork dry run and owner profit', () => {
  const input = {
    routeAllowed: true,
    lenderAllowed: true,
    lenderDocsIngested: true,
    forkDryRunPassed: true,
    profitRecipient: OWNER,
    owner: OWNER,
  };
  assert.equal(evaluateAllowlist(input).ok, true);
  for (const key of ['routeAllowed', 'lenderAllowed', 'lenderDocsIngested', 'forkDryRunPassed'] as const) {
    const verdict = evaluateAllowlist({ ...input, [key]: false });
    assert.equal(verdict.ok, false, `${key}=false must refuse`);
    if (!verdict.ok) assert.equal(verdict.code, 'allowlist_refused');
  }
  assert.equal(evaluateAllowlist({ ...input, routeAllowed: undefined }).ok, false);
  assert.equal(evaluateAllowlist({ ...input, profitRecipient: '0x2222222222222222222222222222222222222222' }).ok, false);
  assert.equal(evaluateAllowlist({ ...input, owner: 'not-an-address' }).ok, false);
});

test('rule 7 money moves need --confirm, Chenzo yes and DRY_RUN=false; dry run always refuses', () => {
  const ok = evaluateMoneyMove({ argv: ['--confirm'], env: { DRY_RUN: 'false' }, chenzoConfirmed: true, allowSubmit: true });
  assert.equal(ok.ok, true);
  const cases = [
    { argv: [], env: { DRY_RUN: 'false' }, chenzoConfirmed: true, allowSubmit: true },
    { argv: ['--confirm'], env: { DRY_RUN: 'false' }, chenzoConfirmed: false, allowSubmit: true },
    { argv: ['--confirm'], env: { DRY_RUN: 'true' }, chenzoConfirmed: true, allowSubmit: true },
    { argv: ['--confirm'], env: {}, chenzoConfirmed: true, allowSubmit: true },
    { argv: ['--confirm', '--dry-run'], env: { DRY_RUN: 'false' }, chenzoConfirmed: true, allowSubmit: true },
    { argv: ['--confirm'], env: { DRY_RUN: 'false' }, chenzoConfirmed: true, allowSubmit: false },
  ];
  for (const input of cases) {
    const verdict = evaluateMoneyMove(input);
    assert.equal(verdict.ok, false);
    if (!verdict.ok) assert.equal(verdict.code, 'chenzo_gate');
  }
});

test('rule 8 kill switch trips on STOP, host failure, rate limit, stale or missing heartbeat', () => {
  assert.equal(evaluateKillSwitch({ stopFlag: false, heartbeatAgeMs: 100 }).engaged, false);
  assert.equal(evaluateKillSwitch({ stopFlag: true, heartbeatAgeMs: 100 }).engaged, true);
  assert.equal(evaluateKillSwitch({ stopFlag: false, hostFailure: 'RPC down', heartbeatAgeMs: 100 }).engaged, true);
  assert.equal(evaluateKillSwitch({ stopFlag: false, rateLimited: true, heartbeatAgeMs: 100 }).engaged, true);
  assert.equal(evaluateKillSwitch({ stopFlag: false, heartbeatAgeMs: undefined }).engaged, true);
  assert.equal(evaluateKillSwitch({ stopFlag: false, heartbeatAgeMs: 30_001 }).engaged, true);
  assert.equal(evaluateKillSwitch({ stopFlag: false, heartbeatAgeMs: 30_000 }).engaged, false);
  assert.equal(evaluateKillSwitch({ stopFlag: true, heartbeatAgeMs: 0 }).rule, 'kill-switch');
});

test('rule 9 alive, hurting and dead come from runner-health with hurting share 20% and dead report', () => {
  const alive = evaluateRunnerHealth({ windowNetUsd: 5, walletBalanceUsd: 100, gasPerAttemptUsd: 1 });
  assert.equal(alive.state, 'alive');
  const hurting = evaluateRunnerHealth({ windowNetUsd: -20, walletBalanceUsd: 100, gasPerAttemptUsd: 1 });
  assert.equal(hurting.state, 'hurting');
  assert.equal(hurting.reportToChenzo, false);
  const dead = evaluateRunnerHealth({ windowNetUsd: 5, walletBalanceUsd: 0.5, gasPerAttemptUsd: 1 });
  assert.equal(dead.state, 'dead');
  assert.equal(dead.reportToChenzo, true);
  assert.equal(dead.mustStop, true);
});

test('rule 10 every refusal writes a failure record with the code, reason and rule it adds', async () => {
  assert.equal(ruleForOutcome('gas_cap'), 'gas-caps');
  assert.equal(ruleForOutcome('stale_feed'), 'price-freshness');
  assert.equal(ruleForOutcome('allowlist_refused'), 'allowlist');
  assert.equal(ruleForOutcome('fee_unknown'), 'no-silent-failure');
  const record = failureRecordFor({ nowMs: 5, code: 'chenzo_gate', reason: 'no yes', item: { id: 'route:x' }, pairKey: 'base:x', health: 'alive' });
  assert.deepEqual(record, { atMs: 5, code: 'chenzo_gate', rule: 'chenzo-money-gate', reason: 'no yes', itemId: 'route:x', pairKey: 'base:x', health: 'alive' });
  const ctx = deps({ allowSubmit: true, chenzoConfirmed: false });
  const outcome = await runContinuousCycle(initialRunnerState({ walletBalanceUsd: 1000, gasPerAttemptUsd: 1, windowNetUsd: 10, startedAtMs: 999_000 }), ctx.deps, queueWith());
  assert.equal(outcome.code, 'chenzo_gate');
  assert.equal(ctx.failures.length, 1);
  assert.equal(ctx.failures[0]?.rule, 'chenzo-money-gate');
  assert.match(ctx.failures[0]?.reason ?? '', /Chenzo yes/);
});

test('continuous runner refuses a disallowed route, an oversized ticket, gas above the ceiling and stale reads', async () => {
  const start = initialRunnerState({ walletBalanceUsd: 1000, gasPerAttemptUsd: 1, windowNetUsd: 10, startedAtMs: 999_000 });
  const cases: { name: string; overrides: Partial<ContinuousRunnerDeps>; code: string }[] = [
    { name: 'allowlist', overrides: { freshQuotes: async () => [quote('100', COSTS, { routeAllowed: false }), quote('101')] }, code: 'allowlist_refused' },
    { name: 'size', overrides: { freshQuotes: async () => [quote('100', COSTS, { sizeUsd: 100_000 }), quote('101', COSTS, { sizeUsd: 100_000 })] }, code: 'size_limit' },
    {
      name: 'gas',
      overrides: {
        freshQuotes: async () => {
          const costs = { ...COSTS, grossOutputUsd: 1205, baseFeeUsd: 200 };
          return [quote('100', costs), quote('101', costs)];
        },
      },
      code: 'gas_cap',
    },
    {
      name: 'stale',
      overrides: {
        freshQuotes: async () => {
          const qs = [quote('100'), quote('101')];
          qs[1] = { ...qs[1]!, readAtMs: 1_000_000 - 10_000 };
          return qs;
        },
      },
      code: 'stale_feed',
    },
  ];
  for (const entry of cases) {
    const ctx = deps({ allowSubmit: true, ...entry.overrides });
    const outcome = await runContinuousCycle(start, ctx.deps, queueWith());
    assert.equal(outcome.code, entry.code, entry.name);
    assert.equal(ctx.failures.length, 1, entry.name);
  }
});

test('continuous runner stops on kill switch, halves hurting size and restores only after a measured win', async () => {
  const start = initialRunnerState({ walletBalanceUsd: 1000, gasPerAttemptUsd: 1, windowNetUsd: 10, startedAtMs: 999_000 });
  const stopped = deps({ allowSubmit: true, killSwitch: () => ({ engaged: true, reason: 'STOP flag' }) });
  const killed = await runContinuousCycle(start, stopped.deps, queueWith());
  assert.equal(killed.code, 'kill_switch');
  assert.equal(stopped.failures[0]?.rule, 'kill-switch');
  assert.equal(killed.state.attempts, 0);

  const win = deps({ allowSubmit: true });
  const won = await runContinuousCycle({ ...start, sizeMultiplier: 0.5 }, win.deps, queueWith());
  assert.equal(won.code, 'submitted');
  assert.equal(won.state.sizeMultiplier, 1);

  const hurting = deps({ allowSubmit: true });
  const hurt = await runContinuousCycle({ ...start, windowNetUsd: -500 }, hurting.deps, queueWith());
  assert.equal(hurt.health.state, 'hurting');
  assert.ok(hurt.state.sizeMultiplier <= 0.5);
});

test('continuous runner makes a route cold after three reverts and blacklists its pair after the second cold trip', async () => {
  const queue = queueWith();
  const poor = { ...COSTS, grossOutputUsd: 1002.8 };
  let ctx: ReturnType<typeof deps>;
  ctx = deps({
    allowSubmit: true,
    freshQuotes: async () => {
      const readAtMs = ctx.nowRef() - 100;
      return [quote('100', poor, { readAtMs }), quote('101', poor, { readAtMs })];
    },
  });
  let state = initialRunnerState({ walletBalanceUsd: 1000, gasPerAttemptUsd: 1, windowNetUsd: 10, startedAtMs: 999_000 });
  let outcome;
  for (let i = 0; i < 3; i += 1) {
    outcome = await runContinuousCycle(state, ctx.deps, queue);
    state = outcome.state;
    if (i < 2) {
      assert.equal(outcome.code, 'net_not_positive');
      assert.equal((state.lossStreak['route:base:weth-usdc'] ?? 0), i + 1);
      ctx.advance(2 * 60_000);
    }
  }
  assert.equal(outcome?.code, 'loss_streak');
  assert.equal(state.routeColdTrips['route:base:weth-usdc'], 1);
  assert.ok(state.pairCooldownUntilMs['base:WETH/USDC'] !== undefined || state.routeBackoffUntilMs['route:base:weth-usdc'] !== undefined);
  ctx.advance(2 * 60_000);
  for (let i = 0; i < 3; i += 1) {
    outcome = await runContinuousCycle(state, ctx.deps, queue);
    state = outcome.state;
    if (i < 2) ctx.advance(2 * 60_000);
  }
  assert.equal(outcome?.code, 'pair_blacklisted');
  assert.equal(state.pairBlacklist['base:WETH/USDC'], true);
  const blocked = await runContinuousCycle(state, ctx.deps, queue);
  assert.equal(blocked.code, 'pair_blacklisted');
});

const liveBase: KeeperLiveSendInput = {
  nowMs: 1_000_000,
  argv: ['node', 'src/index.ts', '--confirm'],
  env: { DRY_RUN: 'false' },
  dryRun: false,
  chenzoConfirmed: true,
  stopFlag: false,
  heartbeatAgeMs: 100,
  operatorBalanceWei: 10n * 10n ** 18n,
  ethUsd: 3000,
  attemptGasUsd: 5,
  gasUsdToday: 0,
  routeAllowed: true,
  lenderAllowed: true,
  lenderDocsIngested: true,
  forkDryRunPassed: true,
  profitRecipient: OWNER,
  owner: OWNER,
  sizeUsd: 1000,
  poolDepthUsd: 100_000,
  lenderLimitUsd: 5000,
  sizeMultiplier: 1,
  health: 'alive',
  consecutiveFailures: 0,
  pairBlacklisted: false,
};

test('keeper live send passes only when every fire rule holds', () => {
  assert.deepEqual(evaluateKeeperLiveSend(liveBase), { ok: true });
});

test('keeper live send refuses closed on every fire guardrail trip or missing proof', () => {
  const cases: Array<{ name: string; overrides: Partial<KeeperLiveSendInput>; code: string }> = [
    { name: 'kill switch STOP file', overrides: { stopFlag: true }, code: 'kill_switch' },
    { name: 'heartbeat missing', overrides: { heartbeatAgeMs: undefined }, code: 'kill_switch' },
    { name: 'heartbeat stale', overrides: { heartbeatAgeMs: 30_001 }, code: 'kill_switch' },
    { name: 'dry run cannot send', overrides: { dryRun: true }, code: 'chenzo_gate' },
    { name: 'Chenzo yes missing', overrides: { chenzoConfirmed: false }, code: 'chenzo_gate' },
    { name: 'DRY_RUN env not false', overrides: { env: { DRY_RUN: 'true' } }, code: 'chenzo_gate' },
    { name: 'wallet below one gas attempt', overrides: { operatorBalanceWei: 1n }, code: 'wallet_floor' },
    { name: 'per-attempt gas cap', overrides: { attemptGasUsd: 200 }, code: 'gas_cap' },
    { name: 'daily gas cap', overrides: { gasUsdToday: 140, attemptGasUsd: 20 }, code: 'daily_gas_cap' },
    { name: 'route not allowlisted', overrides: { routeAllowed: false }, code: 'allowlist_refused' },
    { name: 'lender docs missing', overrides: { lenderDocsIngested: false }, code: 'allowlist_refused' },
    { name: 'fork dry run missing', overrides: { forkDryRunPassed: false }, code: 'allowlist_refused' },
    { name: 'dead wallet', overrides: { health: 'dead' }, code: 'dead' },
    { name: 'loss streak limit', overrides: { consecutiveFailures: 3 }, code: 'loss_streak' },
    { name: 'pair blacklisted', overrides: { pairBlacklisted: true }, code: 'pair_blacklisted' },
    { name: 'pool depth missing', overrides: { poolDepthUsd: undefined }, code: 'size_limit' },
    { name: 'size above measured cap', overrides: { sizeUsd: 1_000_000 }, code: 'size_limit' },
  ];
  for (const entry of cases) {
    const verdict = evaluateKeeperLiveSend({ ...liveBase, ...entry.overrides });
    assert.equal(verdict.ok, false, entry.name);
    assert.equal((verdict as { code: string }).code, entry.code, entry.name);
  }
});

test('the keeper live sender calls the fire guardrail gate before every broadcast path', () => {
  const source = readFileSync('src/keeper.ts', 'utf8');
  const gate = source.indexOf('evaluateKeeperLiveSend(');
  assert.ok(gate >= 0, 'src/keeper.ts must call evaluateKeeperLiveSend');
  assert.ok(source.includes('if (!fire.ok)'), 'a fire refusal must stop the send');
  for (const token of ['sendAndCharge(() =>', 'wallet.sendRawTransaction(', 'sendBundle(prepared, best']) {
    const at = source.indexOf(token);
    assert.ok(at >= 0, `src/keeper.ts must keep the live send path ${token}`);
    assert.ok(gate < at, `evaluateKeeperLiveSend must run before ${token}`);
  }
});
