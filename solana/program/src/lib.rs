//! Solana liquidator program interface skeleton.
//!
//! NOT COMPILED: this sandbox has no Rust/Solana/Anchor toolchain. NEEDS_CHENZO:
//! venue program addresses, Kamino's instruction account layout (S02 failed
//! HTTP 410) and the funding decision (marginfi flash loans are not CPI-callable)
//! must be confirmed before the CPI body can be written and tested.
use solana_program::{
    account_info::AccountInfo, entrypoint, entrypoint::ProgramResult, msg,
    program_error::ProgramError, pubkey::Pubkey,
};

entrypoint!(process_instruction);

/// Instructions the deployed program must support once the venue layout is known.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LiquidatorInstruction {
    Initialize { owner: Pubkey, executor: Pubkey, venue_program: Pubkey },
    SetVenueProgram { venue_program: Pubkey },
    Liquidate { amount: u64 },
    Withdraw { amount: u64 },
}

/// Fail closed: reject every instruction until venue accounts and instruction
/// data are verified from the venue IDL or source. Owner-only withdraw and the
/// executor role are part of the interface above, not yet implemented.
pub fn process_instruction(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    data: &[u8],
) -> ProgramResult {
    if accounts.is_empty() {
        return Err(ProgramError::NotEnoughAccountKeys);
    }
    if data.is_empty() {
        return Err(ProgramError::InvalidInstructionData);
    }
    msg!("aave-keeper solana liquidator: skeleton for {}", program_id);
    Err(ProgramError::InvalidInstructionData)
}
