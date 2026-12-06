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
 * Behind Tailscale this is: `DASH_HOST=$(tailscale ip -4) npm run serve`, then
 * open `http://<tailscale-ip>:8787` from a signed-in device. See docs/SERVER.md.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { AttemptLimiter, clearedCookie, digest, isPrivateBindHost, newSessionId, parseCookies, parseDeviceTokens, sessionCookie, tokenMatches } from '../src/access.js';
import { loadDotEnv } from '../src/config.js';
import { endsAtOf, parseState } from '../src/headstart.js';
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
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
    'Content-Security-Policy':
      "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    ...extra,
  });
  res.end(body);
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function secureRequest(req: IncomingMessage): boolean {
  return req.headers['x-forwarded-proto'] === 'https' || (req.socket as { encrypted?: boolean }).encrypted === true;
}

function clientAddress(req: IncomingMessage): string {
  return req.socket.remoteAddress ?? 'unknown';
}

/** Form posts must come from this origin; a cross-site post is refused. */
function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  const allowed = [`http://${req.headers.host ?? ''}`, `https://${req.headers.host ?? ''}`];
  return allowed.includes(origin);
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

const PAGE_STYLE = `
:root{color-scheme:dark}
body{margin:0;font:14px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;background:#0b0f17;color:#dbe3ee}
main{max-width:920px;margin:0 auto;padding:24px}
h1{font-size:16px;letter-spacing:.08em;text-transform:uppercase;color:#8fa6c4;margin:0 0 16px}
h2{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#7e93ad;margin:24px 0 8px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px}
.card{background:#121a26;border:1px solid #1e2a3a;border-radius:8px;padding:10px 12px}
.k{color:#7e93ad;font-size:11px;text-transform:uppercase;letter-spacing:.06em}
.v{font-size:19px;margin-top:2px}
table{width:100%;border-collapse:collapse;background:#121a26;border:1px solid #1e2a3a;border-radius:8px;overflow:hidden}
th,td{text-align:left;padding:7px 10px;border-bottom:1px solid #1a2432;font-size:12px}
th{color:#7e93ad;font-weight:500;text-transform:uppercase;letter-spacing:.06em}
td.num{text-align:right;font-variant-numeric:tabular-nums}
.ok{color:#68d391}.warn{color:#f6c177}.bad{color:#f87171}
a{color:#7dd3fc}
form{display:flex;gap:8px;margin-top:16px}
input{flex:1;background:#121a26;border:1px solid #24344a;color:#dbe3ee;padding:9px 10px;border-radius:6px;font:inherit}
button{background:#1d4ed8;border:0;color:#fff;padding:9px 14px;border-radius:6px;font:inherit;cursor:pointer}
.muted{color:#7e93ad}
`;

function loginPage(message: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Keeper dashboard — sign in</title><style>${PAGE_STYLE}</style></head>
<body><main><h1>Keeper dashboard</h1>
<p class="muted">Device token required. This page only reads the measurement.</p>
${message === '' ? '' : `<p class="bad">${escapeHtml(message)}</p>`}
<form method="post" action="/login" autocomplete="off">
<input type="password" name="token" placeholder="device token" aria-label="device token" required>
<button type="submit">Unlock</button></form>
<p class="muted">The token is exchanged for an HttpOnly session cookie; it is never stored in the page.</p>
</main></body></html>`;
}

function dashboardPage(): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Keeper dashboard</title><style>${PAGE_STYLE}</style></head>
<body><main><h1>Head-start measurement</h1>
<div class="grid">
<div class="card"><div class="k">window left</div><div class="v" id="left">—</div></div>
<div class="card"><div class="k">sweeps</div><div class="v" id="sweeps">—</div></div>
<div class="card"><div class="k">events</div><div class="v" id="events">—</div></div>
<div class="card"><div class="k">clock skew</div><div class="v" id="skew">—</div></div>
<div class="card"><div class="k">stale observations</div><div class="v" id="stale">—</div></div>
<div class="card"><div class="k">chunk</div><div class="v" id="chunk">—</div></div>
</div>
<h2>Verdicts (small liquidations are the kill criterion)</h2>
<table><thead><tr><th>verdict</th><th class="num">all</th><th class="num">small</th></tr></thead>
<tbody id="verdicts"><tr><td colspan="3" class="muted">loading…</td></tr></tbody></table>
<h2>Recent journal</h2>
<table><thead><tr><th>t</th><th>kind</th><th>detail</th></tr></thead>
<tbody id="journal"><tr><td colspan="3" class="muted">loading…</td></tr></tbody></table>
<p class="muted" id="meta"></p>
<form method="post" action="/logout"><button type="submit">Sign out</button></form>
<script>
const ids=['early','same-block','missed','not-watched'];
const fmt=(ms)=>{const h=Math.floor(ms/3600000),m=Math.round((ms%3600000)/60000);return h+'h '+String(m).padStart(2,'0')+'m'};
async function refresh(){
  const r=await fetch('/api/status',{cache:'no-store'});
  if(r.status===401){location.href='/login';return}
  const s=await r.json();
  if(!s.checkpoint){document.getElementById('meta').textContent='no checkpoint yet — start the measurement with npm run headstart:go';return}
  document.getElementById('left').textContent=fmt(s.remainingMs);
  document.getElementById('sweeps').textContent=s.counters.sweeps;
  document.getElementById('events').textContent=s.counters.events+' ('+s.counters.smallEvents+' small)';
  const skew=s.clockSkewMs;
  const skewEl=document.getElementById('skew');
  skewEl.textContent=skew===null?'not sampled':skew+' ms';
  skewEl.className='v '+(skew===null?'muted':Math.abs(skew)>2500?'bad':'ok');
  document.getElementById('stale').textContent=s.counters.staleObservations;
  document.getElementById('chunk').textContent=s.chunkPid===null?'not running':'pid '+s.chunkPid;
  document.getElementById('verdicts').innerHTML=ids.map(id=>'<tr><td>'+id+'</td><td class="num">'+(s.counters.byVerdict[id]??0)+'</td><td class="num">'+(s.counters.byVerdictSmall[id]??0)+'</td></tr>').join('');
  document.getElementById('meta').textContent='started '+s.startedAt+' · ends '+s.endsAt+' · host '+(s.rpcHost??'—')+' · lead '+(s.leadMs?JSON.stringify(s.leadMs):'none yet');
  const j=await fetch('/api/journal?limit=25',{cache:'no-store'});
  const rows=await j.json();
  document.getElementById('journal').innerHTML=rows.length===0?'<tr><td colspan="3" class="muted">nothing yet</td></tr>':rows.reverse().map(e=>{
    const detail=e.kind==='sweep'?('block '+e.block+' · '+e.unhealthy+' liquidatable · '+e.ms+' ms'):e.kind==='liq'?('block '+e.block+' · '+e.verdict+' · $'+(e.debtUsd??'?')+(e.headStartMs!==null&&e.headStartMs!==undefined?' · lead '+e.headStartMs+' ms':'')):JSON.stringify(e).slice(0,120);
    return '<tr><td>'+String(e.t??'').slice(11,19)+'</td><td>'+e.kind+'</td><td>'+detail+'</td></tr>'}).join('');
}
refresh();setInterval(refresh,5000);
</script></main></body></html>`;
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
