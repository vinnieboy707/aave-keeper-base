// PURPOSE: 08 deploy check.test module or file in aave-keeper-base.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkDeployInputs,
  CLOUDFLARE_TOKEN_SHAPE_GUARD,
  isCloudflareTokenShape,
  pickAccountId,
  redactSecrets,
  REQUIRED_WORKER_SECRETS,
} from '../src/deploy-check.js';

const VALID_TOKEN = 'A'.repeat(40);

const ALL_ENV = {
  BRAIN_TOKEN: 'brain-token-value',
  GEMINI_API_KEY: 'gemini-key-value',
  GITHUB_TOKEN: 'github-token-value',
  SUPABASE_SERVICE_ROLE_KEY: 'supabase-key-value',
  WATCH_SOURCE_URL: 'https://watch.example/snapshot',
};

test('missing CLOUDFLARE_API_TOKEN refuses loudly and names the variable only', () => {
  const r = checkDeployInputs({ token: '', env: ALL_ENV, remoteSecrets: [] });
  assert.equal(r.ok, false);
  assert.equal(r.missingToken, true);
  assert.equal(r.malformedToken, false);
  assert.equal(r.missingWatchSource, false);
  assert.equal(r.refusals.length, 1);
  assert.match(r.refusals[0], /^REFUSED: CLOUDFLARE_API_TOKEN is not set/);
  for (const value of Object.values(ALL_ENV)) {
    assert.equal(r.refusals[0].includes(value), false, 'refusal must never contain a secret value');
  }
});

test('malformed CLOUDFLARE_API_TOKEN fails guard cloudflare-api-token-shape without printing the value', () => {
  const bad = 'cf-token-value-1234';
  const r = checkDeployInputs({ token: bad, env: ALL_ENV, remoteSecrets: [] });
  assert.equal(r.ok, false);
  assert.equal(r.missingToken, false);
  assert.equal(r.malformedToken, true);
  assert.equal(r.refusals.length, 1);
  assert.match(r.refusals[0], new RegExp(`^REFUSED: CLOUDFLARE_API_TOKEN fails guard ${CLOUDFLARE_TOKEN_SHAPE_GUARD}`));
  assert.equal(r.refusals[0].includes(bad), false, 'refusal must never contain the token value');
  for (const value of Object.values(ALL_ENV)) {
    assert.equal(r.refusals[0].includes(value), false, 'refusal must never contain a secret value');
  }
});

test('the token shape guard accepts legacy and scannable Cloudflare token forms and refuses malformed forms', () => {
  const valid = ['A'.repeat(40), `cfut_${'B'.repeat(40)}0123abcd`, `cfat_${'C'.repeat(40)}deadBEEF`];
  for (const token of valid) {
    assert.equal(isCloudflareTokenShape(token), true, 'documented Cloudflare token shape must pass');
    const r = checkDeployInputs({ token, env: ALL_ENV, remoteSecrets: [] });
    assert.equal(r.ok, true);
    assert.equal(r.malformedToken, false);
  }
  const invalid = [
    'short-token',
    'A'.repeat(39),
    `${'A'.repeat(39)}-`,
    `cfk_${'A'.repeat(40)}0123abcd`,
    `cfut_${'A'.repeat(39)}0123abcd`,
    `cfut_${'A'.repeat(40)}0123abcg`,
  ];
  for (const token of invalid) {
    assert.equal(isCloudflareTokenShape(token), false, 'malformed token shape must fail the guard');
    const r = checkDeployInputs({ token, env: ALL_ENV, remoteSecrets: [] });
    assert.equal(r.ok, false);
    assert.equal(r.malformedToken, true);
    assert.match(r.refusals[0], new RegExp(`^REFUSED: CLOUDFLARE_API_TOKEN fails guard ${CLOUDFLARE_TOKEN_SHAPE_GUARD}`));
    assert.equal(r.refusals[0].includes(token), false, 'refusal must never contain the token value');
  }
});

test('missing required Worker secrets refuses loudly and lists every missing name', () => {
  const r = checkDeployInputs({
    token: VALID_TOKEN,
    env: { BRAIN_TOKEN: 'brain-token-value', WATCH_SOURCE_URL: 'https://watch.example/snapshot' },
    remoteSecrets: ['GITHUB_TOKEN'],
  });
  assert.equal(r.ok, false);
  assert.equal(r.missingToken, false);
  assert.equal(r.malformedToken, false);
  assert.equal(r.missingWatchSource, false);
  assert.deepEqual(r.missingSecrets, ['GEMINI_API_KEY', 'SUPABASE_SERVICE_ROLE_KEY']);
  assert.match(r.refusals[0], /REFUSED: required Worker secrets are missing: GEMINI_API_KEY, SUPABASE_SERVICE_ROLE_KEY/);
  assert.equal(r.uploadNames.includes('BRAIN_TOKEN'), true);
  assert.equal(r.uploadNames.includes('WATCH_SOURCE_URL'), true);
  assert.equal(r.uploadNames.includes('GITHUB_TOKEN'), false);
  assert.equal(r.refusals.join(' ').includes('brain-token-value'), false);
  assert.equal(r.refusals.join(' ').includes(VALID_TOKEN), false);
});

test('missing watch source refuses loudly and names both accepted names only', () => {
  const env = {
    BRAIN_TOKEN: 'brain-token-value',
    GEMINI_API_KEY: 'gemini-key-value',
    GITHUB_TOKEN: 'github-token-value',
    SUPABASE_SERVICE_ROLE_KEY: 'supabase-key-value',
  };
  const r = checkDeployInputs({ token: VALID_TOKEN, env, remoteSecrets: [] });
  assert.equal(r.ok, false);
  assert.equal(r.missingWatchSource, true);
  assert.equal(r.refusals.length, 1);
  assert.match(r.refusals[0], /watch source is not set/);
  assert.match(r.refusals[0], /WATCH_SOURCE_URL/);
  assert.match(r.refusals[0], /WATCH_ACCOUNTS/);
  for (const value of [VALID_TOKEN, ...Object.values(env)]) {
    assert.equal(r.refusals[0].includes(value), false, 'refusal must never contain a secret value');
  }
});

test('whitespace values count as unset for every required name and the watch source', () => {
  const env = {
    BRAIN_TOKEN: ' ',
    GEMINI_API_KEY: '\t',
    GITHUB_TOKEN: '',
    SUPABASE_SERVICE_ROLE_KEY: '  ',
    WATCH_SOURCE_URL: ' ',
  };
  const r = checkDeployInputs({ token: ' ', env, remoteSecrets: [] });
  assert.equal(r.ok, false);
  assert.equal(r.missingToken, true);
  assert.equal(r.malformedToken, false);
  assert.deepEqual(r.missingSecrets, [...REQUIRED_WORKER_SECRETS]);
  assert.equal(r.missingWatchSource, true);
});

test('secrets satisfied by env or by the Worker pass; env secrets are queued for upload', () => {
  const fromEnv = checkDeployInputs({ token: VALID_TOKEN, env: ALL_ENV, remoteSecrets: [] });
  assert.equal(fromEnv.ok, true);
  assert.equal(fromEnv.missingWatchSource, false);
  assert.deepEqual(fromEnv.uploadNames, [...REQUIRED_WORKER_SECRETS, 'WATCH_SOURCE_URL']);

  const fromRemote = checkDeployInputs({
    token: VALID_TOKEN,
    env: {},
    remoteSecrets: [...REQUIRED_WORKER_SECRETS, 'WATCH_ACCOUNTS'],
  });
  assert.equal(fromRemote.ok, true);
  assert.equal(fromRemote.missingWatchSource, false);
  assert.deepEqual(fromRemote.uploadNames, []);
  assert.deepEqual(fromRemote.missingSecrets, []);
});

test('either watch source name is accepted and queued for upload', () => {
  const accountsEnv = {
    BRAIN_TOKEN: 'brain-token-value',
    GEMINI_API_KEY: 'gemini-key-value',
    GITHUB_TOKEN: 'github-token-value',
    SUPABASE_SERVICE_ROLE_KEY: 'supabase-key-value',
    WATCH_ACCOUNTS: '0x00000000000000000000000000000000000000a1',
  };
  const r = checkDeployInputs({ token: VALID_TOKEN, env: accountsEnv, remoteSecrets: [] });
  assert.equal(r.ok, true);
  assert.equal(r.missingWatchSource, false);
  assert.equal(r.uploadNames.includes('WATCH_ACCOUNTS'), true);
  assert.equal(r.uploadNames.includes('WATCH_SOURCE_URL'), false);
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
