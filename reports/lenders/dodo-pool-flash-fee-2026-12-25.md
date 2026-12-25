# Ready-to-send report: DODO pool flash-loan fee

DRAFT — NOT SENT. Needs Chenzo's yes before any send.

- To: DODO docs / team
- Side: lender
- Subject: DODO V1/V2 flashLoan (provider id 17): numeric preview fee formula and live getter confirmation
- Prepared: 2026-12-25 PT

## What we observed

The DODO flash-loan page states the pool's preview transaction fee is the flash-loan fee and that the pool checks after the callback whether it is losing money, reverting the transaction if it is. The page states no numeric basis points and no getter name. Our canon read the page at 2026-12-24 05:06:54 PST:

- https://docs.dodoex.io/en/developer/contracts/dodo-v1-v2/guides/flash-loan

The repository's universal contract (`FlashLiquidator`, provider id 17 `PROVIDER_DODO`) calls `flashLoan(baseAmount, quoteAmount, assetTo, data)`, receives `DVMFlashLoanCall` / `DPPFlashLoanCall` / `DSPFlashLoanCall`, and repays the borrowed amount by transfer with a zero fee passed. A non-zero preview fee would make the pool's value check fail and revert.

## Why auto-healing stopped

The vendor page gives no numeric fee and no live getter. The repository marks the fee NOT STATED / UNKNOWN (never zero as a vendor fact) and raises a lender-side draft for Chenzo.

## What we ask

1. Please state the exact preview-fee formula in basis points and the live on-chain getter or storage field a borrower can call before `flashLoan`.
2. Please confirm whether the repayment must include that preview fee, and point us to the canonical page URL so the repository canon can cite it with a read time.

## Record

- Repository: vinnieboy707/aave-keeper-base
- Evidence line: PAST AUTO-HEAL: dodo-pool-flash-fee code=death_loop rule=matrix_gap side=lender — vendor page states no numeric preview fee; contract passes fee 0 and repays borrowed amount by transfer; no live preview-fee read
- Recorded at: 2026-12-25 PT
- No transaction was sent and no funds moved.
