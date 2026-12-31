// PURPOSE: Routes prepared before the block arrives, and the exact checks that throw them away.
/**
 * Routes prepared before the block arrives, and the exact checks that throw them away.
 *
 * The send path has one rule: nothing expensive happens after the trigger. A
 * liquidation has to be encoded, priced and signed in the same ordering round it
 * was detected in — 125 ms on Arbitrum — and building calldata at that moment is
 * how a keeper arrives one round late. So the calldata for every watched
 * position is built while the chain is quiet, and the trigger only validates it.
 *
 * A prepared route is stale the moment anything it was built from moves, and
 * every one of those is a named reason here:
 *
 * - **price** — the swap's minimum out was priced against an oracle read; a
 *   tenth of a percent is enough to make the floor wrong;
 * - **position health** — the debt or the collateral changed, so the amount to
 *   repay is no longer the amount in the calldata;
 * - **nonce** — a signature with the wrong nonce cannot land at all;
 * - **gas** — the gas limit or the tip came from an estimate of an older block;
 * - **time** — the route is older than one ordering unit.
 *
 * Refusal is the only failure direction: a route that cannot be proven current
 * is not sent. The module holds no key and cannot sign.
 *
 * The ttl is a parameter, not a lookup: the caller passes `ARBITRUM_ROUND_MS` on
 * Arbitrum or `BASE_BLOCK_MS` on Base. That keeps this module off the runtime
 * plumbing, which the dependency law forbids a send-path module to depend on.
 */

/** Price move that voids a route, in basis points. */
export const PRICE_TOLERANCE_BPS = 10;

/** Health-factor move that voids a route, in basis points of the factor. */
export const HEALTH_TOLERANCE_BPS = 25;

/** Gas-estimate move that voids a route, in basis points. */
export const GAS_TOLERANCE_BPS = 500;

/** A route older than this is not prepared any more, it is remembered. */
export const PREPARED_TTL_MS = 1_000;

export interface PreparedRoute {
  /** The position the calldata liquidates. */
  readonly position: string;
  /** Encoded `liquidate` calldata, built before the trigger. */
  readonly calldata: string;
  /** The block the route was built against. */
  readonly blockNumber: bigint;
  /** Oracle price used to size and to price the swap minimum. */
  readonly priceUsd: number;
  /** Health factor of the position when the route was built. */
  readonly healthFactor: number;
  /** Account nonce the signature will use. */
  readonly nonce: number;
  /** Gas limit the route was estimated with. */
  readonly gasLimit: bigint;
  /** Tip the route was priced with, in wei. */
  readonly tipWei: bigint;
  /** When it was built, wall clock ms. */
  readonly builtAtMs: number;
}

/** What the keeper sees at trigger time. */
export interface RouteObservation {
  readonly exists: boolean;
  readonly priceUsd: number;
  readonly healthFactor: number;
  readonly nonce: number;
  readonly gasLimit: bigint;
  readonly tipWei: bigint;
  readonly nowMs: number;
}

export type RouteInvalidation = 'position_gone' | 'nonce_changed' | 'expired' | 'price_moved' | 'health_changed' | 'gas_changed';

export type RouteVerdict = { ok: true; ageMs: number } | { ok: false; reason: RouteInvalidation; detail: string };

/** Difference between two values as basis points of the expected one. */
export function bpsDiff(observed: number, expected: number): number {
  if (!Number.isFinite(observed) || !Number.isFinite(expected) || expected === 0) return Number.POSITIVE_INFINITY;
  return (Math.abs(observed - expected) / Math.abs(expected)) * 10_000;
}

/**
 * Whether the prepared calldata may still be sent.
 *
 * The checks run in the order in which a stale answer would be fatal: a route
 * for a position that no longer exists, or for a nonce already spent, cannot
 * land at all; the rest would land and pay gas for the wrong trade.
 */
export function routeVerdict(
  prepared: PreparedRoute,
  observed: RouteObservation,
  options: { ttlMs?: number } = {},
): RouteVerdict {
  if (!observed.exists) {
    return { ok: false, reason: 'position_gone', detail: `${prepared.position} is no longer liquidatable, so the prepared calldata has nothing to act on` };
  }

  if (observed.nonce !== prepared.nonce) {
    return {
      ok: false,
      reason: 'nonce_changed',
      detail: `prepared at nonce ${prepared.nonce}, now ${observed.nonce}; a signature on the old one cannot land`,
    };
  }

  const ttlMs = options.ttlMs ?? PREPARED_TTL_MS;
  const ageMs = observed.nowMs - prepared.builtAtMs;
  if (ageMs > ttlMs) {
    return { ok: false, reason: 'expired', detail: `prepared ${ageMs} ms ago, over the ${ttlMs} ms ttl` };
  }

  const priceBps = bpsDiff(observed.priceUsd, prepared.priceUsd);
  if (priceBps > PRICE_TOLERANCE_BPS) {
    return {
      ok: false,
      reason: 'price_moved',
      detail: `price moved ${priceBps.toFixed(1)} bps, over the ${PRICE_TOLERANCE_BPS} bps limit; the swap minimum is priced against the old one`,
    };
  }

  const healthBps = bpsDiff(observed.healthFactor, prepared.healthFactor);
  if (healthBps > HEALTH_TOLERANCE_BPS) {
    return {
      ok: false,
      reason: 'health_changed',
      detail: `health factor moved ${healthBps.toFixed(1)} bps, over the ${HEALTH_TOLERANCE_BPS} bps limit; the amount to repay changed`,
    };
  }

  const gasBps = bpsDiff(Number(observed.gasLimit), Number(prepared.gasLimit));
  if (gasBps > GAS_TOLERANCE_BPS || observed.tipWei !== prepared.tipWei) {
    return {
      ok: false,
      reason: 'gas_changed',
      detail: `gas estimate or tip moved (${gasBps.toFixed(0)} bps of gas, tip ${prepared.tipWei} to ${observed.tipWei} wei); the bid was priced on the old one`,
    };
  }

  return { ok: true, ageMs };
}
