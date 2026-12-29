/**
 * Guard for the pre-built / pre-signed liquidation path (2026-12-29).
 *
 * A hot position has its liquidation calldata and signature ready before the
 * block where health crosses 1.00. The test fails if the calldata or signature
 * is rebuilt after the block, if readiness waits for another block, or if the
 * end-to-end latency from crossing to ready is not measured.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { parseTransaction, keccak256, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { flashLiquidatorAbi } from '../src/abi.js';
import {
  CrossingReadyEngine,
  measureReadyLatency,
  prepareCrossingLiquidation,
  sameBlockReadyViolation,
  signPreparedCrossing,
} from '../src/crossing-ready.js';

const TEST_KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80' as const;
const USER = '0xe83f596297dc4ebbd97e7e17843716103cddbdf6' as Address;
const CONTRACT = '0xedc46604ff42c45dfc3e3a7811c570aea9dfe5f7' as Address;
const COLLATERAL = '0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee' as Address;
const DEBT = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2' as Address;
const SWAP_PATH = '0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee0001f4c02aaa39b223fe8d0a0e5c4f27ead9083c756cc2' as Hex;

function prepared() {
  return prepareCrossingLiquidation({
    contract: CONTRACT,
    collateralAsset: COLLATERAL,
    debtAsset: DEBT,
    user: USER,
    debtToCover: 123_456_789n,
    swapPath: SWAP_PATH,
    deadline: 1_800_000_000n,
  });
}

describe('the pre-built and pre-signed liquidation', () => {
  it('builds calldata and a signed EIP-1559 transaction before the crossing', async () => {
    const p = prepared();
    assert.equal(p.account, USER);
    assert.equal(p.contract, CONTRACT);
    assert.equal(p.swapPathHash, keccak256(SWAP_PATH));
    assert.ok(p.calldata.startsWith('0x'));

    const signer = privateKeyToAccount(TEST_KEY);
    const signed = await signPreparedCrossing({
      prepared: p,
      account: signer,
      nonce: 7,
      chainId: 1,
      gas: 650_000n,
      maxFeePerGas: 30_000_000_000n,
      maxPriorityFeePerGas: 1_000_000_000n,
    });
    assert.equal(signed.from.toLowerCase(), signer.address.toLowerCase());
    assert.equal(signed.digest, keccak256(signed.serialized));
    const parsed = parseTransaction(signed.serialized);
    assert.equal(parsed.to?.toLowerCase(), CONTRACT.toLowerCase());
    assert.equal(parsed.data, p.calldata);
    assert.equal(parsed.nonce, 7);
    assert.equal(parsed.chainId, 1);
    assert.equal(parsed.gas, 650_000n);
    assert.equal(parsed.maxPriorityFeePerGas, 1_000_000_000n);
    assert.ok(flashLiquidatorAbi.some((entry) => entry.type === 'function' && entry.name === 'liquidate'));
  });

  it('returns the ready transaction in the same block where health crosses 1.00 and measures latency', async () => {
    const p = prepared();
    const signer = privateKeyToAccount(TEST_KEY);
    const signed = await signPreparedCrossing({
      prepared: p,
      account: signer,
      nonce: 7,
      chainId: 1,
      gas: 650_000n,
      maxFeePerGas: 30_000_000_000n,
      maxPriorityFeePerGas: 1_000_000_000n,
    });
    const engine = new CrossingReadyEngine({
      prepared: [p],
      signed: [{ account: USER, serialized: signed.serialized, digest: signed.digest }],
    });
    const before = engine.onBlock({
      block: 100,
      observedAtMs: 1_000,
      readings: [{ account: USER, healthFactor: 1.0009 }],
      nowMs: 1_000,
    });
    assert.equal(before.ready.length, 0);
    const crossed = engine.onBlock({
      block: 101,
      observedAtMs: 2_000,
      readings: [{ account: USER, healthFactor: 0.9992 }],
      nowMs: 2_007,
    });
    assert.equal(crossed.ready.length, 1);
    const record = crossed.ready[0];
    assert.ok(record);
    assert.equal(record.crossingBlock, 101);
    assert.equal(record.readyBlock, 101, 'the transaction must be ready in the crossing block, not the next one');
    assert.equal(record.latencyMs, 7);
    assert.equal(record.prebuilt, true);
    assert.equal(record.signed, true);
    assert.equal(record.digest, signed.digest);
    assert.equal(record.serialized, signed.serialized);
    assert.equal(sameBlockReadyViolation(record), null);

    const again = engine.onBlock({
      block: 102,
      observedAtMs: 3_000,
      readings: [{ account: USER, healthFactor: 0.998 }],
      nowMs: 3_001,
    });
    assert.equal(again.ready.length, 0, 'one crossing prepares one transaction; it is not emitted twice');
    assert.equal(engine.records.length, 1);
    const latency = measureReadyLatency(engine.records);
    assert.equal(latency.n, 1);
    assert.equal(latency.maxMs, 7);
  });

  it('rejects a one-block delay and builds a fallback calldata in the same block if not pre-armed', () => {
    const delayed = sameBlockReadyViolation({
      crossingBlock: 101,
      readyBlock: 102,
      latencyMs: 2_000,
    });
    assert.match(delayed ?? '', /block 101/);
    assert.match(delayed ?? '', /block 102/);

    const engine = new CrossingReadyEngine({
      prepared: [],
      build: () => prepared(),
    });
    const out = engine.onBlock({
      block: 200,
      observedAtMs: 5_000,
      readings: [{ account: USER, healthFactor: 0.99 }],
      nowMs: 5_004,
    });
    assert.equal(out.ready.length, 1);
    assert.equal(out.ready[0]?.prebuilt, false);
    assert.equal(out.ready[0]?.readyBlock, 200);
    assert.equal(out.ready[0]?.latencyMs, 4);
    const source = readFileSync('src/crossing-ready.ts', 'utf8');
    assert.doesNotMatch(source, /setTimeout|sleep\(|await nextBlock/, 'the ready path must not wait for a block');
  });
});
