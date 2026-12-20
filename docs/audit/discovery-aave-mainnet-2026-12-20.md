# Aave V3 Ethereum Mainnet Discovery Scan (2026-12-20)

[← docs map](../INDEX.md) | [Half 2: Base & Arbitrum One discovery scan →](discovery-aave-base-arbitrum-2026-12-20.md)

Read-only first half of the Aave V3 discovery scan (Ethereum mainnet, chain ID 1). No transaction was signed or sent, no money moved, no key was printed, and no write was made to the live watchlist or Supabase. All math on health factors, debts, and liquidation bonuses used exact JavaScript `BigInt` integer arithmetic with zero floating-point rounding. All read times are recorded in `America/Los_Angeles` (`PST`, UTC-8).

## 1. Sources and Parameters

| Item | Value | Source | Read time (America/Los_Angeles) |
| --- | --- | --- | --- |
| Chain | Ethereum Mainnet (chain ID `1`) | `https://ethereum-rpc.publicnode.com` | 2026-12-20 13:15:28 PST |
| Aave V3 Pool | `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` | `src/chains.ts` & on-chain `ADDRESSES_PROVIDER()` | 2026-12-20 13:15:29 PST |
| Pool Addresses Provider | `0x2f39d218133AFaB8F2B819B1066c7E434Ad94E9e` | `https://ethereum-rpc.publicnode.com` (`ADDRESSES_PROVIDER()` at block `26674216`) | 2026-12-20 13:15:29 PST |
| Aave Oracle | `0x54586bE62E3c3580375aE3723C145253060Ca0C2` | `https://ethereum-rpc.publicnode.com` (`getPriceOracle()` at block `26674216`) | 2026-12-20 13:15:29 PST |
| Oracle `BASE_CURRENCY` | `0x0000000000000000000000000000000000000000` (USD) | `https://ethereum-rpc.publicnode.com` (`BASE_CURRENCY()` at block `26674216`) | 2026-12-20 13:15:29 PST |
| Oracle `BASE_CURRENCY_UNIT` | `100000000` (`1e8`, 8 decimals USD) | `https://ethereum-rpc.publicnode.com` (`BASE_CURRENCY_UNIT()` at block `26674216`) | 2026-12-20 13:15:29 PST |
| Event log source | Etherscan V2 (`https://api.etherscan.io/v2/api`, `chainid=1`, `module=logs`, `action=getLogs`) using `ETHERSCAN_API_KEY` from `~/.config/aave-keeper/secrets.env` (never printed) | Etherscan V2 API | 2026-12-20 13:15:31 PST to 2026-12-20 13:15:37 PST |
| Etherscan V2 errors / RPC fallback | None (`0` errors, `0` rate limits; RPC 2,000-block fallback not needed) | Etherscan V2 API | 2026-12-20 13:15:31 PST to 2026-12-20 13:15:37 PST |
| Account state RPC | `https://ethereum-rpc.publicnode.com` (`getUserAccountData(address)` via Multicall3, pinned to block `26674216`) | PublicNode Ethereum Mainnet RPC | 2026-12-20 13:15:37 PST to 2026-12-20 13:15:41 PST |
| Existing watchlist | `95` accounts at scan time (`97` after the part 4 addition in section 6; built at block `26645822`, rule `minDebtUsd: 100000`, `maxHealthFactor: 1.1`) | `data/liquidation-scout/watchlist.json` | 2026-12-20 13:15:28 PST |
| Health factor threshold | `<= 1.050000000000000000` (`<= 1050000000000000000` raw `uint256`, `1e18` scale) | Task specification (exact `BigInt`) | 2026-12-20 13:15:41 PST |
| Total debt threshold | `>= 10,000.00000000 USD` (`>= 1000000000000` raw `uint256`, `1e8` scale) | Task specification (exact `BigInt`) | 2026-12-20 13:15:41 PST |
| Bonus formula | `debt * 0.05` computed as `totalDebtBase * 5n` at `10^10` scale (exact 10 decimal places, zero rounding) | Task specification (exact `BigInt`) | 2026-12-20 13:15:41 PST |

## 2. Block Window and Scan Totals

| Metric | Value | Source | Read time (America/Los_Angeles) |
| --- | --- | --- | --- |
| Window start block (`fromBlock`) | `26664217` (block time `2026-12-19 03:49:47 PST`) | `https://ethereum-rpc.publicnode.com` (`eth_getBlockByNumber`) | 2026-12-20 13:15:37 PST |
| Window end block (`toBlock`, head) | `26674216` (block time `2026-12-20 13:15:23 PST`) | `https://ethereum-rpc.publicnode.com` (`eth_blockNumber`, `eth_getBlockByNumber`) | 2026-12-20 13:15:28 PST |
| Block span (inclusive) | `10000` blocks (`26674216 - 26664217 + 1`) | Computed from `fromBlock` and `toBlock` (`BigInt`) | 2026-12-20 13:15:28 PST |
| `Borrow` topic0 | `0xb3d084820fb1a9decffb176436bd02558d15fac9b0ddfed8c465bc7359d7dce0` | `keccak256("Borrow(address,address,address,uint256,uint8,uint256,uint16)")` | 2026-12-20 13:15:28 PST |
| `Supply` topic0 | `0x2b627736bca15cd5381dcf80b0bf11fd197d01a037c52b927a881a10fb73ba61` | `keccak256("Supply(address,address,address,uint256,uint16)")` | 2026-12-20 13:15:28 PST |
| `Borrow` events fetched | `787` logs (`4` Etherscan V2 paged requests, 2,500-block chunks, 400 ms spacing) | Etherscan V2 `logs/getLogs` (`chainid=1`) | 2026-12-20 13:15:31 PST to 2026-12-20 13:15:34 PST |
| `Supply` events fetched | `1286` logs (`4` Etherscan V2 paged requests, 2,500-block chunks, 400 ms spacing) | Etherscan V2 `logs/getLogs` (`chainid=1`) | 2026-12-20 13:15:34 PST to 2026-12-20 13:15:37 PST |
| Malformed / bad logs | `0` | Etherscan V2 log topic validation | 2026-12-20 13:15:37 PST |
| Unique `Borrow` `onBehalfOf` users | `413` | Etherscan V2 `Borrow` topic 2 | 2026-12-20 13:15:37 PST |
| Unique `Supply` `onBehalfOf` users | `701` | Etherscan V2 `Supply` topic 2 | 2026-12-20 13:15:37 PST |
| Unique user addresses collected (union) | `917` | Etherscan V2 `Borrow` + `Supply` topic 2 (`onBehalfOf`) | 2026-12-20 13:15:37 PST |
| Addresses read via RPC (`getUserAccountData`) | `917` succeeded, `0` failed (pinned at block `26674216`) | `https://ethereum-rpc.publicnode.com` | 2026-12-20 13:15:37 PST to 2026-12-20 13:15:41 PST |
| Addresses with `totalDebtBase > 0` | `511` | `https://ethereum-rpc.publicnode.com` (block `26674216`, `BigInt`) | 2026-12-20 13:15:37 PST to 2026-12-20 13:15:41 PST |
| Addresses with `totalDebtBase >= 10,000 USD` | `283` | `https://ethereum-rpc.publicnode.com` (block `26674216`, `BigInt`) | 2026-12-20 13:15:37 PST to 2026-12-20 13:15:41 PST |
| Addresses with `HF <= 1.05` and any debt `> 0` | `8` | `https://ethereum-rpc.publicnode.com` (block `26674216`, `BigInt`) | 2026-12-20 13:15:37 PST to 2026-12-20 13:15:41 PST |
| Qualifying count (`HF <= 1.05` and `debt >= 10,000 USD`) | `6` | `https://ethereum-rpc.publicnode.com` (block `26674216`, `BigInt`) | 2026-12-20 13:15:37 PST to 2026-12-20 13:15:41 PST |
| Qualifying accounts already on the 95-account watchlist at scan time | `4` | Comparison against `data/liquidation-scout/watchlist.json` | 2026-12-20 13:15:41 PST |
| Qualifying accounts NOT on the 95-account watchlist at scan time (missed) | `2` | Comparison against `data/liquidation-scout/watchlist.json` | 2026-12-20 13:15:41 PST |
| Total qualifying debt across all `6` accounts | `516,076,811.91792288` USD (`51607681191792288` raw `1e8`) | `https://ethereum-rpc.publicnode.com` (block `26674216`, `BigInt` sum) | 2026-12-20 13:15:41 PST |
| Total missed debt across `2` missed accounts | `79,153.98027254` USD (`7915398027254` raw `1e8`) | `https://ethereum-rpc.publicnode.com` (block `26674216`, `BigInt` sum) | 2026-12-20 13:15:41 PST |
| Total missed nominal bonus (`debt * 0.05`) across `2` missed accounts | `3,957.6990136270` USD (`39576990136270` raw `1e10`) | `https://ethereum-rpc.publicnode.com` (block `26674216`, `BigInt` sum) | 2026-12-20 13:15:41 PST |

Diagnostic check on `user` (caller, `data` word 0) vs `onBehalfOf` (topic 2): `61` distinct `user` caller addresses appeared in `Borrow`/`Supply` logs without appearing as `onBehalfOf`; all `61` were checked at block `26674216` via `https://ethereum-rpc.publicnode.com` at `2026-12-20 13:15:41 PST` and `0` qualified (`HF <= 1.05` and `debt >= 10,000 USD`).

## 3. Top 10 Missed Accounts by `debt * 0.05`

Only `2` qualifying accounts (`HF <= 1.05` and `debt >= 10,000 USD`) in the 10,000-block window were absent from the existing 95-account watchlist (`data/liquidation-scout/watchlist.json`), so ranks `1` and `2` represent the complete missed set (ranks `3` through `10` are empty because no other missed accounts exist in this window). Both missed accounts have debt between `$10,000` and `$100,000`, which falls below the existing watchlist's `$100,000` `minDebtUsd` threshold.

| Rank | Address | Health factor (full precision, `1e18`) | Debt USD (exact, `1e8`) | Bonus USD (`debt * 0.05`, exact `1e10`) | Source | Read time (America/Los_Angeles) |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `0xfD0b94905D0d9Cbc7F5Ddb4BaB9f81B22619407E` | `1.049260158437445550` (raw `1049260158437445550`) | `50,095.31213931` (raw `5009531213931`) | `2,504.7656069655` (raw `25047656069655`) | `https://ethereum-rpc.publicnode.com` `getUserAccountData` at block `26674216` | 2026-12-20 13:15:37 PST to 2026-12-20 13:15:41 PST |
| 2 | `0x4Ffc5F22770ab6046c8D66DABAe3A9CD1E7A03e7` | `1.035444534943237061` (raw `1035444534943237061`) | `29,058.66813323` (raw `2905866813323`) | `1,452.9334066615` (raw `14529334066615`) | `https://ethereum-rpc.publicnode.com` `getUserAccountData` at block `26674216` | 2026-12-20 13:15:37 PST to 2026-12-20 13:15:41 PST |

Both missed rows were independently re-read via direct `eth_call` (`getUserAccountData`) at block `26674216` on `https://ethereum-rpc.publicnode.com` at `2026-12-20 13:16:08 PST`, matching raw `totalDebtBase` and raw `healthFactor` bit-for-bit.

## 4. All 6 Qualifying Accounts (Reference)

For completeness, all `6` accounts with `HF <= 1.05` and `debt >= 10,000 USD` at block `26674216` are listed below, ordered by `debt * 0.05` descending. All `4` accounts with debt `>= $100,000` were already present on `data/liquidation-scout/watchlist.json`.

| # | Address | On 95-account watchlist | Events in window | Health factor (full precision, `1e18`) | Debt USD (exact, `1e8`) | Bonus USD (`debt * 0.05`, exact `1e10`) | Source | Read time (America/Los_Angeles) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `0x9600A48ed0f931d0c422D574e3275a90D8b22745` | Yes | Borrow, Supply | `1.025382907197879832` | `510,485,859.99963362` | `25,524,292.9999816810` | `https://ethereum-rpc.publicnode.com` (block `26674216`) | 2026-12-20 13:15:37 PST to 2026-12-20 13:15:41 PST |
| 2 | `0xe37eF305844d71D67B75b2c364B70A802fEC9e5D` | Yes | Borrow | `1.021565978496064275` | `5,126,334.34486153` | `256,316.7172430765` | `https://ethereum-rpc.publicnode.com` (block `26674216`) | 2026-12-20 13:15:37 PST to 2026-12-20 13:15:41 PST |
| 3 | `0xcBd8D7401972D5E9a6d7d8201eA7B3F984BF6D6F` | Yes | Borrow, Supply | `1.048766139148364117` | `246,673.73598698` | `12,333.6867993490` | `https://ethereum-rpc.publicnode.com` (block `26674216`) | 2026-12-20 13:15:37 PST to 2026-12-20 13:15:41 PST |
| 4 | `0x996114e5557423ae0BB6Ea7755FB6f11a88FeF07` | Yes | Borrow, Supply | `1.037628386889489547` | `138,789.85716821` | `6,939.4928584105` | `https://ethereum-rpc.publicnode.com` (block `26674216`) | 2026-12-20 13:15:37 PST to 2026-12-20 13:15:41 PST |
| 5 | `0xfD0b94905D0d9Cbc7F5Ddb4BaB9f81B22619407E` | No (missed #1) | Borrow | `1.049260158437445550` | `50,095.31213931` | `2,504.7656069655` | `https://ethereum-rpc.publicnode.com` (block `26674216`) | 2026-12-20 13:15:37 PST to 2026-12-20 13:15:41 PST |
| 6 | `0x4Ffc5F22770ab6046c8D66DABAe3A9CD1E7A03e7` | No (missed #2) | Borrow | `1.035444534943237061` | `29,058.66813323` | `1,452.9334066615` | `https://ethereum-rpc.publicnode.com` (block `26674216`) | 2026-12-20 13:15:37 PST to 2026-12-20 13:15:41 PST |

## 5. Exact BigInt Verification and Limits

- **BigInt-only math:** All comparisons (`healthFactor <= 1050000000000000000n` and `totalDebtBase >= 1000000000000n`), sorting (`bonus1e10 = totalDebtBase * 5n`), sums, and decimal string formatting (`div`/`mod` on powers of `10n`) ran strictly on `BigInt` values without `Number()` or `parseFloat()`.
- **Window scope limit:** The 10,000-block window (`26664217` to `26674216`, about 33.4 hours) discovers only accounts that emitted a `Borrow` or `Supply` event on Aave V3 Pool during those blocks. Older dormant borrowers who did not borrow or supply during those 10,000 blocks are outside this window.
- **Nominal bonus limit:** `debt * 0.05` is the requested nominal screening metric. Actual liquidation net depends on the 50% close factor (for `0.95 <= HF < 1.00`), asset/eMode liquidation bonus, Aave protocol liquidation fee, DEX swap fee/slippage, and mainnet gas.
- **No live mutations during the scan:** Neither `data/liquidation-scout/watchlist.json` nor Supabase was modified by the scan. Part 4 later added the two missed accounts to `data/liquidation-scout/watchlist.json` only; Supabase was not written.

## 6. Watchlist update (part 4)

The two accounts marked `onList: false` by the scan were added to `data/liquidation-scout/watchlist.json` in sorted health-factor order. The count went from `95` to `97`. Existing accounts and their order were not changed. Full-precision values below are the scan numbers from sections 3 and 4, with the scan read time (America/Los_Angeles) for block `26674216`.

| Address | Health factor (full precision, `1e18`) | Debt USD (exact, `1e8`) | Bonus USD (`debt * 0.05`, exact `1e10`) | Scan read time (America/Los_Angeles) |
| --- | --- | --- | --- | --- |
| `0xfD0b94905D0d9Cbc7F5Ddb4BaB9f81B22619407E` | `1.049260158437445550` (raw `1049260158437445550`) | `50,095.31213931` (raw `5009531213931`) | `2,504.7656069655` (raw `25047656069655`) | 2026-12-20 13:15:37 PST to 2026-12-20 13:15:41 PST |
| `0x4Ffc5F22770ab6046c8D66DABAe3A9CD1E7A03e7` | `1.035444534943237061` (raw `1035444534943237061`) | `29,058.66813323` (raw `2905866813323`) | `1,452.9334066615` (raw `14529334066615`) | 2026-12-20 13:15:37 PST to 2026-12-20 13:15:41 PST |

Watchlist rows added (same shape as existing rows; `healthFactor` uses the scout's 6-decimal truncation, `block` is the scan block):

| Address | healthFactor | totalDebtUsd | totalCollateralUsd | liquidationThresholdBps | block |
| --- | --- | --- | --- | --- | --- |
| `0x4ffc5f22770ab6046c8d66dabae3a9cd1e7a03e7` | `1.035444` | `29058.66813323` | `36057.67251955` | `8344` | `26674216` |
| `0xfd0b94905d0d9cbc7f5ddb4bab9f81b22619407e` | `1.04926` | `50095.31213931` | `62575.01803286` | `8400` | `26674216` |

The discovery scan recorded debt, health factor and bonus, not collateral or threshold. `totalCollateralUsd` and `liquidationThresholdBps` were read from `getUserAccountData` at the same block `26674216` on `https://eth.drpc.org` during part 4; the returned raw `healthFactor` values (`1049260158437445550` and `1035444534943237061`) and raw `totalDebtBase` values (`5009531213931` and `2905866813323`) matched sections 3 and 4 bit-for-bit.
