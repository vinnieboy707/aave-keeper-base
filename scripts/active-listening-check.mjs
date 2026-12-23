#!/usr/bin/env node
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const failures = [];
const srcPath = join(ROOT, 'src', 'active-listening.ts');
if (!existsSync(srcPath)) failures.push('src/active-listening.ts is missing');
const src = existsSync(srcPath) ? readFileSync(srcPath, 'utf8') : '';

const requiredParts = [
  'eth-block-watch', 'eth-log-watch', 'base-block-watch', 'base-log-watch',
  'arb-block-watch', 'arb-log-watch', 'sol-block-watch', 'sol-log-watch',
  'webhook-receiver', 'queue-poller', 'health-watch',
];
for (const part of requiredParts) {
  if (!src.includes(`'${part}'`)) failures.push(`listener part ${part} is missing from active-listening.ts`);
}

// Heartbeat max age + strict settings must be present.
for (const token of ['ACTIVE_LISTENING_MAX_AGE_MS', 'ACTIVE_LISTENING_RETRY_COUNT', 'ACTIVE_LISTENING_RETRY_BACKOFF_MS', 'ACTIVE_LISTENING_AUTO_RESTART']) {
  if (!src.includes(token)) failures.push(`${token} is missing: strict setting removed`);
}
if (!src.includes('lastSeenPt')) failures.push('last seen PT time reporting is missing');
if (!src.includes('formatListeningFailure')) failures.push('loud failure formatter is missing');

// Rule must be documented.
if (!existsSync(join(ROOT, 'docs', 'ACTIVE-LISTENING.md'))) failures.push('docs/ACTIVE-LISTENING.md is missing');

if (failures.length > 0) {
  console.error(`active listening check failed: ${failures.length} problem(s)`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`active listening OK: ${requiredParts.length} listener parts, heartbeat max age, retries, backoff and auto-restart present`);
