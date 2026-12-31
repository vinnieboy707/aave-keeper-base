// PURPOSE: Guard rails for the one-time mainnet gas transfer from the operator wallet.
/**
 * Guard rails for the one-time mainnet gas transfer from the operator wallet
 * to the cold owner wallet.
 *
 * Every rule is pure and returns a refusal string instead of throwing, so each
 * one has a test that fails when the rule is removed:
 *
 *   1. chain id 1 on the config and on the RPC;
 *   2. the recipient is the cold owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`;
 *   3. the value is the fixed 0.0008 ETH, never an argument;
 *   4. the value plus the estimated fee at the pinned max fee stays at or below
 *      the 0.001 ETH total cost cap;
 *   5. the operator balance covers value plus fee.
 *
 * This module reads no environment, file, network or clock: the script reads
 * the chain through viem and passes the values in.
 */
import { getAddress, parseEther, type Address } from 'viem';

export const MAINNET_GAS_CHAIN_ID = 1;
export const MAINNET_GAS_OPERATOR: Address = getAddress('0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f');
export const MAINNET_GAS_OWNER: Address = getAddress('0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a');
export const MAINNET_GAS_AMOUNT_WEI: bigint = parseEther('0.0008');
export const MAINNET_GAS_MAX_TOTAL_WEI: bigint = parseEther('0.001');

export interface MainnetGasTransfer {
  /** CHAIN_ID from the config; must be 1. */
  chainId: number;
  /** The chain id the RPC answers; must be 1. */
  rpcChainId: number;
  /** The recipient address the send would use. */
  recipient: Address;
  /** The value in wei the send would use. */
  valueWei: bigint;
  /** Estimated gas units for the transfer. */
  gas: bigint;
  /** Pinned max fee per gas in wei. */
  maxFeePerGas: bigint;
  /** Operator balance in wei at the read before the send. */
  balanceWei: bigint;
}

/** Every reason this transfer must refuse, in one list. Empty means allowed. */
export function mainnetGasTransferRefusals(input: MainnetGasTransfer): string[] {
  const refusals: string[] = [];
  if (input.chainId !== MAINNET_GAS_CHAIN_ID) {
    refusals.push(
      `refusing to send: send-mainnet-gas runs on chain 1 only; CHAIN_ID is ${input.chainId}. Nothing was signed.`,
    );
  }
  if (input.rpcChainId !== MAINNET_GAS_CHAIN_ID) {
    refusals.push(
      `refusing to send: the RPC reports chain ${input.rpcChainId}, expected chain 1 (ethereum). Nothing was signed.`,
    );
  }
  if (input.recipient.toLowerCase() !== MAINNET_GAS_OWNER.toLowerCase()) {
    refusals.push(
      `refusing to send: recipient ${input.recipient} is not the owner address ${MAINNET_GAS_OWNER}. Nothing was signed.`,
    );
  }
  if (input.valueWei !== MAINNET_GAS_AMOUNT_WEI) {
    refusals.push(
      `refusing to send: value must be the fixed amount 0.0008 ETH (${MAINNET_GAS_AMOUNT_WEI} wei), got ${input.valueWei} wei. Nothing was signed.`,
    );
  }
  if (input.gas <= 0n) {
    refusals.push(`refusing to send: the estimated gas ${input.gas} is not usable. Nothing was signed.`);
  }
  if (input.maxFeePerGas <= 0n) {
    refusals.push(
      `refusing to send: the pinned maxFeePerGas ${input.maxFeePerGas} is not usable. Nothing was signed.`,
    );
  }
  if (!refusals.some((line) => line.includes('not usable'))) {
    const feeWei = input.gas * input.maxFeePerGas;
    const totalWei = input.valueWei + feeWei;
    if (totalWei > MAINNET_GAS_MAX_TOTAL_WEI) {
      refusals.push(
        `refusing to send: total cost ${totalWei} wei (value ${input.valueWei} plus max fee ${feeWei}) is above the 0.001 ETH total cost cap ${MAINNET_GAS_MAX_TOTAL_WEI} wei. Nothing was signed.`,
      );
    }
    if (input.balanceWei < totalWei) {
      refusals.push(
        `refusing to send: the operator holds ${input.balanceWei} wei, but value plus estimated gas needs ${totalWei} wei on ethereum. Fund the operator first. Nothing was signed.`,
      );
    }
  }
  return refusals;
}
