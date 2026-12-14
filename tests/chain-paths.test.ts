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
import { planChainPaths, readChainPaths, unallowedRefusal, type ChainReads } from '../src/chain-paths.js';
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
