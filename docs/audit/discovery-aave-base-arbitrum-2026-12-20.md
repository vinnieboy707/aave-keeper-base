# Aave V3 Base and Arbitrum One Discovery Scan (2026-12-20)

[← docs map](../INDEX.md) | [← Half 1: Ethereum Mainnet discovery scan](discovery-aave-mainnet-2026-12-20.md)

Read-only second half of the Aave V3 discovery scan covering Base (chain ID `8453`) and Arbitrum One (chain ID `42161`), run sequentially. No transaction was signed or sent, no money moved, no key was printed, and no write was made to the live watchlist or Supabase. All math on health factors, debts, and liquidation bonuses used exact JavaScript `BigInt` integer arithmetic with zero floating-point rounding. All read times are recorded in `America/Los_Angeles` (`PST`, UTC-8).

## 1. Base (Chain ID 8453)

### Base Sources and Parameters

Etherscan V2 refused Base (`chainid=8453`) on the free API tier with the exact error:

```text
Etherscan status=0 message=NOTOK result=Free API access is not supported for this chain. Please upgrade your api plan for full chain coverage. https://etherscan.io/apis
```

Per the fallback rule, Base event log collection switched to `eth_getLogs` on `https://base-rpc.publicnode.com` over the newest `2,000` blocks (`73058098` to `73060097` inclusive).

| Item | Value | Source | Read time (America/Los_Angeles) |
| --- | --- | --- | --- |
| Chain | Base (chain ID `8453`) | `https://base-rpc.publicnode.com` (`eth_chainId`) | 2026-12-20 13:33:14 PST |
| Aave V3 Pool | `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5` | `src/chains.ts` & on-chain `ADDRESSES_PROVIDER()` | 2026-12-20 13:33:15 PST |
| Pool Addresses Provider | `0xe20fCBdBfFC4Dd138cE8b2E6FBb6CB49777ad64D` | `https://base-rpc.publicnode.com` (`ADDRESSES_PROVIDER()` at block `73060097`) | 2026-12-20 13:33:15 PST |
| Aave Oracle | `0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156` | `https://base-rpc.publicnode.com` (`getPriceOracle()` at block `73060097`) | 2026-12-20 13:33:15 PST |
| Oracle `BASE_CURRENCY` | `0x0000000000000000000000000000000000000000` (USD) | `https://base-rpc.publicnode.com` (`BASE_CURRENCY()` at block `73060097`) | 2026-12-20 13:33:15 PST |
| Oracle `BASE_CURRENCY_UNIT` | `100000000` (`1e8`, 8 decimals USD) | `https://base-rpc.publicnode.com` (`BASE_CURRENCY_UNIT()` at block `73060097`) | 2026-12-20 13:33:15 PST |
| Primary log source attempt | Etherscan V2 (`https://api.etherscan.io/v2/api`, `chainid=8453`) — REFUSED (`Free API access is not supported for this chain`) using `ETHERSCAN_API_KEY` from `~/.config/aave-keeper/secrets.env` (never printed) | Etherscan V2 API | 2026-12-20 13:33:16 PST to 2026-12-20 13:33:19 PST |
| Active log source (fallback) | `https://base-rpc.publicnode.com` (`eth_getLogs`, 2,000 blocks, 500-block chunks) | PublicNode Base RPC | 2026-12-20 13:33:19 PST to 2026-12-20 13:33:24 PST |
| Account state RPC | `https://base-rpc.publicnode.com` (`getUserAccountData(address)` via Multicall3, pinned to block `73060097`) | PublicNode Base RPC | 2026-12-20 13:33:25 PST to 2026-12-20 13:33:26 PST |
| Existing watchlist | `95` accounts at scan time (`97` after the part 4 mainnet addition; built at mainnet block `26645822`, rule `minDebtUsd: 100000`, `maxHealthFactor: 1.1`) | `data/liquidation-scout/watchlist.json` | 2026-12-20 13:33:14 PST |

### Base Block Window and Scan Totals

| Metric | Value | Source | Read time (America/Los_Angeles) |
| --- | --- | --- | --- |
| Window start block (`fromBlock`) | `73058098` (block time `2026-12-20 13:26:35 PST`) | `https://base-rpc.publicnode.com` (`eth_getBlockByNumber`) | 2026-12-20 13:33:24 PST |
| Window end block (`toBlock`, head) | `73060097` (block time `2026-12-20 13:33:15 PST`) | `https://base-rpc.publicnode.com` (`eth_blockNumber`, `eth_getBlockByNumber`) | 2026-12-20 13:33:14 PST |
| Block span (inclusive) | `2000` blocks (`73060097 - 73058098 + 1`, ~6 min 40 s wall time at 2 s/block) | Computed from `fromBlock` and `toBlock` (`BigInt`) | 2026-12-20 13:33:19 PST |
| `Borrow` events fetched | `9` logs (`4` RPC requests, 500-block chunks) | `https://base-rpc.publicnode.com` (`eth_getLogs`) | 2026-12-20 13:33:19 PST to 2026-12-20 13:33:21 PST |
| `Supply` events fetched | `23` logs (`4` RPC requests, 500-block chunks) | `https://base-rpc.publicnode.com` (`eth_getLogs`) | 2026-12-20 13:33:21 PST to 2026-12-20 13:33:24 PST |
| Malformed / bad logs | `0` | RPC log topic validation | 2026-12-20 13:33:24 PST |
| Unique `Borrow` `onBehalfOf` users | `3` | `Borrow` topic 2 | 2026-12-20 13:33:24 PST |
| Unique `Supply` `onBehalfOf` users | `14` | `Supply` topic 2 | 2026-12-20 13:33:24 PST |
| Unique user addresses collected (union) | `14` | `Borrow` + `Supply` topic 2 (`onBehalfOf`) | 2026-12-20 13:33:24 PST |
| Addresses read via RPC (`getUserAccountData`) | `14` succeeded, `0` failed (pinned at block `73060097`) | `https://base-rpc.publicnode.com` | 2026-12-20 13:33:25 PST to 2026-12-20 13:33:26 PST |
| Failed reads | `0` | `https://base-rpc.publicnode.com` | 2026-12-20 13:33:26 PST |
| Addresses with `totalDebtBase > 0` | `4` | `https://base-rpc.publicnode.com` (block `73060097`, `BigInt`) | 2026-12-20 13:33:25 PST to 2026-12-20 13:33:26 PST |
| Addresses with `totalDebtBase >= 10,000 USD` | `2` | `https://base-rpc.publicnode.com` (block `73060097`, `BigInt`) | 2026-12-20 13:33:25 PST to 2026-12-20 13:33:26 PST |
| Addresses with `HF <= 1.05` and any debt `> 0` | `0` | `https://base-rpc.publicnode.com` (block `73060097`, `BigInt`) | 2026-12-20 13:33:25 PST to 2026-12-20 13:33:26 PST |
| Qualifying count (`HF <= 1.05` and `debt >= 10,000 USD`) | `0` | `https://base-rpc.publicnode.com` (block `73060097`, `BigInt`) | 2026-12-20 13:33:26 PST |
| Qualifying accounts already on the 95-account watchlist at scan time | `0` | Comparison against `data/liquidation-scout/watchlist.json` | 2026-12-20 13:33:26 PST |
| Qualifying accounts NOT on the 95-account watchlist at scan time (missed) | `0` | Comparison against `data/liquidation-scout/watchlist.json` | 2026-12-20 13:33:26 PST |

Diagnostic check on `user` caller (`data` word 0) vs `onBehalfOf` (topic 2): `1` distinct non-`onBehalfOf` caller appeared in Base logs; checked at block `73060097` via `https://base-rpc.publicnode.com` at `2026-12-20 13:33:26 PST` and `0` qualified.

### Base Top 10 Missed by `debt * 0.05`

| Rank | Address | Chain | Health factor (full precision, `1e18`) | Debt USD (exact, `1e8`) | Bonus USD (`debt * 0.05`, exact `1e10`) | Source | Read time (America/Los_Angeles) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| None | No missed qualifying accounts (`0` accounts with `HF <= 1.05` and `debt >= 10,000 USD` in the 2,000-block RPC fallback window) | Base (`8453`) | N/A | N/A | N/A | `https://base-rpc.publicnode.com` (block `73060097`) | 2026-12-20 13:33:25 PST to 2026-12-20 13:33:26 PST |

## 2. Arbitrum One (Chain ID 42161)

### Arbitrum One Sources and Parameters

| Item | Value | Source | Read time (America/Los_Angeles) |
| --- | --- | --- | --- |
| Chain | Arbitrum One (chain ID `42161`) | `https://arbitrum-one-rpc.publicnode.com` (`eth_chainId`) | 2026-12-20 13:33:27 PST |
| Aave V3 Pool | `0x794a61358D6845594F94dc1DB02A252b5b4814aD` | `src/chains.ts` & on-chain `ADDRESSES_PROVIDER()` | 2026-12-20 13:33:28 PST |
| Pool Addresses Provider | `0xa97684ead0e402dC232d5A977953DF7ECBaB3CDb` | `https://arbitrum-one-rpc.publicnode.com` (`ADDRESSES_PROVIDER()` at block `535174586`) | 2026-12-20 13:33:28 PST |
| Aave Oracle | `0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7` | `https://arbitrum-one-rpc.publicnode.com` (`getPriceOracle()` at block `535174586`) | 2026-12-20 13:33:28 PST |
| Oracle `BASE_CURRENCY` | `0x0000000000000000000000000000000000000000` (USD) | `https://arbitrum-one-rpc.publicnode.com` (`BASE_CURRENCY()` at block `535174586`) | 2026-12-20 13:33:28 PST |
| Oracle `BASE_CURRENCY_UNIT` | `100000000` (`1e8`, 8 decimals USD) | `https://arbitrum-one-rpc.publicnode.com` (`BASE_CURRENCY_UNIT()` at block `535174586`) | 2026-12-20 13:33:28 PST |
| Event log source | Etherscan V2 (`https://api.etherscan.io/v2/api`, `chainid=42161`, `module=logs`, `action=getLogs`) using `ETHERSCAN_API_KEY` from `~/.config/aave-keeper/secrets.env` (never printed) | Etherscan V2 API | 2026-12-20 13:33:29 PST to 2026-12-20 13:33:34 PST |
| Etherscan V2 errors / RPC fallback | None (`0` errors, `0` rate limits; RPC 2,000-block fallback not needed) | Etherscan V2 API | 2026-12-20 13:33:29 PST to 2026-12-20 13:33:34 PST |
| Account state RPC | `https://arbitrum-one-rpc.publicnode.com` (`getUserAccountData(address)` via Multicall3, pinned to block `535174586`) | PublicNode Arbitrum One RPC | 2026-12-20 13:33:35 PST to 2026-12-20 13:33:36 PST |
| Existing watchlist | `95` accounts at scan time (`97` after the part 4 mainnet addition; built at mainnet block `26645822`, rule `minDebtUsd: 100000`, `maxHealthFactor: 1.1`) | `data/liquidation-scout/watchlist.json` | 2026-12-20 13:33:14 PST |

### Arbitrum One Block Window and Scan Totals

| Metric | Value | Source | Read time (America/Los_Angeles) |
| --- | --- | --- | --- |
| Window start block (`fromBlock`) | `535164587` (block time `2026-12-20 12:42:27 PST`) | `https://arbitrum-one-rpc.publicnode.com` (`eth_getBlockByNumber`) | 2026-12-20 13:33:34 PST |
| Window end block (`toBlock`, head) | `535174586` (block time `2026-12-20 13:33:27 PST`) | `https://arbitrum-one-rpc.publicnode.com` (`eth_blockNumber`, `eth_getBlockByNumber`) | 2026-12-20 13:33:27 PST |
| Block span (inclusive) | `10000` blocks (`535174586 - 535164587 + 1`, ~51 min 0 s wall time) | Computed from `fromBlock` and `toBlock` (`BigInt`) | 2026-12-20 13:33:27 PST |
| `Borrow` events fetched | `11` logs (`4` Etherscan V2 paged requests, 2,500-block chunks, 400 ms spacing) | Etherscan V2 `logs/getLogs` (`chainid=42161`) | 2026-12-20 13:33:29 PST to 2026-12-20 13:33:32 PST |
| `Supply` events fetched | `35` logs (`4` Etherscan V2 paged requests, 2,500-block chunks, 400 ms spacing) | Etherscan V2 `logs/getLogs` (`chainid=42161`) | 2026-12-20 13:33:32 PST to 2026-12-20 13:33:34 PST |
| Malformed / bad logs | `0` | Etherscan V2 log topic validation | 2026-12-20 13:33:34 PST |
| Unique `Borrow` `onBehalfOf` users | `9` | Etherscan V2 `Borrow` topic 2 | 2026-12-20 13:33:34 PST |
| Unique `Supply` `onBehalfOf` users | `22` | Etherscan V2 `Supply` topic 2 | 2026-12-20 13:33:34 PST |
| Unique user addresses collected (union) | `25` | Etherscan V2 `Borrow` + `Supply` topic 2 (`onBehalfOf`) | 2026-12-20 13:33:34 PST |
| Addresses read via RPC (`getUserAccountData`) | `25` succeeded, `0` failed (pinned at block `535174586`) | `https://arbitrum-one-rpc.publicnode.com` | 2026-12-20 13:33:35 PST to 2026-12-20 13:33:36 PST |
| Failed reads | `0` | `https://arbitrum-one-rpc.publicnode.com` | 2026-12-20 13:33:36 PST |
| Addresses with `totalDebtBase > 0` | `17` | `https://arbitrum-one-rpc.publicnode.com` (block `535174586`, `BigInt`) | 2026-12-20 13:33:35 PST to 2026-12-20 13:33:36 PST |
| Addresses with `totalDebtBase >= 10,000 USD` | `2` | `https://arbitrum-one-rpc.publicnode.com` (block `535174586`, `BigInt`) | 2026-12-20 13:33:35 PST to 2026-12-20 13:33:36 PST |
| Addresses with `HF <= 1.05` and any debt `> 0` | `0` | `https://arbitrum-one-rpc.publicnode.com` (block `535174586`, `BigInt`) | 2026-12-20 13:33:35 PST to 2026-12-20 13:33:36 PST |
| Qualifying count (`HF <= 1.05` and `debt >= 10,000 USD`) | `0` | `https://arbitrum-one-rpc.publicnode.com` (block `535174586`, `BigInt`) | 2026-12-20 13:33:36 PST |
| Qualifying accounts already on the 95-account watchlist at scan time | `0` | Comparison against `data/liquidation-scout/watchlist.json` | 2026-12-20 13:33:36 PST |
| Qualifying accounts NOT on the 95-account watchlist at scan time (missed) | `0` | Comparison against `data/liquidation-scout/watchlist.json` | 2026-12-20 13:33:36 PST |

Diagnostic check on `user` caller (`data` word 0) vs `onBehalfOf` (topic 2): `6` distinct non-`onBehalfOf` callers appeared in Arbitrum One logs; checked at block `535174586` via `https://arbitrum-one-rpc.publicnode.com` at `2026-12-20 13:33:36 PST` and `0` qualified.

### Arbitrum One Top 10 Missed by `debt * 0.05`

| Rank | Address | Chain | Health factor (full precision, `1e18`) | Debt USD (exact, `1e8`) | Bonus USD (`debt * 0.05`, exact `1e10`) | Source | Read time (America/Los_Angeles) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| None | No missed qualifying accounts (`0` accounts with `HF <= 1.05` and `debt >= 10,000 USD` in the 10,000-block window) | Arbitrum One (`42161`) | N/A | N/A | N/A | `https://arbitrum-one-rpc.publicnode.com` (block `535174586`) | 2026-12-20 13:33:35 PST to 2026-12-20 13:33:36 PST |

## 3. Exact BigInt Verification and Limits

- **BigInt-only math:** All threshold comparisons (`healthFactor <= 1050000000000000000n` and `totalDebtBase >= 1000000000000n`) and bonus computations (`totalDebtBase * 5n` at `10^10` scale) ran strictly on `BigInt` values with zero floating-point rounding.
- **Short L2 wall-clock windows:** Because Base produces blocks every ~2 s and Arbitrum One every ~0.3 s, `2,000` Base blocks cover only ~6 min 40 s (`14` unique users) and `10,000` Arbitrum One blocks cover only ~51 min (`25` unique users), compared to ~33.4 hours for `10,000` Ethereum mainnet blocks (`917` unique users). Dormant L2 borrowers active outside those short windows are not discovered by a fixed block-count scan.
- **Etherscan V2 free-plan coverage gap:** Etherscan V2 free API access supported Ethereum mainnet (`1`) and Arbitrum One (`42161`), but refused Base (`8453`). Deeper Base historical discovery requires either a paid Etherscan V2 plan or a log-capable archive RPC.
- **No live mutations during the scan:** Neither `data/liquidation-scout/watchlist.json` nor Supabase was modified by the scan. Part 4 later added the two missed mainnet accounts to `data/liquidation-scout/watchlist.json` (count `95` to `97`); Supabase was not written. The comparison here is against the `95` accounts present at the scan read time.
