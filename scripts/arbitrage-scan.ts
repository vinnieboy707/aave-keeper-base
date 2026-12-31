// PURPOSE: Operator script that runs arbitrage scan for aave-keeper-base.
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
import { createPublicClient, http, parseAbi, zeroAddress } from 'viem';
import { arbitrum, base, mainnet } from 'viem/chains';
import { arbExecutablePairForChain, arbReadOnlyGuard, ARB_EXECUTABLE_PAIRS, ARB_PAIRS, arbOpportunitySource, arbPairForChain, arbSendGate, buildArbExecuteRoute, createEvmQuoteFn, encodeArbExecuteRoute, type ArbPair, type ArbVenue } from '../src/arbitrage.js';
import { BACKLOG_SUMMARY, validateBacklogGaps } from '../src/arb-backlog-gaps.js';
import { chainEntry } from '../src/chains.js';
import { dualTime } from '../src/clock.js';
import { readL1FeeUsd, representativePayload } from '../src/l1-fee.js';
import { createEthUsdPrice, priceConfigFromEnv } from '../src/price-usd.js';
import {
  optimiseArbSize,
  readAaveAvailableLiquidity,
  readArbPoolDepth,
  readArbTickBound,
  type ArbOptimalSizeInput,
  type ArbPoolDepth,
} from '../src/arb-size.js';

const oracleAbi = parseAbi(['function getAssetPrice(address asset) view returns (uint256)']);
const poolAbi = parseAbi(['function FLASHLOAN_PREMIUM_TOTAL() view returns (uint128)']);
const execProbeAbi = parseAbi([
  'function maxLoan(address asset) view returns (uint256)',
  'function allowedPool(address pool) view returns (bool)',
  'function providerEnabled(uint8 provider) view returns (bool)',
  'function maxGasPrice() view returns (uint256)',
  'function paused() view returns (bool)',
  'function operator() view returns (address)',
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
  const backlogProblems = validateBacklogGaps();
  if (backlogProblems.length > 0) throw new Error(`arbitrage backlog gap rules are broken: ${backlogProblems.join('; ')}`);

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

  const executableOnly = argv.includes('--executable');
  const chains = chainArg === 'all' ? ['ethereum', 'base', 'arbitrum'] : [chainArg];
  const reports: unknown[] = [];
  let anyFailed = false;

  for (const chainName of chains) {
    const chainId = chainName === 'ethereum' ? 1 : chainName === 'base' ? 8453 : chainName === 'arbitrum' ? 42161 : 0;
    const pair: ArbPair | undefined =
      chainId === 0
        ? undefined
        : (executableOnly || chainId === 1 ? arbExecutablePairForChain(chainId) : arbPairForChain(chainId)) ??
          arbExecutablePairForChain(chainId);
    if (pair === undefined) throw new Error(`no arbitrage pair is configured for --chain ${chainName}`);
    const usableHttp = (value: string | undefined): string | undefined => {
      if (value === undefined || !URL.canParse(value)) return undefined;
      const parsed = new URL(value);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? value : undefined;
    };
    const rpcUrl =
      chainId === 1
        ? usableHttp(process.env.ETHEREUM_RPC_URL) ?? 'https://ethereum-rpc.publicnode.com'
        : chainId === 8453
          ? usableHttp(process.env.BASE_RPC_URL) ?? 'https://base-rpc.publicnode.com'
          : usableHttp(process.env.ARBITRUM_RPC_URL) ?? 'https://arb1.arbitrum.io/rpc';
    const client = createPublicClient({
      chain: chainId === 1 ? mainnet : chainId === 8453 ? base : arbitrum,
      transport: http(rpcUrl, { timeout: 30_000, retryCount: 1 }),
    });

    const blockNumber = await client.getBlockNumber();
    const rpcHost = new URL(rpcUrl).host;

    const gasPriceWei = await client.getGasPrice();
    const [baseRaw, quoteRaw] = await Promise.all([
      client.readContract({ address: pair.oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [pair.base], blockNumber }),
      client.readContract({ address: pair.oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [pair.quote], blockNumber }),
    ]);
    const oracleBaseUsd = Number(baseRaw) / 1e8;
    const quoteUsd = Number(quoteRaw) / 1e8;
    // ETH/USD from CoinMarketCap, then CryptoCompare (CoinDesk Data API), then
    // this block's Aave oracle price (src/price-usd.ts). It prices the trade,
    // gas and the L1 data fee in the arbitrage net; a market miss falls back to
    // the oracle and is named with its reason. The token amount itself is still
    // sized from the same-block oracle base price below.
    const priceReader = createEthUsdPrice({
      ...priceConfigFromEnv(process.env),
      oracle: async () => oracleBaseUsd,
    });
    const market = await priceReader.read();
    const baseUsd = market.ok ? market.reading.usd : oracleBaseUsd;
    const priceRead = market.ok ? dualTime(market.reading.at) : dualTime(Date.now());
    const priceSource = market.ok
      ? `${market.reading.source} (src/price-usd.ts, read ${priceRead.losAngeles})`
      : `aave-oracle fallback (market price FAILED: ${market.detail.split('\n')[0] ?? 'unavailable'})`;
    const premium = await client.readContract({
      address: pair.aavePool,
      abi: poolAbi,
      functionName: 'FLASHLOAN_PREMIUM_TOTAL',
      blockNumber,
    });
    const flashFeeBps = Number(premium);
    if (!Number.isFinite(flashFeeBps) || flashFeeBps < 0) throw new Error(`arbitrage: Aave FLASHLOAN_PREMIUM_TOTAL returned ${String(premium)}`);

    let l1FeeUsd = 0;
    let l1Source =
      chainId === 42161
        ? 'not charged on Arbitrum (no OP-stack L1 data fee)'
        : 'not charged on Ethereum mainnet (no OP-stack L1 data fee; gas is in gasUsd)';
    if (chainId === 8453) {
      const payload = representativePayload({
        to: pair.venueA.pool,
        data: '0x',
        gas: 400_000n,
        maxFeePerGas: gasPriceWei,
        maxPriorityFeePerGas: 0n,
        chainId: 8453,
      });
      const l1 = await readL1FeeUsd(client, payload, baseUsd, 8453);
      l1FeeUsd = l1.usd;
      if (l1.source !== 'measured') anyFailed = true;
      l1Source = l1.source === 'measured' ? `GasPriceOracle getL1Fee ${l1.wei.toString()} wei at ${rpcHost} block ${blockNumber}` : `GasPriceOracle read FAILED, positive fallback USD ${l1.usd}: ${l1.reason ?? 'unknown'}`;
    }

    const amountIn = (BigInt(Math.round(sizeUsd * 1e8)) * 10n ** BigInt(pair.baseDecimals)) / baseRaw;
    if (amountIn <= 0n) throw new Error('arbitrage: size is too small to buy one base unit');
    const amountInUsd = (Number(amountIn) / 10 ** pair.baseDecimals) * baseUsd;

    // Shared live quote engine in src/arbitrage.ts; the same callback serves the eyes scanner.
    const quote = createEvmQuoteFn({ client, rpcHost, blockNumber, paceMs: 250 });

    // m348: the optimal-size argmax reads both pool depths, the Aave lender
    // capacity and the next initialized tick on each leg at the same pinned
    // block. A read failure or a size that would cross an initialized tick is
    // refused and reported, never used as an optimal size.
    const tokenUsdForPool = (address: string): number | undefined => {
      const lowerAddress = address.toLowerCase();
      if (lowerAddress === pair.base.toLowerCase()) return oracleBaseUsd;
      if (lowerAddress === pair.quote.toLowerCase()) return quoteUsd;
      return undefined;
    };
    const [depthAResult, depthBResult, lenderResult] = await Promise.all([
      readArbPoolDepth({ client, pool: pair.venueA.pool, blockNumber, tokenUsd: tokenUsdForPool }),
      readArbPoolDepth({ client, pool: pair.venueB.pool, blockNumber, tokenUsd: tokenUsdForPool }),
      readAaveAvailableLiquidity({ client, pool: pair.aavePool, asset: pair.base, blockNumber }),
    ]);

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
    if (scan.status === 'FAILED' || scan.routes.some((route) => route.status === 'FAILED')) anyFailed = true;
    if (!market.ok) anyFailed = true;

    const optimalForRoute = async (
      route: (typeof scan.routes)[number],
      depthLeg1: ArbPoolDepth,
      depthLeg2: ArbPoolDepth,
      venueLeg1: ArbPair['venueA'],
      venueLeg2: ArbPair['venueA'],
    ): Promise<Record<string, unknown>> => {
      if (route.status === 'FAILED') return { status: 'FAILED', usable: false, reason: `route FAILED: ${route.reason}` };
      if (!depthAResult.ok) return { status: 'FAILED', usable: false, reason: depthAResult.reason };
      if (!depthBResult.ok) return { status: 'FAILED', usable: false, reason: depthBResult.reason };
      if (!lenderResult.ok) return { status: 'FAILED', usable: false, reason: lenderResult.reason };
      if (route.net.gasUsd === undefined || route.net.l1FeeUsd === undefined) {
        return { status: 'FAILED', usable: false, reason: 'measured gas or L1 fee is missing for the optimiser' };
      }
      const leg1 = { pool: depthLeg1, tokenIn: pair.base, tokenOut: pair.quote };
      const leg2 = { pool: depthLeg2, tokenIn: pair.quote, tokenOut: pair.base };
      const zeroForOne = (pool: ArbPoolDepth, tokenIn: string): boolean => tokenIn.toLowerCase() === pool.token0.address.toLowerCase();
      const [bound1, bound2] = await Promise.all([
        readArbTickBound({
          client,
          pool: venueLeg1.pool,
          blockNumber,
          sqrtPriceX96: depthLeg1.sqrtPriceX96,
          liquidity: depthLeg1.liquidity,
          feePips: depthLeg1.feePips,
          zeroForOne: zeroForOne(depthLeg1, pair.base),
        }),
        readArbTickBound({
          client,
          pool: venueLeg2.pool,
          blockNumber,
          sqrtPriceX96: depthLeg2.sqrtPriceX96,
          liquidity: depthLeg2.liquidity,
          feePips: depthLeg2.feePips,
          zeroForOne: zeroForOne(depthLeg2, pair.quote),
        }),
      ]);
      if (!bound1.ok) return { status: 'FAILED', usable: false, reason: bound1.reason };
      if (!bound2.ok) return { status: 'FAILED', usable: false, reason: bound2.reason };
      const input: ArbOptimalSizeInput = {
        leg1,
        leg2,
        flashFeeBps,
        lenderAvailableRaw: lenderResult.availableRaw,
        l2L1DataFeeUsd: route.net.l1FeeUsd,
        // eth_gasPrice is the measured total gas price; priorityFeeBidUsd is the
        // separate extra bid above it (none is taken here, measured as zero).
        baseFeeUsd: route.net.gasUsd,
        priorityFeeBidUsd: 0,
      };
      const result = optimiseArbSize(input);
      if (!result.ok) return { status: 'FAILED', usable: false, reason: result.reason };
      const crossesLeg1 = result.loanRaw > bound1.bound.maxInputRaw;
      const crossesLeg2 = result.leg1OutRaw > bound2.bound.maxInputRaw;
      const tickCrossing = {
        leg1: { ...bound1.bound, nextSqrtPriceX96: bound1.bound.nextSqrtPriceX96.toString(), maxInputRaw: bound1.bound.maxInputRaw.toString() },
        leg2: { ...bound2.bound, nextSqrtPriceX96: bound2.bound.nextSqrtPriceX96.toString(), maxInputRaw: bound2.bound.maxInputRaw.toString() },
        crossesLeg1,
        crossesLeg2,
      };
      if (crossesLeg1 || crossesLeg2) {
        return {
          status: 'REFUSED_TICK_CROSSING',
          usable: false,
          reason: `argmax loan ${result.loanRaw} and leg 1 output ${result.leg1OutRaw} cross an initialized tick (leg 1 bound ${bound1.bound.maxInputRaw} before tick ${bound1.bound.nextTick}, leg 2 bound ${bound2.bound.maxInputRaw} before tick ${bound2.bound.nextTick}); sizes that cross initialized ticks are not used`,
          tickCrossing,
          loanRaw: result.loanRaw.toString(),
        };
      }
      return {
        status: 'OK',
        usable: true,
        verdict: result.verdict,
        loanRaw: result.loanRaw.toString(),
        loanUsd: result.loanUsd,
        netUsd: result.netUsd,
        terms: result.terms,
        leg1OutRaw: result.leg1OutRaw.toString(),
        leg2OutRaw: result.leg2OutRaw.toString(),
        bounds: {
          lenderAvailableRaw: result.bounds.lenderAvailableRaw.toString(),
          lenderAvailableUsd: result.bounds.lenderAvailableUsd,
          leg1DepthRaw: result.bounds.leg1DepthRaw.toString(),
          leg1DepthUsd: result.bounds.leg1DepthUsd,
          leg2DepthRaw: result.bounds.leg2DepthRaw.toString(),
          leg2DepthUsd: result.bounds.leg2DepthUsd,
          minFeasibleRaw: result.bounds.minFeasibleRaw.toString(),
          feasibleMaxRaw: result.bounds.feasibleMaxRaw.toString(),
          feasibleMaxUsd: result.bounds.feasibleMaxUsd,
          binding: result.bounds.binding,
        },
        evaluations: result.evaluations,
        tickCrossing,
        sources: {
          poolReads: 'slot0(), liquidity(), fee(), token0(), token1(), decimals() at the pinned block; tick-crossing reads tickSpacing(), tickBitmap(int16), ticks(int24) at the same block',
          lender: 'Aave V3 getReserveData(base).aTokenAddress then balanceOf(aToken) at the pinned block',
          costs: 'baseFeeUsd = measured gasUsd from the route quote; l2L1DataFeeUsd = measured Base L1 fee; priorityFeeBidUsd = 0 extra above eth_gasPrice',
        },
      };
    };

    const routesWithOptimal = await Promise.all(
      scan.routes.map(async (route) => {
        if (route.status === 'FAILED') return route;
        const leg1IsA = route.leg1.venueId === pair.venueA.id;
        const depthLeg1 = leg1IsA ? depthAResult : depthBResult;
        const depthLeg2 = leg1IsA ? depthBResult : depthAResult;
        if (!depthLeg1.ok || !depthLeg2.ok) {
          return { ...route, optimalSize: { status: 'FAILED', usable: false, reason: !depthLeg1.ok ? depthLeg1.reason : !depthLeg2.ok ? depthLeg2.reason : 'pool depth read FAILED' } };
        }
        const venueLeg1 = leg1IsA ? pair.venueA : pair.venueB;
        const venueLeg2 = leg1IsA ? pair.venueB : pair.venueA;
        const optimalSize = await optimalForRoute(route, depthLeg1.depth, depthLeg2.depth, venueLeg1, venueLeg2);
        if (optimalSize.status !== 'OK') anyFailed = true;
        return { ...route, optimalSize };
      }),
    );

    const executablePair = ARB_EXECUTABLE_PAIRS.some((row) => row.id === pair.id && row.chainId === pair.chainId);
    const deployedAddress = chainEntry(chainId).flashLiquidator;
    let executeReadiness: Record<string, unknown>;
    if (!executablePair) {
      executeReadiness = {
        ready: false,
        contract: deployedAddress,
        reason: `quote-only pair ${pair.id}: a venue needs a router the canonical FlashLiquidator does not hold; scan --executable for a same-router pair`,
      };
    } else if (deployedAddress.toLowerCase() === zeroAddress) {
      executeReadiness = {
        ready: false,
        contract: deployedAddress,
        reason: `no FlashLiquidator is deployed on ${pair.chainName}; deploy the canonical contract, then run owner setup`,
      };
    } else {
      try {
        const [cap, poolA, poolB, provider, gasCap, paused, operator] = await Promise.all([
          client.readContract({ address: deployedAddress, abi: execProbeAbi, functionName: 'maxLoan', args: [pair.base as `0x${string}`], blockNumber }),
          client.readContract({ address: deployedAddress, abi: execProbeAbi, functionName: 'allowedPool', args: [pair.venueA.pool], blockNumber }),
          client.readContract({ address: deployedAddress, abi: execProbeAbi, functionName: 'allowedPool', args: [pair.venueB.pool], blockNumber }),
          client.readContract({ address: deployedAddress, abi: execProbeAbi, functionName: 'providerEnabled', args: [1], blockNumber }),
          client.readContract({ address: deployedAddress, abi: execProbeAbi, functionName: 'maxGasPrice', blockNumber }),
          client.readContract({ address: deployedAddress, abi: execProbeAbi, functionName: 'paused', blockNumber }),
          client.readContract({ address: deployedAddress, abi: execProbeAbi, functionName: 'operator', blockNumber }),
        ]);
        const problems: string[] = [];
        if (cap === 0n) problems.push('maxLoan(base) is 0 (CapUnset)');
        else if (cap < amountIn) problems.push(`maxLoan(base) ${cap} is below the planned loan ${amountIn}`);
        if (!poolA) problems.push(`allowedPool(${pair.venueA.pool}) is false`);
        if (!poolB) problems.push(`allowedPool(${pair.venueB.pool}) is false`);
        if (!provider) problems.push('providerEnabled(1 Aave) is false');
        if (gasCap === 0n) problems.push('maxGasPrice is 0 (GasCapUnset)');
        else if (gasCap < gasPriceWei) problems.push(`maxGasPrice ${gasCap} is below this block gas price ${gasPriceWei}`);
        if (paused) problems.push('paused() is true');
        if (operator.toLowerCase() === zeroAddress) problems.push('operator() is zero');
        executeReadiness = {
          ready: problems.length === 0,
          contract: deployedAddress,
          checks: {
            maxLoan: cap.toString(),
            allowedPoolA: poolA,
            allowedPoolB: poolB,
            providerEnabled1: provider,
            maxGasPrice: gasCap.toString(),
            paused,
            operator,
          },
          reason:
            problems.length === 0
              ? 'deployed contract answers the canonical execute getters and the owner setup is in place'
              : problems.join('; '),
        };
      } catch (err) {
        executeReadiness = {
          ready: false,
          contract: deployedAddress,
          reason: `deployed address ${deployedAddress} does not answer the universal execute getters: ${firstLine(err)}`,
        };
      }
    }

    // Live minProfitBps is 1 bps on all three chains (read 2026-12-30).
    const contractMinProfitBps = 1n;
    const flashFeeRaw = (amountIn * BigInt(Math.round(flashFeeBps * 1_000_000)) + 9999_999_999n) / 10_000_000_000n;
    const contractFloor = (amountIn * contractMinProfitBps) / 10_000n;
    const contractMinOut = amountIn + flashFeeRaw + contractFloor;
    let executePlan: Record<string, unknown>;
    if (!executablePair) {
      executePlan = { prepared: false, reason: `pair ${pair.id} is not a same-router executable pair` };
    } else if (scan.best === undefined || scan.best.status !== 'OK') {
      executePlan = { prepared: false, reason: 'no successful route to build; every direction failed' };
    } else if (!scan.best.floor.ok) {
      executePlan = {
        prepared: false,
        reason: `route does not clear the net floor after gas and fees: net ${scan.best.net.netUsd.toFixed(8)} USD < floor ${scan.best.floorUsd.toFixed(8)} USD; not profitable, no execute plan`,
      };
    } else {
      const expectedOut = BigInt(scan.best.leg2.amountOut);
      if (expectedOut < contractMinOut) {
        executePlan = {
          prepared: false,
          reason: `expected return ${expectedOut} is below the contract minimum ${contractMinOut} (loan + flash fee + ${contractMinProfitBps} bps floor); not profitable`,
        };
      } else {
        const built = buildArbExecuteRoute({
          pair,
          fromVenueId: scan.best.leg1.venueId,
          amount: amountIn,
          minOut: contractMinOut,
          minProfitUsd: 0n,
          deadline: BigInt(Math.floor(Date.now() / 1000) + 300),
        });
        executePlan = built.ok
          ? {
              prepared: true,
              branch: 'would send only with --confirm and DRY_RUN=false after the contract is deployed and owner setup is verified',
              to: deployedAddress,
              selector: encodeArbExecuteRoute(built.route).slice(0, 10),
              calldata: encodeArbExecuteRoute(built.route),
              minOut: contractMinOut.toString(),
              minProfitUsd: '0',
              deadline: built.route.deadline.toString(),
            }
          : { prepared: false, reason: built.reason };
      }
    }

    const read = dualTime(Date.now());
    const chainReport: Record<string, unknown> = {
      readOnly: true,
      chain: pair.chainName,
      chainId: pair.chainId,
      pair: pair.id,
      executablePair,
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
      price: {
        ethUsd: baseUsd,
        quoteUsd,
        source: priceSource,
        marketStatus: market.ok ? (market.reading.code === 'cached' ? 'READY (cached)' : 'READY') : 'FAILED',
        readAtUtc: priceRead.utc,
        readAtLosAngeles: priceRead.losAngeles,
      },
      oracle: {
        baseRaw: baseRaw.toString(),
        quoteRaw: quoteRaw.toString(),
        baseUsd: oracleBaseUsd,
        quoteUsd,
        source: `${pair.oracle} getAssetPrice at ${rpcHost} block ${blockNumber}`,
      },
      status: scan.status,
      routes: routesWithOptimal.map((route) => {
        if (route.status === 'FAILED') return route;
        return {
          ...route,
          best: scan.best === route,
          netAtReadPt: read.losAngeles,
        };
      }),
      best: scan.best ?? null,
      executeReadiness,
      executePlan,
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
          if (fresh.status === 'FAILED') anyFailed = true;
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

  if (anyFailed) process.exitCode = 1;
  if (json) {
    console.log(JSON.stringify(reports, null, 2));
    return;
  }
  for (const raw of reports) {
    const report = raw as Record<string, unknown>;
    console.log(`\n=== ${String(report.chain)} ${String(report.pair)} · block ${String(report.block)} · read ${String(report.readAtLosAngeles)} (${String(report.readAtUtc)}) ===`);
          console.log(`RPC ${String(report.rpcHost)} · size $${String(report.sizeUsd)} · slippage ${String(report.slippageBps)} bps · flash fee ${String(report.flashFeeBps)} bps (live Aave FLASHLOAN_PREMIUM_TOTAL)`);
    const priceBlock = report.price as { source: string; readAtLosAngeles: string; readAtUtc: string; ethUsd: number };
    console.log(`ETH/USD ${priceBlock.ethUsd} · source ${priceBlock.source} · read ${priceBlock.readAtLosAngeles} (${priceBlock.readAtUtc})`);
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
      console.log(`  floor ${Number(route.floorUsd).toFixed(8)} USD (zero-line profit floor (net above zero)): ${route.floor !== undefined && (route.floor as { ok: boolean }).ok ? 'CLEARS' : 'DOES NOT CLEAR'}`);
      const optimal = route.optimalSize as Record<string, unknown> | undefined;
      if (optimal !== undefined) {
        console.log(
          `  optimal size: ${String(optimal.status)}${optimal.status === 'OK' ? ` · ${String(optimal.verdict)} loan ${String(optimal.loanRaw)} raw · net ${Number(optimal.netUsd).toFixed(8)} USD` : ` · ${String(optimal.reason)}`}`,
        );
      }
    }
    console.log(`verdict: ${String(report.verdict)}`);
    const readiness = report.executeReadiness as { ready: boolean; contract: string; reason: string };
    console.log(`execute readiness: ${readiness.ready ? 'READY' : 'NOT READY'} · contract ${readiness.contract} · ${readiness.reason}`);
    const plan = report.executePlan as { prepared: boolean; reason?: string; selector?: string; minOut?: string };
    console.log(`execute plan: ${plan.prepared ? `PREPARED selector ${String(plan.selector)} minOut ${String(plan.minOut)} (unsigned; read-only)` : `NOT PREPARED · ${String(plan.reason)}`}`);
    if (report.replay !== undefined) {
      const replayInfo = report.replay as { passes: Array<Record<string, unknown>> };
      console.log('read-only replay:');
      for (const pass of replayInfo.passes) {
        console.log(`  pass ${String(pass.pass)}: ${String(pass.status)} net ${pass.netUsd === null ? 'FAILED' : Number(pass.netUsd).toFixed(8)} floor ${pass.floorUsd === null ? 'n/a' : Number(pass.floorUsd).toFixed(8)} at ${String(pass.readAtLosAngeles)} (${String(pass.readAtUtc)})`);
      }
    }
  }
  console.log(`\narbitrage scan read-only: nothing signed, nothing sent. quote pairs: ${ARB_PAIRS.map((p) => p.id).join(', ')}; executable pairs: ${ARB_EXECUTABLE_PAIRS.map((p) => p.id).join(', ')}`);
  console.log(`backlog gap rules: ${BACKLOG_SUMMARY.scannerSees} of ${BACKLOG_SUMMARY.n} recent winners visible; flags cover pair, venue, fee tier, 3+ pools, backrun and unconfirmed venue; data data/arb-backlog-winners-2026-12-29.json`);
}

main().catch((err: unknown) => {
  console.error(`arbitrage scan FAILED: ${firstLine(err)}`);
  process.exitCode = 1;
});
