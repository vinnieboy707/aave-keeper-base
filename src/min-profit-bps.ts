// PURPOSE: Owner-only change of the on-chain profit floor to 1 bps.
/**
 * Owner-only change of the on-chain profit floor to 1 bps.
 *
 * Contract facts (`contracts/FlashLiquidator.sol`):
 * - `setMinProfitBps(uint256)` requires `msg.sender == owner` and reverts only
 *   when the value is above 10,000.
 * - `_profitFloor` returns `(covered * minProfitBps) / 10_000`, and `_settle`
 *   requires `available >= owed + floor` (`NotProfitable`) on top of
 *   `available >= owed` (`RepayShortfall`).
 * - `setMinProfitBps(0)` is accepted by the setter, but makes the floor zero:
 *   a route that only repays the loan (profit 0) then passes. Zero disables the
 *   positive-profit guard, so 1 bps is the safe target, not 0.
 *
 * Source status (m248, 2026-12-21): the 1 bps target is an operator assumption
 * recorded in this repository only (Chenzo, 2026-12-17 22:29 PT). No source URL or stored message exists, so no link is cited.
 *
 * This module builds and checks the call; it does not sign or send.
 * `scripts/set-min-profit-bps.ts` is the owner step.
 */
import { encodeFunctionData, getAddress, isAddress, parseAbi, type Address, type Hex } from 'viem';

/** Cold owner wallet; the only address allowed to send this transaction. */
export const COLD_OWNER = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a' as const satisfies Address;

/** Mainnet chain id required for this change. */
export const MIN_PROFIT_BPS_CHAIN_ID = 1;

/** Live mainnet FlashLiquidator address, with its checksum. */
export const MIN_PROFIT_BPS_CONTRACT = '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa' as const satisfies Address;

/** Lowest non-zero contract value: keeps the on-chain positive-profit guard. */
export const TARGET_MIN_PROFIT_BPS = 1;
/** Contract maximum in `setMinProfitBps`. */
export const MAX_MIN_PROFIT_BPS = 10_000;

/** Narrow owner-tool ABI: only the calls this step needs. */
export const MIN_PROFIT_BPS_ABI = parseAbi([
  'function setMinProfitBps(uint256 minProfitBps)',
  'function owner() view returns (address)',
  'function minProfitBps() view returns (uint256)',
]);

/** Builds `setMinProfitBps(1)` calldata; refuses any other value. */
export function setMinProfitBpsCall(input: { bps?: number } = {}): { bps: number; data: Hex } {
  const bps = input.bps ?? TARGET_MIN_PROFIT_BPS;
  if (!Number.isInteger(bps) || bps < 1 || bps > MAX_MIN_PROFIT_BPS) {
    throw new Error(
      `refusing to build setMinProfitBps(${bps}): the owner step only lowers the floor to 1 bps; 0 disables the on-chain positive-profit guard.`,
    );
  }
  if (bps !== TARGET_MIN_PROFIT_BPS) {
    throw new Error(`refusing to build setMinProfitBps(${bps}): the planned target is 1 bps.`);
  }
  return {
    bps,
    data: encodeFunctionData({
      abi: MIN_PROFIT_BPS_ABI,
      functionName: 'setMinProfitBps',
      args: [BigInt(bps)],
    }),
  };
}

/**
 * Checks the chain, the contract address and its checksum, and the current
 * value before any key or estimate is touched.
 */
export function floorChangeRefusals(input: {
  chainId: number;
  rpcChainId: number;
  contract: string;
  onChainOwner?: string;
  currentBps?: bigint;
}): string[] {
  const refusals: string[] = [];
  if (input.chainId !== MIN_PROFIT_BPS_CHAIN_ID) {
    refusals.push(
      `refusing to sign: this owner step runs on chain ${MIN_PROFIT_BPS_CHAIN_ID}, not chain ${input.chainId}. Nothing was signed.`,
    );
  }
  if (input.rpcChainId !== MIN_PROFIT_BPS_CHAIN_ID) {
    refusals.push(
      `refusing to sign: the RPC reports chain ${input.rpcChainId}, expected ${MIN_PROFIT_BPS_CHAIN_ID}. Nothing was signed.`,
    );
  }
  const raw = input.contract.trim();
  if (!isAddress(raw, { strict: false })) {
    refusals.push(
      `refusing to sign: contract ${raw} is not an address. Use ${MIN_PROFIT_BPS_CONTRACT}. Nothing was signed.`,
    );
  } else {
    const contract = getAddress(raw.toLowerCase());
    if (raw !== contract) {
      refusals.push(
        `refusing to sign: contract ${raw} does not have a valid checksum (${contract}). Nothing was signed.`,
      );
    } else if (contract !== MIN_PROFIT_BPS_CONTRACT) {
      refusals.push(
        `refusing to sign: contract ${contract} is not mainnet FlashLiquidator ${MIN_PROFIT_BPS_CONTRACT}. Nothing was signed.`,
      );
    }
  }
  if (input.onChainOwner !== undefined) {
    if (!isAddress(input.onChainOwner, { strict: false })) {
      refusals.push(`refusing to sign: owner() returned "${input.onChainOwner}", which is not an address. Nothing was signed.`);
    } else if (getAddress(input.onChainOwner.toLowerCase()) !== getAddress(COLD_OWNER.toLowerCase())) {
      refusals.push(
        `refusing to sign: the contract owner is ${getAddress(input.onChainOwner.toLowerCase())}, not the cold owner ${COLD_OWNER}. Nothing was signed.`,
      );
    }
  }
  if (input.currentBps !== undefined && input.currentBps > BigInt(MAX_MIN_PROFIT_BPS)) {
    refusals.push(
      `refusing to sign: minProfitBps() reads ${input.currentBps}, above the contract maximum ${MAX_MIN_PROFIT_BPS}. Nothing was signed.`,
    );
  }
  return refusals;
}

/** After the receipt, minProfitBps() must read back the target. */
export function floorReadbackRefusal(input: { readBps: bigint; expectedBps?: bigint }): string | undefined {
  const expected = input.expectedBps ?? BigInt(TARGET_MIN_PROFIT_BPS);
  if (input.readBps === expected) return undefined;
  return `minProfitBps() reads ${input.readBps} after the receipt, expected ${expected}: the floor change did not take.`;
}
