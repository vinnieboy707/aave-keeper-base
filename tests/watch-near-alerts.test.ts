// PURPOSE: Test file that checks watch near alerts.test for aave-keeper-base.
/**
 * Near-line webhook alert guards. They pin the exact bigint 0.002 ladder,
 * full-precision health payloads, once-per-crossing dedupe, exact speed math,
 * dive-start / faster-dive, failed reads staying failed, restart state, and
 * executor-only delivery that refuses phone destinations.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  HEALTH_THRESHOLDS,
  NEAR_HEALTH_LADDER,
  buildHealthLadder,
  buildHealthPayload,
  formatLosAngelesTime,
  formatScaled,
  scaleThreshold,
  type ExactAccountHealth,
} from '../src/health-exact.js';
import {
  RELAY_KEEPER_URL,
  WATCH_NEAR_ALERTS_SCHEMA,
  assertExecutorDestination,
  buildWatchNearAlertEntries,
  createExecutorWebhook,
  deliverWatchNearAlerts,
  executorWebhookConfigFromEnv,
  parseWatchNearAlertsState,
  processWatchNearRead,
  serializeWatchNearAlertsState,
  type WatchNearAlertsState,
  type WatchNearInput,
  type WatchNearReadFile,
} from '../src/watch-near-alerts.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const USER = '0x00000000000000000000000000000000000000a1';
const OTHER = '0x00000000000000000000000000000000000000a2';
const POOL = '0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2';
const T0 = Date.UTC(2026, 11, 21, 0, 0, 0);
const WATCH: WatchNearInput = { chain: { id: 1 }, pool: POOL, accounts: [{ address: USER }] };

function raw(health: string): bigint {
  return scaleThreshold(health, 18);
}

function read(
  health: string,
  atMs: number,
  overrides: Partial<WatchNearReadFile['accounts'] extends readonly (infer R)[] | undefined ? R : never> = {},
): WatchNearReadFile {
  return {
    chain: { id: 1 },
    pool: POOL,
    block: String(100 + Math.floor((atMs - T0) / 12_000)),
    readAt: new Date(atMs).toISOString(),
    accounts: [
      {
        address: USER,
        ok: true,
        healthRaw: raw(health).toString(),
        healthFactor: formatScaled(raw(health), 18),
        debtUsd: '25000.00000000',
        block: String(100 + Math.floor((atMs - T0) / 12_000)),
        ...overrides,
      },
    ],
  };
}

function processAt(health: string, atMs: number, previous?: WatchNearAlertsState | null, watch: WatchNearInput = WATCH) {
  return processWatchNearRead({ watchNear: watch, read: read(health, atMs), previous });
}

test('near ladder is exactly 0.002 from 1.10 to 1.00 in bigint, with the exact 1.00 line, and covers all 2,593 accounts', () => {
  assert.equal(NEAR_HEALTH_LADDER.length, 51);
  assert.equal(NEAR_HEALTH_LADDER[0], '1.10');
  assert.equal(NEAR_HEALTH_LADDER[1], '1.098');
  assert.equal(NEAR_HEALTH_LADDER[9], '1.082');
  assert.equal(NEAR_HEALTH_LADDER[49], '1.002');
  assert.equal(NEAR_HEALTH_LADDER[50], '1.00');
  assert.equal(new Set(NEAR_HEALTH_LADDER).size, 51);
  assert.deepEqual(NEAR_HEALTH_LADDER, buildHealthLadder('1.10', '1.00', '0.002'));
  let previousRaw: bigint | undefined;
  for (const step of NEAR_HEALTH_LADDER) {
    const stepRaw = scaleThreshold(step, 18);
    assert.equal(stepRaw % (2n * 10n ** 15n), 0n, `${step} is an exact 0.002 step at 18 decimals`);
    if (previousRaw !== undefined) assert.equal(previousRaw - stepRaw, 2n * 10n ** 15n, `${step} differs by exactly 0.002`);
    previousRaw = stepRaw;
  }
  assert.equal(scaleThreshold('1.00', 18), 1_000_000_000_000_000_000n, 'the exact 1.00 line is not rounded');
  assert.deepEqual([...HEALTH_THRESHOLDS], ['1.05', '1.02', '1.00'], 'existing per-account thresholds stay intact');

  const watchNear = JSON.parse(readFileSync(join(ROOT, 'data', 'liquidation-scout', 'watch-near.json'), 'utf8')) as WatchNearInput;
  assert.equal(watchNear.accounts.length, 2593);
  const entries = buildWatchNearAlertEntries(watchNear);
  assert.equal(entries.length, 2593);
  assert.equal(new Set(entries.map((entry) => entry.account)).size, 2593);
  for (const entry of entries) {
    assert.deepEqual([...entry.thresholds], [...NEAR_HEALTH_LADDER]);
    assert.equal(entry.enabled, true);
    assert.equal(entry.chainId, 1);
  }
});

test('ladder crossings compare exact bigint values: one unit across 1.002 fires, one unit below or a float does not', () => {
  const threshold = raw('1.002');
  // 1.002000000000000001 > 1.002: a float compare sees both as the same Number and misses the crossing.
  assert.equal(Number(threshold + 1n) > Number(threshold), false, 'a float compare misses this one-unit crossing');
  const above = processWatchNearRead({
    watchNear: WATCH,
    read: read('1.002', T0, { healthRaw: (threshold + 1n).toString() }),
  });
  const crossed = processWatchNearRead({
    watchNear: WATCH,
    read: read('1.002', T0 + 60_000, { healthRaw: threshold.toString() }),
    previous: above.state,
  });
  assert.deepEqual(
    crossed.alerts.filter((alert) => alert.alertKind === 'ladder').map((alert) => alert.threshold),
    ['1.002'],
  );
  const ladder = crossed.alerts.find((alert) => alert.alertKind === 'ladder');
  assert.equal(ladder?.thresholdRaw, '1002000000000000000');
  assert.equal(ladder?.healthFactor, '1.002000000000000000');
  assert.equal(ladder?.healthFactorRaw, '1002000000000000000');
  assert.equal(ladder?.healthDecimals, 18);

  const below = processWatchNearRead({
    watchNear: WATCH,
    read: read('1.002', T0, { healthRaw: (threshold - 1n).toString() }),
  });
  const staysBelow = processWatchNearRead({
    watchNear: WATCH,
    read: read('1.002', T0 + 60_000, { healthRaw: (threshold - 1n).toString() }),
    previous: below.state,
  });
  assert.deepEqual(staysBelow.alerts.filter((alert) => alert.alertKind === 'ladder'), []);
});

test('a ladder step fires once per crossing, re-arms only after health rises above it, and each account has its own only-once guard', () => {
  const baseline = processAt('1.0168', T0);
  assert.equal(baseline.alerts.length, 0, 'the first read is a baseline, not a crossing');
  assert.ok(baseline.state.accounts[USER]?.firedSteps.includes('1.018'));
  assert.equal(baseline.state.accounts[USER]?.firedSteps.includes('1.016'), false);

  const first = processAt('1.016', T0 + 60_000, baseline.state);
  assert.deepEqual(first.alerts.filter((alert) => alert.alertKind === 'ladder').map((alert) => alert.threshold), ['1.016']);
  const sameAgain = processAt('1.016', T0 + 120_000, first.state);
  assert.deepEqual(sameAgain.alerts.filter((alert) => alert.alertKind === 'ladder'), [], 'the same step never fires twice');

  const leap = processAt('1.013', T0 + 180_000, first.state);
  assert.deepEqual(leap.alerts.filter((alert) => alert.alertKind === 'ladder').map((alert) => alert.threshold), ['1.014']);
  const recovered = processAt('1.017', T0 + 240_000, leap.state);
  assert.equal(recovered.alerts.some((alert) => alert.alertKind === 'ladder'), false);
  assert.equal(recovered.state.accounts[USER]?.firedSteps.includes('1.016'), false, 'rising above 1.016 re-arms it');
  const secondCrossing = processAt('1.016', T0 + 300_000, recovered.state);
  assert.deepEqual(
    secondCrossing.alerts.filter((alert) => alert.alertKind === 'ladder').map((alert) => alert.threshold),
    ['1.016'],
    'a new downward crossing after recovery fires once',
  );

  const secondAccount = '0x00000000000000000000000000000000000000b2';
  const two = { ...WATCH, accounts: [{ address: USER }, { address: secondAccount }] };
  const readTwo: WatchNearReadFile = {
    chain: { id: 1 },
    pool: POOL,
    block: '200',
    readAt: new Date(T0).toISOString(),
    accounts: [
      { address: USER, ok: true, healthRaw: raw('1.0168').toString(), debtUsd: '1.00000000', block: '200' },
      { address: secondAccount, ok: true, healthRaw: raw('1.0168').toString(), debtUsd: '2.00000000', block: '200' },
    ],
  };
  const baseTwo = processWatchNearRead({ watchNear: two, read: readTwo });
  const fallTwo = processWatchNearRead({
    watchNear: two,
    read: { ...readTwo, block: '201', readAt: new Date(T0 + 60_000).toISOString() },
    previous: baseTwo.state,
  });
  assert.equal(fallTwo.alerts.filter((alert) => alert.alertKind === 'ladder').length, 0);
  const oneCrosses = processWatchNearRead({
    watchNear: two,
    read: {
      ...readTwo,
      block: '202',
      readAt: new Date(T0 + 120_000).toISOString(),
      accounts: [
        { address: USER, ok: true, healthRaw: raw('1.016').toString(), debtUsd: '1.00000000', block: '202' },
        { address: secondAccount, ok: true, healthRaw: raw('1.015').toString(), debtUsd: '2.00000000', block: '202' },
      ],
    },
    previous: fallTwo.state,
  });
  assert.deepEqual(
    oneCrosses.alerts.filter((alert) => alert.alertKind === 'ladder').map((alert) => [alert.account, alert.threshold]),
    [
      [USER, '1.016'],
      [secondAccount, '1.016'],
    ],
  );
});

test('speed carries exact health change per hour and per minute, dive-start fires from flat, and faster-dive fires when speed jumps', () => {
  const baseline = processAt('1.0160', T0);
  const hourLater = processAt('1.0060', T0 + 3_600_000, baseline.state);
  const speed = hourLater.alerts.find((alert) => alert.alertKind === 'speed');
  assert.ok(speed, 'one falling read produces a speed alert');
  assert.equal(speed.healthChangePerHour, '-0.010000000000000000');
  assert.equal(speed.healthChangePerMinute, '-0.000166666666666666', 'per-minute is exact truncated bigint, not a swapped or float value');
  assert.equal(speed.previousHealthFactor, '1.016000000000000000');
  assert.equal(speed.previousHealthFactorRaw, '1016000000000000000');
  assert.equal(speed.healthFactor, '1.006000000000000000');
  assert.ok(hourLater.alerts.some((alert) => alert.alertKind === 'dive_start'), 'flat baseline start falling fires dive-start');
  assert.equal(hourLater.alerts.some((alert) => alert.alertKind === 'faster_dive'), false);

  const thirtyLater = processAt('1.0000', T0 + 5_400_000, hourLater.state);
  const faster = thirtyLater.alerts.find((alert) => alert.alertKind === 'faster_dive');
  assert.ok(faster, 'speed jump from -0.0100/h to -0.0120/h fires faster-dive');
  assert.equal(faster.previousSpeedPerHour, '-0.010000000000000000');
  assert.equal(faster.healthChangePerHour, '-0.012000000000000000');
  assert.equal(faster.healthChangePerMinute, '-0.000200000000000000');
  assert.equal(thirtyLater.alerts.some((alert) => alert.alertKind === 'dive_start'), false, 'already diving, not a new dive-start');

  const flatStart = processAt('1.0160', T0);
  const stillFlat = processAt('1.0160', T0 + 3_600_000, flatStart.state);
  assert.equal(stillFlat.alerts.some((alert) => alert.alertKind === 'speed'), false, 'zero speed is not a falling speed alert');
  assert.equal(stillFlat.state.accounts[USER]?.diving, false);
  const startsFalling = processAt('1.0140', T0 + 7_200_000, stillFlat.state);
  const dive = startsFalling.alerts.find((alert) => alert.alertKind === 'dive_start');
  assert.ok(dive, 'an account that was flat starts falling');
  assert.equal(dive.healthChangePerHour, '-0.002000000000000000');
  assert.equal(dive.healthChangePerMinute, '-0.000033333333333333');
});

test('a failed read never becomes a zero: it keeps the last state, fires no alert, and is reported failed', () => {
  const baseline = processAt('1.0160', T0);
  const failedRead: WatchNearReadFile = {
    chain: { id: 1 },
    pool: POOL,
    block: '999',
    readAt: new Date(T0 + 3_600_000).toISOString(),
    accounts: [
      { address: USER, ok: false, healthRaw: '0', healthFactor: '0.000000000000000000', debtUsd: '0.00000000', error: 'HTTP 429' },
    ],
  };
  const afterFailure = processWatchNearRead({ watchNear: WATCH, read: failedRead, previous: baseline.state });
  assert.deepEqual(afterFailure.failed, [USER]);
  assert.equal(afterFailure.alerts.length, 0, 'a failed read must not trigger the 1.00 ladder or a dive');
  assert.equal(afterFailure.stats.failed, 1);
  assert.deepEqual(afterFailure.state.accounts[USER], baseline.state.accounts[USER], 'failed read leaves account state unchanged');

  const missingRaw: WatchNearReadFile = {
    ...failedRead,
    block: '1000',
    accounts: [{ address: USER, ok: true, debtUsd: '0.00000000' }],
  };
  const afterMissing = processWatchNearRead({ watchNear: WATCH, read: missingRaw, previous: afterFailure.state });
  assert.deepEqual(afterMissing.failed, [USER]);
  assert.equal(afterMissing.alerts.length, 0);
  assert.equal(afterMissing.state.accounts[USER]?.healthRaw, raw('1.016').toString());

  const nextGood = processAt('1.0140', T0 + 7_200_000, afterMissing.state);
  assert.equal(nextGood.stats.failed, 0);
  assert.ok(nextGood.alerts.some((alert) => alert.alertKind === 'ladder' && alert.threshold === '1.014'));
});

test('persisted state survives a restart: no repeated ladder step, no repeated dive, no missed next crossing', () => {
  const baseline = processAt('1.0160', T0);
  const saved0 = serializeWatchNearAlertsState(baseline.state);
  assert.match(saved0, new RegExp(WATCH_NEAR_ALERTS_SCHEMA.replace('/', '\\/')));
  const loaded0 = parseWatchNearAlertsState(saved0);
  const first = processAt('1.0140', T0 + 3_600_000, loaded0);
  assert.ok(first.alerts.some((alert) => alert.alertKind === 'ladder' && alert.threshold === '1.014'));
  assert.ok(first.alerts.some((alert) => alert.alertKind === 'dive_start'));
  assert.equal(first.state.accounts[USER]?.healthRaw, raw('1.014').toString());
  assert.equal(first.state.accounts[USER]?.speedPerHour, '-0.002000000000000000');
  assert.ok(first.state.accounts[USER]?.firedSteps.includes('1.016'));
  assert.ok(first.state.accounts[USER]?.firedSteps.includes('1.014'));

  const loaded1 = parseWatchNearAlertsState(serializeWatchNearAlertsState(first.state));
  const repeated = processAt('1.0140', T0 + 3_660_000, loaded1);
  assert.deepEqual(repeated.alerts, [], 'restart at the same health repeats neither ladder nor speed/dive alert');
  const loaded2 = parseWatchNearAlertsState(serializeWatchNearAlertsState(repeated.state));
  const next = processAt('1.0120', T0 + 7_200_000, loaded2);
  assert.deepEqual(
    next.alerts.filter((alert) => alert.alertKind === 'ladder').map((alert) => alert.threshold),
    ['1.012'],
    'restart does not miss the next crossing',
  );
  assert.throws(() => parseWatchNearAlertsState('{}'), /schema/);
});

test('delivery goes only to the executor relay /keeper route, refuses phone destinations, and carries the full payload shape', async () => {
  assert.equal(RELAY_KEEPER_URL, 'https://honeycomb-relay.chronos707.workers.dev/keeper');
  for (const phoneUrl of [
    'https://ntfy.sh/keeper',
    'https://api.telegram.org/keeper',
    'https://discord.com/keeper',
  ]) {
    assert.throws(() => assertExecutorDestination(phoneUrl), /phone|chat|destination/i, `${phoneUrl} must be refused`);
    assert.throws(() => createExecutorWebhook({ url: phoneUrl, token: 'test-token-not-real' }), /phone|chat|destination/i);
  }
  assert.throws(() => assertExecutorDestination('https://relay.example/phone'), /\/keeper/);
  assert.throws(() => assertExecutorDestination('http://relay.example/keeper'), /https/);
  assert.equal(assertExecutorDestination(RELAY_KEEPER_URL), RELAY_KEEPER_URL);

  const fromPhoneEnv = executorWebhookConfigFromEnv({
    ALERT_WEBHOOK_URL: 'https://ntfy.sh/phone',
    ALERT_NTFY_URL: 'https://ntfy.sh',
    ALERT_NTFY_TOPIC: 'chenzo-keeper-topic',
    NTFY_TOPIC: 'chenzo-keeper-topic',
    EXECUTOR_WEBHOOK_TOKEN: 'test-token-not-real',
  });
  assert.equal(fromPhoneEnv.url, RELAY_KEEPER_URL, 'phone alert env variables never choose the destination');
  assert.equal(fromPhoneEnv.token, 'test-token-not-real');

  const baseline = processAt('1.0160', T0);
  const generated = processAt('1.0140', T0 + 3_600_000, baseline.state);
  assert.ok(generated.alerts.length >= 3);
  const calls: { url: string; body: Record<string, unknown>; auth: string }[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    calls.push({
      url: String(input),
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {},
      auth: String(new Headers(init?.headers).get('authorization') ?? ''),
    });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  const results = await deliverWatchNearAlerts(
    generated.alerts,
    { url: 'https://relay.example/keeper', token: 'test-token-not-real', timeoutMs: 1_000 },
    { fetchImpl, now: () => T0 + 3_600_000, log: { warn: () => undefined, error: () => undefined } },
  );
  assert.equal(results.length, generated.alerts.length);
  assert.ok(results.every((result) => result.sent), 'all alerts are delivered');
  assert.equal(calls.length, generated.alerts.length);
  for (const call of calls) {
    assert.equal(call.url, 'https://relay.example/keeper', 'never a phone URL');
    assert.equal(call.auth, 'Bearer test-token-not-real');
    assert.equal(call.body.event, 'health_warning');
    assert.equal(call.body.receiver, 'executor');
    assert.equal(call.body.account, USER);
    assert.equal(call.body.healthDecimals, 18);
    assert.equal(call.body.healthFactor, '1.014000000000000000');
    assert.equal(call.body.healthFactorRaw, '1014000000000000000');
    assert.equal(call.body.timeZone, 'America/Los_Angeles');
    assert.equal(call.body.time, formatLosAngelesTime(T0 + 3_600_000));
    assert.equal(typeof call.body.text, 'string');
    assert.equal(typeof call.body.key, 'string');
    assert.equal(typeof call.body.ts, 'string');
  }
  const ladder = calls.find((call) => call.body.alertKind === 'ladder');
  assert.ok(ladder);
  assert.equal(ladder.body.threshold, '1.014');
  assert.equal(ladder.body.thresholdRaw, '1014000000000000000');
  const speed = calls.find((call) => call.body.alertKind === 'speed');
  assert.ok(speed);
  assert.equal(speed.body.healthChangePerHour, '-0.002000000000000000');
  assert.equal(speed.body.healthChangePerMinute, '-0.000033333333333333');
  assert.ok(calls.some((call) => call.body.alertKind === 'dive_start'));
});

test('per-account noise dive fires to the executor webhook only when the drop beats 3x the account own noise', async () => {
  const accounts = [USER, OTHER];
  const watch: WatchNearInput = { chain: { id: 1 }, pool: POOL, accounts: accounts.map((address) => ({ address })) };
  const makeRead = (atMs: number, first: string, second: string): WatchNearReadFile => ({
    chain: { id: 1 },
    pool: POOL,
    block: String(100 + Math.floor((atMs - T0) / 12_000)),
    readAt: new Date(atMs).toISOString(),
    accounts: [
      { address: USER, ok: true, healthRaw: raw(first).toString(), debtUsd: '1', block: '1' },
      { address: OTHER, ok: true, healthRaw: raw(second).toString(), debtUsd: '1', block: '1' },
    ],
  });
  // Account USER has a noisy history (+0.006 then -0.006 per hour). OTHER is flat.
  let state: WatchNearAlertsState | null = null;
  const reads: [number, string, string][] = [
    [0, '1.020', '1.020'],
    [1, '1.026', '1.020'],
    [2, '1.020', '1.020'],
    [3, '1.014', '1.014'],
  ];
  let last: ReturnType<typeof processWatchNearRead> | undefined;
  for (const [hour, first, second] of reads) {
    last = processWatchNearRead({ watchNear: watch, read: makeRead(T0 + hour * 3_600_000, first, second), previous: state });
    state = last.state;
  }
  const noiseAlerts = last?.alerts.filter((alert) => alert.alertKind === 'noise_dive') ?? [];
  assert.deepEqual(noiseAlerts.map((alert) => alert.account), [OTHER], 'the noisy account stays quiet and the calm account fires');
  assert.equal(noiseAlerts[0]?.receiver, 'executor');
  assert.equal(noiseAlerts[0]?.diveNoiseRawPerHour, '0');
  assert.ok(BigInt(noiseAlerts[0]?.diveDropRawPerHour ?? '0') > 0n);
  assert.match(noiseAlerts[0]?.healthFactor ?? '', /1\.014/);

  const repeat = processWatchNearRead({ watchNear: watch, read: makeRead(T0 + 3 * 3_600_000 + 60_000, '1.014', '1.014'), previous: state });
  assert.equal(repeat.alerts.some((alert) => alert.alertKind === 'noise_dive' && alert.account === OTHER), false, 'a held dive does not refire');

  const calls: Record<string, unknown>[] = [];
  const fetchImpl: typeof fetch = async (_input, init) => {
    calls.push(typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {});
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  const results = await deliverWatchNearAlerts(
    noiseAlerts,
    { url: 'https://relay.example/keeper', token: 'test-token-not-real', timeoutMs: 1_000 },
    { fetchImpl, now: () => T0, log: { warn: () => undefined, error: () => undefined } },
  );
  assert.ok(results.every((result) => result.sent));
  assert.equal(calls[0]?.receiver, 'executor');
  assert.equal(calls[0]?.alertKind, 'noise_dive');
});

test('docs note carries the ladder, payload fields, America/Los_Angeles read time, and the executor receiver next piece', () => {
  const doc = readFileSync(join(ROOT, 'docs', 'WATCH-NEAR.md'), 'utf8');
  for (const needle of [
    '0.002',
    '1.10',
    '1.00',
    '51',
    'healthChangePerHour',
    'healthChangePerMinute',
    'dive_start',
    'faster_dive',
    'alertKind',
    'receiver',
    'executor',
    'America/Los_Angeles',
    'executor receiver is the next piece',
    'watch:near:alerts',
  ]) {
    assert.ok(doc.includes(needle), `docs/WATCH-NEAR.md must name ${needle}`);
  }
  const index = readFileSync(join(ROOT, 'docs', 'INDEX.md'), 'utf8');
  assert.ok(index.includes('[WATCH-NEAR.md](WATCH-NEAR.md)'));
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
  assert.equal(pkg.scripts?.['watch:near:alerts'], 'tsx scripts/watch-near-alerts.ts');
  const runbook = readFileSync(join(ROOT, 'docs', 'RUNBOOK.md'), 'utf8');
  assert.ok(runbook.includes('`watch:near:alerts`'));
  const script = readFileSync(join(ROOT, 'scripts', 'watch-near-alerts.ts'), 'utf8');
  assert.match(script, /alerts-state\.json/);
  assert.match(script, /last\.json/);
  assert.ok(!/ALERT_NTFY|ALERT_WEBHOOK_URL|ntfy\.sh|telegram/i.test(script), 'the script never uses a phone destination');
});

test('health exact payload keeps its existing top-level shape while the near payload stays full precision', () => {
  // Guard that the near-line work reused the existing payload builder instead of replacing it.
  const input: ExactAccountHealth = {
    account: USER,
    chainId: 1,
    collateralBase: raw('1.05'),
    debtBase: 10n ** 18n,
    liquidationThresholdBps: 10_000n,
    collateralToken: USER,
    collateralDecimals: 18,
    debtAsset: OTHER,
    blockNumber: 123,
  };
  const payload = buildHealthPayload(input, '1.05', T0);
  assert.equal(payload.healthFactor, '1.050000000000000000');
  assert.equal(payload.event, 'health_warning');
  assert.equal(payload.threshold, '1.05');
});
