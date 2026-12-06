/**
 * Pure rules behind the head-start measurement (docs/PROFIT-OPTIONS.md).
 *
 * Kept out of the runner so the two decisions that determine the answer — which
 * borrowers to watch, and how a liquidation is graded against what we saw — can
 * be tested without an RPC.
 */
import type { Address } from 'viem';

export type Verdict = 'early' | 'same-block' | 'missed' | 'not-watched';

export interface Observation {
  /** Block at which this position was first priced as liquidatable. */
  block: bigint;
  healthFactor: number;
  debtUsd: number;
}

export interface AccountRow {
  user: Address;
  debtUsd: number;
  /** Aave health factor, 1e18 fixed point. */
  healthFactor: bigint;
}

/**
 * Grades one liquidation against the earliest observation of that position.
 *
 * `early` is the only verdict that pays: it means the position was priced as
 * liquidatable at a block strictly before the transaction that took it.
 * `not-watched` is a coverage miss, not a speed miss, and is counted separately
 * for that reason. A sweep that first saw the position after the liquidation is
 * `missed` — the observation exists, but it was too late to act on.
 */
export function classifyLiquidation(input: {
  watched: boolean;
  observed: Observation | undefined;
  eventBlock: bigint;
}): { verdict: Verdict; headStartBlocks: number | null } {
  if (!input.watched) return { verdict: 'not-watched', headStartBlocks: null };
  if (input.observed === undefined) return { verdict: 'missed', headStartBlocks: null };

  const lead = input.eventBlock - input.observed.block;
  if (lead > 0n) return { verdict: 'early', headStartBlocks: Number(lead) };
  if (lead === 0n) return { verdict: 'same-block', headStartBlocks: 0 };
  return { verdict: 'missed', headStartBlocks: null };
}

/**
 * The measured set: the borrowers closest to liquidation, not the biggest.
 *
 * Ranking by debt watched the largest positions, which are exactly the ones the
 * $2,500 cap cannot take — so the events the memo cares about (small
 * liquidations) were mostly `not-watched`. Health factor is the right order:
 * a position at 1.01 with $300 of debt is the next liquidation, a position at
 * 2.5 with $1M of debt is not liquidatable at all.
 */
export function rankWatchlist(rows: readonly AccountRow[], limit: number): Address[] {
  return rows
    .filter((row) => row.debtUsd > 0 && row.healthFactor > 0n)
    .sort((a, b) => {
      if (a.healthFactor !== b.healthFactor) return a.healthFactor < b.healthFactor ? -1 : 1;
      // Same health factor: the larger debt is the larger liquidation.
      return b.debtUsd - a.debtUsd;
    })
    .slice(0, Math.max(0, limit))
    .map((row) => row.user);
}
