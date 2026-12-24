#!/usr/bin/env node
/**
 * The read-only dashboard server: watch the measurement from your own devices.
 *
 *   DASH_TOKEN=$(openssl rand -hex 32) npm run serve
 *
 * It serves one page and three JSON endpoints over the files the measurement
 * already writes (`logs/headstart-state.json`, `logs/headstart-summary.json`,
 * `logs/headstart.jsonl`). It never writes, never signs, never talks to a chain,
 * and has no route that can change the run.
 *
 * Access is device-only by construction:
 *
 *   - `DASH_TOKEN` lists one token per device; there is no default and the
 *     server refuses to start without one (`src/access.ts`).
 *   - The listener refuses a public bind address. Loopback, RFC 1918, a
 *     Tailscale/CGNAT address and IPv6 ULA are accepted; `0.0.0.0` or a public
 *     IP needs `DASH_ALLOW_PUBLIC=true`, which is the deliberate mistake, not
 *     the default.
 *   - A correct token exchanges for an HttpOnly, SameSite=Strict session cookie;
 *     failed logins are throttled per address and logged without the token.
 *
 * The pages come from `src/dashboard.ts` and load nothing from another origin:
 * no CDN, no font, no analytics, no camera or microphone API. See docs/SERVER.md.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { AttemptLimiter, clearedCookie, digest, isPrivateBindHost, newSessionId, parseCookies, parseDeviceTokens, sessionCookie, tokenMatches } from '../src/access.js';
import { loadDotEnv } from '../src/config.js';
import { dashboardPage, loginPage } from '../src/dashboard.js';
import { endsAtOf, parseState } from '../src/headstart.js';
import { buildOverview } from '../src/overview.js';
import { log } from '../src/logger.js';

const STATE = 'logs/headstart-state.json';
const SUMMARY = 'logs/headstart-summary.json';
const JOURNAL = 'logs/headstart.jsonl';
const LOCK = 'logs/headstart.lock';
const SESSION_COOKIE = 'dash_session';
const MAX_BODY_BYTES = 4_096;
const MAX_JOURNAL_BYTES = 4 * 1024 * 1024;
const DEFAULT_PORT = 8787;

const sessions = new Map<string, number>();
const limiter = new AttemptLimiter();

loadDotEnv();
const parsedTokens = parseDeviceTokens(process.env.DASH_TOKEN);
if (!parsedTokens.ok) {
  log.error(`dashboard refused: ${parsedTokens.reason}. Generate a device token with: openssl rand -hex 32`);
  process.exit(1);
}
const deviceDigests = parsedTokens.tokens.map((token) => digest(token));
const host = process.env.DASH_HOST?.trim() || '127.0.0.1';
const port = Number(process.env.DASH_PORT ?? DEFAULT_PORT);
const allowPublic = (process.env.DASH_ALLOW_PUBLIC ?? '').toLowerCase() === 'true';
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  log.error(`dashboard refused: DASH_PORT must be a port number, got "${process.env.DASH_PORT ?? ''}"`);
  process.exit(1);
}
const publicOrigins = (process.env.DASH_PUBLIC_ORIGIN ?? '')
  .split(',')
  .map((value) => value.trim())
  .filter((value) => value !== '');
const allowedOrigins = new Set<string>();
for (const value of publicOrigins) {
  try {
    const parsed = new URL(value);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.origin !== value.replace(/\/$/, '')) {
      throw new Error('origin must be http(s)://host[:port] with no path');
    }
    allowedOrigins.add(parsed.origin);
  } catch (error) {
    log.error(`dashboard refused: DASH_PUBLIC_ORIGIN entry is not an origin (${error instanceof Error ? error.message : String(error)})`);
    process.exit(1);
  }
}
if (!isPrivateBindHost(host) && !allowPublic) {
  log.error(
    `dashboard refused: ${host} is not a loopback or private address. Bind 127.0.0.1, a LAN address or a Tailscale address ` +
      '(100.64.0.0/10), or set DASH_ALLOW_PUBLIC=true if you truly mean to listen on a public interface.',
  );
  process.exit(1);
}

function json(res: ServerResponse, status: number, payload: unknown): void {
  send(res, status, 'application/json; charset=utf-8', `${JSON.stringify(payload, null, 2)}\n`);
}

function send(res: ServerResponse, status: number, type: string, body: string, extra: Record<string, string> = {}): void {
  res.writeHead(status, {
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Cache-Control': 'no-store',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), usb=(), bluetooth=(), payment=()',
    'Content-Security-Policy':
      "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    ...extra,
  });
  res.end(body);
}

function secureRequest(req: IncomingMessage): boolean {
  // A TLS socket carries `encrypted`; a plain socket does not, so test for the
  // property instead of casting the socket to a shape it may not have.
  const socket = req.socket;
  return req.headers['x-forwarded-proto'] === 'https' || ('encrypted' in socket && socket.encrypted === true);
}

function clientAddress(req: IncomingMessage): string {
  return req.socket.remoteAddress ?? 'unknown';
}

/** First value of a comma-separated forwarded header, if present. */
function firstHeader(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  const first = raw?.split(',')[0]?.trim();
  return first === '' ? undefined : first;
}

/** Form posts must come from this origin; a cross-site post is refused. */
function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  try {
    const parsed = new URL(origin).origin;
    if (allowedOrigins.has(parsed)) return true;
    const hosts = [req.headers.host, firstHeader(req.headers['x-forwarded-host'])].filter(
      (value): value is string => typeof value === 'string' && value !== '',
    );
    const protos = ['http', 'https', firstHeader(req.headers['x-forwarded-proto'])].filter(
      (value): value is string => typeof value === 'string' && value !== '',
    );
    return hosts.some((host) => protos.some((proto) => parsed === `${proto}://${host}`));
  } catch {
    // strict: an unparseable Origin header cannot match this origin, so the post is refused.
    return false;
  }
}

function sessionOf(req: IncomingMessage): string | undefined {
  const id = parseCookies(req.headers.cookie).get(SESSION_COOKIE);
  if (id === undefined) return undefined;
  const expiresAt = sessions.get(id);
  if (expiresAt === undefined) return undefined;
  if (Date.now() >= expiresAt) {
    sessions.delete(id);
    return undefined;
  }
  return id;
}

function requireSession(req: IncomingMessage, res: ServerResponse): boolean {
  if (sessionOf(req) !== undefined) return true;
  if (req.url?.startsWith('/api/') === true || req.url === '/healthz') {
    json(res, 401, { error: 'not signed in' });
  } else {
    send(res, 303, 'text/plain; charset=utf-8', 'sign in\n', { Location: '/login' });
  }
  return false;
}

async function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = '';
    let size = 0;
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => {
      size += Buffer.byteLength(chunk);
      if (size > MAX_BODY_BYTES) {
        reject(new Error(`request body over ${MAX_BODY_BYTES} bytes`));
        req.destroy();
        return;
      }
      body += chunk;
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function chunkRunning(): number | undefined {
  if (!existsSync(LOCK)) return undefined;
  const pid = Number(readFileSync(LOCK, 'utf8').trim());
  if (!Number.isInteger(pid) || pid <= 0) return undefined;
  try {
    process.kill(pid, 0);
    return pid;
  } catch {
    // strict: a dead pid is the answer to the liveness question; the lock is stale.
    return undefined;
  }
}

function statusPayload(): Record<string, unknown> {
  if (!existsSync(STATE)) return { checkpoint: false, serverTime: new Date().toISOString() };
  const parsed = parseState(readFileSync(STATE, 'utf8'));
  if (!parsed.ok) return { checkpoint: false, error: `checkpoint unusable: ${parsed.reason}` };
  const state = parsed.state;
  const endsAt = endsAtOf(state);
  const summary = existsSync(SUMMARY) ? (JSON.parse(readFileSync(SUMMARY, 'utf8')) as Record<string, unknown>) : undefined;
  return {
    checkpoint: true,
    serverTime: new Date().toISOString(),
    startedAt: new Date(state.startedAt).toISOString(),
    endsAt: new Date(endsAt).toISOString(),
    remainingMs: Math.max(0, endsAt - Date.now()),
    finished: state.finishedAt !== null || Date.now() >= endsAt,
    counters: state.counters,
    clockSkewMs: state.clockSkewMs,
    rpcHost: state.rpcHost,
    leadMs: summary?.leadMs ?? null,
    chunkPid: chunkRunning() ?? null,
  };
}

function journalTail(limit: number, kind: string | null): Record<string, unknown>[] {
  if (!existsSync(JOURNAL)) return [];
  const size = statSync(JOURNAL).size;
  const start = Math.max(0, size - MAX_JOURNAL_BYTES);
  const text = readFileSync(JOURNAL).subarray(start).toString('utf8');
  const lines = text.split('\n').filter((line) => line.trim().startsWith('{'));
  const out: Record<string, unknown>[] = [];
  for (const line of lines.slice(-limit)) {
    try {
      const entry = JSON.parse(line) as Record<string, unknown>;
      if (kind === null || entry.kind === kind) out.push(entry);
    } catch {
      // strict: a torn trailing line from a killed writer is skipped, not fatal.
      continue;
    }
  }
  return out;
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const method = req.method ?? 'GET';

  if (method === 'GET' && url.pathname === '/login') {
    if (sessionOf(req) !== undefined) {
      send(res, 303, 'text/plain; charset=utf-8', 'already signed in\n', { Location: '/' });
      return;
    }
    send(res, 200, 'text/html; charset=utf-8', loginPage(''));
    return;
  }

  if (method === 'POST' && url.pathname === '/login') {
    if (!sameOrigin(req)) {
      log.warn('cross-origin form post refused', {
        origin: req.headers.origin ?? null,
        host: req.headers.host ?? null,
        forwardedHost: req.headers['x-forwarded-host'] ?? null,
        forwardedProto: req.headers['x-forwarded-proto'] ?? null,
      });
      json(res, 403, { error: 'cross-origin form post refused' });
      return;
    }
    const address = clientAddress(req);
    if (!limiter.allow(address)) {
      log.warn(`dashboard login throttled for ${address}`);
      send(res, 429, 'text/html; charset=utf-8', loginPage('too many attempts; wait a minute and try again'));
      return;
    }
    void readBody(req)
      .then((body) => {
        const token = new URLSearchParams(body).get('token') ?? '';
        if (token.length > MAX_BODY_BYTES || !tokenMatches(token, deviceDigests)) {
          log.warn(`dashboard login refused for ${address}`);
          send(res, 401, 'text/html; charset=utf-8', loginPage('that token is not a device token for this server'));
          return;
        }
        limiter.reset(address);
        const id = newSessionId();
        sessions.set(id, Date.now() + 12 * 3_600_000);
        log.info(`dashboard sign-in from ${address}`);
        send(res, 303, 'text/plain; charset=utf-8', 'signed in\n', {
          Location: '/',
          'Set-Cookie': sessionCookie(SESSION_COOKIE, id, { secure: secureRequest(req) }),
        });
      })
      .catch((err: unknown) => {
        // strict: a body that cannot be read is answered as a bad request, not silently dropped.
        log.warn(`dashboard login body refused: ${err instanceof Error ? err.message : String(err)}`);
        send(res, 400, 'text/plain; charset=utf-8', 'bad request\n');
      });
    return;
  }

  if (method === 'POST' && url.pathname === '/logout') {
    const id = sessionOf(req);
    if (id !== undefined) sessions.delete(id);
    send(res, 303, 'text/plain; charset=utf-8', 'signed out\n', {
      Location: '/login',
      'Set-Cookie': clearedCookie(SESSION_COOKIE, { secure: secureRequest(req) }),
    });
    return;
  }

  if (method === 'GET' && url.pathname === '/') {
    if (!requireSession(req, res)) return;
    send(res, 200, 'text/html; charset=utf-8', dashboardPage());
    return;
  }

  if (method === 'GET' && url.pathname === '/api/status') {
    if (!requireSession(req, res)) return;
    json(res, 200, statusPayload());
    return;
  }

  if (method === 'GET' && url.pathname === '/api/overview') {
    if (!requireSession(req, res)) return;
    try {
      json(res, 200, buildOverview(process.cwd()));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log.warn(`dashboard overview read failed: ${message}`);
      json(res, 500, { error: `overview read failed: ${message}` });
    }
    return;
  }

  if (method === 'GET' && url.pathname === '/api/journal') {
    if (!requireSession(req, res)) return;
    const requested = Number(url.searchParams.get('limit') ?? '100');
    const limit = Number.isFinite(requested) ? Math.min(500, Math.max(1, Math.floor(requested))) : 100;
    const kind = url.searchParams.get('kind');
    json(res, 200, journalTail(limit, kind === null || kind === '' ? null : kind));
    return;
  }

  if (method === 'GET' && url.pathname === '/healthz') {
    if (!requireSession(req, res)) return;
    json(res, 200, { ok: true, serverTime: new Date().toISOString() });
    return;
  }

  json(res, 404, { error: 'not found' });
});

server.requestTimeout = 10_000;
server.headersTimeout = 5_000;
server.listen(port, host, () => {
  log.info(`dashboard listening on http://${host}:${port}`, {
    devices: deviceDigests.length,
    publicBind: allowPublic,
    readOnly: 'state, summary and journal; no write route exists',
  });
});

const prune = setInterval(() => {
  const now = Date.now();
  for (const [id, expiresAt] of sessions) if (now >= expiresAt) sessions.delete(id);
}, 600_000);
prune.unref();

function stop(signal: string): void {
  log.info(`dashboard stopping on ${signal}`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2_000).unref();
}
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
