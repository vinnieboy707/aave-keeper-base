// PURPOSE: Exact health-factor thresholds and webhook payloads.
/**
 * Exact health-factor thresholds and webhook payloads.
 *
 * Every comparison in this module is bigint arithmetic scaled to the
 * collateral token's decimals. No floating point and no truncating formatter.
 * The health factor is computed from Aave's base-currency values exactly as
 * the pool does: (collateralBase * liquidationThresholdBps * 1e18) / (debtBase * 10000).
 * The 18-decimal result is then expressed at the collateral token's decimals
 * (read from the token's decimals()) without rounding up.
 */
import type { Address } from 'viem';

export const HEALTH_THRESHOLDS = ['1.05', '1.02', '1.00'] as const;
export type HealthThreshold = (typeof HEALTH_THRESHOLDS)[number];

export const HEALTH_LADDER_TOP = '1.10';
export const HEALTH_LADDER_BOTTOM = '1.00';
export const HEALTH_LADDER_STEP = '0.002';
export const HEALTH_LADDER_DECIMALS = 18;

const BPS_DENOMINATOR = 10_000n;
export const HEALTH_TIME_ZONE = 'America/Los_Angeles';

function pow10(exponent: number): bigint {
  if (!Number.isInteger(exponent) || exponent < 0) throw new Error(`invalid decimal exponent: ${String(exponent)}`);
  return 10n ** BigInt(exponent);
}

/** Parses an unsigned decimal string like "1.05" into raw units at `decimals`. */
function parseScaledDecimal(value: string, decimals: number): bigint {
  const text = value.trim();
  if (!/^\d+(?:\.\d+)?$/.test(text)) throw new Error(`not an unsigned decimal: ${value}`);
  const [whole = '0', fraction = ''] = text.split('.');
  if (fraction.length > decimals) {
    throw new Error(`decimal ${value} has more than ${String(decimals)} fractional digits`);
  }
  const padded = fraction.padEnd(decimals, '0');
  return BigInt(whole) * pow10(decimals) + (padded === '' ? 0n : BigInt(padded));
}

/** The threshold as an exact bigint scaled to the collateral token's decimals. */
export function scaleThreshold(threshold: string, decimals: number): bigint {
  return parseScaledDecimal(threshold, decimals);
}

/** Exact fixed-point string for a scaled bigint. Keeps every requested decimal. */
export function formatScaled(value: bigint, decimals: number): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const base = pow10(decimals);
  const whole = absolute / base;
  const fraction = (absolute % base).toString().padStart(decimals, '0');
  const body = decimals === 0 ? whole.toString() : `${whole.toString()}.${fraction}`;
  return negative ? `-${body}` : body;
}

/**
 * Builds an exact descending health ladder in bigint arithmetic.
 * Every point is a threshold string with at least two decimals; the top and
 * bottom are inclusive. No floating point step accumulation.
 */
export function buildHealthLadder(
  top: string = HEALTH_LADDER_TOP,
  bottom: string = HEALTH_LADDER_BOTTOM,
  step: string = HEALTH_LADDER_STEP,
  decimals: number = HEALTH_LADDER_DECIMALS,
): string[] {
  const topRaw = parseScaledDecimal(top, decimals);
  const bottomRaw = parseScaledDecimal(bottom, decimals);
  const stepRaw = parseScaledDecimal(step, decimals);
  if (stepRaw <= 0n) throw new Error(`health ladder step must be positive: ${step}`);
  if (topRaw < bottomRaw) throw new Error(`health ladder top ${top} is below bottom ${bottom}`);
  const points: string[] = [];
  for (let raw = topRaw; raw >= bottomRaw; raw -= stepRaw) {
    const full = formatScaled(raw, decimals);
    const dot = full.indexOf('.');
    const whole = dot < 0 ? full : full.slice(0, dot);
    const fraction = dot < 0 ? '' : full.slice(dot + 1).replace(/0+$/, '');
    points.push(`${whole}.${fraction.length < 2 ? fraction.padEnd(2, '0') : fraction}`);
  }
  return points;
}

/** Steps of 0.002 from 1.10 down to and including the exact 1.00 line. */
export const NEAR_HEALTH_LADDER: readonly string[] = buildHealthLadder();

/**
 * Aave health factor in the pool's 18-decimal raw units.
 * Returns undefined when there is no debt (health is unbounded).
 */
export function healthFactorRaw18(input: {
  collateralBase: bigint;
  debtBase: bigint;
  liquidationThresholdBps: bigint | number;
}): bigint | undefined {
  if (input.debtBase <= 0n) return undefined;
  const thresholdBps =
    typeof input.liquidationThresholdBps === 'bigint'
      ? input.liquidationThresholdBps
      : BigInt(input.liquidationThresholdBps);
  if (thresholdBps <= 0n || input.collateralBase <= 0n) return 0n;
  const numerator = input.collateralBase * thresholdBps * pow10(18);
  const denominator = input.debtBase * BPS_DENOMINATOR;
  return numerator / denominator;
}

/** Converts an 18-decimal raw health factor to the collateral token's decimals. */
export function healthAtDecimals(raw18: bigint, decimals: number): bigint {
  if (decimals < 0 || decimals > 18) throw new Error(`collateral decimals out of range: ${String(decimals)}`);
  if (decimals === 18) return raw18;
  return raw18 / pow10(18 - decimals);
}

/** Thresholds equal to this health value at the token's decimals. */
export function crossedHealthThresholds(healthScaled: bigint, decimals: number): HealthThreshold[] {
  const out: HealthThreshold[] = [];
  for (const threshold of HEALTH_THRESHOLDS) {
    if (healthScaled === scaleThreshold(threshold, decimals)) out.push(threshold);
  }
  return out;
}

export interface ExactAccountHealth {
  account: Address;
  chainId: number;
  collateralBase: bigint;
  debtBase: bigint;
  liquidationThresholdBps: bigint | number;
  collateralToken: Address;
  collateralDecimals: number;
  debtAsset: Address;
  blockNumber: number;
}

export interface HealthWebhookPayload {
  event: 'health_warning';
  account: string;
  chainId: number;
  /** Health factor as exact decimal digits at the collateral token's decimals. */
  healthFactor: string;
  /** The same health factor as its raw scaled integer string at those decimals. */
  healthFactorRaw: string;
  collateralToken: string;
  collateralDecimals: number;
  debtUsd: string;
  debtAsset: string;
  threshold: string;
  thresholdRaw: string;
  blockNumber: number;
  time: string;
  timeZone: string;
}

function lower(address: string): string {
  return address.toLowerCase();
}

export function formatLosAngelesTime(at: Date | number): string {
  const date = at instanceof Date ? at : new Date(at);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: HEALTH_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')} ${part('hour')}:${part('minute')}:${part('second')} ${part('timeZoneName')}`;
}

/** Builds one account webhook payload for a threshold it exactly hit. */
export function buildHealthPayload(
  input: ExactAccountHealth,
  threshold: HealthThreshold | string,
  at: Date | number = Date.now(),
): HealthWebhookPayload {
  const raw18 = healthFactorRaw18(input);
  if (raw18 === undefined) throw new Error('health factor is unbounded: the account has no debt');
  const decimals = input.collateralDecimals;
  const healthScaled = healthAtDecimals(raw18, decimals);
  return {
    event: 'health_warning',
    account: lower(input.account),
    chainId: input.chainId,
    healthFactor: formatScaled(healthScaled, decimals),
    healthFactorRaw: healthScaled.toString(),
    collateralToken: lower(input.collateralToken),
    collateralDecimals: decimals,
    debtUsd: formatScaled(input.debtBase, 8),
    debtAsset: lower(input.debtAsset),
    threshold,
    thresholdRaw: scaleThreshold(threshold, decimals).toString(),
    blockNumber: input.blockNumber,
    time: formatLosAngelesTime(at),
    timeZone: HEALTH_TIME_ZONE,
  };
}

/**
 * Per-account, per-threshold exact guard. A threshold fires only while the
 * health is exactly equal to it at the collateral token's decimals, once until
 * the health leaves that exact value.
 */
export class ExactHealthGuard {
  private readonly state = new Map<string, Map<HealthThreshold, boolean>>();
  private readonly tracked = new Set<string>();

  constructor(accounts: readonly string[] = []) {
    for (const account of accounts) this.register(account);
  }

  register(account: string): void {
    const key = lower(account);
    this.tracked.add(key);
    if (!this.state.has(key)) {
      this.state.set(key, new Map(HEALTH_THRESHOLDS.map((threshold) => [threshold, false])));
    }
  }

  get entryCount(): number {
    return this.state.size;
  }

  get accounts(): string[] {
    return [...this.tracked];
  }

  has(account: string): boolean {
    return this.state.has(lower(account));
  }

  /** Clears active flags after the health moves away from every threshold. */
  reset(account: string): void {
    const key = lower(account);
    this.register(key);
    const flags = this.state.get(key);
    if (flags === undefined) return;
    for (const threshold of HEALTH_THRESHOLDS) flags.set(threshold, false);
  }

  observe(input: ExactAccountHealth, at: Date | number = Date.now()): HealthWebhookPayload[] {
    const key = lower(input.account);
    this.register(key);
    const flags = this.state.get(key);
    if (flags === undefined) return [];
    const raw18 = healthFactorRaw18(input);
    if (raw18 === undefined) {
      this.reset(key);
      return [];
    }
    const decimals = input.collateralDecimals;
    const healthScaled = healthAtDecimals(raw18, decimals);
    const out: HealthWebhookPayload[] = [];
    for (const threshold of HEALTH_THRESHOLDS) {
      const equal = healthScaled === scaleThreshold(threshold, decimals);
      const active = flags.get(threshold) ?? false;
      if (equal) {
        if (!active) {
          flags.set(threshold, true);
          out.push(buildHealthPayload(input, threshold, at));
        }
      } else if (active) {
        flags.set(threshold, false);
      }
    }
    return out;
  }
}

export interface WatchlistWebhookEntry {
  account: string;
  chainId: number;
  pool?: string;
  thresholds: readonly HealthThreshold[];
  enabled: true;
}

/** One webhook entry for every watchlist account, none skipped. */
export function buildWatchlistWebhookEntries(watchlist: {
  chainId: number;
  pool?: string;
  accounts: readonly string[];
}): WatchlistWebhookEntry[] {
  return watchlist.accounts.map((account) => ({
    account: lower(account),
    chainId: watchlist.chainId,
    ...(watchlist.pool === undefined ? {} : { pool: lower(watchlist.pool) }),
    thresholds: HEALTH_THRESHOLDS,
    enabled: true as const,
  }));
}
