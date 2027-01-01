'use strict';
// Shared client module for every data API caller in this workspace.
// Never logs or returns secret values. Key names only.

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

class CatalogError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'CatalogError';
    this.code = code;
    Object.assign(this, extra);
  }
}

class KeyMissingError extends CatalogError {
  constructor(name) {
    super('KEY_MISSING', `Key missing: ${name}`, { key: name });
  }
}

class BlockedByTermsError extends CatalogError {
  constructor(reason) {
    super('BLOCKED_BY_TERMS', reason);
  }
}

class ContractRequiredError extends CatalogError {
  constructor(reason) {
    super('CONTRACT_REQUIRED', reason);
  }
}

class ReviewRequiredError extends CatalogError {
  constructor(reason) {
    super('REVIEW_REQUIRED', reason);
  }
}

class UnavailableError extends CatalogError {
  constructor(reason) {
    super('UNAVAILABLE', reason);
  }
}

// Read time in UTC ISO plus California (Pacific) time.
function readTime(date = new Date()) {
  const iso = date.toISOString();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t).value;
  const pt = `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')} PST/PDT`;
  return { iso, pt };
}

function keyPresent(name) {
  const v = process.env[name];
  return typeof v === 'string' && v.trim().length > 0;
}

function getKey(name) {
  if (!keyPresent(name)) throw new KeyMissingError(name);
  return process.env[name].trim();
}

function loadCatalog(catalogPath) {
  const file = catalogPath || path.join(ROOT, 'catalog', 'providers.json');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  return Array.isArray(raw.providers) ? raw.providers : raw;
}

function findProvider(id, catalogPath) {
  return loadCatalog(catalogPath).find((p) => p.id === id) || null;
}

// Small fetch wrapper with a hard timeout. Returns parsed JSON when possible.
async function httpRequest(url, opts = {}) {
  const { method = 'GET', headers = {}, body, timeoutMs = 20000 } = opts;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method, headers, body, signal: ctl.signal, redirect: 'follow' });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* keep text only */ }
    return { ok: res.ok, status: res.status, json, text };
  } finally {
    clearTimeout(timer);
  }
}

// Wrap a provider call so every result carries the same shape and read time.
function makeCaller(id, run) {
  return async function call() {
    const started = Date.now();
    const t = readTime();
    try {
      const out = (await run({ getKey, keyPresent, httpRequest })) || {};
      return {
        provider: id,
        ok: out.ok !== false,
        code: out.code || (out.ok === false ? 'UPSTREAM_ERROR' : 'OK'),
        summary: out.summary || '',
        message: out.message || '',
        data: out.data === undefined ? null : out.data,
        source_url: out.source_url || null,
        http_status: out.http_status === undefined ? null : out.http_status,
        read_time: t.iso,
        read_time_pt: t.pt,
        duration_ms: Date.now() - started,
      };
    } catch (err) {
      const known = err instanceof CatalogError;
      return {
        provider: id,
        ok: false,
        code: known ? err.code : 'ERROR',
        message: err.message,
        key: err.key || null,
        data: null,
        source_url: null,
        http_status: null,
        read_time: t.iso,
        read_time_pt: t.pt,
        duration_ms: Date.now() - started,
      };
    }
  };
}

// Shorthand wrappers used by the provider caller files.
const blocked = (id, reason) => makeCaller(id, async () => { throw new BlockedByTermsError(reason); });
const needsContract = (id, reason) => makeCaller(id, async () => { throw new ContractRequiredError(reason); });
const needsReview = (id, reason) => makeCaller(id, async () => { throw new ReviewRequiredError(reason); });

// For providers where the key name is known but the request is not wired yet.
const keyOnly = (id, keyName) => makeCaller(id, async ({ keyPresent }) => {
  if (!keyPresent(keyName)) throw new KeyMissingError(keyName);
  return { ok: false, code: 'CALLER_STUB', message: `Key ${keyName} is set. Wire the live request in the caller file to test it.` };
});

module.exports = {
  ROOT,
  CatalogError,
  KeyMissingError,
  BlockedByTermsError,
  ContractRequiredError,
  ReviewRequiredError,
  UnavailableError,
  readTime,
  keyPresent,
  getKey,
  loadCatalog,
  findProvider,
  httpRequest,
  makeCaller,
  blocked,
  needsContract,
  needsReview,
  keyOnly,
};
