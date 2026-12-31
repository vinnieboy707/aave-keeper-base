// PURPOSE: Money policies M1 to M10 and lender ranking rules.
/**
 * Money policies M1 to M10 and lender ranking rules.
 *
 * Every function returns an explicit refusal or a value. No unknown net, no
 * stale quote, no unproven payout path and no S6 failure ever becomes counted
 * profit. Money numbers carry source and read time; a failed read is FAILED.
 */
export interface Quote {
  netUsd: string;
  readAtMs: number;
  lender: string;
  feeUsd: string;
}

export interface PayoutPath {
  proven: boolean;
  ownerAddress: string;
  recipient: string;
  source: string;
  readAt: string;
}

export interface AttemptResult {
  cause: string;
  costUsd: string;
  logged: boolean;
  codeChange: string;
}

export interface NumberClaim {
  value: number | null;
  status: 'OK' | 'FAILED';
  source: string;
  readAt: string;
}

export interface CapState {
  loanUsd: number;
  gasUsd: number;
  spentTodayUsd: number;
}

export interface CapLimits {
  maxLoanPerAssetUsd: number;
  maxGasUsd: number;
  maxDailySpendUsd: number;
}

export type Verdict = { ok: true; value?: unknown } | { ok: false; code: string; reason: string };

const micros = (raw: string): number | undefined => {
  if (!/^\d+(?:\.\d{1,6})?$/.test(raw.trim())) return undefined;
  const [whole, frac = ''] = raw.trim().split('.');
  return Number(whole) * 1_000_000 + Number(frac.padEnd(6, '0'));
};

/**
 * M1: the positive profit floor above gas was removed (m321). Net must be
 * known, never negative, and above gas: zero or below is refused. There is no
 * extra cent above gas; minProfitOverGasUsd is 0.
 */
export function checkProfitFloor(input: { netUsd: string | null; gasUsd: string }): Verdict {
  const net = input.netUsd === null ? undefined : micros(input.netUsd);
  const gas = micros(input.gasUsd);
  if (net === undefined || gas === undefined) return { ok: false, code: 'M1_UNKNOWN_NET', reason: 'net and gas must be known decimal USD values' };
  if (net < 0) return { ok: false, code: 'M1_NEGATIVE_NET', reason: 'net must never be negative' };
  if (net <= gas) return { ok: false, code: 'M1_BELOW_ZERO_LINE', reason: 'net after gas must be above zero: no positive floor above gas (minProfitOverGasUsd is 0, m321)' };
  return { ok: true };
}

/** M2: a quote older than maxAgeMs is stale and must be skipped and logged. */
export function checkFreshQuote(input: { quoteReadAtMs: number; nowMs: number; maxAgeMs: number }): Verdict {
  if (!Number.isFinite(input.quoteReadAtMs) || !Number.isFinite(input.nowMs) || input.maxAgeMs < 0) return { ok: false, code: 'M2_UNKNOWN_TIME', reason: 'quote time and now must be known' };
  if (input.quoteReadAtMs > input.nowMs) return { ok: false, code: 'M2_FUTURE_QUOTE', reason: 'quote time is in the future' };
  if (input.nowMs - input.quoteReadAtMs > input.maxAgeMs) return { ok: false, code: 'M2_STALE_QUOTE', reason: 'quote is stale: skip and log' };
  return { ok: true };
}

/** M3: no attempt without a proven payout path to the owner. */
export function checkPayoutPath(path: PayoutPath): Verdict {
  if (!path.proven) return { ok: false, code: 'M3_NO_PAYOUT_PROOF', reason: 'payout path to the owner is not proven' };
  if (path.ownerAddress.trim() === '' || path.recipient.trim() === '' || path.recipient.toLowerCase() !== path.ownerAddress.toLowerCase()) return { ok: false, code: 'M3_WRONG_RECIPIENT', reason: 'payout recipient must equal the owner address' };
  if (path.source.trim() === '' || path.readAt.trim() === '') return { ok: false, code: 'M3_NO_SOURCE', reason: 'payout proof needs source and read time' };
  return { ok: true };
}

/**
 * M4: rank by highest real net. Within one cent (0.01 USD) the faster route
 * wins the tie. Net first, speed only as tiebreak inside one cent.
 */
export function rankQuotes(quotes: readonly (Quote & { speedMs: number })[]): (Quote & { speedMs: number })[] {
  for (const quote of quotes) {
    if (micros(quote.netUsd) === undefined) throw new Error(`M4: quote net is not a known number: ${quote.netUsd}`);
    if (!Number.isFinite(quote.speedMs) || quote.speedMs < 0) throw new Error('M4: speedMs must be a known non-negative number');
  }
  return [...quotes].sort((a, b) => {
    const diff = micros(b.netUsd)! - micros(a.netUsd)!;
    if (Math.abs(diff) > 10_000) return diff; // more than one cent: higher net first
    return a.speedMs - b.speedMs; // inside one cent: speed tiebreak
  });
}

/** M4 lender rule: precomputed order per asset, pick the lender with highest real net, backup next. */
export function pickLender(asset: string, order: readonly string[], quotes: readonly Quote[]): { lender: string; backup?: string } | null {
  if (order.length === 0) return null;
  const ranked = quotes
    .filter((quote) => quote.lender !== '' && micros(quote.netUsd) !== undefined)
    .sort((a, b) => micros(b.netUsd)! - micros(a.netUsd)!);
  const byLender = new Map(ranked.map((quote) => [quote.lender, quote]));
  const contenders = order.map((lender) => byLender.get(lender)).filter((quote): quote is Quote => quote !== undefined);
  if (contenders.length === 0) return null;
  const sorted = [...contenders].sort((a, b) => micros(b.netUsd)! - micros(a.netUsd)!);
  void asset;
  return sorted.length > 1 ? { lender: sorted[0]!.lender, backup: sorted[1]!.lender } : { lender: sorted[0]!.lender };
}

/** M5: replay winners with fresh quotes until net under floor, cap hit or two reverts. */
export function replayDecision(input: { netUsd: string; floorUsd: string; capHit: boolean; reverts: number; freshQuote: boolean }): { action: 'replay' | 'stop'; reason: string } {
  const net = micros(input.netUsd);
  const floor = micros(input.floorUsd);
  if (!input.freshQuote) return { action: 'stop', reason: 'quote is not fresh' };
  if (net === undefined || floor === undefined) return { action: 'stop', reason: 'net or floor is unknown' };
  if (net < floor) return { action: 'stop', reason: 'net is under the floor' };
  if (input.capHit) return { action: 'stop', reason: 'cap hit' };
  if (input.reverts >= 2) return { action: 'stop', reason: 'two reverts' };
  return { action: 'replay', reason: 'fresh quote and net at or above floor' };
}

/** M6: every failed or missed attempt gets a cause, a logged cost and a code change. */
export function checkFailedAttempt(input: AttemptResult): Verdict {
  if (input.cause.trim() === '') return { ok: false, code: 'M6_NO_CAUSE', reason: 'failed or missed attempt needs a cause' };
  if (micros(input.costUsd) === undefined) return { ok: false, code: 'M6_NO_COST', reason: 'failed or missed attempt needs a logged cost' };
  if (!input.logged) return { ok: false, code: 'M6_NOT_LOGGED', reason: 'failed or missed attempt cost must be logged' };
  if (input.codeChange.trim() === '') return { ok: false, code: 'M6_NO_CODE_CHANGE', reason: 'failed or missed attempt needs a code change' };
  return { ok: true };
}

/** M7: every money number carries source and read time; a failed read never becomes a number. */
export function checkMoneyNumber(claim: NumberClaim): Verdict {
  if (claim.status !== 'OK') return { ok: false, code: 'M7_FAILED_READ', reason: 'failed read must stay FAILED and never become a number' };
  if (claim.value === null || !Number.isFinite(claim.value)) return { ok: false, code: 'M7_NO_VALUE', reason: 'money number must be known' };
  if (claim.source.trim() === '' || claim.readAt.trim() === '') return { ok: false, code: 'M7_NO_SOURCE', reason: 'money number needs source and read time' };
  return { ok: true };
}

/** M8: only stages S1 to S7 serve a money journey; everything else is out of scope. */
export const IN_SCOPE_STAGES = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7'] as const;
export function classifyScope(item: { name: string; stage?: string }): { inScope: boolean; status: string; reason: string } {
  if (item.stage !== undefined && (IN_SCOPE_STAGES as readonly string[]).includes(item.stage)) return { inScope: true, status: 'IN SCOPE', reason: `serves money journey stage ${item.stage}` };
  return { inScope: false, status: 'OUT OF SCOPE', reason: 'does not serve a money journey stage S1 to S7' };
}

/** M9: stop on breach of max loan per asset, max gas or daily spend. */
export function checkCaps(input: { state: CapState; limits: CapLimits; projected: { loanUsd: number; gasUsd: number } }): Verdict {
  const { state, limits, projected } = input;
  for (const [name, value] of Object.entries({ loan: projected.loanUsd, gas: projected.gasUsd, spent: state.spentTodayUsd, limits: limits.maxLoanPerAssetUsd, capGas: limits.maxGasUsd, capSpend: limits.maxDailySpendUsd })) {
    if (!Number.isFinite(value) || value < 0) return { ok: false, code: 'M9_UNKNOWN_CAP', reason: `${name} must be a known non-negative number` };
  }
  if (projected.loanUsd > limits.maxLoanPerAssetUsd) return { ok: false, code: 'M9_LOAN_CAP', reason: 'max loan per asset breached: stop' };
  if (projected.gasUsd > limits.maxGasUsd) return { ok: false, code: 'M9_GAS_CAP', reason: 'max gas breached: stop' };
  if (state.spentTodayUsd + projected.gasUsd > limits.maxDailySpendUsd) return { ok: false, code: 'M9_SPEND_CAP', reason: 'daily spend limit breached: stop' };
  return { ok: true };
}

/** M10: profit counts only after S6 (proof the money is mine) passes. */
export function countProfit(input: { netUsd: string; s6Passed: boolean; ownerBalanceDeltaUsd?: string }): Verdict {
  const net = micros(input.netUsd);
  if (net === undefined) return { ok: false, code: 'M10_UNKNOWN_NET', reason: 'net must be known' };
  if (!input.s6Passed) return { ok: false, code: 'M10_S6_NOT_PASSED', reason: 'profit is expected, not counted, until S6 passes' };
  if (input.ownerBalanceDeltaUsd === undefined || micros(input.ownerBalanceDeltaUsd) === undefined) return { ok: false, code: 'M10_NO_OWNER_DELTA', reason: 'S6 proof needs the owner balance before and after' };
  return { ok: true, value: micros(input.ownerBalanceDeltaUsd)! };
}

/** Friendly lender order per asset: precomputed, fixed document fees hard-coded, one tx per attempt. */
export const LENDER_ORDER: Record<string, readonly string[]> = {
  'weETH/WETH': ['balancer-v2', 'aave-v3', 'uniswap-v3'],
  'cbBTC/USDC': ['balancer-v2', 'aave-v3', 'morpho-blue'],
  'WETH/USDC': ['balancer-v2', 'aave-v3', 'morpho-blue'],
};
export const FIXED_DOC_FEES_BPS: Record<string, number> = { 'balancer-v2': 0, 'aave-v3': 5, 'morpho-blue': 0, 'uniswap-v3': 5 };
export const ONE_TX_PER_ATTEMPT = true;
