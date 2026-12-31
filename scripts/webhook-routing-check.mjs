#!/usr/bin/env node
// PURPOSE: Operator script that runs webhook routing check for aave-keeper-base.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const failures = [];

const routingPath = join(ROOT, 'data', 'webhook-routing.json');
if (!existsSync(routingPath)) failures.push('data/webhook-routing.json is missing');
const routing = existsSync(routingPath) ? JSON.parse(readFileSync(routingPath, 'utf8')) : [];
const byEvent = new Map(routing.map((row) => [row.event, row]));

// Every keeper event kind in code must have a routing row.
const webhookSrc = readFileSync(join(ROOT, 'src', 'webhook.ts'), 'utf8');
const kindsMatch = webhookSrc.match(/export const KEEPER_EVENT_KINDS = \[([\s\S]*?)\]/);
const kinds = kindsMatch
  ? [...kindsMatch[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1])
  : [];
for (const kind of kinds) {
  if (!byEvent.has(kind)) failures.push(`keeper event ${kind} has no row in data/webhook-routing.json`);
}

// Money moved or executor failure -> Chenzo.
const moneyOrExecutorEvents = ['liquidation_sent', 'send_refused', 'revert', 'errors'];
for (const event of moneyOrExecutorEvents) {
  const row = byEvent.get(event);
  if (row && row.agent !== 'chenzo') {
    failures.push(`${event} must notify chenzo, but table says ${row.agent}`);
  }
}

// Per-account dive and liquidation webhooks -> executor, not Chenzo's phone.
const executorHealthEvents = ['liquidation_found', 'health_warning'];
for (const event of executorHealthEvents) {
  const row = byEvent.get(event);
  if (row && row.agent !== 'executor') {
    failures.push(`${event} must notify the executor agent, but table says ${row.agent}`);
  }
}

// Doc table must exist.
if (!existsSync(join(ROOT, 'docs', 'WEBHOOK-ROUTING.md'))) {
  failures.push('docs/WEBHOOK-ROUTING.md is missing');
}

if (failures.length > 0) {
  console.error(`webhook routing check failed: ${failures.length} problem(s)`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`webhook routing OK: ${routing.length} route(s), every keeper event kind has a row, health webhooks notify executor and money/executor failures notify Chenzo`);
