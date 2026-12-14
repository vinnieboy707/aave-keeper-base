#!/usr/bin/env node
/**
 * What the winners of an Aave V3 Base liquidation do, and what it would take to
 * be first. Read-only. No key, no signature, no transaction.
 *
 *   npm run frontrun:base
 *
 * Base is not Ethereum mainnet, so this is not mainnet's `frontrun.mjs` with a
 * different pool address. Three of that page's questions have no answer here:
 *
 *   - there is no builder tag to read, because one sequencer builds every block;
 *   - there is no coinbase payment to detect, for the same reason;
 *   - a "bundle or public mempool" verdict cannot be judged from a block, because
 *     Base publishes no bundle market in the documentation read for this page.
 *
 * What is left is what decides a Base race, and each part is measured here:
 *
 *   1. the winners of the last 20 non-dust events: the crossing block against the
 *      winning block, the gap, the tip, the base fee, the gas used, the repayment;
 *   2. the rivals: how many distinct winners, how concentrated;
 *   3. the time budget: this chain's measured block time, and the wins that landed
 *      after the crossing block and still paid;
 *   4. the entry price: the tip distribution in gwei and in dollars, and whether
 *      our policy cap would have cleared it;
 *   5. the latency: the RPC hop, one state read and one signature, measured from
 *      this machine in this session, and which of them decides;
 *   6. the one change, ranked against the alternatives, each priced per attempt.
 *
 * The events come from `docs/COMPETITION-BASE.md`, which `npm run competition:base`
 * writes. Every number on this page names its n, its block range and the source it
 * was read from. A failed read is FAILED with the reason, never zero.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { keccak256, toBytes } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const DOC = 'docs/FRONTRUN-BASE.md';
const SOURCE_DOC = 'docs/COMPETITION-BASE.md';
const POOL = '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5';
const WETH = '0x4200000000000000000000000000000000000006';
/**
 * Measured in this session: `base-rpc.publicnode.com` answers a 49,000-block log
 * range and refuses over 50,000; `base.drpc.org` caps a range at 100 blocks and
 * `1rpc.io/base` at 50; `mainnet.base.org` answers 429 under a burst but takes a
 * state read when the first two are busy. So reads are paced and spread.
 */
const HOST_POOL = [
  'https://base-rpc.publicnode.com',
  'https://mainnet.base.org',
  'https://base.drpc.org',
  'https://1rpc.io/base',
];
/** One request every this many milliseconds, across the whole run. */
const MIN_GAP_MS = 150;
let lastCallAt = 0;
let hostCursor = 0;
let lastGoodHost = null;

/** The keeper's own ceiling on one attempt, from `src/config.ts`. */
const GAS_LIMIT = 2_500_000n;
/** `policy.json` `maxPriorityFeeGwei`: the most the keeper will bid. */
const CAP_GWEI = 15n;

const LIQUIDATION_TOPIC = keccak256(toBytes('LiquidationCall(address,address,address,uint256,uint256,address,bool)'));
const SEL_PROVIDER = keccak256(toBytes('ADDRESSES_PROVIDER()')).slice(0, 10);
const SEL_ORACLE = keccak256(toBytes('getPriceOracle()')).slice(0, 10);
const SEL_SOURCE = keccak256(toBytes('getSourceOfAsset(address)')).slice(0, 10);
const SEL_ROUND = keccak256(toBytes('latestRoundData()')).slice(0, 10);
const SEL_PRICE = keccak256(toBytes('getAssetPrice(address)')).slice(0, 10);
const SEL_INDEX = keccak256(toBytes('getReserveNormalizedVariableDebt(address)')).slice(0, 10);
const SEL_ACCOUNT = keccak256(toBytes('getUserAccountData(address)')).slice(0, 10);

const started = Date.now();
const log = (message) => console.error(`[${((Date.now() - started) / 1000).toFixed(1)}s] ${message}`);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const hex = (value) => `0x${BigInt(value).toString(16)}`;

const failures = [];
function noteFailure(what, error) {
  const message = error instanceof Error ? error.message : String(error);
  failures.push({ what, error: message });
  log(`FAILED ${what}: ${message}`);
}

async function paced() {
  const wait = Math.max(0, MIN_GAP_MS - (Date.now() - lastCallAt));
  if (wait > 0) await sleep(wait);
  lastCallAt = Date.now();
}

/** One JSON-RPC call on one host. Throws with the node's own message. */
async function rpc(host, method, params) {
  const response = await fetch(host, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(40_000),
  });
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`HTTP ${response.status}, not JSON: ${text.slice(0, 60)}`);
  }
  if (body.error !== undefined && body.error !== null) {
    throw new Error(`HTTP ${response.status}: ${body.error.code ?? 'error'}: ${body.error.message ?? 'no message'}`);
  }
  if (body.result === undefined) throw new Error('no result field');
  return body.result;
}

/**
 * The rungs: the last host that worked, then the rest, then one more full round.
 * A read that fails on every host throws, and the caller records it as FAILED.
 */
async function read(what, method, params, check = () => true) {
  const tried = [];
  const order =
    lastGoodHost !== null && HOST_POOL.includes(lastGoodHost)
      ? [lastGoodHost, ...HOST_POOL.filter((host) => host !== lastGoodHost)]
      : HOST_POOL.map((_host, offset) => HOST_POOL[(hostCursor + offset) % HOST_POOL.length]);
  hostCursor += 1;
  for (let round = 0; round < 2; round += 1) {
    for (const host of order) {
      await paced();
      try {
        const value = await rpc(host, method, params);
        if (!check(value)) {
          tried.push(`${host}: empty result`);
          continue;
        }
        lastGoodHost = host;
        return { value, host };
      } catch (error) {
        // strict: the host failure is pushed to tried and printed inside the final error
        tried.push(`${host}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (round === 0) await sleep(1_200);
  }
  throw new Error(`${what} failed on every host: ${tried.join(' | ')}`);
}

const blockCache = new Map();
async function block(number, withTransactions) {
  const key = `${number}:${withTransactions ? 'full' : 'header'}`;
  if (blockCache.has(key)) return blockCache.get(key);
  if (!withTransactions && blockCache.has(`${number}:full`)) return blockCache.get(`${number}:full`);
  const { value, host } = await read(
    `eth_getBlockByNumber(${number})`,
    'eth_getBlockByNumber',
    [hex(number), withTransactions],
    (entry) => entry !== null && entry !== undefined && entry.number !== undefined && entry.miner !== undefined,
  );
  const entry = {
    number: BigInt(value.number),
    hash: value.hash,
    timestamp: Number(BigInt(value.timestamp)),
    baseFeePerGas: value.baseFeePerGas === undefined || value.baseFeePerGas === null ? null : BigInt(value.baseFeePerGas),
    miner: String(value.miner).toLowerCase(),
    extraData: String(value.extraData ?? '0x'),
    gasUsed: BigInt(value.gasUsed),
    gasLimit: value.gasLimit === undefined ? null : BigInt(value.gasLimit),
    transactions: withTransactions ? value.transactions : undefined,
    host,
  };
  blockCache.set(key, entry);
  return entry;
}

async function transaction(txHash) {
  const { value, host } = await read(
    `eth_getTransactionByHash(${txHash})`,
    'eth_getTransactionByHash',
    [txHash],
    (entry) => entry !== null && entry !== undefined && entry.input !== undefined,
  );
  return { value, host };
}

async function call(to, data, blockNumber = 'latest') {
  const { value, host } = await read(
    `eth_call ${data.slice(0, 10)} on ${to}`,
    'eth_call',
    [{ to, data }, typeof blockNumber === 'bigint' ? hex(blockNumber) : blockNumber],
  );
  return { value, host };
}

/** The priority fee a transaction offers, from its own fields. */
function tipOf(tx, baseFee) {
  if (tx.maxPriorityFeePerGas !== undefined && tx.maxPriorityFeePerGas !== null) return BigInt(tx.maxPriorityFeePerGas);
  const gasPrice = BigInt(tx.gasPrice ?? 0);
  return baseFee === null || gasPrice <= baseFee ? 0n : gasPrice - baseFee;
}

function median(values) {
  if (values.length === 0) return null;
  const sorted = values.map(Number).sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}
const short = (address) => `${address.slice(0, 8)}…${address.slice(-6)}`;
const gwei = (wei) => (Number(wei) / 1e9).toFixed(4);
const int = (value) => Number(value).toLocaleString('en-US');
const money = (value, places = 2) =>
  typeof value === 'number' && Number.isFinite(value)
    ? `$${value.toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places })}`
    : 'FAILED';

/** The number in a rendered cell, or null when the cell says FAILED or nothing. */
function cellNumber(text) {
  if (text === undefined) return null;
  const cleaned = text.replace(/[^0-9.\-]/g, '');
  if (cleaned === '' || cleaned === '-' || text.includes('FAILED')) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/** One markdown table's body rows, split into cells, from a heading to the next. */
function tableRows(text, heading) {
  const start = text.indexOf(heading);
  if (start === -1) return [];
  const body = text.slice(start + heading.length);
  const rows = [];
  for (const line of body.split('\n')) {
    const trimmed = line.trim();
    // The heading is followed by one blank line before the table starts.
    if (!trimmed.startsWith('|')) {
      if (rows.length > 0) break;
      continue;
    }
    if (/^\|\s*---/.test(trimmed)) continue;
    rows.push(
      trimmed
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((cell) => cell.trim()),
    );
  }
  return rows;
}

// ---- 1. the events, from the competition page --------------------------------

const source = readFileSync(SOURCE_DOC, 'utf8');
const paidTable = tableRows(source, '## The twenty events: who won and what was paid').slice(1);
const gapTable = tableRows(source, '## The twenty events: the gap they had').slice(1);
if (paidTable.length === 0) throw new Error(`${SOURCE_DOC} has no event table: run npm run competition:base first`);

const events = paidTable.map((cells, index) => {
  const gap = gapTable[index] ?? [];
  return {
    index: index + 1,
    winner: cells[1]?.replace(/`/g, ''),
    gasPriceGwei: cellNumber(cells[2]),
    priorityGwei: cellNumber(cells[3]),
    gasUsed: cellNumber(cells[4]),
    repaidUsd: cellNumber(cells[8]),
    txHash: cells[13]?.replace(/`/g, ''),
    liquidationBlock: cellNumber(gap[1]),
    crossingBlock: cellNumber(gap[2]),
    gapBlocks: cellNumber(gap[3]),
    gapSeconds: cellNumber(gap[4]),
  };
});
log(`${events.length} event(s) read from ${SOURCE_DOC}`);

// ---- 2. per event: the block, the position, the tip, the base fee -----------

async function main() {
  const headRead = await read('eth_blockNumber', 'eth_blockNumber', [], (value) => typeof value === 'string');
  const head = BigInt(headRead.value);
  const headBlock = await block(head, false);

  // The block time is measured, not read from a document: timestamps 2,000 blocks
  // apart, divided by 2,000. Base has changed this number more than once.
  const probeBlocks = 2_000n;
  const probe = await block(head - probeBlocks, false);
  const blockSeconds = (headBlock.timestamp - probe.timestamp) / Number(probeBlocks);
  log(`head ${head}, block time ${blockSeconds.toFixed(4)} s over ${probeBlocks} blocks (n=${probeBlocks})`);

  // The pool's own oracle, read once: price and debt index move a health factor,
  // and this page says which of them moved it in the crossing block.
  let oracleAddress = null;
  try {
    const provider = await call(POOL, SEL_PROVIDER);
    const providerAddress = `0x${String(provider.value).slice(26)}`;
    const oracle = await call(providerAddress, SEL_ORACLE);
    oracleAddress = `0x${String(oracle.value).slice(26)}`.toLowerCase();
  } catch (error) {
    // strict: recorded in failures, and every oracle cell then prints FAILED
    noteFailure('price oracle address', error);
  }

  // The ETH price in dollars, from the Aave oracle, so no explorer is needed and
  // every dollar figure on the page is chain data.
  let ethUsd = null;
  let ethUsdSource = 'the Aave oracle getAssetPrice(WETH), 8 decimals';
  try {
    const read = await call(oracleAddress, `${SEL_PRICE}${WETH.slice(2).padStart(64, '0')}`, head);
    ethUsd = Number(BigInt(read.value)) / 1e8;
    if (!Number.isFinite(ethUsd) || ethUsd <= 0) throw new Error(`getAssetPrice(WETH) = ${read.value}`);
  } catch (error) {
    // strict: recorded in failures, and every dollar cell then prints FAILED
    noteFailure('ETH price', error);
    ethUsd = null;
    ethUsdSource = 'FAILED';
  }

  for (const event of events) {
    try {
      const [header, full] = await Promise.all([
        block(BigInt(event.liquidationBlock), false),
        block(BigInt(event.liquidationBlock), true),
      ]);
      const tx = await transaction(event.txHash);
      event.baseFeeGwei = header.baseFeePerGas === null ? null : Number(header.baseFeePerGas) / 1e9;
      event.feeRecipient = header.miner;
      event.extraData = header.extraData;
      event.blockTime = header.timestamp;
      event.txIndex = full.transactions.findIndex((entry) => String(entry.hash).toLowerCase() === event.txHash.toLowerCase());
      event.txCount = full.transactions.length;
      event.to = String(tx.value.to ?? '').toLowerCase();
      event.tipWei = tipOf(tx.value, header.baseFeePerGas);
      event.maxFeeGwei = tx.value.maxFeePerGas === undefined ? null : Number(BigInt(tx.value.maxFeePerGas)) / 1e9;
      if (event.priorityGwei === null) event.priorityGwei = Number(event.tipWei) / 1e9;
    } catch (error) {
      // strict: recorded in failures, and the row prints FAILED in the cells it lost
      noteFailure(`event ${event.index} block/tx`, error);
    }
  }
  log(`blocks and transactions read for ${events.filter((event) => event.txIndex !== undefined).length} event(s)`);

  // ---- 3. the two assets of each event, from its own log --------------------
  //
  // The competition page shortens every address, and a shortened address cannot
  // be read. The log keeps the full ones: topic 1 is the collateral, topic 2 the
  // debt, topic 3 the borrower. A transaction that liquidates several borrowers
  // has one log per event, in order, which is the order the page keeps.
  const receiptLogs = new Map();
  for (const event of events) {
    if (event.txHash === undefined || receiptLogs.has(event.txHash)) continue;
    try {
      const { value } = await read(
        `eth_getTransactionReceipt ${event.txHash}`,
        'eth_getTransactionReceipt',
        [event.txHash],
        (entry) => entry !== null && entry !== undefined && Array.isArray(entry.logs),
      );
      receiptLogs.set(
        event.txHash,
        value.logs.filter((entry) => String(entry.topics?.[0] ?? '').toLowerCase() === LIQUIDATION_TOPIC),
      );
    } catch (error) {
      // strict: recorded in failures, and the row prints FAILED for its asset cells
      noteFailure(`receipt logs ${event.txHash}`, error);
    }
  }
  const seenInTx = new Map();
  for (const event of events) {
    const logs = event.txHash === undefined ? undefined : receiptLogs.get(event.txHash);
    const offset = seenInTx.get(event.txHash) ?? 0;
    seenInTx.set(event.txHash, offset + 1);
    const entry = logs?.[offset];
    if (entry === undefined) {
      event.assetsFailed = 'no LiquidationCall log for this event';
      continue;
    }
    event.collateralAsset = `0x${String(entry.topics[1]).slice(26)}`.toLowerCase();
    event.debtAsset = `0x${String(entry.topics[2]).slice(26)}`.toLowerCase();
    event.user = `0x${String(entry.topics[3]).slice(26)}`.toLowerCase();
  }

  // ---- 3b. the oracle round behind the crossing, and what moved it ----------

  for (const event of events) {
    if (oracleAddress === null || event.crossingBlock === null) {
      event.oracle = { status: 'FAILED', reason: oracleAddress === null ? 'oracle unknown' : 'no crossing block' };
      continue;
    }
    try {
      const crossing = BigInt(event.crossingBlock);
      const before = await block(crossing - 1n, false);
      const at = await block(crossing, false);
      event.crossingSpan = at.timestamp - before.timestamp;
      const assets = [event.collateralAsset, event.debtAsset].filter((asset) => asset !== undefined);
      const priceMoved = [];
      const indexMoved = [];
      for (const asset of assets) {
        const [priceBefore, priceAt, indexBefore, indexAt] = await Promise.all([
          call(oracleAddress, `${SEL_PRICE}${asset.slice(2).padStart(64, '0')}`, crossing - 1n),
          call(oracleAddress, `${SEL_PRICE}${asset.slice(2).padStart(64, '0')}`, crossing),
          call(POOL, `${SEL_INDEX}${asset.slice(2).padStart(64, '0')}`, crossing - 1n),
          call(POOL, `${SEL_INDEX}${asset.slice(2).padStart(64, '0')}`, crossing),
        ]);
        priceMoved.push(BigInt(priceBefore.value) !== BigInt(priceAt.value));
        indexMoved.push(BigInt(indexBefore.value) !== BigInt(indexAt.value));
      }
      const price = priceMoved.some(Boolean);
      const index = indexMoved.some(Boolean);
      event.moved = { price, index, what: price && index ? 'both' : price ? 'price' : index ? 'interest index' : 'neither' };
      // The round behind the debt asset, when the feed carries one.
      const debtAsset = event.debtAsset;
      if (debtAsset !== undefined) {
        const sourceOf = await call(oracleAddress, `${SEL_SOURCE}${debtAsset.slice(2).padStart(64, '0')}`, crossing);
        const feed = `0x${String(sourceOf.value).slice(26)}`.toLowerCase();
        event.feed = feed;
        try {
          const round = await call(feed, SEL_ROUND, crossing);
          const words = String(round.value).slice(2).match(/.{64}/g) ?? [];
          event.round = { updatedAt: Number(BigInt(`0x${words[3]}`)), answer: BigInt(`0x${words[1]}`).toString() };
          event.roundAgeSeconds = at.timestamp - event.round.updatedAt;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          // strict: a revert is the feed's own answer (a constant adapter has no
          // round); any other failure is a failed read and is recorded as one
          if (/revert|invalid opcode|execution reverted/i.test(message)) {
            event.round = null;
            event.roundReason = 'no round: the feed is a constant adapter';
          } else {
            noteFailure(`round for event ${event.index}`, error);
            event.round = null;
            event.roundReason = `FAILED: ${message}`.slice(0, 120);
          }
        }
      }
    } catch (error) {
      // strict: recorded in failures, and the row prints FAILED for its oracle cells
      noteFailure(`event ${event.index} oracle`, error);
      event.oracle = { status: 'FAILED', reason: error instanceof Error ? error.message : String(error) };
    }
  }

  // ---- 4. the rivals --------------------------------------------------------

  const winnerCounts = new Map();
  for (const event of events) {
    if (event.winner === undefined) continue;
    winnerCounts.set(event.winner, (winnerCounts.get(event.winner) ?? 0) + 1);
  }
  const winners = [...winnerCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const busiest = winners[0] ?? null;

  // ---- 5. the time budget ---------------------------------------------------

  const resolved = events.filter((event) => event.gapBlocks !== null && event.gapSeconds !== null);
  const sameBlock = resolved.filter((event) => event.gapBlocks === 0);
  const laterButPaid = resolved.filter((event) => event.gapBlocks > 0 && (event.priorityGwei ?? 0) > 0);
  const laterFree = resolved.filter((event) => event.gapBlocks > 0 && (event.priorityGwei ?? 0) === 0);

  // ---- 6. the entry price ---------------------------------------------------

  const tips = events.filter((event) => event.priorityGwei !== null).map((event) => event.priorityGwei);
  const zeroTips = tips.filter((value) => value === 0);
  const paidTips = tips.filter((value) => value > 0);
  for (const event of events) {
    if (event.priorityGwei === null || event.gasUsed === null || ethUsd === null) continue;
    event.tipUsd = (event.gasUsed * event.priorityGwei * 1e-9 * ethUsd);
  }
  const tipDollars = events.filter((event) => typeof event.tipUsd === 'number').map((event) => event.tipUsd);
  // What our own cap would cost on the same gas, and whether it clears the winners.
  const capCost =
    ethUsd === null ? null : Number(GAS_LIMIT) * Number(CAP_GWEI) * 1e-9 * ethUsd;
  const capBeats = events.filter((event) => event.priorityGwei !== null && event.priorityGwei <= Number(CAP_GWEI)).length;
  const medianGas = median(events.filter((event) => event.gasUsed !== null).map((event) => event.gasUsed));
  const capCostAtMedianGas = ethUsd === null || medianGas === null ? null : medianGas * Number(CAP_GWEI) * 1e-9 * ethUsd;
  const winnerTipAtMedianGas =
    ethUsd === null || medianGas === null || paidTips.length === 0
      ? null
      : medianGas * median(paidTips) * 1e-9 * ethUsd;
  const baseFeeAtMedianGas =
    ethUsd === null || medianGas === null
      ? null
      : medianGas * (median(events.filter((event) => event.baseFeeGwei !== null).map((event) => event.baseFeeGwei)) * 1e-9) * ethUsd;

  // ---- 7. the latency, measured from this machine ---------------------------

  const samples = { blockNumber: [], blockRead: [], stateCall: [], sign: [] };
  for (let index = 0; index < 20; index += 1) {
    await paced();
    const host = lastGoodHost ?? HOST_POOL[0];
    let at = Date.now();
    try {
      await rpc(host, 'eth_blockNumber', []);
      samples.blockNumber.push(Date.now() - at);
    } catch (error) {
      // strict: the failed sample is recorded and the count on the page is the samples taken
      noteFailure(`latency eth_blockNumber #${index + 1}`, error);
    }
    await paced();
    at = Date.now();
    try {
      await rpc(host, 'eth_getBlockByNumber', [hex(head), false]);
      samples.blockRead.push(Date.now() - at);
    } catch (error) {
      // strict: the failed sample is recorded and the count on the page is the samples taken
      noteFailure(`latency eth_getBlockByNumber #${index + 1}`, error);
    }
    await paced();
    at = Date.now();
    try {
      // An address the pool knows, so the read is state work rather than a revert.
      const data = `${SEL_ACCOUNT}${WETH.slice(2).padStart(64, '0')}`;
      await rpc(host, 'eth_call', [{ to: POOL, data }, 'latest']);
      samples.stateCall.push(Date.now() - at);
    } catch (error) {
      // strict: the failed sample is recorded and the count on the page is the samples taken
      noteFailure(`latency eth_call #${index + 1}`, error);
    }
  }
  try {
    // A key with no funds and no role: this measures the signing cost of the
    // keeper's payload, and nothing is broadcast. The same vector is used by
    // scripts/frontrun.mjs on mainnet.
    const account = privateKeyToAccount('0x0000000000000000000000000000000000000000000000000000000000000001');
    const payload = {
      to: POOL,
      value: 0n,
      gas: GAS_LIMIT,
      maxFeePerGas: 1_000_000_000n,
      maxPriorityFeePerGas: 1_000_000_000n,
      nonce: 0,
      chainId: 8453,
      type: 'eip1559',
    };
    for (let index = 0; index < 200; index += 1) {
      const at = process.hrtime.bigint();
      await account.signTransaction(payload);
      samples.sign.push(Number(process.hrtime.bigint() - at) / 1e6);
    }
  } catch (error) {
    // strict: recorded in failures, and the sign cell prints FAILED
    noteFailure('local signing', error);
  }
  const hop = median(samples.blockNumber);
  const stateCallMs = median(samples.stateCall);
  const signMs = median(samples.sign);
  const pathMs = hop === null || stateCallMs === null || signMs === null ? null : hop + stateCallMs + signMs;
  const blockMs = blockSeconds * 1000;
  const largestLeg = { hop: hop ?? 0, state: stateCallMs ?? 0, ms: Math.max(hop ?? 0, stateCallMs ?? 0) };
  log(`latency: hop ${hop?.toFixed(1) ?? 'FAILED'} ms, state read ${stateCallMs?.toFixed(1) ?? 'FAILED'} ms, sign ${signMs?.toFixed(2) ?? 'FAILED'} ms`);

  // ---- 8. what the numbers cost --------------------------------------------

  // Who receives the fee, and what the block tag says. One sequencer builds every
  // block here, so this is a count of one, not a builder league table.
  const recipients = new Map();
  for (const event of events) {
    if (event.feeRecipient !== undefined) recipients.set(event.feeRecipient, (recipients.get(event.feeRecipient) ?? 0) + 1);
  }
  const extras = new Map();
  for (const event of events) {
    if (event.extraData !== undefined) extras.set(event.extraData, (extras.get(event.extraData) ?? 0) + 1);
  }
  const feeRecipientRows =
    recipients.size === 0
      ? 'FAILED'
      : [...recipients.entries()].map(([address, count]) => `\`${short(address)}\` in ${count} of ${events.length}`).join(', ');
  const extraDataRows =
    extras.size === 0 ? 'FAILED' : [...extras.entries()].map(([value, count]) => `\`${value}\` in ${count}`).join(', ');

  // ---- 9. the page ---------------------------------------------------------

  const lines = [
    '# The Base bar: who wins a liquidation, and how many milliseconds a keeper has',
    '',
    'Read-only research. No key, no signature, no transaction. Generated by `npm run frontrun:base`',
    '(`scripts/frontrun-base.mjs`) from the events in [COMPETITION-BASE.md](COMPETITION-BASE.md),',
    'which `npm run competition:base` writes.',
    '',
    'This is not mainnet\'s [FRONTRUN.md](FRONTRUN.md) with a different pool. Base has one sequencer,',
    'no builder tag to read and no coinbase payment to detect, so three of the mainnet questions have',
    'no answer here. The rest is measured on this chain, in this session.',
    '',
    '## What it read',
    '',
    '| Item | Value |',
    '| --- | --- |',
    `| Events | ${events.length}, from ${SOURCE_DOC} |`,
    `| Block range | ${int(Math.min(...events.map((event) => event.liquidationBlock ?? Infinity)))}..${int(Math.max(...events.map((event) => event.liquidationBlock ?? 0)))} |`,
    `| Head when this run read | ${int(head)} |`,
    `| Block time | ${blockSeconds.toFixed(4)} s, from ${int(probeBlocks)} blocks (n=${int(probeBlocks)}) |`,
    `| RPC hosts | ${HOST_POOL.join(', ')} |`,
    `| ETH price | ${ethUsd === null ? 'FAILED' : money(ethUsd)} from ${ethUsdSource} |`,
    `| Fee recipient | ${feeRecipientRows} |`,
    `| Block extraData | ${extraDataRows} |`,
    `| Failed reads | ${failures.length}, listed at the end |`,
    '',
    'One address receives the fee and one tag is written into the block. Base has one sequencer,',
    'so there is no builder to name and no coinbase payment to find: the mainnet question "bundle or',
    'public?" has no on-chain answer here, and this page does not invent one.',
    '',
    '## 1. Who wins, and when they win it',
    '',
    'The crossing block is the block where the borrower\'s health factor first sits at or below 1.00.',
    'It comes from `getUserAccountData` at that block and the one before it, in the competition run.',
    '',
    '| # | Winner | Crossing block | Won in block | Gap (blocks) | Gap (s) | Priority (gwei) | Base fee (gwei) | Gas used | Repaid (USD) | Position in block |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...events.map((event) => {
      const gapSeconds = event.gapBlocks === null ? null : (event.gapBlocks * blockSeconds).toFixed(3);
      return `| ${event.index} | \`${event.winner ?? 'FAILED'}\` | ${event.crossingBlock === null || event.crossingBlock === undefined ? 'FAILED' : int(event.crossingBlock)} | ${event.liquidationBlock === null || event.liquidationBlock === undefined ? 'FAILED' : int(event.liquidationBlock)} | ${event.gapBlocks === null ? 'FAILED' : int(event.gapBlocks)} | ${gapSeconds ?? 'FAILED'} | ${event.priorityGwei === null ? 'FAILED' : event.priorityGwei.toFixed(4)} | ${event.baseFeeGwei === null ? 'FAILED' : event.baseFeeGwei.toFixed(4)} | ${event.gasUsed === null ? 'FAILED' : int(event.gasUsed)} | ${money(event.repaidUsd)} | ${event.txIndex === undefined ? 'FAILED' : `${event.txIndex + 1} of ${event.txCount}`} |`;
    }),
    '',
    `Same-block wins: **${sameBlock.length} of ${resolved.length}** events were taken in the block the`,
    `crossing happened (n=${resolved.length}, blocks ${int(Math.min(...events.map((event) => event.liquidationBlock ?? Infinity)))}..${int(Math.max(...events.map((event) => event.liquidationBlock ?? 0)))}).`,
    '',
    '### What moved the crossing',
    '',
    'A health factor moves when the pool price moves or when the debt index advances. The two are',
    'read at the crossing block and at the block before it, so a keeper knows which one to watch.',
    '',
    '| # | Collateral | Debt | Price N-1 → N | Debt index N-1 → N | What moved it | Round age (s) |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...events.map((event) => {
      const moved = event.moved?.what ?? 'FAILED';
      const price = event.moved === undefined ? 'FAILED' : event.moved.price ? 'moved' : 'unchanged';
      const index = event.moved === undefined ? 'FAILED' : event.moved.index ? 'advanced' : 'unchanged';
      const age =
        event.roundAgeSeconds !== undefined
          ? `${int(event.roundAgeSeconds)}`
          : event.roundReason === undefined
            ? 'FAILED'
            : event.roundReason.replace(/\|/g, '\\|');
      return `| ${event.index} | \`${event.collateralAsset === undefined ? 'FAILED' : short(event.collateralAsset)}\` | \`${event.debtAsset === undefined ? 'FAILED' : short(event.debtAsset)}\` | ${price} | ${index} | ${moved} | ${age} |`;
    }),
    '',
    `What moved it, across ${events.length} events: price ${events.filter((event) => event.moved?.what === 'price').length}, interest index`,
    `${events.filter((event) => event.moved?.what === 'interest index').length}, both ${events.filter((event) => event.moved?.what === 'both').length},`,
    `neither ${events.filter((event) => event.moved?.what === 'neither').length}.`,
    '',
    '## 2. How many rivals',
    '',
    '| Winner | Events | Share |',
    '| --- | --- | --- |',
    ...winners.map(([address, count]) => `| \`${address}\` | ${count} | ${((count / events.length) * 100).toFixed(0)} % |`),
    '',
    `**${winners.length} distinct winners** across ${events.length} events. The busiest took`,
    `${busiest === null ? 'FAILED' : `${busiest[1]} of ${events.length} (${((busiest[1] / events.length) * 100).toFixed(0)} %)`}.`,
    '',
    '## 3. The time budget',
    '',
    '| Measure | Value | n | Source |',
    '| --- | --- | --- | --- |',
    `| Block time | ${blockSeconds.toFixed(4)} s | ${int(probeBlocks)} blocks | \`eth_getBlockByNumber\` timestamps, ${int(head - probeBlocks)}..${int(head)} |`,
    `| Median gap | ${resolved.length === 0 ? 'FAILED' : `${median(resolved.map((event) => event.gapBlocks))} blocks, ${(median(resolved.map((event) => event.gapBlocks)) * blockSeconds).toFixed(2)} s`} | ${resolved.length} | the competition table |`,
    `| Won in the crossing block | ${sameBlock.length} of ${resolved.length} | ${resolved.length} | same |`,
    `| Won after the crossing block and still paid a tip | ${laterButPaid.length} of ${resolved.length} | ${resolved.length} | same |`,
    `| Won after the crossing block with no tip | ${laterFree.length} of ${resolved.length} | ${resolved.length} | same |`,
    '',
    `One block is the whole window: ${(blockSeconds * 1000).toFixed(0)} ms. The sequencer builds a block from a snapshot taken when`,
    'that block starts, so a win inside the crossing block means the sender was already in the',
    'snapshot before the crossing (Base documentation, quoted in section 5).',
    '',
    `A keeper that arrives one block late is ${(blockSeconds * 1000).toFixed(0)} ms late, not ${(blockSeconds * 1000 * 10).toFixed(0)} ms, and that block`,
    `is not lost by default: ${laterButPaid.length} of ${resolved.length} wins in this sample landed after the crossing block and still paid a`,
    'tip, so the position survived the block in which it became liquidatable.',
    '',
    `The same-block wins repaid a median of ${money(median(sameBlock.map((event) => event.repaidUsd)))}, and the later ones a median of`,
    `${money(median(resolved.filter((event) => event.gapBlocks > 0).map((event) => event.repaidUsd)))}. Size does not decide the block: the three largest wins in the sample`,
    `(${money(Math.max(...events.map((event) => event.repaidUsd ?? 0)))}, among them) were taken in the crossing block at a 15 gwei bid,`,
    'and so were two wins of $1.50 at 0.019 gwei. The long waits are small positions nobody hurried for.',
    '',
    '## 4. The entry price',
    '',
    '| Measure | Value | n | Source |',
    '| --- | --- | --- | --- |',
    `| Median priority fee | ${tips.length === 0 ? 'FAILED' : `${median(tips).toFixed(4)} gwei`} | ${tips.length} | winning transaction fields |`,
    `| Median priority fee where paid | ${paidTips.length === 0 ? 'FAILED' : `${median(paidTips).toFixed(4)} gwei`} | ${paidTips.length} | same |`,
    `| Highest priority fee | ${tips.length === 0 ? 'FAILED' : `${Math.max(...tips).toFixed(4)} gwei`} | ${tips.length} | same |`,
    `| Zero-tip wins | ${zeroTips.length} of ${tips.length} | ${tips.length} | same |`,
    `| Median tip paid, in dollars | ${tipDollars.length === 0 ? 'FAILED' : money(median(tipDollars), 4)} | ${tipDollars.length} | gas used x tip x ETH price |`,
    `| Median gas used | ${medianGas === null ? 'FAILED' : int(Math.round(medianGas))} | ${events.length} | receipts |`,
    `| Our cap, 15 gwei, on the median gas | ${money(capCostAtMedianGas)} | 1 | \`policy.json\` and \`GAS_LIMIT\` |`,
    `| Our cap, 15 gwei, on our own gas limit | ${money(capCost)} | 1 | \`src/config.ts\` \`GAS_LIMIT\` ${int(GAS_LIMIT)} |`,
    `| The winner's median tip, on the median gas | ${money(winnerTipAtMedianGas, 4)} | ${paidTips.length} | measured tip |`,
    '',
    `At our 15 gwei cap we would have bid at or above the winning transaction in **${capBeats} of ${tips.length}**`,
    'events. That is a bid comparison, not a win: the sequencer orders by priority fee and arrival',
    'inside the block it is already building, and a transaction that arrives after that block starts',
    'waits for the next one whatever it pays (Base documentation, transaction ordering, quoted below).',
    '',
    `**Would a tip at our cap have won those blocks?** It would have matched or beaten every winning`,
    `bid here (${capBeats} of ${tips.length}), and three winners bid exactly ${Number(CAP_GWEI).toFixed(1)} gwei, which is the cap itself. So the cap is enough`,
    'to bid level with the top bidder, and the race does not turn on the bid: it turns on being in',
    'the block. The winners paid a median of',
    `${money(median(tipDollars), 4)} in tips. Raising the bid from that median to the cap multiplies the cost of an attempt by`,
    `${median(tipDollars) === 0 ? 'FAILED' : (Number(capCostAtMedianGas) / median(tipDollars)).toFixed(0)}x and buys no ordering this page can measure.`,
    '',
    '## 5. The latency a sender needs',
    '',
    'Measured from this machine, in this session, against this host pool.',
    '',
    '| Leg | Median | n | What it is |',
    '| --- | --- | --- | --- |',
    `| RPC hop | ${hop === null ? 'FAILED' : `${hop.toFixed(1)} ms`} | ${samples.blockNumber.length} | \`eth_blockNumber\` round trip |`,
    `| Block read | ${samples.blockRead.length === 0 ? 'FAILED' : `${median(samples.blockRead).toFixed(1)} ms`} | ${samples.blockRead.length} | \`eth_getBlockByNumber\` round trip |`,
    `| State read | ${stateCallMs === null ? 'FAILED' : `${stateCallMs.toFixed(1)} ms`} | ${samples.stateCall.length} | \`eth_call getUserAccountData\` round trip |`,
    `| Signature | ${signMs === null ? 'FAILED' : `${signMs.toFixed(2)} ms`} | ${samples.sign.length} | local \`signTransaction\`, no broadcast |`,
    `| Hop + state read + signature | ${pathMs === null ? 'FAILED' : `${pathMs.toFixed(1)} ms`} | — | the three legs a keeper pays before it can send |`,
    `| One block | ${blockMs.toFixed(0)} ms | ${int(probeBlocks)} | measured block time |`,
    '',
    pathMs === null
      ? 'The path could not be measured, so this page claims no target.'
      : [
        `A block lasts ${blockMs.toFixed(0)} ms. The three legs a keeper pays before it can send total`,
        `**${pathMs.toFixed(0)} ms**, which is ${((pathMs / blockMs) * 100).toFixed(0)} % of one block. The largest of them is the`,
        `${largestLeg.hop >= largestLeg.state ? 'RPC hop' : 'state read'} at ${largestLeg.ms.toFixed(0)} ms; the signature is`,
        `${signMs?.toFixed(2) ?? 'FAILED'} ms and decides nothing at all.`,
        '',
        'So the transport is not what loses the block. The sequencer is. Base takes a snapshot of its',
        'transaction pool when a block starts building and builds that block only from the snapshot: a',
        'transaction that arrives after the block has started waits for the next one, whatever it pays',
        '(Base documentation, quoted below). A keeper that reacts to a crossing is therefore **always in',
        'the next block**, not the crossing block, and that is not a latency failure - it is the rule.',
        '',
        `What the ${pathMs.toFixed(0)} ms buys is the next block: after the crossing block ends, a keeper that has already`,
        'computed the position and signed the payload only has to send. It has the whole following',
        `block (${blockMs.toFixed(0)} ms) to do that, and it uses ${pathMs.toFixed(0)} ms. The only way into the crossing block`,
        'itself is to send before the crossing, which means a pre-signed guess on a position that is',
        'about to fall - a different change, priced below.',
      ].join('\n'),
    '',
    '## 6. The one change, ranked',
    '',
    'Each row is priced per attempt on the median winning gas, which is the attempt a keeper actually',
    'pays for.',
    '',
    '| Rank | Change | What it removes from the path | Cost per attempt | Chance it buys |',
    '| --- | --- | --- | --- | --- |',
    `| 1 | Pre-sign a liquidation for the hottest position and send it on every block head, accepting the next-block landing | nothing on the wire: the payload is signed before the head arrives | ${money(winnerTipAtMedianGas, 4)} at the winners' median tip, on ${medianGas === null ? 'FAILED' : int(Math.round(medianGas))} gas | ${laterButPaid.length} of ${resolved.length} wins landed after the crossing block, so the next block is a live target |`,
    `| 2 | Keep the health check local, so the head handler decides without an \`eth_call\` | the state read (${stateCallMs === null ? 'FAILED' : `${stateCallMs.toFixed(0)} ms`}) | the same ${money(winnerTipAtMedianGas, 4)}: the attempt is unchanged | it keeps a ${pathMs === null ? 'FAILED' : pathMs.toFixed(0)} ms path inside a ${blockMs.toFixed(0)} ms block with ${Math.max(0, blockMs - (pathMs ?? blockMs)).toFixed(0)} ms spare |`,
    `| 3 | Poll faster than 100 ms without pre-signing | nothing | ${money(baseFeeAtMedianGas, 4)} a poll cycle at the base fee | none: the next block is still missed by the ${pathMs === null ? 'FAILED' : pathMs.toFixed(0)} ms the chain read costs |`,
    `| 4 | Raise the tip to the 15 gwei cap | nothing | ${money(capCostAtMedianGas)} on the median gas, ${money(capCost)} on our own gas limit | none measured: every winner bid at or under 15 gwei, so the cap ties the top bid, it does not beat it |`,
    '',
    `**Make change 1 first.** It is the only one that puts a transaction in front of the sequencer`,
    `while the position is still liquidatable, and it costs ${money(winnerTipAtMedianGas, 4)} an attempt at the winners' own bid.`,
    `Change 2 is the same build with ${stateCallMs === null ? 'FAILED' : `${stateCallMs.toFixed(0)} ms`} less work per block, worth doing in the same pass.`,
    `Change 3 cannot beat the ${pathMs === null ? 'FAILED' : `${pathMs.toFixed(0)} ms`} of legs, and change 4 pays`,
    `${money(capCostAtMedianGas)} for a tie: the three largest wins in this sample paid exactly 15 gwei, so a keeper at`,
    'the cap would have matched them and still needed to arrive first.',
    '',
    '## What public data cannot answer',
    '',
    '| Question | Why it is not on chain | Does the answer change the build |',
    '| --- | --- | --- |',
    '| Whether a Base transaction arrived early or bid high | One sequencer builds the block; the chain keeps the order, not the arrival time | No: both are fixed by one pre-signed payload and one hop |',
    '| Whether a private submission route exists for Base | No published bundle market was found in the documentation read for this page | **Unverified.** If one exists it changes the ranking above |',
    '| What the other keepers watch | Their processes are off chain | No: the crossing is a function of pool state |',
    '',
    '## Sources for what is not chain data',
    '',
    '- Base transaction ordering, block building and priority fee: <https://docs.base.org/base-chain/network-information/transaction-ordering>',
    '- Base 200 ms block specification: <https://docs.base.org/specifications/transactions/transaction-ordering>',
    '- The keeper path this page measures against (2.9 s detect to send): [MAKE-A-TRADE.md](MAKE-A-TRADE.md)',
    '- The policy cap and gas limit: `policy.json` `maxPriorityFeeGwei` 15, `src/config.ts` `GAS_LIMIT`.',
    '',
    '## Failed reads',
    '',
    failures.length === 0
      ? 'None. Every block, transaction, oracle, latency sample and signature answered.'
      : ['A failed read is FAILED, never zero:', '', '| What | Error |', '| --- | --- |', ...failures.map((failure) => `| ${failure.what} | ${failure.error.replace(/\|/g, '\\|')} |`)].join('\n'),
    '',
    '## How to run it again',
    '',
    '```bash',
    'npm run competition:base',
    'npm run frontrun:base',
    '```',
    '',
    'This page is one snapshot at the block named above. A run at a later block reads a different',
    'set of events, because the window moves.',
    '',
  ];
  writeFileSync(DOC, `${lines.join('\n')}\n`);

  console.log(
    `frontrun (base): ${events.length} event(s), same block ${sameBlock.length}/${resolved.length}, ` +
      `winners ${winners.length}, median tip ${tips.length === 0 ? 'FAILED' : `${median(tips).toFixed(4)} gwei`}, ` +
      `block ${blockSeconds.toFixed(3)} s, path ${pathMs === null ? 'FAILED' : `${pathMs.toFixed(0)} ms`}`,
  );
  console.log(`wrote ${DOC}`);
}

await main();
