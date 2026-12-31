// PURPOSE: Opportunity radar core: pure alert rules and summaries.
/**
 * Opportunity radar core: pure alert rules and summaries.
 *
 * Read-only. No signer key is read, no transaction is built or sent and no
 * money moves. A failed or missing read is `FAILED` and never becomes a zero,
 * a blank table or silence. Every alert names the chain, the account or pair,
 * the numbers, the California read time and the one thing that would capture
 * the opportunity.
 */
export type ReadStatus = 'OK' | 'FAILED' | 'NOT_WIRED' | 'PARTIAL';

export type RadarAlertRule =
  | 'liquidation_below_line'
  | 'liquidation_near_line_first_time'
  | 'liquidation_near_line_previously_liquidated'
  | 'oracle_market_gap'
  | 'route_net_positive'
  | 'route_gap_forming'
  | 'failed_read';

export type AlertSeverity = 'alert' | 'near_miss';

export interface AlertCandidate {
  rule: RadarAlertRule;
  severity: AlertSeverity;
  dedupeKey: string;
  chain: string;
  subject: string;
  numbers: Record<string, string | number | boolean | null>;
  readAtPt: string;
  source: string;
  oneThingToCapture: string;
  text: string;
}

export function round(value: number, places = 6): number {
  if (!Number.isFinite(value)) return value;
  const f = 10 ** places;
  return Math.round((value + Number.EPSILON) * f) / f;
}

function numbersLine(numbers: Record<string, string | number | boolean | null>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(numbers)) {
    if (value === null) continue;
    parts.push(`${key}=${typeof value === 'number' ? String(round(value, 6)) : String(value)}`);
  }
  return parts.join(', ');
}

/** One alert text shape for every rule and every delivery channel. */
export function buildAlertText(alert: AlertCandidate): string {
  const nums = numbersLine(alert.numbers);
  return `${alert.rule} on ${alert.chain}: ${alert.subject}${nums === '' ? '' : ` (${nums})`}. Read at ${alert.readAtPt}. Source: ${alert.source}. one thing to capture: ${alert.oneThingToCapture}`;
}

export interface OracleGapInput {
  chain: string;
  collateralSymbol: string;
  oraclePriceUsd: number | null;
  marketPriceUsd: number | null;
  levelsBps?: readonly number[];
  readAtPt: string;
  source: string;
  oneThingToCapture?: string;
}

export interface OracleGapResult {
  status: 'OK' | 'FAILED';
  gapBps: number | null;
  absGapBps: number | null;
  levelBps: number | null;
  direction: 'market_below_oracle' | 'market_above_oracle' | 'none' | null;
  alert: AlertCandidate | null;
  reason?: string;
  readAtPt: string;
  source: string;
}

const DEFAULT_GAP_LEVELS_BPS = [5, 10, 25, 50, 100, 250, 500] as const;

/**
 * Market price against Aave oracle price for one collateral, alerted at set
 * levels. Negative gap means the market prices the collateral below the Aave
 * oracle, which pushes borrower health toward 1.00.
 */
export function evaluateOracleGap(input: OracleGapInput): OracleGapResult {
  const levels = [...(input.levelsBps ?? DEFAULT_GAP_LEVELS_BPS)].filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  const subject = `${input.collateralSymbol} oracle-vs-market gap`;
  const oracle = input.oraclePriceUsd;
  const market = input.marketPriceUsd;
  if (oracle === null || market === null || !Number.isFinite(oracle) || !Number.isFinite(market) || oracle <= 0 || market <= 0) {
    const reason = oracle === null || !Number.isFinite(oracle) || oracle <= 0
      ? 'oracle price is missing or zero'
      : 'market price is missing or zero';
    const alert = evaluateFailedRead({
      chain: input.chain,
      subject,
      what: 'oracle or market price read',
      reason,
      readAtPt: input.readAtPt,
      source: input.source,
      oneThingToCapture: input.oneThingToCapture ?? 'rerun the price read on the next host',
    });
    return { status: 'FAILED', gapBps: null, absGapBps: null, levelBps: null, direction: null, alert, reason, readAtPt: input.readAtPt, source: input.source };
  }
  const rawGap = ((market - oracle) / oracle) * 10000;
  const gapBps = round(rawGap, 4);
  const absGapBps = round(Math.abs(rawGap), 4);
  const direction = absGapBps === 0 ? 'none' : market < oracle ? 'market_below_oracle' : 'market_above_oracle';
  const crossed = levels.filter((level) => absGapBps >= level);
  const levelBps = crossed.length === 0 ? null : crossed[crossed.length - 1] ?? null;
  if (levelBps === null) {
    return { status: 'OK', gapBps, absGapBps, levelBps: null, direction, alert: null, readAtPt: input.readAtPt, source: input.source };
  }
  const alert: AlertCandidate = {
    rule: 'oracle_market_gap',
    severity: 'alert',
    dedupeKey: `oracle:${input.chain}:${input.collateralSymbol}:${levelBps}:${input.readAtPt.slice(0, 10)}`,
    chain: input.chain,
    subject,
    numbers: {
      oraclePriceUsd: round(oracle, 8),
      marketPriceUsd: round(market, 8),
      gapBps,
      absGapBps,
      levelBps,
      direction,
    },
    readAtPt: input.readAtPt,
    source: input.source,
    oneThingToCapture: input.oneThingToCapture ?? 'watch the affected borrowers and sign liquidation if health falls to 1.00',
    text: '',
  };
  alert.text = buildAlertText(alert);
  return { status: 'OK', gapBps, absGapBps, levelBps, direction, alert, readAtPt: input.readAtPt, source: input.source };
}

export interface LiquidationAlertInput {
  chain: string;
  address: string;
  healthFactor: number | null;
  debtUsd: number | null;
  liquidatedBefore: boolean | null;
  nearLineMax?: number;
  readAtPt: string;
  source: string;
  oneThingToCapture: string;
  bestCollateralSymbol?: string | null;
  bestBonusBps?: number | null;
  timeToLineHours?: number | null;
  timeToLineStatus?: string | null;
}

/**
 * One liquidation account against the line. A below-1.00 account keeps its own
 * rule; accounts in [1.00, nearLineMax] split into first-time near line and
 * previously partly liquidated still owing debt.
 */
export function evaluateLiquidationAlert(input: LiquidationAlertInput): AlertCandidate | null {
  const nearLineMax = input.nearLineMax ?? 1.05;
  const hf = input.healthFactor;
  const debt = input.debtUsd;
  if (hf === null || debt === null || !Number.isFinite(hf) || !Number.isFinite(debt)) {
    return evaluateFailedRead({
      chain: input.chain,
      subject: `account ${input.address}`,
      what: 'health or debt read',
      reason: 'health factor or debt is missing',
      readAtPt: input.readAtPt,
      source: input.source,
      oneThingToCapture: input.oneThingToCapture,
    });
  }
  if (debt <= 0 || hf > nearLineMax) return null;
  const rule: RadarAlertRule = hf < 1
    ? 'liquidation_below_line'
    : input.liquidatedBefore === true
      ? 'liquidation_near_line_previously_liquidated'
      : 'liquidation_near_line_first_time';
  const numbers: Record<string, string | number | boolean | null> = {
    healthFactor: round(hf, 6),
    debtUsd: round(debt, 2),
    liquidatedBefore: input.liquidatedBefore,
  };
  if (input.bestCollateralSymbol) numbers.bestCollateralSymbol = input.bestCollateralSymbol;
  if (input.bestBonusBps !== undefined && input.bestBonusBps !== null) numbers.bestBonusBps = input.bestBonusBps;
  if (input.timeToLineHours !== undefined) numbers.timeToLineHours = input.timeToLineHours;
  const alert: AlertCandidate = {
    rule,
    severity: hf < 1 ? 'alert' : 'alert',
    dedupeKey: `${rule}:${input.chain}:${input.address.toLowerCase()}:${round(hf, 2)}:${input.readAtPt.slice(0, 10)}`,
    chain: input.chain,
    subject: `account ${input.address}`,
    numbers,
    readAtPt: input.readAtPt,
    source: input.source,
    oneThingToCapture: input.oneThingToCapture,
    text: '',
  };
  alert.text = buildAlertText(alert);
  return alert;
}

export interface RouteNetInput {
  chain: string;
  pair: string;
  sizeId: string;
  sizeValueUsd: number;
  netBeforeLenderFeeUsd: number | null;
  lenderId: number;
  lenderName: string;
  lenderFeeBps: number | null;
  floorUsd: number;
  grossGapBps: number | null;
  previousGrossGapBps: number | null;
  formingMoveBps: number;
  readAtPt: string;
  source: string;
  oneThingToCapture: string;
}

export interface RouteNetResult {
  status: 'OK' | 'FAILED';
  netUsd: number | null;
  lenderFeeUsd: number | null;
  alert: AlertCandidate | null;
  reason?: string;
}

/** True net for one route and one named lender: net before lender fee minus this lender's fee. */
export function evaluateRouteNetForLender(input: RouteNetInput): RouteNetResult {
  const base = input.netBeforeLenderFeeUsd;
  const feeBps = input.lenderFeeBps;
  if (base === null || feeBps === null || !Number.isFinite(base) || !Number.isFinite(feeBps) || feeBps < 0 || !Number.isFinite(input.sizeValueUsd) || input.sizeValueUsd <= 0) {
    const reason = base === null || !Number.isFinite(base) ? 'route quote is missing or failed' : 'lender fee is unknown';
    return { status: 'FAILED', netUsd: null, lenderFeeUsd: null, alert: null, reason };
  }
  const lenderFeeUsd = round((input.sizeValueUsd * feeBps) / 10000, 6);
  const netUsd = round(base - lenderFeeUsd, 6);
  const alert = evaluateRouteAlert({
    chain: input.chain,
    pair: input.pair,
    sizeId: input.sizeId,
    sizeValueUsd: input.sizeValueUsd,
    netUsd,
    grossGapBps: input.grossGapBps,
    previousGrossGapBps: input.previousGrossGapBps,
    formingMoveBps: input.formingMoveBps,
    floorUsd: input.floorUsd,
    readAtPt: input.readAtPt,
    source: input.source,
    oneThingToCapture: input.oneThingToCapture,
    lenderId: input.lenderId,
    lenderName: input.lenderName,
    lenderFeeBps: input.lenderFeeBps,
  });
  return { status: 'OK', netUsd, lenderFeeUsd, alert };
}

export interface RouteAlertInput {
  chain: string;
  pair: string;
  sizeId: string;
  sizeValueUsd: number;
  netUsd: number | null;
  grossGapBps: number | null;
  previousGrossGapBps: number | null;
  formingMoveBps: number;
  floorUsd: number;
  readAtPt: string;
  source: string;
  oneThingToCapture: string;
  lenderId?: number | null;
  lenderName?: string | null;
  lenderFeeBps?: number | null;
}

/** Positive net after every cost, or a gap forming toward positive net. */
export function evaluateRouteAlert(input: RouteAlertInput): AlertCandidate | null {
  if (input.netUsd === null || !Number.isFinite(input.netUsd)) return null;
  if (input.netUsd > input.floorUsd) {
    const alert: AlertCandidate = {
      rule: 'route_net_positive',
      severity: 'alert',
      dedupeKey: `route:net_positive:${input.chain}:${input.pair}:${input.sizeId}:${input.lenderId ?? 'route'}:${input.readAtPt.slice(0, 10)}`,
      chain: input.chain,
      subject: `route ${input.pair} size ${input.sizeId}`,
      numbers: {
        netUsd: input.netUsd,
        floorUsd: input.floorUsd,
        grossGapBps: input.grossGapBps,
        sizeValueUsd: round(input.sizeValueUsd, 2),
        lenderId: input.lenderId ?? null,
        lenderName: input.lenderName ?? null,
        lenderFeeBps: input.lenderFeeBps ?? null,
      },
      readAtPt: input.readAtPt,
      source: input.source,
      oneThingToCapture: input.oneThingToCapture,
      text: '',
    };
    alert.text = buildAlertText(alert);
    return alert;
  }
  if (
    input.grossGapBps === null ||
    input.previousGrossGapBps === null ||
    !Number.isFinite(input.grossGapBps) ||
    !Number.isFinite(input.previousGrossGapBps)
  ) {
    return null;
  }
  const move = input.grossGapBps - input.previousGrossGapBps;
  if (move < input.formingMoveBps) return null;
  const alert: AlertCandidate = {
    rule: 'route_gap_forming',
    severity: 'alert',
    dedupeKey: `route:gap_forming:${input.chain}:${input.pair}:${input.sizeId}:${input.readAtPt.slice(0, 10)}`,
    chain: input.chain,
    subject: `route ${input.pair} size ${input.sizeId}`,
    numbers: {
      netUsd: input.netUsd,
      floorUsd: input.floorUsd,
      grossGapBps: input.grossGapBps,
      previousGrossGapBps: input.previousGrossGapBps,
      gapMove: `${input.previousGrossGapBps.toFixed(2)} bps to ${input.grossGapBps.toFixed(2)} bps`,
      moveBps: round(move, 4),
      formingMoveBps: input.formingMoveBps,
      sizeValueUsd: round(input.sizeValueUsd, 2),
    },
    readAtPt: input.readAtPt,
    source: input.source,
    oneThingToCapture: input.oneThingToCapture,
    text: '',
  };
  alert.text = buildAlertText(alert);
  return alert;
}

export interface FailedReadInput {
  chain: string;
  subject: string;
  what: string;
  reason: string;
  readAtPt: string;
  source: string;
  oneThingToCapture: string;
}

/** A failed read is a loud alert, never a zero and never silence. */
export function evaluateFailedRead(input: FailedReadInput): AlertCandidate {
  const alert: AlertCandidate = {
    rule: 'failed_read',
    severity: 'alert',
    dedupeKey: `failed_read:${input.chain}:${input.what}:${input.subject}:${input.readAtPt.slice(0, 10)}`,
    chain: input.chain,
    subject: `${input.subject} ${input.what} FAILED`,
    numbers: { status: 'FAILED', reason: input.reason },
    readAtPt: input.readAtPt,
    source: input.source,
    oneThingToCapture: input.oneThingToCapture,
    text: '',
  };
  alert.text = buildAlertText(alert);
  return alert;
}

/** Keep the first record per dedupe key and append only unseen keys. */
export function dedupeAlerts(existing: readonly AlertCandidate[], incoming: readonly AlertCandidate[]): AlertCandidate[] {
  const seen = new Set(existing.map((a) => a.dedupeKey));
  const out = [...existing];
  for (const alert of incoming) {
    if (seen.has(alert.dedupeKey)) continue;
    seen.add(alert.dedupeKey);
    out.push(alert);
  }
  return out;
}

export interface TimeToLineResult {
  status: 'OK' | 'NOT_FALLING' | 'FAILED';
  fallPerHour: number | null;
  etaHours: number | null;
  reason?: string;
}

/** Time to 1.00 from two real health reads separated by windowHours. */
export function computeTimeToLine(input: { healthStart: number | null; healthNow: number | null; windowHours: number }): TimeToLineResult {
  const start = input.healthStart;
  const now = input.healthNow;
  if (
    start === null || now === null || !Number.isFinite(start) || !Number.isFinite(now) ||
    start <= 0 || now <= 0 || !Number.isFinite(input.windowHours) || input.windowHours <= 0
  ) {
    return { status: 'FAILED', fallPerHour: null, etaHours: null, reason: 'health read or window is missing' };
  }
  const fallPerHour = round((start - now) / input.windowHours, 6);
  if (fallPerHour <= 0) return { status: 'NOT_FALLING', fallPerHour: null, etaHours: null };
  const distance = Math.max(0, now - 1);
  return { status: 'OK', fallPerHour, etaHours: round(distance / fallPerHour, 6) };
}

export interface RadarLenderRow {
  providerId: number;
  name: string;
  status: ReadStatus;
  canBorrowToday: boolean;
  [key: string]: unknown;
}

export function countBorrowableLenders(rows: readonly RadarLenderRow[]): number {
  return rows.filter((row) => row.status === 'OK' && row.canBorrowToday === true).length;
}

export interface CoverageRow {
  id: string;
  status: ReadStatus | 'covered' | 'not_wired' | string;
  [key: string]: unknown;
}

export function summariseCoverage(rows: readonly CoverageRow[]): { total: number; seen: number; notSeen: number; failed: number; partial: number } {
  let seen = 0;
  let notSeen = 0;
  let failed = 0;
  let partial = 0;
  for (const row of rows) {
    if (row.status === 'covered' || row.status === 'OK') seen += 1;
    else if (row.status === 'partial' || row.status === 'PARTIAL') { seen += 1; partial += 1; }
    else if (row.status === 'FAILED') failed += 1;
    else notSeen += 1;
  }
  return { total: rows.length, seen, notSeen, failed, partial };
}
