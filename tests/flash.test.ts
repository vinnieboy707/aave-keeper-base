// PURPOSE: Test file that checks flash.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keccak256, zeroAddress } from 'viem';
import {
  activeSwapPathLabels,
  decodePathEnds,
  encodePath,
  PathAllowlist,
  pathHash,
  selectWeethPoolPath,
  SWAP_PATHS,
  swapPathFor,
  WEETH_ALLOWED_POOL_LABEL,
  WEETH_DEEPER_POOL_LABEL,
} from '../src/flash.js';
import { readSpec } from '../src/spec.js';
import type { KeeperClient } from '../src/chain.js';
import { realClient, testConfig, withOverrides } from './helpers/chain-double.js';

const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as const;
const WETH = '0x4200000000000000000000000000000000000006' as const;
const cbBTC = '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf' as const;

/** The two `allowedPath` keys the owner set on v2, read from Base on 2026-12-10. */
const ALLOWED_WETH_USDC = '0x6a8ef389f23d2aced2c20a694ef03b44f647041e5a8f063816a72f35c4ac0c4c' as const;
const ALLOWED_USDC_WETH = '0x9038365004cf431a1e77cd9c36a62fb2d056fa3d0c19b94a047c082cc3b21d4d' as const;
const FACTORY = '0x33128a8fC17869897dcE68Ed026d694621f6FDfD' as const;
const POOL_500 = '0x0000000000000000000000000000000000000500' as const;

const cfg = testConfig({
  swapFactory: FACTORY,
  weth: WETH,
  swapFeeTiers: [100, 500, 3000, 10000],
});

/**
 * A factory whose only liquid pool is the 0.05% tier, which is the route the
 * owner allowed. Every other tier answers the zero address, as a real factory
 * does for a pool that was never created.
 */
function fakeClient(): KeeperClient {
  return withOverrides(realClient(), {
    getBlockNumber: async () => 100n,
    readContract: async (args: { functionName: string; args?: readonly unknown[] }) => {
      if (args.functionName === 'getPool') {
        const fee = Number(args.args?.[2]);
        return fee === 500 ? POOL_500 : zeroAddress;
      }
      if (args.functionName === 'liquidity') return 10n ** 18n;
      throw new Error(`unscripted call ${args.functionName}`);
    },
  });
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

const SCAN: readonly [string, string, string][] = [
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

test('each of the 12 scan paths hashes to its recorded key', () => {
  assert.equal(SCAN.length, 12);
  for (const [label, bytes, hash] of SCAN) {
    assert.equal(pathHash(bytes as `0x${string}`), hash, label);
  }
});

test('each scan path decodes to its two ends and its fee', () => {
  for (const [label, bytes] of SCAN) {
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
  // v4 allows sixteen, both WETH/USDC directions included: the owner allowed
  // each one on 2026-12-12, and the spec carries the event that did it. The
  // deeper weETH/WETH 0.05% row is the seventeenth and is not allowed yet.
  assert.equal(live.length, 16);
  assert.equal(refused.length, 1);
  assert.equal(refused[0]?.label, WEETH_DEEPER_POOL_LABEL);
  assert.match(String((refused[0] as { mainnet?: unknown }).mainnet), /not allowed at mainnet block 26,666,174/);
  // And the keeper's list is the spec's list. Both are now written: seventeen
  // rows, two WETH/USDC rows, fourteen scan rows and the deeper weETH/WETH row.
  // The counts must match in both ways, so a path added to one and not the other
  // fails here rather than at a live send.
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
  return withOverrides(realClient(), {
    readContract: async (args: { functionName: string; args?: readonly unknown[] }) => {
      assert.equal(args.functionName, 'allowedPath');
      const hash = String(args.args?.[0]);
      onCall?.(hash);
      return allowedHashes.includes(hash);
    },
  });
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
    withOverrides(realClient(), {
      readContract: async () => {
        throw new Error('rpc down');
      },
    }),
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

/**
 * The weETH/WETH 0.05% selector rule measured at block 26,666,174
 * (docs/profit/weeth-pool-selector-2026-12-19.md).
 *
 * Source: https://ethereum-rpc.publicnode.com, read 2026-12-19 10:22:11 to
 * 10:23:22 PST (18:22:11 to 18:23:22 UTC); the second provider
 * https://eth.drpc.org matched both target accounts' 6 round trips (12 quote
 * calls) and the pool state, prices, contract and allowlist reads (0
 * mismatches). Net is USD after the 5% bonus floor, 30 bps slippage, one-way
 * swap fee, 0 bps flash fee and gas $0.306799; the floor is gas + $0.01 =
 * $0.316799. Nets in the fixture are rounded to 2 decimals.
 */
interface WeethPoolRow {
  account: string;
  health: number;
  net001Usd: number;
  net005SameSizeUsd: number;
  net005SizedUsd: number;
  fee001Bps: number;
  fee005SizedBps: number;
}

type WeethPoolChoice = '0.01%' | '0.05%';

const WEETH_POOL_FLOOR_USD = 0.3067989088757382 + 0.01;

/** The four weETH-only accounts where the deeper pool loses net at block 26,666,174. */
const WEETH_DEEPER_LOSERS: readonly string[] = [
  '0xb9ab2491935fba03920cd66c206aa98a25c501f2',
  '0x525fa73b7ae1d048aeeb339fab32f5e6f79e47f2',
  '0xba482cae263659b3226c919b9229a27c76217d7d',
  '0xe264b8fc58aede758399adb3859418bc598cf8ee',
];

const WEETH_POOL_ROWS: readonly WeethPoolRow[] = [
  { account: '0xe83f596297dc4ebbd97e7e17843716103cddbdf6', health: 1.000769, net001Usd: 55315.87, net005SameSizeUsd: 55872.29, net005SizedUsd: 77899.92, fee001Bps: 16.16, fee005SizedBps: 14.59 },
  { account: '0x47f6604c7e2a5ae066b9272dfd693dac5ca65292', health: 1.000771, net001Usd: 39727.15, net005SameSizeUsd: 39903.07, net005SizedUsd: 39903.07, fee001Bps: 11.78, fee005SizedBps: 9.85 },
  { account: '0x6ddb8eac7ad4f906d6de85a2faa9018eeeb9cadc', health: 1.00081, net001Usd: 35421.10, net005SameSizeUsd: 35523.63, net005SizedUsd: 35523.63, fee001Bps: 10.58, fee005SizedBps: 9.315 },
  { account: '0x25d84ad48ec789cf91b2d0b288cdbbd1a9819191', health: 1.000831, net001Usd: 40217.48, net005SameSizeUsd: 40402.09, net005SizedUsd: 40402.09, fee001Bps: 11.91, fee005SizedBps: 9.91 },
  { account: '0x35cc2deae6c2f9f36ab9c3715e86c1733f5d8804', health: 1.000834, net001Usd: 38714.81, net005SameSizeUsd: 38872.38, net005SizedUsd: 38872.38, fee001Bps: 11.5, fee005SizedBps: 9.725 },
  { account: '0xafbf278e06d2269aba2a4898afbab2ecb2584924', health: 1.000838, net001Usd: 28955.85, net005SameSizeUsd: 28974.99, net005SizedUsd: 28974.99, fee001Bps: 8.8, fee005SizedBps: 8.51 },
  { account: '0x4998ff53c34e25495c21652be7ce63b0e40b0995', health: 1.00084, net001Usd: 36910.89, net005SameSizeUsd: 37037.70, net005SizedUsd: 37037.70, fee001Bps: 11, fee005SizedBps: 9.5 },
  { account: '0xd37505ca07d60a1d0e7a129efb245bb693034e89', health: 1.000877, net001Usd: 42850.67, net005SameSizeUsd: 43088.09, net005SizedUsd: 43088.09, fee001Bps: 12.65, fee005SizedBps: 10.24 },
  { account: '0x1b5799899fce13c8ea3e22f1d825dbd22f3f7881', health: 1.000912, net001Usd: 55315.87, net005SameSizeUsd: 55872.29, net005SizedUsd: 86849.50, fee001Bps: 16.16, fee005SizedBps: 15.71 },
  { account: '0xb9ab2491935fba03920cd66c206aa98a25c501f2', health: 1.00121, net001Usd: 5408.89, net005SameSizeUsd: 5369.89, net005SizedUsd: 5369.89, fee001Bps: 2.435, fee005SizedBps: 5.645 },
  { account: '0x1a557354c5b8d7df38ea914209e416dc7065b158', health: 1.001359, net001Usd: 41888.22, net005SameSizeUsd: 42105.73, net005SizedUsd: 42105.73, fee001Bps: 12.38, fee005SizedBps: 10.12 },
  { account: '0xe264b8fc58aede758399adb3859418bc598cf8ee', health: 1.001438, net001Usd: 17921.17, net005SameSizeUsd: 17866.01, net005SizedUsd: 17866.01, fee001Bps: 5.795, fee005SizedBps: 7.155 },
  { account: '0x525fa73b7ae1d048aeeb339fab32f5e6f79e47f2', health: 1.001564, net001Usd: 5632.96, net005SameSizeUsd: 5592.77, net005SizedUsd: 5592.77, fee001Bps: 2.495, fee005SizedBps: 5.67 },
  { account: '0xba482cae263659b3226c919b9229a27c76217d7d', health: 1.002022, net001Usd: 6856.23, net005SameSizeUsd: 6809.98, net005SizedUsd: 6809.98, fee001Bps: 2.82, fee005SizedBps: 5.82 },
  { account: '0xaaf5feaa9e5694b2b293e67558e2da8ea4b1fb13', health: 1.011426, net001Usd: 78779.04, net005SameSizeUsd: 80268.53, net005SizedUsd: 86849.50, fee001Bps: 22.91, fee005SizedBps: 15.71 },
  { account: '0x2de2ee9153e603a5ca98d6fbfde23e00a44a4a12', health: 1.014079, net001Usd: 78779.04, net005SameSizeUsd: 80268.53, net005SizedUsd: 86849.50, fee001Bps: 22.91, fee005SizedBps: 15.71 },
  { account: '0xbc812f5b591decb7289ca6d6dd569977bceea9e7', health: 1.015107, net001Usd: 55315.87, net005SameSizeUsd: 55872.29, net005SizedUsd: 86849.50, fee001Bps: 16.16, fee005SizedBps: 15.71 },
  { account: '0xca686974913389d42f3c5f61010503daccdb487a', health: 1.018787, net001Usd: 78779.04, net005SameSizeUsd: 80268.53, net005SizedUsd: 86849.50, fee001Bps: 22.91, fee005SizedBps: 15.71 },
  { account: '0xee2826453a4fd5afeb7ceffeef3ffa2320081268', health: 1.019912, net001Usd: 55315.87, net005SameSizeUsd: 55872.29, net005SizedUsd: 86849.50, fee001Bps: 16.16, fee005SizedBps: 15.71 },
];

/**
 * The selector rule: the deeper pool may be used only when its quoted net at
 * the 0.05%-pool first-call size is strictly higher than the net through the
 * allowlisted 0.01% pool and clears the floor. A missing quote or a net that
 * ties or loses stays on the allowlisted 0.01% pool.
 */
function selectWeethPool(row: WeethPoolRow | undefined, floorUsd: number): WeethPoolChoice {
  if (row === undefined) return '0.01%';
  if (!Number.isFinite(row.net001Usd) || !Number.isFinite(row.net005SizedUsd)) return '0.01%';
  if (row.net005SizedUsd < floorUsd) return '0.01%';
  if (row.net005SizedUsd <= row.net001Usd) return '0.01%';
  return '0.05%';
}

/** Accounts where the deeper pool loses net AND the rule picked it anyway. */
function deeperOnLosingAccounts(
  select: (row: WeethPoolRow | undefined, floorUsd: number) => WeethPoolChoice,
  rows: readonly WeethPoolRow[] = WEETH_POOL_ROWS,
  floorUsd: number = WEETH_POOL_FLOOR_USD,
): string[] {
  return rows
    .filter((row) => row.net005SizedUsd < row.net001Usd)
    .filter((row) => select(row, floorUsd) === '0.05%')
    .map((row) => row.account);
}

test('the weETH selector never picks the deeper pool on an account where it loses net', () => {
  const losing = WEETH_POOL_ROWS.filter((row) => row.net005SizedUsd < row.net001Usd).map((row) => row.account);
  assert.deepEqual([...losing].sort(), [...WEETH_DEEPER_LOSERS].sort(), 'the fixture must hold the four losing accounts');
  for (const row of WEETH_POOL_ROWS) {
    if (row.net005SizedUsd < row.net001Usd) {
      assert.equal(selectWeethPool(row, WEETH_POOL_FLOOR_USD), '0.01%', `${row.account} loses net on the deeper pool`);
    }
  }
  assert.deepEqual(deeperOnLosingAccounts(selectWeethPool), []);
});

test('a rule that always picks the deeper pool fails on the four losing accounts', () => {
  const alwaysDeeper = (): WeethPoolChoice => '0.05%';
  assert.deepEqual(
    [...deeperOnLosingAccounts(alwaysDeeper)].sort(),
    [...WEETH_DEEPER_LOSERS].sort(),
    'the guard must list the four accounts the deeper pool loses net on',
  );
});

test('the weETH selector picks the deeper pool on the two nearest weETH accounts and every winner', () => {
  const winners = WEETH_POOL_ROWS.filter((row) => row.net005SizedUsd > row.net001Usd);
  assert.equal(winners.length, 15);
  for (const row of winners) {
    assert.equal(selectWeethPool(row, WEETH_POOL_FLOOR_USD), '0.05%', `${row.account} gains net on the deeper pool`);
  }
  const targets = ['0xe83f596297dc4ebbd97e7e17843716103cddbdf6', '0x47f6604c7e2a5ae066b9272dfd693dac5ca65292'];
  for (const account of targets) {
    const row = WEETH_POOL_ROWS.find((entry) => entry.account === account);
    assert.ok(row !== undefined, `${account} must be in the measurement`);
    assert.equal(selectWeethPool(row, WEETH_POOL_FLOOR_USD), '0.05%');
  }
});

test('the weETH selector stays on the allowlisted pool on a tie, below the floor or a missing quote', () => {
  const winner = WEETH_POOL_ROWS.find((row) => row.account === '0xafbf278e06d2269aba2a4898afbab2ecb2584924');
  assert.ok(winner !== undefined);
  assert.equal(selectWeethPool({ ...winner, net005SizedUsd: winner.net001Usd }, WEETH_POOL_FLOOR_USD), '0.01%');
  assert.equal(selectWeethPool({ ...winner, net005SizedUsd: Number.NaN }, WEETH_POOL_FLOOR_USD), '0.01%');
  assert.equal(selectWeethPool(undefined, WEETH_POOL_FLOOR_USD), '0.01%');
  const floorRow: WeethPoolRow = { ...winner, net001Usd: 0.1, net005SizedUsd: WEETH_POOL_FLOOR_USD };
  assert.equal(selectWeethPool(floorRow, WEETH_POOL_FLOOR_USD), '0.05%');
  assert.equal(selectWeethPool({ ...floorRow, net005SizedUsd: WEETH_POOL_FLOOR_USD - 1e-9 }, WEETH_POOL_FLOOR_USD), '0.01%');
});

test('the weETH selector does not apply to the nearest accounts that do not hold weETH', () => {
  for (const account of ['0x19647b0e6f6e3776378dac18047148d324472e02', '0x08fc17a6a79c74cc6b59868fc503f4f228454e8f']) {
    assert.equal(WEETH_POOL_ROWS.some((row) => row.account === account), false, `${account} holds wstETH, not weETH`);
  }
});

/** The two weETH/WETH paths as the keeper carries them, Base token addresses. */
const WEETH_BASE = '0x04C0599Ae5A44757c0af6F9eC3b93da8976c150A' as const;
const WEETH_ALLOWED_PATH = {
  label: WEETH_ALLOWED_POOL_LABEL,
  bytes: encodePath([WEETH_BASE, WETH], [100]),
  hash: pathHash(encodePath([WEETH_BASE, WETH], [100])),
  tokenIn: WEETH_BASE,
  tokenOut: WETH,
  fee: 100,
};
const WEETH_DEEPER_PATH = {
  label: WEETH_DEEPER_POOL_LABEL,
  bytes: encodePath([WEETH_BASE, WETH], [500]),
  hash: pathHash(encodePath([WEETH_BASE, WETH], [500])),
  tokenIn: WEETH_BASE,
  tokenOut: WETH,
  fee: 500,
};

/** Fake chain reads: allowedPath answers for the hashes in `allowedHashes` only. */
function weethAllowlist(
  allowedHashes: readonly string[],
  deeperPoolEnabled: boolean,
  onCall?: (hash: string) => void,
): PathAllowlist {
  const client = allowlistClient(allowedHashes, onCall);
  return PathAllowlist.fromList(client, V2, [WEETH_ALLOWED_PATH, WEETH_DEEPER_PATH], { deeperPoolEnabled });
}

test('the per-account selector picks the allowlisted pool for a losing account and the deeper pool for a gaining one', async () => {
  const seen: string[] = [];
  const list = weethAllowlist([WEETH_ALLOWED_PATH.hash, WEETH_DEEPER_PATH.hash], true, (hash) => seen.push(hash));
  const loaded = await list.load();
  assert.equal(loaded.allowed, 2, 'both weETH/WETH paths are allowed by the fake chain');
  assert.deepEqual(seen.sort(), [WEETH_ALLOWED_PATH.hash, WEETH_DEEPER_PATH.hash].sort());
  // Plain resolve stays on the allowlisted 0.01% path even with the flag on.
  assert.equal(list.resolve(WEETH_BASE, WETH)?.label, WEETH_ALLOWED_POOL_LABEL);

  // The losing account from docs/profit/weeth-pool-selector-2026-12-19.md at
  // block 26,666,174: deeper net $5,369.89 is below the allowlisted $5,408.89.
  const losing = '0xb9ab2491935fba03920cd66c206aa98a25c501f2' as const;
  const lost = list.chooseForAccount({
    account: losing,
    tokenIn: WEETH_BASE,
    tokenOut: WETH,
    allowlistedNetUsd: 5408.89,
    deeperNetUsd: 5369.89,
    floorUsd: WEETH_POOL_FLOOR_USD,
  });
  assert.equal(lost.choice, '0.01%', 'a losing account stays on the allowlisted 0.01% pool');
  assert.equal(lost.path?.label, WEETH_ALLOWED_POOL_LABEL);
  assert.equal(lost.refusedDeeper, undefined);

  // The nearest gaining account: deeper net $77,899.92 beats the allowlisted $55,315.87.
  const gaining = '0xe83f596297dc4ebbd97e7e17843716103cddbdf6' as const;
  const won = list.chooseForAccount({
    account: gaining,
    tokenIn: WEETH_BASE,
    tokenOut: WETH,
    allowlistedNetUsd: 55315.87,
    deeperNetUsd: 77899.92,
    floorUsd: WEETH_POOL_FLOOR_USD,
  });
  assert.equal(won.choice, '0.05%', 'a gaining account picks the deeper 0.05% pool');
  assert.equal(won.path?.label, WEETH_DEEPER_POOL_LABEL);

  // With the flag off the deeper pool is never picked, even for the gaining account.
  const off = weethAllowlist([WEETH_ALLOWED_PATH.hash, WEETH_DEEPER_PATH.hash], false);
  await off.load();
  const offChoice = off.chooseForAccount({
    account: gaining,
    tokenIn: WEETH_BASE,
    tokenOut: WETH,
    allowlistedNetUsd: 55315.87,
    deeperNetUsd: 77899.92,
    floorUsd: WEETH_POOL_FLOOR_USD,
  });
  assert.equal(offChoice.choice, '0.01%');
  assert.equal(offChoice.path?.label, WEETH_ALLOWED_POOL_LABEL);
  assert.equal(off.deeperPoolFlag, false);
  assert.equal(activeSwapPathLabels({ deeperPoolEnabled: false }).some((row) => row.label === WEETH_DEEPER_POOL_LABEL), false);
  assert.equal(activeSwapPathLabels({ deeperPoolEnabled: true }).some((row) => row.label === WEETH_DEEPER_POOL_LABEL), true);
});

test('the per-account selector refuses the deeper path when the chain does not allow it', async () => {
  const seen: string[] = [];
  const list = weethAllowlist([WEETH_ALLOWED_PATH.hash], true, (hash) => seen.push(hash));
  const loaded = await list.load();
  assert.equal(loaded.allowed, 1, 'the fake chain allows only the 0.01% path');
  assert.deepEqual(loaded.refused.map((path) => path.label), [WEETH_DEEPER_POOL_LABEL]);
  assert.equal(seen.includes(WEETH_DEEPER_PATH.hash), true, 'the deeper hash was read on chain');
  assert.equal(list.resolveDeeper(WEETH_BASE, WETH), undefined, 'the deeper path is not loaded as allowed');

  const gaining = '0xe83f596297dc4ebbd97e7e17843716103cddbdf6' as const;
  const choice = list.chooseForAccount({
    account: gaining,
    tokenIn: WEETH_BASE,
    tokenOut: WETH,
    allowlistedNetUsd: 55315.87,
    deeperNetUsd: 77899.92,
    floorUsd: WEETH_POOL_FLOOR_USD,
  });
  assert.equal(choice.choice, '0.01%', 'the unallowed deeper path is never selected');
  assert.equal(choice.path?.label, WEETH_ALLOWED_POOL_LABEL);
  assert.match(choice.refusedDeeper ?? '', /deeper swap path weETH → WETH, 0\.05% is not allowed on chain/);
  assert.match(choice.refusedDeeper ?? '', /refused/);
});

test('the exported selector rule stays on 0.01% for a tie, below the floor or a missing net', () => {
  assert.equal(selectWeethPoolPath({ allowlistedNetUsd: 100, deeperNetUsd: 100, floorUsd: 1 }).choice, '0.01%');
  assert.equal(selectWeethPoolPath({ allowlistedNetUsd: 100, deeperNetUsd: 99.99, floorUsd: 1 }).choice, '0.01%');
  assert.equal(selectWeethPoolPath({ allowlistedNetUsd: 0.1, deeperNetUsd: 0.5, floorUsd: 1 }).choice, '0.01%');
  assert.equal(selectWeethPoolPath({ allowlistedNetUsd: 0.1, deeperNetUsd: Number.NaN, floorUsd: 1 }).choice, '0.01%');
  assert.equal(selectWeethPoolPath({ allowlistedNetUsd: 100, deeperNetUsd: 101, floorUsd: 1 }).choice, '0.05%');
});
