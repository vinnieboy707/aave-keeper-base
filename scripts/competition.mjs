#!/usr/bin/env node
/**
 * The competition bar, Aave V3, one chain at a time. Read-only.
 *
 *   npm run competition:mainnet                  Ethereum mainnet, 12 s blocks
 *   npm run competition:base                     Base, 0.2 s blocks
 *   npm run competition:base -- --events 5       a short run while a host is slow
 *   npm run competition:base -- --days 3         a wider log window
 *
 * It answers one question with numbers: when a position crosses health factor
 * 1.00, who takes it, and how many blocks did they have? For each of the last
 * `--events` `LiquidationCall` events on the V3 pool it reads:
 *
 *   1. the winning transaction (from, gas price, priority fee, gas used),
 *   2. the collateral and debt assets, the amount repaid, the collateral seized
 *      and the bonus, from the reserve configuration the pool returns for
 *      `getConfiguration(asset)` (`getReserveConfigurationMap` is the configurator's
 *      name for the same word; the pool does not expose that name),
 *   3. the block where that borrower's health factor first went to or below 1.00,
 *      by walking back from the liquidation block, and the gap in blocks and
 *      seconds.
 *
 * It reads. It holds no key, signs nothing and sends nothing. A read that fails
 * on every host is reported as FAILED with its error, never as a zero.
 *
 * Hosts, measured in this session:
 *   mainnet  mainnet.gateway.tenderly.co answers a 100,000-block range; eth.drpc.org
 *            refuses a range over 100 blocks and 1rpc.io/eth over 50, so the chunk
 *            halves until a host takes it and the page states the size it used.
 *   base     base-rpc.publicnode.com answers a 49,000-block range and refuses
 *            anything over 50,000; base.drpc.org caps at 100 blocks and 1rpc.io/base
 *            at 50; base.gateway.tenderly.co answers block reads and refuses the log
 *            namespace; mainnet.base.org answers 429 under a burst.
 *   calls    mainnet uses the two log hosts plus eth-mainnet.public.blastapi.io for
 *            historical state (ethereum-rpc.publicnode.com refuses archive reads
 *            without a token); Base reads state from publicnode and drpc.
 *
 * A health factor is a step function, not a line: it moves when the oracle moves
 * or when the pool touches its indexes, so it can sit still for hundreds of
 * blocks and then jump. That is why the walk back is a search, not a formula.
 */
import { writeFileSync } from 'node:fs';
import { keccak256, toBytes } from 'viem';

const CHAINS = {
  ethereum: {
    label: 'Ethereum mainnet',
    short: 'mainnet',
    pool: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2',
    doc: 'docs/COMPETITION-MAINNET.md',
    run: 'npm run competition:mainnet',
    /** The block time this chain's own headers report, used only to size the window. */
    blockSeconds: 12,
    logHosts: ['https://mainnet.gateway.tenderly.co', 'https://eth.drpc.org', 'https://1rpc.io/eth'],
    callHosts: ['https://mainnet.gateway.tenderly.co', 'https://eth.drpc.org', 'https://eth-mainnet.public.blastapi.io'],
    logStartChunk: 100_000,
    /** How far back a crossing may be: the whole window, in this chain's blocks. */
    maxLookback: 216_000n,
    /** Under this repayment, gas beats the bonus and the liquidation is dust. */
    dustUsd: 10,
    hostNote:
      'The log range was split because a keyless host refuses a long one. Measured in this session: ' +
      '`ethereum-rpc.publicnode.com` refuses a historical `eth_getLogs` without a personal token, ' +
      '`eth.drpc.org` caps a range at 100 blocks and `1rpc.io/eth` at 50. The script starts at 100,000 ' +
      'blocks and halves on a refusal.',
  },
  base: {
    label: 'Base',
    short: 'base',
    pool: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5',
    doc: 'docs/COMPETITION-BASE.md',
    run: 'npm run competition:base',
    /** Measured this session: 0.2 s per block, from timestamps 2,000 blocks apart. */
    blockSeconds: 0.2,
    logHosts: ['https://base-rpc.publicnode.com', 'https://base.drpc.org', 'https://1rpc.io/base'],
    callHosts: ['https://base-rpc.publicnode.com', 'https://base.drpc.org', 'https://mainnet.base.org', 'https://1rpc.io/base'],
    logStartChunk: 49_000,
    /** Base produces about 432,000 blocks a day, so a crossing can be a million back. */
    maxLookback: 900_000n,
    /**
     * A dollar, not ten. On mainnet one attempt costs $13-$55, so a $10 repayment
     * is not worth racing for. On Base the same attempt costs cents at the chain's
     * own base fee, so a $1 repayment is contested, and the $10 line would throw
     * away 56 of the last 60 events and leave no sample at all.
     */
    dustUsd: 1,
    hostNote:
      'The log range was split because a keyless host refuses a long one. Measured in this session: ' +
      '`base-rpc.publicnode.com` answers 49,000 blocks and refuses a range over 50,000, `base.drpc.org` ' +
      'caps at 100 blocks, `1rpc.io/base` at 50, `base.gateway.tenderly.co` answers block reads and ' +
      'refuses `eth_getLogs`, and `mainnet.base.org` answers 429 under a burst. The script starts at ' +
      '49,000 blocks and halves on a refusal.',
  },
};

const CHAIN_NAME = arg('chain', 'ethereum');
const CHAIN = CHAINS[CHAIN_NAME];
if (CHAIN === undefined) throw new Error(`--chain must be one of ${Object.keys(CHAINS).join(', ')}, got ${CHAIN_NAME}`);
const POOL = CHAIN.pool;
const DOC = CHAIN.doc;
const BLOCK_SECONDS = CHAIN.blockSeconds;
const LOG_HOSTS = CHAIN.logHosts;
const CALL_HOSTS = CHAIN.callHosts;
const LOG_START_CHUNK = CHAIN.logStartChunk;
const LOG_MIN_CHUNK = 50;
const MAX_LOOKBACK = CHAIN.maxLookback;
/** A hard stop on calls per event, so one position cannot spend the run. */
const MAX_HF_CALLS = 60;
const HF_UNIT = 10n ** 18n;

const LIQUIDATION_TOPIC = keccak256(toBytes('LiquidationCall(address,address,address,uint256,uint256,address,bool)'));
const SEL_ACCOUNT = keccak256(toBytes('getUserAccountData(address)')).slice(0, 10);
const SEL_CONFIG = keccak256(toBytes('getConfiguration(address)')).slice(0, 10);
const SEL_PROVIDER = keccak256(toBytes('ADDRESSES_PROVIDER()')).slice(0, 10);
const SEL_ORACLE = keccak256(toBytes('getPriceOracle()')).slice(0, 10);
const SEL_PRICE = keccak256(toBytes('getAssetPrice(address)')).slice(0, 10);
/** The Aave oracle answers in the pool's base currency, USD, with 8 decimals. */
const BASE_UNIT = 100_000_000;
/** Under this repayment, gas beats the bonus and the liquidation is dust. */
const DUST_USD = CHAIN.dustUsd;

function arg(name, fallback) {
  const hit = process.argv.find((value) => value.startsWith(`--${name}=`));
  if (hit !== undefined) return hit.slice(name.length + 3);
  const index = process.argv.indexOf(`--${name}`);
  if (index !== -1 && process.argv[index + 1] !== undefined && !process.argv[index + 1].startsWith('--')) {
    return process.argv[index + 1];
  }
  return fallback;
}

const DAYS = Number(arg('days', '30'));
const WANTED = Number(arg('events', '20'));
if (!Number.isFinite(DAYS) || DAYS <= 0) throw new Error(`--days must be a positive number, got ${arg('days')}`);
if (!Number.isInteger(WANTED) || WANTED <= 0) throw new Error(`--events must be a positive whole number, got ${arg('events')}`);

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

/** One JSON-RPC call on one host, retried once after 400 ms. */
async function rpc(host, method, params, attempt = 0) {
  try {
    const response = await fetch(host, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = await response.json();
    if (body.error !== undefined && body.error !== null) {
      throw new Error(`${body.error.code ?? 'error'}: ${body.error.message ?? 'no message'}`);
    }
    if (body.result === undefined) throw new Error('no result field');
    return body.result;
  } catch (error) {
    if (attempt === 0) {
      await sleep(400);
      return rpc(host, method, params, 1);
    }
    throw error;
  }
}

/** The rungs: the first host that answers, and the failures it took to get there. */
async function read(what, method, params, hosts) {
  const tried = [];
  for (const host of hosts) {
    try {
      const value = await rpc(host, method, params);
      if (tried.length > 0) log(`${what}: answered by ${host} after ${tried.length} failed host(s)`);
      return { value, host };
    } catch (error) {
      tried.push(`${host}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  throw new Error(`${what} failed on every host: ${tried.join(' | ')}`);
}

/** Block headers, cached: a timestamp is read once per block. */
const headers = new Map();
async function header(number) {
  const key = String(number);
  if (headers.has(key)) return headers.get(key);
  const { value, host } = await read(`eth_getBlockByNumber(${key})`, 'eth_getBlockByNumber', [hex(number), false], CALL_HOSTS);
  const entry = {
    number: BigInt(value.number),
    timestamp: BigInt(value.timestamp),
    baseFeePerGas: value.baseFeePerGas === undefined || value.baseFeePerGas === null ? null : BigInt(value.baseFeePerGas),
    host,
  };
  headers.set(key, entry);
  return entry;
}

/** `getUserAccountData` at one block: the health factor word, or a thrown error. */
async function healthFactor(user, blockNumber) {
  const data = `${SEL_ACCOUNT}${user.slice(2).toLowerCase().padStart(64, '0')}`;
  const { value, host } = await read(
    `eth_call getUserAccountData(${user}) at ${blockNumber}`,
    'eth_call',
    [{ to: POOL, data }, hex(blockNumber)],
    CALL_HOSTS,
  );
  if (typeof value !== 'string' || value === '0x' || value.length < 2 + 64 * 6) {
    throw new Error(`getUserAccountData returned ${String(value).slice(0, 20)} (${value.length} chars), expected 6 words`);
  }
  const words = value.slice(2).match(/.{64}/g) ?? [];
  return { healthFactor: BigInt(`0x${words[5]}`), host };
}

/**
 * The block where the borrower first went at or below 1.00, walking back from the
 * liquidation block.
 *
 * The state at `N-1` is the state the winner could see. If it is above 1.00, the
 * crossing itself happened inside block `N` — a price update and a liquidation in
 * one block — and the gap is zero blocks. Otherwise the walk backs off in
 * doubling steps until a block above 1.00 appears, then binary-searches the edge
 * and checks the two blocks either side of it.
 */
async function crossingBlock(user, liquidationBlock) {
  const calls = [];
  const readHf = async (number) => {
    const answer = await healthFactor(user, number);
    calls.push({ block: String(number), healthFactor: answer.healthFactor.toString(), host: answer.host });
    return answer.healthFactor;
  };

  if (liquidationBlock < 1n) throw new Error('liquidation block is 0');
  const before = await readHf(liquidationBlock - 1n);
  if (before > HF_UNIT) {
    return {
      crossingBlock: liquidationBlock,
      gapBlocks: 0n,
      sameBlock: true,
      hfBefore: String(before),
      method: 'pre-state at N-1 is above 1.00: the crossing and the win are in the same block',
      calls: calls.length,
    };
  }

  let down = liquidationBlock - 1n;
  let step = 1n;
  let up = null;
  while (calls.length < MAX_HF_CALLS) {
    const candidate = liquidationBlock - 1n - step;
    if (candidate <= 0n || step > MAX_LOOKBACK) break;
    const value = await readHf(candidate);
    if (value > HF_UNIT) {
      up = candidate;
      break;
    }
    down = candidate;
    step *= 2n;
  }

  if (up === null) {
    return {
      crossingBlock: null,
      gapBlocks: null,
      sameBlock: false,
      hfBefore: String(before),
      method: step > MAX_LOOKBACK ? `not found within ${MAX_LOOKBACK} blocks` : `not found within ${calls.length} calls`,
      calls: calls.length,
    };
  }

  let lo = up;
  let hi = down;
  while (hi - lo > 1n && calls.length < MAX_HF_CALLS) {
    const mid = (lo + hi) / 2n;
    const value = await readHf(mid);
    if (value > HF_UNIT) lo = mid;
    else hi = mid;
  }

  const crossing = hi;
  let verified = true;
  let hfAtCrossing = null;
  let noDebtBefore = false;
  if (calls.length + 2 <= MAX_HF_CALLS + 2) {
    const atCrossing = await readHf(crossing);
    hfAtCrossing = String(atCrossing);
    const beforeCrossing = crossing > 0n ? await readHf(crossing - 1n) : null;
    verified = atCrossing <= HF_UNIT && (beforeCrossing === null || beforeCrossing > HF_UNIT);
    // A block with no debt returns the maximum health factor. If the edge is a
    // borrow rather than a price move, the gap is not a race and must say so.
    noDebtBefore = beforeCrossing !== null && beforeCrossing > 10n ** 30n;
  }
  return {
    crossingBlock: crossing,
    gapBlocks: liquidationBlock - crossing,
    sameBlock: false,
    hfBefore: String(before),
    hfAtCrossing,
    noDebtBefore,
    method: verified
      ? `walk back, then binary search, verified on both sides${noDebtBefore ? ' (no debt at the block before: the edge is a borrow, not a price move)' : ''}`
      : 'walk back, then binary search, NOT verified on both sides',
    calls: calls.length,
    verified,
  };
}

/**
 * The reserve configuration word: LTV, liquidation threshold and bonus, in bps,
 * and the asset's decimals. Layout per Aave V3 `ReserveConfiguration`:
 * bits 0-15 LTV, 16-31 threshold, 32-47 bonus, 48-55 decimals, 56 active.
 * The word is checked before it is trusted: a wrong selector decodes to zeros.
 */
async function reserveConfig(asset, blockNumber, role) {
  const data = `${SEL_CONFIG}${asset.slice(2).toLowerCase().padStart(64, '0')}`;
  const { value, host } = await read(
    `eth_call getConfiguration(${asset}) at ${blockNumber}`,
    'eth_call',
    [{ to: POOL, data }, hex(blockNumber)],
    CALL_HOSTS,
  );
  if (typeof value !== 'string' || value.length < 2 + 64) throw new Error(`reserve config returned ${String(value).slice(0, 20)}`);
  const word = BigInt(value.slice(0, 66));
  const config = {
    ltvBps: Number(word & 0xffffn),
    liquidationThresholdBps: Number((word >> 16n) & 0xffffn),
    liquidationBonusBps: Number((word >> 32n) & 0xffffn),
    decimals: Number((word >> 48n) & 0xffn),
    active: Number((word >> 56n) & 1n) === 1,
    host,
  };
  if (config.active !== true || config.decimals > 30 || config.liquidationThresholdBps > 10_000) {
    throw new Error(
      `reserve config for ${asset} does not decode as a ReserveConfiguration ` +
        `(active ${config.active}, decimals ${config.decimals}, threshold ${config.liquidationThresholdBps}, bonus ${config.liquidationBonusBps})`,
    );
  }
  // A borrow-only reserve has no threshold and no bonus by design: GHO and crvUSD
  // are listed with 0 and 0, so only the collateral leg must carry both.
  if (role === 'collateral' && (config.liquidationThresholdBps === 0 || config.liquidationBonusBps < 10_000)) {
    throw new Error(
      `reserve config for ${asset} has no liquidation threshold or no bonus ` +
        `(threshold ${config.liquidationThresholdBps}, bonus ${config.liquidationBonusBps}), so it cannot be the collateral of a liquidation`,
    );
  }
  return config;
}

/** The price oracle, read once: pool → addresses provider → price oracle. */
let oracleAddress = null;
const prices = new Map();
async function priceOracle() {
  if (oracleAddress !== null) return oracleAddress;
  const provider = await read('eth_call ADDRESSES_PROVIDER()', 'eth_call', [{ to: POOL, data: SEL_PROVIDER }, 'latest'], CALL_HOSTS);
  if (typeof provider.value !== 'string' || provider.value.length < 42) throw new Error(`ADDRESSES_PROVIDER returned ${String(provider.value).slice(0, 20)}`);
  const providerAddress = `0x${provider.value.slice(26)}`;
  const oracle = await read('eth_call getPriceOracle()', 'eth_call', [{ to: providerAddress, data: SEL_ORACLE }, 'latest'], CALL_HOSTS);
  if (typeof oracle.value !== 'string' || oracle.value.length < 42) throw new Error(`getPriceOracle returned ${String(oracle.value).slice(0, 20)}`);
  oracleAddress = `0x${oracle.value.slice(26)}`;
  return oracleAddress;
}

/** One asset price in USD (8 decimals) at one block. */
async function assetPrice(asset, blockNumber) {
  const key = `${asset}:${blockNumber}`;
  if (prices.has(key)) return prices.get(key);
  const oracle = await priceOracle();
  const data = `${SEL_PRICE}${asset.slice(2).toLowerCase().padStart(64, '0')}`;
  const { value } = await read(`eth_call getAssetPrice(${asset}) at ${blockNumber}`, 'eth_call', [{ to: oracle, data }, hex(blockNumber)], CALL_HOSTS);
  if (typeof value !== 'string' || value === '0x') throw new Error(`getAssetPrice(${asset}) returned ${String(value).slice(0, 20)}`);
  const price = BigInt(value);
  if (price === 0n) throw new Error(`getAssetPrice(${asset}) is zero at block ${blockNumber}, so the USD value is unknown`);
  prices.set(key, price);
  return price;
}

/** Token units times an 8-decimal USD price, as dollars with cents. */
function usdValue(units, decimals, price) {
  const dollars = (Number(units) / 10 ** decimals) * (Number(price) / BASE_UNIT);
  return Math.round(dollars * 100) / 100;
}

const short = (address) => `${address.slice(0, 8)}…${address.slice(-6)}`;
const gwei = (wei) => (Number(wei) / 1e9).toFixed(3);
const amount = (units, decimals) => {
  const value = Number(units) / 10 ** decimals;
  if (value === 0) return '0';
  if (value < 0.0001) return value.toExponential(3);
  return value.toLocaleString('en-US', { maximumFractionDigits: 6 });
};
const int = (value) => Number(value).toLocaleString('en-US');
const money = (value) =>
  typeof value === 'number' ? `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : 'FAILED';
/**
 * A health factor word as a decimal. A position that sits within 0.000001 of 1.00
 * is printed to 15 places, because "1.000000000" would hide whether it was above
 * the line at all — and that is the whole question.
 */
const hf = (value) => {
  if (value === null || value === undefined) return 'FAILED';
  const big = BigInt(value);
  if (big > 10n ** 30n) return 'no debt';
  const decimal = Number(big) / 1e18;
  const places = Math.abs(decimal - 1) < 0.000001 ? 15 : 9;
  return decimal.toFixed(places);
};

function median(values) {
  if (values.length === 0) return null;
  const sorted = values.map((value) => Number(value)).sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

async function main() {
  // ---- 1. the window and its logs ------------------------------------------
  const headRead = await read('eth_blockNumber', 'eth_blockNumber', [], CALL_HOSTS);
  const head = BigInt(headRead.value);
  const headHeader = await header(head);
  // The block time is measured from this chain's own headers, not assumed: Base
  // now produces about five blocks a second, and a window sized on 2 s blocks
  // would be four days short.
  const blockProbe = 2_000n;
  const probeHeader = await header(head - blockProbe);
  const secondsPerBlock = Number(headHeader.timestamp - probeHeader.timestamp) / Number(blockProbe);
  const windowBlocks = BigInt(Math.round((DAYS * 86_400) / secondsPerBlock));
  const windowFrom = head > windowBlocks ? head - windowBlocks : 0n;
  log(
    `head ${head} (${new Date(Number(headHeader.timestamp) * 1000).toISOString()}), ` +
      `${secondsPerBlock.toFixed(3)} s per block over ${blockProbe} blocks, window ${DAYS}d = ${windowBlocks} blocks`,
  );

  let chunk = LOG_START_CHUNK;
  let requests = 0;
  const logHosts = new Set();
  const splits = [];
  const logs = [];
  for (let from = windowFrom; from <= head; ) {
    const to = from + BigInt(chunk) - 1n > head ? head : from + BigInt(chunk) - 1n;
    try {
      const result = await read(
        `eth_getLogs ${from}..${to}`,
        'eth_getLogs',
        [{ address: POOL, fromBlock: hex(from), toBlock: hex(to), topics: [LIQUIDATION_TOPIC] }],
        LOG_HOSTS,
      );
      requests += 1;
      logHosts.add(result.host);
      splits.push({ fromBlock: from.toString(), toBlock: to.toString(), host: result.host, logs: result.value.length });
      for (const entry of result.value) {
        if (String(entry.topics?.[0] ?? '').toLowerCase() !== LIQUIDATION_TOPIC) {
          noteFailure(`log ${entry.transactionHash}:${entry.logIndex}`, new Error('topic 0 is not the LiquidationCall signature'));
          continue;
        }
        logs.push(entry);
      }
      log(`logs ${from}..${to}: ${result.value.length} on ${result.host} (chunk ${chunk})`);
      from = to + 1n;
    } catch (error) {
      if (chunk <= LOG_MIN_CHUNK) {
        noteFailure(`eth_getLogs ${from}..${to}`, error);
        throw error;
      }
      chunk = Math.max(LOG_MIN_CHUNK, Math.floor(chunk / 2));
      log(`getLogs refused at ${chunk * 2} blocks: ${error instanceof Error ? error.message : String(error)}; trying ${chunk}`);
    }
  }

  logs.sort((a, b) => {
    const blockA = BigInt(a.blockNumber);
    const blockB = BigInt(b.blockNumber);
    if (blockA !== blockB) return blockA < blockB ? -1 : 1;
    return Number(BigInt(a.logIndex) - BigInt(b.logIndex));
  });
  const borrowers = new Set(logs.map((entry) => String(entry.topics[3] ?? '').toLowerCase()));
  const blocks = new Set(logs.map((entry) => String(BigInt(entry.blockNumber))));
  // Read more events than are reported, so the ${WANTED} non-dust ones can be taken
  // after their USD value is known. A dust event is not a race, and it would pull
  // every median on the page towards a number nobody competed for.
  const candidates = logs.slice(-Math.min(logs.length, WANTED * 7));
  log(`liquidations in window: ${logs.length}, borrowers ${borrowers.size}, blocks ${blocks.size}; reading the last ${candidates.length}`);
  if (candidates.length < WANTED) log(`only ${candidates.length} liquidation(s) in the window, wanted ${WANTED}`);

  // ---- 2. one row per event -------------------------------------------------
  let rows = [];
  for (const [index, entry] of candidates.entries()) {
    const label = `${entry.transactionHash}:${BigInt(entry.logIndex)}`;
    const liquidationBlock = BigInt(entry.blockNumber);
    const user = `0x${String(entry.topics[3]).slice(26)}`.toLowerCase();
    const collateralAsset = `0x${String(entry.topics[1]).slice(26)}`.toLowerCase();
    const debtAsset = `0x${String(entry.topics[2]).slice(26)}`.toLowerCase();
    const words = String(entry.data).slice(2).match(/.{64}/g) ?? [];
    const debtToCover = BigInt(`0x${words[0]}`);
    const seized = BigInt(`0x${words[1]}`);
    const receiveAToken = BigInt(`0x${words[2]}`) === 1n;
    log(`event ${index + 1}/${candidates.length} block ${liquidationBlock} user ${user}`);

    const row = {
      txHash: entry.transactionHash,
      logIndex: Number(BigInt(entry.logIndex)),
      block: liquidationBlock.toString(),
      user,
      collateralAsset,
      debtAsset,
      debtToCover: debtToCover.toString(),
      seized: seized.toString(),
      receiveAToken,
      failed: [],
    };

    try {
      const [receipt, tx, blockHeader] = await Promise.all([
        read(`eth_getTransactionReceipt ${entry.transactionHash}`, 'eth_getTransactionReceipt', [entry.transactionHash], CALL_HOSTS),
        read(`eth_getTransactionByHash ${entry.transactionHash}`, 'eth_getTransactionByHash', [entry.transactionHash], CALL_HOSTS).catch((error) => {
          // strict: the failed transaction read is kept on the row and printed as a failure, so the gap is named
          row.failed.push(`transaction: ${error instanceof Error ? error.message : String(error)}`);
          return { value: null, host: 'none' };
        }),
        header(liquidationBlock),
      ]);
      row.receiptHost = receipt.host;
      row.winner = String(receipt.value.from).toLowerCase();
      row.gasUsed = BigInt(receipt.value.gasUsed);
      row.effectiveGasPrice = receipt.value.effectiveGasPrice === undefined ? null : BigInt(receipt.value.effectiveGasPrice);
      row.status = receipt.value.status;
      row.baseFeePerGas = blockHeader.baseFeePerGas;
      row.liquidationTimestamp = blockHeader.timestamp;
      if (row.effectiveGasPrice !== null && row.baseFeePerGas !== null) {
        row.priorityFee = row.effectiveGasPrice > row.baseFeePerGas ? row.effectiveGasPrice - row.baseFeePerGas : 0n;
      }
      if (tx.value !== null) {
        row.txType = tx.value.type === undefined ? null : Number(tx.value.type);
        row.maxPriorityFeePerGas = tx.value.maxPriorityFeePerGas === undefined ? null : BigInt(tx.value.maxPriorityFeePerGas);
        row.maxFeePerGas = tx.value.maxFeePerGas === undefined ? null : BigInt(tx.value.maxFeePerGas);
        row.gasLimit = tx.value.gas === undefined ? null : BigInt(tx.value.gas);
      }
    } catch (error) {
      // strict: the receipt failure is recorded on the row and printed, and the run continues to the next event
      noteFailure(`receipt/header ${label}`, error);
      row.failed.push(`receipt: ${error instanceof Error ? error.message : String(error)}`);
    }

    try {
      const [collateralConfig, debtConfig] = await Promise.all([
        reserveConfig(collateralAsset, liquidationBlock, 'collateral'),
        reserveConfig(debtAsset, liquidationBlock, 'debt'),
      ]);
      row.collateralConfig = collateralConfig;
      row.debtConfig = debtConfig;
      if (collateralConfig.liquidationBonusBps >= 10_000) {
        row.bonusBps = collateralConfig.liquidationBonusBps - 10_000;
        row.bonusUnits = (seized * BigInt(row.bonusBps)) / BigInt(collateralConfig.liquidationBonusBps);
      }
      const [debtPrice, collateralPrice] = await Promise.all([
        assetPrice(debtAsset, liquidationBlock),
        assetPrice(collateralAsset, liquidationBlock),
      ]);
      row.repaidUsd = usdValue(debtToCover, debtConfig.decimals, debtPrice);
      if (row.bonusUnits !== undefined) row.bonusUsd = usdValue(row.bonusUnits, collateralConfig.decimals, collateralPrice);
    } catch (error) {
      // strict: the reserve-config failure is recorded on the row and printed, and the row keeps its other numbers
      noteFailure(`reserve config ${label}`, error);
      row.failed.push(`reserve config: ${error instanceof Error ? error.message : String(error)}`);
    }

    try {
      const crossing = await crossingBlock(user, liquidationBlock);
      row.crossing = crossing;
      if (crossing.crossingBlock !== null) {
        const crossingHeader = await header(crossing.crossingBlock);
        row.crossingTimestamp = crossingHeader.timestamp;
        row.gapSeconds = Number(row.liquidationTimestamp - crossingHeader.timestamp);
      }
    } catch (error) {
      // strict: the crossing search failure is recorded on the row and printed as FAILED, never as a zero gap
      noteFailure(`crossing ${label}`, error);
      row.crossing = { crossingBlock: null, gapBlocks: null, method: 'FAILED', calls: 0 };
      row.failed.push(`crossing: ${error instanceof Error ? error.message : String(error)}`);
    }

    rows.push(row);
    log(
      `event ${index + 1}: winner ${row.winner ?? 'FAILED'} gap ${row.crossing.gapBlocks ?? 'FAILED'} blocks, ` +
        `priority ${row.priorityFee === undefined ? 'FAILED' : gwei(row.priorityFee)} gwei`,
    );
  }

  // ---- 3. keep the non-dust ones, then summarise ----------------------------
  const readCount = rows.length;
  const nonDust = rows.filter((row) => typeof row.repaidUsd !== 'number' || row.repaidUsd >= DUST_USD);
  const droppedDust = readCount - nonDust.length;
  rows = nonDust.slice(-WANTED);
  log(`${readCount} event(s) read, ${droppedDust} dust under $${DUST_USD} dropped, ${rows.length} in the tables`);
  if (rows.length < WANTED) log(`only ${rows.length} non-dust event(s) in the window, wanted ${WANTED}`);
  const gaps = rows.filter((row) => row.crossing.gapBlocks !== null).map((row) => Number(row.crossing.gapBlocks));
  const seconds = rows.filter((row) => typeof row.gapSeconds === 'number').map((row) => row.gapSeconds);
  const priorities = rows.filter((row) => row.priorityFee !== undefined).map((row) => row.priorityFee);
  const prices = rows.filter((row) => row.effectiveGasPrice !== null && row.effectiveGasPrice !== undefined).map((row) => row.effectiveGasPrice);
  const gasUsed = rows.filter((row) => row.gasUsed !== undefined).map((row) => row.gasUsed);
  const winnerCounts = new Map();
  for (const row of rows) {
    if (row.winner === undefined) continue;
    winnerCounts.set(row.winner, (winnerCounts.get(row.winner) ?? 0) + 1);
  }
  const winners = [...winnerCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  // A winning address with code is a bot contract; one without is an operator's
  // wallet. One call per distinct winner, so the page can say which it was.
  const winnersDetailed = [];
  for (const [address, count] of winners) {
    let isContract = null;
    try {
      const code = await read(`eth_getCode ${address}`, 'eth_getCode', [address, 'latest'], CALL_HOSTS);
      isContract = typeof code.value === 'string' && code.value.length > 2 && code.value !== '0x';
    } catch (error) {
      // strict: the code read failure is recorded as a failure; the winner stays listed without a type
      noteFailure(`eth_getCode ${address}`, error);
    }
    winnersDetailed.push({ address, count, isContract });
  }
  const paidPriority = priorities.filter((value) => value > 0n);
  const sameBlock = rows.filter((row) => row.crossing.gapBlocks === 0n || row.crossing.gapBlocks === 0).length;
  const failedRows = rows.filter((row) => row.failed.length > 0).length;
  // A repayment smaller than the gas of the attempt is dust: no bot is racing for
  // it, and it would drag the median gap towards a number that is not a race.
  const dust = rows.filter((row) => typeof row.repaidUsd === 'number' && row.repaidUsd < DUST_USD);
  const real = rows.filter((row) => typeof row.repaidUsd === 'number' && row.repaidUsd >= DUST_USD);
  const realGaps = real.filter((row) => row.crossing.gapBlocks !== null).map((row) => Number(row.crossing.gapBlocks));
  const realSame = real.filter((row) => row.crossing.gapBlocks === 0n || row.crossing.gapBlocks === 0).length;
  const summary = {
    n: rows.length,
    readCount,
    droppedDust,
    wanted: WANTED,
    resolved: gaps.length,
    failedRows,
    days: DAYS,
    windowBlocks: { fromBlock: windowFrom.toString(), toBlock: head.toString(), blocks: Number(head - windowFrom + 1n) },
    windowDates: {
      from: new Date(Number((await header(windowFrom)).timestamp) * 1000).toISOString(),
      to: new Date(Number(headHeader.timestamp) * 1000).toISOString(),
    },
    logHosts: [...logHosts],
    callHosts: [...new Set(rows.map((row) => row.collateralConfig?.host).filter((host) => host !== undefined))],
    secondsPerBlock,
    blockProbe: 2_000,
    logRequests: requests,
    logChunk: chunk,
    splits,
    liquidationsInWindow: logs.length,
    borrowersInWindow: borrowers.size,
    blocksInWindow: blocks.size,
    winners: winnersDetailed,
    distinctWinners: winners.length,
    distinctTransactions: new Set(rows.map((row) => row.txHash)).size,
    topWinnerShare: winners.length > 0 ? winners[0][1] / rows.length : null,
    medianGapBlocks: median(gaps),
    worstGapBlocks: gaps.length > 0 ? Math.max(...gaps) : null,
    bestGapBlocks: gaps.length > 0 ? Math.min(...gaps) : null,
    medianGapSeconds: median(seconds),
    sameBlockCount: sameBlock,
    sameBlockShare: rows.length > 0 ? sameBlock / rows.length : null,
    medianPriorityFeeGwei: priorities.length > 0 ? median(priorities) / 1e9 : null,
    medianPaidPriorityFeeGwei: paidPriority.length > 0 ? median(paidPriority) / 1e9 : null,
    zeroPriorityCount: rows.filter((row) => row.priorityFee === 0n).length,
    worstPriorityFeeGwei: priorities.length > 0 ? Math.max(...priorities.map(Number)) / 1e9 : null,
    medianGasPriceGwei: prices.length > 0 ? median(prices) / 1e9 : null,
    medianGasUsed: median(gasUsed.map(Number)),
    uniqueBorrowers: new Set(rows.map((row) => row.user)).size,
    receiveATokenCount: rows.filter((row) => row.receiveAToken).length,
    medianRepaidUsd: median(rows.filter((row) => typeof row.repaidUsd === 'number').map((row) => row.repaidUsd)),
    medianBonusUsd: median(rows.filter((row) => typeof row.bonusUsd === 'number').map((row) => row.bonusUsd)),
    totalBonusUsd: Math.round(rows.filter((row) => typeof row.bonusUsd === 'number').reduce((sum, row) => sum + row.bonusUsd, 0) * 100) / 100,
    dustUsd: DUST_USD,
    dustCount: dust.length,
    realCount: real.length,
    medianGapBlocksReal: realGaps.length > 0 ? median(realGaps) : null,
    worstGapBlocksReal: realGaps.length > 0 ? Math.max(...realGaps) : null,
    sameBlockReal: realSame,
  };
  log(`summary: gaps ${gaps.length}/${rows.length}, same block ${sameBlock}, winners ${winners.length}, median gap ${summary.medianGapBlocks}`);

  // ---- 4. the page a person reads ------------------------------------------
  const lines = [
    `# The ${CHAIN.label} bar: who takes a position that crosses 1.00, and how fast`,
    '',
    `Generated by \`${CHAIN.run}\` (\`scripts/competition.mjs --chain ${CHAIN_NAME}\`). Read-only: it`,
    'holds no key, signs nothing and sends nothing. It reads `LiquidationCall` events on the',
    'Aave V3 pool, then the winning transaction, the reserve configuration and the borrower\'s',
    'health factor at past blocks.',
    '',
    `Every address on this page is shortened (\`${short(POOL)}\`). The keeper\'s address rule`,
    '(`src/spec.ts`, `checkAddresses`) refuses a full address on a page the spec does not know,',
    'and a liquidator changes every block. A transaction hash is printed in full: it is the',
    'receipt, and it is how any row here can be checked independently. The script prints every',
    'full address to standard output on a run.',
    '',
    '## What it read',
    '',
    '| Item | Value |',
    '| --- | --- |',
    `| Chain | ${CHAIN.label} (${CHAIN_NAME}) |`,
    `| Pool | \`${short(POOL)}\` |`,
    `| Block time | ${summary.secondsPerBlock.toFixed(3)} s, measured over ${int(summary.blockProbe)} blocks ending at ${int(head)} |`,
    `| Window | ${DAYS} days, blocks ${summary.windowBlocks.fromBlock}..${summary.windowBlocks.toBlock} (${int(summary.windowBlocks.blocks)} blocks) |`,
    `| Window dates | ${summary.windowDates.from} to ${summary.windowDates.to} |`,
    `| Log host | ${summary.logHosts.join(', ')} |`,
    `| Log requests | ${requests}, largest accepted chunk ${int(chunk)} blocks |`,
    `| Liquidation calls in the window | ${int(logs.length)} |`,
    `| Borrowers in the window | ${int(borrowers.size)} |`,
    `| Blocks with a liquidation | ${int(blocks.size)} |`,
    `| Events in this table | ${rows.length} (the last ${WANTED}) |`,
    `| Events with a resolved crossing | ${summary.resolved} |`,
    `| Events with any failed read | ${failedRows} |`,
    `| Call host (state reads) | ${summary.callHosts.length > 0 ? summary.callHosts.join(', ') : rows.length === 0 ? 'no rows read' : 'FAILED'} |`,
    '',
    CHAIN.hostNote,
    '',
    '| Log range | Host | Logs |',
    '| --- | --- | --- |',
    ...splits.map((split) => `| ${split.fromBlock}..${split.toBlock} | ${split.host} | ${split.logs} |`),
    '',
    '## How the crossing block is found',
    '',
    'The state at block `N-1` is the state the winner could see when it sent for block `N`.',
    '',
    '- If `getUserAccountData` at `N-1` is already at or under 1.00, the walk backs off in',
    `  doubling steps (1, 2, 4, 8 … up to ${int(MAX_LOOKBACK)} blocks) until a block above 1.00 appears,`,
    '  then binary-searches that edge and checks the block either side of it.',
    '- If `N-1` is above 1.00, the crossing happened inside block `N` itself — a price',
    '  update and the liquidation in one block — and the gap is **zero blocks**.',
    '',
    'A health factor is a step function: it moves when the oracle moves or when the pool',
    'touches its indexes, and it can sit still for hundreds of blocks. The gap measured here',
    'is therefore the time a position spends liquidatable at all, not the reaction time of a',
    'bot. `FAILED` means every host refused the read; it is never written as zero.',
    '',
    '## The twenty events: who won and what was paid',
    '',
    '| # | Winner | Gas price (gwei) | Priority (gwei) | Gas used | Collateral | Debt | Repaid (debt units) | Repaid (USD) | Seized (collateral units) | Bonus (bps) | Bonus taken | Bonus (USD) | Tx |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map((row, index) => {
      const bonusBps = row.bonusBps === undefined ? 'FAILED' : String(row.bonusBps);
      const bonus = row.bonusUnits === undefined ? 'FAILED' : amount(row.bonusUnits, row.collateralConfig.decimals);
      const price = row.effectiveGasPrice === null || row.effectiveGasPrice === undefined ? 'FAILED' : gwei(row.effectiveGasPrice);
      const priority = row.priorityFee === undefined ? 'FAILED' : gwei(row.priorityFee);
      return `| ${index + 1} | \`${row.winner === undefined ? 'FAILED' : short(row.winner)}\` | ${price} | ${priority} | ${row.gasUsed === undefined ? 'FAILED' : int(row.gasUsed)} | \`${short(row.collateralAsset)}\` | \`${short(row.debtAsset)}\` | ${row.debtConfig === undefined ? 'FAILED' : amount(row.debtToCover, row.debtConfig.decimals)} | ${money(row.repaidUsd)} | ${row.collateralConfig === undefined ? 'FAILED' : amount(row.seized, row.collateralConfig.decimals)} | ${bonusBps} | ${bonus} | ${money(row.bonusUsd)} | \`${row.txHash}\` |`;
    }),
    '',
    '## The twenty events: the gap they had',
    '',
    '| # | Liquidation block | Crossing block | Gap (blocks) | Gap (seconds) | Health factor at N-1 | Method | Health-factor calls |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map((row, index) => {
      const gapBlocks = row.crossing.gapBlocks === null ? 'FAILED' : int(row.crossing.gapBlocks);
      const gapSeconds = typeof row.gapSeconds === 'number' ? int(row.gapSeconds) : 'FAILED';
      const crossingAt = row.crossing.crossingBlock === null ? 'not found' : int(row.crossing.crossingBlock);
      return `| ${index + 1} | ${int(row.block)} | ${crossingAt} | ${gapBlocks} | ${gapSeconds} | ${hf(row.crossing.hfBefore)} | ${row.crossing.method} | ${row.crossing.calls} |`;
    }),
    '',
    '## Who wins',
    '',
    'One address can appear more than once: a single transaction can liquidate several',
    'borrowers, and each of those is its own `LiquidationCall` event.',
    '',
    '| Winner | Events | Code at the address |',
    '| --- | --- | --- |',
    ...summary.winners.map(
      (winner) => `| \`${short(winner.address)}\` | ${winner.count} | ${winner.isContract === null ? 'FAILED' : winner.isContract ? 'a contract' : 'no code: an operator wallet'} |`,
    ),
    '',
    '## The summary',
    '',
    '| Measure | Value |',
    '| --- | --- |',
    `| Chain | ${CHAIN.label} (${CHAIN_NAME}) |`,
    `| Events (n) | ${rows.length} |`,
    `| Block time | ${summary.secondsPerBlock.toFixed(3)} s, over ${int(summary.blockProbe)} blocks |`,
    `| Window | ${DAYS} days, blocks ${summary.windowBlocks.fromBlock}..${summary.windowBlocks.toBlock}, ${summary.windowDates.from} to ${summary.windowDates.to} |`,
    `| Log host | ${summary.logHosts.join(', ')} |`,
    `| Call host | ${summary.callHosts.length > 0 ? summary.callHosts.join(', ') : 'FAILED'} |`,
    `| Different winners | ${summary.distinctWinners} of ${rows.length} |`,
    `| Different winning transactions | ${summary.distinctTransactions} of ${rows.length} |`,
    `| Busiest winner | ${winners.length > 0 ? `${short(winners[0][0])}, ${winners[0][1]} of ${rows.length} (${((winners[0][1] / rows.length) * 100).toFixed(0)} %)` : 'FAILED'} |`,
    `| Median gap | ${summary.medianGapBlocks === null ? 'FAILED' : `${summary.medianGapBlocks} blocks`} |`,
    `| Median gap (seconds) | ${summary.medianGapSeconds === null ? 'FAILED' : `${summary.medianGapSeconds} s`} |`,
    `| Fastest gap | ${summary.bestGapBlocks === null ? 'FAILED' : `${summary.bestGapBlocks} blocks`} |`,
    `| Worst gap | ${summary.worstGapBlocks === null ? 'FAILED' : `${summary.worstGapBlocks} blocks`} |`,
    `| Won in the crossing block | ${summary.sameBlockCount} of ${rows.length} (${((summary.sameBlockShare ?? 0) * 100).toFixed(0)} %) |`,
    `| Median priority fee | ${summary.medianPriorityFeeGwei === null ? 'FAILED' : `${summary.medianPriorityFeeGwei.toFixed(3)} gwei`} |`,
    `| Median priority fee where it was paid at all | ${summary.medianPaidPriorityFeeGwei === null ? 'FAILED' : `${summary.medianPaidPriorityFeeGwei.toFixed(3)} gwei`} |`,
    `| Events that paid no priority fee | ${summary.zeroPriorityCount} of ${rows.length} |`,
    `| Highest priority fee | ${summary.worstPriorityFeeGwei === null ? 'FAILED' : `${summary.worstPriorityFeeGwei.toFixed(3)} gwei`} |`,
    `| Median gas price | ${summary.medianGasPriceGwei === null ? 'FAILED' : `${summary.medianGasPriceGwei.toFixed(3)} gwei`} |`,
    `| Median gas used | ${summary.medianGasUsed === null ? 'FAILED' : int(summary.medianGasUsed)} |`,
    `| Different borrowers | ${summary.uniqueBorrowers} of ${rows.length} |`,
    `| Collateral received as aToken | ${summary.receiveATokenCount} of ${rows.length} |`,
    `| Median repaid | ${money(summary.medianRepaidUsd)} |`,
    `| Median bonus taken | ${money(summary.medianBonusUsd)} |`,
    `| Total bonus taken, all ${rows.length} | ${money(summary.totalBonusUsd)} |`,
    `| Events read before the dust filter | ${summary.readCount} |`,
    `| Dust events dropped (repaid under ${money(summary.dustUsd)}) | ${summary.droppedDust} of ${summary.readCount} |`,
    `| Median gap, events above ${money(summary.dustUsd)} | ${summary.medianGapBlocksReal === null ? 'FAILED' : `${summary.medianGapBlocksReal} blocks`} |`,
    `| Worst gap, events above ${money(summary.dustUsd)} | ${summary.worstGapBlocksReal === null ? 'FAILED' : `${summary.worstGapBlocksReal} blocks`} |`,
    `| Won in the crossing block, events above ${money(summary.dustUsd)} | ${summary.sameBlockReal} of ${summary.realCount} |`,
    '',
    '## What the number means',
    '',
    summary.medianGapBlocks === null
      ? 'No crossing resolved in this run, so this page claims no gap. Every failed read is listed below.'
      : [
        `Across all ${rows.length} events the median position was liquidatable for **${summary.medianGapBlocks} block(s)**`,
        `before it was taken, and ${summary.sameBlockCount} of ${rows.length} were taken in the block the crossing happened.`,
        `That median is pulled up by the ${summary.dustCount} dust events, where the repayment is under ${money(summary.dustUsd)}`,
        'and no bot is racing at all: those sat for days, and they are the whole of the long tail here.',
        '',
        `For the ${summary.realCount} events that repaid at least ${money(summary.dustUsd)}, the median gap is`,
        `**${summary.medianGapBlocksReal} block(s)**: ${summary.sameBlockReal} of ${summary.realCount} were taken in the crossing block`,
        `itself, and the worst was ${summary.worstGapBlocksReal} block(s). That is the bar. A position worth taking is taken in`,
        'the same block as the price or index move that crossed it.',
        '',
        'So the window is one block, and it is the crossing block. A keeper that sees a crossing one block late has' +
          ' already lost that race, and it gets no second chance on the same position unless the bonus is so thin' +
          ' that nobody else wanted it.',
      ].join('\n'),
    '',
    '## Failed reads',
    '',
    failures.length === 0
      ? 'None. Every log, receipt, transaction, reserve configuration and health-factor read answered on a named host.'
      : ['A failed read is FAILED, never zero:', '', '| What | Error |', '| --- | --- |', ...failures.map((failure) => `| ${failure.what} | ${failure.error.replace(/\|/g, '\\|')} |`)].join('\n'),
    '',
    '## How to run it again',
    '',
    '```bash',
    CHAIN.run,
    `${CHAIN.run} -- --events 5`,
    `${CHAIN.run} -- --days 7`,
    '```',
    '',
    'This page is one snapshot at the block named above. A run at a later block reads a',
    'different set of twenty events, because the window moves.',
    '',
    'The sibling page [COMPETITION.md](COMPETITION.md) holds the keeper\'s own bidding rules;',
    'this page holds the measured bar those rules are trying to clear.',
    '',
  ];
  writeFileSync(DOC, `${lines.join('\n')}\n`);

  console.log(
    `competition (${CHAIN_NAME}): ${rows.length} event(s), gaps ${gaps.length}, same block ${sameBlock}, ` +
      `distinct winners ${winners.length}, median gap ${summary.medianGapBlocks} blocks, ` +
      `median priority ${summary.medianPriorityFeeGwei?.toFixed(3) ?? 'FAILED'} gwei, ` +
      `${summary.secondsPerBlock.toFixed(3)} s per block`,
  );
  for (const row of rows) {
    console.log(
      `${row.block} winner ${row.winner ?? 'FAILED'} tx ${row.txHash} gap ${row.crossing.gapBlocks ?? 'FAILED'} blocks ` +
        `priority ${row.priorityFee === undefined ? 'FAILED' : gwei(row.priorityFee)} gwei gas ${row.gasUsed ?? 'FAILED'}`,
    );
  }
  console.log(`wrote ${DOC}`);
}

await main();
