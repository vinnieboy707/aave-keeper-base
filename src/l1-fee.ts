// PURPOSE: Base's L1 data fee, priced into the gas budget.
/**
 * Base's L1 data fee, priced into the gas budget.
 *
 * A Base transaction pays two fees: the L2 execution gas, and the L1 data fee
 * that the sequencer charges for posting the transaction's bytes. The keeper
 * priced only the execution gas, so `maxDailyGasUsd` could be exceeded by one L1
 * fee per send — small, but the budget's whole point is that it cannot be
 * exceeded at all.
 *
 * Chain behaviour (m355, 2026-12-25):
 *   - Ethereum mainnet (1): no OP-stack L1 data fee. A measured zero, no call.
 *   - Base (8453): `getL1Fee(bytes)` on the OP-stack GasPriceOracle predeploy.
 *   - Arbitrum One (42161): has its own parent-chain data fee, charged in child
 *     gas and surfaced by `eth_estimateGas`. This module does not read that
 *     oracle, and it must never call the Base predeploy there (`0x4200…000F` is
 *     not the Arbitrum oracle). It charges the positive fallback until an
 *     Arbitrum reader exists, so the budget never treats the fee as zero.
 *   - Any other chain: also the positive fallback, never the Base predeploy.
 *
 * The fee is read from the GasPriceOracle at the predeploy address with
 * `getL1Fee(bytes)`, which takes the RLP-encoded transaction. The simulated send
 * path does not expose the signed bytes before broadcast, so the payload is a
 * representative one: the same chain id, the same `to`, the same calldata, the
 * same gas and fee fields, and a zero signature. The L1 fee is charged for the
 * bytes, and those bytes are the ones that will be signed.
 *
 * A read that fails falls back to `L1_FEE_FALLBACK_USD`, a measured ceiling for a
 * Base liquidation, and says so once. The fallback is a positive number on
 * purpose: an unpriced L1 fee must never be the cheap assumption.
 */
import { serializeTransaction, type Address, type Hex } from 'viem';
import type { KeeperClient } from './chain.js';

/** The OP-stack GasPriceOracle predeploy on Base. */
export const GAS_PRICE_ORACLE: Address = '0x420000000000000000000000000000000000000F';

/** Base chain id, used to shape the representative payload. */
const BASE_CHAIN_ID = 8453;

/**
 * A ceiling for one Base liquidation's L1 fee, in USD.
 *
 * Measured L1 fees for a ~900-byte transaction on Base sit in the $0.001-$0.02
 * band at ordinary blob prices. The fallback is the top of that band with room to
 * spare, because it is a budget charge, not a forecast: over-counting loses a few
 * cents of headroom, under-counting breaks the daily cap.
 */
export const L1_FEE_FALLBACK_USD = 0.05;

const oracleAbi = [
  {
    type: 'function',
    name: 'getL1Fee',
    stateMutability: 'view',
    inputs: [{ name: '_data', type: 'bytes' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
] as const;

export interface PayloadShape {
  to: Address;
  data: Hex;
  gas: bigint;
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
  nonce?: number;
  chainId?: number;
}

/**
 * The bytes the L1 fee is charged for: an EIP-1559 transaction with the same
 * size class as the one about to be signed. The signature is zero, so this can
 * be built without a key and cannot be broadcast.
 */
export function representativePayload(shape: PayloadShape): Hex {
  return serializeTransaction({
    type: 'eip1559',
    chainId: shape.chainId ?? BASE_CHAIN_ID,
    nonce: shape.nonce ?? 0,
    to: shape.to,
    value: 0n,
    data: shape.data,
    gas: shape.gas,
    maxFeePerGas: shape.maxFeePerGas,
    maxPriorityFeePerGas: shape.maxPriorityFeePerGas,
    yParity: 0,
    r: '0x0',
    s: '0x0',
  });
}

export type L1Reading = {
  /** Whether the number came from the oracle or from the fallback. */
  source: 'measured' | 'fallback';
  wei: bigint;
  usd: number;
  /** Set only when the read failed. */
  reason?: string;
};

/**
 * One L1 fee reading, in wei and USD.
 *
 * A zero answer is a measured zero (the oracle can report it), and it is not
 * turned into the fallback: the difference between "charged nothing" and "could
 * not read" has to stay visible.
 */
export async function readL1FeeUsd(
  client: Pick<KeeperClient, 'readContract'>,
  payload: Hex,
  ethUsd: number,
  chainId = BASE_CHAIN_ID,
  fallbackUsd = L1_FEE_FALLBACK_USD,
): Promise<L1Reading> {
  // Ethereum mainnet has no OP-stack L1 data fee. It is a measured zero, and the
  // Base oracle predeploy must not be called there.
  if (chainId === 1) return { source: 'measured', wei: 0n, usd: 0 };
  const usableFallback = Number.isFinite(fallbackUsd) && fallbackUsd > 0 ? fallbackUsd : L1_FEE_FALLBACK_USD;
  // Only Base has the OP-stack GasPriceOracle predeploy at GAS_PRICE_ORACLE.
  // Arbitrum One (42161) charges its parent-chain data fee through its own
  // mechanism that this module does not read; calling the Base predeploy there
  // would price a fee nobody charges. Charge the positive fallback and say why.
  if (chainId !== BASE_CHAIN_ID) {
    const fallbackWei =
      ethUsd > 0 && Number.isFinite(ethUsd)
        ? BigInt(Math.round((usableFallback / ethUsd) * 1e18))
        : 0n;
    return {
      source: 'fallback',
      wei: fallbackWei,
      usd: usableFallback,
      reason: `chain ${chainId} has no reader in this module; the Base GasPriceOracle predeploy is not called outside chain ${BASE_CHAIN_ID}`,
    };
  }
  try {
    const wei = await client.readContract({
      address: GAS_PRICE_ORACLE,
      abi: oracleAbi,
      functionName: 'getL1Fee',
      args: [payload],
    });
    if (typeof wei !== 'bigint' || wei < 0n) {
      throw new Error(`getL1Fee returned ${String(wei)}, which is not a wei amount`);
    }
    const usd = (Number(wei) / 1e18) * ethUsd;
    if (!Number.isFinite(usd) || usd < 0) {
      throw new Error(`getL1Fee of ${wei.toString()} wei is not a USD cost at ETH $${ethUsd}`);
    }
    return { source: 'measured', wei, usd };
  } catch (err) {
    const error: string = err instanceof Error ? (err.message.split('\n')[0] ?? err.name) : String(err);
    // The reason travels with the reading so the send path can say it once with
    // the numbers it charged; this module keeps no log state of its own.
    const fallbackWei =
      ethUsd > 0 && Number.isFinite(ethUsd)
        ? BigInt(Math.round((usableFallback / ethUsd) * 1e18))
        : 0n;
    return { source: 'fallback', wei: fallbackWei, usd: usableFallback, reason: error };
  }
}
