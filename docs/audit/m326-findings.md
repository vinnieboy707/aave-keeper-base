# m326 findings and applied changes

Each finding cites an entry in docs/CITED.md.

## Findings applied

1. Ethereum mainnet live contract is the old 7,678-byte source; universal contract is planned, not deployed [C1][C6][C18].
2. Base v4 contract is history, not the live keeper path; no Base send has happened [C1][C7][C18].
3. Arbitrum flashLiquidator is a zero placeholder; old RouteExecutor is not on the send path [C1][C8].
4. Solana has no Aave market and no program; scan needs SOL_RPC [C1][C9].
5. Operator signer mismatch keeps readiness at 35/40 [C16][C17].
6. Close-approach alerts go to Chenzo only, never the executor [C3][C4].
7. Webhook receiver must route money and executor failures to the executor agent [C4][C11][C12].
8. Active listening must cover every chain block and log watcher, webhook receiver, queue poller and health watch [C13][C14][C15].
9. Profit floor stays at the zero line; on-chain minProfitBps stays separate [C15].
10. Arbitrum default RPC host refused live reads; use a working host [C1].

## Marked OPEN (needs Chenzo)

1. Load operator key for 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f on the phone [C16][C17].
2. Approve universal deploy on Base and Arbitrum [C18][C19].
3. Confirm Arbitrum Morpho and V4 PoolManager candidates [C8].
4. Set SOL_RPC for the Solana read-only scan [C9].
5. Owner action for minProfitBps 1 on Ethereum mainnet [C6][C15].
6. Decide steady profit target in dollars per week [C2].
