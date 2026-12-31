// PURPOSE: Operator script that runs records export for aave-keeper-base.
/**
 * Records export: joins every `executed` audit line to its on-chain liquidation
 * and the Aave oracle price at that block, and writes a CSV a filing can use.
 *
 *   npm run records:export                    writes logs/records-<stamp>.csv
 *   npm run records:export -- --json          prints JSON instead of writing
 *   npm run records:export -- --from-block 66000000 --to-block 66300000
 *
 * Read-only: it signs nothing, sends nothing and mutates no state. USD values
 * are computed from `getAssetPrice` at the execution block — the same oracle the
 * protocol used to decide the liquidation — so they are defensible as fair value
 * at execution. They are not an exchange statement and the CSV says so.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createPublicClient, formatEther, formatUnits, http, parseAbi, type Address, type Hex } from 'viem';
import { base } from 'viem/chains';
import { loadConfig } from '../src/config.js';
import { oracleAbi } from '../src/abi.js';
import { formatUsd8, parseExecutions, renderCsv, sumUsd, usd8 } from '../src/records.js';

const liquidationAbi = parseAbi([
  'event LiquidationCall(address indexed collateralAsset, address indexed debtAsset, address indexed user, uint256 debtToCover, uint256 liquidatedCollateralAmount, bool receiveAToken)',
]);
const erc20MetaAbi = parseAbi(['function symbol() view returns (string)', 'function decimals() view returns (uint8)']);

const HEADER = [
  'timestamp_utc',
  'block',
  'tx_hash',
  'borrower',
  'status',
  'collateral_asset',
  'collateral_symbol',
  'collateral_amount',
  'collateral_usd',
  'debt_asset',
  'debt_symbol',
  'debt_amount',
  'debt_usd',
  'gas_used',
  'gas_price_wei',
  'gas_eth',
  'gas_usd',
  'payout_verified',
  'profit_raw_debt_units',
  'note',
];

const WETH: Address = '0x4200000000000000000000000000000000000006';

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

interface Row {
  cells: (string | number | bigint | boolean | null)[];
  collateralUsd8?: bigint;
  debtUsd8?: bigint;
  gasUsd8?: bigint;
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  const json = process.argv.includes('--json');
  const auditPath = process.env.AUDIT_LOG ?? 'logs/audit.jsonl';
  const fromBlock = arg('--from-block') === undefined ? undefined : BigInt(arg('--from-block') as string);
  const toBlock = arg('--to-block') === undefined ? undefined : BigInt(arg('--to-block') as string);

  if (!existsSync(auditPath)) {
    throw new Error(`no audit log at ${auditPath}: there is nothing to export yet (this is not an error in the tool)`);
  }

  const parsed = parseExecutions(readFileSync(auditPath, 'utf8').split('\n'));
  const selected = parsed.records.filter(
    (record) =>
      (fromBlock === undefined || BigInt(record.block) >= fromBlock) && (toBlock === undefined || BigInt(record.block) <= toBlock),
  );

  const client = createPublicClient({ chain: base, transport: http(cfg.rpcUrls[0], { timeout: 30_000, retryCount: 2 }) });
  const priceCache = new Map<string, bigint>();
  const metaCache = new Map<string, { symbol: string; decimals: number }>();

  const priceAt = async (asset: Address, block: bigint): Promise<bigint> => {
    const key = `${asset.toLowerCase()}@${block}`;
    const hit = priceCache.get(key);
    if (hit !== undefined) return hit;
    const price = await client.readContract({
      address: cfg.oracle,
      abi: oracleAbi,
      functionName: 'getAssetPrice',
      args: [asset],
      blockNumber: block,
    });
    priceCache.set(key, price);
    return price;
  };

  const metaAt = async (asset: Address, block: bigint): Promise<{ symbol: string; decimals: number }> => {
    const key = asset.toLowerCase();
    const hit = metaCache.get(key);
    if (hit !== undefined) return hit;
    let symbol = asset.slice(0, 8);
    let decimals = 18;
    try {
      const [s, d] = await Promise.all([
        client.readContract({ address: asset, abi: erc20MetaAbi, functionName: 'symbol', blockNumber: block }),
        client.readContract({ address: asset, abi: erc20MetaAbi, functionName: 'decimals', blockNumber: block }),
      ]);
      symbol = s;
      decimals = Number(d);
    } catch {
      // strict: metadata only; keeps the address label and 18 decimals rather than dropping the row
    }
    const value = { symbol, decimals };
    metaCache.set(key, value);
    return value;
  };

  const rows: Row[] = [];

  for (const record of selected) {
    const block = BigInt(record.block);
    const note: string[] = [];
    let cells: (string | number | bigint | boolean | null)[] = [
      record.ts,
      record.block,
      record.hash,
      record.user,
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      record.gasUsed,
      '',
      '',
      '',
      record.payoutVerified === null ? '' : record.payoutVerified,
      record.profitRaw ?? '',
      '',
    ];

    try {
      const receipt = await client.getTransactionReceipt({ hash: record.hash as Hex });
      const gasPrice = receipt.effectiveGasPrice;
      const gasEth = receipt.gasUsed * gasPrice;

      const logs = await client.getContractEvents({
        address: cfg.poolAddress,
        abi: liquidationAbi,
        eventName: 'LiquidationCall',
        fromBlock: block,
        toBlock: block,
      });
      const hit = logs.find((entry) => entry.transactionHash.toLowerCase() === record.hash.toLowerCase());

      let collateralUsd8: bigint | undefined;
      let debtUsd8: bigint | undefined;
      let gasUsd8: bigint | undefined;

      const wethPrice = await priceAt(WETH, block);
      gasUsd8 = usd8(gasEth, 18, wethPrice);

      if (hit === undefined) {
        note.push('no LiquidationCall in this transaction');
      } else {
        const { collateralAsset, debtAsset, user, debtToCover, liquidatedCollateralAmount } = hit.args as {
          collateralAsset: Address;
          debtAsset: Address;
          user: Address;
          debtToCover: bigint;
          liquidatedCollateralAmount: bigint;
        };
        const [collateralMeta, debtMeta] = await Promise.all([metaAt(collateralAsset, block), metaAt(debtAsset, block)]);
        const [collateralPrice, debtPrice] = await Promise.all([priceAt(collateralAsset, block), priceAt(debtAsset, block)]);
        collateralUsd8 = usd8(liquidatedCollateralAmount, collateralMeta.decimals, collateralPrice);
        debtUsd8 = usd8(debtToCover, debtMeta.decimals, debtPrice);
        if (user.toLowerCase() !== record.user.toLowerCase()) {
          note.push('borrower in the event differs from the audit line');
        }

        cells = [
          record.ts,
          record.block,
          record.hash,
          record.user,
          receipt.status,
          collateralAsset,
          collateralMeta.symbol,
          formatUnits(liquidatedCollateralAmount, collateralMeta.decimals),
          formatUsd8(collateralUsd8),
          debtAsset,
          debtMeta.symbol,
          formatUnits(debtToCover, debtMeta.decimals),
          formatUsd8(debtUsd8),
          receipt.gasUsed.toString(),
          gasPrice.toString(),
          formatEther(gasEth),
          formatUsd8(gasUsd8),
          record.payoutVerified === null ? 'n/a (not flash)' : record.payoutVerified,
          record.profitRaw ?? '',
          note.join('; '),
        ];
      }

      if (hit === undefined) {
        cells[4] = receipt.status;
        cells[13] = receipt.gasUsed.toString();
        cells[14] = gasPrice.toString();
        cells[15] = formatEther(gasEth);
        cells[16] = formatUsd8(gasUsd8);
        cells[19] = note.join('; ');
      }

      rows.push({ cells, collateralUsd8, debtUsd8, gasUsd8 });
    } catch (err) {
      // A failed read is a row with the reason, not a missing row.
      note.push(err instanceof Error ? (err.message.split('\n')[0] ?? '') : String(err));
      cells[19] = note.join('; ');
      rows.push({ cells });
    }
  }

  const totals = sumUsd(rows);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');

  if (json) {
    console.log(
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          auditPath,
          oracle: cfg.oracle,
          priceSource: 'AaveOracle.getAssetPrice at the execution block (USD, 8 decimals)',
          auditLinesSkipped: parsed.skipped,
          duplicatesCollapsed: parsed.duplicates,
          executions: rows.length,
          totals: {
            collateralUsd: formatUsd8(totals.collateralUsd8),
            debtUsd: formatUsd8(totals.debtUsd8),
            gasUsd: formatUsd8(totals.gasUsd8),
          },
          rows: rows.map((row) => Object.fromEntries(HEADER.map((key, index) => [key, row.cells[index] ?? '']))),
        },
        null,
        2,
      ),
    );
    return;
  }

  const out = arg('--out') ?? `logs/records-${stamp}.csv`;
  writeFileSync(out, renderCsv(HEADER, rows.map((row) => row.cells)));
  console.log(`records export: ${rows.length} execution(s) -> ${out}`);
  console.log(`  oracle        : ${cfg.oracle} (price at the execution block)`);
  console.log(`  collateral USD: ${formatUsd8(totals.collateralUsd8)}`);
  console.log(`  debt USD      : ${formatUsd8(totals.debtUsd8)}`);
  console.log(`  gas USD       : ${formatUsd8(totals.gasUsd8)}`);
  if (parsed.skipped > 0) console.log(`  audit lines skipped (unparseable): ${parsed.skipped}`);
  if (parsed.duplicates > 0) console.log(`  duplicate hashes collapsed: ${parsed.duplicates}`);
  if (rows.length === 0) console.log('  nothing executed yet — header-only file written');
  console.log('  values are the protocol oracle at that block, not an exchange statement.');
}

main().catch((err: unknown) => {
  console.error('records export failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
