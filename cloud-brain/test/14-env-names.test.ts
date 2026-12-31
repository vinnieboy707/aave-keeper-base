// PURPOSE: Chenzo's exact secret names in the Cloud Brain.
/**
 * Chenzo's exact secret names in the Cloud Brain.
 *
 * His names are primary: CLOUDFLARE_API_TOKEN, SUPABASE_SECRET_KEY and the
 * accepted Supabase fallbacks. A missing or whitespace-only secret is refused
 * loudly, never treated as an empty key or a successful read.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkDeployInputs } from '../src/deploy-check.js';
import { runDeployCheck } from '../scripts/deploy-check.js';
import { checkBrainMemoryTable } from '../src/preflight.js';
import { createSupabaseMemory } from '../src/memory.js';
import { readMoneyStatus } from '../src/watch.js';
import { fakeFetch, jsonResponse } from './helpers.js';

const VALID_TOKEN = 'A'.repeat(40);
const SECRET = 'sb_secret_test_key_0123456789';

function hisEnv(): Record<string, string> {
  return {
    CLOUDFLARE_API_TOKEN: VALID_TOKEN,
    SUPABASE_SECRET_KEY: SECRET,
    BRAIN_TOKEN: 'brain-token-value',
    GEMINI_API_KEY: 'gemini-key-value',
    GITHUB_TOKEN: 'github-token-value',
    WATCH_SOURCE_URL: 'https://watch.example/snapshot',
  };
}

test('runDeployCheck accepts Chenzo names: CLOUDFLARE_API_TOKEN and SUPABASE_SECRET_KEY', () => {
  const result = runDeployCheck(hisEnv());
  assert.equal(result.ok, true, result.lines.join('\n'));
  assert.equal(result.exitCode, 0);
  assert.deepEqual(result.missingNames, []);
});

test('checkDeployInputs accepts SUPABASE_SECRET_KEY and queues it for upload', () => {
  const result = checkDeployInputs({ token: VALID_TOKEN, env: hisEnv(), remoteSecrets: [] });
  assert.equal(result.ok, true, result.refusals.join('\n'));
  assert.equal(result.uploadNames.includes('SUPABASE_SECRET_KEY'), true);
  assert.equal(result.uploadNames.includes('WATCH_SOURCE_URL'), true);
  assert.deepEqual(result.missingSecrets, []);
});

test('a missing or whitespace-only secret refuses loudly and makes no request', async () => {
  const { fetchImpl, calls } = fakeFetch(() => jsonResponse({}, 201));
  const white = createSupabaseMemory({ SUPABASE_SECRET_KEY: '   ' }, { fetchImpl, url: 'https://example.supabase.co' });
  const write = await white.write({ kind: 'lesson', payload: { a: 1 } });
  assert.equal(write.ok, false);
  assert.equal(write.status, 'FAILED');
  assert.match(write.error ?? '', /REFUSED: SUPABASE_SERVICE_ROLE_KEY/);
  assert.equal(calls.length, 0, 'a whitespace key must not make a request');

  const missing = await checkBrainMemoryTable({ env: { SUPABASE_SECRET_KEY: '  ' }, fetchImpl });
  assert.equal(missing.status, 'FAILED');
  assert.match(missing.detail, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.equal(calls.length, 0);

  const badDeploy = runDeployCheck({ ...hisEnv(), CLOUDFLARE_API_TOKEN: '   ', SUPABASE_SECRET_KEY: '   ' });
  assert.equal(badDeploy.ok, false);
  assert.equal(badDeploy.exitCode, 1);
  assert.equal(badDeploy.lines.join('\n').includes('DEPLOY CHECK OK'), false);
});

test('SUPABASE_SECRET_KEY works for shared memory writes, money reads and preflight', async () => {
  const { fetchImpl, calls } = fakeFetch(() => jsonResponse([{ id: 1 }], 200));
  const client = createSupabaseMemory(
    { SUPABASE_SECRET_KEY: SECRET, SUPABASE_URL: 'https://example.supabase.co' },
    { fetchImpl },
  );
  const read = await client.readTable('queue_rows', 5);
  assert.equal(read.ok, true);
  assert.equal(calls[0]?.headers.apikey, SECRET);

  const status = await readMoneyStatus({ SUPABASE_SECRET_KEY: SECRET }, fetchImpl);
  assert.equal(status.queue.ok, true);
  assert.equal(status.intents.ok, true);
  assert.equal(status.fees.ok, true);
  assert.equal(status.council.ok, true);
  for (const call of calls) assert.equal(call.method, 'GET');

  const table = await checkBrainMemoryTable(
    { env: { SUPABASE_SECRET_KEY: SECRET, SUPABASE_URL: 'https://example.supabase.co' }, fetchImpl },
  );
  assert.equal(table.status, 'exists', table.detail);
  assert.equal(calls[calls.length - 1]?.headers.apikey, SECRET);
});
