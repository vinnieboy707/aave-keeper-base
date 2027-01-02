#!/usr/bin/env node
// PURPOSE: Operator script that runs scout radar for aave-keeper-base.
/**
 * Arbitrage scout radar live pass (read-only).
 *
 * Validates the full registry (chains, venues, 18 flash lenders, Etherscan V2
 * and other APIs, official docs), prints the all-combination plan for every
 * pair x venue x lender x both directions across Ethereum, Base, Arbitrum and
 * Solana, takes a fresh live quote on each pair (QuoterV2 on the EVM pairs,
 * keyless Jupiter on Solana), and runs the System 1 scanner so only strictly
 * positive net after gas, swap fees and flash fee becomes a candidate. No
 * profit floor is applied: the highest net route is chosen.
 *
 * Read-only: no key value is read, nothing is signed, no transaction is sent;
 * every combination reports the closed send gate and `sends:false`.
 *
 *   npm run scout:radar
 */
import { createPublicClient, custom, type Hex } from 'viem';
import { arbitrum, base, mainnet } from 'viem/chains';
import { ARB_EXECUTABLE_PAIRS, arbOpportunitySource, createEvmQuoteFn, type ArbDirectionResult, type ArbPair } from '../src/arbitrage.js';
import { formatLosAngelesTime } from '../src/health-exact.js';
import { readL1FeeUsd, representativePayload } from '../src/l1-fee.js';
import { PRICE_PING_CHAINS, decodeAssetsPrices, encodeGetAssetsPrices, readChainPrices } from '../src/price-ping.js';
import { sharedRateBudget, writeRateBudgetRecord } from '../src/rate-budget.js';
import {
  ACROSS_ENV,
  ZEROEX_ENV,
  acrossKeyPresent,
  acrossQuote,
  chainflipQuote,
  zeroExCrossChainQuote,
  zeroExKeyPresent,
  type ChainflipAsset,
} from '../src/cross-chain-bridges.js';
import {
  CROSS_CHAIN_BRIDGES,
  CROSS_CHAIN_CLAIMS,
  CROSS_CHAIN_DATASET_CHECK,
  CROSS_CHAIN_FAILED_DOC_READS,
  CROSS_CHAIN_SLIPPAGE_BPS,
  CROSS_CHAIN_SOURCES,
  THORCHAIN_FEE_NOTE,
  buildCrossChainRouteReport,
  buildSpreadScanTable,
  crossChainDirectedPairs,
  scanCadenceForChain,
  validateCrossChainRegistry,
  type CrossChain,
  type CrossChainBridgeId,
  type CrossChainBridgeQuoteRow,
  type CrossChainPriceRead,
} from '../src/cross-chain-radar.js';
import {
  BASE_BACKRUN_MEASUREMENT,
  BOTTLENECK_SOURCES,
  CHAIN_PLAYBOOKS,
  SMALL_BOT_EDGES,
  canBaseBackrun,
  validateArbitragePlaybooks,
} from '../src/arbitrage-playbooks.js';
import {
  SCOUT_APIS,
  SCOUT_CHAIN_RPC_HOSTS,
  SCOUT_MARKETS,
  SCOUT_SCAN_CHAINS,
  SCOUT_VENUES,
  SCOUT_VENUE_LANES,
  SOLANA_NO_FLASH_LENDER,
  UNISWAP_V4_FLASH_ID_GAP,
  buildScoutPlan,
  parseScoutOraclePrices,
  quoteScoutDirection,
  scoutLaneByVenueKey,
  scoutLenderRows,
  scoutMarketPairs,
  scoutOraclePriceAssets,
  scoutRpcWithHostFailover,
  validateScoutRegistry,
  type ScoutPoolRef,
  type ScoutReadCall,
  type ScoutRpcHost,
} from '../src/scout-radar.js';
import { jupiterOrderQuote, LAMPORTS_PER_SOL, SOL_MINT, USDC_MINT } from '../src/solana.js';
import {
  runSystemOnePass,
  SYSTEM_ONE_OWNER,
  type LiveSourceRead,
  type SystemOneAlert,
  type ScoutPair,
  type ScoutQuote,
  type ScoutRouteKey,
} from '../src/system-one.js';

const JOB = 'scout-radar';
const SIZE_USD = 500;
const SLIPPAGE_BPS = 30;
type EvmChain = 'ethereum' | 'base' | 'arbitrum';

interface ChainScanState {
  chain: EvmChain;
  pair: ArbPair;
  usdcAmountIn: bigint;
  baseUsd: number;
  quoteUsd: number;
  gasPriceWei: bigint;
  l1FeeUsd: number;
  quote: ReturnType<typeof createEvmQuoteFn>;
  blockNumber: bigint;
  host: string;
  routes: ArbDirectionResult[];
  pricesUsd: Record<string, number>;
}

function firstLine(err: unknown): string {
  return err instanceof Error ? (err.message.split('\n')[0] ?? err.name) : String(err);
}

const hostCursor: Record<EvmChain, number> = { ethereum: 0, base: 0, arbitrum: 0 };
const hostsUsed: Record<EvmChain, Map<string, number>> = { ethereum: new Map(), base: new Map(), arbitrum: new Map() };
const hostFailures: Record<EvmChain, string[]> = { ethereum: [], base: [], arbitrum: [] };

/** Hosts in failover order, starting at the last host that answered. */
function orderedHosts(chain: EvmChain): ScoutRpcHost[] {
  const hosts = SCOUT_CHAIN_RPC_HOSTS[chain];
  const start = hostCursor[chain] % hosts.length;
  return [...hosts.slice(start), ...hosts.slice(0, start)];
}

function noteHost(chain: EvmChain, hostId: string, failures: readonly string[]): void {
  const hosts = SCOUT_CHAIN_RPC_HOSTS[chain];
  const index = hosts.findIndex((host) => host.hostId === hostId);
  if (index >= 0) hostCursor[chain] = index;
  hostsUsed[chain].set(hostId, (hostsUsed[chain].get(hostId) ?? 0) + 1);
  for (const failure of failures) if (!hostFailures[chain].includes(failure)) hostFailures[chain].push(failure);
}

function activeHost(chain: EvmChain): ScoutRpcHost {
  const hosts = SCOUT_CHAIN_RPC_HOSTS[chain];
  return hosts[hostCursor[chain] % hosts.length] ?? hosts[0]!;
}

function hostSummary(chain: EvmChain): string {
  const used = [...hostsUsed[chain].entries()].map(([id, count]) => `${id}x${count}`).join(', ');
  return used === '' ? 'no host used' : used;
}

async function rpcCall(chain: EvmChain, method: string, params: unknown[]): Promise<unknown> {
  const attempt = await scoutRpcWithHostFailover(orderedHosts(chain), async (host) => {
    const response = await sharedRateBudget().fetch(
      JOB,
      host.url,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(15_000),
      },
      { hostIds: [host.hostId] },
    );
    if (!response.ok) throw new Error(`${method} HTTP ${response.status} at ${new URL(host.url).host}`);
    const body = (await response.json()) as { result?: unknown; error?: { message?: string } };
    if (body.error !== undefined) throw new Error(`${method}: ${body.error.message ?? 'RPC error'} at ${new URL(host.url).host}`);
    if (body.result === undefined) throw new Error(`${method}: no result at ${new URL(host.url).host}`);
    return body.result;
  });
  if (!attempt.ok) throw new Error(`${method} FAILED on every ${chain} host: ${attempt.failures.join('; ')}`);
  noteHost(chain, attempt.hostId, attempt.failures);
  return attempt.value;
}

function chainFetch(chain: EvmChain): typeof fetch {
  return async (_input, init) => {
    const attempt = await scoutRpcWithHostFailover(orderedHosts(chain), async (host) => {
      const response = await sharedRateBudget().fetch(JOB, host.url, init, { hostIds: [host.hostId] });
      if (!response.ok) throw new Error(`HTTP ${response.status} at ${new URL(host.url).host}`);
      return response;
    });
    if (!attempt.ok) throw new Error(`${chain} fetch FAILED on every host: ${attempt.failures.join('; ')}`);
    noteHost(chain, attempt.hostId, attempt.failures);
    return attempt.value;
  };
}

function jupiterFetch(): typeof fetch {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    return sharedRateBudget().fetch(JOB, url, init, { hostIds: ['jupiter-v2'] });
  };
}

function budgetedClient(chain: 'ethereum' | 'base' | 'arbitrum') {
  const viemChain = chain === 'ethereum' ? mainnet : chain === 'base' ? base : arbitrum;
  return createPublicClient({
    chain: viemChain,
    transport: custom({
      request: async ({ method, params }: { method: string; params?: unknown }) => {
        const list = Array.isArray(params) ? params : params === undefined ? [] : [params];
        return rpcCall(chain, method, list);
      },
    }),
  });
}

async function main(): Promise<void> {
  const startedMs = Date.now();
  const readAtUtc = new Date(startedMs).toISOString();
  const readAtPt = formatLosAngelesTime(new Date(startedMs));
  const errors: string[] = [];
  const registry = validateScoutRegistry();
  if (!registry.ok) {
    console.error(JSON.stringify({ schema: 'scout-radar/v1', ok: false, problems: registry.problems }, null, 2));
    process.exit(1);
  }

  const pairs: ScoutPair[] = scoutMarketPairs();
  pairs.push({
    id: 'solana:SOL/USDC',
    chain: 'solana',
    chainId: 0,
    tokenA: SOL_MINT,
    tokenB: USDC_MINT,
    venues: SCOUT_VENUES.filter((venue) => venue.chain === 'solana').map((venue) => venue.id),
  });
  const lenders = [...scoutLenderRows(), SOLANA_NO_FLASH_LENDER];
  const plan = buildScoutPlan(pairs, lenders);
  const blockerCodes: Record<string, number> = {};
  for (const blocker of plan.blockers) blockerCodes[blocker.code] = (blockerCodes[blocker.code] ?? 0) + 1;

  const venueQuotes: { chain: string; status: 'LIVE' | 'FAILED'; detail: string; readAtUtc: string; readAtPt: string }[] = [];
  const scanQuoteByKey = new Map<string, ScoutQuote>();
  const scanTriggers: { chain: 'ethereum' | 'base' | 'arbitrum'; block: string; readAtUtc: string; maxQuoteAgeMs: number }[] = [];
  const quotedVenueIds = new Set(SCOUT_VENUES.filter((venue) => venue.quoteStatus === 'QUOTED_IN_CODE').map((venue) => venue.id));
  const chainStates = new Map<EvmChain, ChainScanState>();

  for (const chain of ['ethereum', 'base', 'arbitrum'] as const) {
    const pair = ARB_EXECUTABLE_PAIRS.find((candidate) => candidate.chainName === chain);
    if (pair === undefined) {
      venueQuotes.push({ chain, status: 'FAILED', detail: 'no executable pair recorded', readAtUtc, readAtPt });
      continue;
    }
    try {
      const priceRead = await readChainPrices({ config: PRICE_PING_CHAINS[chain], fetchImpl: chainFetch(chain) });
      const baseRawText = priceRead.prices[pair.base.toLowerCase()];
      const quoteRawText = priceRead.prices[pair.quote.toLowerCase()];
      if (baseRawText === undefined || quoteRawText === undefined) throw new Error(`Aave oracle read has no price for ${pair.baseSymbol}/${pair.quoteSymbol}`);
      const baseRaw = BigInt(baseRawText);
      const quoteRaw = BigInt(quoteRawText);
      const baseUsd = Number(baseRaw) / 1e8;
      const quoteUsd = Number(quoteRawText) / 1e8;
      const blockHex = await rpcCall(chain, 'eth_blockNumber', []);
      const gasHex = await rpcCall(chain, 'eth_gasPrice', []);
      if (typeof blockHex !== 'string' || typeof gasHex !== 'string') throw new Error('block or gas price answer is not hex');
      const blockNumber = BigInt(blockHex);
      const gasPriceWei = BigInt(gasHex);
      const client = budgetedClient(chain);
      const quoteHost = new URL(activeHost(chain).url).host;
      const quote = createEvmQuoteFn({ client, rpcHost: quoteHost, blockNumber, paceMs: 0 });
      const oracleRequest = scoutOraclePriceAssets(chain);
      const oracleCall = encodeGetAssetsPrices(oracleRequest.assets, oracleRequest.oracle);
      const oracleRaw = await rpcCall(chain, 'eth_call', [{ to: oracleCall.to, data: oracleCall.data }, `0x${blockNumber.toString(16)}`]);
      if (typeof oracleRaw !== 'string') throw new Error('Aave oracle getAssetsPrices answer is not hex data');
      const oraclePrices = parseScoutOraclePrices(oracleRequest, decodeAssetsPrices(oracleRaw, oracleRequest.assets.length));
      const amountIn = (BigInt(Math.round(SIZE_USD * 1e8)) * 10n ** BigInt(pair.baseDecimals)) / baseRaw;
      if (amountIn <= 0n) throw new Error('size is too small to buy one base unit');
      const amountInUsd = (Number(amountIn) / 10 ** pair.baseDecimals) * baseUsd;
      const usdcAmountIn = (BigInt(Math.round(SIZE_USD * 1e8)) * 10n ** BigInt(pair.quoteDecimals)) / quoteRaw;
      if (usdcAmountIn <= 0n) throw new Error('size is too small to buy one USDC unit');
      const l1 =
        pair.chainId === 1
          ? { usd: 0, source: 'measured' as const }
          : await readL1FeeUsd(
              client,
              representativePayload({
                to: pair.venueA.pool,
                data: '0x',
                gas: 400_000n,
                maxFeePerGas: gasPriceWei,
                maxPriorityFeePerGas: 0n,
                chainId: pair.chainId,
              }),
              baseUsd,
              pair.chainId,
            );
      const pricesUsd: Record<string, number> = { ...oraclePrices };
      for (const [tokenAddress, raw] of Object.entries(priceRead.prices)) {
        const key = tokenAddress.toLowerCase();
        if (pricesUsd[key] === undefined) pricesUsd[key] = /^\d+$/.test(raw) ? Number(BigInt(raw)) / 1e8 : Number.NaN;
      }
      chainStates.set(chain, {
        chain,
        pair: pair as ArbPair,
        usdcAmountIn,
        baseUsd,
        quoteUsd,
        gasPriceWei,
        l1FeeUsd: l1.usd,
        quote,
        blockNumber,
        host: hostSummary(chain),
        routes: [],
        pricesUsd,
      });
      const scan = await arbOpportunitySource({
        pair: pair as ArbPair,
        amountIn,
        amountInUsd,
        prices: { baseUsd, quoteUsd },
        quote,
        flashFeeBps: 0,
        gasPriceWei,
        ethUsd: baseUsd,
        l1FeeUsd: l1.usd,
        slippageBps: SLIPPAGE_BPS,
      });
      const routes: ArbDirectionResult[] = scan.routes;
      const stateForRoutes = chainStates.get(chain);
      if (stateForRoutes !== undefined) stateForRoutes.routes = routes;
      const okCount = routes.filter((route) => route.status === 'OK').length;
      const firstFail = routes.find((route) => route.status === 'FAILED');
      venueQuotes.push({
        chain,
        status: okCount > 0 ? 'LIVE' : 'FAILED',
        detail:
          (okCount > 0
            ? `${okCount}/2 fresh quote cycle(s) on ${pair.id} at block ${blockNumber} (hosts: ${hostSummary(chain)}); l1 fee: ${l1.source === 'measured' ? `measured $${l1.usd}` : `fallback $${l1.usd}`}`
            : `both quote cycles FAILED: ${firstFail?.status === 'FAILED' ? firstFail.reason : 'unknown'}`) +
          `${hostFailures[chain].length === 0 ? '' : `; host failures: ${hostFailures[chain].join(' | ')}`}`,
        readAtUtc,
        readAtPt,
      });
    } catch (error) {
      const reason = firstLine(error);
      venueQuotes.push({ chain, status: 'FAILED', detail: reason, readAtUtc, readAtPt });
      errors.push(`venue ${chain}: ${reason}`);
    }
  }

  for (const chain of ['ethereum', 'base', 'arbitrum'] as const) {
    const state = chainStates.get(chain);
    if (state === undefined) continue;
    const scanStarted = Date.now();
    const blockTag = `0x${state.blockNumber.toString(16)}`;
    const call: ScoutReadCall = async (to, data) => {
      const result = await rpcCall(chain, 'eth_call', [{ to, data }, blockTag]);
      if (typeof result !== 'string') throw new Error(`eth_call to ${to} returned a non-string answer`);
      return result as Hex;
    };
    const cache = new Map<string, ScoutPoolRef | null>();
    const markets = SCOUT_MARKETS.filter((entry) => entry.chain === chain);
    const lanes = SCOUT_VENUE_LANES[chain];
    const ethUsd = state.pricesUsd[state.pair.base.toLowerCase()] ?? state.baseUsd;
    let ok = 0;
    let failed = 0;
    let firstFail: string | undefined;
    let quoteSeq = 0;
    for (const entry of markets) {
      for (const lane of lanes) {
        for (const direction of ['A->B', 'B->A'] as const) {
          quoteSeq += 1;
          const quote = await quoteScoutDirection({
            market: entry,
            lane,
            direction,
            pricesUsd: state.pricesUsd,
            sizeUsd: SIZE_USD,
            block: state.blockNumber.toString(),
            gasPriceWei: state.gasPriceWei,
            ethUsd,
            l1FeeUsd: state.l1FeeUsd,
            readAtUtc: new Date().toISOString(),
            quoteSeq,
            call,
            cache,
          });
          scanQuoteByKey.set(`${chain}:${entry.id}:${lane.id}:${direction}`, quote);
          if (quote.ok) ok += 1;
          else {
            failed += 1;
            firstFail ??= `${entry.id} ${lane.id} ${direction}: ${quote.reason ?? 'unknown'}`;
          }
        }
      }
    }
    venueQuotes.push({
      chain,
      status: ok > 0 ? 'LIVE' : 'FAILED',
      detail: `${ok}/${ok + failed} fresh direction quotes across ${markets.length} pairs x ${lanes.length} venue keys x 2 directions at block ${state.blockNumber} (hosts: ${hostSummary(chain)})${hostFailures[chain].length === 0 ? '' : `; host failures: ${hostFailures[chain].join(' | ')}`}${firstFail === undefined ? '' : `; first failure: ${firstFail}`}`,
      readAtUtc: new Date().toISOString(),
      readAtPt: formatLosAngelesTime(new Date()),
    });
    if (ok === 0) errors.push(`venue ${chain}: all ${ok + failed} fresh direction quotes FAILED: ${firstFail ?? 'unknown'}`);
    scanTriggers.push({
      chain,
      block: state.blockNumber.toString(),
      readAtUtc: new Date().toISOString(),
      maxQuoteAgeMs: Math.max(120_000, Date.now() - scanStarted + 5_000),
    });
  }

  let solanaQuote: Record<string, unknown>;
  try {
    const quoted = await jupiterOrderQuote({ inputMint: SOL_MINT, outputMint: USDC_MINT, amount: LAMPORTS_PER_SOL, fetchImpl: jupiterFetch() });
    if (quoted.ok) {
      solanaQuote = {
        status: 'LIVE',
        inputMint: quoted.inputMint,
        outputMint: quoted.outputMint,
        inAmount: quoted.inAmount,
        outAmount: quoted.outAmount,
        router: quoted.router,
        source: quoted.source,
        readAtUtc: quoted.readAtUtc,
        readAtLosAngeles: quoted.readAtLosAngeles,
        lender: 'UNKNOWN: no Solana flash lender exists in the repo',
        executable: false,
        block: 'no_solana_flash_lender',
      };
    } else {
      solanaQuote = { status: 'FAILED', reason: quoted.reason, source: quoted.source, readAtUtc: quoted.readAtUtc, readAtLosAngeles: quoted.readAtLosAngeles };
      errors.push(`solana quote: ${quoted.reason}`);
    }
  } catch (error) {
    const reason = firstLine(error);
    solanaQuote = { status: 'FAILED', reason, readAtUtc, readAtPt };
    errors.push(`solana quote: ${reason}`);
  }

  const crossChainRegistry = validateCrossChainRegistry();
  if (!crossChainRegistry.ok) errors.push(`cross-chain registry: ${crossChainRegistry.problems.join('; ')}`);
  const playbookRegistry = validateArbitragePlaybooks();
  if (!playbookRegistry.ok) errors.push(`arbitrage playbooks: ${playbookRegistry.problems.join('; ')}`);
  const crossChainReads: CrossChainPriceRead[] = [];
  const crossChainBridgeQuotes: CrossChainBridgeQuoteRow[] = [];
  const bridgeFetch = (hostId: string): typeof fetch => async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    return sharedRateBudget().fetch(JOB, url, init, { hostIds: [hostId] });
  };
  const chainflipFetchImpl = bridgeFetch('chainflip-swap');
  const zeroExFetchImpl = bridgeFetch('zeroex-crosschain');
  const acrossFetchImpl = bridgeFetch('across-api');
  const evmChainOf = (chain: CrossChain): EvmChain | undefined => (chain === 'solana' ? undefined : chain);
  const buyByChain = new Map<EvmChain, { ok: true; wethOut: bigint } | { ok: false; reason: string }>();
  for (const chain of ['ethereum', 'base', 'arbitrum'] as const) {
    const state = chainStates.get(chain);
    if (state === undefined) {
      const reason = 'no live chain state (oracle, gas or block read FAILED)';
      buyByChain.set(chain, { ok: false, reason });
      crossChainReads.push({ chain, asset: 'WETH', referencePriceUsd: null, buyPriceUsd: null, sellPriceUsd: null, dexFeeBps: null, gasUsd: null, readAtUtc: null, detail: reason });
      continue;
    }
    const okRoutes = state.routes.filter((route): route is Extract<ArbDirectionResult, { status: 'OK' }> => route.status === 'OK');
    const routeA = okRoutes.find((route) => route.direction.startsWith(`${state.pair.venueA.id}->`));
    const routeB = okRoutes.find((route) => route.direction.startsWith(`${state.pair.venueB.id}->`));
    const buyLeg = routeB?.leg2 ?? routeA?.leg2;
    const sellLeg = routeA?.leg1 ?? routeB?.leg1;
    if (buyLeg === undefined || sellLeg === undefined) {
      const reasons = state.routes.map((route) => (route.status === 'FAILED' ? `${route.direction}: ${route.reason}` : `${route.direction}: OK`)).join('; ') || 'no live quote route in this pass';
      const reason = `live DEX quote FAILED: ${reasons}`;
      buyByChain.set(chain, { ok: false, reason });
      crossChainReads.push({ chain, asset: 'WETH', referencePriceUsd: null, buyPriceUsd: null, sellPriceUsd: null, dexFeeBps: null, gasUsd: null, readAtUtc, detail: reason });
      continue;
    }
    try {
      if (buyLeg.tokenIn.toLowerCase() !== state.pair.quote.toLowerCase() || buyLeg.tokenOut.toLowerCase() !== state.pair.base.toLowerCase()) {
        throw new Error(`buy leg tokens ${buyLeg.tokenIn}->${buyLeg.tokenOut} are not USDC->WETH`);
      }
      if (sellLeg.tokenIn.toLowerCase() !== state.pair.base.toLowerCase() || sellLeg.tokenOut.toLowerCase() !== state.pair.quote.toLowerCase()) {
        throw new Error(`sell leg tokens ${sellLeg.tokenIn}->${sellLeg.tokenOut} are not WETH->USDC`);
      }
      const usdcInRaw = BigInt(buyLeg.amountIn);
      const wethOutRaw = BigInt(buyLeg.amountOut);
      const wethInRaw = BigInt(sellLeg.amountIn);
      const usdcOutRaw = BigInt(sellLeg.amountOut);
      if (usdcInRaw <= 0n || wethOutRaw <= 0n || wethInRaw <= 0n || usdcOutRaw <= 0n) throw new Error('a live quote amount is not a positive integer');
      const usdcInUsd = (Number(usdcInRaw) / 10 ** state.pair.quoteDecimals) * state.quoteUsd;
      const wethBought = Number(wethOutRaw) / 10 ** state.pair.baseDecimals;
      const buyPriceUsd = usdcInUsd / wethBought;
      const wethSold = Number(wethInRaw) / 10 ** state.pair.baseDecimals;
      const usdcOutUsd = (Number(usdcOutRaw) / 10 ** state.pair.quoteDecimals) * state.quoteUsd;
      const sellPriceUsd = usdcOutUsd / wethSold;
      const gasUnitsText = buyLeg.gasUnits ?? sellLeg.gasUnits;
      const gasUsd =
        gasUnitsText !== undefined && /^\d+$/.test(gasUnitsText)
          ? (Number(gasUnitsText) * Number(state.gasPriceWei) / 1e18) * state.baseUsd + state.l1FeeUsd
          : null;
      buyByChain.set(chain, { ok: true, wethOut: wethOutRaw });
      crossChainReads.push({
        chain,
        asset: 'WETH',
        referencePriceUsd: state.baseUsd / state.quoteUsd,
        buyPriceUsd,
        sellPriceUsd,
        dexFeeBps: buyLeg.feeBps,
        gasUsd,
        readAtUtc: buyLeg.readAtUtc,
        detail: `live QuoterV2 WETH/USDC at block ${state.blockNumber} (hosts: ${state.host}); buy ${buyLeg.venueId} fee ${buyLeg.feeBps} bps, sell ${sellLeg.venueId} fee ${sellLeg.feeBps} bps; reference from Aave oracle WETH/USD ${state.baseUsd} and USDC/USD ${state.quoteUsd}; gas ${gasUnitsText ?? 'missing'} units plus L1 $${state.l1FeeUsd}`,
      });
    } catch (error) {
      const reason = firstLine(error);
      buyByChain.set(chain, { ok: false, reason });
      crossChainReads.push({ chain, asset: 'WETH', referencePriceUsd: null, buyPriceUsd: null, sellPriceUsd: null, dexFeeBps: null, gasUsd: null, readAtUtc, detail: `live DEX quote FAILED: ${reason}` });
    }
  }
  crossChainReads.push({
    chain: 'solana',
    asset: null,
    referencePriceUsd: null,
    buyPriceUsd: null,
    sellPriceUsd: null,
    dexFeeBps: null,
    gasUsd: null,
    readAtUtc: typeof solanaQuote.readAtUtc === 'string' ? solanaQuote.readAtUtc : null,
    detail:
      'SOL/USDC Jupiter quote is live on Solana, but there is no second same-asset SOL price on an EVM chain in the repo; USDC bridge quotes are still requested where a bridge supports Solana',
  });
  const usdcAmountRaw = '500000000';
  for (const { from, to, key } of crossChainDirectedPairs()) {
    const touchesSolana = from === 'solana' || to === 'solana';
    const assetName = touchesSolana ? 'USDC' : 'WETH';
    const originBuy = evmChainOf(from) === undefined ? undefined : buyByChain.get(evmChainOf(from) as EvmChain);
    const amountRaw = touchesSolana ? usdcAmountRaw : originBuy?.ok === true ? originBuy.wethOut.toString() : null;
    const evmStateFor = (chain: CrossChain): ChainScanState | undefined => {
      const evm = evmChainOf(chain);
      return evm === undefined ? undefined : chainStates.get(evm);
    };
    const priceState = touchesSolana ? evmStateFor(from === 'solana' ? to : from) : evmStateFor(from);
    const priceUsd = touchesSolana ? (priceState?.quoteUsd ?? null) : (priceState?.baseUsd ?? null);
    const decimals = touchesSolana ? 6 : 18;
    const tokenFor = (chain: CrossChain): string => {
      if (chain === 'solana') return touchesSolana ? USDC_MINT : SOL_MINT;
      const state = evmStateFor(chain);
      return state === undefined ? '' : touchesSolana ? state.pair.quote : state.pair.base;
    };
    const failed = (bridge: CrossChainBridgeId, reason: string): void => {
      crossChainBridgeQuotes.push({ bridge, from, to, asset: assetName, ok: false, feeBps: null, bridgeFixedUsd: null, feeUsd: null, estimatedSeconds: null, livePriceRiskBps: null, reason });
    };
    if (amountRaw === null) {
      failed('zerox', `no live origin DEX buy amount on ${from} to size ${key}; bridge fee is not computed`);
      failed('across', `no live origin DEX buy amount on ${from} to size ${key}; bridge fee is not computed`);
      failed('chainflip', `no live origin DEX buy amount on ${from} to size ${key}; bridge fee is not computed`);
      continue;
    }
    const zero = await zeroExCrossChainQuote({
      env: process.env,
      request: { from, to, sellToken: tokenFor(from), buyToken: tokenFor(to), sellAmount: amountRaw, originAddress: SYSTEM_ONE_OWNER, destinationAddress: SYSTEM_ONE_OWNER, slippageBps: 100 },
      fetchImpl: zeroExFetchImpl,
    });
    if (zero.ok) {
      const sellRaw = BigInt(zero.sellAmount);
      const buyRaw = BigInt(zero.buyAmount);
      const diff = sellRaw > buyRaw ? sellRaw - buyRaw : 0n;
      const feeUsd = priceUsd === null ? null : (Number(diff) / 10 ** decimals) * priceUsd;
      const feeBps = feeUsd === null ? null : (feeUsd / SIZE_USD) * 10_000;
      crossChainBridgeQuotes.push({
        bridge: 'zerox', from, to, asset: assetName, ok: feeBps !== null, feeBps, bridgeFixedUsd: 0, feeUsd,
        estimatedSeconds: zero.estimatedTimeSeconds, livePriceRiskBps: null,
        ...(feeBps === null ? { reason: `0x quote has no usable fee USD on ${key}` } : {}),
        readAtUtc: zero.readAtUtc,
      });
    } else {
      failed('zerox', zero.reason);
    }
    const across = await acrossQuote({
      env: process.env,
      request: { from, to, sellToken: tokenFor(from), buyToken: tokenFor(to), sellAmount: amountRaw, depositor: SYSTEM_ONE_OWNER, recipient: SYSTEM_ONE_OWNER },
      fetchImpl: acrossFetchImpl,
    });
    if (across.ok) {
      const feeUsdOverride = across.totalFeeUsd !== null && Number.isFinite(Number(across.totalFeeUsd)) ? Number(across.totalFeeUsd) : null;
      const sellRaw = BigInt(amountRaw);
      const buyRaw = BigInt(across.destinationAmount);
      const diff = sellRaw > buyRaw ? sellRaw - buyRaw : 0n;
      const feeUsd = feeUsdOverride ?? (priceUsd === null ? null : (Number(diff) / 10 ** decimals) * priceUsd);
      const feeBps = feeUsd === null ? null : (feeUsd / SIZE_USD) * 10_000;
      crossChainBridgeQuotes.push({
        bridge: 'across', from, to, asset: assetName, ok: feeBps !== null, feeBps, bridgeFixedUsd: 0, feeUsd,
        estimatedSeconds: across.expectedFillTimeMs === null ? null : across.expectedFillTimeMs / 1000, livePriceRiskBps: null,
        ...(feeBps === null ? { reason: `Across quote has no usable fee USD on ${key}` } : {}),
        readAtUtc: across.readAtUtc,
      });
    } else {
      failed('across', across.reason);
    }
    const cfAsset: ChainflipAsset = touchesSolana ? 'USDC' : 'ETH';
    const cf = await chainflipQuote({ from, to, asset: cfAsset, amountRaw, fetchImpl: chainflipFetchImpl });
    if (cf.ok) {
      const feeRaw = BigInt(cf.feeRaw);
      const feeUsd = priceUsd === null ? null : (Number(feeRaw) / 10 ** decimals) * priceUsd;
      const feeBps = feeUsd === null ? null : (feeUsd / SIZE_USD) * 10_000;
      crossChainBridgeQuotes.push({
        bridge: 'chainflip', from, to, asset: cfAsset, ok: feeBps !== null, feeBps, bridgeFixedUsd: 0, feeUsd,
        estimatedSeconds: cf.estimatedDurationSeconds, livePriceRiskBps: cf.livePriceRiskBps,
        ...(feeBps === null ? { reason: `Chainflip quote has no usable fee USD on ${key}` } : {}),
        readAtUtc: cf.readAtUtc,
      });
    } else {
      failed('chainflip', cf.reason);
    }
  }
  const crossChainReport = buildCrossChainRouteReport({
    sizeUsd: SIZE_USD,
    reads: crossChainReads,
    bridgeQuotes: crossChainBridgeQuotes,
    slippageBps: CROSS_CHAIN_SLIPPAGE_BPS,
    readAtPt: formatLosAngelesTime(new Date()),
  });

  const scanTotals = { combinations: 0, positive: 0 };
  const rejectionCodes: Record<string, number> = {};
  const rejectionSamples: { route: string; code: string; reason: string }[] = [];
  const nonPositive: { route: string; netUsd: number; reason: string }[] = [];
  const candidates: { route: ScoutRouteKey; netUsd: number; key: string; quoteId: string; block: string }[] = [];
  const alerts: SystemOneAlert[] = [];

  for (const trigger of scanTriggers) {
    const result = await runSystemOnePass({
      trigger: { reason: 'manual', chain: trigger.chain, block: trigger.block, readAtUtc: trigger.readAtUtc },
      pairs: pairs.filter((entry) => entry.chain === trigger.chain),
      lenders,
      quote: (route) => {
        const lane = scoutLaneByVenueKey(route.venue);
        if (lane === undefined) return { ok: false, reason: `venue ${route.venue} is not a wired venue lane` };
        const venue = SCOUT_VENUES.find((item) => item.id === lane.venueId);
        if (venue === undefined) return { ok: false, reason: `venue ${route.venue} is not in the scout registry` };
        if (!quotedVenueIds.has(venue.id)) {
          return { ok: false, reason: `venue ${venue.id} is documented_not_quoted: ${venue.note}` };
        }
        const pairId = route.pairId;
        const mapped = scanQuoteByKey.get(`${route.chain}:${pairId}:${route.venue}:${route.direction}`);
        return mapped ?? { ok: false, reason: `no fresh quote mapped for ${route.chain}:${pairId}:${route.venue}:${route.direction}` };
      },
      maxQuoteAgeMs: trigger.maxQuoteAgeMs,
      floorUsd: 0,
      owner: SYSTEM_ONE_OWNER,
      requirement: () => ({
        ok: false,
        code: 'contract_code',
        detail: 'scout radar is read-only: execution gate closed; no lender requirement read is called',
        checks: [],
      }),
      sendGate: { open: false, reason: 'SHADOW: send gate closed and sends:false; no transaction is built or sent' },
      now: () => Date.now(),
    });
    scanTotals.combinations += result.scanned;
    scanTotals.positive += result.positive;
    for (const rejection of result.rejected) {
      rejectionCodes[rejection.code] = (rejectionCodes[rejection.code] ?? 0) + 1;
      if (rejectionSamples.length < 25) rejectionSamples.push({ route: rejection.route, code: rejection.code, reason: rejection.reason });
      if (rejection.code === 'net_not_positive') {
        const match = /net \$(-?\d+(?:\.\d+)?)/.exec(rejection.reason);
        const netUsd = match?.[1] === undefined ? Number.NaN : Number(match[1]);
        if (Number.isFinite(netUsd)) nonPositive.push({ route: rejection.route, netUsd, reason: rejection.reason });
      }
    }
    for (const candidate of result.candidates) {
      candidates.push({ route: candidate.route, netUsd: candidate.netUsd, key: candidate.key, quoteId: candidate.quoteId, block: candidate.block });
    }
    alerts.push(...result.alerts);
  }

  writeRateBudgetRecord(process.cwd(), sharedRateBudget());
  const feed: Record<string, LiveSourceRead> = {};
  for (const row of venueQuotes) feed[row.chain] = { status: row.status, detail: row.detail, readAt: row.readAtUtc };
  const report = {
    schema: 'scout-radar/v1',
    readOnly: true,
    sends: false,
    readAtUtc,
    readAtPt,
    owner: SYSTEM_ONE_OWNER,
    registry: registry.counts,
    chains: [...SCOUT_SCAN_CHAINS],
    uniswapV4FlashGap: UNISWAP_V4_FLASH_ID_GAP,
    apis: SCOUT_APIS.map((api) => ({ id: api.id, envNames: api.envNames, status: api.status, docUrl: api.docUrl, readAtPt: api.docReadAtPt })),
    plan: { total: plan.total, eligible: plan.eligible, byChain: plan.byChain, blockerCodes },
    venueQuotes,
    solanaQuote,
    crossChain: {
      registry: crossChainRegistry,
      sources: CROSS_CHAIN_SOURCES.map((source) => ({ id: source.id, url: source.url, status: source.status, readAtPt: source.readAtPt })),
      claims: CROSS_CHAIN_CLAIMS.length,
      failedDocs: CROSS_CHAIN_FAILED_DOC_READS.map((doc) => ({ url: doc.url, status: doc.status, readAtPt: doc.readAtPt, reason: doc.reason })),
      bridges: CROSS_CHAIN_BRIDGES.map((bridge) => ({
        id: bridge.id,
        envNames: bridge.envNames,
        keyStatus: bridge.keyStatus,
        keyPresent: bridge.id === 'zerox' ? zeroExKeyPresent(process.env) : bridge.id === 'across' ? acrossKeyPresent(process.env) : true,
        quoteEndpoint: bridge.quoteEndpoint,
        chains: bridge.chains,
      })),
      gaps: {
        [ZEROEX_ENV]: zeroExKeyPresent(process.env) ? 'PRESENT' : 'NEEDS_KEY',
        [ACROSS_ENV]: acrossKeyPresent(process.env) ? 'PRESENT' : 'NEEDS_KEY',
        chainflip: 'NO_KEY_REQUIRED: public SDK backend quote is keyless; official BaaS broker API key is for swaps only',
      },
      reads: crossChainReads,
      bridgeQuotes: crossChainBridgeQuotes,
      scan: crossChainReport,
      dataset: CROSS_CHAIN_DATASET_CHECK,
      spreadScan: buildSpreadScanTable(),
      cadence: [
        { chain: 'ethereum', blockSeconds: 12 },
        { chain: 'base', blockSeconds: 2 },
        { chain: 'arbitrum', blockSeconds: 0.25 },
        { chain: 'solana', blockSeconds: 0.4 },
      ].map((row) => scanCadenceForChain(row.chain, row.blockSeconds)),
      thorChainFeeNote: THORCHAIN_FEE_NOTE,
      sends: false,
    },
    playbooks: {
      registry: playbookRegistry,
      chains: CHAIN_PLAYBOOKS,
      bottlenecks: BOTTLENECK_SOURCES,
      smallBotEdges: SMALL_BOT_EDGES,
      baseBackrun: {
        ...BASE_BACKRUN_MEASUREMENT,
        verdict: canBaseBackrun({ seesPendingSwap: false, landsNextBlock: false }),
      },
      sends: false,
    },
    scout: {
      pairs: pairs.length,
      lenders: lenders.length,
      combinations: scanTotals.combinations,
      positive: scanTotals.positive,
      candidates: candidates.slice(0, 20),
      rejectionCodes,
      hosts: { ethereum: hostSummary('ethereum'), base: hostSummary('base'), arbitrum: hostSummary('arbitrum') },
      hostFailures: {
        ethereum: hostFailures.ethereum,
        base: hostFailures.base,
        arbitrum: hostFailures.arbitrum,
      },
      nonPositiveCount: nonPositive.length,
      bestNonPositive: nonPositive.sort((a, b) => b.netUsd - a.netUsd || a.route.localeCompare(b.route)).slice(0, 25),
      rejectionSamples,
    },
    execution: {
      gateOpen: false,
      mode: 'SHADOW',
      sends: false,
      reason: 'send gate closed by default; nothing is signed or sent',
    },
    alerts: { built: alerts.length },
    errors,
    remainingForLive: [
      'send gate open with Chenzo key and explicit confirmation (SHADOW keeps sends:false)',
      'live facts: V4 PoolKey, Curve routes, Balancer pool ids, Base SushiSwap factory, Aerodrome V2 pairs, Camelot V2 fee, BaseSwap fee',
      'SOL_RPC for Solana RPC reads (Jupiter quotes are keyless)',
      'a Solana flash lender decision: none exists in the repo',
      'alert channel key and Supabase relay credentials',
      'cross-chain 0x API key: set ZEROEX_API_KEY in project secrets for 0x Cross-Chain quotes and /status (wired, NEEDS_KEY now)',
      'cross-chain Across API key: set ACROSS_API_KEY in project secrets for Across /v1/quotes (wired, NEEDS_KEY now)',
      'cross-chain Solana price leg: a second same-asset SOL or USDC reference price on an EVM chain is a live fact not in the repo; Solana chain pairs are FAILED until it exists',
      'inventory-based execution needs funds sitting on each chain; that is a Chenzo money decision and is not done by the radar',
      'future Chenzo items outside EVM flash loans: CEX-DEX price gaps and funding-rate gaps (decision and scope)',
      'Torres raw dataset pipeline needs an Allium key; precomputed GitHub results are free and parsed',
      'playbook live facts: V4 PoolKey, Curve/Balancer ids, Camelot V2 fee, Aerodrome V2 pairs, Base SushiSwap factory, BaseSwap fee',
      'Base backrun is BELOW_LIQUIDATIONS: no pending swap feed or Flashblocks listener in the stack',
    ],
  };
  console.log(JSON.stringify(report, null, 2));
  if (feed.ethereum === undefined) errors.push('ethereum venue quote row missing');
}

await main();
