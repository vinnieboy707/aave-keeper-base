# Ethereum mainnet Aave V3 borrowers sorted into buckets A, B, C and D (2026-12-23, m343)

[← docs map](../INDEX.md) | [Indicator ranking](indicators-2026-12-23.md)

Read-only sort of the committed 91,750-borrower list of Ethereum mainnet Aave V3 into four buckets with one previous read about one hour before the current read. No transaction was signed or sent, no key was read or printed, no money path or contract changed, and `minProfitBps` was not changed. All times are `America/Los_Angeles` (PST, UTC-8). Full addresses and every per-account field are in `state/borrowers-buckets.json` and the compressed repository copy `data/discovery/borrower-buckets-2026-12-23.json.gz`; this page shortens addresses to 8 hex characters plus 4 trailing hex characters, as the indicator ranking does.

## 1. Counts per bucket

| Bucket | Rule | Accounts | Debt USD |
| --- | --- | ---: | ---: |
| A — below 1.00 now | health below 1.00 at B1, debt > 0 | 1243 | 40.57 |
| A1 — act now | debt >= $100,000 | 0 | — |
| A2 | $1,000 to under $100,000 | 0 | — |
| A3 | under $1,000 | 1243 | — |
| B — about to change over | health >= 1.00 and falling, ETA to 1.00 <= 30 days | 1280 | 286,182,091.57 |
| B7 — inside 7 days | ETA <= 168 hours | 943 | — |
| B30 — 7 to 30 days | 168 < ETA <= 720 hours | 337 | — |
| C — best of the rest | health >= 1.00 and falling, ETA > 720 hours, ranked by score, top 100 kept | 2711 in bucket (100 kept in output) | 972,778.09 kept |
| D — not wanted | zero debt, flat/rising health, or no finite previous health | 86516 | — |
| D — zero debt | debt = 0 at B1 | 63037 | — |
| D — flat or rising | health at B1 >= health at B0 | 23477 | — |
| D — no finite previous health | debt = 0 at B0 (health was max uint) and debt > 0 at B1 | 2 | — |
| FAILED | chain health read FAILED | 0 | — |
| **Total** | every row of the 91,750 list in exactly one bucket | **91750** | |

Every account is in exactly one bucket: A 1243 + B 1280 + C 2711 + D 86516 + FAILED 0 = 91750. Bucket C holds 2711 accounts; only the top 100 by score are written to the kept list, and the rest are not in the kept output.

## 2. Inputs, digest and read sources

| Item | Value |
| --- | --- |
| Borrower list | `data/discovery/aave-history-borrowers-2026-12-23.txt.gz`, 91,750 lines, 91,750 unique lower-case addresses |
| Canonical digest before use | `0x2303e8c056ff0e9abcac345f945bb98bad922f126a26cb8ca72374ed350ab388` (SHA-256 of sorted unique addresses joined by newlines, no trailing newline) — matches the manifest `borrowerSetSha256`; a mismatch stops the run as FAILED |
| Previous read B0 | block 26697946, hash `0x1c0109f8e31bf780adca7a1bb7594c365ed3444505fff0d91903275039db6453`, block time 2026-12-23 20:47:35 PST |
| Current read B1 | block 26698245, hash `0x3bcc84dfaf8c7d2fca5a5c8f1f5b7a31f99409d7096198efeeac6d86cf4e7e16`, block time 2026-12-23 21:47:35 PST |
| Read window | 3600 seconds (1 hours) between B0 and B1 |
| Health/debt read | `getUserAccountData` on the Aave V3 Pool through Multicall3, 250 accounts per batch, 367 batches per pass, 91,750 read in both passes, 0 failed, read 2026-12-23 21:50:24 PST (2026-12-24T05:50:24.848Z) |
| RPC hosts | `mainnet.gateway.tenderly.co`, `eth.drpc.org`, `eth-mainnet.public.blastapi.io`, `ethereum-rpc.publicnode.com` (rotating, paced; publicnode returned HTTP 403 on some historical B0 batches and was cooled down; the other three answered all batches) |
| Enrichment | block 26698245; 69 reserves, 46 eMode categories, 64 Chainlink sources, 5,236 pre-enrichment A/B/C candidates x configuration + reserve balances (10700 reserve rows, 0 failed), read 2026-12-23 21:55:59 PST; after the no-finite-previous-health rule the scored A/B/C set is 5234 accounts |
| Quotes | QuoterV2 at block 26698245, 384 Uniswap V3 pools, 44 pool mid gaps, gas 0.0823 gwei on `ethereum-rpc.publicnode.com`, read 2026-12-23 22:01:26 PST; 5234 accounts planned, 5236 quoted |
| Governance lookback | PoolConfigurator logs blocks 26691046 to 26698245 (7200 blocks), 20 events, 0 affecting liquidation terms, 0 failed chunks |

The digest was verified before any use of the list, and the list count and uniqueness were checked (91,750 lines, 91,750 unique). No figure in this report comes from a failed read.

## 3. Method

**ETA.** Same linear method as `src/crossing-eta.ts`: at 18-decimal bigint precision, `fallPerHour = (healthStart - healthNow) * 3,600,000 / windowMs`, and `ETA hours = (healthNow - 1.00) * windowMs / ((healthStart - healthNow) * 3,600,000)`. ETA time is anchored at the B1 block timestamp. An account below 1.00 at B1 carries ETA 0 and ETA time = B1 block time with status `ALREADY_BELOW_1.00`. A 1-hour window is short for slow interest-only drift; ETA is arithmetic, not a prediction.

**Buckets.** A: health below 1.00 at B1 with real debt, split by debt >= $100,000, $1,000 to under $100,000, and under $1,000. B: health 1.00 or above and falling (B0 health greater than B1 health), ETA <= 168 hours (7 days) then 168 < ETA <= 720 hours (30 days). C: health 1.00 or above and falling, ETA > 720 hours, ranked by the score and top 100 kept. D: zero debt, flat or rising health, no finite previous health (zero debt at B0 then debt at B1, so no fall rate can be computed), or FAILED. A failed health read never becomes zero and is reported separately.

**Score.** The 11 weighted components of the 12-indicator ranking ([indicators-2026-12-23.md](indicators-2026-12-23.md) section 12), weights summing to 100: swap depth 18, net bonus 14, required move vs volatility 14, oracle 10, Aave mechanics 10, debt vs collateral volatility 7, concentration 6, competition 6, dormancy 5, cost to act 5, governance 5. Score = 100 x sum(weight x component for known components) / sum(weight for known components). A component that cannot be read at B1 is marked UNKNOWN with its reason in `unknownIndicators` and excluded from the score; `knownWeight` names the weight behind the score. No guess is entered for an UNKNOWN.

Component inputs used from chain reads at B1: chosen best usable collateral (highest net-rate holding covering the planned seized value at the close factor; 50% close, full close at health <= 0.95 or position under $2,000); reserve bonus and liquidation protocol fee from the reserve configuration; eMode category bonus; frozen and paused flags; Aave oracle prices; Chainlink source status and pool mid deviation; planned repay and seized size; live QuoterV2 shortfall at the seized token amount; live gas price and Aave flash 5 bps (Balancer 0 bps up to 1,230.17 WETH); debt growth over the 1-hour snapshot; PoolConfigurator lookback. The 30-day worst 24h falls (ETH 20.734%, BTC 20.963%, LINK 19.179%, AAVE 23.405%, UNI 25.961%, XAU 4.592%) are the S5 reads in the indicator ranking (2026-12-23 18:05-18:06 PST).

## 4. Bucket A — below 1.00 now (1243 accounts, $40.57 debt)

A1 (debt >= $100,000): **0**. A2 ($1,000 to under $100,000): **0**. A3 (under $1,000): **1243**, total debt $40.57. No account with debt of $1,000 or more was below health 1.00 at block 26698245. The sub-$1,000 accounts are dust positions. 2 of the 1243 A accounts have zero collateral value (totalCollateralBase = 0, health 0): they carry real debt but nothing can be seized, so swap, bonus, oracle, mechanics, debt-vs-collateral, concentration, competition and cost are marked UNKNOWN for them and their score uses the remaining known weights only.

Top 10 in A by debt (all in A3):

| # | Address | Health | Debt USD | Hourly health change | ETA hours | ETA time (PT) | Score | Known weight | UNKNOWN indicators |
| ---: | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | --- |
| 1 | `0xae9f7554…51a9` | `0.000000000000000000` | 14.72 | `0.000000000000000000` | 0.000000 | 2026-12-23 21:47:35 PST | 89.6 | 24/100 | swap, bonus, oracle, mech, debtcoll, conc, comp, cost |
| 2 | `0x69fc3fdf…b978` | `0.000000000804693341` | 9.82 | `-0.000000000000004179` | 0.000000 | 2026-12-23 21:47:35 PST | 86.5 | 100/100 | none |
| 3 | `0xd5e72ab3…916b` | `0.000000000000000000` | 6.28 | `0.000000000000000000` | 0.000000 | 2026-12-23 21:47:35 PST | 100 | 24/100 | swap, bonus, oracle, mech, debtcoll, conc, comp, cost |
| 4 | `0xd3754b41…880c` | `0.000089307700501195` | 0.56 | `-0.000000000389969552` | 0.000000 | 2026-12-23 21:47:35 PST | 77.1 | 100/100 | none |
| 5 | `0x10d311b0…fdcd` | `0.959174650077364641` | 0.35 | `-0.000005425452220608` | 0.000000 | 2026-12-23 21:47:35 PST | 51.2 | 100/100 | none |
| 6 | `0x08663e96…1651` | `0.999798623960081917` | 0.28 | `0.000147098904294479` | 0.000000 | 2026-12-23 21:47:35 PST | 59.6 | 100/100 | none |
| 7 | `0xce3e7be3…8400` | `0.000084298075571322` | 0.22 | `-0.000000000433291099` | 0.000000 | 2026-12-23 21:47:35 PST | 63.9 | 100/100 | none |
| 8 | `0x6877331f…fdcc` | `0.930560791944633112` | 0.20 | `0.008299221173954664` | 0.000000 | 2026-12-23 21:47:35 PST | 71.3 | 100/100 | none |
| 9 | `0xb48e615e…b6ad` | `0.397139454266868065` | 0.14 | `0.003542802316646312` | 0.000000 | 2026-12-23 21:47:35 PST | 87.8 | 100/100 | none |
| 10 | `0x42c94ba4…65ea` | `0.881976181995410101` | 0.11 | `0.005759993041271135` | 0.000000 | 2026-12-23 21:47:35 PST | 84.1 | 100/100 | none |

## 5. Bucket B — about to change over (1280 accounts, $286,182,091.57 debt)

B7 (ETA <= 168 hours): **943**. B30 (168 < ETA <= 720 hours): **337**.

Top 10 in B7 by soonest ETA:

| # | Address | Health | Debt USD | Hourly health change | ETA hours | ETA time (PT) | Score | Known weight | UNKNOWN indicators |
| ---: | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | --- |
| 1 | `0xe977fe44…46fd` | `1.001395692100074855` | 0.00 | `-0.006599595924716077` | 0.211481 | 2026-12-23 22:00:16 PST | 55.2 | 86/100 | move |
| 2 | `0x68e7e729…8264` | `1.010246689481770937` | 13,279,569.90 | `-0.020728945292024015` | 0.494317 | 2026-12-23 22:17:14 PST | 53.4 | 86/100 | move |
| 3 | `0xa3956ea1…7c05` | `1.387523973527369058` | 279,656.18 | `-0.673735846784464807` | 0.575186 | 2026-12-23 22:22:05 PST | 64.5 | 100/100 | none |
| 4 | `0x86eac3d4…5e10` | `1.443459208587252531` | 71,715.48 | `-0.535410662919017955` | 0.828259 | 2026-12-23 22:37:16 PST | 65.7 | 100/100 | none |
| 5 | `0x3cb9e90f…a9b9` | `1.243127244716737878` | 4,433.02 | `-0.145618848194569776` | 1.669613 | 2026-12-23 23:27:45 PST | 74.1 | 100/100 | none |
| 6 | `0xd98811a5…fcc5` | `1.604965892469408737` | 26,465.68 | `-0.325300251974569517` | 1.859715 | 2026-12-23 23:39:09 PST | 72.7 | 100/100 | none |
| 7 | `0xb81d2838…dd2d` | `1.893040457236355571` | 190,038.92 | `-0.339652294016032963` | 2.629278 | 2026-12-24 00:25:20 PST | 64.9 | 100/100 | none |
| 8 | `0x6f77b6ef…4599` | `1.487983849183606734` | 141,655.71 | `-0.130896806654048652` | 3.728004 | 2026-12-24 01:31:15 PST | 69.4 | 100/100 | none |
| 9 | `0x64362046…a85d` | `1.040151535336042096` | 0.00 | `-0.009367585572621120` | 4.286220 | 2026-12-24 02:04:45 PST | 75 | 86/100 | move |
| 10 | `0x4f2a3359…1f70` | `2.135310705683494320` | 135,262.09 | `-0.246940443850665379` | 4.597508 | 2026-12-24 02:23:26 PST | 68.5 | 100/100 | none |

Top 10 in B30 by soonest ETA:

| # | Address | Health | Debt USD | Hourly health change | ETA hours | ETA time (PT) | Score | Known weight | UNKNOWN indicators |
| ---: | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | --- |
| 1 | `0x29cc2366…1c77` | `1.692003710512411137` | 0.36 | `-0.004074693858604298` | 169.829620 | 2026-12-30 23:37:21 PST | 65.3 | 100/100 | none |
| 2 | `0x4665342c…0bf5` | `8.980781032134872984` | 677.81 | `-0.046980034490952599` | 169.876014 | 2026-12-30 23:40:08 PST | 79.3 | 86/100 | move |
| 3 | `0xbabbb7a7…9887` | `1.211806742540674368` | 2,753.91 | `-0.001238318113296597` | 171.043886 | 2026-12-31 00:50:12 PST | 61.7 | 100/100 | none |
| 4 | `0xbc2053df…0c1c` | `1.310414967043414532` | 0.23 | `-0.001812176407579699` | 171.294011 | 2026-12-31 01:05:13 PST | 74.9 | 86/100 | move |
| 5 | `0xfed5b6f6…aa4e` | `26.595586547088229299` | 4.11 | `-0.149326847034651036` | 171.406462 | 2026-12-31 01:11:58 PST | 77.5 | 100/100 | none |
| 6 | `0xf9d51e72…e841` | `2.653007889755914808` | 1.61 | `-0.009638219625893147` | 171.505522 | 2026-12-31 01:17:54 PST | 75.6 | 86/100 | move |
| 7 | `0x29d818cd…3707` | `1.546153846153846153` | 0.00 | `-0.003179487179487180` | 171.774193 | 2026-12-31 01:34:02 PST | 67.1 | 100/100 | none |
| 8 | `0x95a466a8…56e6` | `1.477855068590371867` | 10,380.34 | `-0.002773596319539761` | 172.287172 | 2026-12-31 02:04:48 PST | 64.2 | 100/100 | none |
| 9 | `0x2facd1c1…e1cc` | `1.716567507391320217` | 0.00 | `-0.004131877153553991` | 173.424204 | 2026-12-31 03:13:02 PST | 47.3 | 100/100 | none |
| 10 | `0x7ef7d396…a024` | `5.643376501989031868` | 0.49 | `-0.026737161471094234` | 173.667519 | 2026-12-31 03:27:38 PST | 75 | 100/100 | none |

Top 10 in B (both sub-buckets) by debt:

| # | Address | Health | Debt USD | Hourly health change | ETA hours | ETA time (PT) | Score | Known weight | UNKNOWN indicators |
| ---: | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | --- |
| 1 | `0xc70ad21c…3810` | `1.069684575370772099` | 78,918,014.17 | `-0.005914961488589433` | 11.781070 | 2026-12-24 09:34:26 PST | 62.9 | 100/100 | none |
| 2 | `0x2bd72f8f…fb82` | `1.069748055908842848` | 31,696,129.22 | `-0.006052275211890852` | 11.524270 | 2026-12-24 09:19:02 PST | 62.9 | 100/100 | none |
| 3 | `0x7055b17a…ea94` | `5.243112557128580569` | 19,154,671.54 | `-0.047203458660461962` | 89.889865 | 2026-12-27 15:40:58 PST | 54 | 86/100 | move |
| 4 | `0x2269ce27…3588` | `1.070314422016065118` | 16,040,095.52 | `-0.009051528986266675` | 7.768236 | 2026-12-24 05:33:40 PST | 62.9 | 100/100 | none |
| 5 | `0x34d1231f…4ac1` | `1.070511407605733121` | 15,694,703.09 | `-0.006031326925290658` | 11.690861 | 2026-12-24 09:29:02 PST | 62.8 | 100/100 | none |
| 6 | `0x8d539036…639a` | `1.820584208641394839` | 15,285,261.41 | `-0.016391846692696189` | 50.060510 | 2026-12-25 23:51:12 PST | 55.1 | 86/100 | move |
| 7 | `0xc3fe8b63…31e4` | `1.069040096233485767` | 14,832,777.20 | `-0.007030206920776544` | 9.820492 | 2026-12-24 07:36:48 PST | 63.2 | 100/100 | none |
| 8 | `0x68e7e729…8264` | `1.010246689481770937` | 13,279,569.90 | `-0.020728945292024015` | 0.494317 | 2026-12-23 22:17:14 PST | 53.4 | 86/100 | move |
| 9 | `0xa5a1f624…3b5d` | `1.070236652245681269` | 7,507,465.27 | `-0.006691694167698434` | 10.496094 | 2026-12-24 08:17:20 PST | 70.3 | 100/100 | none |
| 10 | `0x1e2799e0…a6a5` | `1.054414088778969398` | 6,435,203.09 | `-0.000300989114291278` | 180.784241 | 2026-12-31 10:34:38 PST | 57.9 | 100/100 | none |

## 6. Bucket C — best of the rest (top 100 of 2711 falling accounts with ETA > 30 days)

Kept 100 accounts hold $972,778.09 of debt. Top 10 by score:

| # | Address | Health | Debt USD | Hourly health change | ETA hours | ETA time (PT) | Score | Known weight | UNKNOWN indicators |
| ---: | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | --- |
| 1 | `0x08c4dfcb…9280` | `14.465098012636206094` | 5.75 | `-0.000075410798410854` | 178556.629771 | 2047-05-07 19:25:22 PDT | 89.7 | 86/100 | move |
| 2 | `0xb657f542…5f7e` | `9.629631328579274007` | 1,065.90 | `-0.000012627237430527` | 683414.038585 | 2104-12-10 11:49:53 PST | 89.1 | 86/100 | move |
| 3 | `0x3ed95ba2…3992` | `7.078198761443788534` | 20,511.54 | `-0.000029656399350201` | 204954.036721 | 2050-05-11 16:49:47 PDT | 88.7 | 86/100 | move |
| 4 | `0x4383df5d…435e` | `1.058717075250739811` | 7,667.29 | `-0.000000392904693667` | 149443.557679 | 2044-01-10 17:21:02 PST | 88.5 | 100/100 | none |
| 5 | `0xaba7adca…5bdc` | `2.438617942655427185` | 73.39 | `-0.000004945608719283` | 290887.942073 | 2060-02-29 05:44:06 PST | 88.4 | 86/100 | move |
| 6 | `0x174ee9b9…7b83` | `2.580324780527864139` | 20.08 | `-0.000018600553589465` | 84961.169189 | 2036-09-01 23:57:44 PDT | 88.4 | 86/100 | move |
| 7 | `0x4e19dd2c…336d` | `1.230358373811251649` | 14.90 | `-0.000006350435831777` | 36274.419569 | 2031-02-12 08:12:45 PST | 88.4 | 86/100 | move |
| 8 | `0x5e5eb8fa…b9f4` | `1.364963652243115359` | 5.29 | `-0.000006606094773887` | 55246.505648 | 2033-04-12 21:17:55 PDT | 88.4 | 86/100 | move |
| 9 | `0xa2a9f28e…34f8` | `1.160764612342658235` | 5.07 | `-0.000005638329901732` | 28512.807009 | 2030-03-25 23:36:00 PDT | 88.4 | 86/100 | move |
| 10 | `0xf8ef0874…6bf3` | `1.024348935992496994` | 3.70 | `-0.000004623674122710` | 5266.144487 | 2027-07-31 08:56:15 PDT | 88.4 | 86/100 | move |

## 7. Bucket D and FAILED reads

Zero debt: **63037**. Flat or rising health: **23477**. No finite previous health (zero debt at B0, debt at B1): **2**. Total D: **86516**. Chain health reads FAILED: **0**.

Indicator read failures are separate from account health reads and are never entered as zero:
- Swap quotes FAILED for **202** of the 5234 bucket A/B/C accounts (no live Uniswap V3 direct or two-hop route through WETH/USDC/USDT, a zero quote, or a reverted quote). Those accounts have `swap` UNKNOWN (weight 18), so their score uses the known weight only. Fix: add more routing hubs (for example USDe/sUSDe and GHO pools) or quote the missing pair at a deeper fee tier, then re-run `npm run buckets:quotes`.
- Per-indicator UNKNOWN counts across the 5234 scored accounts:

| Component | Weight | Known | UNKNOWN |
| --- | ---: | ---: | ---: |
| swap depth and live price impact at seized size (`swap`) | 18 | 5030 | 204 |
| net bonus after protocol fee (`bonus`) | 14 | 5232 | 2 |
| required price move vs collateral volatility (`move`) | 14 | 3584 | 1650 |
| oracle freshness / market deviation (`oracle`) | 10 | 5103 | 131 |
| Aave mechanics (eMode, frozen, paused) (`mech`) | 10 | 5232 | 2 |
| debt vs collateral volatility (`debtcoll`) | 7 | 5232 | 2 |
| concentration / shared trigger (`conc`) | 6 | 5232 | 2 |
| competition (planned net size) (`comp`) | 6 | 5030 | 204 |
| account dormancy (debt change over the 1h window) (`dorm`) | 5 | 5234 | 0 |
| cost to act (gas, flash, swap) (`cost`) | 5 | 5030 | 204 |
| governance change in lookback (`gov`) | 5 | 5234 | 0 |

- Quote failure reasons:

| Accounts | Reason |
| ---: | --- |
| 175 | no live Uniswap V3 route found at block 26698245 |
| 20 | quote returned zero |
| 7 | quote failed or reverted |

- Oracle adapter sources: the 52 exchange-rate adapter sources still FAIL `latestRoundData`; where no pool mid gap was read the oracle component is UNKNOWN (fix: read the adapter rate or underlying feed). The two ONE USD feeds remain UNKNOWN; neither asset can be collateral (LT 0, bonus 0).

## 8. Limits and what needs Chenzo

- One 1-hour window (B0 block 26697946 to B1 block 26698245) at one snapshot. A short window makes the linear ETA noisy for accounts whose health barely moved; a 30-day hourly series for all 91,750 accounts was not read.
- The score uses a single chosen collateral and the largest debt asset for the swap quote; multi-collateral and multi-debt accounts use the best usable collateral and largest debt position as a proxy and are marked by their components.
- Competition assumes no same-block bundle is armed (`NOT READ`), so planned net above $1,000 scores 0 on `comp`.
- Dormancy uses the 1-hour debt change only; 7-day activity is NOT READ.
- Swap quotes are live at block 26698245; a shortfall measured at a 1-hour-old block is not a guarantee at send time.
- Chenzo decisions unchanged: weETH/WETH 0.05% pool allowlist, depth-capped sizing, same-block bundle readiness, long-tail reserves, oracle adapter reads, owner floors.
- Bucket C top 100 is ranked by the normalized score alone, so small-debt accounts can rank high: the competition component rewards a planned net at or below $10 as uncontested, and some accounts carry UNKNOWN `move` (collateral outside the six measured 30-day feed histories). Read the Known weight and UNKNOWN columns with each row; 80 of the top 100 carry `move` UNKNOWN (known weight 86/100).

## 9. Files

- `state/borrowers-buckets.json`: full machine-readable result (all A rows, all B rows, C top 100, counts, per-indicator UNKNOWN reasons).
- `data/discovery/borrower-buckets-2026-12-23.json.gz`: compressed copy of the same JSON for the repository.
- `scripts/borrower-buckets-scan.mjs`: two-block health/debt read with digest check and checkpointing.
- `scripts/borrower-buckets-enrich.mjs`: reserve, eMode, oracle source, governance and per-account holdings reads.
- `scripts/borrower-buckets-quotes.mjs`: Uniswap V3 pool map, mid gaps, gas price and QuoterV2 quotes.
- `scripts/borrower-buckets-score.mjs`: buckets, ETA, score and this report.
- `scripts/borrower-buckets-lib.mjs`: shared checkpoint, configuration and planned-close helpers.
