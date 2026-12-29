#!/usr/bin/env node
/**
 * System 1 read-only live pass.
 *
 * Reads the price feeds that answer without a key (Aave oracle all-price ping
 * on Ethereum, Base and Arbitrum; Chainlink ETH/USD latestRoundData on
 * Ethereum; live QuoterV2 pool quotes on the three executable pairs), records
 * which sources are LIVE, CONFIGURED, NEEDS_KEY or FAILED, then runs the
 * all-combination scout over the executable pairs, venues and enabled flash
 * lenders in both directions with those fresh quotes. Profitable routes are
 * alerted through the configured channel, or the delivery result says
 * NOT_SENT_NO_DELIVERY_CHANNEL.
 *
 * It never signs, never reads a key value, never deploys and never submits:
 * the execution gate is reported closed and no sender is wired in this runner.
 * A failed read is FAILED with its reason, never zero.
 *
 *   npm run system:one
 */
import { createPublicClient, custom, decodeFunctionResult, encodeFunctionData, parseAbi, type Address, type Hex } from 'viem';
import { arbitrum, base, mainnet } from 'viem/chains';
import { arbOpportunitySource, createEvmQuoteFn, ARB_EXECUTABLE_PAIRS, type ArbDirectionResult, type ArbPair } from '../src/arbitrage.js';
import { envFirst, KEEPER_KEY_NAMES } from '../src/config.js';
import { formatLosAngelesTime } from '../src/health-exact.js';
import { readL1FeeUsd, representativePayload } from '../src/l1-fee.js';
import { liveLoanSources } from '../src/loan-source.js';
import {
  PRICE_PING_CHAINS,
  PRICE_PING_RPC_URLS,
  readChainPrices,
  type PricePingRead,
} from '../src/price-ping.js';
import { sharedRateBudget, writeRateBudgetRecord } from '../src/rate-budget.js';
import {
  buildPriceFeedStatus,
  buildSystemOneAlert,
  createSystemOneSender,
  deliverSystemOneAlerts,
  isSystemOneChain,
  runSystemOnePass,
  SYSTEM_ONE_CHAINS,
  SYSTEM_ONE_MODE,
  SYSTEM_ONE_OWNER,
  SYSTEM_ONE_SENDS,
  systemOneSendGate,
  type LiveSourceRead,
  type ScoutLender,
  type ScoutPair,
  type ScoutQuote,
  type ScoutRouteKey,
  type SystemOneAlert,
} from '../src/system-one.js';

/** Named refusal codes this runner understands, printed so every code has a handler. */
const HANDLED_CODES = {
  priceWebhook: ['not_object', 'action_refused', 'bad_source', 'bad_chain', 'bad_block', 'bad_time', 'bad_prices', 'zero_price'],
  scoutRejection: ['lender_fee_unknown', 'lender_not_on_chain', 'no_venues', 'quote_failed', 'stale_quote', 'costs_missing', 'net_not_positive'],
  lenderRequirement: ['lender_capacity', 'lender_fee', 'lender_pool', 'path_not_allowed', 'initiator', 'same_tx_repayment', 'contract_code', 'owner_payout'],
  pass: ['no_positive_route', 'send_gate_closed', 'no_sender', 'submit_refused', 'requirement_check_failed', 'receipt_bad', 'owner_mismatch'],
};

const JOB = 'system-one-feed';
const CHAINLINK_ETH_USD_FEED: Address = '0x5424384b256154046e9667ddfaaa5e550145215e';
const CHAINLINK_ABI = parseAbi([
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
  'function decimals() view returns (uint8)',
]);
const SIZE_USD = 500;
const SLIPPAGE_BPS = 30;

function firstLine(err: unknown): string {
  return err instanceof Error ? (err.message.split('\n')[0] ?? err.name) : String(err);
}

const HOST_BY_CHAIN: Record<(typeof SYSTEM_ONE_CHAINS)[number], string> = {
  ethereum: 'eth-drpc',
  base: 'base-drpc',
  arbitrum: 'arbitrum-drpc',
};

function chainUrl(chain: (typeof SYSTEM_ONE_CHAINS)[number]): string {
  const url = PRICE_PING_RPC_URLS[chain];
  if (url === undefined) throw new Error(`no RPC URL for ${chain}`);
  return url;
}

function chainFetch(chain: (typeof SYSTEM_ONE_CHAINS)[number]): (input: string | URL | Request, init?: RequestInit) => Promise<Response> {
  const hostIds = [HOST_BY_CHAIN[chain]];
  return (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    return sharedRateBudget().fetch(JOB, url, init, { hostIds });
  };
}

async function rpcCall(chain: (typeof SYSTEM_ONE_CHAINS)[number], method: string, params: unknown[]): Promise<unknown> {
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

function budgetedClient(chain: (typeof SYSTEM_ONE_CHAINS)[number]) {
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
  const sendGateState = systemOneSendGate({ env: process.env, argv: process.argv });
  const submitToExecutor = createSystemOneSender({
    gate: () => sendGateState,
    owner: SYSTEM_ONE_OWNER,
    contract: () => undefined,
    amount: () => 0n,
    minOut: () => 0n,
    deadline: () => BigInt(Math.floor(Date.now() / 1000) + 60),
    sendTransaction: async () => {
      throw new Error('SHADOW: no signer in the read-only runner');
    },
    readReceipt: async () => ({
      ok: false,
      owner: '',
      profitRecipient: '',
      repayAmountRaw: '0',
      requiredRepayRaw: '0',
      profitRaw: '0',
      error: 'SHADOW: no receipt read in the read-only runner',
    }),
  });

  const aave: Record<string, LiveSourceRead> = {};
  const aaveReads: Partial<Record<(typeof SYSTEM_ONE_CHAINS)[number], PricePingRead>> = {};

  for (const chain of SYSTEM_ONE_CHAINS) {
    if (!isSystemOneChain(chain)) continue;
    try {
      const read = await readChainPrices({ config: PRICE_PING_CHAINS[chain], fetchImpl: chainFetch(chain) });
      aave[chain] = {
        status: 'LIVE',
        detail: `block ${read.block}, ${Object.keys(read.prices).length} price(s); ${read.source}`,
        readAt: new Date(read.readAtMs).toISOString(),
      };
      aaveReads[chain] = read;
    } catch (error) {
      const reason = firstLine(error);
      aave[chain] = { status: 'FAILED', detail: reason, readAt: readAtUtc };
      errors.push(`aave ${chain}: ${reason}`);
    }
  }

  const chainlink: Record<string, LiveSourceRead> = {};
  try {
    const latest = await rpcCall('ethereum', 'eth_call', [
      { to: CHAINLINK_ETH_USD_FEED, data: encodeFunctionData({ abi: CHAINLINK_ABI, functionName: 'latestRoundData' }) },
      'latest',
    ]);
    const decimals = await rpcCall('ethereum', 'eth_call', [
      { to: CHAINLINK_ETH_USD_FEED, data: encodeFunctionData({ abi: CHAINLINK_ABI, functionName: 'decimals' }) },
      'latest',
    ]);
    if (typeof latest !== 'string' || typeof decimals !== 'string') throw new Error('Chainlink eth_call answer is not hex');
    const round = decodeFunctionResult({ abi: CHAINLINK_ABI, functionName: 'latestRoundData', data: latest as Hex }) as readonly [bigint, bigint, bigint, bigint, bigint];
    const dec = decodeFunctionResult({ abi: CHAINLINK_ABI, functionName: 'decimals', data: decimals as Hex }) as number;
    const answer = round[1];
    const updatedAt = Number(round[3]);
    const nowSec = Math.floor(Date.now() / 1000);
    const ageSec = nowSec - updatedAt;
    if (answer <= 0n) throw new Error(`Chainlink ETH/USD answer ${answer.toString()} is not positive`);
    const stale = updatedAt === 0 || ageSec > 3600 || ageSec < -60;
    chainlink.ethereum = {
      status: stale ? 'FAILED' : 'LIVE',
      detail: `ETH/USD ${Number(answer) / 10 ** Number(dec)} (decimals ${Number(dec)}), updatedAt ${updatedAt}, age ${ageSec}s${stale ? ' FAILED stale' : ''}`,
      readAt: readAtUtc,
    };
    if (stale) errors.push(`chainlink ethereum: stale feed age ${ageSec}s`);
  } catch (error) {
    const reason = firstLine(error);
    chainlink.ethereum = { status: 'FAILED', detail: reason, readAt: readAtUtc };
    errors.push(`chainlink ethereum: ${reason}`);
  }

  const venueReads: { chain: string; status: 'LIVE' | 'FAILED'; detail: string; readAt: string }[] = [];
  const scanPairs: ScoutPair[] = [];
  const scanLenders: ScoutLender[] = [];
  const scanQuoteByKey = new Map<string, ScoutQuote>();
  const scanTriggers: { chain: (typeof SYSTEM_ONE_CHAINS)[number]; block: string; readAtUtc: string; maxQuoteAgeMs: number }[] = [];

  for (const chain of SYSTEM_ONE_CHAINS) {
    if (!isSystemOneChain(chain)) continue;
    for (const lender of liveLoanSources({ chain })) {
      scanLenders.push({ id: lender.id, name: lender.name, chains: [chain], feeBps: lender.feeBps });
    }
    const pair = ARB_EXECUTABLE_PAIRS.find((candidate) => candidate.chainName === chain);
    const oracleRead = aaveReads[chain];
    if (pair === undefined || oracleRead === undefined) {
      const reason = pair === undefined ? `no executable pair recorded for ${chain}` : `Aave oracle price read FAILED for ${chain}`;
      venueReads.push({ chain, status: 'FAILED', detail: reason, readAt: readAtUtc });
      errors.push(`venue ${chain}: ${reason}`);
      continue;
    }
    const url = PRICE_PING_RPC_URLS[chain];
    if (url === undefined) {
      venueReads.push({ chain, status: 'FAILED', detail: 'no RPC URL for chain', readAt: readAtUtc });
      continue;
    }
    try {
      const baseRawText = oracleRead.prices[pair.base.toLowerCase()];
      const quoteRawText = oracleRead.prices[pair.quote.toLowerCase()];
      if (baseRawText === undefined || quoteRawText === undefined) {
        throw new Error(`Aave oracle read has no price for ${pair.baseSymbol}/${pair.quoteSymbol}`);
      }
      const baseRaw = BigInt(baseRawText);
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
      const okCount = routes.filter((route) => route.status === 'OK').length;
      const firstFail = routes.find((route) => route.status === 'FAILED');
      venueReads.push({
        chain,
        status: okCount > 0 ? 'LIVE' : 'FAILED',
        detail:
          okCount > 0
            ? `${okCount}/2 live quote cycle(s) on ${pair.id} at block ${blockNumber} (${new URL(url).host}); l1 fee: ${l1.source === 'measured' ? `measured $${l1.usd}` : `fallback $${l1.usd}`}`
            : `both quote cycles FAILED: ${firstFail?.status === 'FAILED' ? firstFail.reason : 'unknown'}`,
        readAt: readAtUtc,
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
            quoteId: `arb:${chain}:${blockNumber.toString()}:${route.direction}`,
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
      scanPairs.push({
        id: pair.id,
        chain,
        chainId: pair.chainId,
        tokenA: pair.base,
        tokenB: pair.quote,
        venues: [pair.venueA.id, pair.venueB.id],
      });
      scanTriggers.push({ chain, block: blockNumber.toString(), readAtUtc: new Date().toISOString(), maxQuoteAgeMs: 120_000 });
    } catch (error) {
      const reason = firstLine(error);
      venueReads.push({ chain, status: 'FAILED', detail: reason, readAt: readAtUtc });
      errors.push(`venue ${chain}: ${reason}`);
    }
  }

  const venueLive = venueReads.filter((row) => row.status === 'LIVE').length;
  const venueStatus: LiveSourceRead = {
    status: venueLive === venueReads.length && venueLive > 0 ? 'LIVE' : venueLive > 0 ? 'LIVE' : 'FAILED',
    detail:
      venueReads.length === 0
        ? 'no venue quote was attempted'
        : venueReads.map((row) => `${row.chain}: ${row.status} ${row.detail}`).join('; '),
    readAt: readAtUtc,
  };
  const feedStatus = buildPriceFeedStatus({
    env: process.env,
    readAt: readAtUtc,
    aave,
    chainlink,
    venue: { chains: [...SYSTEM_ONE_CHAINS], read: venueStatus },
    inboundWebhook: {
      configured: true,
      detail:
        'POST /price route on the relay (deploy/relay/price-webhook.js), report-only, bearer RELAY_KEEPER_TOKEN; a valid event is validated by readPriceWebhook and nothing is sent or written',
    },
  });

  const scanTotals = { combinations: 0, positive: 0 };
  const candidates: { route: ScoutRouteKey; netUsd: number; key: string; quoteId: string; block: string }[] = [];
  const rejectionCodes: Record<string, number> = {};
  let alertList: SystemOneAlert[] = [];

  for (const trigger of scanTriggers) {
    const result = await runSystemOnePass({
      trigger: { reason: 'manual', chain: trigger.chain, block: trigger.block, readAtUtc: trigger.readAtUtc },
      pairs: scanPairs.filter((entry) => entry.chain === trigger.chain),
      lenders: scanLenders,
      quote: (route) => {
        const mapped = scanQuoteByKey.get(`${route.chain}:${route.pairId}:${route.direction}`);
        return mapped ?? { ok: false, reason: `no live quote mapped for ${route.chain}:${route.pairId}:${route.direction}` };
      },
      maxQuoteAgeMs: trigger.maxQuoteAgeMs,
      floorUsd: 0,
      owner: SYSTEM_ONE_OWNER,
      requirement: () => ({
        ok: false,
        code: 'contract_code',
        detail: 'read-only runner: execution gate not wired; no lender requirement read is called',
        checks: [],
      }),
      sendGate: {
        open: sendGateState.open,
        reason: sendGateState.reason,
      },
      submit: submitToExecutor,
      now: () => Date.now(),
    });
    scanTotals.combinations += result.scanned;
    scanTotals.positive += result.positive;
    for (const rejection of result.rejected) rejectionCodes[rejection.code] = (rejectionCodes[rejection.code] ?? 0) + 1;
    for (const candidate of result.candidates) {
      candidates.push({
        route: candidate.route,
        netUsd: candidate.netUsd,
        key: candidate.key,
        quoteId: candidate.quoteId,
        block: candidate.block,
      });
    }
    alertList = alertList.concat(result.alerts.filter((alert) => alert.kind === 'route_profitable'));
  }

  if (alertList.length === 0) {
    alertList = [
      buildSystemOneAlert({
        kind: 'route_profitable',
        chain: 'all',
        subject: 'system-one scan',
        detail: `no positive route found across ${scanTotals.combinations} combination(s); rejection codes ${JSON.stringify(rejectionCodes)}`,
        numbers: { combinations: scanTotals.combinations, positive: 0 },
        atUtc: readAtUtc,
      }),
    ];
  }
  const deliveries = await deliverSystemOneAlerts(alertList, process.env);
  writeRateBudgetRecord(process.cwd(), sharedRateBudget());

  const keeperKeyPresent = envFirst(process.env, KEEPER_KEY_NAMES) !== undefined;
  const report = {
    schema: 'system-one-live/v1',
    readOnly: true,
    readAtUtc,
    readAtPt,
    owner: SYSTEM_ONE_OWNER,
    priceFeeds: feedStatus,
    venueQuotes: venueReads,
    scout: {
      pairs: scanPairs.length,
      lenders: scanLenders.length,
      combinations: scanTotals.combinations,
      positive: scanTotals.positive,
      candidates: candidates.slice(0, 20),
      rejectionCodes,
    },
    alerts: {
      built: alertList.length,
      deliveries,
    },
    execution: {
      gateOpen: sendGateState.open,
      mode: SYSTEM_ONE_MODE,
      sends: SYSTEM_ONE_SENDS,
      reason: sendGateState.reason,
      keeperKeyPresent,
      dryRunFalse: sendGateState.dryRunFalse,
      confirmed: sendGateState.confirmed,
      submitConfigured: true,
      replayConfigured: false,
    },
    errors,
    handledCodes: HANDLED_CODES,
    remainingForLiveSend: [
      'send gate open: keeper key in project Secrets (PRIVATE_KEY or OPERATER_OF_KEEPER_PRIVATE_KEY), DRY_RUN=false, --confirm/arming path',
      'live sender wired to runSystemOnePass.submit (contract call and signed transaction broadcast)',
      'live receipt proof wired to runSystemOnePass receipt check (tx receipt logs decoded for repay and owner profit)',
      'replay wired to runSystemOnePass.replay with a fresh quote for every pass',
      'alert channel key: ALERT_WEBHOOK_URL or TELEGRAM_* or ALERT_NTFY_URL + ALERT_NTFY_TOPIC (delivery currently NOT_SENT_NO_DELIVERY_CHANNEL when unset)',
      'market price API keys for extra feeds: COINMARKETCAP_API_KEY, CRYPTOCOMPARE_API_KEY',
      'Supabase webhook relay credentials: SUPABASE_URL + SUPABASE_SECRET_KEY',
    ],
  };
  console.log(JSON.stringify(report, null, 2));
}

await main();
