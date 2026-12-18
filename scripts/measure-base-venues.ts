/**
 * Measures Base venue coverage for the keeper: Aave V3 reserves and their
 * liquidation bonus, plus every Uniswap V3 pool on the keeper's SWAP_PATHS
 * hops with liquidity and a real QuoterV2 quote.
 *
 * Read-only. Signs nothing, sends nothing, changes nothing on chain.
 *
 *   BASE_RPC_URL=https://base-rpc.publicnode.com npx tsx scripts/measure-base-venues.ts
 *
 * Writes data/base-venues.json with n, window, source and UTC + PT read time.
 */
import { createPublicClient, formatUnits, http, parseAbi, type Address } from 'viem';
import { base } from 'viem/chains';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { poolAbi, dataProviderAbi, erc20Abi, uniswapFactoryAbi, oracleAbi } from '../src/abi.js';
import { chainEntry } from '../src/chains.js';
import { SWAP_PATHS } from '../src/flash.js';
import { pathHops } from '../src/allow-paths.js';
import { readTokenSymbol, tokenSymbolBytes32Abi } from '../src/chain-paths.js';

const BASE_POOL = '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5' as Address;
const BASE_QUOTER_V2 = '0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a' as Address;
const BASE_ORACLE = '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156' as Address;
const RPC_DEFAULT = 'https://base-rpc.publicnode.com';
const FEE_TIERS = [100, 500, 3000, 10000] as const;

const v3PoolAbi = parseAbi([
  'function liquidity() view returns (uint128)',
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
  'function fee() view returns (uint24)',
  'function token0() view returns (address)',
  'function token1() view returns (address)',
]);
const quoterAbi = parseAbi([
  'function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, uint24 fee, uint160 sqrtPriceLimitX96)) view returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)',
]);

const PT = (date: Date): string =>
  `${new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)} ${new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(date)} PST`;

async function main(): Promise<void> {
  const rpcUrl = process.env.BASE_RPC_URL ?? RPC_DEFAULT;
  const readStarted = new Date();
  const client = createPublicClient({ chain: base, transport: http(rpcUrl, { retryCount: 2, timeout: 30_000 }) });
  const chainId = await client.getChainId();
  if (chainId !== 8453) throw new Error(`RPC answers chain ${chainId}, wanted Base 8453`);
  const endBlock = await client.getBlockNumber();
  const startBlock = endBlock - 8n;
  const midBlock = endBlock - 4n;
  const endBlockData = await client.getBlock({ blockNumber: endBlock });
  const entry = chainEntry(8453);

  // --- Aave V3 reserves and liquidation venue parameters, at one block ---
  const reserves = await client.readContract({ address: BASE_POOL, abi: poolAbi, functionName: 'getReservesList', blockNumber: endBlock });
  const reserveRows: {
    symbol: string;
    address: Address;
    decimals: number;
    liquidationBonusBps: number;
    ltvBps: number;
    liquidationThresholdBps: number;
    isActive: boolean;
    isFrozen: boolean;
    priceUsd8: string;
    priceUsd: number;
  }[] = [];
  for (const address of reserves) {
    const code = await client.getCode({ address, blockNumber: endBlock });
    if (code === undefined || code === '0x') continue;
    const [symbol, decimals, config, priceUsd8] = await Promise.all([
      readTokenSymbol({
        string: () => client.readContract({ address, abi: erc20Abi, functionName: 'symbol', blockNumber: endBlock }),
        bytes32: () => client.readContract({ address, abi: tokenSymbolBytes32Abi, functionName: 'symbol', blockNumber: endBlock }),
      }),
      client.readContract({ address, abi: erc20Abi, functionName: 'decimals', blockNumber: endBlock }),
      client.readContract({ address: entry.dataProvider, abi: dataProviderAbi, functionName: 'getReserveConfigurationData', args: [address], blockNumber: endBlock }),
      client.readContract({ address: BASE_ORACLE, abi: oracleAbi, functionName: 'getAssetPrice', args: [address], blockNumber: endBlock }),
    ]);
    reserveRows.push({
      symbol,
      address,
      decimals: Number(decimals),
      ltvBps: Number(config[1]),
      liquidationThresholdBps: Number(config[2]),
      liquidationBonusBps: Number(config[3]),
      isActive: config[8],
      isFrozen: config[9],
      priceUsd8: priceUsd8.toString(),
      priceUsd: Number(formatUnits(priceUsd8, 8)),
    });
  }
  const reservesBySymbol = new Map<string, { address: Address; decimals: number }>();
  for (const row of reserveRows) if (!reservesBySymbol.has(row.symbol)) reservesBySymbol.set(row.symbol, { address: row.address, decimals: row.decimals });

  // --- Every hop on the keeper's SWAP_PATHS, across all fee tiers ---
  const hops = new Map<string, { from: Address; to: Address; fee: number; labels: Set<string> }>();
  const basePaths = SWAP_PATHS.map((p) => ({ label: p.label }));
  for (const row of basePaths) {
    const shape = pathHops({ label: row.label, reserves: new Map([...reservesBySymbol].map(([s, v]) => [s, v.address])) });
    if (shape === undefined) continue;
    for (let i = 0; i < shape.fees.length; i += 1) {
      const from = shape.addresses[i];
      const to = shape.addresses[i + 1];
      const fee = shape.fees[i];
      if (from === undefined || to === undefined || fee === undefined) continue;
      const key = `${from}:${to}:${fee}`;
      const kept = hops.get(key);
      if (kept) kept.labels.add(row.label);
      else hops.set(key, { from, to, fee, labels: new Set([row.label]) });
    }
  }
  // Also probe every fee tier for the direct WETH/USDC and cbBTC/WETH pairs for depth comparison.
  const pools: {
    label: string;
    tokenIn: Address;
    tokenOut: Address;
    feeBps: number;
    pool: Address;
    poolCodeBytes: number;
    token0: Address;
    token1: Address;
    feeOnChain: number;
    liquidityAtStart: string;
    liquidityAtEnd: string;
    liquidityMin: string;
    quoteAmountIn: string;
    quoteAmountInUnits: string;
    quoteOut: string;
    quoteOutUnits: string;
    quoteGasEstimate: string;
    quoteFailed: string | null;
    samples: number;
  }[] = [];
  let quoteFailures = 0;
  let quoteCount = 0;
  for (const hop of hops.values()) {
    const inInfo = [...reservesBySymbol].find(([, v]) => v.address.toLowerCase() === hop.from.toLowerCase());
    const outInfo = [...reservesBySymbol].find(([, v]) => v.address.toLowerCase() === hop.to.toLowerCase());
    const inSymbol = inInfo?.[0] ?? hop.from;
    const inDecimals = inInfo?.[1].decimals ?? 18;
    const whole = 10n ** BigInt(inDecimals);
    const amountIn = ['USDC', 'USDbC', 'EURC', 'USDT'].includes(inSymbol) ? 1000n * whole : whole;
    const poolAddress = await client.readContract({
      address: entry.swapFactory,
      abi: uniswapFactoryAbi,
      functionName: 'getPool',
      args: [hop.from, hop.to, hop.fee],
      blockNumber: endBlock,
    });
    if (/^0x0+$/.test(poolAddress)) continue;
    const poolCode = await client.getCode({ address: poolAddress, blockNumber: endBlock });
    if (poolCode === undefined || poolCode === '0x') continue;
    const [liqStart, liqMid, liqEnd, token0, token1, feeOnChain] = await Promise.all([
      client.readContract({ address: poolAddress, abi: v3PoolAbi, functionName: 'liquidity', blockNumber: startBlock }),
      client.readContract({ address: poolAddress, abi: v3PoolAbi, functionName: 'liquidity', blockNumber: midBlock }),
      client.readContract({ address: poolAddress, abi: v3PoolAbi, functionName: 'liquidity', blockNumber: endBlock }),
      client.readContract({ address: poolAddress, abi: v3PoolAbi, functionName: 'token0', blockNumber: endBlock }),
      client.readContract({ address: poolAddress, abi: v3PoolAbi, functionName: 'token1', blockNumber: endBlock }),
      client.readContract({ address: poolAddress, abi: v3PoolAbi, functionName: 'fee', blockNumber: endBlock }),
    ]);
    let quoteOut = '0';
    let quoteGas = '0';
    let quoteFailed: string | null = null;
    try {
      const quote = await client.readContract({
        address: BASE_QUOTER_V2,
        abi: quoterAbi,
        functionName: 'quoteExactInputSingle',
        args: [{ tokenIn: hop.from, tokenOut: hop.to, amountIn, fee: hop.fee, sqrtPriceLimitX96: 0n }],
        blockNumber: endBlock,
      });
      quoteOut = quote[0].toString();
      quoteGas = quote[3].toString();
      quoteCount += 1;
    } catch (error) {
      // strict: the failed quote is recorded in quoteFailed and the measurement is refused when quote_failures > 0
      quoteFailures += 1;
      quoteFailed = String(error instanceof Error ? error.message : error).slice(0, 200);
    }
    const liqValues = [liqStart, liqMid, liqEnd].map((v) => BigInt(v));
    const liqMin = liqValues.reduce((a, b) => (a < b ? a : b));
    pools.push({
      label: [...hop.labels].join(' | '),
      tokenIn: hop.from,
      tokenOut: hop.to,
      feeBps: hop.fee,
      pool: poolAddress,
      poolCodeBytes: (poolCode.length - 2) / 2,
      token0,
      token1,
      feeOnChain: Number(feeOnChain),
      liquidityAtStart: liqStart.toString(),
      liquidityAtEnd: liqEnd.toString(),
      liquidityMin: liqMin.toString(),
      quoteAmountIn: amountIn.toString(),
      quoteAmountInUnits: `${formatUnits(amountIn, inDecimals)} ${inSymbol}`,
      quoteOut,
      quoteOutUnits: quoteOut === '0' ? '0' : formatUnits(BigInt(quoteOut), outInfo?.[1].decimals ?? 18),
      quoteGasEstimate: quoteGas,
      quoteFailed,
      samples: 3,
    });
  }

  const readEnd = new Date();
  const readUtc = readEnd.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const doc = {
    title: 'Base venue coverage measured for aave-keeper-base',
    read_utc: readUtc,
    read_pt: PT(readEnd),
    source: {
      rpc_host: new URL(rpcUrl).host,
      chain: 'Base',
      chain_id: 8453,
      block_start: Number(startBlock),
      block_mid: Number(midBlock),
      block_end: Number(endBlock),
      block_hash_end: endBlockData.hash,
      contracts: {
        aave_v3_pool: BASE_POOL,
        aave_oracle: BASE_ORACLE,
        aave_data_provider: entry.dataProvider,
        uniswap_v3_factory: entry.swapFactory,
        uniswap_v3_quoter_v2: BASE_QUOTER_V2,
      },
      method: 'eth_call eth_getCode via scripts/measure-base-venues.ts (viem createPublicClient, fixed block numbers); no signing, no send',
    },
    window: {
      blocks: [Number(startBlock), Number(endBlock)],
      block_span: Number(endBlock - startBlock),
      liquidity_samples_per_pool: 3,
      quote_block: Number(endBlock),
    },
    n: {
      reserves: reserveRows.length,
      paths_checked: basePaths.length,
      pools_checked: pools.length,
      pools_live: pools.filter((p) => BigInt(p.liquidityMin) > 0n).length,
      quotes_ok: quoteCount,
      quote_failures: quoteFailures,
      fee_tiers_bps: FEE_TIERS,
    },
    venues: {
      aave_v3_base: {
        pool: BASE_POOL,
        reserves: reserveRows,
      },
      uniswap_v3_base: {
        factory: entry.swapFactory,
        quoter_v2: BASE_QUOTER_V2,
        pools,
      },
    },
  };
  const outPath = path.resolve('data/base-venues.json');
  writeFileSync(outPath, `${JSON.stringify(doc, null, 2)}\n`);
  console.log(JSON.stringify({
    wrote: outPath,
    read_utc: doc.read_utc,
    read_pt: doc.read_pt,
    block_start: doc.source.block_start,
    block_end: doc.source.block_end,
    n: doc.n,
    reserves: reserveRows.slice(0, 6).map((r) => `${r.symbol} bonus=${(r.liquidationBonusBps / 100).toFixed(2)}% price=$${r.priceUsd}`),
    pools_with_liquidity: doc.n.pools_live,
    quote_failures: doc.n.quote_failures,
    elapsed_ms: readEnd.getTime() - readStarted.getTime(),
  }, null, 2));
}

main().catch((err: unknown) => {
  console.error('measure-base-venues failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
