// PURPOSE: Alive, hurting and dead from real numbers.
/**
 * Alive, hurting and dead from real numbers.
 *
 * - alive: net profit over the window is strictly positive, losses stay below
 *   the set share of the wallet, and the wallet can pay gas for one more try;
 * - hurting: the window net is not positive, or losses reach the set share of
 *   the wallet, but the wallet can still pay gas;
 * - dead: the wallet is zero or cannot pay gas for one more attempt. The
 *   runner stops and reports to Chenzo.
 */
export type RunnerHealth = 'alive' | 'hurting' | 'dead';

export interface RunnerHealthInput {
  /** Net profit over the runner window in USD; negative means a loss. */
  windowNetUsd: number;
  /** Current owner wallet balance in USD, from a real read. */
  walletBalanceUsd: number;
  /** Gas needed for one more attempt in USD, from a real read or estimate. */
  gasPerAttemptUsd: number;
  /** Loss share of the wallet (0..1) at which the wallet is hurting. */
  hurtingLossShare?: number;
}

export interface RunnerHealthResult {
  state: RunnerHealth;
  windowNetUsd: number;
  walletBalanceUsd: number;
  gasPerAttemptUsd: number;
  lossUsd: number;
  lossShare: number;
  hurtingLossShare: number;
  canAttempt: boolean;
  mustStop: boolean;
  reportToChenzo: boolean;
  reason: string;
}

function finite(name: string, value: number): void {
  if (!Number.isFinite(value)) throw new Error(`runner health: ${name} must be a finite number, got ${String(value)}`);
}

export const DEFAULT_HURTING_LOSS_SHARE = 0.2;

export function evaluateRunnerHealth(input: RunnerHealthInput): RunnerHealthResult {
  finite('windowNetUsd', input.windowNetUsd);
  finite('walletBalanceUsd', input.walletBalanceUsd);
  finite('gasPerAttemptUsd', input.gasPerAttemptUsd);
  if (input.walletBalanceUsd < 0) throw new Error('runner health: walletBalanceUsd must not be negative');
  if (input.gasPerAttemptUsd < 0) throw new Error('runner health: gasPerAttemptUsd must not be negative');
  const hurtingLossShare = input.hurtingLossShare ?? DEFAULT_HURTING_LOSS_SHARE;
  finite('hurtingLossShare', hurtingLossShare);
  if (hurtingLossShare <= 0 || hurtingLossShare > 1) {
    throw new Error('runner health: hurtingLossShare must be greater than 0 and at most 1');
  }

  const lossUsd = Math.max(0, -input.windowNetUsd);
  const lossShare = input.walletBalanceUsd > 0 ? lossUsd / input.walletBalanceUsd : lossUsd > 0 ? 1 : 0;
  // A wallet at zero cannot make any flash loan; a wallet below one attempt's
  // gas cannot pay for one more attempt.
  const dead = input.walletBalanceUsd <= 0 || input.walletBalanceUsd < input.gasPerAttemptUsd;
  if (dead) {
    const reason =
      input.walletBalanceUsd <= 0
        ? `wallet is ${input.walletBalanceUsd} USD: zero balance cannot make another flash loan`
        : `wallet ${input.walletBalanceUsd} USD cannot pay gas ${input.gasPerAttemptUsd} USD for one more attempt`;
    return {
      state: 'dead',
      windowNetUsd: input.windowNetUsd,
      walletBalanceUsd: input.walletBalanceUsd,
      gasPerAttemptUsd: input.gasPerAttemptUsd,
      lossUsd,
      lossShare,
      hurtingLossShare,
      canAttempt: false,
      mustStop: true,
      reportToChenzo: true,
      reason,
    };
  }

  const hurting = input.windowNetUsd <= 0 || lossShare >= hurtingLossShare;
  if (hurting) {
    const reason =
      lossShare >= hurtingLossShare
        ? `losses ${lossUsd} USD are ${(lossShare * 100).toFixed(2)}% of wallet, at or above the ${(hurtingLossShare * 100).toFixed(2)}% hurting share`
        : `window net ${input.windowNetUsd} USD is not positive; wallet can still pay gas`;
    return {
      state: 'hurting',
      windowNetUsd: input.windowNetUsd,
      walletBalanceUsd: input.walletBalanceUsd,
      gasPerAttemptUsd: input.gasPerAttemptUsd,
      lossUsd,
      lossShare,
      hurtingLossShare,
      canAttempt: true,
      mustStop: false,
      reportToChenzo: false,
      reason,
    };
  }

  return {
    state: 'alive',
    windowNetUsd: input.windowNetUsd,
    walletBalanceUsd: input.walletBalanceUsd,
    gasPerAttemptUsd: input.gasPerAttemptUsd,
    lossUsd,
    lossShare,
    hurtingLossShare,
    canAttempt: true,
    mustStop: false,
    reportToChenzo: false,
    reason: `window net ${input.windowNetUsd} USD is positive and losses stay below the hurting share`,
  };
}
