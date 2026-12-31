// PURPOSE: Operator script that runs arb heartbeat for aave-keeper-base.
/**
 * Arbitrage heartbeat: probe every configured venue and pair on every chain,
 * return every price, compare every same-chain pair, and prepare an unsigned
 * FlashLiquidator.execute(Route) plan for every profitable discrepancy.
 *
 *   npm run arb:heartbeat
 *   npm run arb:heartbeat -- --chain base --chain ethereum --json
 *   npm run arb:heartbeat -- --chain all --size-usd 500 --slippage-bps 30
 *   npm run arb:heartbeat -- --write
 *
 * Definition: docs/definitions/arbitrage.md. Arbitrage is a same-transaction
 * round trip on one chain, funded by a flash loan, with net strictly above zero
 * after all eight required cost terms. A failed read prints FAILED and has no
 * price; it is never zero. Cross-chain moves and single-venue gaps are not
 * arbitrage. This script never signs or sends: --send/--live is refused unless
 * DRY_RUN=false and --confirm, and this build holds no live sender.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createPublicClient, http, parseAbi, zeroAddress } from 'viem';
import { arbitrum, base, mainnet } from 'viem/chains';
import { arbOpportunitySource, createEvmQuoteFn, type ArbDirectionOk, type ArbPair } from '../src/arbitrage.js';
import { ARB_EXECUTABLE_PAIRS } from '../src/arbitrage.js';
import { chainEntry } from '../src/chains.js';
import { dualTime } from '../src/clock.js';
import {
  buildArbHeartbeat,
  formatArbHeartbeat,
  venuePricesFromRouteScan,
  type ArbHeartbeatRouteInput,
  type VenuePriceProbe,
} from '../src/arb-heartbeat.js';
import { ETHEREUM_SINGLE_VENUES, EYES_EVM_PAIRS, type EyesChain } from '../src/eyes.js';
import {
  BlockHeartbeatGate as Gate,
  CHAIN_BLOCK_PROFILES,
  discoverTokenCycles,
  formatTokenCycle,
  nextPollDelayMs,
  type HeartbeatChain,
  type SweepPlan,
  type TokenPairEdge,
} from '../src/block-heartbeat.js';
import { readL1FeeUsd, representativePayload } from '../src/l1-fee.js';
import { createEthUsdPrice, priceConfigFromEnv } from '../src/price-usd.js';
import { loadEnvLayers } from '../src/secrets.js';
import { scanSolanaQuote, solanaRpcCall, solanaRpcConfig } from '../src/solana.js';

const oracleAbi = parseAbi(['function getAssetPrice(address asset) view returns (uint256)']);
const poolAbi = parseAbi(['function FLASHLOAN_PREMIUM_TOTAL() view returns (uint128)']);

function argValue(argv: readonly string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  return index >= 0 ? argv[index + 1] : undefined;
}

function argValues(argv: readonly string[], flag: string): string[] {
  const out: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === flag) {
      const value = argv[index + 1];
      if (value !== undefined) out.push(value);
    }
  }
  return out;
}

function num(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`${name} must be a positive number, got ${value}`);
  return parsed;
}

function firstLine(err: unknown): string {
  return err instanceof Error ? (err.message.split('\n')[0] ?? err.name) : String(err);
}

function usableHttp(value: string | undefined): string | undefined {
  if (value === undefined || !URL.canParse(value)) return undefined;
  const parsed = new URL(value);
  return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? value : undefined;
}

function rpcUrlFor(pair: ArbPair): string {
  if (pair.chainId === 8453) return usableHttp(process.env.BASE_RPC_URL) ?? `https://${pair.rpcHost}`;
  if (pair.chainId === 42161) return usableHttp(process.env.ARBITRUM_RPC_URL) ?? `https://${pair.rpcHost}`;
  return usableHttp(process.env.ETHEREUM_RPC_URL) ?? usableHttp(process.env.RPC_URL) ?? `https://${pair.rpcHost}`;
}

const chainFor = (chainId: number) => (chainId === 8453 ? base : chainId === 42161 ? arbitrum : mainnet);

const WETH_BY_CHAIN: Record<number, `0x${string}`> = {
  1: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
  8453: '0x4200000000000000000000000000000000000006',
  42161: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
};

const SECOND_HOSTS: Record<number, string> = {
  1: 'https://eth.drpc.org',
  8453: 'https://base.drpc.org',
  42161: 'https://arbitrum-one-rpc.publicnode.com',
};

interface PairProbeResult {
  prices: VenuePriceProbe[];
  routes: ArbHeartbeatRouteInput[];
}

async function probeEvmPair(
  pair: ArbPair,
  sizeUsd: number,
  slippageBps: number,
  opts: { rpcUrl?: string; blockNumber?: bigint } = {},
): Promise<PairProbeResult> {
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
  const weth = WETH_BY_CHAIN[pair.chainId];
  let oracleEthUsd: number;
  if (pair.baseSymbol === 'WETH') oracleEthUsd = baseUsd;
  else if (pair.quoteSymbol === 'WETH') oracleEthUsd = quoteUsd;
  else {
    if (weth === undefined) throw new Error(`no WETH fallback address is recorded for chain ${pair.chainId}`);
    const raw = await client.readContract({ address: pair.oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [weth], blockNumber });
    oracleEthUsd = Number(raw) / 1e8;
    if (!Number.isFinite(oracleEthUsd) || oracleEthUsd <= 0) throw new Error('Aave oracle WETH price is not positive');
  }
  const priceReader = createEthUsdPrice({ ...priceConfigFromEnv(process.env), oracle: async () => oracleEthUsd });
  const market = await priceReader.read();
  const ethUsd = market.ok ? market.reading.usd : oracleEthUsd;
  if (!market.ok) throw new Error(`ETH/USD price FAILED: ${market.detail.split('\n')[0] ?? 'unavailable'}`);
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
    if (l1.source !== 'measured') throw new Error(`Base L1 fee FAILED: ${l1.reason ?? 'unknown'}`);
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
  const block = blockNumber.toString();
  const prices = venuePricesFromRouteScan(pair, scan, block);
  const entry = chainEntry(pair.chainId);
  const contractAddress = entry.flashLiquidator.toLowerCase() === zeroAddress ? undefined : entry.flashLiquidator;
  const routes: ArbHeartbeatRouteInput[] = scan.routes
    .filter((route): route is ArbDirectionOk => route.status === 'OK')
    .map((route) => ({
      pair,
      route,
      prices: { baseUsd: pricedBaseUsd, quoteUsd: pricedQuoteUsd },
      amountIn,
      amountInUsd,
      flashFeeBps,
      priorityFeeBidUsd: 0,
      ...(contractAddress === undefined ? {} : { contractAddress }),
      block,
    }));
  return { prices, routes };
}

async function probeEvmWithRetry(pair: ArbPair, sizeUsd: number, slippageBps: number): Promise<PairProbeResult> {
  const primaryUrl = rpcUrlFor(pair);
  const first = await probeEvmPair(pair, sizeUsd, slippageBps, { rpcUrl: primaryUrl });
  if (!first.prices.some((row) => row.status === 'FAILED')) return first;
  const secondUrl = SECOND_HOSTS[pair.chainId];
  if (secondUrl === undefined) return first;
  const primaryHost = new URL(primaryUrl).host;
  const secondHost = new URL(secondUrl).host;
  if (primaryHost === secondHost) return first;
  const pinnedBlock = first.prices.find((row) => row.block !== undefined)?.block;
  if (pinnedBlock === undefined) return first;
  const second = await probeEvmPair(pair, sizeUsd, slippageBps, { rpcUrl: secondUrl, blockNumber: BigInt(pinnedBlock) });
  if (second.prices.some((row) => row.status === 'FAILED')) return first;
  return second;
}

function failedPairPrices(pair: ArbPair, reason: string, now = Date.now()): VenuePriceProbe[] {
  const stamp = dualTime(now);
  return [pair.venueA, pair.venueB].map((venue) => ({
    chain: pair.chainName,
    chainId: pair.chainId,
    pairId: pair.id,
    baseSymbol: pair.baseSymbol,
    quoteSymbol: pair.quoteSymbol,
    venueId: venue.id,
    venueName: venue.name,
    side: 'failed' as const,
    status: 'FAILED' as const,
    reason,
    source: venue.source,
    readAtUtc: stamp.utc,
    readAtLosAngeles: stamp.losAngeles,
  }));
}

function solanaPrices(scan: Awaited<ReturnType<typeof scanSolanaQuote>>): VenuePriceProbe[] {
  const base = {
    chain: 'solana',
    chainId: scan.chainId,
    pairId: 'solana:SOL/USDC',
    baseSymbol: 'SOL',
    quoteSymbol: 'USDC',
  };
  const stamp = (readAtUtc: string, readAtLosAngeles: string) => ({ readAtUtc, readAtLosAngeles });
  const [leg1, leg2] = scan.quotes;
  const rows: VenuePriceProbe[] = [];
  if (leg1 === undefined || leg1.ok !== true) {
    rows.push({
      ...base,
      venueId: 'jupiter',
      venueName: 'Jupiter aggregator SOL->USDC',
      side: 'failed',
      status: 'FAILED',
      reason: scan.reason ?? leg1?.reason ?? 'Solana SOL->USDC quote FAILED',
      source: leg1?.source ?? 'Jupiter Swap V2',
      ...stamp(scan.readAtUtc, scan.readAtLosAngeles),
    });
  } else {
    const sol = Number(leg1.inAmount) / 1e9;
    const usdc = Number(leg1.outAmount) / 1e6;
    const price = usdc / sol;
    rows.push({
      ...base,
      venueId: 'jupiter',
      venueName: 'Jupiter aggregator SOL->USDC',
      side: 'sell-base',
      ...(Number.isFinite(price) && price > 0 ? { priceQuotePerBase: price } : {}),
      status: Number.isFinite(price) && price > 0 ? 'OK' : 'FAILED',
      ...(Number.isFinite(price) && price > 0 ? {} : { reason: 'non-positive SOL price; FAILED, never zero' }),
      ...(scan.rpc?.slot === undefined ? {} : { block: String(scan.rpc.slot) }),
      source: leg1.source,
      ...stamp(leg1.readAtUtc, leg1.readAtLosAngeles),
    });
  }
  if (leg2 === undefined || leg2.ok !== true) {
    rows.push({
      ...base,
      venueId: 'jupiter',
      venueName: 'Jupiter aggregator USDC->SOL',
      side: 'failed',
      status: 'FAILED',
      reason: scan.reason ?? leg2?.reason ?? 'Solana USDC->SOL quote FAILED',
      source: leg2?.source ?? 'Jupiter Swap V2',
      ...stamp(scan.readAtUtc, scan.readAtLosAngeles),
    });
  } else {
    const sol = Number(leg2.outAmount) / 1e9;
    const usdc = Number(leg2.inAmount) / 1e6;
    const price = usdc / sol;
    rows.push({
      ...base,
      venueId: 'jupiter',
      venueName: 'Jupiter aggregator USDC->SOL',
      side: 'buy-base',
      ...(Number.isFinite(price) && price > 0 ? { priceQuotePerBase: price } : {}),
      status: Number.isFinite(price) && price > 0 ? 'OK' : 'FAILED',
      ...(Number.isFinite(price) && price > 0 ? {} : { reason: 'non-positive SOL price; FAILED, never zero' }),
      ...(scan.rpc?.slot === undefined ? {} : { block: String(scan.rpc.slot) }),
      source: leg2.source,
      ...stamp(leg2.readAtUtc, leg2.readAtLosAngeles),
    });
  }
  return rows;
}

function configuredWant(requested: readonly string[]): (chain: EyesChain) => boolean {
  return (chain: EyesChain): boolean => requested.includes('all') || requested.includes(chain);
}

function configuredPairs(want: (chain: EyesChain) => boolean): ArbPair[] {
  const pairByKey = new Map<string, ArbPair>();
  for (const pair of [...EYES_EVM_PAIRS, ...ARB_EXECUTABLE_PAIRS]) {
    if (!want(pair.chainName as EyesChain)) continue;
    pairByKey.set(`${pair.chainId}|${pair.id}|${pair.venueA.id}|${pair.venueB.id}`, pair);
  }
  return [...pairByKey.values()];
}

function allChainCycleCandidates(): ReturnType<typeof discoverTokenCycles> {
  const edges: TokenPairEdge[] = [...EYES_EVM_PAIRS, ...ARB_EXECUTABLE_PAIRS].map((pair) => ({
    pairId: pair.id,
    chain: pair.chainName,
    a: pair.baseSymbol,
    b: pair.quoteSymbol,
  }));
  return discoverTokenCycles(edges);
}

interface ProbeCollection {
  prices: VenuePriceProbe[];
  routes: ArbHeartbeatRouteInput[];
  skippedReads: VenuePriceProbe[];
}

async function collectProbes(
  want: (chain: EyesChain) => boolean,
  sizeUsd: number,
  slippageBps: number,
  sizeSol: number,
): Promise<ProbeCollection> {
  const pairs = configuredPairs(want);
  const prices: VenuePriceProbe[] = [];
  const routes: ArbHeartbeatRouteInput[] = [];
  const skippedReads: VenuePriceProbe[] = [];
  const stamp = dualTime(Date.now());
  const settled = await Promise.allSettled(pairs.map(async (pair) => probeEvmWithRetry(pair, sizeUsd, slippageBps)));
  for (const [index, outcome] of settled.entries()) {
    const pair = pairs[index];
    if (pair === undefined) continue;
    if (outcome.status === 'fulfilled') {
      prices.push(...outcome.value.prices);
      routes.push(...outcome.value.routes);
    } else {
      console.error(`arbitrage heartbeat probe FAILED for ${pair.id}: ${firstLine(outcome.reason)}`);
      prices.push(...failedPairPrices(pair, `FAILED: ${firstLine(outcome.reason)}`));
    }
  }
  if (want('ethereum')) {
    for (const venue of ETHEREUM_SINGLE_VENUES) {
      skippedReads.push({
        chain: 'ethereum',
        chainId: 1,
        pairId: `ethereum:${venue.route}`,
        baseSymbol: venue.route.split('/')[0] ?? '?',
        quoteSymbol: venue.route.split('/')[1]?.split(' ')[0] ?? '?',
        venueId: venue.venue,
        venueName: venue.venue,
        side: 'failed',
        status: 'SKIPPED',
        reason: `${venue.reason}; one recorded venue has no second venue for a same-chain comparison, so no price gap is computed`,
        source: venue.source,
        readAtUtc: stamp.utc,
        readAtLosAngeles: stamp.losAngeles,
      });
    }
  }
  if (want('solana')) {
    try {
      const scan = await scanSolanaQuote({
        env: process.env,
        amountInLamports: BigInt(Math.max(1, Math.round(sizeSol * 1e9))),
        slippageBps,
      });
      prices.push(...solanaPrices(scan));
    } catch (error) {
      const failedAt = dualTime(Date.now());
      prices.push({
        chain: 'solana',
        chainId: 'solana-mainnet',
        pairId: 'solana:SOL/USDC',
        baseSymbol: 'SOL',
        quoteSymbol: 'USDC',
        venueId: 'jupiter',
        venueName: 'Jupiter aggregator SOL/USDC',
        side: 'failed',
        status: 'FAILED',
        reason: `FAILED: ${firstLine(error)}`,
        source: 'Jupiter Swap V2 and Solana RPC',
        readAtUtc: failedAt.utc,
        readAtLosAngeles: failedAt.losAngeles,
      });
    }
  }
  return { prices, routes, skippedReads };
}

function reportEnvelope(report: ReturnType<typeof buildArbHeartbeat>, skippedSingleVenues: number) {
  return {
    ...report,
    skippedSingleVenues,
    multihopCandidates: allChainCycleCandidates().map((cycle) => ({
      ...cycle,
      status: 'CANDIDATE_NOT_PROVEN',
      reason: 'needs a quote on every leg before it is a proven opportunity',
      text: formatTokenCycle(cycle),
    })),
  };
}

async function watchBlocks(input: {
  argv: readonly string[];
  requested: string[];
  want: (chain: EyesChain) => boolean;
  sizeUsd: number;
  slippageBps: number;
  sizeSol: number;
  write: boolean;
  json: boolean;
}): Promise<void> {
  const gate = new Gate();
  const timers: NodeJS.Timeout[] = [];
  let stopping = false;
  const maxSweepsRaw = argValue(input.argv, '--max-sweeps');
  const maxSweeps = maxSweepsRaw === undefined ? Number.POSITIVE_INFINITY : num(maxSweepsRaw, Number.POSITIVE_INFINITY, '--max-sweeps');
  let finishedSweeps = 0;

  const chainRpc = (chain: HeartbeatChain): { chainId: number; rpcUrl: string } | undefined => {
    if (chain === 'solana') return undefined;
    const representative = EYES_EVM_PAIRS.find((pair) => pair.chainName === chain);
    if (representative === undefined) return undefined;
    return { chainId: representative.chainId, rpcUrl: rpcUrlFor(representative) };
  };

  const runSweep = async (plan: SweepPlan): Promise<void> => {
    const started = Date.now();
    let outcome: { ok: boolean; error?: string } = { ok: false, error: 'sweep did not finish' };
    try {
      const collected = await collectProbes(input.want, input.sizeUsd, input.slippageBps, input.sizeSol);
      const report = buildArbHeartbeat({ prices: collected.prices, routes: collected.routes, argv: input.argv, env: process.env });
      const envelope = {
        schema: 'block-heartbeat-sweep/1',
        sweepId: plan.sweepId,
        triggerChain: plan.triggerChain,
        triggerBlock: plan.triggerBlock,
        heads: plan.heads,
        budgetMs: plan.budgetMs,
        computeMs: Date.now() - started,
        report: reportEnvelope(report, collected.skippedReads.length),
      };
      const dir = join(process.cwd(), 'state', 'block-heartbeat');
      mkdirSync(dir, { recursive: true });
      appendFileSync(join(dir, 'sweeps.jsonl'), `${JSON.stringify(envelope)}\n`);
      if (input.write) writeFileSync(join(dir, 'last.json'), `${JSON.stringify(envelope, null, 2)}\n`);
      if (input.json) console.log(JSON.stringify(envelope));
      else {
        console.log(`block heartbeat ${plan.sweepId} trigger=${plan.triggerChain}:${plan.triggerBlock} heads=${plan.heads.map((head) => `${head.chain}:${head.block}`).join(',')}`);
        console.log(formatArbHeartbeat(report));
      }
      outcome = report.exitCode === 0 ? { ok: true } : { ok: false, error: 'one or more heartbeat reads FAILED' };
    } catch (error) {
      outcome = { ok: false, error: `FAILED: ${firstLine(error)}` };
      console.error(`block heartbeat sweep ${plan.sweepId} FAILED: ${firstLine(error)}`);
    }
    const finished = gate.finishSweep(Date.now(), outcome);
    finishedSweeps += 1;
    const computeMs = finished.result.computeMs;
    const budgetNote = finished.result.withinBudget ? '' : ' OVER BUDGET';
    console.error(`block heartbeat ${finished.result.sweepId} done ok=${String(finished.result.ok)} computeMs=${computeMs} budgetMs=${finished.result.budgetMs}${budgetNote}`);
    if (stopping) return;
    if (finished.next === undefined) {
      if (finishedSweeps >= maxSweeps) shutdown(0);
      return;
    }
    if (finishedSweeps >= maxSweeps) {
      shutdown(0);
      return;
    }
    void runSweep(finished.next).catch((error: unknown) => {
      console.error(`block heartbeat sweep loop FAILED: ${firstLine(error)}`);
      process.exitCode = 1;
    });
  };

  const shutdown = (code: number): void => {
    if (stopping) return;
    stopping = true;
    for (const timer of timers) clearTimeout(timer);
    process.exitCode = code;
  };
  process.once('SIGINT', () => shutdown(0));
  process.once('SIGTERM', () => shutdown(0));

  const watched = input.requested.includes('all')
    ? (Object.keys(CHAIN_BLOCK_PROFILES) as HeartbeatChain[])
    : (input.requested as HeartbeatChain[]);
  for (const chain of watched) {
    const rpc = chainRpc(chain);
    if (chain !== 'solana' && rpc === undefined) {
      console.error(`block heartbeat FAILED: no configured pair for chain ${chain}; no block trigger on that chain`);
      process.exitCode = 1;
      continue;
    }
    const chainId = rpc?.chainId;
    const client = chainId === undefined ? undefined : createPublicClient({
      chain: chainFor(chainId),
      transport: http(rpc?.rpcUrl ?? '', { timeout: 15_000, retryCount: 1 }),
    });
    const poll = async (): Promise<void> => {
      if (stopping) return;
      try {
        let blockNumber: string;
        if (chain === 'solana') {
          const slot = await solanaRpcCall({ rpcUrl: solanaRpcConfig(process.env).rpcUrl, method: 'getSlot', params: [{ commitment: 'confirmed' }] });
          if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 0) throw new Error(`Solana getSlot returned ${JSON.stringify(slot)}`);
          blockNumber = String(slot);
        } else {
          if (client === undefined) throw new Error(`no client for ${chain}`);
          blockNumber = (await client.getBlockNumber()).toString();
        }
        const accepted = gate.acceptBlock({ chain, blockNumber, observedAt: Date.now() });
        if (accepted.sweep !== undefined) void runSweep(accepted.sweep).catch((error: unknown) => {
          console.error(`block heartbeat sweep loop FAILED: ${firstLine(error)}`);
          process.exitCode = 1;
        });
      } catch (error) {
        console.error(`block heartbeat poll FAILED ${chain}: ${firstLine(error)}`);
      }
      if (!stopping) timers.push(setTimeout(() => {
        poll().catch((error: unknown) => {
          console.error(`block heartbeat poll loop FAILED ${chain}: ${firstLine(error)}`);
          process.exitCode = 1;
        });
      }, nextPollDelayMs(chain, Date.now(), Date.now())));
    };
    timers.push(setTimeout(() => {
      poll().catch((error: unknown) => {
        console.error(`block heartbeat poll loop FAILED ${chain}: ${firstLine(error)}`);
        process.exitCode = 1;
      });
    }, nextPollDelayMs(chain, Date.now())));
  }
  if (process.exitCode === 1) return;
  process.stderr.write(`block heartbeat watch: ${watched.join(', ')} staggered; one all-chain sweep per new block; send refused (report-only)\n`);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const json = argv.includes('--json');
  const write = argv.includes('--write');
  const watch = argv.includes('--watch-blocks');
  const sendRequested = argv.includes('--send') || argv.includes('--live');
  const sizeUsd = num(argValue(argv, '--size-usd'), 500, '--size-usd');
  const sizeSol = num(argValue(argv, '--size-sol'), 1, '--size-sol');
  const slippageBps = num(argValue(argv, '--slippage-bps'), 30, '--slippage-bps');
  if (slippageBps > 10_000) throw new Error('--slippage-bps must be 0 to 10000');
  const chainArgs = argValues(argv, '--chain');
  const requested = chainArgs.length === 0 ? ['all'] : chainArgs.map((value) => value.toLowerCase());
  const allowed = ['all', 'ethereum', 'base', 'arbitrum', 'solana'];
  for (const chain of requested) {
    if (!allowed.includes(chain)) throw new Error(`--chain must be one of ${allowed.join(', ')}, got ${chain}`);
  }
  const want = configuredWant(requested);
  loadEnvLayers();

  if (watch) {
    if (sendRequested) throw new Error('REFUSED --watch-blocks and --send/--live together: this build has no live signer and the heartbeat is report-only');
    await watchBlocks({ argv, requested, want, sizeUsd, slippageBps, sizeSol, write, json });
    return;
  }

  const collected = await collectProbes(want, sizeUsd, slippageBps, sizeSol);
  const report = buildArbHeartbeat({ prices: collected.prices, routes: collected.routes, argv, env: process.env });
  const envelope = reportEnvelope(report, collected.skippedReads.length);
  if (write) {
    const dir = join(process.cwd(), 'state', 'arb-heartbeat');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'last.json'), `${JSON.stringify(envelope, null, 2)}\n`);
  }
  if (json) console.log(JSON.stringify(envelope, null, 2));
  else {
    console.log(formatArbHeartbeat(report));
    const cycles = envelope.multihopCandidates;
    console.log(`multihop candidates: ${cycles.length} (candidates only; each needs a quote on every leg before it is a proven opportunity)`);
    for (const cycle of cycles) console.log(`- ${cycle.text}`);
  }
  if (sendRequested) {
    console.error(
      `arbitrage heartbeat send: refused: ${report.send.allowed ? 'no live signer is wired in this build; plans are unsigned, nothing signed or sent' : report.send.reason}`,
    );
    process.exitCode = 1;
    return;
  }
  process.exitCode = report.exitCode;
}

main().catch((err: unknown) => {
  console.error(`arbitrage heartbeat FAILED: ${firstLine(err)}`);
  process.exitCode = 1;
});
