// PURPOSE: Pure per-chain liquidation indicators from recorded drops and the rule adjustment they feed into the prediction rule.
/**
 * Pure per-chain liquidation indicators computed from recorded drops, plus the
 * rule adjustment they feed back into the prediction rule.
 *
 * An indicator is a stated count or mix, never a guess: total liquidations,
 * distinct accounts and liquidators, collateral and debt asset mixes, and an
 * hour-of-day distribution. The rule adjustment turns those facts into named
 * changes to the danger zone, the fall floor or the history window, each
 * capped and each recorded in the rule version.
 *
 * Nothing here reads the network, the filesystem or a key, and nothing sends.
 */
import { DEFAULT_ORACLE_RULE, type OracleRule } from './liquidation-oracle.js';

export interface LiquidationEventInput {
  chain: string;
  account: string;
  block: number;
  occurredAtMs: number;
  collateralAsset: string | null;
  debtAsset: string | null;
  liquidator: string | null;
  receiveAToken: boolean | null;
}

export interface AssetCount {
  asset: string;
  count: number;
}

export interface HourBucket {
  hour: number;
  count: number;
}

export interface ChainIndicators {
  chain: string;
  totalLiquidations: number;
  distinctAccounts: number;
  distinctLiquidators: number;
  collateralAssets: AssetCount[];
  debtAssets: AssetCount[];
  hourDistribution: HourBucket[];
  windowFromBlock: number | null;
  windowToBlock: number | null;
  windowFromMs: number | null;
  windowToMs: number | null;
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function countBy(values: readonly (string | null)[]): AssetCount[] {
  const counts = new Map<string, number>();
  for (const value of values) {
    if (typeof value !== 'string' || value.trim() === '') continue;
    const key = value.trim();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([asset, count]) => ({ asset, count }))
    .sort((a, b) => b.count - a.count || a.asset.localeCompare(b.asset));
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/** Build per-chain indicators from a list of recorded liquidation drops. */
export function computeChainIndicators(
  chain: string,
  events: readonly LiquidationEventInput[],
  window: { fromBlock: number | null; toBlock: number | null; fromMs: number | null; toMs: number | null } = {
    fromBlock: null,
    toBlock: null,
    fromMs: null,
    toMs: null,
  },
): ChainIndicators {
  const scoped = events.filter((event) => event.chain === chain);
  const accounts = new Set<string>();
  const liquidators = new Set<string>();
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
  for (const event of scoped) {
    accounts.add(event.account.toLowerCase());
    if (typeof event.liquidator === 'string' && event.liquidator.trim() !== '') {
      liquidators.add(event.liquidator.toLowerCase());
    }
    if (finite(event.occurredAtMs)) {
      const hour = new Date(event.occurredAtMs).getUTCHours();
      const bucket = hours[hour];
      if (bucket !== undefined) bucket.count += 1;
    }
  }
  return {
    chain,
    totalLiquidations: scoped.length,
    distinctAccounts: accounts.size,
    distinctLiquidators: liquidators.size,
    collateralAssets: countBy(scoped.map((event) => event.collateralAsset)),
    debtAssets: countBy(scoped.map((event) => event.debtAsset)),
    hourDistribution: hours,
    windowFromBlock: window.fromBlock,
    windowToBlock: window.toBlock,
    windowFromMs: window.fromMs,
    windowToMs: window.toMs,
  };
}

export interface IndicatorFeedback {
  adjustments: string[];
}

export interface RuleWithIndicators {
  rule: OracleRule;
  feedback: IndicatorFeedback;
}

/**
 * Feed historical liquidation indicators into the rule. A high liquidation
 * density widens the danger zone and lowers the fall floor; each change is
 * named and capped. A chain with no recorded liquidations changes nothing.
 */
export function applyIndicatorFeedback(
  indicators: ChainIndicators,
  base: OracleRule = DEFAULT_ORACLE_RULE,
): RuleWithIndicators {
  const adjustments: string[] = [];
  let dangerZone = base.dangerZone;
  let minFallPerHour = base.minFallPerHour;
  let maxHistoryHours = base.maxHistoryHours;

  if (indicators.totalLiquidations >= 5) {
    const bumpSteps = Math.floor(indicators.totalLiquidations / 5);
    const bump = Math.min(0.05, bumpSteps * 0.005);
    const next = round(Math.min(1.1, dangerZone + bump), 4);
    if (next !== dangerZone) {
      dangerZone = next;
      adjustments.push(`danger_zone=${dangerZone}`);
    }
  }

  const spanMs =
    indicators.windowFromMs !== null && indicators.windowToMs !== null
      ? indicators.windowToMs - indicators.windowFromMs
      : 0;
  const days = spanMs > 0 ? spanMs / (24 * 3_600_000) : null;
  const perDay = days !== null && days > 0 ? indicators.totalLiquidations / days : null;
  if (perDay !== null && perDay >= 5) {
    const next = Math.max(0.00001, minFallPerHour / 2);
    if (next !== minFallPerHour) {
      minFallPerHour = next;
      adjustments.push(`min_fall_per_hour=${minFallPerHour}`);
    }
  }

  if (indicators.totalLiquidations >= 10) {
    const next = Math.min(72, maxHistoryHours + 12);
    if (next !== maxHistoryHours) {
      maxHistoryHours = next;
      adjustments.push(`max_history_hours=${maxHistoryHours}`);
    }
  }

  const version =
    adjustments.length === 0
      ? base.version
      : `${base.version}+indicators(${adjustments.join(',')};liquidations=${indicators.totalLiquidations})`;

  return {
    rule: { ...base, version, dangerZone, minFallPerHour, maxHistoryHours },
    feedback: { adjustments },
  };
}

export function indicatorSummaryText(indicators: ChainIndicators): string {
  const topCollateral = indicators.collateralAssets.slice(0, 3).map((a) => `${a.asset}=${a.count}`).join(',');
  const topDebt = indicators.debtAssets.slice(0, 3).map((a) => `${a.asset}=${a.count}`).join(',');
  return `${indicators.chain}: liquidations=${indicators.totalLiquidations} accounts=${indicators.distinctAccounts} liquidators=${indicators.distinctLiquidators} collateral=[${topCollateral}] debt=[${topDebt}]`;
}
