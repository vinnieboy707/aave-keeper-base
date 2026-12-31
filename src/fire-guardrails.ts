// PURPOSE: Fire guardrails: the ten rules that protect a burning keeper and keep it.
/**
 * Fire guardrails: the ten rules that protect a burning keeper and keep it
 * burning. Every rule has one name, one parameter with its source and California
 * read time, the code that enforces it, what happens on a trip, and a test.
 *
 * The values are not guesses. They come from policy.json, measured Base/chain
 * facts already in the repository, the existing revert taxonomy, or Chenzo's
 * stated order of 2026-12-26 20:19 PST. When a needed number is missing or a
 * read failed, the rule refuses instead of substituting zero or a new value.
 */
import { ownerCallDryRun } from './allow-paths.js';
import { policyFor, type RevertCode } from './revert-taxonomy.js';

export interface FireGuardrail {
  id: string;
  name: string;
  parameter: string;
  source: string;
  sourceReadAtPt: string;
  enforcedBy: string;
  onTrip: string;
  test: string;
}

/** One attempt of gas is the wallet floor; read live, never a fixed dollar amount. */
export const WALLET_FLOOR_GAS_ATTEMPTS = 1;
/** policy.json maxGasUsd, 2026-12-21 PT (docs/POLICY.md:21). */
export const PER_ATTEMPT_GAS_CAP_USD = 300;
/** policy.json maxDailyGasUsd, 2026-12-21 PT (docs/POLICY.md:13). */
export const DAILY_GAS_CAP_USD = 1000;
/** Chenzo's stated operator hard ceiling until he releases his $150. */
export const OPERATOR_HARD_CEILING_USD = 150;
/** policy.json maxConsecutiveFailures = 3 (docs/POLICY.md:28, 2026-12-21 PT). */
export const LOSS_STREAK_LIMIT = 3;
/** Existing shortest route backoff in src/revert-taxonomy.ts (net_not_positive, 1 min). */
export const LOSS_STREAK_COLD_MIN_MS = 60_000;
/** config.ts depthShareBps = 5000 (half the measured pool depth, 2026-12-10 comment). */
export const DEPTH_SHARE_BPS = 5000;
/** Existing revert-taxonomy sizeFactor 0.5; restore is the inverse, 2x. */
export const SIZE_HALVE_FACTOR = 0.5;
export const SIZE_RESTORE_FACTOR = 2;
/** TIMING.maxObservationLagMs = 4000 ms (src/timing.ts; Base 200 ms block, docs.base.org). */
export const PRICE_FRESH_MAX_AGE_MS = 4000;
/** policy.json maxSlippageBps = 100 (docs/POLICY.md:19, 2026-12-21 PT). */
export const PRICE_AGREEMENT_MAX_GAP_BPS = 100;
/** ACTIVE_LISTENING_MAX_AGE_MS = 30000 (src/active-listening.ts; docs/INDEX.md:348). */
export const KILL_HEARTBEAT_MAX_AGE_MS = 30_000;

const READ_NOW_PT = '2026-12-26 22:10 PST (2026-12-27 06:10 UTC)';

export const FIRE_GUARDRAILS: readonly FireGuardrail[] = [
  {
    id: 'wallet-floor',
    name: 'Wallet floor',
    parameter: 'walletBalanceUsd >= gasPerAttemptUsd (1 live gas attempt); wallet at or below zero is dead',
    source: 'Live gas cost read from src/runner-health.ts gasPerAttemptUsd; dead stops before any quote',
    sourceReadAtPt: READ_NOW_PT,
    enforcedBy: 'src/runner-health.ts evaluateRunnerHealth; src/continuous-runner.ts dead branch',
    onTrip: 'state dead; no quote, no dry run and no submit; report to Chenzo once and stop',
    test: 'tests/runner-health.test.ts dead cases; tests/fire-guardrails.test.ts',
  },
  {
    id: 'gas-caps',
    name: 'Per-attempt and daily gas caps with operator ceiling',
    parameter: 'per-attempt <= min(maxGasUsd 300 USD, operator ceiling 150 USD, operator balance); daily <= min(maxDailyGasUsd 1000 USD, operator ceiling 150 USD, operator balance)',
    source: 'policy.json maxGasUsd 300 and maxDailyGasUsd 1000 (docs/POLICY.md:13,21, read 2026-12-21 PT); Chenzo order 2026-12-26 20:19 PST: operator balance is the hard ceiling until he releases his $150',
    sourceReadAtPt: '2026-12-26 20:19 PST (Chenzo order); 2026-12-21 PT (policy read)',
    enforcedBy: 'src/fire-guardrails.ts evaluateGasCaps; src/continuous-runner.ts before submit',
    onTrip: 'refuse gas_cap or daily_gas_cap; no dry run and no send; back off and halve the size',
    test: 'tests/fire-guardrails.test.ts gas cap cases; tests/continuous-runner.test.ts',
  },
  {
    id: 'loss-streak',
    name: 'Loss streak breaker and pair blacklist',
    parameter: 'N=3 consecutive reverts on one route; route goes cold for the route rule existing backoff (1 to 60 minutes); second cold trip blacklists the pair until Chenzo clears it',
    source: 'policy.json maxConsecutiveFailures 3 (docs/POLICY.md:28, read 2026-12-21 PT); cold time from src/revert-taxonomy.ts cooldownMinutes (existing written response)',
    sourceReadAtPt: READ_NOW_PT,
    enforcedBy: 'src/fire-guardrails.ts evaluateLossStreak; src/continuous-runner.ts refusal path and findEligible',
    onTrip: 'routeBackoffUntilMs set to now + cold time; second trip sets pairBlacklist=true and no further quote or send for that pair',
    test: 'tests/fire-guardrails.test.ts loss streak and blacklist cases; tests/continuous-runner.test.ts',
  },
  {
    id: 'size-discipline',
    name: 'Size discipline',
    parameter: 'size <= min(poolDepthUsd * depthShareBps 5000/10000, lenderLimitUsd) * sizeMultiplier; halve 0.5 while hurting; restore 2x capped 1 only after a measured win',
    source: 'src/config.ts depthShareBps 5000 (half the measured pool depth comment, 2026-12-10); src/revert-taxonomy.ts sizeFactor 0.5; measured win is a verified receipt with owner profit',
    sourceReadAtPt: READ_NOW_PT,
    enforcedBy: 'src/fire-guardrails.ts evaluateSize; src/continuous-runner.ts before dry run and success path',
    onTrip: 'refuse size_limit; no dry run and no send; halve while hurting; missing depth or lender limit refuses rather than guesses',
    test: 'tests/fire-guardrails.test.ts size cases; tests/continuous-runner.test.ts',
  },
  {
    id: 'price-freshness',
    name: 'Price freshness and two-block agreement',
    parameter: 'two reads at different blocks; each read age <= 4000 ms; net gap <= 100 bps; both nets clear every fee and the profit bar',
    source: 'src/timing.ts maxObservationLagMs 4000 (Base 200 ms block, docs.base.org); policy.json maxSlippageBps 100 (docs/POLICY.md:19, read 2026-12-21 PT); cold hold 5 minutes from src/revert-taxonomy.ts price_adverse',
    sourceReadAtPt: READ_NOW_PT,
    enforcedBy: 'src/fire-guardrails.ts evaluatePriceFreshness; src/continuous-runner.ts quote path',
    onTrip: 'refuse stale_feed or quote_inconsistent; pair is put on hold and no dry run or send runs',
    test: 'tests/fire-guardrails.test.ts price freshness cases; tests/continuous-runner.test.ts',
  },
  {
    id: 'allowlist',
    name: 'Allowlist and owner-only profit',
    parameter: 'routeAllowed=true, lenderAllowed=true, lenderDocsIngested=true, forkDryRunPassed=true, profitRecipient=owner; a new route stays blocked until all hold',
    source: 'contracts/FlashLiquidator.sol allowlist; src/allow-paths.ts; docs/ALLOW-PATHS-MAINNET.md; fork dry run gate scripts/fork-mainnet.ts',
    sourceReadAtPt: READ_NOW_PT,
    enforcedBy: 'src/fire-guardrails.ts evaluateAllowlist; src/continuous-runner.ts before dry run; verifySubmissionReceipt owner check',
    onTrip: 'refuse allowlist_refused; no dry run and no send; unknown flag refuses',
    test: 'tests/fire-guardrails.test.ts allowlist cases; tests/continuous-runner.test.ts',
  },
  {
    id: 'chenzo-money-gate',
    name: 'Money moves stay Chenzo\'s',
    parameter: 'owner command, contract change or spend needs --confirm, chenzoConfirmed=true and allowSubmit=true with DRY_RUN=false; --dry-run always refuses',
    source: 'Chenzo order 2026-12-26 20:19 PST; existing src/allow-paths.ts ownerCallDryRun and src/arbitrage.ts send gate',
    sourceReadAtPt: '2026-12-26 20:19 PST (Chenzo order)',
    enforcedBy: 'src/fire-guardrails.ts evaluateMoneyMove; src/continuous-runner.ts chenzo gate; src/allow-paths.ts ownerCallDryRun',
    onTrip: 'refuse chenzo_gate; no sign, no send and no contract change; dry run stays the default',
    test: 'tests/fire-guardrails.test.ts money gate cases; tests/continuous-runner.test.ts',
  },
  {
    id: 'kill-switch',
    name: 'Kill switch and host faults',
    parameter: 'STOP file, hostFailure, rateLimited, or heartbeat age above 30000 ms or missing heartbeat trips the switch',
    source: 'src/policy.ts killSwitchEngaged STOP file; src/active-listening.ts ACTIVE_LISTENING_MAX_AGE_MS 30000 (docs/INDEX.md:348)',
    sourceReadAtPt: READ_NOW_PT,
    enforcedBy: 'src/fire-guardrails.ts evaluateKillSwitch; src/continuous-runner.ts checked every cycle and every loop pass; scripts/continuous-runner.ts heartbeat wiring',
    onTrip: 'code kill_switch; stop firing at once; leave positions untouched; no quote, dry run or submit',
    test: 'tests/fire-guardrails.test.ts kill switch cases; tests/continuous-runner.test.ts',
  },
  {
    id: 'runner-health',
    name: 'Alive, hurting and dead with dead report',
    parameter: 'alive = positive window net and losses below 20% hurting share; hurting = non-positive net or loss share >= 20% while gas can be paid; dead = wallet <= 0 or wallet < gas for one attempt',
    source: 'src/runner-health.ts DEFAULT_HURTING_LOSS_SHARE 0.2 and evaluateRunnerHealth; src/continuous-runner.ts reportToChenzo once',
    sourceReadAtPt: READ_NOW_PT,
    enforcedBy: 'src/runner-health.ts; src/continuous-runner.ts refreshHealth and reportDeadIfNeeded',
    onTrip: 'dead stops and reports once; hurting halves size and can still attempt; alive restores size after a measured win',
    test: 'tests/runner-health.test.ts; tests/continuous-runner.test.ts health and dead report cases',
  },
  {
    id: 'no-silent-failure',
    name: 'No silent failure',
    parameter: 'every fault is logged loud and every failed attempt writes code, reason, rule, item and time; zero silent catches or dropped promises',
    source: 'scripts/strict-check.mjs strict gate; src/continuous-runner.ts onFailure record; state/runner/failures.jsonl writer in scripts/continuous-runner.ts',
    sourceReadAtPt: READ_NOW_PT,
    enforcedBy: 'src/fire-guardrails.ts failureRecordFor; src/continuous-runner.ts refuse and failed-submit; scripts/strict-check.mjs',
    onTrip: 'FAILED line and failure JSONL record; refusal is never hidden as zero or success',
    test: 'tests/fire-guardrails.test.ts failure record cases; tests/continuous-runner.test.ts; tests/strict-check.test.ts',
  },
];

export type FireRuleId = (typeof FIRE_GUARDRAILS)[number]['id'];

export function fireRule(id: FireRuleId): FireGuardrail {
  const rule = FIRE_GUARDRAILS.find((entry) => entry.id === id);
  if (rule === undefined) throw new Error(`fire guardrails: unknown rule ${id}`);
  return rule;
}

export interface FireRefusal {
  ok: false;
  code: string;
  rule: FireRuleId;
  reason: string;
}
export type FireVerdict = { ok: true } | FireRefusal;

function finitePositive(name: string, value: number): string | undefined {
  if (!Number.isFinite(value) || value <= 0) return `${name} must be a finite positive number, got ${String(value)}`;
  return undefined;
}

/** Rule 1: wallet floor. It delegates the exact health rule to runner-health. */
export function walletFloorRefusal(input: { walletBalanceUsd: number; gasPerAttemptUsd: number }): FireRefusal | undefined {
  const badWallet = finitePositive('walletBalanceUsd', input.walletBalanceUsd);
  const badGas = finitePositive('gasPerAttemptUsd', input.gasPerAttemptUsd);
  if (badWallet !== undefined || badGas !== undefined) {
    return { ok: false, code: 'wallet_floor', rule: 'wallet-floor', reason: [badWallet, badGas].filter(Boolean).join('; ') };
  }
  if (input.walletBalanceUsd < input.gasPerAttemptUsd * WALLET_FLOOR_GAS_ATTEMPTS) {
    return {
      ok: false,
      code: 'wallet_floor',
      rule: 'wallet-floor',
      reason: `wallet ${input.walletBalanceUsd} USD cannot pay gas ${input.gasPerAttemptUsd} USD for ${WALLET_FLOOR_GAS_ATTEMPTS} more attempt`,
    };
  }
  return undefined;
}

export interface GasCapInput {
  attemptGasUsd: number;
  gasUsdToday: number;
  walletBalanceUsd: number;
  perAttemptCapUsd?: number;
  dailyCapUsd?: number;
  operatorCeilingUsd?: number;
}

export type GasCapVerdict =
  | { ok: true; effectivePerAttemptUsd: number; effectiveDailyUsd: number; remainingDailyUsd: number }
  | FireRefusal;

/** Rule 2: per-attempt and daily gas caps, with the operator wallet as the hard ceiling. */
export function evaluateGasCaps(input: GasCapInput): GasCapVerdict {
  const perAttemptCapUsd = input.perAttemptCapUsd ?? PER_ATTEMPT_GAS_CAP_USD;
  const dailyCapUsd = input.dailyCapUsd ?? DAILY_GAS_CAP_USD;
  const operatorCeilingUsd = input.operatorCeilingUsd ?? OPERATOR_HARD_CEILING_USD;
  for (const [name, value] of [
    ['attemptGasUsd', input.attemptGasUsd],
    ['walletBalanceUsd', input.walletBalanceUsd],
    ['perAttemptCapUsd', perAttemptCapUsd],
    ['dailyCapUsd', dailyCapUsd],
    ['operatorCeilingUsd', operatorCeilingUsd],
  ] as const) {
    const bad = finitePositive(name, value);
    if (bad !== undefined) return { ok: false, code: 'gas_cap', rule: 'gas-caps', reason: bad };
  }
  if (!Number.isFinite(input.gasUsdToday) || input.gasUsdToday < 0) {
    return { ok: false, code: 'gas_cap', rule: 'gas-caps', reason: `gasUsdToday must be a finite non-negative number, got ${String(input.gasUsdToday)}` };
  }
  const effectivePerAttemptUsd = Math.min(perAttemptCapUsd, operatorCeilingUsd, input.walletBalanceUsd);
  const effectiveDailyUsd = Math.min(dailyCapUsd, operatorCeilingUsd, input.walletBalanceUsd);
  const remainingDailyUsd = Math.max(0, effectiveDailyUsd - input.gasUsdToday);
  if (input.attemptGasUsd > effectivePerAttemptUsd) {
    return {
      ok: false,
      code: 'gas_cap',
      rule: 'gas-caps',
      reason: `attempt gas ${input.attemptGasUsd} USD is above the effective per-attempt cap ${effectivePerAttemptUsd} USD (policy ${perAttemptCapUsd}, operator ceiling ${operatorCeilingUsd}, wallet ${input.walletBalanceUsd})`,
    };
  }
  if (input.gasUsdToday + input.attemptGasUsd > effectiveDailyUsd) {
    return {
      ok: false,
      code: 'daily_gas_cap',
      rule: 'gas-caps',
      reason: `daily gas ${input.gasUsdToday} USD plus ${input.attemptGasUsd} USD is above the effective daily cap ${effectiveDailyUsd} USD (policy ${dailyCapUsd}, operator ceiling ${operatorCeilingUsd}, wallet ${input.walletBalanceUsd})`,
    };
  }
  return { ok: true, effectivePerAttemptUsd, effectiveDailyUsd, remainingDailyUsd };
}

/** Rule 3: streak per route, cold route, then pair blacklist on the second cold trip. */
export interface LossStreakState {
  lossStreak: Record<string, number>;
  routeColdTrips: Record<string, number>;
  pairBlacklist: Record<string, true>;
  routeBackoffUntilMs: Record<string, number>;
}

export function coldMsForCode(code: RevertCode): number {
  return Math.max(LOSS_STREAK_COLD_MIN_MS, policyFor(code).cooldownMinutes * 60_000);
}

export function applyLossStreak(input: {
  state: LossStreakState;
  routeId: string;
  pairKey: string;
  code: RevertCode;
  nowMs: number;
}): { state: LossStreakState; hit: boolean; cold: boolean; blacklisted: boolean; reason: string } {
  const streak = (input.state.lossStreak[input.routeId] ?? 0) + 1;
  const lossStreak = { ...input.state.lossStreak, [input.routeId]: streak };
  const routeColdTrips = { ...input.state.routeColdTrips };
  const pairBlacklist = { ...input.state.pairBlacklist };
  const routeBackoffUntilMs = { ...input.state.routeBackoffUntilMs };
  let cold = false;
  let blacklisted = false;
  let reason = '';
  if (streak >= LOSS_STREAK_LIMIT) {
    cold = true;
    const until = input.nowMs + coldMsForCode(input.code);
    routeBackoffUntilMs[input.routeId] = Math.max(routeBackoffUntilMs[input.routeId] ?? 0, until);
    const trips = (routeColdTrips[input.routeId] ?? 0) + 1;
    routeColdTrips[input.routeId] = trips;
    reason = `route ${input.routeId} hit ${streak} consecutive reverts; cold for ${Math.round((until - input.nowMs) / 60_000)} minute(s)`;
    if (trips >= 2) {
      pairBlacklist[input.pairKey] = true;
      blacklisted = true;
      reason += `; second cold trip blacklists pair ${input.pairKey} until Chenzo clears it`;
    }
  }
  return {
    state: { lossStreak, routeColdTrips, pairBlacklist, routeBackoffUntilMs },
    hit: cold,
    cold,
    blacklisted,
    reason,
  };
}

export function clearLossStreak(state: LossStreakState, routeId: string): LossStreakState {
  return { ...state, lossStreak: { ...state.lossStreak, [routeId]: 0 } };
}

/** Rule 4: never above real pool depth or the lender limit; hurting size is halved; a win restores. */
export function evaluateSize(input: {
  sizeUsd: number;
  poolDepthUsd: number;
  lenderLimitUsd: number;
  sizeMultiplier: number;
  health: 'alive' | 'hurting' | 'dead';
  depthShareBps?: number;
}): FireVerdict & { maxSizeUsd?: number; effectiveMultiplier?: number } {
  for (const [name, value] of [
    ['sizeUsd', input.sizeUsd],
    ['poolDepthUsd', input.poolDepthUsd],
    ['lenderLimitUsd', input.lenderLimitUsd],
    ['sizeMultiplier', input.sizeMultiplier],
  ] as const) {
    const bad = finitePositive(name, value);
    if (bad !== undefined) return { ok: false, code: 'size_limit', rule: 'size-discipline', reason: bad };
  }
  const shareBps = input.depthShareBps ?? DEPTH_SHARE_BPS;
  if (!Number.isFinite(shareBps) || shareBps <= 0 || shareBps > 10_000) {
    return { ok: false, code: 'size_limit', rule: 'size-discipline', reason: `depthShareBps must be in (0, 10000], got ${String(shareBps)}` };
  }
  const effectiveMultiplier = input.health === 'hurting' ? Math.min(input.sizeMultiplier, SIZE_HALVE_FACTOR) : input.sizeMultiplier;
  const maxSizeUsd = Math.min((input.poolDepthUsd * shareBps) / 10_000, input.lenderLimitUsd) * effectiveMultiplier;
  if (input.sizeUsd > maxSizeUsd) {
    return {
      ok: false,
      code: 'size_limit',
      rule: 'size-discipline',
      reason: `size ${input.sizeUsd} USD is above the measured cap ${maxSizeUsd.toFixed(2)} USD (depth share ${shareBps} bps of ${input.poolDepthUsd}, lender limit ${input.lenderLimitUsd}, multiplier ${effectiveMultiplier})`,
      maxSizeUsd,
      effectiveMultiplier,
    };
  }
  return { ok: true, maxSizeUsd, effectiveMultiplier };
}

export function restoreSizeAfterWin(sizeMultiplier: number): number {
  if (!Number.isFinite(sizeMultiplier) || sizeMultiplier <= 0) return SIZE_HALVE_FACTOR;
  return Math.min(1, sizeMultiplier * SIZE_RESTORE_FACTOR);
}

export interface PriceFreshnessInput {
  firstBlock: string;
  secondBlock: string;
  firstReadAtMs: number | undefined;
  secondReadAtMs: number | undefined;
  firstNetUsd: number;
  secondNetUsd: number;
  nowMs: number;
  maxAgeMs?: number;
  agreementBps?: number;
}

/** Rule 5: two reads from different blocks agree and clear fees; a stale or missing time goes on hold. */
export function evaluatePriceFreshness(input: PriceFreshnessInput): FireVerdict {
  if (!Number.isFinite(input.nowMs)) return { ok: false, code: 'stale_feed', rule: 'price-freshness', reason: 'nowMs must be a finite time' };
  if (input.firstBlock === input.secondBlock) {
    return { ok: false, code: 'stale_feed', rule: 'price-freshness', reason: `both reads are from block ${input.firstBlock}; two different blocks are required` };
  }
  for (const [name, value] of [['firstReadAtMs', input.firstReadAtMs], ['secondReadAtMs', input.secondReadAtMs]] as const) {
    if (value === undefined || !Number.isFinite(value)) {
      return { ok: false, code: 'stale_feed', rule: 'price-freshness', reason: `${name} is missing or not finite; a feed with no read time goes on hold` };
    }
  }
  const maxAgeMs = input.maxAgeMs ?? PRICE_FRESH_MAX_AGE_MS;
  const firstAge = input.nowMs - (input.firstReadAtMs as number);
  const secondAge = input.nowMs - (input.secondReadAtMs as number);
  if (firstAge < 0 || secondAge < 0 || firstAge > maxAgeMs || secondAge > maxAgeMs) {
    return {
      ok: false,
      code: 'stale_feed',
      rule: 'price-freshness',
      reason: `feed is stale or dated in the future: ages ${firstAge} ms and ${secondAge} ms, max ${maxAgeMs} ms; pair is on hold`,
    };
  }
  for (const [name, value] of [['firstNetUsd', input.firstNetUsd], ['secondNetUsd', input.secondNetUsd]] as const) {
    if (!Number.isFinite(value)) return { ok: false, code: 'stale_feed', rule: 'price-freshness', reason: `${name} must be finite` };
  }
  const agreementBps = input.agreementBps ?? PRICE_AGREEMENT_MAX_GAP_BPS;
  const scale = Math.max(Math.abs(input.firstNetUsd), Math.abs(input.secondNetUsd), 1);
  const gapBps = (Math.abs(input.firstNetUsd - input.secondNetUsd) / scale) * 10_000;
  if (gapBps > agreementBps) {
    return {
      ok: false,
      code: 'quote_inconsistent',
      rule: 'price-freshness',
      reason: `the two block reads disagree by ${gapBps.toFixed(2)} bps, above ${agreementBps} bps; pair is on hold`,
    };
  }
  return { ok: true };
}

/** Rule 6: only allowed paths and lenders, with docs ingested and a fork dry run passed. */
export function evaluateAllowlist(input: {
  routeAllowed: boolean | undefined;
  lenderAllowed: boolean | undefined;
  lenderDocsIngested: boolean | undefined;
  forkDryRunPassed: boolean | undefined;
  profitRecipient: string | undefined;
  owner: string;
}): FireVerdict {
  if (typeof input.owner !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(input.owner)) {
    return { ok: false, code: 'allowlist_refused', rule: 'allowlist', reason: 'owner wallet is missing or not a 20-byte address; profit cannot be routed' };
  }
  if (input.routeAllowed !== true) return { ok: false, code: 'allowlist_refused', rule: 'allowlist', reason: 'route is not on the checked allowlist; a new route stays blocked' };
  if (input.lenderAllowed !== true) return { ok: false, code: 'allowlist_refused', rule: 'allowlist', reason: 'flash lender is not on the checked allowlist' };
  if (input.lenderDocsIngested !== true) return { ok: false, code: 'allowlist_refused', rule: 'allowlist', reason: 'lender docs are not ingested; a new lender stays blocked' };
  if (input.forkDryRunPassed !== true) return { ok: false, code: 'allowlist_refused', rule: 'allowlist', reason: 'fork dry run has not passed for this route; it stays blocked' };
  if (input.profitRecipient !== undefined && input.profitRecipient.toLowerCase() !== input.owner.toLowerCase()) {
    return { ok: false, code: 'allowlist_refused', rule: 'allowlist', reason: `profit recipient ${input.profitRecipient} is not the owner wallet ${input.owner}` };
  }
  return { ok: true };
}

/** Rule 7: no money move without --confirm, Chenzo's yes and DRY_RUN=false; --dry-run always refuses. */
export function evaluateMoneyMove(input: {
  argv: readonly string[];
  env: NodeJS.ProcessEnv;
  chenzoConfirmed: boolean;
  allowSubmit: boolean;
}): FireVerdict {
  if (input.allowSubmit !== true) return { ok: false, code: 'chenzo_gate', rule: 'chenzo-money-gate', reason: 'allowSubmit is false; dry run refuses every send' };
  if (input.chenzoConfirmed !== true) return { ok: false, code: 'chenzo_gate', rule: 'chenzo-money-gate', reason: 'Chenzo yes is missing; no owner command, contract change or spend can run' };
  if (!input.argv.includes('--confirm')) return { ok: false, code: 'chenzo_gate', rule: 'chenzo-money-gate', reason: '--confirm is missing; no money move can run' };
  if (ownerCallDryRun({ argv: input.argv, env: input.env })) {
    return { ok: false, code: 'chenzo_gate', rule: 'chenzo-money-gate', reason: 'dry run guard refuses the move; DRY_RUN=false and --confirm are required' };
  }
  const dry = input.env.DRY_RUN?.trim().toLowerCase();
  if (dry !== 'false') return { ok: false, code: 'chenzo_gate', rule: 'chenzo-money-gate', reason: `DRY_RUN must be exactly false for a live move, got ${String(input.env.DRY_RUN)}` };
  return { ok: true };
}

/** Rule 8: one kill switch checks STOP, host failure, rate limit and a stale or missing heartbeat. */
export function evaluateKillSwitch(input: {
  stopFlag: boolean;
  hostFailure?: string;
  rateLimited?: boolean;
  heartbeatAgeMs?: number;
  maxHeartbeatAgeMs?: number;
}): { engaged: boolean; reason: string; rule: FireRuleId } {
  const maxAge = input.maxHeartbeatAgeMs ?? KILL_HEARTBEAT_MAX_AGE_MS;
  if (input.stopFlag) return { engaged: true, reason: 'STOP kill switch file is present', rule: 'kill-switch' };
  if (input.hostFailure !== undefined && input.hostFailure.trim() !== '') {
    return { engaged: true, reason: `host failure: ${input.hostFailure}`, rule: 'kill-switch' };
  }
  if (input.rateLimited === true) return { engaged: true, reason: 'rate limit tripped the kill switch', rule: 'kill-switch' };
  if (input.heartbeatAgeMs === undefined || !Number.isFinite(input.heartbeatAgeMs)) {
    return { engaged: true, reason: 'heartbeat is missing; the switch trips rather than fire blind', rule: 'kill-switch' };
  }
  if (input.heartbeatAgeMs > maxAge) {
    return { engaged: true, reason: `heartbeat is ${input.heartbeatAgeMs} ms old, above ${maxAge} ms; the switch trips`, rule: 'kill-switch' };
  }
  return { engaged: false, reason: 'kill switch clear', rule: 'kill-switch' };
}

export interface FailureRecord {
  atMs: number;
  code: string;
  rule: string;
  reason: string;
  itemId?: string;
  pairKey?: string;
  health?: string;
}

const RULE_FOR_CODE: Partial<Record<RevertCode | 'dead' | 'submitted' | 'dry_run_only' | 'no_opportunity' | 'cooldown', FireRuleId>> = {
  gas_cap: 'gas-caps',
  daily_gas_cap: 'gas-caps',
  loss_streak: 'loss-streak',
  pair_blacklisted: 'loss-streak',
  size_limit: 'size-discipline',
  stale_feed: 'price-freshness',
  quote_inconsistent: 'price-freshness',
  allowlist_refused: 'allowlist',
  chenzo_gate: 'chenzo-money-gate',
  kill_switch: 'kill-switch',
  dead: 'runner-health',
  owner_mismatch: 'allowlist',
};

export function ruleForOutcome(code: string): FireRuleId {
  return RULE_FOR_CODE[code as RevertCode] ?? 'no-silent-failure';
}

/** Rule 10: one complete record for every failed attempt, never a silent or bare zero result. */
export function failureRecordFor(input: {
  nowMs: number;
  code: string;
  reason: string;
  item?: { id: string };
  pairKey?: string;
  health?: string;
}): FailureRecord {
  return {
    atMs: input.nowMs,
    code: input.code,
    rule: ruleForOutcome(input.code),
    reason: input.reason,
    itemId: input.item?.id,
    pairKey: input.pairKey,
    health: input.health,
  };
}

/** Every fact the keeper's live sender must prove before a broadcast. */
export interface KeeperLiveSendInput {
  nowMs: number;
  argv: readonly string[];
  env: NodeJS.ProcessEnv;
  dryRun: boolean;
  chenzoConfirmed: boolean;
  stopFlag: boolean;
  heartbeatAgeMs: number | undefined;
  operatorBalanceWei: bigint;
  ethUsd: number;
  attemptGasUsd: number;
  gasUsdToday: number;
  routeAllowed: boolean | undefined;
  lenderAllowed: boolean | undefined;
  lenderDocsIngested: boolean | undefined;
  forkDryRunPassed: boolean | undefined;
  profitRecipient: string | undefined;
  owner: string;
  sizeUsd: number;
  poolDepthUsd: number | undefined;
  lenderLimitUsd: number | undefined;
  sizeMultiplier: number;
  health: 'alive' | 'hurting' | 'dead';
  consecutiveFailures: number;
  pairBlacklisted: boolean;
}

/**
 * The one live-sender gate: every fire rule the keeper can prove refuses
 * closed before a broadcast. A missing number, a failed read or a tripped rule
 * returns a refusal; there is no pass by omission.
 */
export function evaluateKeeperLiveSend(input: KeeperLiveSendInput): FireVerdict {
  const kill = evaluateKillSwitch({ stopFlag: input.stopFlag, heartbeatAgeMs: input.heartbeatAgeMs });
  if (kill.engaged) return { ok: false, code: 'kill_switch', rule: 'kill-switch', reason: kill.reason };
  const money = evaluateMoneyMove({
    argv: input.argv,
    env: input.env,
    chenzoConfirmed: input.chenzoConfirmed,
    allowSubmit: input.dryRun === false,
  });
  if (!money.ok) return money;
  if (!Number.isFinite(input.ethUsd) || input.ethUsd <= 0) {
    return { ok: false, code: 'gas_cap', rule: 'gas-caps', reason: `ETH/USD price must be finite and positive, got ${String(input.ethUsd)}` };
  }
  const walletBalanceUsd = (Number(input.operatorBalanceWei) / 1e18) * input.ethUsd;
  const floor = walletFloorRefusal({ walletBalanceUsd, gasPerAttemptUsd: input.attemptGasUsd });
  if (floor !== undefined) return floor;
  const caps = evaluateGasCaps({
    attemptGasUsd: input.attemptGasUsd,
    gasUsdToday: input.gasUsdToday,
    walletBalanceUsd,
  });
  if (!caps.ok) return caps;
  const allow = evaluateAllowlist({
    routeAllowed: input.routeAllowed,
    lenderAllowed: input.lenderAllowed,
    lenderDocsIngested: input.lenderDocsIngested,
    forkDryRunPassed: input.forkDryRunPassed,
    profitRecipient: input.profitRecipient,
    owner: input.owner,
  });
  if (!allow.ok) return allow;
  if (input.health === 'dead') {
    return { ok: false, code: 'dead', rule: 'runner-health', reason: 'wallet cannot pay gas for one more attempt' };
  }
  if (input.pairBlacklisted) {
    return { ok: false, code: 'pair_blacklisted', rule: 'loss-streak', reason: 'pair is blacklisted until Chenzo clears it' };
  }
  if (input.consecutiveFailures >= LOSS_STREAK_LIMIT) {
    return {
      ok: false,
      code: 'loss_streak',
      rule: 'loss-streak',
      reason: `${input.consecutiveFailures} consecutive failures reached the limit ${LOSS_STREAK_LIMIT}`,
    };
  }
  if (input.poolDepthUsd === undefined || input.lenderLimitUsd === undefined) {
    return { ok: false, code: 'size_limit', rule: 'size-discipline', reason: 'pool depth or lender limit is missing; size stays refused' };
  }
  const size = evaluateSize({
    sizeUsd: input.sizeUsd,
    poolDepthUsd: input.poolDepthUsd,
    lenderLimitUsd: input.lenderLimitUsd,
    sizeMultiplier: input.sizeMultiplier,
    health: input.health,
  });
  if (!size.ok) return size;
  return { ok: true };
}
