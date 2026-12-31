#!/usr/bin/env node
// PURPOSE: Operator script that runs executor double tap for aave-keeper-base.
/**
 * executor:double-tap — guarded dry-run of the opportunity queue head.
 *
 * Reads state/radar/opportunity-queue.json, the shared price book and a costs
 * JSON file (`--costs`) and a dry-run result JSON file (`--dry-run`). With
 * `--live` it re-reads ALL prices for the head chain from the Aave oracle at a
 * fresh block. It submits only when DRY_RUN=false, all guards pass, fresh
 * prices did not move against the item, net is positive, the dry run passed,
 * and a sender is configured. This build has no live sender, so it stops with
 * `no_sender` and never signs or moves money.
 *
 *   npm run executor:double-tap
 *   npm run executor:double-tap -- --live --costs state/executor/costs.json --dry-run state/executor/dry-run.json
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import {
  runExecutorDoubleTap,
  type DoubleTapCosts,
  type DoubleTapDryRun,
  type DoubleTapRefusalCode,
} from '../src/executor-double-tap.js';
import {
  emptyOpportunityQueue,
  parseOpportunityQueue,
  serializeOpportunityQueue,
  type OpportunityQueue,
} from '../src/opportunity-queue.js';
import type { HeartbeatChain } from '../src/block-heartbeat.js';
import {
  PRICE_PING_CHAINS,
  PricePingBook,
  readChainPrices,
  type PricePingRead,
} from '../src/price-ping.js';

const QUEUE_FILE = 'state/radar/opportunity-queue.json';
/** Every refusal code is handled here with one plain line; none is swallowed. */
const REFUSAL_HANDLERS: Record<DoubleTapRefusalCode, string> = {
  queue_empty: 'no matched queued opportunity',
  not_matched: 'venue or flash lender did not match',
  fee_unknown: 'flash lender fee is UNKNOWN',
  costs_missing: 'cost terms are missing or FAILED',
  prices_missing: 'fresh or first all-price read is FAILED',
  price_adverse: 'fresh prices moved against the opportunity',
  net_not_positive: 'net after all fees is not positive',
  dry_run_failed: 'dry run reverted or failed',
  stale_block: 'dry run block is not the fresh price block',
  dry_run_only: 'dry run passed; DRY_RUN default refused submit',
  no_sender: 'no live sender is configured',
  submit_refused: 'submission refused or threw',
  owner_mismatch: 'receipt owner or profit recipient is not the owner',
  repay_failed: 'receipt did not repay the flash lender in full',
  profit_failed: 'receipt did not send positive profit to the owner',
  receipt_bad: 'receipt fields are malformed',
};
const BOOK_FILE = 'state/price-ping/book.json';
function argValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index === -1 ? undefined : process.argv[index + 1];
}
function readJson<T>(file: string): T {
  if (!existsSync(file)) throw new Error(`${file} is missing`);
  return JSON.parse(readFileSync(file, 'utf8')) as T;
}

const allowLiveRead = process.argv.includes('--live');
const costsFile = argValue('--costs');
const dryRunFile = argValue('--dry-run');
const owner = process.env.OWNER_WALLET?.trim() ?? '';
if (!/^0x[0-9a-fA-F]{40}$/.test(owner)) {
  console.error('FAILED executor:double-tap: OWNER_WALLET is not set to a 20-byte address');
  process.exit(2);
}
let queue: OpportunityQueue;
try {
  queue = existsSync(QUEUE_FILE) ? parseOpportunityQueue(readFileSync(QUEUE_FILE, 'utf8')) : emptyOpportunityQueue();
} catch (error) {
  console.error(`FAILED executor:double-tap: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
}
const book = new PricePingBook();
if (existsSync(BOOK_FILE)) {
  try {
    const saved = readJson<Record<string, PricePingRead[]>>(BOOK_FILE);
    for (const reads of Object.values(saved)) for (const read of reads) book.record(read);
  } catch (error) {
    console.error(`FAILED executor:double-tap: price book unreadable: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  }
}
const costs = costsFile === undefined ? undefined : readJson<DoubleTapCosts>(costsFile);
const dryRun = dryRunFile === undefined ? undefined : readJson<DoubleTapDryRun>(dryRunFile);

const outcome = await runExecutorDoubleTap(queue, {
  book,
  owner,
  allowSubmit: process.env.DRY_RUN === 'false',
  now: () => Date.now(),
  reReadPrices: async (item) => {
    if (!allowLiveRead) throw new Error('FAILED: --live is required for a fresh all-price read');
    const chain = item.chain as HeartbeatChain;
    const config = PRICE_PING_CHAINS[chain];
    if (config === undefined || config.oracle === '') throw new Error(`FAILED: no all-price oracle on ${item.chain}`);
    return readChainPrices({ config });
  },
  costsFor: () => {
    if (costs === undefined) throw new Error('FAILED: no costs file (--costs) provided; all fee terms are required');
    return costs;
  },
  dryRun: async () => {
    if (dryRun === undefined) throw new Error('FAILED: no dry-run result file (--dry-run) provided');
    return dryRun;
  },
  log: (line) => console.log(line),
});
mkdirSync('state/radar', { recursive: true });
writeFileSync(QUEUE_FILE, serializeOpportunityQueue(outcome.queue));
console.log(`executor:double-tap ${outcome.code}${outcome.ok ? '' : ' (refused)'}: ${outcome.reason}`);
if (!outcome.ok && outcome.code !== 'dry_run_only') {
  console.log(`executor:double-tap handler: ${REFUSAL_HANDLERS[outcome.code as DoubleTapRefusalCode]}`);
}
if (outcome.item !== undefined) {
  console.log(`executor:double-tap head ${outcome.item.id} status ${outcome.item.status} venue ${outcome.item.venue ?? 'none'} lender ${outcome.item.flashLender ?? 'none'}`);
}
if (outcome.netUsd !== undefined) console.log(`executor:double-tap net after fees ${outcome.netUsd} USD`);
process.exit(outcome.code === 'queue_empty' || outcome.code === 'dry_run_only' || outcome.ok ? 0 : 1);
