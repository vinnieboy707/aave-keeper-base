// PURPOSE: Test file that checks signer.test for aave-keeper-base.
/**
 * Keystore and signer resolution.
 *
 * The keystore is the owner's on-device key, so these tests do not mock the
 * decryption: they seal a real v3 store with a known key and password, then
 * prove that only that password opens it, that the declared address must match
 * the derived key, and that every ambiguous or unsafe configuration is refused
 * before a transaction could be signed.
 */
import assert from 'node:assert/strict';
import { createCipheriv, randomBytes, scryptSync } from 'node:crypto';
import { chmodSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { keccak256, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { assessLiveSigner, attachKeeperSigner, decryptKeystore, deployKeyConfigured, resolveSigner, signerPlan } from '../src/signer.js';
import { loadConfig } from '../src/config.js';

const KEY_BODY = '4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318';
const KEY = `0x${KEY_BODY}` as Hex;
const OTHER_BODY = 'b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90a1';
const ACCOUNT = privateKeyToAccount(KEY);

/** Seals a key into the v3 envelope, the inverse of what the keeper reads. */
function seal(privateKey: Hex, password: string, declared = true): string {
  const salt = randomBytes(32);
  const iv = randomBytes(16);
  const n = 1024;
  const derived = scryptSync(password, salt, 32, { N: n, r: 8, p: 1 });
  const cipher = createCipheriv('aes-128-ctr', derived.subarray(0, 16), iv);
  const ciphertext = Buffer.concat([cipher.update(Buffer.from(privateKey.slice(2), 'hex')), cipher.final()]);
  const mac = keccak256(`0x${Buffer.concat([derived.subarray(16, 32), ciphertext]).toString('hex')}`);
  return JSON.stringify({
    version: 3,
    ...(declared ? { address: privateKeyToAccount(privateKey).address.slice(2).toLowerCase() } : {}),
    crypto: {
      cipher: 'aes-128-ctr',
      ciphertext: ciphertext.toString('hex'),
      cipherparams: { iv: iv.toString('hex') },
      kdf: 'scrypt',
      kdfparams: { dklen: 32, salt: salt.toString('hex'), n, r: 8, p: 1 },
      mac: mac.slice(2),
    },
  });
}

describe('signerPlan', () => {
  it('returns nothing when no source is configured', () => {
    assert.equal(signerPlan('keeper', {}), undefined);
  });

  it('uses a raw keeper key', () => {
    const plan = signerPlan('keeper', { PRIVATE_KEY: KEY_BODY });
    assert.equal(plan?.source, 'PRIVATE_KEY');
    assert.equal(plan?.rawKey, KEY);
  });

  it('uses the keeper keystore and its password', () => {
    const plan = signerPlan('keeper', { KEYSTORE_FILE: 'k.json', KEYSTORE_PASSWORD: 'pw' });
    assert.deepEqual(
      { source: plan?.source, file: plan?.keystoreFile, password: plan?.password },
      { source: 'KEYSTORE', file: 'k.json', password: 'pw' },
    );
  });

  it('uses a dedicated deploy keystore', () => {
    const plan = signerPlan('deploy', { DEPLOY_KEYSTORE_FILE: 'owner.json', DEPLOY_KEYSTORE_PASSWORD_FILE: 'pw.txt' });
    assert.equal(plan?.source, 'DEPLOY_KEYSTORE');
    assert.equal(plan?.passwordFile, 'pw.txt');
  });

  it('refuses two sources for one role instead of picking one', () => {
    assert.throws(
      () => signerPlan('keeper', { PRIVATE_KEY: KEY_BODY, KEYSTORE_FILE: 'k.json', KEYSTORE_PASSWORD: 'pw' }),
      /two signing sources is ambiguous/,
    );
    assert.throws(
      () => signerPlan('deploy', { DEPLOY_KEY: OTHER_BODY, DEPLOY_KEYSTORE_FILE: 'o.json', DEPLOY_KEYSTORE_PASSWORD: 'pw' }),
      /two signing sources is ambiguous/,
    );
  });

  it('refuses a keystore with no password rather than falling back', () => {
    assert.throws(() => signerPlan('keeper', { KEYSTORE_FILE: 'k.json' }), /no password is/);
  });

  it('refuses two password sources', () => {
    assert.throws(
      () => signerPlan('keeper', { KEYSTORE_FILE: 'k.json', KEYSTORE_PASSWORD: 'a', KEYSTORE_PASSWORD_FILE: 'p' }),
      /keep one/,
    );
  });

  it('lets the deploy fall back to the keeper source', () => {
    assert.equal(signerPlan('deploy', { PRIVATE_KEY: KEY_BODY })?.source, 'PRIVATE_KEY');
    assert.equal(
      signerPlan('deploy', { KEYSTORE_FILE: 'k.json', KEYSTORE_PASSWORD: 'pw' })?.source,
      'KEYSTORE',
    );
  });
});

describe('decryptKeystore', () => {
  it('round-trips a real v3 store to the same address', () => {
    const result = decryptKeystore(seal(KEY, 'correct horse battery staple'), 'correct horse battery staple');
    assert.equal(result.privateKey, KEY);
    assert.equal(result.address, ACCOUNT.address);
  });

  it('refuses the wrong password with a MAC error, not garbage', () => {
    assert.throws(() => decryptKeystore(seal(KEY, 'right'), 'wrong'), /MAC mismatch/);
  });

  it('refuses a file whose declared address does not match its key', () => {
    const body = JSON.parse(seal(KEY, 'pw')) as Record<string, unknown>;
    body.address = '0000000000000000000000000000000000000001';
    assert.throws(() => decryptKeystore(JSON.stringify(body), 'pw'), /declares address/);
  });

  it('accepts a store with no address field, because the key still decrypts', () => {
    // Address is optional in the v3 spec; the MAC still authenticates the file.
    assert.equal(decryptKeystore(seal(KEY, 'pw', false), 'pw').address, ACCOUNT.address);
  });

  it('refuses an unsupported cipher, kdf or version', () => {
    const base = JSON.parse(seal(KEY, 'pw')) as { version: number; crypto: Record<string, unknown> };
    assert.throws(() => decryptKeystore(JSON.stringify({ ...base, version: 1 }), 'pw'), /version must be 3/);

    const cipher = JSON.parse(seal(KEY, 'pw')) as { crypto: Record<string, unknown> };
    cipher.crypto.cipher = 'aes-256-gcm';
    assert.throws(() => decryptKeystore(JSON.stringify(cipher), 'pw'), /unsupported keystore cipher/);

    const kdf = JSON.parse(seal(KEY, 'pw')) as { crypto: Record<string, unknown> };
    kdf.crypto.kdf = 'argon2';
    assert.throws(() => decryptKeystore(JSON.stringify(kdf), 'pw'), /unsupported keystore kdf/);
  });

  it('refuses an absurd scrypt cost instead of allocating it', () => {
    const body = JSON.parse(seal(KEY, 'pw')) as { crypto: { kdfparams: Record<string, unknown> } };
    body.crypto.kdfparams.n = 2 ** 30;
    assert.throws(() => decryptKeystore(JSON.stringify(body), 'pw'), /power of two/);
  });

  it('refuses a store above the standard scrypt cost before deriving it', () => {
    const body = JSON.parse(seal(KEY, 'pw')) as { crypto: { kdfparams: Record<string, unknown> } };
    // 2^19 is a valid power of two and a plausible exporter value, but above the
    // 262,144 cap: at r=8, deriving it needs ~1 GiB of memory.
    body.crypto.kdfparams.n = 524_288;
    assert.throws(() => decryptKeystore(JSON.stringify(body), 'pw'), /between 2 and 262144/);
  });
});

describe('resolveSigner and file permissions', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'keeper-keystore-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function keystoreFile(mode = 0o600): string {
    const file = join(dir, 'keystore.json');
    writeFileSync(file, seal(KEY, 'pw'));
    chmodSync(file, mode);
    return file;
  }

  it('resolves a keystore into the same key and address as the raw form', () => {
    const file = keystoreFile();
    const signer = resolveSigner('keeper', { KEYSTORE_FILE: file, KEYSTORE_PASSWORD: 'pw' });
    assert.equal(signer?.privateKey, KEY);
    assert.equal(signer?.address, ACCOUNT.address);
    assert.equal(signer?.source, 'KEYSTORE');
  });

  it('reads the password from an owner-only file and tolerates one trailing newline', () => {
    const file = keystoreFile();
    const passwordFile = join(dir, 'password.txt');
    writeFileSync(passwordFile, 'pw\n');
    chmodSync(passwordFile, 0o600);
    assert.equal(resolveSigner('keeper', { KEYSTORE_FILE: file, KEYSTORE_PASSWORD_FILE: passwordFile })?.address, ACCOUNT.address);
  });

  it('refuses a keystore another local user could read', () => {
    assert.throws(
      () => resolveSigner('keeper', { KEYSTORE_FILE: keystoreFile(0o644), KEYSTORE_PASSWORD: 'pw' }),
      /mode 644/,
    );
  });

  it('refuses a symlinked keystore, whose target permissions it cannot reason about', () => {
    const real = keystoreFile();
    const link = join(dir, 'link.json');
    symlinkSync(real, link);
    assert.throws(
      () => resolveSigner('keeper', { KEYSTORE_FILE: link, KEYSTORE_PASSWORD: 'pw' }),
      /symlink/,
    );
  });

  it('refuses a loose password file', () => {
    const file = keystoreFile();
    const passwordFile = join(dir, 'password.txt');
    writeFileSync(passwordFile, 'pw');
    chmodSync(passwordFile, 0o644);
    assert.throws(
      () => resolveSigner('keeper', { KEYSTORE_FILE: file, KEYSTORE_PASSWORD_FILE: passwordFile }),
      /password file .* mode 644/,
    );
  });
});

describe('attachKeeperSigner', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'keeper-attach-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('puts the keystore key into the config', () => {
    const file = join(dir, 'k.json');
    writeFileSync(file, seal(KEY, 'pw'));
    chmodSync(file, 0o600);

    const cfg = loadConfig();
    // The workspace .env may carry OPERATOR_ADDRESS; this test is about the
    // keystore path, so it clears the role check rather than depending on it.
    cfg.operatorAddress = undefined;
    const saved = { ...process.env };
    try {
      process.env.KEYSTORE_FILE = file;
      process.env.KEYSTORE_PASSWORD = 'pw';
      process.env.PRIVATE_KEY = '';
      process.env.DRY_RUN = 'true';
      const signer = attachKeeperSigner(cfg);
      assert.equal(signer?.address, ACCOUNT.address);
      assert.equal(cfg.privateKey, KEY);
    } finally {
      for (const name of ['KEYSTORE_FILE', 'KEYSTORE_PASSWORD', 'PRIVATE_KEY', 'DRY_RUN']) {
        if (saved[name] === undefined) delete process.env[name];
        else process.env[name] = saved[name];
      }
    }
  });

  it('refuses a keystore that is not the configured operator', () => {
    const file = join(dir, 'k.json');
    writeFileSync(file, seal(KEY, 'pw'));
    chmodSync(file, 0o600);
    const cfg = loadConfig();
    cfg.operatorAddress = '0x0000000000000000000000000000000000000001';
    assert.throws(
      () => attachKeeperSigner(cfg, { KEYSTORE_FILE: file, KEYSTORE_PASSWORD: 'pw' }),
      /resolves to .*OPERATOR_ADDRESS/,
    );
  });
});

describe('assessLiveSigner', () => {
  const owner = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a' as const;
  const operator = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f' as const;

  it('accepts the separated setup', () => {
    assert.deepEqual(assessLiveSigner({ signer: operator, owner, operator, requireSeparation: true }), { ok: true });
  });

  it('refuses the owner as the live signer, which is the point of the split', () => {
    const verdict = assessLiveSigner({ signer: owner, owner, operator, requireSeparation: true });
    assert.equal(verdict.ok, false);
    assert.match(verdict.reason ?? '', /immutable owner/);
  });

  it('refuses a signer that is neither role', () => {
    const verdict = assessLiveSigner({
      signer: '0x00000000000000000000000000000000000000ff',
      owner,
      operator,
      requireSeparation: true,
    });
    assert.equal(verdict.ok, false);
    assert.match(verdict.reason ?? '', /not OPERATOR_ADDRESS/);
  });

  it('refuses an unset role, and one address for both roles', () => {
    assert.match(
      assessLiveSigner({ signer: operator, owner, requireSeparation: true }).reason ?? '',
      /OPERATOR_ADDRESS is not set/,
    );
    assert.match(
      assessLiveSigner({ signer: owner, owner, operator: owner, requireSeparation: true }).reason ?? '',
      /same address/,
    );
  });

  it('is opt-out only by an explicit policy edit', () => {
    assert.deepEqual(assessLiveSigner({ signer: owner, requireSeparation: false }), { ok: true });
  });
});

describe('deployKeyConfigured', () => {
  it('is false for a keeper host that only has PRIVATE_KEY', () => {
    assert.equal(deployKeyConfigured({ PRIVATE_KEY: KEY }), false);
    assert.equal(deployKeyConfigured({ PRIVATE_KEY: KEY, DEPLOYER_ADDRESS: '  ' }), false);
  });

  it('is true when any deploy name is set', () => {
    assert.equal(deployKeyConfigured({ DEPLOY_KEY: KEY }), true);
    assert.equal(deployKeyConfigured({ DEPLOY_KEYSTORE_FILE: '/tmp/ks.json' }), true);
    assert.equal(deployKeyConfigured({ DEPLOYER_ADDRESS: ACCOUNT.address }), true);
  });
});
