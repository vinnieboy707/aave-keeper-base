// PURPOSE: Rapid small flash-loan spray runner policies.
/**
 * Rapid small flash-loan spray runner policies.
 *
 * Given one detected edge, this module repeats the same small flash-loan route
 * with a fresh quote for every attempt, up to a burst cap (default 100), and
 * keeps repeating after a success until the fresh quote stops clearing the
 * zero line, a policy cap refuses it, the burst cap is reached, or two reverts
 * happen in a row. Every send is behind the shared send gate: DRY_RUN=true is
 * the default and a live send needs DRY_RUN=false and --confirm.
 *
 * This module is pure. It never reads a key, signs or sends. The caller injects
 * the fresh quote callback and the send callback, so the live script and the
 * fork proof run the same policy code and the tests can break each rule.
 *
 * Ordering position uses the repository's committed latency sweep
 * (`data/host-latency-2026-12-23.json`) through `measuredP95FromSweep` and the
 * existing round windows in `src/rounds.ts`:
 * - Ethereum mainnet: private backrun through the fixed Flashbots Protect Fast
 *   endpoint, compared with a 12 s block.
 * - Base: next-block front position; p95 plus the signature budget must fit
 *   inside one 2 s block, otherwise wait for the next block.
 * - Arbitrum One: round-front position; p95 plus the signature budget must fit
 *   inside one 125 ms round, otherwise the public host is too slow to win it.
 */
import {
  arbCapVerdict,
  arbFloorVerdict,
  buildArbExecuteRoute,
  type ArbExecutablePair,
  type ArbSendGate,
  type FlashLiquidatorRoute,
} from './arbitrage.js';
import type { Policy, PolicyState } from './policy.js';
import { dualTime } from './clock.js';
import {
  crossesBoundary,
  sendWindow,
  SIGN_BUDGET_MS,
  unitMs,
  type Chain,
  type RoundWindow,
} from './rounds.js';

export type SprayChain = 'ethereum' | 'base' | 'arbitrum';

export const SPRAY_DEFAULT_SIZE_USD = 100;
export const SPRAY_DEFAULT_BURST = 100;
export const SPRAY_MAX_BURST = 100;
export const SPRAY_DEFAULT_SLIPPAGE_BPS = 30;
export const SPRAY_MAX_SLIPPAGE_BPS = 100;
export const SPRAY_MAX_QUOTE_AGE_MS = 4_000;
export const SPRAY_DEFAULT_DEADLINE_SECONDS = 300;
export const SPRAY_BUDGET_MS = SIGN_BUDGET_MS;
export const ETHEREUM_BLOCK_MS = 12_000;

export interface SprayOptions {
  sizeUsd: number;
  /** Total attempt cap for one burst; default 100, hard maximum 100. */
  burst: number;
  slippageBps: number;
  maxQuoteAgeMs: number;
  deadlineSeconds: number;
}

export type SprayOptionsResult =
  | { ok: true; options: SprayOptions }
  | { ok: false; reason: string };

/** Parse and bound the spray options. A bad value refuses by name, never clamps. */
export function sprayOptions(input: Partial<SprayOptions> = {}): SprayOptionsResult {
  const sizeUsd = input.sizeUsd ?? SPRAY_DEFAULT_SIZE_USD;
  const burst = input.burst ?? SPRAY_DEFAULT_BURST;
  const slippageBps = input.slippageBps ?? SPRAY_DEFAULT_SLIPPAGE_BPS;
  const maxQuoteAgeMs = input.maxQuoteAgeMs ?? SPRAY_MAX_QUOTE_AGE_MS;
  const deadlineSeconds = input.deadlineSeconds ?? SPRAY_DEFAULT_DEADLINE_SECONDS;

  if (!Number.isFinite(sizeUsd) || sizeUsd <= 0) {
    return { ok: false, reason: `sizeUsd must be a finite positive number, got ${String(sizeUsd)}` };
  }
  if (!Number.isInteger(burst) || burst < 1 || burst > SPRAY_MAX_BURST) {
    return {
      ok: false,
      reason: `burst must be a whole number from 1 to ${SPRAY_MAX_BURST}, got ${String(burst)}`,
    };
  }
  if (!Number.isFinite(slippageBps) || slippageBps < 0 || slippageBps > SPRAY_MAX_SLIPPAGE_BPS) {
    return {
      ok: false,
      reason: `slippageBps must be a finite number from 0 to ${SPRAY_MAX_SLIPPAGE_BPS}, got ${String(slippageBps)}`,
    };
  }
  if (!Number.isFinite(maxQuoteAgeMs) || maxQuoteAgeMs <= 0) {
    return { ok: false, reason: `maxQuoteAgeMs must be a finite positive number, got ${String(maxQuoteAgeMs)}` };
  }
  if (!Number.isInteger(deadlineSeconds) || deadlineSeconds <= 0) {
    return { ok: false, reason: `deadlineSeconds must be a positive whole number, got ${String(deadlineSeconds)}` };
  }
  return { ok: true, options: { sizeUsd, burst, slippageBps, maxQuoteAgeMs, deadlineSeconds } };
}

/** One fresh quote for the detected edge. A failed quote is FAILED, never zero. */
export interface SprayQuoteOk {
  ok: true;
  /** Pair and direction of the detected edge; a quote for another edge is refused. */
  edgeId: string;
  /** Unique id for this fresh read. Reusing the previous id is refused as stale. */
  quoteId: string;
  block: string;
  readAtMs: number;
  amountIn: bigint;
  amountInUsd: number;
  expectedOut: bigint;
  expectedOutUsd: number;
  /** Net after swap fees, flash premium, gas, L1 fee and slippage allowance. */
  netUsd: number;
  gasUsd: number;
  /** Worst-case gas cost of this attempt, used against the policy gas caps. */
  worstCaseGasUsd: number;
  flashFeeBps: number;
}

export interface SprayQuoteFailed {
  ok: false;
  reason: string;
}

export type SprayQuote = SprayQuoteOk | SprayQuoteFailed;

export type SprayPositionName = 'private_backrun' | 'next_block_front' | 'round_front';

export type SprayPositionRefusalCode =
  | 'latency_unknown'
  | 'latency_too_slow'
  | 'window_closed'
  | 'signature_crossed'
  | 'invalid_time';

export type SprayPositionVerdict =
  | {
      ok: true;
      chain: SprayChain;
      rpcHost: string;
      position: SprayPositionName;
      p95Ms: number;
      p95Source: string;
      unitMs: number;
      remainingMs: number;
      budgetMs: number;
      reason: string;
    }
  | {
      ok: false;
      code: SprayPositionRefusalCode;
      chain: SprayChain;
      rpcHost: string;
      reason: string;
      waitMs?: number;
      p95Ms?: number;
      unitMs?: number;
      remainingMs?: number;
    };

export interface SprayPositionInput {
  chain: SprayChain;
  rpcHost: string;
  nowMs: number;
  /** Committed measured p95 round trip for this RPC host, in ms. Missing refuses. */
  p95Ms?: number;
  /** Where the p95 came from, with its read time. */
  p95Source?: string;
  /** Optional signature and send timestamps for the round-boundary drop check. */
  signedAtMs?: number;
  sendAtMs?: number;
  budgetMs?: number;
}

/**
 * Front-of-block/backrun position check for one chain and RPC host.
 *
 * It uses the existing `sendWindow` and `crossesBoundary` rules. A signature
 * that would land in a later ordering unit is dropped. If the measured p95 plus
 * the signature budget does not fit the unit, the host cannot be first there and
 * the send is refused. If it fits but the current unit does not have enough time
 * left, the verdict is waitable (`window_closed` with `waitMs`).
 */
export function sprayPositionVerdict(input: SprayPositionInput): SprayPositionVerdict {
  const chain = input.chain;
  const rpcHost = input.rpcHost.trim();
  const base = { chain, rpcHost };
  if (chain !== 'ethereum' && chain !== 'base' && chain !== 'arbitrum') {
    return { ok: false, ...base, code: 'invalid_time', reason: `unknown spray chain ${String(chain)}` };
  }
  if (rpcHost === '') {
    return { ok: false, ...base, code: 'latency_unknown', reason: 'RPC host is empty; ordering position is unproven' };
  }
  if (!Number.isFinite(input.nowMs) || input.nowMs < 0) {
    return { ok: false, ...base, code: 'invalid_time', reason: `nowMs must be a finite non-negative time, got ${String(input.nowMs)}` };
  }
  const budgetMs = input.budgetMs ?? SPRAY_BUDGET_MS;
  if (!Number.isFinite(budgetMs) || budgetMs < 0) {
    return { ok: false, ...base, code: 'invalid_time', reason: `budgetMs must be finite and non-negative, got ${String(budgetMs)}` };
  }
  const p95Ms = input.p95Ms;
  if (p95Ms === undefined || !Number.isFinite(p95Ms) || p95Ms < 0) {
    return {
      ok: false,
      ...base,
      code: 'latency_unknown',
      reason: `no measured p95 latency for ${rpcHost}; the committed sweep has no OK row for this host, so the position is unproven`,
    };
  }
  const p95Source = input.p95Source?.trim() ?? '';
  if (p95Source === '') {
    return {
      ok: false,
      ...base,
      code: 'latency_unknown',
      reason: `measured p95 ${p95Ms} ms for ${rpcHost} has no source and read time`,
    };
  }

  const unit = chain === 'ethereum' ? ETHEREUM_BLOCK_MS : unitMs(chain as Chain);
  if (chain === 'ethereum') {
    if (p95Ms + budgetMs > unit) {
      return {
        ok: false,
        ...base,
        code: 'latency_too_slow',
        reason: `p95 ${p95Ms} ms plus ${budgetMs} ms signature budget exceeds the ${unit} ms Ethereum block; the private send cannot be positioned safely`,
        p95Ms,
        unitMs: unit,
      };
    }
    return {
      ok: true,
      ...base,
      position: 'private_backrun',
      p95Ms,
      p95Source,
      unitMs: unit,
      remainingMs: unit,
      budgetMs,
      reason: `Flashbots Protect Fast Mode private backrun; p95 ${p95Ms} ms plus ${budgetMs} ms budget fits inside the ${unit} ms block`,
    };
  }

  if (input.signedAtMs !== undefined || input.sendAtMs !== undefined) {
    if (
      input.signedAtMs === undefined ||
      input.sendAtMs === undefined ||
      !Number.isFinite(input.signedAtMs) ||
      !Number.isFinite(input.sendAtMs)
    ) {
      return { ok: false, ...base, code: 'invalid_time', reason: 'both signedAtMs and sendAtMs must be finite to check the round boundary' };
    }
    if (crossesBoundary(chain as Chain, input.signedAtMs, input.sendAtMs)) {
      return {
        ok: false,
        ...base,
        code: 'signature_crossed',
        reason: `signature at ${input.signedAtMs} ms would land at ${input.sendAtMs} ms in a later ${chain} ordering unit; drop it and rebuild`,
      };
    }
  }

  if (p95Ms + budgetMs > unit) {
    return {
      ok: false,
      ...base,
      code: 'latency_too_slow',
      reason: `p95 ${p95Ms} ms plus ${budgetMs} ms signature budget exceeds the ${unit} ms ${chain} ordering unit; this host cannot be first there`,
      p95Ms,
      unitMs: unit,
    };
  }

  const window = sendWindow(chain as Chain, input.nowMs, budgetMs);
  const current = window.window as RoundWindow;
  if (!window.open || current.remainingMs <= p95Ms + budgetMs) {
    const waitMs = Math.max(1, Math.ceil(current.endsAtMs - input.nowMs + 1));
    return {
      ok: false,
      ...base,
      code: 'window_closed',
      reason:
        `${chain} unit ${current.unit} has ${current.remainingMs} ms left; p95 ${p95Ms} ms plus ${budgetMs} ms budget needs ` +
        `${Math.ceil(p95Ms + budgetMs)} ms; wait ${waitMs} ms for the next unit and quote again`,
      waitMs,
      p95Ms,
      unitMs: unit,
      remainingMs: current.remainingMs,
    };
  }
  const position: SprayPositionName = chain === 'arbitrum' ? 'round_front' : 'next_block_front';
  return {
    ok: true,
    ...base,
    position,
    p95Ms,
    p95Source,
    unitMs: unit,
    remainingMs: current.remainingMs,
    budgetMs,
    reason:
      `${chain} ${position}; p95 ${p95Ms} ms plus ${budgetMs} ms budget fits in the ${unit} ms unit with ` +
      `${current.remainingMs} ms left`,
  };
}

export interface HostLatencyProbe {
  host?: string;
  url?: string;
  status?: string;
  readAtPt?: string;
  rttMs?: { n?: number; p95?: number; p50?: number };
}

export interface HostLatencySweep {
  probes?: readonly HostLatencyProbe[];
}

export interface MeasuredP95 {
  p95Ms: number;
  n: number;
  readAtPt: string;
  source: string;
}

/**
 * Read one host's measured p95 from the committed latency sweep shape. A host
 * that is missing, not OK, or has no timed calls returns undefined; it is never
 * treated as zero latency.
 */
export function measuredP95FromSweep(sweep: HostLatencySweep, host: string): MeasuredP95 | undefined {
  const wanted = host.trim().toLowerCase();
  if (wanted === '' || !Array.isArray(sweep.probes)) return undefined;
  const probe = sweep.probes.find((entry) => {
    const probeHost = entry.host?.trim().toLowerCase();
    if (probeHost === wanted) return true;
    if (entry.url === undefined || !URL.canParse(entry.url)) return false;
    return new URL(entry.url).host.toLowerCase() === wanted;
  });
  if (probe === undefined || probe.status !== 'OK') return undefined;
  const p95 = probe.rttMs?.p95;
  const n = probe.rttMs?.n;
  if (p95 === undefined || !Number.isFinite(p95) || p95 < 0 || n === undefined || !Number.isInteger(n) || n <= 0) {
    return undefined;
  }
  const readAtPt = probe.readAtPt?.trim() ?? '';
  if (readAtPt === '') return undefined;
  return {
    p95Ms: p95,
    n,
    readAtPt,
    source: `${wanted} committed latency sweep (read ${readAtPt}, n=${n} timed eth_blockNumber calls, RTT p95 ${p95} ms; bound: Freebuff cloud runner, not the phone)`,
  };
}

export interface SprayRouteInput {
  pair: ArbExecutablePair;
  fromVenueId: string;
  quote: SprayQuoteOk;
  /** Contract minProfitBps read live from the target contract. */
  contractMinProfitBps: bigint;
  deadline: bigint;
  slippageBps?: number;
}

export type SprayRouteResult =
  | { ok: true; route: FlashLiquidatorRoute; minOut: bigint; contractMinOut: bigint }
  | { ok: false; reason: string };

/** Ceiling of a flash premium in bps, with the same integer rounding as the scanner. */
export function ceilFlashFeeRaw(amount: bigint, flashFeeBps: number): bigint {
  if (amount < 0n) throw new Error(`amount must not be negative, got ${amount}`);
  if (!Number.isFinite(flashFeeBps) || flashFeeBps < 0) {
    throw new Error(`flashFeeBps must be finite and non-negative, got ${String(flashFeeBps)}`);
  }
  const scaled = BigInt(Math.round(flashFeeBps * 1_000_000));
  return (amount * scaled + 9_999_999_999n) / 10_000_000_000n;
}

/**
 * Build the canonical FlashLiquidator.execute route for one fresh spray quote.
 * `minOut` is the larger of the contract floor (loan + flash premium + the
 * contract's minProfitBps floor) and the quoted output less the slippage
 * allowance. It never allows a shortfall below the contract floor.
 */
export function buildSprayRoute(input: SprayRouteInput): SprayRouteResult {
  const { quote } = input;
  if (quote.amountIn <= 0n) return { ok: false, reason: 'loan amount must be positive' };
  if (quote.expectedOut <= 0n) return { ok: false, reason: 'expected output must be positive' };
  if (quote.flashFeeBps < 0 || !Number.isFinite(quote.flashFeeBps)) {
    return { ok: false, reason: `flash premium ${String(quote.flashFeeBps)} bps is invalid` };
  }
  if (input.contractMinProfitBps < 0n) {
    return { ok: false, reason: `contract minProfitBps must not be negative, got ${input.contractMinProfitBps}` };
  }
  if (input.deadline <= 0n) return { ok: false, reason: 'deadline must be positive' };
  const slippageBps = input.slippageBps ?? SPRAY_DEFAULT_SLIPPAGE_BPS;
  if (!Number.isFinite(slippageBps) || slippageBps < 0 || slippageBps > SPRAY_MAX_SLIPPAGE_BPS) {
    return { ok: false, reason: `slippageBps must be from 0 to ${SPRAY_MAX_SLIPPAGE_BPS}, got ${String(slippageBps)}` };
  }
  const flashFeeRaw = ceilFlashFeeRaw(quote.amountIn, quote.flashFeeBps);
  const contractFloor = (quote.amountIn * input.contractMinProfitBps) / 10_000n;
  const contractMinOut = quote.amountIn + flashFeeRaw + contractFloor;
  if (quote.expectedOut < contractMinOut) {
    return {
      ok: false,
      reason:
        `expected output ${quote.expectedOut} is below the contract floor ${contractMinOut} ` +
        `(loan ${quote.amountIn} + flash fee ${flashFeeRaw} + ${input.contractMinProfitBps} bps floor ${contractFloor})`,
    };
  }
  const slippageCut = (quote.expectedOut * BigInt(Math.round(slippageBps * 1_000_000))) / 10_000_000_000n;
  const slippageMinOut = quote.expectedOut - slippageCut;
  const minOut = slippageMinOut > contractMinOut ? slippageMinOut : contractMinOut;
  const built = buildArbExecuteRoute({
    pair: input.pair,
    fromVenueId: input.fromVenueId,
    amount: quote.amountIn,
    minOut,
    minProfitUsd: 0n,
    deadline: input.deadline,
  });
  if (!built.ok) return built;
  return { ok: true, route: built.route, minOut, contractMinOut };
}

export type SprayStop =
  | 'burst_limit'
  | 'floor'
  | 'cap'
  | 'two_reverts'
  | 'quote_failed'
  | 'stale_quote'
  | 'edge_changed'
  | 'position_refused'
  | 'send_blocked'
  | 'send_failed'
  | 'invalid_options';

export interface SprayAttempt {
  attempt: number;
  quoteId: string;
  block: string;
  amountInUsd: number;
  netUsd: number;
  gasUsd: number;
  worstCaseGasUsd: number;
  outcome: 'success' | 'revert';
  atUtc: string;
  atLosAngeles: string;
}

/** One durable attempt record: result, profit, gas and the quote/block it used. */
export interface SprayAttemptRecord {
  chain: SprayChain;
  edgeId: string;
  attempt: number;
  quoteId: string;
  block: string;
  amountInUsd: number;
  outcome: 'success' | 'revert';
  profitUsd: number;
  gasUsd: number;
  worstCaseGasUsd: number;
  atUtc: string;
  atLosAngeles: string;
}

export function sprayAttemptRecord(chain: SprayChain, edgeId: string, attempt: SprayAttempt): SprayAttemptRecord {
  return {
    chain,
    edgeId,
    attempt: attempt.attempt,
    quoteId: attempt.quoteId,
    block: attempt.block,
    amountInUsd: attempt.amountInUsd,
    outcome: attempt.outcome,
    profitUsd: attempt.netUsd,
    gasUsd: attempt.gasUsd,
    worstCaseGasUsd: attempt.worstCaseGasUsd,
    atUtc: attempt.atUtc,
    atLosAngeles: attempt.atLosAngeles,
  };
}

/** One human attempt log line with its result, profit and gas. */
export function formatSprayAttempt(attempt: SprayAttempt): string {
  return (
    `attempt ${attempt.attempt}: ${attempt.outcome.toUpperCase()} quote ${attempt.quoteId} block ${attempt.block} ` +
    `size $${attempt.amountInUsd} net $${attempt.netUsd} gas $${attempt.gasUsd} worst-case gas $${attempt.worstCaseGasUsd} ` +
    `at ${attempt.atLosAngeles} (${attempt.atUtc})`
  );
}

export type StreakEnd = 'gap_closed' | 'cap_reached' | 'second_revert' | 'not_started' | 'other';

/** Explicit consecutive-hit streak report for one spray run. */
export interface SprayStreak {
  /** True once the first hit starts the streak. */
  active: boolean;
  /** Consecutive successful hits in the streak (the highest run reached). */
  hitsInARow: number;
  /** Total successful hits in the streak. */
  hitsInStreak: number;
  /** Consecutive hits at the moment the streak ended (zero after a revert or floor). */
  currentHitsInARow: number;
  /** Sum of worst-case gas plus L1 paid by every attempt in the streak. */
  totalPaidUsd: number;
  /** Sum of quoted gasUsd for every attempt in the streak. */
  totalQuotedGasUsd: number;
  /** Attempts in the streak, including reverts after the first hit. */
  sampleCount: number;
  endedBy: StreakEnd;
  stop: SprayStop;
  totalPaidBasis: string;
  source: string;
  readAtUtc: string;
  readAtLosAngeles: string;
}

export interface SprayResult {
  chain: SprayChain;
  edgeId: string;
  sizeUsd: number;
  burst: number;
  attempts: number;
  successes: number;
  reverts: number;
  quotes: number;
  waits: number;
  stop: SprayStop;
  detail: string;
  streak: SprayStreak;
  atUtc: string;
  atLosAngeles: string;
  trail: SprayAttempt[];
}

function round8(value: number): number {
  return Math.round(value * 1e8) / 1e8;
}

/** Plain-words streak report line with its source, California read time and sample count. */
export function formatSprayStreak(result: SprayResult): string {
  const streak = result.streak;
  const ended =
    streak.endedBy === 'gap_closed'
      ? `gap closed (stop ${streak.stop})`
      : streak.endedBy === 'cap_reached'
        ? `cap reached (stop ${streak.stop})`
        : streak.endedBy === 'second_revert'
          ? `second revert (stop ${streak.stop})`
          : streak.endedBy === 'not_started'
            ? 'no hit, streak did not start'
            : `ended on ${streak.stop}`;
  return (
    `streak: hits in a row ${streak.hitsInARow} · hits in streak ${streak.hitsInStreak} · ` +
    `total paid $${streak.totalPaidUsd} across the streak (worst-case gas plus L1, quoted gas $${streak.totalQuotedGasUsd}) · ` +
    `ended by ${ended} · source ${streak.source} · read ${streak.readAtLosAngeles} (${streak.readAtUtc}) · n=${streak.sampleCount}`
  );
}

export interface SprayLatencyInput {
  p95Ms?: number;
  source?: string;
}

export interface SprayDeps {
  edgeId: string;
  chain: SprayChain;
  rpcHost: string;
  policy: Policy;
  state: () => PolicyState;
  freshQuote: () => Promise<SprayQuote>;
  send: (quote: SprayQuoteOk) => Promise<'success' | 'revert'>;
  gate: ArbSendGate;
  latency: SprayLatencyInput;
  options?: Partial<SprayOptions>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Maximum times the runner waits for the next block/round, default 3. */
  maxWaitCycles?: number;
}

function errorLine(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.message.split(/\r?\n/)[0] ?? error.name;
}

/**
 * Run one small-flash-loan spray. Defaults: $100 size, 100 attempts, no send
 * unless the caller passes an allowed send gate (`DRY_RUN=false` and
 * `--confirm`). A fresh quote is required for every attempt.
 */
export async function runArbSpray(deps: SprayDeps): Promise<SprayResult> {
  const parsed = sprayOptions(deps.options);
  const now = deps.now ?? (() => Date.now());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const maxWaitCycles = deps.maxWaitCycles ?? 3;
  const trail: SprayAttempt[] = [];
  let attempts = 0;
  let successes = 0;
  let reverts = 0;
  let consecutiveReverts = 0;
  let quotes = 0;
  let waits = 0;
  let spentGasUsd = 0;
  let streakStarted = false;
  let hitsInARow = 0;
  let hitsInStreak = 0;
  let currentHitsInARow = 0;
  let totalPaidUsd = 0;
  let totalQuotedGasUsd = 0;
  let streakAttempts = 0;
  let lastQuoteId: string | undefined;
  const readNow = (): number => now();
  const endedByFor = (stop: SprayStop): StreakEnd => {
    if (!streakStarted) return 'not_started';
    if (stop === 'floor') return 'gap_closed';
    if (stop === 'burst_limit' || stop === 'cap') return 'cap_reached';
    if (stop === 'two_reverts') return 'second_revert';
    return 'other';
  };
  const finish = (stop: SprayStop, detail: string): SprayResult => {
    const stamp = dualTime(readNow());
    const endedBy = endedByFor(stop);
    const streak: SprayStreak = {
      active: streakStarted,
      hitsInARow,
      hitsInStreak,
      currentHitsInARow,
      totalPaidUsd: round8(totalPaidUsd),
      totalQuotedGasUsd: round8(totalQuotedGasUsd),
      sampleCount: streakAttempts,
      endedBy,
      stop,
      totalPaidBasis: 'sum of worst-case gas plus L1 (gasUsd + l1FeeUsd) for every attempt in the streak, the same basis as the gas cap',
      source: 'arb spray runner fresh quotes (src/arb-spray.ts); gasUsd and l1FeeUsd from each fresh leg quote',
      readAtUtc: stamp.utc,
      readAtLosAngeles: stamp.losAngeles,
    };
    return {
      chain: deps.chain,
      edgeId: deps.edgeId,
      sizeUsd: parsed.ok ? parsed.options.sizeUsd : (deps.options?.sizeUsd ?? SPRAY_DEFAULT_SIZE_USD),
      burst: parsed.ok ? parsed.options.burst : (deps.options?.burst ?? SPRAY_DEFAULT_BURST),
      attempts,
      successes,
      reverts,
      quotes,
      waits,
      stop,
      detail,
      streak,
      atUtc: stamp.utc,
      atLosAngeles: stamp.losAngeles,
      trail,
    };
  };
  if (!parsed.ok) return finish('invalid_options', parsed.reason);
  const options = parsed.options;

  while (attempts < options.burst) {
    const fresh = await deps.freshQuote();
    quotes += 1;
    if (!fresh.ok) return finish('quote_failed', `fresh quote FAILED: ${fresh.reason}`);
    if (fresh.edgeId !== deps.edgeId) {
      return finish('edge_changed', `quote is for ${fresh.edgeId}, not the detected edge ${deps.edgeId}`);
    }
    if (fresh.quoteId === lastQuoteId) {
      return finish('stale_quote', `fresh quote repeated quote id ${fresh.quoteId}; a cached quote is not a fresh permission`);
    }
    lastQuoteId = fresh.quoteId;
    const nowMs = readNow();
    const ageMs = nowMs - fresh.readAtMs;
    if (!Number.isFinite(fresh.readAtMs) || fresh.readAtMs <= 0 || ageMs < 0 || ageMs > options.maxQuoteAgeMs) {
      return finish(
        'stale_quote',
        `quote ${fresh.quoteId} age ${Number.isFinite(ageMs) ? ageMs : 'invalid'} ms is outside 0..${options.maxQuoteAgeMs} ms`,
      );
    }
    if (
      fresh.amountIn <= 0n ||
      !Number.isFinite(fresh.amountInUsd) ||
      fresh.amountInUsd <= 0 ||
      fresh.expectedOut <= 0n ||
      !Number.isFinite(fresh.expectedOutUsd) ||
      fresh.expectedOutUsd < 0 ||
      !Number.isFinite(fresh.netUsd) ||
      !Number.isFinite(fresh.gasUsd) ||
      fresh.gasUsd < 0 ||
      !Number.isFinite(fresh.worstCaseGasUsd) ||
      fresh.worstCaseGasUsd < 0 ||
      !Number.isFinite(fresh.flashFeeBps) ||
      fresh.flashFeeBps < 0
    ) {
      return finish('quote_failed', `quote ${fresh.quoteId} has a missing or invalid cost term; it is never treated as zero`);
    }
    if (fresh.amountInUsd > options.sizeUsd * 1.0001) {
      return finish(
        'quote_failed',
        `quote size $${fresh.amountInUsd} is above the configured $${options.sizeUsd} spray size`,
      );
    }

    const floor = arbFloorVerdict({
      netUsd: fresh.netUsd,
      gasUsd: fresh.gasUsd,
      minProfitOverGasUsd: deps.policy.minProfitOverGasUsd,
    });
    if (!floor.ok) {
      return finish('floor', `fresh quote net ${fresh.netUsd} below the floor ${floor.floorUsd}: ${floor.reason}`);
    }

    const currentState = deps.state();
    const stateWithSpend: PolicyState = { ...currentState, gasUsdToday: currentState.gasUsdToday + spentGasUsd };
    const cap = arbCapVerdict(
      deps.policy,
      { debtUsd: fresh.amountInUsd, gasUsd: fresh.worstCaseGasUsd },
      stateWithSpend,
    );
    if (!cap.ok) return finish('cap', `${cap.rule}: ${cap.reason}`);

    if (!deps.gate.allowed) return finish('send_blocked', deps.gate.reason);

    const position = sprayPositionVerdict({
      chain: deps.chain,
      rpcHost: deps.rpcHost,
      nowMs,
      ...(deps.latency.p95Ms === undefined ? {} : { p95Ms: deps.latency.p95Ms }),
      ...(deps.latency.source === undefined ? {} : { p95Source: deps.latency.source }),
    });
    if (!position.ok) {
      if (position.code === 'window_closed' && position.waitMs !== undefined && waits < maxWaitCycles) {
        waits += 1;
        await sleep(position.waitMs);
        continue;
      }
      return finish('position_refused', `${position.code}: ${position.reason}`);
    }

    let outcome: 'success' | 'revert';
    try {
      outcome = await deps.send(fresh);
    } catch (error) {
      // strict: the send error is returned in the stop detail and is never swallowed
      return finish('send_failed', `send threw: ${errorLine(error)}`);
    }
    attempts += 1;
    const at = dualTime(readNow());
    trail.push({
      attempt: attempts,
      quoteId: fresh.quoteId,
      block: fresh.block,
      amountInUsd: fresh.amountInUsd,
      netUsd: fresh.netUsd,
      gasUsd: fresh.gasUsd,
      worstCaseGasUsd: fresh.worstCaseGasUsd,
      outcome,
      atUtc: at.utc,
      atLosAngeles: at.losAngeles,
    });
    spentGasUsd += fresh.worstCaseGasUsd;
    if (streakStarted || outcome === 'success') {
      streakStarted = true;
      streakAttempts += 1;
      totalPaidUsd += fresh.worstCaseGasUsd;
      totalQuotedGasUsd += fresh.gasUsd;
      if (outcome === 'success') {
        hitsInStreak += 1;
        currentHitsInARow += 1;
        if (currentHitsInARow > hitsInARow) hitsInARow = currentHitsInARow;
      } else {
        currentHitsInARow = 0;
      }
    }
    if (outcome === 'success') {
      successes += 1;
      consecutiveReverts = 0;
      continue;
    }
    reverts += 1;
    consecutiveReverts += 1;
    if (consecutiveReverts >= 2) {
      return finish(
        'two_reverts',
        `${consecutiveReverts} reverts in a row (${reverts} total); the spray stops rather than paying a third revert`,
      );
    }
  }
  return finish('burst_limit', `spray reached the ${options.burst} attempt cap`);
}
