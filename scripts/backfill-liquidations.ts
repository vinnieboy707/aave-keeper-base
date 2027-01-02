// PURPOSE: Backfill historical LiquidationCall events into keeper.liquidation_drops across Ethereum, Base and Arbitrum, score them, and store per-chain indicators.
/**
 * Backfill historical LiquidationCall events.
 *
 * Scans LiquidationCall logs over a block range per chain, writes one drop row
 * per event (kind='liquidated') with block and PT time, scores every unscored
 * drop HIT/EARLY/LATE/MISS, and stores per-chain indicators. Re-running is
 * safe: event_key is unique and inserts use resolution=ignore.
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

function makeClient(spec: ChainSpec, host: string) {
  return createPublicClient({ chain: spec.viem as typeof mainnet, transport: http(host, { timeout: 20_000, retryCount: 1 }) });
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

  for (const spec of specs) {
    const targets = evmScoutTargets(spec.chainId);
    const pool = requireConfirmed(targets.lending.pool, 'lending.pool', targets.chain).address as Address;
    const hosts = targets.rpc.callHosts as readonly string[];
    const client = makeClient(spec, hosts[0]!);

    const head = await client.getBlockNumber();
    const headNumber = Number(head);
    const toBlock = toBlockArg !== null ? Number(toBlockArg) : headNumber;
    const days = daysArg !== null ? Number(daysArg) : spec.defaultDays;
    const fromBlock = fromBlockArg !== null ? Number(fromBlockArg) : Math.max(0, toBlock - Math.round(days * spec.blocksPerDay));
    const chunkSize = chunkArg !== null ? Number(chunkArg) : spec.logChunkBlocks;

    console.log(`backfill ${spec.name}: blocks ${fromBlock}..${toBlock} (chunk ${chunkSize})`);

    const blockTimeCache = new Map<number, number>();
    const dropRows: Array<Record<string, unknown>> = [];
    let scanned = 0;
    for (let from = fromBlock; from <= toBlock; from += chunkSize) {
      const to = Math.min(toBlock, from + chunkSize - 1);
      const logs = await client.getLogs({ address: pool, event: LIQUIDATION_EVENT, fromBlock: BigInt(from), toBlock: BigInt(to), strict: false });
      for (const log of logs) {
        const account = log.args.user?.toLowerCase();
        if (typeof account !== 'string' || !/^0x[0-9a-f]{40}$/.test(account)) continue;
        if (log.blockNumber === null || log.transactionHash === null || log.logIndex === null) continue;
        const blockNumber = Number(log.blockNumber);
        let blockMs = blockTimeCache.get(blockNumber);
        if (blockMs === undefined) {
          const blockInfo = await client.getBlock({ blockNumber: BigInt(blockNumber) });
          blockMs = Number(blockInfo.timestamp) * 1000;
          blockTimeCache.set(blockNumber, blockMs);
        }
        const txHash = log.transactionHash.toLowerCase();
        const logIndex = Number(log.logIndex);
        const eventKey = `liquidated:${spec.name}:${txHash}:${logIndex}`;
        const collateralAsset = log.args.collateralAsset?.toLowerCase() ?? null;
        const debtAsset = log.args.debtAsset?.toLowerCase() ?? null;
        const liquidator = log.args.liquidator?.toLowerCase() ?? null;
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
          collateral_asset: collateralAsset,
          debt_asset: debtAsset,
          liquidator,
          source: 'backfill:liquidations',
        });
      }
      scanned += 1;
      if (scanned % 50 === 0) console.log(`backfill ${spec.name}: scanned ${from}..${to}, drops so far ${dropRows.length}`);
    }

    const inserted = await insert(cfg, 'liquidation_drops', dropRows);
    console.log(`backfill ${spec.name}: inserted ${inserted} of ${dropRows.length} drops`);

    // Score unscored drops (historical drops have no prior prediction -> MISS).
    const allDrops = await readTable<{ event_key: string; chain: string; account: string; block: string | number; occurred_at: string }>(cfg, `liquidation_drops?select=event_key,chain,account,block,occurred_at&chain=eq.${spec.name}&order=block.asc&limit=50000`);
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

    // Store indicators.
    const indicatorEvents: LiquidationEventInput[] = dropRows.map((row) => ({
      chain: spec.name,
      account: String(row.account),
      block: Number(row.block),
      occurredAtMs: Date.parse(String(row.occurred_at)),
      collateralAsset: (row.collateral_asset as string | null) ?? null,
      debtAsset: (row.debt_asset as string | null) ?? null,
      liquidator: (row.liquidator as string | null) ?? null,
      receiveAToken: null,
    }));
    const blocks = dropRows.map((row) => Number(row.block)).filter((v) => Number.isFinite(v));
    const ms = dropRows.map((row) => Date.parse(String(row.occurred_at))).filter((v) => Number.isFinite(v));
    const indicators = computeChainIndicators(spec.name, indicatorEvents, {
      fromBlock: blocks.length > 0 ? Math.min(...blocks) : (fromBlock ?? null),
      toBlock: blocks.length > 0 ? Math.max(...blocks) : (toBlock ?? null),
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
  }

  console.log('backfill complete');
}

main().catch((error) => {
  console.error(`backfill FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
