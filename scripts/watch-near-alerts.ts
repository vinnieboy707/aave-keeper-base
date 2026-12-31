#!/usr/bin/env node
// PURPOSE: Operator script that runs watch near alerts for aave-keeper-base.
/**
 * watch:near:alerts — turn the latest clean watch-near read into executor webhooks.
 *
 * Reads `data/liquidation-scout/watch-near.json`, the current read in
 * `state/watch-near/last.json` and the persisted per-account state in
 * `state/watch-near/alerts-state.json`. Writes the new state before delivery,
 * then sends only the new alerts to the executor relay `/keeper` route. It never
 * sends to a phone destination and never sends anything when the token is unset.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  deliverWatchNearAlerts,
  executorWebhookConfigFromEnv,
  parseWatchNearAlertsState,
  processWatchNearRead,
  serializeWatchNearAlertsState,
  type WatchNearAlertsState,
  type WatchNearInput,
  type WatchNearReadFile,
} from '../src/watch-near-alerts.js';

const ROOT = process.cwd();
const INPUT = join(ROOT, 'data', 'liquidation-scout', 'watch-near.json');
const LAST = join(ROOT, 'state', 'watch-near', 'last.json');
const STATE = join(ROOT, 'state', 'watch-near', 'alerts-state.json');

function fail(message: string, code = 2): never {
  console.error(`FAILED watch:near:alerts: ${message}`);
  process.exit(code);
}

if (!existsSync(LAST)) fail(`${LAST} is missing; run npm run watch:near first`);
let watchNear: WatchNearInput;
let read: WatchNearReadFile;
let previous: WatchNearAlertsState | null = null;
try {
  watchNear = JSON.parse(readFileSync(INPUT, 'utf8')) as WatchNearInput;
} catch (error) {
  fail(`cannot read ${INPUT}: ${error instanceof Error ? error.message : String(error)}`);
}
try {
  read = JSON.parse(readFileSync(LAST, 'utf8')) as WatchNearReadFile;
} catch (error) {
  fail(`cannot read ${LAST}: ${error instanceof Error ? error.message : String(error)}`);
}
if (existsSync(STATE)) {
  try {
    previous = parseWatchNearAlertsState(readFileSync(STATE, 'utf8'));
  } catch (error) {
    fail(`cannot read ${STATE}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const result = processWatchNearRead({ watchNear, read, previous });
const config = executorWebhookConfigFromEnv();
mkdirSync(dirname(STATE), { recursive: true });
const temporary = `${STATE}.tmp`;
writeFileSync(temporary, serializeWatchNearAlertsState(result.state));
renameSync(temporary, STATE);
console.error(
  `watch:near:alerts: accounts ${result.stats.accounts}, read ${result.stats.read}, failed ${result.stats.failed}, alerts ${result.stats.alerts}, read ${result.state.readAtAmericaLosAngeles}, state ${STATE}`,
);
if (result.failed.length > 0) {
  for (const account of result.failed) console.error(`FAILED ${account}`);
}
if (config.token === undefined) {
  console.error(`watch:near:alerts: ${result.stats.alerts} alert(s) generated; RELAY_KEEPER_TOKEN (or EXECUTOR_WEBHOOK_TOKEN or KEEPER_WEBHOOK_TOKEN) is unset, nothing sent`);
  process.exit(result.failed.length > 0 ? 1 : 0);
}
if (result.alerts.length === 0) {
  console.log(`watch:near:alerts: no new alert at block ${result.state.block}, read ${result.state.readAtAmericaLosAngeles}`);
  process.exit(result.failed.length > 0 ? 1 : 0);
}
const outcomes = await deliverWatchNearAlerts(result.alerts, config);
const sent = outcomes.filter((outcome) => outcome.sent).length;
console.log(
  `watch:near:alerts: sent ${sent}/${outcomes.length} alert(s) to the executor relay route at block ${result.state.block}, read ${result.state.readAtAmericaLosAngeles}`,
);
if (sent !== outcomes.length) {
  for (const outcome of outcomes.filter((item) => !item.sent)) console.error(`FAILED delivery ${outcome.code}: ${outcome.detail}`);
  process.exit(1);
}
