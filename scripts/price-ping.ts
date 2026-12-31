#!/usr/bin/env node
// PURPOSE: Operator script that runs price ping for aave-keeper-base.
/**
 * price:ping — one all-price Aave oracle call per chain per planned block.
 *
 * Default prints the real block time and the budgeted calls per minute for each
 * chain. `--live` makes one read per Aave chain and appends it to the shared
 * price book at state/price-ping/book.json so the executor can double tap.
 * Never one call per asset. A failed read is FAILED and never zero.
 *
 *   npm run price:ping
 *   npm run price:ping -- --live
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import {
  PRICE_PING_CHAINS,
  PricePingBook,
  planPricePingPace,
  readChainPrices,
  type PricePingRead,
} from '../src/price-ping.js';
import { HEARTBEAT_CHAINS } from '../src/block-heartbeat.js';

const BOOK = 'state/price-ping/book.json';
const LIVE = process.argv.includes('--live');
const book = new PricePingBook();
if (existsSync(BOOK)) {
  try {
    const saved = JSON.parse(readFileSync(BOOK, 'utf8')) as Record<string, PricePingRead[]>;
    for (const reads of Object.values(saved)) for (const read of reads) book.record(read);
  } catch (error) {
    console.error(`FAILED price:ping: saved price book is unreadable: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  }
}
let failed = 0;
for (const chain of HEARTBEAT_CHAINS) {
  const config = PRICE_PING_CHAINS[chain];
  const pace = planPricePingPace(config);
  console.log(
    `price:ping ${chain}: real block ${pace.nominalBlockMs} ms (${pace.realBlocksPerMinute}/min); host ${pace.hostId} budget ${pace.hostBudgetPerMinute}/min, extra headroom 20%, effective ${pace.effectiveBudgetPerMinute}/min; planned ${pace.callsPerMinute} calls/min every ${pace.blockInterval} block(s); ${pace.paceNote}`,
  );
  if (!pace.insideBudget) {
    console.error(`FAILED price:ping ${chain}: planned ${pace.callsPerMinute}/min exceeds budget ${pace.effectiveBudgetPerMinute}/min`);
    failed += 1;
  }
  if (!LIVE || config.oracle === '' || config.assets.length === 0) continue;
  try {
    const read = await readChainPrices({ config });
    book.record(read);
    console.log(`price:ping ${chain}: one getAssetsPrices call at block ${read.block}, ${Object.keys(read.prices).length} price(s), source ${read.source}`);
  } catch (error) {
    console.error(`FAILED price:ping ${chain}: ${error instanceof Error ? error.message : String(error)}`);
    failed += 1;
  }
}
if (LIVE) {
  mkdirSync('state/price-ping', { recursive: true });
  writeFileSync(BOOK, `${JSON.stringify(book.snapshot(), null, 2)}\n`);
  console.log(`price:ping: price book ${BOOK}`);
}
if (failed > 0) process.exit(1);
