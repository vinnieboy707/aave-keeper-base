/**
 * Pre-built and pre-signed liquidation readiness (2026-12-29).
 *
 * The calldata and (when the operator's local signer is available) the signed
 * EIP-1559 transaction are built before a hot account crosses 1.00. When the
 * block reading shows health below 1.00, `CrossingReadyEngine.onBlock` returns
 * the ready transaction in that same call, in the crossing block, and records
 * the measured latency from the block observation to readiness.
 *
 * The engine is synchronous on purpose: there is no sleep, no timer and no
 * wait for the next block. `sameBlockReadyViolation` rejects a record whose
 * ready block is not the crossing block, so a regression that adds a block is
 * caught by a test.
 *
 * This module does not send. It prepares calldata and signs with a local
 * account passed by the caller.
 */
import { keccak256, type Address, type Hex } from 'viem';
import type { LocalAccount } from 'viem/accounts';
import { liquidateData, type LiquidateParams } from './prepared.js';

export interface PreparedCrossing {
  account: Address;
  contract: Address;
  calldata: Hex;
  swapPathHash: Hex;
  debtToCover: bigint;
  deadline: bigint;
}

export interface PreparedCrossingInput extends LiquidateParams {
  contract: Address;
}

/** Build the liquidation calldata before the account crosses. */
export function prepareCrossingLiquidation(input: PreparedCrossingInput): PreparedCrossing {
  const params: LiquidateParams = {
    collateralAsset: input.collateralAsset,
    debtAsset: input.debtAsset,
    user: input.user,
    debtToCover: input.debtToCover,
    swapPath: input.swapPath,
    deadline: input.deadline,
  };
  const calldata = liquidateData(params);
  return {
    account: input.user,
    contract: input.contract,
    calldata,
    swapPathHash: keccak256(input.swapPath),
    debtToCover: input.debtToCover,
    deadline: input.deadline,
  };
}

export interface SignedCrossing {
  account: Address;
  serialized: Hex;
  digest: Hex;
  from: Address;
  nonce: number;
  chainId: number;
}

/** Sign the prepared calldata with explicit EIP-1559 fields, before the crossing. */
export async function signPreparedCrossing(input: {
  prepared: PreparedCrossing;
  account: LocalAccount;
  nonce: number;
  chainId: number;
  gas: bigint;
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
}): Promise<SignedCrossing> {
  const serialized = await input.account.signTransaction({
    to: input.prepared.contract,
    data: input.prepared.calldata,
    value: 0n,
    gas: input.gas,
    maxFeePerGas: input.maxFeePerGas,
    maxPriorityFeePerGas: input.maxPriorityFeePerGas,
    nonce: input.nonce,
    chainId: input.chainId,
    type: 'eip1559',
  });
  return {
    account: input.prepared.account,
    serialized,
    digest: keccak256(serialized),
    from: input.account.address,
    nonce: input.nonce,
    chainId: input.chainId,
  };
}

export interface CrossingReading {
  account: Address;
  healthFactor: number;
}

export interface ReadyRecord {
  account: Address;
  crossingBlock: number;
  crossingObservedAtMs: number;
  readyBlock: number;
  readyAtMs: number;
  latencyMs: number;
  prebuilt: boolean;
  signed: boolean;
  serialized?: Hex;
  digest?: Hex;
}

export interface CrossingSignedPayload {
  account: Address;
  serialized: Hex;
  digest: Hex;
}

export interface CrossingReadyEngineOptions {
  prepared: readonly PreparedCrossing[];
  signed?: readonly CrossingSignedPayload[];
  /** Optional same-block calldata fallback when an account was not pre-armed. */
  build?: (account: Address) => PreparedCrossing;
}

/**
 * Turns each block's fresh health readings into ready liquidation records.
 *
 * One record per account per crossing. Health at or above 1.00 makes no record.
 * The ready block always equals the crossing block.
 */
export class CrossingReadyEngine {
  private readonly prepared = new Map<string, PreparedCrossing>();
  private readonly signed = new Map<string, CrossingSignedPayload>();
  private readonly build: ((account: Address) => PreparedCrossing) | undefined;
  private readonly fired = new Set<string>();
  readonly records: ReadyRecord[] = [];

  constructor(options: CrossingReadyEngineOptions) {
    for (const item of options.prepared) this.prepared.set(item.account.toLowerCase(), item);
    for (const item of options.signed ?? []) this.signed.set(item.account.toLowerCase(), item);
    this.build = options.build;
  }

  onBlock(input: {
    block: number;
    observedAtMs: number;
    readings: readonly CrossingReading[];
    nowMs: number;
  }): { ready: ReadyRecord[] } {
    const ready: ReadyRecord[] = [];
    for (const reading of input.readings) {
      if (!(reading.healthFactor < 1)) continue;
      const key = reading.account.toLowerCase();
      if (this.fired.has(key)) continue;
      const prebuilt = this.prepared.get(key);
      const prepared = prebuilt ?? this.build?.(reading.account);
      if (prepared === undefined) {
        throw new Error(`no prepared liquidation for ${reading.account} at block ${input.block}`);
      }
      const signed = this.signed.get(key);
      const record: ReadyRecord = {
        account: reading.account,
        crossingBlock: input.block,
        crossingObservedAtMs: input.observedAtMs,
        readyBlock: input.block,
        readyAtMs: input.nowMs,
        latencyMs: input.nowMs - input.observedAtMs,
        prebuilt: prebuilt !== undefined,
        signed: signed !== undefined,
        ...(signed === undefined ? {} : { serialized: signed.serialized, digest: signed.digest }),
      };
      this.fired.add(key);
      this.records.push(record);
      ready.push(record);
    }
    return { ready };
  }
}

export interface LatencySummary {
  n: number;
  minMs: number;
  medianMs: number;
  p95Ms: number;
  maxMs: number;
}

/** Measured end-to-end latency from the block observation to a ready transaction. */
export function measureReadyLatency(records: readonly ReadyRecord[]): LatencySummary {
  if (records.length === 0) return { n: 0, minMs: 0, medianMs: 0, p95Ms: 0, maxMs: 0 };
  const sorted = records.map((record) => record.latencyMs).sort((a, b) => a - b);
  const midpoint = Math.floor(sorted.length / 2);
  const medianMs =
    sorted.length % 2 === 1 ? sorted[midpoint] ?? 0 : ((sorted[midpoint - 1] ?? 0) + (sorted[midpoint] ?? 0)) / 2;
  const p95Index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.95) - 1));
  return {
    n: sorted.length,
    minMs: sorted[0] ?? 0,
    medianMs,
    p95Ms: sorted[p95Index] ?? 0,
    maxMs: sorted[sorted.length - 1] ?? 0,
  };
}

/**
 * Returns null only when the transaction was ready in the crossing block and
 * the measured latency is non-negative and within the block bound.
 */
export function sameBlockReadyViolation(input: {
  crossingBlock: number;
  readyBlock: number;
  latencyMs: number;
  maxLatencyMs?: number;
}): string | null {
  if (input.readyBlock !== input.crossingBlock) {
    return `block delay: health crossed at block ${input.crossingBlock} but tx was ready at block ${input.readyBlock}`;
  }
  if (!Number.isFinite(input.latencyMs) || input.latencyMs < 0) {
    return `invalid latency: ${String(input.latencyMs)} ms from crossing to ready`;
  }
  const bound = input.maxLatencyMs ?? 12_000;
  if (input.latencyMs > bound) {
    return `latency ${input.latencyMs} ms exceeds the ${bound} ms same-block bound`;
  }
  return null;
}
