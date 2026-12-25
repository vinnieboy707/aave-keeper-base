/**
 * Solana liquidation interfaces, readiness blockers and the same-transaction
 * repayment proof. These tests are prepare-only: no key, no wallet and no
 * transaction are used.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  assertSameTransactionRepayment,
  buildSameTransactionLiquidationPlan,
  solanaLiquidationReadiness,
  type SameTransactionInput,
  type SameTransactionPlan,
  type SameTransactionPlanResult,
  type SolanaLiquidationConfig,
} from '../src/solana-liquidation.js';
import { describeSolanaLiquidationRefusal } from '../src/solana.js';

const ROOT = process.cwd();
const CONFIG_PATH = join(ROOT, 'config', 'solana', 'liquidation.json');
const config = JSON.parse(readFileSync(CONFIG_PATH, 'utf8')) as SolanaLiquidationConfig;

function baseInput(overrides: Partial<SameTransactionInput> = {}): SameTransactionInput {
  return {
    venueId: 'kamino',
    lenderProgramId: 'TEST_LENDER_PROGRAM',
    venueProgramId: 'TEST_VENUE_PROGRAM',
    borrowAmount: 1_000_000n,
    flashFee: 500n,
    repayAmount: 1_000_500n,
    flashLoanCpiCallable: true,
    sameTransaction: true,
    accountLayoutVerified: true,
    ...overrides,
  };
}

describe('Solana liquidation config and readiness', () => {
  it('lists Kamino, marginfi and Save with null program IDs and no invented address', () => {
    assert.equal(config.schema, 'non-evm-liquidation-config/1');
    assert.equal(config.chain, 'solana');
    assert.equal(config.sameTransactionRepayment.required, true);
    assert.deepEqual(config.venues.map((venue) => venue.id), ['kamino', 'marginfi', 'save']);
    for (const venue of config.venues) {
      assert.equal(venue.programId, null, `${venue.id} program ID must stay null until Chenzo confirms it`);
      assert.equal(venue.programIdStatus, 'NEEDS_CHENZO_CONFIRMED_VENUE_PROGRAM_ADDRESS');
      assert.match(venue.source, /^https:\/\//);
      assert.match(venue.readAtLosAngeles, /^2026-12-24 /);
    }
    assert.equal(config.program.programId, null);
    assert.equal(config.program.status, 'INTERFACE_SKELETON_NOT_COMPILED');
    assert.ok(config.program.needs.some((need) => need.includes('NEEDS_CHENZO')));
    assert.ok(config.sources.length >= 6);
    for (const source of config.sources) {
      assert.match(source.url, /^https:\/\//);
      assert.match(source.readAtLosAngeles, /^2026-12-24 /);
      assert.ok(source.claim.trim().length > 0);
    }
  });

  it('reports HELD_OPEN with one Chenzo blocker per missing venue/program address', () => {
    const readyToolchain = { rust: true, solana: true, anchor: true };
    const result = solanaLiquidationReadiness(config, readyToolchain);
    assert.equal(result.status, 'HELD_OPEN');
    const missingVenues = result.blockers.filter((blocker) => blocker.code === 'venue_program_address');
    assert.equal(missingVenues.length, 3);
    for (const blocker of missingVenues) {
      assert.equal(blocker.need, 'chenzo');
      assert.match(blocker.reason, /needs Chenzo/);
    }
    assert.ok(result.blockers.some((blocker) => blocker.code === 'liquidator_program_id' && blocker.need === 'chenzo'));
    assert.ok(result.blockers.some((blocker) => blocker.code === 'venue_account_layout' && blocker.venue === 'kamino'));
    assert.ok(
      result.blockers.some((blocker) => blocker.code === 'flash_loan_not_cpi_callable' && blocker.venue === 'marginfi'),
    );
    assert.equal(result.blockers.some((blocker) => blocker.code === 'toolchain'), false);

    const withoutToolchain = solanaLiquidationReadiness(config);
    assert.ok(withoutToolchain.blockers.some((blocker) => blocker.code === 'toolchain' && blocker.need === 'build'));
  });
});

describe('Solana same-transaction repayment proof', () => {
  it('orders flashBorrow, liquidate and flashRepay in one transaction and covers principal plus fee', () => {
    const result = buildSameTransactionLiquidationPlan(baseInput());
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    assert.equal(result.status, 'PLANNED');
    assert.equal(result.sameTransaction, true);
    assert.equal(result.atomic, true);
    assert.equal(result.borrowIndex, 0);
    assert.ok(result.repayIndex > result.borrowIndex);
    assert.deepEqual(result.instructions.map((instruction) => instruction.name), ['flashBorrow', 'liquidate', 'flashRepay']);
    assert.equal(result.instructions[result.borrowIndex]?.name, 'flashBorrow');
    assert.equal(result.instructions[result.repayIndex]?.name, 'flashRepay');
    assert.equal(result.instructions[1]?.programId, 'TEST_VENUE_PROGRAM');
    assert.equal(result.repayAmount, '1000500');
    assert.match(result.proof, /One Solana transaction/);
    assert.doesNotThrow(() => assertSameTransactionRepayment(result));
  });

  it('refuses a separate transaction, a shortfall, a non-CPI lender and unverified layout', () => {
    const separate = buildSameTransactionLiquidationPlan(baseInput({ sameTransaction: false }));
    assert.equal(separate.ok, false);
    if (!separate.ok) assert.equal(separate.code, 'different_transaction');

    const shortfall = buildSameTransactionLiquidationPlan(baseInput({ repayAmount: 1_000_499n }));
    assert.equal(shortfall.ok, false);
    if (!shortfall.ok) assert.equal(shortfall.code, 'repay_shortfall');

    const marginfi = buildSameTransactionLiquidationPlan(baseInput({ venueId: 'marginfi', flashLoanCpiCallable: false }));
    assert.equal(marginfi.ok, false);
    if (!marginfi.ok) assert.equal(marginfi.code, 'flash_loan_not_cpi_callable');

    const unverified = buildSameTransactionLiquidationPlan(baseInput({ accountLayoutVerified: false }));
    assert.equal(unverified.ok, false);
    if (!unverified.ok) assert.equal(unverified.code, 'account_layout_unverified');

    const noProgram = buildSameTransactionLiquidationPlan(baseInput({ lenderProgramId: '' }));
    assert.equal(noProgram.ok, false);
    if (!noProgram.ok) assert.equal(noProgram.code, 'missing_program_id');

    const zero = buildSameTransactionLiquidationPlan(baseInput({ borrowAmount: 0n, repayAmount: 500n }));
    assert.equal(zero.ok, false);
    if (!zero.ok) assert.equal(zero.code, 'bad_amount');
  });

  it('rejects a malformed plan whose repay index is not after the borrow', () => {
    const result: SameTransactionPlanResult = buildSameTransactionLiquidationPlan(baseInput());
    assert.equal(result.ok, true);
    if (!result.ok) return;
    const badIndex: SameTransactionPlan = { ...result, repayIndex: 0 };
    assert.throws(() => assertSameTransactionRepayment(badIndex), /flashRepay must come after flashBorrow/);
    const badInstruction: SameTransactionPlan = {
      ...result,
      instructions: [result.instructions[0]!, result.instructions[1]!, { ...result.instructions[2]!, name: 'liquidate' }],
    };
    assert.throws(() => assertSameTransactionRepayment(badInstruction), /repayIndex does not point to flashRepay/);
  });
});

describe('Solana skeleton and build steps', () => {
  it('maps every refusal code to a human reason without signing or sending', () => {
    for (const code of [
      'venue_program_address',
      'venue_account_layout',
      'flash_loan_not_cpi_callable',
      'liquidator_program_id',
      'toolchain',
      'missing_program_id',
      'different_transaction',
      'account_layout_unverified',
      'repay_shortfall',
      'bad_amount',
    ]) {
      assert.ok(describeSolanaLiquidationRefusal(code).length > 0, code);
    }
    assert.equal(describeSolanaLiquidationRefusal('other_code'), 'unknown Solana liquidation refusal');
  });

  it('writes the interface skeleton fail-closed and the build steps without signing or sending', () => {
    const lib = join(ROOT, 'solana', 'program', 'src', 'lib.rs');
    const cargo = join(ROOT, 'solana', 'program', 'Cargo.toml');
    const buildDoc = join(ROOT, 'docs', 'solana', 'BUILD.md');
    assert.equal(existsSync(lib), true);
    assert.equal(existsSync(cargo), true);
    assert.equal(existsSync(buildDoc), true);
    const source = readFileSync(lib, 'utf8');
    assert.match(source, /entrypoint!\(process_instruction\)/);
    assert.match(source, /Initialize \{ owner: Pubkey, executor: Pubkey, venue_program: Pubkey \}/);
    assert.match(source, /Withdraw \{ amount: u64 \}/);
    assert.match(source, /Err\(ProgramError::InvalidInstructionData\)/);
    assert.match(source, /NOT COMPILED/);
    assert.match(source, /NEEDS_CHENZO/);
    assert.equal(source.includes('sign_transaction'), false);
    assert.equal(source.includes('send_transaction'), false);
    const manifest = readFileSync(cargo, 'utf8');
    assert.match(manifest, /solana-program/);
    const doc = readFileSync(buildDoc, 'utf8');
    assert.match(doc, /cargo build-sbf/);
    assert.match(doc, /solana program deploy/);
    assert.match(doc, /NEEDS_CHENZO/);
    assert.match(doc, /Same-transaction repayment proof/);
  });
});
