// PURPOSE: 09 deploy script.test module or file in aave-keeper-base.
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runDeployCheck } from '../scripts/deploy-check.js';
import { CLOUDFLARE_TOKEN_SHAPE_GUARD } from '../src/deploy-check.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const VALID_TOKEN = 'B'.repeat(40);
const REQUIRED_FIVE = [
  'CLOUDFLARE_API_TOKEN',
  'BRAIN_TOKEN',
  'GEMINI_API_KEY',
  'GITHUB_TOKEN',
  'SUPABASE_SERVICE_ROLE_KEY',
] as const;

function watchLink(): string {
  const watchToken = ['watch', 'secret', '1234'].join('-');
  return ['https:', '', 'watch.example.test:8443', 'path'].join('/') + '?' + ['token', watchToken].join('=');
}

function baseEnv(): Record<string, string> {
  return {
    CLOUDFLARE_API_TOKEN: VALID_TOKEN,
    GEMINI_API_KEY: 'gemini-key-value-1234',
    BRAIN_TOKEN: 'brain-token-value-1234',
    GITHUB_TOKEN: 'github-token-value-1234',
    SUPABASE_SERVICE_ROLE_KEY: 'supabase-key-value-1234',
    WATCH_SOURCE_URL: watchLink(),
  };
}

function assertNoValues(text: string, env: Record<string, string>): void {
  for (const value of Object.values(env)) {
    assert.equal(text.includes(value), false, 'deploy check output must never contain an env value');
  }
  assert.equal(text.includes('https://'), false, 'deploy check output must never contain a full watch URL');
  assert.equal(text.includes('watch.example.test:8443'), false, 'deploy check output must never contain the watch host link');
  assert.equal(text.includes('?token='), false, 'deploy check output must never contain the watch query');
}

test('watch link is built from parts, has a token query and never prints in deploy check output', () => {
  const link = watchLink();
  assert.equal(link.includes('?token='), true);
  assert.equal(link.includes(['watch', 'secret', '1234'].join('-')), true);
  const env = baseEnv();
  const r = runDeployCheck(env);
  assert.equal(r.ok, true);
  assertNoValues(r.lines.join('\n'), env);
  const run = runCli(env);
  assert.equal(run.status, 0);
  assertNoValues(run.output, env);
});

for (const name of REQUIRED_FIVE) {
  test(`deploy check refuses loudly when ${name} is unset`, () => {
    const env = baseEnv();
    delete (env as Record<string, string | undefined>)[name];
    const r = runDeployCheck(env);
    assert.equal(r.ok, false);
    assert.equal(r.exitCode, 1);
    assert.ok(r.missingNames.includes(name), `missingNames must include ${name}`);
    assert.ok(r.lines.includes(`REFUSED: ${name} is not set.`), `refusal line must name ${name}`);
    assert.equal(r.watchSourceMissing, false);
    assertNoValues(r.lines.join('\n'), baseEnv());
  });
}

test('deploy check refuses loudly when the watch source is unset', () => {
  const env = baseEnv();
  delete (env as Record<string, string | undefined>).WATCH_SOURCE_URL;
  const r = runDeployCheck(env);
  assert.equal(r.ok, false);
  assert.equal(r.exitCode, 1);
  assert.equal(r.watchSourceMissing, true);
  assert.deepEqual(r.missingNames, []);
  assert.match(r.lines.join('\n'), /watch source is not set/);
  assert.match(r.lines.join('\n'), /WATCH_SOURCE_URL or WATCH_ACCOUNTS/);
  assertNoValues(r.lines.join('\n'), baseEnv());
});

test('deploy check accepts WATCH_ACCOUNTS as the watch source', () => {
  const env = baseEnv();
  delete (env as Record<string, string | undefined>).WATCH_SOURCE_URL;
  env.WATCH_ACCOUNTS = '0x00000000000000000000000000000000000000a1';
  const r = runDeployCheck(env);
  assert.equal(r.ok, true);
  assert.equal(r.exitCode, 0);
  assert.equal(r.watchSourceMissing, false);
  assertNoValues(r.lines.join('\n'), { ...baseEnv(), WATCH_ACCOUNTS: env.WATCH_ACCOUNTS });
});

test('deploy check treats empty and whitespace values as unset', () => {
  const env = {
    CLOUDFLARE_API_TOKEN: '   ',
    GEMINI_API_KEY: '',
    BRAIN_TOKEN: '\t',
    GITHUB_TOKEN: ' ',
    SUPABASE_SERVICE_ROLE_KEY: '',
    WATCH_SOURCE_URL: '   ',
  };
  const r = runDeployCheck(env);
  assert.equal(r.ok, false);
  assert.equal(r.exitCode, 1);
  assert.deepEqual(r.missingNames, [...REQUIRED_FIVE]);
  assert.equal(r.watchSourceMissing, true);
});

test('deploy check refuses every missing name at once and never prints values', () => {
  const r = runDeployCheck({});
  assert.equal(r.ok, false);
  assert.equal(r.exitCode, 1);
  assert.equal(r.watchSourceMissing, true);
  assert.deepEqual(r.missingNames, [...REQUIRED_FIVE]);
  for (const name of REQUIRED_FIVE) assert.ok(r.lines.includes(`REFUSED: ${name} is not set.`));
  assert.match(r.lines.join('\n'), /WATCH_SOURCE_URL or WATCH_ACCOUNTS/);
});

test('deploy check passes with all five names and a watch source', () => {
  const env = baseEnv();
  const r = runDeployCheck(env);
  assert.equal(r.ok, true);
  assert.equal(r.exitCode, 0);
  assert.deepEqual(r.missingNames, []);
  assert.match(r.lines.join('\n'), /DEPLOY CHECK OK/);
  assertNoValues(r.lines.join('\n'), env);
});

function runCli(env: Record<string, string>): { status: number | null; output: string } {
  const minimal: Record<string, string> = {
    PATH: process.env.PATH ?? '',
    HOME: process.env.HOME ?? '',
    NODE_NO_WARNINGS: '1',
    ...env,
  };
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'cloud-brain/scripts/deploy-check.ts'], {
    cwd: ROOT,
    encoding: 'utf8',
    env: minimal,
  });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

test('CLI exits 1 and prints the exact missing names without values', () => {
  const env = baseEnv();
  delete (env as Record<string, string | undefined>).BRAIN_TOKEN;
  delete (env as Record<string, string | undefined>).WATCH_SOURCE_URL;
  const run = runCli(env);
  assert.equal(run.status, 1);
  assert.match(run.output, /REFUSED: BRAIN_TOKEN is not set\./);
  assert.match(run.output, /watch source is not set/);
  assert.match(run.output, /WATCH_SOURCE_URL or WATCH_ACCOUNTS/);
  assertNoValues(run.output, env);
  assert.equal(run.output.includes(baseEnv().BRAIN_TOKEN), false);
});

test('CLI exits 0 when all required names and a watch source are set', () => {
  const env = baseEnv();
  const run = runCli(env);
  assert.equal(run.status, 0);
  assert.match(run.output, /DEPLOY CHECK OK/);
  assertNoValues(run.output, env);
});

test('CLI refuses a malformed CLOUDFLARE_API_TOKEN with guard cloudflare-api-token-shape and no value', () => {
  const env = baseEnv();
  const bad = 'not-a-cloudflare-token';
  env.CLOUDFLARE_API_TOKEN = bad;
  const run = runCli(env);
  assert.equal(run.status, 1);
  assert.match(run.output, new RegExp(`REFUSED: CLOUDFLARE_API_TOKEN fails guard ${CLOUDFLARE_TOKEN_SHAPE_GUARD}`));
  assertNoValues(run.output, env);
  assert.equal(run.output.includes(bad), false, 'CLI output must never print the malformed token');
});

test('deploy script refuses a malformed token before any network call and names the guard', () => {
  const bad = 'not-a-cloudflare-token';
  const dir = mkdtempSync(join(tmpdir(), 'brain-deploy-token-shape-'));
  try {
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    const wranglerMarker = join(dir, 'wrangler-called');
    const fakeNpx = join(bin, 'npx');
    writeFileSync(fakeNpx, `#!/bin/sh\necho called > ${JSON.stringify(wranglerMarker)}\nexit 1\n`);
    chmodSync(fakeNpx, 0o755);
    const fetchMarker = join(dir, 'fetch-called');
    const fakeFetch = join(dir, 'fake-fetch.mjs');
    writeFileSync(
      fakeFetch,
      `import { writeFileSync } from 'node:fs';\nglobalThis.fetch = async () => { writeFileSync(${JSON.stringify(fetchMarker)}, 'called'); return new Response('{}', { status: 200 }); };\n`,
    );
    const env: Record<string, string> = {
      PATH: `${bin}:${process.env.PATH ?? ''}`,
      HOME: process.env.HOME ?? '',
      NODE_NO_WARNINGS: '1',
      CLOUDFLARE_API_TOKEN: bad,
      CLOUDFLARE_ACC_ID: 'account-id-1234',
      WATCH_SOURCE_URL: watchLink(),
    };
    const result = spawnSync(
      process.execPath,
      ['--import', 'tsx', '--import', pathToFileURL(fakeFetch).href, 'cloud-brain/scripts/deploy.ts'],
      { cwd: ROOT, encoding: 'utf8', env },
    );
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
    assert.equal(result.status, 1);
    assert.match(output, new RegExp(`REFUSED: CLOUDFLARE_API_TOKEN fails guard ${CLOUDFLARE_TOKEN_SHAPE_GUARD}`));
    assert.equal(output.includes(bad), false, 'deploy script output must never print the malformed token');
    assert.equal(existsSync(fetchMarker), false, 'deploy script must refuse before any network call');
    assert.equal(existsSync(wranglerMarker), false, 'deploy script must refuse before any wrangler call');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('deploy script redacts the watch link from a wrangler error line that echoes it', () => {
  const link = watchLink();
  const watchToken = ['watch', 'secret', '1234'].join('-');
  const dir = mkdtempSync(join(tmpdir(), 'brain-deploy-redact-'));
  try {
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    const fakeNpx = join(bin, 'npx');
    writeFileSync(
      fakeNpx,
      [
        '#!/bin/sh',
        'case "$*" in',
        '  *" secret bulk"*) cat >/dev/null; exit 0;;',
        'esac',
        `printf '%s\\n' 'failed deploy echo ${link}' >&2`,
        'exit 1',
        '',
      ].join('\n'),
    );
    chmodSync(fakeNpx, 0o755);
    const fakeFetch = join(dir, 'fake-fetch.mjs');
    const remoteNames = [
      'BRAIN_TOKEN',
      'GEMINI_API_KEY',
      'GITHUB_TOKEN',
      'SUPABASE_SERVICE_ROLE_KEY',
      'WATCH_SOURCE_URL',
    ].map((name) => ({ name }));
    writeFileSync(
      fakeFetch,
      `globalThis.fetch = async () => new Response(JSON.stringify({ success: true, result: ${JSON.stringify(remoteNames)} }), { status: 200 });\n`,
    );
    const env: Record<string, string> = {
      PATH: `${bin}:${process.env.PATH ?? ''}`,
      HOME: process.env.HOME ?? '',
      NODE_NO_WARNINGS: '1',
      CLOUDFLARE_API_TOKEN: VALID_TOKEN,
      CLOUDFLARE_ACC_ID: 'account-id-1234',
      WATCH_SOURCE_URL: link,
    };
    const result = spawnSync(
      process.execPath,
      ['--import', 'tsx', '--import', pathToFileURL(fakeFetch).href, 'cloud-brain/scripts/deploy.ts'],
      { cwd: ROOT, encoding: 'utf8', env },
    );
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
    assert.equal(result.status, 1);
    assert.match(output, /REFUSED: wrangler deploy failed/);
    assert.equal(output.includes(link), false, 'deploy script output must not print the watch link whole');
    assert.equal(output.includes(watchToken), false, 'deploy script output must not print the watch link secret');
    assert.match(output, /\*\*\*/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
