// PURPOSE: Revert-reason taxonomy and the written response to every negative result.
/**
 * Revert-reason taxonomy and the written response to every negative result.
 *
 * Each code names the action the continuous runner takes before another
 * attempt can spend gas: back off the route, cool the pair for N minutes,
 * raise the profit bar, halve the size, switch host or pause swaps. A fee that
 * the lender docs leave UNKNOWN is never guessed as zero; the route is refused
 * and backed off until a real fee read exists.
 */
export type RevertCode =
  | 'net_not_positive'
  | 'price_adverse'
  | 'fee_unknown'
  | 'costs_missing'
  | 'quotes_missing'
  | 'quote_inconsistent'
  | 'dry_run_failed'
  | 'stale_block'
  | 'not_matched'
  | 'swaps_paused'
  | 'no_sender'
  | 'wallet_read_failed'
  | 'submit_refused'
  | 'owner_mismatch'
  | 'repay_failed'
  | 'profit_failed'
  | 'receipt_bad'
  | 'out_of_gas'
  | 'deadline_expired'
  | 'provider_unavailable'
  | 'paused_contract'
  | 'invalid_route'
  | 'not_profitable_revert'
  | 'unknown_revert'
  | 'gas_cap'
  | 'daily_gas_cap'
  | 'loss_streak'
  | 'pair_blacklisted'
  | 'size_limit'
  | 'stale_feed'
  | 'allowlist_refused'
  | 'chenzo_gate'
  | 'kill_switch';

export type RunnerAction =
  | 'back_off_route'
  | 'cool_pair'
  | 'raise_profit_bar'
  | 'halve_size'
  | 'switch_host'
  | 'pause_swaps';

export interface RevertPolicy {
  code: RevertCode;
  actions: RevertAction[];
  cooldownMinutes: number;
  profitBarIncreaseUsd: number;
  /** Multiplier applied to the current size when `halve_size` is present. */
  sizeFactor: number;
  reason: string;
  /** True when the policy prevents spending gas on the same failing route. */
  savesGas: true;
  /** Fee or limit basis from lender docs; UNKNOWN means refuse, never guess. */
  feeBasis?: {
    status: 'KNOWN' | 'UNKNOWN' | 'NOT_APPLICABLE';
    sourceUrl?: string;
    readAtPt?: string;
    note: string;
  };
}

export interface RevertAction {
  action: RunnerAction;
  /** Minutes for back_off_route or cool_pair. */
  minutes?: number;
  /** USD added to the profit bar for raise_profit_bar. */
  usd?: number;
}

function policy(
  code: RevertCode,
  actions: RevertAction[],
  reason: string,
  extra: Partial<Omit<RevertPolicy, 'code' | 'actions' | 'reason' | 'savesGas'>> = {},
): RevertPolicy {
  const cooldownMinutes = Math.max(...actions.map((item) => item.minutes ?? 0), extra.cooldownMinutes ?? 0);
  const profitBarIncreaseUsd =
    actions.filter((item) => item.action === 'raise_profit_bar').reduce((sum, item) => sum + (item.usd ?? 0), 0) +
    (extra.profitBarIncreaseUsd ?? 0);
  const hasHalve = actions.some((item) => item.action === 'halve_size');
  return {
    code,
    actions,
    cooldownMinutes,
    profitBarIncreaseUsd,
    sizeFactor: hasHalve ? 0.5 : 1,
    reason,
    savesGas: true,
    ...extra,
  };
}

/** Every negative result has one written rule. UNKNOWN fee stays refused. */
export const REVERT_POLICIES: Readonly<Record<RevertCode, RevertPolicy>> = {
  net_not_positive: policy(
    'net_not_positive',
    [{ action: 'raise_profit_bar', usd: 0.25 }, { action: 'back_off_route', minutes: 1 }],
    'both fresh quotes are at or below the profit bar; raise the bar and back off the route before another dry run',
  ),
  price_adverse: policy(
    'price_adverse',
    [{ action: 'cool_pair', minutes: 5 }, { action: 'back_off_route', minutes: 5 }],
    'fresh prices moved against the legs; cool the pair for 5 minutes and back off the route',
  ),
  fee_unknown: policy(
    'fee_unknown',
    [{ action: 'back_off_route', minutes: 60 }],
    'flash lender fee is UNKNOWN; keep refusing and never guess zero',
    {
      feeBasis: {
        status: 'UNKNOWN',
        sourceUrl: 'https://developers.skyeco.com/protocol/liquidity/dai-flash-mint/',
        readAtPt: '2026-12-24 05:06:51 PST',
        note: 'DssFlash toll is in wad units with no numeric bps; Euler, DODO and Fluid fees are also not numerically stated in their docs; read live before use',
      },
    },
  ),
  costs_missing: policy(
    'costs_missing',
    [{ action: 'back_off_route', minutes: 10 }, { action: 'switch_host', minutes: 0 }],
    'a fee or cost term is missing or FAILED; back off the route and read it from another host before retrying',
  ),
  quotes_missing: policy(
    'quotes_missing',
    [{ action: 'switch_host', minutes: 0 }, { action: 'back_off_route', minutes: 2 }],
    'a fresh quote read failed; switch host and back off briefly, never treat the failed read as zero',
  ),
  quote_inconsistent: policy(
    'quote_inconsistent',
    [{ action: 'cool_pair', minutes: 3 }, { action: 'back_off_route', minutes: 3 }, { action: 'halve_size', minutes: 0 }],
    'the two fresh quotes disagree or are at different blocks; cool the pair, halve size and back off',
  ),
  dry_run_failed: policy(
    'dry_run_failed',
    [{ action: 'back_off_route', minutes: 10 }, { action: 'halve_size', minutes: 0 }],
    'the exact dry run reverted; no gas was spent, halve size and back off the route for 10 minutes',
  ),
  stale_block: policy(
    'stale_block',
    [{ action: 'cool_pair', minutes: 1 }, { action: 'back_off_route', minutes: 1 }],
    'the dry run block does not match the fresh quote block; cool the pair for 1 minute',
  ),
  not_matched: policy(
    'not_matched',
    [{ action: 'back_off_route', minutes: 30 }],
    'venue or flash lender did not match; back off the route and require a recorded match',
  ),
  swaps_paused: policy(
    'swaps_paused',
    [{ action: 'pause_swaps', minutes: 60 }, { action: 'back_off_route', minutes: 60 }],
    'swaps are paused after a dangerous failure; keep swaps paused and back off',
  ),
  no_sender: policy(
    'no_sender',
    [{ action: 'back_off_route', minutes: 60 }],
    'no sender is configured while DRY_RUN=false; back off and stop without sending',
  ),
  wallet_read_failed: policy(
    'wallet_read_failed',
    [{ action: 'pause_swaps', minutes: 60 }, { action: 'switch_host', minutes: 0 }],
    'the wallet balance read FAILED; pause swaps and switch host, never treat the balance as zero or healthy',
  ),
  submit_refused: policy(
    'submit_refused',
    [{ action: 'back_off_route', minutes: 15 }, { action: 'cool_pair', minutes: 15 }, { action: 'halve_size', minutes: 0 }],
    'the submitted transaction reverted or threw; cool the pair, halve size and back off for 15 minutes',
  ),
  owner_mismatch: policy(
    'owner_mismatch',
    [{ action: 'pause_swaps', minutes: 60 }, { action: 'back_off_route', minutes: 60 }],
    'the receipt owner or profit recipient is not the configured owner; pause swaps and back off',
  ),
  repay_failed: policy(
    'repay_failed',
    [{ action: 'pause_swaps', minutes: 60 }, { action: 'back_off_route', minutes: 60 }],
    'the receipt did not prove full flash repayment; pause swaps and back off',
  ),
  profit_failed: policy(
    'profit_failed',
    [{ action: 'pause_swaps', minutes: 60 }, { action: 'back_off_route', minutes: 60 }],
    'the receipt did not prove positive owner profit; pause swaps and back off',
  ),
  receipt_bad: policy(
    'receipt_bad',
    [{ action: 'pause_swaps', minutes: 30 }, { action: 'back_off_route', minutes: 30 }],
    'receipt fields are malformed; pause swaps and back off until the receipt decoder is fixed',
  ),
  out_of_gas: policy(
    'out_of_gas',
    [{ action: 'back_off_route', minutes: 10 }, { action: 'halve_size', minutes: 0 }, { action: 'switch_host', minutes: 0 }],
    'the transaction ran out of gas; halve size, switch host for the next estimate and back off',
  ),
  deadline_expired: policy(
    'deadline_expired',
    [{ action: 'back_off_route', minutes: 2 }, { action: 'switch_host', minutes: 0 }],
    'the route deadline expired before settlement; back off and switch host',
  ),
  provider_unavailable: policy(
    'provider_unavailable',
    [{ action: 'switch_host', minutes: 0 }, { action: 'back_off_route', minutes: 5 }],
    'the RPC host or provider is unavailable; switch host and back off for 5 minutes',
  ),
  paused_contract: policy(
    'paused_contract',
    [{ action: 'pause_swaps', minutes: 60 }, { action: 'back_off_route', minutes: 60 }],
    'the contract is paused; pause swaps and back off',
  ),
  invalid_route: policy(
    'invalid_route',
    [{ action: 'back_off_route', minutes: 60 }],
    'the contract refused the route as invalid or mismatched; back off for 60 minutes',
  ),
  not_profitable_revert: policy(
    'not_profitable_revert',
    [{ action: 'raise_profit_bar', usd: 0.5 }, { action: 'cool_pair', minutes: 5 }, { action: 'back_off_route', minutes: 5 }],
    'the contract reverted NotProfitable; raise the profit bar by 0.50 USD, cool the pair and back off 5 minutes',
  ),
  unknown_revert: policy(
    'unknown_revert',
    [{ action: 'back_off_route', minutes: 30 }, { action: 'halve_size', minutes: 0 }],
    'the revert reason is unknown; halve size and back off for 30 minutes so the same call cannot lose gas twice',
  ),
  gas_cap: policy(
    'gas_cap',
    [{ action: 'back_off_route', minutes: 5 }, { action: 'halve_size', minutes: 0 }],
    'per-attempt gas is above the effective cap (policy, operator ceiling or wallet); back off and halve size',
  ),
  daily_gas_cap: policy(
    'daily_gas_cap',
    [{ action: 'back_off_route', minutes: 60 }, { action: 'pause_swaps', minutes: 60 }],
    'daily gas would exceed the effective cap; back off and pause swaps for an hour',
  ),
  loss_streak: policy(
    'loss_streak',
    [{ action: 'back_off_route', minutes: 10 }, { action: 'halve_size', minutes: 0 }],
    'three reverts in a row on one route make it cold for the route rule cooldown; no quote or send while cold',
  ),
  pair_blacklisted: policy(
    'pair_blacklisted',
    [{ action: 'back_off_route', minutes: 60 }, { action: 'pause_swaps', minutes: 60 }],
    'a second cold trip blacklists the pair until Chenzo clears it; no quote or send for that pair',
  ),
  size_limit: policy(
    'size_limit',
    [{ action: 'back_off_route', minutes: 5 }, { action: 'halve_size', minutes: 0 }],
    'size is above real pool depth or the lender limit, or the measured inputs are missing; refuse and halve',
  ),
  stale_feed: policy(
    'stale_feed',
    [{ action: 'cool_pair', minutes: 5 }, { action: 'back_off_route', minutes: 5 }],
    'a price read is stale, has no read time or is from the same block; put the pair on hold for 5 minutes',
  ),
  allowlist_refused: policy(
    'allowlist_refused',
    [{ action: 'back_off_route', minutes: 60 }],
    'route, lender, lender docs or fork dry run is not checked; the new route stays blocked',
  ),
  chenzo_gate: policy(
    'chenzo_gate',
    [{ action: 'back_off_route', minutes: 60 }],
    'a money move needs --confirm, Chenzo yes and DRY_RUN=false; no sign, send or contract change',
  ),
  kill_switch: policy(
    'kill_switch',
    [{ action: 'pause_swaps', minutes: 60 }, { action: 'back_off_route', minutes: 60 }],
    'the kill switch tripped on STOP, host failure, rate limit or missing heartbeat; stop firing and leave positions untouched',
  ),
};

export function policyFor(code: RevertCode): RevertPolicy {
  return REVERT_POLICIES[code];
}

export const REVERT_CODES = Object.keys(REVERT_POLICIES) as RevertCode[];

/**
 * Maps a raw revert or error string to one taxonomy code. Unrecognized text is
 * `unknown_revert`, never retried immediately.
 */
export function classifyRevert(errorText: string): RevertCode {
  const text = errorText.toLowerCase();
  if (/fee[_ ]unknown|flash fee is unknown|true net cannot be proven/.test(text)) return 'fee_unknown';
  if (/notprofitable|not profitable/.test(text)) return 'not_profitable_revert';
  if (/out of gas|gas required exceeds|intrinsic gas too low/.test(text)) return 'out_of_gas';
  if (/deadlineexpired|deadline expired|expired/.test(text)) return 'deadline_expired';
  if (/paused\(\)|is paused|contract is paused/.test(text)) return 'paused_contract';
  if (/notpending|not pending/.test(text)) return 'invalid_route';
  if (/badroute|badlegs|unknownprovider|providerhasnocode|providermismatch|notprovider|nothingseized/.test(text)) {
    return 'invalid_route';
  }
  if (/repayshortfall|repay shortfall|repay failed|repayment/.test(text)) return 'repay_failed';
  if (/nonce|replacement|timeout|timed out|econn|failed to fetch|network|rpc/.test(text)) return 'provider_unavailable';
  if (/owner|profit recipient/.test(text)) return 'owner_mismatch';
  if (/profit/.test(text)) return 'profit_failed';
  if (/adverse|price/.test(text)) return 'price_adverse';
  if (/quote/.test(text)) return 'quotes_missing';
  if (/cost|missing fee/.test(text)) return 'costs_missing';
  return 'unknown_revert';
}

/** The action names a rule will perform, as a stable list for docs and tests. */
export function actionsFor(code: RevertCode): RunnerAction[] {
  return policyFor(code).actions.map((item) => item.action);
}
