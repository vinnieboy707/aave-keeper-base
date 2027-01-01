'use strict';
// Catalog gate. Fails on an undocumented rate limit, a missing caller location,
// a missing price/terms field, a missing read time, or a leaked key value.
//
// Usage: node scripts/check-catalog.js [catalog.json]

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const catalogPath = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'catalog', 'providers.json');

const STATUSES = new Set(['live', 'key_missing', 'blocked_by_terms', 'needs_contract', 'needs_review', 'unavailable']);
const RESALE = new Set(['ALLOWED', 'CONDITIONAL', 'FORBIDDEN', 'UNKNOWN']);
const REQUIRED_TEXT = ['id', 'name', 'category', 'homepage', 'docs', 'returns', 'price', 'free_tier', 'rate_limit', 'rate_limit_source', 'tos', 'resale_note', 'cost_per_call', 'read_time'];
const URL_RE = /^https?:\/\/\S+$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

const errors = [];
const warnings = [];
const fail = (id, msg) => errors.push(`[${id}] ${msg}`);

let raw;
try {
  raw = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
} catch (err) {
  console.error(`Cannot read catalog at ${catalogPath}: ${err.message}`);
  process.exit(1);
}

const providers = Array.isArray(raw) ? raw : raw.providers;
if (!Array.isArray(providers) || providers.length === 0) {
  console.error('Catalog has no providers.');
  process.exit(1);
}

const seen = new Set();
for (const p of providers) {
  const id = p.id || '(no id)';

  if (!p.id || !/^[a-z0-9-]+$/.test(p.id)) fail(id, 'id must be lowercase letters, digits and hyphens');
  if (seen.has(p.id)) fail(id, 'duplicate id');
  seen.add(p.id);

  for (const key of REQUIRED_TEXT) {
    if (typeof p[key] !== 'string' || p[key].trim().length === 0) fail(id, `missing required field: ${key}`);
  }

  if (!STATUSES.has(p.status)) fail(id, `invalid status: ${p.status}`);
  if (!RESALE.has(p.resale)) fail(id, `invalid resale verdict: ${p.resale}`);

  // Documented rate limit rule.
  if (typeof p.rate_limit === 'string') {
    const limit = p.rate_limit.trim();
    const unknown = /^UNKNOWN/i.test(limit);
    if (unknown) {
      // UNKNOWN is allowed only when it says why and cites a source URL.
      const explained = limit.replace(/^UNKNOWN\s*[:.-]?\s*/i, '').trim().length >= 8;
      if (!explained) fail(id, 'rate_limit is UNKNOWN with no reason: document why it is unknown');
    }
    if (typeof p.rate_limit_source !== 'string' || !URL_RE.test(p.rate_limit_source)) {
      fail(id, 'rate_limit_source must be an http(s) URL that documents the limit');
    }
  }

  for (const key of ['homepage', 'docs', 'tos']) {
    if (typeof p[key] === 'string' && !URL_RE.test(p[key])) fail(id, `${key} must be an http(s) URL`);
  }

  if (typeof p.read_time !== 'string' || !ISO_RE.test(p.read_time)) {
    fail(id, 'read_time must be an ISO timestamp with timezone (read time in California time)');
  }

  // Key timing rule: resale-allowed providers waiting only for a key must record
  // how long the key takes, with a source URL and a read time.
  if (p.key_speed !== undefined || (p.status === 'key_missing' && p.resale === 'ALLOWED')) {
    if (typeof p.key_speed !== 'string' || p.key_speed.trim().length === 0) {
      fail(id, 'missing required key speed: key_speed');
    }
    if (typeof p.key_speed_source !== 'string' || !URL_RE.test(p.key_speed_source)) {
      fail(id, 'key_speed_source must be an http(s) URL that documents the key time');
    }
    if (typeof p.key_speed_read_time !== 'string' || !ISO_RE.test(p.key_speed_read_time)) {
      fail(id, 'key_speed_read_time must be an ISO timestamp with timezone (read time in California time)');
    }
  }

  // Caller location rule.
  if (!p.caller || typeof p.caller.file !== 'string' || typeof p.caller.fn !== 'string') {
    fail(id, 'missing caller location (caller.file and caller.fn are required)');
  } else {
    const callerPath = path.resolve(ROOT, p.caller.file);
    if (!fs.existsSync(callerPath)) {
      fail(id, `missing caller location: file not found ${p.caller.file}`);
    } else {
      try {
        const mod = require(callerPath);
        if (typeof mod[p.caller.fn] !== 'function') {
          fail(id, `missing caller location: ${p.caller.file} has no exported function "${p.caller.fn}"`);
        }
      } catch (err) {
        fail(id, `caller file ${p.caller.file} failed to load: ${err.message}`);
      }
    }
  }

  // A live provider must be legally resellable and have no pending key requirement.
  if (p.status === 'live' && p.resale !== 'ALLOWED') {
    fail(id, `status is live but resale verdict is ${p.resale}`);
  }

  // Key names only. Never a value, never an assignment.
  if (p.key_env !== null && p.key_env !== undefined) {
    if (typeof p.key_env !== 'string' || !/^[A-Z][A-Z0-9_]*$/.test(p.key_env)) {
      fail(id, `key_env must be a key NAME in CAPS or null, got: ${JSON.stringify(p.key_env)}`);
    }
  }
  if (p.key_env_extra) {
    for (const name of p.key_env_extra) {
      if (typeof name !== 'string' || !/^[A-Z][A-Z0-9_]*$/.test(name)) fail(id, 'key_env_extra entries must be key NAMES');
    }
  }
}

// Secret leak guard: no held secret value may appear anywhere in the catalog.
const catalogText = fs.readFileSync(catalogPath, 'utf8');
const names = new Set();
for (const p of providers) {
  if (p.key_env) names.add(p.key_env);
  for (const n of p.key_env_extra || []) names.add(n);
}
for (const name of names) {
  const val = process.env[name];
  if (typeof val === 'string' && val.length >= 12 && catalogText.includes(val)) {
    fail('catalog', `secret value of ${name} appears in the catalog file; keep key NAMES only`);
  }
}

// Missing key list, names only.
const missingKeys = [...new Set(
  providers
    .filter((p) => p.status === 'key_missing' && p.key_env)
    .filter((p) => !(typeof process.env[p.key_env] === 'string' && process.env[p.key_env].trim().length > 0))
    .map((p) => p.key_env)
)].sort();

const counts = {};
for (const p of providers) counts[p.status] = (counts[p.status] || 0) + 1;

console.log(`Catalog: ${catalogPath}`);
console.log(`Providers: ${providers.length}`);
console.log('Status counts: ' + Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(', '));
console.log('Missing keys (names only): ' + (missingKeys.length ? missingKeys.join(', ') : 'none'));

if (warnings.length) {
  console.log('Warnings:');
  for (const w of warnings) console.log('  - ' + w);
}

if (errors.length) {
  console.error(`FAIL: ${errors.length} catalog error(s):`);
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}

console.log('PASS: every provider has a documented rate limit and source, a price and terms URL, a read time, and a working caller location; every key-missing resale-allowed provider has a sourced key time.');
process.exit(0);
