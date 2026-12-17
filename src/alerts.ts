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
}

export interface AlertConfig {
  webhookUrl?: string;
  telegramToken?: string;
  telegramChatId?: string;
  /** ntfy server, for example `https://ntfy.sh`. Set with the topic, or not at all. */
  ntfyUrl?: string;
  /** ntfy topic. A topic name is not a key: anyone who knows it can publish and read. */
  ntfyTopic?: string;
}

export interface AlertCheck {
  channel: string;
  target: string;
  ok: boolean;
  detail: string;
}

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

export function alertConfigFromEnv(env: NodeJS.ProcessEnv = process.env): AlertConfig {
  const webhookUrl = env.ALERT_WEBHOOK_URL?.trim();
  const telegramToken = env.TELEGRAM_BOT_TOKEN?.trim();
  const telegramChatId = env.TELEGRAM_CHAT_ID?.trim();
  const ntfyUrl = env.ALERT_NTFY_URL?.trim();
  const ntfyTopic = env.ALERT_NTFY_TOPIC?.trim();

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

  return {
    webhookUrl: webhookUrl === undefined || webhookUrl === '' ? undefined : webhookUrl,
    telegramToken: telegramToken === undefined || telegramToken === '' ? undefined : telegramToken,
    telegramChatId: telegramChatId === undefined || telegramChatId === '' ? undefined : telegramChatId,
    ntfyUrl: hasNtfyUrl ? ntfyUrl : undefined,
    ntfyTopic: hasNtfyTopic ? ntfyTopic : undefined,
  };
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
    await publishNtfy(cfg.ntfyUrl, cfg.ntfyTopic, event.level === 'info' ? 3 : 4, {
      title: 'aave-keeper-base',
      message: text,
    });
  }
}

/**
 * Publishes one message to an ntfy topic.
 *
 * The server answers 200 with the message id when it accepted the message, so a
 * 200 here is the proof that the channel is live. Any other status is a refusal
 * and throws: a channel that cannot be reached is not a channel.
 */
async function publishNtfy(
  url: string,
  topic: string,
  priority: number,
  body: { title: string; message: string },
): Promise<number> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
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
      const status = await publishNtfy(cfg.ntfyUrl, cfg.ntfyTopic, 3, {
        title: 'aave-keeper-base channel check',
        message: 'channel validation: one test message; nothing was traded',
      });
      checks.push({
        channel: 'ntfy',
        target: `topic ${cfg.ntfyTopic}`,
        ok: true,
        detail: `published one test message (HTTP ${status})`,
      });
    } catch (err) {
      checks.push({
        channel: 'ntfy',
        target: `topic ${cfg.ntfyTopic}`,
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
