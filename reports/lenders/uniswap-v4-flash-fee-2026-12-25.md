# Ready-to-send report: Uniswap V4 flash-accounting fee

DRAFT — NOT SENT. Needs Chenzo's yes before any send.

- To: Uniswap docs / team
- Side: lender
- Subject: Uniswap V4 PoolManager flash accounting (provider id 14): separate flash-loan fee and live getter confirmation
- Prepared: 2026-12-25 PT

## What we observed

The Uniswap V4 flash-accounting page requires every currency delta to resolve to zero before `unlock` returns and describes the callback shape `unlockCallback(bytes)`; it states no separate flash-loan fee. Our canon read the page at 2026-12-24 05:06:50 PST:

- https://developers.uniswap.org/docs/protocols/v4/concepts/flash-accounting

The repository's universal contract (`FlashLiquidator`, provider id 14 `PROVIDER_UNISWAP_V4`) borrows with `unlock`, receives `unlockCallback(bytes)`, takes tokens, swaps, and calls `sync`, transfer and `settle` until every delta is zero. It treats the loan fee as zero and prices only the pool swap fee from the pool key.

## Why auto-healing stopped

The vendor page states no numeric flash-loan fee or getter. The repository marks the flash fee NOT STATED / UNKNOWN (the swap leg pays the pool's own LP fee) and raises a venue-side draft for Chenzo.

## What we ask

1. Please confirm that Uniswap V4 PoolManager flash accounting has no separate flash-loan fee beyond pool swap fees, or state the exact formula and live on-chain getter.
2. Please state any cap, receiver restriction or pool-key rule that applies to borrowing and settling within `unlock`, and point us to the canonical page URL so the repository canon can cite it with a read time.

## Record

- Repository: vinnieboy707/aave-keeper-base
- Evidence line: PAST AUTO-HEAL: uniswap-v4-flash-fee code=death_loop rule=matrix_gap side=venue — vendor page states no separate flash fee; contract settles deltas to zero with sync/transfer/settle; no live fee getter
- Recorded at: 2026-12-25 PT
- No transaction was sent and no funds moved.
