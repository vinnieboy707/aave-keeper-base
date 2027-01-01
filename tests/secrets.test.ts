// PURPOSE: Test file that checks secrets.test for aave-keeper-base.
/**
 * The layered secrets resolver.
 *
 * The failure this prevents is a keeper that signs with the wrong key because a
 * setting arrived from an unexpected layer, or a clone that keeps asking for
 * credentials because the file a person filled once is not the file the code
 * reads. Both are silent, so precedence, the path, the template and the import
 * merge are pinned here.
 */
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { resolveEnvChoice } from '../src/config.js';
import {
  commentedTemplate,
  documentedKeys,
  importSecrets,
  initializeSecrets,
  isPlaceholderValue,
  loadEnvLayers,
  mergeEnvText,
  parseEnvText,
  resetSecretLayers,
  SECRET_FILE_MODE,
  secretLayer,
  userSecretsPath,
} from '../src/secrets.js';

const roots: string[] = [];

function fixture(): { root: string; project: string; xdg: string; userFile: string } {
  const root = mkdtempSync(join(tmpdir(), 'secret-layers-'));
  roots.push(root);
  const project = join(root, 'project');
  const xdg = join(root, 'xdg');
  mkdirSync(project, { recursive: true });
  writeFileSync(join(project, '.env.example'), 'RPC_URL=https://example.invalid\nDRY_RUN=true\n');
  writeFileSync(join(project, '.env'), 'RPC_URL=https://project.invalid\n');
  mkdirSync(join(xdg, 'aave-keeper'), { recursive: true });
  return { root, project, xdg, userFile: join(xdg, 'aave-keeper', 'secrets.env') };
}

beforeEach(() => {
  resetSecretLayers();
});

afterEach(() => {
  resetSecretLayers();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('userSecretsPath', () => {
  it('uses XDG_CONFIG_HOME when it is set', () => {
    assert.equal(userSecretsPath({ xdgConfigHome: '/tmp/xdg' }), join('/tmp/xdg', 'aave-keeper', 'secrets.env'));
  });

  it('falls back to ~/.config when XDG_CONFIG_HOME is absent or blank', () => {
    assert.equal(
      userSecretsPath({ home: '/home/jeffrey', xdgConfigHome: '' }),
      '/home/jeffrey/.config/aave-keeper/secrets.env',
    );
    assert.equal(
      userSecretsPath({ home: '/home/jeffrey', xdgConfigHome: '   ' }),
      '/home/jeffrey/.config/aave-keeper/secrets.env',
    );
  });
});

describe('loadEnvLayers precedence', () => {
  it('prefers the user file over the project .env and the example defaults', () => {
    const { project, xdg, userFile } = fixture();
    writeFileSync(userFile, 'RPC_URL=https://user.invalid\n');
    const env: NodeJS.ProcessEnv = {};
    const layers = loadEnvLayers({ cwd: project, xdgConfigHome: xdg, home: xdg, env });

    assert.equal(env.RPC_URL, 'https://user.invalid');
    assert.equal(layers.origins.get('RPC_URL'), 'user');
    assert.equal(env.DRY_RUN, 'true');
    assert.equal(layers.origins.get('DRY_RUN'), 'default');
    assert.equal(secretLayer('RPC_URL', env), 'user');
  });

  it('lets a real environment variable beat the user file', () => {
    const { project, xdg, userFile } = fixture();
    writeFileSync(userFile, 'RPC_URL=https://user.invalid\n');
    const env: NodeJS.ProcessEnv = { RPC_URL: 'https://environment.invalid' };
    const layers = loadEnvLayers({ cwd: project, xdgConfigHome: xdg, home: xdg, env });

    assert.equal(env.RPC_URL, 'https://environment.invalid');
    assert.equal(layers.origins.has('RPC_URL'), false);
    assert.equal(secretLayer('RPC_URL', env), 'environment');
  });

  it('loads .env.local above the user file and the project .env', () => {
    const { project, xdg, userFile } = fixture();
    writeFileSync(join(project, '.env.local'), 'RPC_URL=https://local.invalid\nLOCAL_ONLY=yes\n');
    writeFileSync(userFile, 'RPC_URL=https://user.invalid\n');
    const env: NodeJS.ProcessEnv = {};
    const layers = loadEnvLayers({ cwd: project, xdgConfigHome: xdg, home: xdg, env });

    assert.equal(env.RPC_URL, 'https://local.invalid');
    assert.equal(env.LOCAL_ONLY, 'yes');
    assert.equal(layers.origins.get('RPC_URL'), 'local');
    assert.equal(layers.origins.get('LOCAL_ONLY'), 'local');
    assert.deepEqual(layers.localKeys, ['RPC_URL', 'LOCAL_ONLY']);
  });

  it('falls through to the project .env when the user file has no such key', () => {
    const { project, xdg, userFile } = fixture();
    writeFileSync(userFile, 'PRIVATE_KEY=placeholder-value\n');
    const env: NodeJS.ProcessEnv = {};
    const layers = loadEnvLayers({ cwd: project, xdgConfigHome: xdg, home: xdg, env });

    assert.equal(env.RPC_URL, 'https://project.invalid');
    assert.equal(layers.origins.get('RPC_URL'), 'project');
  });

  it('falls through to the .env.example defaults when no file sets the key', () => {
    const { project, xdg } = fixture();
    rmSync(join(project, '.env'));
    const env: NodeJS.ProcessEnv = {};
    const layers = loadEnvLayers({ cwd: project, xdgConfigHome: xdg, home: xdg, env });

    assert.equal(env.RPC_URL, 'https://example.invalid');
    assert.equal(layers.origins.get('RPC_URL'), 'default');
  });

  it('treats a blank environment variable as unset, not as an override', () => {
    const { project, xdg, userFile } = fixture();
    writeFileSync(userFile, 'RPC_URL=https://user.invalid\n');
    const env: NodeJS.ProcessEnv = { RPC_URL: '   ' };
    const layers = loadEnvLayers({ cwd: project, xdgConfigHome: xdg, home: xdg, env });

    assert.equal(env.RPC_URL, 'https://user.invalid');
    assert.equal(layers.origins.get('RPC_URL'), 'user');
  });

  it('skips placeholders and reports the keys each file sets', () => {
    const { project, xdg, userFile } = fixture();
    writeFileSync(userFile, 'BASE_WS_RPC_URL=<key>\nPRIVATE_KEY=0xabc\n');
    const env: NodeJS.ProcessEnv = {};
    const layers = loadEnvLayers({ cwd: project, xdgConfigHome: xdg, home: xdg, env });

    assert.equal(env.BASE_WS_RPC_URL, undefined);
    assert.deepEqual(layers.userKeys, ['BASE_WS_RPC_URL', 'PRIVATE_KEY']);
  });

  it('reports no layer for a name nothing sets', () => {
    const { project, xdg } = fixture();
    const env: NodeJS.ProcessEnv = {};
    loadEnvLayers({ cwd: project, xdgConfigHome: xdg, home: xdg, env });
    assert.equal(secretLayer('NOT_SET_ANYWHERE', env), undefined);
  });
});

describe('a key lookup that runs before the layers load', () => {
  it('sees a .env key only after loadEnvLayers has filled process.env', () => {
    const { project, xdg } = fixture();
    writeFileSync(join(project, '.env'), 'RPC_URL=https://project.invalid\nETHERSCAN_API_KEY=test-key\n');
    const env: NodeJS.ProcessEnv = {};

    // This is the phone failure: the lookup runs first and finds nothing.
    assert.equal(resolveEnvChoice('Etherscan key', ['ETHERSCAN_API_KEY'], env).value, undefined);

    loadEnvLayers({ cwd: project, xdgConfigHome: xdg, home: xdg, env });
    const choice = resolveEnvChoice('Etherscan key', ['ETHERSCAN_API_KEY'], env);
    assert.equal(choice.name, 'ETHERSCAN_API_KEY');
    assert.equal(choice.value, 'test-key');
  });
});

describe('parseEnvText', () => {
  it('reads KEY=VALUE, ignores comments and strips matching quotes', () => {
    const entries = parseEnvText('# a comment\n\nA=1\nB="two words"\nC=\'three\'\nnot a pair\n');
    assert.deepEqual(
      entries.map((entry) => [entry.key, entry.raw]),
      [
        ['A', '1'],
        ['B', 'two words'],
        ['C', 'three'],
      ],
    );
  });

  it('recognises template placeholders', () => {
    assert.equal(isPlaceholderValue('<key>'), true);
    assert.equal(isPlaceholderValue('your-key-here'), true);
    assert.equal(isPlaceholderValue('changeme'), true);
    assert.equal(isPlaceholderValue('https://base.example'), false);
  });
});

describe('commentedTemplate and initializeSecrets', () => {
  it('comments every assignment so the user file overrides nothing by default', () => {
    const template = commentedTemplate('A=1\n# B=2\n\nC=three\n');
    assert.match(template, /^# A=1$/m);
    assert.match(template, /^# C=three$/m);
    assert.equal(parseEnvText(template).length, 0);
    assert.deepEqual(documentedKeys(template).sort(), ['A', 'B', 'C']);
  });

  it('creates both files at mode 600 and never replaces an existing user file', () => {
    const { project, xdg, userFile } = fixture();
    rmSync(join(project, '.env'));

    const first = initializeSecrets({ cwd: project, xdgConfigHome: xdg, home: xdg });
    assert.equal(first.projectCreated, true);
    assert.equal(first.userCreated, true);
    assert.equal(first.userMode, SECRET_FILE_MODE);
    assert.equal(statSync(first.projectFile).mode & 0o777, SECRET_FILE_MODE);
    assert.equal(statSync(userFile).mode & 0o777, SECRET_FILE_MODE);
    assert.equal(first.documentedKeys, 2);

    writeFileSync(userFile, 'PRIVATE_KEY=filled-once\n');
    chmodSync(userFile, 0o644);
    const second = initializeSecrets({ cwd: project, xdgConfigHome: xdg, home: xdg });
    assert.equal(second.userCreated, false);
    assert.equal(readFileSync(userFile, 'utf8'), 'PRIVATE_KEY=filled-once\n');
    assert.equal(statSync(userFile).mode & 0o777, SECRET_FILE_MODE);
  });
});

describe('importSecrets', () => {
  it('adds and changes keys, keeps comments, backs up and prints names only', () => {
    const { root } = fixture();
    const target = join(root, 'aave-keeper', 'secrets.env');
    mkdirSync(join(root, 'aave-keeper'), { recursive: true });
    writeFileSync(target, '# keep me\nRPC_URL=https://old.invalid\nDRY_RUN=true\n');
    chmodSync(target, 0o600);

    const source = join(root, 'exported.env');
    writeFileSync(source, 'RPC_URL=https://new.invalid\nPRIVATE_KEY=0xabc\n');

    const summary = importSecrets({ source, target });
    assert.deepEqual(summary.changed, ['RPC_URL']);
    assert.deepEqual(summary.added, ['PRIVATE_KEY']);
    assert.equal(summary.unchanged, 0);
    assert.equal(summary.backupFile, `${target}.bak`);

    const text = readFileSync(target, 'utf8');
    assert.match(text, /# keep me/);
    assert.match(text, /RPC_URL=https:\/\/new\.invalid/);
    assert.match(text, /PRIVATE_KEY=0xabc/);
    assert.equal(statSync(target).mode & 0o777, 0o600);
    assert.equal(statSync(`${target}.bak`).mode & 0o777, 0o600);

    // The report is safe to print: names and counts, never a value.
    assert.equal(JSON.stringify(summary).includes('new.invalid'), false);
    assert.equal(JSON.stringify(summary).includes('0xabc'), false);
  });

  it('leaves equal values alone and skips placeholders', () => {
    const { root } = fixture();
    const target = join(root, 'secrets.env');
    writeFileSync(target, 'RPC_URL=https://same.invalid\n');
    const source = join(root, 'exported.env');
    writeFileSync(source, 'RPC_URL=https://same.invalid\nBASE_WS_RPC_URL=<key>\n');

    const summary = importSecrets({ source, target });
    assert.deepEqual(summary.added, []);
    assert.deepEqual(summary.changed, []);
    assert.equal(summary.unchanged, 1);
    assert.equal(readFileSync(target, 'utf8'), 'RPC_URL=https://same.invalid\n');
  });

  it('collapses a duplicated key to one line', () => {
    const merged = mergeEnvText('A=1\nA=2\nB=3\n', [{ key: 'A', raw: '9', line: 1 }]);
    assert.equal(merged.text, 'A=9\nB=3\n');
    assert.deepEqual(merged.changed, ['A']);
  });

  it('refuses a missing source, an empty source and importing the file into itself', () => {
    const { root } = fixture();
    const target = join(root, 'secrets.env');
    assert.throws(() => importSecrets({ source: join(root, 'absent.env'), target }), /does not exist/);
    const empty = join(root, 'empty.env');
    writeFileSync(empty, '# nothing here\n');
    assert.throws(() => importSecrets({ source: empty, target }), /no KEY=VALUE settings/);
    const source = join(root, 'self.env');
    writeFileSync(source, 'A=1\n');
    assert.throws(() => importSecrets({ source, target: source }), /itself/);
  });

  it('creates the user file and its directory when they do not exist yet', () => {
    const { root } = fixture();
    const target = join(root, 'new-xdg', 'aave-keeper', 'secrets.env');
    const source = join(root, 'exported.env');
    writeFileSync(source, 'PRIVATE_KEY=0xabc\n');

    const summary = importSecrets({ source, target });
    assert.deepEqual(summary.added, ['PRIVATE_KEY']);
    assert.equal(summary.backupFile, undefined);
    assert.equal(existsSync(target), true);
    assert.equal(statSync(target).mode & 0o777, 0o600);
  });
});
