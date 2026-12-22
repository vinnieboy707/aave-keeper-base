/**
 * Which lender pays for the debt asset, priced rather than assumed.
 *
 * A liquidation borrows the debt asset, repays Aave, swaps the seized collateral
 * back, and repays the lender. The lender's fee comes out of the bonus before the
 * profit floor is measured, so it is a cost like any other: Aave V3 charges 5 bps
 * of the borrowed amount, Balancer V2 charges nothing, and on a $40,000 repayment
 * that is $20 of margin the keeper either keeps or gives away.
 *
 * So the choice is made by real cost in USD, not by a hardcoded preference:
 *
 * - The cheapest lender goes first: at 0 bps Balancer wins, and a measured fee
 *   above Aave's 5 bps would hand the order to Aave if the contract could call
 *   it. Balancer's fee is read from the Vault's collector (`src/flash-fee.ts`),
 *   not taken from this paragraph.
 * - A lender that cannot fill the amount is not cheaper, it is unavailable. The
 *   Balancer Vault only lends what it holds, and the amount is the whole trade.
 * - A lender the deployed contract cannot call is not an option at all. The live
 *   v2 (`0x931aD295eB52c2FBA8d54119849B07A2BC01E083`) borrows through
 *   `IBalancerVault.flashLoan` and nothing else, so an Aave fallback is a refusal
 *   with a name, never a silent downgrade to a branch that does not exist.
 *
 * The 5 bps is the documented default, but the pool reports the real number as
 * `FLASHLOAN_PREMIUM_TOTAL` (5 = 5 bps). A caller that has read it passes it in,
 * so a governance change to the premium moves the ranking instead of being
 * overruled by a constant in this file.
 *
 * Nothing here touches the network or keeps state: the keeper reads capacity and
 * the premium, this module ranks what it was given, and the log line says which
 * lender was chosen, at what fee, and why the others were not.
 */
import type { Address } from 'viem';
import { DEFAULT_MAX_FLASH_FEE_BPS } from './flash-fee.js';

export type LoanSourceId = 'balancer-v2' | 'aave-v3';

export interface LoanSource {
  id: LoanSourceId;
  name: string;
  address: Address;
  /** The lender's fee on a flash loan, in bps of the borrowed amount. */
  feeBps: number;
  /** Whether the deployed contract can borrow from this source at all. */
  contractSupport: boolean;
}

/** Balancer V2 Vault on Base. */
export const BALANCER_V2_VAULT: Address = '0xBA12222222228d8Ba445958a75a0704d566BF2C8';
/** Aave V3 Pool on Base, the same pool the liquidation itself calls. */
export const AAVE_V3_POOL: Address = '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5';
/** `FLASHLOAN_PREMIUM_TOTAL` as the Aave pool reports it on Base: 5 = 5 bps. */
export const AAVE_V3_PREMIUM_TOTAL = 5;

/**
 * The lenders the keeper may use, with the support the deployed contract really
 * has. Balancer is supported because v2 calls the Vault; Aave is not, because v2
 * has no Aave flash-loan callback. Marking it unsupported here is what makes the
 * fallback honest: the keeper can see the cheaper option, and can also see that
 * the contract cannot take it.
 */
export function liveLoanSources(input?: {
  aavePremiumBps?: number;
  /** The Vault's measured fee, from `src/flash-fee.ts`. Absent means not read. */
  balancerFlashFeeBps?: number;
}): LoanSource[] {
  const premium = input?.aavePremiumBps;
  const balancer = input?.balancerFlashFeeBps;
  return [
    {
      id: 'balancer-v2',
      name: 'balancer-v2',
      address: BALANCER_V2_VAULT,
      // A measured 0 is a real answer, and so is a measured 5. Only an absent
      // or unusable reading falls back to the policy stop, never to free: an
      // unmeasured fee must not be the cheap assumption.
      feeBps:
        balancer !== undefined && Number.isFinite(balancer) && balancer >= 0
          ? Math.floor(balancer)
          : DEFAULT_MAX_FLASH_FEE_BPS,
      contractSupport: true,
    },
    {
      id: 'aave-v3',
      name: 'aave-v3',
      address: AAVE_V3_POOL,
      // A measured 0 is a real answer (a pool can waive the premium), so only an
      // absent or unusable reading falls back to the documented default.
      feeBps:
        premium !== undefined && Number.isFinite(premium) && premium >= 0
          ? Math.floor(premium)
          : AAVE_V3_PREMIUM_TOTAL,
      contractSupport: false,
    },
  ];
}

export interface LoanCandidate {
  source: LoanSource;
  feeUsd: number;
  capacityUsd: number;
}

export interface LoanRejection {
  name: string;
  reason: string;
  detail: string;
}

export function loanFeeUsd(source: LoanSource, amountUsd: number): number {
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) return 0;
  return (amountUsd * source.feeBps) / 10_000;
}

const usd = (value: number): string => `$${value.toFixed(2)}`;
const usd0 = (value: number): string => `$${Math.round(value)}`;

/**
 * Lenders that can fill `amountUsd`, cheapest real cost first.
 *
 * Every rejection carries the numbers that produced it, because "no lender" is
 * not an answer an operator can act on: "$Vault holds $8,000 of the $40,000
 * needed" is.
 */
export function rankLoanSources(input: {
  amountUsd: number;
  quotes: { source: LoanSource; capacityUsd: number }[];
}): { candidates: LoanCandidate[]; rejected: LoanRejection[] } {
  const rejected: LoanRejection[] = [];
  const candidates: LoanCandidate[] = [];

  if (!Number.isFinite(input.amountUsd) || input.amountUsd <= 0) {
    return {
      candidates,
      rejected: [{ name: '(none)', reason: 'invalid-amount', detail: `amount ${String(input.amountUsd)} is not a positive USD number` }],
    };
  }

  for (const quote of input.quotes) {
    const { source, capacityUsd } = quote;
    if (!Number.isFinite(capacityUsd) || capacityUsd < input.amountUsd) {
      rejected.push({
        name: source.name,
        reason: 'insufficient-capacity',
        detail: `holds ${usd0(capacityUsd)} of the ${usd0(input.amountUsd)} needed`,
      });
      continue;
    }
    if (!source.contractSupport) {
      rejected.push({
        name: source.name,
        reason: 'no-contract-branch',
        detail: `the deployed contract cannot borrow from ${source.name}, so its ${source.feeBps} bps cannot be paid`,
      });
      continue;
    }
    candidates.push({ source, feeUsd: loanFeeUsd(source, input.amountUsd), capacityUsd });
  }

  candidates.sort((a, b) => {
    if (a.feeUsd !== b.feeUsd) return a.feeUsd - b.feeUsd;
    if (a.capacityUsd !== b.capacityUsd) return a.capacityUsd > b.capacityUsd ? -1 : 1;
    return a.source.name.localeCompare(b.source.name);
  });

  return { candidates, rejected };
}

export type LoanChoice =
  | { ok: true; candidate: LoanCandidate; rejected: LoanRejection[] }
  | { ok: false; reason: string; rejected: LoanRejection[] };

/**
 * The lender the keeper should name in its quote. Only a supported candidate can
 * win: choosing an unsupported one would price a route the contract reverts.
 */
export function chooseLoanSource(input: {
  amountUsd: number;
  quotes: { source: LoanSource; capacityUsd: number }[];
}): LoanChoice {
  const { candidates, rejected } = rankLoanSources(input);
  const first = candidates[0];
  if (first === undefined) {
    // A NaN or a negative amount is not "small": it would compare false against
    // every capacity and pass. Name it before the capacity story.
    if (!Number.isFinite(input.amountUsd) || input.amountUsd <= 0) {
      return { ok: false, reason: 'invalid-amount', rejected };
    }
    // A lender that could have filled the amount but has no branch in the
    // contract is the interesting refusal: it says the money was there and the
    // code could not reach it. Everything else is a plain capacity shortage.
    const blockedByBranch = rejected.some((entry) => entry.reason === 'no-contract-branch');
    return { ok: false, reason: blockedByBranch ? 'no-supported-lender' : 'no-lender-with-capacity', rejected };
  }
  return { ok: true, candidate: first, rejected };
}

/** One plain line for the log: which lender, what fee, and what it costs. */
export function describeLoanChoice(choice: LoanChoice, amountUsd: number): string {
  if (!choice.ok) {
    const first = choice.rejected[0];
    return first === undefined
      ? `loan refused: ${choice.reason}`
      : `loan refused: ${choice.reason} (${first.name} ${first.reason}: ${first.detail})`;
  }
  const { source, feeUsd } = choice.candidate;
  return `loan ${source.name} ${source.feeBps} bps, ${usd(feeUsd)} on ${usd0(amountUsd)}`;
}
