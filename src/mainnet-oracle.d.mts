export const CHAINLINK_REFERENCE_DIRECTORY: string;
export const CHAINLINK_REFERENCE_READ_AT: string;
export const CHAINLINK_DIRECTORY_READ_AT_PT: string;
export const CHAINLINK_DIRECTORY_TIMEOUT_MS: number;

export interface ChainlinkDirectoryIndexEntry {
  address: string;
  name: string;
  heartbeatSeconds: number | null;
  thresholdPercent: number | null;
}

export type ChainlinkDirectoryIndex = Readonly<Record<string, ChainlinkDirectoryIndexEntry>>;

export interface ChainlinkDirectoryRead {
  ok: boolean;
  rows: readonly unknown[];
  index: ChainlinkDirectoryIndex;
  readAtUtc: string;
  readAtPt: string;
  source: string;
  error: string | null;
}

export function indexChainlinkDirectory(directory: unknown): ChainlinkDirectoryIndex;

export function readChainlinkDirectory(deps?: {
  fetchImpl?: typeof fetch;
  now?: () => Date;
  timeoutMs?: number;
  url?: string;
}): Promise<ChainlinkDirectoryRead>;

export interface HeartbeatEntry {
  seconds: number;
  thresholdPercent: number;
  source: string;
}

export const CHAINLINK_HEARTBEATS: Readonly<Record<string, HeartbeatEntry>>;

export function heartbeatFor(feed: unknown): {
  seconds: number | null;
  thresholdPercent: number | null;
  source: string;
};

export function heartbeatFromDirectory(
  directory: unknown,
  feed: unknown,
  readAtPt?: string,
): {
  seconds: number | null;
  thresholdPercent: number | null;
  source: string;
};

export function chainlinkAgeSeconds(updatedAt: bigint | number, nowSeconds: number): number;

export function chainlinkStale(ageSeconds: number, heartbeatSeconds: number | null): boolean | null;

export function chainlinkDeviationBps(aavePrice8: bigint, answer: bigint, decimals: number): number;

export function heldAssetsFromReserveData(
  reserves: readonly unknown[],
  results: readonly { status: string; result?: unknown }[],
): unknown[];

export function classifyFeed(input: {
  readOk: boolean;
  error?: string | null;
  updatedAt: bigint | number;
  nowSeconds: number;
  feed: unknown;
  aavePrice8: bigint;
  answer: bigint;
  decimals: number;
  directory?: unknown;
  directoryReadAtPt?: string;
}): {
  status: string;
  stale: boolean | null;
  ageSeconds: number | null;
  deviationBps: number | null;
  heartbeatSeconds: number | null;
  thresholdPercent: number | null;
  thresholdBps: number | null;
  heartbeatSource: string;
  error: string | null;
  chainlinkPrice?: unknown;
};

export interface OracleFeedFlagRow {
  feed: string | null;
  asset: string | null;
  status: string;
  ageSeconds: number | null;
  deviationBps: number | null;
  heartbeatSeconds: number | null;
  thresholdPercent: number | null;
  collateral: boolean;
  flag: 'OK' | 'STALE' | 'DEVIATING' | 'FAILED' | 'UNKNOWN' | 'UNKNOWN_NOT_COLLATERAL';
  level: 'info' | 'warn' | 'error';
  message: string;
  fix: string | null;
}

export function oracleFeedFlag(
  row: {
    feed?: unknown;
    asset?: unknown;
    status?: unknown;
    ageSeconds?: unknown;
    deviationBps?: unknown;
    heartbeatSeconds?: unknown;
    thresholdPercent?: unknown;
    error?: unknown;
  } | null,
  options?: { collateral?: boolean },
): OracleFeedFlagRow;
