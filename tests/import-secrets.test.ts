/**
 * Bulk secret import from one document.
 *
 * Chenzo hands the setup one text document with many keys. The importer must
 * load every recognised name into the two user env files at once, keep order,
 * never print a value, keep both files at mode 600, report unknown lines as
 * IGNORED instead of dropping them, and refuse a bad or empty input without
 * writing anything.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, test } from 'node:test';

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const SCRIPT = fileURLToPath(new URL('../scripts/import-secrets.mjs', import.meta.url));
const roots: string[] = [];

interface HomeFixture {
  home: string;
  config: string;
  secrets: string;
  cloudflare: string;
}

function fixture(): HomeFixture {
  const root = mkdtempSync(join(tmpdir(), 'secret-import-'));
  roots.push(root);
  const home = join(root, 'home');
  const config = join(home, '.config', 'aave-keeper');
  mkdirSync(home, { recursive: true });
  return { home, config, secrets: join(config, 'secrets.env'), cloudflare: join(config, 'cloudflare.env') };
}

function runImport(home: string, args: readonly string[] = []): { status: number | null; stdout: string; stderr: string; output: string } {
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home };
  delete env.XDG_CONFIG_HOME;
  const result = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: ROOT, env, encoding: 'utf8' });
  const stdout = result.stdout ?? '';
  const stderr = result.stderr ?? '';
  return { status: result.status, stdout, stderr, output: `${stdout}${stderr}` };
}

function writeKeys(home: string, lines: readonly string[], fileName = 'keys.txt'): string {
  const file = join(home, fileName);
  writeFileSync(file, `${lines.join('\n')}\n`);
  return file;
}

function assertNoValue(output: string): void {
  assert.equal(output.includes('fake-'), false, `output must not print any secret value or part of one:\n${output}`);
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

test('imports all keys from default ~/keys.txt into both env files at mode 600 and prints no value', () => {
  const { home, secrets, cloudflare } = fixture();
  writeKeys(home, [
    '# Chenzo keys doc',
    'OPERATER_OF_KEEPER_PRIVATE_KEY = fake-operator-111 # keeper key',
    'RELAY_KEEPER_TOKEN=fake-relay-222 RENDER_API_KEY = fake-render-333',
    'UNISWAP_API_KEY=“fake-uniswap-444”',
    'OWNER_WALLET=0x1111111111111111111111111111111111111111 owner wallet',
    'UNKNOWN_SECRET_KEY=fake-unknown-555',
    'a line without a pair',
    'ONEINCH_API=fake-oneinch-666',
    'BRAIN_TOKEN=fake-brain-777',
  ]);

  const result = runImport(home);
  assert.equal(result.status, 0, result.output);
  assert.match(result.stdout, /^ADDED OPERATER_OF_KEEPER_PRIVATE_KEY -> /m);
  assert.match(result.stdout, /^ADDED RELAY_KEEPER_TOKEN -> /m);
  assert.match(result.stdout, /^ADDED RENDER_API_KEY -> /m);
  assert.match(result.stdout, /^ADDED UNISWAP_API_KEY -> /m);
  assert.match(result.stdout, /^ADDED OWNER_WALLET -> /m);
  assert.match(result.stdout, /^ADDED ONEINCH_API -> /m);
  assert.match(result.stdout, /^ADDED BRAIN_TOKEN -> /m);
  assert.match(result.stdout, /^IGNORED UNKNOWN_SECRET_KEY \(line 6\): unrecognised name$/m);
  assert.match(result.stdout, /^IGNORED line 7: no KEY=value pair$/m);
  assertNoValue(result.output);

  const secretsText = readFileSync(secrets, 'utf8');
  assert.match(secretsText, /^OPERATER_OF_KEEPER_PRIVATE_KEY=fake-operator-111$/m);
  assert.match(secretsText, /^RELAY_KEEPER_TOKEN=fake-relay-222$/m);
  assert.match(secretsText, /^UNISWAP_API_KEY=fake-uniswap-444$/m);
  assert.match(secretsText, /^OWNER_WALLET=0x1111111111111111111111111111111111111111$/m);
  assert.match(secretsText, /^ONEINCH_API=fake-oneinch-666$/m);
  assert.match(secretsText, /^BRAIN_TOKEN=fake-brain-777$/m);
  assert.equal(secretsText.includes('RENDER_API_KEY'), false);
  assert.equal(secretsText.includes('UNKNOWN_SECRET_KEY'), false);
  assert.equal(readFileSync(cloudflare, 'utf8'), 'RENDER_API_KEY=fake-render-333\n');
  assert.equal(statSync(secrets).mode & 0o777, 0o600);
  assert.equal(statSync(cloudflare).mode & 0o777, 0o600);
});

test('updates in place, preserves order, repairs mode 600, and a second run does not duplicate', () => {
  const { home, config, secrets, cloudflare } = fixture();
  mkdirSync(config, { recursive: true });
  writeFileSync(
    secrets,
    [
      '# header',
      'OPERATER_OF_KEEPER_PRIVATE_KEY=fake-old-operator-111',
      'RELAY_KEEPER_TOKEN=fake-old-relay-222',
      'OWNER_WALLET=fake-same-owner-333',
      '',
    ].join('\n'),
  );
  writeFileSync(
    cloudflare,
    ['# cloudflare', 'RENDER_API_KEY=fake-old-render-444', 'CLOUDFLARE_ACC_ID=fake-same-acc-555', ''].join('\n'),
  );
  chmodSync(secrets, 0o644);
  chmodSync(cloudflare, 0o644);

  writeKeys(home, [
    'RELAY_KEEPER_TOKEN=fake-new-relay-666',
    'OWNER_WALLET=fake-same-owner-333',
    'UNISWAP_API_KEY=fake-new-uniswap-777',
    'RENDER_API_KEY=fake-new-render-888',
    'CLOUDFLARE_ACC_ID=fake-same-acc-555',
    'CLOUDFLARE_API_TOKEN=fake-new-cf-token-999',
  ]);

  const first = runImport(home);
  assert.equal(first.status, 0, first.output);
  assert.match(first.stdout, /^UPDATED RELAY_KEEPER_TOKEN -> /m);
  assert.match(first.stdout, /^UNCHANGED OWNER_WALLET -> /m);
  assert.match(first.stdout, /^ADDED UNISWAP_API_KEY -> /m);
  assert.match(first.stdout, /^UPDATED RENDER_API_KEY -> /m);
  assert.match(first.stdout, /^UNCHANGED CLOUDFLARE_ACC_ID -> /m);
  assert.match(first.stdout, /^ADDED CLOUDFLARE_API_TOKEN -> /m);
  assertNoValue(first.output);

  assert.deepEqual(readFileSync(secrets, 'utf8').trimEnd().split('\n'), [
    '# header',
    'OPERATER_OF_KEEPER_PRIVATE_KEY=fake-old-operator-111',
    'RELAY_KEEPER_TOKEN=fake-new-relay-666',
    'OWNER_WALLET=fake-same-owner-333',
    'UNISWAP_API_KEY=fake-new-uniswap-777',
  ]);
  assert.deepEqual(readFileSync(cloudflare, 'utf8').trimEnd().split('\n'), [
    '# cloudflare',
    'RENDER_API_KEY=fake-new-render-888',
    'CLOUDFLARE_ACC_ID=fake-same-acc-555',
    'CLOUDFLARE_API_TOKEN=fake-new-cf-token-999',
  ]);
  assert.equal(statSync(secrets).mode & 0o777, 0o600);
  assert.equal(statSync(cloudflare).mode & 0o777, 0o600);

  const second = runImport(home);
  assert.equal(second.status, 0, second.output);
  assert.match(second.stdout, /^UNCHANGED RELAY_KEEPER_TOKEN -> /m);
  assert.match(second.stdout, /^UNCHANGED OWNER_WALLET -> /m);
  assert.match(second.stdout, /^UNCHANGED UNISWAP_API_KEY -> /m);
  assert.match(second.stdout, /^UNCHANGED RENDER_API_KEY -> /m);
  assert.match(second.stdout, /^UNCHANGED CLOUDFLARE_ACC_ID -> /m);
  assert.match(second.stdout, /^UNCHANGED CLOUDFLARE_API_TOKEN -> /m);
  assert.equal(second.stdout.includes('ADDED'), false);
  assert.equal(second.stdout.includes('UPDATED'), false);
  assertNoValue(second.output);

  const secretsText = readFileSync(secrets, 'utf8');
  const cloudflareText = readFileSync(cloudflare, 'utf8');
  for (const name of ['RELAY_KEEPER_TOKEN', 'OWNER_WALLET', 'UNISWAP_API_KEY']) {
    assert.equal((secretsText.match(new RegExp(`^${name}=`, 'gm')) ?? []).length, 1, `${name} must appear once`);
  }
  for (const name of ['RENDER_API_KEY', 'CLOUDFLARE_ACC_ID', 'CLOUDFLARE_API_TOKEN']) {
    assert.equal((cloudflareText.match(new RegExp(`^${name}=`, 'gm')) ?? []).length, 1, `${name} must appear once`);
  }
  assert.equal(statSync(secrets).mode & 0o777, 0o600);
  assert.equal(statSync(cloudflare).mode & 0o777, 0o600);
});

test('keeps both pairs from one line and drops the trailing wallet note', () => {
  const { home, secrets, cloudflare } = fixture();
  writeKeys(home, [
    'RELAY_KEEPER_TOKEN = fake-relay-111 RENDER_API_KEY = fake-render-222 trailing note 0x2222222222222222222222222222222222222222',
  ]);

  const result = runImport(home);
  assert.equal(result.status, 0, result.output);
  assert.match(result.stdout, /^ADDED RELAY_KEEPER_TOKEN -> /m);
  assert.match(result.stdout, /^ADDED RENDER_API_KEY -> /m);
  assertNoValue(result.output);
  assert.equal(readFileSync(secrets, 'utf8'), 'RELAY_KEEPER_TOKEN=fake-relay-111\n');
  assert.equal(readFileSync(cloudflare, 'utf8'), 'RENDER_API_KEY=fake-render-222\n');
});

test('strips surrounding curly and straight quotes without keeping any quote character', () => {
  const { home, secrets, cloudflare } = fixture();
  writeKeys(home, [
    'UNISWAP_API_KEY=“fake-curly-111”',
    "OPERATER_OF_KEEPER_PRIVATE_KEY='fake-straight-222'",
    'OWNER_WALLET="fake-wallet-333"',
    'CLOUDFLARE_API_TOKEN=‘fake-single-curly-444’',
  ]);

  const result = runImport(home);
  assert.equal(result.status, 0, result.output);
  assertNoValue(result.output);
  assert.deepEqual(readFileSync(secrets, 'utf8').trimEnd().split('\n'), [
    'UNISWAP_API_KEY=fake-curly-111',
    'OPERATER_OF_KEEPER_PRIVATE_KEY=fake-straight-222',
    'OWNER_WALLET=fake-wallet-333',
  ]);
  assert.equal(readFileSync(cloudflare, 'utf8'), 'CLOUDFLARE_API_TOKEN=fake-single-curly-444\n');
});

test('refuses whitespace or an inner quote, changes nothing, and masks values in error output', () => {
  const { home, config, secrets, cloudflare } = fixture();
  mkdirSync(config, { recursive: true });
  writeFileSync(secrets, 'OWNER_WALLET=fake-keep-me-000\n');
  chmodSync(secrets, 0o600);
  const keys = writeKeys(home, [
    'RELAY_KEEPER_TOKEN=fake-good-before-error-111',
    'UNISWAP_API_KEY="fake value with spaces 222"',
  ]);

  const spaced = runImport(home, [keys]);
  assert.notEqual(spaced.status, 0, spaced.output);
  assert.match(spaced.output, /REFUSED/);
  assert.match(spaced.output, /UNISWAP_API_KEY/);
  assert.match(spaced.output, /whitespace/);
  assertNoValue(spaced.output);
  assert.equal(readFileSync(secrets, 'utf8'), 'OWNER_WALLET=fake-keep-me-000\n');
  assert.equal(existsSync(cloudflare), false);

  writeKeys(home, ['RELAY_KEEPER_TOKEN=fake-bad"quote-333']);
  const quoted = runImport(home, [keys]);
  assert.notEqual(quoted.status, 0, quoted.output);
  assert.match(quoted.output, /REFUSED/);
  assert.match(quoted.output, /RELAY_KEEPER_TOKEN/);
  assert.match(quoted.output, /quote/);
  assertNoValue(quoted.output);
  assert.equal(readFileSync(secrets, 'utf8'), 'OWNER_WALLET=fake-keep-me-000\n');
  assert.equal(existsSync(cloudflare), false);

  const code = [
    `import { maskSecretValues } from ${JSON.stringify(pathToFileURL(SCRIPT).href)};`,
    "console.log(maskSecretValues('failed for RELAY_KEEPER_TOKEN=fake-mask-secret-999 extra fake-mask-secret-999', ['fake-mask-secret-999']));",
  ].join('\n');
  const helper = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(helper.status, 0, helper.stderr);
  assert.equal((helper.stdout ?? '').includes('fake-mask-secret-999'), false);
  assert.match(helper.stdout ?? '', /\*\*\*/);
});

test('reports an unrecognised name and a line without a pair as IGNORED instead of dropping them', () => {
  const { home, secrets } = fixture();
  writeKeys(home, [
    'UNKNOWN_ONE=fake-unknown-111',
    'RELAY_KEEPER_TOKEN=fake-relay-222',
    'JUST SOME PROSE WITHOUT PAIR',
  ]);

  const result = runImport(home);
  assert.equal(result.status, 0, result.output);
  assert.match(result.stdout, /^IGNORED UNKNOWN_ONE \(line 1\): unrecognised name$/m);
  assert.match(result.stdout, /^IGNORED line 3: no KEY=value pair$/m);
  assertNoValue(result.output);
  assert.equal(readFileSync(secrets, 'utf8'), 'RELAY_KEEPER_TOKEN=fake-relay-222\n');
});

test('refuses a missing, empty or zero-recognised file and writes nothing', () => {
  const { home, config } = fixture();
  writeFileSync(join(home, 'keys.txt'), '');

  const empty = runImport(home);
  assert.notEqual(empty.status, 0, empty.output);
  assert.match(empty.output, /REFUSED/);
  assert.match(empty.output, /empty/);
  assert.equal(existsSync(join(config, 'secrets.env')), false);
  assert.equal(existsSync(join(config, 'cloudflare.env')), false);

  const comments = writeKeys(home, ['# only a comment', '   '], 'comments.txt');
  const noKeys = runImport(home, [comments]);
  assert.notEqual(noKeys.status, 0, noKeys.output);
  assert.match(noKeys.output, /REFUSED/);
  assert.equal(existsSync(join(config, 'secrets.env')), false);
  assert.equal(existsSync(join(config, 'cloudflare.env')), false);

  const unknown = writeKeys(home, ['UNKNOWN_ONLY=fake-unknown-999'], 'unknown.txt');
  const none = runImport(home, [unknown]);
  assert.notEqual(none.status, 0, none.output);
  assert.match(none.output, /REFUSED/);
  assert.match(none.output, /zero recognised names/);
  assertNoValue(none.output);
  assert.equal(existsSync(join(config, 'secrets.env')), false);
  assert.equal(existsSync(join(config, 'cloudflare.env')), false);

  const missing = runImport(home, [join(home, 'absent.txt')]);
  assert.notEqual(missing.status, 0, missing.output);
  assert.match(missing.output, /REFUSED/);
  assert.match(missing.output, /not found/);
  assert.equal(existsSync(join(config, 'secrets.env')), false);
  assert.equal(existsSync(join(config, 'cloudflare.env')), false);
});
