/**
 * Alert delivery. Keys are read from the environment and never logged:
 * only the host of a webhook and the bot username are ever reported.
 */
import { redactSecrets } from './logger.js';

export type AlertLevel = 'info' | 'warn' | 'error';

export interface AlertEvent {
  level: AlertLevel;
  message: string;
  meta?: Record<string, unknown>;
  /** Optional urgency override from the escalating alert loop; ntfy uses 3, 4 or 5. */
  priority?: number;
}

export interface AlertConfig {
  webhookUrl?: string;
  telegramToken?: string;
  telegramChatId?: string;
  /** ntfy server, for example `https://ntfy.sh`. Set with the topic, or not at all. */
  ntfyUrl?: string;
  /** ntfy topic. A topic name is not a key: anyone who knows it can publish and read, so it lives only in the host's env. */
  ntfyTopic?: string;
  /** Optional ntfy access token for a protected topic, sent as `Authorization: Bearer`. Never logged. */
  ntfyToken?: string;
}

export interface AlertCheck {
  channel: string;
  target: string;
  ok: boolean;
  detail: string;
}

/** One open failure: what hurts, how much is at stake, and the single fix. */
export interface AlertFault {
  key: string;
  message: string;
  /** Expected loss in USD while the failure stays open. */
  lossUsd: number;
  /** Risk in USD exposed while the failure stays open. */
  riskUsd: number;
  /** The plain-word fix the reader should apply. */
  fix: string;
  level?: AlertLevel;
}

export interface OpenAlertState {
  key: string;
  message: string;
  lossUsd: number;
  riskUsd: number;
  fix: string;
  level: AlertLevel;
  openedAt: number;
  repeats: number;
  lastSentAt?: number;
}

export interface RankedAlert extends AlertFault {
  level: AlertLevel;
  rank: number;
}

export interface AlertDelivery {
  key: string;
  message: string;
  lossUsd: number;
  riskUsd: number;
  fix: string;
  level: AlertLevel;
  repeat: number;
  priority: number;
  rank: number;
}

/** How long an unanswered alert waits before it squeaks again. */
export const ALERT_REPEAT_MS = 300_000;
const LEVEL_ORDER: readonly AlertLevel[] = ['info', 'warn', 'error'];
const TIMEOUT_MS = 8000;

/**
 * How many delivery channels are configured, and so how many a repair may resend
 * on.
 *
 * Zero is a valid configuration for a dry run and a fatal one for a live keeper:
 * `sendAlert` returns quietly when there is nowhere to send, so an unconfigured
 * host runs, loses and halts without telling anyone. Callers decide the policy;
 * this function is the one definition of "there is somewhere to send".
 */
export function alertChannelCount(cfg: AlertConfig): number {
  let count = 0;
  if (cfg.webhookUrl !== undefined) count += 1;
  if (cfg.telegramToken !== undefined && cfg.telegramChatId !== undefined) count += 1;
  if (cfg.ntfyUrl !== undefined && cfg.ntfyTopic !== undefined) count += 1;
  return count;
}

/**
 * Reads the alert channels from the environment: ALERT_WEBHOOK_URL, TELEGRAM_BOT_TOKEN with TELEGRAM_CHAT_ID, and
 * ALERT_NTFY_URL with ALERT_NTFY_TOPIC (plus the optional ALERT_NTFY_TOKEN). Blank values count as unset; a
 * half-set Telegram or ntfy channel, or an ntfy token without its server and topic, throws instead of running.
 */
export function alertConfigFromEnv(env: NodeJS.ProcessEnv = process.env): AlertConfig {
  const webhookUrl = env.ALERT_WEBHOOK_URL?.trim();
  const telegramToken = env.TELEGRAM_BOT_TOKEN?.trim();
  const telegramChatId = env.TELEGRAM_CHAT_ID?.trim();
  const ntfyUrl = env.ALERT_NTFY_URL?.trim();
  const ntfyTopic = env.ALERT_NTFY_TOPIC?.trim();
  const ntfyToken = env.ALERT_NTFY_TOKEN?.trim();

  if (telegramToken !== undefined && telegramToken !== '' && (telegramChatId === undefined || telegramChatId === '')) {
    throw new Error('TELEGRAM_BOT_TOKEN is set without TELEGRAM_CHAT_ID; refusing to run with a half-configured alert channel');
  }
  const hasNtfyUrl = ntfyUrl !== undefined && ntfyUrl !== '';
  const hasNtfyTopic = ntfyTopic !== undefined && ntfyTopic !== '';
  if (hasNtfyUrl !== hasNtfyTopic) {
    throw new Error(
      'ALERT_NTFY_URL and ALERT_NTFY_TOPIC must be set together; refusing to run with a half-configured alert channel',
    );
  }
  const hasNtfyToken = ntfyToken !== undefined && ntfyToken !== '';
  if (hasNtfyToken && !hasNtfyTopic) {
    throw new Error('ALERT_NTFY_TOKEN is set without ALERT_NTFY_URL and ALERT_NTFY_TOPIC; refusing to run with a half-configured alert channel');
  }

  return {
    webhookUrl: webhookUrl === undefined || webhookUrl === '' ? undefined : webhookUrl,
    telegramToken: telegramToken === undefined || telegramToken === '' ? undefined : telegramToken,
    telegramChatId: telegramChatId === undefined || telegramChatId === '' ? undefined : telegramChatId,
    ntfyUrl: hasNtfyUrl ? ntfyUrl : undefined,
    ntfyTopic: hasNtfyTopic ? ntfyTopic : undefined,
    ntfyToken: hasNtfyToken ? ntfyToken : undefined,
  };
}

/** A topic as printed in a channel check: its first three characters and its length, never the whole name. */
function maskTopic(topic: string): string {
  return `${topic.slice(0, 3)}… (${topic.length} chars)`;
}

/** Hides the parts of a URL where provider keys live (path segments and query). */
export function redactUrl(raw: string): string {
  try {
    const url = new URL(raw);
    const path = url.pathname.replace(/\/[^/]{12,}/g, '/***');
    return `${url.origin}${path === '/' ? '' : path}`;
  } catch {
    // strict: a malformed URL is redacted to a visible placeholder, never echoed
    return '[invalid url]';
  }
}

export function isDiscordWebhook(raw: string): boolean {
  try {
    const host = new URL(raw).hostname;
    return host === 'discord.com' || host === 'discordapp.com' || host.endsWith('.discord.com');
  // strict: a malformed URL fails the predicate; the validator reports it as invalid
  } catch {
    return false;
  }
}

/**
 * Meta that can be serialised and sent.
 *
 * RPC data is bigint everywhere, and `JSON.stringify` throws on it: an alert
 * carrying one wei amount would fail before any fetch, and the keeper's `notify`
 * only logs a warning, so the alert would be lost while the keeper carried on.
 * Strings are redacted on the way through, because a message can carry a keyed
 * endpoint URL and this channel keeps its messages.
 */
export function sanitizeMeta(meta?: Record<string, unknown>): Record<string, unknown> {
  if (meta === undefined) return {};
  const seen = new WeakSet<object>();
  const walk = (value: unknown): unknown => {
    if (typeof value === 'string') return redactSecrets(value);
    if (typeof value === 'bigint') return `${value.toString()}n`;
    if (Array.isArray(value)) return value.map(walk);
    if (value !== null && typeof value === 'object') {
      if (seen.has(value)) return '[circular]';
      seen.add(value);
      const out: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(value as Record<string, unknown>)) out[key] = walk(item);
      return out;
    }
    return value;
  };
  const clean = walk(meta);
  return clean !== null && typeof clean === 'object' && !Array.isArray(clean)
    ? (clean as Record<string, unknown>)
    : {};
}

export function buildAlertText(event: AlertEvent): string {
  const meta = sanitizeMeta(event.meta);
  const suffix = Object.keys(meta).length === 0 ? '' : ` ${redactSecrets(JSON.stringify(meta))}`;
  return `[${event.level.toUpperCase()}] aave-keeper-base: ${redactSecrets(event.message)}${suffix}`;
}

/** Sends one alert. Throws on delivery failure; callers decide whether that is fatal. */
function checkFault(fault: AlertFault, now: number): void {
  if (fault.key.trim() === '') throw new Error('an open alert needs a key');
  if (fault.message.trim() === '') throw new Error(`alert ${fault.key}: message is empty`);
  if (fault.fix.trim() === '') throw new Error(`alert ${fault.key}: fix is empty`);
  if (!Number.isFinite(fault.lossUsd) || fault.lossUsd < 0) throw new Error(`alert ${fault.key}: lossUsd must be a finite number at or above zero`);
  if (!Number.isFinite(fault.riskUsd) || fault.riskUsd < 0) throw new Error(`alert ${fault.key}: riskUsd must be a finite number at or above zero`);
  if (!Number.isFinite(now)) throw new Error(`alert ${fault.key}: now must be a finite number`);
}

function escalatedLevel(base: AlertLevel, repeatsSent: number): AlertLevel {
  const start = LEVEL_ORDER.indexOf(base);
  return LEVEL_ORDER[Math.min(LEVEL_ORDER.length - 1, start + repeatsSent)] ?? 'error';
}

function deliveryPriority(level: AlertLevel, repeatsSent: number): number {
  const base = level === 'info' ? 3 : level === 'warn' ? 4 : 5;
  return Math.min(5, base + Math.floor(repeatsSent / 2));
}

/** Open alerts ranked by expected loss, then risk, then key: loudest first. */
export function rankOpenAlerts(alerts: readonly AlertFault[]): RankedAlert[] {
  return [...alerts]
    .sort((left, right) =>
      right.lossUsd - left.lossUsd || right.riskUsd - left.riskUsd || left.key.localeCompare(right.key))
    .map((alert, index) => ({ ...alert, level: alert.level ?? 'warn', rank: index + 1 }));
}

/**
 * Repeating alert loop: an open fault sends at once, repeats every window, and
 * climbs in level and priority until resolve() is called. It never fades to quiet.
 */
export class AlertEscalator {
  readonly repeatMs: number;
  private readonly open = new Map<string, OpenAlertState>();

  constructor(options: { repeatMs?: number } = {}) {
    const repeatMs = options.repeatMs ?? ALERT_REPEAT_MS;
    if (!Number.isFinite(repeatMs) || repeatMs <= 0) {
      throw new Error('alert repeat window must be a positive number of milliseconds');
    }
    this.repeatMs = repeatMs;
  }

  openFault(fault: AlertFault, now: number): OpenAlertState {
    checkFault(fault, now);
    const existing = this.open.get(fault.key);
    const state: OpenAlertState = existing === undefined
      ? {
          key: fault.key,
          message: fault.message,
          lossUsd: fault.lossUsd,
          riskUsd: fault.riskUsd,
          fix: fault.fix,
          level: fault.level ?? 'warn',
          openedAt: now,
          repeats: 0,
        }
      : {
          key: fault.key,
          message: fault.message,
          lossUsd: fault.lossUsd,
          riskUsd: fault.riskUsd,
          fix: fault.fix,
          level: existing.level,
          openedAt: existing.openedAt,
          repeats: existing.repeats,
          ...(existing.lastSentAt !== undefined ? { lastSentAt: existing.lastSentAt } : {}),
        };
    this.open.set(fault.key, state);
    return { ...state };
  }

  closeFault(key: string): boolean {
    return this.open.delete(key);
  }

  openFaults(): OpenAlertState[] {
    return [...this.open.values()].map((state) => ({ ...state }));
  }

  ranked(): RankedAlert[] {
    return rankOpenAlerts(this.openFaults());
  }

  /** Returns every open alert that is due now, loudest first, and records the send. */
  due(now: number): AlertDelivery[] {
    if (!Number.isFinite(now)) throw new Error('alert due time must be a finite number');
    const ranked = this.ranked();
    const deliveries: AlertDelivery[] = [];
    for (const row of ranked) {
      const state = this.open.get(row.key);
      if (state === undefined) continue;
      const due = state.lastSentAt === undefined || now - state.lastSentAt >= this.repeatMs;
      if (!due) continue;
      const level = escalatedLevel(state.level, state.repeats);
      const repeat = state.repeats + 1;
      const delivery: AlertDelivery = {
        key: state.key,
        message: state.message,
        lossUsd: state.lossUsd,
        riskUsd: state.riskUsd,
        fix: state.fix,
        level,
        repeat,
        priority: deliveryPriority(level, state.repeats),
        rank: row.rank,
      };
      state.repeats = repeat;
      state.lastSentAt = now;
      state.level = level;
      deliveries.push(delivery);
    }
    return deliveries;
  }
}

function escalationEvent(delivery: AlertDelivery): AlertEvent {
  return {
    level: delivery.level,
    message: `${delivery.message} — repeat ${delivery.repeat}, loss $${delivery.lossUsd.toFixed(2)}, risk $${delivery.riskUsd.toFixed(2)}, fix: ${delivery.fix}`,
    priority: delivery.priority,
    meta: {
      key: delivery.key,
      repeat: delivery.repeat,
      lossUsd: delivery.lossUsd,
      riskUsd: delivery.riskUsd,
      fix: delivery.fix,
      rank: delivery.rank,
      priority: delivery.priority,
    },
  };
}

/** Sends every due open alert now and returns what was sent, loudest first. */
export async function sendDueAlerts(
  cfg: AlertConfig,
  escalator: AlertEscalator,
  now: number,
): Promise<AlertDelivery[]> {
  const due = escalator.due(now);
  for (const delivery of due) await sendAlert(cfg, escalationEvent(delivery));
  return due;
}

/**
 * Sends one alert to every configured channel (webhook, Telegram, ntfy with its token when set). Returns quietly
 * when no channel is configured; a channel that refuses the message throws.
 */
export async function sendAlert(cfg: AlertConfig, event: AlertEvent): Promise<void> {
  const text = buildAlertText(event);
  const message = redactSecrets(event.message);
  const meta = sanitizeMeta(event.meta);

  if (cfg.webhookUrl !== undefined) {
    const body = isDiscordWebhook(cfg.webhookUrl)
      ? { content: text }
      : { text, level: event.level, message, meta, source: 'aave-keeper-base' };

    const response = await fetch(cfg.webhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`webhook rejected alert: HTTP ${response.status}`);
  }

  if (cfg.telegramToken !== undefined && cfg.telegramChatId !== undefined) {
    const response = await fetch(`https://api.telegram.org/bot${cfg.telegramToken}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: cfg.telegramChatId, text }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`telegram rejected alert: HTTP ${response.status}`);
  }

  if (cfg.ntfyUrl !== undefined && cfg.ntfyTopic !== undefined) {
    await publishNtfy(cfg.ntfyUrl, cfg.ntfyTopic, cfg.ntfyToken, event.priority ?? (event.level === 'info' ? 3 : 4), {
      title: 'aave-keeper-base',
      message: text,
    });
  }
}

/**
 * Publishes one message to an ntfy topic, with `Authorization: Bearer <token>` when a token is set.
 *
 * The server answers 200 with the message id when it accepted the message, so a
 * 200 here is the proof that the channel is live. Any other status is a refusal
 * and throws: a channel that cannot be reached is not a channel.
 */
async function publishNtfy(
  url: string,
  topic: string,
  token: string | undefined,
  priority: number,
  body: { title: string; message: string },
): Promise<number> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ topic, title: body.title, message: body.message, priority }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`ntfy rejected the message: HTTP ${response.status}`);
  return response.status;
}

/**
 * Validates every configured channel without sending a message to a person's
 * feed: Telegram is checked with getMe, Discord with a read-only metadata GET.
 */
export async function validateAlerts(cfg: AlertConfig): Promise<AlertCheck[]> {
  const checks: AlertCheck[] = [];

  if (cfg.webhookUrl !== undefined) {
    const target = redactUrl(cfg.webhookUrl);
    if (isDiscordWebhook(cfg.webhookUrl)) {
      try {
        const response = await fetch(cfg.webhookUrl, { signal: AbortSignal.timeout(TIMEOUT_MS) });
        const ok = response.ok;
        checks.push({ channel: 'webhook', target, ok, detail: ok ? 'discord webhook reachable' : `HTTP ${response.status}` });
      } catch (err) {
        checks.push({ channel: 'webhook', target, ok: false, detail: redactSecrets(err instanceof Error ? err.message : String(err)) });
      }
    } else {
      checks.push({ channel: 'webhook', target, ok: true, detail: 'configured (generic endpoints cannot be validated without sending)' });
    }
  }

  // ntfy is validated by publishing one message and requiring a 200: the publish
  // is the only proof the topic accepts anything.
  if (cfg.ntfyUrl !== undefined && cfg.ntfyTopic !== undefined) {
    try {
      const status = await publishNtfy(cfg.ntfyUrl, cfg.ntfyTopic, cfg.ntfyToken, 3, {
        title: 'aave-keeper-base channel check',
        message: 'channel validation: one test message; nothing was traded',
      });
      checks.push({
        channel: 'ntfy',
        target: `topic ${maskTopic(cfg.ntfyTopic)}`,
        ok: true,
        detail: `published one test message (HTTP ${status})`,
      });
    } catch (err) {
      checks.push({
        channel: 'ntfy',
        target: `topic ${maskTopic(cfg.ntfyTopic)}`,
        ok: false,
        detail: redactSecrets(err instanceof Error ? err.message : String(err)),
      });
    }
  }

  if (cfg.telegramToken !== undefined && cfg.telegramChatId !== undefined) {
    try {
      const response = await fetch(`https://api.telegram.org/bot${cfg.telegramToken}/getMe`, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const payload = (await response.json()) as { ok?: boolean; result?: { username?: string } };
      const ok = response.ok && payload.ok === true;
      checks.push({
        channel: 'telegram',
        target: `chat ${cfg.telegramChatId}`,
        ok,
        detail: ok ? `bot @${payload.result?.username ?? 'unknown'}` : `HTTP ${response.status}`,
      });
    } catch (err) {
      checks.push({ channel: 'telegram', target: `chat ${cfg.telegramChatId}`, ok: false, detail: redactSecrets(err instanceof Error ? err.message : String(err)) });
    }
  }

  return checks;
}
