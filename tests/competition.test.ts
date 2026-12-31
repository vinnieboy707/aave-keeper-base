// PURPOSE: Test file that checks competition.test for aave-keeper-base.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BASE_BLOCK_MS,
  MAX_CHASE_ATTEMPTS,
  STAGE_ORDER,
  budgetVerdict,
  contestPlan,
  contestTip,
  type ContestInput,
} from '../src/competition.js';
import type { Policy } from '../src/policy.js';

const policy = {
  tipShareBps: 800,
  tipEscalationStepBps: 300,
  maxTipShareBps: 2_000,
  minProfitOverGasUsd: 0,
} as Policy;

const contest = (over: Partial<ContestInput> = {}): ContestInput => ({
  armed: false,
  netUsd: 100,
  gasCostUsd: 0,
  minProfitOverGasUsd: 0,
  raceLosses: 0,
  ...over,
});

test('the send path budgets inside a Base block', () => {
  const verdict = budgetVerdict({ pollMs: 100, armTtlMs: 1_200 });
  assert.equal(verdict.totalMs, 805);
  assert.equal(verdict.blockMs, BASE_BLOCK_MS);
  assert.equal(verdict.headroomMs, 1_195);
  assert.equal(verdict.ok, true);
});

test('a poll interval above the target is a named breach, not a slow keeper', () => {
  const verdict = budgetVerdict({ pollMs: 300, armTtlMs: 1_200 });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.breaches.length, 1);
  assert.equal(verdict.breaches[0]?.knob, 'POLL_MS');
  assert.match(verdict.reason, /POLL_MS=300/);
});

test('an arming TTL above the target breaches the sign stage', () => {
  const verdict = budgetVerdict({ pollMs: 100, armTtlMs: 6_000 });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.breaches[0]?.stage, 'sign');
});

test('a block shorter than the budget is refused rather than assumed', () => {
  const verdict = budgetVerdict({ pollMs: 100, armTtlMs: 1_200 }, 700);
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason, /lands a block late/);
});

test('a trade that cannot clear the floor is abandoned before it is contested', () => {
  const plan = contestPlan(policy, contest({ netUsd: 0, gasCostUsd: 0.01 }));
  assert.equal(plan.pursue, false);
  assert.equal(plan.stage, 'abandon');
  assert.match(plan.reason, /zero or below|does not clear the profit floor/);
});

test('the chase stops after the configured number of confirmed races on that position', () => {
  const plan = contestPlan(policy, contest({ raceLosses: MAX_CHASE_ATTEMPTS }));
  assert.equal(plan.pursue, false);
  assert.match(plan.reason, /faster orderflow/);
});

test('races lost elsewhere raise the bid without abandoning this position', () => {
  const plan = contestPlan(policy, contest({ raceLosses: 1, chaseAttempts: 0 }));
  assert.equal(plan.pursue, true);
  assert.equal(plan.shareBps, 1_100);
});

test('an armed payload contests without a simulation', () => {
  const plan = contestPlan(policy, contest({ armed: true }));
  assert.equal(plan.pursue, true);
  assert.equal(plan.stage, 'broadcast');
  assert.equal(plan.shareBps, 800);
});

test('one lost race raises the bid by exactly one step', () => {
  const plan = contestPlan(policy, contest({ raceLosses: 1 }));
  assert.equal(plan.shareBps, 1_100);
});

test('the ladder is capped by maxTipShareBps, not by how many races were lost', () => {
  const plan = contestPlan(policy, contest({ raceLosses: 99 }));
  // 99 losses is past MAX_CHASE_ATTEMPTS, so the honest answer is to stop.
  assert.equal(plan.pursue, false);
  const withinLimit = contestPlan(policy, contest({ raceLosses: 1 }));
  assert.ok(withinLimit.shareBps <= policy.maxTipShareBps);
});

test('the operator tip is a floor: a thin trade keeps it, a fat trade outbids it', () => {
  const thin = contestTip(policy, {
    ...contest({ netUsd: 6 }),
    gasLimit: 900_000n,
    ethUsd: 3_000,
    operatorTipWei: 2_000_000_000n,
  });
  assert.equal(thin.pursue, true);
  assert.equal(thin.desiredTipWei, 2_000_000_000n);

  const fat = contestTip(policy, {
    ...contest({ netUsd: 5_000 }),
    gasLimit: 900_000n,
    ethUsd: 3_000,
    operatorTipWei: 2_000_000_000n,
  });
  assert.ok(fat.desiredTipWei > 2_000_000_000n, 'a fat trade must bid above the operator floor');
});

test('an abandoned contest hands computeFeeBid a zero tip', () => {
  const tip = contestTip(policy, {
    ...contest({ netUsd: 0 }),
    gasLimit: 900_000n,
    ethUsd: 3_000,
    operatorTipWei: 2_000_000_000n,
  });
  assert.equal(tip.pursue, false);
  assert.equal(tip.desiredTipWei, 0n);
});


test('the stage order is the execution order the keeper follows', () => {
  assert.deepEqual([...STAGE_ORDER], ['detect', 'account', 'assess', 'decide', 'bid', 'sign', 'broadcast']);
});
