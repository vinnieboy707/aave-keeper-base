// PURPOSE: Test file that checks config alias.test for aave-keeper-base.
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
import { TARGET_MIN_PROFIT_BPS } from '../src/min-profit-bps.js';
import { constructorValuesRow, profitFloorWiring } from '../src/readiness.js';
import { resetSecretLayers } from '../src/secrets.js';

const V1 = '0x1d8030e69E9f356e1c747D00C70371989D835f12';
const V2 = '0x931aD295eB52c2FBA8d54119849B07A2BC01E083';

const HTTP = ['BASE_RPC_URL', 'RPC_URL', 'RPC_URLS'] as const;
const WS = ['BASE_WS_RPC_URL', 'WS_RPC_URL'] as const;
const EXPLORER = ['ETHERSCAN_API_KEY'] as const;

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

  it('uses ETHERSCAN_API_KEY and ignores the legacy BASESCAN_API_KEY name', () => {
    const choice = resolveEnvChoice('Etherscan key', EXPLORER, {
      BASESCAN_API_KEY: 'legacy',
      ETHERSCAN_API_KEY: 'etherscan',
    });
    assert.equal(choice.name, 'ETHERSCAN_API_KEY');
    assert.equal(choice.value, 'etherscan');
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
      assert.equal(cfg.wsRpcUrl, 'wss://eth.drpc.org/');
      assert.equal(cfg.wsSource, 'derived from the HTTP endpoint');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('keeps WEETH_DEEPER_POOL off by default and on only with an explicit true', () => {
    resetSecretLayers();
    const root = project('');
    try {
      const off = withEnv(
        { CHAIN_ID: '1', HOME: root, XDG_CONFIG_HOME: join(root, 'xdg') },
        root,
        () => loadConfig(),
      );
      assert.equal(off.weethDeeperPool, false, 'the deeper-pool flag is off by default');
      const on = withEnv(
        { CHAIN_ID: '1', WEETH_DEEPER_POOL: 'true', HOME: root, XDG_CONFIG_HOME: join(root, 'xdg') },
        root,
        () => loadConfig(),
      );
      assert.equal(on.weethDeeperPool, true, 'an explicit WEETH_DEEPER_POOL=true turns it on');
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

  it('lets explicit RPC_URL win over BASE_RPC_URL loaded from .env.local on Base', () => {
    resetSecretLayers();
    const root = project('RPC_URL=https://project.invalid\n');
    writeFileSync(join(root, '.env.local'), 'BASE_RPC_URL=https://base-local.example\n');
    const warnings: string[] = [];
    try {
      const cfg = withEnv(
        {
          CHAIN_ID: '8453',
          RPC_URL: 'https://explicit-base.example',
          HOME: root,
          XDG_CONFIG_HOME: join(root, 'xdg'),
        },
        root,
        () => {
          console.warn = (...args: unknown[]) => warnings.push(args.map(String).join(' '));
          return loadConfig();
        },
      );
      assert.deepEqual(cfg.rpcUrls, ['https://explicit-base.example']);
      assert.equal(cfg.rpcSource, 'RPC_URL');
      assert.ok(
        warnings.some((line) => line.includes('BASE_RPC_URL') && line.includes('ignoring')),
        `expected the loaded .env.local BASE_RPC_URL to be named as ignored: ${warnings.join(' | ')}`,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('lets RPC_URL from .env.local win over BASE_RPC_URL from .env on Base', () => {
    resetSecretLayers();
    const root = project('BASE_RPC_URL=https://base-from-env.example\n');
    writeFileSync(join(root, '.env.local'), 'RPC_URL=https://local-rpc.example\n');
    try {
      const cfg = withEnv(
        { CHAIN_ID: '8453', HOME: root, XDG_CONFIG_HOME: join(root, 'xdg') },
        root,
        () => loadConfig(),
      );
      assert.deepEqual(cfg.rpcUrls, ['https://local-rpc.example']);
      assert.equal(cfg.rpcSource, 'RPC_URL');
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
  it('has one default, and it is the owner\u2019s target of 1 bps shared with setMinProfitBps(1)', () => {
    // The owner floor target from m122 is 1 bps, the lowest non-zero value; the
    // repo default and the owner script must name the same number. The chain read
    // 10 on 2026-12-18 until the owner transaction, and the keeper and preflight
    // adopt the chain value when PROFIT_FLOOR_BPS is unset.
    assert.equal(DEFAULT_PROFIT_FLOOR_BPS, 1);
    assert.equal(DEFAULT_PROFIT_FLOOR_BPS, TARGET_MIN_PROFIT_BPS);
  });

  it('pins the spec profitFloorDefaultBps to the code default', () => {
    const spec = JSON.parse(readFileSync('spec/keeper.spec.json', 'utf8')) as {
      numbers?: { profitFloorDefaultBps?: { value?: unknown } };
    };
    assert.equal(
      spec.numbers?.profitFloorDefaultBps?.value,
      DEFAULT_PROFIT_FLOOR_BPS,
      'spec/keeper.spec.json must state the same default as src/config.ts',
    );
  });

  it('still names a chain that disagrees instead of silently using the default', () => {
    const message = floorDisagreement(10, 300);
    assert.ok(message !== undefined);
    assert.match(message, /300 bps/);
    assert.match(message, /PROFIT_FLOOR_BPS/);
    assert.equal(floorDisagreement(10, 10), undefined);
  });
});

describe('preflight and keeper share one profit floor rule', () => {
  it('adopts the chain floor when PROFIT_FLOOR_BPS is unset, before and after the owner lowers it', () => {
    const beforeOwner = profitFloorWiring({ chainBps: 10, configuredBps: DEFAULT_PROFIT_FLOOR_BPS, fromEnv: false });
    assert.equal(beforeOwner.expected, undefined, 'the current chain value 10 must not fail preflight');
    assert.match(beforeOwner.summary, /floor 10 bps/);
    assert.match(beforeOwner.summary, /keeper default 1 bps, chain value adopted/);

    const afterOwner = profitFloorWiring({ chainBps: 1, configuredBps: DEFAULT_PROFIT_FLOOR_BPS, fromEnv: false });
    assert.equal(afterOwner.expected, undefined, 'the owner target 1 must not fail preflight');
    assert.match(afterOwner.summary, /floor 1 bps/);
    assert.match(afterOwner.summary, /keeper default 1 bps, chain value adopted/);
  });

  it('pins the floor when PROFIT_FLOOR_BPS is set and fails a pinned mismatch', () => {
    const pinned = profitFloorWiring({ chainBps: 1, configuredBps: DEFAULT_PROFIT_FLOOR_BPS, fromEnv: true });
    assert.equal(pinned.expected, '1');
    assert.match(pinned.summary, /pinned by PROFIT_FLOOR_BPS/);
    const mismatch = profitFloorWiring({ chainBps: 10, configuredBps: 1, fromEnv: true });
    const row = constructorValuesRow(
      [{ label: 'minProfitBps', actual: '10', expected: mismatch.expected }],
      mismatch.summary,
    );
    assert.equal(row.ok, false);
    assert.match(row.detail, /minProfitBps: on chain 10, configured 1/);
  });

  it('wires preflight to the shared rule instead of a literal expected value', () => {
    const preflight = readFileSync('scripts/preflight.ts', 'utf8');
    assert.match(preflight, /profitFloorWiring\(/);
    assert.match(preflight, /fromEnv: cfg\.profitFloorFromEnv/);
    assert.doesNotMatch(preflight, /expected: String\(cfg\.profitFloorBps\)/);
  });
});
