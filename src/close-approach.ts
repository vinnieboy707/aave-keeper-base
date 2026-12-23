/**
 * Close-approach health webhook ladder for watched mainnet Aave accounts.
 *
 * Chenzo gets one webhook for each ladder step a watched account crosses
 * downward. Two laws shape this module:
 *
 * 1. **Exact 18-decimal bigint only.** Every health value is the raw uint256
 *    `healthFactor` word returned by Aave V3 `getUserAccountData`, which is
 *    scaled by 1e18. It is compared with bigint threshold words and formatted
 *    with `formatScaled`; no float or rounding formatter is used for a health
 *    comparison or a health string. Debt is the raw uint256
 *    `totalDebtBase` word scaled by 1e8 (Aave base currency USD).
 * 2. **One alert per crossing, loud delivery.** A step fires once when health
 *    at or below the step is seen while the step is armed. It re-arms only
 *    after health rises strictly above the step by `CLOSE_APPROACH_RESET_MARGIN`
 *    (`0.0001`, raw `100000000000000`). A fast drop fires every step crossed,
 *    in descending order. Delivery goes to Chenzo's phone webhook (the keeper
 *    `KEEPER_WEBHOOK_URL` / `KEEPER_WEBHOOK_TOKEN` pair), never the executor.
 *    Each failed send is logged at error level and retried; a final failure is
 *    logged and returned in the summary, never swallowed.
 */
import { HEALTH_TIME_ZONE, formatLosAngelesTime, formatScaled, scaleThreshold } from './health-exact.js';
import { log as keeperLog, redactSecrets } from './logger.js';
import {
  webhookConfigFromEnv,
  type KeeperEvent,
  type KeeperWebhook,
  type WebhookConfig,
  type WebhookResult,
} from './webhook.js';

export const CLOSE_APPROACH_SCHEMA = 'close-approach/v1' as const;
export const CLOSE_APPROACH_HEALTH_DECIMALS = 18;
export const CLOSE_APPROACH_DEBT_DECIMALS = 8;
export const CLOSE_APPROACH_CHAIN_ID = 1;
export const CLOSE_APPROACH_POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2';
export const CLOSE_APPROACH_RECEIVER = 'chenzo' as const;
export const CLOSE_APPROACH_RESET_MARGIN = '0.0001';
export const CLOSE_APPROACH_RESET_MARGIN_RAW = scaleThreshold(CLOSE_APPROACH_RESET_MARGIN, CLOSE_APPROACH_HEALTH_DECIMALS);
export const CLOSE_APPROACH_MAX_ATTEMPTS = 3;
export const CLOSE_APPROACH_RETRY_DELAY_MS = 250;

/**
 * The exact threshold values, highest first. The first six are the hand-picked
 * steps; after `1.0001` the ladder steps by `0.00001` down to `1.0000`.
 */
export const CLOSE_APPROACH_THRESHOLDS = [
  '1.01',
  '1.005',
  '1.002',
  '1.001',
  '1.0005',
  '1.0001',
  '1.00009',
  '1.00008',
  '1.00007',
  '1.00006',
  '1.00005',
  '1.00004',
  '1.00003',
  '1.00002',
  '1.00001',
  '1.0000',
] as const;

export type CloseApproachThreshold = (typeof CLOSE_APPROACH_THRESHOLDS)[number];

/** The threshold words as bigint at 18 decimals, in the same descending order. */
export const CLOSE_APPROACH_THRESHOLD_RAWS: readonly bigint[] = CLOSE_APPROACH_THRESHOLDS.map((threshold) =>
  scaleThreshold(threshold, CLOSE_APPROACH_HEALTH_DECIMALS),
);

export interface CloseApproachReading {
  /** Watched account address. Only registered accounts can fire. */
  account: string;
  /** Raw uint256 `healthFactor` from `getUserAccountData`, 18 decimals. */
  healthFactorRaw: bigint;
  /** Raw uint256 `totalDebtBase` from `getUserAccountData`, 8 decimals USD. */
  debtBase: bigint;
  /** Block of the `getUserAccountData` read. */
  blockNumber: number;
  /** Time of the read, in milliseconds since the epoch or a Date. */
  readAt?: Date | number;
  chainId?: number;
  pool?: string;
}

export interface CloseApproachPayload {
  event: 'health_warning';
  receiver: typeof CLOSE_APPROACH_RECEIVER;
  alertKind: 'close_approach';
  schema: typeof CLOSE_APPROACH_SCHEMA;
  account: string;
  chainId: number;
  pool: string;
  /** Health factor as 18 exact decimal digits, for example `1.000100000000000000`. */
  healthFactor: string;
  /** The same health factor as its raw uint256 word at 18 decimals. */
  healthFactorRaw: string;
  healthDecimals: number;
  /** Total debt in Aave base currency (USD) as its raw 8-decimal word. */
  debtBase: string;
  /** Total debt in USD with all 8 base-currency decimals. */
  debtUsd: string;
  debtDecimals: number;
  /** The exact threshold crossed, one of CLOSE_APPROACH_THRESHOLDS. */
  threshold: string;
  thresholdRaw: string;
  /** The recovery margin needed to re-arm the step, exact strings and raw word. */
  resetMargin: string;
  resetMarginRaw: string;
  blockNumber: number;
  /** Read time in California (America/Los_Angeles). */
  readAt: string;
  /** Same instant in UTC ISO form. */
  readAtUtc: string;
  time: string;
  timeZone: string;
}

function normalizeAccount(account: string): string {
  const key = account.trim().toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(key)) throw new Error(`close-approach account is not an address: ${account}`);
  return key;
}

function readTimeMs(readAt: Date | number | undefined): number {
  if (readAt === undefined) return Date.now();
  const ms = readAt instanceof Date ? readAt.getTime() : readAt;
  if (!Number.isFinite(ms)) throw new Error('close-approach read time is not a valid time');
  return ms;
}

function buildPayload(
  reading: CloseApproachReading,
  threshold: string,
  thresholdRaw: bigint,
  account: string,
  ms: number,
): CloseApproachPayload {
  const losAngeles = formatLosAngelesTime(ms);
  return {
    event: 'health_warning',
    receiver: CLOSE_APPROACH_RECEIVER,
    alertKind: 'close_approach',
    schema: CLOSE_APPROACH_SCHEMA,
    account,
    chainId: reading.chainId ?? CLOSE_APPROACH_CHAIN_ID,
    pool: (reading.pool ?? CLOSE_APPROACH_POOL).toLowerCase(),
    healthFactor: formatScaled(reading.healthFactorRaw, CLOSE_APPROACH_HEALTH_DECIMALS),
    healthFactorRaw: reading.healthFactorRaw.toString(),
    healthDecimals: CLOSE_APPROACH_HEALTH_DECIMALS,
    debtBase: reading.debtBase.toString(),
    debtUsd: formatScaled(reading.debtBase, CLOSE_APPROACH_DEBT_DECIMALS),
    debtDecimals: CLOSE_APPROACH_DEBT_DECIMALS,
    threshold,
    thresholdRaw: thresholdRaw.toString(),
    resetMargin: CLOSE_APPROACH_RESET_MARGIN,
    resetMarginRaw: CLOSE_APPROACH_RESET_MARGIN_RAW.toString(),
    blockNumber: reading.blockNumber,
    readAt: losAngeles,
    readAtUtc: new Date(ms).toISOString(),
    time: losAngeles,
    timeZone: HEALTH_TIME_ZONE,
  };
}

export interface CloseApproachAccountState {
  account: string;
  fired: string[];
}

interface AccountFlags {
  account: string;
  fired: Map<CloseApproachThreshold, boolean>;
}

/**
 * Per-account, per-threshold crossing guard.
 *
 * A threshold starts armed. When a registered account is observed at or below
 * an armed threshold, that threshold fires and becomes fired. While fired it is
 * silent. It becomes armed again only after an observation strictly above the
 * threshold plus `CLOSE_APPROACH_RESET_MARGIN`; a bounce back above the
 * threshold alone does not re-arm it. Unregistered accounts and zero-debt
 * readings never fire.
 */
export class CloseApproachGuard {
  private readonly watched = new Map<string, AccountFlags>();

  constructor(accounts: readonly string[] = []) {
    for (const account of accounts) this.register(account);
  }

  /** Registers one watched account with every ladder step armed. */
  register(account: string): void {
    const key = normalizeAccount(account);
    if (this.watched.has(key)) return;
    this.watched.set(key, {
      account: key,
      fired: new Map(CLOSE_APPROACH_THRESHOLDS.map((threshold) => [threshold, false])),
    });
  }

  get entryCount(): number {
    return this.watched.size;
  }

  get accounts(): string[] {
    return [...this.watched.keys()];
  }

  has(account: string): boolean {
    return this.watched.has(account.trim().toLowerCase());
  }

  /** Re-arms every step for one account; used when its debt is fully repaid. */
  reset(account: string): void {
    const flags = this.watched.get(account.trim().toLowerCase());
    if (flags === undefined) return;
    for (const threshold of CLOSE_APPROACH_THRESHOLDS) flags.fired.set(threshold, false);
  }

  /** The steps currently fired for one account, highest first. */
  firedSteps(account: string): string[] {
    const flags = this.watched.get(account.trim().toLowerCase());
    if (flags === undefined) return [];
    return CLOSE_APPROACH_THRESHOLDS.filter((threshold) => flags.fired.get(threshold) === true);
  }

  /**
   * Applies one exact raw reading. Returns one payload per newly crossed step,
   * in descending threshold order. A fast drop returns every step it crossed;
   * no crossed step is skipped.
   */
  observe(reading: CloseApproachReading): CloseApproachPayload[] {
    const account = normalizeAccount(reading.account);
    const flags = this.watched.get(account);
    if (flags === undefined) return [];
    if (reading.debtBase <= 0n) {
      this.reset(account);
      return [];
    }
    if (reading.healthFactorRaw < 0n) throw new Error('close-approach health factor cannot be negative');
    if (!Number.isInteger(reading.blockNumber) || reading.blockNumber < 0) {
      throw new Error(`close-approach block number is not a valid block: ${String(reading.blockNumber)}`);
    }
    const ms = readTimeMs(reading.readAt);
    const out: CloseApproachPayload[] = [];
    for (let index = 0; index < CLOSE_APPROACH_THRESHOLDS.length; index += 1) {
      const threshold = CLOSE_APPROACH_THRESHOLDS[index];
      const thresholdRaw = CLOSE_APPROACH_THRESHOLD_RAWS[index];
      if (threshold === undefined || thresholdRaw === undefined) continue;
      const fired = flags.fired.get(threshold) === true;
      if (fired) {
        if (reading.healthFactorRaw > thresholdRaw + CLOSE_APPROACH_RESET_MARGIN_RAW) {
          flags.fired.set(threshold, false);
        }
        continue;
      }
      if (reading.healthFactorRaw <= thresholdRaw) {
        flags.fired.set(threshold, true);
        out.push(buildPayload(reading, threshold, thresholdRaw, account, ms));
      }
    }
    return out;
  }
}

/** The keeper event for one close-approach payload; report-only, never an action. */
export function closeApproachEventFor(payload: CloseApproachPayload): KeeperEvent {
  return {
    kind: 'health_warning',
    subject: `${payload.account} close ${payload.threshold} block ${payload.blockNumber}`,
    detail: `health ${payload.healthFactor} debt ${payload.debtUsd} threshold ${payload.threshold} ${payload.time}`,
    health: payload,
  };
}

/**
 * Chenzo's phone webhook configuration: the keeper pair only. The executor
 * webhook variables are never read.
 */
export function closeApproachWebhookConfigFromEnv(env: NodeJS.ProcessEnv = process.env): WebhookConfig {
  return webhookConfigFromEnv(env);
}

export interface CloseApproachDeliveryOptions {
  maxAttempts?: number;
  retryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  log?: { warn: (message: string, meta?: Record<string, unknown>) => void; error: (message: string, meta?: Record<string, unknown>) => void };
}

export interface CloseApproachDeliveryResult {
  payload: CloseApproachPayload;
  sent: boolean;
  attempts: number;
  code: WebhookResult['code'];
  detail: string;
}

export interface CloseApproachDeliverySummary {
  total: number;
  sent: number;
  failed: number;
  deliveries: CloseApproachDeliveryResult[];
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Sends one webhook per payload to Chenzo's phone webhook. A failed send is
 * logged at error level and retried up to `maxAttempts` times with
 * `retryDelayMs` between tries. A send that still fails is logged again in the
 * final summary and counted in `failed`; it is never treated as sent.
 */
export async function deliverCloseApproachAlerts(
  payloads: readonly CloseApproachPayload[],
  webhook: KeeperWebhook,
  options: CloseApproachDeliveryOptions = {},
): Promise<CloseApproachDeliverySummary> {
  const maxAttempts = options.maxAttempts ?? CLOSE_APPROACH_MAX_ATTEMPTS;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) throw new Error('close-approach maxAttempts must be a positive integer');
  const retryDelayMs = options.retryDelayMs ?? CLOSE_APPROACH_RETRY_DELAY_MS;
  if (!Number.isFinite(retryDelayMs) || retryDelayMs < 0) throw new Error('close-approach retryDelayMs must be a finite number at or above zero');
  const sleep = options.sleep ?? defaultSleep;
  const log = options.log ?? keeperLog;
  const deliveries: CloseApproachDeliveryResult[] = [];
  let sent = 0;
  let failed = 0;
  for (const payload of payloads) {
    let last: WebhookResult = {
      sent: false,
      code: 'delivery_failed',
      detail: 'the close-approach webhook was not called',
    };
    let attempts = 0;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      attempts = attempt;
      let result: WebhookResult;
      try {
        result = await webhook.send(closeApproachEventFor(payload));
      } catch (error) {
        const reason = redactSecrets(error instanceof Error ? error.message : String(error));
        log.error(
          `close-approach webhook FAILED in send for ${payload.account} threshold ${payload.threshold} block ${payload.blockNumber} ` +
            `(attempt ${attempt}/${maxAttempts}): ${reason}`,
        );
        result = { sent: false, code: 'delivery_failed', detail: reason };
      }
      last = result;
      if (result.sent) break;
      log.error(
        `close-approach webhook FAILED for ${payload.account} threshold ${payload.threshold} block ${payload.blockNumber} ` +
          `(attempt ${attempt}/${maxAttempts}): ${result.code} ${redactSecrets(result.detail)}`,
      );
      if (attempt < maxAttempts) await sleep(retryDelayMs);
    }
    if (last.sent) sent += 1;
    else failed += 1;
    deliveries.push({
      payload,
      sent: last.sent,
      attempts,
      code: last.code,
      detail: last.detail,
    });
  }
  if (failed > 0) {
    log.error(
      `close-approach webhook FAILED: ${failed}/${payloads.length} alert(s) were not delivered after ${maxAttempts} attempt(s)`,
    );
  }
  return { total: payloads.length, sent, failed, deliveries };
}
