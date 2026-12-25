# Ready-to-send report: Euler V2 EVault flash-loan fee

DRAFT — NOT SENT. Needs Chenzo's yes before any send.

- To: Euler docs / team
- Side: lender
- Subject: Euler V2 EVault flashLoan (provider id 6): fee formula, hook fee and live getter confirmation
- Prepared: 2026-12-25 PT

## What we observed

The Euler V2 "Interacting with vaults" page states that the vault calls `onFlashLoan(bytes)` on the caller, requires the vault's asset balance to be restored before the callback completes, and that a configured hook can impose additional policy or fees. It does not state a numeric flash-loan fee. Our canon read the page at 2026-12-24 05:06:46 PST:

- https://docs.euler.finance/build/evk/interacting-with-vaults/

The repository's universal contract (`FlashLiquidator`, provider id 6 `PROVIDER_EULER`) borrows with `flashLoan(amount, data)` after the vault is active, receives `onFlashLoan(bytes)`, and restores the vault balance by transfer of exactly the borrowed amount. A non-zero hook fee would fail the vault's own balance check and revert the transaction.

## Why auto-healing stopped

The vendor page gives no numeric fee and no getter name. The repository marks the fee NOT STATED / UNKNOWN (never zero as a vendor fact) and raises a lender-side draft for Chenzo.

## What we ask

1. Please confirm the exact flash-loan fee formula (including any hook fee or vault-specific fee) and the live on-chain getter or storage field that returns it.
2. Please state whether a receiver must add a fee to the restored balance, and point us to the canonical page URL so the repository canon can cite it with a read time.

## Record

- Repository: vinnieboy707/aave-keeper-base
- Evidence line: PAST AUTO-HEAL: euler-v2-flash-fee code=death_loop rule=matrix_gap side=lender — vendor page states no numeric fee; hook can add a fee; contract restores borrowed amount by transfer; no live hook-fee read
- Recorded at: 2026-12-25 PT
- No transaction was sent and no funds moved.
