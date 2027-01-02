// PURPOSE: Test file that checks keeper webhook wiring.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { KEEPER_EVENT_KINDS, createKeeperWebhook, notifyKeeper } from '../src/webhook.js';

const keeper = readFileSync('src/keeper.ts', 'utf8');

test('eleven events, twenty-one calls, and not one of them awaited', () => {
  const calls = keeper.match(/\bnotifyKeeper\(/g) ?? [];
  assert.equal(calls.length, 21, `the keeper path has ${calls.length} notifyKeeper call(s)`);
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

test('every failure path keeps its loud outcome: alert, ladder record, or non-zero refusal', () => {
  const read = (path: string): string => readFileSync(path, 'utf8');
  const fatal = read('src/fatal.ts');
  const webhook = read('src/webhook.ts');
  const loop = read('src/loop.ts');
  const accuracy = read('src/accuracy.ts');
  const bundlePreflight = read('src/bundle-preflight.ts');
  const index = read('src/index.ts');
  const signer = read('src/signer.ts');
  const preflight = read('scripts/preflight.ts');

  // 1. RPC read failure: a failed account read sends health_read_failed, a failed
  // sweep throws instead of reporting zero, and the ladder retries and records FAILED.
  assert.ok(keeper.includes("notifyKeeper(webhook, { kind: 'health_read_failed', subject: String(user), detail: message });"));
  assert.ok(keeper.includes('position reads are failing (${failed}/${users.length} this sweep)'));
  assert.ok(accuracy.includes('Reading.failed(this.target, this.attempts,'));
  assert.ok(accuracy.includes('if (!this.ok) return `FAILED: ${this.error}`;'));

  // 2. Gas or balance short: unreadable gas and ETH price alert through the
  // webhook, the balance read and balanceShort refusals alert balance_problem,
  // and preflight exits non-zero on a short keeper.
  assert.ok(keeper.includes("notify('warn', 'gas price unreadable, opportunities skipped this tick'"));
  assert.ok(keeper.includes("kind: 'gas_problem', subject: 'gas price'"));
  assert.ok(keeper.includes("kind: 'gas_problem', subject: 'eth_usd_unavailable'"));
  assert.ok(keeper.includes("kind: 'balance_problem', subject: 'payout balance'"));
  assert.ok(keeper.includes("kind: 'balance_problem', subject: 'payout snapshot block'"));
  assert.ok(keeper.includes("kind: 'balance_problem', subject: 'contract owner'"));
  assert.ok(keeper.includes("kind: 'balance_problem', subject: 'operator balance'"));
  assert.ok(keeper.includes("appendAudit({ event: 'refused', rule: 'balanceShort'"));
  assert.ok(keeper.includes("appendAudit({ event: 'refused', rule: 'balance',"));
  assert.ok(preflight.includes('if (failed.length > 0) {') && preflight.includes('process.exitCode = 1;'));

  // 3. Simulation revert: the keeper catches the failed send, records the
  // failure and alerts when it is our fault; a bundle preflight refusal is
  // audited, throws and never posts to a relay.
  assert.ok(keeper.includes("notify('error', 'liquidation failed'"));
  assert.ok(keeper.includes('state = recordFailure(policy, state);'));
  assert.ok(keeper.includes('appendAudit({ event: \'failure\''));
  assert.ok(keeper.includes('bundle refused before the relay'));
  assert.ok(keeper.includes('refused: guarded.record.code,'));
  assert.ok(bundlePreflight.includes("const where = input.targetBlock > 0 ? ` at block ${input.targetBlock}` : '';"));
  assert.ok(bundlePreflight.includes('return `the signed call reverts${where}: ${message}`;'));
  assert.ok(bundlePreflight.includes('if (!record.ok) return { record, posted: false };'));

  // 4. Webhook send failure: the error is logged, returned as a code and sent to
  // the alert fallback; the notification path itself records its own failure.
  assert.ok(webhook.includes('log.error(`webhook delivery FAILED (${read.event.kind}): ${detail}`);'));
  assert.ok(webhook.includes('await runFallback(read.event, failed);'));
  assert.ok(webhook.includes("const failed = refuse(timedOut ? 'timeout' : 'delivery_failed', detail);"));
  assert.ok(webhook.includes('webhook path FAILED outside the send'));

  // 5. Supabase emit failure: emit returns a named failure, every caller checks
  // the result, and the fee-ledger write logs and alerts a failed write.
  assert.ok(loop.includes('return { ok: false, reason:'));
  assert.ok(loop.includes('unreachable: ${describe(err, resolved.target.key)}'));
  assert.ok(index.includes('if (!sent.ok) log.warn(`shared log heartbeat not written: ${sent.reason}`);'));
  assert.ok(index.includes('if (!sent.ok) log.warn(`shared log head row not written: ${sent.reason}`);'));
  assert.ok(index.includes('if (!stopped.ok) log.warn(`shared log stopped row not written: ${stopped.reason}`);'));
  assert.ok(keeper.includes('if (!sent.ok) log.warn(`shared log revert row not written'));
  assert.ok(keeper.includes('if (!sent.ok) log.warn(`shared log fill row not written'));
  assert.ok(keeper.includes('log.error(`fee ledger write FAILED for ${send.hash}'));
  assert.ok(keeper.includes("notify('error', 'fee ledger write failed'"));
  assert.ok(read('src/supabase.ts').includes('fee_ledger insert failed'));

  // 6. Signer or config failure: the signer refuses loudly; startup errors take
  // the fatal path: audit, alert and exit 1.
  assert.ok(signer.includes('two signing sources is ambiguous'));
  assert.ok(fatal.includes('sink.audit({ event: socketRace ? \'socket-race\' : \'fatal\', kind, error: message });'));
  assert.ok(fatal.includes('sink.alert({ level: \'error\', message: `keeper crashed: ${message}`, meta: { kind } })'));
  assert.ok(fatal.includes('sink.exit(1);'));
  assert.ok(index.includes('installFatalHandlers(fatalSink);'));
  assert.ok(index.includes("await handleFatal(fatalSink, 'main', err, { halt: false });"));

  // 7. Preflight refusal: the bundle preflight returns a code and a plain
  // message, and scripts/preflight.ts prints FAIL and exits non-zero.
  assert.ok(bundlePreflight.includes("export type PreflightCode ="));
  assert.ok(bundlePreflight.includes('code: PreflightCode | \'ok\';'));
  assert.ok(bundlePreflight.includes('failed?: string;'));
  assert.ok(preflight.includes('const label = entry.ok ? (entry.skipped === true ? \'SKIP\' : \'PASS\') : \'FAIL\';'));
});
