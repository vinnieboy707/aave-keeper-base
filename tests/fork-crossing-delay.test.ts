/**
 * Fork-style guard for the crossing path (2026-12-29).
 *
 * Forge/anvil is not installed in this workspace, so this is a deterministic
 * local fork model: a fork lane advances one block at a time and changes the
 * borrower's health only when a block is mined. The test fails if the ready
 * transaction is produced in a later block than the crossing, or if the
 * same-block guard accepts a one-block delay.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Address } from 'viem';
import {
  CrossingReadyEngine,
  prepareCrossingLiquidation,
  sameBlockReadyViolation,
} from '../src/crossing-ready.js';

const USER = '0xe83f596297dc4ebbd97e7e17843716103cddbdf6' as Address;
const CONTRACT = '0xedc46604ff42c45dfc3e3a7811c570aea9dfe5f7' as Address;
const COLLATERAL = '0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee' as Address;
const DEBT = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2' as Address;

class ForkLane {
  block = 98;
  health = 1.0009;
  blockTimeMs = 12_000;
  async mine(): Promise<{ block: number; observedAtMs: number; health: number }> {
    this.block += 1;
    if (this.block >= 100) this.health = 0.9993;
    return { block: this.block, observedAtMs: this.block * this.blockTimeMs, health: this.health };
  }
}

describe('the fork block-delay guard', () => {
  it('produces the ready liquidation in the crossing block with no extra block wait', async () => {
    const p = prepareCrossingLiquidation({
      contract: CONTRACT,
      collateralAsset: COLLATERAL,
      debtAsset: DEBT,
      user: USER,
      debtToCover: 1_000_000n,
      swapPath: '0x01' as const,
      deadline: 1_900_000_000n,
    });
    const engine = new CrossingReadyEngine({ prepared: [p] });
    const lane = new ForkLane();
    const ready = [];
    for (let i = 0; i < 3; i += 1) {
      const mined = await lane.mine();
      const out = engine.onBlock({
        block: mined.block,
        observedAtMs: mined.observedAtMs,
        readings: [{ account: USER, healthFactor: mined.health }],
        nowMs: mined.observedAtMs + 6,
      });
      ready.push(...out.ready);
    }
    assert.equal(ready.length, 1);
    const record = ready[0];
    assert.ok(record);
    assert.equal(record.crossingBlock, 100);
    assert.equal(record.readyBlock, 100);
    assert.ok(record.latencyMs < lane.blockTimeMs, 'readiness must be well inside the block, not one block later');
    assert.equal(sameBlockReadyViolation(record), null);
  });

  it('fails when a one-block delay is introduced', () => {
    const violation = sameBlockReadyViolation({
      crossingBlock: 100,
      readyBlock: 101,
      latencyMs: 12_006,
    });
    assert.ok(violation !== null, 'a ready transaction in the next block must be rejected');
    assert.match(violation ?? '', /block delay/);
  });
});
