// PURPOSE: Balancer's flash-loan fee, read rather than assumed.
/**
 * Balancer's flash-loan fee, read rather than assumed.
 *
 * The Vault charges `feeAmounts[0]` on a flash loan, and the percentage behind
 * it is set by Balancer governance on the protocol fee collector. The keeper used
 * to price a Balancer borrow at a hardcoded 0 bps, which is right today and wrong
 * the day governance moves it: the swap's `amountOutMinimum` would be priced
 * against `owed` alone, the swap would return less than `owed + fee`, and the
 * contract would revert `NotProfitable` with the flash loan already live.
 *
 * So the fee is read, cached for `FLASH_FEE_MAX_AGE_MS`, and carried into sizing:
 *
 *   - Vault `getProtocolFeesCollector()` → the collector, or the zero address;
 *   - collector `getFlashLoanFeePercentage()` → a WAD (1e18 = 100%);
 *   - bps is that value floored to whole bps, which never understates a fee that
 *     is not a whole number of bps by more than 0.999 of one.
 *
 * A zero collector means no fee, which is a reading, not a failure. A read that
 * throws or returns something impossible is a failure, and the caller prices the
 * borrow at `maxFlashFeeBps` (the hard stop) rather than at zero: an unmeasured
 * fee must never be the cheap assumption.
 */
import { zeroAddress, type Address } from 'viem';
import type { KeeperClient } from './chain.js';

/** Balancer V2 Vault on Base: the only lender the deployed contract can use. */
export const BALANCER_V2_VAULT: Address = '0xBA12222222228d8Ba445958a75a0704d566BF2C8';

/** How long a measured fee is reused before it is read again. */
export const FLASH_FEE_MAX_AGE_MS = 300_000;

/** The policy stop, used as the assumed fee when the read fails. */
export const DEFAULT_MAX_FLASH_FEE_BPS = 10;

/** 100% in WAD, the largest fee the collector can report. */
const WAD = 10n ** 18n;

const vaultAbi = [
  {
    type: 'function',
    name: 'getProtocolFeesCollector',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'address' }],
  },
] as const;

const collectorAbi = [
  {
    type: 'function',
    name: 'getFlashLoanFeePercentage',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
  },
] as const;

/**
 * A WAD fee as whole bps, or undefined when the value cannot be a fee.
 *
 * `undefined` is the failure the caller must see: a value above 100%, a negative
 * one, or a number that does not survive the conversion is not "nearly free".
 */
export function parseFlashFeeBps(raw: bigint): number | undefined {
  if (typeof raw !== 'bigint') return undefined;
  if (raw < 0n || raw > WAD) return undefined;
  const bps = Number((raw * 10_000n) / WAD);
  if (!Number.isFinite(bps) || bps < 0 || bps > 10_000) return undefined;
  return bps;
}

export type FlashFeeReading =
  | { ok: true; bps: number; collector: Address }
  | { ok: false; reason: string };

function message(err: unknown): string {
  return err instanceof Error ? err.message.split('\n')[0] ?? err.name : String(err);
}

/**
 * The Vault's live flash fee, in bps.
 *
 * Two reads, each able to fail on its own, and both failures are named: the
 * caller decides what an unreadable fee costs, and this module never answers
 * "free" because a call threw.
 */
export async function readBalancerFlashFeeBps(client: KeeperClient): Promise<FlashFeeReading> {
  let collector: Address;
  try {
    collector = await client.readContract({
      address: BALANCER_V2_VAULT,
      abi: vaultAbi,
      functionName: 'getProtocolFeesCollector',
    });
  } catch (err) {
    return { ok: false, reason: `getProtocolFeesCollector failed: ${message(err)}` };
  }
  if (collector === zeroAddress) {
    // No collector is the Vault saying it has no protocol fee, which is a real
    // answer and not a failed read.
    return { ok: true, bps: 0, collector };
  }

  let raw: bigint;
  try {
    raw = await client.readContract({
      address: collector,
      abi: collectorAbi,
      functionName: 'getFlashLoanFeePercentage',
    });
  } catch (err) {
    return { ok: false, reason: `getFlashLoanFeePercentage failed on ${collector}: ${message(err)}` };
  }

  const bps = parseFlashFeeBps(raw);
  if (bps === undefined) {
    return { ok: false, reason: `${collector} reported an impossible flash fee of ${raw.toString()} WAD` };
  }
  return { ok: true, bps, collector };
}
