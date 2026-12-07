import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alertChannelCount, alertConfigFromEnv, buildAlertText, isDiscordWebhook, redactUrl } from '../src/alerts.js';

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

test('an unconfigured host has zero channels, which live mode must refuse', () => {
  assert.equal(alertChannelCount(alertConfigFromEnv({} as NodeJS.ProcessEnv)), 0);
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
