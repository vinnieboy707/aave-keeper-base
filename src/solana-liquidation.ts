// PURPOSE: Solana liquidation interfaces and the same-transaction repayment proof model.
/**
 * Solana liquidation interfaces and the same-transaction repayment proof model.
 *
 * This module is prepare-only: it holds no key, builds no signed transaction
 * and sends nothing. Venue program addresses, the Kamino account layout and
 * the funding choice are still open and are reported as blockers instead of
 * being guessed. Sources and California read times live in
 * config/solana/liquidation.json and docs/solana/BUILD.md.
 */
export type SolanaVenueId = 'kamino' | 'marginfi' | 'save';

export interface SolanaProgramIdConfirmation {
  method: string;
  sourceUrl?: string;
  quote?: string;
  host?: string;
  rpcMethod?: string;
  address?: string;
  slot?: number;
  executable?: boolean;
  owner?: string;
  lamports?: number;
  space?: number;
  data?: string;
  readAtPt: string;
}

export interface SolanaProgramIdEvidence {
  address: string;
  status: string;
  confirmations: SolanaProgramIdConfirmation[];
}

export interface SolanaVenueConfig {
  id: SolanaVenueId | string;
  name: string;
  bonus: string;
  permissionless: boolean;
  flashLoanCpi: string;
  instruction: string;
  /** Null means the address is not confirmed in this repository. Never invented. */
  programId: string | null;
  programIdStatus: string;
  /** Official docs/GitHub and an executable Solana RPC account read that confirm programId. */
  programIdEvidence?: SolanaProgramIdEvidence;
  accountLayoutStatus: string;
  source: string;
  readAtLosAngeles: string;
}

export interface SolanaLiquidationConfig {
  schema: string;
  chain: string;
  sameTransactionRepayment: {
    required: boolean;
    rule: string;
    source: string;
    readAtLosAngeles: string;
  };
  venues: SolanaVenueConfig[];
  program: {
    name: string;
    source: string;
    programId: string | null;
    status: string;
    needs: string[];
  };
  readAtLosAngeles: string;
  sources: Array<{ url: string; readAtLosAngeles: string; claim: string }>;
}

export interface SolanaToolchain {
  rust: boolean;
  solana: boolean;
  anchor: boolean;
}

export type SolanaBlockerNeed = 'chenzo' | 'live-fact' | 'decision' | 'build';

export interface SolanaLiquidationBlocker {
  code: string;
  venue?: string;
  need: SolanaBlockerNeed;
  reason: string;
}

export interface SolanaLiquidationReadiness {
  status: 'READY' | 'HELD_OPEN';
  blockers: SolanaLiquidationBlocker[];
}

/**
 * Lists every reason the Solana liquidator cannot be called ready. A missing
 * venue or program address is named as needing Chenzo; it is never replaced
 * with a zero address or a guess.
 */
/** True only when programId has at least two different confirming methods, one an executable Solana RPC account read. */
export function hasConfirmedProgramId(venue: SolanaVenueConfig): boolean {
  if (venue.programId === null || venue.programId.trim() === '') return false;
  const evidence = venue.programIdEvidence;
  if (evidence === undefined || evidence.status !== 'CONFIRMED' || evidence.address !== venue.programId) return false;
  if (!Array.isArray(evidence.confirmations)) return false;
  const methods = new Set(evidence.confirmations.map((confirmation) => confirmation.method));
  const rpc = evidence.confirmations.find(
    (confirmation) =>
      confirmation.method === 'solana-rpc' &&
      confirmation.address === venue.programId &&
      confirmation.executable === true &&
      typeof confirmation.host === 'string' &&
      confirmation.host.length > 0 &&
      typeof confirmation.data === 'string' &&
      confirmation.data.length > 0 &&
      typeof confirmation.readAtPt === 'string' &&
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(confirmation.readAtPt),
  );
  const documented = evidence.confirmations.some(
    (confirmation) =>
      (confirmation.method === 'official-docs' || confirmation.method === 'official-github') &&
      typeof confirmation.sourceUrl === 'string' &&
      confirmation.sourceUrl.startsWith('https://') &&
      typeof confirmation.quote === 'string' &&
      confirmation.quote.includes(venue.programId ?? '') &&
      typeof confirmation.readAtPt === 'string' &&
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(confirmation.readAtPt),
  );
  return methods.size >= 2 && rpc !== undefined && documented;
}

/**
 * Lists every reason the Solana liquidator cannot be called ready. A missing
 * venue or program address is named as needing Chenzo; it is never replaced
 * with a zero address or a guess. A non-null program address without two
 * different confirming methods, one an executable Solana RPC read, stays open.
 */
export function solanaLiquidationReadiness(
  config: SolanaLiquidationConfig,
  toolchain: SolanaToolchain = { rust: false, solana: false, anchor: false },
): SolanaLiquidationReadiness {
  const blockers: SolanaLiquidationBlocker[] = [];
  for (const venue of config.venues) {
    if (venue.programId === null || venue.programId.trim() === '') {
      blockers.push({
        code: 'venue_program_address',
        venue: venue.id,
        need: 'chenzo',
        reason: `${venue.name}: venue program address is not confirmed; needs Chenzo to confirm the venue/program address`,
      });
    } else if (!hasConfirmedProgramId(venue)) {
      blockers.push({
        code: 'venue_program_address_unconfirmed',
        venue: venue.id,
        need: 'live-fact',
        reason: `${venue.name}: program address ${venue.programId} has no confirming official source and executable Solana RPC account read`,
      });
    }
    if (venue.accountLayoutStatus.startsWith('UNVERIFIED')) {
      blockers.push({
        code: 'venue_account_layout',
        venue: venue.id,
        need: 'live-fact',
        reason: `${venue.name}: instruction account layout is unverified (${venue.accountLayoutStatus})`,
      });
    }
    if (venue.flashLoanCpi.startsWith('NOT CPI-CALLABLE')) {
      blockers.push({
        code: 'flash_loan_not_cpi_callable',
        venue: venue.id,
        need: 'decision',
        reason: `${venue.name}: ${venue.flashLoanCpi}; needs a funding decision (working capital or another CPI-callable lender)`,
      });
    }
  }
  if (config.program.programId === null || config.program.programId.trim() === '') {
    blockers.push({
      code: 'liquidator_program_id',
      need: 'chenzo',
      reason: 'Solana liquidator program address, program keypair and funded deploy wallet do not exist; need Chenzo',
    });
  }
  if (!toolchain.rust || !toolchain.solana || !toolchain.anchor) {
    blockers.push({
      code: 'toolchain',
      need: 'build',
      reason: 'Rust/Solana/Anchor toolchain is absent in this build sandbox; build and test on a Solana build image',
    });
  }
  return { status: blockers.length === 0 ? 'READY' : 'HELD_OPEN', blockers };
}

export interface SameTransactionInput {
  venueId: string;
  lenderProgramId: string;
  venueProgramId: string;
  borrowAmount: bigint;
  flashFee: bigint;
  repayAmount: bigint;
  /** marginfi flash loans are not CPI-callable, so its adapter must pass false. */
  flashLoanCpiCallable: boolean;
  /** Must be true: all instructions must live in one Solana transaction. */
  sameTransaction: boolean;
  /** False while the venue instruction account layout is still unverified. */
  accountLayoutVerified: boolean;
}

export interface AtomicInstruction {
  name: 'flashBorrow' | 'liquidate' | 'flashRepay';
  programId: string;
  venueId?: string;
}

export interface SameTransactionPlan {
  ok: true;
  status: 'PLANNED';
  venueId: string;
  atomic: true;
  sameTransaction: true;
  borrowIndex: 0;
  repayIndex: number;
  instructions: AtomicInstruction[];
  borrowAmount: string;
  flashFee: string;
  repayAmount: string;
  proof: string;
}

export type SameTransactionFailureCode =
  | 'missing_program_id'
  | 'different_transaction'
  | 'flash_loan_not_cpi_callable'
  | 'account_layout_unverified'
  | 'repay_shortfall'
  | 'bad_amount';

export interface SameTransactionFailure {
  ok: false;
  code: SameTransactionFailureCode;
  reason: string;
}

export type SameTransactionPlanResult = SameTransactionPlan | SameTransactionFailure;

function hasProgramId(value: string): boolean {
  return value.trim().length > 0 && !/\s/.test(value);
}

/**
 * Builds the ordered instruction plan and proves repayment is in the same
 * transaction: flashBorrow at index 0, venue liquidate at index 1 and
 * flashRepay at index 2. The repay covers principal plus fee, and
 * `assertSameTransactionRepayment` rejects any plan with repay not after
 * borrow or outside one transaction.
 */
export function buildSameTransactionLiquidationPlan(input: SameTransactionInput): SameTransactionPlanResult {
  if (!hasProgramId(input.lenderProgramId) || !hasProgramId(input.venueProgramId)) {
    return { ok: false, code: 'missing_program_id', reason: 'lender and venue program IDs must be non-empty without spaces' };
  }
  if (!input.sameTransaction) {
    return { ok: false, code: 'different_transaction', reason: 'borrow and repay must be in the same Solana transaction' };
  }
  if (!input.flashLoanCpiCallable) {
    return { ok: false, code: 'flash_loan_not_cpi_callable', reason: 'this lender cannot be called by CPI from the liquidator program' };
  }
  if (!input.accountLayoutVerified) {
    return { ok: false, code: 'account_layout_unverified', reason: 'venue instruction account layout is not verified' };
  }
  if (input.borrowAmount <= 0n) {
    return { ok: false, code: 'bad_amount', reason: 'borrowAmount must be positive' };
  }
  if (input.flashFee < 0n) {
    return { ok: false, code: 'bad_amount', reason: 'flashFee must not be negative' };
  }
  if (input.repayAmount < input.borrowAmount + input.flashFee) {
    return { ok: false, code: 'repay_shortfall', reason: 'repayAmount must cover borrowAmount plus flashFee' };
  }
  const instructions: AtomicInstruction[] = [
    { name: 'flashBorrow', programId: input.lenderProgramId },
    { name: 'liquidate', programId: input.venueProgramId, venueId: input.venueId },
    { name: 'flashRepay', programId: input.lenderProgramId },
  ];
  const plan: SameTransactionPlan = {
    ok: true,
    status: 'PLANNED',
    venueId: input.venueId,
    atomic: true,
    sameTransaction: true,
    borrowIndex: 0,
    repayIndex: 2,
    instructions,
    borrowAmount: input.borrowAmount.toString(),
    flashFee: input.flashFee.toString(),
    repayAmount: input.repayAmount.toString(),
    proof:
      'One Solana transaction: instructions at index 0 (flashBorrow), 1 (venue liquidate) and 2 (flashRepay) commit together or revert together; a failed flashRepay reverts the borrow.',
  };
  assertSameTransactionRepayment(plan);
  return plan;
}

/** Rejects a plan whose repayment is not ordered after the borrow in one transaction. */
export function assertSameTransactionRepayment(plan: SameTransactionPlan): void {
  if (!plan.sameTransaction || !plan.atomic) {
    throw new Error('repayment plan must be one atomic Solana transaction');
  }
  if (plan.borrowIndex < 0 || plan.repayIndex <= plan.borrowIndex) {
    throw new Error('flashRepay must come after flashBorrow in the same transaction');
  }
  if (plan.instructions[plan.borrowIndex]?.name !== 'flashBorrow') {
    throw new Error('borrowIndex does not point to flashBorrow');
  }
  if (plan.instructions[plan.repayIndex]?.name !== 'flashRepay') {
    throw new Error('repayIndex does not point to flashRepay');
  }
  if (BigInt(plan.repayAmount) < BigInt(plan.borrowAmount) + BigInt(plan.flashFee)) {
    throw new Error('flashRepay does not cover principal plus fee');
  }
}
