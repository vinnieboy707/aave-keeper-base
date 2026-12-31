// PURPOSE: Which lender pays for the debt asset, priced rather than assumed.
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
import type { ChainName } from './lender-rules.js';

export type LoanSourceId =
  | 'balancer-v2'
  | 'aave-v3'
  | 'morpho-blue'
  | 'uniswap-v3'
  | 'euler-v2'
  | 'uniswap-v2'
  | 'aave-v3-batch'
  | 'balancer-v3'
  | 'uniswap-v4'
  | 'spark'
  | 'dss-flash'
  | 'pancake-v2'
  | 'pancake-v3'
  | 'fluid';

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

interface SourceDef {
  id: LoanSourceId;
  name: string;
  address: Address;
  feeBps: number;
}

/**
 * Every lender the deployed contract can call on each chain, from the read-only
 * scan in data/lender-pair-rules-2026-12-28.json. Refused providers (dYdX Solo
 * id 10), non-lenders (Compound V3 id 5), unenabled providers and lenders with
 * an unknown fee (DODO id 17) are absent: they are recorded there with a reason
 * and never enter the ranking.
 */
const SOURCE_DEFS: Record<ChainName, SourceDef[]> = {
  base: [
    { id: 'aave-v3', name: 'aave-v3', address: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5', feeBps: 5 },
    { id: 'balancer-v2', name: 'balancer-v2', address: BALANCER_V2_VAULT, feeBps: 0 },
    { id: 'morpho-blue', name: 'morpho-blue', address: '0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb', feeBps: 0 },
    { id: 'uniswap-v3', name: 'uniswap-v3', address: '0xd0b53D9277642d899DF5C87A3966A349A798F224', feeBps: 5 },
    { id: 'euler-v2', name: 'euler-v2', address: '0xC64FD6138f980a5587412dAC75E04363046aE32E', feeBps: 0 },
    { id: 'uniswap-v2', name: 'uniswap-v2', address: '0x88A43bbDF9D098eEC7bCEda4e2494615dfD9bB9C', feeBps: 30 },
    { id: 'aave-v3-batch', name: 'aave-v3-batch', address: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5', feeBps: 5 },
    { id: 'balancer-v3', name: 'balancer-v3', address: '0xbA1333333333a1BA1108E8412f11850A5C319bA9', feeBps: 0 },
    { id: 'uniswap-v4', name: 'uniswap-v4', address: '0x498581fF718922c3f8e6A244956aF099B2652b2b', feeBps: 0 },
  ],
  ethereum: [
    { id: 'aave-v3', name: 'aave-v3', address: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2', feeBps: 5 },
    { id: 'balancer-v2', name: 'balancer-v2', address: BALANCER_V2_VAULT, feeBps: 0 },
    { id: 'morpho-blue', name: 'morpho-blue', address: '0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb', feeBps: 0 },
    { id: 'uniswap-v3', name: 'uniswap-v3', address: '0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640', feeBps: 5 },
    { id: 'euler-v2', name: 'euler-v2', address: '0xD8b27CF359b7D15710a5BE299AF6e7Bf904984C2', feeBps: 0 },
    { id: 'spark', name: 'spark', address: '0xC13e21B648A5Ee794902342038FF3aDAB66BE987', feeBps: 0 },
    { id: 'uniswap-v2', name: 'uniswap-v2', address: '0xB4e16d0168e52d35CaCD2c6185b44281Ec28C9Dc', feeBps: 30 },
    { id: 'dss-flash', name: 'dss-flash', address: '0x60744434d6339a6B27d73d9Eda62b6F66a0a04FA', feeBps: 0 },
    { id: 'aave-v3-batch', name: 'aave-v3-batch', address: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2', feeBps: 5 },
    { id: 'balancer-v3', name: 'balancer-v3', address: '0xbA1333333333a1BA1108E8412f11850A5C319bA9', feeBps: 0 },
    { id: 'uniswap-v4', name: 'uniswap-v4', address: '0x000000000004444c5dc75cB358380D2e3dE08A90', feeBps: 0 },
    { id: 'pancake-v2', name: 'pancake-v2', address: '0x2E8135bE71230c6B1B4045696d41C09Db0414226', feeBps: 25 },
    { id: 'pancake-v3', name: 'pancake-v3', address: '0x1ac1A8FEaAEa1900C4166dEeed0C11cC10669D36', feeBps: 5 },
    { id: 'fluid', name: 'fluid', address: '0x619Ad2D02dBeE6ebA3CDbDA3F98430410e892882', feeBps: 5 },
  ],
  arbitrum: [
    { id: 'aave-v3', name: 'aave-v3', address: '0x794a61358D6845594F94dc1DB02A252b5b4814aD', feeBps: 5 },
    { id: 'balancer-v2', name: 'balancer-v2', address: BALANCER_V2_VAULT, feeBps: 0 },
    { id: 'uniswap-v3', name: 'uniswap-v3', address: '0xC6962004f452bE9203591991D15f6b388e09E8D0', feeBps: 5 },
    { id: 'aave-v3-batch', name: 'aave-v3-batch', address: '0x794a61358D6845594F94dc1DB02A252b5b4814aD', feeBps: 5 },
    { id: 'balancer-v3', name: 'balancer-v3', address: '0xbA1333333333a1BA1108E8412f11850A5C319bA9', feeBps: 0 },
  ],
};

/**
 * The lenders the keeper may use on a chain, with the support the deployed
 * contract really has. Every entry has a contract path and a known or measured
 * fee; rows that fail a lender rule are rejected with a reason by
 * `rankLendersForDebt` in src/lender-rules.ts and never enter this list.
 */
export function liveLoanSources(input?: {
  chain?: ChainName;
  aavePremiumBps?: number;
  /** The Vault's measured fee, from `src/flash-fee.ts`. Absent means not read. */
  balancerFlashFeeBps?: number;
}): LoanSource[] {
  const chain = input?.chain ?? 'base';
  const premium = input?.aavePremiumBps;
  const balancer = input?.balancerFlashFeeBps;
  const aaveFee =
    premium !== undefined && Number.isFinite(premium) && premium >= 0
      ? Math.floor(premium)
      : AAVE_V3_PREMIUM_TOTAL;
  const balancerFee =
    balancer !== undefined && Number.isFinite(balancer) && balancer >= 0 ? Math.floor(balancer) : 0;
  return SOURCE_DEFS[chain].map((def) => ({
    id: def.id,
    name: def.name,
    address: def.address,
    feeBps:
      def.id === 'aave-v3-batch' || def.id === 'aave-v3'
        ? aaveFee
        : def.id === 'balancer-v2'
          ? balancerFee
          : def.feeBps,
    contractSupport: true,
  }));
}

export interface LoanCandidate {
  source: LoanSource;
  feeUsd: number;
  capacityUsd: number;
}

/** The lender source chain for a numeric chain id, or undefined for an unknown chain. */
export function lenderChainFor(chainId: number): ChainName | undefined {
  return chainId === 1 ? 'ethereum' : chainId === 8453 ? 'base' : chainId === 42161 ? 'arbitrum' : undefined;
}

/** The chosen lender on a chain id, by its id or display name. */
export function lenderSourceFor(chainId: number, chosen: string | undefined): LoanSource | undefined {
  if (chosen === undefined || chosen === '' || chosen === 'none') return undefined;
  const chain = lenderChainFor(chainId);
  if (chain === undefined) return undefined;
  return liveLoanSources({ chain }).find((source) => source.id === chosen || source.name === chosen);
}

/** Why a live lender balance is below the trade size, or undefined when it covers the amount. */
export function lenderCapacityRefusal(input: {
  name: string;
  symbol: string;
  held: bigint;
  amount: bigint;
}): string | undefined {
  if (input.held >= input.amount) return undefined;
  return `the chosen lender ${input.name} holds ${input.held} ${input.symbol}, below the ${input.amount} ${input.symbol} this trade needs`;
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
