import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Opportunity } from '../src/market.js';
import {
  evaluate,
  freshState,
  killSwitchEngaged,
  loadPolicy,
  loadState,
  recordFailure,
  recordRaceLoss,
  recordSend,
  saveState,
  utcDay,
} from '../src/policy.js';

const USDC = { symbol: 'USDC', address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' } as const;
const WETH = { symbol: 'WETH', address: '0x4200000000000000000000000000000000000006' } as const;

function opportunity(overrides: Partial<Opportunity> = {}): Opportunity {
  return {
    user: '0x10dB61129e4F3D173Ad9212295C73B6940493b24',
    healthFactor: 0.98,
    debtAsset: WETH,
    collateralAsset: USDC,
    debtToCover: 1_000n,
    debtToCoverUsd: 1000,
    bonusBps: 500,
    grossBonusUsd: 50,
    gasUsd: 1,
    slippageUsd: 3,
    netUsd: 46,
    walletBalance: 0n,
    affordable: false,
    ...overrides,
  };
}

const policy = loadPolicy('policy.json');
const now = 1_700_000_000_000;
const context = {
  gwei: 0.01,
  now,
  funding: 'flash' as const,
  dryRun: false,
  // Screening is on in the shipped policy; an empty predicate is "nothing hit".
  sanctioned: () => false,
};

test('allows an opportunity inside every limit', () => {
  const decision = evaluate(policy, opportunity(), freshState(now), context);
  assert.equal(decision.allowed, true, decision.reason);
});

test('rejects repayment above maxDebtToCoverUsd', () => {
  const decision = evaluate(policy, opportunity({ debtToCoverUsd: policy.maxDebtToCoverUsd + 1 }), freshState(now), context);
  assert.equal(decision.allowed, false);
  assert.match(decision.reason ?? '', /maxDebtToCoverUsd/);
});

test('rejects profit below gas cost plus minProfitOverGasUsd', () => {
  const decision = evaluate(
    policy,
    opportunity({ gasUsd: 1, netUsd: 1 + policy.minProfitOverGasUsd - 0.001 }),
    freshState(now),
    context,
  );
  assert.equal(decision.allowed, false);
  assert.equal(decision.rule, 'minProfitOverGasUsd');
  assert.match(decision.reason ?? '', /minProfitOverGasUsd/);
});

test('a trade with net below gas + $0.01 is refused', () => {
  // The default margin is one cent. Net after gas must be at least gas + 0.01.
  const margin = policy.minProfitOverGasUsd;
  assert.equal(margin, 0.01);
  const decision = evaluate(
    policy,
    opportunity({ gasUsd: 2, l1FeeUsd: 0.5, netUsd: 2.5 + margin - 0.0001 }),
    freshState(now),
    context,
  );
  assert.equal(decision.allowed, false, 'net under gas + one cent must be refused');
  assert.equal(decision.rule, 'minProfitOverGasUsd');
  const ok = evaluate(
    policy,
    opportunity({ gasUsd: 2, l1FeeUsd: 0.5, netUsd: 2.5 + margin }),
    freshState(now),
    context,
  );
  assert.equal(ok.allowed, true, ok.reason);
});

test('the floor refuses when minProfitOverGasUsd is above gas + $0.01', () => {
  // Any floor above gas + 0.01 must refuse a trade at gas + 0.01.
  const strict = { ...policy, minProfitOverGasUsd: 0.02 };
  const decision = evaluate(
    strict,
    opportunity({ gasUsd: 1, l1FeeUsd: 0, netUsd: 1.01 }),
    freshState(now),
    context,
  );
  assert.equal(decision.allowed, false, 'a floor above gas + one cent must refuse a gas + one cent trade');
  assert.equal(decision.rule, 'minProfitOverGasUsd');
});

test('rejects a gas spike', () => {
  const decision = evaluate(policy, opportunity(), freshState(now), { ...context, gwei: policy.maxGasPriceGwei * 2 });
  assert.equal(decision.allowed, false);
  assert.match(decision.reason ?? '', /maxGasPriceGwei/);
});

test('admits the gas price a real Base liquidation actually cleared at', () => {
  // Evidence: block 65,866,719 settled at 15.0055 gwei and still netted $27.41.
  // A 0.5 gwei ceiling would have skipped the only liquidation in three days.
  const decision = evaluate(policy, opportunity({ netUsd: 27.41 }), freshState(now), {
    ...context,
    gwei: 15.0055,
  });
  assert.equal(decision.allowed, true, decision.reason);
});

test('the configured gas ceiling stays above observed Base liquidation gas', () => {
  assert.ok(
    policy.maxGasPriceGwei >= 15.0055,
    `policy.maxGasPriceGwei ${policy.maxGasPriceGwei} would still skip that liquidation`,
  );
});

test('a gas spike only blocks when the trade stops being profitable', () => {
  // The gas ceiling is a sanity backstop, not the profitability gate: at the
  // ceiling the profit rule must still be what rejects an unprofitable trade.
  const thin = opportunity({ grossBonusUsd: 20, gasUsd: 19, slippageUsd: 1, netUsd: 0 });
  const decision = evaluate(policy, thin, freshState(now), context);
  assert.equal(decision.allowed, false);
  assert.match(decision.reason ?? '', /minProfitOverGasUsd/);
});

test('rejections carry a stable rule code for log throttling', () => {
  // Throttling keys on the rule, never the reason: the reason interpolates
  // values that change on every read, so a reason-keyed throttle never fires.
  const gas = evaluate(policy, opportunity(), freshState(now), { ...context, gwei: policy.maxGasPriceGwei * 2 });
  assert.equal(gas.rule, 'maxGasPriceGwei');

  const profit = evaluate(policy, opportunity({ netUsd: 0 }), freshState(now), context);
  assert.equal(profit.rule, 'minProfitOverGasUsd');

  const hf = evaluate(policy, opportunity({ healthFactor: 1.0001 }), freshState(now), context);
  assert.equal(hf.rule, 'maxHealthFactor');

  const allowed = evaluate(policy, opportunity(), freshState(now), context);
  assert.equal(allowed.rule, undefined);
});

test('refuses a sanctioned borrower before any other rule', () => {
  const decision = evaluate(policy, opportunity(), freshState(now), {
    ...context,
    sanctioned: (address) => address.toLowerCase() === opportunity().user.toLowerCase(),
  });
  assert.equal(decision.allowed, false);
  assert.equal(decision.rule, 'sanctionedBorrower');
});

test('fails closed when screening is on but no list is loaded', () => {
  const decision = evaluate(policy, opportunity(), freshState(now), { ...context, sanctioned: undefined });
  assert.equal(decision.allowed, false);
  assert.equal(decision.rule, 'sanctionsUnavailable');
});

test('a clean borrower passes screening', () => {
  const decision = evaluate(policy, opportunity(), freshState(now), context);
  assert.equal(decision.allowed, true, decision.reason);
});

test('screening off means no list is required', () => {
  const off = { ...policy, blockSanctionedBorrowers: false };
  const decision = evaluate(off, opportunity(), freshState(now), { ...context, sanctioned: undefined });
  assert.equal(decision.allowed, true, decision.reason);
});

test('rejects a bonus thinner than minBonusBps', () => {
  const decision = evaluate(policy, opportunity({ bonusBps: policy.minBonusBps - 1 }), freshState(now), context);
  assert.equal(decision.allowed, false);
  assert.equal(decision.rule, 'minBonusBps');
  assert.match(decision.reason ?? '', /bonus/);
});

test('rejects gas above maxGasUsd even when the trade is profitable', () => {
  const decision = evaluate(policy, opportunity({ gasUsd: policy.maxGasUsd + 0.01 }), freshState(now), context);
  assert.equal(decision.allowed, false);
  assert.equal(decision.rule, 'maxGasUsd');
});

test('the shipped policy enforces every new money rule', () => {
  assert.ok(policy.minBonusBps > 0, 'a zero bonus floor would accept any collateral');
  assert.ok(policy.maxGasUsd > 0 && policy.maxGasUsd <= 300, 'gas ceiling must be a real limit');
  assert.ok(policy.tipShareBps > 0 && policy.tipShareBps <= policy.maxTipShareBps);
  assert.ok(policy.maxTipShareBps <= 10_000);
  assert.ok(policy.maxFlashFeeBps <= 100);
  assert.equal(policy.requirePayoutVerification, true);
});

test('a policy whose tip share exceeds its own cap is rejected', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-tip-'));
  const file = join(dir, 'policy.json');
  try {
    writeFileSync(
      file,
      JSON.stringify({ ...policy, maxTipShareBps: 1000, tipShareBps: 2000 }),
    );
    assert.throws(() => loadPolicy(file), /tipShareBps/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('rejects a health factor below minHealthFactor as suspect data', () => {
  // A position claiming to be at a third of its debt is more likely a broken
  // price read than a market event, and acting on it sizes a real trade.
  const decision = evaluate(policy, opportunity({ healthFactor: policy.minHealthFactor - 0.01 }), freshState(now), context);
  assert.equal(decision.allowed, false);
  assert.equal(decision.rule, 'minHealthFactor');
  assert.match(decision.reason ?? '', /suspect reading/);
});

test('the health-factor band stays ordered and excludes impossible readings', () => {
  assert.ok(policy.minHealthFactor >= 0.5, 'a lower floor would accept a zero-price read');
  assert.ok(policy.minHealthFactor < policy.maxHealthFactor);
});

test('rejects once the daily gas budget is exhausted', () => {
  const state = { ...freshState(now), gasUsdToday: policy.maxDailyGasUsd - 0.5 };
  const decision = evaluate(policy, opportunity(), state, context);
  assert.equal(decision.allowed, false);
  assert.equal(decision.rule, 'maxDailyGasUsd');
  assert.match(decision.reason ?? '', /daily gas budget/);
});

test('allows the price-hook band up to 1.00 and refuses above it', () => {
  // The price hook alerts when health is at or below 1.00. The send gate must
  // admit that whole band, so a 0.9995 alert can attempt a send.
  const inBand = evaluate(policy, opportunity({ healthFactor: 0.9995 }), freshState(now), context);
  assert.equal(inBand.allowed, true, inBand.reason);
  assert.equal(inBand.rule, undefined);

  const atLine = evaluate(policy, opportunity({ healthFactor: 1.0 }), freshState(now), context);
  assert.equal(atLine.allowed, true, atLine.reason);

  const above = evaluate(policy, opportunity({ healthFactor: 1.0001 }), freshState(now), context);
  assert.equal(above.allowed, false);
  assert.equal(above.rule, 'maxHealthFactor');
  assert.match(above.reason ?? '', /maxHealthFactor/);
});

test('the old 0.999 gate would refuse the 0.9995 band the hook alerts on', () => {
  const oldGate = { ...policy, maxHealthFactor: 0.999 };
  const decision = evaluate(oldGate, opportunity({ healthFactor: 0.9995 }), freshState(now), context);
  assert.equal(decision.allowed, false);
  assert.equal(decision.rule, 'maxHealthFactor');

  // The shipped policy is the lifted gate, not the old one.
  assert.equal(policy.maxHealthFactor, 1);
});

test('rejects once the daily budget is exhausted', () => {
  const state = { ...freshState(now), repaidUsdToday: policy.maxDailyRepayUsd - 1 };
  const decision = evaluate(policy, opportunity(), state, context);
  assert.equal(decision.allowed, false);
  assert.match(decision.reason ?? '', /daily budget/);
});

test('rejects an asset outside the allowlist', () => {
  const restrictive = { ...policy, allowedDebtAssets: [USDC.address] };
  const decision = evaluate(restrictive, opportunity(), freshState(now), context);
  assert.equal(decision.allowed, false);
  assert.match(decision.reason ?? '', /allowlist/);
});

test('rejects direct funding when the policy requires flash', () => {
  const decision = evaluate(policy, opportunity(), freshState(now), { ...context, funding: 'direct' });
  assert.equal(decision.allowed, false);
  assert.match(decision.reason ?? '', /flash funding/);
});

test('rejects while the cooldown is active', () => {
  // Explicit cooldown: the assertion is about the rule, not about whatever
  // value policy.json happens to ship today.
  const cooling = { ...policy, cooldownMs: 5_000 };
  const state = { ...freshState(now), lastSendAt: now - 4_999 };
  const decision = evaluate(cooling, opportunity(), state, context);
  assert.equal(decision.allowed, false);
  assert.match(decision.reason ?? '', /cooldown/);
});

test('halts after maxConsecutiveFailures and refuses everything', () => {
  let state = freshState(now);
  for (let i = 0; i < policy.maxConsecutiveFailures; i += 1) state = recordFailure(policy, state);

  assert.equal(state.halted, true);
  const decision = evaluate(policy, opportunity(), state, context);
  assert.equal(decision.allowed, false);
  assert.match(decision.reason ?? '', /halted/);
});

test('recording a send consumes the daily repay and gas budgets', () => {
  const state = recordSend(freshState(now), opportunity(), now, 7);
  assert.equal(state.repaidUsdToday, 1000);
  assert.equal(state.gasUsdToday, 7);
  assert.equal(state.lastSendAt, now);
});

test('the policy table in docs/POLICY.md is the policy.json that runs', () => {
  // The page said 2,500 USD and 10,000 USD while policy.json enforced 5,000,000
  // and 25,000,000: an operator reading the page believed a hard cap that did not
  // exist. The table is now held to the file, value by value.
  const table = new Map<string, string>();
  for (const line of readFileSync('docs/POLICY.md', 'utf8').split('\n')) {
    const match = /^\| `([A-Za-z0-9_]+)` \| [^|]+ \| `([^`]*)` \|$/.exec(line.trim());
    if (match?.[1] !== undefined && match[2] !== undefined) table.set(match[1], match[2]);
  }
  assert.ok(table.size >= 20, `parsed ${table.size} policy rows from docs/POLICY.md`);

  for (const [key, value] of Object.entries(policy)) {
    if (key === 'version' || Array.isArray(value)) continue;
    assert.equal(table.get(key), String(value), `docs/POLICY.md row ${key}`);
  }
});

test('the shipped policy requires live operator separation', () => {
  assert.equal(policy.requireOperatorSeparation, true);
  assert.equal(policy.maxDailyGasUsd >= policy.maxGasUsd, true);
});

test('state resets the daily counter on a new UTC day', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-state-'));
  const file = join(dir, 'state.json');
  try {
    saveState({ ...freshState(now), day: '2000-01-01', repaidUsdToday: 5000, gasUsdToday: 40 }, file);
    const loaded = loadState(file, now);
    assert.equal(loaded.repaidUsdToday, 0);
    assert.equal(loaded.gasUsdToday, 0);
    assert.equal(loaded.day, utcDay(now));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('state written before race accounting existed still loads and records', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-race-'));
  const file = join(dir, 'state.json');
  try {
    writeFileSync(
      file,
      JSON.stringify({
        day: utcDay(now),
        repaidUsdToday: 0,
        consecutiveFailures: 0,
        lastSendAt: 0,
        halted: false,
      }),
    );
    const loaded = loadState(file, now);
    assert.equal(loaded.raceLosses, 0);
    assert.equal(loaded.gasUsdToday, 0);
    assert.equal(recordRaceLoss(loaded).raceLosses, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('kill switch is detected from a file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-stop-'));
  const file = join(dir, 'STOP');
  try {
    assert.equal(killSwitchEngaged(file), false);
    writeFileSync(file, '');
    assert.equal(killSwitchEngaged(file), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a malformed policy is rejected instead of defaulted', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-policy-'));
  const file = join(dir, 'policy.json');
  try {
    writeFileSync(file, JSON.stringify({ version: 1, maxDebtToCoverUsd: 100 }));
    assert.throws(() => loadPolicy(file), /maxDailyRepayUsd/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an unaffordable direct opportunity is a policy rejection, not an execution failure', () => {
  const direct = { ...policy, requireFlashFunding: false };
  const state = freshState(now);

  const decision = evaluate(direct, opportunity({ affordable: false }), state, { ...context, funding: 'direct' });
  assert.equal(decision.allowed, false);
  assert.match(decision.reason ?? '', /direct funding needs the debt asset/);

  // A rejection must not consume the failure budget, so the keeper cannot halt on it.
  assert.equal(state.consecutiveFailures, 0);
  assert.equal(state.halted, false);

  // The same keeper still takes the position once the wallet can fund it.
  const funded = evaluate(direct, opportunity({ affordable: true }), state, { ...context, funding: 'direct' });
  assert.equal(funded.allowed, true, funded.reason);
});

test('a dry run is not gated on capital', () => {
  const direct = { ...policy, requireFlashFunding: false };
  const decision = evaluate(direct, opportunity({ affordable: false }), freshState(now), {
    ...context,
    funding: 'direct',
    dryRun: true,
  });
  assert.equal(decision.allowed, true, decision.reason);
});
