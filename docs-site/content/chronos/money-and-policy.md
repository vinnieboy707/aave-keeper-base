## Only three places send

Sends happen only in the engine in LIVE mode (signed by your Google Cloud HSM key), and in `chronos deploy` and `chronos payout` (signed by your owner key after you type `YES`). Every other command is read-only. (Source: `ingest/chronos-console/docs/COMMANDS.md` at commit `9d41edd`, read 2026-12-25 22:06 PST.)

## Promotion to LIVE

The engine starts in SHADOW. It switches to LIVE only when your promotion rules hold and drops back to SHADOW on losses. In LIVE, the executor simulates the exact contract call again and sends it. (Source: `ingest/chronos-console/docs/ARCHITECTURE.md`, read 2026-12-25 22:06 PST.)

## How profit is counted

Profit is counted only from receipts of your own contract, net of gas actually paid. A quote, a simulation or an opportunity row is not profit. (Source: `README.md`, `ingest/chronos-console/docs/MONEY-POLICY.md`, read 2026-12-25 22:06 PST.)

## Costs and the floor

The engine counts pool fees, price impact, flash loan fee, gas and slippage. A route is refused below the profit floor or above an impact cap. (Source: `ingest/chronos-console/docs/MONEY-POLICY.md`, `lib/costbreak.cjs` reference in `docs/ARBITRAGE.md` of aave-keeper-base, read 2026-12-25 22:06 PST.)

## Money policy

The console's money policy covers real-money handling rules, profitability models and untapped money. The owner decides the open policy questions. No number in that file is invented: each comes from a source or is marked unmeasured. (Source: `ingest/chronos-console/docs/MONEY-POLICY.md`, read 2026-12-25 22:06 PST.)

## Payout

`chronos payout` moves your contract's confirmed profit: a T1 reserve goes to `TAX_RESERVE_VAULT`, and the rest goes to `PAYOUT_WALLET_ADDRESS`. It shows each transaction's cost and waits for you to type `YES`. (Source: `ingest/chronos-console/docs/COMMANDS.md`, `OPERATIONS.md`, read 2026-12-25 22:06 PST.)

## Rules

- Every send is approved by the owner or by the promotion rules the owner set.
- No deployment while the Arbitrum Security Program application is pending: the application says the contract is pre-launch and unaudited.
- A failing check is fixed, not skipped.

(Source: `README.md` at commit `9d41edd`, read 2026-12-25 22:06 PST.)
