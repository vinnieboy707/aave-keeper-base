// PURPOSE: Test file that checks history indicators module.d for aave-keeper-base.
declare module '*/history-indicators.mjs' {
  export type IndicatorRow = {
    key: string;
    samples: number | null;
    wins: number | null;
    win_pct: number | null;
    revert_pct: number | null;
    median_net_usd: number | null;
    total_net_usd: number | null;
    verdict: string;
  };

  export const INDICATOR_COLUMNS: string[];
  export function assertIndicatorShape(row: Record<string, unknown>): void;
  export function computeIndicators(inputs: unknown): {
    schema: string;
    columns: string[];
    rows: IndicatorRow[];
    counts: {
      healthFactorBuckets: Record<string, number>;
      timeSinceLastPartialLiquidation: Record<string, number>;
      healthFallSpeed: Record<string, number>;
      timeOfDayLA: Record<string, number>;
    };
    sources: {
      full: { rows: number };
      watchNear: { rows: number };
      eta: { rows: number };
      events: { rows: number };
    };
  };
  export function formatIndicatorCell(value: unknown): string;
  export function loadDefaultInputs(): unknown;
  export function notMeasured(key: string, samples: number | null): IndicatorRow;
}
