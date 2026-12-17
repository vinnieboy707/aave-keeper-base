import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  HealthWarningGuard,
  KEEPER_EVENT_KINDS,
  MAX_MESSAGE,
  buildKeeperMessage,
  createKeeperWebhook,
  healthWarningFields,
  missingWebhookWarning,
  notifyKeeper,
  readKeeperEvent,
  webhookConfigFromEnv,
} from '../src/webhook.js';
import type { KeeperEvent, WebhookResult } from '../src/webhook.js';

interface Captured {
  url: string;
  body: { event?: string; text?: string; key?: string };
  authorization: string;
}

type Logger = { warn: (m: string) => void; error: (m: string) => void };

function capture(): { log: Logger; lines: string[] } {
  const lines: string[] = [];
  return {
    lines,
    log: {
      warn: (message: string) => lines.push(`warn ${message}`),
      error: (message: string) => lines.push(`error ${message}`),
    },
  };
}

function stubFetch(
  answer: (init: RequestInit | undefined) => Promise<Response>,
): { calls: Captured[]; fetchImpl: typeof fetch; restore: () => void } {
  const calls: Captured[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    calls.push({
      url: String(input),
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as Captured['body']) : {},
      authorization: String(new Headers(init?.headers).get('authorization') ?? ''),
    });
    return answer(init);
  };
  return { calls, fetchImpl, restore: () => undefined };
}

const ok = async (): Promise<Response> => new Response(JSON.stringify({ ok: true }), { status: 200 });
const config = { url: 'https://relay.example/keeper', token: 'test-token-not-a-real-one' };

test('the phone line is one short glance, per event kind', () => {
  const line = buildKeeperMessage({ kind: 'revert', subject: 'swap leg', detail: 'gas 412000 > cap 350000' });
  assert.equal(line, '[KEEPER] REVERT: swap leg (gas 412000 > cap 350000)');
  for (const kind of KEEPER_EVENT_KINDS) {
    const text = buildKeeperMessage({ kind });
    assert.ok(text.startsWith('[KEEPER] '), `${kind} names the keeper`);
    assert.ok(!text.includes('\n'), `${kind} stays on one line`);
    assert.ok(text.length <= MAX_MESSAGE, `${kind} fits the phone`);
  }
  const long = buildKeeperMessage({ kind: 'keeper_down', subject: 'x'.repeat(500), detail: 'y'.repeat(500) });
  assert.ok(long.length <= MAX_MESSAGE, `a long event is cut to the phone, not rejected: ${long.length}`);
  assert.ok(long.endsWith(')'));
});

test('early warning fires once on entering the hot band, then once more on entering the arm band', () => {
  const guard = new HealthWarningGuard();
  const bands = { hot: 1.05, arm: 1.02 };
  const user = '0xe83f596297dc4ebbd97e7e17843716103cddbdf6';
  const events = (healthFactor: number) =>
    guard.observe(user, healthFactor, bands).map((warning) => {
      const fields = healthWarningFields(user, warning);
      return { kind: 'health_warning' as const, ...fields };
    });

  const hot = events(1.04);
  assert.deepEqual(hot, [
    {
      kind: 'health_warning',
      subject: `${user} hot band`,
      detail: 'health 1.0400000000, gap to 1.00 400.00 bps below 1.05',
    },
  ]);
  const first = hot[0];
  assert.ok(first !== undefined);
  assert.equal(
    buildKeeperMessage(first),
    `[KEEPER] health warning: ${user} hot band (health 1.0400000000, gap to 1.00 400.00 bps below 1.05)`,
  );

  const arm = events(1.01);
  assert.deepEqual(arm, [
    {
      kind: 'health_warning',
      subject: `${user} arm band`,
      detail: 'health 1.0100000000, gap to 1.00 100.00 bps below 1.02',
    },
  ]);
  assert.equal(events(1.01).length, 0, 'the next tick does not repeat either band');
});

test('health_warning adds debt and the gross 5% bonus only when debt is known', () => {
  const user = '0xe83f596297dc4ebbd97e7e17843716103cddbdf6';
  const bands = { hot: 1.05, arm: 1.02 };
  const known = new HealthWarningGuard().observe(user, 1.04, bands, 500_000);
  assert.deepEqual(known, [{ band: 'hot', threshold: 1.05, healthFactor: 1.04, debtUsd: 500_000 }]);
  const knownWarning = known[0];
  assert.ok(knownWarning !== undefined);
  const fields = healthWarningFields(user, knownWarning);
  assert.equal(fields.detail, 'health 1.0400000000, gap to 1.00 400.00 bps below 1.05, debt $500000.00, gross 5% bonus $25000.00');
  const message = buildKeeperMessage({ kind: 'health_warning', ...fields });
  assert.ok(message.includes('debt $500000.00'), 'the phone line names the debt in dollars');
  assert.ok(message.includes('gross 5% bonus $25000.00'), 'the phone line names the 5% gross bonus');

  const unknown = new HealthWarningGuard().observe(user, 1.04, bands);
  assert.deepEqual(unknown, [{ band: 'hot', threshold: 1.05, healthFactor: 1.04 }]);
  const unknownWarning = unknown[0];
  assert.ok(unknownWarning !== undefined);
  const unknownFields = healthWarningFields(user, unknownWarning);
  assert.equal(unknownFields.detail, 'health 1.0400000000, gap to 1.00 400.00 bps below 1.05');
  const unknownMessage = buildKeeperMessage({ kind: 'health_warning', ...unknownFields });
  assert.ok(!unknownMessage.includes('debt'), 'unknown debt is left out');
  assert.ok(!unknownMessage.includes('bonus'), 'unknown bonus is left out');
});

test('the health_warning phone line names the band, health value, account and a specific label', () => {
  const user = '0xe83f596297dc4ebbd97e7e17843716103cddbdf6';
  const cases = [
    { band: 'hot' as const, threshold: 1.05, healthFactor: 1.04 },
    { band: 'arm' as const, threshold: 1.02, healthFactor: 1.01 },
  ];
  for (const item of cases) {
    const fields = healthWarningFields(user, item);
    const message = buildKeeperMessage({ kind: 'health_warning', ...fields });
    const label = /^\[KEEPER\] ([^:]+):/.exec(message)?.[1];
    assert.equal(label, 'health warning', `${item.band} band needs a specific label, not missing or generic`);
    assert.ok(message.includes(user), `${item.band} band message names the account`);
    assert.ok(message.includes(`${item.band} band`), `${item.band} band message names the band`);
    assert.ok(message.includes(item.healthFactor.toFixed(10)), `${item.band} band message names the health value`);
    assert.ok(message.includes(item.threshold.toFixed(2)), `${item.band} band message names the 1.05 or 1.02 threshold`);
    assert.equal(
      message,
      `[KEEPER] health warning: ${user} ${item.band} band (health ${item.healthFactor.toFixed(10)}, gap to 1.00 ${(Math.abs(item.healthFactor - 1) * 10_000).toFixed(2)} bps below ${item.threshold.toFixed(2)})`,
    );
  }
});

test('health_warning prints health to 10 decimals, not cut to 4 or 6', () => {
  const user = '0xe83f596297dc4ebbd97e7e17843716103cddbdf6';
  const fields = healthWarningFields(user, { band: 'hot', threshold: 1.05, healthFactor: 1.0012345678 });
  assert.equal(fields.detail, 'health 1.0012345678, gap to 1.00 12.35 bps below 1.05');
  assert.ok(fields.detail.includes('1.0012345678'), 'all 10 decimals are kept');
  assert.ok(!fields.detail.includes('1.0012 below'), 'the health value is not cut to 4 decimals');
  assert.ok(!fields.detail.includes('1.001235 below'), 'the health value is not cut to 6 decimals');
});

test('health_warning adds the gap to 1.00 in bps from the same 10-decimal health value', () => {
  const user = '0xe83f596297dc4ebbd97e7e17843716103cddbdf6';
  const above = healthWarningFields(user, { band: 'hot', threshold: 1.05, healthFactor: 1.0006662325 });
  assert.equal(above.detail, 'health 1.0006662325, gap to 1.00 6.66 bps below 1.05');
  const below = healthWarningFields(user, { band: 'arm', threshold: 1.02, healthFactor: 0.9993337675 });
  assert.equal(below.detail, 'health 0.9993337675, gap to 1.00 6.66 bps below 1.02');
});

test('health warning resets after health rises back above the band', () => {
  const guard = new HealthWarningGuard();
  const bands = { hot: 1.05, arm: 1.02 };
  const user = '0xe83f596297dc4ebbd97e7e17843716103cddbdf6';
  assert.deepEqual(guard.observe(user, 1.04, bands).map((w) => w.band), ['hot']);
  assert.deepEqual(guard.observe(user, 1.06, bands), [], 'above both bands clears the guard');
  assert.deepEqual(guard.observe(user, 1.04, bands).map((w) => w.band), ['hot'], 'entering the hot band fires again');
  assert.deepEqual(guard.observe(user, 1.01, bands).map((w) => w.band), ['arm'], 'entering the arm band fires again');
  assert.deepEqual(guard.observe(user, 1.03, bands), [], 'rising above the arm band clears only the arm band');
  assert.deepEqual(guard.observe(user, 1.01, bands).map((w) => w.band), ['arm'], 'the arm band fires again after recovery');
});

test('a health_warning event with an action field is still refused as report-only', async () => {
  const { lines, log } = capture();
  const stub = stubFetch(ok);
  const webhook = createKeeperWebhook(config, { fetchImpl: stub.fetchImpl, log });
  const result = await webhook.send({
    kind: 'health_warning',
    subject: '0xe83f596297dc4ebbd97e7e17843716103cddbdf6 hot band',
    detail: 'health 1.0400 below 1.05',
    action: 'send',
  });
  assert.equal(result.sent, false);
  assert.equal(result.code, 'action_refused');
  assert.equal(stub.calls.length, 0, 'a health warning cannot carry an action');
  assert.ok(lines.some((line) => line.startsWith('error')));
});

test('an event that asks for a send is refused, and nothing is sent', async () => {
  const { lines, log } = capture();
  const stub = stubFetch(ok);
  const webhook = createKeeperWebhook(config, { fetchImpl: stub.fetchImpl, log });
  const asked: unknown[] = [
    { kind: 'liquidation_sent', subject: 'position', action: 'send' },
    { kind: 'liquidation_sent', send: true },
    { kind: 'liquidation_sent', sign: 'yes' },
    { kind: 'liquidation_sent', calldata: '0xdead' },
    { kind: 'liquidation_sent', privateKey: '0xabc' },
    { kind: 'liquidation_sent', tx: { to: '0x1', value: 1 } },
  ];
  for (const event of asked) {
    const result = await webhook.send(event);
    assert.equal(result.sent, false);
    assert.equal(result.code, 'action_refused');
  }
  assert.equal(stub.calls.length, 0, 'no HTTP call for an event that asks to move money');
  assert.equal(lines.filter((line) => line.startsWith('error')).length, asked.length, 'every refusal is loud');
});

test('an unknown event name is refused by name', async () => {
  const { log } = capture();
  const webhook = createKeeperWebhook(config, { fetchImpl: stubFetch(ok).fetchImpl, log });
  const result = await webhook.send({ kind: 'transfer_funds', subject: '0x1' });
  assert.equal(result.code, 'unknown_kind');
  assert.match(result.detail, /transfer_funds/);
});

test('a valid event posts one JSON body with the token in the header only', async () => {
  const { log } = capture();
  const stub = stubFetch(ok);
  const webhook = createKeeperWebhook(config, { fetchImpl: stub.fetchImpl, log });
  const result = await webhook.send({ kind: 'liquidation_found', subject: '0xabc', detail: 'profit $1.20' });
  assert.equal(result.sent, true);
  assert.equal(stub.calls.length, 1);
  const call = stub.calls[0];
  assert.ok(call);
  assert.equal(call.url, config.url);
  assert.equal(call.authorization, `Bearer ${config.token}`);
  assert.equal(call.body.event, 'liquidation_found');
  assert.equal(call.body.text, '[KEEPER] liquidation found: 0xabc (profit $1.20)');
  assert.equal(call.body.key, 'liquidation_found|0xabc');
  assert.ok(!JSON.stringify(call.body).includes(config.token), 'the token is never in the message');
});

test('a repeated event is deduped inside the window and sent again after it', async () => {
  const { lines, log } = capture();
  const stub = stubFetch(ok);
  let at = 1_000_000;
  const webhook = createKeeperWebhook({ ...config, dedupeMs: 600_000 }, { fetchImpl: stub.fetchImpl, log, now: () => at });
  const event: KeeperEvent = { kind: 'health_read_failed', subject: 'borrowers' };
  assert.equal((await webhook.send(event)).code, 'sent');
  at += 1_000;
  const again = await webhook.send(event);
  assert.equal(again.code, 'duplicate');
  assert.equal(stub.calls.length, 1, 'one failing event does not ring the phone every loop');
  assert.ok(lines.some((line) => line.startsWith('warn webhook deduped')), 'the drop is in the keeper log');
  at += 600_000;
  assert.equal((await webhook.send(event)).code, 'sent');
  assert.equal(stub.calls.length, 2);
});

test('the flood limit stops the phone after the hourly cap', async () => {
  const { lines, log } = capture();
  const stub = stubFetch(ok);
  let at = 2_000_000;
  const webhook = createKeeperWebhook({ ...config, maxPerHour: 2 }, { fetchImpl: stub.fetchImpl, log, now: () => at });
  const results: WebhookResult[] = [];
  for (const subject of ['a', 'b', 'c']) {
    at += 1_000;
    results.push(await webhook.send({ kind: 'revert', subject }));
  }
  assert.deepEqual(results.map((result) => result.code), ['sent', 'sent', 'rate_limited']);
  assert.equal(stub.calls.length, 2);
  assert.ok(lines.some((line) => line.startsWith('error webhook rate limit hit')), 'hitting the cap is loud');
});

test('a relay that answers an error is reported and never thrown', async () => {
  const { lines, log } = capture();
  const stub = stubFetch(async () => new Response('nope', { status: 500 }));
  const webhook = createKeeperWebhook(config, { fetchImpl: stub.fetchImpl, log });
  const result = await webhook.send({ kind: 'gas_problem', subject: 'operator' });
  assert.equal(result.sent, false);
  assert.equal(result.code, 'delivery_failed');
  assert.match(result.detail, /HTTP 500/);
  assert.ok(lines.some((line) => line.includes('webhook delivery FAILED')), 'a failed send is in the keeper log');
});

test('a relay health failure keeps the alert webhook as the fallback path', async () => {
  const { log } = capture();
  const seen: { event: string; subject?: string; code: string; detail: string }[] = [];
  const fallback = (event: KeeperEvent, failure: WebhookResult): void => {
    seen.push({ event: event.kind, subject: event.subject, code: failure.code, detail: failure.detail });
  };

  const unhealthy = createKeeperWebhook(config, {
    fetchImpl: stubFetch(async () => new Response('bad gateway', { status: 502 })).fetchImpl,
    log,
    fallback,
  });
  const httpFailure = await unhealthy.send({ kind: 'revert', subject: 'swap leg' });
  assert.equal(httpFailure.code, 'delivery_failed');

  const unreachable = createKeeperWebhook(config, {
    fetchImpl: stubFetch(async () => { throw new TypeError('relay unreachable'); }).fetchImpl,
    log,
    fallback,
  });
  const networkFailure = await unreachable.send({ kind: 'keeper_down', subject: 'loop' });
  assert.equal(networkFailure.code, 'delivery_failed');

  assert.equal(seen.length, 2, 'both relay health failures call the fallback');
  assert.deepEqual(seen.map((row) => [row.event, row.subject, row.code]), [
    ['revert', 'swap leg', 'delivery_failed'],
    ['keeper_down', 'loop', 'delivery_failed'],
  ]);
  assert.match(seen[0]?.detail ?? '', /HTTP 502/);
  assert.match(seen[1]?.detail ?? '', /relay unreachable/);
});

test('a down relay or a 401 on the signed call raises the fallback alert at once', async () => {
  const { log } = capture();
  const cases = [
    {
      name: 'edge down',
      fetchImpl: stubFetch(async () => { throw new TypeError('relay unreachable'); }).fetchImpl,
      event: { kind: 'keeper_down' as const, subject: 'loop' },
      detail: /relay unreachable/,
    },
    {
      name: 'signed call 401',
      fetchImpl: stubFetch(async () => new Response('{"ok":false,"error":"bad or missing token"}', { status: 401 })).fetchImpl,
      event: { kind: 'revert' as const, subject: 'swap leg' },
      detail: /HTTP 401/,
    },
  ];
  for (const row of cases) {
    const order: string[] = [];
    const seen: { event: string; code: string; detail: string }[] = [];
    const webhook = createKeeperWebhook(config, {
      fetchImpl: row.fetchImpl,
      log,
      fallback: async (event, failure) => {
        await Promise.resolve();
        seen.push({ event: event.kind, code: failure.code, detail: failure.detail });
        order.push('alert');
      },
    });
    const result = await webhook.send(row.event);
    order.push('returned');
    assert.equal(result.code, 'delivery_failed', `${row.name} must report delivery_failed`);
    assert.match(result.detail, row.detail);
    assert.deepEqual(order, ['alert', 'returned'], `${row.name} must raise the alert before send returns`);
    assert.equal(seen.length, 1);
    assert.equal(seen[0]?.event, row.event.kind);
    assert.equal(seen[0]?.code, 'delivery_failed');
    assert.match(seen[0]?.detail ?? '', row.detail);
  }
});

test('a relay that hangs times out, so the trade path is never held', async () => {
  const { log } = capture();
  const hanging: typeof fetch = (_input, init) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        reject(new DOMException('The operation was aborted.', 'TimeoutError'));
      });
    });
  const webhook = createKeeperWebhook({ ...config, timeoutMs: 20 }, { fetchImpl: hanging, log });
  const started = Date.now();
  const result = await webhook.send({ kind: 'keeper_restart', subject: 'pm2' });
  const spent = Date.now() - started;
  assert.equal(result.code, 'timeout');
  assert.ok(spent < 2_000, `the send gave up in ${spent} ms`);
});

test('notifyKeeper returns at once and reports a fault in the log', async () => {
  const { lines } = capture();
  const originalError = console.error;
  console.error = (message?: unknown) => lines.push(`console ${String(message)}`);
  try {
    const stuck = { send: () => new Promise<WebhookResult>(() => undefined) };
    assert.equal(notifyKeeper(stuck, { kind: 'revert' }), undefined);
    const broken = { send: () => Promise.reject(new Error('a defect in the promise')) };
    notifyKeeper(broken, { kind: 'revert' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.ok(
      lines.some((line) => line.includes('webhook path FAILED outside the send')),
      'a defect outside send is named, not swallowed',
    );
  } finally {
    console.error = originalError;
  }
});

test('a half-configured webhook refuses at startup instead of sending nowhere', () => {
  assert.throws(() => webhookConfigFromEnv({ KEEPER_WEBHOOK_URL: 'https://x/keeper' } as NodeJS.ProcessEnv), /half-configured/);
  assert.throws(() => webhookConfigFromEnv({ KEEPER_WEBHOOK_TOKEN: 't' } as NodeJS.ProcessEnv), /half-configured/);
  const off = webhookConfigFromEnv({} as NodeJS.ProcessEnv);
  assert.equal(off.url, undefined);
  assert.equal(off.maxPerHour, 20);
});

test('an unset keeper webhook pair warns at startup and in readiness', () => {
  const warning = missingWebhookWarning(webhookConfigFromEnv({} as NodeJS.ProcessEnv));
  assert.ok(warning !== undefined, 'an unset webhook pair must produce a warning');
  assert.match(warning, /KEEPER_WEBHOOK_URL or KEEPER_WEBHOOK_TOKEN is missing/);
  assert.match(warning, /alerts will not reach the phone/);
  const preflight = readFileSync('scripts/preflight.ts', 'utf8');
  assert.match(preflight, /missingWebhookWarning\(webhookConfigFromEnv\(\)\)/, 'preflight must warn on missing settings');
  assert.match(preflight, /console\.warn\(/, 'preflight must print the warning loudly');
  const keeper = readFileSync('src/keeper.ts', 'utf8');
  assert.match(keeper, /missingWebhookWarning\(webhookConfig\)/, 'keeper startup must warn on missing settings');
  assert.match(keeper, /log\.warn\(webhookWarning\)/, 'keeper startup must log the warning');
});

test('an unconfigured host reports the event in the log and sends nothing', async () => {
  const { lines, log } = capture();
  const stub = stubFetch(ok);
  const webhook = createKeeperWebhook({}, { fetchImpl: stub.fetchImpl, log });
  const result = await webhook.send({ kind: 'liquidation_sent', subject: '0xabc' });
  assert.equal(result.code, 'unconfigured');
  assert.equal(stub.calls.length, 0);
  assert.ok(lines.some((line) => line.includes('webhook not configured')), 'a missing channel is loud');
});

test('readKeeperEvent is total: bad shapes are refused, not thrown', () => {
  assert.equal(readKeeperEvent(null).ok, false);
  assert.equal(readKeeperEvent([{ kind: 'revert' }]).ok, false);
  assert.equal(readKeeperEvent({ kind: 'revert', subject: 7 }).ok, false);
  const good = readKeeperEvent({ kind: 'send_refused', subject: 'policy', detail: 'cap' });
  assert.equal(good.ok, true);
  if (good.ok) assert.equal(good.message, '[KEEPER] send REFUSED: policy (cap)');
});

test('this module cannot sign or send: it holds no signer and no transaction call', () => {
  const source = readFileSync('src/webhook.ts', 'utf8');
  for (const forbidden of ['from \'viem\'', 'signTransaction', 'sendRawTransaction', 'writeContract', 'sendTransaction', 'walletClient']) {
    assert.ok(!source.includes(forbidden), `webhook path must not contain ${forbidden}`);
  }
});

test('every KEEPER_EVENT_KINDS event is named in docs/WEBHOOKS.md', () => {
  const doc = readFileSync(new URL('../docs/WEBHOOKS.md', import.meta.url), 'utf8');
  for (const kind of KEEPER_EVENT_KINDS) {
    assert.ok(doc.includes(kind), `${kind} is missing from docs/WEBHOOKS.md`);
  }
});

test('health_warning descriptions in docs/WEBHOOKS.md say health prints with 10 decimals and the gap to 1.00 in bps', () => {
  const doc = readFileSync(new URL('../docs/WEBHOOKS.md', import.meta.url), 'utf8');
  const descriptions = doc
    .split('\n')
    .filter(
      (line) =>
        line.startsWith('| `health_warning` | A priority or watchlist account') ||
        line.startsWith('`health_warning` reports only'),
    );
  assert.equal(descriptions.length, 2, 'docs/WEBHOOKS.md must have both health_warning descriptions');
  for (const line of descriptions) {
    assert.match(line, /10 decimals/, 'health_warning description must say 10 decimals');
    assert.match(
      line,
      /(?:prints the health value|health printed) with 10 decimals/,
      'health_warning description must say health prints with 10 decimals',
    );
    assert.match(
      line,
      /gap to 1\.00 in basis points/,
      'health_warning description must say the gap to 1.00 in basis points',
    );
  }
});
