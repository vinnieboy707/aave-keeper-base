// PURPOSE: System 1: the one pipeline from price feeds to a repeated flash-loan trade.
/**
 * System 1: the one pipeline from price feeds to a repeated flash-loan trade.
 *
 * Read-only by construction: this module never signs, never holds a key and
 * never sends a transaction. The sender is injected, and `runSystemOnePass`
 * checks the sender's gate, the chosen lender's live requirements and the
 * receipt before it allows a replay. Every step fails closed with a named code:
 *
 * 1. Price feeds: `readPriceWebhook` validates an inbound price event and
 *    `buildPriceFeedStatus` records every source as LIVE, CONFIGURED,
 *    NEEDS_KEY, FAILED or NOT_WIRED. No key value is ever printed.
 * 2. Scout: `scanAllRoutes` walks every pair x venue x enabled lender on the
 *    chain, in both directions, and keeps only a fresh quote with a strictly
 *    positive net after gas, swap fees and the chosen lender's fee.
 * 3. Executor gate: `checkLenderRequirements` checks live balance/capacity,
 *    fee, chain-correct pool, path allowlist, initiator, same-tx repayment and
 *    the contract bytecode hash. Any failure is a loud reason code.
 * 4. Alerts: `buildSystemOneAlert` builds a route, send or refusal alert, and
 *    `deliverSystemOneAlerts` sends it through the configured channel or says
 *    NOT_SENT_NO_DELIVERY_CHANNEL.
 * 5. Replay: `runSystemOnePass` submits only a positive route that passed every
 *    check, proves repayment and owner profit from the receipt, and then runs
 *    `runReplayLoop` with a fresh quote on every pass until the gap closes, a
 *    cap is hit or two reverts happen.
 */
import type { Address } from 'viem';
import { ARB_EXECUTABLE_PAIRS, buildArbExecuteRoute, encodeArbExecuteRoute } from './arbitrage.js';
import { envFirst, KEEPER_KEY_NAMES } from './config.js';
import { alertChannelCount, alertConfigFromEnv, sendAlert, type AlertConfig, type AlertEvent, type AlertLevel } from './alerts.js';
import { netAfterFees, verifySubmissionReceipt, type DoubleTapCosts, type DoubleTapReceipt } from './executor-double-tap.js';
import { priceConfigFromEnv } from './price-usd.js';
import {
  runReplayLoop,
  type FreshReplayQuote,
  type ReplayAttemptResult,
  type ReplayLoopQuote,
  type ReplayStopRecord,
} from './replay-loop.js';
import type { HotRoute } from './replay.js';
import type { Policy, PolicyState } from './policy.js';
import { supabaseConfig } from './supabase.js';
import { webhookConfigFromEnv } from './webhook.js';

export type SourceStatus = 'LIVE' | 'CONFIGURED' | 'NEEDS_KEY' | 'FAILED' | 'NOT_WIRED';

export interface PriceSourceRow {
  id: string;
  kind: 'aave-oracle' | 'chainlink' | 'venue-pool' | 'price-api' | 'webhook';
  chains: string[];
  status: SourceStatus;
  source: string;
  readAt: string;
  detail: string;
}

export interface LiveSourceRead {
  status: SourceStatus;
  detail: string;
  readAt: string;
}

export interface PriceFeedStatusInput {
  env: NodeJS.ProcessEnv;
  readAt: string;
  aave: Record<string, LiveSourceRead>;
  chainlink: Record<string, LiveSourceRead>;
  venue: { chains: string[]; read: LiveSourceRead };
  inboundWebhook?: { configured: boolean; detail: string };
}

export interface PriceFeedStatus {
  readAt: string;
  rows: PriceSourceRow[];
  liveCount: number;
  configuredCount: number;
  needsKeyCount: number;
  failedCount: number;
  notWiredCount: number;
}

const PRICE_WEBHOOK_SOURCES = ['aave-oracle', 'chainlink', 'venue-pool', 'price-api', 'supabase-relay'] as const;
export type PriceWebhookSource = (typeof PRICE_WEBHOOK_SOURCES)[number];

export interface PriceWebhookPrice {
  asset: string;
  priceRaw: string;
  decimals?: number;
}

export interface PriceWebhookEvent {
  source: PriceWebhookSource;
  chain: string;
  block: string;
  readAtUtc: string;
  prices: PriceWebhookPrice[];
}

export type PriceWebhookCode =
  | 'not_object'
  | 'action_refused'
  | 'bad_source'
  | 'bad_chain'
  | 'bad_block'
  | 'bad_time'
  | 'bad_prices'
  | 'zero_price';

export type PriceWebhookResult =
  | { ok: true; event: PriceWebhookEvent }
  | { ok: false; code: PriceWebhookCode; detail: string };

const WEBHOOK_ACTION_FIELDS: readonly string[] = [
  'action',
  'send',
  'sign',
  'signed',
  'signer',
  'calldata',
  'tx',
  'transaction',
  'rawtransaction',
  'privatekey',
  'private_key',
  'mnemonic',
  'secret',
  'allowance',
  'approve',
];

const UTC_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

function actionFieldsOf(raw: Record<string, unknown>): string[] {
  const found: string[] = [];
  for (const name of Object.keys(raw)) {
    const key = name.toLowerCase().replace(/[_-]/g, '');
    if (WEBHOOK_ACTION_FIELDS.some((field) => field.replace(/[_-]/g, '') === key)) found.push(name);
  }
  return found;
}

/**
 * Validates one inbound price webhook event. Like the keeper webhook this route
 * reports only: an event that carries an action field, a zero price, a missing
 * block or a bad read time is refused with a named code and never accepted.
 */
export function readPriceWebhook(raw: unknown): PriceWebhookResult {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, code: 'not_object', detail: 'the price webhook body is not an object' };
  }
  const record = raw as Record<string, unknown>;
  const action = actionFieldsOf(record);
  if (action.length > 0) {
    return {
      ok: false,
      code: 'action_refused',
      detail: `the event carries ${action.join(', ')}; the price webhook reports prices and never sends, signs or approves`,
    };
  }
  const source = record.source;
  if (typeof source !== 'string' || !(PRICE_WEBHOOK_SOURCES as readonly string[]).includes(source)) {
    return { ok: false, code: 'bad_source', detail: `source ${JSON.stringify(source ?? null)} is not one of ${PRICE_WEBHOOK_SOURCES.join(', ')}` };
  }
  const chain = record.chain;
  if (typeof chain !== 'string' || !/^[a-z0-9-]+$/i.test(chain)) {
    return { ok: false, code: 'bad_chain', detail: 'the price webhook event has no valid chain name' };
  }
  const block = record.block;
  const blockText = typeof block === 'number' && Number.isInteger(block) && block >= 0 ? String(block) : block;
  if (typeof blockText !== 'string' || !/^\d+$/.test(blockText)) {
    return { ok: false, code: 'bad_block', detail: 'the price webhook event has no valid block number' };
  }
  const readAtUtc = record.readAtUtc;
  if (typeof readAtUtc !== 'string' || !UTC_ISO.test(readAtUtc) || !Number.isFinite(Date.parse(readAtUtc))) {
    return { ok: false, code: 'bad_time', detail: 'the price webhook event has no UTC ISO read time' };
  }
  const pricesRaw = record.prices;
  if (!Array.isArray(pricesRaw) || pricesRaw.length === 0) {
    return { ok: false, code: 'bad_prices', detail: 'the price webhook event carries no prices; an empty list is FAILED, not zero' };
  }
  const prices: PriceWebhookPrice[] = [];
  for (const entry of pricesRaw) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      return { ok: false, code: 'bad_prices', detail: 'a price row is not an object' };
    }
    const row = entry as Record<string, unknown>;
    const asset = row.asset;
    if (typeof asset !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(asset)) {
      return { ok: false, code: 'bad_prices', detail: `price row asset ${JSON.stringify(asset ?? null)} is not an address` };
    }
    const priceRaw = row.priceRaw;
    if (typeof priceRaw !== 'string' || !/^\d+$/.test(priceRaw)) {
      return { ok: false, code: 'bad_prices', detail: `price for ${asset} is not an integer raw amount` };
    }
    if (BigInt(priceRaw) <= 0n) {
      return { ok: false, code: 'zero_price', detail: `price for ${asset} is zero or below; a failed price is never zero` };
    }
    const decimals = row.decimals;
    if (decimals !== undefined && (typeof decimals !== 'number' || !Number.isInteger(decimals) || decimals < 0 || decimals > 36)) {
      return { ok: false, code: 'bad_prices', detail: `decimals for ${asset} must be an integer from 0 to 36` };
    }
    prices.push({
      asset: asset.toLowerCase(),
      priceRaw: BigInt(priceRaw).toString(),
      ...(decimals === undefined ? {} : { decimals }),
    });
  }
  return {
    ok: true,
    event: { source: source as PriceWebhookSource, chain, block: blockText, readAtUtc, prices },
  };
}

/**
 * Builds the one price-source status table. Live reads come from the caller;
 * API keys, Supabase and alert channels are checked for presence only, and no
 * value is ever put in a row or a detail string.
 */
export function buildPriceFeedStatus(input: PriceFeedStatusInput): PriceFeedStatus {
  const rows: PriceSourceRow[] = [];
  for (const [chain, read] of Object.entries(input.aave).sort(([a], [b]) => a.localeCompare(b))) {
    rows.push({
      id: `aave-oracle:${chain}`,
      kind: 'aave-oracle',
      chains: [chain],
      status: read.status,
      source: 'Aave V3 oracle getAssetsPrices eth_call (keyless)',
      readAt: read.readAt,
      detail: read.detail,
    });
  }
  for (const [chain, read] of Object.entries(input.chainlink).sort(([a], [b]) => a.localeCompare(b))) {
    rows.push({
      id: `chainlink:${chain}`,
      kind: 'chainlink',
      chains: [chain],
      status: read.status,
      source: 'Chainlink AggregatorV3 latestRoundData eth_call (keyless)',
      readAt: read.readAt,
      detail: read.detail,
    });
  }
  rows.push({
    id: 'venue-pool',
    kind: 'venue-pool',
    chains: [...input.venue.chains],
    status: input.venue.read.status,
    source: 'venue QuoterV2 eth_call reads (keyless)',
    readAt: input.venue.read.readAt,
    detail: input.venue.read.detail,
  });

  const keys = priceConfigFromEnv(input.env);
  rows.push({
    id: 'price-api:coinmarketcap',
    kind: 'price-api',
    chains: ['ethereum', 'base', 'arbitrum'],
    status: keys.coinmarketcapKey === undefined || keys.coinmarketcapKey === '' ? 'NEEDS_KEY' : 'CONFIGURED',
    source: 'CoinMarketCap API (src/price-usd.ts)',
    readAt: input.readAt,
    detail:
      keys.coinmarketcapKey === undefined || keys.coinmarketcapKey === ''
        ? 'no key: set COINMARKETCAP_API_KEY in project Secrets'
        : 'key present (COINMARKETCAP_API_KEY); not called by this read-only pass',
  });
  rows.push({
    id: 'price-api:cryptocompare',
    kind: 'price-api',
    chains: ['ethereum', 'base', 'arbitrum'],
    status: keys.cryptocompareKey === undefined || keys.cryptocompareKey === '' ? 'NEEDS_KEY' : 'CONFIGURED',
    source: 'CoinDesk Data API, formerly CryptoCompare (src/price-usd.ts)',
    readAt: input.readAt,
    detail:
      keys.cryptocompareKey === undefined || keys.cryptocompareKey === ''
        ? 'no key: set CRYPTOCOMPARE_API_KEY in project Secrets'
        : 'key present (CRYPTOCOMPARE_API_KEY); not called by this read-only pass',
  });

  let supabaseStatus: SourceStatus = 'NEEDS_KEY';
  let supabaseDetail = 'no Supabase URL/key: set SUPABASE_URL and SUPABASE_SECRET_KEY in project Secrets';
  try {
    const cfg = supabaseConfig(input.env);
    supabaseStatus = 'CONFIGURED';
    supabaseDetail = `Supabase URL and service key present at ${cfg.url}; webhook/relay delivery not called by this pass`;
  } catch (error) {
    // strict: missing Supabase configuration is recorded as NEEDS_KEY with the named reason
    supabaseDetail = error instanceof Error ? error.message.split('\n')[0] ?? 'Supabase is not configured' : 'Supabase is not configured';
  }
  rows.push({
    id: 'supabase-relay',
    kind: 'webhook',
    chains: ['ethereum', 'base', 'arbitrum'],
    status: supabaseStatus,
    source: 'Supabase webhook relay (src/supabase.ts)',
    readAt: input.readAt,
    detail: supabaseDetail,
  });

  const inbound = input.inboundWebhook ?? {
    configured: true,
    detail:
      'POST /price route on the relay (deploy/relay/price-webhook.js), report-only, bearer RELAY_KEEPER_TOKEN; a valid event is validated by readPriceWebhook and nothing is sent or written',
  };
  rows.push({
    id: 'price-webhook',
    kind: 'webhook',
    chains: ['ethereum', 'base', 'arbitrum'],
    status: inbound.configured ? 'CONFIGURED' : 'NOT_WIRED',
    source: 'inbound price webhook validator (src/system-one.ts readPriceWebhook)',
    readAt: input.readAt,
    detail: inbound.detail,
  });

  let alertStatus: SourceStatus = 'NEEDS_KEY';
  let alertDetail = 'no alert channel configured: set ALERT_WEBHOOK_URL, TELEGRAM_* or ALERT_NTFY_URL with ALERT_NTFY_TOPIC';
  try {
    const cfg = alertConfigFromEnv(input.env);
    const count = alertChannelCount(cfg);
    if (count > 0) {
      alertStatus = 'CONFIGURED';
      alertDetail = `${count} alert channel(s) configured`;
    }
  } catch (error) {
    // strict: half-configured alert channels are recorded as FAILED, never silently ignored
    alertStatus = 'FAILED';
    alertDetail = error instanceof Error ? error.message.split('\n')[0] ?? 'alert configuration FAILED' : 'alert configuration FAILED';
  }
  rows.push({
    id: 'alert-channels',
    kind: 'webhook',
    chains: ['ethereum', 'base', 'arbitrum'],
    status: alertStatus,
    source: 'alert delivery (src/alerts.ts)',
    readAt: input.readAt,
    detail: alertDetail,
  });

  let keeperWebhookStatus: SourceStatus = 'NEEDS_KEY';
  let keeperWebhookDetail = 'no keeper webhook: set KEEPER_WEBHOOK_URL and RELAY_KEEPER_TOKEN (or KEEPER_WEBHOOK_TOKEN)';
  try {
    const cfg = webhookConfigFromEnv(input.env);
    if (cfg.url !== undefined && cfg.token !== undefined) {
      keeperWebhookStatus = 'CONFIGURED';
      keeperWebhookDetail = 'keeper webhook URL and token present';
    }
  } catch (error) {
    // strict: half-configured keeper webhook is recorded as FAILED, never silently ignored
    keeperWebhookStatus = 'FAILED';
    keeperWebhookDetail = error instanceof Error ? error.message.split('\n')[0] ?? 'keeper webhook configuration FAILED' : 'keeper webhook configuration FAILED';
  }
  rows.push({
    id: 'keeper-webhook',
    kind: 'webhook',
    chains: ['ethereum', 'base', 'arbitrum'],
    status: keeperWebhookStatus,
    source: 'keeper relay webhook (src/webhook.ts)',
    readAt: input.readAt,
    detail: keeperWebhookDetail,
  });

  const count = (status: SourceStatus): number => rows.filter((row) => row.status === status).length;
  return {
    readAt: input.readAt,
    rows,
    liveCount: count('LIVE'),
    configuredCount: count('CONFIGURED'),
    needsKeyCount: count('NEEDS_KEY'),
    failedCount: count('FAILED'),
    notWiredCount: count('NOT_WIRED'),
  };
}

export interface ScoutPair {
  id: string;
  chain: string;
  chainId: number;
  tokenA: string;
  tokenB: string;
  venues: string[];
}

export interface ScoutLender {
  id: string;
  name: string;
  chains: string[];
  feeBps: number | null;
}

export type ScoutDirection = 'A->B' | 'B->A';

export interface ScoutRouteKey {
  chain: string;
  chainId: number;
  pairId: string;
  venue: string;
  lenderId: string;
  direction: ScoutDirection;
}

export interface ScoutTrigger {
  reason: 'new_block' | 'price_change' | 'manual';
  chain: string;
  block: string;
  readAtUtc: string;
}

export interface ScoutQuote {
  ok: boolean;
  quoteId?: string;
  readAtUtc?: string;
  block?: string;
  reason?: string;
  grossOutputUsd?: number;
  inputUsd?: number;
  swapFeeLeg1Usd?: number;
  swapFeeLeg2Usd?: number;
  l2L1DataFeeUsd?: number;
  baseFeeUsd?: number;
  priorityFeeBidUsd?: number;
}

export type ScoutRejectCode =
  | 'lender_fee_unknown'
  | 'lender_not_on_chain'
  | 'no_venues'
  | 'quote_failed'
  | 'stale_quote'
  | 'costs_missing'
  | 'net_not_positive';

export interface ScoutRejection {
  route: string;
  code: ScoutRejectCode;
  reason: string;
}

export interface ScoutCandidate {
  route: ScoutRouteKey;
  key: string;
  netUsd: number;
  feesUsd: number;
  flashLenderFeeUsd: number;
  quoteId: string;
  readAtUtc: string;
  block: string;
  inputUsd: number;
}

export interface ScoutInput {
  trigger: ScoutTrigger;
  pairs: readonly ScoutPair[];
  lenders: readonly ScoutLender[];
  quote: (route: ScoutRouteKey) => Promise<ScoutQuote> | ScoutQuote;
  maxQuoteAgeMs?: number;
  floorUsd?: number;
}

export interface ScoutResult {
  trigger: ScoutTrigger;
  combinations: number;
  positive: number;
  candidates: ScoutCandidate[];
  rejected: ScoutRejection[];
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function routeLabel(pair: ScoutPair, venue: string, lenderId: string, direction: ScoutDirection): string {
  return `${pair.chain}:${pair.id}:${venue}:${lenderId}:${direction}`;
}

/**
 * Scans every pair x venue x lender on each pair's chain, in both directions.
 * A quote is fresh only when it belongs to the trigger block and was read
 * within `maxQuoteAgeMs` of the trigger time. Only a strictly positive net
 * above `floorUsd` becomes a candidate; every other combination keeps a named
 * rejection.
 */
export async function scanAllRoutes(input: ScoutInput): Promise<ScoutResult> {
  const triggerMs = Date.parse(input.trigger.readAtUtc);
  if (!UTC_ISO.test(input.trigger.readAtUtc) || !Number.isFinite(triggerMs)) {
    throw new Error(`system one scout: trigger readAtUtc ${JSON.stringify(input.trigger.readAtUtc)} is not a UTC ISO time`);
  }
  if (!/^\d+$/.test(input.trigger.block)) {
    throw new Error(`system one scout: trigger block ${JSON.stringify(input.trigger.block)} is not a block number`);
  }
  const maxAgeMs = finiteNumber(input.maxQuoteAgeMs) && input.maxQuoteAgeMs >= 0 ? input.maxQuoteAgeMs : 10_000;
  const floorUsd = finiteNumber(input.floorUsd) && input.floorUsd >= 0 ? input.floorUsd : 0;
  const candidates: ScoutCandidate[] = [];
  const rejected: ScoutRejection[] = [];
  let combinations = 0;

  for (const pair of input.pairs) {
    if (pair.venues.length === 0) {
      rejected.push({
        route: `${pair.chain}:${pair.id}`,
        code: 'no_venues',
        reason: `pair ${pair.id} on ${pair.chain} has no venue to quote`,
      });
      continue;
    }
    for (const lender of input.lenders) {
      if (!lender.chains.includes(pair.chain)) {
        rejected.push({
          route: `${pair.chain}:${pair.id}:${lender.id}`,
          code: 'lender_not_on_chain',
          reason: `${lender.name} does not fund ${pair.chain}`,
        });
        continue;
      }
      if (lender.feeBps === null || !finiteNumber(lender.feeBps) || lender.feeBps < 0) {
        rejected.push({
          route: `${pair.chain}:${pair.id}:${lender.id}`,
          code: 'lender_fee_unknown',
          reason: `${lender.name} has no known fee; true net cannot be proven`,
        });
        continue;
      }
      for (const venue of pair.venues) {
        for (const direction of ['A->B', 'B->A'] as const) {
          combinations += 1;
          const route: ScoutRouteKey = {
            chain: pair.chain,
            chainId: pair.chainId,
            pairId: pair.id,
            venue,
            lenderId: lender.id,
            direction,
          };
          const label = routeLabel(pair, venue, lender.id, direction);
          let quote: ScoutQuote;
          try {
            quote = await input.quote(route);
          } catch (error) {
            rejected.push({
              route: label,
              code: 'quote_failed',
              reason: `quote threw: ${error instanceof Error ? error.message.split('\n')[0] ?? String(error) : String(error)}`,
            });
            continue;
          }
          if (!quote.ok) {
            rejected.push({ route: label, code: 'quote_failed', reason: quote.reason ?? 'quote FAILED' });
            continue;
          }
          if (typeof quote.quoteId !== 'string' || quote.quoteId.trim() === '' || typeof quote.readAtUtc !== 'string') {
            rejected.push({ route: label, code: 'quote_failed', reason: 'quote has no id or UTC read time' });
            continue;
          }
          const quoteMs = Date.parse(quote.readAtUtc);
          if (!UTC_ISO.test(quote.readAtUtc) || !Number.isFinite(quoteMs)) {
            rejected.push({ route: label, code: 'quote_failed', reason: `quote readAtUtc ${JSON.stringify(quote.readAtUtc)} is not UTC ISO` });
            continue;
          }
          const ageMs = triggerMs - quoteMs;
          if (quote.block !== input.trigger.block) {
            rejected.push({
              route: label,
              code: 'stale_quote',
              reason: `quote block ${quote.block ?? 'missing'} is not the trigger block ${input.trigger.block}`,
            });
            continue;
          }
          if (ageMs > maxAgeMs || ageMs < -1_000) {
            rejected.push({
              route: label,
              code: 'stale_quote',
              reason: `quote at ${quote.readAtUtc} is ${ageMs} ms from the trigger time (allowed ${maxAgeMs} ms)`,
            });
            continue;
          }
          const terms = {
            grossOutputUsd: quote.grossOutputUsd,
            inputUsd: quote.inputUsd,
            swapFeeLeg1Usd: quote.swapFeeLeg1Usd,
            swapFeeLeg2Usd: quote.swapFeeLeg2Usd,
            l2L1DataFeeUsd: quote.l2L1DataFeeUsd,
            baseFeeUsd: quote.baseFeeUsd,
            priorityFeeBidUsd: quote.priorityFeeBidUsd,
          };
          const missing = Object.entries(terms).filter(([, value]) => !finiteNumber(value)).map(([name]) => name);
          if (missing.length > 0) {
            rejected.push({
              route: label,
              code: 'costs_missing',
              reason: `quote is missing cost term(s): ${missing.join(', ')}`,
            });
            continue;
          }
          const inputUsd = quote.inputUsd as number;
          const flashLenderFeeUsd = (inputUsd * lender.feeBps) / 10_000;
          const costs: DoubleTapCosts = {
            grossOutputUsd: quote.grossOutputUsd as number,
            inputUsd,
            flashLenderFeeUsd,
            swapFeeLeg1Usd: quote.swapFeeLeg1Usd as number,
            swapFeeLeg2Usd: quote.swapFeeLeg2Usd as number,
            l2L1DataFeeUsd: quote.l2L1DataFeeUsd as number,
            baseFeeUsd: quote.baseFeeUsd as number,
            priorityFeeBidUsd: quote.priorityFeeBidUsd as number,
          };
          let net: { netUsd: number; feesUsd: number };
          try {
            net = netAfterFees(costs);
          } catch (error) {
            rejected.push({
              route: label,
              code: 'costs_missing',
              reason: error instanceof Error ? error.message : String(error),
            });
            continue;
          }
          if (!(net.netUsd > floorUsd)) {
            rejected.push({
              route: label,
              code: 'net_not_positive',
              reason: `net $${net.netUsd.toFixed(6)} after gas, swap and flash fees is not above $${floorUsd}`,
            });
            continue;
          }
          candidates.push({
            route,
            key: label,
            netUsd: net.netUsd,
            feesUsd: net.feesUsd,
            flashLenderFeeUsd,
            quoteId: quote.quoteId,
            readAtUtc: quote.readAtUtc,
            block: quote.block,
            inputUsd,
          });
        }
      }
    }
  }
  candidates.sort((a, b) => b.netUsd - a.netUsd || a.key.localeCompare(b.key));
  return { trigger: input.trigger, combinations, positive: candidates.length, candidates, rejected };
}

export type LenderRequirementCode =
  | 'lender_capacity'
  | 'lender_fee'
  | 'lender_pool'
  | 'path_not_allowed'
  | 'initiator'
  | 'same_tx_repayment'
  | 'contract_code'
  | 'owner_payout';

export interface LenderRequirementCheck {
  code: LenderRequirementCode;
  ok: boolean;
  detail: string;
}

export interface LenderRequirementResult {
  ok: boolean;
  code: LenderRequirementCode | 'ok';
  detail: string;
  checks: LenderRequirementCheck[];
}

export interface LenderRequirementInput {
  chain: string;
  chainId: number;
  chosenLenderId: string;
  lenderChainId: number;
  expectedPool: string;
  configuredPool: string;
  feeBps: number | null;
  maxFlashFeeBps: number;
  liveBalanceRaw: string | null;
  liveBalanceReadAtUtc: string | null;
  requiredAmountRaw: string;
  pathAllowed: boolean;
  allowlistCheckedBlock: string | null;
  initiator: string;
  contractAddress: string;
  repaymentSameTxSupported: boolean;
  repaymentEvidence: string;
  contractCodeHash: string | null;
  expectedCodeHash: string | null;
  owner: string;
  profitRecipient: string;
}

function sameAddress(a: string, b: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(a) && /^0x[0-9a-fA-F]{40}$/.test(b) && a.toLowerCase() === b.toLowerCase();
}

/**
 * Checks every requirement of the chosen lender before a submission. All checks
 * run and are returned; the first failure is the primary reason code.
 */
export function checkLenderRequirements(input: LenderRequirementInput): LenderRequirementResult {
  const checks: LenderRequirementCheck[] = [];
  const add = (code: LenderRequirementCode, fail: string | undefined, okDetail: string): void => {
    if (fail === undefined) checks.push({ code, ok: true, detail: okDetail });
    else checks.push({ code, ok: false, detail: fail });
  };

  let capacityFail: string | undefined;
  if (input.liveBalanceRaw === null || !/^\d+$/.test(input.liveBalanceRaw)) {
    capacityFail = `live balance of ${input.chosenLenderId} on ${input.chain} is FAILED or missing; never treated as zero or enough`;
  } else if (input.liveBalanceReadAtUtc === null || input.liveBalanceReadAtUtc.trim() === '') {
    capacityFail = `live balance of ${input.chosenLenderId} has no read time`;
  } else if (!/^\d+$/.test(input.requiredAmountRaw) || BigInt(input.requiredAmountRaw) <= 0n) {
    capacityFail = `required amount ${JSON.stringify(input.requiredAmountRaw)} is not a positive integer amount`;
  } else if (BigInt(input.liveBalanceRaw) < BigInt(input.requiredAmountRaw)) {
    capacityFail = `${input.chosenLenderId} holds ${input.liveBalanceRaw}, below the ${input.requiredAmountRaw} this trade needs`;
  }
  add(
    'lender_capacity',
    capacityFail,
    `${input.chosenLenderId} live balance ${input.liveBalanceRaw} covers required ${input.requiredAmountRaw} (read ${input.liveBalanceReadAtUtc ?? 'unknown'})`,
  );

  let feeFail: string | undefined;
  if (input.feeBps === null || !finiteNumber(input.feeBps) || input.feeBps < 0) {
    feeFail = `${input.chosenLenderId} fee is unknown or invalid; true net cannot be proven`;
  } else if (!finiteNumber(input.maxFlashFeeBps) || input.maxFlashFeeBps < 0) {
    feeFail = `max flash fee ${String(input.maxFlashFeeBps)} is not a usable ceiling`;
  } else if (input.feeBps > input.maxFlashFeeBps) {
    feeFail = `${input.chosenLenderId} fee ${input.feeBps} bps is above the ${input.maxFlashFeeBps} bps ceiling`;
  }
  add('lender_fee', feeFail, `${input.chosenLenderId} fee ${input.feeBps} bps is inside the ${input.maxFlashFeeBps} bps ceiling`);

  let poolFail: string | undefined;
  if (input.lenderChainId !== input.chainId) {
    poolFail = `${input.chosenLenderId} is on chain ${input.lenderChainId}, not this chain ${input.chainId}`;
  } else if (!/^0x[0-9a-fA-F]{40}$/.test(input.expectedPool)) {
    poolFail = `chain ${input.chain} has no valid expected pool address`;
  } else if (!sameAddress(input.configuredPool, input.expectedPool)) {
    poolFail = `configured pool ${input.configuredPool} is not the chain-correct pool ${input.expectedPool}`;
  }
  add('lender_pool', poolFail, `${input.chosenLenderId} uses the chain-correct pool ${input.configuredPool}`);

  let pathFail: string | undefined;
  if (!input.pathAllowed) {
    pathFail = 'the swap path is not allowlisted on this contract';
  } else if (input.allowlistCheckedBlock === null || input.allowlistCheckedBlock.trim() === '') {
    pathFail = 'the allowlist was not checked at a block';
  }
  add('path_not_allowed', pathFail, `path is allowlisted at block ${input.allowlistCheckedBlock ?? 'unknown'}`);

  let initiatorFail: string | undefined;
  if (!/^0x[0-9a-fA-F]{40}$/.test(input.initiator)) {
    initiatorFail = `initiator ${JSON.stringify(input.initiator)} is not an address`;
  } else if (!sameAddress(input.initiator, input.contractAddress)) {
    initiatorFail = `initiator ${input.initiator} is not the contract ${input.contractAddress}`;
  }
  add('initiator', initiatorFail, `initiator is the contract ${input.contractAddress}`);

  const repaymentFail = input.repaymentSameTxSupported
    ? undefined
    : 'same-transaction repayment is not supported by the chosen contract path';
  add('same_tx_repayment', repaymentFail, input.repaymentEvidence);

  let codeFail: string | undefined;
  const hashRe = /^0x[0-9a-fA-F]{64}$/;
  if (input.contractCodeHash === null || !hashRe.test(input.contractCodeHash)) {
    codeFail = 'the contract bytecode hash could not be read; the deployed code is unproven';
  } else if (input.expectedCodeHash === null || !hashRe.test(input.expectedCodeHash)) {
    codeFail = 'no expected contract bytecode hash is recorded for this chain';
  } else if (input.contractCodeHash.toLowerCase() !== input.expectedCodeHash.toLowerCase()) {
    codeFail = `contract bytecode hash ${input.contractCodeHash} is not the expected ${input.expectedCodeHash}`;
  }
  add('contract_code', codeFail, `contract bytecode hash matches ${input.expectedCodeHash ?? 'unknown'}`);

  let ownerFail: string | undefined;
  if (!/^0x[0-9a-fA-F]{40}$/.test(input.owner)) {
    ownerFail = `owner ${JSON.stringify(input.owner)} is not an address`;
  } else if (!sameAddress(input.profitRecipient, input.owner)) {
    ownerFail = `profit recipient ${input.profitRecipient} is not the owner ${input.owner}`;
  }
  add('owner_payout', ownerFail, `profit recipient is the owner ${input.owner}`);

  const failed = checks.find((check) => !check.ok);
  if (failed === undefined) {
    return {
      ok: true,
      code: 'ok',
      detail: `all ${checks.length} lender requirements passed for ${input.chosenLenderId} on ${input.chain}`,
      checks,
    };
  }
  return { ok: false, code: failed.code, detail: failed.detail, checks };
}

export type SystemOneAlertKind = 'route_profitable' | 'send' | 'refusal' | 'replay_stop';

export interface SystemOneAlert {
  kind: SystemOneAlertKind;
  level: AlertLevel;
  key: string;
  message: string;
  meta: Record<string, unknown>;
  atUtc: string;
}

const ALERT_LABELS: Record<SystemOneAlertKind, string> = {
  route_profitable: 'route profitable',
  send: 'flash SENT',
  refusal: 'REFUSAL',
  replay_stop: 'replay STOPPED',
};

const ALERT_LEVELS: Record<SystemOneAlertKind, AlertLevel> = {
  route_profitable: 'info',
  send: 'warn',
  refusal: 'error',
  replay_stop: 'warn',
};

export interface BuildSystemOneAlertInput {
  kind: SystemOneAlertKind;
  chain: string;
  subject: string;
  detail: string;
  numbers?: Record<string, string | number | boolean | null>;
  atUtc: string;
}

/** One alert for a profitable route, a send, a refusal or a replay stop. */
export function buildSystemOneAlert(input: BuildSystemOneAlertInput): SystemOneAlert {
  const numbers = input.numbers ?? {};
  const n = 400_000;
  const extra = input.subject === '' && input.detail === '' ? '' : `: ${[input.subject, input.detail].filter((part) => part !== '').join(' — ')}`;
  const message = `[SYSTEM1] ${ALERT_LABELS[input.kind]} on ${input.chain}${extra}`.slice(0, n);
  return {
    kind: input.kind,
    level: ALERT_LEVELS[input.kind],
    key: `${input.kind}|${input.chain}|${input.subject}`.toLowerCase(),
    message,
    meta: {
      kind: input.kind,
      chain: input.chain,
      subject: input.subject,
      detail: input.detail,
      numbers,
      atUtc: input.atUtc,
    },
    atUtc: input.atUtc,
  };
}

export type AlertDeliveryStatus = 'SENT' | 'NOT_SENT_NO_DELIVERY_CHANNEL' | 'FAILED';

export interface SystemOneAlertDelivery {
  key: string;
  status: AlertDeliveryStatus;
  detail: string;
}

export type AlertSender = (cfg: AlertConfig, event: AlertEvent) => Promise<void>;

/** Sends each alert through the configured channels, or names the missing channel. */
export async function deliverSystemOneAlerts(
  alerts: readonly SystemOneAlert[],
  env: NodeJS.ProcessEnv = process.env,
  sendImpl: AlertSender = sendAlert,
): Promise<SystemOneAlertDelivery[]> {
  if (alerts.length === 0) return [];
  let cfg: AlertConfig;
  try {
    cfg = alertConfigFromEnv(env);
  } catch (error) {
    // strict: a half-configured alert channel is a named FAILED delivery for every alert
    const detail = error instanceof Error ? error.message.split('\n')[0] ?? 'alert configuration FAILED' : 'alert configuration FAILED';
    return alerts.map((alert) => ({ key: alert.key, status: 'FAILED', detail }));
  }
  if (alertChannelCount(cfg) === 0) {
    return alerts.map((alert) => ({
      key: alert.key,
      status: 'NOT_SENT_NO_DELIVERY_CHANNEL',
      detail: 'no alert channel configured (ALERT_WEBHOOK_URL, TELEGRAM_*, or ALERT_NTFY_URL with ALERT_NTFY_TOPIC)',
    }));
  }
  const deliveries: SystemOneAlertDelivery[] = [];
  for (const alert of alerts) {
    try {
      await sendImpl(cfg, { level: alert.level, message: alert.message, meta: alert.meta });
      deliveries.push({ key: alert.key, status: 'SENT', detail: 'sent through the configured alert channel' });
    } catch (error) {
      // strict: a failed send is recorded as FAILED with its reason; delivery never throws away an alert silently
      const detail = error instanceof Error ? error.message.split('\n')[0] ?? String(error) : String(error);
      deliveries.push({ key: alert.key, status: 'FAILED', detail });
    }
  }
  return deliveries;
}

export interface SystemOneReplayDeps {
  route: HotRoute;
  policy: Policy;
  state: () => PolicyState;
  freshQuote: () => Promise<FreshReplayQuote>;
  send: (quote: ReplayLoopQuote) => Promise<ReplayAttemptResult>;
  wait?: (ms: number) => Promise<void>;
  maxAttempts?: number;
}

export interface SystemOnePassInput {
  trigger: ScoutTrigger;
  pairs: readonly ScoutPair[];
  lenders: readonly ScoutLender[];
  quote: (route: ScoutRouteKey) => Promise<ScoutQuote> | ScoutQuote;
  maxQuoteAgeMs?: number;
  floorUsd?: number;
  owner: string;
  requirement: (candidate: ScoutCandidate) => Promise<LenderRequirementResult> | LenderRequirementResult;
  sendGate: { open: boolean; reason: string };
  submit?: (candidate: ScoutCandidate) => Promise<DoubleTapReceipt>;
  replay?: SystemOneReplayDeps;
  now: () => number;
  alert?: (alert: SystemOneAlert) => void;
}

export type SystemOnePassCode = 'no_positive_route' | 'refused' | 'submitted' | 'completed';

export interface SystemOnePassResult {
  code: SystemOnePassCode;
  scanned: number;
  positive: number;
  candidates: ScoutCandidate[];
  rejected: ScoutRejection[];
  chosen?: ScoutCandidate;
  refusalCode?: string;
  txHash?: string;
  replayStop?: ReplayStopRecord;
  alerts: SystemOneAlert[];
}

/**
 * One end-to-end pass: scan, alert every profitable route, gate the best route
 * on all lender requirements, submit only when the send gate is open, prove the
 * receipt paid the owner, then replay the route with a fresh quote per pass.
 */
export async function runSystemOnePass(input: SystemOnePassInput): Promise<SystemOnePassResult> {
  const alerts: SystemOneAlert[] = [];
  const recordAlert = (
    kind: SystemOneAlertKind,
    subject: string,
    detail: string,
    numbers?: Record<string, string | number | boolean | null>,
  ): void => {
    const alert = buildSystemOneAlert({
      kind,
      chain: input.trigger.chain,
      subject,
      detail,
      ...(numbers === undefined ? {} : { numbers }),
      atUtc: input.trigger.readAtUtc,
    });
    alerts.push(alert);
    input.alert?.(alert);
  };

  const scan = await scanAllRoutes({
    trigger: input.trigger,
    pairs: input.pairs,
    lenders: input.lenders,
    quote: input.quote,
    ...(input.maxQuoteAgeMs === undefined ? {} : { maxQuoteAgeMs: input.maxQuoteAgeMs }),
    ...(input.floorUsd === undefined ? {} : { floorUsd: input.floorUsd }),
  });

  for (const candidate of scan.candidates) {
    recordAlert('route_profitable', candidate.key, `net $${candidate.netUsd.toFixed(4)} quote ${candidate.quoteId} block ${candidate.block}`, {
      netUsd: candidate.netUsd,
      feesUsd: candidate.feesUsd,
      flashLenderFeeUsd: candidate.flashLenderFeeUsd,
      inputUsd: candidate.inputUsd,
    });
  }

  if (scan.candidates.length === 0) {
    return {
      code: 'no_positive_route',
      scanned: scan.combinations,
      positive: 0,
      candidates: [],
      rejected: scan.rejected,
      alerts,
    };
  }

  const chosen = scan.candidates[0] as ScoutCandidate;
  let refused = (code: string, detail: string): SystemOnePassResult => {
    recordAlert('refusal', chosen.key, `${code}: ${detail}`, { code });
    return {
      code: 'refused',
      scanned: scan.combinations,
      positive: scan.positive,
      candidates: scan.candidates,
      rejected: scan.rejected,
      chosen,
      refusalCode: code,
      alerts,
    };
  };

  let requirement: LenderRequirementResult;
  try {
    requirement = await input.requirement(chosen);
  } catch (error) {
    // strict: a thrown requirement check is a loud refusal; no submission happens
    return refused('requirement_check_failed', error instanceof Error ? error.message : String(error));
  }
  if (!requirement.ok) {
    return refused(requirement.code, requirement.detail);
  }
  if (!input.sendGate.open) {
    return refused('send_gate_closed', input.sendGate.reason);
  }
  if (input.submit === undefined) {
    return refused('no_sender', 'no submit sender is configured');
  }
  let receipt: DoubleTapReceipt;
  try {
    receipt = await input.submit(chosen);
  } catch (error) {
    // strict: a thrown submit is refused with its reason and never treated as a sent trade
    return refused('submit_refused', error instanceof Error ? error.message : String(error));
  }
  const verified = verifySubmissionReceipt(receipt, input.owner);
  if (!verified.ok) {
    return refused(verified.code ?? 'receipt_bad', verified.reason);
  }
  recordAlert('send', chosen.key, `tx ${receipt.txHash ?? 'unknown'}; ${verified.reason}`, {
    txHash: receipt.txHash ?? null,
    netUsd: chosen.netUsd,
    repayAmountRaw: receipt.repayAmountRaw,
    requiredRepayRaw: receipt.requiredRepayRaw,
    profitRaw: receipt.profitRaw,
  });

  const replay = input.replay;
  if (replay === undefined) {
    return {
      code: 'submitted',
      scanned: scan.combinations,
      positive: scan.positive,
      candidates: scan.candidates,
      rejected: scan.rejected,
      chosen,
      txHash: receipt.txHash ?? '',
      alerts,
    };
  }

  let replayStop: ReplayStopRecord | undefined;
  await runReplayLoop({
    route: replay.route,
    policy: replay.policy,
    state: replay.state,
    freshQuote: replay.freshQuote,
    send: replay.send,
    ...(replay.wait === undefined ? {} : { wait: replay.wait }),
    ...(replay.maxAttempts === undefined ? {} : { maxAttempts: replay.maxAttempts }),
    now: input.now,
    onAttempt: (attempt) => {
      if (attempt.result.kind === 'success') {
        recordAlert('send', chosen.key, `replay loop ${attempt.loop} tx ${attempt.result.txHash ?? 'unknown'} net $${(attempt.result.netUsd ?? 0).toFixed(4)}`, {
          loop: attempt.loop,
          netUsd: attempt.result.netUsd ?? null,
          txHash: attempt.result.txHash ?? null,
        });
      } else {
        recordAlert('refusal', chosen.key, `replay loop ${attempt.loop} ${attempt.result.kind}: ${attempt.result.reason ?? 'no reason'}`, {
          loop: attempt.loop,
          kind: attempt.result.kind,
        });
      }
    },
    onStop: (record) => {
      replayStop = record;
      recordAlert('replay_stop', chosen.key, `${record.reason}: ${record.detail} after ${record.loop} loop(s)`, {
        reason: record.reason,
        loop: record.loop,
        ...(record.netUsd === undefined ? {} : { netUsd: record.netUsd }),
      });
    },
  });

  return {
    code: 'completed',
    scanned: scan.combinations,
    positive: scan.positive,
    candidates: scan.candidates,
    rejected: scan.rejected,
    chosen,
    txHash: receipt.txHash ?? '',
    ...(replayStop === undefined ? {} : { replayStop }),
    alerts,
  };
}

/** Lower-cased address list of the chains System 1 scans, shared with the runner. */
export const SYSTEM_ONE_CHAINS = ['ethereum', 'base', 'arbitrum'] as const;
export type SystemOneChain = (typeof SYSTEM_ONE_CHAINS)[number];

/** Typed guard so the runner never scans a chain outside the three enabled EVM chains. */
export function isSystemOneChain(chain: string): chain is SystemOneChain {
  return (SYSTEM_ONE_CHAINS as readonly string[]).includes(chain);
}

/** The owner address every System 1 profit must reach. */
export const SYSTEM_ONE_OWNER: Address = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a';

/** System 1 stays SHADOW: the send gate is closed by default and sends is false. */
export const SYSTEM_ONE_MODE = 'SHADOW' as const;
export const SYSTEM_ONE_SENDS = false;
export const SYSTEM_ONE_CONFIRM_FLAG = '--confirm-send';

export interface SystemOneSendGate {
  open: boolean;
  mode: 'SHADOW' | 'LIVE';
  sends: boolean;
  reason: string;
  keeperKeyPresent: boolean;
  dryRunFalse: boolean;
  confirmed: boolean;
}

/**
 * The System 1 send gate. It is closed by default and stays closed unless the
 * caller passes allowOpen:true (a deliberate opt-in), DRY_RUN is exactly
 * 'false', the confirm flag is on argv, and a keeper key env name is set.
 * It never reads or prints a key value. SHADOW returns sends:false always.
 */
export function systemOneSendGate(input: {
  env: NodeJS.ProcessEnv;
  argv?: readonly string[];
  allowOpen?: boolean;
}): SystemOneSendGate {
  const keeperKeyPresent = envFirst(input.env, KEEPER_KEY_NAMES) !== undefined;
  const dryRunFalse = input.env.DRY_RUN === 'false';
  const confirmed = (input.argv ?? []).includes(SYSTEM_ONE_CONFIRM_FLAG);
  if (input.allowOpen !== true) {
    return {
      open: false,
      mode: SYSTEM_ONE_MODE,
      sends: false,
      reason: `SHADOW: ${SYSTEM_ONE_MODE} keeps the send gate closed; sends:${SYSTEM_ONE_SENDS}`,
      keeperKeyPresent,
      dryRunFalse,
      confirmed,
    };
  }
  if (!dryRunFalse) {
    return { open: false, mode: SYSTEM_ONE_MODE, sends: false, reason: 'send gate closed: DRY_RUN must be exactly false', keeperKeyPresent, dryRunFalse, confirmed };
  }
  if (!confirmed) {
    return {
      open: false,
      mode: SYSTEM_ONE_MODE,
      sends: false,
      reason: `send gate closed: pass ${SYSTEM_ONE_CONFIRM_FLAG} to confirm`,
      keeperKeyPresent,
      dryRunFalse,
      confirmed,
    };
  }
  if (!keeperKeyPresent) {
    return {
      open: false,
      mode: SYSTEM_ONE_MODE,
      sends: false,
      reason: `send gate closed: no keeper key is set (${KEEPER_KEY_NAMES.join(' or ')})`,
      keeperKeyPresent,
      dryRunFalse,
      confirmed,
    };
  }
  return { open: true, mode: 'LIVE', sends: true, reason: 'send gate open: DRY_RUN=false, confirm flag and keeper key present', keeperKeyPresent, dryRunFalse, confirmed };
}

export interface SystemOneExecuteCall {
  chainId: number;
  to: Address;
  data: `0x${string}`;
  provider: number;
}

export interface SystemOneSenderDeps {
  gate: () => SystemOneSendGate;
  owner: string;
  contract: (candidate: ScoutCandidate) => Address | undefined;
  amount: (candidate: ScoutCandidate) => bigint;
  minOut: (candidate: ScoutCandidate) => bigint;
  minProfitUsd?: (candidate: ScoutCandidate) => bigint | undefined;
  deadline: (candidate: ScoutCandidate) => bigint;
  sendTransaction: (call: SystemOneExecuteCall) => Promise<{ txHash: string }>;
  readReceipt: (txHash: string, candidate: ScoutCandidate) => Promise<DoubleTapReceipt>;
}

/**
 * Wires a profitable scout candidate to the FlashLiquidator executor: checks
 * the gate first (refuses closed with no call), builds the two-leg route with
 * buildArbExecuteRoute, encodes FlashLiquidator.execute with
 * encodeArbExecuteRoute, sends through the injected sender, reads the receipt
 * and returns it for owner/repay/profit proof. The default gate is closed, so
 * the sender refuses before any transaction is built or sent.
 */
export function createSystemOneSender(deps: SystemOneSenderDeps): (candidate: ScoutCandidate) => Promise<DoubleTapReceipt> {
  return async (candidate) => {
    const gate = deps.gate();
    if (!gate.open || !gate.sends) throw new Error(`send gate closed: ${gate.reason}`);
    const pair = ARB_EXECUTABLE_PAIRS.find(
      (entry) => entry.id === candidate.route.pairId && entry.chainId === candidate.route.chainId,
    );
    if (pair === undefined) {
      throw new Error(`no executable pair ${candidate.route.pairId} on chain ${candidate.route.chainId}`);
    }
    const fromVenueId = candidate.route.venue;
    if (fromVenueId !== pair.venueA.id && fromVenueId !== pair.venueB.id) {
      throw new Error(`venue ${fromVenueId} is not venueA or venueB of executable pair ${pair.id}`);
    }
    const contract = deps.contract(candidate);
    if (contract === undefined) throw new Error(`no FlashLiquidator contract is configured for chain ${candidate.route.chainId}`);
    const minProfitUsd = deps.minProfitUsd?.(candidate);
    const built = buildArbExecuteRoute({
      pair,
      fromVenueId,
      amount: deps.amount(candidate),
      minOut: deps.minOut(candidate),
      deadline: deps.deadline(candidate),
      ...(minProfitUsd === undefined ? {} : { minProfitUsd }),
    });
    if (!built.ok) throw new Error(`route refused: ${built.reason}`);
    const data = encodeArbExecuteRoute(built.route);
    const sent = await deps.sendTransaction({ chainId: pair.chainId, to: contract, data, provider: built.route.provider });
    if (typeof sent.txHash !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(sent.txHash)) {
      throw new Error(`sender returned no transaction hash: ${JSON.stringify(sent.txHash ?? null)}`);
    }
    const receipt = await deps.readReceipt(sent.txHash, candidate);
    return { ...receipt, owner: receipt.owner === '' ? deps.owner : receipt.owner };
  };
}
