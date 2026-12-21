export const WATCH_NEAR_SCHEMA: string;
export const WATCH_NEAR_BATCH_SIZE: number;
export const WATCH_NEAR_MAX_IN_FLIGHT: number;
export const MAINNET_POOL: string;
export const ALERT_HEALTH_RAW: bigint;
export const ALERT_MIN_DEBT_BASE: bigint;
export const BONUS_PERCENT: bigint;
export const MAX_INPUT_HEALTH_RAW: bigint;

export interface WatchNearAccount {
  address: string;
  healthFactor: string;
  debtUsd: string;
  block: string;
  readAt: string;
  sourceTable: 2 | 3;
  healthRaw: bigint;
  debtBase: bigint;
}

export interface WatchNearCounts {
  table2: number;
  table3: number;
  total: number;
}

export interface ValidatedWatchNearFile {
  schemaVersion: number;
  chain: { name: string; id: number };
  pool: string;
  source?: string;
  block: string;
  blockHash?: string;
  readAt: string;
  readAtUtc?: string;
  counts: WatchNearCounts;
  accounts: WatchNearAccount[];
}

export interface SuccessReading {
  ok: true;
  address: string;
  host: string;
  block: string;
  healthRaw: bigint;
  debtBase: bigint;
  healthFactor: string;
  debtUsd: string;
  bonusUsd: string;
  alert: boolean;
}

export interface FailureReading {
  ok: false;
  address: string;
  host: string;
  error: string;
}

export type WatchNearReading = SuccessReading | FailureReading;

export function formatScaled(raw: bigint, decimals: number): string;
export function decimalToRaw(value: string, decimals: number): bigint;
export function bonusUsdExact(debtBase: bigint): string;
export function isAlert(healthRaw: bigint, debtBase: bigint): boolean;
export function validateWatchNearFile(value: unknown): ValidatedWatchNearFile;
export function readingFromMulticall(
  account: { address: string },
  hit: unknown,
  host: string,
  block: bigint | string,
): WatchNearReading;
export function evaluateReadings(readings: readonly WatchNearReading[]): {
  rows: SuccessReading[];
  alerts: SuccessReading[];
  failures: FailureReading[];
};
export function formatAlertLine(row: SuccessReading): string;
export function formatFailureLine(failure: FailureReading): string;
export function isLimitError(error: unknown): boolean;
export function hostSwitchLine(fromHost: string, error: unknown, toHost: string): string;
export function backoffMs(attempt: number): number;
export function formatLosAngelesPst(iso: string | Date): string;
