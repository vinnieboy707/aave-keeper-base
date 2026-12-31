// PURPOSE: Test file that checks arbitrage.test for aave-keeper-base.
/**
 * m264: arbitrage opportunity source, beside liquidations.
 *
 * Each rule is tested on its own: net math, the zero-line profit floor (net above zero), the
 * shared caps, the two-revert stop, the loud FAILED quote, the send gate
 * (--confirm and DRY_RUN=true by default) and the read-only replay loop. The
 * last test guards the docs, sources and wiring so a missing piece fails.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { decodeFunctionData, parseAbi } from 'viem';
import {
  ARB_EXECUTABLE_PAIRS,
  ARB_MAX_CONSECUTIVE_REVERTS,
  ARB_PAIRS,
  ARB_READ_ONLY_MESSAGE,
  arbExecutablePairForChain,
  buildArbExecuteRoute,
  encodeArbExecuteRoute,
  type ArbExecutablePair,
  arbCapVerdict,
  arbFloorVerdict,
  arbOpportunitySource,
  arbPairForChain,
  arbReadOnlyGuard,
  arbSendGate,
  arbTokenToUsd,
  computeArbNet,
  evaluateArbDirection,
  recordArbRevert,
  runArbReplay,
  type ArbDirectionInput,
  type ArbPair,
  type ArbQuote,
  type ArbQuoteFn,
} from '../src/arbitrage.js';
import { loadPolicy, type PolicyState } from '../src/policy.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');

const PAIR = ARB_PAIRS[0] as ArbPair;
const POLICY = loadPolicy(join(ROOT, 'policy.json'));
const ZERO_STATE: PolicyState = {
  day: '2026-12-22',
  repaidUsdToday: 0,
  gasUsdToday: 0,
  consecutiveFailures: 0,
  raceLosses: 0,
  lastSendAt: 0,
  halted: false,
};

const STAMP = {
  readAtUtc: '2026-12-22T03:30:00.000Z',
  readAtLosAngeles: '2026-12-21 07:30 PM PST',
};

function okQuote(venueId: string, amountIn: bigint, amountOut: bigint, gasUnits = '100000', feeBps = 5): ArbQuote {
  return {
    ok: true,
    venueId,
    chainId: PAIR.chainId,
    tokenIn: '',
    tokenOut: '',
    amountIn: amountIn.toString(),
    amountOut: amountOut.toString(),
    feeBps,
    gasUnits,
    source: `test quoter for ${venueId}`,
    ...STAMP,
  };
}

function failedQuote(venueId: string, reason: string): ArbQuote {
  return {
    ok: false,
    status: 'FAILED',
    venueId,
    chainId: PAIR.chainId,
    tokenIn: '',
    tokenOut: '',
    amountIn: '1',
    reason,
    source: `test quoter for ${venueId}`,
    ...STAMP,
  };
}

/** A profitable fake: 1 WETH at $1000 -> 1005 USDC -> 1.008 WETH. */
const profitableQuote: ArbQuoteFn = async ({ venue, tokenIn, amountIn }) => {
  if (tokenIn.toLowerCase() === PAIR.base.toLowerCase()) return okQuote(venue.id, amountIn, 1005_000000n);
  return okQuote(venue.id, amountIn, 1_008_000_000_000_000_000n);
};

function directionInput(overrides: Partial<ArbDirectionInput> = {}): ArbDirectionInput {
  return {
    pair: PAIR,
    from: PAIR.venueA,
    to: PAIR.venueB,
    amountIn: 1_000_000_000_000_000_000n,
    amountInUsd: 1000,
    prices: { baseUsd: 1000, quoteUsd: 1 },
    quote: profitableQuote,
    flashFeeBps: 5,
    gasPriceWei: 1_000_000_000n, // 1 gwei
    ethUsd: 1000,
    l1FeeUsd: 0.001,
    slippageBps: 30,
    ...overrides,
  };
}

test('net math: gap minus both swap fees, flash fee, gas, L1 and slippage', () => {
  const net = computeArbNet({
    amountInUsd: 500,
    leg1OutUsd: 499.9,
    leg2OutUsd: 500.2,
    leg1FeeBps: 5,
    leg2FeeBps: 1.38,
    flashFeeBps: 5,
    gasUsd: 0.0025,
    l1FeeUsd: 0.000001,
    slippageBps: 30,
  });
  assert.equal(net.gapUsd, 0.2);
  assert.equal(net.swapFeeUsd, 0.3189862);
  assert.equal(net.flashFeeUsd, 0.25);
  assert.equal(net.gasUsd, 0.0025);
  assert.equal(net.l1FeeUsd, 0.000001);
  assert.equal(net.slippageUsd, 1.5);
  assert.equal(net.netUsd, -1.8714872);
  assert.equal(
    net.netUsd,
    Math.round((net.gapUsd - net.swapFeeUsd - net.flashFeeUsd - net.gasUsd - net.l1FeeUsd - net.slippageUsd) * 1e8) / 1e8,
  );
  assert.throws(
    () => computeArbNet({ amountInUsd: Number.NaN, leg1OutUsd: 1, leg2OutUsd: 1, leg1FeeBps: 5, leg2FeeBps: 5, flashFeeBps: 5, gasUsd: 0, l1FeeUsd: 0, slippageBps: 0 }),
    /amountInUsd must be a finite, non-negative number/,
  );
  assert.equal(arbTokenToUsd(1005_000000n, 6, 1), 1005);
});

test('floor: net must be above zero after gas (m321 zero line)', () => {
  const floor = arbFloorVerdict({ netUsd: 0.01, gasUsd: 0.5 });
  assert.equal(floor.ok, true);
  assert.equal(floor.floorUsd, 0);
  const refused = arbFloorVerdict({ netUsd: 0, gasUsd: 0.5 });
  assert.equal(refused.ok, false);
  assert.equal(refused.ok === false ? refused.rule : '', 'minProfitOverGasUsd');
  assert.equal(refused.floorUsd, 0);
  // The route's own floor check is the zero line after costs.
  return evaluateArbDirection(directionInput()).then((route) => {
    assert.equal(route.status, 'OK');
    if (route.status !== 'OK') return;
    assert.equal(route.floor.floorUsd, 0);
    assert.equal(route.floor.ok, route.net.netUsd > 0);
  });
});

test('cap: policy trade, gas and daily caps refuse the route', () => {
  assert.equal(arbCapVerdict(POLICY, { debtUsd: 1_000, gasUsd: 1 }, ZERO_STATE).ok, true);
  const trade = arbCapVerdict(POLICY, { debtUsd: POLICY.maxDebtToCoverUsd + 1, gasUsd: 1 }, ZERO_STATE);
  assert.equal(trade.ok, false);
  assert.equal(trade.ok === false ? trade.rule : '', 'maxDebtToCoverUsd');
  assert.equal(trade.ok === false ? trade.overridable : false, true);
  const gas = arbCapVerdict(POLICY, { debtUsd: 1, gasUsd: POLICY.maxGasUsd + 1 }, ZERO_STATE);
  assert.equal(gas.ok, false);
  assert.equal(gas.ok === false ? gas.rule : '', 'maxGasUsd');
  const daily = arbCapVerdict(POLICY, { debtUsd: 1, gasUsd: 1 }, { ...ZERO_STATE, gasUsdToday: POLICY.maxDailyGasUsd });
  assert.equal(daily.ok, false);
  assert.equal(daily.ok === false ? daily.rule : '', 'maxDailyGasUsd');
  assert.equal(daily.ok === false ? daily.overridable : true, false);
});

test('two reverts in a row stop the route and a success resets the count', async () => {
  assert.equal(ARB_MAX_CONSECUTIVE_REVERTS, 2);
  assert.deepEqual(recordArbRevert(0, 'revert'), { consecutiveReverts: 1, stop: false });
  const second = recordArbRevert(1, 'revert');
  assert.equal(second.stop, true);
  assert.equal(second.consecutiveReverts, 2);
  assert.match(second.reason ?? '', /2 reverts in a row/);
  assert.deepEqual(recordArbRevert(1, 'success'), { consecutiveReverts: 0, stop: false });

  let sends = 0;
  let quotes = 0;
  const result = await runArbReplay({
    policy: POLICY,
    state: () => ZERO_STATE,
    freshQuote: async () => {
      quotes += 1;
      return { ok: true, quoteId: `q${quotes}`, netUsd: 5, gasUsd: 0.05, debtUsd: 1000, worstCaseGasUsd: 0.05 };
    },
    send: async () => {
      sends += 1;
      return 'revert';
    },
    gate: arbSendGate({ argv: ['--confirm'], env: { DRY_RUN: 'false' } }),
  });
  assert.equal(result.stop, 'two_reverts');
  assert.equal(result.attempts, 2);
  assert.equal(sends, 2);
  assert.equal(result.reverts, 2);
  assert.ok(result.atUtc.endsWith('Z'));
  assert.match(result.atLosAngeles, /PST|PDT/);
});

test('failed live quote is reported FAILED and never zero', async () => {
  const leg1 = await evaluateArbDirection(
    directionInput({ quote: async ({ venue }) => failedQuote(venue.id, 'execution reverted: Unexpected error') }),
  );
  assert.equal(leg1.status, 'FAILED');
  if (leg1.status === 'FAILED') {
    assert.equal(leg1.leg, 1);
    assert.match(leg1.reason, /FAILED: execution reverted: Unexpected error/);
    assert.equal('net' in leg1, false);
    assert.equal('best' in leg1, false);
    assert.equal(leg1.quotes[0]?.ok, false);
    assert.equal(leg1.quotes[0]?.ok === false ? leg1.quotes[0].status : '', 'FAILED');
    assert.equal('amountOut' in (leg1.quotes[0] ?? {}), false);
  }

  const leg2 = await evaluateArbDirection(
    directionInput({
      quote: async ({ venue, tokenIn, amountIn }) =>
        tokenIn.toLowerCase() === PAIR.base.toLowerCase()
          ? okQuote(venue.id, amountIn, 1005_000000n)
          : failedQuote(venue.id, 'HTTP 503 from RPC'),
    }),
  );
  assert.equal(leg2.status, 'FAILED');
  if (leg2.status === 'FAILED') {
    assert.equal(leg2.leg, 2);
    assert.match(leg2.reason, /leg 2 .* FAILED: HTTP 503 from RPC/);
    assert.equal('net' in leg2, false);
  }

  // A quoter that returns zero is also a failure, not a free leg.
  const zero = await evaluateArbDirection(
    directionInput({ quote: async ({ venue, amountIn }) => okQuote(venue.id, amountIn, 0n) }),
  );
  assert.equal(zero.status, 'FAILED');
  if (zero.status === 'FAILED') assert.match(zero.reason, /not a positive integer/);

  // Missing gas estimate is a failure too: gas is never assumed zero.
  const noGas = await evaluateArbDirection(
    directionInput({
      quote: async ({ venue, tokenIn, amountIn }) => {
        const q = tokenIn.toLowerCase() === PAIR.base.toLowerCase() ? okQuote(venue.id, amountIn, 1005_000000n) : okQuote(venue.id, amountIn, 1_008_000_000_000_000_000n);
        delete (q as { gasUnits?: string }).gasUnits;
        return q;
      },
    }),
  );
  assert.equal(noGas.status, 'FAILED');
  if (noGas.status === 'FAILED') assert.match(noGas.reason, /gas estimate missing/);

  const scan = await arbOpportunitySource({
    pair: PAIR,
    amountIn: 1_000_000_000_000_000_000n,
    amountInUsd: 1000,
    prices: { baseUsd: 1000, quoteUsd: 1 },
    quote: async ({ venue }) => failedQuote(venue.id, 'RPC down'),
    flashFeeBps: 5,
    gasPriceWei: 1_000_000_000n,
    ethUsd: 1000,
    l1FeeUsd: 0.001,
    slippageBps: 30,
  });
  assert.equal(scan.status, 'FAILED');
  assert.equal(scan.best, undefined);
  assert.equal(scan.routes.every((route) => route.status === 'FAILED'), true);
});

test('no send without --confirm', async () => {
  const gate = arbSendGate({ argv: [], env: { DRY_RUN: 'false' } });
  assert.equal(gate.allowed, false);
  assert.equal(gate.dryRun, false);
  assert.match(gate.allowed ? '' : gate.reason, /needs --confirm/);

  let sends = 0;
  const result = await runArbReplay({
    policy: POLICY,
    state: () => ZERO_STATE,
    freshQuote: async () => ({ ok: true, quoteId: 'q1', netUsd: 5, gasUsd: 0.05, debtUsd: 1000, worstCaseGasUsd: 0.05 }),
    send: async () => {
      sends += 1;
      return 'success';
    },
    gate,
  });
  assert.equal(result.stop, 'send_blocked');
  assert.equal(result.attempts, 0);
  assert.equal(sends, 0);
});

test('no send while DRY_RUN is true (the default)', async () => {
  const unset = arbSendGate({ argv: ['--confirm'], env: {} });
  assert.equal(unset.allowed, false);
  assert.equal(unset.dryRun, true);
  assert.match(unset.allowed ? '' : unset.reason, /DRY_RUN is true \(the default\)/);

  const explicit = arbSendGate({ argv: ['--confirm'], env: { DRY_RUN: 'true' } });
  assert.equal(explicit.allowed, false);
  assert.equal(explicit.dryRun, true);
  assert.match(explicit.allowed ? '' : explicit.reason, /DRY_RUN is true/);

  const forced = arbSendGate({ argv: ['--confirm', '--dry-run'], env: { DRY_RUN: 'false' } });
  assert.equal(forced.allowed, false);
  assert.match(forced.allowed ? '' : forced.reason, /--dry-run refuses every send/);

  const live = arbSendGate({ argv: ['--confirm'], env: { DRY_RUN: 'false' } });
  assert.equal(live.allowed, true);

  let sends = 0;
  const result = await runArbReplay({
    policy: POLICY,
    state: () => ZERO_STATE,
    freshQuote: async () => ({ ok: true, quoteId: 'q1', netUsd: 5, gasUsd: 0.05, debtUsd: 1000, worstCaseGasUsd: 0.05 }),
    send: async () => {
      sends += 1;
      return 'success';
    },
    gate: explicit,
  });
  assert.equal(result.stop, 'send_blocked');
  assert.equal(result.attempts, 0);
  assert.equal(sends, 0);
  assert.match(arbReadOnlyGuard(), /read-only surface/);
  assert.equal(arbReadOnlyGuard(), ARB_READ_ONLY_MESSAGE);
});

test('replay re-quotes a winner until it stops clearing the floor', async () => {
  const nets = [5, 4, 0];
  let quotes = 0;
  let sends = 0;
  const result = await runArbReplay({
    policy: POLICY,
    state: () => ZERO_STATE,
    freshQuote: async () => {
      const netUsd = nets[quotes] ?? 0;
      quotes += 1;
      return { ok: true, quoteId: `q${quotes}`, netUsd, gasUsd: 0.05, debtUsd: 1000, worstCaseGasUsd: 0.05 };
    },
    send: async () => {
      sends += 1;
      return 'success';
    },
    gate: arbSendGate({ argv: ['--confirm'], env: { DRY_RUN: 'false' } }),
  });
  assert.equal(result.stop, 'floor');
  assert.equal(quotes, 3);
  assert.equal(result.passes, 2);
  assert.equal(result.attempts, 2);
  assert.equal(sends, 2);
  assert.match(result.detail, /zero or below/);

  const failed = await runArbReplay({
    policy: POLICY,
    state: () => ZERO_STATE,
    freshQuote: async () => ({ ok: false, reason: 'RPC timeout' }),
    send: async () => 'success',
    gate: arbSendGate({ argv: ['--confirm'], env: { DRY_RUN: 'false' } }),
  });
  assert.equal(failed.stop, 'quote_failed');
  assert.match(failed.detail, /RPC timeout/);

  const capped = await runArbReplay({
    policy: POLICY,
    state: () => ({ ...ZERO_STATE, gasUsdToday: POLICY.maxDailyGasUsd }),
    freshQuote: async () => ({ ok: true, quoteId: 'q1', netUsd: 5, gasUsd: 0.05, debtUsd: 1000, worstCaseGasUsd: 0.05 }),
    send: async () => 'success',
    gate: arbSendGate({ argv: ['--confirm'], env: { DRY_RUN: 'false' } }),
  });
  assert.equal(capped.stop, 'cap');
});

test('opportunity source quotes both venues read-only and reports FAILED when all fail', async () => {
  const scan = await arbOpportunitySource({
    pair: PAIR,
    amountIn: 1_000_000_000_000_000_000n,
    amountInUsd: 1000,
    prices: { baseUsd: 1000, quoteUsd: 1 },
    quote: profitableQuote,
    flashFeeBps: 5,
    gasPriceWei: 1_000_000_000n,
    ethUsd: 1000,
    l1FeeUsd: 0.001,
    slippageBps: 30,
  });
  assert.equal(scan.source, 'arbitrage');
  assert.equal(scan.readOnly, true);
  assert.equal(scan.status, 'OK');
  assert.equal(scan.routes.length, 2);
  assert.ok(scan.routes.every((route) => route.status === 'OK'));
  assert.ok(scan.best !== undefined);
  assert.equal(scan.best?.status, 'OK');
  assert.equal(scan.best?.floor.ok, true);
  assert.equal(scan.best?.floorUsd, 0);
  assert.equal(scan.best?.net.netUsd > 0, true);
  // Gas comes from the live quote estimates and gas price, not a constant.
  assert.equal(scan.best?.gasUnits, '200000');
  assert.equal(scan.best?.net.gasUsd, 0.2);
  assert.equal(arbPairForChain(8453)?.id, 'base:WETH/USDC');
  assert.equal(arbPairForChain(42161)?.id, 'arbitrum:WETH/USDC');
  assert.equal(arbPairForChain(1), undefined);
  assert.equal(ARB_PAIRS.length, 2);
});

test('same-router executable pairs cover mainnet, Base and Arbitrum with pools the deploy config allowlists', () => {
  assert.deepEqual(ARB_EXECUTABLE_PAIRS.map((pair) => pair.chainId).sort((a, b) => a - b), [1, 8453, 42161]);
  assert.equal(arbExecutablePairForChain(1)?.id, 'ethereum:WETH/USDC');
  assert.equal(arbExecutablePairForChain(8453)?.id, 'base:WETH/USDC');
  assert.equal(arbExecutablePairForChain(42161)?.id, 'arbitrum:WETH/USDC');
  for (const pair of ARB_EXECUTABLE_PAIRS) {
    assert.equal(pair.venueA.kind, 'uniswap-v3');
    assert.equal(pair.venueB.kind, 'uniswap-v3');
    assert.equal(pair.venueA.chainId, pair.chainId);
    assert.equal(pair.venueB.chainId, pair.chainId);
    assert.ok((pair.venueA.feeTier ?? 0) > 0 && (pair.venueB.feeTier ?? 0) > 0);
    assert.notEqual(pair.venueA.pool.toLowerCase(), pair.venueB.pool.toLowerCase());
    const file = pair.chainName;
    const cfg = JSON.parse(read(`config/chains/${file}.json`)) as {
      swapPools: { address: string; fee: number }[];
      configureUniversal: { v3Factory: { address: string } };
      constructor: { router: { address: string } };
    };
    assert.equal(cfg.configureUniversal.v3Factory.address.toLowerCase(), pair.factory.toLowerCase());
    assert.equal(cfg.constructor.router.address.toLowerCase(), pair.router.toLowerCase());
    for (const venue of [pair.venueA, pair.venueB]) {
      const configured = cfg.swapPools.find((pool) => pool.address.toLowerCase() === venue.pool.toLowerCase());
      assert.ok(configured !== undefined, `${file} swapPools must allowlist ${venue.pool} for setAllowedPool`);
      assert.equal(configured?.fee, venue.feeTier);
    }
  }
});

test('execute route builder builds a two-leg V3 cycle and refuses quote-only pairs, bad venues and minOut below the loan', () => {
  const pair = arbExecutablePairForChain(8453) as ArbExecutablePair;
  const amount = 332_092_994_042_516_949n;
  const built = buildArbExecuteRoute({
    pair,
    fromVenueId: pair.venueB.id,
    amount,
    minOut: amount + 1n,
    deadline: 1_800_000_000n,
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.route.provider, 1);
  assert.equal(built.route.providerAddress.toLowerCase(), pair.aavePool.toLowerCase());
  assert.equal(built.route.asset.toLowerCase(), pair.base.toLowerCase());
  assert.equal(built.route.legs.length, 2);
  const [leg0, leg1] = built.route.legs;
  assert.ok(leg0 !== undefined && leg1 !== undefined);
  assert.equal(leg0.tokenIn.toLowerCase(), pair.base.toLowerCase());
  assert.equal(leg0.tokenOut.toLowerCase(), pair.quote.toLowerCase());
  assert.equal(leg0.pool.toLowerCase(), pair.venueB.pool.toLowerCase());
  assert.equal(leg0.fee, 3000);
  assert.equal(leg1.tokenIn.toLowerCase(), pair.quote.toLowerCase());
  assert.equal(leg1.tokenOut.toLowerCase(), pair.base.toLowerCase());
  assert.equal(leg1.pool.toLowerCase(), pair.venueA.pool.toLowerCase());
  assert.equal(leg1.fee, 500);
  assert.ok(built.route.legs.every((leg) => leg.kind === 1 && leg.hooks === '0x0000000000000000000000000000000000000000'));

  const calldata = encodeArbExecuteRoute(built.route);
  assert.match(calldata, /^0x[0-9a-f]+$/);
  const decoded = decodeFunctionData({
    abi: parseAbi([
      'function execute((uint8 provider,address providerAddress,address asset,uint256 amount,uint256 minOut,uint256 minProfitUsd,uint256 deadline,(uint8 kind,address tokenIn,address tokenOut,address pool,uint24 fee,int24 tickSpacing,address hooks,bool zeroForOne,uint160 sqrtPriceLimitX96,uint256 minOut)[] legs) route)',
    ]),
    data: calldata,
  });
  assert.equal(decoded.functionName, 'execute');
  const decodedRoute = decoded.args[0] as { amount: bigint; minOut: bigint; legs: readonly unknown[] };
  assert.equal(decodedRoute.amount, amount);
  assert.equal(decodedRoute.minOut, amount + 1n);
  assert.equal(decodedRoute.legs.length, 2);

  const quoteOnly = buildArbExecuteRoute({ pair: PAIR, fromVenueId: PAIR.venueA.id, amount, minOut: amount + 1n, deadline: 1_800_000_000n });
  assert.equal(quoteOnly.ok, false);
  if (!quoteOnly.ok) assert.match(quoteOnly.reason, /not a same-router Uniswap V3 executable pair|not a Uniswap V3 leg/);
  const badVenue = buildArbExecuteRoute({ pair, fromVenueId: 'unknown-venue', amount, minOut: amount + 1n, deadline: 1_800_000_000n });
  assert.equal(badVenue.ok, false);
  if (!badVenue.ok) assert.match(badVenue.reason, /is not venueA or venueB/);
  const shortMinOut = buildArbExecuteRoute({ pair, fromVenueId: pair.venueA.id, amount, minOut: amount - 1n, deadline: 1_800_000_000n });
  assert.equal(shortMinOut.ok, false);
  if (!shortMinOut.ok) assert.match(shortMinOut.reason, /minOut .* below the loan/);
  const zeroAmount = buildArbExecuteRoute({ pair, fromVenueId: pair.venueA.id, amount: 0n, minOut: 1n, deadline: 1_800_000_000n });
  assert.equal(zeroAmount.ok, false);
  if (!zeroAmount.ok) assert.match(zeroAmount.reason, /amount must be a positive loan amount/);
});

test('arbitrage docs name every source, fault, fix and read time', () => {
  const docPath = join(ROOT, 'docs/ARBITRAGE.md');
  assert.equal(existsSync(docPath), true, 'docs/ARBITRAGE.md must exist');
  const doc = read('docs/ARBITRAGE.md');
  for (const source of [
    'chronos-console/ingest/chronos-console/lib/engine.cjs',
    'chronos-console/ingest/chronos-console/lib/costbreak.cjs',
    'chronos-console/ingest/chronos-console/venues.json',
    'chronos-arb-contracts/docs/EXECUTOR.md',
    'chronos-arb-contracts/README.md',
    'read 2026-12-22',
    'America/Los_Angeles',
  ]) {
    assert.ok(doc.includes(source), `docs/ARBITRAGE.md must cite ${source}`);
  }
  for (const id of ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8']) {
    assert.ok(doc.includes(`| ${id} |`), `docs/ARBITRAGE.md must keep fault/missing-piece row ${id}`);
  }
  for (const testName of [
    'net math: gap minus both swap fees, flash fee, gas, L1 and slippage',
    'floor: net must be above zero after gas (m321 zero line)',
    'cap: policy trade, gas and daily caps refuse the route',
    'two reverts in a row stop the route and a success resets the count',
    'failed live quote is reported FAILED and never zero',
    'no send without --confirm',
    'no send while DRY_RUN is true (the default)',
    'replay re-quotes a winner until it stops clearing the floor',
    'opportunity source quotes both venues read-only and reports FAILED when all fail',
  ]) {
    assert.ok(doc.includes(`tests/arbitrage.test.ts`), 'docs/ARBITRAGE.md must name the guard test file');
    assert.ok(doc.includes(testName), `docs/ARBITRAGE.md must name the guard test: ${testName}`);
  }
  const pkg = JSON.parse(read('package.json')) as { scripts?: Record<string, string> };
  assert.equal(pkg.scripts?.['arb:scan'], 'tsx scripts/arbitrage-scan.ts');
  const runbook = read('docs/RUNBOOK.md');
  assert.ok(runbook.includes('npm run arb:scan'), 'docs/RUNBOOK.md must name npm run arb:scan');
  assert.ok(read('docs/INDEX.md').includes('ARBITRAGE.md'), 'docs/INDEX.md must link ARBITRAGE.md');
  const script = read('scripts/arbitrage-scan.ts');
  assert.ok(script.includes('arbSendGate'), 'the scanner must use the send gate');
  assert.ok(script.includes('arbReadOnlyGuard'), 'the scanner must state the read-only boundary');
  assert.ok(script.includes('usableHttp'), 'the scanner must reject non-HTTP RPC URLs (F8)');
  for (const pair of ARB_PAIRS) {
    assert.ok(pair.source.length > 0 && pair.readAtLosAngeles.length > 0, `${pair.id} must name its source and read time`);
    assert.ok(pair.venueA.source.includes('read') && pair.venueB.source.includes('read'), `${pair.id} venues must name their source and read time`);
  }
});
