export const CHAINLINK_REFERENCE_DIRECTORY: string;
export const CHAINLINK_REFERENCE_READ_AT: string;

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
