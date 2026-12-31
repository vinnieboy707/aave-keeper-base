// PURPOSE: The bidder: how much priority fee a single trade may pay to be first.
/**
 * The bidder: how much priority fee a single trade may pay to be first.
 *
 * On Arbitrum One the ordering rule is a Priority Gas Auction inside 125 ms
 * rounds (two per 250 ms block, since Timeboost was decommissioned on
 * 24 September 2026). The transaction with the higher `maxPriorityFeePerGas`
 * goes first inside its round, so being first is a deliberate bid, not a
 * subscription. That makes the bid a money decision with two hard edges:
 *
 * - **Never over the ceiling.** `policy.maxPriorityFeeGwei` is the operator's
 *   limit. An ask above it is refused, not quietly lowered: an operator who
 *   believes 20 gwei buys the block must be told 20 gwei is not allowed, not
 *   handed a 15 gwei bid that looks like the one they asked for.
 * - **Never into the floor.** The tip comes out of the profit, so the highest
 *   tip worth paying is the one that leaves exactly `floorUsd` behind. A trade
 *   that cannot leave the floor even with a zero tip is refused before it is
 *   signed.
 *
 * The module is pure: no chain, no clock, no signature. Every refusal is a named
 * value, so the keeper's audit line says which rule fired.
 */
import { gasUsd } from './gas-bid.js';

const WEI_PER_ETH = 1e18;

/** A route that reverted twice is not a race, it is a bad route. */
export const MAX_ROUTE_REVERTS = 2;

/** Float noise when two USD figures are compared after a wei split. */
const EPSILON_USD = 1e-9;

export type BidRefusal =
  | 'route_reverted_twice'
  | 'gas_estimate_stale'
  | 'bid_over_ceiling'
  | 'gas_unaffordable'
  | 'profit_below_floor_after_bid';

export interface BidRequest {
  /** Expected profit after gas at the quoted base fee and after slippage. */
  readonly netProfitUsd: number;
  /** The floor the trade must still clear after the tip, in USD. */
  readonly floorUsd: number;
  /** Gas the route is estimated to consume. */
  readonly gasLimit: bigint;
  /** The base fee of the block this bid is priced against, in wei. */
  readonly baseFeeWei: bigint;
  /** ETH price used to turn gas into USD. */
  readonly ethUsd: number;
  /** The tip the operator's ladder asked for, in wei. */
  readonly desiredTipWei: bigint;
  /** Hard ceiling on the tip, in wei. `policy.maxPriorityFeeGwei`, never a literal. */
  readonly ceilingTipWei: bigint;
  /** Age of the gas estimate being used, and the age beyond which it is not usable. */
  readonly gasEstimateAgeMs: number;
  readonly maxGasEstimateAgeMs: number;
  /** The keeper's ETH balance, in wei. */
  readonly balanceWei: bigint;
  /** Times this route reverted since it last filled. */
  readonly routeReverts: number;
}

export interface Bid {
  /** The tip to put on the transaction, in wei. Never above the ceiling. */
  readonly tipWei: bigint;
  readonly tipGwei: number;
  /** The highest tip the profit allows, in wei. */
  readonly highestWorthPayingWei: bigint;
  /** Worst-case gas if the transaction burns the whole gas limit at base fee plus tip. */
  readonly worstCaseGasUsd: number;
  /** Profit left if it does exactly that. Never below the floor. */
  readonly netAfterBidUsd: number;
  /** True when the profit, not the operator, decided the tip. */
  readonly clampedByProfit: boolean;
  /** True when the tip is exactly the ceiling. */
  readonly atCeiling: boolean;
}

export type BidOutcome = { ok: true; bid: Bid } | { ok: false; refusal: BidRefusal; reason: string };

function refuse(refusal: BidRefusal, reason: string): BidOutcome {
  return { ok: false, refusal, reason };
}

/**
 * The highest tip the trade can pay and still clear `floorUsd`, in wei.
 * Returns null when even a zero tip cannot leave the floor.
 */
export function highestWorthPayingWei(request: BidRequest): bigint | null {
  const budgetUsd = request.netProfitUsd - request.floorUsd;
  if (!Number.isFinite(budgetUsd) || budgetUsd <= 0) return null;
  if (request.gasLimit <= 0n || !(request.ethUsd > 0)) return null;
  const perGasUsd = (Number(request.gasLimit) * request.ethUsd) / WEI_PER_ETH;
  if (!(perGasUsd > 0)) return null;
  return BigInt(Math.floor(budgetUsd / perGasUsd));
}

/**
 * Decide the tip for one trade, or refuse it by name.
 *
 * Order matters: a route that keeps reverting and a gas estimate that is no
 * longer true are facts about the evidence, so they are checked before the
 * money arithmetic. A bid then goes out only if it is inside the ceiling, the
 * balance covers its worst case, and the floor survives it.
 */
export function computeBid(request: BidRequest): BidOutcome {
  if (request.routeReverts >= MAX_ROUTE_REVERTS) {
    return refuse(
      'route_reverted_twice',
      `route reverted ${request.routeReverts} times since it last filled; one more send is a guess, not a race`,
    );
  }

  if (request.gasEstimateAgeMs > request.maxGasEstimateAgeMs) {
    return refuse(
      'gas_estimate_stale',
      `gas estimate is ${request.gasEstimateAgeMs} ms old, over the ${request.maxGasEstimateAgeMs} ms limit; a bid on it would price the wrong block`,
    );
  }

  if (request.gasLimit <= 0n || !(request.ethUsd > 0)) {
    return refuse('gas_estimate_stale', 'gas limit or ETH price is not usable, so no tip can be priced');
  }

  if (request.desiredTipWei > request.ceilingTipWei) {
    return refuse(
      'bid_over_ceiling',
      `asked for ${request.desiredTipWei} wei per gas, above the ${request.ceilingTipWei} wei ceiling; a bid that high is not sent`,
    );
  }

  const highest = highestWorthPayingWei(request);
  if (highest === null || highest < 0n) {
    return refuse(
      'profit_below_floor_after_bid',
      `expected ${request.netProfitUsd} USD against a ${request.floorUsd} USD floor leaves no room for a tip`,
    );
  }

  const tipWei = highest < request.desiredTipWei ? highest : request.desiredTipWei;
  const tipCostUsd = gasUsd(request.gasLimit, tipWei, request.ethUsd);
  const worstCaseGasUsd = gasUsd(request.gasLimit, request.baseFeeWei + tipWei, request.ethUsd);
  const netAfterBidUsd = request.netProfitUsd - tipCostUsd;

  if (netAfterBidUsd < request.floorUsd - EPSILON_USD) {
    // Belt and braces: the wei split rounds down, so this can only fire on a
    // float artefact. Refusing is the closed direction.
    return refuse(
      'profit_below_floor_after_bid',
      `after a ${tipWei} wei tip the trade leaves ${netAfterBidUsd} USD, below the ${request.floorUsd} USD floor`,
    );
  }

  if (request.balanceWei < request.gasLimit * (request.baseFeeWei + tipWei)) {
    return refuse(
      'gas_unaffordable',
      `worst case ${request.gasLimit * (request.baseFeeWei + tipWei)} wei of gas against a ${request.balanceWei} wei balance`,
    );
  }

  return {
    ok: true,
    bid: {
      tipWei,
      tipGwei: Number(tipWei) / 1e9,
      highestWorthPayingWei: highest,
      worstCaseGasUsd,
      netAfterBidUsd,
      clampedByProfit: tipWei < request.desiredTipWei,
      atCeiling: tipWei === request.ceilingTipWei,
    },
  };
}
