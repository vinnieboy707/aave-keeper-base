/**
 * The roll: a report every 100 executions the keeper actually sent.
 *
 * Three rules shape this module.
 *
 * 1. **The audit chain is the only source.** A send exists because a `sent` line
 *    carries its hash; a result exists because a `trade` line carries the block,
 *    the gas and the payout. Nothing is estimated here and nothing is read from
 *    memory: a field the records do not have prints as "not recorded".
 * 2. **A failed report never fails the keeper.** Delivery is attempted off the
 *    send path; a failure is logged, kept in `state/roll.json` and retried on the
 *    next send. `note()` resolves even when every channel is down.
 * 3. **One report per multiple of 100.** The publisher tracks how many windows it
 *    has closed, so the 100th send reports once even if the receipt arrives after
 *    the 101st send was broadcast.
 *
 * Only integer arithmetic is used for money: USD is an 8-decimal integer, the
 * same base unit the Aave oracle answers in. A total is exact, not "about right".
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { log } from './logger.js';
import { AUDIT_PATH } from './policy.js';
import { DEFAULT_MIN_PROFIT_OVER_GAS_USD } from './profit-floor.js';

export const ROLL_EVERY = 100;
export const ROLL_STATE_PATH = process.env.ROLL_STATE_FILE ?? 'state/roll.json';

export type TradeStatus = 'success' | 'revert' | 'unconfirmed';

/** One broadcast transaction, proven by its hash. */
export interface RollSend {
  seq: number;
  ts: string;
  hash: string;
  user: string;
}

/**
 * What the chain proved about one send. `profitRaw` and `flashFeeRaw` are in
 * debt-asset base units; `debtUsd8` is the USD value of the debt recorded when
 * the trade was priced, so the ratio converts profit to USD without a new price.
 */
export interface RollTrade {
  route: string;
  status: TradeStatus;
  block?: number;
  gasUsed?: string;
  /** Actual `gasUsed × effectiveGasPrice`, in wei. */
  gasCostWei?: string;
  profitRaw?: string;
  flashFeeRaw?: string;
  debtCoveredRaw?: string;
  debtUsd8?: string;
  /** ETH/USD read at confirmation, 8 decimals. */
  ethUsd8?: string;
  floorBps?: number;
}

export interface RollSkip {
  seq: number;
  ts: string;
  rule: string;
}

/** A confirmed execution written before `trade` existed; kept as a fallback. */
export interface RollExecution {
  block?: number;
  gasUsed?: string;
  profitRaw?: string;
}

export interface RollData {
  sends: RollSend[];
  trades: Map<string, RollTrade>;
  executions: Map<string, RollExecution>;
  skips: RollSkip[];
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function text(source: Record<string, unknown>, key: string): string | undefined {
  const value = source[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function count(source: Record<string, unknown>, key: string): number | undefined {
  const value = source[key];
  return typeof value === 'number' && Number.isInteger(value) ? value : undefined;
}

function big(value: unknown): string | undefined {
  return typeof value === 'string' && /^\d+$/.test(value) ? value : undefined;
}

/**
 * Parses the audit lines into sends, trades, executions and skips.
 *
 * A duplicate `sent` hash collapses to its first line: a resumed keeper can write
 * the same confirmation twice and counting it twice would inflate the roll.
 */
export function readRollData(lines: readonly string[]): RollData {
  const sends: RollSend[] = [];
  const trades = new Map<string, RollTrade>();
  const executions = new Map<string, RollExecution>();
  const skips: RollSkip[] = [];
  const seen = new Set<string>();
  let skipped = 0;

  for (const raw of lines) {
    if (raw.trim() === '') continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      skipped += 1;
      continue;
    }
    const event = asRecord(parsed);
    if (event === undefined) {
      skipped += 1;
      continue;
    }
    const seq = count(event, 'seq') ?? 0;
    const ts = text(event, 'ts') ?? '';

    if (event.event === 'sent') {
      const hash = text(event, 'txHash') ?? text(event, 'hash');
      const user = text(event, 'user');
      if (hash === undefined) continue;
      if (seen.has(hash.toLowerCase())) continue;
      seen.add(hash.toLowerCase());
      sends.push({ seq, ts, hash, user: user ?? 'not recorded' });
      continue;
    }

    if (event.event === 'trade') {
      const hash = text(event, 'txHash') ?? text(event, 'hash');
      const status = event.status;
      if (hash === undefined) continue;
      if (status !== 'success' && status !== 'revert' && status !== 'unconfirmed') continue;
      trades.set(hash.toLowerCase(), {
        route: text(event, 'route') ?? 'not recorded',
        status,
        block: count(event, 'block'),
        gasUsed: big(event.gasUsed),
        gasCostWei: big(event.gasCostWei),
        profitRaw: big(event.profitRaw),
        flashFeeRaw: big(event.flashFeeRaw),
        debtCoveredRaw: big(event.debtCoveredRaw),
        debtUsd8: big(event.debtUsd8),
        ethUsd8: big(event.ethUsd8),
        floorBps: count(event, 'floorBps'),
      });
      continue;
    }

    if (event.event === 'executed') {
      const hash = text(event, 'txHash') ?? text(event, 'hash');
      if (hash === undefined) continue;
      executions.set(hash.toLowerCase(), {
        block: count(event, 'block'),
        gasUsed: big(event.gasUsed),
        profitRaw: big(event.profit),
      });
      continue;
    }

    if (event.event === 'skip') {
      const rule = text(event, 'rule');
      if (rule === undefined) continue;
      skips.push({ seq, ts, rule });
    }
  }

  sends.sort((a, b) => a.seq - b.seq);
  skips.sort((a, b) => a.seq - b.seq);
  if (skipped > 0) log.warn(`roll: skipped ${skipped} unreadable audit line(s)`);
  return { sends, trades, executions, skips };
}

/** USD in 8 decimals, from an amount in debt-asset units and its recorded USD value. */
function debtToUsd8(amount: bigint, debtCoveredRaw: bigint, debtUsd8: bigint): bigint | undefined {
  if (debtCoveredRaw <= 0n) return undefined;
  return (amount * debtUsd8) / debtCoveredRaw;
}

/** Gas cost in USD 8 decimals: wei × USD-per-ETH (8 dp) / 1e18. */
function gasToUsd8(gasCostWei: bigint, ethUsd8: bigint): bigint {
  return (gasCostWei * ethUsd8) / 1_000_000_000_000_000_000n;
}

/** Median of whole numbers; the lower middle for an even count, never a float. */
function median(values: readonly bigint[]): bigint | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const middle = Math.floor(sorted.length / 2);
  const value = sorted[middle];
  if (value === undefined) return undefined;
  if (sorted.length % 2 === 1) return value;
  const lower = sorted[middle - 1];
  if (lower === undefined) return value;
  return (lower + value) / 2n;
}

/** Skip rules, grouped into the four causes the report names. */
function skipBucket(rule: string): 'profitFloor' | 'gasCeiling' | 'dailyCap' | 'sanctions' | 'other' {
  switch (rule) {
    case 'minNetProfitUsd':
    case 'minProfitOverGasUsd':
    case 'minBonusBps':
    case 'floor-unreachable':
    case 'cost-above-bonus':
    case 'contest':
      return 'profitFloor';
    case 'maxGasUsd':
    case 'maxGasPriceGwei':
    case 'gas-above-per-trade-cap':
      return 'gasCeiling';
    case 'maxDailyRepayUsd':
    case 'maxDailyGasUsd':
    case 'maxDebtToCoverUsd':
      return 'dailyCap';
    case 'sanctionedBorrower':
    case 'sanctionsUnavailable':
      return 'sanctions';
    default:
      return 'other';
  }
}

export interface TradeLine {
  netUsd8: bigint;
  route: string;
  /** Priced trades on this route in the window. */
  n: number;
}

export interface WindowReport {
  label: string;
  from: number;
  to: number;
  startTs?: string;
  endTs?: string;
  sent: number;
  success: number;
  revert: number;
  unconfirmed: number;
  grossUsd8?: bigint;
  gasUsd8?: bigint;
  flashUsd8?: bigint;
  netUsd8?: bigint;
  floorBps?: number;
  best?: TradeLine;
  worst?: TradeLine;
  medianGasUsed?: bigint;
  skips: { profitFloor: number; gasCeiling: number; dailyCap: number; sanctions: number; other: number };
}

interface Resolved {
  send: RollSend;
  status: TradeStatus;
  trade?: RollTrade;
  gasUsed?: bigint;
  profitUsd8?: bigint;
  flashUsd8?: bigint;
  gasUsd8?: bigint;
  netUsd8?: bigint;
  route?: string;
}

function resolve(send: RollSend, data: RollData): Resolved {
  const key = send.hash.toLowerCase();
  const trade = data.trades.get(key);
  const execution = data.executions.get(key);
  const status: TradeStatus = trade?.status ?? (execution === undefined ? 'unconfirmed' : 'success');
  const gasUsed = trade?.gasUsed ?? execution?.gasUsed;

  const profitRaw = trade?.profitRaw ?? execution?.profitRaw;
  const covered = trade?.debtCoveredRaw;
  const debtUsd8 = trade?.debtUsd8;
  const ethUsd8 = trade?.ethUsd8;

  let profitUsd8: bigint | undefined;
  if (profitRaw !== undefined && covered !== undefined && debtUsd8 !== undefined) {
    profitUsd8 = debtToUsd8(BigInt(profitRaw), BigInt(covered), BigInt(debtUsd8));
  }

  let flashUsd8: bigint | undefined;
  if (trade?.flashFeeRaw !== undefined && covered !== undefined && debtUsd8 !== undefined) {
    flashUsd8 = debtToUsd8(BigInt(trade.flashFeeRaw), BigInt(covered), BigInt(debtUsd8));
  }

  let gasUsd8: bigint | undefined;
  if (trade?.gasCostWei !== undefined && ethUsd8 !== undefined) {
    gasUsd8 = gasToUsd8(BigInt(trade.gasCostWei), BigInt(ethUsd8));
  }

  let netUsd8: bigint | undefined;
  if (status === 'revert' && gasUsd8 !== undefined) netUsd8 = -gasUsd8;
  else if (profitUsd8 !== undefined && gasUsd8 !== undefined && status === 'success') {
    netUsd8 = profitUsd8 - gasUsd8;
  }

  return {
    send,
    status,
    trade,
    gasUsed: gasUsed === undefined ? undefined : BigInt(gasUsed),
    profitUsd8,
    flashUsd8,
    gasUsd8,
    netUsd8,
    route: trade?.route,
  };
}

export interface FeeLedgerRow {
  tx_hash: string;
  route: string;
  /** All USD fields are 8-decimal integers. */
  size_usd: bigint;
  gas_usd: bigint;
  flash_fee_usd: bigint;
  net_usd: bigint;
}

/**
 * Builds one fee-ledger row from a successful trade. Pure: it reads only the
 * parsed records and returns undefined when the trade is not a complete success.
 */
export function buildFeeLedgerRow(send: RollSend, data: RollData): FeeLedgerRow | undefined {
  const resolved = resolve(send, data);
  if (resolved.status !== 'success') return undefined;
  if (resolved.route === undefined) return undefined;
  if (resolved.trade?.debtUsd8 === undefined) return undefined;
  if (
    resolved.gasUsd8 === undefined ||
    resolved.flashUsd8 === undefined ||
    resolved.netUsd8 === undefined
  ) {
    return undefined;
  }
  return {
    tx_hash: send.hash,
    route: resolved.route,
    size_usd: BigInt(resolved.trade.debtUsd8),
    gas_usd: resolved.gasUsd8,
    flash_fee_usd: resolved.flashUsd8,
    net_usd: resolved.netUsd8,
  };
}

export interface PublicFeeLedgerRow {
  project: 'block_recovery';
  chain: string;
  kind: 'gas' | 'flash_loan_fee';
  tx_hash: string;
  trade_hash: string;
  native_amount: string;
  native_symbol: 'USD';
  usd_at_time: string;
  price_source: 'audit_trade_record';
  deductible: true;
  detail: {
    route: string;
    size_usd: string;
    gas_usd: string;
    flash_fee_usd: string;
    net_usd: string;
    usd_unit: '1e-8 USD';
  };
  ts: string;
}

/** Exact 8-decimal USD text for a numeric column, with no float rounding. */
function usd8Text(value: bigint): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = abs / 100_000_000n;
  const fraction = (abs % 100_000_000n).toString().padStart(8, '0');
  return `${negative ? '-' : ''}${whole}.${fraction}`;
}

/**
 * Maps each complete successful trade to the `public.fee_ledger` shape.
 *
 * The existing `FeeLedgerRow` is the source of every number. Each trade writes
 * one `gas` row and one `flash_loan_fee` row, and `detail` keeps the complete
 * built row (route, size, gas, flash fee, net) in exact 8-decimal integers.
 */
export function buildPublicFeeLedgerRows(data: RollData, chain = 'base'): PublicFeeLedgerRow[] {
  const rows: PublicFeeLedgerRow[] = [];
  for (const send of data.sends) {
    const fee = buildFeeLedgerRow(send, data);
    if (fee === undefined) continue;
    const detail = {
      route: fee.route,
      size_usd: fee.size_usd.toString(),
      gas_usd: fee.gas_usd.toString(),
      flash_fee_usd: fee.flash_fee_usd.toString(),
      net_usd: fee.net_usd.toString(),
      usd_unit: '1e-8 USD' as const,
    };
    for (const [kind, value] of [
      ['gas', fee.gas_usd],
      ['flash_loan_fee', fee.flash_fee_usd],
    ] as const) {
      const amount = usd8Text(value);
      rows.push({
        project: 'block_recovery',
        chain,
        kind,
        tx_hash: fee.tx_hash,
        trade_hash: fee.tx_hash,
        native_amount: amount,
        native_symbol: 'USD',
        usd_at_time: amount,
        price_source: 'audit_trade_record',
        deductible: true,
        detail,
        ts: send.ts,
      });
    }
  }
  return rows;
}

/**
 * Builds the fee-ledger rows for one confirmed trade, without re-reading the
 * audit file. The keeper calls this right after it writes the trade line, so
 * the automatic write posts the same rows the manual sync derives from the
 * files later.
 */
export function buildPublicFeeLedgerRowsForTrade(
  send: RollSend,
  trade: RollTrade,
  chain = 'base',
): PublicFeeLedgerRow[] {
  return buildPublicFeeLedgerRows(
    {
      sends: [send],
      trades: new Map([[send.hash.toLowerCase(), trade]]),
      executions: new Map(),
      skips: [],
    },
    chain,
  );
}

/** One attempt for public.fee_ledger: a failed below-floor attempt or a profitable one. */
export interface AttemptFeeLedgerInput {
  /** Transaction hash or attempt id; written to tx_hash and trade_hash. */
  id: string;
  route: string;
  /** All USD fields are 8-decimal integers. */
  sizeUsd: bigint;
  gasUsd: bigint;
  l1FeeUsd?: bigint;
  flashFeeUsd: bigint;
  netUsd: bigint;
  /** Why the attempt did not make money; required when netUsd is below the floor. */
  reason?: string;
  /** UTC ISO time of the attempt, written to the ts column. */
  ts: string;
}

export interface AttemptFeeLedgerRow {
  project: 'block_recovery';
  chain: string;
  kind: 'other';
  tx_hash: string;
  trade_hash: string;
  native_amount: string;
  native_symbol: 'USD';
  usd_at_time: string;
  price_source: 'attempt_record';
  deductible: true;
  detail: {
    outcome: 'SUCCESS' | 'FAILED';
    profitable: boolean;
    reason: string;
    route: string;
    size_usd: string;
    gas_usd: string;
    l1_fee_usd: string;
    flash_fee_usd: string;
    net_usd: string;
    floor_usd: string;
    usd_unit: '1e-8 USD';
  };
  ts: string;
}

/**
 * Builds one public.fee_ledger row for any attempt, profitable or not.
 *
 * The floor is the repo rule: net USD after all costs must be at least gas plus
 * L1 plus DEFAULT_MIN_PROFIT_OVER_GAS_USD. A below-floor attempt is FAILED and
 * must carry a non-empty reason; a clearing attempt is SUCCESS and marked
 * profitable. detail.profitable and detail.outcome tell the two apart.
 */
export function buildPublicAttemptFeeLedgerRow(
  input: AttemptFeeLedgerInput,
  chain = 'base',
): AttemptFeeLedgerRow | undefined {
  const l1FeeUsd = input.l1FeeUsd ?? 0n;
  const marginUsd = BigInt(Math.round(DEFAULT_MIN_PROFIT_OVER_GAS_USD * 100_000_000));
  const floorUsd = input.gasUsd + l1FeeUsd + marginUsd;
  const profitable = input.netUsd >= floorUsd;
  const reason = input.reason?.trim() ?? '';
  if (!profitable && reason === '') return undefined;
  const amount = usd8Text(input.netUsd);
  return {
    project: 'block_recovery',
    chain,
    kind: 'other',
    tx_hash: input.id,
    trade_hash: input.id,
    native_amount: amount,
    native_symbol: 'USD',
    usd_at_time: amount,
    price_source: 'attempt_record',
    deductible: true,
    detail: {
      outcome: profitable ? 'SUCCESS' : 'FAILED',
      profitable,
      reason: profitable ? (reason === '' ? 'cleared the profit floor' : reason) : reason,
      route: input.route,
      size_usd: input.sizeUsd.toString(),
      gas_usd: input.gasUsd.toString(),
      l1_fee_usd: l1FeeUsd.toString(),
      flash_fee_usd: input.flashFeeUsd.toString(),
      net_usd: input.netUsd.toString(),
      floor_usd: floorUsd.toString(),
      usd_unit: '1e-8 USD',
    },
    ts: input.ts,
  };
}

function sumDefined(values: readonly (bigint | undefined)[]): bigint | undefined {
  if (values.length === 0) return undefined;
  let total = 0n;
  for (const value of values) {
    if (value === undefined) return undefined;
    total += value;
  }
  return total;
}

/**
 * Builds one window from the records. `floorBps` is passed in because the floor
 * is a live contract parameter, not a property of a past window.
 */
export function buildWindow(
  data: RollData,
  bounds: { from: number; to: number },
  floorBps?: number,
): WindowReport {
  const slice = data.sends.slice(bounds.from - 1, bounds.to);
  const resolved = slice.map((send) => resolve(send, data));
  const first = slice[0];
  const last = slice[slice.length - 1];

  if (first === undefined) {
    return {
      label: `transactions ${bounds.from}-${bounds.to}`,
      from: bounds.from,
      to: bounds.to,
      sent: 0,
      success: 0,
      revert: 0,
      unconfirmed: 0,
      floorBps,
      skips: { profitFloor: 0, gasCeiling: 0, dailyCap: 0, sanctions: 0, other: 0 },
    };
  }

  const startTs = first.ts;
  const endTs = last?.ts ?? first.ts;
  const skips = { profitFloor: 0, gasCeiling: 0, dailyCap: 0, sanctions: 0, other: 0 };
  for (const skip of data.skips) {
    if (skip.ts < startTs || skip.ts > endTs) continue;
    skips[skipBucket(skip.rule)] += 1;
  }

  const success = resolved.filter((row) => row.status === 'success').length;
  const revert = resolved.filter((row) => row.status === 'revert').length;
  const unconfirmed = resolved.filter((row) => row.status === 'unconfirmed').length;

  const grossValues = resolved.map((row) =>
    row.profitUsd8 === undefined || row.flashUsd8 === undefined ? undefined : row.profitUsd8 + row.flashUsd8,
  );
  const netValues = resolved.map((row) => row.netUsd8);
  const grossUsd8 = sumDefined(grossValues);
  const gasUsd8 = sumDefined(resolved.map((row) => row.gasUsd8));
  const flashUsd8 = sumDefined(resolved.map((row) => row.flashUsd8));
  const netUsd8 = sumDefined(netValues);


  const byRoute = new Map<string, TradeLine>();
  for (const row of resolved) {
    if (row.netUsd8 === undefined || row.route === undefined) continue;
    const current = byRoute.get(row.route);
    if (current === undefined) {
      byRoute.set(row.route, { netUsd8: row.netUsd8, route: row.route, n: 1 });
    } else {
      current.netUsd8 += row.netUsd8;
      current.n += 1;
    }
  }
  let best: TradeLine | undefined;
  let worst: TradeLine | undefined;
  for (const line of byRoute.values()) {
    if (best === undefined || line.netUsd8 > best.netUsd8) best = line;
    if (worst === undefined || line.netUsd8 < worst.netUsd8) worst = line;
  }

  const gasValues = resolved.map((row) => row.gasUsed);
  const medianGasUsed = gasValues.length > 0 && gasValues.every((value) => value !== undefined)
    ? median(gasValues.filter((value): value is bigint => value !== undefined))
    : undefined;

  return {
    label: `transactions ${bounds.from}-${bounds.to}`,
    from: bounds.from,
    to: bounds.to,
    startTs,
    endTs,
    sent: resolved.length,
    success,
    revert,
    unconfirmed,
    grossUsd8,
    gasUsd8,
    flashUsd8,
    netUsd8,
    floorBps: floorBps ?? resolved.find((row) => row.trade?.floorBps !== undefined)?.trade?.floorBps,
    best,
    worst,
    medianGasUsed,
    skips,
  };
}

/** "$1,204.55"; a negative carries its sign before the dollar. */
export function formatUsd8(value: bigint): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = abs / 100_000_000n;
  const cents = (abs % 100_000_000n) / 1_000_000n;
  const grouped = group(whole);
  return `${negative ? '-' : ''}$${grouped}.${cents.toString().padStart(2, '0')}`;
}

/** Whole numbers with thousands separators, no locale dependence. */
export function group(value: bigint): string {
  const digits = (value < 0n ? -value : value).toString();
  let out = '';
  for (let index = 0; index < digits.length; index += 1) {
    if (index > 0 && (digits.length - index) % 3 === 0) out += ',';
    out += digits[index];
  }
  return value < 0n ? `-${out}` : out;
}

function iso(ts: string | undefined): string {
  if (ts === undefined || ts === '') return 'not recorded';
  const at = Date.parse(ts);
  if (Number.isNaN(at)) return 'not recorded';
  return new Date(at).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

function usdField(value: bigint | undefined): string {
  return value === undefined ? 'not recorded' : formatUsd8(value);
}

function decisionLine(report: WindowReport): string {
  if (report.netUsd8 === undefined) return 'stop: window net after fees is not recorded';
  if (report.netUsd8 > 0n) return `keep going: window net after fees is ${formatUsd8(report.netUsd8)}`;
  return `stop: window net after fees is ${formatUsd8(report.netUsd8)}`;
}

/** A window with no sends says so; it does not print a table of zeros. */
export function renderWindow(report: WindowReport): string {
  if (report.sent === 0) return 'No transactions were sent in this window.';

  const lines = [
    `${report.label} (window ${report.from === 0 ? 0 : Math.ceil(report.to / ROLL_EVERY)})`,
    `window         ${iso(report.startTs)} to ${iso(report.endTs)}`,
    `sent           ${report.sent}`,
    `succeeded      ${report.success}`,
    `reverted       ${report.revert}`,
    `no receipt     ${report.unconfirmed}`,
    `gross          ${usdField(report.grossUsd8)}`,
    `gas            ${usdField(report.gasUsd8)}`,
    `flash premium  ${usdField(report.flashUsd8)}`,
    `net            ${usdField(report.netUsd8)}`,
    `floor          ${report.floorBps === undefined ? 'not recorded' : `${report.floorBps} bps`}`,
    `best           ${
      report.best === undefined
        ? 'not recorded'
        : `${formatUsd8(report.best.netUsd8)} ${report.best.route} · n=${report.best.n}`
    }`,
    `worst          ${
      report.worst === undefined
        ? 'not recorded'
        : `${formatUsd8(report.worst.netUsd8)} ${report.worst.route} · n=${report.worst.n}`
    }`,
    `median gas     ${report.medianGasUsed === undefined ? 'not recorded' : `${group(report.medianGasUsed)} per send`}`,
    `skipped        profit floor ${report.skips.profitFloor} · gas ceiling ${report.skips.gasCeiling} · ` +
      `daily cap ${report.skips.dailyCap} · sanctions ${report.skips.sanctions}` +
      (report.skips.other > 0 ? ` · other ${report.skips.other}` : ''),
    'open positions not recorded at last quote',
    `decision       ${decisionLine(report)}`,
  ];
  return lines.join('\n');
}

export interface PolicyCaps {
  maxDebtToCoverUsd: number;
  maxDailyRepayUsd: number;
  maxDailyGasUsd: number;
  minProfitOverGasUsd: number;
  maxGasPriceGwei: number;
  maxPriorityFeeGwei: number;
}

export interface SummaryInput {
  data: RollData;
  policy: PolicyCaps;
  floorBps?: number;
  walletBalanceWei?: bigint;
}

export interface Summary {
  sent: number;
  success: number;
  revert: number;
  unconfirmed: number;
  winRate?: number;
  totalNetUsd8?: bigint;
  averageNetUsd8?: bigint;
  bestDay?: { day: string; netUsd8: bigint };
  medianGasUsed?: bigint;
  medianGasCostWei?: bigint;
  sendsPerDay?: number;
  gasRunwayDays?: number;
  caps: PolicyCaps;
  floorBps?: number;
  walletBalanceWei?: bigint;
}

function dayOf(ts: string): string | undefined {
  const at = Date.parse(ts);
  if (Number.isNaN(at)) return undefined;
  return new Date(at).toISOString().slice(0, 10);
}

export function buildSummary(input: SummaryInput): Summary {
  const { data } = input;
  const resolved = data.sends.map((send) => resolve(send, data));
  const success = resolved.filter((row) => row.status === 'success').length;
  const revert = resolved.filter((row) => row.status === 'revert').length;
  const unconfirmed = resolved.filter((row) => row.status === 'unconfirmed').length;

  const nets = resolved.map((row) => row.netUsd8);
  const totalNetUsd8 = sumDefined(nets);
  const averageNetUsd8 =
    totalNetUsd8 === undefined || resolved.length === 0 ? undefined : totalNetUsd8 / BigInt(resolved.length);

  const byDay = new Map<string, bigint>();
  for (const row of resolved) {
    if (row.netUsd8 === undefined) continue;
    const day = dayOf(row.send.ts);
    if (day === undefined) continue;
    byDay.set(day, (byDay.get(day) ?? 0n) + row.netUsd8);
  }
  let bestDay: { day: string; netUsd8: bigint } | undefined;
  for (const [day, netUsd8] of byDay) {
    if (bestDay === undefined || netUsd8 > bestDay.netUsd8) bestDay = { day, netUsd8 };
  }

  const gasValues = resolved.map((row) => row.gasUsed).filter((value): value is bigint => value !== undefined);
  const medianGasUsed = median(gasValues);
  const gasCosts = resolved
    .map((row) => row.trade?.gasCostWei)
    .filter((value): value is string => value !== undefined)
    .map((value) => BigInt(value));
  const medianGasCostWei = median(gasCosts);

  const first = data.sends[0];
  const last = data.sends[data.sends.length - 1];
  let sendsPerDay: number | undefined;
  if (first !== undefined && last !== undefined && data.sends.length >= 2) {
    const spanMs = Date.parse(last.ts) - Date.parse(first.ts);
    if (!Number.isNaN(spanMs) && spanMs > 0) {
      sendsPerDay = (data.sends.length - 1) / (spanMs / 86_400_000);
    }
  }

  let gasRunwayDays: number | undefined;
  if (input.walletBalanceWei !== undefined && medianGasCostWei !== undefined && sendsPerDay !== undefined) {
    const burnPerDay = medianGasCostWei === 0n ? 0n : BigInt(Math.round(Number(medianGasCostWei) * sendsPerDay));
    if (burnPerDay > 0n) gasRunwayDays = Number(input.walletBalanceWei) / Number(burnPerDay);
  }

  return {
    sent: data.sends.length,
    success,
    revert,
    unconfirmed,
    winRate: data.sends.length === 0 ? undefined : success / data.sends.length,
    totalNetUsd8,
    averageNetUsd8,
    bestDay,
    medianGasUsed,
    medianGasCostWei,
    sendsPerDay,
    gasRunwayDays,
    caps: input.policy,
    floorBps: input.floorBps,
    walletBalanceWei: input.walletBalanceWei,
  };
}

export function renderSummary(summary: Summary): string {
  const winRate =
    summary.winRate === undefined
      ? 'not recorded'
      : `${(summary.winRate * 100).toFixed(1)}% (${summary.success}/${summary.sent})`;
  const bestDay =
    summary.bestDay === undefined
      ? 'not recorded'
      : `${summary.bestDay.day} · ${formatUsd8(summary.bestDay.netUsd8)}`;
  const sendsPerDay =
    summary.sendsPerDay === undefined ? 'not recorded' : `${summary.sendsPerDay.toFixed(2)} sends/day`;
  const runway =
    summary.gasRunwayDays === undefined ? 'not recorded' : `${summary.gasRunwayDays.toFixed(1)} days`;
  const wallet =
    summary.walletBalanceWei === undefined
      ? 'not recorded'
      : `${(Number(summary.walletBalanceWei) / 1e18).toFixed(6)} ETH on Base`;

  return [
    `lifetime sent  ${summary.sent}`,
    `win rate       ${winRate}`,
    `total net      ${usdField(summary.totalNetUsd8)}`,
    `avg net/send   ${usdField(summary.averageNetUsd8)}`,
    `best day       ${bestDay}`,
    `reverted       ${summary.revert}`,
    `no receipt     ${summary.unconfirmed}`,
    `caps           debt $${summary.caps.maxDebtToCoverUsd} · daily repay $${summary.caps.maxDailyRepayUsd} · ` +
      `daily gas $${summary.caps.maxDailyGasUsd} · min profit over gas $${summary.caps.minProfitOverGasUsd}`,
    `gas ceilings   ${summary.caps.maxGasPriceGwei} gwei price · ${summary.caps.maxPriorityFeeGwei} gwei tip`,
    `floor          ${summary.floorBps === undefined ? 'not recorded' : `${summary.floorBps} bps`}`,
    `median gas     ${summary.medianGasUsed === undefined ? 'not recorded' : group(summary.medianGasUsed)} per send`,
    `wallet         ${wallet}`,
    `gas runway     ${runway} at ${sendsPerDay}`,
  ].join('\n');
}

export interface RollState {
  version: 1;
  /** Window number the publisher has closed, 100 sends each. */
  crossed: number;
  reported: number[];
  /**
   * Built but undelivered reports, and windows crossed before their text could
   * be built (no `text`). An entry without text is rebuilt on the next attempt.
   */
  pending: { window: number; text?: string }[];
}

function freshRollState(crossed = 0): RollState {
  return { version: 1, crossed, reported: [], pending: [] };
}

export function loadRollState(file = ROLL_STATE_PATH): RollState | undefined {
  if (!existsSync(file)) return undefined;
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  const record = asRecord(parsed);
  if (record === undefined) throw new Error(`roll state is not an object: ${file}`);
  const crossed = count(record, 'crossed') ?? 0;
  const reported = Array.isArray(record.reported)
    ? record.reported.filter((value): value is number => typeof value === 'number' && Number.isInteger(value))
    : [];
  const pending: { window: number; text?: string }[] = [];
  if (Array.isArray(record.pending)) {
    for (const entry of record.pending) {
      const item = asRecord(entry);
      if (item === undefined) continue;
      const window = count(item, 'window');
      if (window === undefined) continue;
      const textValue = text(item, 'text');
      pending.push(textValue === undefined ? { window } : { window, text: textValue });
    }
  }
  return { version: 1, crossed, reported, pending };
}

function saveRollState(state: RollState, file = ROLL_STATE_PATH): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  renameSync(tmp, file);
}

export interface PublisherOptions {
  /** Where the queue of undelivered reports lives. */
  statePath?: string;
  /** Audit text, read fresh for each window so it includes the latest receipts. */
  readAudit: () => string;
  deliver: (text: string) => Promise<void>;
  /** Sends already recorded when this process started. */
  baseline: number;
  floorBps?: () => number | undefined;
  /** Injected for tests; defaults to the rolling logger. */
  warn?: (message: string) => void;
}

/**
 * Closes windows and delivers them. Every method is total: a report problem is
 * logged and queued, never thrown into the keeper's send path.
 */
export class RollPublisher {
  private readonly opts: {
    statePath: string;
    readAudit: () => string;
    deliver: (text: string) => Promise<void>;
    baseline: number;
    warn: (message: string) => void;
    floorBps?: () => number | undefined;
  };
  private state: RollState;
  private chain: Promise<void> = Promise.resolve();

  constructor(options: PublisherOptions) {
    this.opts = {
      statePath: options.statePath ?? ROLL_STATE_PATH,
      readAudit: options.readAudit,
      deliver: options.deliver,
      baseline: options.baseline,
      warn: options.warn ?? ((message: string) => log.warn(message)),
      ...(options.floorBps === undefined ? {} : { floorBps: options.floorBps }),
    };

    let loaded: RollState | undefined;
    try {
      loaded = loadRollState(this.opts.statePath);
    } catch (err) {
      this.opts.warn(
        `roll state unreadable, starting from the records: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`,
      );
    }
    if (loaded === undefined) {
      // No state file means no evidence that a window was crossed by this
      // system: the baseline windows are marked reported, so a fresh install
      // does not replay the whole history when the state file is first written.
      const alreadyReported = Math.floor(options.baseline / ROLL_EVERY);
      this.state = {
        ...freshRollState(alreadyReported),
        reported: Array.from({ length: alreadyReported }, (_, index) => index + 1),
      };
    } else {
      this.state = {
        ...loaded,
        crossed: Math.max(loaded.crossed, Math.floor(options.baseline / ROLL_EVERY)),
      };
      this.reconcile();
    }
  }

  /**
   * Queues every crossed window that was never reported.
   *
   * This is the restart repair: `crossed` is written only after the report text
   * exists, so a crash between marking and delivery leaves a window that this
   * finds and queues instead of losing it.
   */
  private reconcile(): void {
    const known = new Set<number>([...this.state.reported, ...this.state.pending.map((entry) => entry.window)]);
    let added = 0;
    for (let window = 1; window <= this.state.crossed; window += 1) {
      if (known.has(window)) continue;
      this.state.pending.push({ window });
      added += 1;
    }
    if (added > 0) {
      this.opts.warn(`roll: ${added} crossed window(s) had no report; queued for delivery`);
      this.save();
    }
  }

  get current(): RollState {
    return this.state;
  }

  /** Queues a note that the roll is now at `total`. Never rejects. */
  note(total: number): Promise<void> {
    this.chain = this.chain
      .then(() => this.run(total))
      .catch((err: unknown) => {
        this.opts.warn(
          `roll publisher failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`,
        );
      });
    return this.chain;
  }

  private save(): void {
    try {
      saveRollState(this.state, this.opts.statePath);
    } catch (err) {
      this.opts.warn(
        `could not save roll state: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`,
      );
    }
  }

  /** A window's bounds from its number. */
  private bounds(window: number): { from: number; to: number } {
    return { from: (window - 1) * ROLL_EVERY + 1, to: window * ROLL_EVERY };
  }

  /**
   * Retries queued reports, oldest first. Stops at the first failure.
   *
   * An entry without text is one whose audit read failed before the window was
   * marked crossed; it is built here, so the queue is also the build retry.
   */
  private async flushPending(): Promise<void> {
    while (this.state.pending.length > 0) {
      const entry = this.state.pending[0];
      if (entry === undefined) return;

      if (entry.text === undefined) {
        try {
          entry.text = this.render(this.bounds(entry.window));
        } catch (err) {
          this.opts.warn(
            `roll report ${entry.window} is still unbuilt, no audit to read (retried next send): ${
              err instanceof Error ? err.message.split('\n')[0] : String(err)
            }`,
          );
          return;
        }
      }

      try {
        await this.opts.deliver(entry.text);
      } catch (err) {
        this.opts.warn(
          `roll report ${entry.window} still undelivered (retried next send): ${
            err instanceof Error ? err.message.split('\n')[0] : String(err)
          }`,
        );
        return;
      }
      this.state.pending.shift();
      if (!this.state.reported.includes(entry.window)) this.state.reported.push(entry.window);
      if (entry.window > this.state.crossed) this.state.crossed = entry.window;
      this.save();
    }
  }

  private async run(total: number): Promise<void> {
    try {
      await this.flushPending();

      const target = Math.floor(total / ROLL_EVERY);
      while (this.state.crossed < target) {
        const window = this.state.crossed + 1;
        let text: string;
        try {
          // Build first. A window is never marked crossed with no report behind
          // it, so a failed audit read cannot skip one.
          text = this.render(this.bounds(window));
        } catch (err) {
          this.state.pending.push({ window });
          this.save();
          this.opts.warn(
            `roll report ${window} could not be built from the audit chain, queued: ${
              err instanceof Error ? err.message.split('\n')[0] : String(err)
            }`,
          );
          return;
        }

        // Persist the crossed marker and the built text together, before the
        // send. A crash after this line leaves a queued report, not a lost one.
        this.state.crossed = window;
        this.state.pending.push({ window, text });
        this.save();
        await this.flushPending();
      }
    } catch (err) {
      this.opts.warn(
        `roll report skipped this send: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`,
      );
    }
  }

  private render(window: { from: number; to: number }): string {
    const data = readRollData(this.opts.readAudit().split('\n'));
    const floor = this.opts.floorBps?.();
    const report = buildWindow(data, window, floor);
    const summary = buildSummary({ data, policy: EMPTY_CAPS, ...(floor === undefined ? {} : { floorBps: floor }) });
    return `${renderWindow(report)}\n\nlifetime: ${summary.sent} sent · ${
      summary.winRate === undefined ? 'not recorded' : `${(summary.winRate * 100).toFixed(1)}% won`
    } · net ${usdField(summary.totalNetUsd8)}`;
  }
}

/** Used only for the one-line lifetime footer; a report never prints caps. */
const EMPTY_CAPS: PolicyCaps = {
  maxDebtToCoverUsd: 0,
  maxDailyRepayUsd: 0,
  maxDailyGasUsd: 0,
  minProfitOverGasUsd: 0,
  maxGasPriceGwei: 0,
  maxPriorityFeeGwei: 0,
};

/** Reads the keeper's audit file, or empty text when it does not exist yet. */
export function readAuditText(file = AUDIT_PATH): string {
  if (!existsSync(file)) return '';
  return readFileSync(file, 'utf8');
}
