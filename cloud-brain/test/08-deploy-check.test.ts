import assert from 'node:assert/strict';
import test from 'node:test';
import { checkDeployInputs, pickAccountId, redactSecrets, REQUIRED_WORKER_SECRETS } from '../src/deploy-check.js';

const ALL_ENV = {
  BRAIN_TOKEN: 'brain-token-value',
  GEMINI_API_KEY: 'gemini-key-value',
  GITHUB_TOKEN: 'github-token-value',
  SUPABASE_SERVICE_ROLE_KEY: 'supabase-key-value',
};

test('missing CLOUDFLARE_TOKEN refuses loudly and names the variable only', () => {
  const r = checkDeployInputs({ token: '', env: ALL_ENV, remoteSecrets: [] });
  assert.equal(r.ok, false);
  assert.equal(r.missingToken, true);
  assert.equal(r.refusals.length, 1);
  assert.match(r.refusals[0], /^REFUSED: CLOUDFLARE_TOKEN is not set/);
  for (const value of Object.values(ALL_ENV)) {
    assert.equal(r.refusals[0].includes(value), false, 'refusal must never contain a secret value');
  }
});

test('missing required Worker secrets refuses loudly and lists every missing name', () => {
  const r = checkDeployInputs({ token: 'cf-token-value', env: { BRAIN_TOKEN: 'brain-token-value' }, remoteSecrets: ['GITHUB_TOKEN'] });
  assert.equal(r.ok, false);
  assert.equal(r.missingToken, false);
  assert.deepEqual(r.missingSecrets, ['GEMINI_API_KEY', 'SUPABASE_SERVICE_ROLE_KEY']);
  assert.match(r.refusals[0], /REFUSED: required Worker secrets are missing: GEMINI_API_KEY, SUPABASE_SERVICE_ROLE_KEY/);
  assert.equal(r.uploadNames.includes('BRAIN_TOKEN'), true);
  assert.equal(r.uploadNames.includes('GITHUB_TOKEN'), false);
  assert.equal(r.refusals.join(' ').includes('brain-token-value'), false);
  assert.equal(r.refusals.join(' ').includes('cf-token-value'), false);
});

test('secrets satisfied by env or by the Worker pass; env secrets are queued for upload', () => {
  const fromEnv = checkDeployInputs({ token: 'cf-token-value', env: ALL_ENV, remoteSecrets: [] });
  assert.equal(fromEnv.ok, true);
  assert.deepEqual(fromEnv.uploadNames, [...REQUIRED_WORKER_SECRETS]);

  const fromRemote = checkDeployInputs({ token: 'cf-token-value', env: {}, remoteSecrets: [...REQUIRED_WORKER_SECRETS] });
  assert.equal(fromRemote.ok, true);
  assert.deepEqual(fromRemote.uploadNames, []);
  assert.deepEqual(fromRemote.missingSecrets, []);
});

test('account picker accepts only one account; redaction removes every secret value', () => {
  assert.equal(pickAccountId({ success: true, result: [{ id: 'acc-1', name: 'one' }] }), 'acc-1');
  assert.equal(pickAccountId({ success: true, result: [{ id: 'acc-1' }, { id: 'acc-2' }] }), null);
  assert.equal(pickAccountId({ success: false, result: [] }), null);

  const text = 'Bearer cf-token-value failed; keys brain-token-value and gemini-key-value and github-token-value were used';
  const redacted = redactSecrets(text, ['cf-token-value', 'brain-token-value', 'gemini-key-value', 'github-token-value']);
  for (const value of ['cf-token-value', 'brain-token-value', 'gemini-key-value', 'github-token-value']) {
    assert.equal(redacted.includes(value), false);
  }
  assert.match(redacted, /\*\*\*/);
});
