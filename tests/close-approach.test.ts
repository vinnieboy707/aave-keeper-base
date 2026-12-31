// PURPOSE: Test file that checks close approach.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  CLOSE_APPROACH_HEALTH_DECIMALS,
  CLOSE_APPROACH_RECEIVER,
  CLOSE_APPROACH_RESET_MARGIN,
  CLOSE_APPROACH_RESET_MARGIN_RAW,
  CLOSE_APPROACH_THRESHOLD_RAWS,
  CLOSE_APPROACH_THRESHOLDS,
  CloseApproachGuard,
  closeApproachEventFor,
  closeApproachPayloadFaults,
  closeApproachReadingFromRead,
  closeApproachWebhookConfigFromEnv,
  deliverCloseApproachAlerts,
  type CloseApproachPayload,
  type CloseApproachReading,
} from '../src/close-approach.js';
import { formatScaled, scaleThreshold } from '../src/health-exact.js';
import { createKeeperWebhook } from '../src/webhook.js';

const WATCHED = '0xe83f596297dc4ebbd97e7e17843716103cddbdf6';
const OTHER = '0x1111111111111111111111111111111111111111';
const BLOCK = 26_692_048;

function raw(value: string): bigint {
  return scaleThreshold(value, CLOSE_APPROACH_HEALTH_DECIMALS);
}

function reading(healthFactorRaw: bigint, blockNumber: number, extra: Partial<CloseApproachReading> = {}): CloseApproachReading {
  return {
    account: WATCHED,
    healthFactorRaw,
    debtBase: 3_007_414_51221247n,
    blockNumber,
    readAt: Date.UTC(2026, 11, 23, 9, 0, 0),
    ...extra,
  };
}

function payloadAt(threshold: string): CloseApproachPayload {
  const guard = new CloseApproachGuard([WATCHED]);
  guard.observe(reading(raw('1.02'), 1));
  const found = guard.observe(reading(raw(threshold), 2)).find((payload) => payload.threshold === threshold);
  if (found === undefined) throw new Error(`fixture did not cross ${threshold}`);
  return found;
}

test('the close-approach ladder names the exact 16 thresholds in code and docs', () => {
  const expected = [
    '1.01',
    '1.005',
    '1.002',
    '1.001',
    '1.0005',
    '1.0001',
    '1.00009',
    '1.00008',
    '1.00007',
    '1.00006',
    '1.00005',
    '1.00004',
    '1.00003',
    '1.00002',
    '1.00001',
    '1.0000',
  ];
  assert.deepEqual([...CLOSE_APPROACH_THRESHOLDS], expected, 'the exact close-approach threshold list must stay pinned');
  assert.equal(CLOSE_APPROACH_HEALTH_DECIMALS, 18);
  assert.equal(CLOSE_APPROACH_RECEIVER, 'chenzo');
  assert.equal(CLOSE_APPROACH_RESET_MARGIN, '0.0001');
  assert.equal(CLOSE_APPROACH_RESET_MARGIN_RAW, 100_000_000_000_000n);
  for (let index = 0; index < expected.length; index += 1) {
    assert.equal(CLOSE_APPROACH_THRESHOLD_RAWS[index], raw(expected[index] ?? ''), `raw word for ${expected[index]}`);
    if (index > 0) {
      assert.ok(
        (CLOSE_APPROACH_THRESHOLD_RAWS[index - 1] ?? 0n) > (CLOSE_APPROACH_THRESHOLD_RAWS[index] ?? 0n),
        'thresholds must descend strictly',
      );
    }
  }
  const doc = readFileSync('docs/CLOSE-APPROACH.md', 'utf8');
  for (const threshold of expected) {
    assert.ok(doc.includes(`\`${threshold}\``), `docs/CLOSE-APPROACH.md must name threshold ${threshold}`);
    assert.ok(doc.includes(raw(threshold).toString()), `docs/CLOSE-APPROACH.md must name raw ${raw(threshold).toString()} for ${threshold}`);
  }
  assert.ok(doc.includes(`\`${CLOSE_APPROACH_RESET_MARGIN}\``), 'docs must name the reset margin');
});

test('raw uint256 health is compared and formatted at full 18 decimals, never rounded', () => {
  const guard = new CloseApproachGuard([WATCHED]);
  assert.deepEqual(guard.observe(reading(raw('1.02'), 100)), []);
  const above = guard.observe(reading(raw('1.0001') + 1n, 101));
  assert.deepEqual(
    above.map((payload) => payload.threshold),
    ['1.01', '1.005', '1.002', '1.001', '1.0005'],
    'a raw health one unit above 1.0001 must not fire 1.0001; a rounded compare would',
  );
  const exact = guard.observe(reading(raw('1.0001'), 102));
  assert.equal(exact.length, 1, 'the exact 1.0001 threshold must fire once');
  const payload = exact[0];
  assert.ok(payload !== undefined);
  assert.equal(payload.threshold, '1.0001');
  assert.equal(payload.healthFactor, '1.000100000000000000', 'health must print all 18 decimals without rounding');
  assert.equal(payload.healthFactorRaw, '1000100000000000000');
  assert.equal(payload.healthDecimals, 18);
  assert.equal(payload.healthFactor, formatScaled(raw('1.0001'), 18));

  const belowGuard = new CloseApproachGuard([WATCHED]);
  belowGuard.observe(reading(raw('1.02'), 100));
  const below = belowGuard.observe(reading(raw('1.0001') - 1n, 101));
  assert.deepEqual(
    below.map((item) => item.threshold),
    ['1.01', '1.005', '1.002', '1.001', '1.0005', '1.0001'],
    'one raw unit below 1.0001 must cross 1.0001',
  );
  assert.equal(below.at(-1)?.healthFactor, '1.000099999999999999', 'below the step the payload keeps 18 exact decimals');

  const source = readFileSync('src/close-approach.ts', 'utf8');
  for (const banned of [/\bNumber\s*\(/, /\.toFixed\s*\(/, /\bparseFloat\s*\(/, /\bMath\.round\s*\(/]) {
    assert.ok(!banned.test(source), `src/close-approach.ts must not use ${String(banned)}`);
  }
});

test('a crossed step fires once and resets only after recovery above the reset margin', () => {
  const guard = new CloseApproachGuard([WATCHED]);
  assert.deepEqual(guard.observe(reading(raw('1.02'), 100)), []);
  const drop = guard.observe(reading(raw('1.0005'), 101));
  assert.deepEqual(drop.map((payload) => payload.threshold), ['1.01', '1.005', '1.002', '1.001', '1.0005']);
  assert.deepEqual(guard.observe(reading(raw('1.0005'), 102)), [], 'the same reading must not fire 1.0005 twice');
  assert.deepEqual(
    guard.observe(reading(raw('1.00055'), 103)),
    [],
    'recovery above 1.0005 but below the 0.0001 margin must not re-arm 1.0005',
  );
  assert.deepEqual(
    guard.observe(reading(raw('1.0005'), 104)),
    [],
    'a bounce that did not clear the reset margin must not fire 1.0005 again',
  );
  assert.deepEqual(guard.observe(reading(raw('1.00061'), 105)), [], 'recovery above the margin fires nothing');
  const again = guard.observe(reading(raw('1.0005'), 106));
  assert.deepEqual(again.map((payload) => payload.threshold), ['1.0005'], 'only the re-armed step fires after recovery above the margin');
});

test('a fast drop fires every crossed step in descending order and skips none', () => {
  const crossedSteps = [
    '1.01',
    '1.005',
    '1.002',
    '1.001',
    '1.0005',
    '1.0001',
    '1.00009',
    '1.00008',
    '1.00007',
    '1.00006',
    '1.00005',
    '1.00004',
    '1.00003',
  ];
  const guard = new CloseApproachGuard([WATCHED]);
  assert.deepEqual(guard.observe(reading(raw('1.02'), 100)), []);
  const crossed = guard.observe(reading(raw('1.00003'), 101));
  assert.deepEqual(
    crossed.map((payload) => payload.threshold),
    crossedSteps,
    'a fast drop must fire every step crossed, none skipped',
  );
  assert.equal(new Set(crossed.map((payload) => payload.threshold)).size, crossedSteps.length, 'no step fires twice in one drop');
  for (const payload of crossed) {
    assert.equal(payload.blockNumber, 101);
    assert.equal(payload.healthFactor, '1.000030000000000000');
    assert.equal(payload.time, '2026-12-23 01:00:00 PST');
  }
  const deep = new CloseApproachGuard([WATCHED]);
  deep.observe(reading(raw('1.02'), 1));
  const all = deep.observe(reading(raw('1.0000') - 1n, 2));
  assert.deepEqual(
    all.map((payload) => payload.threshold),
    [...CLOSE_APPROACH_THRESHOLDS],
    'a drop below 1.0000 must fire all 16 steps including 1.0000',
  );
});

test('only registered watched accounts fire and every payload field names Chenzo', async () => {
  const guard = new CloseApproachGuard([WATCHED]);
  assert.equal(guard.entryCount, 1);
  assert.deepEqual(guard.observe(reading(raw('1.0005'), 1, { account: OTHER })), [], 'an unwatched account must not fire');
  assert.deepEqual(guard.observe(reading(raw('1.02'), 1)), []);
  guard.observe(reading(raw('1.0005'), 2));
  assert.equal(guard.firedSteps(WATCHED).length, 5);
  assert.deepEqual(guard.observe(reading(raw('1.0005'), 3, { debtBase: 0n })), [], 'zero debt fires nothing');
  assert.deepEqual(guard.firedSteps(WATCHED), [], 'zero debt re-arms the steps');

  const debtBase = 3_007_414_51221247n;
  const payloads = guard.observe({
    account: WATCHED.toUpperCase(),
    chainId: 1,
    healthFactorRaw: raw('1.0001'),
    debtBase,
    blockNumber: BLOCK,
    readAt: Date.UTC(2026, 11, 23, 9, 0, 0),
  });
  assert.equal(payloads.length, 6);
  const bodies: Record<string, unknown>[] = [];
  const webhook = createKeeperWebhook(
    { url: 'https://relay.example/keeper', token: 'test-token-not-a-real-one' },
    {
      fetchImpl: async (_input, init) => {
        bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
      log: { warn: () => undefined, error: () => undefined },
    },
  );
  const summary = await deliverCloseApproachAlerts(payloads.slice(0, 1), webhook, {
    sleep: async () => undefined,
    log: { warn: () => undefined, error: () => undefined },
  });
  assert.equal(summary.sent, 1);
  assert.equal(summary.failed, 0);
  const body = bodies[0];
  assert.ok(body !== undefined);
  assert.equal(body.event, 'health_warning');
  assert.equal(body.receiver, 'chenzo');
  assert.notEqual(body.receiver, 'executor');
  assert.equal(body.alertKind, 'close_approach');
  assert.equal(body.account, WATCHED);
  assert.equal(body.healthFactor, '1.000100000000000000');
  assert.equal(body.healthFactorRaw, '1000100000000000000');
  assert.equal(body.healthDecimals, 18);
  assert.equal(body.debtBase, debtBase.toString());
  assert.equal(body.debtUsd, '3007414.51221247');
  assert.equal(body.blockNumber, BLOCK);
  assert.equal(body.threshold, '1.01');
  assert.equal(body.thresholdRaw, '1010000000000000000');
  assert.equal(body.time, '2026-12-23 01:00:00 PST');
  assert.equal(body.readAt, '2026-12-23 01:00:00 PST');
  assert.equal(body.readAtUtc, '2026-12-23T09:00:00.000Z');
  assert.equal(body.timeZone, 'America/Los_Angeles');

  const noExecutor = closeApproachWebhookConfigFromEnv({
    EXECUTOR_WEBHOOK_URL: 'https://relay.example/keeper',
    EXECUTOR_WEBHOOK_TOKEN: 'exec-token-not-real',
  });
  assert.equal(noExecutor.url, undefined);
  assert.equal(noExecutor.token, undefined);
  const keeperPair = closeApproachWebhookConfigFromEnv({
    KEEPER_WEBHOOK_URL: 'https://relay.example/keeper',
    KEEPER_WEBHOOK_TOKEN: 'phone-token-not-real',
  });
  assert.equal(keeperPair.url, 'https://relay.example/keeper');
  assert.equal(keeperPair.token, 'phone-token-not-real');
  const source = readFileSync('src/close-approach.ts', 'utf8');
  assert.ok(
    !/EXECUTOR_WEBHOOK|executorWebhookConfigFromEnv|receiver:\s*'executor'/.test(source),
    'close-approach must never read executor config or label executor',
  );
});

test('a failed close-approach send is logged at error level and retried until it succeeds', async () => {
  const payload = payloadAt('1.0005');
  const errors: string[] = [];
  const delays: number[] = [];
  let calls = 0;
  const fetchImpl: typeof fetch = async () => {
    calls += 1;
    return calls < 3
      ? new Response('relay down', { status: 500 })
      : new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  const webhook = createKeeperWebhook(
    { url: 'https://relay.example/keeper', token: 'test-token-not-a-real-one' },
    { fetchImpl, log: { warn: () => undefined, error: () => undefined } },
  );
  const summary = await deliverCloseApproachAlerts([payload], webhook, {
    maxAttempts: 3,
    retryDelayMs: 25,
    sleep: async (ms) => {
      delays.push(ms);
    },
    log: { warn: () => undefined, error: (message) => errors.push(message) },
  });
  assert.equal(calls, 3, 'a failed send must be retried until the third attempt succeeds');
  assert.deepEqual(delays, [25, 25]);
  assert.equal(summary.sent, 1);
  assert.equal(summary.failed, 0);
  assert.equal(summary.deliveries[0]?.attempts, 3);
  const failureLines = errors.filter((line) => line.includes('close-approach webhook FAILED'));
  assert.equal(failureLines.length, 2, 'each failed attempt must be logged at error level');
  assert.ok(
    failureLines.some((line) => line.includes('threshold 1.0005') && line.includes('HTTP 500')),
    'the error names the account threshold and the relay reason',
  );
});

test('a failed send that never succeeds stays loud and is counted as failed, never swallowed', async () => {
  const payload = payloadAt('1.0001');
  const errors: string[] = [];
  let calls = 0;
  const fetchImpl: typeof fetch = async () => {
    calls += 1;
    return new Response('relay still down', { status: 502 });
  };
  const webhook = createKeeperWebhook(
    { url: 'https://relay.example/keeper', token: 'test-token-not-a-real-one' },
    { fetchImpl, log: { warn: () => undefined, error: () => undefined } },
  );
  const summary = await deliverCloseApproachAlerts([payload], webhook, {
    maxAttempts: 3,
    retryDelayMs: 0,
    sleep: async () => undefined,
    log: { warn: () => undefined, error: (message) => errors.push(message) },
  });
  assert.equal(calls, 3, 'all three attempts must be made');
  assert.equal(summary.sent, 0);
  assert.equal(summary.failed, 1, 'a failed send must be counted as failed, never as sent');
  assert.equal(summary.deliveries[0]?.attempts, 3);
  assert.equal(summary.deliveries[0]?.code, 'delivery_failed');
  assert.equal(
    errors.filter((line) => line.includes('close-approach webhook FAILED for')).length,
    3,
    'every failed attempt must be logged at error level',
  );
  assert.ok(
    errors.some((line) => line.includes('close-approach webhook FAILED: 1/1 alert(s) were not delivered')),
    'the final failure must be loud',
  );
});

test('the keeper registers watched mainnet accounts and sends close-approach alerts to the phone webhook with a loud catch', () => {
  const keeper = readFileSync('src/keeper.ts', 'utf8');
  assert.ok(
    keeper.includes('new CloseApproachGuard(watchlistWebhookEntries.map((entry) => entry.account))'),
    'the keeper must register watched accounts for close-approach',
  );
  assert.ok(
    keeper.includes('deliverCloseApproachAlerts(closePayloads, webhook'),
    'the keeper must deliver close-approach alerts through the keeper phone webhook',
  );
  assert.ok(
    /deliverCloseApproachAlerts\(closePayloads, webhook[\s\S]*?\.catch\(\(err: unknown\) => \{\s*log\.error\(/.test(keeper),
    'the keeper must log a close-approach delivery defect at error level, never swallow it',
  );
  assert.ok(!keeper.includes('EXECUTOR_WEBHOOK'), 'close-approach must not alert the executor');
  const event = closeApproachEventFor(payloadAt('1.005'));
  assert.equal(event.kind, 'health_warning');
  const health = event.health as { receiver?: string; threshold?: string } | undefined;
  assert.equal(health?.receiver, 'chenzo');
  assert.equal(health?.threshold, '1.005');
});

test('no account and threshold can fire twice without a recovery strictly above the reset margin', () => {
  // 1. Directed: every step fires once at its exact raw word, stays silent
  // through any bounce that does not clear threshold + 0.0001, and fires again
  // only after health is strictly above threshold + 0.0001.
  for (let index = 0; index < CLOSE_APPROACH_THRESHOLDS.length; index += 1) {
    const threshold = CLOSE_APPROACH_THRESHOLDS[index];
    const thresholdRaw = CLOSE_APPROACH_THRESHOLD_RAWS[index];
    if (threshold === undefined || thresholdRaw === undefined) throw new Error('ladder fixture is incomplete');
    const guard = new CloseApproachGuard([WATCHED]);
    guard.observe(reading(raw('1.02'), 1));
    const first = guard.observe(reading(thresholdRaw, 2)).filter((payload) => payload.threshold === threshold);
    assert.equal(first.length, 1, `${threshold} must fire once at the exact threshold`);
    const wobble = [
      thresholdRaw,
      thresholdRaw + CLOSE_APPROACH_RESET_MARGIN_RAW - 1n,
      thresholdRaw + CLOSE_APPROACH_RESET_MARGIN_RAW,
      thresholdRaw - 1n,
    ];
    for (let step = 0; step < 32; step += 1) {
      const value = wobble[step % wobble.length];
      if (value === undefined) continue;
      const again: CloseApproachPayload[] = guard.observe(reading(value, 3 + step)).filter((payload) => payload.threshold === threshold);
      assert.deepEqual(again, [], `${threshold} fired twice without clearing the reset margin (step ${step})`);
    }
    const rearmed = guard.observe(reading(thresholdRaw + CLOSE_APPROACH_RESET_MARGIN_RAW + 1n, 40)).filter(
      (payload) => payload.threshold === threshold,
    );
    assert.deepEqual(rearmed, [], 'clearing the margin re-arms a step without firing it in the same read');
    const refire = guard.observe(reading(thresholdRaw, 41)).filter((payload) => payload.threshold === threshold);
    assert.equal(refire.length, 1, `${threshold} must fire again only after a recovery strictly above the reset margin`);
  }

  // 2. One state per account: case variants and duplicate registration are the
  // same account, and two accounts never share a fired flag.
  const shared = new CloseApproachGuard([WATCHED, WATCHED.toUpperCase(), WATCHED]);
  assert.equal(shared.entryCount, 1, 'case variants of one account must share one state');
  shared.observe(reading(raw('1.02'), 1));
  assert.equal(shared.observe(reading(raw('1.0005'), 2)).filter((payload) => payload.threshold === '1.0005').length, 1);
  assert.deepEqual(
    shared.observe(reading(raw('1.0005'), 3)).filter((payload) => payload.threshold === '1.0005'),
    [],
    'the same account must not fire 1.0005 twice',
  );
  shared.register(WATCHED);
  assert.deepEqual(
    shared.observe(reading(raw('1.0005'), 4)).filter((payload) => payload.threshold === '1.0005'),
    [],
    're-registering an account must not re-arm a fired step',
  );
  assert.deepEqual(shared.observe(reading(raw('1.0005'), 5, { account: OTHER })), [], 'an unwatched account never fires');
  const two = new CloseApproachGuard([WATCHED, OTHER]);
  two.observe(reading(raw('1.02'), 1));
  two.observe(reading(raw('1.02'), 1, { account: OTHER }));
  assert.equal(two.observe(reading(raw('1.0005'), 2)).filter((payload) => payload.threshold === '1.0005').length, 1);
  assert.equal(
    two.observe(reading(raw('1.0005'), 3)).filter((payload) => payload.threshold === '1.0005').length,
    0,
    'account A must not fire 1.0005 twice',
  );
  assert.equal(
    two.observe(reading(raw('1.0005'), 2, { account: OTHER })).filter((payload) => payload.threshold === '1.0005').length,
    1,
    'account B fires its own 1.0005 once',
  );
  assert.equal(
    two.observe(reading(raw('1.0005'), 3, { account: OTHER })).filter((payload) => payload.threshold === '1.0005').length,
    0,
    'account B must not fire 1.0005 twice',
  );

  // 3. Deterministic stress over 4,000 readings across the ladder: a repeat
  // fire fails unless the account first recovered strictly above that
  // threshold plus the reset margin.
  const accounts = [WATCHED, OTHER];
  const stress = new CloseApproachGuard(accounts);
  const firedCount = new Map<string, number>();
  const armedAgain = new Map<string, boolean>();
  const mask = (1n << 64n) - 1n;
  const healthFloor = raw('0.999');
  const healthSpan = raw('1.02') - healthFloor;
  let state = 0x9e3779b97f4a7c15n;
  for (let step = 0; step < 4000; step += 1) {
    state = (state * 6364136223846793005n + 1442695040888963407n) & mask;
    const account = accounts[Number(state & 1n)] ?? WATCHED;
    let value: bigint;
    if (step % 3 === 0) {
      const index = Number((state >> 8n) % BigInt(CLOSE_APPROACH_THRESHOLDS.length));
      const thresholdRaw = CLOSE_APPROACH_THRESHOLD_RAWS[index] ?? raw('1.0000');
      const choices = [
        thresholdRaw - 1n,
        thresholdRaw,
        thresholdRaw + 1n,
        thresholdRaw + CLOSE_APPROACH_RESET_MARGIN_RAW - 1n,
        thresholdRaw + CLOSE_APPROACH_RESET_MARGIN_RAW,
        thresholdRaw + CLOSE_APPROACH_RESET_MARGIN_RAW + 1n,
      ];
      value = choices[Number((state >> 16n) % 6n)] ?? thresholdRaw;
    } else {
      value = healthFloor + ((state >> 8n) % healthSpan);
    }
    for (let index = 0; index < CLOSE_APPROACH_THRESHOLDS.length; index += 1) {
      const threshold = CLOSE_APPROACH_THRESHOLDS[index];
      const thresholdRaw = CLOSE_APPROACH_THRESHOLD_RAWS[index];
      if (threshold === undefined || thresholdRaw === undefined) continue;
      const key = `${account}:${threshold}`;
      if (value > thresholdRaw + CLOSE_APPROACH_RESET_MARGIN_RAW && (firedCount.get(key) ?? 0) > 0) armedAgain.set(key, true);
    }
    const payloads = stress.observe(reading(value, 100 + step, { account }));
    const seen = new Set<string>();
    for (const payload of payloads) {
      assert.ok(!seen.has(payload.threshold), `duplicate ${payload.threshold} in one observation for ${account}`);
      seen.add(payload.threshold);
      const key = `${account}:${payload.threshold}`;
      const prior = firedCount.get(key) ?? 0;
      if (prior > 0) {
        assert.equal(
          armedAgain.get(key),
          true,
          `duplicate alert for ${account} threshold ${payload.threshold} at step ${step}: no recovery above threshold + 0.0001`,
        );
      }
      firedCount.set(key, prior + 1);
      armedAgain.set(key, false);
    }
  }
  assert.ok([...firedCount.values()].reduce((sum, n) => sum + n, 0) > 50, 'the stress run must actually fire alerts');
});

test('an alert can never be built, sent or delivered with a missing health, debt, block or time', async () => {
  const valid = payloadAt('1.0005');
  assert.deepEqual(closeApproachPayloadFaults(valid), [], 'the normal payload must be complete');
  assert.equal(valid.healthFactor, '1.000500000000000000');
  assert.equal(valid.healthDecimals, 18);
  assert.equal(valid.debtUsd, '3007414.51221247');
  assert.equal(valid.blockNumber, 2);
  assert.equal(valid.time, '2026-12-23 01:00:00 PST');

  const badReadings: Array<[string, Record<string, unknown>]> = [
    ['missing health', { healthFactorRaw: undefined }],
    ['negative health', { healthFactorRaw: -1n }],
    ['missing debt', { debtBase: undefined }],
    ['negative debt', { debtBase: -1n }],
    ['missing block', { blockNumber: undefined }],
    ['block zero', { blockNumber: 0 }],
    ['block NaN', { blockNumber: Number.NaN }],
    ['missing time', { readAt: undefined }],
    ['invalid time', { readAt: Number.NaN }],
  ];
  for (const [label, patch] of badReadings) {
    const guard = new CloseApproachGuard([WATCHED]);
    guard.observe(reading(raw('1.02'), 1));
    const broken = Object.assign(reading(raw('1.0005'), 2), patch);
    assert.throws(() => guard.observe(broken), `the guard must refuse a reading with ${label}`);
    assert.deepEqual(guard.firedSteps(WATCHED), [], `a reading with ${label} must not fire or change state`);
  }

  for (const field of ['healthFactor', 'healthFactorRaw', 'debtBase', 'debtUsd', 'blockNumber', 'time', 'readAt', 'readAtUtc'] as const) {
    const broken = { ...valid };
    Reflect.deleteProperty(broken, field);
    assert.ok(closeApproachPayloadFaults(broken).includes(field), `a payload missing ${field} must list it as a fault`);
    const errors: string[] = [];
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };
    const webhook = createKeeperWebhook(
      { url: 'https://relay.example/keeper', token: 'test-token-not-a-real-one' },
      { fetchImpl, log: { warn: () => undefined, error: () => undefined } },
    );
    const summary = await deliverCloseApproachAlerts([broken], webhook, {
      maxAttempts: 3,
      retryDelayMs: 0,
      sleep: async () => undefined,
      log: { warn: () => undefined, error: (message) => errors.push(message) },
    });
    assert.equal(calls, 0, `a payload missing ${field} must never reach the webhook`);
    assert.equal(summary.sent, 0);
    assert.equal(summary.failed, 1, `a payload missing ${field} must be counted as failed`);
    assert.equal(summary.deliveries[0]?.code, 'invalid_payload');
    assert.equal(summary.deliveries[0]?.attempts, 0);
    assert.ok(
      errors.some((line) => line.includes('close-approach webhook REFUSED') && line.includes(field)),
      `the refusal for ${field} must be logged at error level naming the field`,
    );
  }

  assert.ok(
    closeApproachPayloadFaults({ ...valid, healthFactor: '1.000400000000000000' }).includes('healthFactor'),
    'a health string that disagrees with the raw word must be refused',
  );
  assert.ok(closeApproachPayloadFaults({ ...valid, blockNumber: 0 }).includes('blockNumber'), 'a zero block must be refused');
  assert.ok(closeApproachPayloadFaults({ ...valid, time: '', readAt: '' }).includes('time'), 'a missing PT time must be refused');
  assert.ok(closeApproachPayloadFaults(undefined).includes('payload'), 'a missing payload must be refused');
});

test('a failed or incomplete chain read never turns into an alert', () => {
  const good = {
    account: WATCHED,
    chainId: 1,
    healthFactorRaw: raw('1.0005'),
    debtBase: 3_007_414_51221247n,
    blockNumber: BLOCK,
    readAt: Date.UTC(2026, 11, 23, 9, 0, 0),
  };
  const fromGood = closeApproachReadingFromRead(good);
  assert.ok(fromGood !== undefined, 'a complete read must make a reading');
  assert.equal(fromGood.healthFactorRaw, good.healthFactorRaw);
  assert.equal(fromGood.blockNumber, BLOCK);
  const failures: Array<[string, Parameters<typeof closeApproachReadingFromRead>[0]]> = [
    ['failed read with no health word', { ...good, healthFactorRaw: undefined }],
    ['failed read with no debt word', { ...good, debtBase: undefined }],
    ['incomplete read with no block', { ...good, blockNumber: undefined }],
    ['incomplete read with block zero', { ...good, blockNumber: 0 }],
    ['incomplete read with no read time', { ...good, readAt: undefined }],
    ['corrupt read with NaN read time', { ...good, readAt: Number.NaN }],
    ['corrupt read with negative health', { ...good, healthFactorRaw: -1n }],
    ['corrupt read with negative debt', { ...good, debtBase: -1n }],
  ];
  for (const [label, input] of failures) {
    assert.equal(closeApproachReadingFromRead(input), undefined, `${label} must never become a reading`);
  }

  const guard = new CloseApproachGuard([WATCHED]);
  assert.deepEqual(guard.observe(reading(raw('1.02'), 1)), []);
  assert.equal(
    closeApproachReadingFromRead({ ...good, healthFactorRaw: undefined }),
    undefined,
    'a failed read between two good reads must produce no alert',
  );
  const fired = guard.observe(fromGood);
  assert.deepEqual(
    fired.map((payload) => payload.threshold),
    ['1.01', '1.005', '1.002', '1.001', '1.0005'],
    'the first real drop after a failed read must still fire every crossed step once',
  );
  assert.deepEqual(guard.observe(fromGood), [], 'the failed read must not cause a second alert');

  const keeper = readFileSync('src/keeper.ts', 'utf8');
  assert.ok(
    keeper.includes('closeApproachReadingFromRead({'),
    'the keeper must build the close-approach reading through the validating helper',
  );
  assert.ok(keeper.includes('if (closeReading === undefined)'), 'the keeper must refuse an incomplete close-approach reading');
  assert.ok(
    /if \(!Number\.isInteger\(readBlock\) \|\| readBlock < 1\)/.test(keeper),
    'the keeper must refuse a missing or zero read block before either exact ladder sees it',
  );
  assert.ok(
    /if \(exact\?\.healthFactorRaw === undefined \|\| exact\.debtBase === undefined\)/.test(keeper),
    'the keeper must return before any alert when the read has no exact words',
  );
  assert.ok(
    /if \(read === undefined \|\| !read\.ok\)[\s\S]{0,200}?throw new Error/.test(keeper),
    'a failed batch read must throw and never reach warnHealth',
  );
});
