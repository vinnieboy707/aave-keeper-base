/**
 * R-SEC-5 (2026-12-19): the ntfy alert channel comes from the host's environment, never from the repository.
 *
 * The repository is public, so a topic written in code or docs can be read and forged by anyone. The mainnet
 * phone path (`keeper start`/`keeper live`, `status:mainnet`, `gate:100`) now reads `ALERT_NTFY_URL`,
 * `ALERT_NTFY_TOPIC` and the optional `ALERT_NTFY_TOKEN` from the environment, has no default topic, and refuses
 * loudly when the channel is half set. With no channel at all the `alert configuration` readiness row fails and
 * the keeper's own live-mode guard (`src/keeper.ts`, tested in tests/debt-keeper.test.ts) refuses to start.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { alertChannelCount, alertConfigFromEnv, validateAlerts } from '../src/alerts.js';
import * as finishPlan from '../src/finish-plan.mjs';
import { MAINNET_KEEPER_ENV, keeperStartEnv } from '../src/phone-command.js';
import { alertConfigurationRow } from '../src/readiness.js';

const RPC = 'https://rpc.example.invalid';
// Built from two halves so this file never carries the old public topic prefix itself.
const OLD_PREFIX = ['chenzo', 'keeper-'].join('-');

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...filesUnder(path));
    else out.push(path);
  }
  return out;
}

// Two docs are copies of files kept outside this repository and checked byte for byte: the shared skill
// docs/skills/CLOUD-RESOURCES.md (same as the honeycomb, honeycomb-mcp-server and chronos-console copies,
// scripts/check-agent-rules.mjs) and docs/standards/DEFINITIONS.md (recorded SHA-256, tests/standards-hash.test.ts).
// They change at their source, in every copy at once, with the new topic (R-SEC-6). Until then they are the only
// files allowed to name the old topic.
const SHARED_COPIES = new Set([join('docs', 'skills', 'CLOUD-RESOURCES.md'), join('docs', 'standards', 'DEFINITIONS.md')]);

test('no topic is written in src, scripts or docs, and finish-plan exports no baked channel', () => {
  const hits = ['src', 'scripts', 'docs']
    .flatMap(filesUnder)
    .filter((file) => !SHARED_COPIES.has(file))
    .filter((file) => readFileSync(file, 'utf8').includes(OLD_PREFIX));
  assert.deepEqual(hits, [], `the old public alert topic is still written in: ${hits.join(', ')}`);
  assert.equal('FINISH_ALERT_NTFY_TOPIC' in finishPlan, false, 'finish-plan must not export a baked topic');
  assert.equal('ALERT_NTFY_TOPIC' in MAINNET_KEEPER_ENV, false, 'keeper start must not bake a topic');
  assert.equal('ALERT_NTFY_URL' in MAINNET_KEEPER_ENV, false, 'keeper start must not bake the ntfy server');
});

test('with nothing set there is no default channel: the alert configuration row fails closed', () => {
  const env = finishPlan.mainnetPreflightEnv({}, RPC);
  assert.equal(env.ALERT_NTFY_TOPIC, undefined);
  const row = alertConfigurationRow({ channels: alertChannelCount(alertConfigFromEnv(env)) });
  assert.equal(row.ok, false, 'no channel must not pass alert configuration');
  const live = keeperStartEnv({}, 'live');
  assert.equal(live.DRY_RUN, 'false');
  assert.equal(alertChannelCount(alertConfigFromEnv(live)), 0, 'live mode gets no channel the host did not set');
});

test('the host setting is used as given by status:mainnet, gate:100 and keeper start', () => {
  const host = { ALERT_NTFY_URL: 'https://ntfy.example.invalid', ALERT_NTFY_TOPIC: 'host-private-topic' };
  for (const env of [finishPlan.mainnetPreflightEnv(host, RPC), keeperStartEnv(host, 'dry'), keeperStartEnv(host, 'live')]) {
    const cfg = alertConfigFromEnv(env);
    assert.equal(cfg.ntfyUrl, host.ALERT_NTFY_URL);
    assert.equal(cfg.ntfyTopic, host.ALERT_NTFY_TOPIC);
    assert.equal(alertConfigurationRow({ channels: alertChannelCount(cfg) }).ok, true);
  }
});

test('alerts on with the topic unset refuses loudly, naming ALERT_NTFY_TOPIC, in every mainnet entry point', () => {
  const half = { ALERT_NTFY_URL: 'https://ntfy.sh' };
  assert.throws(() => finishPlan.mainnetAlertEnv(half), /ALERT_NTFY_TOPIC is not/);
  assert.deepEqual(finishPlan.mainnetAlertEnv({}), {}, 'nothing set gives no channel and no default');
  assert.deepEqual(
    finishPlan.mainnetAlertEnv({ ALERT_NTFY_URL: ' https://a.invalid ', ALERT_NTFY_TOPIC: 't-1', ALERT_NTFY_TOKEN: ' ' }),
    { ALERT_NTFY_URL: 'https://a.invalid', ALERT_NTFY_TOPIC: 't-1' },
    'values are trimmed and a blank token counts as unset',
  );
  assert.throws(() => finishPlan.mainnetPreflightEnv(half, RPC), /ALERT_NTFY_TOPIC/);
  assert.throws(() => keeperStartEnv(half, 'dry'), /ALERT_NTFY_TOPIC/);
  assert.throws(() => keeperStartEnv(half, 'live'), /ALERT_NTFY_TOPIC/);
  assert.throws(() => keeperStartEnv({ ALERT_NTFY_TOPIC: 'only-a-topic' }, 'live'), /ALERT_NTFY_URL/);
  assert.throws(() => keeperStartEnv({ ALERT_NTFY_TOKEN: 'tk_x' }, 'live'), /ALERT_NTFY_TOKEN/);
  assert.throws(() => alertConfigFromEnv({ ALERT_NTFY_TOKEN: 'tk_x' }), /ALERT_NTFY_TOKEN/);
});

test('an access token is sent as a bearer header and never printed in the check', async () => {
  const realFetch = globalThis.fetch;
  const seen: { url: string; auth: string | null; body: string }[] = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(url), auth: new Headers(init?.headers).get('authorization'), body: String(init?.body) });
    return new Response(JSON.stringify({ id: 'x' }), { status: 200 });
  }) as typeof fetch;
  try {
    const cfg = alertConfigFromEnv({
      ALERT_NTFY_URL: 'https://ntfy.example.invalid',
      ALERT_NTFY_TOPIC: 'host-private-topic',
      ALERT_NTFY_TOKEN: 'tk_secretsecretsecret',
    });
    const checks = await validateAlerts(cfg);
    assert.equal(seen.length, 1);
    assert.equal(seen[0]?.auth, 'Bearer tk_secretsecretsecret');
    assert.equal(checks[0]?.ok, true);
    const printed = JSON.stringify(checks);
    assert.equal(printed.includes('tk_secret'), false, 'the token must not be printed');
    assert.equal(printed.includes('host-private-topic'), false, 'the full topic must not be printed');
    const open = await validateAlerts(alertConfigFromEnv({ ALERT_NTFY_URL: 'https://ntfy.example.invalid', ALERT_NTFY_TOPIC: 'open-topic' }));
    assert.equal(open[0]?.ok, true);
    assert.equal(seen[1]?.auth, null, 'no token set means no authorization header');
  } finally {
    globalThis.fetch = realFetch;
  }
});
