# Solana liquidator build and same-transaction repayment proof (m352)

Status: **HELD OPEN**. The interface skeleton exists, nothing is compiled, signed
or deployed. Every missing venue/program address is recorded as `null` with
`NEEDS_CHENZO_CONFIRMED_VENUE_PROGRAM_ADDRESS`; no address was invented.

## What exists now

| Part | File | State |
| --- | --- | --- |
| Venue and same-transaction config | `config/solana/liquidation.json` | Written; Kamino, marginfi and Save with source and PT read time; all program IDs `null` |
| TypeScript interfaces and proof model | `src/solana-liquidation.ts` | Written; no key, no signing, no send |
| Interface tests | `tests/solana-liquidation.test.ts` | Written; readiness blockers and same-transaction repayment refusals |
| Program interface skeleton | `solana/program/src/lib.rs`, `solana/program/Cargo.toml` | Written; **not compiled** (no Rust/Solana/Anchor in this sandbox) |
| EVM same-transaction proof | `contracts/test/UniversalLiquidation.t.sol` | Aave and Balancer mocks require repayment before the flash call returns; an unpaid loan cannot settle |

## Same-transaction repayment proof

The Solana runtime executes all instructions of one transaction atomically: if
any instruction fails, every instruction in that transaction reverts. The model
in `src/solana-liquidation.ts` places `flashBorrow` at index 0, the venue
`liquidate` CPI at index 1 and `flashRepay` at index 2 in **one** transaction.
It refuses the plan when `sameTransaction` is false, when `repayAmount` is below
principal plus fee, when the lender is not CPI-callable (marginfi), or when the
venue account layout is unverified. `assertSameTransactionRepayment` re-checks
the order and amounts, so a repayment placed before the borrow or after the
transaction boundary is rejected.

## What still needs Chenzo or a live read

| Item | Why it is open | Needed from Chenzo |
| --- | --- | --- |
| Kamino program address | Not present in repo; not guessed | Confirmed program address |
| Kamino instruction account layout | S02 instruction reference returned HTTP 410 FAILED (read 2026-12-24 05:06:56 PST) | Confirmed IDL/account list or a live read |
| marginfi program address and funding | Flash loans are 0 fee but not CPI-callable; must be first and last, one per transaction | Program address and funding decision |
| Save program address and instruction | Docs read (2026-12-24 05:06:59 PST) state the bonus but not the instruction layout | Program address and layout |
| Liquidator program address and deploy wallet | No keypair or funded wallet exists; program is not built | Program keypair/deploy wallet and deploy yes |
| Rust/Solana/Anchor toolchain | Not present in this sandbox | Build image (no key needed) |
| Rent-exempt deposit, priority fee, audit cost | Byte size and fresh fee read do not exist; UNKNOWN is kept | Values read at deploy time |

## Build steps once the missing inputs exist

```sh
# 1. Build image with Rust, Solana CLI and Anchor (or cargo-build-sbf)
rustup target add sbf-solana-solana
cargo build-sbf --manifest-path solana/program/Cargo.toml --sbf-out-dir solana/program/target/deploy

# 2. Unit and local-validator tests (no deploy, no key)
cargo test --manifest-path solana/program/Cargo.toml
solana-test-validator --reset

# 3. Read the rent-exempt minimum and fresh fees before any deploy proposal
solana rent <program-bytes>
solana fees

# 4. ONLY after Chenzo's yes and a funded wallet: deploy the program
solana program deploy solana/program/target/deploy/aave_keeper_solana_liquidator.so --program-id <confirmed-program-keypair>
```

Commands 1-3 are prepare/build steps and sign nothing. Command 4 is listed for
the future deploy and was **not** run. No key value is read or printed.

## Sources (read 2026-12-24 05:06:56-05:07:00 PST)

- Kamino liquidation engine: <https://docs.kamino.com/build/developers/borrow/liquidations/liquidation-engine> (05:06:56 PST)
- Kamino curator liquidations: <https://docs.kamino.com/curators/markets/liquidations> (05:06:57 PST)
- marginfi liquidation: <https://docs.marginfi.com/protocol-overview/liquidation> (05:06:58 PST)
- marginfi flash loans: <https://docs.marginfi.com/guides/flashloans> (05:06:58 PST)
- Save liquidators: <https://docs.save.finance/developers/liquidators> (05:06:59 PST)
- Save flash loans: <https://docs.save.finance/developers/flash-loans> (05:06:59 PST)
- Solana fee/base constants: `docs/solana/README.md` (2026-12-22 02:30-02:35 PST)
