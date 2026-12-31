// PURPOSE: Outcomes — keeper module. Its exported behavior is guarded by tests and by callers in src/.
/**
 * outcomes — keeper module. Its exported behavior is guarded by tests and by callers in src/.
 */
import type { AccountData } from './market.js';

/**
 * A failed liquidation is our fault only when the position it targeted is still
 * liquidatable afterwards.
 *
 * If the position is healthy or has no debt, another keeper or the borrower got
 * there first: losing that race is the expected cost of competing, and counting
 * three of them would halt a healthy keeper seconds into a busy block. An
 * unreadable position is neither proof of a race nor evidence of a bug, so it
 * counts for nothing rather than tipping the breaker either way.
 */
export function isOurFault(account: AccountData | undefined): boolean {
  if (account === undefined) return false;
  return account.debtUsd > 0 && account.healthFactor < 1;
}
