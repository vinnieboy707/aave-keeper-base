// PURPOSE: Mainnet allowlist approval record for the weETH/WETH 0.05% pool (m341).
/**
 * Mainnet allowlist approval record for the weETH/WETH 0.05% pool (m341).
 *
 * Chenzo said yes to the m330 ask on 2026-12-24. The mainnet FlashLiquidator
 * (`0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`, chain 1) is owner-set: the
 * path is allowed only after the owner sends `setPathAllowed(path, true)`.
 * This module prepares the exact transaction and never signs or sends it.
 *
 * The path bytes are mainnet token addresses in Uniswap V3 order: weETH,
 * the 500 fee in three bytes, then WETH. No value here comes from Base.
 */
import { concat, encodeFunctionData, keccak256, numberToHex, parseAbi, type Address, type Hex } from 'viem';

export const MAINNET_CHAIN_ID = 1;
export const MAINNET_FLASH_LIQUIDATOR: Address = '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa';
export const MAINNET_WEETH: Address = '0xCd5fE23C85820F7B72D0926FC9b05b43E359b7ee';
export const MAINNET_WETH: Address = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
/** The mainnet weETH/WETH 0.05% Uniswap V3 pool the m330 report measured. */
export const MAINNET_WEETH_WETH_005_POOL: Address = '0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3';
/** Fee tier in hundredths of a bip: 500 = 0.05%. */
export const WEETH_WETH_005_FEE = 500;

export const OWNER_SET_PATH_ALLOWED_ABI = parseAbi([
  'function setPathAllowed(bytes path, bool allowed)',
]);

export interface MainnetAllowlistTx {
  chainId: number;
  target: Address;
  functionName: 'setPathAllowed';
  args: { path: Hex; allowed: boolean };
  pathBytes: Hex;
  pathHash: Hex;
  selector: Hex;
  calldata: Hex;
}

/** The exact mainnet path bytes: weETH + 0.05% fee + WETH. */
export function weethWeth005Path(): Hex {
  return concat([MAINNET_WEETH, numberToHex(WEETH_WETH_005_FEE, { size: 3 }), MAINNET_WETH]).toLowerCase() as Hex;
}

/**
 * The owner transaction for the mainnet allowlist. Pure function: it encodes
 * and hashes, and does not read a key, a nonce, a gas price or a chain.
 */
export function prepareMainnetWeeth005AllowTx(): MainnetAllowlistTx {
  const pathBytes = weethWeth005Path();
  const calldata = encodeFunctionData({
    abi: OWNER_SET_PATH_ALLOWED_ABI,
    functionName: 'setPathAllowed',
    args: [pathBytes, true],
  });
  return {
    chainId: MAINNET_CHAIN_ID,
    target: MAINNET_FLASH_LIQUIDATOR,
    functionName: 'setPathAllowed',
    args: { path: pathBytes, allowed: true },
    pathBytes,
    pathHash: keccak256(pathBytes),
    selector: calldata.slice(0, 10) as Hex,
    calldata,
  };
}
