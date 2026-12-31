// PURPOSE: Test file that checks integrations.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  INTEGRATIONS,
  envNamePresent,
  envNameStatus,
  githubReadFile,
  integrationKeyReport,
  requireEnvName,
} from '../src/integrations.js';

const CONNECTED = [
  'github',
  'gitlab',
  'gmail',
  'google-calendar',
  'google-docs',
  'google-drive',
  'google-analytics',
  'google-super',
  'alchemy',
  'etherscan',
  'gemini',
  'supabase',
  'uniswap-api',
  'anthropic',
];

test('registry lists every connected integration plus Stripe and PayPal as not connected', () => {
  for (const id of CONNECTED) {
    assert.ok(INTEGRATIONS.some((entry) => entry.id === id), `missing connected integration ${id}`);
  }
  for (const id of ['stripe', 'paypal']) {
    const entry = INTEGRATIONS.find((item) => item.id === id);
    assert.ok(entry !== undefined, `missing ${id}`);
    assert.equal(entry.status, 'NOT_CONNECTED');
  }
  for (const entry of INTEGRATIONS) {
    assert.ok(entry.docFile.startsWith('docs/integrations/'), `${entry.id} has no canon doc file`);
    assert.ok(entry.docUrl.startsWith('https://'), `${entry.id} has no https doc URL`);
    assert.ok(entry.moneyImpact.trim() !== '', `${entry.id} has no money impact`);
    assert.ok(entry.needsChenzo.trim() !== '', `${entry.id} has no what-needs-Chenzo line`);
  }
});

test('env status reports PRESENT and ABSENT by exact name only and never returns a value', () => {
  const sentinel = 'sentinel-integration-value-12345';
  const env = { GITHUB_TOKEN: sentinel, ETHERSCAN_API_KEY: '   ', UNISWAP_API_KEY: '' };
  assert.deepEqual(envNameStatus(env, ['GITHUB_TOKEN', 'ETHERSCAN_API_KEY', 'UNISWAP_API_KEY']), [
    { name: 'GITHUB_TOKEN', present: true },
    { name: 'ETHERSCAN_API_KEY', present: false },
    { name: 'UNISWAP_API_KEY', present: false },
  ]);
  assert.equal(envNamePresent(env, 'GITHUB_TOKEN'), true);
  assert.equal(envNamePresent(env, 'SUPABASE_URL'), false);
  const report = integrationKeyReport(env);
  const serialized = JSON.stringify(report);
  assert.equal(serialized.includes(sentinel), false);
  assert.equal(JSON.stringify(envNameStatus(env, ['GITHUB_TOKEN'])).includes(sentinel), false);
});

test('integration key report marks missing required names by exact name', () => {
  const report = integrationKeyReport({ GITHUB_TOKEN: 'x' });
  const github = report.find((row) => row.id === 'github');
  assert.ok(github !== undefined);
  assert.deepEqual(github.missingRequired, []);
  const supabase = report.find((row) => row.id === 'supabase');
  assert.ok(supabase !== undefined);
  assert.deepEqual(supabase.missingRequired, ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']);
});

test('a missing required name refuses loudly with the exact name and never a value', () => {
  assert.throws(
    () => requireEnvName({}, 'SUPABASE_URL', 'shared ledger read'),
    (error: unknown) =>
      error instanceof Error &&
      error.message.includes('INTEGRATION_REFUSED') &&
      error.message.includes('SUPABASE_URL') &&
      error.message.includes('shared ledger read'),
  );
  assert.throws(
    () => requireEnvName({ UNISWAP_API_KEY: '  ' }, 'UNISWAP_API_KEY', 'quote read'),
    /INTEGRATION_REFUSED: UNISWAP_API_KEY is not set/,
  );
  const sentinel = 'sentinel-secret-value-98765';
  assert.throws(
    () => requireEnvName({ GITHUB_TOKEN: '  ' }, 'GITHUB_TOKEN', 'read'),
    (error: unknown) => error instanceof Error && !error.message.includes(sentinel),
  );
  assert.equal(requireEnvName({ GITHUB_TOKEN: ' trimmed ' }, 'GITHUB_TOKEN', 'read'), 'trimmed');
});

test('GitHub read client refuses before any request when GITHUB_TOKEN is missing', async () => {
  let called = false;
  await assert.rejects(
    () =>
      githubReadFile({
        env: {},
        owner: 'vinnieboy707',
        repo: 'aave-keeper-base',
        path: 'README.md',
        fetchImpl: (async () => {
          called = true;
          return new Response('{}');
        }) as typeof fetch,
      }),
    /INTEGRATION_REFUSED: GITHUB_TOKEN is not set/,
  );
  assert.equal(called, false);
});

test('GitHub read client decodes a file and sends exact URL, auth and API version headers', async () => {
  const token = 'sentinel-github-token-55555';
  const content = '# README\n';
  let seenUrl = '';
  let seenInit: RequestInit | undefined;
  const result = await githubReadFile({
    env: { GITHUB_TOKEN: token },
    owner: 'vinnieboy707',
    repo: 'aave-keeper-base',
    path: 'docs/INDEX.md',
    ref: 'main',
    now: () => new Date('2026-12-27T07:50:00Z'),
    fetchImpl: (async (url: string, init?: RequestInit) => {
      seenUrl = url;
      seenInit = init;
      return new Response(JSON.stringify({ sha: 'abc123', encoding: 'base64', content: Buffer.from(content).toString('base64') }), { status: 200 });
    }) as typeof fetch,
  });
  assert.equal(seenUrl, 'https://api.github.com/repos/vinnieboy707/aave-keeper-base/contents/docs/INDEX.md?ref=main');
  assert.equal((seenInit?.headers as Record<string, string>).authorization, `Bearer ${token}`);
  assert.equal((seenInit?.headers as Record<string, string>)['X-GitHub-Api-Version'], '2022-11-28');
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.content, content);
    assert.equal(result.sha, 'abc123');
    assert.equal(result.readAtLosAngeles, '2026-12-26 23:50:00 PST');
  }
});

test('GitHub read client returns FAILED on HTTP error and scrubs the token from the reason', async () => {
  const token = 'sentinel-github-token-66666';
  const result = await githubReadFile({
    env: { GITHUB_TOKEN: token },
    owner: 'vinnieboy707',
    repo: 'aave-keeper-base',
    path: 'missing.txt',
    now: () => new Date('2026-12-27T07:50:00Z'),
    fetchImpl: (async () =>
      new Response(`bad credentials for ${token}`, { status: 401 })) as typeof fetch,
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.match(result.reason, /GitHub HTTP 401/);
    assert.equal(result.reason.includes(token), false);
    assert.match(result.reason, /\*\*\*/);
    assert.match(result.readAtLosAngeles, /PST$/);
  }
});

test('GitHub read client returns FAILED on network error and on non-file bodies', async () => {
  const token = 'sentinel-github-token-77777';
  const failed = await githubReadFile({
    env: { GITHUB_TOKEN: token },
    owner: 'vinnieboy707',
    repo: 'aave-keeper-base',
    path: 'README.md',
    now: () => new Date('2026-12-27T07:50:00Z'),
    fetchImpl: (async () => {
      throw new Error(`socket hang up ${token}`);
    }) as typeof fetch,
  });
  assert.equal(failed.ok, false);
  if (!failed.ok) {
    assert.match(failed.reason, /GitHub request failed/);
    assert.equal(failed.reason.includes(token), false);
  }
  const directory = await githubReadFile({
    env: { GITHUB_TOKEN: token },
    owner: 'vinnieboy707',
    repo: 'aave-keeper-base',
    path: 'docs',
    now: () => new Date('2026-12-27T07:50:00Z'),
    fetchImpl: (async () => new Response(JSON.stringify([{ name: 'INDEX.md' }]), { status: 200 })) as typeof fetch,
  });
  assert.equal(directory.ok, false);
  if (!directory.ok) assert.match(directory.reason, /no base64 file content/);
});
