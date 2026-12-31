// PURPOSE: Test file that checks hub loop.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  HUB_KEEPER_KINDS,
  KIND_MAP,
  MAX_SUBJECT,
  canonicalMessage,
  cleanDeviceName,
  createHubPublisher,
  createOrLoadDeviceKey,
  deviceKeyFromPem,
  enrollMessage,
  heartbeatRow,
  hubConfigFromEnv,
  hubFromEnv,
  hubModeFor,
  keeperEventRow,
  loadDeviceKey,
  withHub,
  type DeviceKey,
  type HubConfig,
  type HubFetch,
  type HubInstruction,
} from '../src/hub-loop.js';
import { HUB_ACTIONS, createInstructionHandler, instructionPathsFromEnv } from '../src/hub-instructions.js';
import { killSwitchEngaged } from '../src/policy.js';
import { TUNABLES } from '../src/tuning.js';
import { KEEPER_EVENT_KINDS, type KeeperWebhook, type WebhookResult } from '../src/webhook.js';

const scratch = (): string => mkdtempSync(join(tmpdir(), 'hub-loop-'));

function freshKey(): DeviceKey {
  const made = createOrLoadDeviceKey(join(scratch(), 'keeper', 'device.key'));
  assert.ok(made.ok);
  return made.key;
}

const CONFIG: HubConfig = {
  ingestUrl: 'https://abcdefgh.supabase.co/functions/v1/ingest',
  decisionsUrl: 'https://abcdefgh.supabase.co/functions/v1/decisions',
  releaseUrl: 'https://abcdefgh.supabase.co/functions/v1/release',
  keyFile: 'unused',
  heartbeatMs: 60_000,
  pollMs: 60_000,
  timeoutMs: 200,
  instructions: true,
};

function lines(): { log: { info: (m: string) => void; warn: (m: string) => void; error: (m: string) => void }; said: string[] } {
  const said: string[] = [];
  return {
    said,
    log: {
      info: (m) => said.push(`info ${m}`),
      warn: (m) => said.push(`warn ${m}`),
      error: (m) => said.push(`error ${m}`),
    },
  };
}

interface Seen {
  url: string;
  body: Record<string, unknown>;
  headers: Headers;
}

function answering(reply: (seen: Seen) => { status: number; body: unknown }): { fetchImpl: HubFetch; calls: Seen[] } {
  const calls: Seen[] = [];
  const fetchImpl: HubFetch = async (url, init) => {
    const parsed: unknown = JSON.parse(String(init.body));
    const seen: Seen = { url, body: typeof parsed === 'object' && parsed !== null ? { ...parsed } : {}, headers: new Headers(init.headers) };
    calls.push(seen);
    const out = reply(seen);
    return new Response(JSON.stringify(out.body), { status: out.status });
  };
  return { fetchImpl, calls };
}

const accept = (seen: Seen): { status: number; body: unknown } => {
  const rows = Array.isArray(seen.body.rows) ? seen.body.rows : [];
  return { status: 200, body: { ok: true, project: 'keeper', results: rows.map((_, id) => ({ ok: true, id, duplicate: false })) } };
};

test('every keeper event kind maps to a kind the hub lets project keeper write', () => {
  for (const kind of KEEPER_EVENT_KINDS) {
    const mapped = KIND_MAP[kind];
    assert.ok((HUB_KEEPER_KINDS as readonly string[]).includes(mapped.kind), `${kind} -> ${mapped.kind}`);
  }
  assert.deepEqual([...HUB_KEEPER_KINDS], ['heartbeat', 'liquidation_found', 'liquidation_sent', 'send_refused', 'revert', 'keeper_down', 'finding', 'alert', 'status']);
  // a restart is not a pass, so it can never read as a heartbeat
  assert.equal(KIND_MAP.keeper_restart.kind, 'status');
});

test('the signed strings, the device name and the paths are the contract\'s', () => {
  assert.equal(canonicalMessage('1765000000000', '{"a":1}'), '1765000000000.{"a":1}');
  assert.equal(enrollMessage('1765000000000', 'PUB', 'keeper'), 'enroll.1765000000000.PUB.keeper');
  assert.equal(cleanDeviceName('keeper host/1:x'), 'keeper host1x');
  assert.equal(cleanDeviceName('***'), 'keeper');
  assert.equal(cleanDeviceName('k'.repeat(80)).length, 64);
  const file = join(scratch(), 'device.key');
  const made = createOrLoadDeviceKey(file);
  assert.ok(made.ok);
  const again = deviceKeyFromPem(readFileSync(file, 'utf8'));
  assert.equal(again.pub, made.key.pub);
  assert.equal(again.sign('m'), made.key.sign('m'), 'Ed25519 is deterministic: the same key signs the same bytes the same way');
  assert.throws(() => deviceKeyFromPem('not a key'));
  assert.deepEqual(instructionPathsFromEnv({}), { stopFile: 'STOP', tuningFile: 'state/tuning.json' });
  assert.deepEqual(instructionPathsFromEnv({ KILL_SWITCH_FILE: '/run/k/STOP', TUNING_FILE: ' /run/k/t.json ' }), { stopFile: '/run/k/STOP', tuningFile: '/run/k/t.json' });
  const beat = heartbeatRow({ pass: 9, version: '0.3.0', chainId: 8453, dryRun: true, uptimeS: 5, queue: { held: 0, dropped: 0, refused: 0 } }, 'shadow', 'hb:r:1');
  assert.equal(beat.kind, 'heartbeat');
  assert.equal(beat.subject, 'pass 9');
  assert.equal(beat.mode, 'shadow');
});

test('a dry run is shadow and only a signing keeper is live', () => {
  assert.equal(hubModeFor(true), 'shadow');
  assert.equal(hubModeFor(false), 'live');
  const row = keeperEventRow({ kind: 'liquidation_sent', subject: '0xabc', detail: 'dry run' }, hubModeFor(true), 'ev:r:1');
  assert.equal(row.mode, 'shadow');
});

test('a row keeps to the route limits and carries no secret', () => {
  const long = 'x'.repeat(500);
  const row = keeperEventRow({ kind: 'gas_problem', subject: long, detail: 'https://rpc.example/v2/abcdefghijklmnopqrstuvwxyz123456' }, 'shadow', 'k'.repeat(300));
  assert.equal(row.subject.length, MAX_SUBJECT);
  assert.equal(row.idempotency_key.length, 128);
  assert.equal(row.kind, 'alert');
  assert.equal(row.payload.keeperKind, 'gas_problem');
  assert.ok(!String(row.payload.detail).includes('abcdefghijklmnop'), 'the keyed URL is redacted');
});

test('the hub is off unless both variables are set, and a bad address is a reason, not a throw', () => {
  assert.equal(hubConfigFromEnv({}).enabled, false);
  const half = hubConfigFromEnv({ HUB_INGEST_URL: CONFIG.ingestUrl });
  assert.ok(!half.enabled && half.reason.includes('HUB_DEVICE_KEY_FILE'));
  const bad = hubConfigFromEnv({ HUB_INGEST_URL: 'http://evil.example/ingest', HUB_DEVICE_KEY_FILE: 'k' });
  assert.ok(!bad.enabled && bad.reason.includes('supabase.co'));
  const good = hubConfigFromEnv({ HUB_INGEST_URL: CONFIG.ingestUrl, HUB_DEVICE_KEY_FILE: 'k', HUB_HEARTBEAT_MS: '999999' });
  assert.ok(good.enabled);
  assert.equal(good.config.decisionsUrl, CONFIG.decisionsUrl);
  assert.equal(good.config.releaseUrl, CONFIG.releaseUrl);
  assert.equal(good.config.heartbeatMs, 240_000, 'the heartbeat is capped under the hub expectation of 300 s');

  const { log, said } = lines();
  const hub = hubFromEnv({ dryRun: true, chainId: 8453, version: 't', log }, { HUB_INGEST_URL: CONFIG.ingestUrl });
  assert.equal(hub.status().enabled, false);
  hub.record({ kind: 'revert' });
  hub.beat(1);
  assert.ok(said.some((line) => line.startsWith('error hub: off')), said.join(' | '));
});

test('the key is made once with mode 600, never overwritten, and a readable key file is refused', () => {
  const file = join(scratch(), 'k', 'device.key');
  const first = createOrLoadDeviceKey(file);
  assert.ok(first.ok && first.created);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  const pem = readFileSync(file, 'utf8');
  const again = createOrLoadDeviceKey(file);
  assert.ok(again.ok && !again.created);
  assert.equal(readFileSync(file, 'utf8'), pem, 'the key is never replaced');
  assert.equal(again.key.pub, first.key.pub);
  assert.match(first.key.pub, /^[A-Za-z0-9+/=]{40,120}$/);
  assert.equal(first.key.pub.length, 60, 'base64 of the 44-byte DER SubjectPublicKeyInfo');
  assert.ok(!JSON.stringify(first.key).includes('PRIVATE'), 'the private half has no readable property');

  const open = join(scratch(), 'open.key');
  writeFileSync(open, pem, { mode: 0o644 });
  chmodSync(open, 0o644);
  const refused = loadDeviceKey(open);
  assert.ok(!refused.ok && refused.reason.includes('chmod 600'));
  assert.ok(!refused.reason.includes('PRIVATE KEY'));
});

test('every call is signed over <ts>.<body> with no apikey header', async () => {
  const key = freshKey();
  const { fetchImpl, calls } = answering(accept);
  const { log } = lines();
  const hub = createHubPublisher({ config: CONFIG, key, dryRun: true, chainId: 8453, version: 't', log, fetchImpl, now: () => 1_765_000_000_000 });
  hub.record({ kind: 'revert', subject: 'swap leg' });
  await hub.flush();
  assert.equal(calls.length, 2, 'one read of the project, then one write');
  assert.equal(calls[0]?.url, CONFIG.decisionsUrl);
  assert.deepEqual(calls[0]?.body, { op: 'instructions' });
  const seen = calls[1];
  assert.ok(seen !== undefined);
  assert.equal(seen.url, CONFIG.ingestUrl);
  assert.equal(seen.headers.get('x-chronos-ts'), '1765000000000');
  assert.equal(seen.headers.get('x-device-pub'), key.pub);
  assert.equal(seen.headers.get('apikey'), null);
  assert.equal(seen.headers.get('authorization'), null);
  assert.equal(seen.body.loop, 'event');
  const body = JSON.stringify(seen.body);
  assert.equal(seen.headers.get('x-chronos-sig'), key.sign(canonicalMessage('1765000000000', body)));
  assert.equal(hub.status().sent, 1);
});

test('record and beat return at once while the hub hangs, and the timeout frees the queue', async () => {
  const key = freshKey();
  const hanging: HubFetch = (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    });
  const { log, said } = lines();
  const hub = createHubPublisher({ config: CONFIG, key, dryRun: true, chainId: 8453, version: 't', log, fetchImpl: hanging });
  const started = Date.now();
  hub.record({ kind: 'keeper_down', subject: 'keeper' });
  hub.beat(7);
  assert.ok(Date.now() - started < 50, 'nothing on the keeper path waited');
  await hub.flush();
  assert.equal(hub.status().held, 2, 'the rows stay for the next try');
  assert.ok(said.some((line) => line.includes('no answer within 200 ms')), said.join(' | '));
});

test('the queue is bounded: the oldest goes first and every drop is counted', async () => {
  const key = freshKey();
  const down: HubFetch = async () => {
    throw new Error('connection refused');
  };
  const { log } = lines();
  const hub = createHubPublisher({ config: CONFIG, key, dryRun: true, chainId: 8453, version: 't', log, fetchImpl: down, maxQueue: 5 });
  for (let i = 0; i < 12; i += 1) hub.record({ kind: 'liquidation_found', subject: `0x${i}` });
  await hub.flush();
  const status = hub.status();
  assert.equal(status.held, 5);
  assert.equal(status.dropped, 7);
});

test('an ingest without the loop route is said once, pauses the loop, and the keeper carries on', async () => {
  const key = freshKey();
  const { fetchImpl, calls } = answering((seen) =>
    seen.body.op === 'instructions' ? { status: 200, body: { ok: true, project: 'keeper', instructions: [] } } : { status: 400, body: { error: 'unknown table' } },
  );
  const ingestCalls = (): number => calls.filter((call) => call.url === CONFIG.ingestUrl).length;
  const { log, said } = lines();
  let clock = 1_000_000;
  const hub = createHubPublisher({ config: CONFIG, key, dryRun: true, chainId: 8453, version: 't', log, fetchImpl, now: () => clock });
  hub.record({ kind: 'revert' });
  await hub.flush();
  hub.record({ kind: 'revert' });
  hub.record({ kind: 'revert' });
  await hub.flush();
  assert.equal(ingestCalls(), 1, 'paused: no second call');
  assert.equal(hub.status().pausedDrops, 2);
  assert.equal(said.filter((line) => line.includes('ingest function does not take loop events yet')).length, 1);
  clock += 61 * 60 * 1000;
  hub.record({ kind: 'revert' });
  await hub.flush();
  assert.equal(ingestCalls(), 2, 'retried after the pause');
  assert.equal(said.filter((line) => line.includes('does not take loop events yet')).length, 1, 'said once');
});

test('a device still filed under another project sends nothing, so a keeper beat never reads as the engine\'s', async () => {
  const key = freshKey();
  const { fetchImpl, calls } = answering(() => ({ status: 200, body: { ok: true, project: 'chronos', instructions: [] } }));
  const { log, said } = lines();
  const hub = createHubPublisher({ config: CONFIG, key, dryRun: true, chainId: 8453, version: 't', log, fetchImpl });
  hub.beat(1);
  hub.record({ kind: 'revert' });
  await hub.flush();
  assert.equal(calls.filter((call) => call.url === CONFIG.ingestUrl).length, 0);
  assert.equal(hub.status().held, 2, 'kept until the owner assigns the device');
  assert.equal(said.filter((line) => line.includes('filed under chronos, not keeper')).length, 1, said.join(' | '));
});

test('a pending device is told how the owner approves it, once', async () => {
  const key = freshKey();
  const { fetchImpl } = answering(() => ({ status: 403, body: { error: 'device pending: approve it in the portal (code ABCD-EFGH)' } }));
  const { log, said } = lines();
  const hub = createHubPublisher({ config: CONFIG, key, dryRun: true, chainId: 8453, version: 't', log, fetchImpl });
  hub.record({ kind: 'revert' });
  await hub.flush();
  assert.equal(hub.status().held, 1, 'kept for after the approval');
  assert.ok(said.some((line) => line.includes("loop_device_assign('<code>', 'keeper', true)")), said.join(' | '));
});

test('a refused row is counted and named; the rest are sent', async () => {
  const key = freshKey();
  const { fetchImpl } = answering((seen) => {
    const rows = Array.isArray(seen.body.rows) ? seen.body.rows : [];
    const results = rows.map((row: unknown) => {
      const text = JSON.stringify(row);
      if (text.includes('"kind":"send_refused"')) return { ok: false, code: 'kind_not_allowed', allowed: ['heartbeat'] };
      return { ok: true, id: 1, duplicate: text.includes('"subject":"again"') };
    });
    return { status: 200, body: { ok: true, project: 'keeper', results } };
  });
  const { log, said } = lines();
  const hub = createHubPublisher({ config: CONFIG, key, dryRun: true, chainId: 8453, version: 't', log, fetchImpl });
  hub.record({ kind: 'revert' });
  hub.record({ kind: 'send_refused' });
  hub.record({ kind: 'revert', subject: 'again' });
  await hub.flush();
  const status = hub.status();
  assert.equal(status.sent, 1);
  assert.equal(status.refused, 1);
  assert.equal(status.duplicates, 1);
  assert.ok(said.some((line) => line.includes('send_refused refused (kind_not_allowed')));
});

test('the heartbeat rides the pass, at most once per interval', async () => {
  const key = freshKey();
  const { fetchImpl, calls } = answering(accept);
  const { log } = lines();
  let clock = 5_000_000;
  const hub = createHubPublisher({ config: CONFIG, key, dryRun: false, chainId: 8453, version: '0.3.0', log, fetchImpl, now: () => clock });
  hub.beat(1);
  clock += 5_000;
  hub.beat(2);
  clock += 60_000;
  hub.beat(3);
  await hub.flush();
  const rows = calls.flatMap((call) => (Array.isArray(call.body.rows) ? call.body.rows : []));
  assert.equal(rows.length, 2);
  const first: unknown = rows[0];
  assert.ok(typeof first === 'object' && first !== null);
  assert.equal(JSON.stringify(first).includes('"kind":"heartbeat"'), true);
  assert.equal(JSON.stringify(first).includes('"mode":"live"'), true, 'a signing keeper reports live');
  assert.equal(JSON.stringify(rows[1]).includes('"subject":"pass 3"'), true);
});

test('the webhook answer is unchanged, and an event the webhook refuses never reaches the hub', async () => {
  const recorded: string[] = [];
  const hub = {
    record: (event: { kind: string }) => recorded.push(event.kind),
    beat: () => undefined,
    flush: async () => undefined,
    pollInstructions: async () => ({ read: 0, closed: 0 }),
    settle: async () => undefined,
    status: () => hubFromEnv({ dryRun: true, chainId: 8453, version: 't', log: lines().log }, {}).status(),
  };
  const answer: WebhookResult = { sent: false, code: 'unconfigured', detail: 'no webhook URL and token are set on this host' };
  const webhook: KeeperWebhook = { send: async () => answer };
  const both = withHub(webhook, hub);
  assert.equal(await both.send({ kind: 'revert', subject: 'x' }), answer);
  await both.send({ kind: 'liquidation_sent', calldata: '0xdead' });
  await both.send({ kind: 'not_a_kind' });
  assert.deepEqual(recorded, ['revert']);
});

test('halt writes the STOP kill switch the keeper reads before every pass', () => {
  const dir = scratch();
  const stopFile = join(dir, 'STOP');
  const audits: Record<string, unknown>[] = [];
  const handle = createInstructionHandler({ stopFile, tuningFile: join(dir, 'tuning.json'), current: baseKnobs(), audit: (e) => audits.push(e) });
  assert.equal(killSwitchEngaged(stopFile), false);
  const outcome = handle(instruction('halt', {}));
  assert.equal(outcome.status, 'done');
  assert.equal(killSwitchEngaged(stopFile), true);
  assert.equal(statSync(stopFile).mode & 0o777, 0o600);
  assert.equal(audits[0]?.action, 'halt');
  assert.equal(handle(instruction('halt', {})).result.alreadyHalted, true, 'a second halt is done, not an error');
});

test('tune goes through the TUNABLES allowlist and nothing else', () => {
  const dir = scratch();
  const tuningFile = join(dir, 'state', 'tuning.json');
  const audits: Record<string, unknown>[] = [];
  const handle = createInstructionHandler({ stopFile: join(dir, 'STOP'), tuningFile, current: baseKnobs(), audit: (e) => audits.push(e) });

  const ok = handle(instruction('tune', { knob: 'SWEEP_MS', value: 30_000 }));
  assert.equal(ok.status, 'done');
  assert.deepEqual(JSON.parse(readFileSync(tuningFile, 'utf8')), { SWEEP_MS: 30_000 });
  assert.equal(statSync(tuningFile).mode & 0o777, 0o600);
  assert.equal(audits[0]?.event, 'tuning');
  assert.equal(audits[0]?.source, 'hub');

  for (const knob of ['maxDailyGasUsd', 'minProfitUsd', 'MAX_DEBT_TO_COVER_USD']) {
    const money = handle(instruction('tune', { knob, value: 1 }));
    assert.equal(money.status, 'refused');
    assert.match(String(money.result.why), /money parameters are never adjustable/);
  }
  assert.equal(handle(instruction('tune', { knob: 'POLL_MS', value: TUNABLES.POLL_MS.max + 1 })).status, 'refused');
  assert.equal(handle(instruction('tune', { knob: 'POLL_MS', value: '200' })).status, 'refused');
  assert.equal(handle(instruction('tune', { knob: 'POLL_MS', value: 200, also: 1 })).status, 'refused');
  assert.deepEqual(JSON.parse(readFileSync(tuningFile, 'utf8')), { SWEEP_MS: 30_000 }, 'no refused tune touched the file');
});

test('every other action is closed refused with the reason', () => {
  const dir = scratch();
  const handle = createInstructionHandler({ stopFile: join(dir, 'STOP'), tuningFile: join(dir, 't.json'), current: baseKnobs(), audit: () => undefined });
  for (const action of ['restart', 'investigate', 'send', 'withdraw', '']) {
    const outcome = handle(instruction(action, {}));
    assert.equal(outcome.status, 'refused', action);
    assert.deepEqual(outcome.result.allowed, [...HUB_ACTIONS]);
  }
  assert.deepEqual([...HUB_ACTIONS], ['halt', 'tune']);
  assert.equal(existsSync(join(dir, 'STOP')), false);
});

test('the instruction poll acts once and closes each instruction, even after a lost close', async () => {
  const key = freshKey();
  const dir = scratch();
  const handled: string[] = [];
  let closeFails = true;
  const closes: Record<string, unknown>[] = [];
  const { fetchImpl } = answering((seen) => {
    if (seen.body.op === 'instructions') {
      return { status: 200, body: { ok: true, project: 'keeper', instructions: [{ id: 4, action: 'halt', reason: 'owner', payload: {}, created_at: 'x' }, { id: 5, action: 'restart', reason: 'loop', payload: {}, created_at: 'x' }] } };
    }
    if (closeFails) return { status: 503, body: { error: 'down' } };
    closes.push(seen.body);
    return { status: 200, body: { ok: true } };
  });
  const base = createInstructionHandler({ stopFile: join(dir, 'STOP'), tuningFile: join(dir, 't.json'), current: baseKnobs(), audit: () => undefined });
  const handler = (i: HubInstruction) => {
    handled.push(i.action);
    return base(i);
  };
  const { log } = lines();
  const hub = createHubPublisher({ config: CONFIG, key, dryRun: true, chainId: 8453, version: 't', log, fetchImpl, handler });
  const first = await hub.pollInstructions();
  assert.equal(first.closed, 0);
  closeFails = false;
  const second = await hub.pollInstructions();
  assert.equal(second.closed, 2);
  assert.deepEqual(handled, ['halt', 'restart'], 'each instruction was acted on once');
  assert.deepEqual(closes.map((c) => [c.id, c.status]), [[4, 'done'], [5, 'refused']]);
});

test('nothing in the hub path can sign, send or fund a transaction', () => {
  for (const file of ['src/hub-loop.ts', 'src/hub-instructions.ts', 'scripts/hub.ts']) {
    const text = readFileSync(file, 'utf8');
    for (const forbidden of ["from 'viem'", 'signTransaction', 'sendRawTransaction', 'writeContract', 'sendTransaction', 'walletClient', 'PRIVATE_KEY', 'privateKey:']) {
      assert.ok(!text.includes(forbidden), `${file} contains ${forbidden}`);
    }
    assert.ok(!/console\.\w+\([^)]*pem/i.test(text), `${file} prints the key`);
  }
});

test('the keeper wires the hub beside the webhook and beats it from the pass', () => {
  const keeper = readFileSync('src/keeper.ts', 'utf8');
  assert.match(keeper, /const webhookWarning = missingWebhookWarning\(webhookConfig\);/);
  assert.match(keeper, /withHub\(\s*createKeeperWebhook\(webhookConfig, \{\s*fallback: async \(event, failure\) => \{/);
  assert.match(keeper, /using ALERT_WEBHOOK_URL as the fallback path/);
  assert.match(keeper, /hub\.beat\(beatPass\)/);
  assert.ok(!/await\s+hub\.(record|beat|flush|pollInstructions)\(/.test(keeper), 'the pass never awaits the hub');
  assert.equal((keeper.match(/await hub\.settle\(\)/g) ?? []).length, 1, 'one bounded wait, on the kill-switch stop only');
});

function baseKnobs(): Record<keyof typeof TUNABLES, number> {
  return { POLL_MS: 250, SWEEP_MS: 15_000, HOT_HEALTH_FACTOR: 1.05, HOT_MAX: 64, ARM_TTL_MS: 2_000 };
}

function instruction(action: string, payload: Record<string, unknown>): HubInstruction {
  return { id: 1, action, reason: 'test', payload };
}
