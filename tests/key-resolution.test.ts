/**
 * Which key and which RPC the phone clone actually reads.
 *
 * Phone clone ~/akk still resolved the old operator while OPERATOR_ADDRESS had
 * already been fixed, because the dedicated phone-only operator key name was
 * not read and the fixed address lived in a secrets layer the loader ignored.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { privateKeyToAccount } from 'viem/accounts';
import type { Hex } from 'viem';
import { loadConfig, loadEnvLayers } from '../src/config.js';
import { resolveSigner, signerPlan } from '../src/signer.js';

const OLD_BODY = '4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318';
const NEW_BODY = 'b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90a1';
const OLD = `0x${OLD_BODY}` as Hex;
const NEW = `0x${NEW_BODY}` as Hex;

describe('phone-only operator key wins over PRIVATE_KEY', () => {
  it('plans the key from OPERATER_OF_KEEPER_PRIVATE_KEY first', () => {
    const plan = signerPlan('keeper', {
      OPERATER_OF_KEEPER_PRIVATE_KEY: NEW_BODY,
      PRIVATE_KEY: OLD_BODY,
    });
    assert.equal(plan?.rawKey, NEW);
    assert.equal(
      resolveSigner('keeper', { OPERATER_OF_KEEPER_PRIVATE_KEY: NEW_BODY, PRIVATE_KEY: OLD_BODY })?.address,
      privateKeyToAccount(NEW).address,
    );
  });

  it('loadConfig resolves the signer to the phone-only operator address', () => {
    const saved = {
      OPERATER_OF_KEEPER_PRIVATE_KEY: process.env.OPERATER_OF_KEEPER_PRIVATE_KEY,
      PRIVATE_KEY: process.env.PRIVATE_KEY,
      OPERATOR_ADDRESS: process.env.OPERATOR_ADDRESS,
    };
    try {
      process.env.OPERATER_OF_KEEPER_PRIVATE_KEY = NEW_BODY;
      process.env.PRIVATE_KEY = OLD_BODY;
      process.env.OPERATOR_ADDRESS = privateKeyToAccount(NEW).address;
      const cfg = loadConfig();
      assert.equal(cfg.privateKey, NEW);
      assert.equal(cfg.operatorAddress, privateKeyToAccount(NEW).address);
    } finally {
      for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  });
});

describe('secrets layers the phone writes', () => {
  let project: string;
  let home: string;

  beforeEach(() => {
    project = mkdtempSync(join(tmpdir(), 'keeper-project-'));
    home = mkdtempSync(join(tmpdir(), 'keeper-home-'));
  });

  afterEach(() => {
    rmSync(project, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  });

  it('reads .env, .env.local and ~/.config/aave-keeper/secrets.env, with the closer layer winning', () => {
    writeFileSync(join(project, '.env'), 'A=from-env\nB=from-env\nC=from-env\nD=from-env\n');
    writeFileSync(join(project, '.env.local'), 'B=from-env-local\nC=from-env-local\n');
    const userDir = join(home, '.config', 'aave-keeper');
    mkdirSync(userDir, { recursive: true });
    writeFileSync(join(userDir, 'secrets.env'), 'C=from-user\nD=from-user\n');

    const env: NodeJS.ProcessEnv = {};
    loadEnvLayers({ cwd: project, home, env });
    assert.equal(env.A, 'from-env');
    assert.equal(env.B, 'from-env-local');
    assert.equal(env.C, 'from-env-local');
    assert.equal(env.D, 'from-user');

    const explicit: NodeJS.ProcessEnv = { C: 'from-process' };
    loadEnvLayers({ cwd: project, home, env: explicit });
    assert.equal(explicit.C, 'from-process');
  });

  it('loadConfig sees OPERATOR_ADDRESS and ETHERSCAN_API_KEY written to .env.local', () => {
    const saved = { ...process.env };
    const cwd = process.cwd();
    const savedHome = process.env.HOME;
    const savedXdg = process.env.XDG_CONFIG_HOME;
    try {
      for (const name of ['OPERATOR_ADDRESS', 'ETHERSCAN_API_KEY', 'RPC_URL', 'PRIVATE_KEY']) delete process.env[name];
      writeFileSync(join(project, '.env'), 'OPERATOR_ADDRESS=0x0000000000000000000000000000000000000001\n');
      writeFileSync(
        join(project, '.env.local'),
        'OPERATOR_ADDRESS=0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f\nETHERSCAN_API_KEY=test-key\n',
      );
      process.chdir(project);
      process.env.HOME = home;
      delete process.env.XDG_CONFIG_HOME;
      const cfg = loadConfig();
      assert.equal(cfg.operatorAddress, '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f');
      assert.equal(process.env.ETHERSCAN_API_KEY, 'test-key');
    } finally {
      process.chdir(cwd);
      process.env.HOME = savedHome;
      if (savedXdg === undefined) delete process.env.XDG_CONFIG_HOME;
      else process.env.XDG_CONFIG_HOME = savedXdg;
      for (const key of Object.keys(process.env)) {
        if (!(key in saved)) delete process.env[key];
      }
      Object.assign(process.env, saved);
    }
  });
});

describe('Base RPC selection', () => {
  it('prefers BASE_RPC_URL for this Base-only keeper', () => {
    const saved = { BASE_RPC_URL: process.env.BASE_RPC_URL, RPC_URL: process.env.RPC_URL };
    try {
      process.env.BASE_RPC_URL = 'https://base-rpc.publicnode.com';
      process.env.RPC_URL = 'https://arb-mainnet.g.alchemy.com/v2/example';
      const cfg = loadConfig();
      assert.deepEqual(cfg.rpcUrls, ['https://base-rpc.publicnode.com']);
    } finally {
      for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  });
});
