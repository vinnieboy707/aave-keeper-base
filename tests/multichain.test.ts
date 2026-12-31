// PURPOSE: Test file that checks multichain.test for aave-keeper-base.
/**
 * The failure this module exists to prevent: a Base-only read reported as "no
 * ETH at all" while the operator held funds on Arbitrum and Ethereum.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { crossChainNote, formatChainBalances, type ChainBalance } from '../src/multichain.js';

const row = (name: string, chainId: number, balanceWei: bigint, error?: string): ChainBalance => ({
  name,
  chainId,
  balanceWei,
  error,
});

const BASE = 8453;

describe('formatChainBalances', () => {
  it('marks Base as spendable and leaves other chains unmarked', () => {
    const lines = formatChainBalances([
      row('base', BASE, 0n),
      row('arbitrum', 42161, 3_097_699_384_286_154n),
    ]);
    assert.match(lines[0]!, /spendable by this keeper/);
    assert.doesNotMatch(lines[1]!, /spendable/);
    assert.match(lines[1]!, /0\.003097699384286154 ETH/);
  });

  it('keeps a space between a full-precision balance and the annotation', () => {
    const line = formatChainBalances([row('base', BASE, 700_368_001_184_382n)])[0]!;
    assert.match(line, /0\.000700368001184382 ETH +spendable by this keeper/);
    assert.doesNotMatch(line, /ETHspendable/);
  });

  it('renders an unreachable chain as unavailable, never as zero', () => {
    const lines = formatChainBalances([row('base', BASE, 0n, 'timeout')]);
    assert.match(lines[0]!, /unavailable \(timeout\)/);
    assert.doesNotMatch(lines[0]!, /0 ETH/);
  });
});

describe('crossChainNote', () => {
  it('names the other chains when Base is empty', () => {
    const note = crossChainNote([
      row('base', BASE, 0n),
      row('ethereum', 1, 280_073_072_091_641n),
      row('arbitrum', 42161, 3_097_699_384_286_154n),
    ]);
    assert.ok(note !== undefined);
    assert.match(note, /2 other chain\(s\)/);
    assert.match(note, /arbitrum 0\.003097699384286154/);
    assert.match(note, /can pay Base gas/);
  });

  it('says nothing when Base is already funded', () => {
    assert.equal(
      crossChainNote([row('base', BASE, 1n), row('arbitrum', 42161, 3_097_699_384_286_154n)]),
      undefined,
    );
  });

  it('says nothing when nothing is funded anywhere', () => {
    assert.equal(crossChainNote([row('base', BASE, 0n), row('arbitrum', 42161, 0n)]), undefined);
  });

  it('does not treat a failed Base read as an empty Base', () => {
    const note = crossChainNote([
      row('base', BASE, 0n, 'timeout'),
      row('arbitrum', 42161, 3_097_699_384_286_154n),
    ]);
    assert.match(note ?? '', /arbitrum 0\.003097699384286154/);
  });

  it('calls out an unreadable Base with nothing elsewhere as retryable', () => {
    const note = crossChainNote([row('base', BASE, 0n, 'timeout'), row('arbitrum', 42161, 0n)]);
    assert.match(note ?? '', /retry before concluding anything/);
  });
});
