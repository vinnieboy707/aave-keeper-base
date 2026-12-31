#!/usr/bin/env node
// PURPOSE: Operator script that runs continuous runner for aave-keeper-base.
/**
 * continuous:runner — the always-on flash-loan runner CLI.
 *
 * Default is DRY_RUN with no sender. Each cycle reads the opportunity queue,
 * takes the next eligible item, reads two fresh quote files at one block, dry
 * runs the exact call and refuses any live request at startup. This build has
 * no live sender, so DRY_RUN=false exits 2 before a cycle and never signs.
 *
 * Inputs are JSON files so the offline path is reproducible:
 *   --quotes   two quotes: [{ "block": "...", "costs": { ...DoubleTapCosts } }, ...]
 *   --dry-run  one DoubleTapDryRun result
 *   --wallet   { "walletBalanceUsd": number, "gasPerAttemptUsd": number, "windowNetUsd": number }
 *
 * Usage:
 *   npm run continuous:runner -- --once --quotes q.json --dry-run d.json --wallet w.json
 *   npm run continuous:runner -- --quotes q.json --dry-run d.json --wallet w.json --poll-ms 12000
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import {
  initialRunnerState,
  runContinuousRunner,
  type ContinuousCycleOutcome,
  type ContinuousRunnerState,
  type DeadReport,
  type RunnerInitialState,
  type RunnerQuote,
} from '../src/continuous-runner.js';
import { evaluateRunnerHealth } from '../src/runner-health.js';
import { evaluateKillSwitch, type FailureRecord } from '../src/fire-guardrails.js';
import { heartbeatAgeMs, heartbeatPath, readHeartbeat, writeHeartbeat } from '../src/heartbeat.js';
import { killSwitchEngaged } from '../src/policy.js';
import type { DoubleTapDryRun } from '../src/executor-double-tap.js';
import {
  emptyOpportunityQueue,
  parseOpportunityQueue,
  serializeOpportunityQueue,
  type OpportunityQueue,
} from '../src/opportunity-queue.js';
import { createKeeperWebhook, notifyKeeper, webhookConfigFromEnv } from '../src/webhook.js';
const QUEUE_FILE = 'state/radar/opportunity-queue.json';
const STATE_FILE = 'state/runner/state.json';
const LOCK_FILE = 'state/runner/runner.lock';
const FAILURES_FILE = 'state/runner/failures.jsonl';

function finiteNumber(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${STATE_FILE} field ${name} is not a finite number`);
  }
  return value;
}

function numberRecord(value: unknown, name: string): Record<string, number> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${STATE_FILE} field ${name} is not an object`);
  }
  const out: Record<string, number> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    out[key] = finiteNumber(entry, `${name}.${key}`);
  }
  return out;
}

function booleanRecord(value: unknown, name: string): Record<string, true> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${STATE_FILE} field ${name} is not an object`);
  }
  const out: Record<string, true> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry !== 'boolean') throw new Error(`${STATE_FILE} field ${name}.${key} is not a boolean`);
    if (entry) out[key] = true;
  }
  return out;
}

function restoreRunnerState(seed: RunnerInitialState): ContinuousRunnerState {
  const base = initialRunnerState(seed);
  if (!existsSync(STATE_FILE)) return base;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
  } catch (error) {
    throw new Error(`${STATE_FILE} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${STATE_FILE} must hold a runner state object`);
  }
  const raw = parsed as Partial<ContinuousRunnerState>;
  if (raw.health !== 'alive' && raw.health !== 'hurting' && raw.health !== 'dead') {
    throw new Error(`${STATE_FILE} health must be alive, hurting or dead`);
  }
  if (raw.lastReport !== null && raw.lastReport !== undefined && typeof raw.lastReport !== 'object') {
    throw new Error(`${STATE_FILE} lastReport must be an object or null`);
  }
  const windowNetUsd = finiteNumber(raw.windowNetUsd, 'windowNetUsd');
  const hurtingLossShare = finiteNumber(raw.hurtingLossShare, 'hurtingLossShare');
  // Re-read the real wallet numbers on every start. A stored dead state is
  // cleared once a top-up makes the wallet able to pay for one more attempt,
  // and a still-dead wallet keeps its last report so Chenzo is not spammed.
  const health = evaluateRunnerHealth({
    windowNetUsd,
    walletBalanceUsd: seed.walletBalanceUsd,
    gasPerAttemptUsd: seed.gasPerAttemptUsd,
    hurtingLossShare,
  });
  const gasUsdToday = raw.gasUsdToday === undefined ? 0 : finiteNumber(raw.gasUsdToday, 'gasUsdToday');
  if (gasUsdToday < 0) throw new Error(`${STATE_FILE} field gasUsdToday must not be negative`);
  const returned: ContinuousRunnerState = {
    ...base,
    health: health.state,
    windowNetUsd,
    walletBalanceUsd: seed.walletBalanceUsd,
    gasPerAttemptUsd: seed.gasPerAttemptUsd,
    hurtingLossShare,
    startedAtMs: finiteNumber(raw.startedAtMs, 'startedAtMs'),
    attempts: finiteNumber(raw.attempts, 'attempts'),
    successes: finiteNumber(raw.successes, 'successes'),
    failures: finiteNumber(raw.failures, 'failures'),
    consecutiveFailures: finiteNumber(raw.consecutiveFailures, 'consecutiveFailures'),
    profitBarUsd: finiteNumber(raw.profitBarUsd, 'profitBarUsd'),
    sizeMultiplier: finiteNumber(raw.sizeMultiplier, 'sizeMultiplier'),
    hostIndex: finiteNumber(raw.hostIndex, 'hostIndex'),
    swapsPaused: raw.swapsPaused === true,
    gasDayUtc: typeof raw.gasDayUtc === 'string' ? raw.gasDayUtc : base.gasDayUtc,
    gasUsdToday,
    lossStreak: raw.lossStreak === undefined ? {} : numberRecord(raw.lossStreak, 'lossStreak'),
    routeColdTrips: raw.routeColdTrips === undefined ? {} : numberRecord(raw.routeColdTrips, 'routeColdTrips'),
    pairBlacklist: raw.pairBlacklist === undefined ? {} : booleanRecord(raw.pairBlacklist, 'pairBlacklist'),
    routeBackoffUntilMs: numberRecord(raw.routeBackoffUntilMs, 'routeBackoffUntilMs'),
    pairCooldownUntilMs: numberRecord(raw.pairCooldownUntilMs, 'pairCooldownUntilMs'),
    lastCode: typeof raw.lastCode === 'string' ? raw.lastCode : null,
    lastReport: health.state === 'dead' && raw.lastReport !== null && raw.lastReport !== undefined
      ? raw.lastReport as DeadReport
      : null,
  };
  return returned;
}

function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // strict: EPERM means the process exists but belongs to another user; it is alive
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function acquireRunnerLock(): void {
  mkdirSync('state/runner', { recursive: true });
  if (existsSync(LOCK_FILE)) {
    const held = Number(readFileSync(LOCK_FILE, 'utf8').trim().split(/\s+/)[0]);
    if (Number.isInteger(held) && held > 0 && held !== process.pid && pidAlive(held)) {
      throw new Error(`another continuous runner is alive (pid ${held}, lock ${LOCK_FILE}); refusing a second runner`);
    }
  }
  writeFileSync(LOCK_FILE, `${process.pid}\n`);
  process.once('exit', () => {
    try {
      if (existsSync(LOCK_FILE) && readFileSync(LOCK_FILE, 'utf8').trim().split(/\s+/)[0] === String(process.pid)) {
        unlinkSync(LOCK_FILE);
      }
    } catch (error) {
      console.error(`FAILED continuous:runner: could not release lock ${LOCK_FILE}: ${error instanceof Error ? error.message : String(error)}`);
    }
  });
}

function argValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index === -1 ? undefined : process.argv[index + 1];
}

function readJson<T>(file: string): T {
  if (!existsSync(file)) throw new Error(`${file} is missing`);
  return JSON.parse(readFileSync(file, 'utf8')) as T;
}

interface WalletFile {
  walletBalanceUsd: number;
  gasPerAttemptUsd: number;
  windowNetUsd?: number;
}

const owner = process.env.OWNER_WALLET?.trim() ?? '';
if (!/^0x[0-9a-fA-F]{40}$/.test(owner)) {
  console.error('FAILED continuous:runner: OWNER_WALLET is not set to a 20-byte address');
  process.exit(2);
}

const allowSubmit = process.env.DRY_RUN === 'false';
const chenzoConfirmed = process.argv.includes('--confirm') && process.argv.includes('--chenzo-yes');
if (allowSubmit) {
  console.error('FAILED continuous:runner: this build has no live sender; DRY_RUN must stay true (no submit sender is configured)');
  process.exit(2);
}

const quotesFile = argValue('--quotes');
const dryRunFile = argValue('--dry-run');
const walletFile = argValue('--wallet');
const queueFile = argValue('--queue') ?? QUEUE_FILE;
const pollMs = Number(argValue('--poll-ms') ?? '12000');
if (!Number.isFinite(pollMs) || pollMs < 0) {
  console.error('FAILED continuous:runner: --poll-ms must be a finite non-negative number');
  process.exit(2);
}
if (walletFile === undefined) {
  console.error('FAILED continuous:runner: --wallet is required so health uses real wallet numbers, never zero');
  process.exit(2);
}
let walletSeed: WalletFile;
try {
  walletSeed = readJson<WalletFile>(walletFile);
} catch (error) {
  console.error(`FAILED continuous:runner: wallet file unreadable: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
}
let queue: OpportunityQueue;
try {
  queue = existsSync(queueFile) ? parseOpportunityQueue(readFileSync(queueFile, 'utf8')) : emptyOpportunityQueue();
} catch (error) {
  console.error(`FAILED continuous:runner: queue unreadable: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
}

let initialState: ContinuousRunnerState;
try {
  acquireRunnerLock();
  if (!existsSync(STATE_FILE) && walletSeed.windowNetUsd !== undefined && !Number.isFinite(walletSeed.windowNetUsd)) {
    throw new Error('wallet file windowNetUsd must be a finite number');
  }
  initialState = restoreRunnerState({
    walletBalanceUsd: walletSeed.walletBalanceUsd,
    gasPerAttemptUsd: walletSeed.gasPerAttemptUsd,
    windowNetUsd: walletSeed.windowNetUsd ?? 0,
    startedAtMs: Date.now(),
  });
} catch (error) {
  console.error(`FAILED continuous:runner: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
}

const webhook = createKeeperWebhook(webhookConfigFromEnv());
const once = process.argv.includes('--once');
let cyclePass = 0;

function beat(): void {
  writeHeartbeat(heartbeatPath(), { pid: process.pid, at: Date.now(), pass: cyclePass, dryRun: !allowSubmit });
}

function checkKillSwitch(): { engaged: boolean; reason: string } {
  const beatNow = readHeartbeat(heartbeatPath());
  return evaluateKillSwitch({
    stopFlag: killSwitchEngaged(),
    heartbeatAgeMs: beatNow === undefined ? undefined : heartbeatAgeMs(beatNow, Date.now()),
  });
}

function recordFailure(record: FailureRecord): void {
  mkdirSync('state/runner', { recursive: true });
  appendFileSync(FAILURES_FILE, `${JSON.stringify(record)}\n`);
}

beat();

function reportDead(report: DeadReport): void {
  console.log(`runner dead report to Chenzo: ${report.reason}; wallet ${report.walletBalanceUsd} USD, gas ${report.gasPerAttemptUsd} USD, window net ${report.windowNetUsd} USD, attempts ${report.attempts}`);
  notifyKeeper(webhook, {
    kind: 'keeper_down',
    subject: 'continuous runner dead',
    detail: report.reason.slice(0, 180),
  });
}

function onCycle(outcome: ContinuousCycleOutcome): void {
  cyclePass += 1;
  beat();
  console.log(`continuous:runner ${outcome.code}: ${outcome.reason} (health ${outcome.health.state})`);
  if (outcome.item !== undefined) {
    console.log(`continuous:runner item ${outcome.item.id} status ${outcome.item.status} venue ${outcome.item.venue ?? 'none'} lender ${outcome.item.flashLender ?? 'none'}`);
  }
  mkdirSync('state/radar', { recursive: true });
  writeFileSync(queueFile, serializeOpportunityQueue(outcome.queue));
  mkdirSync('state/runner', { recursive: true });
  writeFileSync(STATE_FILE, `${JSON.stringify({ ...outcome.state, updatedAtMs: Date.now() }, null, 2)}\n`);
}

const result = await runContinuousRunner(
  { state: initialState, queue },
  {
    owner,
    // Default remains DRY_RUN; this build has no live sender.
    allowSubmit,
    chenzoConfirmed,
    killSwitch: checkKillSwitch,
    onFailure: recordFailure,
    now: () => Date.now(),
    freshQuotes: async (): Promise<RunnerQuote[]> => {
      if (quotesFile === undefined) throw new Error('FAILED: --quotes is required for two fresh quote terms');
      const parsed = readJson<RunnerQuote[]>(quotesFile);
      if (!Array.isArray(parsed)) throw new Error('FAILED: quotes file must hold an array');
      return parsed;
    },
    dryRun: async (): Promise<DoubleTapDryRun> => {
      if (dryRunFile === undefined) throw new Error('FAILED: --dry-run is required for the exact dry run');
      return readJson<DoubleTapDryRun>(dryRunFile);
    },
    readWallet: () => {
      const current = readJson<WalletFile>(walletFile);
      if (!Number.isFinite(current.walletBalanceUsd) || current.walletBalanceUsd < 0) {
        throw new Error('FAILED: walletBalanceUsd in wallet file is not a finite non-negative USD number');
      }
      return current.walletBalanceUsd;
    },
    reportToChenzo: reportDead,
    log: (line) => console.log(line),
  },
  {
    ...(once ? { maxCycles: 1 } : {}),
    pollMs,
    wait: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
    onCycle,
  },
);

const last = result.cycles.at(-1);
if (result.state.health === 'dead') {
  console.log(`continuous:runner stopped dead: ${last?.reason ?? result.state.lastReport?.reason ?? 'dead'}`);
  process.exit(3);
}
if (last?.code === 'kill_switch') {
  console.log(`continuous:runner stopped by kill switch: ${last.reason}`);
  process.exit(1);
}
if (once && last !== undefined && last.code !== 'dry_run_only' && last.code !== 'no_opportunity' && last.code !== 'cooldown') {
  process.exit(1);
}
console.log(`continuous:runner alive: health ${result.state.health}, cycles ${result.cycles.length}, attempts ${result.state.attempts}`);
