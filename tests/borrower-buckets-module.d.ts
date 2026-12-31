// PURPOSE: Test file that checks borrower buckets module.d for aave-keeper-base.
declare module '*/borrower-buckets-lib.mjs' {
  export const EXPECTED_DIGEST: string;
  export const HEALTH_ONE_RAW: bigint;
  export const MAX_HEALTH_RAW: bigint;
  export const MS_PER_HOUR: bigint;
  export function bucketOf(scan: unknown, address: string): string;
  export function decodeReserveConfig(raw: bigint | string): {
    ltv: number;
    liquidationThreshold: number;
    bonusBps: number;
    decimals: number;
    active: boolean;
    frozen: boolean;
    borrowing: boolean;
    stableBorrowing: boolean;
    paused: boolean;
    reserveFactor: number;
    borrowCap: number;
    supplyCap: number;
    liquidationProtocolFeeBps: number;
    emodeCategory: number;
  };
  export function formatScaled(raw: bigint, decimals: number): string;
}
