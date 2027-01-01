'use strict';
// Workspace server: catalog table, one-click tests, saved read results.
// No dependencies. Start with: npm start  (PORT defaults to 3006)

const fs = require('fs');
const path = require('path');
const http = require('http');
const { ROOT, loadCatalog, keyPresent, readTime } = require('./lib/client');

const PORT = Number(process.env.PORT || 3006);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = path.join(ROOT, 'data');
const SMOKE_FILE = path.join(DATA_DIR, 'smoke-results.json');
const UI_FILE = path.join(DATA_DIR, 'ui-results.json');
const HELP_FILE = path.join(ROOT, 'catalog', 'california-help.json');
const PUBLIC_DIR = path.join(ROOT, 'public');

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function saveUiResult(result) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const all = readJson(UI_FILE, { results: [] });
  all.results = (all.results || []).filter((r) => r.provider !== result.provider);
  all.results.unshift(result);
  all.results = all.results.slice(0, 200);
  all.updated_at = result.read_time;
  fs.writeFileSync(UI_FILE, JSON.stringify(all, null, 2) + '\n');
}

function catalogPayload() {
  const providers = loadCatalog();
  const smoke = readJson(SMOKE_FILE, null);
  const ui = readJson(UI_FILE, { results: [] });
  const smokeById = {};
  for (const r of (smoke && smoke.results) || []) smokeById[r.provider] = r;
  const uiById = {};
  for (const r of ui.results || []) uiById[r.provider] = r;

  const counts = {};
  const missing = new Set();
  const rows = providers.map((p) => {
    counts[p.status] = (counts[p.status] || 0) + 1;
    const held = p.key_env ? keyPresent(p.key_env) : false;
    if (p.status === 'key_missing' && p.key_env && !held) missing.add(p.key_env);
    for (const extra of p.key_env_extra || []) {
      if (!keyPresent(extra)) missing.add(extra);
    }
    return {
      id: p.id,
      name: p.name,
      category: p.category,
      status: p.status,
      homepage: p.homepage,
      docs: p.docs,
      returns: p.returns,
      price: p.price,
      free_tier: p.free_tier,
      rate_limit: p.rate_limit,
      rate_limit_source: p.rate_limit_source,
      tos: p.tos,
      resale: p.resale,
      resale_note: p.resale_note,
      key_env: p.key_env || null,
      key_held: p.key_env ? held : (p.key_env_extra || []).every(keyPresent),
      cost_per_call: p.cost_per_call,
      caller: `${p.caller.file}#${p.caller.fn}`,
      caller_file: p.caller.file,
      caller_fn: p.caller.fn,
      read_time: p.read_time,
      last_result: uiById[p.id] || smokeById[p.id] || null,
    };
  });

  return {
    generated_at: readTime(),
    count: rows.length,
    counts,
    missing_keys: [...missing].sort(),
    smoke: smoke ? { generated_at: smoke.generated_at, generated_at_pt: smoke.generated_at_pt, live_providers: smoke.live_providers, passed: smoke.passed, failed: smoke.failed } : null,
    providers: rows,
  };
}

async function runTest(id) {
  const p = loadCatalog().find((x) => x.id === id);
  if (!p) return null;
  const mod = require(path.resolve(ROOT, p.caller.file));
  const fn = mod[p.caller.fn];
  const result = await fn();
  const saved = { name: p.name, caller: `${p.caller.file}#${p.caller.fn}`, ...result };
  saveUiResult(saved);
  return saved;
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function serveStatic(res, file) {
  const full = path.join(PUBLIC_DIR, file);
  if (!full.startsWith(PUBLIC_DIR) || !fs.existsSync(full)) return send(res, 404, { error: 'not found' });
  const type = full.endsWith('.css') ? 'text/css; charset=utf-8' : full.endsWith('.js') ? 'application/javascript; charset=utf-8' : 'text/html; charset=utf-8';
  send(res, 200, fs.readFileSync(full), type);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/') return serveStatic(res, 'index.html');
    if (req.method === 'GET' && url.pathname === '/help') return serveStatic(res, 'help.html');
    if (req.method === 'GET' && ['/app.js', '/style.css', '/help.js', '/help.css'].includes(url.pathname)) return serveStatic(res, url.pathname.slice(1));
    if (req.method === 'GET' && url.pathname === '/api/catalog') return send(res, 200, catalogPayload());
    if (req.method === 'GET' && url.pathname === '/api/help') {
      const help = readJson(HELP_FILE, null);
      if (!help) return send(res, 500, { error: 'help directory not built. Run node scripts/build-help.js.' });
      return send(res, 200, help);
    }
    if (req.method === 'GET' && url.pathname === '/api/health') return send(res, 200, { ok: true, time: readTime() });
    if (req.method === 'POST' && url.pathname.startsWith('/api/test/')) {
      const id = decodeURIComponent(url.pathname.slice('/api/test/'.length));
      const result = await runTest(id);
      if (!result) return send(res, 404, { ok: false, error: 'unknown provider' });
      return send(res, 200, { result });
    }
    return send(res, 404, { error: 'not found' });
  } catch (err) {
    return send(res, 500, { ok: false, error: err.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Data API workspace on http://${HOST}:${PORT} at ${readTime().pt}`);
});
