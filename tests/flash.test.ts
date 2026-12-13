import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keccak256, zeroAddress } from 'viem';
import { decodePathEnds, encodePath, PathAllowlist, pathHash, SWAP_PATHS, swapPathFor } from '../src/flash.js';
import { readSpec } from '../src/spec.js';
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

/**
 * The twelve paths the scan of Base block 68,567,132 put forward for the
 * allowlist. Bytes and key were both read from the chain, so this table is the
 * fixed point the encoder is checked against: if `encodePath` ever changes, the
 * hash stops matching and this test says so before the owner allows anything.
 */
const V2 = '0x931aD295eB52c2FBA8d54119849B07A2BC01E083' as const;

const PLANNED: readonly [string, string, string][] = [
  ['cbETH -> WETH 0.01%', '0x2ae3f1ec7f1f5012cfeab0185bfc7aa3cf0dec220000644200000000000000000000000000000000000006', '0xe421e1f564e67583b2ae6baa2bb9c3d95c02d81ceebaf88003f40c1c828420b5'],
  ['cbETH -> WETH 0.05%', '0x2ae3f1ec7f1f5012cfeab0185bfc7aa3cf0dec220001f44200000000000000000000000000000000000006', '0x719ae1f582e344f37f3bc3d36ca7390e5d4ba43ee7e8c20741f87d4dac3a26c8'],
  ['USDbC -> WETH 0.05%', '0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca0001f44200000000000000000000000000000000000006', '0x9d22cd4d37f19a7f688a16a24db25b44e872236de074f470e987fddaf1ca8f02'],
  ['wstETH -> WETH 0.01%', '0xc1cba3fcea344f92d9239c08c0568f6f2f0ee4520000644200000000000000000000000000000000000006', '0xf184291e835b993c3ea75f30e4492584a0a56cd4ba93f34b8e55ce7aea7e9d40'],
  ['weETH -> WETH 0.01%', '0x04c0599ae5a44757c0af6f9ec3b93da8976c150a0000644200000000000000000000000000000000000006', '0x4d572479588f352d933ade147839ec372925a789caf9f98244422a5c2aa543c8'],
  ['cbBTC -> WETH 0.05%', '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf0001f44200000000000000000000000000000000000006', '0xb08067bb0623bc8adc47590cf8c52ae3b73a522fdd64c1bccd53e012eff15dc9'],
  ['cbBTC -> WETH 0.3%', '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf000bb84200000000000000000000000000000000000006', '0xfd390cd15ceb89ea7328fa8959afd6168297df1762913fb908566ecdb5223270'],
  ['cbBTC -> WETH 1%', '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf0027104200000000000000000000000000000000000006', '0x3af653323fba4ea3417bccded7c04eddf2cc2594b73c19463db92b219b091e92'],
  ['cbBTC -> USDC 0.05%', '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf0001f4833589fcd6edb6e08f4c7c32d4f71b54bda02913', '0x6b3ef0a19baaa87bd17512d4db1863ee90a249a389a99a2de4e8d9a143d82b36'],
  ['cbBTC -> USDC 0.3%', '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf000bb8833589fcd6edb6e08f4c7c32d4f71b54bda02913', '0xe446a273ba45ccf679dcc3273b199006699ee2dfd4735018c30b98218aea9f44'],
  ['EURC -> USDC 0.05%', '0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb420001f4833589fcd6edb6e08f4c7c32d4f71b54bda02913', '0x13fc78c7b5f5bdb5bdb0162b92847c27f29818f92b138ea976c034d43abe0c79'],
  ['AAVE -> WETH 0.3%', '0x63706e401c06ac8513145b7687a14804d17f814b000bb84200000000000000000000000000000000000006', '0x6cb76a9cf6fcbd9a2314ab994beb518798ed4e395640431c9fd126cd4d531f5b'],
] as const;

test('each of the 12 planned paths hashes to its recorded key', () => {
  assert.equal(PLANNED.length, 12);
  for (const [label, bytes, hash] of PLANNED) {
    assert.equal(pathHash(bytes as `0x${string}`), hash, label);
  }
});

test('each planned path decodes to its two ends and its fee', () => {
  for (const [label, bytes] of PLANNED) {
    const ends = decodePathEnds(bytes as `0x${string}`);
    assert.ok(ends !== undefined, label);
    // A one-hop path is 43 bytes, so 88 characters with the 0x, and the decode
    // re-encodes to the same bytes.
    assert.equal(bytes.length, 88, label);
    assert.equal(
      encodePath([ends.tokenIn, ends.tokenOut], [ends.fee]).toLowerCase(),
      bytes.toLowerCase(),
      label,
    );
    assert.ok([100, 500, 3000, 10000].includes(ends.fee), label);
  }
  assert.equal(decodePathEnds('0x1234'), undefined);
});

/**
 * The two-hop tBTC exits. tBTC has no deep pool against WETH or USDC, so the exit
 * is tBTC -> cbBTC -> WETH or USDC: 66 bytes, which SwapRouter02 takes as a
 * multi-hop path. Measured on Base at block 68,572,581.
 */
const TWO_HOP: readonly [string, string, string][] = [
  [
    'tBTC -> cbBTC 0.01% -> USDC 0.05%',
    '0x236aa50979d5f3de3bd1eeb40e81137f22ab794b000064cbb7c0000ab88b473b1f5afd9ef808440eed33bf0001f4833589fcd6edb6e08f4c7c32d4f71b54bda02913',
    '0xe4129447d63feae881d6f4e95b909a33ce6582f9f3799bba4db6bd108df5101d',
  ],
  [
    'tBTC -> cbBTC 0.01% -> WETH 0.05%',
    '0x236aa50979d5f3de3bd1eeb40e81137f22ab794b000064cbb7c0000ab88b473b1f5afd9ef808440eed33bf0001f44200000000000000000000000000000000000006',
    '0xb115d7f87836897322d2f2c57b9859c2223f152a321e5d7a4bccd32e1a024613',
  ],
] as const;

test('each two-hop tBTC path hashes to its recorded key and decodes to tBTC', () => {
  assert.equal(TWO_HOP.length, 2);
  for (const [label, bytes, hash] of TWO_HOP) {
    assert.equal(pathHash(bytes as `0x${string}`), hash, label);
    const ends = decodePathEnds(bytes as `0x${string}`);
    assert.ok(ends !== undefined, label);
    // 20 + 3 + 20 + 3 + 20 bytes: the shape SwapRouter02 reads as two hops.
    assert.equal(bytes.length, 2 + 132, label);
    assert.equal(ends.tokenIn.toLowerCase(), '0x236aa50979d5f3de3bd1eeb40e81137f22ab794b', label);
    assert.ok(
      ['0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', '0x4200000000000000000000000000000000000006'].includes(
        ends.tokenOut.toLowerCase(),
      ),
      label,
    );
    assert.equal(ends.fee, 100, label);
  }
  // And the runtime table carries exactly these two rows, built by encodePath.
  const runtime = SWAP_PATHS.filter((path) => path.label.startsWith('tBTC'));
  assert.equal(runtime.length, 2);
  assert.deepEqual(
    runtime.map((path) => path.bytes.toLowerCase()).sort(),
    TWO_HOP.map(([, bytes]) => bytes.toLowerCase()).sort(),
  );
});

test('the paths the keeper can use are exactly the paths in the spec', () => {
  const { spec } = readSpec();
  const live = spec.swapPaths.filter((row) => row.allowed === true);
  const refused = spec.swapPaths.filter((row) => row.allowed === false);
  // v3 allows the fourteen scan rows and neither WETH/USDC direction: a deployment
  // starts with no path allowed, and the two allows v2 carried do not come with it.
  assert.deepEqual(refused.map((row) => row.hash).sort(), [ALLOWED_USDC_WETH, ALLOWED_WETH_USDC].sort());
  assert.equal(live.length, 14);
  // And the keeper's list is the spec's list. Both are now written: sixteen rows,
  // two WETH/USDC rows and fourteen scan rows. The counts must match in both ways, so
  // a path added to one and not the other fails here rather than at a live send.
  assert.equal(
    SWAP_PATHS.length,
    spec.swapPaths.length,
    `the spec names ${spec.swapPaths.length} paths, the keeper carries ${SWAP_PATHS.length}`,
  );
  for (const row of spec.swapPaths) {
    const path = SWAP_PATHS.find((entry) => entry.hash === row.hash);
    assert.ok(path !== undefined, `the spec names a path the keeper does not carry: ${row.label}`);
    assert.equal(path.label, row.label);
    assert.equal(path.bytes.toLowerCase(), row.bytes.toLowerCase(), row.label);
    assert.equal(pathHash(row.bytes as `0x${string}`), row.hash, row.label);
  }
  if (spec.swapPaths.length === SWAP_PATHS.length) {
    // Same length means same order: the spec is the record, the code follows it.
    for (let i = 0; i < spec.swapPaths.length; i += 1) {
      assert.equal(SWAP_PATHS[i]!.hash, spec.swapPaths[i]!.hash, `row ${i} is out of order`);
    }
  }
});

/** A client that answers `allowedPath` from a set of hashes and nothing else. */
function allowlistClient(allowedHashes: readonly string[], onCall?: (hash: string) => void): KeeperClient {
  return {
    readContract: async (args: { functionName: string; args?: readonly unknown[] }) => {
      assert.equal(args.functionName, 'allowedPath');
      const hash = String(args.args?.[0]);
      onCall?.(hash);
      return allowedHashes.includes(hash);
    },
  } as unknown as KeeperClient;
}

test('PathAllowlist.load keeps only the paths the contract allows', async () => {
  const allowed = {
    label: 'WETH -> USDC 0.05%',
    bytes: encodePath([WETH, USDC], [500]),
    hash: ALLOWED_WETH_USDC,
  };
  const refused = {
    label: 'USDC -> WETH 0.05%',
    bytes: encodePath([USDC, WETH], [500]),
    hash: ALLOWED_USDC_WETH,
  };
  const seen: string[] = [];
  const list = new PathAllowlist(
    allowlistClient([allowed.hash], (hash) => seen.push(hash)),
    V2,
    [
      { ...allowed, tokenIn: WETH, tokenOut: USDC, fee: 500 },
      { ...refused, tokenIn: USDC, tokenOut: WETH, fee: 500 },
    ],
  );
  const result = await list.load();
  assert.equal(result.allowed, 1);
  assert.deepEqual(
    result.refused.map((path) => path.label),
    ['USDC -> WETH 0.05%'],
  );
  // Both hashes were asked for: a path is refused by reading, not by omission.
  assert.equal(seen.length, 2);
  assert.ok(list.resolve(WETH, USDC) !== undefined);
  assert.equal(list.resolve(USDC, WETH), undefined);
});

test('a refused path is never built, even though a pool for it exists', async () => {
  const allowed = encodePath([WETH, USDC], [500]);
  const list = new PathAllowlist(allowlistClient([pathHash(allowed)]), V2, [
    { label: 'WETH -> USDC 0.05%', bytes: allowed, hash: pathHash(allowed), tokenIn: WETH, tokenOut: USDC, fee: 500 },
  ]);
  await list.load();

  assert.equal((await swapPathFor(fakeClient(), cfg, WETH, USDC, list)).toLowerCase(), allowed.toLowerCase());
  // The fake factory answers for every pair, so a fallback would succeed here.
  // The allowlist wins: no listed path means no path.
  await assert.rejects(
    () => swapPathFor(fakeClient(), cfg, USDC, WETH, list),
    /no allowed swap path .*PathNotAllowed/,
  );
});

test('loading the allowlist against an unreachable contract fails loudly', async () => {
  const list = new PathAllowlist(
    {
      readContract: async () => {
        throw new Error('rpc down');
      },
    } as unknown as KeeperClient,
    V2,
    [
      {
        label: 'WETH -> USDC 0.05%',
        bytes: encodePath([WETH, USDC], [500]),
        hash: ALLOWED_WETH_USDC,
        tokenIn: WETH,
        tokenOut: USDC,
        fee: 500,
      },
    ],
  );
  // A failed load must not look like "nothing allowed": the keeper would run blind.
  await assert.rejects(() => list.load(), /rpc down/);
});
