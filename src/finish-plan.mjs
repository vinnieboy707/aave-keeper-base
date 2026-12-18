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
export const FINISH_TARGET_WEI = 125_000_000_000_000_000n;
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
 *   gas = transferGas * gasPrice
 *   requiredOwner = target + gas
 *   shortfall = max(0, requiredOwner - ownerBalance)
 *   send = min(maxSend, max(0, target - operatorBalance))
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
    throw new Error('the send cap cannot be above 0.125 ETH');
  }
  if (maxSendWei < 0n) throw new Error('the send cap cannot be negative');
  const gasWei = transferGas * input.gasPriceWei;
  const requiredOwnerWei = targetWei + gasWei;
  const shortfallWei = input.ownerBalanceWei >= requiredOwnerWei ? 0n : requiredOwnerWei - input.ownerBalanceWei;
  const gapWei = input.operatorBalanceWei >= targetWei ? 0n : targetWei - input.operatorBalanceWei;
  const sendWei = gapWei > maxSendWei ? maxSendWei : gapWei;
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
