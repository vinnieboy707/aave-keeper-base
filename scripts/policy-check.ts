// PURPOSE: Operator script that runs policy check for aave-keeper-base.
/** Prints the policy that would actually be enforced, plus persisted state. */
import { killSwitchEngaged, loadPolicy, loadState, policyDigest } from '../src/policy.js';

const policy = loadPolicy();
const state = loadState();

const rows: Array<[string, string]> = [
  ['digest', policyDigest(policy)],
  ['maxDebtToCoverUsd', `$${policy.maxDebtToCoverUsd}`],
  ['maxDailyRepayUsd', `$${policy.maxDailyRepayUsd}`],
  ['maxDailyGasUsd', `$${policy.maxDailyGasUsd}`],
  ['minProfitOverGasUsd', `$${policy.minProfitOverGasUsd} over gas`],
  ['maxGasPriceGwei', `${policy.maxGasPriceGwei} gwei`],
  ['maxPriorityFeeGwei', `${policy.maxPriorityFeeGwei} gwei`],
  ['maxHealthFactor', policy.maxHealthFactor.toString()],
  ['minHealthFactor', policy.minHealthFactor.toString()],
  ['maxSlippageBps', `${policy.maxSlippageBps} bps`],
  ['minBonusBps', `${policy.minBonusBps} bps`],
  ['maxGasUsd', `$${policy.maxGasUsd}`],
  ['tipShareBps', `${policy.tipShareBps} bps of headroom`],
  ['maxTipShareBps', `${policy.maxTipShareBps} bps`],
  ['tipEscalationStepBps', `${policy.tipEscalationStepBps} bps per lost race`],
  ['maxFlashFeeBps', `${policy.maxFlashFeeBps} bps`],
  ['requirePayoutVerification', policy.requirePayoutVerification ? 'yes' : 'no'],
  ['maxConsecutiveFailures', policy.maxConsecutiveFailures.toString()],
  ['cooldownMs', `${policy.cooldownMs} ms`],
  ['requireFlashFunding', policy.requireFlashFunding ? 'yes' : 'no'],
  ['requireOperatorSeparation', policy.requireOperatorSeparation ? 'yes' : 'no'],
  ['allowedDebtAssets', policy.allowedDebtAssets.length === 0 ? 'any' : policy.allowedDebtAssets.join(', ')],
  ['allowedCollateralAssets', policy.allowedCollateralAssets.length === 0 ? 'any' : policy.allowedCollateralAssets.join(', ')],
  ['repaidToday', `$${state.repaidUsdToday.toFixed(2)}`],
  ['gasUsdToday', `$${(state.gasUsdToday ?? 0).toFixed(2)}`],
  ['consecutiveFailures', state.consecutiveFailures.toString()],
  ['raceLosses', state.raceLosses.toString()],
  ['halted', state.halted ? `yes (${state.haltReason ?? 'unknown'})` : 'no'],
  ['kill switch', killSwitchEngaged() ? 'ENGAGED' : 'clear'],
];

for (const [key, value] of rows) console.log(`${key.padEnd(24)} ${value}`);

if (state.halted || killSwitchEngaged()) {
  console.error('\nkeeper would refuse to run in this state');
  process.exitCode = 1;
}
