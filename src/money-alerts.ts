// PURPOSE: Money alerts (m335): one builder for READY routes, oracle flags, the price.
/**
 * Money alerts (m335): one builder for READY routes, oracle flags, the price
 * feed and the working price APIs, plus an in-process gate that dedupes for a
 * repeat window and escalates when a level rises.
 *
 * Pure: this module builds and formats alerts. Delivery stays in
 * src/alerts.ts and is called only by the CLI with an explicit --send-alerts.
 */
import type { MoneyRoute } from './money-router.js';

export type MoneyAlertLevel = 'info' | 'warn' | 'error';
export type MoneyAlertKind = 'route' | 'oracle' | 'price' | 'api';

export interface MoneyAlert {
  key: string;
  level: MoneyAlertLevel;
  kind: MoneyAlertKind;
  title: string;
  message: string;
  fix: string | null;
  expectedPayoutUsd: number | null;
  readAtPt: string;
}

export interface OracleFlagInput {
  feed: string | null;
  asset: string | null;
  status: string;
  flag: string;
  level: MoneyAlertLevel;
  message: string;
  fix: string | null;
}

export interface PriceAlertStatus {
  status: 'READY' | 'FAILED' | 'NOT_READ';
  source: string;
  detail: string;
  readAtPt: string;
}

export interface ApiAlertStatus {
  id: string;
  working: boolean;
  status: 'READY' | 'OFF' | 'FAILED';
  envName: string | null;
  detail: string;
  readAtPt: string;
  valueUsd?: number;
}

export interface MoneyAlertInput {
  routes: readonly MoneyRoute[];
  oracleFlags: readonly OracleFlagInput[];
  price: PriceAlertStatus;
  apiRows: readonly ApiAlertStatus[];
  readAtPt: string;
}

export const MONEY_ALERT_REPEAT_MS = 300_000;
const PRICE_API_IDS = new Set(['coinmarketcap', 'cryptocompare']);
const SEVERITY: Readonly<Record<MoneyAlertLevel, number>> = { info: 0, warn: 1, error: 2 };

function shortRef(value: string | null): string {
  if (value === null || value === '') return 'unknown';
  if (/^0x[0-9a-fA-F]{40}$/.test(value)) return `${value.slice(0, 10)}…`;
  return value;
}

function routeAlert(route: MoneyRoute, readAtPt: string): MoneyAlert | null {
  if (route.status !== 'READY' || typeof route.expectedPayoutUsd !== 'number' || !(route.expectedPayoutUsd > 0)) {
    return null;
  }
  const level: MoneyAlertLevel = route.expectedPayoutUsd >= 1000 ? 'warn' : 'info';
  const scoreText = route.score === null ? '' : `, score ${route.score.toFixed(1)}`;
  const fix =
    route.kind === 'liquidation'
      ? 'keep the score reads fresh; for net above $1,000 the same-block bundle must be armed (owner key, OPEN)'
      : route.kind === 'replay'
        ? 're-read the position and quote before every replay; never reuse a quote'
        : 're-check the optimal size and price before any send; no new key or contract change is needed';
  return {
    key: `route:${route.kind}:${route.id}`,
    level,
    kind: 'route',
    title: `${route.kind} route READY ${route.id}`,
    message: `${route.label}: expected net $${route.expectedPayoutUsd.toFixed(2)} USD${scoreText} (chain ${route.chainId})`,
    fix,
    expectedPayoutUsd: route.expectedPayoutUsd,
    readAtPt,
  };
}

export function sortMoneyAlerts(alerts: readonly MoneyAlert[]): MoneyAlert[] {
  return alerts.slice().sort((a, b) => {
    const levelDiff = SEVERITY[b.level] - SEVERITY[a.level];
    if (levelDiff !== 0) return levelDiff;
    const payoutDiff = (b.expectedPayoutUsd ?? -1) - (a.expectedPayoutUsd ?? -1);
    if (payoutDiff !== 0) return payoutDiff;
    return a.key.localeCompare(b.key);
  });
}

/** Build the sorted money alert list from route, oracle, price and API reads. */
export function buildMoneyAlerts(input: MoneyAlertInput): MoneyAlert[] {
  const alerts: MoneyAlert[] = [];

  for (const route of input.routes) {
    const alert = routeAlert(route, input.readAtPt);
    if (alert !== null) alerts.push(alert);
  }

  for (const flag of input.oracleFlags) {
    if (flag.flag === 'OK') continue;
    alerts.push({
      key: `oracle:${shortRef(flag.asset ?? flag.feed)}:${flag.flag}`,
      level: flag.level,
      kind: 'oracle',
      title: `oracle ${flag.flag} ${shortRef(flag.asset ?? flag.feed)}`,
      message: flag.message,
      fix: flag.fix,
      expectedPayoutUsd: null,
      readAtPt: input.readAtPt,
    });
  }

  if (input.price.status === 'FAILED') {
    alerts.push({
      key: 'price:unavailable',
      level: 'error',
      kind: 'price',
      title: 'ETH/USD price unavailable',
      message: `${input.price.detail}; no route can be valued without gas USD`,
      fix: 'set COINMARKETCAP_API_KEY or CRYPTOCOMPARE_API_KEY through project Secrets, or make the Aave oracle price read succeed; never use a zero price',
      expectedPayoutUsd: null,
      readAtPt: input.price.readAtPt,
    });
  } else if (input.price.status === 'NOT_READ') {
    alerts.push({
      key: 'price:not-read',
      level: 'info',
      kind: 'price',
      title: 'ETH/USD price not read by this command',
      message: input.price.detail,
      fix: 'save COINMARKETCAP_API_KEY or CRYPTOCOMPARE_API_KEY in project Secrets for the market feeds; the keeper price path can fall back to the Aave oracle',
      expectedPayoutUsd: null,
      readAtPt: input.price.readAtPt,
    });
  } else if (input.price.source === 'aave-oracle') {
    alerts.push({
      key: 'price:fallback',
      level: 'info',
      kind: 'price',
      title: 'ETH/USD price from the Aave oracle fallback',
      message: input.price.detail,
      fix: 'save COINMARKETCAP_API_KEY or CRYPTOCOMPARE_API_KEY for a market feed; the oracle fallback is a valid price, not a failure',
      expectedPayoutUsd: null,
      readAtPt: input.price.readAtPt,
    });
  }

  for (const row of input.apiRows) {
    if (!row.working || !PRICE_API_IDS.has(row.id)) continue;
    if (row.status === 'READY') continue;
    const envName = row.envName ?? row.id;
    if (row.status === 'OFF') {
      alerts.push({
        key: `api:${row.id}:off`,
        level: 'info',
        kind: 'api',
        title: `price API OFF: ${row.id}`,
        message: `${row.id} is OFF because ${envName} is missing (${row.detail})`,
        fix: `save ${envName} in Freebuff Settings -> Project settings -> Secrets; the working key is free-tier and live-tested`,
        expectedPayoutUsd: null,
        readAtPt: row.readAtPt,
      });
    } else {
      alerts.push({
        key: `api:${row.id}:failed`,
        level: 'error',
        kind: 'api',
        title: `price API FAILED: ${row.id}`,
        message: `${row.id} FAILED with ${envName} present: ${row.detail}`,
        fix: `check the ${envName} value and the endpoint with npm run api:routes; never print the key value`,
        expectedPayoutUsd: null,
        readAtPt: row.readAtPt,
      });
    }
  }

  return sortMoneyAlerts(alerts);
}

/**
 * In-process repeat gate. The first alert for a key is due; a repeat waits
 * for repeatMs; a higher level (info -> warn -> error) is due at once. A
 * suppressed alert does not reset the timer.
 */
export class MoneyAlertGate {
  readonly repeatMs: number;
  private readonly sent = new Map<string, { lastSentAt: number; level: MoneyAlertLevel; sentCount: number }>();

  constructor(repeatMs: number = MONEY_ALERT_REPEAT_MS) {
    if (!Number.isFinite(repeatMs) || repeatMs < 0) {
      throw new Error(`money alert repeat must be a finite non-negative number of ms, got ${String(repeatMs)}`);
    }
    this.repeatMs = repeatMs;
  }

  due(alerts: readonly MoneyAlert[], nowMs: number): MoneyAlert[] {
    if (!Number.isFinite(nowMs)) throw new Error('money alert gate now must be a finite timestamp in ms');
    const due: MoneyAlert[] = [];
    for (const alert of alerts) {
      const prior = this.sent.get(alert.key);
      const escalated = prior !== undefined && SEVERITY[alert.level] > SEVERITY[prior.level];
      if (prior === undefined || escalated || nowMs - prior.lastSentAt >= this.repeatMs) {
        due.push(alert);
        this.sent.set(alert.key, {
          lastSentAt: nowMs,
          level: alert.level,
          sentCount: (prior?.sentCount ?? 0) + 1,
        });
      }
    }
    return due;
  }

  /** Number of distinct keys the gate has sent at least once. */
  size(): number {
    return this.sent.size;
  }

  /** Times one key was sent, for tests and status output. */
  sentCount(key: string): number {
    return this.sent.get(key)?.sentCount ?? 0;
  }

  reset(): void {
    this.sent.clear();
  }
}

/** One line per alert: PT read time, level, key, message and fix. */
export function formatMoneyAlerts(alerts: readonly MoneyAlert[]): string {
  if (alerts.length === 0) return 'no money alerts';
  return alerts
    .map(
      (alert) =>
        `[${alert.readAtPt}] ${alert.level.toUpperCase()} ${alert.key} — ${alert.message}${alert.fix === null ? '' : ` | fix: ${alert.fix}`}`,
    )
    .join('\n');
}
