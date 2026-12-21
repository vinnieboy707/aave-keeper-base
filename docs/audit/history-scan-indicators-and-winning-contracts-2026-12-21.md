# History-Scan Indicators and Winning-Liquidation Contract Gaps (2026-12-21)

[← docs map](../INDEX.md)

Read-only on chain and Etherscan. No send, no money move, no key printed. All times are `America/Los_Angeles` (PST, UTC-8). The machine rows are in [history-indicators-2026-12-21.json](../../data/discovery/history-indicators-2026-12-21.json); the winning-contract scan is in [winning-contracts-2026-12-21.json](../../data/discovery/winning-contracts-2026-12-21.json) and [winning-contracts-2026-12-21-busy.json](../../data/discovery/winning-contracts-2026-12-21-busy.json).

## 1. Data Inventory

| Dataset or output | Covers | Rows | Chain | Block range or window | Read time (America/Los_Angeles) | Usable for win/loss maths? |
| --- | --- | ---: | --- | --- | --- | --- |
| `data/discovery/aave-full-mainnet-2026-12-20.json` (commit `c3f8894`) | Full-history Borrow-log borrower set plus one account read per address | 943,290 Borrow logs; 91,154 addresses read; 28,411 with debt; 9,291 over $10k | 1 | 16,291,127 to 26,674,736 (10,383,610 blocks) | 2026-12-20 15:09:10 to 16:07:17 PST | NO — opportunity screen only, no outcomes |
| `docs/audit/targets-below-1-2026-12-20.md` and `data/liquidation-scout/watch-near.json` | Accounts below 1.00 and near-line survivors; assets and past liquidation history added for 2,640 accounts | 2,593 near-line (164 partly liquidated, 2,429 never); 1,256 below 1.00 (1,185 never, 71 liquidated before); 408 past LiquidationCall events | 1 | 26,674,736 | 16:07:17 PST; extra reads 16:25:13 to 16:28:09 PST | NO — no keeper outcomes |
| `docs/audit/crossing-eta-2026-12-20.md` and `data/discovery/crossing-eta-2026-12-20.json` | Two-read fall speed and linear ETA | 2,593 rows; 833 falling; 785 future crossings; 48 already below 1.00; 779 low confidence | 1 | 26,674,736 to 26,675,253 (36.501866 min) | 16:07:17 to 16:43:47 PST | NO — velocity only, no outcomes |
| `docs/audit/price-shock-2026-12-20.md` and `data/discovery/price-shock-2026-12-20.json` | Collateral composition and fall needed to reach 1.00 for big near-line accounts | 31 accounts; 2,139/2,139 reserve calls; 9 oracle assets | 1 | 26,674,736 | 17:28:34 PST | NO — single-block shock only |
| `docs/audit/discovery-aave-mainnet-2026-12-20.md` | 10,000-block mainnet screen from Borrow and Supply logs | 1,873 logs; 917 addresses read; 511 with debt; 6 qualifying; 2 missed by the old watchlist | 1 | 26,664,217 to 26,674,216 | 13:15:28 to 13:15:41 PST | NO — no outcomes; doc only |
| `docs/audit/discovery-aave-base-arbitrum-2026-12-20.md` | Base and Arbitrum One screens | Base 14 users in 2,000 blocks; Arbitrum 25 users in 10,000 blocks; 0 qualifying | 8453, 42161 | Base 73,058,098 to 73,060,097; Arbitrum 535,164,587 to 535,174,586 | 13:33:14 to 13:33:26 PST (Base); same session (Arbitrum) | NO — no saved JSON, no outcomes |
| `data/liquidation-scout/mainnet.json` and `cache-mainnet.json` | 30-day Borrow-log scout and account read | 8,355 borrowers; 7,265 with debt; 0 failed | 1 | 26,407,545 to 26,623,545 (30 days) | 2026-12-13 11:51:29 PST | NO — snapshot only |
| `data/liquidation-scout/watchlist.json` | Fixed watchlist built by the scout rule | 97 accounts | 1 | 26,645,822 | 2026-12-16 14:17:41 PST | NO — selector list |
| `jobs/watch-mainnet/last.json` | Canonical one-shot watch read | 97 checked; 97 read; 91 with debt; 22 hot; 0 below 1.00 | 1 | 26,674,469 | 2026-12-20 14:06:15 PST | NO — snapshot only |
| `docs/COMPETITION-MAINNET.md` | 30-day LiquidationCall scan plus the last 20 events with crossing gap, gas, winner and bonus | 7,071 events; 3,886 borrowers; 20 detailed outcomes | 1 | 26,408,300 to 26,624,300 (2026-11-13 to 2026-12-13) | Window ends 2026-12-13 14:22:47 PST; doc generation time not stated | PARTIAL — 20 rival outcomes, none are ours |
| `docs/PROFIT-AUDIT-REAL.md`, `docs/EDGE-MEASUREMENT.md`, `docs/MAKE-A-TRADE.md` | Base Aave V3 liquidation scans and bonus/tip analysis | 4,413 events over 29.6 days; 3,278 events over 72 h; 4,383 events over 30 days | 8453 | Base windows in each page | Historical docs, 7 to 10 December 2026 | PARTIAL — rival Base outcomes, no repo JSON |
| `data/winners.txt` | Three Base addresses that won liquidations | 3 addresses | 8453 | Measured window from `docs/PROFIT-AUDIT-REAL.md` | Not stated | Reference only |
| `scripts/aave-mainnet-debtors.mjs` and its outputs | NOT PRESENT in this branch or git history | — | — | — | — | NO — file absent |
| `OPEN-WORK.json` | Work ledger for the repo | 136 items (83 done, 53 open including this work) | — | — | — | NO — work log only |
| Keeper attempt and fee records | `src/fee-ledger.ts` writes `public.fee_ledger` rows (`gas`, `flash_loan_fee`, `other` attempt); `state/attempts.jsonl` is gitignored and absent | 0 local rows readable | Base and chain 1 | — | — | NO local file; see section 2 |

Support files `data/accounts.json`, `api-map.json`, `base-venues.json`, `doc-claims.json`, `executor-deployment.json`, `integrity-ledger.json`, `prediction-config.json` and `sanctions.txt` are configuration or reference, not history scans.

## 2. Live Attempt History

The Supabase project is `cgahfflzotplqsanetbb`. No `SUPABASE_URL`, service key or publishable key exists in this workspace, so `public.fee_ledger`, `public.chain_trade_intents`, `public.reports` and `public.project_events` are **NOT QUERIED — missing key**. `public.chain_indicators` is also **NOT QUERIED — missing key** and its documented column shape is copied into this work's data file. The local `state/` directory is not committed, so no attempt or fee row was read. **No keeper win/loss outcome exists in the readable data.** Nothing was written to Supabase.

## 3. Indicators

The data file has the `public.chain_indicators` shape: `key, samples, wins, win_pct, revert_pct, median_net_usd, total_net_usd, verdict`. Missing values stay `null` and the verdict starts `NOT MEASURED — `. The script is `scripts/history-indicators.mjs`; the test is `tests/history-indicators.test.ts`. Red proof at 2026-12-21 10:53:28 UTC changed `wins: null` to `wins: 0`: test exit 1, 2 fail, error `shows an outcome without a recorded win/loss source`. Restored sha256 `777e629b…`; green at 10:53:29 UTC: test exit 0, 2 pass, 0 fail. Every row below has `wins`, `win_pct`, `revert_pct`, `median_net_usd` and `total_net_usd` = null and verdict **NOT MEASURED — no keeper win/loss outcomes recorded in repo data files and no reachable Supabase ledger row**, unless the verdict says otherwise.

| Trait | Measured samples (n) | Outcome columns | Verdict |
| --- | --- | --- | --- |
| Health factor (n=28,411 borrowers) | below 1.00: 1,256; 1.00-1.02: 540; 1.02-1.05: 844; 1.05-1.10: 478; ≥1.10: 25,293 | null | NOT MEASURED |
| Debt size (n=28,411) | under $100: 8,745; $100-$1k: 3,005; $1k-$10k: 7,370; $10k-$100k: 6,478; $100k-$1M: 2,247; ≥$1M: 566 | null | NOT MEASURED |
| Debt asset (n=6,075 observed mainnet liquidations) | USDC 2,812; USDT 2,634; GHO 181; DAI 149; EURC 64; USDe 55; WETH 41; PYUSD 36; other 103 | null | NOT MEASURED |
| Collateral asset (n=6,075 observed mainnet liquidations) | WBTC 2,410; WETH 2,294; cbBTC 424; wstETH 286; rETH 160; LINK 118; AAVE 88; weETH 64; USDC 60; tBTC 50; other 121 | null | NOT MEASURED |
| Liquidation bonus (n=28,411 saved rows) | nominal 5% of saved debt only | null | NOT MEASURED — saved rows hold nominal 5%; actual reserve bonus bps absent |
| Collateral concentration (n=31 shock rows) | one collateral asset: 24; many: 7 | null | NOT MEASURED |
| Time since last partial liquidation (n=2,593 near-line) | first-timer: 2,429; partly liquidated survivor: 164 | null | NOT MEASURED |
| Health fall speed (n=2,593 two-read rows) | falling over 0.0001/hour: 22; falling under 0.0001/hour: 763; already below 1.00: 48; not falling: 1,760 | null | NOT MEASURED |
| Gas price at time | null | null | NOT MEASURED — no per-event gas price in saved JSON; the 20-event competition doc is not a JSON dataset |
| Rival transactions in same block (n=742 observed blocks) | 1: 245; 2-3: 143; 4-10: 186; over 10: 168 | null | NOT MEASURED |
| Chain | mainnet: 28,411; Base and Arbitrum: null | null | NOT MEASURED — Base/Arbitrum exist only as docs; no saved JSON |
| Time of day, LA (n=6,075 observed liquidations) | 00-05: 2,548; 06-11: 276; 12-17: 2,972; 18-23: 279 | null | NOT MEASURED |

### Trait findings in plain words

- **The opportunity pool is heavily dust-weighted.** 8,745 of 28,411 borrowers owe under $100 and 11,750 owe under $1,000. Only 566 owe $1M or more. The big bonus sits in a small set: the full scan lists 476 borrowers at or below 1.10 with debt of at least $10k.
- **The near-line set is mostly idle.** In the 36.5-minute window only 833 of 2,593 accounts fell at all, and only 22 fell faster than 0.0001 health per hour. 1,760 did not fall.
- **First-timers dominate; survivors are a small group.** 2,429 of the 2,593 near-line accounts had never been liquidated; 164 were partly liquidated survivors. The targets cut also shows 1,185 never-liquidated accounts below 1.00.
- **Observed liquidations are concentrated in USDC/USDT debt and WBTC/WETH collateral.** USDC and USDT cover 5,446 of 6,075 observed events; WBTC and WETH cover 4,704.
- **Competition is crowded in the busy window.** In the 72,001-block busy window, 591 of 1,812 transactions carried more than one liquidation (max 48 in one transaction), and 168 of 742 blocks had more than 10 liquidations. The last 100,000 blocks held only 150 liquidations.
- **No win, revert or net figure is claimed.** The repo has no keeper outcome rows, and the Supabase ledger could not be read.

## 4. Winning Contracts on Ethereum Mainnet

Scanned with `scripts/winning-contracts-scan.mjs` through paced `eth_getLogs` on `mainnet.gateway.tenderly.co`, `eth.drpc.org` and `ethereum-rpc.publicnode.com`, with host rotation and backoff on the first limit answer. The winner address is the Pool event's `liquidator` field, the address that called `liquidationCall`. Collateral seized is valued at the Aave oracle price at the pinned head block.

| Window | Blocks | Events | Unique txs | Unique winners | Contract / EOA winners | Read time (LA) |
| --- | --- | ---: | ---: | ---: | --- | --- |
| Recent | 26,578,100 to 26,678,099 (100,000 blocks) | 150 | 83 | 36 | 36 / 0 | 2026-12-21 02:16:07 PST |
| Busy | 26,508,000 to 26,580,000 (72,001 blocks) | 6,075 | 1,812 | 170 | 166 / 4 | 2026-12-21 02:26:14 PST |

### Top winners by number of wins

| Rank | Winner contract | Events | Txs | Seized USD at head | Verified source? | Evidence tx hash |
| ---: | --- | ---: | ---: | ---: | --- | --- |
| 1 | `0xd1c6aca7ea7ed44e1873dafa054c28ceb690c7eb` | 871 | 145 | 73,217,952.11 | NO | `0x33add91cef02104036e1c4849eab20bda98437a971c427246205764ae0149532` |
| 2 | `0x2f58c31578c6d8cd481d2e49a8e511d42ee54992` | 474 | 54 | 22,300,123.58 | NO | `0x6c468910fe267e613478f6080e2b87d31e6d060cde1b49e41032ae1a3844d887` |
| 3 | `0x2ae6a0609bd5eee96806e80cd13daec3ade7aa3c` | 377 | 41 | 21,268,225.78 | NO | `0x513441960b06436aa5ba7e1c6137e1ee93a87fc0f5234f9b0b9b7d9d20cf132d` |
| 4 | `0x00acd5005200e7009beb000000e35e1e002b5565` | 367 | 118 | 634,948.73 | NO | `0x6ed2a1a82fc78cac9087e2a4fbe1533db64b359c7d6138f2c64fdfddc1df16b7` |
| 5 | `0x5ec72d014d76bed6da4900b0f5b94703c8952811` | 281 | 43 | 23,338,619.32 | NO | `0x41807880106337b77b4ab53e8028f27964dd55b7e8ec06d22a363066e4854ff1` |
| 6 | `0xdaac883cb7b45ef3a44899a5f335575211ef5fa4` | 269 | 23 | 16,148,365.65 | NO | `0xeb199cca51931163e6a5b061f2dea62d4f0f8df83dfffd06fbea65c05d0e77a3` |
| 7 | `0x9de5fdfad142236177af28c18f03c13b4d88827f` | 168 | 21 | 5,000,826.44 | NO | `0xb667a19be4a487b2fb881328f9859700d7eef3c6242adcc39dd9fd5ab95ae20d` |
| 8 | `0x39a4fda04c343e849114f62d1547087426e5e997` | 164 | 10 | 2,357,712.70 | NO | `0x07d6c5436cb43d0ecd7c0a10c6d12f106d87eedf5dde737b8174e790be69139a` |

### Top winners by collateral seized

| Rank | Winner contract | Seized USD at head | Events | Verified source? | Evidence tx hash |
| ---: | --- | ---: | ---: | --- | --- |
| 1 | `0x22330d953ae5b6e67cb0251cb55fdaa0f6b00005` | 327,826,156.20 | 119 | NO | `0x257841acd74e2b727ac4bf3bc0b1c06a5047179b903f5ed708c78f4210eba829` |
| 2 | `0xd1c6aca7ea7ed44e1873dafa054c28ceb690c7eb` | 73,217,952.11 | 871 | NO | `0x33add91cef02104036e1c4849eab20bda98437a971c427246205764ae0149532` |
| 3 | `0x5ec72d014d76bed6da4900b0f5b94703c8952811` | 23,338,619.32 | 281 | NO | `0x41807880106337b77b4ab53e8028f27964dd55b7e8ec06d22a363066e4854ff1` |
| 4 | `0x2f58c31578c6d8cd481d2e49a8e511d42ee54992` | 22,300,123.58 | 474 | NO | `0x6c468910fe267e613478f6080e2b87d31e6d060cde1b49e41032ae1a3844d887` |
| 5 | `0x2ae6a0609bd5eee96806e80cd13daec3ade7aa3c` | 21,268,225.78 | 377 | NO | `0x513441960b06436aa5ba7e1c6137e1ee93a87fc0f5234f9b0b9b7d9d20cf132d` |
| 6 | `0xdaac883cb7b45ef3a44899a5f335575211ef5fa4` | 16,148,365.65 | 269 | NO | `0xeb199cca51931163e6a5b061f2dea62d4f0f8df83dfffd06fbea65c05d0e77a3` |

**Every top winner by wins and by seized is unverified on Etherscan.** Its bytecode is present (2,173 to 24,576 bytes) but Etherscan `getsourcecode` returns an empty `ContractName` and empty `SourceCode`. Among all 166 contract winners in the busy window only 5 are verified: `0xad213ae0…b2d3221` (ERC1967Proxy, 46 events), `0x1633aea1…3aa5d41` (Executor, 1 event, $614,401.52 seized), `0x0c9a3dd6…519ee383` (EthereumVaultConnector, 1 event), `0xca11bde0…976ca11` (Multicall3, 1 event) and `0xb9711e73…8320a5a` (FlashLiquidatorV8, 1 event, $38.42 seized). The proxy implementation `0xc8618602…67f7e7` is also unverified. These verified sources are used below; the top unverified winners are compared by their observed event behaviour and embedded contract addresses.

### Feature comparison with our `contracts/FlashLiquidator.sol`

Our source now holds the standalone `FlashLiquidator` (Balancer V2 funding, one Uniswap V3 path, `liquidationCall`) and `RouteExecutor` (18 flash-lender families, multi-leg Uniswap V3/V4, **no** `liquidationCall`). The table states which one has each feature.

| Feature | Winning contract with it | Proof | What it would earn or save us | Cost to add | Our new source has it? |
| --- | --- | --- | --- | --- | --- |
| Many liquidations in one transaction | Top unverified winners; `0x2f58c315…` max 46 events/tx, `0x9de5fdfa…` max 48, `0xd1c6aca7…` max 36 | Event counts in [winning-contracts-2026-12-21-busy.json](../../data/discovery/winning-contracts-2026-12-21-busy.json); tx `0x6c468910…4d887` has 46 | One base gas cost and one bundle slot for many borrowers; matches the 591 multi-liquidation txs of 1,812 | Medium: batch entry loop plus keeper batching | NO — one liquidation per call |
| On-chain retry with 90% debt scaling | Verified `FlashLiquidatorV8` `0xb9711e73…` | Verified source `FlashLiquidatorV8.sol` lines 417-433 (`_tryLiquidate`, `RETRY_SCALE_NUM/DEN`); tx `0x924df0b8…0794f` | Survives Aave close-factor caps and late state changes without a new signed bundle | Low: self-call try/catch loop | NO |
| Coinbase bribe paid from the liquidation profit | Verified `FlashLiquidatorV8` `0xb9711e73…`; verified `Executor` `0x1633aea1…` can send ETH to `block.coinbase` | V8 source lines 343-402 (`block.coinbase.call`, `CoinbaseBribePaid`, `BribeFundedFromProfit`); Executor source lines 82-90 (`recipient == address(0)` becomes `block.coinbase`); tx `0x91b41161…fe499` | Pays the builder without pre-funding the operator and can bid above our 0.001 ETH cap on mega liquidations | Medium: contract bribe path plus redeploy; low: raise the off-chain cap in `src/bundle.ts` | NO in contract; PARTIAL in keeper (`src/bundle.ts` pays a separate transfer through Flashbots/Titan, capped at 0.001 ETH and 15% of expected net) |
| Multi-router swap cascade (up to 6 whitelisted routers) | Verified `FlashLiquidatorV8` `0xb9711e73…` | V8 source lines 468-503 (`_executeCascade` tries each route until debt balance rises); tx `0x924df0b8…0794f` | Better fill on long-tail collateral when the first pool is thin or reverts | Medium: router allowlist and route list | NO in the liquidation path; RouteExecutor has multi-leg V3/V4 but no `liquidationCall` |
| Multiple flash-loan sources | Top unverified winners embed Balancer V2 Vault, Aave Pool, Uniswap V4 PoolManager, Balancer V3, Maker DssFlash and Uniswap V3 router addresses | Bytecode scan of top 15 in busy JSON; e.g. `0xd1c6aca7…` embeds Balancer Vault + Uni V4 + Balancer V3 + DssFlash; `0x5ec72d01…` embeds Aave Pool + Uni V4; `0x2f58c315…` embeds Balancer Vault + Aave Pool | Fallback when Balancer lacks the debt token or size; Aave V3 costs 5 bps | Medium-high: wire a liquidation entry to the 18-provider RouteExecutor | PARTIAL — 18 providers in RouteExecutor, but only Balancer V2 can fund `liquidate` |
| Per-call and global profit floor in the debt asset | Verified `FlashLiquidatorV8` `0xb9711e73…` | V8 source lines 261, 329-336 (`effectiveFloor = max(minProfitWei, minProfitForOpp)`) | Lets the keeper demand a higher floor per opportunity without an owner transaction | Low: parameter already exists per route in RouteExecutor; missing in `FlashLiquidator` | PARTIAL — `FlashLiquidator` has global `minProfitBps` of oracle collateral value; RouteExecutor has per-route `minProfitUsd` |
| Owner/executor/treasury role split | Verified `FlashLiquidatorV8` `0xb9711e73…` | V8 source lines 106-107, 202-225, 404-407; tx `0x924df0b8…0794f` | Faster hot-wallet operations while cold owner keeps custody | Low: role setter and payout address | NO — our profit always goes to immutable `owner`; RouteExecutor also pays `owner` |
| Underlying collateral, not aToken | Verified `FlashLiquidatorV8`, our contract, and 6,073 of 6,075 busy-window events | V8 source line 457 (`receiveAToken=false`); busy JSON event count (`receiveAToken` true only 2 of 6,075) | Avoids aToken unwrap and extra steps | None | YES — `liquidationCall(..., false)` |
| Private orderflow and same-block entry | Measured winner pattern, not a contract function | [COMPETITION-MAINNET.md](../COMPETITION-MAINNET.md): 10 of 20 events won in the crossing block, median gap 0 blocks for events above $10; our `src/bundle.ts` sends to Flashbots and Titan | Wins the race that a one-block-late send loses | Already built; tune bid and cap | PARTIAL — keeper bundle path exists; contract has no bribe/speed mechanism |

### Ranked build short list

1. **Batch many liquidations in one transaction or one bundle.** Simplest route: first send several signed `liquidate` calls for the same block in one Flashbots/Titan bundle with no contract change; if that pays, add a loop entry to `FlashLiquidator`. Pay proof: replay one busy-window block on a fork and show at least two filled liquidations with one base gas charge and a higher net than separate transactions.
2. **Bribe from profit and lift the 0.001 ETH cap.** Simplest route: raise/measure the off-chain bid cap in `src/bundle.ts` against the realised profit share, then add the V8-style `block.coinbase` payment inside the contract from realised profit. Pay proof: for the top 20 busy-window events, compare 15% of bonus with the current cap; on a fork, show a bundle whose payment is funded from the liquidation profit and leaves net above the floor.
3. **On-chain retry with 90% debt scaling.** Simplest route: add a bounded self-call try/catch loop around `liquidationCall` with 0.9 scaling and the same profit floor. Pay proof: fork replay of an event where the requested debt exceeds the close factor, red before and green after, with no extra signed transaction.
4. **Liquidation through the multi-provider path.** Simplest route: add `liquidationCall` to the RouteExecutor route legs, or a provider selector on `FlashLiquidator`, so Aave V3 and Balancer V3 can fund a liquidation when Balancer V2 lacks the debt asset or size. Pay proof: a fork liquidation funded by Aave `flashLoanSimple` and another by Balancer V3 on an asset where Balancer V2 is short, with fee and net measured.
5. **Multi-router swap cascade in the liquidation path.** Simplest route: extend the owner swap allowlist from one Uniswap V3 path to an ordered route list, as V8 does. Pay proof: quote the worst seized-asset pairs (WBTC, WETH, long-tail tokens) on the winner cascades and show the second route raises net on a fork.

## 5. Files and Gates

- Indicator script: [scripts/history-indicators.mjs](../../scripts/history-indicators.mjs); test: [tests/history-indicators.test.ts](../../tests/history-indicators.test.ts); data: [data/discovery/history-indicators-2026-12-21.json](../../data/discovery/history-indicators-2026-12-21.json).
- Scan script: [scripts/winning-contracts-scan.mjs](../../scripts/winning-contracts-scan.mjs); outputs: [recent JSON](../../data/discovery/winning-contracts-2026-12-21.json), [busy JSON](../../data/discovery/winning-contracts-2026-12-21-busy.json).
- The missing gitignored end read was reconstructed from the saved crossing ETA rows as [watch-near-end-2026-12-20.json](../../data/liquidation-scout/watch-near-end-2026-12-20.json) so the existing crossing test reads a tracked file.
- No key was printed. No transaction was signed or sent. No Supabase row was read or written.
