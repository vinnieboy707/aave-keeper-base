'use strict';
// Gate for the California help directory.

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const FILE = path.join(ROOT, 'catalog', 'california-help.json');
const STATUSES = new Set(['open', 'varies', 'closed', 'ended']);
const URL_RE = /^https?:\/\/\S+$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const REQUIRED_TEXT = ['id', 'name', 'category', 'status_note', 'summary', 'who', 'apply', 'url', 'read_time'];

const errors = [];
const fail = (id, msg) => errors.push(`[${id}] ${msg}`);

let raw;
try {
  raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
} catch (err) {
  console.error(`Cannot read help catalog at ${FILE}: ${err.message}`);
  process.exit(1);
}

const categories = Array.isArray(raw.categories) ? raw.categories : [];
const categoryNames = new Set(categories.map((c) => c && c.name));
const programs = Array.isArray(raw.programs) ? raw.programs : [];
if (programs.length === 0) {
  console.error('Help catalog has no programs.');
  process.exit(1);
}

const seen = new Set();
const byCategory = {};
const byStatus = {};
for (const p of programs) {
  const id = p.id || '(no id)';
  if (!p.id || !/^[a-z0-9-]+$/.test(p.id)) fail(id, 'id must be lowercase letters, digits and hyphens');
  if (seen.has(p.id)) fail(id, 'duplicate id');
  seen.add(p.id);

  for (const key of REQUIRED_TEXT) {
    if (typeof p[key] !== 'string' || p[key].trim().length === 0) fail(id, `missing required field: ${key}`);
  }
  if (!STATUSES.has(p.status)) fail(id, `invalid status: ${p.status}`);
  if (typeof p.url === 'string' && !URL_RE.test(p.url)) fail(id, 'url must be an http(s) URL');
  if (typeof p.read_time === 'string' && !ISO_RE.test(p.read_time)) fail(id, 'read_time must be an ISO timestamp with timezone');
  if (!categoryNames.has(p.category)) fail(id, `unknown category: ${p.category}`);
  if (p.tags !== undefined && (!Array.isArray(p.tags) || p.tags.some((t) => typeof t !== 'string' || !t.trim()))) {
    fail(id, 'tags must be an array of non-empty strings');
  }
  if (p.phone !== undefined && (typeof p.phone !== 'string' || !p.phone.trim())) {
    fail(id, 'phone must be a non-empty string when present');
  }
  byCategory[p.category] = (byCategory[p.category] || 0) + 1;
  byStatus[p.status] = (byStatus[p.status] || 0) + 1;
}

for (const c of categories) {
  if (!c || !c.name || !c.blurb) fail('categories', 'each category needs a name and blurb');
  else if (!byCategory[c.name]) fail('categories', `category has no programs: ${c.name}`);
}

console.log(`Help catalog: ${FILE}`);
console.log(`Programs: ${programs.length}`);
console.log('By status: ' + Object.entries(byStatus).map(([k, v]) => `${k}=${v}`).join(', '));
console.log('By category: ' + categories.map((c) => `${c.name}=${byCategory[c.name] || 0}`).join(', '));

if (errors.length) {
  console.error(`FAIL: ${errors.length} help catalog error(s):`);
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}
console.log('PASS: every help program has a category, status, summary, eligibility, application step, official URL and read time.');
process.exit(0);
