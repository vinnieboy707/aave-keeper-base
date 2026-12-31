// PURPOSE: Test file that checks funding.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessFunding, bufferedCost, deployRequirement, requiredBalance } from '../src/funding.js';

test('buffered cost is a multiple of the estimate', () => {
  assert.equal(bufferedCost(1_000n), 2_000n);
  assert.equal(bufferedCost(1_000n, 3n), 3_000n);
});

test('the stricter of cost and floor wins', () => {
  // A cheap deploy must still leave the keeper a gas budget.
  assert.equal(requiredBalance(200_000_000_000_000n, 5_000_000_000_000_000n), 5_000_000_000_000_000n);
  // An expensive deploy must own its full buffered cost even if above the floor.
  assert.equal(requiredBalance(9_000_000_000_000_000n, 5_000_000_000_000_000n), 18_000_000_000_000_000n);
});

test('a funded wallet passes exactly at the requirement', () => {
  const assessment = assessFunding({ balanceWei: 5_000n, requiredWei: 5_000n });
  assert.equal(assessment.ok, true);
  assert.equal(assessment.shortfallWei, 0n);
});

test('a wallet one wei short fails and reports the gap', () => {
  const assessment = assessFunding({ balanceWei: 4_999n, requiredWei: 5_000n });
  assert.equal(assessment.ok, false);
  assert.equal(assessment.shortfallWei, 1n);
});

test('an empty wallet reports the whole requirement as shortfall', () => {
  const assessment = assessFunding({ balanceWei: 0n, requiredWei: 5_000n });
  assert.equal(assessment.ok, false);
  assert.equal(assessment.shortfallWei, 5_000n);
});

test('money already spent cannot be counted twice', () => {
  // Regression shape: a balance that satisfied the floor before a deploy must
  // not satisfy it after the deploy was paid for.
  const floor = 5_000n;
  const cost = 3_000n;
  const before = assessFunding({ balanceWei: 6_000n, requiredWei: requiredBalance(cost, floor) });
  assert.equal(before.ok, true, '6,000 covers the 5,000 floor');
  const after = assessFunding({ balanceWei: 6_000n - cost * 2n, requiredWei: floor });
  assert.equal(after.ok, false, 'after paying the buffered cost, the keeper is below the floor');
  assert.equal(after.shortfallWei, floor, 'nothing is left, so the whole floor is short');
});

const DEPLOY_COST = 245_000_000_000_000n; // measured deploy
const KEEPER_FLOOR = 5_000_000_000_000_000n; // MIN_SIGNER_ETH 0.005

test('a separated owner only needs the buffered deploy cost', () => {
  assert.equal(deployRequirement(DEPLOY_COST, KEEPER_FLOOR, true), bufferedCost(DEPLOY_COST));
  assert.ok(deployRequirement(DEPLOY_COST, KEEPER_FLOOR, true) < KEEPER_FLOOR);
});

test('a deployer that is also the keeper must still hold the keeper floor', () => {
  assert.equal(deployRequirement(DEPLOY_COST, KEEPER_FLOOR, false), requiredBalance(DEPLOY_COST, KEEPER_FLOOR));
  assert.equal(deployRequirement(DEPLOY_COST, KEEPER_FLOOR, false), KEEPER_FLOOR);
});

test('never asks for less than the buffered cost, even with no floor', () => {
  assert.equal(deployRequirement(DEPLOY_COST, 0n, false), bufferedCost(DEPLOY_COST));
  assert.equal(deployRequirement(DEPLOY_COST, 0n, true), bufferedCost(DEPLOY_COST));
});
