# Aave V3 liquidation target indicators, ranked (2026-12-23, m330)

This document ranks the indicators that pick winning Aave V3 Ethereum mainnet liquidation targets, beyond health factor (HF) and its linear time-to-1.00 estimate. It covers the 12 areas Chenzo asked for on 2026-12-23 and builds on `src/mainnet-oracle.mjs` (m331) feed statuses and the money-route canon (m332). It changes no money path, key, contract or deploy gate.

Every number carries its source key and PT read time. Keys S1 to S6 are live reads pinned at block 26,697,065; repo documents keep their own read times. A failed read is marked FAILED with the fix; an unread item is marked NOT READ, never zero or empty. Addresses are shortened to 8 hex characters; full values are in the chat probe outputs and the cited repo files, so no unknown full address enters `docs/`.

## What was read and when

| Key | What was read | Block or window | Source | PT read time |
| --- | --- | --- | --- | --- |
| S1 | Pool, oracle, DataProvider: 69 reserves, 97 watchlist accounts, 78 accounts with reserve holdings (HF ≤1.10), 64 unique Chainlink feed statuses, gas price, ETH/USD | 26,697,065 (block time 2026-12-23 17:50:47 PST) | publicnode, tenderly | 17:50:49-17:57:26 PST |
| S2 | Focus-25 reserve holdings, 14-reserve DataProvider vs Pool config check, flash-loan premium | 26,697,065 | publicnode, tenderly | 18:00:32-18:01:45 PST |
| S3 | Uniswap V3 factory pools, slot0 mids, QuoterV2 quotes, Balancer Vault balances | 26,697,065 | publicnode, tenderly | 18:03:11-18:08:53 PST |
| S4 | Chainlink `feeds-mainnet.json` reference directory, 305 feeds, HTTP 200 | n/a | chain.link data directory | 18:04:07 PST |
| S5 | 30-day Chainlink round history for the 6 directly readable feeds | latest at read | publicnode, tenderly | 18:05:22-18:06:47 PST |
| S6 | PoolConfigurator governance logs, 7,066 blocks, 20 logs, 0 gaps | 26,690,000-26,697,065 | tenderly, 500-block chunks | 18:19:50 PST |
| S7 | Repo documents listed under Sources; each keeps its own PT read time | as cited | repo | as cited |

Block facts (S1, 17:50:49 PST): block 26,697,065 timestamp 1798077047; ETH/USD oracle price $1,528.20488496; gas price 74,384,501 wei = 0.074384501 gwei; 69 reserves; 97 watchlist accounts; 45 frozen reserves; 0 paused. Canon facts (S7, m332, fetched 2026-12-23 15:35:56-15:36:28 PST): close factor 50%, full close at HF ≤0.95 or position below $2,000 (A05-1, A05-2); bonus in bps (A06-1); Aave flash premium 5 bps, 100% to protocol (A08-1, A08-2); 8 decimals for USD prices (A09-1); Aave V3.7 oracle sentinel removed (A09-2); Aave parameters page defaults to V4 (A10-1); Chainlink heartbeat/deviation and AggregatorV3 interface (C03-1, C04-1, C05-1).

### Corrections to the brief and earlier documents

- **Watchlist size is 97, not 95.** `watchlist.json` holds 97 accounts at block 26,645,822 (S7 C49, read 2026-12-16 14:17:41 PST; count confirmed by S1 at 17:50:49 PST). The live read finds 97 checked, 85 with debt, 12 with zero debt (HF null), **0 below HF 1.00, 20 below 1.02 (not 21)**, 49 at or below 1.05, and 78 at or below 1.10. Total debt of the 85 is $1,870,801,841.46 (S1).
- **The full-history scan ends at block 26,695,631, not 26,695,000.** It covers blocks 16,291,127-26,695,631: 10,404,505 blocks in 209 of 209 chunks with 0 failed, 955,442 Borrow logs, 91,750 unique borrowers; manifest `data/discovery/aave-history-scan-2026-12-23.json` (S7 C44, read 2026-12-23 13:01:23-13:18:35 PST).
- **"Upward of 10%" does not exist for the accounts we watch.** The highest nominal bonus is 10.00% on 5 frozen, LTV-0 reserves (UNI, STG, KNC, FXS, eBTC); none of the 20 near-line or 25 focus accounts holds one (S1/S2 held rows, 17:50-18:01 PST). The 6 directly readable feeds (S1) are ETH/USD, LINK/USD, AAVE/USD, UNI/USD, BTC/USD and XAU/USD; UNI is one of the 10% reserves but has no watched holder.
- **Near-line accounts earn 1.00% eMode bonus, not 5%.** All 20 accounts below HF 1.02 are in eMode 1 (19) or eMode 26 (1); both categories set a 1.00% liquidation bonus (S1 17:50:49 PST). m283 and m286 assumed a 5% bonus for these accounts (C39, C41); the true 50% close gross bonus is $533,286.45 and net after protocol fee $476,990.39, not about 5x that (S1).
- **Focus accounts are mostly eMode 0.** 24 of 25 focus accounts are eMode 0 and one (`0xee282645…`) is eMode 26; 13 hold WETH as best collateral at 5% nominal / 4.00% net, but tBTC and cbETH pay 7.5% nominal / 6.75% net, LINK 7% / 6.30%, and eMode 26 pays 1.00% / 0.90% (S1/S2).
- **Ranking best collateral by rate alone can pick a holding too small to cover the seizure.** At the 50% close, `0x79792c51…` holds only 1,739 LINK ($13,441) against $395,184 of LINK needed, so the bulk must use USDT at 4.05% net; `0x9ff679ef…` holds 0 usable cbETH and must use WETH at 4.00% net (not cbETH 6.75%); `0x360b9df7…` holds 0 WETH and must use USDC at 3.60% net; `0x38e3c92a…` holds $107 of WETH and must use WBTC at the same 4.00% net (S2 recompute, 18:01:45 PST). After this capacity check, focus-25 50% close totals are gross $4,071,575.22, protocol fee $801,428.39, net $3,270,146.83, not the rate-only gross $4,083,945.83 / net $3,281,862.17.
- **Same-asset collateral and debt cancel price risk.** `0xacf3e66f…` holds LINK collateral against LINK debt (HF 1.03676) and `0xe4d85925…` holds USDC against USDC (HF 1.102468) (S2 18:01:45 PST). A LINK or USDC price move does not change their HF; only interest accrual or a threshold change does. A "1 - 1/HF" fall figure is invalid for them and is marked "price cancels" below.

## Ranked indicator list

Weights sum to 100. They are a proposed ranking for the next scorer, not a code change; area 12 is the scoring model that combines them. Evidence and calculations are in the matching sections.

| Rank | Indicator (area number) | Weight | Why it ranks here (S1-S6, 2026-12-23 17:50-18:19 PST) |
| --- | --- | --- | --- |
| 1 | Swap depth and live price impact at the seized size (2) | 18 | Shortfall runs from 9.9 bps at 100 wstETH to 8,436 bps at 4,000 wstETH; a full 50% close of the largest focus account cannot be sold at any size tested. Depth decides whether the nominal bonus becomes dollars. |
| 2 | Net bonus and expected payout after protocol fee (1) | 14 | Net rates range from 0.90% (eMode 1/26 near-line) to 6.75% (tBTC, cbETH, cbBTC, PYUSD, AAVE) and 7.65% (USDe, sUSDe); 5 reserves pay 10% nominal but hold no watched collateral. Fee takes 10% or 20% of the bonus. |
| 3 | Required price move and collateral volatility against the linear ETA (4) | 14 | 15 of 20 near-line accounts sit within 0.21% of 1.00, yet 0 crossed in 4.08 days; ETH fell 11.92% in one hour and 20.73% in 24 hours in the last 30 days. Linear ETA missed direction on `0xc70ad21c…`. |
| 4 | Oracle freshness, market deviation and update rules (6) | 10 | 69 of 69 Aave prices succeeded; 6 of 64 sources are OK, 52 FAILED on `latestRoundData` revert (rate adapters), 6 UNKNOWN (4 resolved by directory, 2 stay UNKNOWN); pool mids sit -32.5 to +38.3 bps from Aave oracle. |
| 5 | Aave mechanics: eMode, frozen reserves, caps, close factor, partial liquidation (10) | 10 | eMode cuts near-line bonus from 7% to 1%; 45 of 69 reserves are frozen; tBTC is frozen yet seizable; close factor limits all 20 near-line and 25 focus accounts to 50%; 164 of 2,593 near-line accounts were already partly liquidated. |
| 6 | Debt versus collateral volatility, separately (5) | 7 | The 20 near-line accounts are WETH debt against ETH-correlated collateral: ETH/USD cancels, basis risk is unmeasured. The 6 large focus accounts are WETH collateral against stable debt: one -7.1% WETH hour crosses $153,998,947.75 of debt. |
| 7 | Concentration and single-asset bursts (9) | 6 | Top 2 near-line accounts are 63.5% of near-line debt; 6 focus accounts are 87.8% of focus debt; all 20 near-line can cross on a 1.96% basis move; a single pool side of $5.9M cannot absorb 15,000 weETH. |
| 8 | Competition from historical liquidation events (11) | 6 | 7,071 events in 30 days, 8 of 20 winners: events ≥$10 were won in the crossing block (median gap 0), dust was not; 591 multi-liquidation txs (max 48); recent 100k blocks had 36 winners, all EOAs. |
| 9 | Account dormancy and activity (8) | 5 | 7 of 9 tracked focus accounts added debt in 35.6 hours (+15.6% to +17.5% for six); tBTC account moved +0.06% in 35.6 hours; linear ETA of 282 hours for `0xc70ad21c…` was contradicted by a rising HF. |
| 10 | Cost to act: gas plus flash plus swap against the bonus (3) | 5 | Gas is $0.13-$0.17 at live 0.074 gwei and $53.62-$69.08 at 30 gwei; flash is 5 bps on Aave and 0 bps on Balancer (WETH capacity $1.88M); swap dominates cost, not gas. Dust of $14.12 cannot clear 30 gwei gas. |
| 11 | Governance change watch (7) | 5 | 20 PoolConfigurator logs in 7,066 blocks: 16 borrow caps cut in one tx plus 3 more; no LT, bonus, fee, eMode, freeze or pause change. Future LT/bonus changes reset every score. |
| | **Total** | **100** | Area 12 combines these into a 0-100 score; worked scores: `0xc70ad21c…` 77.2, `0x5fbfd828…` 71.0, `0xca686974…` 63.4, `0xee282645…` 61.8. |

## 1. Per-pair liquidation bonus and expected payout in USD

Reserve settings are from S1 (17:50:49 PST) and cross-checked against the DataProvider for 14 key reserves at S2 (18:00:32 PST, all 14 MATCH). Net rate is the nominal bonus minus the protocol fee. The 69 reserves split by nominal bonus in bps (S1 17:50:49 PST): 11000 x 5, 10900 x 2, 10850 x 4, 10830 x 2, 10800 x 2, 10750 x 25, 10700 x 2, 10600 x 4, 10500 x 5, 10450 x 4, 0 x 14. The 5 reserves at 10.00% are UNI, STG, KNC, FXS and eBTC, all frozen, LTV 0, LT 0; the 14 reserves at 0 bps all have LT 0 (GHO, RPL, crvUSD, RLUSD, USDtb, mUSD, USDG, USAT and PT tokens), so they cannot be seized as collateral.

| Reserve | LTV / LT | Nominal bonus | Protocol fee | Net to liquidator | eMode category | State | Note (S1 17:50:49 PST) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| WETH | 81.00% / 84.00% | 5.00% | 20% | 4.00% | 1 | active | flash loan on; borrow cap 1,884,993 |
| wstETH | 79.00% / 82.00% | 6.00% | 20% | 4.80% | 1 | active | borrow cap 2,264 |
| WBTC | 81.00% / 85.00% | 5.00% | 20% | 4.00% | 0 | active | borrow cap 843 |
| weETH | 78.00% / 81.00% | 7.00% | 10% | 6.30% | 1 | active | in eMode 1; category 26 also holds it |
| cbETH | 75.00% / 79.00% | 7.50% | 10% | 6.75% | 1 | active | highest ETH-correlated net rate |
| cbBTC | 81.00% / 85.00% | 7.50% | 10% | 6.75% | 0 | active | borrow cap 118 |
| LINK | 0.00% / 71.00% | 7.00% | 10% | 6.30% | 0 | active | no LTV; collateral only |
| tBTC | 0.00% / 78.00% | 7.50% | 10% | 6.75% | 0 | frozen | held by `0x5fbfd828…` |
| USDT | 0.00% / 78.00% | 4.50% | 10% | 4.05% | 0 | active | borrow cap 1,973,751,062 |
| USDC | 0.00% / 78.00% | 4.50% | 20% | 3.60% | 0 | active | borrow cap 2,353,143,221 |
| DAI | 0.00% / 77.00% | 5.00% | 20% | 4.00% | 0 | active | borrow cap 93,361,467 |
| AAVE | 69.00% / 76.00% | 7.50% | 10% | 6.75% | 0 | active | LTV above 0 |
| USDe | 0.00% / 75.00% | 8.50% | 10% | 7.65% | 0 | active | highest net rate in reviewed reserves |
| sUSDe | 0.00% / 75.00% | 8.50% | 10% | 7.65% | 0 | active | same as USDe |
| XAUt | 0.00% / 75.00% | 6.00% | 10% | 5.40% | 0 | active | gold |
| PYUSD | 0.00% / 78.00% | 7.50% | 10% | 6.75% | 0 | active | stablecoin collateral |

### eMode categories that change the payout

46 categories exist (ids 0-45; S1 17:50:49 PST). The ones with a non-zero rate or a watched holder are below. eMode 1 and 26 set 1.00% bonus for every collateral in the category, overriding the reserve bonus: weETH falls from 7.00% to 1.00% (0.90% net), wstETH from 6.00% to 1.00% (0.80% net), cbETH from 7.50% to 1.00% (0.90% net).

| eMode id | Label | LTV / LT | Bonus | Reserves reporting this reserve-level category |
| --- | --- | --- | --- | --- |
| 1 | ETH correlated | 93% / 95% | 1.00% | WETH, wstETH, cbETH, rETH, weETH, osETH, ETHx (7 reserves; S1) |
| 26 | weETH/wstETH ETH Correlated | 93% / 95% | 1.00% | category exists; held by `0xee282645…` (S1/S2) |
| 2 | sUSDe Stablecoins | 90% / 92% | 1.04% | sUSDe (S1) |
| 11 | USDe Stablecoin | 90% / 93% | 1.02% | USDe (S1) |
| 33 | syrupUSDT Stablecoins | 90% / 92% | 1.04% | syrupUSDT (S1) |
| 36 | PT_sUSDe_7MAY2026 Stablecoins | 90% / 92% | 1.042% | PT-sUSDe-7MAY2026 (S1) |
| 40 | LINK / USDC / USDT | 66% / 71% | 1.07% | LINK (S1) |
| 41 | EURC / USDC / USDT / GHO | 75% / 78% | 1.05% | EURC (S1) |
| 42 | rsETH / USDC / USDT | 75% / 78% | 1.075% | rsETH (S1) |
| 43 | XAUt / USDC / USDT / GHO | 70% / 75% | 1.06% | XAUt (S1) |

Only category 1 is the reserve-level category for 7 reserves; the other categories are listed because the category exists in `eModes` (S1).

### Near-line 20: HF below 1.02 (S1 17:50:49 PST; holdings and bonus 18:00-18:01 PST)

All 20 have WETH debt and 50% close factor (HF > 0.95, debt > $2,000; S7 C46 A05-1). Best usable collateral is weETH (0.9% net, fee 10%) except where shown. `0xca686974…` ties cbETH and weETH at 0.9% net, but its cbETH holding is $2.69M against a $26.2M seizure, so weETH ($38.7M held) is the usable collateral. Every near-line choice passes the capacity check at 50% close (S1/S2 recompute, 18:01:45 PST).

| Account | HF | Debt USD | eMode | Best collateral, net rate | 50% repay USD | Net bonus USD | Move to 1.00 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `0xe83f5962…` | 1.000834 | 3,396,440.76 | 1 | weETH 0.90% | 1,698,220.38 | 15,283.98 | 0.08% |
| `0x47f6604c…` | 1.000836 | 1,720,944.97 | 1 | weETH 0.90% | 860,472.49 | 7,744.25 | 0.08% |
| `0x6ddb8eac…` | 1.000875 | 1,530,199.14 | 1 | weETH 0.90% | 765,099.57 | 6,885.90 | 0.09% |
| `0x25d84ad4…` | 1.000896 | 1,742,705.29 | 1 | weETH 0.90% | 871,352.65 | 7,842.17 | 0.09% |
| `0x35cc2dea…` | 1.000900 | 1,676,014.92 | 1 | weETH 0.90% | 838,007.46 | 7,542.07 | 0.09% |
| `0xafbf278e…` | 1.000903 | 1,245,827.30 | 1 | weETH 0.90% | 622,913.65 | 5,606.22 | 0.09% |
| `0x4998ff53…` | 1.000906 | 1,596,091.52 | 1 | weETH 0.90% | 798,045.76 | 7,182.41 | 0.09% |
| `0xd37505ca…` | 1.000942 | 1,859,964.69 | 1 | weETH 0.90% | 929,982.34 | 8,369.84 | 0.09% |
| `0x1b579989…` | 1.000978 | 3,907,203.35 | 1 | weETH 0.90% | 1,953,601.68 | 17,582.42 | 0.10% |
| `0x91cfaced…` | 1.001218 | 974,853.99 | 1 | wstETH 0.80% | 487,427.00 | 3,899.42 | 0.12% |
| `0xb9ab2491…` | 1.001276 | 229,401.07 | 1 | weETH 0.90% | 114,700.53 | 1,032.30 | 0.13% |
| `0x1a557354…` | 1.001425 | 1,817,061.32 | 1 | weETH 0.90% | 908,530.66 | 8,176.78 | 0.14% |
| `0xe264b8fc…` | 1.001504 | 765,820.14 | 1 | weETH 0.90% | 382,910.07 | 3,446.19 | 0.15% |
| `0x525fa73b…` | 1.001630 | 238,935.81 | 1 | weETH 0.90% | 119,467.90 | 1,075.21 | 0.16% |
| `0xba482cae…` | 1.002087 | 291,033.62 | 1 | weETH 0.90% | 145,516.81 | 1,309.65 | 0.21% |
| `0xe37ef305…` | 1.010459 | 4,959,983.89 | 1 | wstETH 0.80% | 2,479,991.94 | 19,839.94 | 1.04% |
| `0x2de2ee91…` | 1.010976 | 6,915,581.20 | 1 | weETH 0.90% | 3,457,790.60 | 31,120.12 | 1.09% |
| `0xbc812f5b…` | 1.015173 | 4,062,976.71 | 1 | weETH 0.90% | 2,031,488.36 | 18,283.40 | 1.49% |
| `0xca686974…` | 1.018842 | 51,908,429.50 | 1 | weETH 0.90% (cbETH tie, $2.69M) | 25,954,214.75 | 233,587.93 | 1.85% |
| `0xee282645…` | 1.019979 | 15,817,821.33 | 26 | weETH 0.90% | 7,908,910.66 | 71,180.20 | 1.96% |
| **Total** | | **106,657,290.50** | | | **53,328,645.25** | **476,990.39** | |

Totals from S1: 50% repay $53,328,645.25; gross bonus $533,286.45; protocol fee $56,296.06; net $476,990.39. Collateral holdings across the 20 (S1, S2): weETH 18, wstETH 6, WETH 1, cbETH 1. The five accounts with a move above 0.21% hold $83,664,792.62 of the $106,657,290.50 near-line debt; the 15 accounts within 0.21% hold $22,992,497.88. `0xca686974…` is 48.7% of near-line debt and top two are 63.5%.

### Focus 25: partly liquidated accounts, top rows by net bonus (S2 18:00:32-18:01:45 PST)

Focus-25 total debt is $175,452,765.90; 50% repay $87,726,382.95. After the capacity check, the usable 50% close totals are gross bonus $4,071,575.22, protocol fee $801,428.39 and net bonus $3,270,146.83 (S2 recompute, 18:01:45 PST). That is 24 eMode 0 accounts and 1 eMode 26 account. The table below uses the best collateral that the account actually holds in the amount needed at 50% close.

| Account | HF | Debt USD | eMode | Best collateral | Net rate | 50% repay USD | Net bonus USD | Move to 1.00 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `0xc70ad21c…` | 1.075614 | 73,922,777.46 | 0 | WETH | 4.00% | 36,961,388.73 | 1,478,455.55 | 7.03% |
| `0x2bd72f8f…` | 1.075815 | 29,698,032.84 | 0 | WETH | 4.00% | 14,849,016.42 | 593,960.66 | 7.05% |
| `0x2269ce27…` | 1.079381 | 14,841,294.21 | 0 | WETH | 4.00% | 7,420,647.11 | 296,825.88 | 7.35% |
| `0x34d1231f…` | 1.076557 | 14,695,658.27 | 0 | WETH | 4.00% | 7,347,829.14 | 293,913.17 | 7.11% |
| `0xc3fe8b63…` | 1.076085 | 13,833,748.43 | 0 | WETH | 4.00% | 6,916,874.22 | 276,674.97 | 7.07% |
| `0xa5a1f624…` | 1.076944 | 7,007,436.54 | 0 | WETH | 4.00% | 3,503,718.27 | 140,148.73 | 7.14% |
| `0xee282645…` | 1.019979 | 15,817,821.33 | 26 | weETH | 0.90% | 7,908,910.66 | 71,180.20 | 1.96% |
| `0xf183d5af…` | 1.096786 | 1,338,975.08 | 0 | WBTC | 4.00% | 669,487.54 | 26,779.50 | 8.82% |
| `0x79792c51…` | 1.053494 | 738,662.25 | 0 | USDT (LINK only for 1,739 LINK) | 4.05% | 369,331.12 | 14,957.91 | 5.08% |
| `0x3313495b…` | 1.024272 | 680,547.86 | 0 | USDT | 4.05% | 340,273.93 | 13,781.09 | 2.37% |
| `0x5fbfd828…` | 1.183422 | 383,171.24 | 0 | tBTC (frozen) | 6.75% | 191,585.62 | 12,932.03 | 15.50% |
| `0xeea0c0e6…` | 1.047819 | 416,447.05 | 0 | WETH | 4.00% | 208,223.53 | 8,328.94 | 4.56% |

The six largest accounts (`0xc70ad21c…`, `0x2bd72f8f…`, `0x2269ce27…`, `0x34d1231f…`, `0xc3fe8b63…`, `0xa5a1f624…`) are WETH collateral against USDT (5) or USDC (1) debt; they hold $153,998,947.75 of debt, 87.77% of focus debt (S2). The highest usable net rate in focus is 6.75% on `0x5fbfd828…` (tBTC, 12.38 tBTC held, 0.5 tBTC is its 50% repay) and 6.30% on `0xacf3e66f…` (LINK collateral against LINK debt, where price cancels). `0x79792c51…` holds only 1,739 LINK ($13,441 at $7.72903135; S1) so its main collateral is USDT at 4.05% net; `0x9ff679ef…` holds no usable cbETH and uses WETH at 4.00% net ($4,776.14 at 50% close); `0x360b9df7…` holds no WETH and uses USDC at 3.60% net ($1,096.13); `0x38e3c92a…` holds $107 of WETH and uses WBTC at 4.00% net ($4,831.88).

## 2. Swap depth and price impact for the seized collateral size

A seized collateral is sold to repay the debt. The quote is only useful at the size actually seized. All pool balances and quotes below are at block 26,697,065, S3 (18:03:11-18:08:53 PST), through Uniswap V3 QuoterV2 `0x61fFE014…` and the factory `0x1F98431c…`. Shortfall is measured against Aave oracle value of input and output, so pool mid deviation and fee are already inside it. A negative shortfall means the pool pays more than the Aave oracle price (arbitrage, not a bonus).

### Pool depth (S3 18:03:11 PST)

| Pool (fee) | Pool | Token 0 side | Token 1 side | TVL |
| --- | --- | --- | --- | --- |
| WETH/USDT 0.05% | `0x11b815…` | WETH $5.93M | USDT $3.73M | $9.66M |
| WETH/USDT 0.30% | `0x4e68Cc…` | WETH $33.69M | USDT $6.43M | $40.11M |
| WETH/USDC 0.05% | `0x88e6…` | WETH $47.97M | USDC $9.19M | $57.16M |
| WETH/USDC 0.30% | `0x8ad599…` | WETH $42.70M | USDC $28.99M | $71.70M |
| WETH/USDC 0.01% | not recorded | WETH $2.16M | USDC $0.88M | $3.04M |
| wstETH/WETH 0.01% | `0x109830…` | wstETH $2.19M | WETH $1.20M | $3.39M |
| wstETH/WETH 0.05% | `0xD340…` | wstETH $0.22M | WETH $0.14M | $0.36M |
| weETH/WETH 0.01% | `0x202A…` | weETH $0.55M | WETH $2.59M | $3.13M |
| weETH/WETH 0.05% | `0x7A415B…` | weETH $1.50M | WETH $5.91M | $7.41M |
| tBTC/WETH 0.30% | `0x9794…` | tBTC $66.6k | WETH $129.7k | $196.2k |
| tBTC/WETH 0.05% | not recorded | $0 | $0 | $0 (empty) |
| LINK/WETH 0.30% | `0xa6Cc…` | LINK $7.15M | WETH $6.20M | $13.35M |
| LINK/WETH 0.05% | not recorded | not recorded | not recorded | $0.43M |
| cbETH/WETH 0.05% | `0x840D…` | cbETH $43.1k | WETH $94.5k | $137.7k |
| cbBTC/WETH 0.30% | not recorded | cbBTC $152k | WETH $92k | $244.2k |
| cbBTC/WETH 0.05% | not recorded | not recorded | not recorded | $15.3k |
| WBTC/WETH 0.05% | `0x4585…` | WBTC $15.73M | WETH $14.53M | $30.26M |
| WBTC/WETH 0.30% | `0xCBCd…` | WBTC $4.91M | WETH $21.17M | $26.08M |
| WBTC/USDT 0.05% | not recorded | WBTC $14.65M | USDT $2.19M | $16.85M |
| USDC/USDT 0.01% | `0x3416…` | USDC $6.65M | USDT $26.31M | $32.97M |

The pools that matter for focus and near-line accounts are thin on the seized-collateral side: weETH/WETH 0.05% holds $1.50M of weETH and $5.91M of WETH; wstETH/WETH 0.01% holds $2.19M of wstETH; cbETH/WETH 0.05% holds $43.1k of cbETH; tBTC/WETH 0.30% holds $66.6k of tBTC. WETH is the exception on the WETH/USDC 0.30% pool ($42.70M WETH), but the output side is USDC ($28.99M) and the debt of the six large accounts is USDT or USDC.

### Pool mid versus Aave oracle at block 26,697,065 (S3 18:03:11 PST; S1 17:50:49 PST)

| Pair | Fee | Pool mid vs Aave oracle (bps) |
| --- | --- | --- |
| WETH/USDT | 0.05% / 0.01% / 0.30% | +0.2 / -2.5 / -10.8 |
| WETH/USDC | 0.05% / 0.30% / 0.01% | -2.8 / -11.8 / +1.1 |
| wstETH/WETH | 0.01% / 0.05% | -8.7 / -5.1 |
| weETH/WETH | 0.01% / 0.05% | -8.4 / -11.6 |
| cbETH/WETH | 0.01% / 0.05% | -28.8 / -32.5 |
| WBTC/WETH | 0.05% / 0.30% | +30.9 / +38.3 |
| LINK/WETH | 0.05% / 0.30% | +15.8 / -11.0 |

### Quoted shortfall by size (S3 18:03:11-18:08:53 PST)

Shortfall is in bps; lower is better. At 3,000 bps the swap loses 30% of oracle value, which exceeds every net bonus in this report.

| Route | Input units | Shortfall (bps) |
| --- | --- | --- |
| weETH to WETH 0.05% | 100 / 1,000 / 2,000 / 4,000 / 8,000 / 15,000 | 17.5 / 25.7 / 34.8 / 1,308.4 / 5,654.2 / 7,682.3 |
| weETH to WETH 0.01% | 100 / 1,000 / 2,000 / 15,000 | 11.5 / 29.7 / 2,386.9 / 8,984.9 |
| wstETH to WETH 0.01% | 100 / 1,000 / 2,000 / 4,000 / 7,000 | 9.9 / 3,744.4 / 6,872.1 / 8,436.1 / 9,106.3 |
| wstETH to WETH 0.05% | 100 | 2,708.7 |
| WETH to USDT 0.05% | 1,000 / 24,000 | 413.1 / 9,082.2 |
| WETH to USDT 0.30% | 1,000 / 2,000 / 4,000 / 24,000 | 284.6 / 634.6 / 2,038.8 / 8,563.9 |
| WETH to USDC 0.05% | 250 / 1,000 / 24,000 | 78.1 / 511.8 / 9,060.4 |
| WETH to USDC 0.30% | 1,000 / 2,000 / 4,000 / 8,000 / 24,000 | 103.9 / 170.0 / 312.9 / 594.4 / 2,547.1 |
| USDC to USDT 0.01% | 5M / 10M / 20M | 3.7 / 5.1 / 7.7 |
| WBTC to WETH 0.05% | 10 / 500 | -1.5 / 3,901.7 |
| LINK to WETH 0.30% | 4,000 / 10,000 / 40,000 | 44.7 / 50.3 / 78.2 |
| tBTC to WETH 0.30% | 0.5 / 1 / 2 / 5 / 20 | 377.9 / 714.6 / 1,326.6 / 4,548.6 / 8,637.2 |

Reading the table against the net bonuses in section 1:

- **weETH (near-line).** The bonus is 0.90% net. On the 0.01% pool, 1,000 weETH costs 29.7 bps (one third of the bonus); 2,000 weETH jumps to 2,386.9 bps because the $2.586M WETH side is drained (output capped at $2.586M; fixed 0.01% tier 100 allowlist in m207, S7 C37, read 2026-12-19 16:56-17:00 PST). On the 0.05% pool, 2,000 weETH costs 34.8 bps and 4,000 weETH costs 1,308.4 bps (output capped at $5.904M). So the 0.05% pool supports the larger near-line size but is not in the m207 tier-100 allowlist.
- **wstETH (near-line).** 0.80% net. 100 wstETH costs 9.9 bps on 0.01%, but 1,000 wstETH already costs 3,744.4 bps (output capped at $1.198M). Size is limited to roughly 600 wstETH (about $1.0M) before shortfall passes 0.80%.
- **WETH to stable (focus).** 4.00% net for WETH/USDT or USDC debt. WETH to USDC on 0.30% costs 103.9 bps at 1,000 WETH, 312.9 bps at 4,000, 594.4 bps at 8,000 and 2,547.1 bps at 24,000; then USDC to USDT adds 3.7-7.7 bps (S3). At 8,000 WETH the swap takes 5.94% of notional, above the 4.00% bonus, so the trade is already net negative before flash and gas. On the 0.05% pool, 1,000 WETH costs 511.8 bps, worse than 0.30% at that size; the 0.30% pool is the better WETH exit up to 24,000 WETH in this probe.
- **WBTC.** 10 WBTC costs -1.5 bps (deep), but 500 WBTC costs 3,901.7 bps. The 0xf183d5af account's 50% repay is $669,487.54, about 14.3 WBTC at oracle; a WBTC to USDT route was not quoted (NOT READ; the $16.85M WBTC/USDT 0.05% pool exists). A WBTC/WETH 0.05% quote at 15 WBTC is NOT MEASURED.
- **LINK.** 4,000 LINK costs 44.7 bps, 10,000 LINK 50.3 bps, 40,000 LINK 78.2 bps on the 0.30% pool. `0x79792c51…` holds only 1,739 LINK ($13,441 at $7.72903135; S1), so its 50% repay of $369,331.12 must mostly use USDT collateral; the 1,739 LINK slice sells inside the 44.7 bps region.
- **tBTC.** 0.5 tBTC costs 377.9 bps, above half the 6.75% net bonus; 1 tBTC costs 714.6 bps, above the whole bonus; 2 tBTC costs 1,326.6 bps and is negative. `0x5fbfd828…` holds 12.38 tBTC and its 50% repay is 0.5 tBTC; at 0.5 tBTC, $596.63 remains after all costs (section 3), and the upper feasible size is below about 0.9 tBTC.

## 3. Cost to act: gas, flash and swap against the bonus, expected net dollars

Cost has three parts: gas, flash-loan fee and swap shortfall. Gas and flash are small at live prices; the swap shortfall from section 2 is the cost that decides the trade.

### Gas cost per operation (S1 17:50:49 PST: ETH $1,528.20488496, gas 0.074384501 gwei)

Gas units come from the m207 local fork / measurement (S7 C37, read 2026-12-19 16:56-17:00 PST; gas estimate tiers in the same read). Dollar figures recompute with the live S1 gas price and ETH price, and with 5, 30 and 100 gwei stress prices.

| Operation | Gas units | Live 0.074 gwei | 5 gwei | 30 gwei | 100 gwei |
| --- | --- | --- | --- | --- | --- |
| Liquidate only | 1,169,527 | $0.13 | $8.94 | $53.62 | $178.73 |
| Liquidate + one swap leg | 1,338,143 | $0.15 | $10.22 | $61.35 | $204.50 |
| Liquidate + two swap legs | 1,506,759 | $0.17 | $11.51 | $69.08 | $230.26 |
| 5M gas stress | 5,000,000 | $0.57 | $38.21 | $229.23 | $764.10 |

At the live gas price a normal liquidation plus two swap legs costs $0.17. At 30 gwei the same route costs $69.08, and a 5M-gas route costs $229.23. Big multi-tick swaps cost more gas than the two-leg baseline; that is why the 5M stress row is shown. Gas becomes comparable to the bonus only for dust: m283 found 71 accounts below HF 1.00 with total debt $32.47 and largest debt $14.12 (S7 C41, 2026-12-22 05:25-05:38 PST), where a 5% bonus is $0.71, below $53.62 gas at 30 gwei; those accounts are not in the live watchlist (0 accounts below 1.00, S1).

### Flash-loan cost (S2 18:00:32 PST; S7 C37 2026-12-19 16:56-17:00 PST; S3 18:03:11 PST)

- Aave V3 flash premium total is 5 bps, with 10000 bps (100%) to protocol (S2; canon A08-1, A08-2). On a repay of $1,528,204.88 the fee is $764.10; on $3,396,600.75 it is $1,698.30; on $7,908,910.66 it is $3,954.46; on $25,954,214.75 it is $12,977.11; on $36,961,388.73 it is $18,480.69.
- Balancer Vault flash fee is 0 bps (S7 C37, 2026-12-19 16:56:13 PST). Live Vault balances at block 26,697,065 (S3 18:03:11 PST): WETH 1,230.17 ($1.88M), USDT 77,604.60 ($77,508.81), USDC 243,090.86 ($243,034.69), wstETH 233.68 ($447,398), weETH 0.00931 ($15.81), WBTC 10.586 ($496,935), LINK 1,294.38 ($10,004). Balancer can lend WETH up to 1,230.17 WETH, which covers a 1,000 weETH repay (1,111.4 WETH) at 0 bps, but not a USDT or USDC repay above $77.5k or $243k. Large stable-debt repayments must use Aave flash at 5 bps.
- The live FlashLiquidator `minProfitBps` is 10 (0.10% of repay) per the AGENTS.md and m207 reads (S7 C48, read 2026-12-23 18:11 PST; C37). It was not re-read at block 26,697,065. The profit floor above zero was removed by m321 (C48). The worked examples below clear 10 bps except dust; any change to `minProfitBps` or the m207 tier-100 allowlist is an owner action and was not made.

### Worked net-dollar examples (S1 17:50:49 PST prices, S3 quotes 18:03-18:08 PST, gas $0.15)

| Account | Planned repay | Net bonus after fee | Swap path and shortfall | Swap cost | Flash | Net dollars | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `0xca686974…` | 1,000 weETH = $1,698,300.38 | $15,284.70 | weETH to WETH 0.01%: 29.7 bps on $1,713,585.08 | $5,089.35 | $0 (Balancer WETH covers 1,111.4) | **$10,195.21** | best near-line slice, allowlisted tier 100 at m207 |
| `0xca686974…` or `0xee282645…` | 2,000 weETH = $3,396,600.75 | $30,569.41 | weETH to WETH 0.05%: 34.8 bps on $3,429,869 | $11,926.55 | $1,698.30 (5 bps) | **$16,944.40** | needs 0.05% pool added to allowlist |
| `0xca686974…` | full 50% close $25,954,214.75 | $233,587.93 | 15,000 weETH on 0.05%: 7,682.3 bps; output $5,904,350 vs input $25,474,506 | > $19M loss | $12,977.11 | negative | reject full-size close |
| `0xc70ad21c…` | 1,000 WETH = $1,528,204.88 | $61,128.20 | WETH to USDC 0.30% 103.9 bps + USDC to USDT 0.01% 2 bps | $16,827.73 | $764.10 (5 bps) | **$43,536.21** | good size; USDT debt needs two legs |
| `0xc70ad21c…` | 4,000 WETH = $6,112,819.54 | $244,512.78 | WETH to USDC 0.30% 312.9 bps + stable 4 bps | $201,384.29 | $3,056.41 | **$40,071.93** | net flat versus 1,000; risk rises |
| `0xc70ad21c…` | 8,000 WETH = $12,225,639.08 | $489,025.56 | WETH to USDC 0.30% 594.4 bps + stable 7.7 bps | $764,968.02 | $6,112.82 | **-$282,055.43** | negative; depth wall |
| `0xc70ad21c…` | full 50% close $36,961,388.73 | $1,478,455.55 | 24,000 WETH on 0.30%: 2,547.1 bps; output $27,335,082 vs $36,676,917 input | $9,341,835 loss | $18,480.69 | negative | nominal $1.48M unreachable |
| `0x5fbfd828…` | 0.5 tBTC = $23,470.60 | $1,584.27 | tBTC to WETH 0.30% 377.9 bps, plus other legs about 12 bps | $975.75 | $11.74 (5 bps) | **$596.63** | positive, tiny; full 50% close is 0.5 tBTC |

Notes on the examples: the net bonus is the repay times the net rate in section 1. Swap cost applies the quoted shortfall to the collateral value received after the protocol fee. The 1,000 weETH route uses Balancer at 0 bps because 1,111.4 WETH is below the 1,230.17 WETH Vault balance; the 2,000 weETH route uses Aave flash because 2,222.8 WETH exceeds it. For `0xc70ad21c…` the debt is USDT, so WETH is sold to USDC on the 0.30% pool and then USDC to USDT; the 1,000 WETH net of $43,536.21 is the highest clean net found. At 4,000 WETH the swap takes $201,384 of the $244,513 net bonus, leaving about the same net as 1,000 WETH with 4x the size and risk. At 8,000 WETH the swap cost is $764,968 against a $489,026 net bonus, so the trade loses money before flash and gas. Full 50% close of `0xc70ad21c…` seizes about 25,395 WETH, above the 24,000 WETH quote, and the quote cannot cover the repay.

## 4. Collateral price risk and volatility against the linear ETA

A liquidation happens when price moves, not when a linear extrapolation of interest accrual reaches 1.00. This section measures how far each feed can fall in one hour, four hours and one day over the last 30 days, then compares that with the move each watched account needs.

### 30-day Chainlink round history (S5 18:05:22-18:06:47 PST)

Round history was read from each feed's proxy. The first attempt to walk the underlying aggregator returned 0 rows for UNI/USD and XAU/USD (FAILED); calling the proxy `getRoundData` directly fixed it. Daily vol is the standard deviation of daily log returns annualised over the round series; the fall columns are the worst peak-to-trough percentage moves inside the stated window in the last 30 days.

| Feed | Rounds | Span | Daily vol | Max 1h fall | Max 4h fall | Max 24h fall | 1h falls ≥1% / ≥2% / ≥3% (of windows) | Median gap | Max gap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ETH/USD | 1,673 | 29.98 d | 4.308% | -11.920% | -14.134% | -20.734% | 384 / 153 / 84 (1,670) | 1,056 s | 3,696 s |
| BTC/USD | 1,788 | 30 d | 4.234% | -12.647% | -14.137% | -20.963% | 445 / 181 / 97 (1,784) | 900 s | 3,696 s |
| LINK/USD | 891 | 30 d | 4.264% | -12.362% | -14.188% | -19.179% | 112 / 58 / 27 (889) | 3,612 s | 3,708 s |
| AAVE/USD | 960 | 29.99 d | 5.084% | -16.028% | -16.801% | -23.405% | 161 / 80 / 42 (958) | 3,612 s | 3,684 s |
| UNI/USD | 1,022 | 29.97 d | 5.412% | -15.719% | -17.459% | -25.961% | 202 / 115 / 51 (1,019) | 3,372 s | 3,696 s |
| XAU/USD | 562 | 30 d | 1.464% | -1.708% | -2.702% | -4.592% | 23 / 0 / 0 (559) | 1,872 s | 86,472 s |

Key observations (S5): the worst 1h fall in ETH/USD was -11.920% from $1,509.59 to $1,329.65 between 2026-12-04 22:04:23Z and 23:10:11Z (14:04-15:10 PST). The worst 1h falls of ETH, BTC, LINK, AAVE and UNI all sit in the same 2026-12-04 21:20-23:10Z crash (13:20-15:10 PST): ETH -11.920%, BTC -12.647%, LINK -12.362%, AAVE -16.028%, UNI -15.719%. They are correlated, not independent. XAU/USD max gap 86,472 s exceeds its 86,400 s heartbeat by 72 s, so it was stale for one round window. XAU/USD is calm: no 1h fall reached 2% in 30 days.

### Move required to reach HF 1.00, against those falls

"Move to 1.00" is 1 - 1/HF for single-collateral accounts with stable debt, or an equal-percentage fall of all collateral against fixed debt for mixed collateral. It is an approximation for mixed collateral and invalid where the same asset is on both sides.

| Group | Accounts | Debt USD | Move to 1.00 | Against 30-day worst | Comment |
| --- | --- | --- | --- | --- | --- |
| Near-line within 0.21% | 15 (`0xe83f5962…` to `0xba482cae…`) | 22,992,497.88 | 0.08-0.21% | Far inside a normal hour | WETH debt against ETH-correlated collateral; ETH/USD cancels (section 5) |
| `0xe37ef305…` | 1 | 4,959,983.89 | 1.04% | Inside 1h ETH move | wstETH collateral, eMode 1 |
| `0x2de2ee91…` | 1 | 6,915,581.20 | 1.09% | Inside 1h ETH move | weETH collateral, eMode 1 |
| `0xbc812f5b…` | 1 | 4,062,976.71 | 1.49% | Inside 1h ETH move | weETH collateral, eMode 1 |
| `0xca686974…` | 1 | 51,908,429.50 | 1.85% | Inside 1h ETH move | weETH/cbETH/wstETH, eMode 1 |
| `0xee282645…` | 1 | 15,817,821.33 | 1.96% | Inside 1h ETH move | weETH collateral, eMode 26 |
| Six large focus accounts | 6 | 153,998,947.75 | 7.03-7.35% | ETH -11.92% 1h, -20.73% 24h | WETH collateral, USDT/USDC debt; 153 1h windows ≥2% in 30 days |
| `0xee282645…` (focus) | 1 | 15,817,821.33 | 1.96% | Inside 1h ETH move | same account as near-line |
| `0xf183d5af…` | 1 | 1,338,975.08 | 8.82% | BTC -12.65% 1h | WBTC collateral, USDT debt |
| `0x3313495b…` | 1 | 680,547.86 | 2.37% (approx.) | Inside 1h | Mixed WBTC + stables collateral, mixed stable + GHO debt |
| `0x5fbfd828…` | 1 | 383,171.24 | 15.50% | Above BTC 1h max, below 24h max | tBTC collateral, DAI debt; 24h max -20.96% |
| `0xacf3e66f…` | 1 | 64,315.88 | Price cancels | n/a | LINK collateral and LINK debt |
| `0xe4d85925…` | 1 | 183,553.49 | Price cancels | n/a | USDC collateral and USDC debt |

### Why the linear ETA ranks low

- **It called the direction wrong on the largest focus account.** m286 read `0xc70ad21c…` at HF 1.075197 and estimated 282 hours to 1.00 by debt accrual (S7 C39, 2026-12-22 06:14:39 PST). 35.603 hours later at S1 (17:50:49 PST) HF is 1.075614, higher, while debt grew 17.47% from $62,926,600.97 to $73,922,777.46. Collateral value rose faster than debt.
- **The three unfilled m207 eMode 1 accounts did not cross.** m207 reported linear ETAs of 297.67 h, 301.31 h and 346.74 h (S7 C37, 2026-12-19 16:56-17:00 PST; health velocity read 16:42:02 PST). 4.08 days later, at S1, `0xe83f5962…` is HF 1.000834 with $3,396,440.76 debt, `0x47f6604c…` is 1.000836 with $1,720,944.97 and `0x6ddb8eac…` is 1.000875 with $1,530,199.14. None crossed; all remain within 0.09% of 1.00.
- **Most near-line accounts are not falling on a useful linear clock.** In the 2,593-account near-line set, 833 were falling and 1,760 were not; only 22 of 2,593 (0.85%) fell faster than 0.0001 per hour (S7 C45, 2026-12-20 16:07:17-16:43:47 PST).
- **Price moves are stepwise.** 84 one-hour windows in the last 30 days had an ETH fall of 3% or more, and 153 had 2% or more (S5). A 1.96% basis move crosses all 20 near-line accounts at once; a 7.1% WETH hour crosses six focus accounts holding $154.00M of debt at once.

## 5. Debt versus collateral volatility, separately

Health factor moves on the ratio of collateral value to debt value, each with its own volatility. The two sides must be scored separately; a single "volatility" number hides the cases where both sides move together.

| Group | Accounts | Debt USD | Debt side | Collateral side | Volatility measured (S5 18:05-18:06 PST; S1 17:50 PST) | Debt-side vol measured? | Trigger that actually matters |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Near-line eMode 1/26 | 20 | 106,657,290.50 | WETH (all 20) | weETH 18, wstETH 6, WETH 1, cbETH 1 holdings | ETH/USD 4.308% daily, -11.920% 1h; pool mids: weETH/WETH -8.4 to -11.6 bps, wstETH/WETH -5.1 to -8.7 bps, cbETH/WETH -28.8 to -32.5 bps (S3 18:03 PST) | Same ETH/USD as collateral; common mode cancels | Collateral/WETH basis, not ETH/USD. 30-day basis vol is NOT MEASURED (fix: 30-day ratio series) |
| Focus WETH against stable | 6 | 153,998,947.75 | USDT 5, USDC 1 | WETH | WETH: ETH/USD 4.308% daily, -11.920% 1h, -20.734% 24h; USDT $0.99876566, USDC $0.99976898 (S1); USDC to USDT 3.7-7.7 bps at $5-20M (S3) | Spot peg only; 30-day USDT/USDC peg vol NOT MEASURED (fix) | WETH/USD fall of 7.03-7.35%; stable depeg adds on top |
| Focus WBTC against stable | 1 (`0xf183d5af…`) | 1,338,975.08 | USDT | WBTC | BTC/USD 4.234% daily, -12.647% 1h, -20.963% 24h | Spot peg only; 30-day peg vol NOT MEASURED | BTC/USD fall of 8.82% |
| Focus LINK against LINK | 1 (`0xacf3e66f…`) | 64,315.88 | LINK | LINK | LINK/USD 4.264% daily, -12.362% 1h | Same asset as collateral | No price trigger; only interest and LT changes move HF (HF = 0.71 x amount ratio) |
| Focus LINK/stables against stables | 1 (`0x79792c51…`) | 738,662.25 | USDC + USDT | WETH + LINK + USDT | LINK 4.264% daily, -12.362% 1h; WETH 4.308%/-11.920%; USDT peg spot | Peg spot only; 30-day peg vol NOT MEASURED | Mostly USDT collateral at 4.05% net; the 1,739 LINK slice needs LINK/USD |
| Focus tBTC against DAI | 1 (`0x5fbfd828…`) | 383,171.24 | DAI | tBTC | BTC/USD 4.234% daily, -12.647% 1h, -20.963% 24h; DAI $0.99997252 (S1) | Spot peg only; 30-day DAI peg vol NOT MEASURED | BTC/USD fall of 15.50%: needs more than the worst 1h, less than the worst 24h |
| Focus USDC against USDC | 1 (`0xe4d85925…`) | 183,553.49 | USDC | USDC | USDC/USD spot $0.99976898 | same asset | No price trigger; only interest and LT changes move HF |

What this means for ranking:

- **ETH-correlated eMode accounts are not ETH-direction bets.** All 20 near-line accounts have WETH debt and ETH-correlated collateral, mostly inside eMode 1/26 where both assets share a 95% LT. ETH/USD common-mode moves cancel; the trigger is collateral losing value against WETH (basis). Current pool mids put weETH 8.4-11.6 bps and wstETH 5.1-8.7 bps below oracle against WETH (S3 18:03:11 PST). `0xee282645…` needs a 1.96% basis move; a 1.96% fall in weETH/WETH crosses it, not a 1.96% fall in ETH/USD. A 1h basis move history is NOT MEASURED (fix below).
- **The six WETH/stable accounts are the opposite: one ETH/USD crash crosses all six at once.** They need 7.03-7.35% and ETH fell 11.92% in one hour and 20.73% in 24 hours inside the last 30 days (S5). 153 one-hour windows in 30 days had a fall of 2% or more and 84 had 3% or more (S5). Debt-side stable depeg would cushion a fall (debt worth less) rather than hurt; a collateral-side WETH fall is the risk.
- **Same-asset accounts remove the price risk but not the interest risk.** `0xacf3e66f…` (LINK/LINK, HF 1.03676) and `0xe4d85925…` (USDC/USDC, HF 1.102468) do not move with LINK or USDC price. For `0xacf3e66f…`, HF is the 71% LT times the collateral/debt amount ratio (about 1.46). Only borrow interest or a governance LT change can take it to 1.00. Its score must not receive a "near to crossing" bonus for a 3.55% price move that cannot happen.
- **Tail accounts.** `0x5fbfd828…` needs a 15.50% tBTC fall, above the worst 1h (-12.65%) but below the worst 24h (-20.96%), so it is a crash-day target, not an ordinary-hour target. XAU/USD is calm (max 1h fall -1.708%, no 1h fall ≥2% in 30 days, S5); no watched account holds XAU as best collateral.

## 6. Oracle behaviour: stale price, deviation between Aave oracle and market, update rules

Aave prices each reserve through its oracle source. A stale or deviating source can make a target look healthy when it is not (or the reverse), and can make the seized collateral worth less than the oracle value used in the bonus calculation. `src/mainnet-oracle.mjs` (m331) reports each unique Aave source as OK, FAILED or UNKNOWN; the full result at block 26,697,065 is 64 unique sources: **6 OK, 52 FAILED, 6 UNKNOWN** (S1, feeds read 17:57:26 PST). The 6 UNKNOWN split into 4 resolved OK by the directory and 2 that remain UNKNOWN.

### Directly readable sources: 6 OK (S1 17:57:26 PST)

| Feed | Aave source | Assets | Answer age | Heartbeat | Deviation threshold | Answer vs Aave price |
| --- | --- | --- | --- | --- | --- | --- |
| ETH/USD | `0x5424384B…` | WETH | 2,286 s | 3,600 s | 0.5% | equal; age below heartbeat |
| LINK/USD | `0xC7e9b623…` | LINK | 1,170 s | 3,600 s | 1% | equal; age below heartbeat |
| AAVE/USD | `0xF02C1e2A…` | AAVE | 2,418 s | 3,600 s | 1% | equal; age below heartbeat |
| UNI/USD | `0x553303d4…` | UNI | 3,006 s | 3,600 s | 1% | equal; age below heartbeat |
| BTC/USD | `0xb41E773f…` | tBTC, cbBTC, FBTC, BTC.b, cirBTC | 2,814 s | 3,600 s | 0.5% | equal; age below heartbeat |
| XAU/USD | `0x214eD9Da…` | XAU | 618 s | 86,400 s | 0.3% | equal; age below heartbeat |

All 69 Aave oracle prices returned success with 8 decimals (S1 17:50:49 PST). The Aave oracle is the price used for the bonus and HF; the Chainlink feeds are the freshness check behind it.

### UNKNOWN at S1, resolved or left UNKNOWN (S1 17:57:26 PST; S4 18:04:07 PST)

| Feed | Source | Assets | Answer age at S1 | Directory heartbeat | Directory deviation | Resolution |
| --- | --- | --- | --- | --- | --- | --- |
| CRV/USD | `0xCd627aA…` | CRV | 29,334 s | 86,400 s | 1% | OK, not stale: age below heartbeat |
| SNX/USD | `0xDC3EA94…` | SNX | 4,350 s | 86,400 s | 1% | OK, not stale: age below heartbeat |
| ENS/USD | `0x5C00128…` | ENS | 26,502 s | 86,400 s | 2% | OK, not stale: age below heartbeat |
| 1INCH/USD | `0xc929ad75…` | 1INCH | 29,142 s | 86,400 s | 1% | OK, not stale: age below heartbeat |
| ONE USD | `0x88025072…` | USDtb | 126 s | absent from directory | absent | **UNKNOWN remains** |
| ONE USD | `0xD9428a91…` | USAT | 126 s | absent from directory | absent | **UNKNOWN remains** |

The directory (S4) has 305 feeds and lists USDtb/USD `0x66704DAD…` with heartbeat 86,400 s and 0.5% threshold, but not the two ONE USD feeds. The helper marks them UNKNOWN because it cannot validate them against a directory heartbeat. USDtb and USAT both have LTV 0, LT 0 and bonus 0 (S1), so neither can be seized as collateral; they matter only as debt or eMode assets. USAT has flashLoan false (S1). Fix: record the ONE USD heartbeat/threshold from the issuer or Chainlink, or mark these two as "UNKNOWN, not collateral" in the helper rather than treating them as stale.

### 52 FAILED sources: exchange-rate adapters (S1 17:57:26 PST)

All 52 return a revert on `latestRoundData` (for example "The contract function latestRoundData reverted"). They are exchange-rate adapter sources (wrapped, staked or savings tokens, plus PT tokens), not plain AggregatorV3 feeds, so the helper's direct `latestRoundData` call fails. The list of assets, from the S1 feed rows:

- **ETH-correlated (9):** wstETH, weETH, cbETH, rETH, osETH, ETHx, tETH, ezETH, rsETH.
- **BTC (3):** WBTC, LBTC, eBTC.
- **Stable and savings (18 feeds):** USDC, USDT, DAI, LUSD, FRAX, GHO, sDAI, crvUSD, PYUSD, USDe, sUSDe, USDS, RLUSD, EURC, mUSD, eUSDe, syrupUSDT, USDG + PT-USDG-28MAY2026.
- **Other (7):** MKR, BAL, LDO, RPL, STG, KNC, FXS.
- **PT tokens (15):** PT-eUSDE-29MAY2025, PT-sUSDE-31JUL2025, PT-USDe-31JUL2025, PT-eUSDE-14AUG2025, PT-sUSDE-25SEP2025, PT-USDe-25SEP2025, PT-sUSDE-27NOV2025, PT-USDe-27NOV2025, PT-USDe-5FEB2026, PT-sUSDE-5FEB2026, PT-USDe-7MAY2026, PT-sUSDe-7MAY2026, PT-srUSDe-2APR2026, PT-srUSDe-25JUN2026, PT-srUSDe-22OCT2026.

**Fix:** for an adapter source, call the adapter's own rate function (for example `getRate`) or its underlying rate feed, then compare with the Aave oracle price. Do not mark these assets as failed price reads: Aave oracle prices succeeded for all 69 reserves (S1 17:50:49 PST). A 52-of-64 FAILED count means 52 freshness checks are missing, not 52 broken prices. This is the main reason oracle confidence scores only 0.6 for most collateral in section 12.

### Aave oracle versus pool mid (S3 18:03:11 PST)

| Pair | Fee | Mid vs Aave oracle (bps) |
| --- | --- | --- |
| WETH/USDT | 0.05% / 0.01% / 0.30% | +0.2 / -2.5 / -10.8 |
| WETH/USDC | 0.05% / 0.30% / 0.01% | -2.8 / -11.8 / +1.1 |
| wstETH/WETH | 0.01% / 0.05% | -8.7 / -5.1 |
| weETH/WETH | 0.01% / 0.05% | -8.4 / -11.6 |
| cbETH/WETH | 0.01% / 0.05% | -28.8 / -32.5 |
| WBTC/WETH | 0.05% / 0.30% | +30.9 / +38.3 |
| LINK/WETH | 0.05% / 0.30% | +15.8 / -11.0 |

All are within 50 bps of the Aave oracle at this block; the largest gap is WBTC +38.3 bps on the 0.30% pool, then cbETH -32.5 bps on 0.05%. The thin cbETH pool trades 0.32% below oracle, which adds to the cost of selling seized cbETH; WBTC trades above oracle, which helps a WBTC seller. These deviations are already inside the QuoterV2 shortfalls in section 2, which value both legs at the Aave oracle price.

### Update rules and stale risk

- Chainlink feeds update on deviation threshold or heartbeat; the direct feeds above have 3,600 s heartbeats (ETH, BTC, LINK, AAVE, UNI) or 86,400 s (XAU); the directory gives 86,400 s for CRV, SNX, ENS and 1INCH (S1, S4).
- Aave V3.7 removed the oracle sentinel price (S7 C46 A09-2); prices have 8 decimals (A09-1). Aave V3's own oracle returns the source price; there is no fallback oracle reading to rely on in this deployment for these sources.
- The 30-day history shows XAU/USD had one gap of 86,472 s, 72 s over its 86,400 s heartbeat (S5). Small, but it proves a feed can sit past its heartbeat; a freshness check must use the real heartbeat and allow a small grace window rather than assuming updates every hour.
- **Deviation to watch** is source versus market. If Aave's source is stale while the pool mid has moved (for example a fast 5% drop), HF computed from the oracle lags the market and the liquidation may be unprofitable when collateral is sold, or a borrower may be liquidatable on the pool price before the oracle updates. The 52 adapter sources cannot be checked for staleness with the current helper; that is the largest oracle gap.
- **Aave parameters page defaults to V4** (S7 C46 A10-1). Do not scrape it for V3 thresholds or bonus values; use the chain reads S1/S2 and the PoolConfigurator events in section 7.

## 7. Governance changes and how to watch them

A change to liquidation threshold, liquidation bonus, protocol fee, eMode settings, freeze or pause can turn a target on or off, or change the payout, between two sweeps. The PoolConfigurator `0x64b761D8…` emits these changes. A scan of blocks 26,690,000-26,697,065 (7,066 blocks, about 23.5 h) at S6 (18:19:50 PST) found 20 logs in 15 chunks of 500 blocks, 0 gaps, all `BorrowCapChanged`.

### Events verified (S6 18:19:50 PST; keccak computed and checked against on-chain logs)

| Event signature | topic0 | Seen in S6 window? | Meaning for liquidation targets |
| --- | --- | --- | --- |
| `BorrowCapChanged(address,uint256,uint256)` | `0xc51aca57…` | yes, 20 logs | kills new borrowing; does not change existing debt or liquidation terms |
| `CollateralConfigurationChanged(address,uint256,uint256,uint256)` | `0x637febbd…` | no | LTV, LT and liquidation bonus change; highest impact |
| `LiquidationProtocolFeeChanged(address,uint256,uint256)` | `0xb5b0a963825337808b6e3154de8e98027595a5cad4219bb3a9bc55b192f4b391` | no | changes the protocol fee and net bonus; 3-argument form only |
| `ReserveFrozen(address,bool)` | `0x0c4443d2…` | no | frozen collateral can still be seized; frozen reserve cannot be new collateral |
| `ReservePaused(address,bool)` | `0xe188d542…` | no | pause blocks liquidation and every action; must be checked live |
| `ReserveBorrowing(address,bool)` | `0x2443ba28…` | no | borrowing on or off |
| `ReserveActive(address,bool)` | `0xc36c7d11…` | no | reserve active flag |
| `SupplyCapChanged(address,uint256,uint256)` | `0x02636026…` | no | new supply only |
| `DebtCeilingChanged(address,uint256,uint256)` | `0x6824a6c7…` | no | isolation-mode debt ceiling |
| `SiloedBorrowingChanged(address,bool)` | `0x36cc4202…` | no | siloed borrowing flag |
| `EModeCategoryAdded(uint8,uint256,uint256,uint256,address,string)` | `0x0acf8b4a…` | no | new eMode category and its LT/bonus |
| `AssetCollateralInEModeChanged(address,uint8,bool)` | `0x79409190…` | no | which assets count as collateral in eMode |
| `AssetBorrowableInEModeChanged(address,uint8,bool)` | `0x60087ca0…` | no | which assets can be borrowed in eMode |

The 3-argument `LiquidationProtocolFeeChanged(address,uint256,uint256)` hash `0xb5b0a963…` is the correct on-chain form. A 2-argument hash is wrong and must not be used (correction to the scratch governance probe used while preparing this report). A wider check of the prior blocks found `CollateralConfigurationChanged`, `ReserveBorrowing`, `LiquidationProtocolFeeChanged` and `SupplyCapChanged` logs, so these topics are live on this contract, not merely computed.

### The borrow-cap cuts seen in the window (S6 18:19:50 PST)

Block 26,694,964 (tx `0x2b96a6d5…`) cut caps on 16 reserves, followed by three more cuts; live state (S1 17:50:49 PST) matches the last event in each row:

| Reserve | Cap before | After block 26,694,964 | Final live value |
| --- | --- | --- | --- |
| WETH | 1,950,000 | 1,886,469 | 1,884,993 |
| wstETH | 6,000 | 2,264 | 2,264 |
| WBTC | 1,000 | 852 | 843 |
| USDC | 2,650,000,000 | 2,358,731,283 | 2,353,143,221 |
| USDT | 2,200,000,000 | 1,973,751,062 | 1,973,751,062 |
| DAI | 119,000,000 | 93,361,467 | 93,361,467 |
| PYUSD | 9,000,000 | 4,973,298 | 4,973,298 |
| USDe | 13,000,000 | 8,000,555 | 8,000,555 |
| cbBTC | 250 | 118 | 118 |
| USDS | 9,000,000 | 1,074,046 | not listed here |
| RLUSD | 9,000,000 | 1,916,466 | not listed here |
| USDtb | 13,500,000 | 7,907,659 | 7,907,659 |
| EURC | 30,000,000 | 24,689,253 | not listed here |
| mUSD | 900,000 | 613,815 | not listed here |
| USDG | 9,000,000 | 1,959,687 | not listed here |
| cirBTC | 20 | 15 | not listed here |

After the 16-reserve transaction, USDC was cut twice more (to 2,354,735,431, then 2,353,143,221), WBTC once (852 to 843) and WETH once (1,886,469 to 1,884,993) (S6). No `CollateralConfigurationChanged`, `LiquidationProtocolFeeChanged`, `ReserveFrozen`, `ReservePaused`, `EModeCategoryAdded`, `AssetCollateralInEModeChanged`, `DebtCeilingChanged` or `SiloedBorrowingChanged` log appeared in the 7,066-block window. So no liquidation threshold, bonus or fee changed in that 23.5 h, and the current bonus tables in section 1 are good as of block 26,697,065.

### How to watch

1. On every sweep, fetch `eth_getLogs` for PoolConfigurator `0x64b761D8…` with topic0 in the event list above for the new blocks. The chain's own `getConfiguration` read at S1 already reflects any change; the event gives the old and new values and the transaction so a change can be attributed.
2. Use the 3-argument `LiquidationProtocolFeeChanged` topic `0xb5b0a963825337808b6e3154de8e98027595a5cad4219bb3a9bc55b192f4b391`; a 2-argument hash misses fee changes.
3. After a `CollateralConfigurationChanged` or `LiquidationProtocolFeeChanged` event on a reserve held by a tracked account, recompute the net bonus and re-score that account. A bonus cut can turn a profitable target negative; an LT cut lowers HF and can turn a target on.
4. Re-read reserve config for the 78 watchlist accounts with holdings after any freeze, pause, eMode or collateral-bitmap event. Frozen collateral remains seizable (tBTC in section 10); paused reserves are not.
5. Snapshots of the eMode table (46 categories at S1) should be compared after any `EModeCategoryAdded` or `AssetCollateralInEModeChanged` log, because eMode overrides the reserve bonus (weETH 7% to 1% in eMode 1).
6. Risk stewards cut borrow caps often (16 in one transaction); cap cuts do not change the payout on existing debt, but they signal risk-off and reduce the ability to add debt, so do not read a cap cut as a liquidation trigger.

## 8. Account dormancy and activity

An active borrower who keeps adding debt and collateral can keep HF flat while growing the position; a dormant account drifts only with interest, so its HF moves slowly in a straight line. The useful activity signal is the change in debt and collateral between snapshots.

### Debt change between m286 and S1 (m286 2026-12-22 06:14:39 PST, C39; S1 2026-12-23 17:50:49 PST; 35.603 h)

| Account | Debt at m286 (USD) | Debt at S1 (USD) | Change (USD) | Change (%) | Read |
| --- | --- | --- | --- | --- | --- |
| `0xc70ad21c…` | 62,926,600.97 | 73,922,777.46 | +10,996,176.49 | +17.47% | active |
| `0x2bd72f8f…` | 25,399,425.31 | 29,698,032.84 | +4,298,607.53 | +16.92% | active |
| `0x2269ce27…` | 12,841,798.57 | 14,841,294.21 | +1,999,495.64 | +15.57% | active |
| `0x34d1231f…` | 12,596,311.36 | 14,695,658.27 | +2,099,346.91 | +16.67% | active |
| `0xc3fe8b63…` | 11,834,391.40 | 13,833,748.43 | +1,999,357.03 | +16.89% | active |
| `0xa5a1f624…` | 6,006,411.90 | 7,007,436.54 | +1,001,024.64 | +16.67% | active |
| `0xee282645…` | 15,230,531.11 | 15,817,821.33 | +587,290.22 | +3.86% | mildly active |
| `0x5fbfd828…` | 382,955.95 | 383,171.24 | +215.29 | +0.06% | interest only; probably dormant |
| `0xca686974…` | 51,650,062.22 (price-shock read 2026-12-20 17:28:34 PST, C38) | 51,908,429.50 | +258,367.28 | +0.50% over 72.37 h | quiet; activity NOT MEASURED |

The six WETH/stable accounts grew debt by 15.6-17.5% in 35.6 hours, about $0.4-0.6M per hour each, while HF stayed near 1.075-1.079 (m286 to S1). They are adding collateral as fast as debt, so they stay on the line; an activity score must weight them as competitive, not as easy targets that will drift down on their own. `0x5fbfd828…` is the opposite: +0.06% in 35.6 hours is consistent with interest only (about $0.10 per hour), so it is probably dormant. `0xca686974…` grew 0.50% over 72.37 hours (about $3,571 per hour), quiet compared with the six; its last transaction time is NOT MEASURED.

### What history says about waiting and repeat targets

- In the 2,593 near-line set, 2,429 were first-time candidates and 164 had been partly liquidated already (S7 C43, read 2026-12-21 02:16:07-02:26:14 PST). Earlier read: 1,760 not falling, 833 falling, only 22 falling faster than 0.0001 per hour (S7 C45, 2026-12-20 16:07:17-16:43:47 PST).
- The three eMode 1 accounts from m207 are still unfilled 4.08 days later and still within 0.09% of 1.00 (S1; C37). A target can sit at the line for days without crossing; a scorer should not pay for "time to 1.00" alone.
- **Missing read:** per-account last activity time (last Borrow, Repay, Supply or Withdraw transaction) for the 97 watchlist accounts is NOT READ. The debt-delta table above is a two-snapshot proxy. Fix: pull each account's logs through the same history index used for C44 or an Etherscan V2 account history read, and store last-activity block and time with the HF row.
- **Missing read:** the 7 watchlist accounts with debt and HF between 1.11 and 1.95 have no reserve holdings read (S1 stopped at HF ≤1.10; 78 of 85 debt accounts read). They are NOT READ; their holdings and activity must be read before scoring. Fix: reserve holdings for all 85 accounts with debt.

## 9. Concentration and single-asset moves

Concentration decides whether a move is a one-account event or a burst that many bots see at once and that exhausts the exit pool.

- **Near-line top two are 63.5% of near-line debt.** `0xca686974…` holds $51,908,429.50 (48.7%) and `0xee282645…` $15,817,821.33 (14.8%) of $106,657,290.50 (S1). A 1.96% weETH/WETH basis move crosses all 20 accounts ($106,657,290.50 debt, $476,990.39 net bonus at 50% close before swaps). A 0.21% move crosses 15 accounts holding $22,992,497.88 of debt (S1).
- **One WETH/USD hour crosses six focus accounts.** The six WETH/stable accounts hold $153,998,947.75 of debt, 87.77% of the $175,452,765.90 focus total, all at HF 1.0756-1.0794 and needing a 7.03-7.35% WETH fall (S1/S2). ETH/USD fell 11.92% in one hour and 20.73% in 24 hours in the last 30 days (S5); 153 one-hour windows had a 2% fall and 84 had a 3% fall. On a -7.1% hour all six become liquidatable in the same block. Their nominal 50% close net bonus is 0.5 x $153,998,947.76 x 5% x 0.8 = $3,079,978.96 before swaps, but the depth test caps real net near $0.25M total: six slices of 1,000 WETH each net $261,217.26, or six slices of 4,000 WETH net $240,431.58 (section 3); the nominal number is not collectable.
- **The same exit pool serves every near-line account.** There are 18 weETH collateral holdings across the 20 near-line accounts (S1/S2). weETH/WETH 0.05% has a $5.905M WETH side and 0.01% has $2.586M; a 2,000 weETH sale costs 34.8 bps, and a 4,000 weETH sale costs 1,308.4 bps because the 0.05% pool's WETH side is drained (S3). In a basis event at least 18 sellers would hit the same two pools; the first 1,000-2,000 weETH slice gets a good price and the rest face four-digit bps shortfalls. Verified large weETH holdings are `0xca686974…` (22,801.85 weETH plus 7,445.06 wstETH and 1,535.08 cbETH) and `0xee282645…` (10,000.00 weETH) (S1/S2). A full 50% close of `0xca686974…` gives the liquidator about 15,420 weETH worth $26.19M, more than four times the 0.05% WETH side ($5.905M) and about ten times the 0.01% WETH side ($2.586M).
- **Correlated crash evidence.** The largest one-hour falls of the five crypto feeds all sit in 2026-12-04 21:20-23:10Z (13:20-15:10 PST): AAVE -16.028%, UNI -15.719%, BTC -12.647%, LINK -12.362%, ETH -11.920% (S5). A single market event moves every crypto collateral at once; treat a crash as a burst across groups, not one pair at a time.
- **History shows bursts are normal.** In the busy window (blocks 26,508,000-26,580,000) there were 6,075 events, 1,812 transactions and 591 multi-liquidation transactions with up to 48 liquidations in one transaction; 168 of 742 blocks had more than 10 liquidations (S7 C43, 2026-12-21 02:26:14 PST). Debt was mostly USDC (2,812 events) and USDT (2,634); collateral was mostly WBTC (2,410) and WETH (2,294) (C43). The day is not uniform: 12-17h had 2,972 events (48.9%) and 00-05h 2,548 (41.9%), versus 276 at 06-11h and 279 at 18-23h (C43).

## 10. Aave mechanics: eMode, frozen reserves, caps, close factor and partly liquidated accounts

| Mechanic | Value at block 26,697,065 | Effect on targets | Source |
| --- | --- | --- | --- |
| Reserves | 69 total | 24 active and unfrozen; 45 frozen; 0 paused | S1 17:50:49 PST |
| Siloed borrowing | 0 reserves | no silo restriction on watched reserves | S1 |
| Isolation mode | 0 reserves with debt ceiling > 0; 0 borrowableInIsolation | no isolation limit on watched accounts | S1 |
| eMode reserve-level category | 7 reserves in category 1 (WETH, wstETH, cbETH, rETH, weETH, osETH, ETHx) | 1.00% bonus override in eMode 1 | S1 |
| Close factor | 50% above HF 0.95; full close at HF ≤0.95, or if collateral or debt in the reserve is below $2,000 | all 20 near-line and 25 focus accounts are limited to 50% | S7 C46 A05-1, A05-2 (2026-12-23 15:35 PST) |
| Protocol fee | 10% or 20% of bonus by reserve (for example weETH 10%, wstETH 20%, WETH 20%) | net rate = bonus x (1 - fee) | S1 17:50:49 PST |
| Flash premium | Aave 5 bps, 100% to protocol | $1,698.30 on a $3.40M repay | S2 18:00:32 PST; C46 A08-1, A08-2 |
| Frozen collateral | tBTC frozen yet used as collateral by `0x5fbfd828…` (HF 1.183422) | frozen does not block seizure; it blocks new supply/collateral use | S1/S2 |
| Zero-bonus reserves | 14 reserves with bonus 0 bps and LT 0 | cannot be seized as collateral; USDtb and USAT are active, borrowing enabled, LTV 0, LT 0, bonus 0; USAT flashLoan false | S1 |
| DataProvider check | 14 of 14 key reserves match Pool config | config reads agree | S2 18:00:32 PST |
| Caps | borrow caps: WETH 1,884,993; wstETH 2,264; WBTC 843; USDC 2,353,143,221; USDT 1,973,751,062; DAI 93,361,467; cbBTC 118; USDtb 7,907,659 | caps limit new borrowing, not liquidation of existing debt | S1/S2; S6 |

### eMode and bonus interaction

- 19 of 20 near-line accounts are in eMode 1 and one (`0xee282645…`) is in eMode 26 (S1). Both categories pay 1.00% bonus on all collateral, overriding the reserve's nominal bonus: weETH 7.00% becomes 1.00% (0.90% net after 10% fee), cbETH 7.50% becomes 1.00% (0.90% net), wstETH 6.00% becomes 1.00% (0.80% net after 20% fee).
- 24 of 25 focus accounts are eMode 0; `0xee282645…` is the only focus account in eMode 26 (S2). m286 applied a 5% bonus assumption to focus accounts (C39); in truth the six WETH accounts pay 4.00% net, `0xee282645…` pays 0.90% net, `0x5fbfd828…` tBTC pays 6.75% net, and `0x3313495b…` USDT collateral pays 4.05% net.
- A borrowed asset in eMode must be in the category's borrowable bitmap; the read here is that the 20 near-line accounts and `0xee282645…` hold valid eMode positions (Aave computed HF under LT 95% for them, S1). Do not infer bonus from the reserve table for an eMode account: use the category table.

### Frozen, caps and partial liquidation details

- 45 of 69 reserves are frozen, including tBTC. Yet `0x5fbfd828…` holds 12.38 tBTC as collateral, uses it, and has HF 1.183422 (S1/S2). Frozen does not stop a liquidation; it stops new supply and new collateral usage. A frozen flag must lower confidence (a frozen reserve can be changed again by governance) but must not remove a target.
- All 20 near-line accounts have debt between $229,401.07 and $51,908,429.50, and all 25 focus accounts have debt above $50k (S1/S2). All are above $2,000 and above HF 0.95, so the close factor is 50% for every one. Full close needs HF to fall to 0.95 or below, or the debt or collateral to drop below $2,000; neither is true now. The 71 accounts below 1.00 found by m283 (total debt $32.47, largest $14.12; C41, 2026-12-22 05:25-05:38 PST) are not in the live watchlist (0 below 1.00 at S1) and are not worth gas at 30 gwei.
- 164 of 2,593 near-line accounts in the 2026-12-21 history read were already partly liquidated (C43). A partial liquidation does not end a position: the close factor stays 50% while HF is above 0.95, and the six large focus accounts added 15.6-17.5% debt in 35.6 hours after their earlier partial liquidation (S1 vs C39). Expect repeat targets.
- No reserve is paused (0 of 69) and no reserve is siloed or in isolation mode (S1). On any future pause event, every target whose collateral or debt is in that reserve must be dropped immediately; the pause topic is in section 7.

## 11. Competition from historical liquidation events

A target that is visible to our watcher is visible to every bot. The competition record answers whether a positive net is winnable and what size is uncontested.

### Last 30 days and last 20 events (S7 C42, window 2026-11-13T20:01:23Z to 2026-12-13T22:22:47Z = 2026-11-13 12:01:23 PST to 2026-12-13 14:22:47 PST; generation time not stated; doc read 2026-12-23 18:11 PST)

| Measure | Value |
| --- | --- |
| Liquidation events (30 days) | 7,071 |
| Unique borrowers | 3,886 |
| Distinct blocks with a liquidation | 956 |
| Winners among last 20 events | 8 |
| Events ≥ $10: gap between crossing and winning | median 0 blocks (all 10 won in the crossing block) |
| Dust events < $10: gap | median 42,000 blocks |
| Median winning bonus | $0.29 |
| Median priority fee | 0.007 gwei |
| Max priority fee | 24.918 gwei |
| Median gas used | 1,198,285 |

### Busy window and recent 100k blocks (S7 C43, read 2026-12-21 02:16:07 and 02:26:14 PST)

- Busy window blocks 26,508,000-26,580,000: 6,075 events, 1,812 transactions, 170 winners (166 contracts and 4 EOAs). 591 transactions carried multiple liquidations, maximum 48 in one transaction; 168 of 742 blocks had more than 10 liquidations. The busiest winning contract took 871 events.
- Recent 100,000 blocks: 150 events, 83 transactions, 36 winners, all EOAs (0 contracts).
- Largest single event in the 2026-12-20 account read: solo `0xca686974…` remains the largest single-account opportunity at $51.9M debt (S1); it is not in the 2,593-account near-line crossing set of 2026-12-20 (C45), so its crossing speed is NOT MEASURED. Fix: add it to the crossing-rate history.

### What competition means for scoring

- Anything with a net above $10 is contested in the crossing block: 10 of 10 such events in the last-20 sample were won with a median gap of 0 blocks (C42). Our worked sizes net $43,536 (`0xc70ad21c…` at 1,000 WETH), $10,195 (`0xca686974…` at 1,000 weETH), $16,944 (`0xca686974…` at 2,000 weETH) and $596.63 (`0x5fbfd828…` at 0.5 tBTC). The first three are above $1,000 and will be taken in the crossing block by a bot that is already armed. Without a same-block bundle the expected win on them is near zero.
- Dust below $10 is not contested (median 42,000-block gap) but is not worth gas at 30 gwei; the 71 accounts below 1.00 total $32.47 of debt (C41, 2026-12-22 05:25-05:38 PST).
- The busiest period has multi-liquidation bundles (591 transactions, up to 48 events each) and mostly EOA winners in the recent 100k blocks (36 of 36). Competition is automated and fast; a single-transaction, pre-signed same-block path is the entry price, not an edge.
- The 30-day sample has 8 winners among 20 events; 956 blocks had a liquidation out of about 216,000 blocks in 30 days, so liquidations are rare per block but bursty when they come (C42, C43).

## 12. Weighted scoring model

This model ranks targets for one depth-capped send. It assumes the net-dollar and swap checks in sections 1-3. An account with any required input FAILED or NOT READ is marked UNSCORED with the missing read and fix; a failed read is never entered as zero.

### Weights and component rules

| Component | Weight | Rule for a 0-1 score |
| --- | --- | --- |
| `s_swap` | 18 | `clamp((netRatePct - swapShortfallPct) / netRatePct, 0, 1)` at the planned size; `swapShortfallPct` = quoted shortfall bps / 100 |
| `s_bonus` | 14 | `clamp(netRatePct / 6.75, 0, 1)` where 6.75% is the highest usable net rate observed |
| `s_move` | 14 | `clamp(1 - requiredMovePct / max24hFallPct, 0, 1)` with ETH 20.734%, BTC 20.963% or LINK 19.179% by group; eMode basis uses ETH 20.734% as a labelled proxy; same-asset pairs score 0 (price cancels) |
| `s_oracle` | 10 | 1 if direct feed OK and age below heartbeat; 0.6 if adapter source FAILED and pool mid within 50 bps of Aave oracle; 0.3 if mid gap is over 50 bps or the feed is UNKNOWN; 0.5 if UNKNOWN but age below 300 s |
| `s_mech` | 10 | 1 base; -0.3 if eMode sets bonus below the reserve bonus; -0.2 if the chosen collateral is frozen; -0.5 if paused (normally exclude the account) |
| `s_debtcoll` | 7 | 1 if debt is USD-stable and collateral volatility is measured; 0.4 if both sides are ETH-correlated and basis vol is unmeasured; 0 if same asset on both sides (price cancels); 0.5 for other unmeasured cases |
| `s_conc` | 6 | 1 if 5 or more accounts are triggered by the same move; 0.5 if 2-4; 0.2 if isolated |
| `s_comp` | 6 | 1.0 if planned net ≤ $10; 0.7 if > $10 and ≤ $1,000; 0.4 if > $1,000 with a same-block bundle armed; 0 if > $1,000 and not armed |
| `s_dorm` | 5 | 1 if dormant (debt change ≤ 0.1% over the last snapshot or no activity over 7 days); 0.5 if quiet or activity unknown; 0.2 if active (debt grew more than 1%) |
| `s_cost` | 5 | 1 if net after gas, flash and swap is positive at the planned size at live gas and at 30 gwei; 0.5 if positive only at live gas; 0 otherwise |
| `s_gov` | 5 | 1 if no parameter change affecting the account in the governance lookback; 0.5 if changed or unknown |

Total score = sum of weight x component, 0-100. Weights sum to 100.

### Worked scores (S1-S6; gas $0.15; prices at 17:50:49 PST)

Scores assume a same-block bundle is armed for entries above $1,000; without it subtract 2.4 points from `0xc70ad21c…`, `0xca686974…` and `0xee282645…`.

| Component | Weight | `0xc70ad21c…` 1,000 WETH | `0x5fbfd828…` 0.5 tBTC | `0xca686974…` 1,000 weETH | `0xee282645…` 1,000 weETH |
| --- | --- | --- | --- | --- | --- |
| `s_swap` (shortfall) | 18 | 0.735 (105.9 bps) | 0.440 (377.9 bps tBTC leg) | 0.670 (29.7 bps) | 0.670 (29.7 bps) |
| `s_bonus` (net rate) | 14 | 0.593 (4.00%) | 1.000 (6.75%) | 0.133 (0.90%) | 0.133 (0.90%) |
| `s_move` (move required) | 14 | 0.661 (7.03%) | 0.261 (15.50%) | 0.911 (1.85%, proxy) | 0.905 (1.96%, proxy) |
| `s_oracle` | 10 | 1.0 | 1.0 | 0.6 | 0.6 |
| `s_mech` | 10 | 1.0 | 0.8 (frozen tBTC) | 0.7 (eMode 1) | 0.7 (eMode 26) |
| `s_debtcoll` | 7 | 1.0 | 1.0 | 0.4 | 0.4 |
| `s_conc` | 6 | 1.0 | 0.2 | 1.0 | 1.0 |
| `s_comp` | 6 | 0.4 | 0.7 ($596.63) | 0.4 | 0.4 |
| `s_dorm` | 5 | 0.2 (+17.47% debt) | 1.0 (+0.06% debt) | 0.5 (quiet, unknown) | 0.2 (+3.86% debt) |
| `s_cost` | 5 | 1.0 | 1.0 | 1.0 | 1.0 |
| `s_gov` | 5 | 1.0 | 1.0 | 1.0 | 1.0 |
| **Total** | **100** | **77.2** | **71.0** | **63.4** | **61.8** |

Reading the scores:

- `0xc70ad21c…` wins on depth, net rate, move realism, oracle confidence and mechanics; it loses points on competition, activity and the USDT two-leg swap. Its score falls to 74.8 without an armed bundle.
- `0x5fbfd828…` scores second on a small 0.5 tBTC slice because the net rate is the highest usable (6.75%) and the account is dormant; it loses on depth, move realism (15.5% is a tail move), isolation and the small net ($596.63).
- `0xca686974…` is the largest near-line account but scores only 63.4 at a 1,000 weETH slice: the eMode 1.00% bonus caps `s_bonus` at 0.133, ETH-correlated debt/collateral limits `s_debtcoll` to 0.4, the adapter oracle source limits `s_oracle` to 0.6, and activity is unknown. Its 2,000 weETH slice on 0.05% would raise net dollars from $10,195.21 to $16,944.40 but `s_swap` would slip from 0.670 to 0.613 (`(0.9 - 0.348)/0.9`), lowering the score slightly; the dollar gain, not the score, is the reason to allow the 0.05% pool.
- `0xacf3e66f…` and `0xe4d85925…` would score `s_move = 0`, `s_debtcoll = 0` because price cancels; they cannot be ranked as near-to-crossing on price. `0x79792c51…` must be scored with USDT collateral, not the 1,739 LINK it holds.
- The weights are a proposal for the next scorer; no code changed in m330. The order agrees with the rank list at the top: swap depth first, net bonus second, move and volatility third, oracle and mechanics next.

## Failed, unknown and unread items with fixes

| Read or calculation | Result | Fix used or proposed | Shown in |
| --- | --- | --- | --- |
| eth.drpc.org RPC during setup | FAILED HTTP 429 | used publicnode and tenderly for all pinned reads | S1-S6 |
| Chainlink direct `latestRoundData` on 52 adapter sources | FAILED: revert on `latestRoundData` | read the adapter rate or underlying feed; Aave oracle price succeeded 69 of 69 | Section 6 |
| CRV/USD, SNX/USD, ENS/USD, 1INCH/USD status | UNKNOWN at S1 (ages 29,334 / 4,350 / 26,502 / 29,142 s) | directory gives 86,400 s heartbeat for all four, so ages are below heartbeat and they resolve OK; code fix: read heartbeat from directory when helper returns UNKNOWN | Section 6 |
| USDtb and USAT ONE USD feeds | UNKNOWN at S1 (ages 126 s); absent from directory | remain UNKNOWN; get heartbeat from issuer or Chainlink, or mark "UNKNOWN, not collateral" in helper; neither is collateral (LT 0, bonus 0) | Section 6 |
| UNI/USD and XAU/USD 30-day round walk | FAILED: 0 rows from aggregator walk | proxy `getRoundData`; 1,022 and 562 rounds | Section 4 |
| tBTC/WETH 0.05% quote | FAILED: pool empty ($0 / $0) | used 0.30% pool | Section 2 |
| PoolConfigurator log scan on wide ranges (50k / 10k blocks) | FAILED: RPC "Invalid parameters" | 500-block chunks; 15 chunks, 0 gaps, 20 logs | Section 7 |
| Focus-25 reserve holdings, first attempt | empty | second attempt: 25 accounts, 0 failures at 18:01:45 PST | Section 1 |
| Watchlist accounts with debt and HF 1.11-1.95 | NOT READ (holdings filter stopped at HF ≤1.10): 7 of 85 debt accounts | read holdings for all 85 debt accounts before scoring | Sections 1, 8 |
| `0xca686974…` 30-day crossing rate | NOT MEASURED (not in the 2,593 near-line set of C45) | add to the crossing-rate watch history | Sections 4, 11 |
| Per-account last activity time | NOT MEASURED | pull Borrow, Repay, Supply, Withdraw logs per account or Etherscan V2 history | Section 8 |
| 30-day USDT/USDC/DAI peg vol and weETH/WETH basis vol | NOT MEASURED | 30-day ratio series from pool or feed history | Section 5 |
| WBTC to USDT quote for `0xf183d5af…` | NOT READ | quote the WBTC/USDT 0.05% pool at about 14.3 WBTC | Section 2 |
| "Move to 1.00" for `0xacf3e66f…` (LINK/LINK) and `0xe4d85925…` (USDC/USDC) | INVALID: 1 - 1/HF does not apply when price cancels | marked "price cancels"; score `s_move = 0`, `s_debtcoll = 0` | Sections 4, 5, 12 |
| Best collateral ranked by rate for `0x79792c51…`, `0x9ff679ef…`, `0x360b9df7…`, `0x38e3c92a…` | capacity-short: holding did not cover the 50% seizure | recomputed with the best holding that covers the 50% seizure | Section 1 |
| FlashLiquidator `minProfitBps` 10, m207 tier-100 allowlist and Balancer 0 bps | not re-read at block 26,697,065; cited from m207 and AGENTS.md reads | read `minProfitBps`, allowlist and flash fee live on the next probe | Section 3 |

## Limits and what needs Chenzo

Limits of this read: one snapshot at block 26,697,065 (block time 2026-12-23 17:50:47 PST) for prices, reserves and accounts; pool balances and quotes at the same block between 18:03:11 and 18:08:53 PST; volatility from Chainlink rounds read 18:05:22-18:06:47 PST; governance scan 18:19:50 PST; no simulated liquidation transaction and no contract or code change. The 52 adapter-source freshness checks and the unread items above are open.

What needs Chenzo:

1. **Allow the weETH/WETH 0.05% pool in the FlashLiquidator swap allowlist.** The m207 tier-100 allowlist covers wstETH/weETH, but the 0.05% pool is not in it (C37). At block 26,697,065 the 0.05% pool gives $16,944.40 net on a 2,000 weETH slice (0.01% pool is capped at $2.586M WETH and $10,195.21 at 1,000 weETH). This is an owner action; nothing was sent.
2. **Approve depth-capped sizing.** Nominal 50% close bonuses are unreachable: `0xc70ad21c…` shows a nominal $1,478,455.55 at full 50% close but the 24,000 WETH quote returns $27.3M against $36.7M of repay, and 8,000 WETH is already negative; the usable net is about $40k-$44k per 1,000-4,000 WETH slice. Confirm the keeper should target capped slices, not full close.
3. **Same-block bundle readiness for entries above $1,000.** The three largest worked nets ($43,536; $16,944; $10,195) are above $1,000, where the last-20 sample shows a 0-block winning gap for 10 of 10 events. Arming a pre-signed bundle uses the owner key and was not done. Scores assume it is armed; without it, subtract 2.4 points on those entries.
4. **Long-tail probing.** 5 frozen reserves pay 10% nominal (UNI, STG, KNC, FXS, eBTC) and USDe/sUSDe pay 8.5% (7.65% net), but no current near-line or focus account holds them (S1/S2). Decide whether to spend sweep/read budget scanning for holders of these reserves, or stay with the current 97 watchlist and 25 focus accounts.
5. **Open oracle and data gaps.** The two ONE USD feeds remain UNKNOWN; the helper should read directory heartbeats so CRV, SNX, ENS and 1INCH stop returning UNKNOWN; adapter rates need the underlying feed read; USDT/USDC/DAI peg volatility, weETH/WETH basis volatility, per-account last activity, `0xca686974…` crossing history and the 7 unread watchlist accounts are NOT MEASURED or NOT READ.
6. **Owner-set floors unchanged.** Live `minProfitBps` 10 (policy target 1 bps) and m207 allowlist tier 100 were not touched or re-read at this block; the no-profit-floor policy from m321 stands (C48). Any change is an owner transaction and needs Chenzo.

## Sources and CITED.md entries

Every source below has a row in [docs/CITED.md](../CITED.md) (C31-C49). Read times are America/Los_Angeles (PST).

| CITED id | Source | PT read time | Used for |
| --- | --- | --- | --- |
| C31 | S1 live reads: mainnet RPC publicnode + tenderly, block 26,697,065 (69 reserves, 97 accounts, 78 holdings rows, 64 feed statuses, gas, ETH price) | 2026-12-23 17:50:49-17:57:26 PST | Sections 1, 4, 6, 8, 9, 10 |
| C32 | S2 focus-25 holdings, DataProvider config check, flash premium | 2026-12-23 18:00:32-18:01:45 PST | Sections 1, 3, 10 |
| C33 | S3 Uniswap V3 pools, slot0 mids, QuoterV2 quotes, Balancer Vault balances, block 26,697,065 | 2026-12-23 18:03:11-18:08:53 PST | Sections 2, 3, 6 |
| C34 | S4 Chainlink `feeds-mainnet.json` directory (305 feeds, HTTP 200) | 2026-12-23 18:04:07 PST | Section 6 |
| C35 | S5 Chainlink 30-day round history for ETH, BTC, LINK, AAVE, UNI, XAU | 2026-12-23 18:05:22-18:06:47 PST | Sections 4, 5, 9 |
| C36 | S6 PoolConfigurator governance log scan, blocks 26,690,000-26,697,065 | 2026-12-23 18:19:50 PST | Section 7 |
| C37 | [docs/profit/first-liquidation-net-2026-12-19.md](../profit/first-liquidation-net-2026-12-19.md) (m207) | 2026-12-19 16:56:10-17:00:04 PST | Sections 2, 3, 8 |
| C38 | [docs/audit/price-shock-2026-12-20.md](../audit/price-shock-2026-12-20.md) | 2026-12-20 17:28:34 PST | Section 8 |
| C39 | [docs/aave/RELIQUIDATION-FOCUS-2026-12-22.md](../aave/RELIQUIDATION-FOCUS-2026-12-22.md) (m286) | 2026-12-22 06:14:39 PST | Sections 4, 8, 10 |
| C40 | [docs/aave/CROSSING-RATE-2026-12-22.md](../aave/CROSSING-RATE-2026-12-22.md) | 2026-12-22 06:56:46 PST | corrections, context |
| C41 | [docs/aave/RELIQUIDATION-TARGETS-2026-12-22.md](../aave/RELIQUIDATION-TARGETS-2026-12-22.md) (m283) | 2026-12-22 05:25:07-05:38:35 PST | Sections 3, 10, 11 |
| C42 | [docs/COMPETITION-MAINNET.md](../COMPETITION-MAINNET.md) | window ends 2026-12-13 14:22:47 PST; doc read 2026-12-23 18:11 PST; generation time not stated | Section 11 |
| C43 | [docs/audit/history-scan-indicators-and-winning-contracts-2026-12-21.md](../audit/history-scan-indicators-and-winning-contracts-2026-12-21.md) | 2026-12-21 02:16:07 and 02:26:14 PST | Sections 8, 9, 10, 11 |
| C44 | [docs/audit/aave-history-scan-2026-12-23.md](../audit/aave-history-scan-2026-12-23.md) | 2026-12-23 13:01:23-13:18:35 PST | corrections, section 8 |
| C45 | [docs/audit/crossing-eta-2026-12-20.md](../audit/crossing-eta-2026-12-20.md) | 2026-12-20 16:07:17-16:43:47 PST | Sections 4, 8, 11 |
| C46 | [docs/canon/claims.md](../canon/claims.md), [01-aave-v3.md](../canon/01-aave-v3.md), [02-chainlink.md](../canon/02-chainlink.md) (m332) | 2026-12-23 15:35:56-15:36:28 PST | Sections 1, 6, 10 |
| C47 | [src/mainnet-oracle.mjs](../../src/mainnet-oracle.mjs) (m331) | code at head 57087ba; feed statuses read 2026-12-23 17:57:26 PST | Section 6 |
| C48 | [AGENTS.md](../../AGENTS.md) | 2026-12-23 18:11 PST (read for this report) | Sections 3, limits |
| C49 | [data/liquidation-scout/watchlist.json](../../data/liquidation-scout/watchlist.json) | 2026-12-16 14:17:41 PST (97 accounts at block 26,645,822; count confirmed by S1) | corrections |

