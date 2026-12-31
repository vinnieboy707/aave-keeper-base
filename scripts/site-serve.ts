#!/usr/bin/env node
// PURPOSE: Operator script that runs site serve for aave-keeper-base.
/**
 * Read-only local server for the keeper website.
 *
 * Serves dist/site and one live JSON endpoint, `/api/telemetry`, which reads
 * repository files, git history and the Supabase public ledger fresh on every
 * request. It never writes, never signs and never sends.
 *
 * Access follows src/access.ts: the listener refuses a public bind address
 * unless DASH_ALLOW_PUBLIC=true, and when DASH_TOKEN is set every page and API
 * read needs a device token session (login form or secret link `/s/<token>`).
 * With DASH_TOKEN unset the server is a loopback-only local preview.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import {
  ACCESS,
  AttemptLimiter,
  clearedCookie,
  digest,
  isPrivateBindHost,
  newSessionId,
  parseCookies,
  parseDeviceTokens,
  sessionCookie,
  tokenMatches,
} from '../src/access.js';
import { loadDotEnv } from '../src/config.js';
import { log } from '../src/logger.js';
import { loginPageHtml, textPageHtml } from '../src/site-pages.js';
import { collectTelemetry, renderTelemetryHtml, SITE_REFRESH_SECONDS } from '../src/site-telemetry.js';

const ROOT = process.cwd();
const DIST = join(ROOT, 'dist', 'site');
const SESSION_COOKIE = 'site_session';
const DEFAULT_PORT = 3002;
const MAX_BODY_BYTES = 4_096;

const sessions = new Map<string, number>();
const limiter = new AttemptLimiter();

loadDotEnv();
const rawTokens = process.env.DASH_TOKEN?.trim() ?? '';
let authRequired = false;
let deviceDigests: Buffer[] = [];
if (rawTokens !== '') {
  const parsed = parseDeviceTokens(rawTokens);
  if (!parsed.ok) {
    log.error(`keeper site refused: ${parsed.reason}. Generate a device token with: openssl rand -hex 32`);
    process.exit(1);
  }
  authRequired = true;
  deviceDigests = parsed.tokens.map((token) => digest(token));
}
const host = process.env.DASH_HOST?.trim() || '127.0.0.1';
const port = Number(process.env.DASH_PORT ?? DEFAULT_PORT);
const allowPublic = (process.env.DASH_ALLOW_PUBLIC ?? '').toLowerCase() === 'true';
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  log.error(`keeper site refused: DASH_PORT must be a port number, got "${process.env.DASH_PORT ?? ''}"`);
  process.exit(1);
}
if (!isPrivateBindHost(host) && !allowPublic) {
  log.error(
    `keeper site refused: ${host} is not a loopback or private address. Bind 127.0.0.1, a LAN address or a Tailscale address, ` +
      'or set DASH_ALLOW_PUBLIC=true if you truly mean to listen on a public interface.',
  );
  process.exit(1);
}

function baseHeaders(type: string): Record<string, string> {
  return {
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), usb=(), bluetooth=(), payment=()',
    'Content-Security-Policy':
      "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  };
}

function send(res: ServerResponse, status: number, type: string, body: string, extra: Record<string, string> = {}): void {
  res.writeHead(status, { ...baseHeaders(type), 'Cache-Control': 'no-store', ...extra });
  res.end(body);
}

function json(res: ServerResponse, status: number, payload: unknown): void {
  send(res, status, 'application/json; charset=utf-8', `${JSON.stringify(payload)}\n`);
}

function secureRequest(req: IncomingMessage): boolean {
  const socket = req.socket;
  return req.headers['x-forwarded-proto'] === 'https' || ('encrypted' in socket && socket.encrypted === true);
}

function clientAddress(req: IncomingMessage): string {
  return req.socket.remoteAddress ?? 'unknown';
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  const first = raw?.split(',')[0]?.trim();
  return first === '' ? undefined : first;
}

function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  try {
    const parsed = new URL(origin).origin;
    const hosts = [req.headers.host, firstHeader(req.headers['x-forwarded-host'])].filter(
      (value): value is string => typeof value === 'string' && value !== '',
    );
    const protos = ['http', 'https', firstHeader(req.headers['x-forwarded-proto'])].filter(
      (value): value is string => typeof value === 'string' && value !== '',
    );
    return hosts.some((candidateHost) => protos.some((proto) => parsed === `${proto}://${candidateHost}`));
  } catch (error) {
    // strict: a malformed Origin header cannot match this host, so the cross-site post is refused
    void error;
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

function startSession(res: ServerResponse, req: IncomingMessage): void {
  const id = newSessionId();
  sessions.set(id, Date.now() + ACCESS.sessionTtlMs);
  send(res, 303, 'text/plain; charset=utf-8', 'signed in\n', {
    Location: '/',
    'Set-Cookie': sessionCookie(SESSION_COOKIE, id, { secure: secureRequest(req) }),
  });
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolveBody, reject) => {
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
    req.on('end', () => resolveBody(body));
    req.on('error', reject);
  });
}

function contentType(path: string): string {
  if (path.endsWith('.css')) return 'text/css; charset=utf-8';
  if (path.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (path.endsWith('.json')) return 'application/json; charset=utf-8';
  if (path.endsWith('.svg')) return 'image/svg+xml';
  if (path.endsWith('.png')) return 'image/png';
  return 'text/html; charset=utf-8';
}

const resolvedDist = resolve(DIST);

function staticTarget(pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch (error) {
    // strict: a malformed percent escape is treated as a missing page
    void error;
    return null;
  }
  let rel = decoded.replace(/^\/+/, '');
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  const target = resolve(resolvedDist, rel);
  if (target !== resolvedDist && !target.startsWith(`${resolvedDist}${sep}`)) return null;
  return target;
}

async function serveTelemetry(res: ServerResponse): Promise<void> {
  try {
    const telemetry = await collectTelemetry(ROOT, new Date(), process.env);
    json(res, 200, {
      ok: true,
      generatedAtUtc: telemetry.generatedAtUtc,
      generatedAtPt: telemetry.generatedAtPt,
      refreshSeconds: SITE_REFRESH_SECONDS,
      html: renderTelemetryHtml(telemetry),
    });
  } catch (error: unknown) {
    log.error(`keeper site telemetry read failed: ${error instanceof Error ? error.message : String(error)}`);
    json(res, 500, { ok: false, error: `FAILED: live telemetry read failed: ${error instanceof Error ? error.message : String(error)}` });
  }
}

const server = createServer((req, res) => {
  const method = req.method ?? 'GET';
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

  if (method === 'GET' && url.pathname === '/healthz') {
    json(res, 200, {
      ok: true,
      service: 'keeper-site',
      readOnly: true,
      authRequired,
      refreshSeconds: SITE_REFRESH_SECONDS,
    });
    return;
  }

  if (authRequired) {
    if (method === 'GET' && url.pathname === '/login') {
      if (sessionOf(req) !== undefined) {
        send(res, 303, 'text/plain; charset=utf-8', 'already signed in\n', { Location: '/' });
        return;
      }
      send(res, 200, 'text/html; charset=utf-8', loginPageHtml(''));
      return;
    }
    if (method === 'POST' && url.pathname === '/login') {
      if (!sameOrigin(req)) {
        send(res, 403, 'text/html; charset=utf-8', loginPageHtml('cross-origin form post refused'));
        return;
      }
      const address = clientAddress(req);
      if (!limiter.allow(address)) {
        log.warn(`keeper site login throttled for ${address}`);
        send(res, 429, 'text/html; charset=utf-8', loginPageHtml('too many attempts; wait a minute and try again'));
        return;
      }
      void readBody(req)
        .then((body) => {
          const token = new URLSearchParams(body).get('token') ?? '';
          if (token.length > MAX_BODY_BYTES || !tokenMatches(token, deviceDigests)) {
            log.warn(`keeper site login refused for ${address}`);
            send(res, 401, 'text/html; charset=utf-8', loginPageHtml('that token is not a device token for this server'));
            return;
          }
          log.info(`keeper site sign-in accepted for ${address}`);
          startSession(res, req);
        })
        .catch((error: unknown) => {
          log.warn(`keeper site login body refused: ${error instanceof Error ? error.message : String(error)}`);
          json(res, 400, { error: 'login request refused' });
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
    if (method === 'GET' && url.pathname.startsWith('/s/')) {
      const address = clientAddress(req);
      if (!limiter.allow(address)) {
        send(res, 429, 'text/html; charset=utf-8', loginPageHtml('too many attempts; wait a minute and try again'));
        return;
      }
      const token = url.pathname.slice(3);
      if (token.length > MAX_BODY_BYTES || !tokenMatches(token, deviceDigests)) {
        log.warn(`keeper site secret link refused for ${address}`);
        send(res, 401, 'text/html; charset=utf-8', loginPageHtml('that secret link is not valid for this server'));
        return;
      }
      log.info(`keeper site secret link accepted for ${address}`);
      startSession(res, req);
      return;
    }
    if (sessionOf(req) === undefined) {
      if (url.pathname.startsWith('/api/')) json(res, 401, { ok: false, error: 'sign in required' });
      else send(res, 303, 'text/plain; charset=utf-8', 'sign in\n', { Location: '/login' });
      return;
    }
  }

  if (method === 'GET' && url.pathname === '/api/telemetry') {
    void serveTelemetry(res).catch((error: unknown) => {
      log.error(`keeper site telemetry handler failed: ${error instanceof Error ? error.message : String(error)}`);
    });
    return;
  }

  if (method !== 'GET' && method !== 'HEAD') {
    send(res, 405, 'text/plain; charset=utf-8', 'read-only site: method not allowed\n', { Allow: 'GET, HEAD' });
    return;
  }

  const target = staticTarget(url.pathname);
  if (target === null) {
    send(res, 404, 'text/html; charset=utf-8', textPageHtml('Page Not Found on the Keeper Site', 'The requested path is not part of this read-only website.'));
    return;
  }
  if (!existsSync(target) || !statSync(target).isFile()) {
    send(res, 404, 'text/html; charset=utf-8', textPageHtml('Page Not Found on the Keeper Site', 'The requested page does not exist. Use the left menu to open a built page.'));
    return;
  }
  const data = readFileSync(target);
  const type = contentType(target);
  res.writeHead(200, { ...baseHeaders(type), 'Cache-Control': 'no-store', 'Content-Length': String(data.length) });
  if (method === 'HEAD') res.end();
  else res.end(data);
});

if (!existsSync(join(DIST, 'index.html'))) {
  log.warn(`keeper site: ${DIST} has no index.html yet; run npm run site:build before opening the site`);
}

server.listen(port, host, () => {
  const mode = authRequired ? 'device token login required' : 'local preview without token; loopback or private bind only';
  log.info(`keeper site listening on http://${host}:${port} (${mode})`);
});
