/**
 * The mainnet finish constants and the owner funding arithmetic.
 *
 * Shared by the finish command (`src/phone-finish.ts`) and the read-only status
 * command (`scripts/mainnet-status.mjs`). Plain ESM so `node` can import it
 * without a TypeScript loader; one formula, never two copies.
 */
export const FINISH_CHAIN_ID = 1;
export const FINISH_CONTRACT = '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa';
export const FINISH_OWNER = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a';
export const FINISH_OPERATOR = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f';
/** The mainnet phone alert channel, baked into keeperStartEnv and the preflight env below. */
export const FINISH_ALERT_NTFY_URL = 'https://ntfy.sh';
export const FINISH_ALERT_NTFY_TOPIC = 'chenzo-keeper-7f3a91bd';
/**
 * The keeper signer gas floor default (`MIN_SIGNER_ETH` in src/config.ts and
 * `signerFloorWei` in src/phone-command.ts) and the finish funding target are
 * one number: 0.005 ETH. The finish target never exceeds the signer floor.
 */
export const MIN_SIGNER_ETH_DEFAULT = '0.005';
export const FINISH_TARGET_ETH = MIN_SIGNER_ETH_DEFAULT;
export const FINISH_TARGET_WEI = 5_000_000_000_000_000n;
export const FINISH_MAX_SEND_WEI = FINISH_TARGET_WEI;
export const FINISH_TRANSFER_GAS = 21_000n;

/**
 * The read-only preflight env for the mainnet phone path.
 *
 * It carries the same baked settings keeperStartEnv uses (chain, roles, dry run
 * and the alert channel) plus the RPC URL the caller resolved, so a readiness
 * read from `status:mainnet` or `gate:100` gives the same rows as the phone.
 * The baked values win over the caller's copy so a stray shell value cannot
 * change what the readiness check reads — and so `alert configuration` does
 * not fail on a clean host just because the command did not pass the channel.
 */
export function mainnetPreflightEnv(env, rpcUrl) {
  return {
    ...env,
    CHAIN_ID: String(FINISH_CHAIN_ID),
    RPC_URL: rpcUrl,
    DRY_RUN: 'true',
    OWNER_ADDRESS: FINISH_OWNER,
    OPERATOR_ADDRESS: FINISH_OPERATOR,
    ALERT_NTFY_URL: FINISH_ALERT_NTFY_URL,
    ALERT_NTFY_TOPIC: FINISH_ALERT_NTFY_TOPIC,
  };
}

/**
 * The one funding formula:
 *   send = min(maxSend, max(0, target - operatorBalance))
 *   gas = send == 0 ? 0 : transferGas * gasPrice
 *   requiredOwner = send == 0 ? 0 : send + gas
 *   shortfall = max(0, requiredOwner - ownerBalance)
 *
 * The owner never has to hold the full target when the operator already holds
 * part of it; when the operator already holds the target, the send is zero,
 * the owner requirement is zero, and no transfer is needed.
 */
export function planFunding(input) {
  const targetWei = input.targetWei ?? FINISH_TARGET_WEI;
  const maxSendWei = input.maxSendWei ?? FINISH_MAX_SEND_WEI;
  const transferGas = input.transferGas ?? FINISH_TRANSFER_GAS;
  if (
    input.ownerBalanceWei < 0n ||
    input.operatorBalanceWei < 0n ||
    input.gasPriceWei < 0n ||
    targetWei < 0n ||
    transferGas < 0n
  ) {
    throw new Error('funding inputs cannot be negative');
  }
  if (maxSendWei > FINISH_MAX_SEND_WEI) {
    throw new Error(`the send cap cannot be above ${FINISH_TARGET_ETH} ETH`);
  }
  if (maxSendWei < 0n) throw new Error('the send cap cannot be negative');
  const gapWei = input.operatorBalanceWei >= targetWei ? 0n : targetWei - input.operatorBalanceWei;
  const sendWei = gapWei > maxSendWei ? maxSendWei : gapWei;
  const gasWei = sendWei === 0n ? 0n : transferGas * input.gasPriceWei;
  const requiredOwnerWei = sendWei === 0n ? 0n : sendWei + gasWei;
  const shortfallWei = input.ownerBalanceWei >= requiredOwnerWei ? 0n : requiredOwnerWei - input.ownerBalanceWei;
  return {
    targetWei,
    maxSendWei,
    gasWei,
    requiredOwnerWei,
    shortfallWei,
    sendWei,
    ownerSufficient: shortfallWei === 0n,
    operatorAlreadyFunded: gapWei === 0n,
  };
}
