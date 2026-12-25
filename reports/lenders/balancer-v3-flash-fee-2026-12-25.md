# Ready-to-send report: Balancer V3 flash-loan fee

DRAFT — NOT SENT. Needs Chenzo's yes before any send.

- To: Balancer docs / team
- Side: lender
- Subject: Balancer V3 Vault flash loans (provider id 13): fee formula and live getter confirmation
- Prepared: 2026-12-25 PT

## What we observed

The Balancer V3 flash-loans page describes the `unlock` callback and says the borrowed amount must be returned before the transaction ends; it states no numeric flash-loan fee. Our canon read the page at 2026-12-24 05:06:44 PST:

- https://docs.balancer.fi/concepts/vault/flash-loans.html

The repository's universal contract (`FlashLiquidator`, provider id 13 `PROVIDER_BALANCER_V3`) borrows inside `unlock`, receives `onBalancerV3FlashLoan(bytes)`, sends the amount to the Vault with `sendTo`, runs the route, repays by transfer and calls `settle` with the borrowed amount. It assumes a zero fee.

## Why auto-healing stopped

The vendor page does not state a numeric fee or a getter. The repository marks the fee NOT STATED / UNKNOWN (never zero as a vendor fact) and raises a lender-side draft for Chenzo.

## What we ask

1. Please confirm whether Balancer V3 flash loans charge a fee today, and if so the exact formula and the live on-chain getter or storage field that returns it.
2. Please confirm whether the repayment is the exact borrowed amount via transfer plus `settle`, and point us to the canonical page URL so the repository canon can cite it with a read time.

## Record

- Repository: vinnieboy707/aave-keeper-base
- Evidence line: PAST AUTO-HEAL: balancer-v3-flash-fee code=death_loop rule=matrix_gap side=lender — vendor page states no numeric fee; contract transfers then settles borrowed amount; no live fee read
- Recorded at: 2026-12-25 PT
- No transaction was sent and no funds moved.
