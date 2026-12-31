// PURPOSE: The continuous flash-loan runner.
/**
 * The continuous flash-loan runner.
 *
 * One always-on cycle takes the next eligible radar opportunity, reads two
 * fresh quotes at one block, computes net profit after every cost term, dry
 * runs the exact call at that block, and submits only when net is strictly
 * above the profit bar for both quotes, DRY_RUN is false and a sender exists.
 * A successful receipt must prove repayment and positive profit to the owner
 * wallet. Every negative result is handled by the revert taxonomy so gas is
 * not lost twice on the same failing route.
 *
 * The health state is computed from real wallet and window numbers: alive
 * while the window net is positive, hurting when losses reach the set share of
 * the wallet, and dead when the wallet cannot pay gas for one more attempt.
 * On dead the runner stops and reports to Chenzo once.
 */
import { netAfterFees, verifySubmissionReceipt, type DoubleTapCosts, type DoubleTapDryRun, type DoubleTapReceipt } from './executor-double-tap.js';
import {
  applyLossStreak,
  clearLossStreak,
  evaluateAllowlist,
  evaluateGasCaps,
  evaluatePriceFreshness,
  evaluateSize,
  failureRecordFor,
  restoreSizeAfterWin,
  walletFloorRefusal,
  type FailureRecord,
} from './fire-guardrails.js';
import { advanceOpportunity, type OpportunityQueue, type OpportunityQueueItem } from './opportunity-queue.js';
import { killSwitchEngaged } from './policy.js';
import { classifyRevert, policyFor, type RevertCode, type RunnerAction } from './revert-taxonomy.js';
import {
  DEFAULT_HURTING_LOSS_SHARE,
  evaluateRunnerHealth,
  type RunnerHealth,
  type RunnerHealthResult,
} from './runner-health.js';

export interface RunnerQuote {
  /** Block at which this quote was read. The two fresh quotes must come from different blocks. */
  block: string;
  /** Millisecond read time; missing or stale puts the pair on hold. */
  readAtMs?: number;
  costs: DoubleTapCosts;
  /** Allowlist and new-route gates: all four must be true before a send. */
  routeAllowed?: boolean;
  lenderAllowed?: boolean;
  lenderDocsIngested?: boolean;
  forkDryRunPassed?: boolean;
  profitRecipient?: string;
  /** Measured size discipline inputs. Missing values refuse rather than guess. */
  sizeUsd?: number;
  poolDepthUsd?: number;
  lenderLimitUsd?: number;
}

export interface DeadReport {
  kind: 'runner_dead';
  atMs: number;
  walletBalanceUsd: number;
  gasPerAttemptUsd: number;
  windowNetUsd: number;
  lossShare: number;
  attempts: number;
  successes: number;
  failures: number;
  lastCode: string | null;
  reason: string;
}

export interface ContinuousRunnerState {
  health: RunnerHealth;
  windowNetUsd: number;
  walletBalanceUsd: number;
  gasPerAttemptUsd: number;
  hurtingLossShare: number;
  startedAtMs: number;
  attempts: number;
  successes: number;
  failures: number;
  consecutiveFailures: number;
  profitBarUsd: number;
  sizeMultiplier: number;
  hostIndex: number;
  swapsPaused: boolean;
  gasDayUtc: string;
  gasUsdToday: number;
  lossStreak: Record<string, number>;
  routeColdTrips: Record<string, number>;
  pairBlacklist: Record<string, true>;
  routeBackoffUntilMs: Record<string, number>;
  pairCooldownUntilMs: Record<string, number>;
  lastCode: string | null;
  lastReport: DeadReport | null;
}

export interface RunnerInitialState {
  walletBalanceUsd: number;
  gasPerAttemptUsd: number;
  windowNetUsd?: number;
  hurtingLossShare?: number;
  profitBarUsd?: number;
  startedAtMs?: number;
}

export function initialRunnerState(input: RunnerInitialState): ContinuousRunnerState {
  const hurtingLossShare = input.hurtingLossShare ?? DEFAULT_HURTING_LOSS_SHARE;
  const health = evaluateRunnerHealth({
    windowNetUsd: input.windowNetUsd ?? 0,
    walletBalanceUsd: input.walletBalanceUsd,
    gasPerAttemptUsd: input.gasPerAttemptUsd,
    hurtingLossShare,
  });
  return {
    health: health.state,
    windowNetUsd: input.windowNetUsd ?? 0,
    walletBalanceUsd: input.walletBalanceUsd,
    gasPerAttemptUsd: input.gasPerAttemptUsd,
    hurtingLossShare,
    startedAtMs: input.startedAtMs ?? 0,
    attempts: 0,
    successes: 0,
    failures: 0,
    consecutiveFailures: 0,
    profitBarUsd: input.profitBarUsd ?? 0,
    sizeMultiplier: 1,
    hostIndex: 0,
    swapsPaused: false,
    gasDayUtc: new Date(input.startedAtMs ?? 0).toISOString().slice(0, 10),
    gasUsdToday: 0,
    lossStreak: {},
    routeColdTrips: {},
    pairBlacklist: {},
    routeBackoffUntilMs: {},
    pairCooldownUntilMs: {},
    lastCode: null,
    lastReport: null,
  };
}

export interface ContinuousRunnerDeps {
  owner: string;
  /** Submit is off unless this is explicitly true, even if a sender exists. */
  allowSubmit?: boolean;
  now: () => number;
  /** Two independent fresh quotes for the item; a failed read must throw and is FAILED, never zero. */
  freshQuotes: (item: OpportunityQueueItem) => Promise<RunnerQuote[]>;
  /** Dry-run the exact call at the fresh block. */
  dryRun: (item: OpportunityQueueItem, quote: RunnerQuote) => Promise<DoubleTapDryRun>;
  /** Submit the exact call; only called when every guard passes and allowSubmit is true. */
  submit?: (item: OpportunityQueueItem, quotes: [RunnerQuote, RunnerQuote], dryRun: DoubleTapDryRun, netUsd: number) => Promise<DoubleTapReceipt>;
  /** Real wallet balance in USD. A failed read throws or returns a rejected promise. */
  readWallet: () => Promise<number> | number;
  /** Reports the one dead event to Chenzo. The runner calls this once and stops. */
  reportToChenzo: (report: DeadReport) => Promise<void> | void;
  /** Chenzo's explicit yes for a live money move. Dry run never needs it and never sends. */
  chenzoConfirmed?: boolean;
  /** One kill switch check every cycle; STOP is always read when this is omitted. */
  killSwitch?: () => boolean | { engaged: boolean; reason?: string };
  /** Every failed attempt is written with its reason and the rule it adds. */
  onFailure?: (record: FailureRecord) => void;
  pairKey?: (item: OpportunityQueueItem) => string;
  log?: (line: string) => void;
}

export type ContinuousOutcomeCode = 'submitted' | 'dry_run_only' | 'no_opportunity' | 'cooldown' | 'dead' | RevertCode;

export interface ContinuousCycleOutcome {
  ok: boolean;
  code: ContinuousOutcomeCode;
  reason: string;
  item?: OpportunityQueueItem;
  netUsd?: number;
  health: RunnerHealthResult;
  deadReport?: DeadReport;
  state: ContinuousRunnerState;
  queue: OpportunityQueue;
}

function pairKeyOf(item: OpportunityQueueItem, deps: ContinuousRunnerDeps): string {
  return deps.pairKey === undefined ? `${item.chain}:${item.subject}` : deps.pairKey(item);
}

function backoffActions(state: ContinuousRunnerState, item: OpportunityQueueItem, code: RevertCode, nowMs: number, deps: ContinuousRunnerDeps): ContinuousRunnerState {
  const rule = policyFor(code);
  const next: ContinuousRunnerState = {
    ...state,
    routeBackoffUntilMs: { ...state.routeBackoffUntilMs },
    pairCooldownUntilMs: { ...state.pairCooldownUntilMs },
    lastCode: code,
  };
  const pairKey = pairKeyOf(item, deps);
  for (const entry of rule.actions) {
    const until = nowMs + (entry.minutes ?? 0) * 60_000;
    if (entry.action === 'back_off_route') {
      next.routeBackoffUntilMs[item.id] = Math.max(next.routeBackoffUntilMs[item.id] ?? 0, until);
    } else if (entry.action === 'cool_pair') {
      next.pairCooldownUntilMs[pairKey] = Math.max(next.pairCooldownUntilMs[pairKey] ?? 0, until);
    } else if (entry.action === 'raise_profit_bar') {
      next.profitBarUsd = Math.round((next.profitBarUsd + (entry.usd ?? 0) + Number.EPSILON) * 1e8) / 1e8;
    } else if (entry.action === 'halve_size') {
      next.sizeMultiplier = Math.max(0.0625, next.sizeMultiplier * rule.sizeFactor);
    } else if (entry.action === 'switch_host') {
      next.hostIndex = next.hostIndex + 1;
    } else if (entry.action === 'pause_swaps') {
      next.swapsPaused = true;
    }
  }
  return next;
}

function applyActionsList(state: ContinuousRunnerState, item: OpportunityQueueItem, code: RevertCode, nowMs: number, deps: ContinuousRunnerDeps): ContinuousRunnerState {
  if (policyFor(code).actions.length === 0) return state;
  return backoffActions(state, item, code, nowMs, deps);
}

function refreshHealth(state: ContinuousRunnerState): { state: ContinuousRunnerState; health: RunnerHealthResult } {
  const health = evaluateRunnerHealth({
    windowNetUsd: state.windowNetUsd,
    walletBalanceUsd: state.walletBalanceUsd,
    gasPerAttemptUsd: state.gasPerAttemptUsd,
    hurtingLossShare: state.hurtingLossShare,
  });
  // Hurting halves size; only a measured winning receipt restores it.
  const sizeMultiplier = health.state === 'hurting' ? Math.min(state.sizeMultiplier, 0.5) : state.sizeMultiplier;
  return { state: { ...state, health: health.state, sizeMultiplier }, health };
}

function rollGasDay(state: ContinuousRunnerState, nowMs: number): ContinuousRunnerState {
  const day = new Date(nowMs).toISOString().slice(0, 10);
  if (day === state.gasDayUtc) return state;
  return { ...state, gasDayUtc: day, gasUsdToday: 0 };
}

function attemptGasUsdOf(quote: RunnerQuote): number {
  return quote.costs.l2L1DataFeeUsd + quote.costs.baseFeeUsd + quote.costs.priorityFeeBidUsd;
}

function killSwitchCheck(deps: ContinuousRunnerDeps): { engaged: boolean; reason: string } {
  const raw = deps.killSwitch === undefined ? killSwitchEngaged() : deps.killSwitch();
  if (typeof raw === 'boolean') return { engaged: raw, reason: raw ? 'STOP kill switch file is present' : 'kill switch clear' };
  return { engaged: raw.engaged, reason: raw.reason ?? (raw.engaged ? 'kill switch engaged' : 'kill switch clear') };
}

function markFailed(queue: OpportunityQueue, item: OpportunityQueueItem, code: RevertCode, reason: string, nowMs: number): { queue: OpportunityQueue; item?: OpportunityQueueItem } {
  return advanceOpportunity(queue, item.id, 'failed', `${code}: ${reason}`, nowMs);
}

function findEligible(queue: OpportunityQueue, state: ContinuousRunnerState, nowMs: number, deps: ContinuousRunnerDeps): { item?: OpportunityQueueItem; skipped: number; blacklisted: number } {
  let skipped = 0;
  let blacklisted = 0;
  for (const item of queue.items) {
    if (item.status !== 'queued') continue;
    const pairKey = pairKeyOf(item, deps);
    if (state.pairBlacklist[pairKey] === true) {
      blacklisted += 1;
      continue;
    }
    const routeUntil = state.routeBackoffUntilMs[item.id] ?? 0;
    const pairUntil = state.pairCooldownUntilMs[pairKey] ?? 0;
    if (routeUntil > nowMs || pairUntil > nowMs) {
      skipped += 1;
      continue;
    }
    return { item, skipped, blacklisted };
  }
  return { skipped, blacklisted };
}

function buildDeadReport(state: ContinuousRunnerState, health: RunnerHealthResult, nowMs: number, lastCode: string | null): DeadReport {
  return {
    kind: 'runner_dead',
    atMs: nowMs,
    walletBalanceUsd: state.walletBalanceUsd,
    gasPerAttemptUsd: state.gasPerAttemptUsd,
    windowNetUsd: state.windowNetUsd,
    lossShare: health.lossShare,
    attempts: state.attempts,
    successes: state.successes,
    failures: state.failures,
    lastCode,
    reason: health.reason,
  };
}

async function reportDeadIfNeeded(
  state: ContinuousRunnerState,
  health: RunnerHealthResult,
  nowMs: number,
  lastCode: string | null,
  deps: ContinuousRunnerDeps,
): Promise<{ state: ContinuousRunnerState; report?: DeadReport }> {
  if (health.state !== 'dead' || state.lastReport !== null) return { state };
  const report = buildDeadReport(state, health, nowMs, lastCode);
  const nextState = { ...state, lastReport: report };
  // A failed report is loud and stops the cycle; the dead state is never hidden.
  await deps.reportToChenzo(report);
  return { state: nextState, report };
}

async function readWalletOrThrow(deps: ContinuousRunnerDeps): Promise<number> {
  const value = await deps.readWallet();
  if (!Number.isFinite(value) || value < 0) throw new Error(`credit: wallet balance read must be a finite non-negative USD number, got ${String(value)}`);
  return value;
}

function mapRefusal(code: string): RevertCode {
  const known: RevertCode[] = [
    'owner_mismatch',
    'repay_failed',
    'profit_failed',
    'receipt_bad',
    'submit_refused',
    'fee_unknown',
    'costs_missing',
    'quotes_missing',
    'price_adverse',
    'net_not_positive',
    'dry_run_failed',
    'stale_block',
    'not_matched',
    'no_sender',
  ];
  return known.includes(code as RevertCode) ? (code as RevertCode) : 'unknown_revert';
}

/** One cycle: one eligible opportunity, two fresh quotes, dry run and guarded submit. */
export async function runContinuousCycle(
  initial: ContinuousRunnerState,
  deps: ContinuousRunnerDeps,
  queue: OpportunityQueue,
): Promise<ContinuousCycleOutcome> {
  const nowMs = deps.now();
  const log = deps.log ?? (() => undefined);
  let checked = refreshHealth(rollGasDay(initial, nowMs));
  let state = checked.state;
  const health = checked.health;

  // Rule 8: one flag checked every cycle. It stops firing at once and leaves
  // positions untouched; no quote, dry run or submit runs after the trip.
  const kill = killSwitchCheck(deps);
  if (kill.engaged) {
    const reason = `kill switch tripped: ${kill.reason}; positions untouched`;
    const record = failureRecordFor({ nowMs, code: 'kill_switch', reason, health: state.health });
    deps.onFailure?.(record);
    log(`FAILED kill_switch (${record.rule}): ${reason}`);
    return { ok: false, code: 'kill_switch', reason, health, state: { ...state, lastCode: 'kill_switch' }, queue };
  }

  if (health.state === 'dead') {
    // Rule 1: the same live-gas wallet floor names the reason, so a dead wallet
    // stops and reports with its measured numbers before any quote or send.
    const floor = walletFloorRefusal({ walletBalanceUsd: state.walletBalanceUsd, gasPerAttemptUsd: state.gasPerAttemptUsd });
    const floorReason = floor !== undefined && floor.code === 'wallet_floor' ? floor.reason : health.reason;
    const dead = await reportDeadIfNeeded(state, health, nowMs, state.lastCode, deps);
    return { ok: false, code: 'dead', reason: floorReason, health, deadReport: dead.report, state: dead.state, queue };
  }

  const picked = findEligible(queue, state, nowMs, deps);
  if (picked.item === undefined) {
    const reason = picked.blacklisted > 0
      ? `${picked.blacklisted} queued item(s) are on a blacklisted pair; Chenzo must clear the pair`
      : picked.skipped > 0 ? `${picked.skipped} queued item(s) are in backoff or pair cooldown` : 'no matched queued opportunity';
    return {
      ok: false,
      code: picked.blacklisted > 0 ? 'pair_blacklisted' : picked.skipped > 0 ? 'cooldown' : 'no_opportunity',
      reason,
      health,
      state,
      queue,
    };
  }
  const item = picked.item;

  const refuse = async (code: RevertCode, reason: string, opts: { advance?: boolean; readLoss?: boolean } = {}): Promise<ContinuousCycleOutcome> => {
    const advance = opts.advance ?? true;
    let nextState = applyActionsList(state, item, code, nowMs, deps);
    const streak = applyLossStreak({
      state: {
        lossStreak: nextState.lossStreak,
        routeColdTrips: nextState.routeColdTrips,
        pairBlacklist: nextState.pairBlacklist,
        routeBackoffUntilMs: nextState.routeBackoffUntilMs,
      },
      routeId: item.id,
      pairKey: pairKeyOf(item, deps),
      code,
      nowMs,
    });
    nextState = { ...nextState, ...streak.state };
    const finalCode: RevertCode = streak.blacklisted ? 'pair_blacklisted' : streak.hit ? 'loss_streak' : code;
    const finalReason = streak.hit ? `${reason}; ${streak.reason}` : reason;
    if (finalCode !== code) {
      nextState = { ...applyActionsList(nextState, item, finalCode, nowMs, deps), ...streak.state, lossStreak: nextState.lossStreak, routeColdTrips: nextState.routeColdTrips, pairBlacklist: nextState.pairBlacklist, lastCode: finalCode };
      log(`FAILED fire streak for ${item.id}: ${streak.reason}`);
    }
    if (streak.blacklisted) log(`FAILED fire blacklist for ${pairKeyOf(item, deps)}: ${streak.reason}`);
    let nextQueue = queue;
    let nextItem = item;
    if (advance) {
      const moved = markFailed(queue, item, finalCode, finalReason, nowMs);
      nextQueue = moved.queue;
      nextItem = moved.item ?? item;
    }
    if (opts.readLoss === true) {
      try {
        const walletAfter = await readWalletOrThrow(deps);
        const loss = Math.max(0, state.walletBalanceUsd - walletAfter);
        nextState = { ...nextState, walletBalanceUsd: walletAfter, windowNetUsd: Math.round((state.windowNetUsd - loss + Number.EPSILON) * 1e8) / 1e8 };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log(`FAILED: wallet read after ${finalCode} failed: ${message}`);
        nextState = applyActionsList({ ...nextState, swapsPaused: true }, item, 'wallet_read_failed', nowMs, deps);
      }
    }
    checked = refreshHealth(nextState);
    state = checked.state;
    const dead = await reportDeadIfNeeded(state, checked.health, nowMs, finalCode, deps);
    state = dead.state;
    const record = failureRecordFor({ nowMs, code: finalCode, reason: finalReason, item, pairKey: pairKeyOf(item, deps), health: state.health });
    deps.onFailure?.(record);
    log(`FAILED runner refused ${finalCode} (${record.rule}) for ${item.id}: ${finalReason}`);
    return {
      ok: false,
      code: finalCode,
      reason: finalReason,
      item: nextItem,
      health: checked.health,
      deadReport: dead.report,
      state,
      queue: nextQueue,
    };
  };

  if (state.swapsPaused && item.kind === 'swap_route') {
    return refuse('swaps_paused', 'swaps are paused after an earlier failure; no swap route is quoted', { advance: false });
  }
  if (item.venueMatch !== 'MATCHED' || item.flashLenderMatch !== 'MATCHED' || item.venue === null || item.flashLender === null) {
    return refuse('not_matched', `venue and flash lender must both match: ${item.reason}`);
  }
  if (item.flashFeeBps === null || item.trueNetReady !== true) {
    return refuse('fee_unknown', `flash lender ${item.flashLender} has an UNKNOWN fee; true net cannot be proven and zero is never assumed`);
  }

  let quotes: RunnerQuote[];
  try {
    quotes = await deps.freshQuotes(item);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(`FAILED: fresh quote read for ${item.id}: ${message}`);
    return refuse('quotes_missing', `FAILED: fresh quote read failed: ${message}`);
  }
  if (quotes.length !== 2) {
    return refuse('quote_inconsistent', `expected two fresh quotes, got ${quotes.length}`);
  }
  const [first, second] = quotes as [RunnerQuote, RunnerQuote];

  let netFirst: number;
  let netSecond: number;
  try {
    netFirst = netAfterFees(first.costs).netUsd;
    netSecond = netAfterFees(second.costs).netUsd;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(`FAILED: cost term for ${item.id}: ${message}`);
    return refuse('costs_missing', `FAILED: cost term is missing or invalid: ${message}`);
  }
  // Rule 5: two reads from different blocks, fresh and in agreement. Read the
  // clock again here: the cycle-start time can be older than 4000 ms after the
  // awaited quote reads, and a stale quote must refuse against the real now.
  const freshNow = deps.now();
  const fresh = evaluatePriceFreshness({
    firstBlock: first.block,
    secondBlock: second.block,
    firstReadAtMs: first.readAtMs,
    secondReadAtMs: second.readAtMs,
    firstNetUsd: netFirst,
    secondNetUsd: netSecond,
    nowMs: freshNow,
  });
  if (!fresh.ok) return refuse(fresh.code as RevertCode, fresh.reason, { advance: false });

  if (netFirst <= state.profitBarUsd && netSecond <= state.profitBarUsd) {
    return refuse('net_not_positive', `both fresh nets ${netFirst} and ${netSecond} USD are at or below the profit bar ${state.profitBarUsd} USD`);
  }
  if (netFirst <= state.profitBarUsd || netSecond <= state.profitBarUsd) {
    return refuse('quote_inconsistent', `fresh nets disagree: ${netFirst} and ${netSecond} USD against profit bar ${state.profitBarUsd} USD`);
  }
  const netUsd = Math.min(netFirst, netSecond);

  // Rule 6: only allowed paths and lenders, with docs ingested and a fork dry run passed.
  const allow = evaluateAllowlist({
    routeAllowed: first.routeAllowed === true && second.routeAllowed === true,
    lenderAllowed: first.lenderAllowed === true && second.lenderAllowed === true,
    lenderDocsIngested: first.lenderDocsIngested === true && second.lenderDocsIngested === true,
    forkDryRunPassed: first.forkDryRunPassed === true && second.forkDryRunPassed === true,
    profitRecipient: first.profitRecipient ?? second.profitRecipient,
    owner: deps.owner,
  });
  if (!allow.ok) return refuse(allow.code as RevertCode, allow.reason, { advance: false });

  // Rule 2: per-attempt and daily gas caps, with the operator wallet as hard ceiling.
  const attemptGasUsd = Math.max(attemptGasUsdOf(first), attemptGasUsdOf(second));
  const gas = evaluateGasCaps({ attemptGasUsd, gasUsdToday: state.gasUsdToday, walletBalanceUsd: state.walletBalanceUsd });
  if (!gas.ok) return refuse(gas.code as RevertCode, gas.reason, { advance: false });

  // Rule 4: never above real pool depth or the lender limit; missing inputs refuse.
  const size = evaluateSize({
    sizeUsd: Math.max(first.sizeUsd ?? Number.NaN, second.sizeUsd ?? Number.NaN),
    poolDepthUsd: Math.min(first.poolDepthUsd ?? Number.NaN, second.poolDepthUsd ?? Number.NaN),
    lenderLimitUsd: Math.min(first.lenderLimitUsd ?? Number.NaN, second.lenderLimitUsd ?? Number.NaN),
    sizeMultiplier: state.sizeMultiplier,
    health: health.state,
  });
  if (!size.ok) return refuse(size.code as RevertCode, size.reason, { advance: false });

  let dry: DoubleTapDryRun;
  try {
    dry = await deps.dryRun(item, first);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(`FAILED: dry run for ${item.id}: ${message}`);
    return refuse('dry_run_failed', `dry run threw: ${message}`);
  }
  if (!dry.ok) return refuse('dry_run_failed', dry.error ?? 'dry run reverted');
  if (dry.blockNumber !== first.block) {
    return refuse('stale_block', `dry run block ${dry.blockNumber} is not the fresh quote block ${first.block}`);
  }

  if (deps.allowSubmit !== true) {
    return {
      ok: false,
      code: 'dry_run_only',
      reason: `two fresh quotes net at least ${netUsd} USD and dry run passed at block ${dry.blockNumber}; submit is off (DRY_RUN default true)`,
      item,
      netUsd,
      health,
      state,
      queue,
    };
  }
  // Rule 7: no money move without Chenzo's yes and the explicit confirm gate.
  if (deps.chenzoConfirmed !== true) {
    return refuse('chenzo_gate', 'Chenzo yes is missing; no live send can run without chenzoConfirmed=true', { advance: false });
  }
  if (deps.submit === undefined) {
    return refuse('no_sender', 'no submit sender is configured; refusing to send', { advance: false });
  }

  let walletBefore: number;
  try {
    walletBefore = await readWalletOrThrow(deps);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(`FAILED: wallet read before submit failed: ${message}`);
    return refuse('wallet_read_failed', `FAILED: wallet read before submit failed: ${message}`, { advance: false });
  }
  state = { ...state, walletBalanceUsd: walletBefore };

  // Rule 1 and rule 2 again on the fresh wallet read: cached state can be
  // higher than the wallet now. A wallet below one attempt, or above the gas
  // caps with this fresh balance, refuses before submit is called.
  const floorFresh = walletFloorRefusal({ walletBalanceUsd: walletBefore, gasPerAttemptUsd: state.gasPerAttemptUsd });
  if (floorFresh !== undefined) {
    return refuse('gas_cap', floorFresh.reason, { advance: false });
  }
  const gasFresh = evaluateGasCaps({ attemptGasUsd, gasUsdToday: state.gasUsdToday, walletBalanceUsd: walletBefore });
  if (!gasFresh.ok) {
    return refuse(gasFresh.code as RevertCode, gasFresh.reason, { advance: false });
  }
  checked = refreshHealth(state);
  state = checked.state;
  if (checked.health.state === 'dead') {
    const dead = await reportDeadIfNeeded(state, checked.health, nowMs, 'gas_cap', deps);
    return {
      ok: false,
      code: 'dead',
      reason: checked.health.reason,
      item,
      netUsd,
      health: checked.health,
      deadReport: dead.report,
      state: dead.state,
      queue,
    };
  }

  const executing = advanceOpportunity(queue, item.id, 'executing', `dry run passed at block ${dry.blockNumber}; submitting net ${netUsd} USD`, nowMs);
  let workingQueue = executing.queue;
  let receipt: DoubleTapReceipt | undefined;
  let failureCode: RevertCode | undefined;
  let failureReason = '';
  try {
    receipt = await deps.submit(item, [first, second], dry, netUsd);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(`runner submit threw for ${item.id}: ${message}`);
    failureCode = classifyRevert(message);
    failureReason = `submit threw: ${message}`;
  }
  if (receipt !== undefined) {
    const verified = verifySubmissionReceipt(receipt, deps.owner);
    if (!verified.ok) {
      failureCode = mapRefusal(verified.code ?? 'receipt_bad');
      failureReason = verified.reason;
    }
  }

  if (failureCode !== undefined) {
    let afterState = applyActionsList({ ...state, attempts: state.attempts + 1, failures: state.failures + 1, consecutiveFailures: state.consecutiveFailures + 1, gasUsdToday: state.gasUsdToday + attemptGasUsd }, item, failureCode, nowMs, deps);
    const streak = applyLossStreak({
      state: {
        lossStreak: afterState.lossStreak,
        routeColdTrips: afterState.routeColdTrips,
        pairBlacklist: afterState.pairBlacklist,
        routeBackoffUntilMs: afterState.routeBackoffUntilMs,
      },
      routeId: item.id,
      pairKey: pairKeyOf(item, deps),
      code: failureCode,
      nowMs,
    });
    afterState = { ...afterState, ...streak.state };
    const finalCode: RevertCode = streak.blacklisted ? 'pair_blacklisted' : streak.hit ? 'loss_streak' : failureCode;
    const finalReason = streak.hit ? `${failureReason}; ${streak.reason}` : failureReason;
    let walletAfter: number;
    try {
      walletAfter = await readWalletOrThrow(deps);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log(`FAILED: wallet read after failed submit: ${message}`);
      walletAfter = state.walletBalanceUsd;
      afterState = applyActionsList({ ...afterState, swapsPaused: true }, item, 'wallet_read_failed', nowMs, deps);
    }
    const loss = Math.max(0, walletBefore - walletAfter);
    afterState = {
      ...afterState,
      walletBalanceUsd: walletAfter,
      windowNetUsd: Math.round((state.windowNetUsd - loss + Number.EPSILON) * 1e8) / 1e8,
      lastCode: finalCode,
    };
    const failed = markFailed(workingQueue, item, finalCode, finalReason, nowMs);
    workingQueue = failed.queue;
    checked = refreshHealth(afterState);
    state = checked.state;
    const dead = await reportDeadIfNeeded(state, checked.health, nowMs, finalCode, deps);
    state = dead.state;
    const record = failureRecordFor({ nowMs, code: finalCode, reason: finalReason, item, pairKey: pairKeyOf(item, deps), health: state.health });
    deps.onFailure?.(record);
    log(`FAILED runner refused ${finalCode} (${record.rule}) for ${item.id}: ${finalReason}`);
    return {
      ok: false,
      code: finalCode,
      reason: finalReason,
      item: failed.item ?? item,
      netUsd,
      health: checked.health,
      deadReport: dead.report,
      state,
      queue: workingQueue,
    };
  }

  // Success: the receipt proved repayment and positive owner profit. Book the
  // real wallet delta and keep the queue item done.
  let walletAfter: number;
  try {
    walletAfter = await readWalletOrThrow(deps);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(`FAILED: wallet read after successful submit failed: ${message}`);
    walletAfter = state.walletBalanceUsd;
  }
  const walletDelta = walletAfter - walletBefore;
  let nextState: ContinuousRunnerState = {
    ...state,
    attempts: state.attempts + 1,
    successes: state.successes + 1,
    consecutiveFailures: 0,
    lastCode: 'submitted',
    walletBalanceUsd: walletAfter,
    windowNetUsd: Math.round((state.windowNetUsd + walletDelta + Number.EPSILON) * 1e8) / 1e8,
    gasUsdToday: state.gasUsdToday + attemptGasUsd,
    sizeMultiplier: restoreSizeAfterWin(state.sizeMultiplier),
  };
  nextState = { ...nextState, ...clearLossStreak(nextState, item.id) };
  const done = advanceOpportunity(workingQueue, item.id, 'done', verifySubmissionReceipt(receipt as DoubleTapReceipt, deps.owner).reason, nowMs);
  workingQueue = done.queue;
  checked = refreshHealth(nextState);
  state = checked.state;
  const dead = await reportDeadIfNeeded(state, checked.health, nowMs, 'submitted', deps);
  state = dead.state;
  log(`runner submitted ${item.id}: net ${netUsd} USD, wallet delta ${walletDelta} USD`);
  return {
    ok: true,
    code: 'submitted',
    reason: (receipt as DoubleTapReceipt).txHash === undefined ? 'submitted and receipt verified' : `submitted ${(receipt as DoubleTapReceipt).txHash} and receipt verified`,
    item: done.item ?? item,
    netUsd,
    health: checked.health,
    deadReport: dead.report,
    state,
    queue: workingQueue,
  };
}

export interface ContinuousRunnerOptions {
  maxCycles?: number;
  /** Wait between cycles while alive, in milliseconds. */
  pollMs?: number;
  wait?: (ms: number) => Promise<void>;
  onCycle?: (outcome: ContinuousCycleOutcome) => void;
}

/**
 * Runs cycles until the state is dead or maxCycles is reached. With no
 * maxCycles it is the always-on loop; the caller supplies the wait function.
 */
export async function runContinuousRunner(
  initial: { state: ContinuousRunnerState; queue: OpportunityQueue },
  deps: ContinuousRunnerDeps,
  options: ContinuousRunnerOptions = {},
): Promise<{ state: ContinuousRunnerState; queue: OpportunityQueue; cycles: ContinuousCycleOutcome[] }> {
  const maxCycles = options.maxCycles ?? Number.POSITIVE_INFINITY;
  const pollMs = options.pollMs ?? 12_000;
  const wait = options.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let state = initial.state;
  let queue = initial.queue;
  const cycles: ContinuousCycleOutcome[] = [];
  for (let count = 0; count < maxCycles; count += 1) {
    if (state.health === 'dead') break;
    const outcome = await runContinuousCycle(state, deps, queue);
    state = outcome.state;
    queue = outcome.queue;
    cycles.push(outcome);
    options.onCycle?.(outcome);
    if (state.health === 'dead' || outcome.code === 'kill_switch') break;
    if (count + 1 < maxCycles) await wait(pollMs);
  }
  return { state, queue, cycles };
}

export type { RunnerAction };
