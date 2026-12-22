/**
 * Read-only arbitrage scan: quote two venues for the same pair at one block
 * and print the gap, every cost and the net, with the source and California
 * read time of every number.
 *
 *   npm run arb:scan
 *   npm run arb:scan -- --chain base --size-usd 500 --slippage-bps 30
 *   npm run arb:scan -- --chain arbitrum --json
 *   npm run arb:scan -- --replay --max-passes 3
 *   npm run arb:scan -- --send            # refused: read-only, no --confirm
 *
 * Nothing here signs or sends. A send needs `--confirm` and DRY_RUN=false, and
 * this build has no on-chain arbitrage executor wired, so even then it refuses
 * and says so. A failed quote prints FAILED with its reason; it is never zero.
 */
import { createPublicClient, http, parseAbi, type Address } from 'viem';
import { arbitrum, base } from 'viem/chains';
import { arbReadOnlyGuard, ARB_PAIRS, arbOpportunitySource, arbPairForChain, arbSendGate, type ArbPair, type ArbQuote, type ArbQuoteFn, type ArbVenue } from '../src/arbitrage.js';
import { dualTime } from '../src/clock.js';
import type { KeeperClient } from '../src/chain.js';
import { readL1FeeUsd, representativePayload } from '../src/l1-fee.js';

const quoterAbi = parseAbi([
  'function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut,uint160 sqrtPriceX96After,uint32 initializedTicksCrossed,uint256 gasEstimate)',
]);
const slipstreamQuoterAbi = parseAbi([
  'function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,int24 tickSpacing,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut,uint160 sqrtPriceX96After,uint32 initializedTicksCrossed,uint256 gasEstimate)',
]);
const oracleAbi = parseAbi(['function getAssetPrice(address asset) view returns (uint256)']);
const poolAbi = parseAbi([
  'function FLASHLOAN_PREMIUM_TOTAL() view returns (uint128)',
  'function fee() view returns (uint24)',
]);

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

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const json = argv.includes('--json');
  const replay = argv.includes('--replay');
  const chainArg = (argValue(argv, '--chain') ?? 'all').toLowerCase();
  const sizeUsd = num(argValue(argv, '--size-usd'), 500, '--size-usd');
  const slippageBps = num(argValue(argv, '--slippage-bps'), 30, '--slippage-bps');
  const maxPasses = Math.floor(num(argValue(argv, '--max-passes'), 3, '--max-passes'));

  if (argv.includes('--send') || argv.includes('--live')) {
    const gate = arbSendGate({ argv, env: process.env });
    if (!gate.allowed) {
      console.error(`arbitrage: send refused: ${gate.reason}`);
      process.exitCode = 1;
      return;
    }
    // The gate passed, but no on-chain arbitrage executor is wired in this build.
    console.error(arbReadOnlyGuard());
    process.exitCode = 1;
    return;
  }

  const chains = chainArg === 'all' ? ['base', 'arbitrum'] : [chainArg];
  const reports: unknown[] = [];

  for (const chainName of chains) {
    const chainId = chainName === 'base' ? 8453 : chainName === 'arbitrum' ? 42161 : 0;
    const pair: ArbPair | undefined = arbPairForChain(chainId);
    if (pair === undefined) throw new Error(`no arbitrage pair is configured for --chain ${chainName}`);
    const usableHttp = (value: string | undefined): string | undefined => {
      if (value === undefined) return undefined;
      try {
        const parsed = new URL(value);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? value : undefined;
      } catch {
        // strict: a malformed env RPC URL is not fatal; the documented public HTTP endpoint is used.
        return undefined;
      }
    };
    const rpcUrl =
      chainId === 8453
        ? usableHttp(process.env.BASE_RPC_URL) ?? 'https://base-rpc.publicnode.com'
        : usableHttp(process.env.ARBITRUM_RPC_URL) ?? 'https://arb1.arbitrum.io/rpc';
    const client = createPublicClient({
      chain: chainId === 8453 ? base : arbitrum,
      transport: http(rpcUrl, { timeout: 30_000, retryCount: 1 }),
    });

    const blockNumber = await client.getBlockNumber();
    const readStamp = () => dualTime(Date.now());
    const rpcHost = new URL(rpcUrl).host;

    const gasPriceWei = await client.getGasPrice();
    const [baseRaw, quoteRaw] = await Promise.all([
      client.readContract({ address: pair.oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [pair.base], blockNumber }),
      client.readContract({ address: pair.oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [pair.quote], blockNumber }),
    ]);
    const baseUsd = Number(baseRaw) / 1e8;
    const quoteUsd = Number(quoteRaw) / 1e8;
    const premium = await client.readContract({
      address: pair.aavePool,
      abi: poolAbi,
      functionName: 'FLASHLOAN_PREMIUM_TOTAL',
      blockNumber,
    });
    const flashFeeBps = Number(premium);
    if (!Number.isFinite(flashFeeBps) || flashFeeBps < 0) throw new Error(`arbitrage: Aave FLASHLOAN_PREMIUM_TOTAL returned ${String(premium)}`);

    let l1FeeUsd = 0;
    let l1Source = 'not charged on Arbitrum (no OP-stack L1 data fee)';
    if (chainId === 8453) {
      const payload = representativePayload({
        to: pair.venueA.pool,
        data: '0x',
        gas: 400_000n,
        maxFeePerGas: gasPriceWei,
        maxPriorityFeePerGas: 0n,
        chainId: 8453,
      });
      const l1 = await readL1FeeUsd(client as unknown as KeeperClient, payload, baseUsd, 8453);
      l1FeeUsd = l1.usd;
      l1Source = l1.source === 'measured' ? `GasPriceOracle getL1Fee ${l1.wei.toString()} wei at ${rpcHost} block ${blockNumber}` : `GasPriceOracle read FAILED, positive fallback USD ${l1.usd}: ${l1.reason ?? 'unknown'}`;
    }

    const amountIn = (BigInt(Math.round(sizeUsd * 1e8)) * 10n ** BigInt(pair.baseDecimals)) / baseRaw;
    if (amountIn <= 0n) throw new Error('arbitrage: size is too small to buy one base unit');
    const amountInUsd = (Number(amountIn) / 10 ** pair.baseDecimals) * baseUsd;

    const quote: ArbQuoteFn = async (request): Promise<ArbQuote> => {
      const { venue, tokenIn, tokenOut, amountIn: legAmount } = request;
      const stamp = readStamp();
      const source = `${rpcHost} ${venue.quoter} (${venue.kind}) block ${blockNumber}`;
      try {
        // Pace each call so public RPC stays well inside its limits.
        await new Promise((resolve) => setTimeout(resolve, 250));
        const feeRaw = await client.readContract({ address: venue.pool, abi: poolAbi, functionName: 'fee', blockNumber });
        const feeBps = Number(feeRaw) / 100;
        if (!Number.isFinite(feeBps) || feeBps <= 0) throw new Error(`pool fee() returned ${String(feeRaw)}, which is not a positive fee`);
        let quoted: readonly [bigint, bigint, number, bigint];
        if (venue.kind === 'aerodrome-slipstream') {
          quoted = await client.readContract({
            address: venue.quoter,
            abi: slipstreamQuoterAbi,
            functionName: 'quoteExactInputSingle',
            args: [{ tokenIn: tokenIn as Address, tokenOut: tokenOut as Address, amountIn: legAmount, tickSpacing: venue.tickSpacing ?? 0, sqrtPriceLimitX96: 0n }],
            blockNumber,
          });
        } else {
          quoted = await client.readContract({
            address: venue.quoter,
            abi: quoterAbi,
            functionName: 'quoteExactInputSingle',
            args: [{ tokenIn: tokenIn as Address, tokenOut: tokenOut as Address, amountIn: legAmount, fee: venue.feeTier ?? 0, sqrtPriceLimitX96: 0n }],
            blockNumber,
          });
        }
        const amountOut = quoted[0];
        const gasEstimate = quoted[3];
        if (amountOut <= 0n) throw new Error(`quoter returned amountOut ${amountOut.toString()}`);
        return {
          ok: true,
          venueId: venue.id,
          chainId: venue.chainId,
          tokenIn,
          tokenOut,
          amountIn: legAmount.toString(),
          amountOut: amountOut.toString(),
          feeBps,
          gasUnits: gasEstimate.toString(),
          source,
          readAtUtc: stamp.utc,
          readAtLosAngeles: stamp.losAngeles,
        };
      } catch (err) {
        return {
          ok: false,
          status: 'FAILED',
          venueId: venue.id,
          chainId: venue.chainId,
          tokenIn,
          tokenOut,
          amountIn: legAmount.toString(),
          reason: firstLine(err),
          source,
          readAtUtc: stamp.utc,
          readAtLosAngeles: stamp.losAngeles,
        };
      }
    };

    const scan = await arbOpportunitySource({
      pair,
      amountIn,
      amountInUsd,
      prices: { baseUsd, quoteUsd },
      quote,
      flashFeeBps,
      gasPriceWei,
      ethUsd: baseUsd,
      l1FeeUsd,
      slippageBps,
    });

    const read = dualTime(Date.now());
    const chainReport: Record<string, unknown> = {
      readOnly: true,
      chain: pair.chainName,
      chainId: pair.chainId,
      pair: pair.id,
      block: Number(blockNumber),
      blockNumber: blockNumber.toString(),
      rpcHost,
      readAtUtc: read.utc,
      readAtLosAngeles: read.losAngeles,
      sizeUsd,
      amountIn: amountIn.toString(),
      amountInUsd: Math.round(amountInUsd * 1e8) / 1e8,
      slippageBps,
      flashFeeBps,
      gas: {
        priceWei: gasPriceWei.toString(),
        units: scan.best?.gasUnits ?? null,
        source: `${rpcHost} eth_gasPrice at block ${blockNumber}, gas units from each leg's live Quoter estimate`,
      },
      l1FeeUsd,
      l1Source,
      oracle: {
        baseRaw: baseRaw.toString(),
        quoteRaw: quoteRaw.toString(),
        baseUsd,
        quoteUsd,
        source: `${pair.oracle} getAssetPrice at ${rpcHost} block ${blockNumber}`,
      },
      status: scan.status,
      routes: scan.routes.map((route) => {
        if (route.status === 'FAILED') return route;
        return {
          ...route,
          best: scan.best === route,
          netAtReadPt: read.losAngeles,
        };
      }),
      best: scan.best ?? null,
      floorCleared: scan.best?.status === 'OK' ? scan.best.floor.ok : false,
      verdict:
        scan.best === undefined
          ? 'FAILED: every direction had a failed live quote (never zero)'
          : scan.best.floor.ok
            ? `CLEARS FLOOR: net ${scan.best.net.netUsd.toFixed(8)} USD >= floor ${scan.best.floorUsd.toFixed(8)} USD`
            : `DOES NOT CLEAR FLOOR: net ${scan.best.net.netUsd.toFixed(8)} USD < floor ${scan.best.floorUsd.toFixed(8)} USD`,
    };

    if (replay) {
      const passes: unknown[] = [];
      let winnerVenue: ArbVenue | undefined;
      const best = scan.best;
      if (best === undefined) {
        passes.push({ pass: 0, status: 'FAILED', reason: 'no route to replay: every direction failed' });
      } else {
        winnerVenue = best.leg1.venueId === pair.venueA.id ? pair.venueA : pair.venueB;
        let pass = 0;
        while (pass < maxPasses) {
          pass += 1;
          const fresh = await arbOpportunitySource({
            pair,
            amountIn,
            amountInUsd,
            prices: { baseUsd, quoteUsd },
            quote,
            flashFeeBps,
            gasPriceWei,
            ethUsd: baseUsd,
            l1FeeUsd,
            slippageBps,
          });
          const row = {
            pass,
            venue: winnerVenue.id,
            readAtUtc: fresh.readAtUtc,
            readAtLosAngeles: fresh.readAtLosAngeles,
            status: fresh.status === 'FAILED' ? 'FAILED' : fresh.best?.floor.ok === true ? 'CLEARS' : 'BELOW FLOOR',
            netUsd: fresh.best?.net.netUsd ?? null,
            floorUsd: fresh.best?.floorUsd ?? null,
            reason: fresh.status === 'FAILED' ? 'fresh quote failed' : undefined,
          };
          passes.push(row);
          if (fresh.status === 'FAILED' || fresh.best?.floor.ok !== true) break;
        }
      }
      chainReport.replay = {
        readOnly: true,
        note: 'read-only replay: fresh quotes each pass, no send; stops at the first pass that does not clear the floor',
        passes,
      };
    }

    reports.push(chainReport);
  }

  if (json) {
    console.log(JSON.stringify(reports, null, 2));
    return;
  }
  for (const raw of reports) {
    const report = raw as Record<string, unknown>;
    console.log(`\n=== ${String(report.chain)} ${String(report.pair)} · block ${String(report.block)} · read ${String(report.readAtLosAngeles)} (${String(report.readAtUtc)}) ===`);
    console.log(`RPC ${String(report.rpcHost)} · size $${String(report.sizeUsd)} · slippage ${String(report.slippageBps)} bps · flash fee ${String(report.flashFeeBps)} bps (live Aave FLASHLOAN_PREMIUM_TOTAL)`);
    const routes = report.routes as Array<Record<string, unknown>>;
    for (const route of routes) {
      if (route.status === 'FAILED') {
        console.log(`FAILED ${String(route.pair)} ${String(route.direction)}: ${String(route.reason)}`);
        continue;
      }
      const net = route.net as { gapUsd: number; swapFeeUsd: number; flashFeeUsd: number; gasUsd: number; l1FeeUsd: number; slippageUsd: number; netUsd: number };
      const leg1 = route.leg1 as Record<string, unknown>;
      const leg2 = route.leg2 as Record<string, unknown>;
      console.log(`\n${String(route.direction)} · ${String(route.status)}`);
      console.log(`  leg 1 ${String(leg1.venueId)}: ${String(leg1.amountIn)} -> ${String(leg1.amountOut)} · fee ${String(leg1.feeBps)} bps · gas ${String(leg1.gasUnits)} · ${String(leg1.source)} · read ${String(leg1.readAtLosAngeles)} (${String(leg1.readAtUtc)})`);
      console.log(`  leg 2 ${String(leg2.venueId)}: ${String(leg2.amountIn)} -> ${String(leg2.amountOut)} · fee ${String(leg2.feeBps)} bps · gas ${String(leg2.gasUnits)} · ${String(leg2.source)} · read ${String(leg2.readAtLosAngeles)} (${String(leg2.readAtUtc)})`);
      console.log(`  gap ${net.gapUsd.toFixed(8)} USD - swap fees ${net.swapFeeUsd.toFixed(8)} - flash fee ${net.flashFeeUsd.toFixed(8)} - gas ${net.gasUsd.toFixed(8)} - L1 ${net.l1FeeUsd.toFixed(8)} - slippage ${net.slippageUsd.toFixed(8)} = net ${net.netUsd.toFixed(8)} USD`);
      console.log(`  floor ${Number(route.floorUsd).toFixed(8)} USD (gas + $0.01): ${route.floor !== undefined && (route.floor as { ok: boolean }).ok ? 'CLEARS' : 'DOES NOT CLEAR'}`);
    }
    console.log(`verdict: ${String(report.verdict)}`);
    if (report.replay !== undefined) {
      const replayInfo = report.replay as { passes: Array<Record<string, unknown>> };
      console.log('read-only replay:');
      for (const pass of replayInfo.passes) {
        console.log(`  pass ${String(pass.pass)}: ${String(pass.status)} net ${pass.netUsd === null ? 'FAILED' : Number(pass.netUsd).toFixed(8)} floor ${pass.floorUsd === null ? 'n/a' : Number(pass.floorUsd).toFixed(8)} at ${String(pass.readAtLosAngeles)} (${String(pass.readAtUtc)})`);
      }
    }
  }
  console.log(`\narbitrage scan read-only: nothing signed, nothing sent. pairs configured: ${ARB_PAIRS.map((p) => p.id).join(', ')}`);
}

main().catch((err: unknown) => {
  console.error(`arbitrage scan FAILED: ${firstLine(err)}`);
  process.exitCode = 1;
});
