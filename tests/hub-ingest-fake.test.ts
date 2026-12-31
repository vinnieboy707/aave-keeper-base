// PURPOSE: Test file that checks hub ingest fake.test for aave-keeper-base.
/**
 * The real signing and HTTP code of `src/hub-loop.ts` against a local stand-in
 * for the Chronos hub that VERIFIES every call the way the hub does.
 *
 * Each check below is ported from chronos-console at PR #23's head
 * (f643ec02981a141df620efe177585ab4dc9d6ff4), paths under
 * `ingest/chronos-console/server/`:
 *
 * - `functions/ingest/auth.ts:11-26` (`authentic`): POST only, body size, the
 *   public-key shape, a 13-digit ts within 60 s, the Ed25519 signature over
 *   `<ts>.<raw body>` checked with WebCrypto `importKey('spki')` + `verify`, then
 *   the device looked up by its public key and refused unless approved.
 * - `functions/release/index.ts:56-68` (enroll): the name cleaned for storage,
 *   the signature over `enroll.<ts>.<pubkey>.<name as sent>`, a pending device
 *   with a pairing code.
 * - `functions/ingest/index.ts:40-55` (`loopRowProblem`) and `:109-127` (the
 *   `{loop:'event'}` branch): rows 1..100, each row's shape, the project taken
 *   from the device and never from the body, the device written into the payload.
 *   An ingest without the loop route answers 400 `unknown table` (`:74-75`).
 * - `loop_event_write` (`migrations/2026-12-14-project-loop.sql`, as the PR body
 *   states it): the kind must be one of the project's kinds (`kind_not_allowed`
 *   with the list) and an idempotency key is stored once per project.
 * - `functions/decisions/index.ts:37-56`: `instructions` for the device's own
 *   project, open only, oldest first; `close` with `done`/`refused`, a result of
 *   at most 2000 characters, and 409 for an instruction that is not this
 *   project's or is already closed.
 *
 * What each stand-in stands in for: `startFakeHub` is the three Supabase edge
 * functions (`release`, `ingest`, `decisions`) at
 * `https://<ref>.supabase.co/functions/v1/…`; its `devices` map is
 * `public.devices` with the PR's `project` column; `approve` is the owner running
 * `select public.loop_device_assign('<code>', 'keeper', true)`; its `events` and
 * `instructions` arrays are `public.project_events` and
 * `public.project_instructions`. The live proof is `npm run hub:check`.
 */
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  HUB_KEEPER_KINDS,
  createHubPublisher,
  createOrLoadDeviceKey,
  enrollDevice,
  postSigned,
  type DeviceKey,
  type HubConfig,
} from '../src/hub-loop.js';
import { createInstructionHandler } from '../src/hub-instructions.js';
import { killSwitchEngaged } from '../src/policy.js';

// ---- the stand-in hub ---------------------------------------------------------

const PUB = /^[A-Za-z0-9+/=]{40,120}$/; // auth.ts:7
const b64d = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); // auth.ts:5
const enc = new TextEncoder();

interface Device {
  id: string;
  name: string;
  pubkey: string;
  code: string;
  status: 'pending' | 'approved' | 'denied' | 'revoked';
  project: string;
}

interface StoredEvent {
  project: string;
  kind: string;
  severity: string;
  mode: string;
  subject: string;
  payload: Record<string, unknown>;
  idempotency_key: string | null;
}

interface Instruction {
  id: number;
  to_project: string;
  action: string;
  reason: string;
  payload: Record<string, unknown>;
  status: 'open' | 'done' | 'refused';
  result?: Record<string, unknown>;
}

const PROJECT_KINDS: Record<string, readonly string[]> = {
  keeper: HUB_KEEPER_KINDS,
  chronos: ['heartbeat', 'status', 'alert', 'opportunity'],
};

/** Ed25519 over `<ts>.<raw>` exactly as auth.ts:19-20 checks it. */
async function verifies(pub: string, sig: string, message: string): Promise<boolean> {
  try {
    const key = await webcrypto.subtle.importKey('spki', b64d(pub), { name: 'Ed25519' }, false, ['verify']);
    return await webcrypto.subtle.verify('Ed25519', key, b64d(sig), enc.encode(message));
  } catch {
    return false;
  }
}

const fresh = (ts: string): boolean => /^\d{13}$/.test(ts) && Math.abs(Date.now() - Number(ts)) <= 60_000;

/** loopRowProblem, ingest/index.ts:44-55. */
function loopRowProblem(r: unknown): string | null {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return 'row must be an object';
  const row: Record<string, unknown> = { ...r };
  if (typeof row.kind !== 'string' || !/^[a-z][a-z0-9_]{1,47}$/.test(row.kind)) return 'kind must be 2 to 48 lowercase letters';
  if (row.severity !== undefined && !['debug', 'info', 'warn', 'error', 'fatal'].includes(String(row.severity))) return 'severity';
  if (!['live', 'shadow', 'mock'].includes(String(row.mode))) return 'mode must be one of live, shadow, mock';
  if (row.subject !== undefined && (typeof row.subject !== 'string' || row.subject.length > 200)) return 'subject must be text of at most 200 characters';
  if (row.payload !== undefined && (!row.payload || typeof row.payload !== 'object' || Array.isArray(row.payload))) return 'payload must be an object';
  if (row.payload !== undefined && JSON.stringify(row.payload).length > 8000) return 'payload must be at most 8000 characters as JSON';
  if (row.idempotency_key !== undefined && row.idempotency_key !== null && (typeof row.idempotency_key !== 'string' || row.idempotency_key.length < 1 || row.idempotency_key.length > 128)) return 'idempotency_key must be 1 to 128 characters';
  return null;
}

interface FakeHub {
  base: string;
  devices: Map<string, Device>;
  events: StoredEvent[];
  instructions: Instruction[];
  /** every signed call the hub accepted the signature of */
  verified: number;
  /** every signed call refused, with its status */
  refusals: { status: number; error: string }[];
  approve: (code: string, project: string) => void;
  close: () => Promise<void>;
}

async function startFakeHub(options: { loopDeployed?: boolean } = {}): Promise<FakeHub> {
  const loopDeployed = options.loopDeployed ?? true;
  const devices = new Map<string, Device>();
  const events: StoredEvent[] = [];
  const instructions: Instruction[] = [];
  const keys = new Map<string, true>();
  const hub: FakeHub = {
    base: '',
    devices,
    events,
    instructions,
    verified: 0,
    refusals: [],
    approve: (code, project) => {
      for (const device of devices.values()) {
        if (device.code === code) {
          device.project = project;
          device.status = 'approved';
        }
      }
    },
    close: async () => undefined,
  };

  const reply = (res: ServerResponse, status: number, body: unknown): void => {
    if (status >= 400) hub.refusals.push({ status, error: String((body as { error?: unknown }).error ?? '') });
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };

  /** authentic(), auth.ts:11-26 */
  async function authentic(req: IncomingMessage, raw: string, res: ServerResponse, maxBody: number): Promise<Device | undefined> {
    if (req.method !== 'POST') return void reply(res, 405, { error: 'POST only' });
    if (raw.length > maxBody) return void reply(res, 413, { error: 'too large' });
    const pub = String(req.headers['x-device-pub'] ?? '');
    const ts = String(req.headers['x-chronos-ts'] ?? '');
    const sig = String(req.headers['x-chronos-sig'] ?? '');
    if (!PUB.test(pub) || !fresh(ts)) return void reply(res, 401, { error: 'stale or missing device signature' });
    if (!(await verifies(pub, sig, `${ts}.${raw}`))) return void reply(res, 401, { error: 'bad signature' });
    hub.verified += 1;
    const device = devices.get(pub);
    if (device === undefined) return void reply(res, 403, { error: 'unknown device: run chronos device' });
    if (device.status !== 'approved') return void reply(res, 403, { error: `device ${device.status}: approve it in the portal (code ${device.code})` });
    return device;
  }

  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      void route(req, raw, res).catch((err: unknown) => reply(res, 500, { error: String(err) }));
    });
  });

  async function route(req: IncomingMessage, raw: string, res: ServerResponse): Promise<void> {
    const path = req.url ?? '';
    if (path.endsWith('/release')) {
      // release/index.ts:56-68
      let b: Record<string, unknown>;
      try {
        b = { ...JSON.parse(raw) };
      } catch {
        return reply(res, 400, { error: 'bad json' });
      }
      if (b.op !== 'enroll') return reply(res, 400, { error: 'unknown op' });
      const name = String(b.name ?? '').replace(/[^\w .@-]/g, '').slice(0, 64) || 'device';
      const pubkey = String(b.pubkey ?? '');
      if (!PUB.test(pubkey) || !fresh(String(b.ts ?? ''))) return reply(res, 400, { error: 'bad enrollment' });
      if (!(await verifies(pubkey, String(b.sig ?? ''), `enroll.${String(b.ts)}.${pubkey}.${String(b.name)}`))) return reply(res, 401, { error: 'bad signature' });
      const existing = devices.get(pubkey);
      if (existing !== undefined) return reply(res, 200, { ok: true, id: existing.id, status: existing.status, code: existing.code });
      const digest = createHash('sha256').update(b64d(pubkey)).digest('hex').toUpperCase();
      const device: Device = { id: `dev-${devices.size + 1}`, name, pubkey, code: `${digest.slice(0, 4)}-${digest.slice(4, 8)}`, status: 'pending', project: 'chronos' };
      devices.set(pubkey, device);
      return reply(res, 200, { ok: true, id: device.id, status: device.status, code: device.code });
    }
    if (path.endsWith('/ingest')) {
      const device = await authentic(req, raw, res, 1_000_000);
      if (device === undefined) return;
      let body: Record<string, unknown>;
      try {
        body = { ...JSON.parse(raw) };
      } catch {
        return reply(res, 400, { error: 'bad json' });
      }
      if (!loopDeployed || body.loop === undefined) return reply(res, 400, { error: 'unknown table' }); // index.ts:74-75
      if (body.loop !== 'event') return reply(res, 400, { error: "loop must be 'event'" });
      const rows = body.rows;
      if (!Array.isArray(rows) || rows.length === 0 || rows.length > 100) return reply(res, 400, { error: 'rows 1..100' });
      const project = device.project; // loopProjectOf: the device's project, never the body's
      const results: unknown[] = [];
      for (const r of rows) {
        const problem = loopRowProblem(r);
        if (problem !== null) {
          results.push({ ok: false, code: 'bad_row', why: problem });
          continue;
        }
        const row: Record<string, unknown> = { ...r };
        const allowed = PROJECT_KINDS[project] ?? [];
        if (!allowed.includes(String(row.kind))) {
          results.push({ ok: false, code: 'kind_not_allowed', allowed });
          continue;
        }
        const idem = typeof row.idempotency_key === 'string' ? row.idempotency_key : null;
        if (idem !== null && keys.has(`${project}|${idem}`)) {
          results.push({ ok: true, id: 0, duplicate: true });
          continue;
        }
        if (idem !== null) keys.set(`${project}|${idem}`, true);
        events.push({
          project,
          kind: String(row.kind),
          severity: String(row.severity ?? 'info'),
          mode: String(row.mode),
          subject: String(row.subject ?? ''),
          payload: { ...(typeof row.payload === 'object' && row.payload !== null ? row.payload : {}), device: device.id },
          idempotency_key: idem,
        });
        results.push({ ok: true, id: events.length, duplicate: false });
      }
      return reply(res, 200, { ok: true, project, results });
    }
    if (path.endsWith('/decisions')) {
      const device = await authentic(req, raw, res, 10_000);
      if (device === undefined) return;
      let b: Record<string, unknown>;
      try {
        b = { ...JSON.parse(raw) };
      } catch {
        return reply(res, 400, { error: 'bad json' });
      }
      const project = device.project;
      if (b.op === 'instructions') {
        const open = instructions
          .filter((i) => i.to_project === project && i.status === 'open')
          .slice(0, 20)
          .map((i) => ({ id: i.id, action: i.action, reason: i.reason, payload: i.payload, created_at: '2026-12-15T00:00:00Z' }));
        return reply(res, 200, { ok: true, project, instructions: open });
      }
      if (b.op === 'close') {
        const id = b.id;
        if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return reply(res, 400, { error: 'id must be a positive integer' });
        if (b.status !== 'done' && b.status !== 'refused') return reply(res, 400, { error: "status must be 'done' or 'refused'" });
        const result: unknown = b.result === undefined ? {} : b.result;
        if (!result || typeof result !== 'object' || Array.isArray(result) || JSON.stringify(result).length > 2000) {
          return reply(res, 400, { error: 'result must be an object of at most 2000 characters as JSON' });
        }
        const found = instructions.find((i) => i.id === id);
        if (found === undefined) return reply(res, 409, { error: 'unknown_instruction' });
        if (found.to_project !== project) return reply(res, 409, { error: 'not_yours' });
        if (found.status !== 'open') return reply(res, 409, { error: 'already_closed' });
        found.status = b.status;
        found.result = { ...result };
        return reply(res, 200, { ok: true, id, status: b.status });
      }
      return reply(res, 400, { error: 'op must be list, ack, instructions or close' });
    }
    return reply(res, 404, { error: 'not found' });
  }

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  hub.base = `http://127.0.0.1:${port}/functions/v1`;
  hub.close = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  return hub;
}

// ---- helpers ------------------------------------------------------------------

function configFor(hub: FakeHub, keyFile: string): HubConfig {
  return {
    ingestUrl: `${hub.base}/ingest`,
    decisionsUrl: `${hub.base}/decisions`,
    releaseUrl: `${hub.base}/release`,
    keyFile,
    heartbeatMs: 60_000,
    pollMs: 60_000,
    timeoutMs: 3_000,
    instructions: true,
  };
}

function quiet(): { log: { info: (m: string) => void; warn: (m: string) => void; error: (m: string) => void }; said: string[] } {
  const said: string[] = [];
  return { said, log: { info: (m) => said.push(m), warn: (m) => said.push(m), error: (m) => said.push(m) } };
}

function makeKey(): { key: DeviceKey; file: string; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), 'hub-fake-'));
  const file = join(dir, 'keeper', 'device.key');
  const made = createOrLoadDeviceKey(file);
  assert.ok(made.ok);
  return { key: made.key, file, dir };
}

// ---- the tests ----------------------------------------------------------------

test('the stand-in verifies for real: a tampered body and a stale ts are refused', async () => {
  const hub = await startFakeHub();
  try {
    const { key } = makeKey();
    const enrolled = await enrollDevice(`${hub.base}/release`, key, 'keeper-test');
    assert.ok(enrolled.ok);
    hub.approve(enrolled.code, 'keeper');
    const url = `${hub.base}/ingest`;
    const row = { kind: 'status', mode: 'mock', subject: 'x', idempotency_key: 'k1' };

    const liar: DeviceKey = { pub: key.pub, sign: (message) => key.sign(`${message} `) };
    const tampered = await postSigned(url, { loop: 'event', rows: [row] }, liar);
    assert.equal(tampered.ok, false);
    assert.equal(tampered.status, 401);
    assert.match(tampered.ok ? '' : tampered.reason, /bad signature/);

    const stale = await postSigned(url, { loop: 'event', rows: [row] }, key, { now: () => Date.now() - 61_000 });
    assert.equal(stale.status, 401);
    assert.match(stale.ok ? '' : stale.reason, /stale or missing/);

    const good = await postSigned(url, { loop: 'event', rows: [row] }, key);
    assert.ok(good.ok, good.ok ? '' : good.reason);
    assert.equal(hub.events.length, 1);
  } finally {
    await hub.close();
  }
});

test('enroll, approval as keeper, then events and a heartbeat signed and filed under keeper, never live in a dry run', async () => {
  const hub = await startFakeHub();
  try {
    const { key, file } = makeKey();
    assert.equal(readFileSync(file, 'utf8').startsWith('-----BEGIN PRIVATE KEY-----'), true);

    const enrolled = await enrollDevice(`${hub.base}/release`, key, 'keeper host/with:odd*chars');
    assert.ok(enrolled.ok, enrolled.ok ? '' : enrolled.reason);
    assert.equal(enrolled.status, 'pending');
    assert.match(enrolled.code, /^[0-9A-F]{4}-[0-9A-F]{4}$/);
    assert.equal(hub.devices.get(key.pub)?.name, 'keeper hostwithoddchars');

    // Before the owner approves: refused 403, kept, and the approval is named.
    const before = quiet();
    const early = createHubPublisher({ config: configFor(hub, file), key, dryRun: true, chainId: 8453, version: 't', log: before.log });
    early.record({ kind: 'revert', subject: 'x' });
    await early.flush();
    assert.equal(early.status().held, 1);
    assert.ok(before.said.some((line) => line.includes(`code ${enrolled.code}`) && line.includes('loop_device_assign')), before.said.join(' | '));

    // select public.loop_device_assign('<code>', 'keeper', true);
    hub.approve(enrolled.code, 'keeper');

    const { log } = quiet();
    const publisher = createHubPublisher({ config: configFor(hub, file), key, dryRun: true, chainId: 8453, version: '0.3.0', log });
    publisher.beat(1);
    publisher.record({ kind: 'liquidation_found', subject: '0xborrower', detail: 'hf 0.98' });
    publisher.record({ kind: 'liquidation_sent', subject: '0xborrower', detail: 'dry run: nothing signed' });
    publisher.record({ kind: 'gas_problem', subject: 'gas price', detail: 'read failed' });
    publisher.record({ kind: 'keeper_restart', subject: 'keeper' });
    await publisher.flush();

    const status = publisher.status();
    assert.equal(status.sent, 5, JSON.stringify(status));
    assert.equal(status.refused, 0);
    assert.deepEqual(hub.events.map((e) => e.kind), ['heartbeat', 'liquidation_found', 'liquidation_sent', 'alert', 'status']);
    assert.ok(hub.events.every((e) => e.project === 'keeper'));
    assert.ok(hub.events.every((e) => e.mode === 'shadow'), 'a dry run is never reported live');
    assert.ok(hub.events.every((e) => e.payload.device === hub.devices.get(key.pub)?.id));
    assert.ok(hub.events.every((e) => typeof e.idempotency_key === 'string' && e.idempotency_key.length <= 128));
    assert.ok(hub.verified >= 3, 'every accepted call passed the signature check');
  } finally {
    await hub.close();
  }
});

test('approved but still filed under chronos: the publisher writes nothing until the owner assigns keeper', async () => {
  const hub = await startFakeHub();
  try {
    const { key, file } = makeKey();
    const enrolled = await enrollDevice(`${hub.base}/release`, key, 'keeper-test');
    assert.ok(enrolled.ok);
    hub.approve(enrolled.code, 'chronos');
    const { log, said } = quiet();
    const publisher = createHubPublisher({ config: configFor(hub, file), key, dryRun: true, chainId: 8453, version: 't', log });
    publisher.beat(1);
    await publisher.flush();
    assert.equal(hub.events.length, 0, 'no keeper heartbeat filed as the engine');
    assert.ok(said.some((line) => line.includes('filed under chronos, not keeper')));
  } finally {
    await hub.close();
  }
});

test('the hub refuses a kind that is not keeper\'s, and an idempotency key is stored once', async () => {
  const hub = await startFakeHub();
  try {
    const { key } = makeKey();
    const enrolled = await enrollDevice(`${hub.base}/release`, key, 'keeper-test');
    assert.ok(enrolled.ok);
    hub.approve(enrolled.code, 'keeper');
    const url = `${hub.base}/ingest`;
    const answer = await postSigned(url, { loop: 'event', rows: [{ kind: 'opportunity', mode: 'shadow', idempotency_key: 'a' }] }, key);
    assert.ok(answer.ok);
    const results = Array.isArray(answer.body.results) ? answer.body.results : [];
    assert.equal(JSON.stringify(results[0]).includes('kind_not_allowed'), true);

    const row = { kind: 'heartbeat', mode: 'shadow', subject: 'pass 1', idempotency_key: 'hb:run:1' };
    await postSigned(url, { loop: 'event', rows: [row] }, key);
    const again = await postSigned(url, { loop: 'event', rows: [row] }, key);
    assert.ok(again.ok);
    assert.equal(JSON.stringify(again.body.results).includes('"duplicate":true'), true);
    assert.equal(hub.events.length, 1);
  } finally {
    await hub.close();
  }
});

test('instructions: halt and tune are done through the existing allowlist, the rest refused, each closed once', async () => {
  const hub = await startFakeHub();
  try {
    const { key, file, dir } = makeKey();
    const enrolled = await enrollDevice(`${hub.base}/release`, key, 'keeper-test');
    assert.ok(enrolled.ok);
    hub.approve(enrolled.code, 'keeper');
    hub.instructions.push(
      { id: 11, to_project: 'keeper', action: 'halt', reason: 'owner: stop for now', payload: {}, status: 'open' },
      { id: 12, to_project: 'keeper', action: 'restart', reason: 'heartbeat late', payload: {}, status: 'open' },
      { id: 13, to_project: 'keeper', action: 'tune', reason: 'slower sweep', payload: { knob: 'SWEEP_MS', value: 30_000 }, status: 'open' },
      { id: 14, to_project: 'keeper', action: 'tune', reason: 'raise a cap', payload: { knob: 'maxDailyGasUsd', value: 1_000 }, status: 'open' },
      { id: 15, to_project: 'chronos', action: 'halt', reason: 'not for the keeper', payload: {}, status: 'open' },
    );
    const stopFile = join(dir, 'STOP');
    const tuningFile = join(dir, 'state', 'tuning.json');
    const handler = createInstructionHandler({
      stopFile,
      tuningFile,
      current: { POLL_MS: 250, SWEEP_MS: 15_000, HOT_HEALTH_FACTOR: 1.05, HOT_MAX: 64, ARM_TTL_MS: 2_000 },
      audit: () => undefined,
    });
    const { log } = quiet();
    const publisher = createHubPublisher({ config: configFor(hub, file), key, dryRun: true, chainId: 8453, version: 't', log, handler });
    const polled = await publisher.pollInstructions();
    assert.deepEqual(polled, { read: 4, closed: 4 });

    const byId = new Map(hub.instructions.map((i) => [i.id, i]));
    assert.equal(byId.get(11)?.status, 'done');
    assert.equal(byId.get(12)?.status, 'refused');
    assert.equal(byId.get(13)?.status, 'done');
    assert.equal(byId.get(14)?.status, 'refused');
    assert.match(String(byId.get(14)?.result?.why), /money parameters are never adjustable/);
    assert.equal(byId.get(15)?.status, 'open', "the keeper never sees another project's instruction");
    assert.equal(killSwitchEngaged(stopFile), true);
    assert.deepEqual(JSON.parse(readFileSync(tuningFile, 'utf8')), { SWEEP_MS: 30_000 });

    // A second close of the same id is 409 already_closed, as the hub answers it.
    const twice = await postSigned(`${hub.base}/decisions`, { op: 'close', id: 11, status: 'done', result: {} }, key);
    assert.equal(twice.status, 409);
    const theirs = await postSigned(`${hub.base}/decisions`, { op: 'close', id: 15, status: 'done', result: {} }, key);
    assert.equal(theirs.status, 409);
    assert.match(theirs.ok ? '' : theirs.reason, /not_yours/);
    assert.equal((await publisher.pollInstructions()).read, 0, 'nothing is left open for keeper');
  } finally {
    await hub.close();
  }
});

test('an ingest without the loop route pauses the publisher quietly, and the key file is still the only copy', async () => {
  const hub = await startFakeHub({ loopDeployed: false });
  try {
    const { key, file, dir } = makeKey();
    const enrolled = await enrollDevice(`${hub.base}/release`, key, 'keeper-test');
    assert.ok(enrolled.ok);
    hub.approve(enrolled.code, 'keeper');
    const { log, said } = quiet();
    const publisher = createHubPublisher({ config: configFor(hub, file), key, dryRun: true, chainId: 8453, version: 't', log });
    publisher.record({ kind: 'revert' });
    await publisher.flush();
    publisher.record({ kind: 'revert' });
    await publisher.flush();
    assert.equal(said.filter((line) => line.includes('does not take loop events yet')).length, 1);
    assert.equal(publisher.status().pausedDrops, 1);
    const pem = readFileSync(file, 'utf8');
    assert.ok(!said.some((line) => line.includes(pem.slice(30, 60))), 'no log line carries the key');
    assert.equal(existsSync(join(dir, 'STOP')), false);
  } finally {
    await hub.close();
  }
});
