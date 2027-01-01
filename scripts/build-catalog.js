'use strict';
// Merge category parts into catalog/providers.json.

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PARTS = ['people.json', 'property.json', 'public.json', 'vehicle-accounts.json', 'grants.json'];
const OUT = path.join(ROOT, 'catalog', 'providers.json');

const providers = [];
for (const part of PARTS) {
  const file = path.join(ROOT, 'catalog', 'parts', part);
  const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const row of rows) providers.push(row);
}

const seen = new Set();
const dupes = [];
for (const p of providers) {
  if (seen.has(p.id)) dupes.push(p.id);
  seen.add(p.id);
}
if (dupes.length) {
  console.error('Duplicate provider ids:', dupes.join(', '));
  process.exit(1);
}

const out = { generated_at: '2026-12-31T16:00:00-08:00', count: providers.length, providers };
fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n');
console.log(`Wrote ${OUT} with ${providers.length} providers.`);
