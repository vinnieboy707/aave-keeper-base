#!/usr/bin/env node
// PURPOSE: Operator script that runs active listening check for aave-keeper-base.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = process.argv[2] === undefined ? process.cwd() : resolve(process.argv[2]);
const failures = [];
const read = (rel) => {
  const path = join(ROOT, rel);
  if (!existsSync(path)) {
    failures.push(`${rel} is missing`);
    return '';
  }
  return readFileSync(path, 'utf8');
};
const requireTokens = (rel, tokens, label) => {
  const text = read(rel);
  if (text === '') return;
  for (const token of tokens) {
    if (!text.includes(token)) failures.push(`${label}: ${rel} is missing "${token}"`);
  }
};

// Active listening: every part, heartbeat age, retries, backoff and auto-restart.
const listening = read('src/active-listening.ts');
const requiredParts = [
  'eth-block-watch', 'eth-log-watch', 'base-block-watch', 'base-log-watch',
  'arb-block-watch', 'arb-log-watch', 'sol-block-watch', 'sol-log-watch',
  'webhook-receiver', 'queue-poller', 'health-watch',
];
for (const part of requiredParts) {
  if (!listening.includes(`'${part}'`)) failures.push(`listener part ${part} is missing from active-listening.ts`);
}
for (const token of ['ACTIVE_LISTENING_MAX_AGE_MS', 'ACTIVE_LISTENING_RETRY_COUNT', 'ACTIVE_LISTENING_RETRY_BACKOFF_MS', 'ACTIVE_LISTENING_AUTO_RESTART']) {
  if (!listening.includes(token)) failures.push(`${token} is missing: strict setting removed`);
}
if (!listening.includes('lastSeenPt')) failures.push('last seen PT time reporting is missing');
if (!listening.includes('formatListeningFailure')) failures.push('loud failure formatter is missing');
if (!existsSync(join(ROOT, 'docs', 'ACTIVE-LISTENING.md'))) failures.push('docs/ACTIVE-LISTENING.md is missing');

// Always-on 24/7: boot, supervisor restart, death-loop reporting and one runner only.
requireTokens('deploy/systemd/keeper.service', [
  'Restart=always',
  'RestartSec=10',
  'StartLimitIntervalSec=0',
  'ExecStart=/usr/bin/env node dist/index.js',
  'EnvironmentFile=/etc/keeper/keeper.env',
  'WantedBy=multi-user.target',
], 'systemd keeper');
requireTokens('deploy/termux/install-autostart.sh', [
  'install-boot.sh',
  'keeper-supervisor.sh',
  'pm2 save',
], 'Termux autostart');
requireTokens('deploy/termux/install-boot.sh', [
  'start-keeper.sh',
  'keeper-supervisor.sh',
], 'Termux boot');
requireTokens('deploy/termux/keeper-supervisor.sh', [
  'KEEPER_SUPERVISOR_MAX_RESTARTS',
  'DEATH LOOP',
  'alert_restart',
], 'Termux supervisor');
requireTokens('scripts/continuous-runner.ts', [
  "const LOCK_FILE = 'state/runner/runner.lock'",
  "const STATE_FILE = 'state/runner/state.json'",
  'restoreRunnerState',
  'acquireRunnerLock',
  "const allowSubmit = process.env.DRY_RUN === 'false'",
  'this build has no live sender',
  'reportDead',
  'process.exit(3)',
], 'continuous runner CLI');
requireTokens('src/continuous-runner.ts', [
  'runContinuousRunner',
  'reportToChenzo',
  'readWalletOrThrow',
  'if (deps.allowSubmit !== true)',
  'if (deps.submit === undefined)',
  "code: 'dead'",
], 'continuous runner core');
requireTokens('AGENTS.md', ['Always-on 24/7', 'check:active-listening'], 'AGENTS.md');
requireTokens('docs/ACTIVE-LISTENING.md', ['Always-on 24/7', 'Restart=always', 'runner.lock', 'DRY_RUN'], 'always-on documentation');

let scripts = {};
const packageText = read('package.json');
if (packageText !== '') {
  try {
    scripts = JSON.parse(packageText).scripts ?? {};
  } catch (error) {
    failures.push(`package.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}
for (const name of ['continuous:runner', 'check:active-listening', 'keeper:alive']) {
  if (typeof scripts[name] !== 'string') failures.push(`package.json script ${name} is missing`);
}
if (typeof scripts.verify === 'string' && !scripts.verify.includes('npm run check:active-listening')) {
  failures.push('package.json verify no longer runs check:active-listening');
}

for (const file of ['docs/FLASH-LENDER-CHARTS.md', 'docs/REVERT-TAXONOMY.md', 'src/runner-health.ts']) {
  if (!existsSync(join(ROOT, file))) failures.push(`${file} is missing (m373 runner and lender safety evidence)`);
}

// Fire guardrails (m374): ten rules, values with sources, code and loud failure.
requireTokens('src/fire-guardrails.ts', [
  'WALLET_FLOOR_GAS_ATTEMPTS',
  'PER_ATTEMPT_GAS_CAP_USD = 300',
  'DAILY_GAS_CAP_USD = 1000',
  'OPERATOR_HARD_CEILING_USD = 150',
  'LOSS_STREAK_LIMIT = 3',
  'DEPTH_SHARE_BPS = 5000',
  'SIZE_HALVE_FACTOR = 0.5',
  'SIZE_RESTORE_FACTOR = 2',
  'PRICE_FRESH_MAX_AGE_MS = 4000',
  'PRICE_AGREEMENT_MAX_GAP_BPS = 100',
  'KILL_HEARTBEAT_MAX_AGE_MS = 30_000',
  'evaluateGasCaps',
  'applyLossStreak',
  'evaluateSize',
  'evaluatePriceFreshness',
  'evaluateAllowlist',
  'evaluateMoneyMove',
  'evaluateKillSwitch',
  'failureRecordFor',
  'ruleForOutcome',
], 'fire guardrails');
requireTokens('src/continuous-runner.ts', [
  'evaluateGasCaps',
  'applyLossStreak',
  'evaluateSize',
  'evaluatePriceFreshness',
  'evaluateAllowlist',
  'chenzoConfirmed',
  "code: 'kill_switch'",
  'deps.onFailure',
], 'fire guardrails runner');
requireTokens('scripts/continuous-runner.ts', [
  'evaluateKillSwitch',
  'FAILURES_FILE',
  'chenzoConfirmed',
  '--chenzo-yes',
], 'fire guardrails CLI');
requireTokens('AGENTS.md', ['Fire guardrails (m374)', 'OPERATOR_HARD_CEILING_USD', 'LOSS_STREAK_LIMIT', 'PRICE_FRESH_MAX_AGE_MS', 'KILL_HEARTBEAT_MAX_AGE_MS'], 'AGENTS.md');
if (!existsSync(join(ROOT, 'docs', 'FIRE-GUARDRAILS.md'))) failures.push('docs/FIRE-GUARDRAILS.md is missing');
requireTokens('docs/FIRE-GUARDRAILS.md', ['Fire guardrails', 'Wallet floor', 'Loss streak', 'Price freshness', 'Kill switch', 'No silent failure', 'Red and green proof'], 'fire guardrails documentation');
requireTokens('docs/ACTIVE-LISTENING.md', ['FIRE-GUARDRAILS.md'], 'always-on documentation');

if (failures.length > 0) {
  console.error(`active listening and always-on check failed: ${failures.length} problem(s)`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`active listening and always-on OK: ${requiredParts.length} listener parts, heartbeat max age, retries, backoff, auto-restart, systemd/Termux supervision and one-runner lock present`);
