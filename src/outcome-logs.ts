// PURPOSE: Success log and money ledger.
/**
 * Success log and money ledger.
 *
 * Strict rules:
 * - A success row needs what, proof, source and a Pacific read time.
 * - A money row needs chain, route, lender, size, gross, fees, gas, net, tx hash
 *   and state. Net must equal gross - fees - gas to the cent.
 * - A failed write or read returns { ok: false, reason } with FAILED in the
 *   reason. It is never a silent success and never zero.
 * - No private key, seed or signed raw transaction is accepted in a row.
 */
export type SuccessKind = 'win' | 'sent_trade' | 'passed_check' | 'deploy' | 'config_change';
export type MoneyState = 'expected' | 'pending' | 'confirmed' | 'failed';
export type OutcomeFetch = (input: string, init: RequestInit) => Promise<Pick<Response, 'status' | 'text'>>;

export interface SuccessInput {
  kind: SuccessKind;
  what: string;
  proof: string;
  source: string;
  /** ISO instant; the writer also stores the Pacific local time. */
  readAt: string;
  detail?: Record<string, unknown>;
}

export interface MoneyInput {
  chain: string;
  route: string;
  lender: string;
  sizeUsd: string;
  grossUsd: string;
  feesUsd: string;
  gasUsd: string;
  netUsd: string;
  txHash: string;
  state: MoneyState;
  readAt: string;
  detail?: Record<string, unknown>;
}

const URL_NAMES = ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'] as const;
const KEY_NAMES = ['SUPABASE_SERVICE_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY', 'SUPABASE_KEY'] as const;
const KINDS: readonly SuccessKind[] = ['win', 'sent_trade', 'passed_check', 'deploy', 'config_change'];
const STATES: readonly MoneyState[] = ['expected', 'pending', 'confirmed', 'failed'];
const SECRET_KEYS = /private[_-]?key|seed|mnemonic|signed[_-]?tx|raw[_-]?transaction/i;

export function pacificTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) throw new Error('readAt is not a valid time');
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'short',
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')} ${get('timeZoneName')}`;
}

/** Parses a positive or negative USD amount into integer micro-dollars (6 decimals). */
export function usdMicros(raw: string, field = 'amount'): bigint {
  const match = /^(-?)(\d+)(?:\.(\d{1,6}))?$/.exec(raw.trim());
  if (match === null) throw new Error(`${field} must be a decimal with at most 6 places`);
  const sign = match[1] === '-' ? -1n : 1n;
  const whole = BigInt(match[2] ?? '0');
  const frac = (match[3] ?? '').padEnd(6, '0');
  return sign * (whole * 1_000_000n + BigInt(frac));
}

function assertProofText(label: string, value: string): string {
  const text = value.trim();
  if (text === '') throw new Error(`${label} is required and must not be empty`);
  return text;
}

function assertNoSecretKeys(detail: Record<string, unknown> | undefined): void {
  for (const key of Object.keys(detail ?? {})) {
    if (SECRET_KEYS.test(key)) throw new Error(`detail field ${key} looks like a secret and is refused`);
  }
}

export function buildSuccessRow(input: SuccessInput): Record<string, unknown> {
  if (!KINDS.includes(input.kind)) throw new Error(`success kind must be one of ${KINDS.join(', ')}`);
  const what = assertProofText('success what', input.what);
  const proof = assertProofText('success proof', input.proof);
  const source = assertProofText('success source', input.source);
  assertNoSecretKeys(input.detail);
  return {
    kind: input.kind,
    what,
    proof,
    source,
    read_at_pt: pacificTime(input.readAt),
    detail: input.detail ?? {},
  };
}

export function buildMoneyRow(input: MoneyInput): Record<string, unknown> {
  for (const [label, value] of [['chain', input.chain], ['route', input.route], ['lender', input.lender]] as const) {
    assertProofText(`money ${label}`, value);
  }
  if (!STATES.includes(input.state)) throw new Error(`money state must be one of ${STATES.join(', ')}`);
  const tx = input.txHash.trim();
  if (!/^0x[0-9a-fA-F]{64}$/.test(tx) && !/^expected:[a-zA-Z0-9:_-]{3,120}$/.test(tx)) {
    throw new Error('tx hash must be 32-byte hex or expected:<ref> while the transaction is only expected');
  }
  const size = usdMicros(input.sizeUsd, 'sizeUsd');
  const gross = usdMicros(input.grossUsd, 'grossUsd');
  const fees = usdMicros(input.feesUsd, 'feesUsd');
  const gas = usdMicros(input.gasUsd, 'gasUsd');
  const net = usdMicros(input.netUsd, 'netUsd');
  if (size < 0n || fees < 0n || gas < 0n) throw new Error('size, fees and gas must not be negative');
  if (net !== gross - fees - gas) {
    throw new Error(`net ${input.netUsd} must equal gross ${input.grossUsd} minus fees ${input.feesUsd} minus gas ${input.gasUsd}`);
  }
  if (input.state === 'confirmed' && !/^0x[0-9a-fA-F]{64}$/.test(tx)) {
    throw new Error('a confirmed money row needs a real tx hash');
  }
  assertNoSecretKeys(input.detail);
  const micros = (value: bigint): string => {
    const sign = value < 0n ? '-' : '';
    const abs = value < 0n ? -value : value;
    return `${sign}${abs / 1_000_000n}.${(abs % 1_000_000n).toString().padStart(6, '0')}`;
  };
  return {
    chain: input.chain.trim(),
    route: input.route.trim(),
    lender: input.lender.trim(),
    size_usd: micros(size),
    gross_usd: micros(gross),
    fees_usd: micros(fees),
    gas_usd: micros(gas),
    net_usd: micros(net),
    tx_hash: tx,
    state: input.state,
    read_at_pt: pacificTime(input.readAt),
    detail: input.detail ?? {},
  };
}

function target(env: NodeJS.ProcessEnv): { ok: true; url: string; key: string } | { ok: false; reason: string } {
  const raw = URL_NAMES.map((name) => env[name]?.trim()).find((value) => value !== undefined && value !== '');
  if (raw === undefined) return { ok: false, reason: 'FAILED no-url: set SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL' };
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, reason: 'FAILED bad-url: Supabase URL is not a URL' };
  }
  if (parsed.protocol !== 'https:') return { ok: false, reason: 'FAILED bad-url: Supabase URL must be https' };
  const key = KEY_NAMES.map((name) => env[name]?.trim()).find((value) => value !== undefined && value !== '');
  if (key === undefined) return { ok: false, reason: `FAILED no-key: set ${KEY_NAMES.join(', ')}` };
  return { ok: true, url: parsed.origin, key };
}

async function post(table: string, row: Record<string, unknown>, env: NodeJS.ProcessEnv, fetchImpl: OutcomeFetch): Promise<{ ok: true; status: number } | { ok: false; reason: string }> {
  const cfg = target(env);
  if (!cfg.ok) return cfg;
  let response: Pick<Response, 'status' | 'text'>;
  try {
    response = await fetchImpl(`${cfg.url}/rest/v1/${table}`, {
      method: 'POST',
      headers: {
        apikey: cfg.key, authorization: `Bearer ${cfg.key}`,
        'content-type': 'application/json', accept: 'application/json', prefer: 'return=minimal',
      },
      body: JSON.stringify(row),
      signal: AbortSignal.timeout(5_000),
    });
  } catch (error) {
    const why = (error instanceof Error ? error.message : String(error)).split(cfg.key).join('[redacted]');
    return { ok: false, reason: `FAILED ${table} write unreachable: ${why.slice(0, 180)}` };
  }
  if (response.status < 200 || response.status >= 300) {
    const body = await response.text();
    return { ok: false, reason: `FAILED ${table} write http ${response.status}: ${body.split(cfg.key).join('[redacted]').slice(0, 180)}` };
  }
  return { ok: true, status: response.status };
}

export async function writeSuccess(input: SuccessInput, options: { env?: NodeJS.ProcessEnv; fetchImpl?: OutcomeFetch } = {}): Promise<{ ok: true; status: number } | { ok: false; reason: string }> {
  let row: Record<string, unknown>;
  try {
    row = buildSuccessRow(input);
  } catch (error) {
    return { ok: false, reason: `FAILED ${error instanceof Error ? error.message : String(error)}` };
  }
  return post('success_log', row, options.env ?? process.env, options.fetchImpl ?? defaultOutcomeFetch);
}

export async function writeMoney(input: MoneyInput, options: { env?: NodeJS.ProcessEnv; fetchImpl?: OutcomeFetch } = {}): Promise<{ ok: true; status: number } | { ok: false; reason: string }> {
  let row: Record<string, unknown>;
  try {
    row = buildMoneyRow(input);
  } catch (error) {
    return { ok: false, reason: `FAILED ${error instanceof Error ? error.message : String(error)}` };
  }
  return post('money_ledger', row, options.env ?? process.env, options.fetchImpl ?? defaultOutcomeFetch);
}

import { budgetedFetch } from './rate-budget.js';

const defaultOutcomeFetch: OutcomeFetch = (input, init) => budgetedFetch('supabase-rest', input, init);

export interface ProfitTrade {
  netUsd: string;
  state: MoneyState;
}

export interface ProfitReport {
  sentTrades: number;
  confirmed: number;
  expected: number;
  pending: number;
  failed: number;
  netUsd: string;
  grossProfitTrades: number;
  losingTrades: number;
  readAtPt: string;
}

/** A profit report is due on every 100th sent trade (100, 200, 300, ...). */
export function profitReportDue(sentTrades: number): boolean {
  return sentTrades > 0 && sentTrades % 100 === 0;
}

/** Builds a report from all sent trades, including expected, pending and failed rows. Never treats a failed read as zero. */
export function buildProfitReport(trades: readonly ProfitTrade[], readAt: string): ProfitReport {
  let net = 0n;
  let confirmed = 0;
  let expected = 0;
  let pending = 0;
  let failed = 0;
  let grossProfitTrades = 0;
  let losingTrades = 0;
  for (const trade of trades) {
    const value = usdMicros(trade.netUsd, 'trade netUsd');
    net += value;
    if (value > 0n) grossProfitTrades += 1;
    if (value < 0n) losingTrades += 1;
    if (trade.state === 'confirmed') confirmed += 1;
    else if (trade.state === 'expected') expected += 1;
    else if (trade.state === 'pending') pending += 1;
    else failed += 1;
  }
  const sign = net < 0n ? '-' : '';
  const abs = net < 0n ? -net : net;
  return {
    sentTrades: trades.length,
    confirmed,
    expected,
    pending,
    failed,
    netUsd: `${sign}${abs / 1_000_000n}.${(abs % 1_000_000n).toString().padStart(6, '0')}`,
    grossProfitTrades,
    losingTrades,
    readAtPt: pacificTime(readAt),
  };
}

/** Returns a report only when the count is a multiple of 100; otherwise null with a named reason. */
export function profitReportEvery100(trades: readonly ProfitTrade[], readAt: string): { ok: true; report: ProfitReport } | { ok: false; reason: string } {
  if (!profitReportDue(trades.length)) {
    return { ok: false, reason: `not due: ${trades.length} sent trades; the next report is at the next multiple of 100` };
  }
  return { ok: true, report: buildProfitReport(trades, readAt) };
}
