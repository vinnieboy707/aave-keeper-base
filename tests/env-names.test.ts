/**
 * Chenzo's exact secret names are the primary names the code reads.
 *
 * Each case fails when a required secret is present only under his name and
 * the code still reports it missing, or when a missing secret is accepted as
 * an empty value instead of refused.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { supabaseConfig } from '../src/supabase.js';
import { webhookConfigFromEnv } from '../src/webhook.js';
import { ownerSignerPlan, resolveOwnerSigner, resolveSigner, signerPlan } from '../src/signer.js';
import { envFirst, ownerWalletFromEnv } from '../src/config.js';

const KEY = `0x${'11'.repeat(32)}` as const;
const OTHER_KEY = `0x${'22'.repeat(32)}` as const;
const SECRET = 'sb_secret_test_key_0123456789';
const URL = 'https://example.supabase.co';
const OWNER = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a' as const;

test('supabaseConfig reads SUPABASE_SECRET_KEY as the primary write key and refuses a missing key', () => {
  const fromHisName = supabaseConfig({ SUPABASE_URL: URL, SUPABASE_SECRET_KEY: SECRET });
  assert.equal(fromHisName.key, SECRET);

  const primaryWins = supabaseConfig({
    SUPABASE_URL: URL,
    SUPABASE_SECRET_KEY: SECRET,
    SUPABASE_SERVICE_ROLE_KEY: 'old-service-role-key',
    SUPABASE_SERVICE_KEY: 'old-service-key',
    SUPABASE_KEY: 'old-key',
  });
  assert.equal(primaryWins.key, SECRET);

  assert.throws(
    () => supabaseConfig({ SUPABASE_URL: URL, SUPABASE_SECRET_KEY: '   ' }),
    /no Supabase key/,
    'a whitespace-only secret is missing and must be refused, not treated as a key',
  );
  assert.throws(
    () => supabaseConfig({ SUPABASE_URL: URL, SUPABASE_SECRET_KEY: '', SUPABASE_SERVICE_ROLE_KEY: '' }),
    /no Supabase key/,
  );
});

test('webhookConfigFromEnv reads RELAY_KEEPER_TOKEN as the primary token and refuses a half pair', () => {
  const fromHisName = webhookConfigFromEnv({
    KEEPER_WEBHOOK_URL: 'https://relay.example/keeper',
    RELAY_KEEPER_TOKEN: 'relay-token',
  } as NodeJS.ProcessEnv);
  assert.equal(fromHisName.token, 'relay-token');

  const primaryWins = webhookConfigFromEnv({
    KEEPER_WEBHOOK_URL: 'https://relay.example/keeper',
    RELAY_KEEPER_TOKEN: 'his-token',
    KEEPER_WEBHOOK_TOKEN: 'old-token',
  } as NodeJS.ProcessEnv);
  assert.equal(primaryWins.token, 'his-token');

  const fromOldFallback = webhookConfigFromEnv({
    KEEPER_WEBHOOK_URL: 'https://relay.example/keeper',
    KEEPER_WEBHOOK_TOKEN: 'old-fallback-token',
  } as NodeJS.ProcessEnv);
  assert.equal(fromOldFallback.token, 'old-fallback-token', 'the old keeper name still works as a fallback');

  assert.throws(
    () =>
      webhookConfigFromEnv({
        KEEPER_WEBHOOK_URL: 'https://relay.example/keeper',
        RELAY_KEEPER_TOKEN: '   ',
      } as NodeJS.ProcessEnv),
    /half-configured/,
    'a whitespace-only token must not count as configured',
  );
  assert.throws(
    () => webhookConfigFromEnv({ RELAY_KEEPER_TOKEN: 'relay-token' } as NodeJS.ProcessEnv),
    /half-configured/,
  );
});

test('keeper signer reads OPERATER_OF_KEEPER_PRIVATE_KEY as the primary operator key', () => {
  const plan = signerPlan('keeper', { OPERATER_OF_KEEPER_PRIVATE_KEY: KEY } as NodeJS.ProcessEnv);
  assert.ok(plan, 'the operator key under Chenzo spelling must be found');
  assert.equal(plan.rawKey, KEY);
  assert.equal(resolveSigner('keeper', { OPERATER_OF_KEEPER_PRIVATE_KEY: KEY } as NodeJS.ProcessEnv)?.privateKey, KEY);

  const primaryWins = signerPlan('keeper', {
    OPERATER_OF_KEEPER_PRIVATE_KEY: KEY,
    PRIVATE_KEY: OTHER_KEY,
  } as NodeJS.ProcessEnv);
  assert.equal(primaryWins?.rawKey, KEY);

  assert.equal(
    signerPlan('keeper', { OPERATER_OF_KEEPER_PRIVATE_KEY: '   ' } as NodeJS.ProcessEnv),
    undefined,
    'whitespace is not a signing key',
  );
});

test('owner signer reads OWNER_PRIVATE_KEY as the primary owner key and whitespace is not a key', () => {
  const plan = ownerSignerPlan({ OWNER_PRIVATE_KEY: KEY } as NodeJS.ProcessEnv);
  assert.ok(plan, 'the owner key under Chenzo spelling must be found');
  assert.equal(plan.rawKey, KEY);
  assert.equal(resolveOwnerSigner({ OWNER_PRIVATE_KEY: KEY } as NodeJS.ProcessEnv)?.privateKey, KEY);

  const primaryWins = ownerSignerPlan({ OWNER_PRIVATE_KEY: KEY, OWNER_KEY: OTHER_KEY } as NodeJS.ProcessEnv);
  assert.equal(primaryWins?.rawKey, KEY);

  assert.equal(
    ownerSignerPlan({ OWNER_PRIVATE_KEY: '   ' } as NodeJS.ProcessEnv),
    undefined,
    'a whitespace owner key must not be treated as configured',
  );
});

test('owner address reads OWNER_WALLET as the primary name', () => {
  assert.equal(ownerWalletFromEnv({ OWNER_WALLET: OWNER } as NodeJS.ProcessEnv), OWNER);
  assert.equal(ownerWalletFromEnv({ OWNER_WALLET: OWNER, OWNER_ADDRESS: '0x0000000000000000000000000000000000000001' } as NodeJS.ProcessEnv), OWNER);
  assert.equal(ownerWalletFromEnv({ OWNER_WALLET: '   ' } as NodeJS.ProcessEnv), undefined);
});

test('envFirst returns the first non-blank value and lets the primary name win', () => {
  const env = { OPERATER_OF_KEEPER_PRIVATE_KEY: '  primary  ', PRIVATE_KEY: 'fallback' } as NodeJS.ProcessEnv;
  assert.equal(envFirst(env, ['OPERATER_OF_KEEPER_PRIVATE_KEY', 'PRIVATE_KEY']), 'primary');
  assert.equal(envFirst({ PRIVATE_KEY: 'fallback' }, ['OPERATER_OF_KEEPER_PRIVATE_KEY', 'PRIVATE_KEY']), 'fallback');
  assert.equal(envFirst({ OPERATER_OF_KEEPER_PRIVATE_KEY: '   ', PRIVATE_KEY: 'fallback' }, ['OPERATER_OF_KEEPER_PRIVATE_KEY', 'PRIVATE_KEY']), 'fallback');
  assert.equal(envFirst({ OPERATER_OF_KEEPER_PRIVATE_KEY: '   ' }, ['OPERATER_OF_KEEPER_PRIVATE_KEY']), undefined);
});
