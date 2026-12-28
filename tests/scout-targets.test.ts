/**
 * Guard tests for the per-chain scout target registry (config/scout-targets.json).
 *
 * A chain must use only its own confirmed places. Wrong-chain evidence, a copied
 * chain-specific address, a FAILED-READ place used as confirmed, a hardcoded
 * cross-chain literal in a scanner, or a caller that ignores the registry must
 * fail here.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { chainEntry } from '../src/chains.js';
import { SOLANA_CHAIN } from '../src/chains.js';
import { BORROW_LOG_FALLBACK_URLS, borrowLogHostUrls, defaultBorrowChunkBlocks } from '../src/borrowers.js';
import { SOL_MINT, USDC_MINT } from '../src/solana.js';
import {
  assertScoutChain,
  evmScoutTargets,
  loadScoutTargets,
  requireConfirmed,
  solanaScoutTargets,
  validateScoutTargets,
  type EvmScoutEntry,
  type ScoutAddress,
  type ScoutRegistry,
} from '../src/scout-targets.mjs';

function evmEntry(registry: ScoutRegistry, chain: string): EvmScoutEntry {
  const entry = registry.entries.find((item) => item.family === 'evm' && item.chain === chain);
  assert.ok(entry !== undefined && entry.family === 'evm', `missing EVM entry ${chain}`);
  return entry;
}

function confirmed(place: ScoutAddress | undefined, what: string, chain: string): ScoutAddress & { status: 'CONFIRMED' } {
  assert.ok(place !== undefined, `${what} missing on ${chain}`);
  const checked = requireConfirmed(place, what, chain);
  assert.equal(checked.status, 'CONFIRMED');
  assert.ok(checked.evidence.source.trim().length > 0);
  assert.ok(checked.evidence.block > 0);
  assert.match(checked.evidence.readAtPt, /PST$/);
  return checked;
}

describe('scout target registry', () => {
  it('names all four chains, each confirmed for its own chain with block, source and PST read time', () => {
    const registry = loadScoutTargets();
    assert.deepEqual(
      registry.entries.map((entry) => entry.chain).sort(),
      ['arbitrum', 'base', 'ethereum', 'solana'],
    );
    for (const chain of ['ethereum', 'base', 'arbitrum']) {
      const entry = evmEntry(registry, chain);
      assert.notEqual(entry.chainId, undefined);
      for (const [name, place] of [
        ['lending.pool', entry.lending.pool],
        ['lending.dataProvider', entry.lending.dataProvider],
        ['lending.oracle', entry.lending.oracle],
        ['tokens.WETH', entry.tokens.WETH],
        ['tokens.USDC', entry.tokens.USDC],
        ['venues.uniswapV3Factory', entry.venues.uniswapV3Factory],
        ['venues.uniswapV3Router', entry.venues.uniswapV3Router],
        ['venues.balancerVault', entry.venues.balancerVault],
      ] as const) {
        const checked = confirmed(place, name, chain);
        assert.equal(checked.evidence.chainId, entry.chainId, `${chain} ${name} evidence must name its own chain`);
        assert.ok(checked.address.length === 42);
      }
      assert.equal(entry.uniswapV3FeeTiers.status, 'CONFIRMED');
      assert.equal(entry.uniswapV3FeeTiers.evidence.chainId, entry.chainId);
      assert.equal(entry.rpc.evidence.chainId, entry.chainId);
      assert.equal(entry.borrowLog.evidence?.chainId, entry.chainId);
    }
    // Solana carries no EVM pool or numeric EVM chain id.
    const solana = solanaScoutTargets();
    assert.equal('lending' in solana, false);
    assert.equal(solana.chainId, SOLANA_CHAIN.chainId);
    assert.equal(solana.venues.find((venue) => venue.id === 'kamino')?.status, 'CONFIRMED');
    for (const id of ['marginfi', 'save']) {
      const venue = solana.venues.find((item) => item.id === id);
      assert.equal(venue?.status, 'FAILED-READ');
      assert.equal(venue?.programId, null);
      assert.ok((venue?.reason ?? '').length > 0 && (venue?.fix ?? '').length > 0);
      assert.match(venue?.failedAtPt ?? '', /PST$/);
    }
  });

  it('rejects a wrong-chain address, wrong-chain evidence and a chain-specific address copied across chains', () => {
    const registry = loadScoutTargets();
    const ethereum = evmEntry(registry, 'ethereum');
    const base = evmEntry(registry, 'base');

    // Copy the Ethereum pool into Base, keeping Ethereum evidence.
    const wrongEvidence = structuredClone(registry);
    evmEntry(wrongEvidence, 'base').lending.pool = structuredClone(ethereum.lending.pool);
    assert.throws(() => validateScoutTargets(wrongEvidence), /evidence chainId 1 does not match this chain \(8453\)/);

    // Copy the Ethereum pool address into Base and rewrite evidence to look local:
    // the duplicate lending-contract check still refuses it.
    const copiedAddress = structuredClone(registry);
    const copiedBase = evmEntry(copiedAddress, 'base');
    copiedBase.lending.pool = structuredClone(ethereum.lending.pool);
    if (copiedBase.lending.pool.status === 'CONFIRMED') copiedBase.lending.pool.evidence.chainId = 8453;
    assert.throws(() => validateScoutTargets(copiedAddress), /already the ethereum\.lending\.pool address on another chain/);

    // An RPC answering as another chain must be refused.
    assert.throws(() => assertScoutChain(base, 1), /RPC answers as chain 1, but the base targets are confirmed for chain 8453/);
    // An unknown chain has no entry and is refused by name.
    assert.throws(() => evmScoutTargets(0), /chain 0 has no EVM entry/);
    assert.equal(base.lending.pool.status, 'CONFIRMED');
  });

  it('holds the confirmed Arbitrum v4 PoolManager and refuses an unconfirmed value used as confirmed or a FAILED-READ entry that carries an address', () => {
    const registry = loadScoutTargets();
    const arbitrum = evmEntry(registry, 'arbitrum');
    const v4 = arbitrum.venues.uniswapV4PoolManager;
    assert.equal(v4?.status, 'CONFIRMED');
    assert.equal(
      (requireConfirmed(v4 as ScoutAddress, 'venues.uniswapV4PoolManager', 'arbitrum') as { address: string }).address,
      '0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32',
    );

    // A FAILED-READ copy refuses a confirmed lookup by name and keeps its fix step.
    const failed = structuredClone(v4) as unknown as Record<string, unknown>;
    failed.status = 'FAILED-READ';
    failed.address = null;
    failed.reason = 'unconfirmed read';
    failed.fix = 'read the vendor docs again';
    failed.failedAtPt = '2026-12-28 10:05:02 PST';
    assert.throws(
      () => requireConfirmed(failed as unknown as ScoutAddress, 'venues.uniswapV4PoolManager', 'arbitrum'),
      /FAILED-READ venues\.uniswapV4PoolManager on arbitrum: .*Fix: /,
    );

    // Flip a confirmed v4 entry to CONFIRMED with a broken address.
    const flipped = structuredClone(registry);
    const flippedV4 = evmEntry(flipped, 'arbitrum').venues.uniswapV4PoolManager;
    assert.ok(flippedV4 !== undefined);
    (flippedV4 as { address: string }).address = 'not-an-address';
    assert.throws(() => validateScoutTargets(flipped), /CONFIRMED address is not a valid address/);

    // Keep the address in a FAILED-READ entry.
    const guessed = structuredClone(registry);
    const guessedV4 = evmEntry(guessed, 'arbitrum').venues.uniswapV4PoolManager;
    assert.ok(guessedV4 !== undefined);
    guessedV4.status = 'FAILED-READ';
    assert.throws(() => validateScoutTargets(guessed), /FAILED-READ address must be null, never a guess or a zero/);

    // A Solana FAILED-READ venue must keep programId null.
    const solana = structuredClone(registry);
    const solanaEntry = solana.entries.find((item) => item.family === 'solana');
    assert.ok(solanaEntry !== undefined && solanaEntry.family === 'solana');
    const marginfi = solanaEntry.venues.find((venue) => venue.id === 'marginfi');
    assert.ok(marginfi !== undefined);
    marginfi.programId = '11111111111111111111111111111111';
    assert.throws(() => validateScoutTargets(solana), /FAILED-READ venue programId must be null/);
  });

  it('scanners read the registry and carry no hardcoded cross-chain target literal', () => {
    const sources: readonly [string, readonly string[]][] = [
      ['scripts/liquidation-scout.mjs', ['0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2', '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5']],
      ['scripts/liquidation-watch.mjs', ['0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2', '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5']],
      ['scripts/universe.ts', ['0xA238Dd80C259a72e81d7e4664a9801593F98d1c5', '0x33128a8fC17869897dcE68Ed026d694621f6FDfD', '0xBA12222222228d8Ba445958a75a0704d566BF2C8']],
      ['scripts/pool-scan.ts', ['0xA238Dd80C259a72e81d7e4664a9801593F98d1c5', '0x33128a8fC17869897dcE68Ed026d694621f6FDfD', '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156']],
      ['scripts/path-scan.ts', ['0xA238Dd80C259a72e81d7e4664a9801593F98d1c5', '0x33128a8fC17869897dcE68Ed026d694621f6FDfD', '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156', '0x4200000000000000000000000000000000000006']],
      ['src/borrowers.ts', ['40_000n', 'const MAINNET_CHUNK_BLOCKS']],
      ['src/solana.ts', ['So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v']],
    ];
    for (const [file, forbidden] of sources) {
      const text = readFileSync(file, 'utf8');
      assert.ok(text.includes('scout-targets'), `${file} must read the scout target registry`);
      for (const literal of forbidden) {
        assert.equal(text.includes(literal), false, `${file} must not hardcode ${literal}`);
      }
    }
    // The Base data provider is the live one, not the stale one, everywhere a target is set.
    const baseDp = evmScoutTargets(8453).lending.dataProvider;
    assert.equal(baseDp.status, 'CONFIRMED');
    if (baseDp.status !== 'CONFIRMED') assert.fail('Base data provider is not confirmed');
    assert.equal(baseDp.address, '0x0F43731EB8d45A581f4a36DD74F5f358bc90C73A');
    assert.equal(chainEntry(8453).dataProvider, baseDp.address);
    const spec = JSON.parse(readFileSync('spec/keeper.spec.json', 'utf8')) as {
      chain: { contracts: Record<string, { address: string }> };
    };
    assert.equal(spec.chain.contracts.AaveProtocolDataProvider?.address, baseDp.address);
    for (const file of ['src/chains.ts', 'scripts/make-a-trade.ts']) {
      assert.equal(readFileSync(file, 'utf8').includes('0x2d8A3C5677189723C4cB8873CfC9C8976FDF38Ac'), false, `${file} still carries the stale Base data provider`);
    }
  });

  it('keeper chain entries and Borrow log windows agree with the registry for every EVM chain', () => {
    for (const chainId of [1, 8453, 42161]) {
      const entry = evmScoutTargets(chainId);
      const keeperEntry = chainEntry(chainId);
      const expected: readonly [string, ScoutAddress][] = [
        ['pool', entry.lending.pool],
        ['dataProvider', entry.lending.dataProvider],
        ['oracle', entry.lending.oracle],
        ['swapRouter', entry.venues.uniswapV3Router],
        ['swapFactory', entry.venues.uniswapV3Factory],
        ['balancerVault', entry.venues.balancerVault],
        ['weth', entry.tokens.WETH],
        ['usdc', entry.tokens.USDC],
      ];
      for (const [field, place] of expected) {
        const checked = confirmed(place, field, entry.chain);
        assert.equal(keeperEntry[field as keyof typeof keeperEntry], checked.address, `${entry.chain}.${field} drifted from the registry`);
      }
      assert.equal(keeperEntry.chainId, entry.chainId);
      assert.equal(defaultBorrowChunkBlocks(chainId), BigInt(entry.borrowLog.chunkBlocks ?? 0));
      assert.deepEqual([...BORROW_LOG_FALLBACK_URLS[chainId] ?? []], [...(entry.borrowLog.fallbackHosts ?? [])]);
    }
    assert.equal(defaultBorrowChunkBlocks(1), 100n);
    assert.equal(defaultBorrowChunkBlocks(8453), 40_000n);
    assert.equal(defaultBorrowChunkBlocks(42161), 5_000n);
    assert.throws(() => defaultBorrowChunkBlocks(999), /chain 999 has no EVM entry/);
    assert.deepEqual(
      borrowLogHostUrls({ chainId: 42161, rpcUrls: ['https://arbitrum-one-rpc.publicnode.com'] }),
      ['https://arbitrum-one-rpc.publicnode.com', 'https://arb1.arbitrum.io/rpc', 'https://arbitrum-rpc.publicnode.com'],
    );
  });

  it('Solana tokens, Jupiter URL and venue programs agree with the Solana config', () => {
    const solana = solanaScoutTargets();
    assert.equal(SOL_MINT, solana.tokens.SOL.mint);
    assert.equal(USDC_MINT, solana.tokens.USDC.mint);
    assert.equal(SOLANA_CHAIN.jupiterQuoteUrl, solana.apiSources.jupiterQuote.url);
    const liquidation = JSON.parse(readFileSync('config/solana/liquidation.json', 'utf8')) as {
      venues: { id: string; programId: string | null }[];
    };
    for (const venue of solana.venues) {
      const configVenue = liquidation.venues.find((item) => item.id === venue.id);
      assert.ok(configVenue !== undefined, `config/solana/liquidation.json is missing ${venue.id}`);
      assert.equal(configVenue.programId, venue.programId, `${venue.id} program id differs from the Solana config`);
    }
  });
});
