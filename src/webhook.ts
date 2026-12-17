/**
 * The keeper's outbound webhook: one JSON event to the relay, one short phone
 * message out of it.
 *
 * Four laws, and each one is a test in `tests/webhook.test.ts`:
 *
 * 1. **Report only.** This module holds no key, imports no signer and has no
 *    transaction call. An event that carries an action field (`send`, `sign`,
 *    `calldata`, `privateKey`, ...) is refused by name and nothing is sent, so a
 *    webhook can never become a second way to move money.
 * 2. **Never silent.** A refused configuration, a rate-limited event, a duplicate
 *    and a failed delivery all come back in the result *and* go to the keeper log
 *    at `warn` or `error` level. There is no empty `catch` in this file.
 * 3. **Never blocking.** One send has a short timeout (`2_500 ms` by default) and
 *    `send` returns a result instead of throwing. `notifyKeeper` is the
 *    fire-and-forget form the loop uses: it returns `void` at once and reports a
 *    failure in the log, so a slow or down relay cannot hold up a trade.
 * 4. **No flood.** A repeat of the same event inside the dedupe window is dropped,
 *    and no more than `maxPerHour` events leave this host in one hour.
 *
 * The phone text is built here, not on the relay, so there is one definition of
 * what Chenzo reads. The relay validates the token, applies its own flood limit
 * and pushes the text unchanged.
 */
import { redactSecrets, log as keeperLog } from './logger.js';

/** The events worth a phone message. Nothing else leaves this host. */
export const KEEPER_EVENT_KINDS = [
  'liquidation_found',
  'optimal_range',
  'health_warning',
  'liquidation_sent',
  'send_refused',
  'revert',
  'gas_problem',
  'balance_problem',
  'health_read_failed',
  'keeper_down',
  'keeper_restart',
] as const;

export type KeeperEventKind = (typeof KEEPER_EVENT_KINDS)[number];

/**
 * Fields that ask the receiver to act. The webhook reports, so the presence of
 * any of these is a refusal, not something to strip and send anyway: a caller
 * that meant "move money" must fail loudly.
 */
const ACTION_FIELDS: readonly string[] = [
  'action',
  'send',
  'sign',
  'signed',
  'signer',
  'calldata',
  'tx',
  'transaction',
  'rawtransaction',
  'privatekey',
  'private_key',
  'mnemonic',
  'secret',
  'allowance',
  'approve',
];

export interface KeeperEvent {
  kind: KeeperEventKind;
  /** The one fact that triggered it: an address, a code, a number with its unit. */
  subject?: string;
  /** A short extra fact. Never a key and never a whole log line. */
  detail?: string;
}

export interface WebhookConfig {
  /** The relay route, for example `https://honeycomb-relay.chronos707.workers.dev/keeper`. */
  url?: string;
  /** The relay token. Sent as `Authorization: Bearer <token>`; never logged. */
  token?: string;
  timeoutMs?: number;
  dedupeMs?: number;
  maxPerHour?: number;
}

/** A named reason, so a log line says why and not just "failed". */
export type WebhookCode =
  | 'sent'
  | 'not_an_event'
  | 'unknown_kind'
  | 'action_refused'
  | 'unconfigured'
  | 'half_configured'
  | 'duplicate'
  | 'rate_limited'
  | 'delivery_failed'
  | 'timeout';

export interface WebhookResult {
  sent: boolean;
  code: WebhookCode;
  /** One line for the keeper log. Holds no token: the token is never in it. */
  detail: string;
}

const DEFAULT_TIMEOUT_MS = 2_500;
const DEFAULT_DEDUPE_MS = 600_000;
const DEFAULT_MAX_PER_HOUR = 20;
/** A phone message is one short line. Longer text is cut, not rejected. */
export const MAX_MESSAGE = 300;

const LABELS: Record<KeeperEventKind, string> = {
  liquidation_found: 'liquidation found',
  optimal_range: 'optimal range',
  health_warning: 'health warning',
  liquidation_sent: 'liquidation SENT',
  send_refused: 'send REFUSED',
  revert: 'REVERT',
  gas_problem: 'gas problem',
  balance_problem: 'balance problem',
  health_read_failed: 'health read FAILED',
  keeper_down: 'keeper DOWN',
  keeper_restart: 'keeper restarted',
};

/** A loud warning when the phone webhook is unconfigured; it never blocks a send. */
export function missingWebhookWarning(config: WebhookConfig): string | undefined {
  if (config.url !== undefined && config.token !== undefined) return undefined;
  return 'KEEPER_WEBHOOK_URL or KEEPER_WEBHOOK_TOKEN is missing — alerts will not reach the phone';
}

export function webhookConfigFromEnv(env: NodeJS.ProcessEnv = process.env): WebhookConfig {
  const url = env.KEEPER_WEBHOOK_URL?.trim();
  const token = env.KEEPER_WEBHOOK_TOKEN?.trim();
  const hasUrl = url !== undefined && url !== '';
  const hasToken = token !== undefined && token !== '';
  if (hasUrl !== hasToken) {
    throw new Error(
      'KEEPER_WEBHOOK_URL and KEEPER_WEBHOOK_TOKEN must be set together; refusing to run with a half-configured webhook',
    );
  }
  return {
    url: hasUrl ? url : undefined,
    token: hasToken ? token : undefined,
    timeoutMs: numberFrom(env.KEEPER_WEBHOOK_TIMEOUT_MS, DEFAULT_TIMEOUT_MS, 100, 30_000),
    dedupeMs: numberFrom(env.KEEPER_WEBHOOK_DEDUPE_MS, DEFAULT_DEDUPE_MS, 0, 86_400_000),
    maxPerHour: numberFrom(env.KEEPER_WEBHOOK_MAX_PER_HOUR, DEFAULT_MAX_PER_HOUR, 1, 1_000),
  };
}

function numberFrom(raw: string | undefined, fallback: number, minimum: number, maximum: number): number {
  const value = Number(raw?.trim() ?? '');
  if (raw === undefined || raw.trim() === '' || !Number.isFinite(value)) return fallback;
  return Math.min(Math.max(Math.round(value), minimum), maximum);
}

function isKeeperEventKind(value: unknown): value is KeeperEventKind {
  return typeof value === 'string' && (KEEPER_EVENT_KINDS as readonly string[]).includes(value);
}

/**
 * The phone line. One line, always: a newline inside a phone notification is a
 * second glance, and a trade keeper's alert must be one glance.
 */
export function buildKeeperMessage(event: KeeperEvent): string {
  const label = LABELS[event.kind];
  const subject = redactSecrets(String(event.subject ?? '').trim().replace(/\s+/g, ' ')).slice(0, 120);
  const detail = redactSecrets(String(event.detail ?? '').trim().replace(/\s+/g, ' ')).slice(0, 120);
  const parts = [subject, detail === '' ? '' : `(${detail})`].filter((part) => part !== '');
  const head = `[KEEPER] ${label}`;
  const line = parts.length === 0 ? head : `${head}: ${parts.join(' ')}`;
  return line.slice(0, MAX_MESSAGE);
}

export type HealthBand = 'hot' | 'arm';

export interface HealthWarning {
  band: HealthBand;
  threshold: number;
  healthFactor: number;
  /** Known debt in USD at warning time, when the read supplied it. */
  debtUsd?: number;
  /** Prediction tier for the account, when a prediction was loaded. */
  tier?: 'critical' | 'high' | 'medium' | 'low';
  /** Prediction risk score 0-100, when a prediction was loaded. */
  riskScore?: number;
}

/**
 * Per-account, per-band state for early health warnings.
 *
 * A band fires once when an account drops below it, stays quiet on later reads,
 * and is reset as soon as the health rises back to or above that band.
 */
export class HealthWarningGuard {
  private readonly active = new Map<string, Record<HealthBand, boolean>>();

  observe(
    user: string,
    healthFactor: number,
    thresholds: Record<HealthBand, number>,
    debtUsd?: number,
    prediction?: { tier?: HealthWarning['tier']; riskScore?: number },
  ): HealthWarning[] {
    const key = user.toLowerCase();
    const state = this.active.get(key) ?? { hot: false, arm: false };
    const out: HealthWarning[] = [];
    for (const band of ['hot', 'arm'] as const) {
      const threshold = thresholds[band];
      if (healthFactor < threshold) {
        if (!state[band]) {
          state[band] = true;
          const warning: HealthWarning = { band, threshold, healthFactor };
          if (typeof debtUsd === 'number' && Number.isFinite(debtUsd)) warning.debtUsd = debtUsd;
          if (prediction?.tier !== undefined) warning.tier = prediction.tier;
          if (prediction?.riskScore !== undefined && Number.isFinite(prediction.riskScore)) {
            warning.riskScore = prediction.riskScore;
          }
          out.push(warning);
        }
      } else {
        state[band] = false;
      }
    }
    if (state.hot || state.arm) this.active.set(key, state);
    else this.active.delete(key);
    return out;
  }
}

/** The address, band and health carried by a health_warning event. */
export function healthWarningFields(user: string, warning: HealthWarning): { subject: string; detail: string } {
  const health = warning.healthFactor.toFixed(10);
  const gapBps = Math.abs(Number(health) - 1) * 10_000;
  let detail = `health ${health}, gap to 1.00 ${gapBps.toFixed(2)} bps below ${warning.threshold.toFixed(2)}`;
  if (typeof warning.debtUsd === 'number' && Number.isFinite(warning.debtUsd)) {
    detail += `, debt $${warning.debtUsd.toFixed(2)}, gross 5% bonus $${(warning.debtUsd * 0.05).toFixed(2)}`;
  }
  if (warning.tier !== undefined) detail += `, tier ${warning.tier}`;
  if (typeof warning.riskScore === 'number' && Number.isFinite(warning.riskScore)) {
    detail += `, risk score ${warning.riskScore.toFixed(2)}`;
  }
  return {
    subject: `${user} ${warning.band} band`,
    detail,
  };
}

/** The dedupe and flood key: the event and the fact it is about. */
function dedupeKey(event: KeeperEvent): string {
  const subject = String(event.subject ?? '').trim().toLowerCase().slice(0, 80);
  return `${event.kind}|${subject}`;
}

/** The fields of a raw object that ask for an action, in the caller's spelling. */
function actionFieldsOf(raw: Record<string, unknown>): string[] {
  const found: string[] = [];
  for (const name of Object.keys(raw)) {
    const key = name.toLowerCase().replace(/[_-]/g, '');
    if (ACTION_FIELDS.some((field) => field.replace(/[_-]/g, '') === key)) found.push(name);
  }
  return found;
}

/**
 * Reads one raw value as an event, refusing rather than guessing. The typed
 * entry point still passes through here, because a caller in JavaScript can hand
 * over anything.
 */
/** A refusal, built in one place so the code is a value and not a stray literal. */
function unreadable(code: WebhookCode, detail: string): { ok: false; code: WebhookCode; detail: string } {
  return { ok: false, code, detail };
}

export function readKeeperEvent(
  raw: unknown,
): { ok: true; event: KeeperEvent; message: string } | { ok: false; code: WebhookCode; detail: string } {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return unreadable('not_an_event', 'the event is not an object');
  }
  const fields = actionFieldsOf(raw as Record<string, unknown>);
  if (fields.length > 0) {
    return unreadable(
      'action_refused',
      `the event carries ${fields.join(', ')}; this webhook reports and never sends, signs or approves`,
    );
  }
  const record = raw as Record<string, unknown>;
  const kind = record.kind;
  if (!isKeeperEventKind(kind)) {
    return unreadable('unknown_kind', `kind ${JSON.stringify(kind ?? null)} is not one of ${KEEPER_EVENT_KINDS.join(', ')}`);
  }
  const subject = record.subject;
  const detail = record.detail;
  if (subject !== undefined && typeof subject !== 'string') {
    return unreadable('not_an_event', 'subject must be a string');
  }
  if (detail !== undefined && typeof detail !== 'string') {
    return unreadable('not_an_event', 'detail must be a string');
  }
  const event: KeeperEvent = { kind };
  if (subject !== undefined) event.subject = subject;
  if (detail !== undefined) event.detail = detail;
  return { ok: true, event, message: buildKeeperMessage(event) };
}

export type WebhookFallback = (event: KeeperEvent, failure: WebhookResult) => void | Promise<void>;

export interface WebhookDeps {
  fetchImpl?: typeof fetch;
  now?: () => number;
  log?: { warn: (message: string, meta?: Record<string, unknown>) => void; error: (message: string, meta?: Record<string, unknown>) => void };
  /** Called when the relay cannot be reached or answers an error. */
  fallback?: WebhookFallback;
}

export interface KeeperWebhook {
  /** Sends one event. Never throws; a refusal and a failure both come back. */
  send: (raw: unknown) => Promise<WebhookResult>;
}

export function createKeeperWebhook(config: WebhookConfig, deps: WebhookDeps = {}): KeeperWebhook {
  const doFetch = deps.fetchImpl ?? fetch;
  const now = deps.now ?? (() => Date.now());
  const log = deps.log ?? keeperLog;
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const dedupeMs = config.dedupeMs ?? DEFAULT_DEDUPE_MS;
  const maxPerHour = config.maxPerHour ?? DEFAULT_MAX_PER_HOUR;
  const lastSeen = new Map<string, number>();
  const sentAt: number[] = [];
  let limitReported = false;

  const outcome = (sent: boolean, code: WebhookCode, detail: string): WebhookResult => ({ sent, code, detail });
  const refuse = (code: WebhookCode, detail: string): WebhookResult => outcome(false, code, detail);
  const runFallback = async (event: KeeperEvent, failure: WebhookResult): Promise<void> => {
    if (deps.fallback === undefined) return;
    try {
      await deps.fallback(event, failure);
    } catch (error) {
      log.error(`webhook alert fallback FAILED: ${redactSecrets(error instanceof Error ? error.message : String(error))}`);
    }
  };

  return {
    async send(raw: unknown): Promise<WebhookResult> {
      const read = readKeeperEvent(raw);
      if (!read.ok) {
        log.error(`webhook refused (${read.code}): ${read.detail}`);
        return refuse(read.code, read.detail);
      }
      if (config.url === undefined || config.token === undefined) {
        log.warn(`webhook not configured: ${read.message} was not sent (set KEEPER_WEBHOOK_URL and KEEPER_WEBHOOK_TOKEN)`);
        return refuse('unconfigured', 'no webhook URL and token are set on this host');
      }

      const at = now();
      const key = dedupeKey(read.event);
      const seen = lastSeen.get(key);
      if (seen !== undefined && dedupeMs > 0 && at - seen < dedupeMs) {
        log.warn(`webhook deduped ${read.event.kind}: the same event was sent ${at - seen} ms ago`);
        return refuse('duplicate', `${read.event.kind} was already sent ${at - seen} ms ago`);
      }

      while (sentAt.length > 0 && (sentAt[0] ?? at) <= at - 3_600_000) sentAt.shift();
      if (sentAt.length >= maxPerHour) {
        if (!limitReported) {
          log.error(`webhook rate limit hit: ${maxPerHour} event(s) in the last hour; further events are dropped until the window moves`);
          limitReported = true;
        }
        return refuse('rate_limited', `${maxPerHour} event(s) already sent in the last hour`);
      }

      const body = JSON.stringify({ event: read.event.kind, text: read.message, key, ts: new Date(at).toISOString() });
      let response: Response;
      try {
        response = await doFetch(config.url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${config.token}` },
          body,
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
        const detail = timedOut
          ? `the webhook did not answer within ${timeoutMs} ms; the keeper carried on`
          : `the webhook could not be reached: ${redactSecrets(error instanceof Error ? error.message : String(error))}`;
        log.error(`webhook delivery FAILED (${read.event.kind}): ${detail}`);
        const failed = refuse(timedOut ? 'timeout' : 'delivery_failed', detail);
        await runFallback(read.event, failed);
        return failed;
      }

      if (!response.ok) {
        const detail = `the relay answered HTTP ${response.status} for ${read.event.kind}`;
        log.error(`webhook delivery FAILED: ${detail}`);
        const failed = refuse('delivery_failed', detail);
        await runFallback(read.event, failed);
        return failed;
      }

      lastSeen.set(key, at);
      sentAt.push(at);
      if (sentAt.length < maxPerHour) limitReported = false;
      log.warn(`webhook sent ${read.event.kind}: ${read.message}`);
      return outcome(true, 'sent', read.message);
    },
  };
}

/**
 * The form the keeper loop calls: returns at once and reports a failure in the
 * log. It cannot reject, so it cannot become an unhandled rejection or a stalled
 * pass; `send` already turns every fault into a result, and the `catch` below
 * covers a defect in that promise itself, naming it in the log.
 */
export function notifyKeeper(webhook: KeeperWebhook, raw: unknown): void {
  void webhook.send(raw).catch((error: unknown) => {
    keeperLog.error(`webhook path FAILED outside the send: ${redactSecrets(error instanceof Error ? error.message : String(error))}`);
  });
}
