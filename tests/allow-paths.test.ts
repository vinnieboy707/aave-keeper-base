/**
 * The allowlist step's refusals, one test each.
 *
 * Remove any refusal from `src/allow-paths.ts` and one of these goes red. The
 * tests are offline: reserves, pools and balances are values, not network calls.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { Address } from 'viem';
import {
  chainRefusal,
  gasRefusal,
  keyRefusals,
  parsePathLabel,
  pathHops,
  planPaths,
  readBackRefusal,
  reserveRefusal,
} from '../src/allow-paths.js';
import { SWAP_PATHS } from '../src/flash.js';

const OWNER = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a' as Address;
const STRANGER = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f' as Address;
const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2' as Address;
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' as Address;
const WBTC = '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599' as Address;

describe('the chain comes from config', () => {
  it('refuses an RPC that answers as another chain, and names both', () => {
    assert.equal(chainRefusal({ rpcChainId: 1, wantedChainId: 1, wantedName: 'ethereum' }), undefined);
    const refusal = chainRefusal({ rpcChainId: 8453, wantedChainId: 1, wantedName: 'ethereum' }) ?? '';
    assert.match(refusal, /the RPC reports chain 8453, expected 1 \(ethereum\)/);
    assert.match(refusal, /Nothing was signed/);
  });
});

describe('the key must be the contract owner', () => {
  it('refuses a key that is not owner(), and names both addresses', () => {
    const refusals = keyRefusals({ signer: STRANGER, onChainOwner: OWNER, configuredOwner: undefined, source: 'OWNER_KEY' });
    assert.equal(refusals.length, 1);
    assert.match(refusals[0] ?? '', new RegExp(STRANGER));
    assert.match(refusals[0] ?? '', new RegExp(OWNER));
    assert.match(refusals[0] ?? '', /setPathAllowed is owner-only/);
  });

  it('refuses a key that disagrees with OWNER_ADDRESS', () => {
    const refusals = keyRefusals({ signer: STRANGER, onChainOwner: STRANGER, configuredOwner: OWNER, source: 'PROMPT' });
    assert.equal(refusals.length, 1);
    assert.match(refusals[0] ?? '', /OWNER_ADDRESS/);
  });

  it('accepts the owner, configured or not', () => {
    assert.deepEqual(keyRefusals({ signer: OWNER, onChainOwner: OWNER, configuredOwner: OWNER, source: 'OWNER_KEY' }), []);
    assert.deepEqual(keyRefusals({ signer: OWNER, onChainOwner: OWNER, configuredOwner: undefined, source: 'OWNER_KEY' }), []);
  });
});

describe('the owner pays for every pending send', () => {
  it('refuses a balance below the estimated gas', () => {
    const refusal = gasRefusal({ balanceWei: 1_000n, costWei: 2_000n, chainName: 'ethereum' }) ?? '';
    assert.match(refusal, /holds 1000 wei/);
    assert.match(refusal, /2000 wei of estimated gas/);
    assert.equal(gasRefusal({ balanceWei: 2_000n, costWei: 2_000n, chainName: 'ethereum' }), undefined);
  });
});

describe('a token is read on chain, never remembered', () => {
  it('refuses a token with no code: a failed read, not a path', () => {
    const refusal = reserveRefusal({ symbol: 'FAKE', address: STRANGER, code: '0x', decimals: 18 }) ?? '';
    assert.match(refusal, /no code on this chain/);
    assert.match(refusal, /FAILED read, not a path/);
    assert.equal(reserveRefusal({ symbol: 'WETH', address: WETH, code: '0x6000', decimals: 18 }), undefined);
  });

  it('refuses a token with no usable decimals', () => {
    assert.match(reserveRefusal({ symbol: 'X', address: WETH, code: '0x6000', decimals: 0 }) ?? '', /no usable decimals/);
  });
});

describe('the path plan follows this chain', () => {
  const reserves = new Map<string, Address>([
    ['WETH', WETH],
    ['USDC', USDC],
    ['WBTC', WBTC],
  ]);
  const everyPool = (): Address => USDC;

  it('keeps a path whose symbols are reserves and whose pool exists', () => {
    const rows = planPaths({ basePaths: [{ label: 'WETH → USDC, 0.05%' }], reserves, poolAt: everyPool });
    assert.equal(rows[0]?.status, 'ok');
    if (rows[0]?.status === 'ok') {
      assert.deepEqual(rows[0].path.addresses, [WETH, USDC]);
      assert.deepEqual(rows[0].path.fees, [500]);
    }
  });

  it('drops a Base-only asset and says why', () => {
    // cbETH is a Base reserve with no mainnet reserve in this map.
    const rows = planPaths({ basePaths: [{ label: 'cbETH → WETH, 0.01%' }], reserves, poolAt: everyPool });
    assert.equal(rows[0]?.status, 'dropped');
    if (rows[0]?.status === 'dropped') assert.match(rows[0].reason, /cbETH is not a reserve on this chain/);
  });

  it('drops a path whose fee tier has no live pool', () => {
    const rows = planPaths({
      basePaths: [{ label: 'WBTC → WETH, 0.3%' }],
      reserves,
      poolAt: (from, to, fee) => (fee === 3000 ? undefined : USDC),
    });
    assert.equal(rows[0]?.status, 'dropped');
    if (rows[0]?.status === 'dropped') assert.match(rows[0].reason, /no live Uniswap V3 pool: WBTC\/WETH has no pool at 3000/);
  });

  it('drops a two-hop path when either hop has no pool', () => {
    const rows = planPaths({
      basePaths: [{ label: 'WBTC → WETH 0.05% → USDC 0.05%' }],
      reserves,
      poolAt: (from, to) => (from === WETH && to === USDC ? USDC : undefined),
    });
    assert.equal(rows[0]?.status, 'dropped');
  });

  it('lists the hops a label resolves to, and says no when a symbol has no reserve', () => {
    assert.deepEqual(pathHops({ label: 'WETH → USDC, 0.05%', reserves })?.addresses, [WETH, USDC]);
    assert.deepEqual(pathHops({ label: 'WETH → USDC, 0.05%', reserves })?.fees, [500]);
    assert.equal(pathHops({ label: 'cbETH → WETH, 0.01%', reserves }), undefined);
  });

  it('reads the keeper list: the label decides the symbols', () => {
    assert.deepEqual(parsePathLabel('WETH → USDC, 0.05%'), { symbols: ['WETH', 'USDC'], fees: [500] });
    assert.deepEqual(parsePathLabel('tBTC → cbBTC 0.01% → USDC 0.05%'), {
      symbols: ['tBTC', 'cbBTC', 'USDC'],
      fees: [100, 500],
    });
    assert.equal(parsePathLabel('not a path'), undefined);
    // The keeper's own table is the source of truth, and every row parses.
    for (const path of SWAP_PATHS) assert.ok(parsePathLabel(path.label) !== undefined, path.label);
  });
});

describe('the read back decides', () => {
  it('accepts every path allowed and refuses one short', () => {
    assert.equal(readBackRefusal({ allowed: 16, total: 16 }), undefined);
    const refusal = readBackRefusal({ allowed: 15, total: 16 }) ?? '';
    assert.match(refusal, /1 of 16 path\(s\) are still refused/);
  });
});

describe('the step cannot sign without a chain entry', () => {
  it('takes no hardcoded Base chain', () => {
    const script = readFileSync('scripts/allow-paths.ts', 'utf8');
    assert.equal(script.includes("from 'viem/chains'"), false, 'the script imports a hardcoded chain');
    assert.equal(/expected 8453/.test(script), false, 'the script hardcodes 8453');
    assert.match(script, /chainEntry\(cfg\.chainId\)/);
  });
});
