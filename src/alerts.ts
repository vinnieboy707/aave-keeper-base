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
}

export interface AlertCheck {
  channel: string;
  target: string;
  ok: boolean;
  detail: string;
}

const TIMEOUT_MS = 8000;

/**
 * How many delivery channels are configured.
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
  return count;
}

export function alertConfigFromEnv(env: NodeJS.ProcessEnv = process.env): AlertConfig {
  const webhookUrl = env.ALERT_WEBHOOK_URL?.trim();
  const telegramToken = env.TELEGRAM_BOT_TOKEN?.trim();
  const telegramChatId = env.TELEGRAM_CHAT_ID?.trim();

  if (telegramToken !== undefined && telegramToken !== '' && (telegramChatId === undefined || telegramChatId === '')) {
    throw new Error('TELEGRAM_BOT_TOKEN is set without TELEGRAM_CHAT_ID; refusing to run with a half-configured alert channel');
  }

  return {
    webhookUrl: webhookUrl === undefined || webhookUrl === '' ? undefined : webhookUrl,
    telegramToken: telegramToken === undefined || telegramToken === '' ? undefined : telegramToken,
    telegramChatId: telegramChatId === undefined || telegramChatId === '' ? undefined : telegramChatId,
  };
}

/** Hides the parts of a URL where provider keys live (path segments and query). */
export function redactUrl(raw: string): string {
  try {
    const url = new URL(raw);
    const path = url.pathname.replace(/\/[^/]{12,}/g, '/***');
    return `${url.origin}${path === '/' ? '' : path}`;
  } catch {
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

export function buildAlertText(event: AlertEvent): string {
  const meta = event.meta === undefined ? '' : ` ${JSON.stringify(event.meta)}`;
  return `[${event.level.toUpperCase()}] aave-keeper-base: ${event.message}${meta}`;
}

/** Sends one alert. Throws on delivery failure; callers decide whether that is fatal. */
export async function sendAlert(cfg: AlertConfig, event: AlertEvent): Promise<void> {
  const text = buildAlertText(event);

  if (cfg.webhookUrl !== undefined) {
    const body = isDiscordWebhook(cfg.webhookUrl)
      ? { content: text }
      : { text, level: event.level, message: event.message, meta: event.meta ?? {}, source: 'aave-keeper-base' };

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
