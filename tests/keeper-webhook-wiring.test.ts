import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { KEEPER_EVENT_KINDS, createKeeperWebhook, notifyKeeper } from '../src/webhook.js';

const keeper = readFileSync('src/keeper.ts', 'utf8');

test('eleven events, thirteen calls, and not one of them awaited', () => {
  const calls = keeper.match(/\bnotifyKeeper\(/g) ?? [];
  assert.equal(calls.length, 13, `the keeper path has ${calls.length} notifyKeeper call(s)`);
  assert.ok(!/await\s+notifyKeeper\(/.test(keeper), 'nothing on the trade path may await the webhook');
  for (const kind of KEEPER_EVENT_KINDS) {
    assert.ok(keeper.includes(`kind: '${kind}'`), `${kind} has no call site in src/keeper.ts`);
  }
});

test('every alert area keeps its alert path in the keeper', () => {
  const calls = [...keeper.matchAll(/notifyKeeper\(webhook,\s*\{([\s\S]*?)\s*\}\);/g)].map((match) => match[1] ?? '');
  const seen = new Set<string>();
  for (const body of calls) {
    const kind = /\bkind:\s*'([a-z_]+)'/.exec(body)?.[1];
    assert.ok(kind !== undefined, 'every notifyKeeper call names an event kind');
    assert.ok((KEEPER_EVENT_KINDS as readonly string[]).includes(kind), `unknown alert area ${kind}`);
    seen.add(kind);
  }
  for (const kind of KEEPER_EVENT_KINDS) {
    assert.ok(seen.has(kind), `${kind} has no alert path in src/keeper.ts`);
  }
});

test('the keeper builds the webhook once, from the environment', () => {
  assert.equal((keeper.match(/createKeeperWebhook\(/g) ?? []).length, 1, 'one webhook, not one per event');
  assert.match(keeper, /createKeeperWebhook\(webhookConfig,/);
  assert.match(keeper, /webhookConfigFromEnv\(\)/);
});

test('a relay health failure keeps the alert webhook as the fallback path', () => {
  assert.match(keeper, /fallback:\s*async\s*\(event, failure\)/);
  assert.match(keeper, /if \(alerts\.webhookUrl === undefined\) return;/);
  assert.match(keeper, /sendAlert\(\s*\{ webhookUrl: alerts\.webhookUrl \},/);
  assert.match(keeper, /relay webhook failed \(\$\{failure\.code\}\); using ALERT_WEBHOOK_URL as the fallback path/);
});

test('the call form the keeper uses returns at once and reports the failure afterwards', async () => {
  const lines: string[] = [];
  const log = {
    warn: (message: string) => lines.push(message),
    error: (message: string) => lines.push(message),
  };
  const hanging: typeof fetch = (_input, init) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        reject(new DOMException('The operation was aborted.', 'TimeoutError'));
      });
    });
  const webhook = createKeeperWebhook(
    { url: 'https://relay.example/keeper', token: 'test-token-not-a-real-one', timeoutMs: 60 },
    { fetchImpl: hanging, log },
  );

  const started = Date.now();
  notifyKeeper(webhook, { kind: 'liquidation_sent', subject: '0xabc', detail: 'tx 0x1' });
  const spent = Date.now() - started;
  assert.ok(spent < 50, `the call returned in ${spent} ms while the webhook was still pending`);
  assert.equal(lines.length, 0, 'nothing was reported yet, because nothing was awaited');

  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.ok(
    lines.some((line) => line.includes('webhook delivery FAILED') && line.includes('60 ms')),
    `the later failure is in the keeper log: ${lines.join(' | ')}`,
  );
});
