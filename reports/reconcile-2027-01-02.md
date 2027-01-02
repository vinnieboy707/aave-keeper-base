# Daily reconciliation

- Report date: 2027-01-02 (Pacific)
- Generated: 2027-01-02 06:18 AM PST (2027-01-02T14:18:00Z)
- Result: NOT MATCHED (FAIL)
- Command: `npm run reconcile` (exit 1, Base only) plus `npm run audit:verify` (exit 0) plus full per-wallet reads on mainnet, Base and Arbitrum at pinned blocks.

## Checks

| Check | Result | Detail |
| --- | --- | --- |
| ledger | PASS | `state/ledger.jsonl` is absent; not opened yet. Expected custody balance is 0 for every wallet and asset. |
| audit chain | PASS | `logs/audit.jsonl`: 115 line(s), hash-linked, verified by `npm run audit:verify` exit 0 at 2027-01-02 06:17 AM PST. All 115 events are `refusal`; no send, payout, trade, money or fill event exists. Expected balance movement is 0. |
| fee_ledger | PASS | `public.fee_ledger` read at 2027-01-02 06:17 AM PST via Supabase PostgREST (`SUPABASE_URL`, key name `SUPABASE_SERVICE_PRIVATE`) returned HTTP 200, content-range `*/0`, 0 rows. Expected fee movement is 0. |
| reconcile ethereum | FAIL | 2 wallet gaps: ETH missing-from-books on owner and operator (total 0.005226121147801572 ETH). |
| reconcile base | FAIL | 2 wallet gaps: ETH missing-from-books on owner and operator (total 0.005199481689689478 ETH). |
| reconcile arbitrum | FAIL | 6 wallet gaps: ETH on owner and operator, WETH on owner, USD₮0 on owner, USDC on owner and operator. |

### `npm run reconcile` (Base) output

Ran at 2027-01-02 06:17:20 AM PST against `state/ledger.jsonl` at Base block 78545326 via `base-rpc.publicnode.com` (from `BASE_RPC_URL`):
- profit wallet (contract owner): `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`
- gas wallet (keeper signer): `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`
- tolerance: 10 bps of the chain balance, floor one millionth of a unit
- ETH: chain 0.004947156663854734, books 0
- Result: exit 1, 1 discrepancy: ETH (missing-from-books): the chain holds ETH the ledger has never recorded.

## Wallets checked

Every keeper wallet on every chain: the FlashLiquidator `owner()` (profit wallet) and `operator()` (gas wallet), read from each chain's contract at the pinned block.

| Chain | Chain ID | Contract | Block | Host | Read time (California) |
| --- | --- | --- | --- | --- | --- |
| Ethereum mainnet | 1 | 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa | 26765088 | ethereum-rpc.publicnode.com | 2027-01-02 06:17 AM PST |
| Base | 8453 | 0x112099031934f552A4e97c25E7F1746b02e89d91 | 78545457 | base-rpc.publicnode.com | 2027-01-02 06:17 AM PST |
| Arbitrum One | 42161 | 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa | 538968200 | arb1.arbitrum.io | 2027-01-02 06:17 AM PST |

- Owner (profit wallet) on all three chains: 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a
- Operator (gas wallet) on all three chains: 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f
- Wallet-chain pairs checked: 6 (2 wallets x 3 chains).

### On-chain balances read

Source for every row: `eth_getBalance` for ETH and Aave V3 Pool `getReservesList()` reserve `balanceOf` for tokens, at the pinned block on the host named above, read 2027-01-02 06:17 AM PST. Every reserve in each pool was read (Ethereum 69, Base 15, Arbitrum 21); zero balances are omitted. Failed reads: 0. Every balance below came from a live chain reply.

- Ethereum mainnet, block 26765088, ethereum-rpc.publicnode.com, 2027-01-02 06:17 AM PST:
  - owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a: ETH 0.000226121147801572; no non-zero reserve token balance.
  - operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f: ETH 0.005; no non-zero reserve token balance.
- Base, block 78545457, base-rpc.publicnode.com, 2027-01-02 06:17 AM PST:
  - owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a: ETH 0.000252325025834744; no non-zero reserve token balance.
  - operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f: ETH 0.004947156663854734; no non-zero reserve token balance.
- Arbitrum One, block 538968200, arb1.arbitrum.io, 2027-01-02 06:17 AM PST:
  - owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a: ETH 0.000085934331587949; WETH 0.000004023597770382; USD₮0 1.389052; USDC 1.673847.
  - operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f: ETH 0.006591062895006516; USDC 1.

## Gaps

Expected is 0 for every wallet and asset, from three sources read at 2027-01-02 06:17 AM PST: `state/ledger.jsonl` is absent (PASS, not opened yet), `logs/audit.jsonl` has 115 hash-linked `refusal` lines and no money-movement event (PASS), and `public.fee_ledger` has 0 rows (PASS, HTTP 200). Every non-zero on-chain balance is therefore unrecorded in the books: kind `missing-from-books`. Actual and gap size are the same because expected is 0.

| # | Chain | Wallet | Address | Asset | Expected | Actual | Gap size | Source | Read time (California) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | ethereum | owner (profit wallet) | 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a | ETH | 0 | 0.000226121147801572 | 0.000226121147801572 ETH | eth_getBalance at block 26765088 via ethereum-rpc.publicnode.com; expected from state/ledger.jsonl (absent), logs/audit.jsonl (no movements), public.fee_ledger (0 rows) | 2027-01-02 06:17 AM PST |
| 2 | ethereum | operator (gas wallet) | 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f | ETH | 0 | 0.005 | 0.005 ETH | eth_getBalance at block 26765088 via ethereum-rpc.publicnode.com; expected from state/ledger.jsonl (absent), logs/audit.jsonl (no movements), public.fee_ledger (0 rows) | 2027-01-02 06:17 AM PST |
| 3 | base | owner (profit wallet) | 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a | ETH | 0 | 0.000252325025834744 | 0.000252325025834744 ETH | eth_getBalance at block 78545457 via base-rpc.publicnode.com; expected from state/ledger.jsonl (absent), logs/audit.jsonl (no movements), public.fee_ledger (0 rows) | 2027-01-02 06:17 AM PST |
| 4 | base | operator (gas wallet) | 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f | ETH | 0 | 0.004947156663854734 | 0.004947156663854734 ETH | eth_getBalance at block 78545457 via base-rpc.publicnode.com (also reported by `npm run reconcile` at block 78545326); expected from state/ledger.jsonl (absent), logs/audit.jsonl (no movements), public.fee_ledger (0 rows) | 2027-01-02 06:17 AM PST |
| 5 | arbitrum | owner (profit wallet) | 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a | ETH | 0 | 0.000085934331587949 | 0.000085934331587949 ETH | eth_getBalance at block 538968200 via arb1.arbitrum.io; expected from state/ledger.jsonl (absent), logs/audit.jsonl (no movements), public.fee_ledger (0 rows) | 2027-01-02 06:17 AM PST |
| 6 | arbitrum | operator (gas wallet) | 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f | ETH | 0 | 0.006591062895006516 | 0.006591062895006516 ETH | eth_getBalance at block 538968200 via arb1.arbitrum.io; expected from state/ledger.jsonl (absent), logs/audit.jsonl (no movements), public.fee_ledger (0 rows) | 2027-01-02 06:17 AM PST |
| 7 | arbitrum | owner (profit wallet) | 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a | WETH | 0 | 0.000004023597770382 | 0.000004023597770382 WETH | Aave V3 Pool 0x794a61358D6845594F94dc1DB02A252b5b4814aD reserve balanceOf at block 538968200 via arb1.arbitrum.io; expected from state/ledger.jsonl (absent), logs/audit.jsonl (no movements), public.fee_ledger (0 rows) | 2027-01-02 06:17 AM PST |
| 8 | arbitrum | owner (profit wallet) | 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a | USD₮0 | 0 | 1.389052 | 1.389052 USD₮0 | Aave V3 Pool 0x794a61358D6845594F94dc1DB02A252b5b4814aD reserve balanceOf at block 538968200 via arb1.arbitrum.io; expected from state/ledger.jsonl (absent), logs/audit.jsonl (no movements), public.fee_ledger (0 rows) | 2027-01-02 06:17 AM PST |
| 9 | arbitrum | owner (profit wallet) | 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a | USDC | 0 | 1.673847 | 1.673847 USDC | Aave V3 Pool 0x794a61358D6845594F94dc1DB02A252b5b4814aD reserve balanceOf at block 538968200 via arb1.arbitrum.io; expected from state/ledger.jsonl (absent), logs/audit.jsonl (no movements), public.fee_ledger (0 rows) | 2027-01-02 06:17 AM PST |
| 10 | arbitrum | operator (gas wallet) | 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f | USDC | 0 | 1 | 1 USDC | Aave V3 Pool 0x794a61358D6845594F94dc1DB02A252b5b4814aD reserve balanceOf at block 538968200 via arb1.arbitrum.io; expected from state/ledger.jsonl (absent), logs/audit.jsonl (no movements), public.fee_ledger (0 rows) | 2027-01-02 06:17 AM PST |

## Summary

- Matched: NOT MATCHED. 10 gap lines across 6 wallet-chain pairs; every gap is `missing-from-books` because the ledger is absent and no audit-chain or fee-ledger movement is recorded.
- The books, audit chain and fee_ledger agree with each other (all show zero keeper movement); the chain holds pre-existing gas and token balances the books have never recorded.
- Balances are unchanged from the 2026-12-31 reconciliation at every wallet and asset; no movement happened in between.
- No read is FAILED. No money was signed, sent or moved. No secret was read, printed or changed.

Read-only: nothing was signed, sent or moved.
