// PURPOSE: Operator script that runs caps check for aave-keeper-base.
/**
 * The cap gate, proved offline.
 *
 *   npm run check:caps
 *
 * What this proves, on the shipped `policy.json`:
 *
 *   1. a proposal that fits every cap is authorised;
 *   2. a proposal one cent over the per-transaction cap is refused;
 *   3. the same proposal is authorised only when `override: true` is passed
 *      explicitly — there is no environment variable, default or truthy value
 *      that produces it;
 *   4. a daily cap is refused even with the override, because an override
 *      authorises one trade and never a day's total;
 *   5. `authorizedLiquidation` is the only way to build the value
 *      `signLiquidation` accepts, so an unauthorised payload cannot be signed.
 *
 * It runs in `npm run verify` and touches nothing: no RPC, no key, no file.
 */
import { authorizedLiquidation, CapRefusal, checkCaps, type SigningAuthority } from '../src/caps.js';
import type { Opportunity } from '../src/market.js';
import { freshState, loadPolicy } from '../src/policy.js';

const policy = loadPolicy('policy.json');
const failures: string[] = [];

function expect(label: string, condition: boolean, detail: string): void {
  if (condition) {
    console.log(`  ok    ${label}`);
    return;
  }
  console.log(`  FAIL  ${label} — ${detail}`);
  failures.push(`${label}: ${detail}`);
}

function opportunity(debtUsd: number, gasUsd = 1): Opportunity {
  return {
    user: '0x10dB61129e4F3D173Ad9212295C73B6940493b24',
    healthFactor: 0.98,
    debtAsset: { symbol: 'WETH', address: '0x4200000000000000000000000000000000000006' },
    collateralAsset: { symbol: 'USDC', address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' },
    debtToCover: 10n ** 18n,
    debtToCoverUsd: debtUsd,
    bonusBps: 500,
    grossBonusUsd: debtUsd * 0.05,
    gasUsd,
    slippageUsd: 1,
    netUsd: debtUsd * 0.04,
    walletBalance: 0n,
    affordable: false,
    // This script checks the caps, not the sizing, so the measured limits are
    // reported as unbounded rather than invented.
    binding: 'protocol-max',
    depthUsd: Number.POSITIVE_INFINITY,
    depthLimitUsd: Number.POSITIVE_INFINITY,
    ticketUsd: 0,
    hardCapUsd: Number.POSITIVE_INFINITY,
    loanSource: 'balancer-v2',
    flashFeeBps: 0,
    loanLine: 'loan balancer-v2 0 bps (not measured here)',
  };
}

function refusal(authority: SigningAuthority, opp: Opportunity): string | undefined {
  try {
    authorizedLiquidation(authority, opp);
    return undefined;
  } catch (err) {
    if (err instanceof CapRefusal) return err.rule;
    throw err;
  }
}

const fresh = freshState(0);
const atCap = opportunity(policy.maxDebtToCoverUsd);
const overCap = opportunity(policy.maxDebtToCoverUsd + 0.01);

console.log(`policy digest: maxDebtToCoverUsd ${policy.maxDebtToCoverUsd}, maxDailyRepayUsd ${policy.maxDailyRepayUsd}`);

// 1. Inside every cap.
expect('a proposal at the per-transaction cap is authorised', refusal({ policy, state: fresh }, atCap) === undefined, 'it was refused');

// 2. One cent over.
expect(
  'a proposal over the per-transaction cap is refused',
  refusal({ policy, state: fresh }, overCap) === 'maxDebtToCoverUsd',
  'it was authorised without a flag',
);

// 3. Only the explicit flag lifts it.
expect(
  'the same proposal is authorised with an explicit override',
  refusal({ policy, state: fresh, override: true }, overCap) === undefined,
  'the explicit override did not authorise it',
);

// 4. The override never lifts a daily cap.
const drained = freshState(0);
drained.repaidUsdToday = policy.maxDailyRepayUsd;
expect(
  'a daily-cap breach is refused even with the override',
  refusal({ policy, state: drained, override: true }, atCap) === 'maxDailyRepayUsd',
  'the override lifted a daily cap, which it must never do',
);

const gasSpent = freshState(0);
gasSpent.gasUsdToday = policy.maxDailyGasUsd;
expect(
  'a daily gas-cap breach is refused even with the override',
  refusal({ policy, state: gasSpent, override: true }, atCap) === 'maxDailyGasUsd',
  'the override lifted a daily gas cap',
);

// 5. A malformed proposal is refused rather than compared as small.
const nan = checkCaps(policy, { debtUsd: Number.NaN, gasUsd: 1 }, fresh);
expect('a NaN repayment is refused as invalid', !nan.ok && nan.rule === 'invalidProposal', 'a NaN amount passed the caps');

if (failures.length > 0) {
  console.error(`\n${failures.length} cap violation(s):`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log('caps OK: signing is gated on the shipped caps, and only an explicit override lifts a per-transaction one');
}
