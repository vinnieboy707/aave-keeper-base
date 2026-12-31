// PURPOSE: Test file that checks system one.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Address } from 'viem';
import type { FeeBid } from '../src/gas-bid.js';
import type { Opportunity } from '../src/market.js';
import type { Policy, PolicyState } from '../src/policy.js';
import { hotRoute, REPLAY_MAX_ATTEMPTS } from '../src/replay.js';
import type {
  FreshReplayQuote,
  ReplayAttemptResult,
  ReplayLoopQuote,
} from '../src/replay-loop.js';
import { runReplayLoop } from '../src/replay-loop.js';
import {
  buildPriceFeedStatus,
  buildSystemOneAlert,
  checkLenderRequirements,
  deliverSystemOneAlerts,
  readPriceWebhook,
  runSystemOnePass,
  scanAllRoutes,
  isSystemOneChain,
  type LenderRequirementInput,
  type ScoutLender,
  type ScoutPair,
  type ScoutQuote,
  type ScoutRouteKey,
  type SystemOneAlert,
} from '../src/system-one.js';

const OWNER = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a';
const CONTRACT = '0x1111111111111111111111111111111111111111';
const POOL = '0x2222222222222222222222222222222222222222';
const CODE_HASH = '0x' + 'ab'.repeat(32);
const WETH = '0x4200000000000000000000000000000000000006';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const USER = '0x00000000000000000000000000000000000000a1' as Address;
const DEBT = '0x00000000000000000000000000000000000000b1' as Address;
const COLLATERAL = '0x00000000000000000000000000000000000000c1' as Address;
const TRIGGER_TIME = '2026-12-28T20:00:00.000Z';
const TRIGGER_MS = Date.parse(TRIGGER_TIME);

function quoteAt(offsetMs: number, overrides: Partial<ScoutQuote> = {}): ScoutQuote {
  return {
    ok: true,
    quoteId: `q-${offsetMs}`,
    readAtUtc: new Date(TRIGGER_MS + offsetMs).toISOString(),
    block: '123',
    grossOutputUsd: 1005,
    inputUsd: 1000,
    swapFeeLeg1Usd: 0.5,
    swapFeeLeg2Usd: 0.5,
    l2L1DataFeeUsd: 0,
    baseFeeUsd: 0.2,
    priorityFeeBidUsd: 0,
    ...overrides,
  };
}

const PAIRS: readonly ScoutPair[] = [
  {
    id: 'base:WETH/USDC',
    chain: 'base',
    chainId: 8453,
    tokenA: WETH,
    tokenB: USDC,
    venues: ['uniswap-v3'],
  },
];

const LENDERS: readonly ScoutLender[] = [
  { id: 'balancer-v2', name: 'Balancer V2', chains: ['base'], feeBps: 0 },
  { id: 'aave-v3', name: 'Aave V3', chains: ['base'], feeBps: 5 },
  {
    id: 'unknown-fee',
    name: 'Unknown fee lender',
    chains: ['base'],
    feeBps: null,
  },
  { id: 'mainnet-only', name: 'Mainnet only', chains: ['ethereum'], feeBps: 0 },
];

test('price webhook accepts a fresh price event and refuses action fields, zero and malformed events', () => {
  const valid = readPriceWebhook({
    source: 'aave-oracle',
    chain: 'base',
    block: '900',
    readAtUtc: TRIGGER_TIME,
    prices: [{ asset: WETH, priceRaw: '200000000000', decimals: 8 }],
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.event.block, '900');
    assert.equal(valid.event.prices[0]?.asset, WETH.toLowerCase());
  }

  const action = readPriceWebhook({
    source: 'price-api',
    chain: 'base',
    block: '900',
    readAtUtc: TRIGGER_TIME,
    prices: [{ asset: WETH, priceRaw: '1' }],
    send: true,
  });
  assert.equal(action.ok, false);
  if (!action.ok) assert.equal(action.code, 'action_refused');

  const zero = readPriceWebhook({
    source: 'chainlink',
    chain: 'base',
    block: '900',
    readAtUtc: TRIGGER_TIME,
    prices: [{ asset: WETH, priceRaw: '0' }],
  });
  assert.equal(zero.ok, false);
  if (!zero.ok) assert.equal(zero.code, 'zero_price');

  const empty = readPriceWebhook({
    source: 'venue-pool',
    chain: 'base',
    block: '900',
    readAtUtc: TRIGGER_TIME,
    prices: [],
  });
  assert.equal(empty.ok, false);

  const badTime = readPriceWebhook({
    source: 'venue-pool',
    chain: 'base',
    block: '900',
    readAtUtc: 'yesterday',
    prices: [{ asset: WETH, priceRaw: '1' }],
  });
  assert.equal(badTime.ok, false);
  if (!badTime.ok) assert.equal(badTime.code, 'bad_time');

  assert.equal(readPriceWebhook('not-an-object').ok, false);
});

test('price feed status records live sources and which sources need a key without printing any secret', () => {
  const env: NodeJS.ProcessEnv = {
    COINMARKETCAP_API_KEY: 'super-secret-value-1234',
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SECRET_KEY: 'another-secret-value-5678',
  };
  const report = buildPriceFeedStatus({
    env,
    readAt: TRIGGER_TIME,
    aave: { base: { status: 'LIVE', detail: 'getAssetsPrices at block 900', readAt: TRIGGER_TIME } },
    chainlink: {
      ethereum: { status: 'FAILED', detail: 'RPC timeout', readAt: TRIGGER_TIME },
    },
    venue: {
      chains: ['base'],
      read: { status: 'LIVE', detail: 'QuoterV2 WETH/USDC', readAt: TRIGGER_TIME },
    },
  });
  const byId = new Map(report.rows.map((row) => [row.id, row]));
  assert.equal(byId.get('aave-oracle:base')?.status, 'LIVE');
  assert.equal(byId.get('chainlink:ethereum')?.status, 'FAILED');
  assert.equal(byId.get('venue-pool')?.status, 'LIVE');
  assert.equal(byId.get('price-api:coinmarketcap')?.status, 'CONFIGURED');
  assert.equal(byId.get('price-api:cryptocompare')?.status, 'NEEDS_KEY');
  assert.equal(byId.get('supabase-relay')?.status, 'CONFIGURED');
  assert.equal(byId.get('price-webhook')?.status, 'CONFIGURED');
  const text = JSON.stringify(report);
  assert.equal(text.includes('super-secret-value-1234'), false);
  assert.equal(text.includes('another-secret-value-5678'), false);
  assert.equal(report.liveCount, 2);
  assert.equal(isSystemOneChain('base'), true);
  assert.equal(isSystemOneChain('solana'), false);
  assert.ok(report.needsKeyCount >= 1);
});

test('scanner walks every pair, venue, lender and both directions and passes only a fresh positive-net route', async () => {
  const seen: string[] = [];
  const result = await scanAllRoutes({
    trigger: { reason: 'new_block', chain: 'base', block: '123', readAtUtc: TRIGGER_TIME },
    pairs: PAIRS,
    lenders: LENDERS,
    quote: async (route: ScoutRouteKey) => {
      seen.push(`${route.venue}:${route.lenderId}:${route.direction}`);
      return quoteAt(0);
    },
  });
  assert.equal(seen.length, 4, 'two chains? no: one pair x one venue x two eligible lenders x two directions');
  assert.equal(result.combinations, 4);
  assert.equal(result.positive, 4);
  assert.equal(result.candidates.length, 4);
  assert.equal(result.candidates[0]?.route.lenderId, 'balancer-v2', 'cheapest fee ranks first');
  assert.ok(result.candidates.every((c) => c.netUsd > 0));
  assert.ok(result.rejected.some((r) => r.code === 'lender_fee_unknown'));
  assert.ok(result.rejected.some((r) => r.code === 'lender_not_on_chain'));
});

test('scanner refuses stale quotes, wrong-block quotes, failed quotes and zero or negative net', async () => {
  const cases: { name: string; quote: ScoutQuote; code: string }[] = [
    { name: 'stale', quote: quoteAt(-60_000), code: 'stale_quote' },
    { name: 'wrong block', quote: quoteAt(0, { block: '122' }), code: 'stale_quote' },
    { name: 'no id', quote: quoteAt(0, { quoteId: '' }), code: 'quote_failed' },
    { name: 'failed', quote: { ok: false, reason: 'rpc down' }, code: 'quote_failed' },
    { name: 'zero net', quote: quoteAt(0, { grossOutputUsd: 1001.2 }), code: 'net_not_positive' },
    { name: 'missing costs', quote: { ok: true, quoteId: 'q', readAtUtc: TRIGGER_TIME, block: '123' }, code: 'costs_missing' },
  ];
  for (const entry of cases) {
    const result = await scanAllRoutes({
      trigger: { reason: 'price_change', chain: 'base', block: '123', readAtUtc: TRIGGER_TIME },
      pairs: PAIRS,
      lenders: LENDERS,
      quote: () => entry.quote,
    });
    assert.equal(result.positive, 0, entry.name);
    assert.ok(result.rejected.some((r) => r.code === entry.code), `${entry.name}: expected ${entry.code}`);
  }
  const thrown = await scanAllRoutes({
    trigger: { reason: 'manual', chain: 'base', block: '123', readAtUtc: TRIGGER_TIME },
    pairs: PAIRS,
    lenders: LENDERS,
    quote: () => {
      throw new Error('quote exploded');
    },
  });
  assert.equal(thrown.positive, 0);
  assert.ok(thrown.rejected.some((r) => r.code === 'quote_failed' && r.reason.includes('quote exploded')));
});

function requirementInput(overrides: Partial<LenderRequirementInput> = {}): LenderRequirementInput {
  return {
    chain: 'base',
    chainId: 8453,
    chosenLenderId: 'balancer-v2',
    lenderChainId: 8453,
    expectedPool: POOL,
    configuredPool: POOL,
    feeBps: 0,
    maxFlashFeeBps: 10,
    liveBalanceRaw: '5000000000000000000000',
    liveBalanceReadAtUtc: TRIGGER_TIME,
    requiredAmountRaw: '1000000000000000000',
    pathAllowed: true,
    allowlistCheckedBlock: '123',
    initiator: CONTRACT,
    contractAddress: CONTRACT,
    repaymentSameTxSupported: true,
    repaymentEvidence: 'contract repays in the flash callback in the same transaction',
    contractCodeHash: CODE_HASH,
    expectedCodeHash: CODE_HASH,
    owner: OWNER,
    profitRecipient: OWNER,
    ...overrides,
  };
}

test('every lender requirement passes when all live checks hold', () => {
  const result = checkLenderRequirements(requirementInput());
  assert.equal(result.ok, true);
  assert.equal(result.code, 'ok');
  assert.equal(result.checks.length, 8);
  assert.ok(result.checks.every((check) => check.ok));
});

test('each lender requirement fails with its own loud reason code', () => {
  const cases: { code: string; overrides: Partial<LenderRequirementInput> }[] = [
    { code: 'lender_capacity', overrides: { liveBalanceRaw: '10', requiredAmountRaw: '1000' } },
    { code: 'lender_capacity', overrides: { liveBalanceRaw: null } },
    { code: 'lender_fee', overrides: { feeBps: null } },
    { code: 'lender_fee', overrides: { feeBps: 50, maxFlashFeeBps: 10 } },
    { code: 'lender_pool', overrides: { configuredPool: '0x3333333333333333333333333333333333333333' } },
    { code: 'lender_pool', overrides: { lenderChainId: 1 } },
    { code: 'path_not_allowed', overrides: { pathAllowed: false } },
    { code: 'path_not_allowed', overrides: { allowlistCheckedBlock: null } },
    { code: 'initiator', overrides: { initiator: USER } },
    { code: 'same_tx_repayment', overrides: { repaymentSameTxSupported: false } },
    { code: 'contract_code', overrides: { contractCodeHash: null } },
    { code: 'contract_code', overrides: { contractCodeHash: '0x' + 'cd'.repeat(32) } },
    { code: 'owner_payout', overrides: { profitRecipient: USER } },
  ];
  for (const entry of cases) {
    const result = checkLenderRequirements(requirementInput(entry.overrides));
    assert.equal(result.ok, false, JSON.stringify(entry.overrides));
    assert.equal(result.code, entry.code, JSON.stringify(entry.overrides));
    assert.ok(result.checks.some((check) => !check.ok && check.code === entry.code));
  }
});

test('alerts are built for a profitable route, a send and a refusal with their key facts', () => {
  const route = buildSystemOneAlert({
    kind: 'route_profitable',
    chain: 'base',
    subject: 'base:WETH/USDC',
    detail: 'net $3.80 on balancer-v2',
    numbers: { netUsd: 3.8 },
    atUtc: TRIGGER_TIME,
  });
  assert.equal(route.kind, 'route_profitable');
  assert.equal(route.level, 'info');
  assert.match(route.message, /route profitable/);
  const send = buildSystemOneAlert({
    kind: 'send',
    chain: 'base',
    subject: 'base:WETH/USDC',
    detail: 'tx 0xabc',
    atUtc: TRIGGER_TIME,
  });
  assert.equal(send.level, 'warn');
  const refusal = buildSystemOneAlert({
    kind: 'refusal',
    chain: 'base',
    subject: 'base:WETH/USDC',
    detail: 'lender_capacity: short balance',
    atUtc: TRIGGER_TIME,
  });
  assert.equal(refusal.level, 'error');
  assert.match(refusal.message, /lender_capacity/);
});

test('alert delivery says NOT_SENT_NO_DELIVERY_CHANNEL without channels, sends when configured and reports failures', async () => {
  const alerts = [
    buildSystemOneAlert({
      kind: 'send',
      chain: 'base',
      subject: 'base:WETH/USDC',
      detail: 'tx 0xabc',
      atUtc: TRIGGER_TIME,
    }),
  ];
  const none = await deliverSystemOneAlerts(alerts, {});
  assert.equal(none[0]?.status, 'NOT_SENT_NO_DELIVERY_CHANNEL');

  const sent: string[] = [];
  const ok = await deliverSystemOneAlerts(alerts, { ALERT_WEBHOOK_URL: 'https://example.invalid/hook' }, async (_cfg, event) => {
    sent.push(event.message);
  });
  assert.equal(ok[0]?.status, 'SENT');
  assert.equal(sent.length, 1);

  const failed = await deliverSystemOneAlerts(alerts, { ALERT_WEBHOOK_URL: 'https://example.invalid/hook' }, async () => {
    throw new Error('webhook HTTP 500');
  });
  assert.equal(failed[0]?.status, 'FAILED');
  assert.match(failed[0]?.detail ?? '', /webhook HTTP 500/);

  const halfConfigured = await deliverSystemOneAlerts(alerts, {
    ALERT_NTFY_URL: 'https://ntfy.sh',
  });
  assert.equal(halfConfigured[0]?.status, 'FAILED');
  assert.match(halfConfigured[0]?.detail ?? '', /half-configured/);
});

function policy(overrides: Partial<Policy> = {}): Policy {
  return {
    version: 2,
    maxDebtToCoverUsd: 100000,
    maxDailyRepayUsd: 100000,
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

function freshState(): PolicyState {
  return {
    day: '2026-12-28',
    repaidUsdToday: 0,
    gasUsdToday: 0,
    consecutiveFailures: 0,
    raceLosses: 0,
    lastSendAt: 0,
    halted: false,
  };
}

function replayOpp(): Opportunity {
  return {
    user: USER,
    healthFactor: 0.98,
    debtAsset: { symbol: 'USDC', address: DEBT },
    collateralAsset: { symbol: 'WETH', address: COLLATERAL },
    debtToCover: BigInt('1000000000000000000'),
    debtToCoverUsd: 1000,
    bonusBps: 500,
    grossBonusUsd: 25,
    gasUsd: 1,
    slippageUsd: 2,
    netUsd: 3.5,
    walletBalance: 0n,
    affordable: true,
    loanSource: 'Balancer',
  };
}

function replayBid(): FeeBid {
  return {
    maxFeePerGas: 10n,
    maxPriorityFeePerGas: 1n,
    worstCaseGasUsd: 0.5,
    worstCaseNetUsd: 3,
    ethUsd: 3000,
  };
}

function passDeps(overrides: Partial<Parameters<typeof runSystemOnePass>[0]> = {}) {
  const alerts: SystemOneAlert[] = [];
  const replayRoute = hotRoute(
    {
      user: USER,
      debtAsset: DEBT,
      collateralAsset: COLLATERAL,
      debtSymbol: 'WETH',
      collateralSymbol: 'USDC',
      netUsd: 3.8,
      chainId: 8453,
      venue: 'uniswap-v3',
      size: '1000000000000000000',
    },
    TRIGGER_MS,
  );
  const base: Parameters<typeof runSystemOnePass>[0] = {
    trigger: { reason: 'new_block', chain: 'base', block: '123', readAtUtc: TRIGGER_TIME },
    pairs: PAIRS,
    lenders: LENDERS,
    quote: () => quoteAt(0),
    floorUsd: 0,
    owner: OWNER,
    requirement: () => checkLenderRequirements(requirementInput()),
    sendGate: { open: true, reason: 'confirmed' },
    submit: async () => ({
      ok: true,
      txHash: '0xabc',
      owner: OWNER,
      profitRecipient: OWNER,
      repayAmountRaw: '1000500000',
      requiredRepayRaw: '1000500000',
      profitRaw: '3800000',
    }),
    replay: {
      route: replayRoute,
      policy: policy(),
      state: freshState,
      freshQuote: async () => ({ ok: false, reason: 'no more gap' }),
      send: async () => ({ kind: 'failed', reason: 'not called' }),
    },
    now: () => TRIGGER_MS,
    alert: (alert) => alerts.push(alert),
    ...overrides,
  };
  return { base, alerts, replayRoute };
}

test('pass with no positive route never calls the executor and says no_positive_route', async () => {
  let submitCalls = 0;
  let requirementCalls = 0;
  const { base, alerts } = passDeps({
    quote: () => quoteAt(0, { grossOutputUsd: 1000 }),
    submit: async () => {
      submitCalls += 1;
      return {
        ok: true,
        owner: OWNER,
        profitRecipient: OWNER,
        repayAmountRaw: '1',
        requiredRepayRaw: '1',
        profitRaw: '1',
      };
    },
    requirement: () => {
      requirementCalls += 1;
      return checkLenderRequirements(requirementInput());
    },
  });
  const result = await runSystemOnePass(base);
  assert.equal(result.code, 'no_positive_route');
  assert.equal(result.positive, 0);
  assert.equal(submitCalls, 0);
  assert.equal(requirementCalls, 0);
  assert.equal(alerts.length, 0);
});

test('pass refuses loudly with the lender requirement code, alerts it and never submits', async () => {
  let submitCalls = 0;
  const { base, alerts } = passDeps({
    requirement: () => checkLenderRequirements(requirementInput({ liveBalanceRaw: '1', requiredAmountRaw: '1000' })),
    submit: async () => {
      submitCalls += 1;
      throw new Error('must not submit');
    },
  });
  const result = await runSystemOnePass(base);
  assert.equal(result.code, 'refused');
  assert.equal(result.refusalCode, 'lender_capacity');
  assert.equal(submitCalls, 0);
  assert.ok(alerts.some((a) => a.kind === 'route_profitable'));
  assert.ok(alerts.some((a) => a.kind === 'refusal' && a.message.includes('lender_capacity')));
});

test('pass refuses a closed send gate and an unverified receipt before replay', async () => {
  const closed = passDeps({ sendGate: { open: false, reason: 'DRY_RUN is true' } });
  const closedResult = await runSystemOnePass(closed.base);
  assert.equal(closedResult.code, 'refused');
  assert.equal(closedResult.refusalCode, 'send_gate_closed');
  assert.equal(closedResult.replayStop, undefined);

  const badReceipt = passDeps({
    submit: async () => ({
      ok: true,
      txHash: '0xabc',
      owner: OWNER,
      profitRecipient: USER,
      repayAmountRaw: '1000500000',
      requiredRepayRaw: '1000500000',
      profitRaw: '3800000',
    }),
  });
  const receiptResult = await runSystemOnePass(badReceipt.base);
  assert.equal(receiptResult.code, 'refused');
  assert.equal(receiptResult.refusalCode, 'owner_mismatch');
  assert.equal(receiptResult.replayStop, undefined);
});

test('pass submits a positive route, proves repayment, alerts the send, then replays fresh quotes until two reverts', async () => {
  let loop = 0;
  const quoteIds: string[] = [];
  let bids = 0;
  const replayRoute = hotRoute(
    {
      user: USER,
      debtAsset: DEBT,
      collateralAsset: COLLATERAL,
      debtSymbol: 'WETH',
      collateralSymbol: 'USDC',
      netUsd: 3.8,
      chainId: 8453,
      venue: 'uniswap-v3',
      size: '1000000000000000000',
    },
    TRIGGER_MS,
  );
  const { base, alerts } = passDeps({
    replay: {
      route: replayRoute,
      policy: policy(),
      state: freshState,
      freshQuote: async () => {
        loop += 1;
        quoteIds.push(`replay-${loop}`);
        return {
          ok: true,
          quote: {
            id: `replay-${loop}`,
            readAt: new Date(TRIGGER_MS + loop * 1000).toISOString(),
            chainId: 8453,
            routeKey: replayRoute.key,
            venue: 'uniswap-v3',
            size: '1000000000000000000',
            debtUsd: 1000,
            netUsd: 3.5,
            worstCaseGasUsd: 0.5,
            operatorBalanceWei: 10n ** 18n,
            gasCostWei: 1n,
            reserveWei: 1n,
            opp: replayOpp(),
            bid: replayBid(),
          } satisfies ReplayLoopQuote,
        } satisfies FreshReplayQuote;
      },
      send: async () => {
        bids += 1;
        return { kind: 'revert', reason: 'simulation reverted' } satisfies ReplayAttemptResult;
      },
      wait: async () => undefined,
    },
  });
  const result = await runSystemOnePass(base);
  assert.equal(result.code, 'completed');
  assert.equal(result.txHash, '0xabc');
  assert.equal(result.replayStop?.reason, 'two_reverts');
  assert.equal(bids, 2, 'two reverts stop the replay loop');
  assert.equal(quoteIds.length, 2, 'a fresh quote was read on every pass');
  assert.ok(alerts.some((a) => a.kind === 'send' && a.message.includes('0xabc')));
  assert.ok(alerts.some((a) => a.kind === 'refusal' && a.message.includes('revert')));
  assert.ok(alerts.some((a) => a.kind === 'replay_stop' && a.message.includes('two_reverts')));
  assert.ok(result.alerts.length >= 4);
});

test('the replay loop stops at the attempt cap with a hard limit when the route keeps paying', async () => {
  const replayRoute = hotRoute(
    {
      user: USER,
      debtAsset: DEBT,
      collateralAsset: COLLATERAL,
      debtSymbol: 'WETH',
      collateralSymbol: 'USDC',
      netUsd: 3.8,
      chainId: 8453,
      venue: 'uniswap-v3',
      size: '1000000000000000000',
    },
    TRIGGER_MS,
  );
  let loop = 0;
  let sends = 0;
  const record = await runReplayLoop({
    route: replayRoute,
    policy: policy(),
    state: freshState,
    freshQuote: async () => {
      loop += 1;
      return {
        ok: true,
        quote: {
          id: `q-${loop}`,
          readAt: new Date(TRIGGER_MS + loop * 1000).toISOString(),
          chainId: 8453,
          routeKey: replayRoute.key,
          venue: 'uniswap-v3',
          size: '1000000000000000000',
          debtUsd: 1000,
          netUsd: 3.5,
          worstCaseGasUsd: 0.5,
          operatorBalanceWei: 10n ** 18n,
          gasCostWei: 1n,
          reserveWei: 1n,
          opp: replayOpp(),
          bid: replayBid(),
        },
      };
    },
    send: async () => {
      sends += 1;
      return { kind: 'success', netUsd: 3.5, txHash: `0x${sends}` };
    },
    maxAttempts: 2,
    now: () => TRIGGER_MS,
    onStop: () => undefined,
  });
  assert.equal(record.reason, 'attempt_limit');
  assert.equal(record.loop, 2);
  assert.equal(REPLAY_MAX_ATTEMPTS > 2, true);
});
