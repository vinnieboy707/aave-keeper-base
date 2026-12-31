// PURPOSE: The read-only snapshot behind the banking-style dashboard (m342).
/**
 * The read-only snapshot behind the banking-style dashboard (m342).
 *
 * Every number here comes from a file the keeper or its checks already wrote:
 * `policy.json`, `data/accounts.json`, `data/mainnet-deployment.json`,
 * `spec/keeper.spec.json`, the profit ledger and the read-only watch snapshot.
 * Nothing is fetched from a chain, nothing is signed, nothing is written.
 *
 * A missing optional snapshot is `null`, never a guessed zero. A missing or
 * malformed policy, accounts, deployment, state or ledger throws, so the server
 * reports the read as failed instead of showing a calm empty screen.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  parseJsonLines,
  profitRowFromAttempt,
  profitRowProblems,
  rowsSinceConsolidation,
  summarizeProfit,
  type AttemptProfitSource,
  type ProfitLedgerRow,
} from './profit-track.js';

export const POLICY_NUMBER_KEYS = [
  'maxDebtToCoverUsd',
  'maxDailyRepayUsd',
  'maxDailyGasUsd',
  'minProfitOverGasUsd',
  'maxGasPriceGwei',
  'maxPriorityFeeGwei',
  'maxGasUsd',
  'minBonusBps',
  'maxSlippageBps',
  'maxFlashFeeBps',
  'maxSliceWethUnits',
  'maxSliceWeethUnits',
  'maxSliceDefaultUnits',
  'bundleAboveNetUsd',
] as const;

export type PolicyNumberKey = (typeof POLICY_NUMBER_KEYS)[number];
export type OverviewPolicy = Record<PolicyNumberKey, number>;

export interface OverviewAccounts {
  owner: string;
  operator: string;
  floorEth: string;
}

export interface OverviewDeployment {
  chainId: number;
  contract: string;
  readBlock: number;
  readAt: string;
  readAtPt: string;
}

export interface OverviewProfitRow {
  id: string;
  chain: number;
  route: string;
  size: string;
  expectedNetUsd: number;
  feesUsd: number;
  gasUsd: number;
  actualNetUsd: number;
  outcome: 'WIN' | 'LOSS';
  ptTime: string;
}

export interface OverviewProfit {
  source: 'profit-track' | 'attempts' | 'none';
  readAtPt: string;
  attempts: number;
  wins: number;
  losses: number;
  netUsd: number;
  breakEvenUsd: number;
  breakEven: boolean;
  winRatePct: number | null;
  recent: OverviewProfitRow[];
}

export interface OverviewState {
  present: boolean;
  day: string | null;
  repaidUsdToday: number;
  gasUsdToday: number;
  consecutiveFailures: number;
  raceLosses: number;
  lastSendAt: number | null;
  halted: boolean;
}

export interface OverviewWatchlist {
  chainId: number;
  accounts: number;
  read: number;
  failed: number;
  alerts: number;
  block: string;
  readAt: string;
  readAtLosAngeles: string;
}

export interface OverviewAllowlist {
  total: number;
  allowed: number;
  pending: number;
  pendingLabels: string[];
}

export interface BankOverview {
  ok: true;
  generatedAt: string;
  policy: OverviewPolicy;
  accounts: OverviewAccounts;
  deployment: OverviewDeployment;
  profit: OverviewProfit;
  state: OverviewState;
  watchlist: OverviewWatchlist | null;
  allowlist: OverviewAllowlist | null;
}

function readText(root: string, rel: string): string {
  return readFileSync(join(root, rel), 'utf8');
}

function readJson(root: string, rel: string): unknown | undefined {
  if (!existsSync(join(root, rel))) return undefined;
  const text = readText(root, rel);
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(`${rel} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object`);
  }
  return value as Record<string, unknown>;
}

function requiredNumber(source: Record<string, unknown>, key: string, label: string): number {
  const value = source[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${label}.${key} must be a finite number`);
  }
  return value;
}

function optionalNumber(source: Record<string, unknown>, key: string, fallback: number): number {
  const value = source[key];
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`state.${key} must be a finite number`);
  }
  return value;
}

function requiredString(source: Record<string, unknown>, key: string, label: string): string {
  const value = source[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${label}.${key} must be a non-empty string`);
  }
  return value;
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function numberField(source: Record<string, unknown>, key: string, label: string): number {
  const value = source[key];
  if (!finiteNumber(value)) throw new Error(`${label} is missing ${key}`);
  return value;
}

function readPolicySnapshot(root: string): OverviewPolicy {
  const parsed = record(readJson(root, 'policy.json'), 'policy.json');
  const out = {} as OverviewPolicy;
  for (const key of POLICY_NUMBER_KEYS) {
    out[key] = requiredNumber(parsed, key, 'policy');
  }
  return out;
}

function readAccountsSnapshot(root: string): OverviewAccounts {
  const parsed = record(readJson(root, 'data/accounts.json'), 'data/accounts.json');
  return {
    owner: requiredString(parsed, 'owner', 'accounts'),
    operator: requiredString(parsed, 'operator', 'accounts'),
    floorEth: requiredString(parsed, 'floorEth', 'accounts'),
  };
}

function readDeploymentSnapshot(root: string): OverviewDeployment {
  const parsed = record(readJson(root, 'data/mainnet-deployment.json'), 'data/mainnet-deployment.json');
  return {
    chainId: requiredNumber(parsed, 'chainId', 'deployment'),
    contract: requiredString(parsed, 'contract', 'deployment'),
    readBlock: requiredNumber(parsed, 'readBlock', 'deployment'),
    readAt: requiredString(parsed, 'readAt', 'deployment'),
    readAtPt: requiredString(parsed, 'readAtPt', 'deployment'),
  };
}

function readStateSnapshot(root: string): OverviewState {
  const parsed = readJson(root, 'state/policy-state.json');
  if (parsed === undefined) {
    return {
      present: false,
      day: null,
      repaidUsdToday: 0,
      gasUsdToday: 0,
      consecutiveFailures: 0,
      raceLosses: 0,
      lastSendAt: null,
      halted: false,
    };
  }
  const source = record(parsed, 'state/policy-state.json');
  const lastSendAt = source.lastSendAt;
  if (lastSendAt !== undefined && !finiteNumber(lastSendAt)) {
    throw new Error('state.lastSendAt must be a finite number when present');
  }
  return {
    present: true,
    day: textOf(source.day) ?? null,
    repaidUsdToday: optionalNumber(source, 'repaidUsdToday', 0),
    gasUsdToday: optionalNumber(source, 'gasUsdToday', 0),
    consecutiveFailures: optionalNumber(source, 'consecutiveFailures', 0),
    raceLosses: optionalNumber(source, 'raceLosses', 0),
    lastSendAt: lastSendAt ?? null,
    halted: source.halted === true,
  };
}

function attemptSourceFromRow(row: Record<string, unknown>, label: string): AttemptProfitSource {
  const id = requiredString(row, 'id', label);
  const source: AttemptProfitSource = {
    id,
    chain: numberField(row, 'chain', `${label} ${id}`),
    route: requiredString(row, 'route', `${label} ${id}`),
    size: requiredString(row, 'size', `${label} ${id}`),
    entryAmount: requiredString(row, 'entryAmount', `${label} ${id}`),
    exitAmount: requiredString(row, 'exitAmount', `${label} ${id}`),
    swapFeeUsd: numberField(row, 'swapFeeUsd', `${label} ${id}`),
    flashFeeUsd: numberField(row, 'flashFeeUsd', `${label} ${id}`),
    gasUsd: numberField(row, 'gasUsd', `${label} ${id}`),
    l1FeeUsd: numberField(row, 'l1FeeUsd', `${label} ${id}`),
    netUsd: numberField(row, 'netUsd', `${label} ${id}`),
    recordedAtLosAngeles: requiredString(row, 'recordedAtLosAngeles', `${label} ${id}`),
  };
  if (finiteNumber(row.expectedNetUsd)) source.expectedNetUsd = row.expectedNetUsd;
  return source;
}

function ledgerRows(root: string): { source: OverviewProfit['source']; rows: ProfitLedgerRow[] } {
  const trackPath = 'state/profit-track.jsonl';
  const attemptsPath = 'state/attempts.jsonl';
  if (existsSync(join(root, trackPath))) {
    const parsed = parseJsonLines(readText(root, trackPath));
    if (parsed.badLines.length > 0) {
      throw new Error(`${trackPath} has unreadable line(s): ${parsed.badLines.join(', ')}`);
    }
    return { source: 'profit-track', rows: rowsSinceConsolidation(parsed.rows) };
  }
  if (existsSync(join(root, attemptsPath))) {
    const parsed = parseJsonLines(readText(root, attemptsPath));
    if (parsed.badLines.length > 0) {
      throw new Error(`${attemptsPath} has unreadable line(s): ${parsed.badLines.join(', ')}`);
    }
    const rows = parsed.rows
      .filter((row) => typeof row.id === 'string' && typeof row.recordedAtLosAngeles === 'string')
      .map((row) => profitRowFromAttempt(attemptSourceFromRow(row, attemptsPath)));
    return { source: 'attempts', rows };
  }
  return { source: 'none', rows: [] };
}

function readProfitSnapshot(root: string, now: Date): OverviewProfit {
  const { source, rows } = ledgerRows(root);
  for (const row of rows) {
    const problems = profitRowProblems(row);
    if (problems.length > 0) {
      throw new Error(`${source === 'profit-track' ? 'state/profit-track.jsonl' : 'state/attempts.jsonl'} row is incomplete: ${problems.join('; ')}`);
    }
  }
  const summary = summarizeProfit(rows);
  const readAtPt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZoneName: 'short',
  }).format(now);
  return {
    source,
    readAtPt,
    attempts: summary.attempts,
    wins: summary.wins,
    losses: summary.losses,
    netUsd: summary.netUsd,
    breakEvenUsd: summary.breakEvenUsd,
    breakEven: summary.breakEven,
    winRatePct: summary.attempts > 0 ? Math.round((summary.wins / summary.attempts) * 1000) / 10 : null,
    recent: rows
      .slice(-100)
      .reverse()
      .map((row) => ({
        id: row.id,
        chain: row.chain,
        route: row.route,
        size: row.size,
        expectedNetUsd: row.expectedNetUsd,
        feesUsd: row.feesUsd,
        gasUsd: row.gasUsd,
        actualNetUsd: row.actualNetUsd,
        outcome: row.outcome,
        ptTime: row.ptTime,
      })),
  };
}

function readWatchlistSnapshot(root: string): OverviewWatchlist | null {
  const raw = readJson(root, 'state/watch-near/last.json');
  if (raw === undefined) return null;
  const source = record(raw, 'state/watch-near/last.json');
  const counts = record(source.counts, 'watchlist.counts');
  const chain = record(source.chain, 'watchlist.chain');
  return {
    chainId: requiredNumber(chain, 'id', 'watchlist.chain'),
    accounts: requiredNumber(counts, 'accounts', 'watchlist.counts'),
    read: requiredNumber(counts, 'read', 'watchlist.counts'),
    failed: requiredNumber(counts, 'failed', 'watchlist.counts'),
    alerts: requiredNumber(counts, 'alerts', 'watchlist.counts'),
    block: requiredString(source, 'block', 'watchlist'),
    readAt: requiredString(source, 'readAt', 'watchlist'),
    readAtLosAngeles: requiredString(source, 'readAtAmericaLosAngeles', 'watchlist'),
  };
}

function readAllowlistSnapshot(root: string): OverviewAllowlist | null {
  const raw = readJson(root, 'spec/keeper.spec.json');
  if (raw === undefined) return null;
  const source = record(raw, 'spec/keeper.spec.json');
  if (!Array.isArray(source.swapPaths)) throw new Error('spec/keeper.spec.json swapPaths must be an array');
  const rows = source.swapPaths.map((entry) => record(entry, 'spec.swapPaths entry'));
  const pending = rows.filter((entry) => entry.allowed === false);
  return {
    total: rows.length,
    allowed: rows.filter((entry) => entry.allowed === true).length,
    pending: pending.length,
    pendingLabels: pending.map((entry) => textOf(entry.label) ?? '(unnamed route)'),
  };
}

export function buildOverview(root: string = process.cwd(), now: Date = new Date()): BankOverview {
  return {
    ok: true,
    generatedAt: now.toISOString(),
    policy: readPolicySnapshot(root),
    accounts: readAccountsSnapshot(root),
    deployment: readDeploymentSnapshot(root),
    profit: readProfitSnapshot(root, now),
    state: readStateSnapshot(root),
    watchlist: readWatchlistSnapshot(root),
    allowlist: readAllowlistSnapshot(root),
  };
}
