#!/usr/bin/env node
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
import { createPublicClient, custom } from 'viem';
import { arbitrum, base, mainnet } from 'viem/chains';
import { ARB_EXECUTABLE_PAIRS, arbOpportunitySource, createEvmQuoteFn, type ArbDirectionResult, type ArbPair } from '../src/arbitrage.js';
import { formatLosAngelesTime } from '../src/health-exact.js';
import { readL1FeeUsd, representativePayload } from '../src/l1-fee.js';
import { PRICE_PING_CHAINS, PRICE_PING_RPC_URLS, readChainPrices } from '../src/price-ping.js';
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
  SCOUT_SCAN_CHAINS,
  SCOUT_VENUES,
  SOLANA_NO_FLASH_LENDER,
  UNISWAP_V4_FLASH_ID_GAP,
  buildScoutPlan,
  scoutLenderRows,
  validateScoutRegistry,
} from '../src/scout-radar.js';
import { jupiterOrderQuote, LAMPORTS_PER_SOL, SOL_MINT, USDC_MINT } from '../src/solana.js';
import {
  isSystemOneChain,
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
const HOST_BY_CHAIN: Record<'ethereum' | 'base' | 'arbitrum', string> = {
  ethereum: 'eth-drpc',
  base: 'base-drpc',
  arbitrum: 'arbitrum-drpc',
};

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
}

function firstLine(err: unknown): string {
  return err instanceof Error ? (err.message.split('\n')[0] ?? err.name) : String(err);
}

function chainUrl(chain: 'ethereum' | 'base' | 'arbitrum'): string {
  const url = PRICE_PING_RPC_URLS[chain];
  if (url === undefined) throw new Error(`no RPC URL for ${chain}`);
  return url;
}

async function rpcCall(chain: 'ethereum' | 'base' | 'arbitrum', method: string, params: unknown[]): Promise<unknown> {
  const url = chainUrl(chain);
  const response = await sharedRateBudget().fetch(
    JOB,
    url,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(15_000),
    },
    { hostIds: [HOST_BY_CHAIN[chain]] },
  );
  if (!response.ok) throw new Error(`${method} HTTP ${response.status} at ${new URL(url).host}`);
  const body = (await response.json()) as { result?: unknown; error?: { message?: string } };
  if (body.error !== undefined) throw new Error(`${method}: ${body.error.message ?? 'RPC error'} at ${new URL(url).host}`);
  if (body.result === undefined) throw new Error(`${method}: no result at ${new URL(url).host}`);
  return body.result;
}

function chainFetch(chain: 'ethereum' | 'base' | 'arbitrum'): typeof fetch {
  const hostIds = [HOST_BY_CHAIN[chain]];
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    return sharedRateBudget().fetch(JOB, url, init, { hostIds });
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

  const pairs: ScoutPair[] = [];
  for (const pair of ARB_EXECUTABLE_PAIRS) {
    if (!isSystemOneChain(pair.chainName)) continue;
    const chain = pair.chainName;
    pairs.push({
      id: pair.id,
      chain,
      chainId: pair.chainId,
      tokenA: pair.base,
      tokenB: pair.quote,
      venues: SCOUT_VENUES.filter((venue) => venue.chain === chain && venue.quoteStatus !== 'OUTSIDE_SCANNER').map((venue) => venue.id),
    });
  }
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
      const url = chainUrl(chain);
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
      const quote = createEvmQuoteFn({ client, rpcHost: new URL(url).host, blockNumber, paceMs: 0 });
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
        host: new URL(url).host,
        routes: [],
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
          okCount > 0
            ? `${okCount}/2 fresh quote cycle(s) on ${pair.id} at block ${blockNumber} (${new URL(url).host}); l1 fee: ${l1.source === 'measured' ? `measured $${l1.usd}` : `fallback $${l1.usd}`}`
            : `both quote cycles FAILED: ${firstFail?.status === 'FAILED' ? firstFail.reason : 'unknown'}`,
        readAtUtc,
        readAtPt,
      });
      const directions = ['A->B', 'B->A'] as const;
      for (let index = 0; index < directions.length; index += 1) {
        const direction = directions[index];
        const route = routes[index];
        if (direction === undefined) continue;
        const key = `${chain}:${pair.id}:${direction}`;
        if (route === undefined) {
          scanQuoteByKey.set(key, { ok: false, reason: `no live quote cycle for ${direction}` });
        } else if (route.status === 'FAILED') {
          scanQuoteByKey.set(key, { ok: false, reason: route.reason });
        } else {
          scanQuoteByKey.set(key, {
            ok: true,
            quoteId: `scout:${chain}:${blockNumber.toString()}:${route.direction}`,
            readAtUtc: route.leg2.readAtUtc,
            block: blockNumber.toString(),
            grossOutputUsd: amountInUsd + route.net.netUsd,
            inputUsd: amountInUsd,
            swapFeeLeg1Usd: 0,
            swapFeeLeg2Usd: 0,
            l2L1DataFeeUsd: 0,
            baseFeeUsd: 0,
            priorityFeeBidUsd: 0,
          });
        }
      }
      scanTriggers.push({ chain, block: blockNumber.toString(), readAtUtc: new Date().toISOString(), maxQuoteAgeMs: 120_000 });
    } catch (error) {
      const reason = firstLine(error);
      venueQuotes.push({ chain, status: 'FAILED', detail: reason, readAtUtc, readAtPt });
      errors.push(`venue ${chain}: ${reason}`);
    }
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
        detail: `live QuoterV2 WETH/USDC at block ${state.blockNumber} (${state.host}); buy ${buyLeg.venueId} fee ${buyLeg.feeBps} bps, sell ${sellLeg.venueId} fee ${sellLeg.feeBps} bps; reference from Aave oracle WETH/USD ${state.baseUsd} and USDC/USD ${state.quoteUsd}; gas ${gasUnitsText ?? 'missing'} units plus L1 $${state.l1FeeUsd}`,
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
  const candidates: { route: ScoutRouteKey; netUsd: number; key: string; quoteId: string; block: string }[] = [];
  const alerts: SystemOneAlert[] = [];

  for (const trigger of scanTriggers) {
    const result = await runSystemOnePass({
      trigger: { reason: 'manual', chain: trigger.chain, block: trigger.block, readAtUtc: trigger.readAtUtc },
      pairs: pairs.filter((entry) => entry.chain === trigger.chain),
      lenders,
      quote: (route) => {
        const venue = SCOUT_VENUES.find((item) => item.id === route.venue);
        if (venue === undefined) return { ok: false, reason: `venue ${route.venue} is not in the scout registry` };
        if (!quotedVenueIds.has(venue.id)) {
          return { ok: false, reason: `venue ${venue.id} is documented_not_quoted: ${venue.note}` };
        }
        const pairId = route.pairId;
        const mapped = scanQuoteByKey.get(`${route.chain}:${pairId}:${route.direction}`);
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
    for (const rejection of result.rejected) rejectionCodes[rejection.code] = (rejectionCodes[rejection.code] ?? 0) + 1;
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
