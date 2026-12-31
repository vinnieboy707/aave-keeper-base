// PURPOSE: Arbitrage heartbeat: probe every configured venue and pair on every chain,.
/**
 * Arbitrage heartbeat: probe every configured venue and pair on every chain,
 * return every price, compare every same-chain pair across venues, and build
 * an unsigned FlashLiquidator.execute(Route) plan for every profitable
 * same-chain discrepancy.
 *
 * Definition: docs/definitions/arbitrage.md. Arbitrage is a same-transaction
 * round trip on one chain, funded by a flash loan, whose net after all eight
 * required cost terms (gross output, input, flash-lender fee, both swap-leg
 * fees, L2/L1 data fee, base fee and priority-fee bid) is strictly above zero.
 * Cross-chain moves, overnight inventory, liquidation bonuses and unpriced
 * legs are not arbitrage. A failed read is FAILED and never zero.
 *
 * This module owns the pure rules and never signs or sends. The live probe is
 * scripts/arb-heartbeat.ts; it injects the observed prices and route quotes.
 */
import {
  ARB_EXECUTABLE_PAIRS,
  arbSendGate,
  arbTokenToUsd,
  buildArbExecuteRoute,
  encodeArbExecuteRoute,
  type ArbDirectionOk,
  type ArbPair,
  type ArbPairScanResult,
  type ArbPrices,
  type FlashLiquidatorRoute,
} from './arbitrage.js';

/** The one definition every arbitrage code path and document points to. */
export const ARBITRAGE_DEFINITION_PATH = 'docs/definitions/arbitrage.md';

/** The eight required net terms, in the same spelling as data/canon/arbitrage.json. */
export const ARBITRAGE_REQUIRED_TERMS = [
  'gross_output_usd',
  'input_usd',
  'flash_lender_fee_usd',
  'swap_fee_leg_1_usd',
  'swap_fee_leg_2_usd',
  'l2_l1_data_fee_usd',
  'base_fee_usd',
  'priority_fee_bid_usd',
] as const;

export type ArbitrageRequiredTerm = (typeof ARBITRAGE_REQUIRED_TERMS)[number];

export interface CanonicalArbNetInput {
  grossOutputUsd: number;
  inputUsd: number;
  flashLenderFeeUsd: number;
  swapFeeLeg1Usd: number;
  swapFeeLeg2Usd: number;
  l2L1DataFeeUsd: number;
  baseFeeUsd: number;
  priorityFeeBidUsd: number;
  /** Extra conservative deduction beyond the mandatory terms; zero when absent. */
  slippageAllowanceUsd?: number;
}

export interface CanonicalArbNetResult {
  mandatoryNetUsd: number;
  netUsd: number;
  slippageAllowanceUsd: number;
  terms: Record<ArbitrageRequiredTerm, number>;
}

function round8(value: number): number {
  return Math.round(value * 1e8) / 1e8;
}

/**
 * The canonical net identity from docs/definitions/arbitrage.md. Every one of
 * the eight terms is mandatory and must be a finite non-negative number; a
 * missing or invalid term throws by name and never becomes zero.
 */
export function canonicalArbNet(input: CanonicalArbNetInput): CanonicalArbNetResult {
  const terms: Record<ArbitrageRequiredTerm, number> = {
    gross_output_usd: input.grossOutputUsd,
    input_usd: input.inputUsd,
    flash_lender_fee_usd: input.flashLenderFeeUsd,
    swap_fee_leg_1_usd: input.swapFeeLeg1Usd,
    swap_fee_leg_2_usd: input.swapFeeLeg2Usd,
    l2_l1_data_fee_usd: input.l2L1DataFeeUsd,
    base_fee_usd: input.baseFeeUsd,
    priority_fee_bid_usd: input.priorityFeeBidUsd,
  };
  const clean: Record<ArbitrageRequiredTerm, number> = { ...terms };
  for (const id of ARBITRAGE_REQUIRED_TERMS) {
    const value = clean[id];
    if (!Number.isFinite(value) || value < 0) {
      throw new Error(`arbitrage net: required term ${id} must be a finite, non-negative number, got ${String(value)}`);
    }
  }
  const slippage = input.slippageAllowanceUsd ?? 0;
  if (!Number.isFinite(slippage) || slippage < 0) {
    throw new Error(`arbitrage net: slippageAllowanceUsd must be a finite, non-negative number, got ${String(slippage)}`);
  }
  const mandatoryNetUsd = round8(
    clean.gross_output_usd -
      clean.input_usd -
      clean.flash_lender_fee_usd -
      clean.swap_fee_leg_1_usd -
      clean.swap_fee_leg_2_usd -
      clean.l2_l1_data_fee_usd -
      clean.base_fee_usd -
      clean.priority_fee_bid_usd,
  );
  return {
    mandatoryNetUsd,
    netUsd: round8(mandatoryNetUsd - slippage),
    slippageAllowanceUsd: round8(slippage),
    terms: clean,
  };
}

export type PriceProbeStatus = 'OK' | 'FAILED' | 'SKIPPED';
export type PriceProbeSide = 'sell-base' | 'buy-base' | 'failed';

/** One venue price observation for one pair at one pinned block or slot. */
export interface VenuePriceProbe {
  chain: string;
  chainId: number | string;
  pairId: string;
  baseSymbol: string;
  quoteSymbol: string;
  venueId: string;
  venueName: string;
  side: PriceProbeSide;
  /** Quote-token units per one base token; absent on FAILED or SKIPPED rows. */
  priceQuotePerBase?: number;
  tokenIn?: string;
  tokenOut?: string;
  amountIn?: string;
  amountOut?: string;
  status: PriceProbeStatus;
  reason?: string;
  block?: string;
  source: string;
  readAtUtc: string;
  readAtLosAngeles: string;
}

function quotePerBase(input: {
  baseAmount: bigint;
  baseDecimals: number;
  quoteAmount: bigint;
  quoteDecimals: number;
}): number | undefined {
  if (input.baseAmount <= 0n || input.quoteAmount <= 0n) return undefined;
  const base = Number(input.baseAmount) / 10 ** input.baseDecimals;
  const quote = Number(input.quoteAmount) / 10 ** input.quoteDecimals;
  const price = quote / base;
  return Number.isFinite(price) && price > 0 ? round8(price) : undefined;
}

function venueOf(pair: ArbPair, venueId: string): { id: string; name: string; source: string } {
  if (pair.venueA.id === venueId) return { id: pair.venueA.id, name: pair.venueA.name, source: pair.venueA.source };
  if (pair.venueB.id === venueId) return { id: pair.venueB.id, name: pair.venueB.name, source: pair.venueB.source };
  return { id: venueId, name: venueId, source: pair.source };
}

function parsePositive(value: string): bigint | undefined {
  if (!/^\d+$/.test(value)) return undefined;
  const parsed = BigInt(value);
  return parsed > 0n ? parsed : undefined;
}

/**
 * Turn one two-venue pair scan into every venue price observation. Both
 * directions together quote each venue on both sides of the pair, so the
 * heartbeat returns all observed prices, not only the best route. A failed
 * leg produces a FAILED row with no price, never zero.
 */
export function venuePricesFromRouteScan(pair: ArbPair, scan: ArbPairScanResult, block?: string): VenuePriceProbe[] {
  const rows: VenuePriceProbe[] = [];
  const base = {
    chain: pair.chainName,
    chainId: pair.chainId,
    pairId: pair.id,
    baseSymbol: pair.baseSymbol,
    quoteSymbol: pair.quoteSymbol,
  };
  for (const route of scan.routes) {
    if (route.status === 'FAILED') {
      const legVenue = route.quotes[route.quotes.length - 1]?.venueId ?? pair.venueA.id;
      const venue = venueOf(pair, legVenue);
      const lastQuote = route.quotes[route.quotes.length - 1];
      rows.push({
        ...base,
        venueId: venue.id,
        venueName: venue.name,
        side: 'failed',
        status: 'FAILED',
        reason: route.reason,
        ...(block === undefined ? {} : { block }),
        source: lastQuote?.source ?? venue.source,
        readAtUtc: route.readAtUtc,
        readAtLosAngeles: route.readAtLosAngeles,
      });
      continue;
    }
    const legs = [
      { leg: route.leg1, side: 'sell-base' as const },
      { leg: route.leg2, side: 'buy-base' as const },
    ];
    for (const { leg, side } of legs) {
      const venue = venueOf(pair, leg.venueId);
      const amountIn = parsePositive(leg.amountIn);
      const amountOut = parsePositive(leg.amountOut);
      const price =
        amountIn === undefined || amountOut === undefined
          ? undefined
          : side === 'sell-base'
            ? quotePerBase({
                baseAmount: amountIn,
                baseDecimals: pair.baseDecimals,
                quoteAmount: amountOut,
                quoteDecimals: pair.quoteDecimals,
              })
            : quotePerBase({
                baseAmount: amountOut,
                baseDecimals: pair.baseDecimals,
                quoteAmount: amountIn,
                quoteDecimals: pair.quoteDecimals,
              });
      if (price === undefined) {
        rows.push({
          ...base,
          venueId: venue.id,
          venueName: venue.name,
          side,
          tokenIn: leg.tokenIn,
          tokenOut: leg.tokenOut,
          amountIn: leg.amountIn,
          amountOut: leg.amountOut,
          status: 'FAILED',
          reason: `quote ${leg.venueId} returned a non-positive amount; price is FAILED, never zero`,
          ...(block === undefined ? {} : { block }),
          source: leg.source,
          readAtUtc: leg.readAtUtc,
          readAtLosAngeles: leg.readAtLosAngeles,
        });
        continue;
      }
      rows.push({
        ...base,
        venueId: venue.id,
        venueName: venue.name,
        side,
        priceQuotePerBase: price,
        tokenIn: leg.tokenIn,
        tokenOut: leg.tokenOut,
        amountIn: leg.amountIn,
        amountOut: leg.amountOut,
        status: 'OK',
        ...(block === undefined ? {} : { block }),
        source: `${venue.source}; ${leg.source}`,
        readAtUtc: leg.readAtUtc,
        readAtLosAngeles: leg.readAtLosAngeles,
      });
    }
  }
  return rows;
}

export interface PairPriceComparison {
  chain: string;
  chainId: number | string;
  pairId: string;
  baseSymbol?: string;
  quoteSymbol?: string;
  status: 'OK' | 'INSUFFICIENT_VENUES';
  venuesCompared: number;
  failedPrices: number;
  minPriceQuotePerBase?: number;
  maxPriceQuotePerBase?: number;
  minVenueId?: string;
  maxVenueId?: string;
  discrepancyBps?: number;
  reason?: string;
}

/**
 * Compare every live same-chain venue price for each pair. A price gap alone
 * is not profit; it is a price discrepancy. Profit needs net after all costs.
 */
export function compareVenuePrices(prices: readonly VenuePriceProbe[]): PairPriceComparison[] {
  const groups = new Map<string, VenuePriceProbe[]>();
  for (const row of prices) {
    const key = `${String(row.chainId)}|${row.pairId}`;
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [row]);
    else group.push(row);
  }
  const out: PairPriceComparison[] = [];
  for (const group of groups.values()) {
    const first = group[0];
    if (first === undefined) continue;
    const ok = group
      .filter((row) => row.status === 'OK' && row.priceQuotePerBase !== undefined && Number.isFinite(row.priceQuotePerBase) && row.priceQuotePerBase > 0)
      .sort((a, b) => (a.priceQuotePerBase ?? 0) - (b.priceQuotePerBase ?? 0) || a.venueId.localeCompare(b.venueId));
    const failed = group.filter((row) => row.status === 'FAILED').length;
    const base = {
      chain: first.chain,
      chainId: first.chainId,
      pairId: first.pairId,
      baseSymbol: first.baseSymbol,
      quoteSymbol: first.quoteSymbol,
      failedPrices: failed,
    };
    if (ok.length < 2) {
      out.push({
        ...base,
        status: 'INSUFFICIENT_VENUES',
        venuesCompared: ok.length,
        reason:
          failed > 0
            ? `${failed} price read(s) FAILED; fewer than two live venue prices, so no discrepancy is computed (never zero)`
            : 'fewer than two live venue prices; no discrepancy is computed',
      });
      continue;
    }
    const low = ok[0];
    const high = ok[ok.length - 1];
    if (low === undefined || high === undefined) continue;
    const lowPrice = low.priceQuotePerBase as number;
    const highPrice = high.priceQuotePerBase as number;
    out.push({
      ...base,
      status: 'OK',
      venuesCompared: ok.length,
      minPriceQuotePerBase: lowPrice,
      maxPriceQuotePerBase: highPrice,
      minVenueId: low.venueId,
      maxVenueId: high.venueId,
      discrepancyBps: round8(((highPrice - lowPrice) / lowPrice) * 10_000),
    });
  }
  return out.sort((a, b) => String(a.chainId).localeCompare(String(b.chainId)) || a.pairId.localeCompare(b.pairId));
}

export interface ArbHeartbeatRouteInput {
  pair: ArbPair;
  route: ArbDirectionOk;
  prices: ArbPrices;
  amountIn: bigint;
  amountInUsd: number;
  flashFeeBps: number;
  /** Extra builder/priority bid above the measured base gas price; zero when none. */
  priorityFeeBidUsd?: number;
  /** Deployed executor address for the plan's `to`; absent means not deployed/unknown. */
  contractAddress?: string;
  deadline?: bigint;
  contractMinProfitBps?: bigint;
  block?: string;
}

export interface ArbHeartbeatEvaluatedRoute {
  chain: string;
  chainId: number;
  pairId: string;
  direction: string;
  fromVenueId: string;
  toVenueId: string;
  status: 'PROFITABLE' | 'NOT_PROFITABLE' | 'REFUSED';
  netUsd?: number;
  mandatoryNetUsd?: number;
  inputUsd?: number;
  grossOutputUsd?: number;
  terms?: Record<ArbitrageRequiredTerm, number>;
  slippageAllowanceUsd?: number;
  priceDiscrepancyBps?: number;
  reason?: string;
}

export interface ArbHeartbeatCandidate {
  chain: string;
  chainId: number;
  pairId: string;
  baseSymbol: string;
  quoteSymbol: string;
  direction: string;
  fromVenueId: string;
  toVenueId: string;
  inputUsd: number;
  grossOutputUsd: number;
  mandatoryNetUsd: number;
  netUsd: number;
  slippageAllowanceUsd: number;
  terms: Record<ArbitrageRequiredTerm, number>;
  priceDiscrepancyBps?: number;
  amountIn: string;
  amountInUsd: number;
  expectedBaseOut: string;
  block?: string;
  readAtUtc: string;
  readAtLosAngeles: string;
  source: string;
}

export interface ArbHeartbeatExecutePlan {
  prepared: boolean;
  reason?: string;
  pairId: string;
  chain: string;
  chainId: number;
  direction: string;
  to: string | null;
  selector?: string;
  calldata?: `0x${string}`;
  route?: FlashLiquidatorRoute;
  amount?: string;
  minOut?: string;
  minProfitUsd?: string;
  deadline?: string;
  expectedOut?: string;
  contractMinProfitBps?: string;
  note?: string;
}

export interface ArbHeartbeatSendGate {
  allowed: boolean;
  dryRun: boolean;
  reason: string;
  sent: readonly [];
}

export interface ArbHeartbeatReport {
  kind: 'arb-heartbeat';
  definition: string;
  readOnly: true;
  readAtUtc: string;
  readAtLosAngeles: string;
  status: 'FAILED' | 'OPPORTUNITY' | 'NO_OPPORTUNITY';
  exitCode: 0 | 1;
  verdict: string;
  chains: string[];
  prices: readonly VenuePriceProbe[];
  failedPrices: number;
  comparisons: readonly PairPriceComparison[];
  evaluatedRoutes: readonly ArbHeartbeatEvaluatedRoute[];
  candidates: readonly ArbHeartbeatCandidate[];
  plans: readonly ArbHeartbeatExecutePlan[];
  send: ArbHeartbeatSendGate;
}

function stampFor(now: number): { readAtUtc: string; readAtLosAngeles: string } {
  const iso = new Date(now).toISOString();
  const pt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(now));
  const part = (type: string): string => pt.find((p) => p.type === type)?.value ?? '';
  const zone = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', timeZoneName: 'short' })
    .formatToParts(new Date(now))
    .find((p) => p.type === 'timeZoneName')?.value ?? '';
  return {
    readAtUtc: iso,
    readAtLosAngeles: `${part('year')}-${part('month')}-${part('day')} ${part('hour')}:${part('minute')}:${part('second')} ${zone}`,
  };
}

function ceilFlashFee(amount: bigint, flashFeeBps: number): bigint {
  const bpsScaled = BigInt(Math.round(flashFeeBps * 1_000_000));
  return (amount * bpsScaled + 9_999_999_999n) / 10_000_000_000n;
}

/**
 * Turn the probe prices and route quotes into one heartbeat report. All
 * same-chain pair prices are compared, every direction is evaluated with the
 * eight required terms, and only strictly positive net builds an unsigned
 * executor plan. No signer exists here: `send.sent` is always empty.
 */
export function buildArbHeartbeat(input: {
  prices: readonly VenuePriceProbe[];
  routes: readonly ArbHeartbeatRouteInput[];
  now?: number;
  argv?: readonly string[];
  env?: NodeJS.ProcessEnv;
  deadlineSeconds?: number;
}): ArbHeartbeatReport {
  const now = input.now ?? Date.now();
  const stamp = stampFor(now);
  const comparisons = compareVenuePrices(input.prices);
  const comparisonByPair = new Map<string, PairPriceComparison>();
  for (const row of comparisons) comparisonByPair.set(`${String(row.chainId)}|${row.pairId}`, row);
  const failedPrices = input.prices.filter((row) => row.status === 'FAILED').length;
  const evaluatedRoutes: ArbHeartbeatEvaluatedRoute[] = [];
  const candidates: ArbHeartbeatCandidate[] = [];
  const plans: ArbHeartbeatExecutePlan[] = [];
  const deadlineDefault = BigInt(Math.floor(now / 1000) + (input.deadlineSeconds ?? 300));

  for (const item of input.routes) {
    const { pair, route } = item;
    const common = {
      chain: pair.chainName,
      chainId: pair.chainId,
      pairId: pair.id,
      direction: route.direction,
      fromVenueId: route.leg1.venueId,
      toVenueId: route.leg2.venueId,
    };
    if (route.status !== 'OK') {
      evaluatedRoutes.push({ ...common, status: 'REFUSED', reason: `route is not OK: ${String((route as { reason?: string }).reason ?? 'unknown')}` });
      continue;
    }
    if (route.chainId !== pair.chainId || route.pair !== pair.id) {
      evaluatedRoutes.push({ ...common, status: 'REFUSED', reason: `cross-chain or cross-pair route refused: route ${route.pair} chain ${route.chainId} does not match ${pair.id} chain ${pair.chainId}` });
      continue;
    }
    const venueIds = new Set([pair.venueA.id, pair.venueB.id]);
    if (!venueIds.has(route.leg1.venueId) || !venueIds.has(route.leg2.venueId) || route.leg1.venueId === route.leg2.venueId) {
      evaluatedRoutes.push({ ...common, status: 'REFUSED', reason: `route legs ${route.leg1.venueId}->${route.leg2.venueId} are not two distinct venues of ${pair.id}` });
      continue;
    }
    try {
      if (!Number.isFinite(item.amountInUsd) || item.amountInUsd <= 0) throw new Error('amountInUsd must be a positive finite number');
      const leg1Out = parsePositive(route.leg1.amountOut);
      const leg2Out = parsePositive(route.leg2.amountOut);
      if (leg1Out === undefined || leg2Out === undefined) throw new Error('leg amountOut is not a positive integer');
      const grossOutputUsd = arbTokenToUsd(leg2Out, pair.baseDecimals, item.prices.baseUsd);
      const leg1OutUsd = arbTokenToUsd(leg1Out, pair.quoteDecimals, item.prices.quoteUsd);
      const swapFeeLeg1Usd = round8((item.amountInUsd * route.leg1.feeBps) / 10_000);
      const swapFeeLeg2Usd = round8((leg1OutUsd * route.leg2.feeBps) / 10_000);
      const canonical = canonicalArbNet({
        grossOutputUsd,
        inputUsd: item.amountInUsd,
        flashLenderFeeUsd: route.net.flashFeeUsd,
        swapFeeLeg1Usd,
        swapFeeLeg2Usd,
        l2L1DataFeeUsd: route.net.l1FeeUsd,
        baseFeeUsd: route.net.gasUsd,
        priorityFeeBidUsd: item.priorityFeeBidUsd ?? 0,
        slippageAllowanceUsd: route.net.slippageUsd,
      });
      const comparison = comparisonByPair.get(`${String(pair.chainId)}|${pair.id}`);
      const priceDiscrepancyBps = comparison?.status === 'OK' ? comparison.discrepancyBps : undefined;
      const profitable = canonical.netUsd > 0;
      evaluatedRoutes.push({
        ...common,
        status: profitable ? 'PROFITABLE' : 'NOT_PROFITABLE',
        netUsd: canonical.netUsd,
        mandatoryNetUsd: canonical.mandatoryNetUsd,
        inputUsd: item.amountInUsd,
        grossOutputUsd,
        terms: canonical.terms,
        slippageAllowanceUsd: canonical.slippageAllowanceUsd,
        ...(priceDiscrepancyBps === undefined ? {} : { priceDiscrepancyBps }),
        ...(profitable ? {} : { reason: `net ${canonical.netUsd.toFixed(8)} USD is zero or below after all eight required cost terms${canonical.slippageAllowanceUsd > 0 ? ' and the slippage allowance' : ''}` }),
      });
      if (!profitable) continue;
      const candidate: ArbHeartbeatCandidate = {
        chain: pair.chainName,
        chainId: pair.chainId,
        pairId: pair.id,
        baseSymbol: pair.baseSymbol,
        quoteSymbol: pair.quoteSymbol,
        direction: route.direction,
        fromVenueId: route.leg1.venueId,
        toVenueId: route.leg2.venueId,
        inputUsd: item.amountInUsd,
        grossOutputUsd,
        mandatoryNetUsd: canonical.mandatoryNetUsd,
        netUsd: canonical.netUsd,
        slippageAllowanceUsd: canonical.slippageAllowanceUsd,
        terms: canonical.terms,
        ...(priceDiscrepancyBps === undefined ? {} : { priceDiscrepancyBps }),
        amountIn: item.amountIn.toString(),
        amountInUsd: item.amountInUsd,
        expectedBaseOut: leg2Out.toString(),
        ...(item.block === undefined ? {} : { block: item.block }),
        readAtUtc: route.leg1.readAtUtc,
        readAtLosAngeles: route.leg1.readAtLosAngeles,
        source: route.leg1.source,
      };
      candidates.push(candidate);

      const executable = ARB_EXECUTABLE_PAIRS.find((row) => row.id === pair.id && row.chainId === pair.chainId);
      const planBase = {
        pairId: pair.id,
        chain: pair.chainName,
        chainId: pair.chainId,
        direction: route.direction,
        to: item.contractAddress ?? null,
      };
      if (executable === undefined) {
        plans.push({
          ...planBase,
          prepared: false,
          reason: `pair ${pair.id} is quote-only: a venue needs a router or factory the canonical FlashLiquidator.execute(Route) does not hold`,
        });
        continue;
      }
      // Live minProfitBps is 1 bps on all three chains (read 2026-12-30).
      const minProfitBps = item.contractMinProfitBps ?? 1n;
      const minOut = item.amountIn + ceilFlashFee(item.amountIn, item.flashFeeBps) + (item.amountIn * minProfitBps) / 10_000n;
      if (leg2Out < minOut) {
        plans.push({
          ...planBase,
          prepared: false,
          reason: `expected return ${leg2Out.toString()} is below contract minimum ${minOut.toString()} (loan + flash fee + ${minProfitBps.toString()} bps floor); not profitable for the contract`,
        });
        continue;
      }
      const built = buildArbExecuteRoute({
        pair,
        fromVenueId: route.leg1.venueId,
        amount: item.amountIn,
        minOut,
        minProfitUsd: 0n,
        deadline: item.deadline ?? deadlineDefault,
      });
      if (!built.ok) {
        plans.push({ ...planBase, prepared: false, reason: built.reason });
        continue;
      }
      const calldata = encodeArbExecuteRoute(built.route);
      plans.push({
        ...planBase,
        prepared: true,
        selector: calldata.slice(0, 10),
        calldata,
        route: built.route,
        amount: item.amountIn.toString(),
        minOut: minOut.toString(),
        minProfitUsd: '0',
        deadline: built.route.deadline.toString(),
        expectedOut: leg2Out.toString(),
        contractMinProfitBps: minProfitBps.toString(),
        note:
          item.contractAddress === undefined
            ? 'unsigned execute plan prepared; no deployed canonical executor address is recorded for this chain'
            : 'unsigned execute plan prepared for FlashLiquidator.execute(Route); nothing signed or sent',
      });
    } catch (error) {
      evaluatedRoutes.push({
        ...common,
        status: 'REFUSED',
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const gate = arbSendGate({ argv: input.argv ?? [], env: input.env ?? {} });
  const send: ArbHeartbeatSendGate = {
    allowed: gate.allowed,
    dryRun: gate.dryRun,
    reason: gate.allowed
      ? 'execute plans are prepared, but this heartbeat holds no signer: nothing was signed or sent'
      : gate.reason,
    sent: [],
  };
  const refusedRoutes = evaluatedRoutes.filter((row) => row.status === 'REFUSED');
  const status: ArbHeartbeatReport['status'] =
    failedPrices > 0 || refusedRoutes.length > 0 ? 'FAILED' : candidates.length > 0 ? 'OPPORTUNITY' : 'NO_OPPORTUNITY';
  const verified = plans.filter((plan) => plan.prepared).length;
  const verdict =
    status === 'FAILED'
      ? `FAILED: ${failedPrices} failed price read(s), ${refusedRoutes.length} refused route(s); failures are never zero`
      : status === 'OPPORTUNITY'
        ? `OPPORTUNITY: ${candidates.length} profitable same-chain route(s) after all eight required cost terms; ${verified} execute plan(s) prepared; nothing signed or sent`
        : 'NO_OPPORTUNITY: every probed price and route returned OK and every net is zero or below after all eight required cost terms';
  const chains = [...new Set(input.prices.map((row) => row.chain))].sort();
  return {
    kind: 'arb-heartbeat',
    definition: ARBITRAGE_DEFINITION_PATH,
    readOnly: true,
    readAtUtc: stamp.readAtUtc,
    readAtLosAngeles: stamp.readAtLosAngeles,
    status,
    exitCode: status === 'FAILED' ? 1 : 0,
    verdict,
    chains,
    prices: input.prices,
    failedPrices,
    comparisons,
    evaluatedRoutes,
    candidates,
    plans,
    send,
  };
}

/** Render the heartbeat as a plain-text report: every price, comparison, net and plan. */
export function formatArbHeartbeat(report: ArbHeartbeatReport): string {
  const lines: string[] = [];
  lines.push(
    `=== arbitrage heartbeat · ${report.chains.join(', ') || 'no chains'} · read ${report.readAtLosAngeles} (${report.readAtUtc}) · read-only ===`,
  );
  lines.push(`definition: ${report.definition}`);
  lines.push(`status: ${report.status} · exit ${report.exitCode} · ${report.verdict}`);
  lines.push('');
  lines.push(`PRICES (${report.prices.length}, failed ${report.failedPrices})`);
  for (const row of report.prices) {
    const price =
      row.status === 'OK' && row.priceQuotePerBase !== undefined
        ? `${row.priceQuotePerBase.toFixed(8)} ${row.quoteSymbol}/${row.baseSymbol}`
        : row.status;
    lines.push(
      `  ${row.chain} · ${row.pairId} · ${row.venueName} · ${row.side} · ${price}${row.reason === undefined ? '' : ` · ${row.reason}`} · read ${row.readAtLosAngeles} · ${row.source}`,
    );
  }
  lines.push('');
  lines.push(`COMPARISONS (${report.comparisons.length})`);
  for (const row of report.comparisons) {
    lines.push(
      row.status === 'OK'
        ? `  ${row.chain} · ${row.pairId} · venues ${row.venuesCompared} · min ${row.minPriceQuotePerBase?.toFixed(8)} (${row.minVenueId}) · max ${row.maxPriceQuotePerBase?.toFixed(8)} (${row.maxVenueId}) · discrepancy ${row.discrepancyBps?.toFixed(4)} bps`
        : `  ${row.chain} · ${row.pairId} · ${row.status} · ${row.reason ?? ''}`,
    );
  }
  lines.push('');
  lines.push(`ROUTES (${report.evaluatedRoutes.length}, candidates ${report.candidates.length})`);
  for (const route of report.evaluatedRoutes) {
    lines.push(
      `  ${route.chain} · ${route.pairId} · ${route.direction} · ${route.status}${route.netUsd === undefined ? '' : ` · net ${route.netUsd.toFixed(8)} USD`}${route.reason === undefined ? '' : ` · ${route.reason}`}`,
    );
  }
  lines.push('');
  lines.push(`EXECUTE PLANS (${report.plans.filter((plan) => plan.prepared).length} prepared of ${report.plans.length})`);
  for (const plan of report.plans) {
    lines.push(
      plan.prepared
        ? `  ${plan.chain} · ${plan.pairId} · ${plan.direction} · PREPARED selector ${plan.selector} minOut ${plan.minOut} deadline ${plan.deadline} to ${plan.to ?? 'UNKNOWN'} · ${plan.note ?? ''}`
        : `  ${plan.chain} · ${plan.pairId} · ${plan.direction} · NOT PREPARED · ${plan.reason ?? ''}`,
    );
  }
  lines.push('');
  lines.push(`send gate: allowed ${report.send.allowed} · dryRun ${report.send.dryRun} · ${report.send.reason}`);
  lines.push('arbitrage heartbeat read-only: nothing signed, nothing sent. No key value was printed.');
  return lines.join('\n');
}
