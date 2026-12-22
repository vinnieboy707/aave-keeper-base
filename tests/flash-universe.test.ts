import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Address } from 'viem';
import {
  chooseProvider,
  deserializeUniverse,
  distinctAssets,
  loadUniverse,
  offersForAsset,
  rankProviders,
  saveUniverse,
  serializeUniverse,
  summariseUniverse,
  totalOffers,
  universeDigest,
  type FlashProvider,
  type FlashUniverse,
} from '../src/flash-universe.js';

const WETH = '0x4200000000000000000000000000000000000006' as Address;
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as Address;
const GWEI = 1_000_000_000n;

function provider(overrides: Partial<FlashProvider> & Pick<FlashProvider, 'name' | 'feeBps'>): FlashProvider {
  return {
    kind: 'balancer-v2',
    address: '0xBA12222222228d8Ba445958a75a0704d566BF2C8' as Address,
    proof: { call: 'getFlashLoanFeePercentage()', result: '0 bps' },
    assets: [{ address: USDC, symbol: 'USDC', decimals: 6, availableWei: 1_000_000_000_000n }],
    ...overrides,
  };
}

function universe(providers: FlashProvider[]): FlashUniverse {
  return { version: 1, chainId: 8453, block: 1, discoveredAt: '2026-12-07T00:00:00.000Z', providers, excluded: [] };
}

test('a universe round-trips through JSON without losing a wei', () => {
  const original = universe([provider({ name: 'Balancer V2 Vault', feeBps: 0 })]);
  const text = JSON.stringify(serializeUniverse(original));
  const restored = deserializeUniverse(JSON.parse(text));
  assert.deepEqual(restored, original);
  assert.equal(typeof restored.providers[0]?.assets[0]?.availableWei, 'bigint');
});

test('a corrupted size is refused rather than read as zero', () => {
  const stored = serializeUniverse(universe([provider({ name: 'A', feeBps: 0 })]));
  stored.providers[0]!.assets[0]!.availableWei = '12.5';
  assert.throws(() => deserializeUniverse(stored), /non-integer size/);
});

test('an unsupported version is refused', () => {
  assert.throws(() => deserializeUniverse({ version: 2, providers: [] }), /unsupported/);
});

test('save and load round-trip on disk', () => {
  const dir = mkdtempSync(join(tmpdir(), 'universe-'));
  try {
    const file = join(dir, 'universe.json');
    const original = universe([provider({ name: 'Morpho Blue', feeBps: 0 })]);
    saveUniverse(original, file);
    assert.match(readFileSync(file, 'utf8'), /"availableWei": "1000000000000"/);
    assert.deepEqual(loadUniverse(file), original);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a missing universe says how to make one', () => {
  assert.throws(() => loadUniverse('/nonexistent/universe.json'), /npm run universe/);
});

test('providers are ranked by fee, then by size', () => {
  const u = universe([
    provider({ name: 'Aave V3 Pool', feeBps: 5, kind: 'aave-v3' }),
    provider({ name: 'Balancer V2 Vault', feeBps: 0 }),
    provider({
      name: 'Morpho Blue',
      feeBps: 0,
      kind: 'morpho-blue',
      assets: [{ address: USDC, symbol: 'USDC', decimals: 6, availableWei: 5_000_000_000_000n }],
    }),
  ]);
  const { candidates } = rankProviders(u, { asset: USDC, amountWei: 1_000n });
  assert.deepEqual(
    candidates.map((candidate) => candidate.provider.name),
    ['Morpho Blue', 'Balancer V2 Vault', 'Aave V3 Pool'],
  );
});

test('zero-fee lenders rank above every fee-charging lender across all families', () => {
  const u = universe([
    provider({ name: 'Aave V3 Pool', feeBps: 5, kind: 'aave-v3' }),
    provider({ name: 'Balancer V2 Vault', feeBps: 0, kind: 'balancer-v2' }),
    provider({ name: 'Morpho Blue', feeBps: 0, kind: 'morpho-blue' }),
    provider({ name: 'Euler V2', feeBps: 0, kind: 'euler-v2' }),
    provider({ name: 'Spark', feeBps: 5, kind: 'spark' }),
    provider({ name: 'Compound V3', feeBps: 0, kind: 'compound-v3' }),
    provider({ name: 'Uniswap V3 pool', feeBps: 5, kind: 'uniswap-v3' }),
    provider({ name: 'Uniswap V2 pair', feeBps: 30, kind: 'uniswap-v2' }),
    provider({ name: 'DssFlash', feeBps: 0, kind: 'dss-flash' }),
  ]);
  const { candidates } = rankProviders(u, { asset: USDC, amountWei: 1_000n });
  const zeroFee = candidates.filter((candidate) => candidate.feeBps === 0);
  const feeCharging = candidates.filter((candidate) => candidate.feeBps > 0);
  assert.equal(zeroFee.length, 5);
  assert.equal(feeCharging.length, 4);
  const lastZero = candidates.findIndex((candidate) => candidate.feeBps === 0);
  const firstCharging = candidates.findIndex((candidate) => candidate.feeBps > 0);
  assert.ok(lastZero < firstCharging, 'a positive-fee lender ranked ahead of a zero-fee lender');
});

test('a provider that cannot cover the size is rejected with the numbers', () => {
  const u = universe([
    provider({ name: 'Small', feeBps: 0, assets: [{ address: USDC, symbol: 'USDC', decimals: 6, availableWei: 10n }] }),
    provider({
      name: 'Big',
      feeBps: 5,
      assets: [{ address: USDC, symbol: 'USDC', decimals: 6, availableWei: 10_000n }],
    }),
  ]);
  const { candidates, rejected } = rankProviders(u, { asset: USDC, amountWei: 1_000n });
  assert.deepEqual(candidates.map((c) => c.provider.name), ['Big']);
  const small = rejected.find((entry) => entry.provider === 'Small');
  assert.equal(small?.reason, 'size-too-small');
  assert.match(small?.detail ?? '', /10 of 1000/);
});

test('an asset no provider offers is a named reason, not an empty list', () => {
  const u = universe([provider({ name: 'OnlyUSDC', feeBps: 0 })]);
  const choice = chooseProvider(u, { asset: WETH, amountWei: 1n });
  assert.equal(choice.ok, false);
  if (choice.ok) return;
  assert.equal(choice.reason, 'no-provider-offers-asset');
  assert.equal(choice.rejected[0]?.reason, 'asset-not-offered');
});

test('an asset offered but never in size is distinguished from not offered', () => {
  const u = universe([
    provider({ name: 'Tiny', feeBps: 0, assets: [{ address: WETH, symbol: 'WETH', decimals: 18, availableWei: 1n }] }),
  ]);
  const choice = chooseProvider(u, { asset: WETH, amountWei: 2n });
  assert.equal(choice.ok, false);
  if (choice.ok) return;
  assert.equal(choice.reason, 'no-provider-with-size');
});

test('a fee above the caller ceiling is rejected before size', () => {
  const u = universe([provider({ name: 'Pricey', feeBps: 30 })]);
  const { candidates, rejected } = rankProviders(u, { asset: USDC, amountWei: 1n, maxFeeBps: 10 });
  assert.equal(candidates.length, 0);
  assert.equal(rejected[0]?.reason, 'fee-above-cap');
});

test('an empty universe is its own reason', () => {
  const { rejected } = rankProviders(universe([]), { asset: USDC, amountWei: 1n });
  assert.equal(rejected[0]?.reason, 'empty-universe');
});

test('summary and counts describe the search space', () => {
  const u = universe([
    provider({ name: 'A', feeBps: 0 }),
    provider({
      name: 'B',
      feeBps: 5,
      assets: [
        { address: USDC, symbol: 'USDC', decimals: 6, availableWei: 1n },
        { address: WETH, symbol: 'WETH', decimals: 18, availableWei: 2n * GWEI },
      ],
    }),
  ]);
  assert.equal(distinctAssets(u), 2);
  assert.equal(totalOffers(u), 3);
  assert.equal(offersForAsset(u, USDC).length, 2);
  const lines = summariseUniverse(u);
  assert.match(lines[0] ?? '', /2 providers, 2 assets, 3 offers/);
  assert.equal(universeDigest(u).length, 12);
  assert.notEqual(universeDigest(u), universeDigest(universe([provider({ name: 'A', feeBps: 1 })])));
});

test('a file written with an unknown field still loads, because the shape is explicit', () => {
  const stored = serializeUniverse(universe([provider({ name: 'A', feeBps: 0 })]));
  const file = join(mkdtempSync(join(tmpdir(), 'universe-')), 'u.json');
  try {
    writeFileSync(file, JSON.stringify(stored));
    assert.equal(loadUniverse(file).providers.length, 1);
  } finally {
    rmSync(join(file, '..'), { recursive: true, force: true });
  }
});

test('the executable flash universe lists no uniswap-v4 provider and the discovery script emits none (audit gap modules-0389)', () => {
  const kindSource = readFileSync(join(process.cwd(), 'src', 'flash-universe.ts'), 'utf8');
  const kindBlock = kindSource.match(/export type FlashProviderKind =([\s\S]*?);/);
  assert.ok(kindBlock, 'the FlashProviderKind type block must exist');
  assert.ok(
    !kindBlock[1]!.includes("'uniswap-v4'"),
    'uniswap-v4 has no contract provider id, so it must not be an executable flash provider kind',
  );
  const scriptSource = readFileSync(join(process.cwd(), 'scripts', 'universe.ts'), 'utf8');
  assert.ok(
    !/kind:\s*'uniswap-v4'/.test(scriptSource),
    'the universe discovery script must not emit a uniswap-v4 provider for the executable universe',
  );
});
