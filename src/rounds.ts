// PURPOSE: Which ordering round a send belongs to, and whether a signed transaction may.
/**
 * Which ordering round a send belongs to, and whether a signed transaction may
 * still be used.
 *
 * The two chains order differently, and the difference decides when to sign:
 *
 * - **Arbitrum One** seals a 250 ms block made of two 125 ms rounds. Inside a
 *   round, transactions are ordered by the EIP-1559 priority fee they carry
 *   (Priority Gas Auction; Timeboost was decommissioned on 24 September 2026).
 *   So the earliest a send can be sequenced is the start of the next round, and
 *   a round lasts 125 ms. A signature that crosses that boundary is racing in
 *   the round it was signed for, not the one it arrives in, so it is dropped
 *   rather than sent late.
 * - **Base** has no public pending pool to race. A 2 s block is built from the
 *   sequencer's own queue, and what matters is landing inside the block that
 *   sees the state change. So the unit is the block, not a round.
 *
 * This module only computes windows. It cannot sign, send or phone home.
 */
import { BASE_BLOCK_MS } from './competition.js';

/** Re-exported so a caller that reads windows has one place to read both units. */
export { BASE_BLOCK_MS } from './competition.js';

/** Arbitrum One's block. Two rounds of 125 ms each. */
export const ARBITRUM_BLOCK_MS = 250;

/** Rounds inside one Arbitrum block. */
export const ARBITRUM_ROUNDS_PER_BLOCK = 2;

/** One Arbitrum ordering round. */
export const ARBITRUM_ROUND_MS = ARBITRUM_BLOCK_MS / ARBITRUM_ROUNDS_PER_BLOCK;

/**
 * What a local signature and its hand-off cost, used as the safety margin: a
 * round with less than this left is not worth entering, because the send would
 * cross the boundary it was priced for.
 */
export const SIGN_BUDGET_MS = 40;

export type Chain = 'arbitrum' | 'base';

export interface RoundWindow {
  readonly chain: Chain;
  /** Milliseconds of the ordering unit: 125 on Arbitrum, one block on Base. */
  readonly unitMs: number;
  /** Index of the unit that contains `nowMs`, counted from the Unix epoch. */
  readonly unit: number;
  /** Index of the ordering round inside the block; always 0 on Base. */
  readonly round: number;
  readonly startsAtMs: number;
  readonly endsAtMs: number;
  readonly remainingMs: number;
}

/** Length of the ordering unit for a chain, in milliseconds. */
export function unitMs(chain: Chain): number {
  return chain === 'arbitrum' ? ARBITRUM_ROUND_MS : BASE_BLOCK_MS;
}

/** The ordering round that contains `nowMs`, with its boundaries. */
export function roundAt(chain: Chain, nowMs: number): RoundWindow {
  if (!Number.isFinite(nowMs) || nowMs < 0) {
    throw new Error(`roundAt needs a finite non-negative time, got ${nowMs}`);
  }
  const ms = unitMs(chain);
  const absolute = Math.floor(nowMs / ms);
  const startsAtMs = absolute * ms;
  const round = chain === 'arbitrum' ? absolute % ARBITRUM_ROUNDS_PER_BLOCK : 0;
  return {
    chain,
    unitMs: ms,
    unit: absolute,
    round,
    startsAtMs,
    endsAtMs: startsAtMs + ms,
    remainingMs: startsAtMs + ms - nowMs,
  };
}

export interface WindowVerdict {
  readonly open: boolean;
  readonly reason: string;
  readonly window: RoundWindow;
}

/**
 * Whether a send may start now: the round must have at least `budgetMs` left.
 * On Arbitrum that budget is the signature plus the hand-off inside the same
 * 125 ms round. On Base it is the same idea against the 2 s block.
 */
export function sendWindow(chain: Chain, nowMs: number, budgetMs: number = SIGN_BUDGET_MS): WindowVerdict {
  const window = roundAt(chain, nowMs);
  if (window.remainingMs <= budgetMs) {
    return {
      open: false,
      reason: `${window.chain} ${window.round === 0 ? '' : `round ${window.round} `}has ${window.remainingMs} ms left, under the ${budgetMs} ms a signature and its hand-off need; wait for the next one`,
      window,
    };
  }
  return { open: true, reason: `inside the ${window.unitMs} ms unit with ${window.remainingMs} ms left`, window };
}

/**
 * A signature is bound to the round it was priced in. If the send would land in
 * a later round, the bid it carries was decided against state that may have
 * moved, so the signature is dropped instead of sent late.
 */
export function crossesBoundary(chain: Chain, signedAtMs: number, sendAtMs: number): boolean {
  if (sendAtMs < signedAtMs) return true;
  return Math.floor(signedAtMs / unitMs(chain)) !== Math.floor(sendAtMs / unitMs(chain));
}

/** How long a signature stays usable: one unit, minus the local sign cost. */
export function signedTtlMs(chain: Chain, budgetMs: number = SIGN_BUDGET_MS): number {
  return unitMs(chain) - budgetMs;
}
