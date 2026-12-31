// PURPOSE: Test file that checks config private key.test for aave-keeper-base.
/**
 * PRIVATE_KEY format rules.
 *
 * Regression: a key exported from MetaMask is 64 hex characters with no `0x`
 * prefix, and the loader refused it even though it was a valid 32-byte key.
 * Both forms must normalize to the same value, and anything that is not 32
 * bytes must still be refused rather than silently truncated or padded.
 */
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { assessDeployKeyResidue, assessRoles, deployKeyFromEnv, insecureSecretFiles, loadConfig, privateKeyFromEnv } from '../src/config.js';
import { resetSecretLayers } from '../src/secrets.js';

const BODY = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';

describe('privateKeyFromEnv', () => {
  it('accepts 64 hex chars without a prefix (the MetaMask export form)', () => {
    assert.equal(privateKeyFromEnv(BODY), `0x${BODY}`);
  });

  it('accepts 0x + 64 hex chars', () => {
    assert.equal(privateKeyFromEnv(`0x${BODY}`), `0x${BODY}`);
  });

  it('accepts an uppercase 0X prefix', () => {
    assert.equal(privateKeyFromEnv(`0X${BODY}`), `0x${BODY}`);
  });

  it('lowercases the body so one key has one representation', () => {
    assert.equal(privateKeyFromEnv(BODY.toUpperCase()), `0x${BODY}`);
  });

  it('trims surrounding whitespace from a copy-pasted value', () => {
    assert.equal(privateKeyFromEnv(`  ${BODY}\n`), `0x${BODY}`);
  });

  it('treats empty and unset as no key', () => {
    assert.equal(privateKeyFromEnv(undefined), undefined);
    assert.equal(privateKeyFromEnv(''), undefined);
    assert.equal(privateKeyFromEnv('   '), undefined);
  });

  it('rejects 63 hex chars', () => {
    assert.throws(() => privateKeyFromEnv(BODY.slice(1)), /64 hex chars/);
  });

  it('rejects 65 hex chars', () => {
    assert.throws(() => privateKeyFromEnv(`${BODY}a`), /64 hex chars/);
  });

  it('rejects non-hex characters', () => {
    assert.throws(() => privateKeyFromEnv(`0x${BODY.slice(2)}zz`), /64 hex chars/);
  });

  it('rejects a bare 0x with no body', () => {
    assert.throws(() => privateKeyFromEnv('0x'), /64 hex chars/);
  });
});

describe('assessDeployKeyResidue', () => {
  it('passes when the cold key has been removed', () => {
    assert.equal(assessDeployKeyResidue({ deployed: true, deployKeySet: false }).ok, true);
  });

  it('allows it before the deploy, because it is still needed', () => {
    const result = assessDeployKeyResidue({ deployed: false, deployKeySet: true });
    assert.equal(result.ok, true);
    assert.match(result.detail, /delete it after the deploy/);
  });

  it('fails once a contract exists and the key is still set', () => {
    const result = assessDeployKeyResidue({ deployed: true, deployKeySet: true });
    assert.equal(result.ok, false);
    assert.match(result.detail, /delete it from Settings/);
  });

  it('names the variable to keep, not the one to remove', () => {
    assert.match(assessDeployKeyResidue({ deployed: true, deployKeySet: true }).detail, /signs with PRIVATE_KEY/);
  });
});

describe('deployKeyFromEnv', () => {
  const OTHER = 'b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90a1';

  it('returns nothing when neither name is set', () => {
    assert.equal(deployKeyFromEnv({}), undefined);
  });

  it('falls back to PRIVATE_KEY when DEPLOY_KEY is absent', () => {
    assert.deepEqual(deployKeyFromEnv({ PRIVATE_KEY: BODY }), { privateKey: `0x${BODY}`, source: 'PRIVATE_KEY' });
  });

  it('prefers DEPLOY_KEY when both are set, leaving the keeper key untouched', () => {
    assert.deepEqual(deployKeyFromEnv({ PRIVATE_KEY: BODY, DEPLOY_KEY: OTHER }), {
      privateKey: `0x${OTHER}`,
      source: 'DEPLOY_KEY',
    });
  });

  it('treats an empty DEPLOY_KEY as unset, not as a key', () => {
    assert.equal(deployKeyFromEnv({ DEPLOY_KEY: '  ' })?.source, undefined);
    assert.equal(deployKeyFromEnv({ DEPLOY_KEY: '', PRIVATE_KEY: BODY })?.source, 'PRIVATE_KEY');
  });

  it('names DEPLOY_KEY, not PRIVATE_KEY, when the dedicated key is malformed', () => {
    assert.throws(() => deployKeyFromEnv({ DEPLOY_KEY: '0xdeadbeef' }), /DEPLOY_KEY must be a 32-byte hex string/);
  });
});

describe('loadConfig with PRIVATE_KEY set', () => {
  let saved: string | undefined;
  let savedXdg: string | undefined;
  let configHome: string;

  beforeEach(() => {
    saved = process.env.PRIVATE_KEY;
    // The machine's real user secrets file must never decide a test: point the
    // resolver at an empty XDG home so only this test's environment is read.
    savedXdg = process.env.XDG_CONFIG_HOME;
    configHome = mkdtempSync(join(tmpdir(), 'config-xdg-'));
    process.env.XDG_CONFIG_HOME = configHome;
    resetSecretLayers();
  });

  afterEach(() => {
    if (saved === undefined) delete process.env.PRIVATE_KEY;
    else process.env.PRIVATE_KEY = saved;
    if (savedXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = savedXdg;
    rmSync(configHome, { recursive: true, force: true });
    resetSecretLayers();
  });

  it('exposes the normalized key from cfg for both accepted forms', () => {
    process.env.PRIVATE_KEY = BODY;
    assert.equal(loadConfig().privateKey, `0x${BODY}`);
    process.env.PRIVATE_KEY = `0x${BODY}`;
    assert.equal(loadConfig().privateKey, `0x${BODY}`);
  });

  it('flags a secret file another local user could read', () => {
    const dir = mkdtempSync(join(tmpdir(), 'secret-mode-'));
    try {
      const loose = join(dir, '.env');
      writeFileSync(loose, 'PRIVATE_KEY=placeholder\n');
      chmodSync(loose, 0o644);
      const found = insecureSecretFiles([loose]);
      assert.equal(found.length, 1);
      assert.equal(found[0]?.file, loose);
      assert.equal(found[0]?.mode, 0o644);

      chmodSync(loose, 0o600);
      assert.deepEqual(insecureSecretFiles([loose]), []);

      // A missing file is not an exposure.
      assert.deepEqual(insecureSecretFiles([join(dir, 'absent')]), []);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('accepts a separated owner and operator, whoever holds the key', () => {
    const owner = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a' as const;
    const operator = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f' as const;
    assert.deepEqual(assessRoles({ owner, operator }), { ok: true });
    assert.deepEqual(assessRoles({ owner, operator, signer: operator }), { ok: true });
    assert.deepEqual(assessRoles({ owner, operator, signer: owner }), { ok: true });
  });

  it('refuses one address for both roles', () => {
    const same = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f' as const;
    const result = assessRoles({ owner: same, operator: same });
    assert.equal(result.ok, false);
    assert.match(result.reason ?? '', /same address/);
  });

  it('refuses a signer that is neither role', () => {
    const result = assessRoles({
      owner: '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a',
      operator: '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f',
      signer: '0x00000000000000000000000000000000000000ff',
    });
    assert.equal(result.ok, false);
    assert.match(result.reason ?? '', /neither the configured owner nor the configured operator/);
  });

  it('names whichever role is missing', () => {
    assert.match(assessRoles({}).reason ?? '', /OWNER_ADDRESS/);
    assert.match(
      assessRoles({ owner: '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a' }).reason ?? '',
      /OPERATOR_ADDRESS/,
    );
  });

  it('still refuses DRY_RUN=false without a key', () => {
    // Hermetic: run in an empty directory with an empty secrets home, so the
    // operator's real .env and user secrets file cannot supply the key this
    // test asserts is missing.
    const savedDryRun = process.env.DRY_RUN;
    const savedKey = process.env.PRIVATE_KEY;
    const savedKeystore = process.env.KEYSTORE_FILE;
    const savedCwd = process.cwd();
    const savedConfigHome = process.env.XDG_CONFIG_HOME;
    const sandbox = mkdtempSync(join(tmpdir(), 'keeper-no-key-'));
    try {
      process.chdir(sandbox);
      process.env.XDG_CONFIG_HOME = sandbox;
      delete process.env.PRIVATE_KEY;
      delete process.env.KEYSTORE_FILE;
      process.env.DRY_RUN = 'false';
      assert.throws(() => loadConfig(), /DRY_RUN=false requires PRIVATE_KEY/);
    } finally {
      process.chdir(savedCwd);
      if (savedDryRun === undefined) delete process.env.DRY_RUN;
      else process.env.DRY_RUN = savedDryRun;
      if (savedKey === undefined) delete process.env.PRIVATE_KEY;
      else process.env.PRIVATE_KEY = savedKey;
      if (savedKeystore === undefined) delete process.env.KEYSTORE_FILE;
      else process.env.KEYSTORE_FILE = savedKeystore;
      if (savedConfigHome === undefined) delete process.env.XDG_CONFIG_HOME;
      else process.env.XDG_CONFIG_HOME = savedConfigHome;
      rmSync(sandbox, { recursive: true, force: true });
    }
  });
});
