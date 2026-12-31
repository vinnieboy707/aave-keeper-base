#!/usr/bin/env node
// PURPOSE: Operator script that runs winning contracts scan for aave-keeper-base.
/**
 * Read-only Aave V3 Ethereum mainnet winning-liquidator scan.
 *
 * Reads LiquidationCall events from the pool over a recent block window on the
 * public RPC hosts the repo already uses, paced and spread across hosts with
 * backoff on the first limit answer. It then reads each winning transaction and
 * ranks winners by event count and by collateral seized (valued with the Aave
 * oracle at the pinned head block), and fetches verified source from Etherscan
 * for winners that are contracts. It never signs, sends or prints a key.
 *
 *   node scripts/winning-contracts-scan.mjs [--blocks=100000] [--out=data/discovery/winning-contracts-2026-12-21.json]
 */
import { writeFileSync } from 'node:fs';
import { keccak256, toBytes, decodeEventLog, encodeFunctionData, decodeFunctionResult, parseAbi } from 'viem';

const POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2';
const ORACLE = '0x54586bE62E3c3580375aE3723C145253060Ca0C2';
const TOPIC = keccak256(toBytes('LiquidationCall(address,address,address,uint256,uint256,address,bool)'));
const EVENT_ABI = parseAbi([
  'event LiquidationCall(address indexed collateralAsset,address indexed debtAsset,address indexed user,uint256 debtToCover,uint256 liquidatedCollateralAmount,address liquidator,bool receiveAToken)',
]);
const ERC20_ABI = parseAbi(['function decimals() view returns (uint8)', 'function symbol() view returns (string)']);
const ORACLE_ABI = parseAbi(['function getAssetPrice(address asset) view returns (uint256)']);
const HOSTS = [
  'https://mainnet.gateway.tenderly.co',
  'https://eth.drpc.org',
  'https://ethereum-rpc.publicnode.com',
];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function arg(name, fallback) {
  const hit = process.argv.find((value) => value.startsWith(`--${name}=`));
  return hit === undefined ? fallback : hit.slice(name.length + 3);
}

const BLOCKS = Number(arg('blocks', '100000'));
const FROM_ARG = arg('from', '');
const TO_ARG = arg('to', '');
const OUT = arg('out', 'data/discovery/winning-contracts-2026-12-21.json');
if (!Number.isInteger(BLOCKS) || BLOCKS <= 0) throw new Error(`--blocks must be a positive whole number, got ${arg('blocks')}`);
const startedAt = new Date();
const readTimeLA = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
}).format(startedAt).replace(',', '') + ' PST';
const failures = [];

let hostIndex = 0;
async function rpc(method, params, attempt = 0) {
  const host = HOSTS[hostIndex % HOSTS.length];
  hostIndex += 1;
  try {
    const response = await fetch(host, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(45_000),
    });
    const body = await response.json();
    if (body.error !== undefined && body.error !== null) {
      throw new Error(`${body.error.code ?? 'error'}: ${body.error.message ?? 'no message'}`);
    }
    if (body.result === undefined) throw new Error('no result field');
    await sleep(100);
    return body.result;
  } catch (error) {
    if (attempt < 5) {
      const waitMs = 600 * (attempt + 1);
      await sleep(waitMs);
      return rpc(method, params, attempt + 1);
    }
    throw error;
  }
}

async function etherscan(query, attempt = 0) {
  const key = process.env.ETHERSCAN_API_KEY;
  if (key === undefined || key === '') throw new Error('ETHERSCAN_API_KEY is not set');
  const url = `https://api.etherscan.io/v2/api?chainid=1&${query}&apikey=${encodeURIComponent(key)}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(45_000) });
  const body = await response.json();
  const message = String(body.message ?? '');
  const resultText = typeof body.result === 'string' ? body.result : '';
  const limited = response.status === 429 || /rate limit|too many/i.test(message) || /rate limit|too many/i.test(resultText);
  if (limited && attempt < 5) {
    await sleep(1500 * (attempt + 1));
    return etherscan(query, attempt + 1);
  }
  if (body.status === '0' && !/no records/i.test(resultText) && !/no records/i.test(message)) {
    throw new Error(`etherscan error: ${message} ${resultText}`.trim());
  }
  await sleep(350);
  return body;
}

const hex = (value) => `0x${BigInt(value).toString(16)}`;

async function getLogsAdaptive(fromBlock, toBlock, chunk) {
  const out = [];
  let from = fromBlock;
  let size = chunk;
  while (from <= toBlock) {
    const to = Math.min(toBlock, from + size - 1);
    try {
      const logs = await rpc('eth_getLogs', [
        { address: POOL, topics: [TOPIC], fromBlock: hex(from), toBlock: hex(to) },
      ]);
      out.push(...logs);
      from = to + 1;
      if (size < 1500) size = Math.min(1500, size * 2);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/range|limit|too (large|many)|exceed/i.test(message) && size > 50) {
        size = Math.max(50, Math.floor(size / 2));
        console.error(`range refused (${message}); retry with chunk ${size}`);
        await sleep(600);
        continue;
      }
      throw error;
    }
  }
  return out;
}

const headHex = await rpc('eth_blockNumber', []);
const head = Number(BigInt(headHex));
const toBlock = TO_ARG === '' ? head : Number(TO_ARG);
const fromBlock = FROM_ARG === '' ? toBlock - BLOCKS + 1 : Number(FROM_ARG);
const blockSpan = toBlock - fromBlock + 1;
const headBlock = await rpc('eth_getBlockByNumber', [hex(toBlock), false]);
console.log(`window ${fromBlock}..${toBlock} (${blockSpan} blocks), head ${head}`);

const rawLogs = await getLogsAdaptive(fromBlock, toBlock, 1500);
console.log(`LiquidationCall logs: ${rawLogs.length}`);

const events = rawLogs.map((log) => {
  const decoded = decodeEventLog({ abi: EVENT_ABI, eventName: 'LiquidationCall', topics: log.topics, data: log.data });
  return {
    block: Number(BigInt(log.blockNumber)),
    logIndex: Number(BigInt(log.logIndex)),
    tx: log.transactionHash,
    collateralAsset: decoded.args.collateralAsset,
    debtAsset: decoded.args.debtAsset,
    user: decoded.args.user,
    debtToCover: decoded.args.debtToCover.toString(),
    liquidatedCollateralAmount: decoded.args.liquidatedCollateralAmount.toString(),
    liquidator: decoded.args.liquidator,
    receiveAToken: decoded.args.receiveAToken,
  };
});

const txHashes = [...new Set(events.map((event) => event.tx))];
const blockTimes = new Map();
for (const blockNumber of [...new Set(events.map((event) => event.block))]) {
  const block = await rpc('eth_getBlockByNumber', [hex(blockNumber), false]);
  blockTimes.set(blockNumber, {
    timestamp: Number(BigInt(block.timestamp)),
    iso: new Date(Number(BigInt(block.timestamp)) * 1000).toISOString(),
  });
}

const assetInfo = new Map();
for (const asset of [...new Set(events.map((event) => event.collateralAsset))]) {
  const decimalsData = await rpc('eth_call', [{ to: asset, data: encodeFunctionData({ abi: ERC20_ABI, functionName: 'decimals' }) }, 'latest']);
  const symbolData = await rpc('eth_call', [{ to: asset, data: encodeFunctionData({ abi: ERC20_ABI, functionName: 'symbol' }) }, 'latest']);
  const priceData = await rpc('eth_call', [{ to: ORACLE, data: encodeFunctionData({ abi: ORACLE_ABI, functionName: 'getAssetPrice', args: [asset] }) }, 'latest']);
  const decimals = Number(decodeFunctionResult({ abi: ERC20_ABI, functionName: 'decimals', data: decimalsData }));
  let symbol = asset.slice(0, 8);
  try {
    symbol = decodeFunctionResult({ abi: ERC20_ABI, functionName: 'symbol', data: symbolData });
  } catch (error) {
    console.error(`symbol read failed for ${asset}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const price = decodeFunctionResult({ abi: ORACLE_ABI, functionName: 'getAssetPrice', data: priceData });
  assetInfo.set(asset, { asset, symbol, decimals, priceRaw: price.toString(), priceUsd: Number(price) / 1e8 });
}

function collateralUsd(event) {
  const info = assetInfo.get(event.collateralAsset);
  if (info === undefined) return null;
  const raw = BigInt(event.liquidatedCollateralAmount);
  const scale = 10n ** BigInt(info.decimals);
  return (Number(raw) / Number(scale)) * info.priceUsd;
}

const liquidators = new Map();
for (const event of events) {
  // The Pool emits the address that called liquidationCall as `liquidator`.
  // That is the winning contract or direct caller, not the EOA that sent the tx.
  const winner = event.liquidator.toLowerCase();
  const entry = liquidators.get(winner) ?? {
    address: winner,
    events: 0,
    transactions: new Set(),
    collateralAssets: new Set(),
    debtAssets: new Set(),
    collateralByAsset: {},
    collateralSeizedUsd: 0,
    sampleTxHashes: [],
  };
  entry.events += 1;
  entry.transactions.add(event.tx);
  entry.collateralAssets.add(event.collateralAsset);
  entry.debtAssets.add(event.debtAsset);
  const usd = collateralUsd(event);
  entry.collateralSeizedUsd += usd ?? 0;
  const bucket = entry.collateralByAsset[event.collateralAsset] ?? { amountRaw: 0n, usd: 0 };
  bucket.amountRaw += BigInt(event.liquidatedCollateralAmount);
  bucket.usd += usd ?? 0;
  entry.collateralByAsset[event.collateralAsset] = bucket;
  if (entry.sampleTxHashes.length < 5) entry.sampleTxHashes.push(event.tx);
  liquidators.set(winner, entry);
}

const ranked = [...liquidators.values()].map((entry) => {
  const code = null;
  return {
    address: entry.address,
    events: entry.events,
    transactions: entry.transactions.size,
    collateralAssets: [...entry.collateralAssets],
    debtAssets: [...entry.debtAssets],
    collateralSeizedUsd: Number(entry.collateralSeizedUsd.toFixed(8)),
    collateralByAsset: Object.fromEntries(
      Object.entries(entry.collateralByAsset).map(([asset, value]) => [
        asset,
        { amountRaw: value.amountRaw.toString(), usd: Number(value.usd.toFixed(8)) },
      ]),
    ),
    sampleTxHashes: entry.sampleTxHashes,
    code,
  };
});

for (const entry of ranked) {
  const code = await rpc('eth_getCode', [entry.address, 'latest']);
  entry.codeBytes = code === '0x' ? 0 : (code.length - 2) / 2;
  if (entry.codeBytes > 0) {
    const source = await etherscan(
      `module=contract&action=getsourcecode&address=${entry.address}`,
    );
    const row = Array.isArray(source.result) ? source.result[0] : undefined;
    entry.verifiedSource = {
      verified: row !== undefined && String(row.SourceCode ?? '') !== '',
      contractName: row?.ContractName ?? null,
      compilerVersion: row?.CompilerVersion ?? null,
      isProxy: row?.Proxy === '1' || String(row.Proxy ?? '') === '1',
      implementation: row?.Implementation ?? null,
      sourceChars: String(row?.SourceCode ?? '').length,
      source: String(row?.SourceCode ?? ''),
    };
  }
}

const byWins = [...ranked].sort((a, b) => b.events - a.events || b.collateralSeizedUsd - a.collateralSeizedUsd);
const bySeized = [...ranked].sort((a, b) => b.collateralSeizedUsd - a.collateralSeizedUsd || b.events - a.events);

const totalCollateralUsd = ranked.reduce((sum, entry) => sum + entry.collateralSeizedUsd, 0);
const report = {
  schema: 'winning-contracts-scan/v1',
  chain: { name: 'ethereum', id: 1 },
  pool: POOL,
  oracle: ORACLE,
  readOnly: true,
  generatedAtUtc: new Date().toISOString(),
  readAtAmericaLosAngeles: readTimeLA,
  window: { fromBlock, toBlock, blocks: blockSpan, headBlockHash: headBlock.hash, headTimestampUtc: headBlock.timestamp },
  hosts: HOSTS,
  counts: {
    events: events.length,
    uniqueTransactions: txHashes.length,
    uniqueWinners: ranked.length,
    contractWinners: ranked.filter((entry) => entry.codeBytes > 0).length,
    eoaWinners: ranked.filter((entry) => entry.codeBytes === 0).length,
  },
  totalCollateralSeizedUsdAtHead: Number(totalCollateralUsd.toFixed(8)),
  assets: Object.fromEntries([...assetInfo.entries()].map(([asset, info]) => [asset, info])),
  failures,
  byWins,
  bySeized,
  events: events.map((event) => ({
    ...event,
    winner: event.liquidator,
    blockTimestampUtc: blockTimes.get(event.block).iso,
    collateralSeizedUsdAtHead: collateralUsd(event),
  })),
};
writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
console.log(`wrote ${OUT}`);
console.log(`events ${events.length}, unique txs ${txHashes.length}, winners ${ranked.length}`);
console.log('Top by wins:');
for (const entry of byWins.slice(0, 10)) {
  console.log(`  ${entry.address} events=${entry.events} txs=${entry.transactions} seizedUsd=${entry.collateralSeizedUsd} codeBytes=${entry.codeBytes} verified=${entry.verifiedSource?.verified ?? false} sample=${entry.sampleTxHashes[0]}`);
}
console.log('Top by collateral seized USD:');
for (const entry of bySeized.slice(0, 10)) {
  console.log(`  ${entry.address} seizedUsd=${entry.collateralSeizedUsd} events=${entry.events} txs=${entry.transactions} codeBytes=${entry.codeBytes} verified=${entry.verifiedSource?.verified ?? false} sample=${entry.sampleTxHashes[0]}`);
}
