# Daily reconciliation

- Report date: 2026-12-31 (Pacific)
- Generated: 2026-12-31 06:06 AM PST (2026-12-31T14:06:01Z)
- Result: NOT MATCHED (FAIL)
- Command: read-only reconciliation (`npm run daily:reconcile -- --date 2026-12-31`, exit 1) plus full per-wallet reads on mainnet, Base and Arbitrum at pinned blocks.

## Checks

| Check | Result | Detail |
| --- | --- | --- |
| ledger | PASS | state/ledger.jsonl is absent; not opened yet. Expected custody balance is 0 for every wallet and asset. |
| audit chain | PASS | logs/audit.jsonl: 115 line(s), hash-linked, verified by `npm run audit:verify` exit 0. All 115 events are `refusal` from script `deploy`; no send, payout, trade, money or fill event exists. Expected balance movement is 0. |
| fee_ledger | PASS | public.fee_ledger read at 2026-12-31 06:05 AM PST (2026-12-31T14:05:13Z) via Supabase PostgREST returned HTTP 200, content-range `*/0`, 0 rows. Expected fee movement is 0. |
| reconcile ethereum | FAIL | 2 wallet gaps: ETH missing-from-books on owner and operator (total 0.005226121147801572 ETH). |
| reconcile base | FAIL | 2 wallet gaps: ETH missing-from-books on owner and operator (total 0.005199481689689478 ETH). |
| reconcile arbitrum | FAIL | 6 wallet gaps: ETH on owner and operator, WETH on owner, USD₮0 on owner, USDC on owner and operator. |

## Wallets checked

Every keeper wallet on every chain: the FlashLiquidator `owner()` (profit wallet) and `operator()` (gas wallet), read from each chain's contract at the pinned block.

| Chain | Chain ID | Contract | Block | Host | Read time (California) |
| --- | --- | --- | --- | --- | --- |
| Ethereum mainnet | 1 | 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa | 26750745 | eth.drpc.org | 2026-12-31 06:06 AM PST |
| Base | 8453 | 0x112099031934f552A4e97c25E7F1746b02e89d91 | 77677911 | base-rpc.publicnode.com (fallback) | 2026-12-31 06:06 AM PST |
| Arbitrum One | 42161 | 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa | 538374955 | arb1.arbitrum.io | 2026-12-31 06:06 AM PST |

- Owner (profit wallet) on all three chains: 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a
- Operator (gas wallet) on all three chains: 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f
- Wallet-chain pairs checked: 6 (2 wallets x 3 chains).

### On-chain balances read

Source for every row: `eth_getBalance` for ETH and Aave V3 Pool `getReservesList()` reserve `balanceOf` for tokens, all at the pinned block on the host named above, read 2026-12-31 06:06 AM PST. Every reserve in each pool was read (Ethereum 69, Base 15, Arbitrum 21); zero balances are omitted. Failed reads: Ethereum mainnet answered on its first host (`eth.drpc.org: OK`); Arbitrum answered on its first host (`arb1.arbitrum.io: OK`); the Base first host `base.drpc.org` answered HTTP 429 (public rate limit), so the Base read was retried on the fallback host `base-rpc.publicnode.com: OK`. No read is FAILED; every wallet balance below was read from a live chain reply.

- Ethereum mainnet, block 26750745, eth.drpc.org, 2026-12-31 06:06 AM PST:
  - owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a: ETH 0.000226121147801572; no non-zero reserve token balance.
  - operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f: ETH 0.005; no non-zero reserve token balance.
- Base, block 77677911, base-rpc.publicnode.com, 2026-12-31 06:06 AM PST:
  - owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a: ETH 0.000252325025834744; no non-zero reserve token balance.
  - operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f: ETH 0.004947156663854734; no non-zero reserve token balance.
- Arbitrum One, block 538374955, arb1.arbitrum.io, 2026-12-31 06:06 AM PST:
  - owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a: ETH 0.000085934331587949; WETH 0.000004023597770382; USD₮0 1.389052; USDC 1.673847.
  - operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f: ETH 0.006591062895006516; USDC 1.

## Gaps

Expected is 0 for every wallet and asset, from three sources read at 2026-12-31 06:05–06:06 AM PST: `state/ledger.jsonl` is absent (PASS, not opened yet), `logs/audit.jsonl` has 115 hash-linked `refusal` lines and no money-movement event (PASS), and `public.fee_ledger` has 0 rows (PASS, HTTP 200). Every non-zero on-chain balance is therefore unrecorded in the books: kind `missing-from-books`. Actual and gap size are the same because expected is 0.

| # | Chain | Wallet | Address | Asset | Expected | Actual | Gap size | Source | Read time (California) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | ethereum | owner (profit wallet) | 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a | ETH | 0 | 0.000226121147801572 | 0.000226121147801572 ETH | eth_getBalance at block 26750745 via eth.drpc.org; expected from state/ledger.jsonl (absent), logs/audit.jsonl (no movements), public.fee_ledger (0 rows) | 2026-12-31 06:06 AM PST |
| 2 | ethereum | operator (gas wallet) | 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f | ETH | 0 | 0.005 | 0.005 ETH | eth_getBalance at block 26750745 via eth.drpc.org; expected from state/ledger.jsonl (absent), logs/audit.jsonl (no movements), public.fee_ledger (0 rows) | 2026-12-31 06:06 AM PST |
| 3 | base | owner (profit wallet) | 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a | ETH | 0 | 0.000252325025834744 | 0.000252325025834744 ETH | eth_getBalance at block 77677911 via base-rpc.publicnode.com (fallback; base.drpc.org HTTP 429); expected from state/ledger.jsonl (absent), logs/audit.jsonl (no movements), public.fee_ledger (0 rows) | 2026-12-31 06:06 AM PST |
| 4 | base | operator (gas wallet) | 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f | ETH | 0 | 0.004947156663854734 | 0.004947156663854734 ETH | eth_getBalance at block 77677911 via base-rpc.publicnode.com (fallback; base.drpc.org HTTP 429); expected from state/ledger.jsonl (absent), logs/audit.jsonl (no movements), public.fee_ledger (0 rows) | 2026-12-31 06:06 AM PST |
| 5 | arbitrum | owner (profit wallet) | 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a | ETH | 0 | 0.000085934331587949 | 0.000085934331587949 ETH | eth_getBalance at block 538374955 via arb1.arbitrum.io; expected from state/ledger.jsonl (absent), logs/audit.jsonl (no movements), public.fee_ledger (0 rows) | 2026-12-31 06:06 AM PST |
| 6 | arbitrum | operator (gas wallet) | 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f | ETH | 0 | 0.006591062895006516 | 0.006591062895006516 ETH | eth_getBalance at block 538374955 via arb1.arbitrum.io; expected from state/ledger.jsonl (absent), logs/audit.jsonl (no movements), public.fee_ledger (0 rows) | 2026-12-31 06:06 AM PST |
| 7 | arbitrum | owner (profit wallet) | 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a | WETH | 0 | 0.000004023597770382 | 0.000004023597770382 WETH | Aave V3 Pool 0x794a61358D6845594F94dc1DB02A252b5b4814aD reserve balanceOf at block 538374955 via arb1.arbitrum.io; expected from state/ledger.jsonl (absent), logs/audit.jsonl (no movements), public.fee_ledger (0 rows) | 2026-12-31 06:06 AM PST |
| 8 | arbitrum | owner (profit wallet) | 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a | USD₮0 | 0 | 1.389052 | 1.389052 USD₮0 | Aave V3 Pool 0x794a61358D6845594F94dc1DB02A252b5b4814aD reserve balanceOf at block 538374955 via arb1.arbitrum.io; expected from state/ledger.jsonl (absent), logs/audit.jsonl (no movements), public.fee_ledger (0 rows) | 2026-12-31 06:06 AM PST |
| 9 | arbitrum | owner (profit wallet) | 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a | USDC | 0 | 1.673847 | 1.673847 USDC | Aave V3 Pool 0x794a61358D6845594F94dc1DB02A252b5b4814aD reserve balanceOf at block 538374955 via arb1.arbitrum.io; expected from state/ledger.jsonl (absent), logs/audit.jsonl (no movements), public.fee_ledger (0 rows) | 2026-12-31 06:06 AM PST |
| 10 | arbitrum | operator (gas wallet) | 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f | USDC | 0 | 1 | 1 USDC | Aave V3 Pool 0x794a61358D6845594F94dc1DB02A252b5b4814aD reserve balanceOf at block 538374955 via arb1.arbitrum.io; expected from state/ledger.jsonl (absent), logs/audit.jsonl (no movements), public.fee_ledger (0 rows) | 2026-12-31 06:06 AM PST |

## Summary

- Matched: NOT MATCHED. 10 gap lines across 6 wallet-chain pairs; every gap is `missing-from-books` because the ledger is absent and no audit-chain or fee-ledger movement is recorded.
- The books, audit chain and fee_ledger agree with each other (all show zero keeper movement); the chain holds pre-existing gas and token balances the books have never recorded.
- No read is FAILED. The Base first host returned HTTP 429; the retry on the fallback host succeeded. No money was signed, sent or moved. No secret was read, printed or changed.

Read-only: nothing was signed, sent or moved.
