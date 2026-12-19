/**
 * Cloudflare Worker entry: /mcp (token auth), /status live page, /api/status,
 * /fix-report, and cron self-wake every 15 minutes via the Durable Object.
 */
import { authorize } from './auth.js';
import { BrainEngine } from './brain.js';
import { handleMcp } from './mcp.js';
import { redactText } from './redact.js';
import { renderStatusHtml } from './status.js';
import { callTool, summarize } from './tools.js';
import type { Env, Storage } from './types.js';

interface DoStorage {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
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
): Promise<Response> {
  const url = new URL(request.url);
  const engine = new BrainEngine(storage, env, fetchImpl, now);
  const ctx = { engine, env, fetchImpl, now };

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

  if (request.method === 'POST' && url.pathname === '/_cron') {
    const auth = authorize(request, env.BRAIN_TOKEN);
    if (!auth.ok) return writeJson(auth.status, auth.code, auth.body);
    const result = await engine.tick({ alert: true });
    return json({ ok: result.received.ok, summary: result.summary, failures: result.failures, read: result.received });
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

/** Durable Object holding the brain state. */
export class BrainState {
  private readonly storage: Storage;

  constructor(state: DoState, private readonly env: Env) {
    const raw = state.storage;
    this.storage = {
      get: (key) => raw.get(key),
      put: (key, value) => raw.put(key, value),
      delete: (key) => raw.delete(key),
    };
  }

  async fetch(request: Request): Promise<Response> {
    return handleBrainRequest(request, this.storage, this.env);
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

  async scheduled(_event: unknown, env: Env): Promise<void> {
    if (!env.BRAIN) throw new Error('REFUSED: BRAIN binding missing; cron work cannot run.');
    const token = env.BRAIN_TOKEN?.trim();
    if (!token) throw new Error('REFUSED: BRAIN_TOKEN is not configured; scheduled cron tick cannot authenticate.');
    const id = env.BRAIN.idFromName('brain');
    const res = await env.BRAIN.get(id).fetch('https://brain.internal/_cron', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      const detail = body ? `: ${redactText(body.slice(0, 200), env)}` : '';
      throw new Error(redactText(`FAILED: cron tick returned HTTP ${res.status}${detail}`, env));
    }
  },
};
