# Aave V3 Collateral Price Shock to 1.00 for Big Near Accounts (2026-12-20)

[← docs map](../INDEX.md) | [Targets below 1.00](targets-below-1-2026-12-20.md) | [Crossing ETAs](crossing-eta-2026-12-20.md)

Read-only calculation at pinned block `26674736`. No transaction was signed or sent, no money moved, no key was printed, and Supabase and the watchlist were not changed. All times are in `America/Los_Angeles` (`PST`, UTC-8).

## 1. Sources and Read Times

| Item | Value | Source | Read time (America/Los_Angeles) |
| --- | --- | --- | --- |
| Health, debt and 5% bonus | Pinned block `26674736`; top 30 by debt from Tables 2 and 3 with health at or below 1.05 and debt at least $1,000,000, plus the five named accounts | `docs/audit/targets-below-1-2026-12-20.md` and `data/discovery/aave-full-mainnet-2026-12-20.json` | 2026-12-20 16:07:17 PST |
| Collateral composition and debt | `69` reserves; `2139`/`2139` account-reserve calls succeeded, `0` failed; `31` accounts read; eMode category read for each account | Multicall3 `0xcA11bde05977b3631167028862bE2a173976CA11`, AaveProtocolDataProvider `0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD`, Pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` | 2026-12-20 17:28:34 PST |
| Oracle prices | `9` unique held assets, one `getAssetPrice` read per asset, `0` failed | AaveOracle `0x54586bE62E3c3580375aE3723C145253060Ca0C2` at block `26674736` | 2026-12-20 17:28:34 PST |

## 2. Method and Assumptions

**Two different percent falls are reported and labelled:**

- **Fall on that asset alone (single-asset fall):** the percent fall in that one collateral asset's price that brings health to exactly `1.00` while every other collateral asset price stays flat. For asset `i`: `percent = 100 * (C * L - D * 10000) * 10^decimals_i / (amount_i * price_i * L_i)`, where `C` is total collateral base, `L` is the account liquidation threshold in bps, `D` is total debt base, and `L_i` is asset `i`'s effective liquidation threshold in bps.
- **Equal-percent fall across all collateral:** the same percent fall applied to every collateral asset at once. `percent = 100 * (C * L - D * 10000) / (C * L)`.

**Assumptions, stated plainly:** the debt asset price stays flat; the interest rate stays flat; and health moves linearly with collateral value in the Aave formula `health = (collateral value * liquidation threshold) / debt`. A change in the debt side, interest accrual, a repay or a borrow changes the answer. This is arithmetic, not a prediction and not a send signal.

**eMode:** when an account is in an eMode category, the category's liquidation threshold is used for each collateral asset; otherwise the reserve's own liquidation threshold is used. Exact bigint arithmetic is used for health and percentages. Health is compared in bigint, never float. A failed oracle read stays `null`/FAILED, never zero. An account with no collateral gets `null`, never a number.

## 3. Counts

| Group | Count |
| --- | ---: |
| Accounts selected | 31 |
| Accounts within a `5%` equal-percent fall of 1.00 | 31 |
| Oracle price read failures | 0 |
| Oracle assets read (one per asset) | 9 |
| Reserve calls succeeded / failed | 2139 / 0 |

Sorted by the smallest equal-percent fall needed, then by debt USD (largest first).

## 4. Accounts and Percent Fall Needed

| Rank | Address | Health | Debt USD | 5% bonus USD | Biggest collateral asset and amount | Fall on that asset alone | Equal-percent fall on all collateral | Confidence |
| ---: | --- | ---: | ---: | ---: | --- | ---: | ---: | --- |
| 1 | `0x5047e08c576778fffce5934ac658c80ada1fcc4c` | `1.008540680909414511` | 5389932.08357766 | 269496.6041788830 | weETH 3386.226676645645740311 | 0.846835% | 0.846835% | OK |
| 2 | `0x1d46ce6b1d12b1ce9252034e9fb7a292db762e38` | `1.012452206873964082` | 6198482.89236438 | 309924.1446182190 | weETH 3909.302267358170189184 | 1.229905% | 1.229905% | OK |
| 3 | `0x2de2ee9153e603a5ca98d6fbfde23e00a44a4a12` | `1.014109496782527550` | 7038550.21221180 | 351927.5106105900 | weETH 3172.960354264246816748 | 1.949707% | 1.391318% | OK |
| 4 | `0xc81b6381bf13ac1dd80ad44775958c91bf962502` | `1.016427229586374028` | 12067677.01365931 | 603383.8506829655 | weETH 7640.807918680835017079 | 1.616173% | 1.616173% | OK |
| 5 | `0xda43cce1263c1b8c8bfacf517fc7dd19d7dd41bd` | `1.016838008026299609` | 16329701.93598715 | 816485.0967993575 | USDe 17869884.384780518195651935 | 1.655918% | 1.655918% | OK |
| 6 | `0xca686974913389d42f3c5f61010503daccdb487a` | `1.018816656646534355` | 51650062.21839775 | 2582503.1109198875 | weETH 22801.851439744041418537 | 2.655109% | 1.846912% | OK |
| 7 | `0x62bc66de718645a1f605638132a57213119aa5e1` | `1.019679213594033466` | 7733645.94633576 | 386682.2973167880 | osETH 5028.474049550928922811 | 1.929941% | 1.929941% | OK |
| 8 | `0x277786ef4715e0b7b4ecd7932157898389f78ddd` | `1.019703630576871961` | 11322212.84533093 | 566110.6422665465 | osETH 7361.963191167266579913 | 1.932289% | 1.932289% | OK |
| 9 | `0x1faa9bd9bc484cde1da5c4650483a8efe7b414c7` | `1.019736450995871228` | 5660924.21890099 | 283046.2109450495 | osETH 3680.981595624857409029 | 1.935446% | 1.935446% | OK |
| 10 | `0x91c56a2763178fd8b7e574ad32f174869fadf1b2` | `1.019943722659486224` | 5288617.79065675 | 264430.8895328375 | osETH 3439.590590821958099564 | 1.955374% | 1.955374% | OK |
| 11 | `0xf6e2c92410635986f16d3cff67f5a74f86683923` | `1.019943753865113204` | 5149269.85528908 | 257463.4927644540 | osETH 3348.962127123866080351 | 1.955377% | 1.955377% | OK |
| 12 | `0xee2826453a4fd5afeb7ceffeef3ffa2320081268` | `1.019955170279328333` | 15739090.23267094 | 786954.5116335470 | weETH 10000.000509473099016925 | 1.956475% | 1.956475% | OK |
| 13 | `0xba20c11a14c7f41589785cd6fc1809b03bd58ecb` | `1.020940285298189562` | 41921448.17420657 | 2096072.4087103285 | osETH 27291.347487939331123909 | 2.051078% | 2.051078% | OK |
| 14 | `0x3207363359ca0c11d11073ad48301e8c958b7910` | `1.022539522744285914` | 68513492.77681846 | 3425674.6388409230 | syrupUSDT 65811673.236007 | 2.204269% | 2.204269% | OK |
| 15 | `0xc9c454937a7938003fa37dc967ab0f95546f7954` | `1.023241138296220172` | 5349974.02871330 | 267498.7014356650 | weETH 3410.114638825700748052 | 2.271325% | 2.271325% | OK |
| 16 | `0x3b84d2ca0e7f68b6698f4920a0150a145794f42e` | `1.023405132685193120` | 12875132.61294276 | 643756.6306471380 | weETH 8208.023946937228856247 | 2.286986% | 2.286986% | OK |
| 17 | `0x5e9c1df66b6a1a5d2d7afd277a33d902c80f6f27` | `1.023829239888058609` | 11663297.81428087 | 583164.8907140435 | wstETH 6598.274851024105524881 | 2.327462% | 2.327462% | OK |
| 18 | `0xa711a3a64f2b2d7e05dc3f564d3862d7499c6d69` | `1.024448399970480975` | 384367492.92206020 | 19218374.6461030100 | USDe 360630237.640493621768272390 | 2.834795% | 2.386494% | OK |
| 19 | `0x777dac906678b50c6ef35116378bc805efcea833` | `1.024783566292027781` | 6094544.19756470 | 304727.2098782350 | weETH 3890.565186701427506024 | 2.418419% | 2.418419% | OK |
| 20 | `0x4f87de7d21aef48090958f7342e1f69dff790545` | `1.024802936885588976` | 106056476.03444336 | 5302823.8017221680 | weETH 67704.395849524572484039 | 2.420264% | 2.420264% | OK |
| 21 | `0xba5d9cc840745aeeeeedac5712e32f13ab8ea352` | `1.028642734058288774` | 12950815.77072724 | 647540.7885363620 | rsETH 7921.299279597964643936 | 2.981451% | 2.784517% | OK |
| 22 | `0x1cde180fd33935c744623d655696eb3a77e5d891` | `1.029049626353630067` | 5943467.95072842 | 297173.3975364210 | osETH 3899.999988225224646471 | 2.822956% | 2.822956% | OK |
| 23 | `0xf34d97c680803358a468e3c56337defaf85ca6da` | `1.031095530286829385` | 207744112.44795649 | 10387205.6223978245 | weETH 133434.134167833401777189 | 3.015775% | 3.015775% | OK |
| 24 | `0xde53bcda6527d2aa15ec733352c8d393c2e0ec99` | `1.032635106183951085` | 6301600.60864564 | 315080.0304322820 | rsETH 3963.221550156471641072 | 3.301976% | 3.158778% | OK |
| 25 | `0xf7462251c14d2fb83c7ab96367a7985423c83010` | `1.032998854884982885` | 47313720.04805173 | 2365686.0024025865 | rsETH 30909.101702479141529310 | 3.215970% | 3.194471% | OK |
| 26 | `0x755013a759c6c56d95b687ef4b2b9864f3654e60` | `1.033616371531465112` | 26498986.17805052 | 1324949.3089025260 | rsETH 17438.180211769123474777 | 3.252306% | 3.252306% | OK |
| 27 | `0x13d0503352f34b751cacfbe27e694b58561f2983` | `1.035045986284324480` | 7447241.93886081 | 372362.0969430405 | wstETH 4259.284177626989142007 | 3.385935% | 3.385935% | OK |
| 28 | `0x60d2d94acb969ca54e781007ee89f04c1a2e5943` | `1.036324740556542699` | 6239386.28323808 | 311969.3141619040 | wstETH 3572.886733529375849790 | 3.505150% | 3.505150% | OK |
| 29 | `0xcdfa7efe670869c6b6be4375654e0b206ef49c89` | `1.040592078956332908` | 170125821.42274512 | 8506291.0711372560 | rsETH 88355.711302392442744841 | 4.976103% | 3.900863% | OK |
| 30 | `0x2f881f41af772808b848c382370710dca0415bf9` | `1.045484676885791752` | 9722732.85358782 | 486136.6426793910 | wstETH 5616.781549152633755653 | 4.350582% | 4.350582% | OK |
| 31 | `0x8cb04249117d37fb42f3c805c1a60cfe801a0f6e` | `1.045723728054522929` | 20915479.51863088 | 1045773.9759315440 | rsETH 13925.067586235107234743 | 4.372448% | 4.372448% | OK |

## 5. Collateral Composition by Asset

| Address | Collateral by asset with amount | Fall on each asset alone |
| --- | --- | --- |
| `0x5047e08c576778fffce5934ac658c80ada1fcc4c` | weETH 3386.226676645645740311 (`0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee`) | weETH: 0.846835% |
| `0x1d46ce6b1d12b1ce9252034e9fb7a292db762e38` | weETH 3909.302267358170189184 (`0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee`) | weETH: 1.229905% |
| `0x2de2ee9153e603a5ca98d6fbfde23e00a44a4a12` | wstETH 1129.578804253779730934 (`0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0`); weETH 3172.960354264246816748 (`0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee`) | wstETH: 4.858024%; weETH: 1.949707% |
| `0xc81b6381bf13ac1dd80ad44775958c91bf962502` | weETH 7640.807918680835017079 (`0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee`) | weETH: 1.616173% |
| `0xda43cce1263c1b8c8bfacf517fc7dd19d7dd41bd` | USDe 17869884.384780518195651935 (`0x4c9edd5852cd905f086c759e8383e09bff1e68b3`) | USDe: 1.655918% |
| `0xca686974913389d42f3c5f61010503daccdb487a` | wstETH 7445.060819900528763969 (`0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0`); cbETH 1535.079371700904178466 (`0xbe9895146f7af43049ca1c1ae358b0541ea49704`); weETH 22801.851439744041418537 (`0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee`) | wstETH: 7.213176%; cbETH: 38.202017%; weETH: 2.655109% |
| `0x62bc66de718645a1f605638132a57213119aa5e1` | osETH 5028.474049550928922811 (`0xf1c9acdc66974dfb6decb12aa385b9cd01190e38`) | osETH: 1.929941% |
| `0x277786ef4715e0b7b4ecd7932157898389f78ddd` | osETH 7361.963191167266579913 (`0xf1c9acdc66974dfb6decb12aa385b9cd01190e38`) | osETH: 1.932289% |
| `0x1faa9bd9bc484cde1da5c4650483a8efe7b414c7` | osETH 3680.981595624857409029 (`0xf1c9acdc66974dfb6decb12aa385b9cd01190e38`) | osETH: 1.935446% |
| `0x91c56a2763178fd8b7e574ad32f174869fadf1b2` | osETH 3439.590590821958099564 (`0xf1c9acdc66974dfb6decb12aa385b9cd01190e38`) | osETH: 1.955374% |
| `0xf6e2c92410635986f16d3cff67f5a74f86683923` | osETH 3348.962127123866080351 (`0xf1c9acdc66974dfb6decb12aa385b9cd01190e38`) | osETH: 1.955377% |
| `0xee2826453a4fd5afeb7ceffeef3ffa2320081268` | weETH 10000.000509473099016925 (`0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee`) | weETH: 1.956475% |
| `0xba20c11a14c7f41589785cd6fc1809b03bd58ecb` | osETH 27291.347487939331123909 (`0xf1c9acdc66974dfb6decb12aa385b9cd01190e38`) | osETH: 2.051078% |
| `0x3207363359ca0c11d11073ad48301e8c958b7910` | syrupUSDT 65811673.236007 (`0x356b8d89c1e1239cbbb9de4815c39a1474d5ba7d`) | syrupUSDT: 2.204269% |
| `0xc9c454937a7938003fa37dc967ab0f95546f7954` | weETH 3410.114638825700748052 (`0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee`) | weETH: 2.271325% |
| `0x3b84d2ca0e7f68b6698f4920a0150a145794f42e` | weETH 8208.023946937228856247 (`0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee`) | weETH: 2.286986% |
| `0x5e9c1df66b6a1a5d2d7afd277a33d902c80f6f27` | wstETH 6598.274851024105524881 (`0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0`) | wstETH: 2.327462% |
| `0xa711a3a64f2b2d7e05dc3f564d3862d7499c6d69` | USDe 360630237.640493621768272390 (`0x4c9edd5852cd905f086c759e8383e09bff1e68b3`); sUSDe 53569999.999999999999999997 (`0x9d39a5de30e57443bff2a8307a4256c8797a3497`) | USDe: 2.834795%; sUSDe: 15.090778% |
| `0x777dac906678b50c6ef35116378bc805efcea833` | weETH 3890.565186701427506024 (`0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee`) | weETH: 2.418419% |
| `0x4f87de7d21aef48090958f7342e1f69dff790545` | weETH 67704.395849524572484039 (`0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee`) | weETH: 2.420264% |
| `0xba5d9cc840745aeeeeedac5712e32f13ab8ea352` | wstETH 486.223606660993798926 (`0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0`); rsETH 7921.299279597964643936 (`0xa1290d69c65a6fe4df752f95823fae25cb99e5a7`) | wstETH: 42.155773%; rsETH: 2.981451% |
| `0x1cde180fd33935c744623d655696eb3a77e5d891` | osETH 3899.999988225224646471 (`0xf1c9acdc66974dfb6decb12aa385b9cd01190e38`) | osETH: 2.822956% |
| `0xf34d97c680803358a468e3c56337defaf85ca6da` | weETH 133434.134167833401777189 (`0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee`) | weETH: 3.015775% |
| `0xde53bcda6527d2aa15ec733352c8d393c2e0ec99` | rETH 200.705564022079308944 (`0xae78736cd615f374d3085123a210448e74fc6393`); rsETH 3963.221550156471641072 (`0xa1290d69c65a6fe4df752f95823fae25cb99e5a7`) | rETH: 60.164170%; rsETH: 3.301976% |
| `0xf7462251c14d2fb83c7ab96367a7985423c83010` | wstETH 180.542805077039878544 (`0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0`); rsETH 30909.101702479141529310 (`0xa1290d69c65a6fe4df752f95823fae25cb99e5a7`) | wstETH: 477.845266%; rsETH: 3.215970% |
| `0x755013a759c6c56d95b687ef4b2b9864f3654e60` | rsETH 17438.180211769123474777 (`0xa1290d69c65a6fe4df752f95823fae25cb99e5a7`) | rsETH: 3.252306% |
| `0x13d0503352f34b751cacfbe27e694b58561f2983` | wstETH 4259.284177626989142007 (`0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0`) | wstETH: 3.385935% |
| `0x60d2d94acb969ca54e781007ee89f04c1a2e5943` | wstETH 3572.886733529375849790 (`0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0`) | wstETH: 3.505150% |
| `0xcdfa7efe670869c6b6be4375654e0b206ef49c89` | wstETH 21137.238614403644139250 (`0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0`); rsETH 88355.711302392442744841 (`0xa1290d69c65a6fe4df752f95823fae25cb99e5a7`) | wstETH: 18.052809%; rsETH: 4.976103% |
| `0x2f881f41af772808b848c382370710dca0415bf9` | wstETH 5616.781549152633755653 (`0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0`) | wstETH: 4.350582% |
| `0x8cb04249117d37fb42f3c805c1a60cfe801a0f6e` | rsETH 13925.067586235107234743 (`0xa1290d69c65a6fe4df752f95823fae25cb99e5a7`) | rsETH: 4.372448% |

## 6. Oracle Prices Read Once per Asset

| Asset | Symbol | Oracle price USD | Raw price (8 decimals) | Status | Oracle read host |
| --- | --- | ---: | ---: | --- | --- |
| `0x356b8d89c1e1239cbbb9de4815c39a1474d5ba7d` | syrupUSDT | $1.15708550 | 115708550 | OK | https://mainnet.gateway.tenderly.co |
| `0x4c9edd5852cd905f086c759e8383e09bff1e68b3` | USDe | $0.99913768 | 99913768 | OK | https://eth.drpc.org |
| `0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0` | wstETH | $1904.99958907 | 190499958907 | OK | https://mainnet.gateway.tenderly.co |
| `0x9d39a5de30e57443bff2a8307a4256c8797a3497` | sUSDe | $1.26350214 | 126350214 | OK | https://eth.drpc.org |
| `0xa1290d69c65a6fe4df752f95823fae25cb99e5a7` | rsETH | $1653.34646584 | 165334646584 | OK | https://eth.drpc.org |
| `0xae78736cd615f374d3085123a210448e74fc6393` | rETH | $1791.79725340 | 179179725340 | OK | https://mainnet.gateway.tenderly.co |
| `0xbe9895146f7af43049ca1c1ae358b0541ea49704` | cbETH | $1744.50639070 | 174450639070 | OK | https://eth.drpc.org |
| `0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee` | weETH | $1689.80690952 | 168980690952 | OK | https://eth.drpc.org |
| `0xf1c9acdc66974dfb6decb12aa385b9cd01190e38` | osETH | $1650.77557150 | 165077557150 | OK | https://eth.drpc.org |

## 7. Limits

- Read-only: no sign, no send, no key, no live Supabase write and no watchlist change.
- The 5% bonus is nominal `debt * 0.05`, not net profit; it ignores close factor, asset-specific bonus, swap fee, slippage and gas.
- `0xCA6869` is not in Tables 2 or 3 because it is on the watchlist; its health, debt and bonus come from the committed full-history discovery JSON at block `26674736`, and its collateral composition was read at the same block.
- Health from the committed JSON matches `getUserAccountData` at the pinned block for all `31` selected accounts.
- Full precision rows, per-asset single-asset falls and the read snapshot are in [data/discovery/price-shock-2026-12-20.json](../../data/discovery/price-shock-2026-12-20.json).
