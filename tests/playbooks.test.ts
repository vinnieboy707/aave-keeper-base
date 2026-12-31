// PURPOSE: Test file that checks playbooks.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plan } from '../src/activation.js';
import { PLAYBOOKS, classifyFailure, playbook, renderPlaybook } from '../src/playbooks.js';

test('the catalogue is complete: unique codes, an unknown fallback, matched patterns', () => {
  const codes = PLAYBOOKS.map((entry) => entry.code);
  assert.equal(new Set(codes).size, codes.length);
  assert.ok(codes.includes('unknown'));
  for (const entry of PLAYBOOKS) {
    assert.ok(entry.steps.length > 0, `${entry.code} has no human steps`);
    assert.ok(entry.automatic.length > 0, `${entry.code} does not say what already happened`);
    assert.ok(entry.stayOnline.trim() !== '', `${entry.code} does not say what stays up`);
    if (entry.code !== 'unknown') assert.ok(entry.matches.length > 0, `${entry.code} can never match`);
  }
  assert.equal(playbook('not-a-real-code').code, 'unknown');
});

test('every activation step names a playbook that exists', () => {
  const codes = new Set(PLAYBOOKS.map((entry) => entry.code));
  for (const step of plan()) {
    assert.ok(codes.has(step.failure), `${step.id} names missing playbook ${step.failure}`);
  }
});

test('a real message classifies to the cause, not the symptom', () => {
  assert.equal(classifyFailure('live mode needs PRIVATE_KEY or KEYSTORE_FILE — set one').code, 'secret_missing');
  assert.equal(classifyFailure('webhook rejected alert: HTTP 403').code, 'secret_rejected');
  assert.equal(classifyFailure('refusing to run: RPC is chain 84532, expected 8453 (Base mainnet)').code, 'wrong_chain');
  assert.equal(classifyFailure('keeper funded: 0.0007 ETH, 0.0042 short of the 0.005 floor').code, 'insufficient_gas');
  assert.equal(classifyFailure('the keeper schema is missing; run db:migrate first').code, 'db_unreachable');
  assert.equal(classifyFailure('POST /chat/completions answered 429').code, 'rpc_unreachable');
  assert.equal(classifyFailure('something nobody has seen before').code, 'unknown');
});

test('only safe work is retried automatically, and spending is never in that set', () => {
  for (const entry of PLAYBOOKS) {
    if (entry.code === 'contract_missing' || entry.code === 'policy_refusal' || entry.code === 'keystore_locked') {
      assert.equal(entry.retry.safe, false, `${entry.code} must not auto-retry`);
      assert.equal(entry.retry.attempts, 0, `${entry.code} must not retry silently`);
    }
    if (entry.retry.attempts > 0) assert.ok(entry.retry.backoffMs > 0, `${entry.code} retries with no backoff`);
  }
});

test('every link is https so a terminal can open it without a scheme guess', () => {
  for (const entry of PLAYBOOKS) {
    for (const link of entry.links) {
      assert.match(link.url, /^https:\/\/[^\s]+$/);
      assert.ok(link.label.trim() !== '');
    }
  }
});

test('rendering shows the meaning, the ordered steps and the retry policy', () => {
  const text = renderPlaybook(playbook('insufficient_gas'), '  ');
  assert.match(text, /^ {2}insufficient_gas — /);
  assert.match(text, /what it means:/);
  assert.match(text, /already handled:/);
  assert.match(text, /1\. /);
  assert.match(text, /while you fix it:/);
  assert.match(text, /links:/);
  assert.match(renderPlaybook(playbook('policy_refusal')), /not automatic/);
});
