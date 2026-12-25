# Ready-to-send report: Morpho Blue flash-loan fee

DRAFT — NOT SENT. Needs Chenzo's yes before any send.

- To: Morpho docs / team
- Side: lender
- Subject: Morpho Blue flashLoan (provider id 3): fee formula and live getter confirmation
- Prepared: 2026-12-25 PT

## What we observed

The Morpho Blue flash-loan page states that the borrower must approve Morpho to pull back the borrowed amount, and it does not state a numeric flash-loan fee. Our canon read the page at 2026-12-24 05:06:44 PST:

- https://docs.morpho.org/learn/concepts/flashloans/

The repository's universal contract (`FlashLiquidator`, provider id 3 `PROVIDER_MORPHO`) requests `flashLoan(token, assets, data)`, receives `onMorphoFlashLoan(uint256 assets, bytes calldata data)`, approves Morpho for exactly `assets` and revokes the allowance after the loan. It assumes a zero fee because the callback carries no fee argument. If Morpho ever charges a fee, that repayment would underpay and the callback would revert.

## Why auto-healing stopped

The vendor documentation does not state a numeric fee, so the repository cannot price provider id 3 from a vendor requirement. It is marked NOT STATED / UNKNOWN, never zero as a vendor fact, and a lender-side draft is raised for Chenzo.

## What we ask

1. Please confirm whether Morpho Blue `flashLoan` charges a fee today, and if so the exact formula in basis points and the live on-chain getter or storage field that returns it.
2. Please state the repayment mechanism, callback signature, receiver restriction and cap, and point us to the canonical page URL so the repository canon can cite it with a read time.

## Record

- Repository: vinnieboy707/aave-keeper-base
- Evidence line: PAST AUTO-HEAL: morpho-blue-flash-fee code=death_loop rule=matrix_gap side=lender — vendor page states no numeric fee; handled by approval pull of assets; no live fee read
- Recorded at: 2026-12-25 PT
- No transaction was sent and no funds moved.
