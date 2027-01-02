// PURPOSE: Test file that checks alerts.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  AlertEscalator,
  alertChannelCount,
  alertConfigFromEnv,
  buildAlertText,
  isDiscordWebhook,
  rankOpenAlerts,
  redactUrl,
  sendAlert,
  sendDueAlerts,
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

test('an open alert repeats and climbs in level and priority until it is fixed', async () => {
  const escalator = new AlertEscalator({ repeatMs: 60_000 });
  escalator.openFault(
    {
      key: 'keeper-down',
      message: 'keeper is down',
      lossUsd: 250,
      riskUsd: 5000,
      fix: 'restart the keeper',
      level: 'warn',
    },
    1_000,
  );

  await withFetch(
    async () => new Response('{}', { status: 200 }),
    async (calls) => {
      const first = await sendDueAlerts({ webhookUrl: 'https://api.telegram.org/hook' }, escalator, 1_000);
      assert.equal(first.length, 1);
      assert.equal(first[0]?.repeat, 1);
      assert.equal(first[0]?.level, 'warn');
      assert.equal(first[0]?.priority, 4);
      assert.equal(first[0]?.rank, 1);

      const quiet = await sendDueAlerts({ webhookUrl: 'https://api.telegram.org/hook' }, escalator, 31_000);
      assert.equal(quiet.length, 0, 'not due before the repeat window ends');

      const second = await sendDueAlerts({ webhookUrl: 'https://api.telegram.org/hook' }, escalator, 61_000);
      assert.equal(second.length, 1);
      assert.equal(second[0]?.repeat, 2);
      assert.equal(second[0]?.level, 'error');
      assert.equal(second[0]?.priority, 5);

      const third = await sendDueAlerts({ webhookUrl: 'https://api.telegram.org/hook' }, escalator, 121_000);
      assert.equal(third.length, 1);
      assert.equal(third[0]?.repeat, 3);
      assert.equal(third[0]?.level, 'error');
      assert.equal(third[0]?.priority, 5);
      assert.equal(calls.length, 3, 'every due repeat reaches the channel; it does not fire once and go quiet');
      const secondBody = calls[1]?.body as { content?: string; message?: string };
      const sentText = secondBody.content ?? secondBody.message ?? '';
      assert.match(sentText, /repeat 2/);
      assert.match(sentText, /loss \$250\.00/);
      assert.match(sentText, /fix: restart the keeper/);

      assert.equal(escalator.closeFault('keeper-down'), true);
      const afterFix = await sendDueAlerts({ webhookUrl: 'https://api.telegram.org/hook' }, escalator, 181_000);
      assert.equal(afterFix.length, 0, 'a fixed fault stops squeaking');
      assert.equal(calls.length, 3);
    },
  );
});

test('open alerts are ranked by loss, then risk, then key, loudest first', () => {
  const escalator = new AlertEscalator();
  escalator.openFault({ key: 'small', message: 'small loss', lossUsd: 10, riskUsd: 5_000, fix: 'fix small' }, 1_000);
  escalator.openFault({ key: 'big', message: 'big loss', lossUsd: 900, riskUsd: 100, fix: 'fix big' }, 1_000);
  escalator.openFault({ key: 'tie-risk', message: 'tie on loss, high risk', lossUsd: 10, riskUsd: 9_000, fix: 'fix risk' }, 1_000);
  escalator.openFault({ key: 'a-tie', message: 'tie on loss and risk', lossUsd: 10, riskUsd: 9_000, fix: 'fix tie' }, 1_000);

  const ranked = rankOpenAlerts(escalator.openFaults());
  assert.deepEqual(
    ranked.map((row) => [row.rank, row.key]),
    [[1, 'big'], [2, 'a-tie'], [3, 'tie-risk'], [4, 'small']],
  );
  assert.deepEqual(escalator.ranked().map((row) => row.key), ['big', 'a-tie', 'tie-risk', 'small']);
  const due = escalator.due(1_000);
  assert.deepEqual(due.map((row) => [row.rank, row.key]), [[1, 'big'], [2, 'a-tie'], [3, 'tie-risk'], [4, 'small']]);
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
