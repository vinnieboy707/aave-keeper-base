#!/usr/bin/env node
/**
 * Fails when docs/WEBHOOKS.md and the webhook code disagree on the relay token name.
 *
 * The code is the source of truth:
 *   - src/webhook.ts: the keeper's primary token env name (first name on the token line)
 *     and any old fallback name after it
 *   - deploy/relay/keeper-webhook.js: the relay module's token env name
 *
 * docs/WEBHOOKS.md must name the primary code name, and must not name a token
 * env name the code does not read. An old keeper fallback is allowed only when
 * tests/env-names.test.ts names it.
 */
import { readFileSync } from 'node:fs';

const failures = [];

function fail(message) {
  failures.push(message);
}

const keeperSource = readFileSync('src/webhook.ts', 'utf8');
const relaySource = readFileSync('deploy/relay/keeper-webhook.js', 'utf8');
const doc = readFileSync('docs/WEBHOOKS.md', 'utf8');
const testSource = readFileSync('tests/env-names.test.ts', 'utf8');

const tokenLine = keeperSource.match(/const token = ([^;]+);/);
if (tokenLine === null) {
  fail('src/webhook.ts: could not find the token line in webhookConfigFromEnv');
}
const keeperNames = tokenLine === null ? [] : [...tokenLine[1].matchAll(/env\.([A-Z][A-Z0-9_]*)/g)].map((match) => match[1]);
if (keeperNames.length === 0) {
  fail('src/webhook.ts: the token line reads no env name');
}
const primary = keeperNames[0];
const keeperFallbacks = keeperNames.slice(1);

const relayNames = [...new Set([...relaySource.matchAll(/env\.([A-Z][A-Z0-9_]*TOKEN[A-Z0-9_]*)/g)].map((match) => match[1]))];
if (relayNames.length !== 1) {
  fail(`deploy/relay/keeper-webhook.js must read exactly one token env name, found: ${relayNames.join(', ') || 'none'}`);
}
if (primary !== undefined && relayNames.length === 1 && relayNames[0] !== primary) {
  fail(`token name mismatch: src/webhook.ts primary is ${primary}, deploy/relay/keeper-webhook.js reads ${relayNames[0]}`);
}

for (const oldName of keeperFallbacks) {
  if (!testSource.includes(oldName)) {
    fail(`src/webhook.ts reads old fallback ${oldName} with no test that names it in tests/env-names.test.ts`);
  }
}

const docTokenNames = new Set([...doc.matchAll(/`([A-Z][A-Z0-9_]*TOKEN[A-Z0-9_]*)`/g)].map((match) => match[1]));
const allowed = new Set([primary, ...keeperFallbacks].filter((name) => name !== undefined));
if (primary !== undefined && !docTokenNames.has(primary)) {
  fail(`docs/WEBHOOKS.md does not name the code's token name ${primary}`);
}
for (const name of docTokenNames) {
  if (!allowed.has(name)) {
    fail(`docs/WEBHOOKS.md names ${name}, which the code does not read as the token name`);
  }
}

if (failures.length > 0) {
  for (const line of failures) console.error(`FAILED: ${line}`);
  process.exit(1);
}
console.log(`ok: docs/WEBHOOKS.md and the code agree on the relay token name ${primary}`);
