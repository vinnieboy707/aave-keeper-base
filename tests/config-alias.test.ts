/**
 * Every accepted spelling of a setting, and which one wins.
 *
 * The failure this prevents is quiet: a correct Base endpoint under one name and
 * a dead endpoint under another, where the code reads the dead one and nothing
 * says so. The resolver picks by explicit precedence and says what it ignored.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { chainEntry } from '../src/chains.js';
import {
  DEFAULT_PROFIT_FLOOR_BPS,
  loadConfig,
  resolveContractAddress,
  resolveEnvChoice,
  resolveRpcEndpoints,
} from '../src/config.js';
import { floorDisagreement } from '../src/market.js';
import { resetSecretLayers } from '../src/secrets.js';

const V1 = '0x1d8030e69E9f356e1c747D00C70371989D835f12';
const V2 = '0x931aD295eB52c2FBA8d54119849B07A2BC01E083';

const HTTP = ['BASE_RPC_URL', 'RPC_URL', 'RPC_URLS'] as const;
const WS = ['BASE_WS_RPC_URL', 'WS_RPC_URL'] as const;
const EXPLORER = ['BASESCAN_API_KEY', 'ETHERSCAN_API_KEY'] as const;

describe('resolveEnvChoice', () => {
  it('lets BASE_RPC_URL win over RPC_URL and names what it ignored', () => {
    const choice = resolveEnvChoice('HTTP RPC endpoint', HTTP, {
      BASE_RPC_URL: 'https://base.example',
      RPC_URL: 'https://arb.example',
    });

    assert.equal(choice.name, 'BASE_RPC_URL');
    assert.equal(choice.value, 'https://base.example');
    assert.deepEqual(choice.ignored, ['RPC_URL']);
    assert.match(choice.warning ?? '', /using BASE_RPC_URL/);
    assert.match(choice.warning ?? '', /ignoring RPC_URL/);
    assert.match(choice.warning ?? '', /takes precedence/);
  });

  it('accepts RPC_URLS as the plural spelling, with a warning naming it', () => {
    const choice = resolveEnvChoice('HTTP RPC endpoint', HTTP, {
      RPC_URL: 'https://one.example',
      RPC_URLS: 'https://two.example',
    });
    assert.equal(choice.name, 'RPC_URL');
    assert.deepEqual(choice.ignored, ['RPC_URLS']);
    assert.match(choice.warning ?? '', /RPC_URLS/);
  });

  it('uses a single accepted name silently', () => {
    const choice = resolveEnvChoice('HTTP RPC endpoint', HTTP, { RPC_URL: 'https://one.example' });
    assert.equal(choice.name, 'RPC_URL');
    assert.equal(choice.value, 'https://one.example');
    assert.deepEqual(choice.ignored, []);
    assert.equal(choice.warning, undefined);
  });

  it('treats blank and placeholder values as absent', () => {
    const blank = resolveEnvChoice('HTTP RPC endpoint', HTTP, { BASE_RPC_URL: '   ', RPC_URL: 'https://real.example' });
    assert.equal(blank.name, 'RPC_URL');

    const placeholder = resolveEnvChoice('websocket endpoint', WS, {
      BASE_WS_RPC_URL: '<key>',
      WS_RPC_URL: 'wss://real.example',
    });
    assert.equal(placeholder.name, 'WS_RPC_URL');
  });

  it('resolves BASE_WS_RPC_URL ahead of WS_RPC_URL', () => {
    const choice = resolveEnvChoice('websocket endpoint', WS, {
      BASE_WS_RPC_URL: 'wss://base.example',
      WS_RPC_URL: 'wss://old.example',
    });
    assert.equal(choice.name, 'BASE_WS_RPC_URL');
    assert.deepEqual(choice.ignored, ['WS_RPC_URL']);
  });

  it('resolves BASESCAN_API_KEY ahead of ETHERSCAN_API_KEY', () => {
    const choice = resolveEnvChoice('Basescan key', EXPLORER, {
      BASESCAN_API_KEY: 'basescan',
      ETHERSCAN_API_KEY: 'etherscan',
    });
    assert.equal(choice.name, 'BASESCAN_API_KEY');
    assert.match(choice.warning ?? '', /ignoring ETHERSCAN_API_KEY/);
  });

  it('reports nothing set without inventing a source', () => {
    const choice = resolveEnvChoice('HTTP RPC endpoint', HTTP, {});
    assert.equal(choice.name, undefined);
    assert.equal(choice.value, undefined);
    assert.equal(choice.warning, undefined);
  });
});

/**
 * Item 2 of the 10 Dec conformance audit: the contract address had four possible
 * homes and one silent winner. A process restarted with `pm2 restart
 * --update-env` kept printing v1 after both files said v2, because PM2's saved
 * environment wins and nothing said so. These tests pin the rule that replaced
 * it: one address or a refusal that names every copy.
 */
describe('resolveContractAddress', () => {
  let restore: (() => void) | undefined;

  afterEach(() => {
    restore?.();
    restore = undefined;
  });

  /** A throwaway project with a project `.env` and a user secrets file. */
  function project(files: { env?: string; user?: string }): string {
    const root = mkdtempSync(join(tmpdir(), 'keeper-contract-'));
    const xdg = join(root, 'xdg');
    mkdirSync(join(xdg, 'aave-keeper'), { recursive: true });
    writeFileSync(join(root, '.env'), files.env ?? '');
    writeFileSync(join(xdg, 'aave-keeper', 'secrets.env'), files.user ?? '');
    const previous = process.env.XDG_CONFIG_HOME;
    process.env.XDG_CONFIG_HOME = xdg;
    restore = () => {
      if (previous === undefined) delete process.env.XDG_CONFIG_HOME;
      else process.env.XDG_CONFIG_HOME = previous;
    };
    return root;
  }

  it('reads one address from one file and names that file', () => {
    const root = project({ env: `FLASH_LIQUIDATOR=${V2}\n` });
    const choice = resolveContractAddress({}, { cwd: root });
    assert.equal(choice.address, V2);
    assert.match(choice.source ?? '', /\/home\/|\.env$/);
  });

  it('refuses two files that hold two contracts, and names both values', () => {
    const root = project({ env: `FLASH_LIQUIDATOR=${V2}\n`, user: `FLASH_LIQUIDATOR=${V1}\n` });
    assert.throws(
      () => resolveContractAddress({}, { cwd: root }),
      (err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        assert.match(message, /2 different addresses/);
        assert.match(message, new RegExp(V2, 'i'));
        assert.match(message, new RegExp(V1, 'i'));
        assert.match(message, /secrets\.env/);
        assert.match(message, /will not guess/);
        return true;
      },
    );
  });

  it('refuses an exported value that disagrees with the file the operator edited', () => {
    // This is the PM2 case: the saved environment holds v1, `.env` holds v2.
    const root = project({ env: `FLASH_LIQUIDATOR=${V2}\n` });
    assert.throws(
      () => resolveContractAddress({ FLASH_LIQUIDATOR: V1 }, { cwd: root }),
      /different addresses.*environment/s,
    );
  });

  it('accepts the same address in two layers, so a copy is not a conflict', () => {
    const root = project({ env: `FLASH_LIQUIDATOR=${V2}\n`, user: `FLASH_LIQUIDATOR=${V2.toLowerCase()}\n` });
    assert.equal(resolveContractAddress({}, { cwd: root }).address, V2);
  });

  it('returns nothing when no layer sets it, rather than a default address', () => {
    const root = project({});
    assert.deepEqual(resolveContractAddress({}, { cwd: root }), {});
  });

  it('ignores a commented template line in .env.example', () => {
    const root = project({});
    writeFileSync(join(root, '.env.example'), `# FLASH_LIQUIDATOR=\nFLASH_LIQUIDATOR=<your contract>\n`);
    assert.deepEqual(resolveContractAddress({}, { cwd: root }), {});
  });
});

/**
 * RPC precedence across chains and layers.
 *
 * The bug this covers: `CHAIN_ID=1 RPC_URL=<mainnet>` with a Base `.env`
 * dialled the Base websocket and warned that BASE_RPC_URL beat RPC_URL. Base
 * names are Base-only fallbacks; an explicit RPC_URL wins for the run.
 */
describe('RPC endpoint resolution', () => {
  function withEnv<T>(vars: NodeJS.ProcessEnv, cwd: string, fn: () => T): T {
    const saved = { ...process.env };
    const savedCwd = process.cwd();
    const savedWarn = console.warn;
    try {
      for (const key of Object.keys(process.env)) delete process.env[key];
      Object.assign(process.env, vars);
      process.chdir(cwd);
      return fn();
    } finally {
      console.warn = savedWarn;
      process.chdir(savedCwd);
      for (const key of Object.keys(process.env)) delete process.env[key];
      Object.assign(process.env, saved);
      resetSecretLayers();
    }
  }

  function project(envText: string): string {
    const root = mkdtempSync(join(tmpdir(), 'config-rpc-'));
    writeFileSync(join(root, '.env'), envText);
    mkdirSync(join(root, 'xdg'), { recursive: true });
    return root;
  }

  it('uses explicit RPC_URL on CHAIN_ID=1 when .env holds BASE_RPC_URL and BASE_WS_RPC_URL', () => {
    resetSecretLayers();
    const root = project('BASE_RPC_URL=https://base.example\nBASE_WS_RPC_URL=wss://base-ws.example\n');
    const warnings: string[] = [];
    try {
      const cfg = withEnv(
        {
          CHAIN_ID: '1',
          RPC_URL: 'https://ethereum-rpc.publicnode.com',
          HOME: root,
          XDG_CONFIG_HOME: join(root, 'xdg'),
        },
        root,
        () => {
          console.warn = (...args: unknown[]) => warnings.push(args.map(String).join(' '));
          return loadConfig();
        },
      );
      assert.equal(cfg.chainId, 1);
      assert.deepEqual(cfg.rpcUrls, ['https://ethereum-rpc.publicnode.com']);
      assert.equal(cfg.rpcSource, 'RPC_URL');
      assert.equal(cfg.wsRpcUrl, 'wss://ethereum-rpc.publicnode.com/');
      assert.equal(cfg.wsSource, 'derived from the HTTP endpoint');
      assert.equal(
        warnings.some((line) => line.includes('BASE_RPC_URL') && line.includes('takes precedence')),
        false,
        `unexpected BASE_RPC_URL precedence warning: ${warnings.join(' | ')}`,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('does not fall back to Base endpoints on chain 1 when RPC_URL is absent', () => {
    resetSecretLayers();
    const root = project('BASE_RPC_URL=https://base.example\nBASE_WS_RPC_URL=wss://base-ws.example\n');
    try {
      const cfg = withEnv(
        { CHAIN_ID: '1', HOME: root, XDG_CONFIG_HOME: join(root, 'xdg') },
        root,
        () => loadConfig(),
      );
      assert.deepEqual(cfg.rpcUrls, chainEntry(1).rpcUrl.split(','));
      assert.equal(cfg.rpcSource, 'default');
      assert.equal(cfg.wsRpcUrl, 'wss://mainnet.gateway.tenderly.co/');
      assert.equal(cfg.wsSource, 'derived from the HTTP endpoint');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('does not read the repo .env.example Base RPC list on chain 1', () => {
    resetSecretLayers();
    const root = project('');
    const example = readFileSync('.env.example', 'utf8');
    writeFileSync(join(root, '.env.example'), example);
    try {
      const cfg = withEnv(
        { CHAIN_ID: '1', HOME: root, XDG_CONFIG_HOME: join(root, 'xdg') },
        root,
        () => loadConfig(),
      );
      assert.deepEqual(cfg.rpcUrls, chainEntry(1).rpcUrl.split(','));
      assert.equal(cfg.rpcSource, 'default');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('uses BASE_RPC_URL and BASE_WS_RPC_URL as Base fallbacks when no explicit value is given', () => {
    resetSecretLayers();
    const root = project('BASE_RPC_URL=https://base.example\nBASE_WS_RPC_URL=wss://base-ws.example\n');
    try {
      const cfg = withEnv(
        { CHAIN_ID: '8453', HOME: root, XDG_CONFIG_HOME: join(root, 'xdg') },
        root,
        () => loadConfig(),
      );
      assert.deepEqual(cfg.rpcUrls, ['https://base.example']);
      assert.equal(cfg.rpcSource, 'BASE_RPC_URL');
      assert.equal(cfg.wsRpcUrl, 'wss://base-ws.example');
      assert.equal(cfg.wsSource, 'BASE_WS_RPC_URL');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('lets an explicit RPC_URL and WS_RPC_URL win over Base fallbacks on Base', () => {
    resetSecretLayers();
    const root = project('BASE_RPC_URL=https://base.example\nBASE_WS_RPC_URL=wss://base-ws.example\n');
    try {
      const cfg = withEnv(
        {
          CHAIN_ID: '8453',
          RPC_URL: 'https://explicit-base.example',
          WS_RPC_URL: 'wss://explicit-ws.example',
          HOME: root,
          XDG_CONFIG_HOME: join(root, 'xdg'),
        },
        root,
        () => loadConfig(),
      );
      assert.deepEqual(cfg.rpcUrls, ['https://explicit-base.example']);
      assert.equal(cfg.rpcSource, 'RPC_URL');
      assert.equal(cfg.wsRpcUrl, 'wss://explicit-ws.example');
      assert.equal(cfg.wsSource, 'WS_RPC_URL');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('resolves chain-specific endpoint names without reading the other chain\u2019s file values', () => {
    resetSecretLayers();
    const env: NodeJS.ProcessEnv = {
      BASE_RPC_URL: 'https://base.example',
      BASE_WS_RPC_URL: 'wss://base-ws.example',
      RPC_URL: 'https://ethereum-rpc.publicnode.com',
    };
    const mainnet = resolveRpcEndpoints(1, chainEntry(1).rpcUrl, env);
    assert.deepEqual(mainnet.rpcUrls, ['https://ethereum-rpc.publicnode.com']);
    assert.equal(mainnet.rpcSource, 'RPC_URL');
    assert.equal(mainnet.wsRpcUrl, 'wss://ethereum-rpc.publicnode.com/');
    assert.deepEqual(mainnet.warnings, []);
  });
});

describe('the profit floor number', () => {
  it('has one default, and it is the owner\u2019s target of 10 bps, not the old 300', () => {
    // The chain still said 300 on 0x931aD...E083 on 2026-12-10 while the owner set
    // 10. The keeper reads the chain and adopts it, so this constant is a deploy
    // value and a pre-read assumption, never a hardcoded floor.
    assert.equal(DEFAULT_PROFIT_FLOOR_BPS, 10);
  });

  it('still names a chain that disagrees instead of silently using the default', () => {
    const message = floorDisagreement(10, 300);
    assert.ok(message !== undefined);
    assert.match(message, /300 bps/);
    assert.match(message, /PROFIT_FLOOR_BPS/);
    assert.equal(floorDisagreement(10, 10), undefined);
  });
});
