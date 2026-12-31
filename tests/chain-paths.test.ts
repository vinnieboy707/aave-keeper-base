// PURPOSE: Test file that checks chain paths.test for aave-keeper-base.
/**
 * One path builder for the keeper and the allowlist tool.
 *
 * The failure this covers: on chain 1 the keeper hashed the Base list, read
 * `pathsAllowed: 0` against a contract holding fifteen allowed mainnet paths, and
 * started anyway, taking nothing.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { Address } from 'viem';
import {
  PathPlanCache,
  planChainPaths,
  readChainPaths,
  readTokenSymbol,
  unallowedRefusal,
  type ChainReads,
} from '../src/chain-paths.js';
import { encodePath, pathHash, SWAP_PATHS } from '../src/flash.js';

const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2' as Address;
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' as Address;
const WBTC = '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599' as Address;
const BASE_WETH = '0x4200000000000000000000000000000000000006' as Address;
const POOL = '0x1111111111111111111111111111111111111111' as Address;

const chain1: ChainReads = {
  reservesList: async () => [WETH, USDC, WBTC],
  getCode: async () => '0x6000',
  symbolOf: async (address) => (address === WETH ? 'WETH' : address === USDC ? 'USDC' : 'WBTC'),
  decimalsOf: async () => 18,
  getPool: async () => POOL,
};

describe('the keeper builds the chain its own paths', () => {
  it('uses mainnet token addresses on chain 1, not the Base constants', async () => {
    const { plan } = await readChainPaths({ labels: [{ label: 'WETH → USDC, 0.05%' }], reads: chain1 });
    const path = plan.paths[0];
    assert.ok(path !== undefined);
    assert.equal(path.tokenIn, WETH, 'WETH is the mainnet address');
    assert.notEqual(path.tokenIn, BASE_WETH, 'the Base WETH is never used on chain 1');
    assert.equal(path.hash, pathHash(encodePath([WETH, USDC], [500])));
  });

  it('drops a path with no pool at the fee tier and says why', async () => {
    const { plan } = await readChainPaths({
      labels: [{ label: 'WBTC → WETH, 0.3%' }],
      reads: { ...chain1, getPool: async () => undefined },
    });
    assert.equal(plan.paths.length, 0);
    assert.match(plan.dropped[0]?.reason ?? '', /no live Uniswap V3 pool/);
  });

  it('drops a Base-only symbol with its reason', async () => {
    const { plan } = await readChainPaths({ labels: [{ label: 'USDbC → WETH, 0.05%' }], reads: chain1 });
    assert.match(plan.dropped[0]?.reason ?? '', /USDbC is not a reserve on this chain/);
  });

  it('reads reserves and pools in parallel, not one after another', async () => {
    let active = 0;
    let peak = 0;
    const slow = async <T>(value: T): Promise<T> => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 15));
      active -= 1;
      return value;
    };
    const reads: ChainReads = {
      reservesList: async () => [WETH, USDC, WBTC],
      getCode: () => slow('0x6000'),
      symbolOf: (address) => slow(address === WETH ? 'WETH' : address === USDC ? 'USDC' : 'WBTC'),
      decimalsOf: () => slow(18),
      getPool: () => slow(POOL),
    };
    const { plan } = await readChainPaths({ labels: [{ label: 'WETH → USDC, 0.05%' }], reads });
    assert.equal(plan.paths.length, 1);
    assert.ok(peak > 1, 'at least two chain reads are in flight at the same time');
  });
});

describe('a buildable path that is not allowed stops the keeper', () => {
  it('names the path and says what to run', () => {
    const built = planChainPaths({
      labels: [{ label: 'WETH → USDC, 0.05%' }],
      reserves: new Map([
        ['WETH', WETH],
        ['USDC', USDC],
      ]),
      poolAt: () => POOL,
    });
    const refusal = unallowedRefusal({ allowedHashes: [], paths: built.paths }) ?? '';
    assert.match(refusal, /refusing to start: 1 swap path\(s\)/);
    assert.match(refusal, /WETH → USDC, 0\.05%/);
    assert.match(refusal, /npm run allow:paths/);
    assert.equal(
      unallowedRefusal({ allowedHashes: built.paths.map((path) => path.hash), paths: built.paths }),
      undefined,
      'an allowed path starts nothing',
    );
  });
});

describe('the build is kept for the process', () => {
  it('runs the reads once and reuses them, and says how long the first took', async () => {
    const cache = new PathPlanCache();
    let builds = 0;
    let released: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      released = resolve;
    });
    const build = async () => {
      builds += 1;
      await gate;
      return { plan: planChainPaths({ labels: [], reserves: new Map(), poolAt: () => undefined }), failures: [] };
    };
    const key = '1:0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa';
    const first = cache.get(key, build);
    const second = cache.get(key, build);
    released();
    const [one, two] = await Promise.all([first, second]);
    assert.equal(builds, 1, 'two overlapping starts share one burst of reads');
    assert.equal(one.cached, false);
    assert.equal(two.cached, true);
    assert.ok(one.durationMs >= 0, 'the first build reports its time');
    assert.equal(cache.size, 1);
    const third = await cache.get(key, build);
    assert.equal(third.cached, true, 'a later start reads the kept build');
    assert.equal(builds, 1, 'no second burst');
  });

  it('does not keep a failed build', async () => {
    const cache = new PathPlanCache();
    let builds = 0;
    const failing = async (): Promise<never> => {
      builds += 1;
      throw new Error('the reserve list read failed');
    };
    await assert.rejects(cache.get('8453:0x1', failing), /reserve list read failed/);
    assert.equal(cache.size, 0, 'a failure is not cached as a result');
    const retried = await cache.get('8453:0x1', async () => ({
      plan: planChainPaths({ labels: [], reserves: new Map(), poolAt: () => undefined }),
      failures: [],
    }));
    assert.equal(retried.cached, false);
    assert.equal(builds, 1);
  });
});

describe('the start logs how long the build took', () => {
  it('one line names the chain, the counts, the time and the cache', () => {
    const source = readFileSync('src/keeper.ts', 'utf8');
    assert.match(source, /log\.info\('swap path build'/, 'the build time is logged in one line');
    for (const field of ['paths', 'dropped', 'ms', 'cached']) {
      assert.match(source, new RegExp(`${field}: builtPaths\\.`), `the line reports ${field}`);
    }
    assert.match(source, /chain: pathEntry\.name/, 'the line names the chain');
  });

  it('the keeper reads through the cache, not the raw builder', () => {
    const source = readFileSync('src/keeper.ts', 'utf8');
    assert.match(source, /pathPlans\.get\(/, 'the keeper uses the process cache');
    assert.match(source, /new PathPlanCache\(\)/, 'one cache for the process');
  });
});

describe('a token whose symbol is bytes32 still verifies', () => {
  const mkrBytes = `0x${Buffer.from('MKR').toString('hex').padEnd(64, '0')}` as `0x${string}`;

  it('falls back to bytes32 when the string read fails, as MKR on mainnet does', async () => {
    const symbol = await readTokenSymbol({
      string: async () => {
        throw new Error('Number "3496..." is not in safe integer range');
      },
      bytes32: async () => mkrBytes,
    });
    assert.equal(symbol, 'MKR');
  });

  it('does not call the bytes32 fallback when the string read works', async () => {
    let fallbackCalls = 0;
    const symbol = await readTokenSymbol({
      string: async () => 'WETH',
      bytes32: async () => {
        fallbackCalls += 1;
        return mkrBytes;
      },
    });
    assert.equal(symbol, 'WETH');
    assert.equal(fallbackCalls, 0, 'the fallback runs only when the string read fails');
  });

  it('still fails when the token answers neither a string nor a bytes32 symbol', async () => {
    await assert.rejects(
      readTokenSymbol({
        string: async () => {
          throw new Error('the string read failed');
        },
        bytes32: async () => '0x0000000000000000000000000000000000000000000000000000000000000000',
      }),
      /the string read failed/,
    );
  });

  it('the keeper and the allowlist tool both read through the fallback', () => {
    for (const file of ['src/keeper.ts', 'scripts/allow-paths.ts']) {
      const source = readFileSync(file, 'utf8');
      assert.match(source, /readTokenSymbol\(/, `${file} must use the shared symbol reader`);
    }
  });
});

describe('one list', () => {
  it('produces byte-identical hashes for the same chain reads', async () => {
    const first = await readChainPaths({
      labels: SWAP_PATHS.map((row) => ({ label: row.label })),
      reads: chain1,
    });
    const second = await readChainPaths({
      labels: SWAP_PATHS.map((row) => ({ label: row.label })),
      reads: chain1,
    });
    assert.deepEqual(
      first.plan.paths.map((path) => path.hash),
      second.plan.paths.map((path) => path.hash),
    );
    for (const path of first.plan.paths) assert.equal(path.hash, pathHash(path.bytes));
  });

  it('the keeper and the allowlist tool both call the same builder', () => {
    for (const file of ['src/keeper.ts', 'scripts/allow-paths.ts']) {
      const source = readFileSync(file, 'utf8');
      assert.match(source, /readChainPaths\(/, `${file} must use the one builder`);
      assert.equal(
        /PathAllowlist\.fromList\(client, cfg\.flashLiquidator\)/.test(source),
        false,
        `${file} must not fall back to the Base list`,
      );
    }
  });
});
