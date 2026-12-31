// PURPOSE: Test file that checks deploy roles.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { postDeployRoleFailures, preDeployRoleFailures } from '../src/deploy-roles.js';

const COLD = '0xC01d000000000000000000000000000000000001';
const HOT = '0xB0B0000000000000000000000000000000000002';

const pre = (over: Partial<Parameters<typeof preDeployRoleFailures>[0]> = {}) =>
  preDeployRoleFailures({ ownerAddress: COLD, operatorAddress: HOT, deployer: HOT, keeperKey: true, ...over });

test('a hot deploy key with a cold owner is the keeper-host arrangement and passes', () => {
  assert.deepEqual(pre(), []);
});

test('a deploy-only key that is neither role passes too', () => {
  assert.deepEqual(pre({ deployer: '0x0000000000000000000000000000000000000009', keeperKey: false }), []);
});

test('an unset owner is refused, because the owner is a constructor argument', () => {
  const failures = pre({ ownerAddress: undefined });
  assert.equal(failures.length, 1);
  assert.match(failures[0]!, /OWNER_ADDRESS is unset/);
});

test('an unset operator is refused', () => {
  const failures = pre({ operatorAddress: undefined });
  assert.equal(failures.length, 1);
  assert.match(failures[0]!, /OPERATOR_ADDRESS is unset/);
});

test('one key in both roles is refused', () => {
  const failures = pre({ ownerAddress: HOT });
  assert.ok(failures.some((failure) => /same address/.test(failure)));
});

test('keeper key material cannot be made the owner', () => {
  const failures = pre({ ownerAddress: HOT, keeperKey: true });
  assert.ok(failures.some((failure) => /immutable owner/.test(failure)));
});

const post = (over: Partial<Parameters<typeof postDeployRoleFailures>[0]> = {}) =>
  postDeployRoleFailures({ onChainOwner: COLD, onChainOperator: HOT, ownerAddress: COLD, operatorAddress: HOT, ...over });

test('the read-back passes when the chain holds the addresses that were asked for', () => {
  assert.deepEqual(post(), []);
  assert.deepEqual(post({ onChainOwner: COLD.toLowerCase(), onChainOperator: HOT.toLowerCase() }), []);
});

test('the read-back fails when the stored owner differs', () => {
  const failures = post({ onChainOwner: HOT });
  assert.equal(failures.length, 2);
  assert.match(failures[0]!, /owner\(\) is .*, expected OWNER_ADDRESS/);
  assert.match(failures[1]!, /the same address/);
});

test('the read-back fails when the stored operator differs', () => {
  const failures = post({ onChainOperator: COLD });
  assert.equal(failures.length, 2);
  assert.match(failures[0]!, /operator\(\) is .*, expected OPERATOR_ADDRESS/);
});

test('the read-back fails when both differ, and names both', () => {
  const failures = post({ onChainOwner: HOT, onChainOperator: COLD });
  assert.equal(failures.length, 2);
  assert.match(failures[0]!, /owner\(\)/);
  assert.match(failures[1]!, /operator\(\)/);
});
