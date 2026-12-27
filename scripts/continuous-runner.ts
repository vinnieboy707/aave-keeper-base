#!/usr/bin/env node
/**
 * continuous:runner — the always-on flash-loan runner CLI.
 *
 * Default is DRY_RUN with no sender. Each cycle reads the opportunity queue,
 * takes the next eligible item, reads two fresh quote files at one block, dry
 * runs the exact call and submits only when both fresh nets clear every fee
 * term, DRY_RUN=false and a sender exists. This build has no live sender, so a
 * live attempt stops at no_sender and never signs.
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
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import {
  initialRunnerState,
  runContinuousRunner,
  type ContinuousCycleOutcome,
  type DeadReport,
  type RunnerQuote,
} from '../src/continuous-runner.js';
import type { DoubleTapDryRun } from '../src/executor-double-tap.js';
import {
  emptyOpportunityQueue,
  parseOpportunityQueue,
  serializeOpportunityQueue,
  type OpportunityQueue,
} from '../src/opportunity-queue.js';
import { createKeeperWebhook, notifyKeeper, webhookConfigFromEnv } from '../src/webhook.js';
import type { ContinuousRunnerState } from '../src/continuous-runner.js';

const QUEUE_FILE = 'state/radar/opportunity-queue.json';
const STATE_FILE = 'state/runner/state.json';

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
  initialState = initialRunnerState({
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
const allowSubmit = process.env.DRY_RUN === 'false';
const once = process.argv.includes('--once');

function reportDead(report: DeadReport): void {
  console.log(`runner dead report to Chenzo: ${report.reason}; wallet ${report.walletBalanceUsd} USD, gas ${report.gasPerAttemptUsd} USD, window net ${report.windowNetUsd} USD, attempts ${report.attempts}`);
  notifyKeeper(webhook, {
    kind: 'keeper_down',
    subject: 'continuous runner dead',
    detail: report.reason.slice(0, 180),
  });
}

function onCycle(outcome: ContinuousCycleOutcome): void {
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
    submit: undefined,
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
if (once && last !== undefined && last.code !== 'dry_run_only' && last.code !== 'no_opportunity' && last.code !== 'cooldown') {
  process.exit(1);
}
console.log(`continuous:runner alive: health ${result.state.health}, cycles ${result.cycles.length}, attempts ${result.state.attempts}`);
