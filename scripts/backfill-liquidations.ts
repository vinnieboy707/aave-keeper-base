// PURPOSE: Backfill historical LiquidationCall events into keeper.liquidation_drops across Ethereum, Base and Arbitrum, score them, and store per-chain indicators.
/**
 * Backfill historical LiquidationCall events.
 *
 * Scans LiquidationCall logs over a block range per chain, writes one drop row
 * per event (kind='liquidated') with block and PT time, scores every unscored
 * drop HIT/EARLY/LATE/MISS, and stores per-chain indicators. Re-running is
 * safe: event_key is unique and inserts use resolution=ignore.
 *
 * Progress is stored in keeper.liquidation_backfill_cursor per chain. A re-run
 * resumes after the last scanned block instead of re-scanning the whole range.
 * A scan that aborts marks the cursor status 'failed' at its last scanned block.
 *
 *   npm run liquidations:backfill
 *   npm run liquidations:backfill -- --chain=arbitrum --days=14
 *   npm run liquidations:backfill -- --chain=ethereum --from-block=26700000 --to-block=26760000
 */
import { createPublicClient, http, parseAbiItem, type Address } from 'viem';
import { arbitrum, base, mainnet } from 'viem/chains';
import { evmScoutTargets, requireConfirmed } from '../src/scout-targets.mjs';
import { formatLosAngelesTime } from '../src/health-exact.js';
import { getRows, postRows, type SupabaseConfig } from '../src/supabase.js';
import { computeChainIndicators, type LiquidationEventInput } from '../src/liquidation-indicators.js';
import { scoreDrop, type OracleRule } from '../src/liquidation-oracle.js';
import { DEFAULT_ORACLE_RULE } from '../src/liquidation-oracle.js';
import { advanceCursor, resolveBackfillRange, type BackfillCursor, type BackfillCursorStatus } from '../src/backfill-cursor.js';
import { readRangeWithSplit, readWithHostFallback } from '../src/backfill-rpc.js';

const LIQUIDATION_EVENT = parseAbiItem(
  'event LiquidationCall(address indexed collateralAsset, address indexed debtAsset, address indexed user, uint256 debtToCover, uint256 liquidatedCollateralAmount, address liquidator, bool receiveAToken)',
);
interface ChainSpec {
  name: 'ethereum' | 'base' | 'arbitrum';
  chainId: number;
  viem: typeof mainnet | typeof base | typeof arbitrum;
  blocksPerDay: number;
  defaultDays: number;
  logChunkBlocks: number;
}

const CHAINS: readonly ChainSpec[] = [
  { name: 'ethereum', chainId: 1, viem: mainnet, blocksPerDay: 7200, defaultDays: 7, logChunkBlocks: 500 },
  { name: 'base', chainId: 8453, viem: base, blocksPerDay: 43200, defaultDays: 7, logChunkBlocks: 1000 },
  { name: 'arbitrum', chainId: 42161, viem: arbitrum, blocksPerDay: 345600, defaultDays: 3, logChunkBlocks: 1000 },
];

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
  if (rawUrl === undefined || rawUrl === '') throw new Error('REFUSED MISSING_VALUE: SUPABASE_URL is not set');
  const url = new URL(rawUrl);
  if (url.protocol !== 'https:') throw new Error('REFUSED MISSING_VALUE: SUPABASE_URL must be https');
  const names = ['SUPABASE_SERVICE_PRIVATE', 'SUPABASE_SERVICE_KEY', 'SUPABASE_SECRET_KEY', 'SERVICE_ROLE_KEY', 'SUPABASE_SERVICE_ROLE_KEY'];
  let key = '';
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value !== undefined && value !== '') { key = value; break; }
  }
  if (key === '') throw new Error(`REFUSED MISSING_VALUE: no Supabase service key (${names.join(', ')})`);
  return { url: url.origin, key, profile: 'keeper' };
}

function iso(ms: number): string { return new Date(ms).toISOString(); }

async function insert(cfg: SupabaseConfig, table: string, rows: readonly object[]): Promise<number> {
  if (rows.length === 0) return 0;
  const result = await postRows(cfg, table, rows, { resolution: 'ignore', attempts: 3, retryMs: 500 });
  if (!result.ok) throw new Error(`READ_FAILED: insert into keeper.${table} failed (${result.inserted}/${rows.length}, http ${result.status}): ${result.error ?? 'unknown'}`);
  return result.inserted;
}

async function readTable<T>(cfg: SupabaseConfig, path: string): Promise<T[]> {
  const result = await getRows<T>(cfg, path);
  if (!result.ok) throw new Error(`READ_FAILED: Supabase GET ${path} failed (http ${result.status}): ${result.error}`);
  return result.rows;
}

async function writeCursor(cfg: SupabaseConfig, spec: ChainSpec, fromBlock: number, lastScannedBlock: number, status: BackfillCursorStatus): Promise<void> {
  const row = advanceCursor({ chain: spec.name, chainId: spec.chainId, fromBlock, lastScannedBlock, status });
  const result = await postRows(cfg, 'liquidation_backfill_cursor', [row], { resolution: 'merge', attempts: 3, retryMs: 500 });
  if (!result.ok) throw new Error(`READ_FAILED: backfill cursor upsert failed (http ${result.status}): ${result.error ?? 'unknown'}`);
}

function makeClient(spec: ChainSpec, host: string) {
  return createPublicClient({ chain: spec.viem as typeof mainnet, transport: http(host, { timeout: 20_000, retryCount: 1 }) });
}

/** One client per configured RPC host; reads fall through the list on failure. */
function makeClients(spec: ChainSpec, hosts: readonly string[]) {
  const byHost = new Map<string, ReturnType<typeof makeClient>>();
  for (const host of hosts) byHost.set(host, makeClient(spec, host));
  return byHost;
}

async function main(): Promise<void> {
  const cfg = supabaseCfg();
  const chainFilter = arg('chain');
  const fromBlockArg = arg('from-block');
  const toBlockArg = arg('to-block');
  const daysArg = arg('days');
  const chunkArg = arg('chunk');

  const specs = CHAINS.filter((spec) => chainFilter === null || spec.name === chainFilter);
  if (chainFilter !== null && specs.length === 0) throw new Error(`REFUSED: --chain must be ethereum, base or arbitrum (got ${chainFilter})`);

  const failures: string[] = [];
  for (const spec of specs) {
    const targets = evmScoutTargets(spec.chainId);
    const pool = requireConfirmed(targets.lending.pool, 'lending.pool', targets.chain).address as Address;
    const hosts = targets.rpc.callHosts as readonly string[];
    const clientsByHost = makeClients(spec, hosts);
    const clientFor = (host: string) => {
      const client = clientsByHost.get(host);
      if (client === undefined) throw new Error(`no RPC client for host ${host}`);
      return client;
    };

    let rangeFrom: number | null = null;
    let scannedTo: number | null = null;
    let dropRows: Array<Record<string, unknown>> = [];
    try {
      const head = await readWithHostFallback(`${spec.name} head block`, hosts, (host) => clientFor(host).getBlockNumber());
      const headNumber = Number(head);
      const toBlock = toBlockArg !== null ? Number(toBlockArg) : headNumber;
      const days = daysArg !== null ? Number(daysArg) : spec.defaultDays;
      const defaultFrom = Math.max(0, toBlock - Math.round(days * spec.blocksPerDay));
      const chunkSize = chunkArg !== null ? Number(chunkArg) : spec.logChunkBlocks;

      const cursorRows = await readTable<BackfillCursor>(
        cfg,
        `liquidation_backfill_cursor?select=chain,chain_id,from_block,to_block,status&chain=eq.${spec.name}`,
      );
      const cursor = cursorRows[0] ?? null;
      const range = resolveBackfillRange({
        defaultFrom,
        requestedFrom: fromBlockArg !== null ? Number(fromBlockArg) : null,
        toBlock,
        cursor,
      });
      const fromBlock = range.fromBlock;
      rangeFrom = fromBlock;
      scannedTo = fromBlock - 1;

      if (range.resumed && cursor !== null) {
        console.log(`backfill ${spec.name}: resuming after cursor to_block=${String(cursor.to_block)} (${String(cursor.status)})`);
      }
      if (fromBlock > toBlock) {
        console.log(`backfill ${spec.name}: nothing to scan, cursor already at block ${toBlock}`);
      } else {
        console.log(`backfill ${spec.name}: blocks ${fromBlock}..${toBlock} (chunk ${chunkSize})`);
        await writeCursor(cfg, spec, fromBlock, scannedTo, 'running');
      }

      const blockTimeCache = new Map<number, number>();
      let scanned = 0;
      for (let from = fromBlock; from <= toBlock; from += chunkSize) {
        const to = Math.min(toBlock, from + chunkSize - 1);
        const logs = await readRangeWithSplit({
          from,
          to,
          minBlocks: 10,
          read: (rangeFrom, rangeTo) =>
            readWithHostFallback(`${spec.name} LiquidationCall logs ${rangeFrom}..${rangeTo}`, hosts, (host) =>
              clientFor(host).getLogs({ address: pool, event: LIQUIDATION_EVENT, fromBlock: BigInt(rangeFrom), toBlock: BigInt(rangeTo), strict: false }),
            ),
        });
        const chunkRows: Array<Record<string, unknown>> = [];
        for (const log of logs) {
          const account = log.args.user?.toLowerCase();
          if (typeof account !== 'string' || !/^0x[0-9a-f]{40}$/.test(account)) continue;
          if (log.blockNumber === null || log.transactionHash === null || log.logIndex === null) continue;
          const blockNumber = Number(log.blockNumber);
          let blockMs = blockTimeCache.get(blockNumber);
          if (blockMs === undefined) {
            const blockInfo = await readWithHostFallback(`${spec.name} block ${blockNumber}`, hosts, (host) =>
              clientFor(host).getBlock({ blockNumber: BigInt(blockNumber) }),
            );
            blockMs = Number(blockInfo.timestamp) * 1000;
            blockTimeCache.set(blockNumber, blockMs);
          }
          const txHash = log.transactionHash.toLowerCase();
          const logIndex = Number(log.logIndex);
          const eventKey = `liquidated:${spec.name}:${txHash}:${logIndex}`;
          const collateralAsset = log.args.collateralAsset?.toLowerCase() ?? null;
          const debtAsset = log.args.debtAsset?.toLowerCase() ?? null;
          const liquidator = log.args.liquidator?.toLowerCase() ?? null;
          chunkRows.push({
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
            collateral_asset: collateralAsset,
            debt_asset: debtAsset,
            liquidator,
            source: 'backfill:liquidations',
          });
        }
        // Write the chunk before moving the cursor: a failed insert leaves the
        // cursor at the previous chunk so the next run re-reads this one.
        const insertedChunk = await insert(cfg, 'liquidation_drops', chunkRows);
        dropRows.push(...chunkRows);
        scannedTo = to;
        await writeCursor(cfg, spec, fromBlock, scannedTo, 'running');
        scanned += 1;
        if (scanned % 50 === 0) console.log(`backfill ${spec.name}: scanned ${from}..${to}, last chunk inserted ${insertedChunk}, drops so far ${dropRows.length}`);
      }

      if (fromBlock <= toBlock) {
        await writeCursor(cfg, spec, fromBlock, toBlock, 'complete');
      }
      console.log(`backfill ${spec.name}: inserted ${dropRows.length} drops from blocks ${rangeFrom}..${toBlock}`);

      // Score unscored drops (historical drops have no prior prediction -> MISS).
      const allDrops = await readTable<{
        event_key: string;
        chain: string;
        account: string;
        block: string | number;
        occurred_at: string;
        collateral_asset: string | null;
        debt_asset: string | null;
        liquidator: string | null;
      }>(
        cfg,
        `liquidation_drops?select=event_key,chain,account,block,occurred_at,collateral_asset,debt_asset,liquidator&chain=eq.${spec.name}&kind=eq.liquidated&order=block.asc&limit=50000`,
      );
      const existingScores = await readTable<{ drop_key: string }>(cfg, `liquidation_scorecard?select=drop_key&chain=eq.${spec.name}&limit=50000`);
      const scoredKeys = new Set(existingScores.map((row) => row.drop_key));
      const unscored = allDrops.filter((drop) => !scoredKeys.has(drop.event_key));
      if (unscored.length > 0) {
        const scoreRows = unscored.map((drop) => {
          const key = drop.account.toLowerCase();
          const blockNumber = Number(drop.block);
          const scored = scoreDrop(
            {
              eventKey: drop.event_key,
              chain: drop.chain,
              account: key,
              block: blockNumber,
              occurredAtMs: Date.parse(drop.occurred_at),
              missHint: 'no_prior_read',
            },
            [],
            DEFAULT_ORACLE_RULE as OracleRule,
          );
          return {
            drop_key: scored.dropKey,
            chain: scored.chain,
            account: scored.account,
            drop_block: scored.dropBlock,
            drop_time_pt: scored.dropTimePt,
            actual_drop_at: iso(scored.actualDropAtMs),
            prediction_id: null,
            prediction_block: null,
            prediction_time_pt: null,
            predicted_drop_at: null,
            predicted_hours_to_drop: null,
            lead_time_hours: null,
            score: scored.score,
            miss_reason: scored.missReason,
            rule_version: DEFAULT_ORACLE_RULE.version,
          };
        });
        const insertedScores = await insert(cfg, 'liquidation_scorecard', scoreRows);
        console.log(`backfill ${spec.name}: scored ${insertedScores} drops`);
      }

      // Store indicators from every stored liquidated drop for this chain, so a
      // resumed run covers the full window, not only the blocks read this time.
      const indicatorEvents: LiquidationEventInput[] = allDrops.map((drop) => ({
        chain: spec.name,
        account: drop.account,
        block: Number(drop.block),
        occurredAtMs: Date.parse(drop.occurred_at),
        collateralAsset: drop.collateral_asset,
        debtAsset: drop.debt_asset,
        liquidator: drop.liquidator,
        receiveAToken: null,
      }));
      const blocks = indicatorEvents.map((event) => event.block).filter((v) => Number.isFinite(v));
      const ms = indicatorEvents.map((event) => event.occurredAtMs).filter((v) => Number.isFinite(v));
      const indicators = computeChainIndicators(spec.name, indicatorEvents, {
        fromBlock: blocks.length > 0 ? Math.min(...blocks) : rangeFrom,
        toBlock: blocks.length > 0 ? Math.max(...blocks) : toBlock,
        fromMs: ms.length > 0 ? Math.min(...ms) : null,
        toMs: ms.length > 0 ? Math.max(...ms) : null,
      });
      await insert(cfg, 'liquidation_indicators', [
        {
          chain: indicators.chain,
          computed_at: iso(Date.now()),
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
          rule_version: DEFAULT_ORACLE_RULE.version,
          source: 'backfill:liquidations',
        },
      ]);
      console.log(`backfill ${spec.name}: indicators ${indicatorEvents.length} drops, ${indicators.distinctAccounts} accounts`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // Mark the cursor failed at the last scanned block so the next run resumes there.
      let cursorMarked = false;
      try {
        if (rangeFrom === null) {
          const existing = await readTable<BackfillCursor>(
            cfg,
            `liquidation_backfill_cursor?select=chain,chain_id,from_block,to_block,status&chain=eq.${spec.name}`,
          );
          const row = existing[0];
          if (row !== undefined) {
            await writeCursor(cfg, spec, Number(row.from_block), Number(row.to_block), 'failed');
            cursorMarked = true;
          }
        } else {
          await writeCursor(cfg, spec, rangeFrom, scannedTo ?? rangeFrom - 1, 'failed');
          cursorMarked = true;
        }
      } catch (cursorError) {
        const cursorMessage = cursorError instanceof Error ? cursorError.message : String(cursorError);
        failures.push(`${spec.name}: ${message}; cursor failed status not written: ${cursorMessage}`);
        console.error(`backfill ${spec.name}: FAILED ${message}; cursor failed status not written: ${cursorMessage}`);
        continue;
      }
      const note = cursorMarked ? '; cursor marked failed' : '; no existing cursor to mark failed';
      failures.push(`${spec.name}: ${message}${note}`);
      console.error(`backfill ${spec.name}: FAILED ${message}${note}`);
    }
  }

  if (failures.length > 0) throw new Error(`backfill failed for ${failures.length} chain(s): ${failures.join(' | ')}`);
  console.log('backfill complete');
}

main().catch((error) => {
  console.error(`backfill FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
