// PURPOSE: 06 self heal.test module or file in aave-keeper-base.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { hasCredentialedRepoUrl, redactCliOutput } from '../scripts/self-heal.js';
import { runSelfHeal, type SelfHealDeps } from '../src/self-heal.js';
import { fakeFetch, jsonResponse } from './helpers.js';

const COMMIT = 'a1b2c3d4e5f6a7b8';

function harness(options: {
  checkResults: Array<{ exitCode: number; output: string }>;
  draft?: string;
  geminiKey?: string;
}) {
  const events: string[] = [];
  const written: Record<string, string> = {};
  const gitCalls: string[][] = [];
  const checks = [...options.checkResults];
  let fetchCount = 0;
  const { fetchImpl } = fakeFetch(() => {
    fetchCount += 1;
    return jsonResponse({ choices: [{ message: { content: options.draft ?? '<<<FILE readme.txt>>>\nhealed\n<<<END FILE>>>' } }] });
  });
  const deps: SelfHealDeps = {
    readFile: async (path) => {
      events.push(`read:${path}`);
      return 'broken';
    },
    writeFile: async (path, content) => {
      events.push(`write:${path}`);
      written[path] = content;
    },
    runCheck: async () => {
      const result = checks.shift() ?? { exitCode: 1, output: 'still red' };
      events.push(`check:${result.exitCode}`);
      return result;
    },
    runGit: async (args) => {
      events.push(`git:${args.join(' ')}`);
      gitCalls.push(args);
      return args[0] === 'rev-parse' ? COMMIT : '';
    },
    env: options.geminiKey ? { GEMINI_API_KEY: options.geminiKey } : {},
    fetchImpl,
    now: () => new Date('2026-12-19T05:00:00.000Z'),
  };
  return { deps, events, written, gitCalls, fetchCount: () => fetchCount };
}

test('an already-green check is refused: nothing to heal, no model call, no commit', async () => {
  const h = harness({ checkResults: [{ exitCode: 0, output: 'all good' }], geminiKey: 'k' });
  const report = await runSelfHeal(h.deps, { check: 'npm test', prompt: 'fix', files: ['readme.txt'] });
  assert.equal(report.ok, false);
  assert.equal(report.code, 'ALREADY_GREEN');
  assert.match(report.message, /REFUSED/);
  assert.equal(h.fetchCount(), 0);
  assert.equal(h.gitCalls.length, 0);
});

test('missing fallback key is REFUSED loudly after red is confirmed, with no commit', async () => {
  const h = harness({ checkResults: [{ exitCode: 1, output: 'red failure' }] });
  const report = await runSelfHeal(h.deps, { check: 'npm test', prompt: 'fix', files: ['readme.txt'] });
  assert.equal(report.ok, false);
  assert.equal(report.code, 'GEMINI_API_KEY_MISSING');
  assert.match(report.message, /GEMINI_API_KEY/);
  assert.equal(h.fetchCount(), 0);
  assert.equal(h.gitCalls.length, 0);
});

test('a patch that stays red is refused and never committed', async () => {
  const h = harness({
    checkResults: [
      { exitCode: 1, output: 'red' },
      { exitCode: 1, output: 'still red' },
    ],
    geminiKey: 'k',
  });
  const report = await runSelfHeal(h.deps, { check: 'npm test', prompt: 'fix', files: ['readme.txt'] });
  assert.equal(report.ok, false);
  assert.equal(report.code, 'STILL_RED');
  assert.equal(report.greenExitCode, 1);
  assert.deepEqual(Object.keys(h.written), ['readme.txt']);
  assert.equal(h.gitCalls.length, 0, 'no branch or commit on a still-red patch');
});

test('a patch that turns red to green commits to a branch and reports the hash', async () => {
  const h = harness({
    checkResults: [
      { exitCode: 1, output: 'red assertion failed' },
      { exitCode: 0, output: 'green' },
    ],
    geminiKey: 'k',
  });
  const report = await runSelfHeal(h.deps, { check: 'npm test', prompt: 'fix the test', files: ['readme.txt'], branch: 'brain/fix-1' });
  assert.equal(report.ok, true);
  assert.equal(report.code, 'FIXED');
  assert.equal(report.branch, 'brain/fix-1');
  assert.equal(report.commit, COMMIT);
  assert.equal(report.redExitCode, 1);
  assert.equal(report.greenExitCode, 0);
  assert.equal(h.written['readme.txt'], 'healed\n');
  assert.ok(h.events.indexOf('check:1') < h.events.indexOf('write:readme.txt'));
  assert.ok(h.events.indexOf('write:readme.txt') < h.events.indexOf('check:0'));
  assert.deepEqual(h.gitCalls[0], ['checkout', '-b', 'brain/fix-1']);
  assert.deepEqual(h.gitCalls[1], ['add', '-A']);
  assert.equal(h.gitCalls[2][0], 'commit');
  assert.deepEqual(h.gitCalls[3], ['rev-parse', 'HEAD']);
  assert.match(report.message, /red \(exit 1\) then green/);
});

test('self-heal redacts failing output before the model and redacts draft errors', async () => {
  const key = 'gemini-sentinel-key-12345';
  const ciUrl = `https://ci.example/job/run?token=${key}`;
  const h = harness({ checkResults: [{ exitCode: 1, output: `failing at ${ciUrl} with key ${key}` }], geminiKey: key });
  const { fetchImpl, calls } = fakeFetch(
    () => new Response(`model failed ${key} https://generativelanguage.googleapis.com/v1?key=${key}`, { status: 500 }),
  );
  h.deps.fetchImpl = fetchImpl;
  const report = await runSelfHeal(h.deps, { check: 'npm test', prompt: 'fix', files: ['readme.txt'] });
  assert.equal(report.code, 'FALLBACK_MODELS_FAILED');
  assert.match(report.message, /HTTP 500/);
  for (const bad of [key, 'https://', '/v1?key=', '?token=']) {
    assert.equal(report.message.includes(bad), false, `report leaked ${bad}`);
  }
  assert.equal(calls.length, 1);
  const sent = calls[0].body ?? '';
  for (const bad of [key, 'https://ci.example', '?token=']) {
    assert.equal(sent.includes(bad), false, `model logs leaked ${bad}`);
  }
  assert.match(sent, /ci\.example/);
});

test('self-heal CLI redacts clone output and refuses a credentialed --repo URL', () => {
  const key = 'gemini-sentinel-key-12345';
  const token = 'ghs_abcdefghijklmnopqrstuvwx';
  const repo = `https://x-access-token:${token}@github.com/org/repo.git`;
  const raw = `fatal: repo '${repo}' failed; env ${key}`;
  const redacted = redactCliOutput(raw, { GEMINI_API_KEY: key }, repo);
  for (const bad of [token, 'https://', 'x-access-token', 'github.com/org/repo.git', key]) {
    assert.equal(redacted.includes(bad), false, `CLI output leaked ${bad}`);
  }
  assert.match(redacted, /github\.com/);

  assert.equal(hasCredentialedRepoUrl(repo), true);
  assert.equal(hasCredentialedRepoUrl('https://github.com/org/repo.git'), false);
  assert.equal(hasCredentialedRepoUrl('/tmp/repo'), false);

  const res = spawnSync(
    process.execPath,
    ['--import', 'tsx', 'cloud-brain/scripts/self-heal.ts', '--repo', repo, '--prompt', 'fix'],
    { encoding: 'utf8', timeout: 30_000 },
  );
  assert.equal(res.status, 2);
  const stderr = String(res.stderr ?? '');
  assert.match(stderr, /REFUSED: --repo URL must not contain credentials/);
  assert.equal(stderr.includes(token), false);
  assert.equal(stderr.includes('https://'), false);
});

test('self-heal CLI redacts bare tokens from link env values and turns their URLs host only', () => {
  const rpcToken = 'rpc-link-sentinel-3f7c1a9e';
  const watchToken = 'watch-link-sentinel-6b2d9f4a';
  const env = {
    ETH_RPC_URL: `https://rpc.example/v3/${rpcToken}?apikey=${rpcToken}`,
    WATCH_SOURCE_URL: `https://watch.example/read?token=${watchToken}`,
  };
  const out = redactCliOutput(`fatal: auth failed for relay:${watchToken} and rpc key ${rpcToken} at ${env.ETH_RPC_URL}`, env);
  for (const bad of [rpcToken, watchToken, 'https://', '/v3/', '?apikey=', '?token=']) {
    assert.equal(out.includes(bad), false, `CLI output leaked ${bad}`);
  }
  assert.match(out, /relay:\*\*\*/);
  assert.match(out, /rpc\.example/);
});

test('a patch that touches a money path is refused before it is applied', async () => {
  const h = harness({
    checkResults: [{ exitCode: 1, output: 'red' }],
    geminiKey: 'k',
    draft: '<<<FILE contracts/FlashLiquidator.sol>>>\nevil\n<<<END FILE>>>',
  });
  const report = await runSelfHeal(h.deps, { check: 'npm test', prompt: 'fix', files: ['readme.txt'] });
  assert.equal(report.ok, false);
  assert.equal(report.code, 'MONEY_PATH_REFUSED');
  assert.equal(Object.keys(h.written).length, 0);
  assert.equal(h.gitCalls.length, 0);
});
