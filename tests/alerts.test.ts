import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  alertChannelCount,
  alertConfigFromEnv,
  buildAlertText,
  isDiscordWebhook,
  redactUrl,
  sendAlert,
  validateAlerts,
} from '../src/alerts.js';

/** Replaces `fetch` for one test and puts the real one back. */
async function withFetch(
  answer: () => Promise<Response>,
  run: (calls: { url: string; body: unknown }[]) => Promise<void>,
): Promise<void> {
  const calls: { url: string; body: unknown }[] = [];
  const original = globalThis.fetch;
  const stub: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined });
    return answer();
  };
  globalThis.fetch = stub;
  try {
    await run(calls);
  } finally {
    globalThis.fetch = original;
  }
}

test('redacts long path segments where provider keys live', () => {
  const redacted = redactUrl('https://base-mainnet.g.alchemy.com/v2/abcdefghijklmnop123456');
  assert.equal(redacted, 'https://base-mainnet.g.alchemy.com/v2/***');
  assert.ok(!redacted.includes('abcdefghijklmnop123456'));
});

test('redacts query strings entirely', () => {
  const redacted = redactUrl('https://rpc.example.com/?apikey=supersecretvalue');
  assert.ok(!redacted.includes('supersecretvalue'));
});

test('never throws on an invalid URL', () => {
  assert.equal(redactUrl('not a url'), '[invalid url]');
});

test('detects Discord webhooks by host', () => {
  assert.equal(isDiscordWebhook('https://discord.com/api/webhooks/1/abc'), true);
  assert.equal(isDiscordWebhook('https://example.com/hook'), false);
  assert.equal(isDiscordWebhook('nope'), false);
});

test('alert text carries level, source and message', () => {
  const text = buildAlertText({ level: 'error', message: 'halted', meta: { failures: 3 } });
  assert.match(text, /^\[ERROR\] aave-keeper-base: halted/);
  assert.match(text, /"failures":3/);
});

test('rejects a Telegram token without a chat id', () => {
  assert.throws(
    () => alertConfigFromEnv({ TELEGRAM_BOT_TOKEN: '123:abc' } as NodeJS.ProcessEnv),
    /half-configured alert channel/,
  );
});

test('empty strings are treated as unset', () => {
  const cfg = alertConfigFromEnv({
    ALERT_WEBHOOK_URL: '',
    TELEGRAM_BOT_TOKEN: '',
    TELEGRAM_CHAT_ID: '',
  } as NodeJS.ProcessEnv);
  assert.equal(cfg.webhookUrl, undefined);
  assert.equal(cfg.telegramToken, undefined);
});

test('ntfy is one channel, and a half-set pair is refused', () => {
  const cfg = alertConfigFromEnv({
    ALERT_NTFY_URL: 'https://ntfy.sh',
    ALERT_NTFY_TOPIC: 'a-topic',
  } as NodeJS.ProcessEnv);
  assert.equal(cfg.ntfyUrl, 'https://ntfy.sh');
  assert.equal(cfg.ntfyTopic, 'a-topic');
  assert.equal(alertChannelCount(cfg), 1);

  assert.throws(
    () => alertConfigFromEnv({ ALERT_NTFY_TOPIC: 'a-topic' } as NodeJS.ProcessEnv),
    /half-configured alert channel/,
  );
});

test('ntfy is validated by publishing one message and requiring a 200', async () => {
  await withFetch(
    async () => new Response(JSON.stringify({ id: 'abc' }), { status: 200 }),
    async (calls) => {
      const checks = await validateAlerts({ ntfyUrl: 'https://ntfy.sh', ntfyTopic: 'a-topic' });
      assert.equal(checks.length, 1);
      assert.equal(checks[0]?.channel, 'ntfy');
      assert.equal(checks[0]?.ok, true);
      assert.match(checks[0]?.detail ?? '', /HTTP 200/);
      assert.equal(calls.length, 1);
      assert.equal(calls[0]?.url, 'https://ntfy.sh');
      const body = calls[0]?.body as { topic?: unknown; priority?: unknown };
      assert.equal(body.topic, 'a-topic');
      assert.equal(body.priority, 3);
    },
  );
});

test('a rejected ntfy publish is a dead channel, not a quiet pass', async () => {
  await withFetch(
    async () => new Response('denied', { status: 403 }),
    async () => {
      const checks = await validateAlerts({ ntfyUrl: 'https://ntfy.sh', ntfyTopic: 'a-topic' });
      assert.equal(checks[0]?.ok, false);
      assert.match(checks[0]?.detail ?? '', /HTTP 403/);
      await assert.rejects(
        () => sendAlert({ ntfyUrl: 'https://ntfy.sh', ntfyTopic: 'a-topic' }, { level: 'warn', message: 'test' }),
        /HTTP 403/,
      );
    },
  );
});

test('an unconfigured host has zero channels, which live mode must refuse', () => {
  assert.equal(alertChannelCount(alertConfigFromEnv({} as NodeJS.ProcessEnv)), 0);
});

test('preflight counts ntfy through alertChannelCount, not only webhook and telegram', () => {
  const source = readFileSync('scripts/preflight.ts', 'utf8');
  assert.match(source, /alertConfigurationRow\(\{ channels: alertChannelCount\(alerts\) \}\)/);
  assert.doesNotMatch(source, /\[alerts\.webhookUrl, alerts\.telegramToken\]/);
});

test('a webhook counts as one channel and telegram as another', () => {
  const webhook = alertConfigFromEnv({ ALERT_WEBHOOK_URL: 'https://discord.com/api/webhooks/1/2' } as NodeJS.ProcessEnv);
  assert.equal(alertChannelCount(webhook), 1);

  const both = alertConfigFromEnv({
    ALERT_WEBHOOK_URL: 'https://example.test/hook',
    TELEGRAM_BOT_TOKEN: '123:abc',
    TELEGRAM_CHAT_ID: '-100200',
  } as NodeJS.ProcessEnv);
  assert.equal(alertChannelCount(both), 2);
});
