// PURPOSE: Always-on liquidation oracle runner: live reads, predictions, drop tracking, scorecard and accuracy report across Ethereum, Base and Arbitrum.
/**
 * Always-on liquidation oracle runner.
 *
 * Reads each chain's fixed watchlist at one pinned block, writes one read per
 * account to keeper.liquidation_reads, writes a prediction row for every
 * debt account in the danger zone that is falling, records real drops at or
 * below 1.00 and LiquidationCall events, and scores every drop HIT, EARLY,
 * LATE or MISS in keeper.liquidation_scorecard. Scorecard misses feed back
 * into the prediction rule. All durable state is in Supabase (keeper schema);
 * no scorecard is kept in a local file.
 *
 * A failed chain read is FAILED and logged, never zero. The loop mode keeps
 * running after a failed cycle; --once exits 1 when any chain is degraded.
 * It holds no signer key, signs nothing and sends no transaction.
 *
 *   npm run liquidations:oracle
 *   npm run liquidations:oracle -- --chain=base
 *   npm run liquidations:oracle -- --loop
 *   npm run liquidations:oracle -- --report
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createPublicClient, http, parseAbi, parseAbiItem, type Address } from 'viem';
import { arbitrum, base, mainnet } from 'viem/chains';
import { evmScoutTargets, requireConfirmed } from '../src/scout-targets.mjs';
import { formatLosAngelesTime, formatScaled } from '../src/health-exact.js';
import { getRows, postRows, type SupabaseConfig } from '../src/supabase.js';
import {
  buildPrediction,
  crossedBelowOne,
  DEFAULT_ORACLE_RULE,
  deriveRuleWithFeedback,
  missReasonForDrop,
  scoreDrop,
  summarizeAccuracy,
  type OracleRule,
  type OracleSample,
  type PredictionRecord,
  type ScoreRow,
  type ScoredPrediction,
} from '../src/liquidation-oracle.js';
import {
  applyIndicatorFeedback,
  computeChainIndicators,
  indicatorSummaryText,
  type ChainIndicators,
  type LiquidationEventInput,
} from '../src/liquidation-indicators.js';

const LIQUIDATION_EVENT = parseAbiItem(
  'event LiquidationCall(address indexed collateralAsset, address indexed debtAsset, address indexed user, uint256 debtToCover, uint256 liquidatedCollateralAmount, address liquidator, bool receiveAToken)',
);
const POOL_ABI = parseAbi([
  'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)',
]);
const USER_RESERVE_ABI = parseAbi([
  'function getUserReserveData(address asset, address user) view returns (uint256 currentATokenBalance, uint256 currentStableDebt, uint256 currentVariableDebt, uint256 principalStableDebt, uint256 scaledVariableDebt, uint256 stableBorrowRate, uint256 liquidityRate, uint40 stableRateLastUpdated, bool usageAsCollateralEnabled)',
]);
const RESERVES_ABI = parseAbi(['function getReservesList() view returns (address[])']);
const BASE_UNIT = 100_000_000;
const MULTICALL_BATCH = 200;
const DEFAULT_INTERVAL_MS = 60_000;
const READ_LIMIT = 50_000;

interface ChainSpec {
  name: 'ethereum' | 'base' | 'arbitrum';
  chainId: number;
  viem: typeof mainnet | typeof base | typeof arbitrum;
  watchlist: string;
  logLookbackBlocks: number;
  logChunkBlocks: number;
}

const CHAINS: readonly ChainSpec[] = [
  {
    name: 'ethereum',
    chainId: 1,
    viem: mainnet,
    watchlist: join('data', 'liquidation-scout', 'watchlist.json'),
    logLookbackBlocks: 600,
    logChunkBlocks: 500,
  },
  {
    name: 'base',
    chainId: 8453,
    viem: base,
    watchlist: join('data', 'liquidation-scout', 'watchlist-base.json'),
    logLookbackBlocks: 3_600,
    logChunkBlocks: 1_000,
  },
  {
    name: 'arbitrum',
    chainId: 42161,
    viem: arbitrum,
    watchlist: join('data', 'liquidation-scout', 'watchlist-arbitrum.json'),
    logLookbackBlocks: 28_800,
    logChunkBlocks: 1_000,
  },
];

interface WatchlistFile {
  chain?: { id?: number; name?: string };
  pool?: string;
  accounts: Array<{ address: string }>;
}

interface LiveReading {
  address: string;
  healthString: string;
  healthRaw: bigint;
  health: number;
  debtBase: bigint;
  debtString: string;
  debtUsd: number;
  collateralUsd: number;
  thresholdBps: number;
  block: number;
}

interface Failure {
  chain: string;
  account: string | null;
  error: string;
}

interface ChainOutcome {
  chain: string;
  ok: boolean;
  checked: number;
  read: number;
  failed: number;
  danger: number;
  predictions: number;
  drops: number;
  scored: number;
  indicators: ChainIndicators | null;
  error: string | null;
}

function arg(name: string, fallback: string | null = null): string | null {
  const eq = process.argv.find((value) => value.startsWith(`--${name}=`));
  if (eq !== undefined) return eq.slice(name.length + 3);
  const index = process.argv.indexOf(`--${name}`);
  if (index !== -1) {
    const next = process.argv[index + 1];
    if (next !== undefined && !next.startsWith('--')) return next;
    return 'true';
  }
  return fallback;
}

function supabaseCfg(): SupabaseConfig {
  const rawUrl = process.env.SUPABASE_URL?.trim();
  if (rawUrl === undefined || rawUrl === '') {
    throw new Error('REFUSED MISSING_VALUE: SUPABASE_URL is not set');
  }
  const url = new URL(rawUrl);
  if (url.protocol !== 'https:') {
    throw new Error('REFUSED MISSING_VALUE: SUPABASE_URL must be https');
  }
  const names = ['SUPABASE_SERVICE_PRIVATE', 'SUPABASE_SERVICE_KEY', 'SUPABASE_SECRET_KEY', 'SERVICE_ROLE_KEY', 'SUPABASE_SERVICE_ROLE_KEY'];
  let key = '';
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value !== undefined && value !== '') {
      key = value;
      break;
    }
  }
  if (key === '') {
    throw new Error(`REFUSED MISSING_VALUE: no Supabase service key (${names.join(', ')})`);
  }
  return { url: url.origin, key, profile: 'keeper' };
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

async function insert(cfg: SupabaseConfig, table: string, rows: readonly object[]): Promise<number> {
  if (rows.length === 0) return 0;
  const result = await postRows(cfg, table, rows, { resolution: 'ignore', attempts: 3, retryMs: 500 });
  if (!result.ok) {
    throw new Error(`READ_FAILED: insert into keeper.${table} failed (${result.inserted}/${rows.length}, http ${result.status}): ${result.error ?? 'unknown'}`);
  }
  return result.inserted;
}

async function readTable<T>(cfg: SupabaseConfig, path: string): Promise<T[]> {
  const result = await getRows<T>(cfg, path);
  if (!result.ok) {
    throw new Error(`READ_FAILED: Supabase GET ${path} failed (http ${result.status}): ${result.error}`);
  }
  return result.rows;
}

function loadWatchlist(spec: ChainSpec, pool: string): WatchlistFile {
  if (!existsSync(spec.watchlist)) {
    throw new Error(`READ_FAILED: watchlist ${spec.watchlist} is missing for ${spec.name}; run npm run scout:${spec.name === 'ethereum' ? 'mainnet' : spec.name}`);
  }
  const parsed = JSON.parse(readFileSync(spec.watchlist, 'utf8')) as WatchlistFile;
  if (!Array.isArray(parsed.accounts) || parsed.accounts.length === 0) {
    throw new Error(`READ_FAILED: watchlist ${spec.watchlist} holds no accounts for ${spec.name}`);
  }
  if (parsed.chain?.id !== undefined && parsed.chain.id !== spec.chainId) {
    throw new Error(`READ_FAILED: watchlist ${spec.watchlist} is chain ${parsed.chain.id}, expected ${spec.chainId}`);
  }
  if (parsed.pool?.toLowerCase() !== pool.toLowerCase()) {
    throw new Error(`READ_FAILED: watchlist ${spec.watchlist} is pool ${String(parsed.pool)}, expected ${pool}`);
  }
  for (const account of parsed.accounts) {
    if (typeof account.address !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(account.address)) {
      throw new Error(`READ_FAILED: watchlist ${spec.watchlist} has an invalid account address`);
    }
  }
  return parsed;
}

function tokenSymbols(targets: ReturnType<typeof evmScoutTargets>): Map<string, string> {
  const map = new Map<string, string>();
  for (const symbol of ['WETH', 'USDC'] as const) {
    const entry = targets.tokens[symbol];
    if (entry.status === 'CONFIRMED') map.set(entry.address.toLowerCase(), symbol);
  }
  return map;
}

function makeClient(spec: ChainSpec, host: string) {
  return createPublicClient({ chain: spec.viem as typeof mainnet, transport: http(host, { timeout: 20_000, retryCount: 1 }) });
}

type RpcClient = ReturnType<typeof makeClient>;

interface ChainRpc {
  host: string;
  client: RpcClient;
}

function makeClients(spec: ChainSpec, hosts: readonly string[]): ChainRpc[] {
  return hosts.map((host) => ({ host, client: makeClient(spec, host) }));
}

function firstLine(error: unknown): string {
  if (error instanceof Error) return error.message.split('\n')[0] ?? error.name ?? 'unknown error';
  return String(error);
}

async function readWithFallback<T>(what: string, clients: readonly ChainRpc[], call: (client: RpcClient) => Promise<T>): Promise<T> {
  let last: unknown;
  for (const entry of clients) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return await call(entry.client);
      } catch (error) {
        last = error;
        if (attempt === 0) await new Promise((done) => setTimeout(done, 800));
      }
    }
  }
  const message = firstLine(last);
  throw new Error(`READ_FAILED: ${what}: ${message}`);
}

function previousReadFor(history: readonly OracleSample[], block: number, healthByBlock?: Map<number, string>): { health: number; healthString: string | null } | null {
  let last: OracleSample | null = null;
  for (const sample of history) {
    if (sample.block < block && (last === null || sample.readAtMs >= last.readAtMs || sample.block > last.block)) last = sample;
  }
  if (last === null) return null;
  const exact = healthByBlock?.get(last.block) ?? null;
  return { health: last.health, healthString: exact };
}

interface DbReadRow {
  chain: string;
  account: string;
  block: number | string;
  read_at: string;
  health: string | number;
  health_raw: string;
  debt_usd: string | number;
}

interface DbPredictionRow {
  id: number | string;
  chain: string;
  account: string;
  block: number | string;
  read_at: string;
  time_pt: string;
  estimated_drop_at: string;
  estimated_hours_to_drop: string | number;
  rule_version: string;
}

interface DbDropRow {
  event_key: string;
  chain: string;
  account: string;
  kind: string;
  block: number | string;
  occurred_at: string;
  time_pt: string;
  previous_health: string | number | null;
  collateral_asset: string | null;
  debt_asset: string | null;
  liquidator: string | null;
}

interface DbScoreRow {
  drop_key: string;
  score: ScoreRow['score'];
  miss_reason: string | null;
}

function newOutcome(chain: string): ChainOutcome {
  return { chain, ok: true, checked: 0, read: 0, failed: 0, danger: 0, predictions: 0, drops: 0, scored: 0, indicators: null, error: null };
}

async function runChain(cfg: SupabaseConfig, spec: ChainSpec, cachedRule: OracleRule, failures: Failure[]): Promise<ChainOutcome> {
  const outcome = newOutcome(spec.name);
  const targets = evmScoutTargets(spec.chainId);
  const pool = requireConfirmed(targets.lending.pool, 'lending.pool', targets.chain).address as Address;
  const dataProvider = requireConfirmed(targets.lending.dataProvider, 'lending.dataProvider', targets.chain).address as Address;
  const watchlist = loadWatchlist(spec, pool);
  outcome.checked = watchlist.accounts.length;
  const clients = makeClients(spec, targets.rpc.callHosts);

  const chainRead = await readWithFallback('eth_chainId', clients, (client) => client.getChainId());
  if (chainRead !== spec.chainId) throw new Error(`READ_FAILED: ${spec.name} endpoint answered chain ${chainRead}, expected ${spec.chainId}`);
  const head = await readWithFallback('eth_blockNumber', clients, (client) => client.getBlockNumber());
  const headNumber = Number(head);
  const headBlock = await readWithFallback('eth_getBlockByNumber', clients, (client) => client.getBlock({ blockNumber: head }));
  const headMs = Number(headBlock.timestamp) * 1000;
  const readAtMs = Date.now();
  const readAtPt = formatLosAngelesTime(readAtMs);

  // 1. Live account reads at one pinned block. A failed read is FAILED, never zero.
  const readings: LiveReading[] = [];
  for (let index = 0; index < watchlist.accounts.length; index += MULTICALL_BATCH) {
    const batch = watchlist.accounts.slice(index, index + MULTICALL_BATCH);
    const contracts = batch.map((account) => ({ address: pool, abi: POOL_ABI, functionName: 'getUserAccountData' as const, args: [account.address as Address] }));
    let results: Array<{ status: 'success'; result: readonly bigint[] } | { status: 'failure'; error: Error }>;
    try {
      results = await readWithFallback(`multicall ${index}`, clients, (client) => client.multicall({ contracts, allowFailure: true, blockNumber: head }));
    } catch (error) {
      const message = firstLine(error);
      for (const account of batch) failures.push({ chain: spec.name, account: account.address.toLowerCase(), error: message });
      outcome.failed += batch.length;
      continue;
    }
    results.forEach((hit, offset) => {
      const account = batch[offset];
      if (account === undefined) return;
      if (hit.status !== 'success') {
        const message = firstLine(hit.error);
        failures.push({ chain: spec.name, account: account.address.toLowerCase(), error: message });
        outcome.failed += 1;
        return;
      }
      const [collateralBase, debtBase, , threshold, , rawHealth] = hit.result;
      if (typeof collateralBase !== 'bigint' || typeof debtBase !== 'bigint' || typeof rawHealth !== 'bigint') {
        failures.push({ chain: spec.name, account: account.address.toLowerCase(), error: 'malformed getUserAccountData result' });
        outcome.failed += 1;
        return;
      }
      if (debtBase === 0n) {
        outcome.read += 1;
        return;
      }
      const healthString = formatScaled(rawHealth, 18);
      const health = Number(healthString);
      if (!Number.isFinite(health) || health <= 0 || health > 100) {
        const message = `unusable health factor ${healthString} with debt ${debtBase.toString()}`;
        failures.push({ chain: spec.name, account: account.address.toLowerCase(), error: message });
        outcome.failed += 1;
        return;
      }
      outcome.read += 1;
      readings.push({
        address: account.address.toLowerCase(),
        healthString,
        healthRaw: rawHealth,
        health,
        debtBase,
        debtString: formatScaled(debtBase, 8),
        debtUsd: Number(debtBase) / BASE_UNIT,
        collateralUsd: Number(collateralBase) / BASE_UNIT,
        thresholdBps: Number(threshold),
        block: headNumber,
      });
    });
  }

  // 2. Collateral and debt mix for accounts in the danger zone only.
  const dangerCandidates = readings.filter((row) => row.health < cachedRule.dangerZone);
  const mixByAccount = new Map<string, { coll: string[]; debt: string[] }>();
  if (dangerCandidates.length > 0) {
    try {
      const reserves = await readWithFallback('getReservesList', clients, (client) => client.readContract({ address: pool, abi: RESERVES_ABI, functionName: 'getReservesList' }));
      if (reserves.length === 0) console.error(`liquidation-oracle ${spec.name} reserve read FAILED: getReservesList returned no reserves`);
      const symbols = tokenSymbols(targets);
      for (const row of dangerCandidates) {
        const contracts = reserves.map((asset) => ({ address: dataProvider, abi: USER_RESERVE_ABI, functionName: 'getUserReserveData' as const, args: [asset, row.address as Address] }));
        try {
          const results = await readWithFallback(`getUserReserveData ${row.address}`, clients, (client) => client.multicall({ contracts, allowFailure: true, blockNumber: head }));
          const failedResults = results.filter((hit) => hit.status !== 'success').length;
          if (failedResults > 0) {
            console.error(`liquidation-oracle ${spec.name} mix FAILED for ${row.address}: ${failedResults} of ${results.length} reserve reads failed`);
          }
          const coll: string[] = [];
          const debt: string[] = [];
          results.forEach((hit, index) => {
            if (hit.status !== 'success') return;
            const asset = reserves[index];
            if (asset === undefined) return;
            const label = symbols.get(asset.toLowerCase()) ?? asset.toLowerCase();
            const [aBalance, stableDebt, variableDebt] = hit.result;
            if (typeof aBalance === 'bigint' && aBalance > 0n) coll.push(label);
            if (typeof stableDebt === 'bigint' && typeof variableDebt === 'bigint' && stableDebt + variableDebt > 0n) debt.push(label);
          });
          mixByAccount.set(row.address, { coll, debt });
        } catch (error) {
          console.error(`liquidation-oracle ${spec.name} mix FAILED for ${row.address}: ${firstLine(error)}`);
          mixByAccount.set(row.address, { coll: [], debt: [] });
        }
      }
    } catch (error) {
      console.error(`liquidation-oracle ${spec.name} reserve read FAILED: ${firstLine(error)}; mixes stay empty`);
    }
  }

  // 3. Persist every successful read (append-only).
  const readRows = readings.map((row) => ({
    chain: spec.name,
    chain_id: spec.chainId,
    account: row.address,
    block: row.block,
    read_at: iso(readAtMs),
    read_at_pt: readAtPt,
    health: row.healthString,
    health_raw: row.healthRaw.toString(),
    debt_usd: row.debtString,
    collateral_usd: row.collateralUsd.toFixed(8),
    liquidation_threshold_bps: row.thresholdBps,
    block_time: iso(headMs),
    source: 'scripts/liquidation-oracle.ts',
  }));
  await insert(cfg, 'liquidation_reads', readRows);

  // 4. Recent history from Supabase for the trend.
  const cutoffMs = readAtMs - cachedRule.maxHistoryHours * 3_600_000 - 3_600_000;
  const priorRows = await readTable<DbReadRow>(
    cfg,
    `liquidation_reads?select=chain,account,block,read_at,health,health_raw,debt_usd&chain=eq.${spec.name}&read_at=gte.${encodeURIComponent(iso(cutoffMs))}&order=read_at.asc&limit=${READ_LIMIT}`,
  );
  const historyByAccount = new Map<string, OracleSample[]>();
  const healthStringByAccountBlock = new Map<string, Map<number, string>>();
  for (const row of priorRows) {
    const key = row.account.toLowerCase();
    const list = historyByAccount.get(key) ?? [];
    list.push({ block: Number(row.block), readAtMs: Date.parse(row.read_at), health: Number(row.health) });
    historyByAccount.set(key, list);
    const map = healthStringByAccountBlock.get(key) ?? new Map<number, string>();
    map.set(Number(row.block), String(row.health_raw));
    healthStringByAccountBlock.set(key, map);
  }

  // 5. Predictions for accounts in the danger zone that are falling.
  const predictions: PredictionRecord[] = [];
  const predictionRows: Array<Record<string, unknown>> = [];
  for (const row of readings) {
    const mix = mixByAccount.get(row.address) ?? { coll: [], debt: [] };
    const outcomePrediction = buildPrediction(
      {
        chain: spec.name,
        chainId: spec.chainId,
        account: row.address,
        block: row.block,
        readAtMs,
        health: row.health,
        debtUsd: row.debtUsd,
        collateralUsd: row.collateralUsd,
        collMix: mix.coll,
        debtMix: mix.debt,
        history: historyByAccount.get(row.address) ?? [],
      },
      cachedRule,
    );
    if (outcomePrediction.prediction === null) continue;
    const p = outcomePrediction.prediction;
    predictions.push(p);
    predictionRows.push({
      chain: p.chain,
      chain_id: p.chainId,
      account: p.account,
      block: p.block,
      read_at: iso(p.readAtMs),
      time_pt: p.timePt,
      health: row.healthString,
      debt_usd: row.debtString,
      collateral_usd: p.collateralUsd === null ? null : p.collateralUsd.toFixed(8),
      collateral_mix: p.collMix,
      debt_mix: p.debtMix,
      trend_per_hour: p.trendPerHour.toExponential(12),
      trend_window_hours: p.trendWindowHours.toFixed(6),
      samples: p.samples,
      estimated_hours_to_drop: p.estimatedHoursToDrop.toFixed(6),
      estimated_drop_at: iso(p.estimatedDropAtMs),
      estimated_drop_time_pt: p.estimatedDropTimePt,
      confidence: p.confidence.toFixed(4),
      rule_version: p.ruleVersion,
    });
  }
  const insertedPredictions = await insert(cfg, 'liquidation_predictions', predictionRows);
  outcome.predictions = predictions.length;
  outcome.danger = predictions.length;

  // 6. Real drops at or below 1.00 from fresh reads.
  const dropRows: Array<Record<string, unknown>> = [];
  const hintByKey = new Map<string, string>();
  for (const row of readings) {
    if (row.health > 1) continue;
    const history = historyByAccount.get(row.address) ?? [];
    const previous = previousReadFor(history, row.block, healthStringByAccountBlock.get(row.address));
    if (!crossedBelowOne(previous?.health ?? null, row.health)) continue;
    const eventKey = `crossed_below_one:${spec.name}:${row.address}:${row.block}`;
    const historyBefore = history.filter((sample) => sample.block < row.block);
    const hint = predictions.some((p) => p.account === row.address && p.block === row.block)
      ? null
      : missReasonForDrop({ chain: spec.name, account: row.address, block: row.block }, historyBefore, cachedRule);
    if (hint !== null) hintByKey.set(eventKey, hint);
    dropRows.push({
      event_key: eventKey,
      chain: spec.name,
      chain_id: spec.chainId,
      account: row.address,
      kind: 'crossed_below_one',
      block: row.block,
      tx_hash: null,
      log_index: null,
      occurred_at: iso(headMs),
      time_pt: formatLosAngelesTime(headMs),
      health: row.healthString,
      debt_usd: row.debtString,
      previous_health: previous?.healthString ?? (previous === null ? null : previous.health.toString()),
      source: 'liquidation_oracle:read',
    });
  }

  // 7. LiquidationCall events since the last cursor, with block time.
  let cursorFailed: string | null = null;
  try {
    const cursorRows = await readTable<{ last_block: string | number }>(cfg, `liquidation_oracle_cursor?select=last_block&chain=eq.${spec.name}`);
    const cursorBlock = cursorRows[0] === undefined ? null : Number(cursorRows[0].last_block);
    const fromBlock = cursorBlock === null ? Math.max(0, headNumber - spec.logLookbackBlocks) : cursorBlock + 1;
    const blockTimeCache = new Map<number, number>();
    if (fromBlock <= headNumber) {
      for (let from = fromBlock; from <= headNumber; from += spec.logChunkBlocks) {
        const to = Math.min(headNumber, from + spec.logChunkBlocks - 1);
        const logs = await readWithFallback(`LiquidationCall logs ${from}..${to}`, clients, (client) =>
          client.getLogs({ address: pool, event: LIQUIDATION_EVENT, fromBlock: BigInt(from), toBlock: BigInt(to), strict: false }),
        );
        for (const log of logs) {
          const account = log.args.user?.toLowerCase();
          if (typeof account !== 'string' || !/^0x[0-9a-f]{40}$/.test(account)) continue;
          if (log.blockNumber === null || log.transactionHash === null || log.logIndex === null) continue;
          const blockNumber = Number(log.blockNumber);
          let blockMs = blockTimeCache.get(blockNumber);
          if (blockMs === undefined) {
            const blockInfo = await readWithFallback(`block ${blockNumber}`, clients, (client) => client.getBlock({ blockNumber: BigInt(blockNumber) }));
            blockMs = Number(blockInfo.timestamp) * 1000;
            blockTimeCache.set(blockNumber, blockMs);
          }
          const txHash = log.transactionHash.toLowerCase();
          const logIndex = Number(log.logIndex);
          const eventKey = `liquidated:${spec.name}:${txHash}:${logIndex}`;
          const history = historyByAccount.get(account) ?? [];
          const historyBefore = history.filter((sample) => sample.block < blockNumber);
          const hint = missReasonForDrop({ chain: spec.name, account, block: blockNumber }, historyBefore, cachedRule);
          if (!predictions.some((p) => p.account === account && p.block < blockNumber)) hintByKey.set(eventKey, hint);
          dropRows.push({
            event_key: eventKey,
            chain: spec.name,
            chain_id: spec.chainId,
            account,
            kind: 'liquidated',
            block: blockNumber,
            tx_hash: txHash,
            log_index: logIndex,
            occurred_at: iso(blockMs),
            time_pt: formatLosAngelesTime(blockMs),
            health: null,
            debt_usd: null,
            previous_health: null,
            source: 'liquidation_oracle:LiquidationCall',
          });
        }
      }
    }
    const insertedDrops = await insert(cfg, 'liquidation_drops', dropRows);
    outcome.drops = insertedDrops;
    const cursor = await postRows(
      cfg,
      'liquidation_oracle_cursor',
      [{ chain: spec.name, chain_id: spec.chainId, last_block: headNumber }],
      { resolution: 'merge', attempts: 3, retryMs: 500 },
    );
    if (!cursor.ok) throw new Error(`READ_FAILED: cursor upsert failed: ${cursor.error ?? 'unknown'}`);
  } catch (error) {
    cursorFailed = firstLine(error);
    outcome.ok = false;
    outcome.error = cursorFailed;
    failures.push({ chain: spec.name, account: null, error: cursorFailed });
    if (dropRows.length > 0) {
      try {
        outcome.drops = await insert(cfg, 'liquidation_drops', dropRows);
      } catch (insertError) {
        failures.push({ chain: spec.name, account: null, error: firstLine(insertError) });
      }
    }
  }

  // 8. Score every drop that has no scorecard row yet.
  const allDrops = await readTable<DbDropRow>(
    cfg,
    `liquidation_drops?select=event_key,chain,account,kind,block,occurred_at,time_pt,previous_health&chain=eq.${spec.name}&order=block.asc&limit=${READ_LIMIT}`,
  );
  const existingScores = await readTable<DbScoreRow>(cfg, `liquidation_scorecard?select=drop_key,score,miss_reason&chain=eq.${spec.name}&limit=${READ_LIMIT}`);
  const scoredKeys = new Set(existingScores.map((row) => row.drop_key));
  const unscored = allDrops.filter((drop) => !scoredKeys.has(drop.event_key));
  if (unscored.length > 0) {
    const predictionRowsAll = await readTable<DbPredictionRow>(
      cfg,
      `liquidation_predictions?select=id,chain,account,block,read_at,time_pt,estimated_drop_at,estimated_hours_to_drop,rule_version&chain=eq.${spec.name}&order=block.asc&limit=${READ_LIMIT}`,
    );
    const predictionsByAccount = new Map<string, ScoredPrediction[]>();
    for (const row of predictionRowsAll) {
      const key = row.account.toLowerCase();
      const list = predictionsByAccount.get(key) ?? [];
      list.push({
        id: row.id,
        chain: row.chain,
        account: key,
        block: Number(row.block),
        readAtMs: Date.parse(row.read_at),
        timePt: row.time_pt,
        estimatedDropAtMs: Date.parse(row.estimated_drop_at),
        estimatedHoursToDrop: Number(row.estimated_hours_to_drop),
        ruleVersion: row.rule_version,
      });
      predictionsByAccount.set(key, list);
    }
    const scoreRows: Array<Record<string, unknown>> = [];
    for (const drop of unscored) {
      const key = drop.account.toLowerCase();
      const blockNumber = Number(drop.block);
      const dropPredictions = predictionsByAccount.get(key) ?? [];
      let hint = hintByKey.get(drop.event_key) ?? null;
      if (hint === null && !dropPredictions.some((p) => p.block < blockNumber)) {
        const history = historyByAccount.get(key) ?? [];
        const historyBefore = history.filter((sample) => sample.block < blockNumber);
        hint = missReasonForDrop({ chain: spec.name, account: key, block: blockNumber }, historyBefore, cachedRule);
      }
      const scored = scoreDrop(
        {
          eventKey: drop.event_key,
          chain: drop.chain,
          account: key,
          block: blockNumber,
          occurredAtMs: Date.parse(drop.occurred_at),
          missHint: hint,
        },
        dropPredictions,
        cachedRule,
      );
      scoreRows.push({
        drop_key: scored.dropKey,
        chain: scored.chain,
        account: scored.account,
        drop_block: scored.dropBlock,
        drop_time_pt: scored.dropTimePt,
        actual_drop_at: iso(scored.actualDropAtMs),
        prediction_id: scored.predictionId,
        prediction_block: scored.predictionBlock,
        prediction_time_pt: scored.predictionTimePt,
        predicted_drop_at: scored.predictedDropAtMs === null ? null : iso(scored.predictedDropAtMs),
        predicted_hours_to_drop: scored.predictedHoursToDrop,
        lead_time_hours: scored.leadTimeHours,
        score: scored.score,
        miss_reason: scored.missReason,
        rule_version: scored.ruleVersion,
      });
    }
    outcome.scored = await insert(cfg, 'liquidation_scorecard', scoreRows);
  }
  // 9. Per-chain indicators from every recorded drop, stored durably and reported.
  try {
    const indicatorEvents: LiquidationEventInput[] = allDrops.map((drop) => ({
      chain: drop.chain,
      account: drop.account,
      block: Number(drop.block),
      occurredAtMs: Date.parse(drop.occurred_at),
      collateralAsset: drop.collateral_asset,
      debtAsset: drop.debt_asset,
      liquidator: drop.liquidator,
      receiveAToken: null,
    }));
    const blocks = allDrops.map((drop) => Number(drop.block)).filter((value) => Number.isFinite(value));
    const ms = allDrops.map((drop) => Date.parse(drop.occurred_at)).filter((value) => Number.isFinite(value));
    const indicators = computeChainIndicators(spec.name, indicatorEvents, {
      fromBlock: blocks.length > 0 ? Math.min(...blocks) : null,
      toBlock: blocks.length > 0 ? Math.max(...blocks) : null,
      fromMs: ms.length > 0 ? Math.min(...ms) : null,
      toMs: ms.length > 0 ? Math.max(...ms) : null,
    });
    outcome.indicators = indicators;
    await insert(cfg, 'liquidation_indicators', [
      {
        chain: indicators.chain,
        computed_at: iso(readAtMs),
        window_from_block: indicators.windowFromBlock,
        window_to_block: indicators.windowToBlock,
        window_from_ms: indicators.windowFromMs,
        window_to_ms: indicators.windowToMs,
        total_liquidations: indicators.totalLiquidations,
        distinct_accounts: indicators.distinctAccounts,
        distinct_liquidators: indicators.distinctLiquidators,
        collateral_assets: indicators.collateralAssets,
        debt_assets: indicators.debtAssets,
        hour_distribution: indicators.hourDistribution,
        adjustments: [],
        rule_version: cachedRule.version,
        source: 'scripts/liquidation-oracle.ts',
      },
    ]);
    console.log(`liquidation-oracle indicators: ${indicatorSummaryText(indicators)}`);
  } catch (error) {
    console.error(`liquidation-oracle ${spec.name} indicators FAILED: ${firstLine(error)}`);
  }
  if (outcome.failed > 0) outcome.ok = false;
  if (insertedPredictions !== predictions.length) outcome.ok = false;
  return outcome;
}

export function dangerListText(outcomes: readonly Pick<ChainOutcome, 'chain' | 'danger'>[]): string {
  if (outcomes.length === 0) return 'NOT READ (report only; no chain read)';
  const dangerTotal = outcomes.reduce((sum, item) => sum + item.danger, 0);
  return `${dangerTotal} (${outcomes.map((item) => `${item.chain}=${item.danger}`).join(', ')})`;
}

function printReport(
  outcomes: readonly ChainOutcome[],
  accuracy: ReturnType<typeof summarizeAccuracy>,
  rule: OracleRule,
  feedbackAdjustments: readonly string[],
  failures: readonly Failure[],
): void {
  console.log(
    `liquidation-oracle accuracy: n=${accuracy.total} HIT=${accuracy.hits} EARLY=${accuracy.early} LATE=${accuracy.late} MISS=${accuracy.misses} hitRate=${accuracy.hitRate === null ? 'n/a' : accuracy.hitRate.toFixed(4)}`,
  );
  console.log(
    `liquidation-oracle lead time: average HIT lead ${accuracy.averageLeadHoursHit === null ? 'n/a' : `${accuracy.averageLeadHoursHit.toFixed(2)} h`} (n=${accuracy.hitSamples}); average matched lead ${accuracy.averageLeadHoursMatched === null ? 'n/a' : `${accuracy.averageLeadHoursMatched.toFixed(2)} h`} (n=${accuracy.matchedSamples})`,
  );
  const reasons = Object.entries(accuracy.missReasons)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([reason, count]) => `${reason}=${count}`)
    .join(', ');
  console.log(`liquidation-oracle miss reasons: ${reasons === '' ? 'none' : reasons}`);
  console.log(`liquidation-oracle rule: ${rule.version} dangerZone=${rule.dangerZone} minFallPerHour=${rule.minFallPerHour} maxHistoryHours=${rule.maxHistoryHours}${feedbackAdjustments.length > 0 ? ` adjustments=${feedbackAdjustments.join(';')}` : ''}`);
  console.log(`liquidation-oracle danger list: ${dangerListText(outcomes)}`);
  for (const item of outcomes) {
    console.log(
      `liquidation-oracle ${item.chain}: ${item.ok ? 'OK' : 'FAILED'} checked=${item.checked} read=${item.read} failed=${item.failed} danger=${item.danger} predictions=${item.predictions} drops=${item.drops} scored=${item.scored}${item.error === null ? '' : ` error=${item.error}`}`,
    );
  }
  const indicatorLines = outcomes
    .map((item) => (item.indicators === null ? null : `liquidation-oracle chain_indicators: ${indicatorSummaryText(item.indicators)}`))
    .filter((line): line is string => line !== null);
  for (const line of indicatorLines) console.log(line);
  if (failures.length > 0) {
    console.log(`liquidation-oracle failed reads: ${failures.length} (first: ${failures[0]?.chain}/${failures[0]?.account ?? 'chain'} ${failures[0]?.error ?? ''})`);
  }
}

async function scorecardRows(cfg: SupabaseConfig): Promise<DbScoreRow[]> {
  return readTable<DbScoreRow>(cfg, `liquidation_scorecard?select=drop_key,score,miss_reason&order=id.asc&limit=${READ_LIMIT}`);
}

async function loadIndicators(cfg: SupabaseConfig, chains: readonly string[]): Promise<Map<string, ChainIndicators>> {
  const result = new Map<string, ChainIndicators>();
  for (const chain of chains) {
    const drops = await readTable<DbDropRow>(
      cfg,
      `liquidation_drops?select=event_key,chain,account,kind,block,occurred_at,collateral_asset,debt_asset,liquidator&chain=eq.${chain}&order=block.asc&limit=${READ_LIMIT}`,
    );
    const events: LiquidationEventInput[] = drops.map((drop) => ({
      chain: drop.chain,
      account: drop.account,
      block: Number(drop.block),
      occurredAtMs: Date.parse(drop.occurred_at),
      collateralAsset: drop.collateral_asset,
      debtAsset: drop.debt_asset,
      liquidator: drop.liquidator,
      receiveAToken: null,
    }));
    const blocks = drops.map((drop) => Number(drop.block)).filter((value) => Number.isFinite(value));
    const ms = drops.map((drop) => Date.parse(drop.occurred_at)).filter((value) => Number.isFinite(value));
    const indicators = computeChainIndicators(chain, events, {
      fromBlock: blocks.length > 0 ? Math.min(...blocks) : null,
      toBlock: blocks.length > 0 ? Math.max(...blocks) : null,
      fromMs: ms.length > 0 ? Math.min(...ms) : null,
      toMs: ms.length > 0 ? Math.max(...ms) : null,
    });
    result.set(chain, indicators);
  }
  return result;
}

async function runOnce(cfg: SupabaseConfig, chainFilter: string | null, reportOnly: boolean): Promise<number> {
  const priorScores = await scorecardRows(cfg);
  const missFeedback = deriveRuleWithFeedback(
    priorScores.map((row) => ({ score: row.score, missReason: row.miss_reason })),
    DEFAULT_ORACLE_RULE,
  );
  const chainNames = CHAINS.filter((spec) => chainFilter === null || spec.name === chainFilter).map((spec) => spec.name);
  const indicatorsByChain = await loadIndicators(cfg, chainNames);
  // Apply indicators on top of the miss-feedback rule, per chain aggregate (use the first chain's indicators for a shared rule; keep separate adjustments named).
  let rule = missFeedback.rule;
  const indicatorAdjustments: string[] = [];
  for (const chain of chainNames) {
    const indicators = indicatorsByChain.get(chain);
    if (indicators === undefined) continue;
    const adjusted = applyIndicatorFeedback(indicators, rule);
    // Only widen, never narrow, across chains.
    rule = {
      ...rule,
      dangerZone: Math.max(rule.dangerZone, adjusted.rule.dangerZone),
      minFallPerHour: Math.min(rule.minFallPerHour, adjusted.rule.minFallPerHour),
      maxHistoryHours: Math.max(rule.maxHistoryHours, adjusted.rule.maxHistoryHours),
    };
    indicatorAdjustments.push(...adjusted.feedback.adjustments.map((a) => `${chain}:${a}`));
  }
  rule = {
    ...rule,
    version:
      indicatorAdjustments.length === 0
        ? missFeedback.rule.version
        : `${missFeedback.rule.version}+indicators(${indicatorAdjustments.join(',')})`,
  };
  const feedback = missFeedback.feedback;
  const outcomes: ChainOutcome[] = [];
  const failures: Failure[] = [];
  if (!reportOnly) {
    for (const spec of CHAINS) {
      if (chainFilter !== null && spec.name !== chainFilter) continue;
      try {
        const outcome = await runChain(cfg, spec, rule, failures);
        outcomes.push(outcome);
      } catch (error) {
        const message = firstLine(error);
        const outcome = newOutcome(spec.name);
        outcome.ok = false;
        outcome.error = message;
        outcomes.push(outcome);
        failures.push({ chain: spec.name, account: null, error: message });
        console.error(`liquidation-oracle ${spec.name} FAILED: ${message}`);
      }
    }
  }
  const fullScores = await readTable<{
    drop_key: string;
    chain: string;
    account: string;
    drop_block: string | number;
    actual_drop_at: string;
    drop_time_pt: string;
    prediction_id: string | number | null;
    prediction_block: string | number | null;
    prediction_time_pt: string | null;
    predicted_drop_at: string | null;
    predicted_hours_to_drop: string | number | null;
    lead_time_hours: string | number | null;
    score: ScoreRow['score'];
    miss_reason: string | null;
    rule_version: string;
  }>(cfg, `liquidation_scorecard?select=*&order=id.asc&limit=${READ_LIMIT}`);
  const fullAccuracy = summarizeAccuracy(
    fullScores.map((row) => ({
      dropKey: row.drop_key,
      chain: row.chain,
      account: row.account,
      dropBlock: Number(row.drop_block),
      actualDropAtMs: Date.parse(row.actual_drop_at),
      dropTimePt: row.drop_time_pt,
      predictionId: row.prediction_id,
      predictionBlock: row.prediction_block === null ? null : Number(row.prediction_block),
      predictionTimePt: row.prediction_time_pt,
      predictedDropAtMs: row.predicted_drop_at === null ? null : Date.parse(row.predicted_drop_at),
      predictedHoursToDrop: row.predicted_hours_to_drop === null ? null : Number(row.predicted_hours_to_drop),
      leadTimeHours: row.lead_time_hours === null ? null : Number(row.lead_time_hours),
      score: row.score,
      missReason: row.miss_reason,
      ruleVersion: row.rule_version,
    })),
  );
  printReport(outcomes, fullAccuracy, rule, [...feedback.adjustments, ...indicatorAdjustments], failures);
  if (reportOnly) return 0;
  return outcomes.every((item) => item.ok) ? 0 : 1;
}

async function main(): Promise<void> {
  const cfg = supabaseCfg();
  const chainFilter = arg('chain');
  if (chainFilter !== null && !CHAINS.some((item) => item.name === chainFilter)) {
    throw new Error(`REFUSED MISSING_VALUE: --chain must be ethereum, base or arbitrum (got ${chainFilter})`);
  }
  const reportOnly = arg('report') === 'true';
  if (reportOnly) {
    process.exitCode = await runOnce(cfg, chainFilter, true);
    return;
  }
  const loop = arg('loop') === 'true';
  const intervalRaw = arg('interval-ms', process.env.LIQUIDATION_ORACLE_INTERVAL_MS ?? String(DEFAULT_INTERVAL_MS));
  const intervalMs = Number(intervalRaw);
  if (!Number.isInteger(intervalMs) || intervalMs < 5_000) {
    throw new Error(`REFUSED MISSING_VALUE: interval must be an integer >= 5000 ms (got ${String(intervalRaw)})`);
  }
  if (!loop) {
    process.exitCode = await runOnce(cfg, chainFilter, false);
    return;
  }
  let stopping = false;
  process.on('SIGTERM', () => {
    stopping = true;
  });
  process.on('SIGINT', () => {
    stopping = true;
  });
  console.log(`liquidation-oracle loop: chains=${CHAINS.map((item) => item.name).join(',')} intervalMs=${intervalMs}`);
  while (!stopping) {
    try {
      await runOnce(cfg, chainFilter, false);
    } catch (error) {
      const message = firstLine(error);
      console.error(`liquidation-oracle loop FAILED: ${message}`);
    }
    const until = Date.now() + intervalMs;
    while (!stopping && Date.now() < until) {
      await new Promise((done) => setTimeout(done, Math.min(1_000, until - Date.now())));
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    const message = firstLine(error);
    console.error(`liquidation-oracle FAILED: ${message}`);
    process.exit(1);
  });
}
