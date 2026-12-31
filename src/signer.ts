// PURPOSE: Signer resolution: one place that decides which key signs, and how it is read.
/**
 * Signer resolution: one place that decides which key signs, and how it is read.
 *
 * Two sources are supported, for each role:
 *
 *   1. an encrypted Web3 Secret Storage v3 keystore (the format geth, Foundry's
 *      `cast wallet` and MetaMask export) — `KEYSTORE_FILE` for the keeper,
 *      `DEPLOY_KEYSTORE_FILE` for the deploy;
 *   2. a raw 32-byte key in the environment — `PRIVATE_KEY` / `DEPLOY_KEY`.
 *
 * A keystore is the preferred form because the key is encrypted at rest and the
 * file can be carried from the device that created it. The password is read
 * from `KEYSTORE_PASSWORD` (or `*_PASSWORD_FILE`), never printed, and the file
 * must be owner-only: a keystore another local user can read is a treasury one
 * shell away from being stolen.
 *
 * Resolution is fail-closed. Two sources for one role, a keystore without a
 * password, a wrong password, a symlink, loose permissions or an address that
 * does not match the configured role all stop the process before anything is
 * signed, rather than falling back to a weaker source.
 */
import { createCipheriv, createDecipheriv, pbkdf2Sync, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { keccak256, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { envFirst, KEEPER_KEY_NAMES, OWNER_KEY_NAMES, privateKeyFromEnv, type Config } from './config.js';

export type SignerRole = 'keeper' | 'deploy';
export type SignerSource = 'PRIVATE_KEY' | 'KEYSTORE' | 'DEPLOY_KEY' | 'DEPLOY_KEYSTORE';

export interface SignerPlan {
  role: SignerRole;
  source: SignerSource;
  rawKey?: Hex;
  keystoreFile?: string;
  password?: string;
  passwordFile?: string;
}

export interface ResolvedSigner {
  role: SignerRole;
  source: SignerSource;
  address: Address;
  /** In memory only. Never logged, never written, never returned by a script. */
  privateKey: Hex;
  keystoreFile?: string;
}

interface KeystoreCrypto extends Record<string, unknown> {
  cipher: string;
  ciphertext: string;
  iv: string;
  kdf: string;
  dklen: number;
  salt: string;
  n?: number;
  r?: number;
  p?: number;
  c?: number;
  prf?: string;
  mac: string;
}

function nonEmpty(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const value = env[name];
  return value === undefined || value.trim() === '' ? undefined : value;
}

/**
 * Which source a role would use, without reading or decrypting anything.
 *
 * Pure and exported so the precedence and the ambiguity rule can be tested
 * directly, and so `keys:check` can describe the plan without touching a key.
 */
export function signerPlan(role: SignerRole, env: NodeJS.ProcessEnv = process.env): SignerPlan | undefined {
  const rawName = role === 'keeper' ? 'PRIVATE_KEY' : 'DEPLOY_KEY';
  const fileNames =
    role === 'keeper'
      ? ({ file: 'KEYSTORE_FILE', password: 'KEYSTORE_PASSWORD', passwordFile: 'KEYSTORE_PASSWORD_FILE' } as const)
      : ({
          file: 'DEPLOY_KEYSTORE_FILE',
          password: 'DEPLOY_KEYSTORE_PASSWORD',
          passwordFile: 'DEPLOY_KEYSTORE_PASSWORD_FILE',
        } as const);

  const rawKey = privateKeyFromEnv(
    role === 'keeper' ? envFirst(env, KEEPER_KEY_NAMES) : nonEmpty(env, rawName),
    rawName,
  );
  const keystoreFile = nonEmpty(env, fileNames.file);

  // Two sources is not a preference, it is an ambiguity: which key actually
  // signed would depend on branch order. Refuse instead of choosing.
  if (rawKey !== undefined && keystoreFile !== undefined) {
    throw new Error(
      `${rawName} and ${fileNames.file} are both set: two signing sources is ambiguous. ` +
        `Keep the keystore (${fileNames.file}) and remove ${rawName}, or the other way round.`,
    );
  }

  if (keystoreFile !== undefined) {
    const password = nonEmpty(env, fileNames.password);
    const passwordFile = nonEmpty(env, fileNames.passwordFile);
    if (password !== undefined && passwordFile !== undefined) {
      throw new Error(`${fileNames.password} and ${fileNames.passwordFile} are both set; keep one`);
    }
    if (password === undefined && passwordFile === undefined) {
      throw new Error(
        `${fileNames.file} is set but no password is: set ${fileNames.password} or ${fileNames.passwordFile}. ` +
          'A keystore that cannot be decrypted is a blocker, not a fallback.',
      );
    }
    return {
      role,
      source: role === 'keeper' ? 'KEYSTORE' : 'DEPLOY_KEYSTORE',
      keystoreFile,
      password,
      passwordFile,
    };
  }

  if (rawKey !== undefined) {
    return { role, source: role === 'keeper' ? 'PRIVATE_KEY' : 'DEPLOY_KEY', rawKey };
  }

  // The deploy has always been allowed to fall back to the keeper key: the role
  // gate then refuses unless that key is the owner, which is the case where one
  // key legitimately holds both roles.
  if (role === 'deploy') return signerPlan('keeper', env);

  return undefined;
}

/**
 * True when a deploy signing source or a deployer address is configured.
 *
 * `signerPlan('deploy')` falls back to the keeper's `PRIVATE_KEY` so a deploy
 * can use the funded hot key. That fallback must not make an ordinary keeper
 * host look like a half-configured deploy: with no deploy name set at all,
 * `keys:check` reports the deploy row as a skip, not a failure.
 */
export function deployKeyConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return [env.DEPLOY_KEY, env.DEPLOY_KEYSTORE_FILE, env.DEPLOYER_ADDRESS].some(
    (value) => value !== undefined && value.trim() !== '',
  );
}

/** Refuses a secret file another user on this host could read, or a symlink. */
function assertOwnerOnly(file: string, label: string): void {
  const stat = lstatSync(file);
  if (stat.isSymbolicLink()) {
    throw new Error(`${label} ${file} is a symlink; point it at the real file so the permissions are unambiguous`);
  }
  if (!stat.isFile()) throw new Error(`${label} ${file} is not a regular file`);
  const mode = stat.mode & 0o777;
  if ((mode & 0o077) !== 0) {
    throw new Error(`${label} ${file} is mode ${mode.toString(8)}; another user on this host can read it — run chmod 600 ${file}`);
  }
}

function readPassword(plan: SignerPlan): string {
  if (plan.password !== undefined) {
    if (plan.password === '') throw new Error(`${plan.source} password is empty`);
    return plan.password;
  }
  const file = plan.passwordFile;
  if (file === undefined) throw new Error(`${plan.source} has no password source`);
  assertOwnerOnly(file, `${plan.source} password file`);
  // A file written by an editor ends in a newline; strip exactly one, because
  // the password itself may legitimately contain spaces.
  const value = readFileSync(file, 'utf8').replace(/\r?\n$/, '');
  if (value === '') throw new Error(`${plan.source} password file ${file} is empty`);
  return value;
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object`);
  }
  return value as Record<string, unknown>;
}

function text(source: Record<string, unknown>, key: string, label: string): string {
  const value = source[key];
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${label}.${key} must be a non-empty string`);
  return value.trim();
}

function hexBytes(source: Record<string, unknown>, key: string, label: string): Buffer {
  const value = text(source, key, label).replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]+$/.test(value) || value.length % 2 !== 0) {
    throw new Error(`${label}.${key} must be an even-length hex string`);
  }
  return Buffer.from(value, 'hex');
}

function positiveInt(source: Record<string, unknown>, key: string, label: string): number {
  const value = source[key];
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new Error(`${label}.${key} must be a positive integer`);
  }
  return value;
}

/** Parses the v3 envelope. Every field the decryption depends on is validated. */
function parseKeystore(textBody: string): KeystoreCrypto {
  const parsed = JSON.parse(textBody) as unknown;
  const root = record(parsed, 'keystore');
  if (root.version !== 3) throw new Error(`keystore version must be 3, got ${String(root.version)}`);

  // The spec says `crypto`; some exporters write `Crypto`. Accept either, never
  // both: two encrypted payloads is the same ambiguity as two raw keys.
  if (root.crypto !== undefined && root.Crypto !== undefined) {
    throw new Error('keystore has both crypto and Crypto sections; refusing to guess which one is real');
  }
  const section = record(root.crypto ?? root.Crypto, 'keystore.crypto');
  const params = record(section.kdfparams, 'keystore.crypto.kdfparams');

  const cipher = text(section, 'cipher', 'keystore.crypto');
  if (cipher !== 'aes-128-ctr') throw new Error(`unsupported keystore cipher ${cipher}; expected aes-128-ctr`);

  const kdf = text(section, 'kdf', 'keystore.crypto');
  const crypto: KeystoreCrypto = {
    cipher,
    ciphertext: text(section, 'ciphertext', 'keystore.crypto'),
    iv: text(record(section.cipherparams, 'keystore.crypto.cipherparams'), 'iv', 'keystore.crypto.cipherparams'),
    kdf,
    dklen: positiveInt(params, 'dklen', 'keystore.crypto.kdfparams'),
    salt: text(params, 'salt', 'keystore.crypto.kdfparams'),
    mac: text(section, 'mac', 'keystore.crypto'),
  };
  if (crypto.dklen !== 32) throw new Error(`keystore dklen must be 32, got ${crypto.dklen}`);

  if (kdf === 'scrypt') {
    crypto.n = positiveInt(params, 'n', 'keystore.crypto.kdfparams');
    crypto.r = positiveInt(params, 'r', 'keystore.crypto.kdfparams');
    crypto.p = positiveInt(params, 'p', 'keystore.crypto.kdfparams');
    // Bounds are deliberate: kdfparams come from a file, and an absurd N is a
    // memory-exhaustion trigger while an absurdly small one is a weakened store.
    // 262,144 is the standard geth/Foundry N. A larger value buys nothing an
    // attacker cannot already brute-force offline, and at r=8 it would make this
    // process allocate ~1 GiB before it can refuse — a corrupt or hostile file
    // becomes a denial of service. Bound it at the standard.
    if (crypto.n < 2 || crypto.n > 262_144 || (crypto.n & (crypto.n - 1)) !== 0) {
      throw new Error(`keystore scrypt n must be a power of two between 2 and 262144, got ${crypto.n}`);
    }
    if (crypto.r > 32) throw new Error(`keystore scrypt r must be at most 32, got ${crypto.r}`);
    if (crypto.p > 16) throw new Error(`keystore scrypt p must be at most 16, got ${crypto.p}`);
  } else if (kdf === 'pbkdf2') {
    crypto.c = positiveInt(params, 'c', 'keystore.crypto.kdfparams');
    crypto.prf = text(params, 'prf', 'keystore.crypto.kdfparams');
    if (crypto.c > 10_000_000) throw new Error(`keystore pbkdf2 c is unreasonably high: ${crypto.c}`);
    if (crypto.prf !== 'hmac-sha256') throw new Error(`unsupported keystore prf ${crypto.prf}; expected hmac-sha256`);
  } else {
    throw new Error(`unsupported keystore kdf ${kdf}; expected scrypt or pbkdf2`);
  }

  return crypto;
}

function deriveKey(crypto: KeystoreCrypto, password: string): Buffer {
  const salt = hexBytes(crypto, 'salt', 'keystore.crypto');
  if (crypto.kdf === 'scrypt') {
    const n = crypto.n ?? 0;
    const r = crypto.r ?? 0;
    const p = crypto.p ?? 0;
    // Node's default maxmem (32 MiB) rejects the standard N=262144, r=8 store.
    return scryptSync(password, salt, crypto.dklen, {
      N: n,
      r,
      p,
      maxmem: 128 * n * r + 16 * 1024 * 1024,
    });
  }
  return pbkdf2Sync(password, salt, crypto.c ?? 0, crypto.dklen, 'sha256');
}

/** Options for sealing a key. The default scrypt N is the production value. */
export interface EncryptKeystoreOptions {
  /** scrypt N. Tests pass a smaller value; the phone save uses 32768. */
  n?: number;
}

/**
 * Seals a private key into a Web3 Secret Storage v3 keystore JSON.
 *
 * The inverse of `decryptKeystore`: aes-128-ctr, scrypt (N 32768, r 8, p 1),
 * keccak256 MAC and the lowercase address without its prefix. An empty
 * password or an out-of-range cost is refused before any key material is used.
 */
export function encryptKeystore(privateKey: Hex, password: string, options: EncryptKeystoreOptions = {}): string {
  if (password === '') throw new Error('keystore password is empty');
  const n = options.n ?? 32_768;
  if (n < 2 || n > 262_144 || (n & (n - 1)) !== 0) {
    throw new Error(`keystore scrypt n must be a power of two between 2 and 262144, got ${n}`);
  }
  const account = privateKeyToAccount(privateKey);
  const body = Buffer.from(privateKey.replace(/^0x/i, ''), 'hex');
  if (body.length !== 32) throw new Error('private key must be 32 bytes');
  const salt = randomBytes(32);
  const iv = randomBytes(16);
  const r = 8;
  const p = 1;
  // Native scrypt allocates 128*N*r bytes; Node's 32 MiB default rejects the standard cost.
  const derived = scryptSync(password, salt, 32, { N: n, r, p, maxmem: 128 * n * r + 16 * 1024 * 1024 });
  const cipher = createCipheriv('aes-128-ctr', derived.subarray(0, 16), iv);
  const ciphertext = Buffer.concat([cipher.update(body), cipher.final()]);
  const mac = keccak256(`0x${Buffer.concat([derived.subarray(16, 32), ciphertext]).toString('hex')}`);
  return JSON.stringify(
    {
      version: 3,
      address: account.address.slice(2).toLowerCase(),
      crypto: {
        cipher: 'aes-128-ctr',
        ciphertext: ciphertext.toString('hex'),
        cipherparams: { iv: iv.toString('hex') },
        kdf: 'scrypt',
        kdfparams: { dklen: 32, salt: salt.toString('hex'), n, r, p },
        mac: mac.slice(2),
      },
    },
    null,
    2,
  );
}

/**
 * Decrypts a v3 keystore and verifies it before returning a key.
 *
 * The MAC is checked first: a wrong password must be reported as a wrong
 * password, not as a 32-byte value that happens to decrypt to garbage. The
 * address inside the file is then checked against the derived key, so a file
 * swapped with another valid keystore is refused rather than silently signing
 * as the wrong address.
 */
export function decryptKeystore(body: string, password: string): { privateKey: Hex; address: Address } {
  if (password === '') throw new Error('keystore password is empty');
  const crypto = parseKeystore(body);
  const derived = deriveKey(crypto, password);
  const ciphertext = Buffer.from(crypto.ciphertext.replace(/^0x/i, ''), 'hex');

  const mac = Buffer.from(keccak256(`0x${Buffer.concat([derived.subarray(16, 32), ciphertext]).toString('hex')}`).slice(2), 'hex');
  const expected = Buffer.from(crypto.mac.replace(/^0x/i, ''), 'hex');
  if (mac.length !== expected.length || !timingSafeEqual(mac, expected)) {
    throw new Error('keystore password is wrong (MAC mismatch); the file was not decrypted');
  }

  const iv = Buffer.from(crypto.iv.replace(/^0x/i, ''), 'hex');
  if (iv.length !== 16) throw new Error(`keystore iv must be 16 bytes, got ${iv.length}`);
  const decipher = createDecipheriv('aes-128-ctr', derived.subarray(0, 16), iv);
  const privateKey = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  if (privateKey.length !== 32) throw new Error(`keystore plaintext is ${privateKey.length} bytes, expected 32`);

  const account = privateKeyToAccount(`0x${privateKey.toString('hex')}` as Hex);

  // The address is optional in the spec but present in every exporter worth
  // trusting. When present it must agree with the derived key.
  const parsed = JSON.parse(body) as unknown;
  const addressField = (parsed as Record<string, unknown>).address;
  if (typeof addressField === 'string' && addressField.trim() !== '') {
    const declared = `0x${addressField.trim().replace(/^0x/i, '').toLowerCase()}`;
    if (declared !== account.address.toLowerCase()) {
      throw new Error(`keystore declares address ${declared} but the decrypted key controls ${account.address}; refusing`);
    }
  }

  return { privateKey: `0x${privateKey.toString('hex')}` as Hex, address: account.address };
}

/** Reads, permission-checks and decrypts one keystore file. */
function resolveKeystore(plan: SignerPlan): ResolvedSigner {
  const file = plan.keystoreFile;
  if (file === undefined) throw new Error(`${plan.source} plan has no file`);
  assertOwnerOnly(file, plan.source);
  const { privateKey, address } = decryptKeystore(readFileSync(file, 'utf8'), readPassword(plan));
  return { role: plan.role, source: plan.source, address, privateKey, keystoreFile: file };
}

/** The key a role would sign with, or `undefined` when none is configured. */
export function resolveSigner(role: SignerRole, env: NodeJS.ProcessEnv = process.env): ResolvedSigner | undefined {
  const plan = signerPlan(role, env);
  if (plan === undefined) return undefined;
  if (plan.rawKey !== undefined) {
    const account = privateKeyToAccount(plan.rawKey);
    return { role: plan.role, source: plan.source, address: account.address, privateKey: plan.rawKey };
  }
  return resolveKeystore(plan);
}

/**
 * The owner key, and only the owner key.
 *
 * `signerPlan` falls back from `DEPLOY_KEY` to `PRIVATE_KEY`, which is right for
 * a deploy and wrong for an owner-only call: an operator key at the prompt is a
 * refusal that looks like a bug. This resolver has two sources — `OWNER_KEY` and
 * the owner keystore — and no fallback of any kind. An operator key is never
 * read here, so no arrangement of the environment can make one sign an
 * owner-only transaction.
 */
export type OwnerSource = 'OWNER_KEY' | 'OWNER_KEYSTORE';

export interface OwnerSignerPlan {
  source: OwnerSource;
  rawKey?: Hex;
  keystoreFile?: string;
  password?: string;
  passwordFile?: string;
}

export interface ResolvedOwnerSigner {
  source: OwnerSource;
  address: Address;
  /** In memory only. Never printed, never written, never returned by a script. */
  privateKey: Hex;
  keystoreFile?: string;
}

/**
 * The owner key source the environment names, or `undefined` when it names none.
 *
 * Two sources is ambiguous, a keystore without a password cannot be opened, and
 * neither is a fallback: each throws with the variable to fix.
 */
export function ownerSignerPlan(env: NodeJS.ProcessEnv = process.env): OwnerSignerPlan | undefined {
  const rawKey = privateKeyFromEnv(envFirst(env, OWNER_KEY_NAMES), 'OWNER_KEY');
  const keystoreFile = nonEmpty(env, 'OWNER_KEYSTORE_FILE');
  if (rawKey !== undefined && keystoreFile !== undefined) {
    throw new Error(
      'OWNER_KEY and OWNER_KEYSTORE_FILE are both set: two owner key sources is ambiguous (accepted owner key names: OWNER_PRIVATE_KEY, OWNER_KEY). Keep the keystore, or remove it.',
    );
  }
  if (keystoreFile !== undefined) {
    const password = nonEmpty(env, 'OWNER_KEYSTORE_PASSWORD');
    const passwordFile = nonEmpty(env, 'OWNER_KEYSTORE_PASSWORD_FILE');
    if (password !== undefined && passwordFile !== undefined) {
      throw new Error('OWNER_KEYSTORE_PASSWORD and OWNER_KEYSTORE_PASSWORD_FILE are both set; keep one');
    }
    if (password === undefined && passwordFile === undefined) {
      throw new Error(
        'OWNER_KEYSTORE_FILE is set but no password is: set OWNER_KEYSTORE_PASSWORD or OWNER_KEYSTORE_PASSWORD_FILE. ' +
          'A keystore that cannot be decrypted is a blocker, not a fallback.',
      );
    }
    return { source: 'OWNER_KEYSTORE', keystoreFile, password, passwordFile };
  }
  if (rawKey !== undefined) return { source: 'OWNER_KEY', rawKey };
  return undefined;
}

/** The owner key from the owner sources only, or `undefined` when none is set. */
export function resolveOwnerSigner(env: NodeJS.ProcessEnv = process.env): ResolvedOwnerSigner | undefined {
  const plan = ownerSignerPlan(env);
  if (plan === undefined) return undefined;
  if (plan.rawKey !== undefined) {
    const account = privateKeyToAccount(plan.rawKey);
    return { source: plan.source, address: account.address, privateKey: plan.rawKey };
  }
  const resolved = resolveKeystore(
    {
      role: 'deploy',
      source: 'DEPLOY_KEYSTORE',
      keystoreFile: plan.keystoreFile,
      password: plan.password,
      passwordFile: plan.passwordFile,
    },
  );
  return {
    source: plan.source,
    address: resolved.address,
    privateKey: resolved.privateKey,
    keystoreFile: resolved.keystoreFile,
  };
}

/** The sources an owner-only step will never read, named for its refusal. */
export const NEVER_OWNER_SOURCES = ['PRIVATE_KEY', 'DEPLOY_KEY', 'KEYSTORE_FILE', 'DEPLOY_KEYSTORE_FILE'] as const;

/**
 * Resolves the keeper key into the config, and checks the address against the
 * configured operator. This is the one seam every entry point uses, so a
 * keystore can never be accepted by the keeper and rejected by preflight.
 */
export function attachKeeperSigner(cfg: Config, env: NodeJS.ProcessEnv = process.env): ResolvedSigner | undefined {
  const signer = resolveSigner('keeper', env);
  if (signer === undefined) return undefined;
  if (cfg.operatorAddress !== undefined && signer.address.toLowerCase() !== cfg.operatorAddress.toLowerCase()) {
    throw new Error(
      `the keeper key resolves to ${signer.address}, but OPERATOR_ADDRESS is ${cfg.operatorAddress}. ` +
        'Fix the keystore/address pair; signing as an address the operator role does not hold would revert every liquidate call.',
    );
  }
  cfg.privateKey = signer.privateKey;
  return signer;
}

/**
 * Live-mode role law, checked at startup rather than only in preflight.
 *
 * With separation required, the signer must be the operator and the owner must
 * be a different address. That makes "a stolen keeper key cannot redirect a
 * cent" true at runtime, not just in a document. A deployment with one key
 * cannot satisfy it, so the policy says so explicitly instead of quietly
 * accepting the weaker setup.
 */
export function assessLiveSigner(input: {
  signer?: Address;
  owner?: Address;
  operator?: Address;
  requireSeparation: boolean;
}): { ok: boolean; reason?: string } {
  const { signer, owner, operator, requireSeparation } = input;
  if (!requireSeparation) return { ok: true };
  if (signer === undefined) return { ok: false, reason: 'live mode has no signer' };
  if (owner === undefined) return { ok: false, reason: 'policy.requireOperatorSeparation is on but OWNER_ADDRESS is not set' };
  if (operator === undefined) {
    return { ok: false, reason: 'policy.requireOperatorSeparation is on but OPERATOR_ADDRESS is not set' };
  }
  const same = (a: Address, b: Address): boolean => a.toLowerCase() === b.toLowerCase();
  if (same(owner, operator)) {
    return { ok: false, reason: 'owner and operator are the same address, so the operator role buys no separation' };
  }
  if (same(signer, owner)) {
    return {
      ok: false,
      reason:
        'the live signer is the immutable owner. policy.requireOperatorSeparation is on: sign as the hot operator instead, ' +
        'so a stolen keeper key cannot move funds, pause the contract or change roles.',
    };
  }
  if (!same(signer, operator)) {
    return { ok: false, reason: `the live signer ${signer} is not OPERATOR_ADDRESS ${operator}` };
  }
  return { ok: true };
}
