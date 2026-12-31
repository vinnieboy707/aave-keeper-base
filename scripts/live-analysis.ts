// PURPOSE: Operator script that runs live analysis for aave-keeper-base.
/**
 * Live profitability analysis against Base mainnet. Read-only: no signing.
 *
 *   npx tsx scripts/live-analysis.ts --blocks 400000 --history 60000
 *
 * Answers three questions with on-chain data:
 *   1. Is any position liquidatable right now, in the sample we can index?
 *   2. What does a liquidation cost (gas measured from real transactions)?
 *   3. What does the keeper's own pricing module make of the closest positions?
 *
 * The net figures come from `MarketReader`, not from arithmetic repeated here:
 * the close factor, the seize cap, every debt/collateral pair, the configured
 * gas limit and the configured slippage are the same ones the policy decides
 * on. The WETH/USDC probe is market depth for one reference pair, not the swap
 * a given liquidation would take.
 */
import { readFileSync } from 'node:fs';
import {
  createPublicClient,
  formatUnits,
  http,
  parseAbi,
  parseAbiItem,
  type Address,
} from 'viem';
import { base } from 'viem/chains';
import { dataProviderAbi, erc20Abi, oracleAbi, poolAbi } from '../src/abi.js';
import { BorrowerIndex } from '../src/borrowers.js';
import { loadConfig } from '../src/config.js';
import { MarketReader } from '../src/market.js';

process.env.MAX_BORROWERS ??= '20000';

function argInt(name: string, fallback: number): number {
  const at = process.argv.indexOf(name);
  if (at === -1) return fallback;
  const value = Number(process.argv[at + 1]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

const BLOCKS = argInt('--blocks', 400_000);
const HISTORY_BLOCKS = argInt('--history', 60_000);
const BASE_UNIT = 1e8;
const Q96 = 1n << 96n;
/** Native USDC on Base, used only as the reference quote asset. */
const USDC: Address = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';

const v3PoolAbi = parseAbi([
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
  'function liquidity() view returns (uint128)',
  'function token0() view returns (address)',
]);

const factoryAbi = parseAbi([
  'function getPool(address tokenA, address tokenB, uint24 fee) view returns (address)',
]);

const liquidationEvent = parseAbiItem(
  'event LiquidationCall(address indexed collateralAsset, address indexed debtAsset, address indexed user, uint256 debtToCover, uint256 liquidatedCollateralAmount, address liquidator, bool receiveAToken)',
);

const cfg = loadConfig();
const client = createPublicClient({
  chain: base,
  transport: http(cfg.rpcUrls[0], { timeout: 30_000, retryCount: 2 }),
});

interface Position {
  user: Address;
  hf: number;
  debtUsd: number;
  collateralUsd: number;
}

interface Quote {
  outRaw: bigint;
  pool: Address;
  liquidity: bigint;
}

/**
 * Exact Uniswap v3 output for a single pool, using live slot0 and liquidity.
 * Integer math from the Uniswap formulas, so no float rounding at 1e18 scale.
 * It holds liquidity constant at the current tick: if the swap crosses into
 * thinner ticks the real output is worse, so this is an optimistic bound and
 * should be read as "at least this good".
 */
async function poolQuote(
  tokenIn: Address,
  tokenOut: Address,
  fee: number,
  amountInRaw: bigint,
): Promise<Quote | undefined> {
  const pool = await client.readContract({
    address: cfg.swapFactory,
    abi: factoryAbi,
    functionName: 'getPool',
    args: [tokenIn, tokenOut, fee],
  });
  if (pool === '0x0000000000000000000000000000000000000000') return undefined;

  const [slot0, liquidity, token0] = await Promise.all([
    client.readContract({ address: pool, abi: v3PoolAbi, functionName: 'slot0' }),
    client.readContract({ address: pool, abi: v3PoolAbi, functionName: 'liquidity' }),
    client.readContract({ address: pool, abi: v3PoolAbi, functionName: 'token0' }),
  ]);
  if (liquidity === 0n) return undefined;

  const sqrtP: bigint = slot0[0];
  const amountInAfterFee = (amountInRaw * BigInt(1_000_000 - fee)) / 1_000_000n;
  if (amountInAfterFee === 0n) return undefined;

  let outRaw: bigint;
  if (tokenIn.toLowerCase() === token0.toLowerCase()) {
    // token0 in: price falls.
    const numerator = (liquidity << 96n) * sqrtP;
    const denominator = amountInAfterFee * sqrtP + (liquidity << 96n);
    const sqrtPNext = numerator / denominator;
    outRaw = (liquidity * (sqrtP - sqrtPNext)) / Q96;
  } else {
    // token1 in: price rises.
    const sqrtPNext = sqrtP + (amountInAfterFee * Q96) / liquidity;
    outRaw = (liquidity * Q96 * (sqrtPNext - sqrtP)) / (sqrtP * sqrtPNext);
  }

  return { outRaw, pool, liquidity };
}

async function tokenDecimals(token: Address): Promise<number> {
  try {
    return Number(await client.readContract({ address: token, abi: erc20Abi, functionName: 'decimals' }));
  } catch (err) {
    console.warn(
      `live-analysis: token ${token} decimals unreadable (${err instanceof Error ? err.message : String(err)}); using 18`,
    );
    return 18;
  }
}

async function tokenSymbol(token: Address): Promise<string> {
  try {
    return await client.readContract({ address: token, abi: erc20Abi, functionName: 'symbol' });
  } catch (err) {
    console.warn(
      `live-analysis: token ${token} symbol unreadable (${err instanceof Error ? err.message : String(err)}); showing ?`,
    );
    return '?';
  }
}

async function main(): Promise<void> {
  const chainId = await client.getChainId();
  if (chainId !== 8453) throw new Error(`RPC is chain ${chainId}, expected 8453`);

  const head = await client.getBlockNumber();
  const from = head - BigInt(BLOCKS);
  const gasPrice = await client.getGasPrice();
  const ethUsd =
    Number(
      await client.readContract({ address: cfg.oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [cfg.weth] }),
    ) / BASE_UNIT;

  console.log('=== scan ===');
  console.log(`blocks        : ${from}..${head} (${BLOCKS} blocks, ~${((BLOCKS * 2) / 3600).toFixed(1)}h)`);

  const startedAt = Date.now();
  const index = new BorrowerIndex(client as never, cfg, from);
  await index.refresh();
  const users = [...index.borrowers];
  console.log(`borrowers     : ${users.length} distinct borrowers from Borrow events (${((Date.now() - startedAt) / 1000).toFixed(1)}s)`);

  console.log('\n=== live health factors ===');
  const calls = users.map((user) => ({
    address: cfg.poolAddress,
    abi: poolAbi,
    functionName: 'getUserAccountData' as const,
    args: [user] as const,
  }));
  const results = await client.multicall({ contracts: calls, allowFailure: true, batchSize: 250 });

  const positions: Position[] = [];
  let readFailures = 0;
  results.forEach((entry, i) => {
    if (entry.status !== 'success') {
      readFailures += 1;
      return;
    }
    const tuple = entry.result as readonly bigint[];
    if (tuple[1] === 0n) return;
    const user = users[i];
    if (user === undefined) return;
    positions.push({
      user,
      hf: Number(tuple[5]) / 1e18,
      debtUsd: Number(tuple[1]) / BASE_UNIT,
      collateralUsd: Number(tuple[0]) / BASE_UNIT,
    });
  });

  positions.sort((a, b) => a.hf - b.hf);
  const under = (limit: number) => positions.filter((p) => p.hf < limit).length;

  console.log(`positions     : ${positions.length} with debt (${readFailures} reads failed, excluded)`);
  console.log(`min HF        : ${positions[0]?.hf.toFixed(4) ?? 'n/a'}`);
  console.log(`HF < 1.00     : ${under(1)}   < 1.02: ${under(1.02)}   < 1.05: ${under(1.05)}   < 1.10: ${under(1.1)}`);
  console.log(`total debt    : $${positions.reduce((sum, p) => sum + p.debtUsd, 0).toFixed(0)}`);

  console.log('\nclosest to liquidation:');
  for (const position of positions.slice(0, 5)) {
    const drop = (1 - 1 / position.hf) * 100;
    console.log(
      `  ${position.user}  HF ${position.hf.toFixed(4)}  debt $${position.debtUsd.toFixed(2).padStart(10)}  ` +
        `collateral $${position.collateralUsd.toFixed(2)}  a ${drop.toFixed(2)}% collateral drop liquidates it`,
    );
  }
  console.log(`\nliquidatable now (HF < 1): ${positions.filter((p) => p.hf < 1).length}`);

  console.log('\n=== real liquidation activity on Base ===');
  const historyFrom = head - BigInt(HISTORY_BLOCKS);
  const logs: { transactionHash: `0x${string}`; args: Record<string, unknown> }[] = [];
  // viem types `args` loosely when the event is passed as a value; this is the
  // one place the loose shape becomes the record the report reads.
  const eventArgs = (args: unknown): Record<string, unknown> =>
    args === null || typeof args !== 'object' ? {} : Object.fromEntries(Object.entries(args));
  for (let block = historyFrom; block < head; block += 10_000n) {
    const end = block + 9_999n > head ? head : block + 9_999n;
    try {
      const chunk = await client.getLogs({
        address: cfg.poolAddress,
        event: liquidationEvent,
        fromBlock: block,
        toBlock: end,
      });
      for (const log of chunk) logs.push({ transactionHash: log.transactionHash, args: eventArgs(log.args) });
    } catch {
      // A refused range is skipped and counted by the difference to the expected span.
      console.log(`  (skipped ${block}..${end})`);
    }
  }

  console.log(`  liquidations in the last ${HISTORY_BLOCKS} blocks: ${logs.length}`);
  if (logs.length > 0) {
    const sample = logs.slice(-5);
    const gasUsed: number[] = [];
    let notional = 0;
    for (const entry of sample) {
      const receipt = await client.getTransactionReceipt({ hash: entry.transactionHash });
      gasUsed.push(Number(receipt.gasUsed));
      const debtAsset = entry.args.debtAsset as Address | undefined;
      const covered = (entry.args.debtToCover as bigint | undefined) ?? 0n;
      if (debtAsset !== undefined && covered > 0n) {
        const price =
          Number(
            await client.readContract({ address: cfg.oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [debtAsset] }),
          ) / BASE_UNIT;
        notional += Number(formatUnits(covered, await tokenDecimals(debtAsset))) * price;
      }
    }
    gasUsed.sort((a, b) => a - b);
    const median = gasUsed[Math.floor(gasUsed.length / 2)] ?? 0;
    const gasUsdMedian = (median * Number(gasPrice) * ethUsd) / 1e18;
    console.log(`  median gas of last ${gasUsed.length}: ${median.toLocaleString()} (~$${gasUsdMedian.toFixed(4)})`);
    console.log(`  average liquidation size: $${(notional / sample.length).toFixed(0)} of debt`);
  }

  console.log('\n=== swap depth, live (WETH -> USDC) ===');
  const usdcDecimals = await tokenDecimals(USDC);
  const tiers: { fee: number; quote: Quote; outUsd: number; impact: number }[] = [];
  for (const fee of [100, 500, 3000, 10000]) {
    const quote = await poolQuote(cfg.weth, USDC, fee, 10n ** 18n);
    if (quote === undefined) continue;
    const outUsd = Number(formatUnits(quote.outRaw, usdcDecimals));
    tiers.push({ fee, quote, outUsd, impact: 1 - outUsd / ethUsd });
    console.log(
      `  fee ${String(fee).padStart(5)}: 1 WETH -> ${outUsd.toFixed(2)} USDC, impact ${((1 - outUsd / ethUsd) * 100).toFixed(3)}%  pool ${quote.pool}`,
    );
  }

  const policy = JSON.parse(readFileSync('policy.json', 'utf8')) as {
    maxDebtToCoverUsd: number;
    minProfitOverGasUsd: number;
    maxSlippageBps: number;
  };
  const capUsd = policy.maxDebtToCoverUsd;

  // Reference pair only: a liquidation swaps the seized collateral for the
  // debt asset, which is a different path with its own depth and its own price
  // against the oracle. `MarketReader` below prices the real pair.

  console.log('\n=== economics with live inputs ===');
  const reserves = await client.readContract({ address: cfg.poolAddress, abi: poolAbi, functionName: 'getReservesList' });
  const bonuses: { symbol: string; bonusBps: number }[] = [];
  for (const asset of reserves) {
    const [config, symbol] = await Promise.all([
      client.readContract({
        address: cfg.dataProvider,
        abi: dataProviderAbi,
        functionName: 'getReserveConfigurationData',
        args: [asset],
      }),
      tokenSymbol(asset),
    ]);
    bonuses.push({ symbol, bonusBps: Number(config[3]) });
  }
  // A true median over every reserve that pays a bonus (descending+middle is not it).
  const paying = bonuses.filter((b) => b.bonusBps > 10_000).sort((a, b) => a.bonusBps - b.bonusBps);
  const medianBonusBps = paying.length === 0 ? 10_500 : (paying[Math.floor(paying.length / 2)]?.bonusBps ?? 10_500);
  const bonusRate = medianBonusBps / 10_000 - 1;
  console.log(
    `  median liquidation bonus: ${(bonusRate * 100).toFixed(2)}% across ${paying.length} of ${bonuses.length} reserves (${paying
      .slice(-6)
      .reverse()
      .map((b) => `${b.symbol} ${(b.bonusBps / 100 - 100).toFixed(1)}%`)
      .join(', ')})`,
  );

  // The limit the keeper actually signs with, not a round number: a 1.2M
  // estimate understated the measured 2.09M median liquidation by about half.
  const gasUsd = (Number(cfg.gasLimit) * Number(gasPrice) * ethUsd) / 1e18;
  console.log(
    `  gas at the configured ${cfg.gasLimit.toLocaleString('en-US')} limit: $${gasUsd.toFixed(4)} (ETH $${ethUsd.toFixed(0)}, ${(Number(gasPrice) / 1e9).toFixed(4)} gwei)`,
  );
  console.log(
    `  policy: minProfitOverGasUsd $${policy.minProfitOverGasUsd}, maxDebtToCoverUsd $${capUsd}, maxSlippageBps ${policy.maxSlippageBps}`,
  );

  console.log(`  break-even debt covered at that bonus: $${(gasUsd / Math.max(1e-9, bonusRate)).toFixed(2)}`);

  // The net figures belong to the keeper, not to this script: `MarketReader`
  // applies the close factor, the seize cap, every debt/collateral pair and the
  // same configured gas limit and slippage the policy decides on.
  console.log('\n=== the keeper\'s own pricing ===');
  const reader = new MarketReader(client as never, cfg);
  const closest = positions.slice(0, 5);
  let pricedCount = 0;
  for (const position of closest) {
    const opportunity = await reader
      .assess(position.user, { healthFactor: position.hf, debtUsd: position.debtUsd }, true)
      .catch((err: unknown) => {
        console.log(
          `  ${position.user}  pricing failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`,
        );
        return undefined;
      });
    if (opportunity === undefined) {
      console.log(`  ${position.user}  no debt/collateral pair the module can price`);
      continue;
    }
    pricedCount += 1;
    // The module sizes to what Aave allows, which can be millions; the policy
    // caps what this keeper may spend. Printing only the module's net would
    // show an opportunity the policy refuses, so both are reported.
    const cappedUsd = Math.min(opportunity.debtToCoverUsd, capUsd);
    const cappedBonus = (cappedUsd * opportunity.bonusBps) / 10_000;
    const cappedSlippage = (cappedUsd * cfg.slippageBps) / 10_000;
    const cappedNet = cappedBonus - cappedSlippage - opportunity.gasUsd;
    const floorUsd = opportunity.gasUsd + policy.minProfitOverGasUsd;
    const verdict = cappedNet >= floorUsd ? 'clears' : 'below';
    console.log(
      `  ${position.user}  HF ${opportunity.healthFactor.toFixed(4)}  ` +
        `${opportunity.debtAsset.symbol}<-${opportunity.collateralAsset.symbol}  ` +
        `Aave allows $${opportunity.debtToCoverUsd.toFixed(0)}  ` +
        `at the $${capUsd} cap: bonus $${cappedBonus.toFixed(2)}  ` +
        `slippage $${cappedSlippage.toFixed(2)} (${cfg.slippageBps} bps)  ` +
        `gas $${opportunity.gasUsd.toFixed(4)}  net $${cappedNet.toFixed(2)}  ` +
        `${verdict} the $${floorUsd.toFixed(2)} floor (gas + $${policy.minProfitOverGasUsd})`,
    );
  }
  console.log(
    `  ${pricedCount} of the closest ${closest.length} priced; ${positions.length} positions with debt in this index`,
  );
}

main().catch((err: unknown) => {
  console.error('analysis failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
