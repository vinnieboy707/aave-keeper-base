// PURPOSE: Operator script that runs reliquidation focus for aave-keeper-base.
/**
 * m286 reliquidation focus tracker runner (read-only).
 *
 *   npm run focus:reliquidation
 *   npm run focus:reliquidation -- --host-b https://mainnet.gateway.tenderly.co
 *
 * Reads the m283 partly-liquidated list from state/reliquidation/since.json,
 * ranks the top 25 by debt USD x distance to health 1.00 already covered, and
 * reads health and debt for every one of the 25 twice at one pinned block:
 *
 *   method A: one Multicall3 aggregate3 eth_call on host A, decoded by viem;
 *   method B: one direct eth_call per account to the Pool on host B, decoded
 *             field by field from the six 32-byte return words.
 *
 * ETH/USD comes from the Aave oracle at the pinned block and needs two
 * agreeing hosts. The live spot gas price is read for context only; the worth
 * test uses the task-fixed 30 gwei. Writes docs/aave/RELIQUIDATION-FOCUS-2026-12-22.md
 * and state/reliquidation/focus.json. No signing, no send, no key.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createPublicClient,
  decodeFunctionResult,
  encodeFunctionData,
  http,
  parseAbi,
  type Address,
  type Hex,
} from 'viem';
import { mainnet } from 'viem/chains';
import { formatLosAngelesTime } from '../src/health-exact.js';
import {
  buildFocusTracker,
  FOCUS_LIMIT,
  GAS_PRICE_GWEI,
  GAS_UNITS_PER_LIQUIDATION,
  rankCandidates,
  renderFocusMarkdown,
  type FocusCandidate,
  type FocusMethodInfo,
  type FocusReadPair,
  type FocusReport,
  type HealthRead,
} from '../src/reliquidation-focus.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const HOST_A = 'https://eth.drpc.org';
const HOST_B_DEFAULT = 'https://ethereum-rpc.publicnode.com';
const HOST_C = 'https://mainnet.gateway.tenderly.co';
const POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2' as const;
const ORACLE = '0x54586bE62E3c3580375aE3723C145253060Ca0C2' as const;
const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2' as const;
const SOURCE_JSON = 'state/reliquidation/since.json';
const OUT_DOC = 'docs/aave/RELIQUIDATION-FOCUS-2026-12-22.md';
const STATE_JSON = 'state/reliquidation/focus.json';
const FOLLOW_UP = 'docs/aave/RELIQUIDATION-TARGETS-2026-12-22.md';
const GAS_UNITS_SOURCE = '`docs/profit/first-liquidation-net-2026-12-19.md` (m100 simulated repay, `gas_price.gas_units` at block 26,654,592)';
const METHOD_A_MULTICALL = 'Multicall3 aggregate3 of 25 getUserAccountData calls, viem decode';
const METHOD_A_FALLBACK = '25 direct eth_call getUserAccountData requests, viem decode (multicall3 fallback)';
const METHOD_B = 'direct eth_call getUserAccountData, raw 6-word decode';
const PACE_MS = 120;
const RPC_TIMEOUT_MS = 20_000;

const poolAbi = parseAbi([
  'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)',
]);
const oracleAbi = parseAbi(['function getAssetPrice(address asset) view returns (uint256)']);

interface SinceMeta {
  toBlock: number;
  readTimeUtc: string;
  readTimeAmericaLosAngeles: string;
}

interface SinceFile {
  meta: SinceMeta;
  rows: FocusCandidate[];
}

interface HostClient {
  host: string;
  client: ReturnType<typeof makeClient>;
}

interface BlockInfo {
  host: string;
  number: number;
  hash: string;
  timestampMs: number;
}

function makeClient(host: string) {
  return createPublicClient({ chain: mainnet, transport: http(host, { retryCount: 0, timeout: RPC_TIMEOUT_MS }) });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function firstLine(err: unknown): string {
  if (err instanceof Error) return (err.message.split('\n')[0] ?? err.name).slice(0, 200);
  return String(err).slice(0, 200);
}

/** Record one failed read or note in a report failure list. */
function warn(failures: string[], message: string): void {
  failures.push(message);
}

function argValue(argv: readonly string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  return index >= 0 ? argv[index + 1] : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAddress(value: string): value is Address {
  return /^0x[0-9a-fA-F]{40}$/.test(value);
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function candidateFromRow(row: unknown): FocusCandidate | null {
  if (!isRecord(row)) return null;
  const address = row.address;
  const debt = row.totalDebtUsd;
  const health = row.healthFactor;
  const lastBlock = row.lastBlock;
  if (typeof address !== 'string' || !isAddress(address)) return null;
  if (typeof debt !== 'number' || !Number.isFinite(debt)) return null;
  if (typeof health !== 'number' || !Number.isFinite(health)) return null;
  return {
    address: address.toLowerCase(),
    totalDebtUsd: debt,
    healthFactor: health,
    hfAtLastLiquidation: numberOrNull(row.hfAtLastLiquidation),
    hoursSinceLastLiquidation: numberOrNull(row.hoursSinceLastLiquidation),
    lastLiquidationBlock: typeof lastBlock === 'number' && Number.isInteger(lastBlock) ? lastBlock : null,
  };
}

function parseSince(text: string): SinceFile {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed) || !isRecord(parsed.meta) || !Array.isArray(parsed.rows)) {
    throw new Error('since.json must hold a meta object and a rows array');
  }
  const meta = parsed.meta;
  const toBlock = meta.toBlock;
  const readTimeUtc = meta.readTimeUtc;
  const readTimeLa = meta.readTimeAmericaLosAngeles;
  if (typeof toBlock !== 'number' || !Number.isInteger(toBlock)) throw new Error('since.json meta.toBlock is missing');
  if (typeof readTimeUtc !== 'string' || !Number.isFinite(Date.parse(readTimeUtc))) {
    throw new Error('since.json meta.readTimeUtc is missing');
  }
  const rows: FocusCandidate[] = [];
  let bad = 0;
  for (const row of parsed.rows) {
    const candidate = candidateFromRow(row);
    if (candidate === null) {
      bad += 1;
      continue;
    }
    rows.push(candidate);
  }
  if (bad > 0) throw new Error(`since.json has ${bad} unreadable row(s) out of ${parsed.rows.length}`);
  return {
    meta: {
      toBlock,
      readTimeUtc,
      readTimeAmericaLosAngeles: typeof readTimeLa === 'string' ? readTimeLa : readTimeUtc,
    },
    rows,
  };
}

async function readHead(clients: readonly HostClient[], failures: string[]): Promise<BlockInfo> {
  for (const { host, client } of clients) {
    try {
      const block = await client.getBlock({ blockTag: 'latest' });
      return { host, number: Number(block.number), hash: block.hash, timestampMs: Number(block.timestamp) * 1000 };
    } catch (err) {
      warn(failures, `head block on ${host}: ${firstLine(err)}`);
    }
  }
  throw new Error(`no host returned the head block: ${failures.join('; ')}`);
}

function figuresFromRaw(host: string, method: string, totalDebtBase: bigint, healthFactorRaw: bigint): HealthRead {
  return {
    host,
    method,
    healthFactor: Number(healthFactorRaw) / 1e18,
    debtUsd: Number(totalDebtBase) / 1e8,
  };
}

async function readMethodA(
  client: HostClient,
  addresses: readonly Address[],
  blockNumber: bigint,
  failures: string[],
): Promise<{ info: FocusMethodInfo; reads: Map<string, HealthRead> }> {
  const reads = new Map<string, HealthRead>();
  try {
    await sleep(PACE_MS);
    const contracts = addresses.map((address) => ({
      address: POOL,
      abi: poolAbi,
      functionName: 'getUserAccountData',
      args: [address],
    }) as const);
    const results = await client.client.multicall({ contracts, blockNumber, allowFailure: true });
    results.forEach((result, index) => {
      const address = addresses[index];
      if (address === undefined) return;
      if (result.status === 'success') {
        const figures = result.result;
        reads.set(address.toLowerCase(), figuresFromRaw(client.host, METHOD_A_MULTICALL, figures[1], figures[5]));
        return;
      }
      const message = firstLine(result.error);
      warn(failures, `method A ${address} on ${client.host}: ${message}`);
      reads.set(address.toLowerCase(), {
        host: client.host,
        method: METHOD_A_MULTICALL,
        healthFactor: null,
        debtUsd: null,
        error: message,
      });
    });
    return { info: { host: client.host, method: METHOD_A_MULTICALL, call: `one eth_call carrying ${addresses.length} getUserAccountData calls` }, reads };
  } catch (err) {
    warn(failures, `method A multicall on ${client.host}: ${firstLine(err)}; falling back to direct calls on the same host`);
  }
  for (const address of addresses) {
    await sleep(PACE_MS);
    try {
      const data = encodeFunctionData({ abi: poolAbi, functionName: 'getUserAccountData', args: [address] });
      const response = await client.client.call({ to: POOL, data, blockNumber });
      if (response.data === undefined) throw new Error('empty return data');
      const decoded = decodeFunctionResult({ abi: poolAbi, functionName: 'getUserAccountData', data: response.data });
      reads.set(address.toLowerCase(), figuresFromRaw(client.host, METHOD_A_FALLBACK, decoded[1], decoded[5]));
    } catch (err) {
      const message = firstLine(err);
      warn(failures, `method A ${address} on ${client.host}: ${message}`);
      reads.set(address.toLowerCase(), {
        host: client.host,
        method: METHOD_A_FALLBACK,
        healthFactor: null,
        debtUsd: null,
        error: message,
      });
    }
  }
  return {
    info: {
      host: client.host,
      method: METHOD_A_FALLBACK,
      call: `${addresses.length} eth_calls, one per account (multicall3 fallback)`,
    },
    reads,
  };
}

/** Decode the six 32-byte words of getUserAccountData without a library decoder. */
function decodeRawAccountData(data: Hex | undefined): { totalDebtBase: bigint; healthFactorRaw: bigint } | string {
  if (data === undefined) return 'empty return data';
  const hex = data.startsWith('0x') ? data.slice(2) : data;
  const need = 6 * 64;
  if (hex.length < need) return `short return data (${Math.floor(hex.length / 2)} bytes, expected 192)`;
  const body = hex.slice(0, need);
  if (!/^[0-9a-fA-F]+$/.test(body)) return 'non-hex return data';
  const word = (index: number): bigint => BigInt(`0x${body.slice(index * 64, (index + 1) * 64)}`);
  return { totalDebtBase: word(1), healthFactorRaw: word(5) };
}

async function readMethodB(
  client: HostClient,
  addresses: readonly Address[],
  blockNumber: bigint,
  failures: string[],
): Promise<Map<string, HealthRead>> {
  const reads = new Map<string, HealthRead>();
  for (const address of addresses) {
    await sleep(PACE_MS);
    try {
      const data = encodeFunctionData({ abi: poolAbi, functionName: 'getUserAccountData', args: [address] });
      const response = await client.client.call({ to: POOL, data, blockNumber });
      const decoded = decodeRawAccountData(response.data);
      if (typeof decoded === 'string') {
        warn(failures, `method B ${address} on ${client.host}: ${decoded}`);
        reads.set(address.toLowerCase(), {
          host: client.host,
          method: METHOD_B,
          healthFactor: null,
          debtUsd: null,
          error: decoded,
        });
        continue;
      }
      reads.set(address.toLowerCase(), figuresFromRaw(client.host, METHOD_B, decoded.totalDebtBase, decoded.healthFactorRaw));
    } catch (err) {
      const message = firstLine(err);
      warn(failures, `method B ${address} on ${client.host}: ${message}`);
      reads.set(address.toLowerCase(), {
        host: client.host,
        method: METHOD_B,
        healthFactor: null,
        debtUsd: null,
        error: message,
      });
    }
  }
  return reads;
}

async function readOracleRaw(client: HostClient, blockNumber: bigint): Promise<bigint> {
  const data = encodeFunctionData({ abi: oracleAbi, functionName: 'getAssetPrice', args: [WETH] });
  const response = await client.client.call({ to: ORACLE, data, blockNumber });
  if (response.data === undefined) throw new Error('empty return data from the oracle');
  return decodeFunctionResult({ abi: oracleAbi, functionName: 'getAssetPrice', data: response.data });
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const hostB = argValue(argv, '--host-b') ?? HOST_B_DEFAULT;
  const limitArg = argValue(argv, '--limit');
  const limit = limitArg === undefined ? FOCUS_LIMIT : Number(limitArg);
  if (!Number.isInteger(limit) || limit <= 0) throw new Error(`--limit must be a positive integer, got ${limitArg ?? ''}`);
  const fromPath = join(ROOT, SOURCE_JSON);
  const outPath = join(ROOT, OUT_DOC);
  const statePath = join(ROOT, STATE_JSON);
  if (!existsSync(fromPath)) throw new Error(`${SOURCE_JSON} is missing; run the m283 scan first`);
  const since = parseSince(readFileSync(fromPath, 'utf8'));
  const failures: string[] = [];

  const clients: HostClient[] = [
    { host: HOST_A, client: makeClient(HOST_A) },
    { host: hostB, client: makeClient(hostB) },
    { host: HOST_C, client: makeClient(HOST_C) },
  ];
  const clientA = clients[0];
  const clientB = clients[1];
  if (clientA === undefined || clientB === undefined) throw new Error('host client table is incomplete');

  const head = await readHead(clients, failures);
  const blockNumber = BigInt(head.number);
  const ranked = rankCandidates(since.rows, limit);
  if (ranked.length < limit) throw new Error(`only ${ranked.length} candidates scored; expected ${limit}`);
  const addresses = ranked.map((entry) => {
    const address = entry.candidate.address;
    if (!isAddress(address)) throw new Error(`ranked address is not a 20-byte hex address: ${address}`);
    return address;
  });

  const methodA = await readMethodA(clientA, addresses, blockNumber, failures);
  const readsB = await readMethodB(clientB, addresses, blockNumber, failures);

  // ETH/USD at the pinned block: two agreeing hosts are required.
  const oracleReads: Array<{ host: string; raw: bigint }> = [];
  const ethUsdFailures: string[] = [];
  for (const { host, client } of clients) {
    try {
      await sleep(PACE_MS);
      const raw = await readOracleRaw({ host, client }, blockNumber);
      oracleReads.push({ host, raw });
    } catch (err) {
      warn(ethUsdFailures, `${host}: ${firstLine(err)}`);
    }
  }
  const groups = new Map<string, { raw: bigint; hosts: string[] }>();
  for (const read of oracleReads) {
    const key = read.raw.toString();
    const group = groups.get(key);
    if (group === undefined) groups.set(key, { raw: read.raw, hosts: [read.host] });
    else group.hosts.push(read.host);
  }
  const sortedGroups = [...groups.values()].sort((left, right) => right.hosts.length - left.hosts.length);
  const topGroup = sortedGroups[0];
  if (topGroup === undefined || topGroup.hosts.length < 2) {
    throw new Error(`ETH/USD needs two agreeing hosts at block ${head.number}; got ${oracleReads.map((read) => `${read.host}=${read.raw.toString()}`).join(', ') || 'no answer'}; failures: ${ethUsdFailures.join('; ') || 'none'}`);
  }
  for (const other of sortedGroups.slice(1)) {
    ethUsdFailures.push(`disagreeing hosts ${other.hosts.join(', ')}: raw ${other.raw.toString()}`);
  }
  const ethUsdRaw = topGroup.raw;
  const ethUsd = Number(ethUsdRaw) / 1e8;
  if (!Number.isFinite(ethUsd) || ethUsd <= 0) throw new Error(`ETH/USD from the oracle is unusable: raw ${ethUsdRaw.toString()}`);

  // Live spot gas price: context only.
  let liveGasPriceGwei: number | null = null;
  let liveGasNote = 'context only, not used in the worth test';
  try {
    const gasPrice = await clientA.client.getGasPrice();
    liveGasPriceGwei = Number(gasPrice) / 1e9;
  } catch (err) {
    liveGasNote = `read failed: ${firstLine(err)}; context only, not used in the worth test`;
    warn(failures, `live gas price on ${HOST_A}: ${firstLine(err)}`);
  }

  const reads: FocusReadPair[] = addresses.map((address) => ({
    address,
    readA: methodA.reads.get(address.toLowerCase()) ?? null,
    readB: readsB.get(address.toLowerCase()) ?? null,
  }));

  const readTimeMs = Date.now();
  const readTimeUtc = new Date(readTimeMs).toISOString();
  const readTimeLa = formatLosAngelesTime(readTimeMs);
  const headBlockTimeUtc = new Date(head.timestampMs).toISOString();
  const headBlockTimeLa = formatLosAngelesTime(head.timestampMs);

  const result = buildFocusTracker({
    candidates: since.rows,
    reads,
    snapshotTimeUtc: since.meta.readTimeUtc,
    headTimeUtc: readTimeUtc,
    gasUnits: GAS_UNITS_PER_LIQUIDATION,
    gasPriceGwei: GAS_PRICE_GWEI,
    ethUsd,
    limit,
  });

  const report: FocusReport = {
    title: 'Reliquidation focus tracker: top 25 partly-liquidated Aave V3 accounts, 2026-12-22',
    followUpDoc: FOLLOW_UP,
    snapshotBlock: since.meta.toBlock,
    snapshotTimeLa: since.meta.readTimeAmericaLosAngeles,
    snapshotTimeUtc: since.meta.readTimeUtc,
    sourceNote: '`state/reliquidation/since.json` rows from the m283 Etherscan V2 LiquidationCall history',
    headBlock: head.number,
    headBlockHash: head.hash,
    headBlockTimeLa,
    headBlockTimeUtc,
    headBlockHost: head.host,
    readTimeLa,
    readTimeUtc,
    methodA: methodA.info,
    methodB: { host: clientB.host, method: METHOD_B, call: `${addresses.length} eth_calls, one per account` },
    ethUsd,
    ethUsdRaw: ethUsdRaw.toString(),
    ethUsdHosts: topGroup.hosts,
    ethUsdBlock: head.number,
    ethUsdFailures,
    gasUnits: GAS_UNITS_PER_LIQUIDATION,
    gasUnitsSource: GAS_UNITS_SOURCE,
    gasPriceGwei: GAS_PRICE_GWEI,
    liveGasPriceGwei,
    liveGasHost: HOST_A,
    liveGasNote,
    failures,
    result,
  };

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, renderFocusMarkdown(report));
  mkdirSync(dirname(statePath), { recursive: true });
  const state = {
    readTimeUtc,
    readTimeLa,
    headBlock: head.number,
    headBlockHash: head.hash,
    headBlockTimeUtc,
    headBlockHost: head.host,
    snapshotBlock: since.meta.toBlock,
    snapshotTimeUtc: since.meta.readTimeUtc,
    ethUsd,
    ethUsdRaw: ethUsdRaw.toString(),
    ethUsdHosts: topGroup.hosts,
    liveGasPriceGwei,
    gasPriceForWorthTestGwei: GAS_PRICE_GWEI,
    gasUnits: GAS_UNITS_PER_LIQUIDATION,
    gasCostUsd: result.gasCostUsd,
    counts: result.counts,
    failures,
    ethUsdFailures,
    rows: result.rows,
    targets: result.targets.map((row) => row.address),
    notWorthGas: result.notWorthGas.map((row) => row.address),
    unverified: result.unverified.map((row) => row.address),
  };
  writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`);

  console.log(`reliquidation focus: block ${head.number} (${head.hash}) on ${head.host}; read ${readTimeLa} (${readTimeUtc})`);
  console.log(`hosts: method A ${methodA.info.host} (${methodA.info.method}); method B ${clientB.host} (${METHOD_B})`);
  console.log(`ETH/USD ${ethUsd.toFixed(2)} (raw ${ethUsdRaw.toString()}) on ${topGroup.hosts.join(', ')}; gas ${GAS_UNITS_PER_LIQUIDATION} units at ${GAS_PRICE_GWEI} gwei = $${result.gasCostUsd.toFixed(2)}; live spot gas ${liveGasPriceGwei === null ? 'FAILED' : `${liveGasPriceGwei.toPrecision(4)} gwei`}`);
  console.log(`rows ${result.counts.focus}: verified ${result.counts.verified}, targets ${result.counts.targets}, not worth gas ${result.counts.notWorthGas}, unverified or failed ${result.counts.unverified}`);
  const best = result.targets[0];
  if (best !== undefined) {
    console.log(`best: rank ${best.rank} ${best.address} expected 5% bonus $${(best.expectedBonusUsd ?? 0).toFixed(2)} on one send (nominal 5% of debt $${(best.nominalBonusUsd ?? 0).toFixed(2)}), net $${((best.expectedBonusUsd ?? 0) - best.gasCostUsd).toFixed(2)} over gas`);
  }
  for (const row of result.unverified) {
    console.log(`UNVERIFIED/FAILED: rank ${row.rank} ${row.address} status ${row.status} A ${row.readA?.healthFactor ?? 'n/a'} on ${row.readA?.host ?? 'no read'} / B ${row.readB?.healthFactor ?? 'n/a'} on ${row.readB?.host ?? 'no read'} gap ${row.disagreement ?? 'n/a'}`);
  }
  console.log(`failures: ${failures.length === 0 ? 'none' : failures.join('; ')}`);
  console.log(`wrote ${OUT_DOC} and ${STATE_JSON}`);
  process.exitCode = result.counts.focus === limit && result.counts.verified === result.counts.focus ? 0 : 1;
}

main().catch((err: unknown) => {
  console.error(`reliquidation focus FAILED: ${firstLine(err)}`);
  process.exitCode = 1;
});
