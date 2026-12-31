// PURPOSE: Test file that checks compliance.test for aave-keeper-base.
/**
 * docs/COMPLIANCE.md says three controls are permanent. This makes that claim
 * machine-checked: the switches must be on, and the document must still name
 * them. Turning one off is allowed, but only by changing this test on purpose —
 * which is the whole point of writing it down.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadPolicy } from '../src/policy.js';

// Loaded through the same path the keeper uses, so this pins the rules that are
// actually enforced rather than a second, drifting parse of the file.
const policy = loadPolicy();
const doc = readFileSync('docs/COMPLIANCE.md', 'utf8');

test('sanctions screening stays fail-closed by default', () => {
  assert.equal(policy.blockSanctionedBorrowers, true);
});

test('an unverifiable payout stays a fault', () => {
  assert.equal(policy.requirePayoutVerification, true);
});

test('live mode keeps requiring flash funding', () => {
  assert.equal(policy.requireFlashFunding, true);
});

test('the document names every permanent switch it claims is permanent', () => {
  for (const name of [
    'blockSanctionedBorrowers',
    'requirePayoutVerification',
    'requireFlashFunding',
    'MIN_SIGNER_ETH',
    'audit:verify',
  ]) {
    assert.match(doc, new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `COMPLIANCE.md must name ${name}`);
  }
});

test('the document keeps the two non-deferrable items and the retention period', () => {
  assert.match(doc, /not deferrable/i);
  assert.match(doc, /31 CFR 501\.601/);
  assert.match(doc, /ten years/i);
});

test('the document names the records export and repeats its limits', () => {
  assert.match(doc, /npm run records:export/);
  assert.match(doc, /What it still is not, stated plainly/i);
  assert.match(doc, /not an exchange statement/i);
});
