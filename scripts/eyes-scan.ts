/**
 * The eyes: one read-only cross-chain gap scanner.
 *
 *   npm run eyes:scan
 *   npm run eyes:scan -- --size-usd 500 --size-sol 1 --slippage-bps 30
 *   npm run eyes:scan -- --chain base --json
 *
 * Reads every venue the repo already knows on Ethereum mainnet, Base, Arbitrum
 * and Solana at one block or slot per chain, and prints one ranked table of
 * every real gap with raw gap, swap fees, flash fee, gas, L1 fee, slippage
 * allowance, net and CLEARS or DOES NOT CLEAR against the shared zero-line profit floor (net above zero)
 * floor. The EVM legs use the shared quote engine in src/arbitrage.ts and the
 * Solana leg uses src/solana.ts; no second quote engine lives here.
 *
 * Read-only: no sign, no send, no wallet, no key printed. A failed leg read is
 * a FAILED row with its reason, never a zero or a guess. Hosts are spread by
 * chain and every quote call is paced.
 */
import { createPublicClient, http, parseAbi } from 'viem';
import { arbitrum, base, mainnet } from 'viem/chains';
import { arbOpportunitySource, createEvmQuoteFn, type ArbPair } from '../src/arbitrage.js';
import { dualTime } from '../src/clock.js';
import {
  ETHEREUM_SINGLE_VENUES,
  EYES_EVM_PAIRS,
  eyesExitCode,
  eyesRowFromSolana,
  eyesRowsAfterSecondHostRetry,
  eyesRowsFromArbitrage,
  formatEyesTable,
  runEyesScan,
  type EyesChain,
  type EyesRow,
  type EyesScanInput,
} from '../src/eyes.js';
import { readL1FeeUsd, representativePayload } from '../src/l1-fee.js';
import { createEthUsdPrice, priceConfigFromEnv } from '../src/price-usd.js';
import { loadEnvLayers } from '../src/secrets.js';
import { scanSolanaQuote } from '../src/solana.js';

const oracleAbi = parseAbi(['function getAssetPrice(address asset) view returns (uint256)']);
const poolAbi = parseAbi(['function FLASHLOAN_PREMIUM_TOTAL() view returns (uint128)']);

function firstLine(err: unknown): string {
  return err instanceof Error ? (err.message.split('\n')[0] ?? err.name) : String(err);
}

function argValue(argv: readonly string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  return index >= 0 ? argv[index + 1] : undefined;
}

function num(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`${name} must be a positive number, got ${value}`);
  return parsed;
}

function usableHttp(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? value : undefined;
  } catch {
    // strict: a malformed env RPC URL falls back to the recorded public HTTP host
    return undefined;
  }
}

function rpcUrlFor(pair: ArbPair): string {
  if (pair.chainId === 8453) return usableHttp(process.env.BASE_RPC_URL) ?? `https://${pair.rpcHost}`;
  if (pair.chainId === 42161) return usableHttp(process.env.ARBITRUM_RPC_URL) ?? `https://${pair.rpcHost}`;
  return usableHttp(process.env.ETHEREUM_RPC_URL) ?? usableHttp(process.env.RPC_URL) ?? `https://${pair.rpcHost}`;
}

const chainFor = (chainId: number) => (chainId === 8453 ? base : chainId === 42161 ? arbitrum : mainnet);

/** WETH per chain, used only for the Aave oracle ETH/USD fallback on non-WETH pairs. */
const WETH_BY_CHAIN: Record<number, `0x${string}`> = {
  1: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
  8453: '0x4200000000000000000000000000000000000006',
  42161: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
};

/** Recorded public second hosts, used once only when a quote on the primary host fails. */
const SECOND_HOSTS: Record<number, string> = {
  1: 'https://eth.drpc.org',
  8453: 'https://base.drpc.org',
  42161: 'https://arbitrum-one-rpc.publicnode.com',
};

async function scanEvmPair(
  pair: ArbPair,
  sizeUsd: number,
  slippageBps: number,
  opts: { rpcUrl?: string; blockNumber?: bigint } = {},
): Promise<EyesRow[]> {
  const rpcUrl = opts.rpcUrl ?? rpcUrlFor(pair);
  const client = createPublicClient({
    chain: chainFor(pair.chainId),
    transport: http(rpcUrl, { timeout: 30_000, retryCount: 1 }),
  });
  const rpcHost = new URL(rpcUrl).host;
  const blockNumber = opts.blockNumber ?? (await client.getBlockNumber());
  const gasPriceWei = await client.getGasPrice();
  const [baseRaw, quoteRaw] = await Promise.all([
    client.readContract({ address: pair.oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [pair.base], blockNumber }),
    client.readContract({ address: pair.oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [pair.quote], blockNumber }),
  ]);
  const baseUsd = Number(baseRaw) / 1e8;
  const quoteUsd = Number(quoteRaw) / 1e8;
  if (!Number.isFinite(baseUsd) || baseUsd <= 0 || !Number.isFinite(quoteUsd) || quoteUsd <= 0) {
    throw new Error(`Aave oracle returned a non-positive price for ${pair.id} at block ${blockNumber}`);
  }
  const premium = await client.readContract({
    address: pair.aavePool,
    abi: poolAbi,
    functionName: 'FLASHLOAN_PREMIUM_TOTAL',
    blockNumber,
  });
  const flashFeeBps = Number(premium);
  if (!Number.isFinite(flashFeeBps) || flashFeeBps < 0) {
    throw new Error(`Aave FLASHLOAN_PREMIUM_TOTAL returned ${String(premium)}`);
  }
  // ETH/USD from CoinMarketCap, then CryptoCompare (CoinDesk Data API), then
  // the Aave oracle WETH price at this block (src/price-usd.ts). It prices the
  // WETH leg and gas in USD; every other token stays on the Aave oracle price.
  // If no source answers ETH/USD the pair row is FAILED, never zero gas.
  const weth = WETH_BY_CHAIN[pair.chainId];
  let oracleEthUsd: number;
  if (pair.baseSymbol === 'WETH') oracleEthUsd = baseUsd;
  else if (pair.quoteSymbol === 'WETH') oracleEthUsd = quoteUsd;
  else if (weth !== undefined) {
    const raw = await client.readContract({ address: pair.oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [weth], blockNumber });
    oracleEthUsd = Number(raw) / 1e8;
  } else {
    throw new Error(`no WETH fallback address is recorded for chain ${pair.chainId}`);
  }
  const priceReader = createEthUsdPrice({
    ...priceConfigFromEnv(process.env),
    oracle: async () => oracleEthUsd,
  });
  const ethPrice = await priceReader.read();
  if (!ethPrice.ok) throw new Error(`ETH/USD is unavailable (${ethPrice.code}): ${ethPrice.detail}`);
  const ethUsd = ethPrice.reading.usd;
  const ethPriceTime = dualTime(ethPrice.reading.at);
  const pricedBaseUsd = pair.baseSymbol === 'WETH' ? ethUsd : baseUsd;
  const pricedQuoteUsd = pair.quoteSymbol === 'WETH' ? ethUsd : quoteUsd;
  let l1FeeUsd = 0;
  if (pair.chainId === 8453) {
    const payload = representativePayload({
      to: pair.venueA.pool,
      data: '0x',
      gas: 400_000n,
      maxFeePerGas: gasPriceWei,
      maxPriorityFeePerGas: 0n,
      chainId: 8453,
    });
    const l1 = await readL1FeeUsd(client, payload, ethUsd, 8453);
    l1FeeUsd = l1.usd;
  }
  const amountIn = (BigInt(Math.round(sizeUsd * 1e8)) * 10n ** BigInt(pair.baseDecimals)) / baseRaw;
  if (amountIn <= 0n) throw new Error('size is too small to buy one base unit');
  const amountInUsd = (Number(amountIn) / 10 ** pair.baseDecimals) * pricedBaseUsd;
  const quote = createEvmQuoteFn({ client, rpcHost, blockNumber, paceMs: 250 });
  const scan = await arbOpportunitySource({
    pair,
    amountIn,
    amountInUsd,
    prices: { baseUsd: pricedBaseUsd, quoteUsd: pricedQuoteUsd },
    quote,
    flashFeeBps,
    gasPriceWei,
    ethUsd,
    l1FeeUsd,
    slippageBps,
  });
  return eyesRowsFromArbitrage(pair.chainName as EyesChain, pair.chainId, pair, scan, sizeUsd).map((row) => ({
    ...row,
    block: blockNumber.toString(),
    ethUsdSource: ethPrice.reading.source,
    ethUsdReadAtUtc: ethPriceTime.utc,
    ethUsdReadAtLosAngeles: ethPriceTime.losAngeles,
  }));
}

function formatReport(rows: readonly EyesRow[], report: { readAtLosAngeles: string; readAtUtc: string }): string {
  const ok = rows.filter((row) => row.status === 'OK').length;
  const skipped = rows.filter((row) => row.status === 'SKIPPED').length;
  const failed = rows.filter((row) => row.status === 'FAILED').length;
  const clears = rows.filter((row) => row.verdict === 'CLEARS').length;
  const doesNotClear = rows.filter((row) => row.verdict === 'DOES NOT CLEAR').length;
  return [
    `=== eyes: every known venue on Ethereum, Base, Arbitrum and Solana · read ${report.readAtLosAngeles} (${report.readAtUtc}) · read-only ===`,
    formatEyesTable(rows),
    `rows ${rows.length} · ok ${ok} · skipped ${skipped} · failed ${failed} · CLEARS ${clears} · DOES NOT CLEAR ${doesNotClear}`,
    'eyes scan read-only: nothing signed, nothing sent. No key value was printed.',
  ].join('\n');
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const json = argv.includes('--json');
  if (argv.includes('--send') || argv.includes('--live')) {
    console.error('eyes scan: refused: this read-only build has no send path; nothing was signed or sent');
    process.exitCode = 1;
    return;
  }
  const sizeUsd = num(argValue(argv, '--size-usd'), 500, '--size-usd');
  const sizeSol = num(argValue(argv, '--size-sol'), 1, '--size-sol');
  const slippageBps = num(argValue(argv, '--slippage-bps'), 30, '--slippage-bps');
  if (slippageBps > 10_000) throw new Error('--slippage-bps must be 0 to 10000');
  const chainArg = (argValue(argv, '--chain') ?? 'all').toLowerCase();
  const allowed = ['all', 'ethereum', 'base', 'arbitrum', 'solana'];
  if (!allowed.includes(chainArg)) throw new Error(`--chain must be one of ${allowed.join(', ')}, got ${chainArg}`);
  loadEnvLayers();
  const want = (chain: EyesChain): boolean => chainArg === 'all' || chainArg === chain;
  const pairs = EYES_EVM_PAIRS.filter((pair) => want(pair.chainName as EyesChain));
  const singleVenues = chainArg === 'all' || chainArg === 'ethereum' ? ETHEREUM_SINGLE_VENUES : [];
  const amountInLamports = BigInt(Math.max(1, Math.round(sizeSol * 1e9)));
  const input: EyesScanInput = {
    sizeUsd,
    amountInLamports,
    slippageBps,
    pairs,
    singleVenues,
    scanPair: async (pair, usd) => {
      const primaryUrl = rpcUrlFor(pair);
      const first = await scanEvmPair(pair, usd, slippageBps, { rpcUrl: primaryUrl });
      if (!first.some((row) => row.status === 'FAILED')) return first;
      const secondUrl = SECOND_HOSTS[pair.chainId];
      if (secondUrl === undefined) return first;
      const primaryHost = new URL(primaryUrl).host;
      const secondHost = new URL(secondUrl).host;
      if (secondHost === primaryHost) return first;
      const pinnedBlock = first.find((row) => row.block !== undefined)?.block;
      return eyesRowsAfterSecondHostRetry({
        primaryHost,
        secondHost,
        firstRows: first,
        runSecond: () =>
          scanEvmPair(pair, usd, slippageBps, {
            rpcUrl: secondUrl,
            ...(pinnedBlock === undefined ? {} : { blockNumber: BigInt(pinnedBlock) }),
          }),
      });
    },
    ...(want('solana')
      ? {
          scanSolana: async (): Promise<EyesRow> => {
            const scan = await scanSolanaQuote({ env: process.env, amountInLamports, slippageBps });
            return eyesRowFromSolana(scan);
          },
        }
      : {}),
  };
  const report = await runEyesScan(input);
  if (json) {
    const ok = report.rows.filter((row) => row.status === 'OK').length;
    const skipped = report.rows.filter((row) => row.status === 'SKIPPED').length;
    const failed = report.rows.filter((row) => row.status === 'FAILED').length;
    console.log(
      JSON.stringify(
        {
          readOnly: true,
          status: report.status,
          rows: report.rows,
          ranked: report.ranked,
          exitCode: report.exitCode,
          ok,
          skipped,
          failed,
          measured: ok,
          readAtUtc: report.readAtUtc,
          readAtLosAngeles: report.readAtLosAngeles,
        },
        null,
        2,
      ),
    );
  } else {
    console.log(formatReport(report.rows, report));
  }
  process.exitCode = eyesExitCode(report.rows);
}

main().catch((err: unknown) => {
  console.error(`eyes scan FAILED: ${firstLine(err)}`);
  process.exitCode = 1;
});
