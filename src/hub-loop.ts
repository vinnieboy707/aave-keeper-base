/**
 * The keeper joins the project loop: its events, signed by its own device key,
 * into the Chronos hub's `ingest` function, and its instructions read back from
 * the hub's `decisions` function.
 *
 * The contract is chronos-console PR #23 ("The keeper signing contract"). The
 * hub checks every call in `ingest/chronos-console/server/functions/ingest/auth.ts`
 * lines 11-26: an Ed25519 signature over `<ts>.<body>` from an approved device,
 * the ts 13 digits and within 60 s. There is no shared secret and no apikey
 * header: the device key never leaves this host, and the hub decides from the
 * key alone which project the device speaks for (`keeper`, once the owner runs
 * `loop_device_assign`).
 *
 * Five rules make it safe beside a money loop, and each is a test in
 * `tests/hub-loop.test.ts`:
 *
 * 1. **Off unless both are set.** `HUB_INGEST_URL` and `HUB_DEVICE_KEY_FILE`.
 *    Half a configuration is a logged reason, never a start failure.
 * 2. **Never blocks, never throws.** `record` and `beat` return at once; the
 *    network runs behind them with a short timeout, and every fault is a counted,
 *    logged result.
 * 3. **Bounded.** At most `maxQueue` rows wait; the oldest goes first and each
 *    one dropped is counted.
 * 4. **Never live by default.** A dry run is `shadow`. Only a keeper started with
 *    signing on reports `live`.
 * 5. **The key is never printed.** It lives in a closure; only the public key
 *    and signatures leave it, and nothing here signs, sends or funds a
 *    transaction.
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign as edSign } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { redactSecrets } from './logger.js';
import { readKeeperEvent, type KeeperEvent, type KeeperEventKind, type KeeperWebhook } from './webhook.js';

/** The kinds the hub lets project `keeper` write (chronos-console PR #23, `loop_projects.kinds`). */
export const HUB_KEEPER_KINDS = [
  'heartbeat',
  'liquidation_found',
  'liquidation_sent',
  'send_refused',
  'revert',
  'keeper_down',
  'finding',
  'alert',
  'status',
] as const;

export type HubKind = (typeof HUB_KEEPER_KINDS)[number];
export type HubMode = 'live' | 'shadow' | 'mock';
export type HubSeverity = 'debug' | 'info' | 'warn' | 'error' | 'fatal';

/** One `project_events` row as the `{loop:'event'}` route takes it. */
export interface HubRow {
  kind: HubKind;
  mode: HubMode;
  severity: HubSeverity;
  subject: string;
  payload: Record<string, unknown>;
  idempotency_key: string;
}

/** The route's own limits: subject 200 characters, 1..100 rows, a key of 1..128. */
export const MAX_SUBJECT = 200;
export const MAX_ROWS_PER_CALL = 100;
const MAX_KEY = 128;
const MAX_DETAIL = 500;

/**
 * Each keeper event, as a hub kind. Five map one to one; the four problem
 * reports are `alert`s that keep their own name in the payload, `optimal_range`
 * is a `finding`, and a restart is a `status`, because a restart is not a pass
 * and must never read as a heartbeat.
 */
export const KIND_MAP: Readonly<Record<KeeperEventKind, { kind: HubKind; severity: HubSeverity }>> = {
  liquidation_found: { kind: 'liquidation_found', severity: 'info' },
  optimal_range: { kind: 'finding', severity: 'info' },
  health_warning: { kind: 'alert', severity: 'warn' },
  liquidation_sent: { kind: 'liquidation_sent', severity: 'info' },
  send_refused: { kind: 'send_refused', severity: 'warn' },
  revert: { kind: 'revert', severity: 'warn' },
  gas_problem: { kind: 'alert', severity: 'warn' },
  balance_problem: { kind: 'alert', severity: 'warn' },
  health_read_failed: { kind: 'alert', severity: 'warn' },
  keeper_down: { kind: 'keeper_down', severity: 'error' },
  keeper_restart: { kind: 'status', severity: 'info' },
};

/** Only a keeper that can sign is live. A dry run is shadow, always. */
export function hubModeFor(dryRun: boolean): HubMode {
  return dryRun === false ? 'live' : 'shadow';
}

const clean = (text: unknown, max: number): string =>
  redactSecrets(String(text ?? '').trim().replace(/\s+/g, ' ')).slice(0, max);

/** One keeper event as one row. The key is this run and the event's number in it. */
export function keeperEventRow(event: KeeperEvent, mode: HubMode, key: string): HubRow {
  const mapped = KIND_MAP[event.kind];
  const subject = clean(event.subject, MAX_SUBJECT);
  const detail = clean(event.detail, MAX_DETAIL);
  return {
    kind: mapped.kind,
    mode,
    severity: mapped.severity,
    subject: subject === '' ? event.kind : subject,
    payload: { keeperKind: event.kind, ...(detail === '' ? {} : { detail }) },
    idempotency_key: key.slice(0, MAX_KEY),
  };
}

export interface HeartbeatFacts {
  pass: number;
  version: string;
  chainId: number;
  dryRun: boolean;
  uptimeS: number;
  queue: { held: number; dropped: number; refused: number };
}

/** One heartbeat: a pass of the main loop that is alive, never a timer on its own. */
export function heartbeatRow(facts: HeartbeatFacts, mode: HubMode, key: string): HubRow {
  return {
    kind: 'heartbeat',
    mode,
    severity: 'info',
    subject: `pass ${facts.pass}`,
    payload: { ...facts },
    idempotency_key: key.slice(0, MAX_KEY),
  };
}

// ---------------------------------------------------------------------------
// The device key and the signature
// ---------------------------------------------------------------------------

/** The string every call signs: the ts, a literal dot, the raw body (auth.ts:20). */
export function canonicalMessage(ts: string, body: string): string {
  return `${ts}.${body}`;
}

/** The string an enrollment signs (release/index.ts:59). */
export function enrollMessage(ts: string, pubkey: string, name: string): string {
  return `enroll.${ts}.${pubkey}.${name}`;
}

/** The public half and a signer. The private half has no property to be read from. */
export interface DeviceKey {
  readonly pub: string;
  sign(message: string): string;
}

/** The server's public-key shape (auth.ts:7). */
export const PUB_PATTERN = /^[A-Za-z0-9+/=]{40,120}$/;

export function deviceKeyFromPem(pem: string): DeviceKey {
  const secret = createPrivateKey(pem);
  if (secret.asymmetricKeyType !== 'ed25519') throw new Error('the device key is not an Ed25519 key');
  const pub = createPublicKey(secret).export({ type: 'spki', format: 'der' }).toString('base64');
  return { pub, sign: (message: string) => edSign(null, Buffer.from(message), secret).toString('base64') };
}

export type KeyLoad = { ok: true; key: DeviceKey } | { ok: false; reason: string };

/**
 * Reads the key file. A file another user can read is refused, the same rule
 * `check:security` applies to every secret file: an exposed device key lets
 * anyone speak as the keeper.
 */
export function loadDeviceKey(file: string): KeyLoad {
  if (!existsSync(file)) return { ok: false, reason: `no device key at ${file}: run npm run hub:enroll` };
  try {
    if (process.platform !== 'win32' && (statSync(file).mode & 0o077) !== 0) {
      return { ok: false, reason: `${file} can be read by other users: chmod 600 it` };
    }
    return { ok: true, key: deviceKeyFromPem(readFileSync(file, 'utf8')) };
  } catch (err) {
    // strict: the reason names the file and the parser's first line, never the key
    return { ok: false, reason: `${file} is not a usable Ed25519 key: ${firstLine(err)}` };
  }
}

/**
 * Makes the key once (mode 600, its folder 700), or loads the one already
 * there. It never overwrites: a new key is a new device the owner must approve.
 */
export function createOrLoadDeviceKey(file: string): { created: boolean } & KeyLoad {
  if (existsSync(file)) return { created: false, ...loadDeviceKey(file) };
  const { privateKey } = generateKeyPairSync('ed25519');
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, pem, { mode: 0o600, flag: 'wx' });
  return { created: true, ...loadDeviceKey(file) };
}

/** The three headers that prove this body came from this device (sync.cjs:17-20). */
function signedHeaders(key: DeviceKey, body: string, now: number): Record<string, string> {
  const ts = String(Math.trunc(now));
  return {
    'content-type': 'application/json',
    'x-device-pub': key.pub,
    'x-chronos-ts': ts,
    'x-chronos-sig': key.sign(canonicalMessage(ts, body)),
  };
}

function firstLine(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  return redactSecrets(text.split('\n')[0] ?? text).slice(0, 200);
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export interface HubConfig {
  ingestUrl: string;
  decisionsUrl: string;
  releaseUrl: string;
  keyFile: string;
  heartbeatMs: number;
  pollMs: number;
  timeoutMs: number;
  /** `HUB_INSTRUCTIONS=off` reads nothing back; events still go out. */
  instructions: boolean;
}

export type HubConfigResult = { enabled: true; config: HubConfig } | { enabled: false; reason: string };

/** A Supabase function address, or a loopback one for a local test server (sync.cjs:13). */
function ingestUrlOk(url: string): boolean {
  return (
    /^https:\/\/[a-z0-9-]+\.supabase\.co\/functions\/v1\/ingest$/i.test(url) ||
    /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/(.*\/)?ingest$/.test(url)
  );
}

function bounded(raw: string | undefined, fallback: number, min: number, max: number): number {
  const value = Number(raw?.trim() ?? '');
  if (raw === undefined || raw.trim() === '' || !Number.isFinite(value)) return fallback;
  return Math.min(Math.max(Math.round(value), min), max);
}

export const DEFAULT_HEARTBEAT_MS = 60_000;
/** The hub expects a keeper heartbeat every 300 s; the cap keeps one pass of slack. */
export const MAX_HEARTBEAT_MS = 240_000;

export function hubConfigFromEnv(env: NodeJS.ProcessEnv = process.env): HubConfigResult {
  const url = env.HUB_INGEST_URL?.trim() ?? '';
  const keyFile = env.HUB_DEVICE_KEY_FILE?.trim() ?? '';
  if (url === '' && keyFile === '') return { enabled: false, reason: 'HUB_INGEST_URL and HUB_DEVICE_KEY_FILE are not set' };
  if (url === '') return { enabled: false, reason: 'HUB_DEVICE_KEY_FILE is set without HUB_INGEST_URL' };
  if (keyFile === '') return { enabled: false, reason: 'HUB_INGEST_URL is set without HUB_DEVICE_KEY_FILE' };
  if (!ingestUrlOk(url)) {
    return { enabled: false, reason: 'HUB_INGEST_URL must be https://<ref>.supabase.co/functions/v1/ingest' };
  }
  return {
    enabled: true,
    config: {
      ingestUrl: url,
      decisionsUrl: url.replace(/ingest$/, 'decisions'),
      releaseUrl: url.replace(/ingest$/, 'release'),
      keyFile,
      heartbeatMs: bounded(env.HUB_HEARTBEAT_MS, DEFAULT_HEARTBEAT_MS, 15_000, MAX_HEARTBEAT_MS),
      pollMs: bounded(env.HUB_POLL_MS, 60_000, 15_000, 3_600_000),
      timeoutMs: bounded(env.HUB_TIMEOUT_MS, 3_000, 500, 15_000),
      instructions: (env.HUB_INSTRUCTIONS?.trim().toLowerCase() ?? '') !== 'off',
    },
  };
}

// ---------------------------------------------------------------------------
// One signed call
// ---------------------------------------------------------------------------

export type HubFetch = (url: string, init: RequestInit) => Promise<Pick<Response, 'status' | 'text'>>;

export type CallResult =
  | { ok: true; status: number; body: Record<string, unknown> }
  | { ok: false; status: number; reason: string; body: Record<string, unknown> };

const defaultFetch: HubFetch = (url, init) => fetch(url, init);

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? { ...value } : {};
}

/**
 * POSTs one signed JSON body. Never throws: a transport failure is status 0. The
 * timer is our own and is cleared, so a hung hub costs `timeoutMs` and no more.
 */
export async function postSigned(
  url: string,
  payload: unknown,
  key: DeviceKey,
  options: { fetchImpl?: HubFetch; timeoutMs?: number; now?: () => number } = {},
): Promise<CallResult> {
  const timeoutMs = options.timeoutMs ?? 3_000;
  let body: string;
  try {
    body = JSON.stringify(payload);
  } catch (err) {
    // strict: an unserialisable payload is a refused call, returned to the caller
    return { ok: false, status: 0, reason: `bad payload: ${firstLine(err)}`, body: {} };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await (options.fetchImpl ?? defaultFetch)(url, {
      method: 'POST',
      headers: signedHeaders(key, body, (options.now ?? Date.now)()),
      body,
      signal: controller.signal,
    });
    const text = await response.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = asRecord(JSON.parse(text));
    } catch {
      // strict: a non-JSON answer keeps its status; the reason below carries its start
      parsed = { error: text.slice(0, 160) };
    }
    if (response.status >= 200 && response.status < 300) return { ok: true, status: response.status, body: parsed };
    const said = typeof parsed.error === 'string' ? parsed.error : 'no message';
    return { ok: false, status: response.status, reason: `HTTP ${response.status} ${clean(said, 200)}`, body: parsed };
  } catch (err) {
    // strict: a transport failure is status 0, returned; the keeper never waits on the hub
    const reason = controller.signal.aborted ? `no answer within ${timeoutMs} ms` : `unreachable: ${firstLine(err)}`;
    return { ok: false, status: 0, reason, body: {} };
  } finally {
    clearTimeout(timer);
  }
}

/** The name the portal shows: what the server keeps (release/index.ts:57), cleaned before it is signed. */
export function cleanDeviceName(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_ .@-]/g, '').slice(0, 64);
  return cleaned === '' ? 'keeper' : cleaned;
}

export type EnrollResult =
  | { ok: true; id: string; status: string; code: string }
  | { ok: false; reason: string };

/**
 * The one unsigned call: `{op:'enroll', name, pubkey, ts, sig}` to the release
 * function, `sig` over `enroll.<ts>.<pubkey>.<name>` (contract step 2). The
 * answer is the device id, its status and the pairing code the owner approves.
 */
export async function enrollDevice(
  releaseUrl: string,
  key: DeviceKey,
  rawName: string,
  options: { fetchImpl?: HubFetch; timeoutMs?: number; now?: () => number } = {},
): Promise<EnrollResult> {
  const name = cleanDeviceName(rawName);
  const ts = String(Math.trunc((options.now ?? Date.now)()));
  const body = JSON.stringify({ op: 'enroll', name, pubkey: key.pub, ts, sig: key.sign(enrollMessage(ts, key.pub, name)) });
  const timeoutMs = options.timeoutMs ?? 15_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await (options.fetchImpl ?? defaultFetch)(releaseUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      signal: controller.signal,
    });
    const text = await response.text();
    let answer: Record<string, unknown> = {};
    try {
      answer = asRecord(JSON.parse(text));
    } catch {
      // strict: a non-JSON answer is reported by its status and first characters
      answer = { error: text.slice(0, 160) };
    }
    if (response.status !== 200 || answer.ok !== true) {
      const said = typeof answer.error === 'string' ? answer.error : 'no message';
      return { ok: false, reason: `HTTP ${response.status} ${clean(said, 200)}` };
    }
    return { ok: true, id: String(answer.id ?? ''), status: String(answer.status ?? ''), code: String(answer.code ?? '') };
  } catch (err) {
    // strict: the failure is returned; the script prints it and exits non-zero
    return { ok: false, reason: controller.signal.aborted ? `no answer within ${timeoutMs} ms` : `unreachable: ${firstLine(err)}` };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// The publisher
// ---------------------------------------------------------------------------

/** One open instruction, as `{op:'instructions'}` returns it (decisions/index.ts:42-46). */
export interface HubInstruction {
  id: number;
  action: string;
  reason: string;
  payload: Record<string, unknown>;
}

export interface InstructionOutcome {
  status: 'done' | 'refused';
  result: Record<string, unknown>;
}

export type InstructionHandler = (instruction: HubInstruction) => InstructionOutcome;

export interface HubLog {
  info: (message: string) => void;
  warn: (message: string) => void;
  error: (message: string) => void;
}

export interface HubStatus {
  enabled: boolean;
  held: number;
  sent: number;
  duplicates: number;
  refused: number;
  dropped: number;
  pausedDrops: number;
  pausedUntil: number | null;
  lastError: string | null;
  instructionsClosed: number;
}

export interface HubPublisher {
  /** Queues one keeper event. Returns at once and never throws. */
  record: (event: KeeperEvent) => void;
  /** Called from each pass: a heartbeat at most once per interval, and the instruction poll. */
  beat: (pass: number) => void;
  /** Sends what is held. Resolves when the queue is empty or a send failed; never rejects. */
  flush: () => Promise<void>;
  /** Reads the open instructions, acts through the handler, closes each one. Never rejects. */
  pollInstructions: () => Promise<{ read: number; closed: number; reason?: string }>;
  /**
   * Lets an instruction close and the held rows go before the keeper stops (a
   * `halt` stops it at the next pass). Waits at most `maxMs`; never rejects.
   */
  settle: (maxMs?: number) => Promise<void>;
  status: () => HubStatus;
}

export interface PublisherOptions {
  config: HubConfig;
  key: DeviceKey;
  dryRun: boolean;
  chainId: number;
  version: string;
  handler?: InstructionHandler;
  fetchImpl?: HubFetch;
  now?: () => number;
  log: HubLog;
  maxQueue?: number;
  runId?: string;
}

/** An ingest without the loop route answers 400 "unknown table"; a missing function answers 404. */
const NOT_DEPLOYED = /^HTTP (400 unknown table\b|404\b)/;
/** A decisions function without step 5 answers 400 naming only list and ack. */
const DECISIONS_NOT_DEPLOYED = /^HTTP (400 op must be list(?!.*instructions)|404\b)/;
export const PAUSE_MS = 60 * 60 * 1000;
const APPROVAL_PAUSE_MS = 5 * 60 * 1000;
const RETRY_MS = 10_000;
export const DEFAULT_MAX_QUEUE = 500;

export function createHubPublisher(options: PublisherOptions): HubPublisher {
  const { config, key, log } = options;
  const now = options.now ?? Date.now;
  const mode = hubModeFor(options.dryRun);
  const runId = options.runId ?? randomBytes(6).toString('hex');
  const maxQueue = Math.max(1, options.maxQueue ?? DEFAULT_MAX_QUEUE);
  const startedAt = now();
  const call = (url: string, payload: unknown): Promise<CallResult> =>
    postSigned(url, payload, key, { fetchImpl: options.fetchImpl, timeoutMs: config.timeoutMs, now });

  const held: HubRow[] = [];
  let seq = 0;
  let beats = 0;
  let sent = 0;
  let duplicates = 0;
  let refused = 0;
  let dropped = 0;
  let pausedDrops = 0;
  let pausedUntil = 0;
  let retryAt = 0;
  let lastError: string | null = null;
  let sending: Promise<void> | undefined;
  let lastBeatAt = Number.NEGATIVE_INFINITY;
  let lastPollAt = Number.NEGATIVE_INFINITY;
  let polling: Promise<{ read: number; closed: number; reason?: string }> | undefined;
  let pollPausedUntil = 0;
  let instructionsClosed = 0;
  const said = new Set<string>();
  /** An outcome is kept until its close lands, so a lost answer never acts twice. */
  const outcomes = new Map<number, InstructionOutcome>();

  const once = (level: 'info' | 'warn' | 'error', topic: string, message: string): void => {
    if (said.has(topic)) return;
    said.add(topic);
    log[level](message);
  };

  const enqueue = (row: HubRow): void => {
    if (pausedUntil > now()) {
      pausedDrops += 1;
      return;
    }
    held.push(row);
    while (held.length > maxQueue) {
      held.shift();
      dropped += 1;
    }
    kick();
  };

  const kick = (): void => {
    if (sending !== undefined || held.length === 0 || retryAt > now()) return;
    sending = sendHeld().finally(() => {
      sending = undefined;
    });
  };

  /** A refused row is named at most once per kind and code every ten minutes; every one is counted. */
  const lastNamed = new Map<string, number>();
  const nameRefusal = (kind: string, code: string, why: string): void => {
    const topic = `${kind}|${code}`;
    const at = now();
    const last = lastNamed.get(topic);
    if (last !== undefined && at - last < 600_000) return;
    lastNamed.set(topic, at);
    log.warn(`hub: ${kind} refused (${code}${why})`);
  };

  /** The answer to a whole request that was not 2xx: pause, wait for the approval, or retry. */
  const onRefusedCall = (answer: Extract<CallResult, { ok: false }>, what: 'ingest' | 'decisions'): void => {
    lastError = answer.reason;
    if ((what === 'ingest' ? NOT_DEPLOYED : DECISIONS_NOT_DEPLOYED).test(answer.reason) || (what === 'decisions' && answer.status === 400)) {
      refused += held.length;
      held.length = 0;
      pausedUntil = now() + PAUSE_MS;
      once(
        'warn',
        'not-deployed',
        `hub: the ${what} function does not take loop events yet (${answer.reason}); loop events pause for 60 min and the keeper carries on`,
      );
      return;
    }
    if (answer.status === 403) {
      retryAt = now() + APPROVAL_PAUSE_MS;
      once(
        'warn',
        `403:${answer.reason}`,
        `hub: ${answer.reason}. The owner approves it with: select public.loop_device_assign('<code>', 'keeper', true);`,
      );
      return;
    }
    retryAt = now() + RETRY_MS;
    once('warn', `retry:${answer.status}`, `hub: send failed (${answer.reason}); held rows are retried, the keeper carries on`);
  };

  /**
   * The hub files a row under the device's project, whatever the row says. A
   * device enrolled but not yet assigned is `chronos`, and a keeper heartbeat
   * filed there would read as the engine's. So before the first row goes out the
   * project is read with the one call that writes nothing, and nothing is sent
   * until it is `keeper`.
   */
  let projectOk = false;
  async function confirmProject(): Promise<boolean> {
    if (projectOk) return true;
    const answer = await call(config.decisionsUrl, { op: 'instructions' });
    if (!answer.ok) {
      onRefusedCall(answer, 'decisions');
      return false;
    }
    if (answer.body.project !== 'keeper') {
      retryAt = now() + APPROVAL_PAUSE_MS;
      once(
        'error',
        `project:${String(answer.body.project)}`,
        `hub: this device is filed under ${clean(answer.body.project, 40) || 'no project'}, not keeper; nothing is sent until the owner runs select public.loop_device_assign('<code>', 'keeper', true);`,
      );
      return false;
    }
    projectOk = true;
    return true;
  }

  async function sendHeld(): Promise<void> {
    while (held.length > 0) {
      if (!(await confirmProject())) return;
      const batch = held.slice(0, MAX_ROWS_PER_CALL);
      const answer = await call(config.ingestUrl, { loop: 'event', rows: batch });
      if (answer.ok) {
        held.splice(0, batch.length);
        lastError = null;
        if (answer.body.project !== 'keeper') projectOk = false;
        const results = Array.isArray(answer.body.results) ? answer.body.results : [];
        batch.forEach((row, index) => {
          const result = asRecord(results[index]);
          if (result.ok === true) {
            if (result.duplicate === true) duplicates += 1;
            else sent += 1;
            return;
          }
          refused += 1;
          const code = typeof result.code === 'string' ? result.code : 'no result';
          const why = typeof result.why === 'string' ? `: ${clean(result.why, 160)}` : '';
          nameRefusal(row.kind, code, why);
        });
        continue;
      }
      if (NOT_DEPLOYED.test(answer.reason) || answer.status === 403 || answer.status === 0 || answer.status === 401 || answer.status === 429 || answer.status >= 500) {
        onRefusedCall(answer, 'ingest');
        return;
      }
      // Any other refusal of the whole request would be refused again: drop it so
      // it cannot hold up the rows behind it.
      lastError = answer.reason;
      held.splice(0, batch.length);
      refused += batch.length;
      log.warn(`hub: ${batch.length} event(s) refused by the ingest route (${answer.reason})`);
    }
  }

  async function pollOnce(): Promise<{ read: number; closed: number; reason?: string }> {
    const handler = options.handler;
    if (handler === undefined || !config.instructions) return { read: 0, closed: 0, reason: 'instructions are off' };
    if (pollPausedUntil > now()) return { read: 0, closed: 0, reason: 'paused' };
    const answer = await call(config.decisionsUrl, { op: 'instructions' });
    if (!answer.ok) {
      if (DECISIONS_NOT_DEPLOYED.test(answer.reason)) {
        pollPausedUntil = now() + PAUSE_MS;
        once('warn', 'decisions-not-deployed', `hub: the decisions function does not serve instructions yet (${answer.reason}); the read pauses for 60 min`);
      } else {
        once('warn', `poll:${answer.status}`, `hub: instruction read failed (${answer.reason}); it is tried again next poll`);
      }
      return { read: 0, closed: 0, reason: answer.reason };
    }
    const list = Array.isArray(answer.body.instructions) ? answer.body.instructions : [];
    let closed = 0;
    for (const raw of list) {
      const row = asRecord(raw);
      const id = row.id;
      if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) continue;
      let outcome = outcomes.get(id);
      if (outcome === undefined) {
        const instruction: HubInstruction = {
          id,
          action: typeof row.action === 'string' ? row.action : '',
          reason: typeof row.reason === 'string' ? clean(row.reason, 300) : '',
          payload: asRecord(row.payload),
        };
        try {
          outcome = handler(instruction);
        } catch (err) {
          // strict: a handler fault is a refusal with its reason, closed like any other
          outcome = { status: 'refused', result: { why: `the keeper could not act: ${firstLine(err)}` } };
        }
        outcomes.set(id, outcome);
        log.info(`hub: instruction ${id} (${clean(instruction.action, 48)}) ${outcome.status}`);
      }
      const close = await call(config.decisionsUrl, { op: 'close', id, status: outcome.status, result: outcome.result });
      if (close.ok || close.status === 409) {
        outcomes.delete(id);
        if (close.ok) {
          closed += 1;
          instructionsClosed += 1;
        }
        continue;
      }
      log.warn(`hub: instruction ${id} not closed yet (${close.reason}); it is closed on the next poll`);
    }
    return { read: list.length, closed };
  }

  const guard = <T>(what: string, fallback: T, body: () => T): T => {
    try {
      return body();
    } catch (err) {
      // strict: the hub path never reaches the keeper; the fault is logged and counted
      lastError = `${what}: ${firstLine(err)}`;
      log.error(`hub: ${lastError}`);
      return fallback;
    }
  };

  return {
    record: (event) =>
      guard('record', undefined, () => {
        seq += 1;
        enqueue(keeperEventRow(event, mode, `ev:${runId}:${seq}`));
      }),
    beat: (pass) =>
      guard('beat', undefined, () => {
        const at = now();
        if (at - lastBeatAt >= config.heartbeatMs) {
          lastBeatAt = at;
          beats += 1;
          const facts: HeartbeatFacts = {
            pass,
            version: options.version,
            chainId: options.chainId,
            dryRun: options.dryRun,
            uptimeS: Math.round((at - startedAt) / 1000),
            queue: { held: held.length, dropped, refused },
          };
          enqueue(heartbeatRow(facts, mode, `hb:${runId}:${beats}`));
        }
        if (options.handler !== undefined && config.instructions && at - lastPollAt >= config.pollMs && polling === undefined) {
          lastPollAt = at;
          polling = pollOnce()
            .catch((err: unknown) => {
              // strict: a poll fault is logged and the next poll tries again
              log.error(`hub: instruction poll failed: ${firstLine(err)}`);
              return { read: 0, closed: 0, reason: firstLine(err) };
            })
            .finally(() => {
              polling = undefined;
            });
        }
      }),
    flush: async () => {
      try {
        kick();
        while (sending !== undefined) await sending;
      } catch (err) {
        // strict: a flush fault is logged; the caller is never thrown at
        log.error(`hub: flush failed: ${firstLine(err)}`);
      }
    },
    pollInstructions: async () => {
      try {
        if (polling !== undefined) return await polling;
        return await pollOnce();
      } catch (err) {
        // strict: a poll fault is a reason, never an exception into the keeper
        return { read: 0, closed: 0, reason: firstLine(err) };
      }
    },
    settle: async (maxMs = 2 * config.timeoutMs) => {
      let timer: NodeJS.Timeout | undefined;
      const limit = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, Math.max(0, maxMs));
      });
      const work = (async () => {
        if (polling !== undefined) await polling;
        kick();
        while (sending !== undefined) await sending;
      })().catch((err: unknown) => {
        // strict: settling is best effort on the way down; the fault is logged
        log.error(`hub: settle failed: ${firstLine(err)}`);
      });
      try {
        await Promise.race([work, limit]);
      } finally {
        clearTimeout(timer);
      }
    },
    status: () => ({
      enabled: true,
      held: held.length,
      sent,
      duplicates,
      refused,
      dropped,
      pausedDrops,
      pausedUntil: pausedUntil > 0 ? pausedUntil : null,
      lastError,
      instructionsClosed,
    }),
  };
}

/** The publisher a keeper gets when the hub is off: it does nothing, and says why once. */
function disabledHub(reason: string): HubPublisher {
  return {
    record: () => undefined,
    beat: () => undefined,
    flush: async () => undefined,
    pollInstructions: async () => ({ read: 0, closed: 0, reason }),
    settle: async () => undefined,
    status: () => ({
      enabled: false,
      held: 0,
      sent: 0,
      duplicates: 0,
      refused: 0,
      dropped: 0,
      pausedDrops: 0,
      pausedUntil: null,
      lastError: reason,
      instructionsClosed: 0,
    }),
  };
}

/**
 * The keeper's entry: the publisher when both variables are set and the key
 * loads, otherwise the do-nothing one with the reason in the log. Never throws.
 */
export function hubFromEnv(
  options: Omit<PublisherOptions, 'config' | 'key'>,
  env: NodeJS.ProcessEnv = process.env,
): HubPublisher {
  const found = hubConfigFromEnv(env);
  if (!found.enabled) {
    const configured = (env.HUB_INGEST_URL?.trim() ?? '') !== '' || (env.HUB_DEVICE_KEY_FILE?.trim() ?? '') !== '';
    if (configured) options.log.error(`hub: off — ${found.reason}`);
    return disabledHub(found.reason);
  }
  const loaded = loadDeviceKey(found.config.keyFile);
  if (!loaded.ok) {
    options.log.error(`hub: off — ${loaded.reason}`);
    return disabledHub(loaded.reason);
  }
  options.log.info(`hub: on, ${hubModeFor(options.dryRun)} events to the loop as device …${loaded.key.pub.slice(-12)}`);
  return createHubPublisher({ ...options, config: found.config, key: loaded.key });
}

/**
 * The relay webhook with the hub beside it: every event the keeper hands the
 * webhook is also queued for the hub. The webhook's own answer is returned
 * unchanged, and the hub can never reach it.
 */
export function withHub(webhook: KeeperWebhook, hub: HubPublisher): KeeperWebhook {
  return {
    send: async (raw: unknown) => {
      // Only what the webhook itself would accept: an event carrying an action
      // field is refused there by name, and it never reaches the hub either.
      const read = readKeeperEvent(raw);
      if (read.ok) hub.record(read.event);
      return webhook.send(raw);
    },
  };
}
