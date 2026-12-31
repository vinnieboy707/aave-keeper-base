// PURPOSE: Cloudflare Worker entry: /mcp (token auth), /status live page, /api/status,.
/**
 * Cloudflare Worker entry: /mcp (token auth), /status live page, /api/status,
 * /fix-report, and cron self-wake every 15 minutes via the Durable Object.
 */
import { authorize } from './auth.js';
import { BrainEngine } from './brain.js';
import { QUARTER_HOURLY_CRON, runCronTasks } from './cron.js';
import { readKeeperHeartbeat, writeKeeperHeartbeat } from './heartbeat.js';
import { handleMcp } from './mcp.js';
import { handleProviderRoute, type ProviderPacer } from './providers.js';
import { redactText } from './redact.js';
import {
  SEND_LOCK_MAX_TTL_MS,
  SEND_LOCK_MIN_TTL_MS,
  SEND_LOCK_TTL_MS,
  acquireSendLock,
  checkSendLock,
  releaseSendLock,
  releaseStaleOnAlarm,
  type SendLockResult,
} from './send-lock.js';
import { renderStatusHtml } from './status.js';
import { callTool, summarize } from './tools.js';
import type { Env, Storage } from './types.js';

export interface DoStorage {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
  getAlarm?(): Promise<number | null>;
  setAlarm?(scheduledTime: number | Date): Promise<void>;
  deleteAlarm?(): Promise<void>;
}

interface DoState {
  storage: DoStorage;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const writeJson = (status: number, code: string, message: string): Response =>
  json({ error: code, status: 'REFUSED', message }, status);

export async function handleBrainRequest(
  request: Request,
  storage: Storage,
  env: Env,
  fetchImpl: typeof fetch = fetch,
  now: () => Date = () => new Date(),
  pacer?: ProviderPacer,
): Promise<Response> {
  const url = new URL(request.url);
  const engine = new BrainEngine(storage, env, fetchImpl, now);
  const ctx = { engine, env, fetchImpl, now };

  const providerResponse = await handleProviderRoute(request, env, fetchImpl, now, pacer);
  if (providerResponse !== null) return providerResponse;

  if (url.pathname === '/mcp') {
    const auth = authorize(request, env.BRAIN_TOKEN);
    if (!auth.ok) return writeJson(auth.status, auth.code, auth.body);
    return handleMcp(request, ctx);
  }

  if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/status')) {
    const html = renderStatusHtml(await engine.statusView());
    return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
  }

  if (request.method === 'GET' && url.pathname === '/api/status') {
    return json(summarize(await engine.statusView()));
  }

  if (request.method === 'POST' && url.pathname === '/_heartbeat') {
    const auth = authorize(request, env.BRAIN_TOKEN);
    if (!auth.ok) return writeJson(auth.status, auth.code, auth.body);
    let body: unknown;
    try {
      body = (await request.json()) as unknown;
    } catch {
      return json(
        { ok: false, status: 'REFUSED', wrote: false, code: 'BAD_JSON', error: 'REFUSED: heartbeat body is not JSON.', readAt: now().toISOString() },
        400,
      );
    }
    const result = await writeKeeperHeartbeat({ storage, env, input: body, now });
    if (result.ok) return json(result, 200);
    const status = result.code === 'KEEPER_KV_MISSING' ? 503 : result.code === 'BAD_HEARTBEAT' ? 400 : 502;
    return json(result, status);
  }

  if (request.method === 'GET' && url.pathname === '/api/heartbeat') {
    const result = await readKeeperHeartbeat(env, now);
    return json(result, result.ok ? 200 : 502);
  }

  if (request.method === 'POST' && url.pathname === '/_cron') {
    const auth = authorize(request, env.BRAIN_TOKEN);
    if (!auth.ok) return writeJson(auth.status, auth.code, auth.body);
    let cron = request.headers.get('X-Cron-Expression') ?? undefined;
    if (cron === undefined) {
      try {
        const body = (await request.json()) as { cron?: unknown };
        if (typeof body.cron === 'string') cron = body.cron;
      } catch {
        // strict: a body that is not JSON simply leaves the default quarter-hour schedule in place.
        cron = undefined;
      }
    }
    const result = await runCronTasks({ storage, engine, env, fetchImpl, now, cron });
    return json(result);
  }

  if (request.method === 'POST' && url.pathname === '/fix-report') {
    const auth = authorize(request, env.BRAIN_TOKEN);
    if (!auth.ok) return writeJson(auth.status, auth.code, auth.body);
    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return writeJson(400, 'BAD_JSON', 'REFUSED: fix report body is not JSON.');
    }
    try {
      const result = await callTool('record_fix', body, ctx);
      return json(result, 200);
    } catch (err) {
      return writeJson(400, 'FIX_REPORT_REFUSED', redactText(err instanceof Error ? err.message : String(err), env));
    }
  }

  return writeJson(404, 'NOT_FOUND', `REFUSED: unknown path ${redactText(url.pathname, env)}.`);
}

/**
 * Durable Object holding the brain state and the send lock.
 * Lock work is serialized through an internal promise queue so two concurrent
 * callers can never both see a free lock. alarm() releases a stale lock.
 */
export class BrainState {
  private readonly storage: Storage;
  private readonly raw: DoStorage;
  private readonly now: () => Date;
  private lockQueue: Promise<void> = Promise.resolve();

  constructor(state: DoState, private readonly env: Env, now: () => Date = () => new Date()) {
    const raw = state.storage;
    this.raw = raw;
    this.now = now;
    this.storage = {
      get: (key) => raw.get(key),
      put: (key, value) => raw.put(key, value),
      delete: (key) => raw.delete(key),
    };
  }

  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const next = this.lockQueue.then(work, work);
    this.lockQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  acquireSendLock(owner: string, ttlMs: number = SEND_LOCK_TTL_MS): Promise<SendLockResult> {
    return this.exclusive(() => acquireSendLock(this.raw, owner, this.now, ttlMs));
  }

  releaseSendLock(owner: string): Promise<SendLockResult> {
    return this.exclusive(() => releaseSendLock(this.raw, owner, this.now));
  }

  checkSendLock(owner: string): Promise<SendLockResult> {
    return this.exclusive(() => checkSendLock(this.raw, owner, this.now));
  }

  /** Durable Object alarm: release a stale send lock, or reschedule if fired early. Throws loudly on failure. */
  async alarm(): Promise<void> {
    const result = await this.exclusive(() => releaseStaleOnAlarm(this.raw, this.now));
    if (!result.ok) throw new Error(result.error ?? result.message);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/_lock') return this.handleLockRequest(request);
    return handleBrainRequest(request, this.storage, this.env, fetch, this.now);
  }

  private async handleLockRequest(request: Request): Promise<Response> {
    if (request.method !== 'POST') return writeJson(405, 'METHOD_NOT_ALLOWED', 'REFUSED: send lock route is POST only.');
    const auth = authorize(request, this.env.BRAIN_TOKEN);
    if (!auth.ok) return writeJson(auth.status, auth.code, auth.body);
    let body: unknown;
    try {
      body = (await request.json()) as unknown;
    } catch {
      return writeJson(400, 'BAD_JSON', 'REFUSED: send lock body is not JSON.');
    }
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return writeJson(400, 'BAD_LOCK_BODY', 'REFUSED: send lock body must be a JSON object with "action" and "owner".');
    }
    const b = body as Record<string, unknown>;
    const action = b.action;
    const owner = typeof b.owner === 'string' ? b.owner.trim() : '';
    if (action !== 'acquire' && action !== 'release' && action !== 'check') {
      return writeJson(400, 'BAD_ACTION', 'REFUSED: action must be acquire, release or check.');
    }
    if (owner === '') return writeJson(400, 'BAD_OWNER', 'REFUSED: owner is required for a send lock action.');
    let ttlMs = SEND_LOCK_TTL_MS;
    if (b.ttlMs !== undefined) {
      const n = Number(b.ttlMs);
      if (!Number.isFinite(n) || n < SEND_LOCK_MIN_TTL_MS || n > SEND_LOCK_MAX_TTL_MS) {
        return writeJson(400, 'BAD_TTL', `REFUSED: ttlMs must be a number from ${SEND_LOCK_MIN_TTL_MS} to ${SEND_LOCK_MAX_TTL_MS}.`);
      }
      ttlMs = n;
    }
    const result =
      action === 'acquire' ? await this.acquireSendLock(owner, ttlMs) : action === 'release' ? await this.releaseSendLock(owner) : await this.checkSendLock(owner);
    if (result.ok) return json(result, 200);
    const status = result.status === 'LOCKED' || result.status === 'LOCK_LOST' ? 409 : 503;
    return json(result, status);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (!env.BRAIN) {
      return writeJson(503, 'BRAIN_BINDING_MISSING', 'REFUSED: Durable Object binding BRAIN is not configured on this Worker.');
    }
    const id = env.BRAIN.idFromName('brain');
    return env.BRAIN.get(id).fetch(request);
  },

  async scheduled(event: { cron?: string }, env: Env): Promise<void> {
    if (!env.BRAIN) throw new Error('REFUSED: BRAIN binding missing; cron work cannot run.');
    const token = env.BRAIN_TOKEN?.trim();
    if (!token) throw new Error('REFUSED: BRAIN_TOKEN is not configured; scheduled cron tick cannot authenticate.');
    const cron = typeof event?.cron === 'string' && event.cron.trim() !== '' ? event.cron.trim() : QUARTER_HOURLY_CRON;
    const id = env.BRAIN.idFromName('brain');
    const res = await env.BRAIN.get(id).fetch('https://brain.internal/_cron', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'X-Cron-Expression': cron, 'Content-Type': 'application/json' },
      body: JSON.stringify({ cron }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      const detail = body ? `: ${redactText(body.slice(0, 200), env)}` : '';
      throw new Error(redactText(`FAILED: cron tick returned HTTP ${res.status}${detail}`, env));
    }
    let parsed: { ok?: unknown; failures?: unknown } | null = null;
    try {
      parsed = (await res.json()) as { ok?: unknown; failures?: unknown };
    } catch {
      // strict: an unreadable cron result is reported as FAILED right below.
      parsed = null;
    }
    if (parsed === null || parsed.ok !== true) {
      const list = parsed !== null && Array.isArray(parsed.failures) ? parsed.failures.map((f) => String(f)).join('; ') : '';
      const reason = list !== '' ? `: ${list}` : ' (no readable result)';
      throw new Error(redactText(`FAILED: scheduled cron tick ${cron} reported FAILED${reason}`, env));
    }
  },
};
