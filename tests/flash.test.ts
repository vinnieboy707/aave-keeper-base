import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keccak256, zeroAddress } from 'viem';
import { encodePath, swapPathFor } from '../src/flash.js';
import type { KeeperClient } from '../src/chain.js';
import type { Config } from '../src/config.js';

const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as const;
const WETH = '0x4200000000000000000000000000000000000006' as const;
const cbBTC = '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf' as const;

/** The two `allowedPath` keys the owner set on v2, read from Base on 2026-12-10. */
const ALLOWED_WETH_USDC = '0x6a8ef389f23d2aced2c20a694ef03b44f647041e5a8f063816a72f35c4ac0c4c' as const;
const ALLOWED_USDC_WETH = '0x9038365004cf431a1e77cd9c36a62fb2d056fa3d0c19b94a047c082cc3b21d4d' as const;
const FACTORY = '0x33128a8fC17869897dcE68Ed026d694621f6FDfD' as const;
const POOL_500 = '0x0000000000000000000000000000000000000500' as const;

const cfg = {
  swapFactory: FACTORY,
  weth: WETH,
  swapFeeTiers: [100, 500, 3000, 10000],
} as unknown as Config;

/**
 * A factory whose only liquid pool is the 0.05% tier, which is the route the
 * owner allowed. Every other tier answers the zero address, as a real factory
 * does for a pool that was never created.
 */
function fakeClient(): KeeperClient {
  return {
    readContract: async (args: { functionName: string; args?: readonly unknown[] }) => {
      if (args.functionName === 'getPool') {
        const fee = Number(args.args?.[2]);
        return fee === 500 ? POOL_500 : zeroAddress;
      }
      if (args.functionName === 'liquidity') return 10n ** 18n;
      throw new Error(`unscripted call ${args.functionName}`);
    },
  } as unknown as KeeperClient;
}

test('encodes a single-hop path as 43 bytes', () => {
  const path = encodePath([USDC, WETH], [500]);
  assert.equal(path.length, 2 + 43 * 2);
  assert.equal(path.toLowerCase(), `0x${USDC.slice(2)}0001f4${WETH.slice(2)}`.toLowerCase());
});

test('encodes a two-hop path as 66 bytes', () => {
  const path = encodePath([cbBTC, WETH, USDC], [500, 3000]);
  assert.equal(path.length, 2 + 66 * 2);
  assert.ok(path.toLowerCase().includes('000bb8'));
});

test('rejects a path with the wrong number of fees', () => {
  assert.throws(() => encodePath([USDC, WETH], []), /one fee per hop/);
});

test('rejects a path with a single token', () => {
  assert.throws(() => encodePath([USDC], []), /at least two tokens/);
});

/**
 * Item 3 of the 10 Dec conformance audit.
 *
 * v2 gates the swap on `allowedPath[keccak256(swapPath)]`, set by the owner. If the
 * keeper's encoding differed by one byte — a fee written as 0x01f4 instead of
 * 0x0001f4, a token in the other order — every run would revert `PathNotAllowed`
 * and the contract would look broken. So the test hashes the keeper's own output
 * and compares it with the two keys the owner set on chain.
 */
test('the path swapPathFor builds hashes to the keys the owner allowed on v2', async () => {
  const forward = await swapPathFor(fakeClient(), cfg, WETH, USDC);
  assert.equal(keccak256(forward), ALLOWED_WETH_USDC);

  const reverse = await swapPathFor(fakeClient(), cfg, USDC, WETH);
  assert.equal(keccak256(reverse), ALLOWED_USDC_WETH);

  // The bytes themselves, not only the hash, so a change to `encodePath` that
  // keeps both hashes by accident is impossible to miss.
  assert.equal(forward.toLowerCase(), `0x${WETH.slice(2)}0001f4${USDC.slice(2)}`.toLowerCase());
  assert.equal(reverse.toLowerCase(), `0x${USDC.slice(2)}0001f4${WETH.slice(2)}`.toLowerCase());
  assert.equal(forward.length, 2 + 43 * 2);
});

test('a different fee tier is a different key, so it is not allowed by accident', () => {
  const other = encodePath([WETH, USDC], [3000]);
  assert.notEqual(keccak256(other), ALLOWED_WETH_USDC);
  assert.notEqual(keccak256(other), ALLOWED_USDC_WETH);
});

test('a two-hop route hashes differently from either single-hop allowlisted path', () => {
  const twoHop = encodePath([WETH, USDC, WETH], [500, 500]);
  assert.equal(twoHop.length, 2 + 66 * 2);
  assert.notEqual(keccak256(twoHop), ALLOWED_WETH_USDC);
  assert.notEqual(keccak256(twoHop), ALLOWED_USDC_WETH);
});
