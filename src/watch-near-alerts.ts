// PURPOSE: Near-line webhook alerts for every account in data/liquidation-scout/watch-near.json.
/**
 * Near-line webhook alerts for every account in data/liquidation-scout/watch-near.json.
 *
 * All health comparisons and speed arithmetic are bigint at 18 decimals. Ladder
 * thresholds come from `NEAR_HEALTH_LADDER` in `health-exact.ts`; the formatting
 * and time helpers are reused from that module. A failed read is kept as failed
 * and never becomes a zero reading or an alert.
 *
 * Delivery uses the relay's existing keeper route and payload shape with
 * `event: 'health_warning'` and `receiver: 'executor'`. Phone destinations are
 * refused. No executor receiver exists yet; the relay `/keeper` route is the
 * destination until that receiver is built.
 */
import { appendHealthSample, evaluateDiveNoise, type HealthSample } from './dive-noise.js';
import {
  HEALTH_TIME_ZONE,
  NEAR_HEALTH_LADDER,
  formatLosAngelesTime,
  formatScaled,
  scaleThreshold,
} from './health-exact.js';
import {
  createKeeperWebhook,
  type KeeperEvent,
  type KeeperWebhook,
  type WebhookConfig,
  type WebhookDeps,
  type WebhookResult,
} from './webhook.js';

export const WATCH_NEAR_ALERTS_SCHEMA = 'watch-near-alerts/v1';
export const WATCH_NEAR_HEALTH_DECIMALS = 18;
export const RELAY_KEEPER_URL = 'https://honeycomb-relay.chronos707.workers.dev/keeper';
export const WATCH_NEAR_RECEIVER = 'executor' as const;
export const HOUR_MS = 3_600_000n;
export const MINUTE_MS = 60_000n;

export type WatchNearAlertKind = 'ladder' | 'speed' | 'dive_start' | 'faster_dive' | 'noise_dive';

export interface WatchNearInputAccount {
  address: string;
  [key: string]: unknown;
}

export interface WatchNearInput {
  chain?: { id?: number };
  pool?: string;
  accounts: readonly WatchNearInputAccount[];
  [key: string]: unknown;
}

export interface WatchNearReading {
  address?: string;
  ok?: boolean;
  healthRaw?: string | bigint;
  healthFactor?: string;
  debtUsd?: string;
  block?: string;
  readAt?: string;
  error?: string;
}

export interface WatchNearReadFile {
  chain?: { id?: number };
  pool?: string;
  block?: string;
  readAt?: string;
  readAtAmericaLosAngeles?: string;
  accounts?: readonly WatchNearReading[];
}

export interface WatchNearAccountState {
  account: string;
  healthRaw: string;
  healthFactor: string;
  debtUsd: string;
  block: string;
  readAt: string;
  readAtAmericaLosAngeles: string;
  speedPerHour: string | null;
  speedPerHourRaw: string | null;
  speedPerMinute: string | null;
  speedPerMinuteRaw: string | null;
  diving: boolean;
  noiseDiving?: boolean;
  samples?: HealthSample[];
  firedSteps: string[];
}

export interface WatchNearAlertsState {
  schema: typeof WATCH_NEAR_ALERTS_SCHEMA;
  updatedAt: string;
  readAt: string;
  readAtAmericaLosAngeles: string;
  block: string;
  accounts: Record<string, WatchNearAccountState>;
}

export interface WatchNearAlertPayload {
  event: 'health_warning';
  receiver: typeof WATCH_NEAR_RECEIVER;
  alertKind: WatchNearAlertKind;
  account: string;
  chainId: number;
  pool: string;
  healthFactor: string;
  healthFactorRaw: string;
  healthDecimals: number;
  debtUsd: string;
  previousHealthFactor?: string;
  previousHealthFactorRaw?: string;
  healthChangePerHour?: string;
  healthChangePerMinute?: string;
  previousSpeedPerHour?: string;
  diveNoiseRawPerHour?: string;
  diveDropRawPerHour?: string;
  diveThresholdRawPerHour?: string;
  threshold?: string;
  thresholdRaw?: string;
  blockNumber: number;
  previousBlockNumber?: number;
  readAt: string;
  time: string;
  timeZone: string;
}

export interface WatchNearAlertEntry {
  account: string;
  chainId: number;
  pool: string;
  thresholds: readonly string[];
  enabled: true;
}

/** One ladder entry for every watch-near account, none skipped. */
export function buildWatchNearAlertEntries(watchNear: WatchNearInput): WatchNearAlertEntry[] {
  const chainId = watchNear.chain?.id ?? 1;
  const pool = String(watchNear.pool ?? '').toLowerCase();
  return watchNear.accounts.map((account) => ({
    account: account.address.toLowerCase(),
    chainId,
    pool,
    thresholds: NEAR_HEALTH_LADDER,
    enabled: true as const,
  }));
}

export interface ProcessWatchNearInput {
  watchNear: WatchNearInput;
  read: WatchNearReadFile;
  previous?: WatchNearAlertsState | null;
  now?: Date | number;
}

export interface ProcessWatchNearResult {
  state: WatchNearAlertsState;
  alerts: WatchNearAlertPayload[];
  failed: string[];
  stats: { accounts: number; read: number; failed: number; alerts: number };
}

function isHealthRawText(value: unknown): value is string {
  return typeof value === 'string' && /^\d+$/.test(value);
}

function laTime(ms: number): string {
  return formatLosAngelesTime(ms);
}

function emptyState(readAt: string, la: string, block: string): WatchNearAlertsState {
  return {
    schema: WATCH_NEAR_ALERTS_SCHEMA,
    updatedAt: new Date(readAt).toISOString(),
    readAt,
    readAtAmericaLosAngeles: la,
    block,
    accounts: {},
  };
}

function eventFor(alert: WatchNearAlertPayload): KeeperEvent {
  const subjectSuffix = alert.threshold === undefined ? '' : ` ${alert.threshold}`;
  const subject = `${alert.account} ${alert.alertKind}${subjectSuffix} @${alert.blockNumber}`;
  let detail: string;
  if (alert.alertKind === 'ladder') {
    detail = `health ${alert.healthFactor}${alert.previousHealthFactor === undefined ? '' : ` from ${alert.previousHealthFactor}`}`;
  } else if (alert.alertKind === 'speed') {
    detail = `${alert.healthChangePerHour ?? ''}/h ${alert.healthChangePerMinute ?? ''}/min health ${alert.healthFactor}`;
  } else if (alert.alertKind === 'dive_start') {
    detail = `flat to ${alert.healthChangePerHour ?? ''}/h health ${alert.healthFactor}`;
  } else if (alert.alertKind === 'noise_dive') {
    detail = `measured drop ${alert.diveDropRawPerHour ?? ''} raw/h above 3x own noise ${alert.diveNoiseRawPerHour ?? ''} raw/h health ${alert.healthFactor}`;
  } else {
    detail = `${alert.previousSpeedPerHour ?? ''}/h to ${alert.healthChangePerHour ?? ''}/h health ${alert.healthFactor}`;
  }
  return { kind: 'health_warning', subject, detail, health: alert };
}

/**
 * Applies one read to the persisted state and returns alerts. The first read is
 * a baseline: it records health and consumed steps, but fires no crossing and
 * no speed alert. A failed or malformed account read changes nothing for that
 * account and emits no alert.
 */
export function processWatchNearRead(input: ProcessWatchNearInput): ProcessWatchNearResult {
  const readAtRaw = input.read.readAt;
  const readAtMs = typeof readAtRaw === 'string' ? Date.parse(readAtRaw) : Number.NaN;
  if (!Number.isFinite(readAtMs)) throw new Error('watch-near read has no valid ISO readAt time; refusing to guess');
  const readAtIso = new Date(readAtMs).toISOString();
  const readAtLa = laTime(readAtMs);
  const block = String(input.read.block ?? '');
  const chainId = input.read.chain?.id ?? input.watchNear.chain?.id ?? 1;
  const pool = String(input.read.pool ?? input.watchNear.pool ?? '').toLowerCase();
  const previous = input.previous ?? null;
  const state: WatchNearAlertsState =
    previous?.schema === WATCH_NEAR_ALERTS_SCHEMA
      ? {
          schema: WATCH_NEAR_ALERTS_SCHEMA,
          updatedAt: readAtIso,
          readAt: readAtIso,
          readAtAmericaLosAngeles: readAtLa,
          block,
          accounts: { ...previous.accounts },
        }
      : emptyState(readAtIso, readAtLa, block);
  const alerts: WatchNearAlertPayload[] = [];
  const failed: string[] = [];
  const byAddress = new Map<string, WatchNearReading>();
  for (const row of input.read.accounts ?? []) {
    if (row !== null && typeof row === 'object' && typeof row.address === 'string') {
      byAddress.set(row.address.toLowerCase(), row);
    }
  }

  let readCount = 0;
  for (const inputAccount of input.watchNear.accounts) {
    const account = inputAccount.address.toLowerCase();
    const row = byAddress.get(account);
    if (row === undefined || row.ok === false || !isHealthRawText(row.healthRaw)) {
      failed.push(account);
      continue;
    }
    const raw = BigInt(row.healthRaw);
    const rowReadAtRaw = typeof row.readAt === 'string' && row.readAt !== '' ? row.readAt : readAtRaw;
    const rowMs = typeof rowReadAtRaw === 'string' ? Date.parse(rowReadAtRaw) : Number.NaN;
    if (!Number.isFinite(rowMs)) {
      failed.push(account);
      continue;
    }
    const prior = previous?.accounts[account];
    const priorRaw = prior !== undefined && isHealthRawText(prior.healthRaw) ? BigInt(prior.healthRaw) : undefined;
    const healthFactor = formatScaled(raw, WATCH_NEAR_HEALTH_DECIMALS);
    const debtUsd = typeof row.debtUsd === 'string' ? row.debtUsd : (prior?.debtUsd ?? '');
    const blockNumber = Number.parseInt(String(row.block ?? block), 10);
    const rowLa = laTime(rowMs);
    const firedSet = new Set(prior?.firedSteps ?? []);
    const crossed: string[] = [];
    if (priorRaw !== undefined) {
      for (const step of NEAR_HEALTH_LADDER) {
        const stepRaw = scaleThreshold(step, WATCH_NEAR_HEALTH_DECIMALS);
        if (priorRaw > stepRaw && raw <= stepRaw && !firedSet.has(step)) crossed.push(step);
      }
    }
    const nextFired = NEAR_HEALTH_LADDER.filter(
      (step) => raw <= scaleThreshold(step, WATCH_NEAR_HEALTH_DECIMALS),
    );

    let speedPerHourRaw: bigint | null = null;
    let speedPerMinuteRaw: bigint | null = null;
    if (prior !== undefined && priorRaw !== undefined) {
      const priorMs = Date.parse(prior.readAt);
      if (Number.isFinite(priorMs) && rowMs > priorMs) {
        const elapsedMs = BigInt(rowMs - priorMs);
        const deltaRaw = raw - priorRaw;
        speedPerHourRaw = (deltaRaw * HOUR_MS) / elapsedMs;
        speedPerMinuteRaw = (deltaRaw * MINUTE_MS) / elapsedMs;
      }
    }
    const speedPerHour = speedPerHourRaw === null ? null : formatScaled(speedPerHourRaw, WATCH_NEAR_HEALTH_DECIMALS);
    const speedPerMinute =
      speedPerMinuteRaw === null ? null : formatScaled(speedPerMinuteRaw, WATCH_NEAR_HEALTH_DECIMALS);
    const priorSamples: HealthSample[] =
      prior?.samples !== undefined
        ? prior.samples
        : prior !== undefined && priorRaw !== undefined && Number.isFinite(Date.parse(prior.readAt))
          ? [{ healthRaw: prior.healthRaw, atMs: Date.parse(prior.readAt) }]
          : [];
    const samples = appendHealthSample(priorSamples, { healthRaw: raw, atMs: rowMs });
    const diveNoise = evaluateDiveNoise(samples);
    const common = {
      event: 'health_warning' as const,
      receiver: WATCH_NEAR_RECEIVER,
      account,
      chainId,
      pool,
      healthFactor,
      healthFactorRaw: raw.toString(),
      healthDecimals: WATCH_NEAR_HEALTH_DECIMALS,
      debtUsd,
      ...(prior === undefined || priorRaw === undefined
        ? {}
        : {
            previousHealthFactor: formatScaled(priorRaw, WATCH_NEAR_HEALTH_DECIMALS),
            previousHealthFactorRaw: priorRaw.toString(),
            previousBlockNumber: Number.parseInt(prior.block, 10),
          }),
      blockNumber,
      readAt: rowLa,
      time: rowLa,
      timeZone: HEALTH_TIME_ZONE,
    };
    for (const threshold of crossed) {
      alerts.push({
        ...common,
        alertKind: 'ladder',
        threshold,
        thresholdRaw: scaleThreshold(threshold, WATCH_NEAR_HEALTH_DECIMALS).toString(),
      });
    }
    if (speedPerHourRaw !== null && speedPerHourRaw < 0n && speedPerHour !== null && speedPerMinute !== null) {
      const speedFields = {
        healthChangePerHour: speedPerHour,
        healthChangePerMinute: speedPerMinute,
      };
      alerts.push({ ...common, alertKind: 'speed', ...speedFields });
      const wasDiving = prior?.diving === true;
      if (!wasDiving) {
        alerts.push({ ...common, alertKind: 'dive_start', ...speedFields });
      } else if (prior?.speedPerHourRaw !== null && prior?.speedPerHourRaw !== undefined) {
        const priorSpeedRaw = BigInt(prior.speedPerHourRaw);
        if (speedPerHourRaw < priorSpeedRaw) {
          alerts.push({
            ...common,
            alertKind: 'faster_dive',
            ...speedFields,
            ...(prior.speedPerHour === null ? {} : { previousSpeedPerHour: prior.speedPerHour }),
          });
        }
      }
    }

    if (diveNoise.diving && prior?.noiseDiving !== true) {
      const speedFields = {
        healthChangePerHour: speedPerHour ?? formatScaled(diveNoise.currentSlopeRawPerHour ?? 0n, WATCH_NEAR_HEALTH_DECIMALS),
        healthChangePerMinute:
          speedPerMinute ?? formatScaled((diveNoise.currentSlopeRawPerHour ?? 0n) / 60n, WATCH_NEAR_HEALTH_DECIMALS),
      };
      alerts.push({
        ...common,
        alertKind: 'noise_dive',
        ...speedFields,
        diveDropRawPerHour: diveNoise.dropRateRawPerHour.toString(),
        ...(diveNoise.noiseRawPerHour === null ? {} : { diveNoiseRawPerHour: diveNoise.noiseRawPerHour.toString() }),
        ...(diveNoise.thresholdRawPerHour === null ? {} : { diveThresholdRawPerHour: diveNoise.thresholdRawPerHour.toString() }),
      });
    }

    const diving = speedPerHourRaw === null ? (prior?.diving ?? false) : speedPerHourRaw < 0n;
    const keptPriorSpeed = speedPerHourRaw === null && prior !== undefined;
    state.accounts[account] = {
      account,
      healthRaw: raw.toString(),
      healthFactor,
      debtUsd,
      block: String(row.block ?? block),
      readAt: new Date(rowMs).toISOString(),
      readAtAmericaLosAngeles: rowLa,
      speedPerHour: speedPerHour ?? (keptPriorSpeed ? prior.speedPerHour : null),
      speedPerHourRaw: speedPerHourRaw === null ? (keptPriorSpeed ? prior.speedPerHourRaw : null) : speedPerHourRaw.toString(),
      speedPerMinute: speedPerMinute ?? (keptPriorSpeed ? prior.speedPerMinute : null),
      speedPerMinuteRaw:
        speedPerMinuteRaw === null ? (keptPriorSpeed ? prior.speedPerMinuteRaw : null) : speedPerMinuteRaw.toString(),
      diving,
      noiseDiving: diveNoise.diving,
      samples,
      firedSteps: nextFired,
    };
    readCount += 1;
  }

  return {
    state,
    alerts,
    failed,
    stats: { accounts: input.watchNear.accounts.length, read: readCount, failed: failed.length, alerts: alerts.length },
  };
}

/** Rejects phone and chat destinations; only the relay `/keeper` route is accepted. */
export function assertExecutorDestination(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('watch-near alert destination is not a valid URL');
  }
  if (parsed.protocol !== 'https:') throw new Error('watch-near alert destination must use https');
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'ntfy.sh' ||
    host.endsWith('.ntfy.sh') ||
    host === 'api.telegram.org' ||
    host.endsWith('.telegram.org') ||
    host === 'discord.com' ||
    host.endsWith('.discord.com') ||
    host.endsWith('.discordapp.com')
  ) {
    throw new Error(`watch-near alert destination ${host} is a phone or chat destination, not the executor route`);
  }
  const path = parsed.pathname.replace(/\/+$/, '');
  if (path !== '/keeper') {
    throw new Error(`watch-near alert destination path must be the relay /keeper route, got ${parsed.pathname}`);
  }
  return parsed.toString();
}

/**
 * Executor delivery config. It reads only the executor URL and token variables
 * (falling back to the existing relay token name); it never reads ALERT_* or
 * ntfy/Telegram phone variables.
 */
export function executorWebhookConfigFromEnv(env: NodeJS.ProcessEnv = process.env): WebhookConfig {
  const rawUrl = env.EXECUTOR_WEBHOOK_URL?.trim();
  const url = assertExecutorDestination(rawUrl === undefined || rawUrl === '' ? RELAY_KEEPER_URL : rawUrl);
  const token =
    env.RELAY_KEEPER_TOKEN?.trim() ||
    env.EXECUTOR_WEBHOOK_TOKEN?.trim() ||
    env.KEEPER_WEBHOOK_TOKEN?.trim() ||
    undefined;
  const maxPerHour = Number.parseInt(env.WATCH_NEAR_WEBHOOK_MAX_PER_HOUR ?? '', 10);
  const dedupeMs = Number.parseInt(env.WATCH_NEAR_WEBHOOK_DEDUPE_MS ?? '', 10);
  const timeoutMs = Number.parseInt(env.WATCH_NEAR_WEBHOOK_TIMEOUT_MS ?? '', 10);
  return {
    url,
    ...(token === undefined || token === '' ? {} : { token }),
    maxPerHour: Number.isFinite(maxPerHour) && maxPerHour > 0 ? maxPerHour : 10_000,
    dedupeMs: Number.isFinite(dedupeMs) && dedupeMs >= 0 ? dedupeMs : 600_000,
    timeoutMs: Number.isFinite(timeoutMs) && timeoutMs >= 100 ? timeoutMs : 2_500,
  };
}

export function createExecutorWebhook(
  config: WebhookConfig = executorWebhookConfigFromEnv(),
  deps: WebhookDeps = {},
): KeeperWebhook {
  if (config.url !== undefined) assertExecutorDestination(config.url);
  return createKeeperWebhook(
    {
      ...config,
      maxPerHour: config.maxPerHour ?? 10_000,
    },
    deps,
  );
}

/** Sends generated alerts one by one to the executor relay route, never a phone target. */
export async function deliverWatchNearAlerts(
  alerts: readonly WatchNearAlertPayload[],
  config: WebhookConfig = executorWebhookConfigFromEnv(),
  deps: WebhookDeps = {},
): Promise<WebhookResult[]> {
  const webhook = createExecutorWebhook(config, deps);
  const out: WebhookResult[] = [];
  for (const alert of alerts) out.push(await webhook.send(eventFor(alert)));
  return out;
}

/** Serializes state for `state/watch-near/alerts-state.json`. */
export function serializeWatchNearAlertsState(state: WatchNearAlertsState): string {
  return `${JSON.stringify(state, null, 2)}\n`;
}

/** Reads persisted state; malformed JSON or wrong schema is an error, not an empty state. */
export function parseWatchNearAlertsState(text: string): WatchNearAlertsState {
  const parsed = JSON.parse(text) as Partial<WatchNearAlertsState> | null;
  if (parsed === null || typeof parsed !== 'object' || parsed.schema !== WATCH_NEAR_ALERTS_SCHEMA) {
    throw new Error(`watch-near alerts state must have schema ${WATCH_NEAR_ALERTS_SCHEMA}`);
  }
  if (parsed.accounts === null || typeof parsed.accounts !== 'object' || Array.isArray(parsed.accounts)) {
    throw new Error('watch-near alerts state has no accounts map');
  }
  return parsed as WatchNearAlertsState;
}
