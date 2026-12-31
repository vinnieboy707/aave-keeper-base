// PURPOSE: Test file that checks failing.test for aave-keeper-base.
/**
 * This test is deliberately wrong and lives outside tests/.
 *
 * scripts/red-check.mjs runs it and asserts that the runner reports a failure.
 * If this file ever "passes", the verification harness is broken, not the code.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

test('harness self-check: an impossible assertion must fail', () => {
  assert.equal(1, 2, 'deliberate failure: if this passes, failing is not an option');
});
