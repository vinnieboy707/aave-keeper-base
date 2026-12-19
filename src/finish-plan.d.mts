export const FINISH_CHAIN_ID: 1;
export const FINISH_CONTRACT: '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa';
export const FINISH_OWNER: '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a';
export const FINISH_OPERATOR: '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f';
export const FINISH_ALERT_NTFY_URL: 'https://ntfy.sh';
export const FINISH_ALERT_NTFY_TOPIC: 'chenzo-keeper-7f3a91bd';
export const MIN_SIGNER_ETH_DEFAULT: '0.005';
export const FINISH_TARGET_ETH: '0.005';
export const FINISH_TARGET_WEI: bigint;
export const FINISH_MAX_SEND_WEI: bigint;
export const FINISH_TRANSFER_GAS: bigint;

export interface FundingPlanInput {
  ownerBalanceWei: bigint;
  operatorBalanceWei: bigint;
  gasPriceWei: bigint;
  targetWei?: bigint;
  maxSendWei?: bigint;
  transferGas?: bigint;
}

export interface FundingPlan {
  targetWei: bigint;
  maxSendWei: bigint;
  gasWei: bigint;
  requiredOwnerWei: bigint;
  shortfallWei: bigint;
  sendWei: bigint;
  ownerSufficient: boolean;
  operatorAlreadyFunded: boolean;
}

export function planFunding(input: FundingPlanInput): FundingPlan;

export function mainnetPreflightEnv(env: NodeJS.ProcessEnv, rpcUrl: string): NodeJS.ProcessEnv;
