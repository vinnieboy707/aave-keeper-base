// PURPOSE: Test file that checks block heartbeat.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ARB_EXECUTABLE_PAIRS, ARB_PAIRS } from '../src/arbitrage.js';
import {
  BlockHeartbeatGate,
  CHAIN_BLOCK_PROFILES,
  HEARTBEAT_CHAINS,
  OFFCHAIN_COMPUTE_BUDGET_MS,
  discoverTokenCycles,
  formatTokenCycle,
  heartbeatBudgetMs,
  nextPollDelayMs,
  withinComputeBudget,
  type TokenPairEdge,
} from '../src/block-heartbeat.js';
import { EYES_EVM_PAIRS } from '../src/eyes.js';

describe('block heartbeat staggering and budget', () => {
  it('gives every chain a nominal cadence, a unique stagger offset inside the fastest cadence, and a source', () => {
    const offsets = HEARTBEAT_CHAINS.map((chain) => CHAIN_BLOCK_PROFILES[chain].staggerOffsetMs);
    const fastest = Math.min(...HEARTBEAT_CHAINS.map((chain) => CHAIN_BLOCK_PROFILES[chain].nominalBlockMs));
    assert.equal(new Set(offsets).size, offsets.length);
    for (const offset of offsets) assert.ok(offset >= 0 && offset < fastest);
    for (const chain of HEARTBEAT_CHAINS) {
      const profile = CHAIN_BLOCK_PROFILES[chain];
      assert.ok(profile.nominalBlockMs > 0);
      assert.match(profile.source, /^https:\/\//);
      assert.ok(profile.blockNumberMeaning.length > 5);
    }
    assert.ok(CHAIN_BLOCK_PROFILES.arbitrum.blockNumberMeaning.includes('L1'));
    assert.ok(CHAIN_BLOCK_PROFILES.solana.blockNumberMeaning.includes('slot'));
  });

  it('staggers the first poll and then waits one chain cadence from the last poll', () => {
    assert.equal(nextPollDelayMs('ethereum', 1000), 150);
    assert.equal(nextPollDelayMs('base', 1000, 1000), 200);
    assert.equal(nextPollDelayMs('arbitrum', 1000, 1100), 350);
    assert.equal(nextPollDelayMs('solana', 1000, 900), 100);
    assert.equal(nextPollDelayMs('base', 5000, 1000), 0);
    assert.throws(() => nextPollDelayMs('ghost' as 'base', 0), /unknown heartbeat chain/);
  });

  it('marks a sweep inside its millisecond budget and over budget when slow', () => {
    assert.equal(heartbeatBudgetMs('base'), OFFCHAIN_COMPUTE_BUDGET_MS.base);
    assert.equal(withinComputeBudget(12, 'base'), true);
    assert.equal(withinComputeBudget(OFFCHAIN_COMPUTE_BUDGET_MS.base, 'base'), true);
    assert.equal(withinComputeBudget(OFFCHAIN_COMPUTE_BUDGET_MS.base + 1, 'base'), false);
    assert.equal(withinComputeBudget(-1, 'base'), false);
    assert.equal(withinComputeBudget(Number.NaN, 'ethereum'), false);
  });
});

describe('BlockHeartbeatGate all-chain sweep', () => {
  it('opens one sweep on the first new block, ignores duplicates, coalesces newer heads and starts the next sweep', () => {
    const gate = new BlockHeartbeatGate();
    const first = gate.acceptBlock({ chain: 'base', blockNumber: 100, observedAt: 1_000 });
    assert.equal(first.accepted, true);
    assert.equal(first.duplicate, false);
    assert.ok(first.sweep !== undefined);
    assert.equal(first.sweep.sweepId, 'sweep-000001');
    assert.equal(first.sweep.triggerChain, 'base');
    assert.equal(first.sweep.triggerBlock, '100');
    assert.deepEqual(first.sweep.heads.map((head) => `${head.chain}:${head.block}`), ['base:100']);

    const duplicate = gate.acceptBlock({ chain: 'base', blockNumber: 100, observedAt: 1_120 });
    assert.equal(duplicate.accepted, false);
    assert.equal(duplicate.duplicate, true);
    assert.equal(duplicate.sweep, undefined);

    const during = gate.acceptBlock({ chain: 'base', blockNumber: 101, observedAt: 1_200 });
    assert.equal(during.accepted, true);
    assert.equal(during.duplicate, false);
    assert.equal(during.sweep, undefined);
    assert.match(during.reason ?? '', /coalesced/);

    const eth = gate.acceptBlock({ chain: 'ethereum', blockNumber: 55, observedAt: 1_210 });
    assert.equal(eth.accepted, true);
    assert.equal(eth.sweep, undefined);
    assert.match(eth.reason ?? '', /coalesced/);

    const done = gate.finishSweep(1_042, { ok: true });
    assert.equal(done.result.sweepId, 'sweep-000001');
    assert.equal(done.result.computeMs, 42);
    assert.equal(done.result.withinBudget, true);
    assert.equal(done.result.ok, true);
    assert.equal(done.result.coalescedBlocks, 2);
    assert.ok(done.next !== undefined);
    assert.equal(done.next.sweepId, 'sweep-000002');
    assert.deepEqual(done.next.heads.map((head) => `${head.chain}:${head.block}`), ['base:101', 'ethereum:55']);
    assert.equal(done.next.plannedAt, 1_042);

    const slow = gate.finishSweep(1_042 + 90, { ok: false, error: 'RPC read failed' });
    assert.equal(slow.result.computeMs, 90);
    assert.equal(slow.result.withinBudget, false);
    assert.equal(slow.result.ok, false);
    assert.equal(slow.result.error, 'RPC read failed');
    assert.equal(slow.next, undefined);
    assert.equal(gate.snapshot().running, false);
    assert.equal(gate.snapshot().sweepsFinished, 2);
    assert.equal(gate.snapshot().duplicateBlocks, 1);
    assert.equal(gate.snapshot().coalescedBlocks, 2);
    assert.equal(gate.snapshot().lastSeen.ethereum, '55');
    assert.equal(gate.snapshot().lastSeen.base, '101');
  });

  it('accepts the same block number on a different chain and refuses bad input loudly', () => {
    const gate = new BlockHeartbeatGate();
    gate.acceptBlock({ chain: 'base', blockNumber: 7, observedAt: 100 });
    const other = gate.acceptBlock({ chain: 'arbitrum', blockNumber: 7, observedAt: 101 });
    assert.equal(other.accepted, true);
    assert.equal(other.sweep, undefined);
    const result = gate.finishSweep(120, { ok: true });
    assert.ok(result.next !== undefined);
    assert.deepEqual(result.next.heads.map((head) => `${head.chain}:${head.block}`), ['arbitrum:7']);

    const badChain = gate.acceptBlock({ chain: 'ghost' as 'base', blockNumber: 1, observedAt: 200 });
    assert.equal(badChain.accepted, false);
    assert.match(badChain.reason ?? '', /unknown chain/);
    const badBlock = gate.acceptBlock({ chain: 'base', blockNumber: '  ', observedAt: 200 });
    assert.equal(badBlock.accepted, false);
    assert.match(badBlock.reason ?? '', /block number is empty/);
    const badTime = gate.acceptBlock({ chain: 'base', blockNumber: 9, observedAt: Number.NaN });
    assert.equal(badTime.accepted, false);
    assert.match(badTime.reason ?? '', /observedAt/);
    assert.throws(() => new BlockHeartbeatGate().finishSweep(0, { ok: true }), /no running sweep/);
  });
});

describe('multihop cycle discovery', () => {
  it('finds the Ethereum three-hop WETH-USDC-cbBTC cycle from the real configured pairs and no false Base or Arbitrum cycle', () => {
    const all = [...EYES_EVM_PAIRS, ...ARB_EXECUTABLE_PAIRS, ...ARB_PAIRS];
    const edges: TokenPairEdge[] = all.map((pair) => ({
      pairId: pair.id,
      chain: pair.chainName,
      a: pair.baseSymbol,
      b: pair.quoteSymbol,
    }));
    const cycles = discoverTokenCycles(edges);
    const ethereum = cycles.filter((cycle) => cycle.chain === 'ethereum');
    const path = ethereum.find((cycle) => cycle.path.includes('cbBTC') && cycle.path.includes('WETH') && cycle.path.includes('USDC'));
    assert.ok(path !== undefined, `expected Ethereum 3-hop cycle, got ${cycles.map(formatTokenCycle).join(' | ')}`);
    assert.equal(path.hops, 3);
    assert.equal(path.path[0], path.path[path.path.length - 1]);
    assert.equal(path.pairIds.length, 3);
    assert.equal(cycles.some((cycle) => cycle.chain === 'base'), false);
    assert.equal(cycles.some((cycle) => cycle.chain === 'arbitrum'), false);
    assert.match(formatTokenCycle(path), /candidate: needs a quote on every leg/);
  });

  it('red then green: returns no cycle for a two-edge path and finds a three-hop cycle after the closing edge is added', () => {
    const open: TokenPairEdge[] = [
      { pairId: 'a/b', chain: 'base', a: 'A', b: 'B' },
      { pairId: 'b/c', chain: 'base', a: 'B', b: 'C' },
    ];
    assert.deepEqual(discoverTokenCycles(open), []);
    const cycles = discoverTokenCycles([...open, { pairId: 'c/a', chain: 'base', a: 'C', b: 'A' }]);
    assert.equal(cycles.length, 1);
    const cycle = cycles[0];
    assert.ok(cycle !== undefined);
    assert.equal(cycle.chain, 'base');
    assert.deepEqual(cycle.path, ['A', 'B', 'C', 'A']);
    assert.equal(cycle.path[0], 'A');
    assert.deepEqual([...cycle.pairIds].sort(), ['a/b', 'b/c', 'c/a']);
    assert.equal(discoverTokenCycles([{ pairId: 'self', chain: 'base', a: 'A', b: 'A' }]).length, 0);
  });

  it('deduplicates a chain cycle when two pairs connect the same token symbols', () => {
    const edges: TokenPairEdge[] = [
      { pairId: 'weth-usdc-a', chain: 'ethereum', a: 'WETH', b: 'USDC' },
      { pairId: 'weth-usdc-b', chain: 'ethereum', a: 'WETH', b: 'USDC' },
      { pairId: 'usdc-btc', chain: 'ethereum', a: 'USDC', b: 'BTC' },
      { pairId: 'btc-weth', chain: 'ethereum', a: 'BTC', b: 'WETH' },
    ];
    const cycles = discoverTokenCycles(edges);
    assert.equal(cycles.length, 1);
    assert.ok(cycles[0]?.path.includes('BTC'));
  });
});
