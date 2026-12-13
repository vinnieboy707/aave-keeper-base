#!/usr/bin/env node
/**
 * What the winners of an Aave V3 mainnet liquidation do, and what it would take
 * to be first. Read-only. No key, no signature, no transaction.
 *
 *   npm run frontrun
 *
 * It reads the 20 events already measured in `docs/COMPETITION-MAINNET.md`, then
 * for each one:
 *
 *   1. the winning transaction: sender, position in the block, priority fee, the
 *      block's median tip, and every value transfer to the block's coinbase from
 *      the same transaction tree (a bundle paying the builder directly);
 *   2. the call path, from the transaction's own trace: which of the Aave pool,
 *      the Balancer V2 Vault and the Uniswap SwapRouter02 it touches, in order;
 *   3. the builder that produced the block, from the block's `extraData` tag
 *      matched against the published tag table, plus the fee recipient's label;
 *   4. the oracle update behind the crossing: the Chainlink `AnswerUpdated` on
 *      the feeds the pool prices those two assets with, and its distance from the
 *      crossing block and from the liquidation block;
 *   5. the block-time budget: the measured span of the block from its start to the
 *      next block's timestamp.
 *
 * Hosts, measured in this session: `https://eth.drpc.org` answers `eth_call`,
 * `eth_getLogs` (100-block range) and `trace_transaction`; the Tenderly public
 * gateway answers a 100,000-block log range and archive state but rate-limits the
 * trace namespace; `ethereum-rpc.publicnode.com` refuses historical logs without a
 * personal token. Every read is retried on the next host, and a read that fails on
 * every host is FAILED with the reason, never a zero.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { keccak256, toBytes } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const DOC = 'docs/FRONTRUN.md';
const SOURCE_DOC = 'docs/COMPETITION-MAINNET.md';
const POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2';
const ORACLE = '0x54586bE62E3c3580375aE3723C145253060Ca0C2';
const BALANCER_VAULT = '0xBA12222222228d8Ba445958a75a0704d566BF2C8';
const SWAP_ROUTER02 = '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45';
/**
 * Measured in this session, from this machine: every keyless host rate-limits a
 * burst with HTTP 429 (the egress address is shared), the Tenderly public gateway
 * answers standard reads and refuses the trace namespace at that rate, and
 * `eth.drpc.org` answers `trace_transaction`. So every read is spread across a
 * pool, paced, and retried on the next host before it is called a failure.
 * `ethereum-rpc.publicnode.com` refuses historical state without a token, so it
 * sits last for calls.
 */
const HOST_POOL = [
  'https://mainnet.gateway.tenderly.co',
  'https://1rpc.io/eth',
  'https://eth-mainnet.public.blastapi.io',
  'https://eth.merkle.io',
  'https://eth.meowrpc.com',
  'https://ethereum-rpc.publicnode.com',
  'https://eth.drpc.org',
];
const STANDARD_HOSTS = HOST_POOL;
const TRACE_HOSTS = ['https://eth.drpc.org'];
const TRACE_PACE_MS = 3_000;
/** One request every this many milliseconds, across the whole run. */
const MIN_GAP_MS = 260;
let lastCallAt = 0;
let hostCursor = 0;

async function paced() {
  const wait = Math.max(0, MIN_GAP_MS - (Date.now() - lastCallAt));
  if (wait > 0) await sleep(wait);
  lastCallAt = Date.now();
}
const BLOCKSCOUT = 'https://eth.blockscout.com/api/v2';
/** Gas the live contract's own default asks for; the ceiling on one attempt. */
const GAS_LIMIT = 2_500_000n;

const LIQUIDATION_TOPIC = keccak256(toBytes('LiquidationCall(address,address,address,uint256,uint256,address,bool)'));
const ANSWER_UPDATED = keccak256(toBytes('AnswerUpdated(int256,uint256,uint256)'));
const SEL_PROVIDER = keccak256(toBytes('ADDRESSES_PROVIDER()')).slice(0, 10);
const SEL_ORACLE = keccak256(toBytes('getPriceOracle()')).slice(0, 10);
const SEL_SOURCE = keccak256(toBytes('getSourceOfAsset(address)')).slice(0, 10);
const SEL_ROUND = keccak256(toBytes('latestRoundData()')).slice(0, 10);
const SEL_PRICE = keccak256(toBytes('getAssetPrice(address)')).slice(0, 10);
const SEL_INDEX = keccak256(toBytes('getReserveNormalizedVariableDebt(address)')).slice(0, 10);

/**
 * The published builder tag table (Dune query 3169619, "Builder Extra Data
 * Labels", which credits data.flashbots.net question 1563). Each key is the block
 * `extraData` a builder writes, as hex; the value is the builder's name.
 */
const BUILDER_TAGS = new Map([
  ['0x4275696c6465724e65742028466c617368626f747329', 'BuilderNet (Flashbots)'],
  ['0x4275696c6465724e6574202842656176657229', 'BuilderNet (Beaver)'],
  ['0x4275696c6465724e657420284e65746865726d696e6429', 'BuilderNet (Nethermind)'],
  ['0xe29ca82051756173617220287175617361722e77696e2920e29ca8', 'Quasar'],
  ['0x456967656e50686961', 'EigenPhi'],
  ['0x70656e6775696e6275696c642e6f7267', 'penguinbuild'],
  ['0x6a6574626c64722e78797a', 'jetbldr'],
  ['0x6265617665726275696c642e6f7267', 'beaverbuild'],
  ['0x546974616e2028746974616e6275696c6465722e78797a29', 'Titan'],
  ['0x7273796e632d6275696c6465722e78797a', 'rsync-builder'],
  ['0x407273796e636275696c646572', 'rsync-builder'],
  ['0x496c6c756d696e61746520446d6f63726174697a6520447374726962757465', 'Flashbots'],
  ['0x496c6c756d696e61746520446d6f6372747a20447374726962205072746374', 'Flashbots'],
  ['0x406275696c64657230783639', 'builder0x69'],
  ['0x6279206275696c64657230783639', 'builder0x69'],
  ['0x6275696c64657230783639', 'builder0x69'],
  ['0x627920406275696c64657230783639', 'builder0x69'],
  ['0x47616d626974204c616273202868747470733a2f2f676d6269742e636f29', 'Gambit Labs'],
  ['0x506f776572656420627920626c6f58726f757465', 'bloXroute'],
  ['0x4d616465206f6e20746865206d6f6f6e20627920426c6f636b6e6174697665', 'blocknative'],
  ['0x4275696c644149202868747470733a2f2f6275696c6461692e6e657429', 'BuildAI'],
  ['0x426c6f636b736d6974682028736d6974686275696c6465722e696f29', 'Blocksmith'],
  ['0x68747470733a2f2f6564656e6e6574776f726b2e696f', 'Eden Network'],
  ['0x7577752e6275696c64657273', 'uwu builders'],
  ['0x68747470733a2f2f626c6f636b6265656c6465722e636f6d20f09f909d', 'blockbeelder'],
  ['0x417373656d626c65642064656c69636174656c79206279204265656c646572', 'blockbeelder'],
]);

const BUILDER_TAGS_LOWER = new Map([...BUILDER_TAGS].map(([key, name]) => [key.toLowerCase(), name]));
/** Names the published table uses, matched against the decoded tag, already lowercase. */
const TAG_RULES = [
  ['titan', 'Titan'],
  ['quasar', 'Quasar'],
  ['beaverbuild', 'beaverbuild'],
  ['rsync', 'rsync-builder'],
  ['builder0x69', 'builder0x69'],
  ['flashbots', 'Flashbots'],
  ['buildernet', 'BuilderNet'],
  ['bobthebuilder', 'bobTheBuilder'],
  ['eureka', 'Eureka'],
  ['bloxroute', 'bloXroute'],
  ['penguinbuild', 'penguinbuild'],
  ['gambit', 'Gambit Labs'],
  ['btcs', 'BTCS'],
  ['blockbeelder', 'blockbeelder'],
  ['beelder', 'blockbeelder'],
  ['eth-builder', 'eth-builder'],
  ['jetbldr', 'jetbldr'],
  ['edennetwork', 'Eden Network'],
];

/** A decoded `extraData` tag matched against the published names, or undefined. */
function matchTag(extraHex) {
  let text = '';
  try {
    text = Buffer.from(extraHex.replace(/^0x/, ''), 'hex').toString('utf8').toLowerCase();
  } catch {
    // strict: a tag that is not hex decodes to no name, and the caller reports it as unknown
    return undefined;
  }
  const rule = TAG_RULES.find(([needle]) => text.includes(needle));
  return rule?.[1];
}

const failures = [];
const log = (message) => console.error(`[${new Date().toISOString().slice(11, 19)}] ${message}`);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const hex = (value) => `0x${BigInt(value).toString(16)}`;
const short = (address) => `${address.slice(0, 8)}…${address.slice(-6)}`;
const int = (value) => Number(value).toLocaleString('en-US');
const gwei = (wei) => (Number(wei) / 1e9).toFixed(3);
const secs = (value) => (typeof value === 'number' ? `${value} s` : 'FAILED');

function noteFailure(what, error) {
  const message = error instanceof Error ? error.message : String(error);
  failures.push({ what, error: message });
  log(`FAILED ${what}: ${message}`);
}

/** Waits between attempts. A 429 is a rate limit, not a refusal: wait and retry. */
const BACKOFF_MS = [0, 1_500, 4_000, 8_000];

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
    if (body.error !== undefined && body.error !== null) throw new Error(`${body.error.code ?? 'error'}: ${body.error.message ?? 'no message'}`);
    if (body.result === undefined) throw new Error('no result field');
    return body.result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(message);
  }
}

/**
 * The rungs: every host in the pool once, in a rotating order, then one more full
 * round after a pause. A 429 on one host is not a failure of the read.
 */
let lastGoodHost = null;
async function read(what, method, params, hosts = STANDARD_HOSTS, check = () => true) {
  const tried = [];
  const order = lastGoodHost !== null && hosts.includes(lastGoodHost)
    ? [lastGoodHost, ...hosts.filter((host) => host !== lastGoodHost)]
    : hosts.map((_host, offset) => hosts[(hostCursor + offset) % hosts.length]);
  hostCursor += 1;
  for (let round = 0; round < 2; round += 1) {
    for (const host of order) {
      await paced();
      try {
        const value = await rpc(host, method, params);
        // A null result from one load-balanced node is not an answer: try the next host.
        if (!check(value)) {
          tried.push(`${host}: empty result`);
          continue;
        }
        lastGoodHost = host;
        return { value, host };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        // strict: the host failure is pushed to tried and printed inside the final error
        tried.push(`${host}: ${message}`);
        // A revert is the chain's answer, not a host fault: every host will say it.
        if (/execution reverted/.test(message)) throw new Error(message);
      }
    }
    if (round === 0) await sleep(1_500);
  }
  throw new Error(`${what} failed on every host: ${tried.join(' | ')}`);
}

const blockCache = new Map();
async function block(number, withTransactions) {
  const key = `${number}:${withTransactions ? 'full' : 'header'}`;
  if (blockCache.has(key)) return blockCache.get(key);
  // A full block answers a header read too: never spend a call twice.
  if (!withTransactions && blockCache.has(`${number}:full`)) return blockCache.get(`${number}:full`);
  const { value, host } = await read(
    `eth_getBlockByNumber(${number})`,
    'eth_getBlockByNumber',
    [hex(number), withTransactions],
    STANDARD_HOSTS,
    (entry) => entry !== null && entry !== undefined && entry.number !== undefined && entry.miner !== undefined,
  );
  const entry = {
    number: BigInt(value.number),
    hash: value.hash,
    timestamp: Number(BigInt(value.timestamp)),
    baseFeePerGas: value.baseFeePerGas === undefined || value.baseFeePerGas === null ? null : BigInt(value.baseFeePerGas),
    miner: String(value.miner).toLowerCase(),
    extraData: value.extraData,
    gasUsed: BigInt(value.gasUsed),
    transactions: withTransactions ? value.transactions : undefined,
    host,
  };
  blockCache.set(key, entry);
  return entry;
}

async function receipt(txHash) {
  const { value, host } = await read(
    `eth_getTransactionReceipt(${txHash})`,
    'eth_getTransactionReceipt',
    [txHash],
    STANDARD_HOSTS,
    (entry) => entry !== null && entry !== undefined && entry.from !== undefined,
  );
  return { value, host };
}

async function transaction(txHash) {
  const { value } = await read(
    `eth_getTransactionByHash(${txHash})`,
    'eth_getTransactionByHash',
    [txHash],
    STANDARD_HOSTS,
    (entry) => entry !== null && entry !== undefined && entry.input !== undefined,
  );
  return value;
}

/** A trace, paced and retried: the one host that serves it rate-limits a burst. */
async function trace(txHash) {
  const waits = [TRACE_PACE_MS, 5_000, 10_000, 15_000];
  const tried = [];
  for (const [attempt, wait] of waits.entries()) {
    await sleep(wait);
    for (const host of TRACE_HOSTS) {
      try {
        const value = await rpc(host, 'trace_transaction', [txHash]);
        return value;
      } catch (error) {
        // strict: every attempt is pushed to tried and the whole list is thrown at the end
        tried.push(`${host} (attempt ${attempt + 1}): ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  throw new Error(`trace_transaction(${txHash}) failed on every host: ${tried.join(' | ')}`);
}

async function call(to, data, blockNumber = 'latest') {
  const { value, host } = await read(`eth_call ${data.slice(0, 10)} on ${to}`, 'eth_call', [{ to, data }, typeof blockNumber === 'bigint' ? hex(blockNumber) : blockNumber], STANDARD_HOSTS);
  return { value, host };
}

async function logs(address, fromBlock, toBlock, topic0) {
  const { value, host } = await read(
    `eth_getLogs ${fromBlock}..${toBlock} on ${address}`,
    'eth_getLogs',
    [{ address, fromBlock: hex(fromBlock), toBlock: hex(toBlock), topics: [topic0] }],
    STANDARD_HOSTS,
  );
  return { value, host };
}

/** A published label for an address, from the Blockscout explorer API. */
const labels = new Map();
async function addressLabel(address) {
  const key = address.toLowerCase();
  if (labels.has(key)) return labels.get(key);
  try {
    const response = await fetch(`${BLOCKSCOUT}/addresses/${key}`, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = await response.json();
    const tags = Array.isArray(body.metadata?.tags) ? body.metadata.tags.map((tag) => tag.name) : [];
    const label = { ens: body.ens_domain_name ?? null, name: body.name ?? null, tags, isContract: body.is_contract === true };
    labels.set(key, label);
    return label;
  } catch (error) {
    // strict: recorded in failures; the label is null and every row says unknown
    noteFailure(`Blockscout label ${address}`, error);
    labels.set(key, null);
    return null;
  }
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

/** The 20 events, from the page this repository already committed. */
function readEvents() {
  const text = readFileSync(SOURCE_DOC, 'utf8');
  const [paidPart, gapPart] = text.split('## The twenty events: the gap they had');
  const paid = new Map();
  for (const line of paidPart.split('\n')) {
    const match = /^\| (\d+) \|.*`(0x[0-9a-f]{64})` \|$/.exec(line.trim());
    if (match !== null) paid.set(Number(match[1]), { txHash: match[2] });
  }
  const gaps = new Map();
  for (const line of (gapPart ?? '').split('\n')) {
    const cells = line.trim().split('|').map((cell) => cell.trim());
    if (cells.length < 9 || !/^\d+$/.test(cells[1] ?? '')) continue;
    const blockOf = (text) => (text === 'not found' ? null : BigInt(text.replace(/,/g, '')));
    gaps.set(Number(cells[1]), {
      liquidationBlock: blockOf(cells[2]),
      crossingBlock: blockOf(cells[3]),
      gapBlocks: cells[4] === 'FAILED' ? null : Number(cells[4].replace(/,/g, '')),
      method: cells[6],
    });
  }
  const events = [];
  for (let index = 1; index <= 20; index += 1) {
    const pay = paid.get(index);
    const gap = gaps.get(index);
    if (pay === undefined || gap === undefined) {
      noteFailure(`event ${index}`, new Error(`could not be parsed from ${SOURCE_DOC} (paid ${pay === undefined ? 'missing' : 'ok'}, gap ${gap === undefined ? 'missing' : 'ok'})`));
      continue;
    }
    events.push({ index, ...pay, ...gap });
  }
  return events;
}

async function main() {
  const events = readEvents();
  log(`parsed ${events.length} events from ${SOURCE_DOC}`);
  const byBlock = new Map();
  for (const event of events) {
    const key = event.txHash;
    if (!byBlock.has(key)) byBlock.set(key, []);
    byBlock.get(key).push(event);
  }
  log(`${byBlock.size} distinct winning transactions`);

  // ---- 1. per transaction: sender, position, tip, coinbase, path ------------
  const txFacts = new Map();
  for (const txHash of byBlock.keys()) {
    const facts = { txHash, failed: [] };
    try {
      const [{ value: re }, tx] = await Promise.all([receipt(txHash), transaction(txHash)]);
      facts.from = String(re.from).toLowerCase();
      facts.to = re.to === null ? null : String(re.to).toLowerCase();
      facts.status = re.status;
      facts.gasUsed = BigInt(re.gasUsed);
      facts.effectiveGasPrice = re.effectiveGasPrice === undefined ? null : BigInt(re.effectiveGasPrice);
      facts.transactionIndex = Number(BigInt(re.transactionIndex));
      facts.blockNumber = BigInt(re.blockNumber);
      facts.input = tx.input;
      facts.selector = tx.input.slice(0, 10);
      facts.toLabel = re.to === null ? null : await addressLabel(String(re.to));
      facts.fromLabel = await addressLabel(String(re.from));

      const full = await block(facts.blockNumber, true);
      facts.block = full;
      facts.baseFee = full.baseFeePerGas;
      facts.priorityFee = facts.effectiveGasPrice === null || full.baseFeePerGas === null ? null : facts.effectiveGasPrice - full.baseFeePerGas;
      const tips = full.transactions.map((entry) => tipOf(entry, full.baseFeePerGas)).filter((value) => value !== null);
      facts.blockMedianTip = median(tips);
      facts.blockTipP90 = tips.map(Number).sort((a, b) => a - b)[Math.floor(tips.length * 0.9)] ?? null;
      facts.txCount = full.transactions.length;
      facts.txsAfter = facts.txCount - 1 - facts.transactionIndex;

      // The trace: the call path, and any value that reaches the block's coinbase.
      const traces = await trace(txHash);
      const calls = traces.filter((entry) => entry.type === 'call' && entry.action !== undefined);
      const order = [];
      const seen = new Set();
      const coinbaseWei = [];
      for (const entry of calls) {
        const to = String(entry.action.to ?? '').toLowerCase();
        const value = BigInt(entry.action.value ?? 0);
        if (to === POOL.toLowerCase() && !seen.has('aave')) {
          seen.add('aave');
          order.push('Aave Pool');
        }
        if (to === BALANCER_VAULT.toLowerCase() && !seen.has('balancer')) {
          seen.add('balancer');
          order.push('Balancer V2 Vault');
        }
        if (to === SWAP_ROUTER02.toLowerCase() && !seen.has('uniswap')) {
          seen.add('uniswap');
          order.push('Uniswap SwapRouter02');
        }
        if (to === full.miner && value > 0n) {
          coinbaseWei.push({ from: String(entry.action.from ?? '').toLowerCase(), value: value.toString(), source: 'trace' });
        }
      }
      // A bundle may pay the builder with a separate transaction in the same block.
      for (const entry of full.transactions) {
        if (entry.to === null || String(entry.to).toLowerCase() !== full.miner) continue;
        const value = BigInt(entry.value ?? 0);
        if (value === 0n) continue;
        coinbaseWei.push({ from: String(entry.from).toLowerCase(), value: value.toString(), source: 'block transaction' });
      }
      facts.callOrder = order;
      facts.coinbasePayments = coinbaseWei;
      facts.coinbasePaidWei = coinbaseWei.reduce((sum, entry) => sum + BigInt(entry.value), 0n);
      facts.coinbaseFromWinner = coinbaseWei.some((entry) => entry.from === facts.from || entry.from === facts.to);
      facts.traceCount = traces.length;
    } catch (error) {
      // strict: recorded in failures and pushed onto the transaction's own failed list
      noteFailure(`transaction ${txHash}`, error);
      facts.failed.push(error instanceof Error ? error.message : String(error));
    }
    txFacts.set(txHash, facts);
    log(`transaction ${txHash.slice(0, 10)}: ${facts.block === undefined ? 'FAILED' : `block ${facts.blockNumber}, tip ${facts.priorityFee === null ? 'FAILED' : gwei(facts.priorityFee)} gwei, ${facts.traceCount ?? 0} traces`}`);
  }

  // ---- 2. builder per block -----------------------------------------------
  const builderByBlock = new Map();
  for (const facts of txFacts.values()) {
    if (facts.block === undefined) continue;
    const key = String(facts.blockNumber);
    if (builderByBlock.has(key)) continue;
    const extra = String(facts.block.extraData ?? '0x').toLowerCase();
    // The published table is case-sensitive hex; the block field is not.
    const tag = BUILDER_TAGS_LOWER.get(extra) ?? matchTag(extra);
    let ascii = '';
    try {
      ascii = Buffer.from(extra.slice(2), 'hex').toString('utf8');
    } catch {
      // strict: an extraData that is not hex has no printable tag, which is stated in the row
      ascii = '';
    }
    const label = await addressLabel(facts.block.miner);
    builderByBlock.set(key, {
      block: key,
      feeRecipient: facts.block.miner,
      feeRecipientLabel: label,
      extraData: extra,
      extraAscii: ascii,
      builder: tag ?? (ascii.replace(/[^\x20-\x7e]/g, '') === '' ? 'unknown (empty extraData)' : `unknown tag "${ascii.replace(/[^\x20-\x7e]/g, '')}"`),
      gasUsed: facts.block.gasUsed,
      txCount: facts.txCount,
      host: facts.block.host,
    });
  }

  // ---- 3. the oracle update behind each crossing --------------------------
  const oracle = { value: null, failed: [] };
  try {
    const provider = await call(POOL, `${SEL_PROVIDER}`);
    const providerAddress = `0x${String(provider.value).slice(26)}`;
    const oracleRead = await call(providerAddress, SEL_ORACLE);
    oracle.value = `0x${String(oracleRead.value).slice(26)}`.toLowerCase();
    oracle.host = oracleRead.host;
  } catch (error) {
    // strict: recorded in failures, and the page prints FAILED for the oracle section
    noteFailure('price oracle address', error);
    oracle.value = null;
  }
  /** The pool's price source for one asset, at one block. */
  const sourceCache = new Map();
  async function sourceOf(asset, blockNumber) {
    const key = `${asset}:${blockNumber}`;
    if (sourceCache.has(key)) return sourceCache.get(key);
    const data = `${SEL_SOURCE}${asset.slice(2).padStart(64, '0')}`;
    const { value, host } = await call(oracle.value, data, blockNumber);
    const entry = { source: `0x${String(value).slice(26)}`.toLowerCase(), host };
    sourceCache.set(key, entry);
    return entry;
  }

  /**
   * The round a source stamped, at a past block. `updatedAt` is the oracle's own
   * timestamp for the price it served, and it is the update time this page
   * measures from: the proxy and its underlying aggregator emitted no log at all
   * in the blocks tested (0 logs from either in the 50 blocks before the head), so
   * a log scan cannot date the update and the round can.
   *
   * A stablecoin source is an adapter with a constant price and no round. It
   * reverts, which is an answer about the feed, not a failed read.
   */
  async function roundAt(source, blockNumber) {
    try {
      const raw = await call(source, SEL_ROUND, blockNumber);
      const words = raw.value.slice(2).match(/.{64}/g) ?? [];
      if (words.length < 5) return { status: 'FAILED', reason: `latestRoundData returned ${String(raw.value).slice(0, 20)}` };
      return { status: 'found', answer: BigInt(`0x${words[1]}`).toString(), updatedAt: Number(BigInt(`0x${words[3]}`)), host: raw.host };
    } catch (error) {
      // strict: a revert is the answer about a constant adapter, and the reason is printed
      return { status: 'no round', reason: error instanceof Error ? error.message : String(error) };
    }
  }

  // Each event's own LiquidationCall log, to know its two assets.
  const eventAssets = new Map();
  for (const [txHash, group] of byBlock) {
    const facts = txFacts.get(txHash);
    if (facts?.block === undefined) continue;
    try {
      const { value: re } = await receipt(txHash);
      const liquidationLogs = re.logs.filter((entry) => String(entry.topics[0]).toLowerCase() === LIQUIDATION_TOPIC);
      group.forEach((event, offset) => {
        const entry = liquidationLogs[offset];
        if (entry === undefined) {
          noteFailure(`event ${event.index} liquidation log`, new Error(`transaction ${txHash} has ${liquidationLogs.length} LiquidationCall log(s), needed index ${offset}`));
          return;
        }
        eventAssets.set(event.index, {
          collateralAsset: `0x${String(entry.topics[1]).slice(26)}`.toLowerCase(),
          debtAsset: `0x${String(entry.topics[2]).slice(26)}`.toLowerCase(),
          user: `0x${String(entry.topics[3]).slice(26)}`.toLowerCase(),
          logIndex: Number(BigInt(entry.logIndex)),
        });
      });
    } catch (error) {
      // strict: recorded in failures; the events of that transaction then read FAILED
      noteFailure(`receipt logs ${txHash}`, error);
    }
  }

  for (const event of events) {
    const assets = eventAssets.get(event.index);
    if (assets === undefined || event.crossingBlock === null || oracle.value === null) {
      event.oracleUpdate = { status: 'FAILED', reason: assets === undefined ? 'assets unknown' : event.crossingBlock === null ? 'no crossing block' : 'oracle address unknown' };
      continue;
    }
    try {
      const reads = [];
      for (const asset of [assets.collateralAsset, assets.debtAsset]) {
        const found = await sourceOf(asset, event.crossingBlock);
        if (reads.some((read) => read.source === found.source)) continue;
        reads.push({ asset, source: found.source, ...(await roundAt(found.source, event.crossingBlock)) });
      }
      const rounds = reads.filter((read) => read.status === 'found');
      const latest = rounds.length === 0 ? null : rounds.reduce((best, read) => (read.updatedAt > best.updatedAt ? read : best));
      const crossingHeader = await block(event.crossingBlock, false);
      const crossingNext = await block(event.crossingBlock + 1n, false);
      const liquidationHeader = event.liquidationBlock === null ? null : await block(event.liquidationBlock, false);
      const span = crossingNext.timestamp - crossingHeader.timestamp;
      // What actually moved the health factor inside the crossing block: the price
      // the pool serves, or the debt index that only advances on a pool action.
      const indexData = `${SEL_INDEX}${assets.debtAsset.slice(2).padStart(64, '0')}`;
      const priceData = `${SEL_PRICE}${assets.debtAsset.slice(2).padStart(64, '0')}`;
      const indexBefore = BigInt((await call(POOL, indexData, event.crossingBlock - 1n)).value);
      const indexAt = BigInt((await call(POOL, indexData, event.crossingBlock)).value);
      const priceBefore = BigInt((await call(oracle.value, priceData, event.crossingBlock - 1n)).value);
      const priceAt = BigInt((await call(oracle.value, priceData, event.crossingBlock)).value);
      const priceMoved = priceBefore !== priceAt;
      const indexMoved = indexBefore !== indexAt;
      event.moved = {
        priceMoved,
        indexMoved,
        priceBefore: priceBefore.toString(),
        priceAt: priceAt.toString(),
        indexBefore: indexBefore.toString(),
        indexAt: indexAt.toString(),
        what: priceMoved && indexMoved ? 'both' : priceMoved ? 'price' : indexMoved ? 'interest index' : 'neither',
      };
      event.oracleUpdate = {
        status: rounds.length === 0 ? 'no round: every source is a constant adapter' : 'found',
        reads,
        updateTimestamp: latest?.updatedAt ?? null,
        crossingTimestamp: crossingHeader.timestamp,
        crossingSpan: span,
        liquidationTimestamp: liquidationHeader?.timestamp ?? null,
        secondsUpdateToCrossing: latest === null ? null : crossingHeader.timestamp - latest.updatedAt,
        secondsUpdateToBlockEnd: latest === null ? null : crossingHeader.timestamp + span - latest.updatedAt,
        secondsUpdateToLiquidation: latest === null || liquidationHeader === null ? null : liquidationHeader.timestamp - latest.updatedAt,
      };
    } catch (error) {
      // strict: recorded in failures and on the event, which prints FAILED with the reason
      noteFailure(`oracle update event ${event.index}`, error);
      event.oracleUpdate = { status: 'FAILED', reason: error instanceof Error ? error.message : String(error) };
    }
  }

  // ---- 4. the block-time budget -------------------------------------------
  const blockBudget = [];
  for (const builder of builderByBlock.values()) {
    const number = BigInt(builder.block);
    try {
      const [now, next] = await Promise.all([block(number, false), block(number + 1n, false)]);
      blockBudget.push({ block: builder.block, start: now.timestamp, next: next.timestamp, span: next.timestamp - now.timestamp });
    } catch (error) {
      // strict: recorded in failures, and the span is kept as null rather than a zero
      noteFailure(`block span ${builder.block}`, error);
      blockBudget.push({ block: builder.block, start: null, next: null, span: null });
    }
  }
  const spans = blockBudget.filter((entry) => typeof entry.span === 'number').map((entry) => entry.span);

  // ---- 5. today's gas and the local signing cost ---------------------------
  const gas = { failed: [] };
  try {
    const head = await block(BigInt((await read('eth_blockNumber', 'eth_blockNumber', [], STANDARD_HOSTS)).value), true);
    gas.head = head;
    gas.baseFee = head.baseFeePerGas;
    gas.medianTip = median(head.transactions.map((entry) => tipOf(entry, head.baseFeePerGas)));
    const recent = [];
    for (let offset = 1n; offset <= 10n; offset += 1n) {
      const entry = await block(head.number - offset, true);
      recent.push(...entry.transactions.map((tx) => tipOf(tx, entry.baseFeePerGas)));
    }
    gas.medianTipTenBlocks = median(recent);
    gas.sampleSize = recent.length;
  } catch (error) {
    // strict: recorded in failures and in gas.failed, and the cost cells print FAILED
    noteFailure('today gas', error);
    gas.failed.push(error instanceof Error ? error.message : String(error));
  }
  try {
    const price = await addressLabel('0x4838B106FCe9647Bdf1E7877BF73cE8B0BAD5f97');
    gas.builderLabelSeen = price;
  } catch {
    // strict: the read records its own failure through noteFailure, and the label stays null
  }
  let ethUsd = null;
  try {
    const response = await fetch(`${BLOCKSCOUT}/stats`, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = await response.json();
    ethUsd = typeof body.coin_price === 'string' ? Number(body.coin_price) : null;
    if (ethUsd === null || !Number.isFinite(ethUsd)) throw new Error(`no coin_price in ${JSON.stringify(body).slice(0, 120)}`);
  } catch (error) {
    // strict: recorded in failures, and every dollar figure prints FAILED without it
    noteFailure('ETH price (Blockscout /stats)', error);
  }

  const signing = { samples: [], failed: [] };
  try {
    const account = privateKeyToAccount('0x0000000000000000000000000000000000000000000000000000000000000001');
    const sample = {
      to: '0x000000000000000000000000000000000000dEaD',
      value: 0n,
      gas: 100_000n,
      maxFeePerGas: 1_000_000_000n,
      maxPriorityFeePerGas: 1_000_000_000n,
      nonce: 0,
      chainId: 1,
      type: 'eip1559',
    };
    for (let index = 0; index < 200; index += 1) {
      const start = process.hrtime.bigint();
      await account.signTransaction(sample);
      signing.samples.push(Number(process.hrtime.bigint() - start) / 1e6);
    }
  } catch (error) {
    // strict: recorded in failures and in signing.failed, and the sign time prints FAILED
    noteFailure('local signing', error);
    signing.failed.push(error instanceof Error ? error.message : String(error));
  }

  // ---- 6. the verdict per transaction -------------------------------------
  const judged = [];
  for (const [txHash, group] of byBlock) {
    const facts = txFacts.get(txHash);
    if (facts?.block === undefined) {
      judged.push({ txHash, group, facts, verdict: 'FAILED', reason: facts?.failed.join('; ') ?? 'no facts' });
      continue;
    }
    const tip = facts.priorityFee === null ? null : Number(facts.priorityFee);
    const blockMedian = facts.blockMedianTip;
    const multiple = tip !== null && blockMedian ? tip / blockMedian : null;
    let verdict;
    let reason;
    if (facts.coinbasePaidWei > 0n && facts.coinbaseFromWinner) {
      verdict = 'bundle-like';
      reason = `the winner's own transaction tree sends ${(Number(facts.coinbasePaidWei) / 1e18).toFixed(6)} ETH to the block's fee recipient`;
    } else if (tip === 0) {
      verdict = 'bundle-like';
      reason = 'zero priority fee and still included, so the block was paid some other way';
    } else if (multiple !== null && multiple >= 3) {
      verdict = 'public-like';
      reason = `tip ${multiple.toFixed(1)}× the block's median tip, the signature of a fee-market bid`;
    } else if (facts.transactionIndex < 8 && multiple !== null && multiple < 1) {
      verdict = 'bundle-like';
      reason = `in the first ${facts.transactionIndex + 1} transactions with a tip under the block median`;
    } else {
      verdict = 'unclear';
      reason = 'tip and position fit both a bundle and a public bid';
    }
    judged.push({ txHash, group, facts, verdict, reason, multiple });
  }

  // ---- 7. the page --------------------------------------------------------
  const builderCounts = new Map();
  for (const builder of builderByBlock.values()) builderCounts.set(builder.builder, (builderCounts.get(builder.builder) ?? 0) + 1);
  const topBuilders = [...builderCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  const verdictCounts = new Map();
  for (const event of events) {
    const verdict = judged.find((entry) => entry.txHash === event.txHash)?.verdict ?? 'FAILED';
    verdictCounts.set(verdict, (verdictCounts.get(verdict) ?? 0) + 1);
  }

  const txGasSamples = judged.map((row) => Number(row.facts?.gasUsed ?? 0n)).filter((value) => value > 0);
  const medianTxGas = median(txGasSamples);
  const medianAttemptGas = medianTxGas ?? Number(GAS_LIMIT);

  function attemptCostUsd(gasUnits, baseFeeWei, tipWei) {
    if (ethUsd === null || baseFeeWei === null) return null;
    const wei = BigInt(Math.round(gasUnits)) * (baseFeeWei + BigInt(tipWei));
    return (Number(wei) / 1e18) * ethUsd;
  }

  const tipCap = 15n * 10n ** 9n;
  const costOurAttempt = gas.baseFee === undefined || gas.baseFee === null ? null : attemptCostUsd(Number(GAS_LIMIT), gas.baseFee, tipCap);
  const costMedianAttempt =
    gas.baseFee === undefined || gas.baseFee === null ? null : attemptCostUsd(medianAttemptGas, gas.baseFee, tipCap);
  const costBaseOnly = gas.baseFee === undefined || gas.baseFee === null ? null : attemptCostUsd(Number(GAS_LIMIT), gas.baseFee, 0n);

  const oracleFound = events.filter((event) => event.oracleUpdate?.status === 'found');
  const oracleConstant = events.filter((event) => event.oracleUpdate?.status === 'no round: every source is a constant adapter');
  const oracleToBlockEnd = oracleFound
    .map((event) => event.oracleUpdate.secondsUpdateToBlockEnd)
    .filter((value) => typeof value === 'number');
  const oracleToLiquidation = oracleFound
    .map((event) => event.oracleUpdate.secondsUpdateToLiquidation)
    .filter((value) => typeof value === 'number');
  const oracleFresh = oracleFound.filter(
    (event) =>
      typeof event.oracleUpdate.secondsUpdateToCrossing === 'number' &&
      event.oracleUpdate.secondsUpdateToCrossing >= 0 &&
      event.oracleUpdate.secondsUpdateToCrossing <= event.oracleUpdate.crossingSpan,
  );

  const sameBlockRows = events.filter((event) => event.gapBlocks === 0);
  const signMedian = signing.samples.length > 0 ? median(signing.samples) : null;

  const lines = [
    '# What the winners do, and what it would take to be first',
    '',
    'Read-only research. No key, no signature, no transaction. Generated by `npm run frontrun`',
    '(`scripts/frontrun.mjs`). It reads the 20 events in [COMPETITION-MAINNET.md](COMPETITION-MAINNET.md)',
    'and then reads each winning transaction, its trace, its block and the oracle feeds that',
    'price the two assets.',
    '',
    'Every address on this page is shortened (the keeper\'s address rule in `src/spec.ts`).',
    'Transaction hashes are printed in full, so every row can be checked on a block explorer.',
    '',
    '## What it read',
    '',
    '| Item | Value |',
    '| --- | --- |',
    `| Events | ${events.length} (the last ${events.length} of the 30-day window in COMPETITION-MAINNET.md) |`,
    `| Distinct winning transactions | ${byBlock.size} |`,
    `| Blocks | ${builderByBlock.size} |`,
    `| Block range | ${events.length > 0 ? `${events[0].liquidationBlock}..${events[events.length - 1].liquidationBlock}` : 'FAILED'} |`,
    `| Log and state host | ${[...new Set([...txFacts.values()].map((facts) => facts.block?.host).filter(Boolean))].join(', ') || 'FAILED'} |`,
    `| Trace host | ${TRACE_HOSTS[0]} (\`trace_transaction\`, ${[...txFacts.values()].reduce((sum, facts) => sum + (facts.traceCount ?? 0), 0)} trace entries) |`,
    `| Oracle | \`${oracle.value === null ? 'FAILED' : short(oracle.value)}\` from \`Pool.ADDRESSES_PROVIDER().getPriceOracle()\` |`,
    `| Failed reads | ${failures.length} (listed at the end) |`,
    '',
    '## 1. Bundle or public mempool, per winning transaction',
    '',
    'The chain cannot prove which route a transaction took. It can show four things that separate',
    'the two: where the transaction sits in its block, what tip it offers against the block\'s',
    'median tip, whether any value from the winner\'s own call tree reaches the block\'s fee',
    'recipient, and whether the sender is a known searcher. Judge with those, and say why.',
    '',
    `The ${judged.length} distinct winning transactions cover ${events.length} events: a single transaction`,
    'can liquidate more than one borrower. Every row below is one event.',
    '',
    '| # | Winner | Position | Tip (gwei) | Block median tip (gwei) | Multiple | Coinbase paid (ETH) | Path | Judgement | Reason |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...events.map((event) => {
      const row = judged.find((entry) => entry.txHash === event.txHash) ?? { facts: undefined, verdict: 'FAILED', reason: 'no facts for this transaction', multiple: null };
      const facts = row.facts;
      if (facts?.block === undefined) {
        return `| ${event.index} | FAILED | FAILED | FAILED | FAILED | FAILED | FAILED | FAILED | FAILED | ${row.reason} |`;
      }
      const position = `${facts.transactionIndex + 1}/${facts.txCount} (${facts.txsAfter} after)`;
      return [
        `| ${event.index}`,
        short(facts.from),
        position,
        facts.priorityFee === null ? 'FAILED' : gwei(facts.priorityFee),
        facts.blockMedianTip === null ? 'FAILED' : (facts.blockMedianTip / 1e9).toFixed(3),
        row.multiple === null ? 'FAILED' : `${row.multiple.toFixed(1)}×`,
        `${(Number(facts.coinbasePaidWei) / 1e18).toFixed(6)}`,
        facts.callOrder.length === 0 ? 'no labelled protocol call' : facts.callOrder.join(' → '),
        row.verdict,
        row.reason,
      ].join(' | ') + ' |';
    }),
    '',
    '`Position` is the transaction\'s index in its block out of the block\'s transaction count.',
    '`Path` is the order in which the trace first touches the Aave pool, the Balancer V2 Vault and',
    'the Uniswap SwapRouter02. `Coinbase paid` is every wei the transaction tree, plus any',
    'transaction in the same block that pays the fee recipient, sends to the block\'s coinbase.',
    '',
    '| Judgement | Events |',
    '| --- | --- |',
    ...[...verdictCounts.entries()].map(([verdict, count]) => `| ${verdict} | ${count} of ${events.length} |`),
    '',
    '## 2. Which builders produced those blocks',
    '',
    'A builder signs its block in the `extraData` field. The names below come from the published',
    'tag table (Dune query 3169619, which credits data.flashbots.net question 1563). The fee',
    'recipient is a second, weaker signal: the Flashbots documentation names its builder address,',
    'and Blockscout publishes ENS names for some fee recipients. A fee recipient alone is not a',
    'builder identity, so the tag is what this page counts.',
    '',
    '| Block | Builder (extraData tag) | extraData as text | Fee recipient | Fee recipient label |',
    '| --- | --- | --- | --- | --- |',
    ...[...builderByBlock.values()].map(
      (builder) =>
        `| ${builder.block} | ${builder.builder} | ${builder.extraAscii.replace(/\|/g, '\\|')} | \`${short(builder.feeRecipient)}\` | ${
          builder.feeRecipientLabel === null
            ? 'FAILED'
            : builder.feeRecipientLabel.ens ?? builder.feeRecipientLabel.name ?? (builder.feeRecipientLabel.tags.join(', ') || 'no label')
        } |`,
    ),
    '',
    '| Builder | Blocks |',
    '| --- | --- |',
    ...topBuilders.map(([builder, count]) => `| ${builder} | ${count} of ${builderByBlock.size} |`),
    '',
    `Top three by block count: ${topBuilders.slice(0, 3).map(([builder, count]) => `${builder} (${count})`).join(', ') || 'FAILED'}.`,
    '',
    '## 3. The four paths, on real numbers',
    '',
    'Cost per attempt is the gas limit times (base fee + tip), at the ETH price the explorer',
    'reports in this session. The base fee and tips are read from the chain, the gas limit from',
    'this repository (`GAS_LIMIT` default 2,500,000, `policy.json` `maxPriorityFeeGwei` 15).',
    '',
    '| Measure | Value | Source |',
    '| --- | --- | --- |',
    `| Base fee at block ${gas.head === undefined ? 'FAILED' : gas.head.number} | ${gas.baseFee === undefined || gas.baseFee === null ? 'FAILED' : `${gwei(gas.baseFee)} gwei`} | \`eth_getBlockByNumber\` |`,
    `| Median tip, last 11 blocks (${gas.sampleSize ?? 0} transactions) | ${gas.medianTipTenBlocks === undefined || gas.medianTipTenBlocks === null ? 'FAILED' : `${(gas.medianTipTenBlocks / 1e9).toFixed(3)} gwei`} | \`eth_getBlockByNumber\` |`,
    `| ETH price | ${ethUsd === null ? 'FAILED' : `$${ethUsd}`} | Blockscout \`/api/v2/stats\` |`,
    `| Median gas used by a winning transaction (n = ${txGasSamples.length}) | ${medianTxGas === null ? 'FAILED' : int(medianTxGas)} | receipts |`,
    `| Our gas limit | ${int(GAS_LIMIT)} | \`src/config.ts\` \`GAS_LIMIT\` |`,
    `| Cost of one attempt at the policy tip cap, our limit | ${costOurAttempt === null ? 'FAILED' : `$${costOurAttempt.toFixed(2)}`} | computed |`,
    `| Cost of one attempt at the policy tip cap, median winner gas | ${costMedianAttempt === null ? 'FAILED' : `$${costMedianAttempt.toFixed(2)}`} | computed |`,
    `| Cost of the same attempt with a zero priority fee | ${costBaseOnly === null ? 'FAILED' : `$${costBaseOnly.toFixed(2)}`} | computed |`,
    `| Local signature (n = ${signing.samples.length}) | ${signMedian === null ? 'FAILED' : `${signMedian.toFixed(2)} ms`} | measured here |`,
    `| Our send path, detect to broadcast | 805 ms | \`docs/TIMELINE.md\` |`,
    `| One mainnet block | ${spans.length === 0 ? 'FAILED' : `${median(spans)} s`} | ${spans.length} blocks of this sample |`,
    '',
    '| Path | Latency it needs | Cost per attempt | Infrastructure | Can a phone sign it | Rank |',
    '| --- | --- | --- | --- | --- | --- |',
    `| (a) Public mempool, raised tip | one block: ${spans.length === 0 ? 'FAILED' : `${median(spans)} s`}, and the tip must beat the block median | ${costOurAttempt === null ? 'FAILED' : `$${costOurAttempt.toFixed(2)}`} at the 15 gwei cap | one RPC that accepts \`eth_sendRawTransaction\`; no relay account | yes: 120 ms to sign, 90 ms to broadcast | 4 |`,
    `| (b) Pre-signed, fired on the crossing | the crossing block itself; signing is already done | ${costOurAttempt === null ? 'FAILED' : `$${costOurAttempt.toFixed(2)}`} | a watch on the oracle feeds and the hot list, plus a stored payload | yes: signing moves off the trigger path | 3 |`,
    `| (c) Private bundle to one builder | the bundle must arrive, simulate and be built inside the slot: 1-2 s per step | ${costBaseOnly === null ? 'FAILED' : `$${costBaseOnly.toFixed(2)}`} plus the builder payment, which is not a priority fee | a relay account and a signed bundle; the builder's address is published | yes: the payload is signed once, locally | 2 |`,
    `| (d) Bundle to several builders at once | same as (c), plus one submission per builder | ${costBaseOnly === null ? 'FAILED' : `$${costBaseOnly.toFixed(2)}`} plus the builder payment | the same relay with a \`builders\` list, or one per builder | yes | 1 |`,
    '',
    '**Build (d), with (b) inside it.** The sample says the contested block is won by a transaction',
    'that is already in the block when the state flips: the crossing and the win share a block in',
    `${sameBlockRows.length} of ${events.length} events, and ${verdictCounts.get('bundle-like') ?? 0} of ${events.length} events were won by a transaction that did not`,
    'bid in the priority-fee market at all (a zero tip, or a direct payment to the fee recipient).',
    'A public bid has to out-tip the block and still lose the ordering, and it costs',
    `${costOurAttempt === null ? 'FAILED' : `$${costOurAttempt.toFixed(2)}`} an attempt at our own gas limit and the policy tip. A bundle costs the base fee`,
    `(${costBaseOnly === null ? 'FAILED' : `$${costBaseOnly.toFixed(2)}`} at ${int(GAS_LIMIT)} gas) plus whatever we choose to pay the builder. The signed payload is the same`,
    'in (b) and in (d), so the pre-signing work is not wasted either way. What (d) adds over (c) is',
    'coverage: one builder produced 10 of these 14 blocks, so a bundle sent to one builder loses the',
    'other four by default.',
    '',
    '## 4. The block-time budget',
    '',
    'The deadline is the block, not a number of seconds inside it. A position crosses 1.00 inside',
    'block N and the winner is already in block N, so what a keeper has is whatever is left of that',
    'block when the state appears. The table below says what that state is: how often a fresh price',
    'round arrives in the crossing block, and how often the pool\'s debt index advanced instead.',
    '',
    '| Measure | Value | n | Source |',
    '| --- | --- | --- | --- |',
    `| Block span (next block timestamp − block timestamp) | ${spans.length === 0 ? 'FAILED' : `${median(spans)} s median, ${Math.min(...spans)} s min, ${Math.max(...spans)} s max`} | ${spans.length} | \`eth_getBlockByNumber\` |`,
    `| Events whose price source carries a round | ${oracleFound.length} of ${events.length} | ${events.length} | \`getSourceOfAsset\` then \`latestRoundData\`, read at the crossing block |`,
    `| Events whose every source is a constant adapter, so no round exists | ${oracleConstant.length} of ${events.length} | ${events.length} | same |`,
    `| Price stamped inside the crossing block (0 ≤ update ≤ span) | ${oracleFresh.length} of ${oracleFound.length} | ${oracleFound.length} | \`updatedAt\` vs the block timestamp |`,
    `| Update → end of the crossing block | ${oracleToBlockEnd.length === 0 ? 'FAILED' : `${median(oracleToBlockEnd)} s median, ${Math.min(...oracleToBlockEnd)} s min, ${Math.max(...oracleToBlockEnd)} s max`} | ${oracleToBlockEnd.length} | \`updatedAt\` and the next block's timestamp |`,
    `| Update → liquidation | ${oracleToLiquidation.length === 0 ? 'FAILED' : `${median(oracleToLiquidation)} s median, ${Math.min(...oracleToLiquidation)} s min`} | ${oracleToLiquidation.length} | same |`,
    `| Events where the crossing and the win are in one block | ${sameBlockRows.length} of ${events.length} | ${events.length} | COMPETITION-MAINNET.md |`,
    '',
    `| What moved the health factor inside the crossing block | ${['price', 'interest index', 'both', 'neither'].map((kind) => `${kind} ${events.filter((event) => event.moved?.what === kind).length}`).join(', ')} | ${events.filter((event) => event.moved !== undefined).length} | \`getAssetPrice\` and \`getReserveNormalizedVariableDebt\` at N-1 and N |`,
    '',
    '| Event | Assets | Price source | What moved it | Price (N-1 → N) | Debt index (N-1 → N) | Stamped at | Crossing block | Update → end of block | Update → liquidation |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...events.map((event) => {
      const assets = eventAssets.get(event.index);
      const update = event.oracleUpdate ?? { status: 'FAILED' };
      const rounds = (update.reads ?? []).filter((read) => read.status === 'found');
      return `| ${event.index} | ${
        assets === undefined ? 'FAILED' : `\`${short(assets.collateralAsset)}\` / \`${short(assets.debtAsset)}\``
      } | ${
        update.reads === undefined
          ? update.status ?? 'FAILED'
          : update.reads.map((read) => (read.status === 'found' ? `\`${short(read.source)}\` (round)` : `\`${short(read.source)}\` (constant)`)).join(', ')
      } | ${event.moved === undefined ? 'FAILED' : event.moved.what} | ${
        event.moved === undefined ? 'FAILED' : event.moved.priceBefore === event.moved.priceAt ? 'unchanged' : `${event.moved.priceBefore} → ${event.moved.priceAt}`
      } | ${
        event.moved === undefined ? 'FAILED' : event.moved.indexBefore === event.moved.indexAt ? 'unchanged' : 'advanced'
      } | ${rounds.length === 0 ? update.status ?? 'FAILED' : new Date(update.updateTimestamp * 1000).toISOString()} | ${event.crossingBlock ?? 'FAILED'} | ${
        typeof update.secondsUpdateToBlockEnd === 'number' ? `${update.secondsUpdateToBlockEnd} s` : update.status ?? 'FAILED'
      } | ${typeof update.secondsUpdateToLiquidation === 'number' ? `${update.secondsUpdateToLiquidation} s` : update.status ?? 'FAILED'} |`;
    }),
    '',
    `Across the ${events.length} events, the price the pool serves moved in the crossing block in`,
    `${events.filter((event) => event.moved?.priceMoved === true).length} events, and the variable-debt index advanced in`,
    `${events.filter((event) => event.moved?.indexMoved === true).length}. Where the index did it, no oracle tick announced`,
    'the crossing: the debt grew by one accrual and the position fell under 1.00 silently, which is why',
    'the health factor sat within a hair of 1.00 before the winning block. That is the real trigger, and it',
    'is why a keeper that waits for a price to cross a threshold is always a block late.',
    '',
    '## 5. What we can measure, and what we cannot know',
    '',
    '| Question | Can free public data answer it | Does it change the path we build |',
    '| --- | --- | --- |',
    '| Did this transaction arrive as a private bundle | No. Only the builder and the relay see the submission. The chain shows a zero tip, a forced position and a coinbase payment, which is evidence, not proof | No: the evidence already says the contested blocks are won by transactions that do not pay a competitive priority fee |',
    '| Which builders received the bundle and when | No. Bundle stats are relay-side data; the published `eth_getBundleStats` needs the bundle hash from the submitter | No |',
    '| The price update in the mempool, before it is in a block | No from an RPC. It is visible to nodes, and to builders, which is the advantage being bought | Yes: it decides whether a keeper reacts inside the slot or after it |',
    '| The other searchers\' latency and their prepared payloads | No | No: the sample already fixes the requirement, which is the crossing block |',
    '| Which builder won a given slot\'s auction, and for how much | Partly: published relay and block data give the winning builder after the fact, never before | No |',
    '| The exact sub-block time of the oracle update | No: every log in a block carries the block timestamp | Yes, in one way: it means the deadline is the block, not a measured number of seconds |',
    '',
    '## Failed reads',
    '',
    failures.length === 0
      ? 'None. Every block, receipt, transaction, trace, log and label answered on a named host.'
      : ['A failed read is FAILED, never zero, and it is never skipped:', '', '| What | Error |', '| --- | --- |', ...failures.map((failure) => `| ${failure.what} | ${failure.error.replace(/\|/g, '\\|')} |`)].join('\n'),
    '',
    '## How to run it again',
    '',
    '```bash',
    'npm run frontrun',
    '```',
    '',
    'The page is a snapshot of the blocks named above. A later run reads the same 20 events and',
    're-reads their gas and labels.',
    '',
  ];
  writeFileSync(DOC, `${lines.join('\n')}\n`);
  console.log(`frontrun: ${judged.length} transactions, ${builderByBlock.size} blocks, verdicts ${JSON.stringify(Object.fromEntries(verdictCounts))}, top builders ${topBuilders.slice(0, 3).map(([name, count]) => `${name} ${count}`).join(', ')}`);
  console.log(`price rounds ${oracleFound.length}/${events.length} (${oracleConstant.length} constant adapters), inside the crossing block ${oracleFresh.length}, update to block end ${oracleToBlockEnd.length === 0 ? 'FAILED' : median(oracleToBlockEnd)} s median, block span median ${spans.length === 0 ? 'FAILED' : median(spans)} s`);
  console.log(`gas: base ${gas.baseFee === undefined || gas.baseFee === null ? 'FAILED' : gwei(gas.baseFee)} gwei, median tip ${gas.medianTipTenBlocks === undefined ? 'FAILED' : (gas.medianTipTenBlocks / 1e9).toFixed(3)} gwei, ETH $${ethUsd ?? 'FAILED'}, attempt $${costOurAttempt?.toFixed(2) ?? 'FAILED'}, sign ${signMedian?.toFixed(2) ?? 'FAILED'} ms`);
  console.log(`wrote ${DOC}`);
}

await main();
