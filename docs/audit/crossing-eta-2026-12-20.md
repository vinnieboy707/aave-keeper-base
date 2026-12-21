# Aave V3 Near-Line Crossing ETAs (2026-12-20)

[← docs map](../INDEX.md) | [Near-line watch](../WATCH-NEAR.md)

Read-only calculation from the two saved reads. No transaction was signed or sent, no money moved, no key was printed, and Supabase and the watchlist were not changed. All times are in `America/Los_Angeles` (`PST`, UTC-8).

**Linear extrapolation assumes the same collateral move continues.** An ETA is arithmetic from two points, not a prediction, not advice and not a send signal. A collateral price change, repay, borrow or liquidation can stop or reverse the move at any block.

## 1. Sources and Window

| Read | Block | Read time (America/Los_Angeles) | Read time (UTC) | Accounts | Source |
| --- | ---: | --- | --- | ---: | --- |
| Start | 26674736 | 2026-12-20 16:07:17 PST | 2026-12-21T00:07:17.483Z | 2593 | `data/liquidation-scout/watch-near.json` |
| End | 26675253 | 2026-12-20 16:43:47 PST | 2026-12-21T00:43:47.595Z | 2593 | `state/watch-near/last.json` |

The exact window is `2190112` ms = `36.501866` minutes = `0.608364` hours (`36.5` minutes rounded). Every account is joined by lower-case address at exact 18-decimal bigint health. A missing account, duplicate account or failed read stops the calculation; a failed read is never treated as zero.

## 2. Method and Low Confidence

For a falling account, health fell by `healthStart - healthNow` raw units. Fall per hour is `(healthStart - healthNow) * 3,600,000 / windowMs`. ETA hours to the exact `1.00` line is `(healthNow - 1.00) * windowMs / ((healthStart - healthNow) * 3,600,000)`. Both use bigint arithmetic at 18 decimals; no float comparison is used.

**LOW CONFIDENCE** is flagged when any of these is true:

- fall per hour is below `0.000100000000000000` (tiny fall);
- the read window is under `30` minutes (window too short to trust); or
- ETA is over `24` hours, which is far beyond this `36.501866`-minute window (window too short to trust that far).

An account already at or below `1.00` on the second read that also fell is marked `ALREADY BELOW 1.00` and is not a future crossing. It stays in the falling count below but is not ranked. An ETA beyond the JavaScript Date range keeps its exact `etaHours` in the JSON, has `null` clock time fields and is marked LOW CONFIDENCE.

## 3. Counts

| Group | Count |
| --- | ---: |
| Watch-near accounts joined | 2593 / 2593 |
| Falling | 833 |
| Not falling (flat or rose) | 1760 |
| Falling and above 1.00 (future crossing candidates) | 785 |
| Falling and already at or below 1.00 | 48 |
| LOW CONFIDENCE among future crossing candidates | 779 |

Bonus is the nominal `5%` of current debt USD, not net profit. Debt is from the end read at block `26675253`.

## 4. Top 25 Soonest Future Crossings

| Rank | Address | Health now | Fall per hour | ETA hours | ETA clock (America/Los_Angeles) | Debt USD | 5% bonus USD | Confidence |
| ---: | --- | ---: | ---: | ---: | --- | ---: | ---: | --- |
| 1 | `0x09d6faa9fe116df08aaee5c250b05d651bb1a089` | `1.017723852162316631` | `0.014952034489668211` | `1.185380` | 2026-12-20 17:54:54 PST | 0.00251952 | 0.0001259760 | OK |
| 2 | `0xe977fe44a75e83e35a7525964c5defb72fee46fd` | `1.027207215000973246` | `0.014920399480767269` | `1.823491` | 2026-12-20 18:33:12 PST | 0.00092474 | 0.0000462370 | OK |
| 3 | `0x83af44fe7db2049c039798a5825e3c9bf9f71eba` | `1.003414412651486057` | `0.000759801544187604` | `4.493821` | 2026-12-20 21:13:25 PST | 3.19390780 | 0.1596953900 | OK |
| 4 | `0xbe61575c6f483d32909ea63c2d69ba45abb96455` | `1.043728266959997438` | `0.004446663162749391` | `9.833950` | 2026-12-21 02:33:49 PST | 14.20640589 | 0.7103202945 | OK |
| 5 | `0xf38b2fbf33c321b1ed54bc04670cf3f7b449f6ea` | `1.002461398728428701` | `0.000229509179961223` | `10.724619` | 2026-12-21 03:27:16 PST | 0.00005505 | 0.0000027525 | OK |
| 6 | `0x0105e9fafac3701edb4ae89e56646f59d6d4f62d` | `1.044089538508713650` | `0.003408048005283926` | `12.936888` | 2026-12-21 05:40:00 PST | 0.00136969 | 0.0000684845 | OK |
| 7 | `0xd611d10cf51552227cab601a3788a6be52d53ae0` | `1.000295988911960419` | `0.000022741969039208` | `13.015096` | 2026-12-21 05:44:41 PST | 19.17776704 | 0.9588883520 | LOW CONFIDENCE (fall_tiny) |
| 8 | `0xf5afc0c9f0f7469cb47e030a798bfae86176ad3e` | `1.001043313747941283` | `0.000071207470511365` | `14.651745` | 2026-12-21 07:22:53 PST | 0.02310906 | 0.0011554530 | LOW CONFIDENCE (fall_tiny) |
| 9 | `0x306694d6399faf7db323b32e45cbf45bc2d820ff` | `1.000459192040671295` | `0.000029966586793646` | `15.323468` | 2026-12-21 08:03:12 PST | 0.00054879 | 0.0000274395 | LOW CONFIDENCE (fall_tiny) |
| 10 | `0xdaa95a36d6cbd4e58a89253d3a19e26b067960c7` | `1.019929586842597290` | `0.000772509159039024` | `25.798512` | 2026-12-21 18:31:42 PST | 29.16279394 | 1.4581396970 | LOW CONFIDENCE (eta_beyond_24h) |
| 11 | `0x81ba93b26bce8ca5d649b6607df15e6d45462d8f` | `1.019416937008084814` | `0.000729803035981197` | `26.605722` | 2026-12-21 19:20:08 PST | 2.26696981 | 0.1133484905 | LOW CONFIDENCE (eta_beyond_24h) |
| 12 | `0xfa59d547b65504ee563cbcc222cf40c86cb452b8` | `1.022473233404710920` | `0.000823362592764581` | `27.294455` | 2026-12-21 20:01:27 PST | 0.00000934 | 0.0000004670 | LOW CONFIDENCE (eta_beyond_24h) |
| 13 | `0x1f9ae272a208e33004379cc3e3a2da6e2e068444` | `1.000058139610676459` | `0.000001829077633822` | `31.786300` | 2026-12-22 00:30:58 PST | 7.35635301 | 0.3678176505 | LOW CONFIDENCE (fall_tiny, eta_beyond_24h) |
| 14 | `0x23e06e52e00f2214310657c89a4d3fd333d351d7` | `1.000134881762621616` | `0.000003999657471032` | `33.723328` | 2026-12-22 02:27:11 PST | 6.12270172 | 0.3061350860 | LOW CONFIDENCE (fall_tiny, eta_beyond_24h) |
| 15 | `0x0c40d4424e601ed476b7ae49a989efcdbe90b15d` | `1.010694806020826324` | `0.000303054521710489` | `35.290039` | 2026-12-22 04:01:11 PST | 0.33645880 | 0.0168229400 | LOW CONFIDENCE (eta_beyond_24h) |
| 16 | `0x29e42111289e5a6c37daae9f71f828d3c27041ab` | `1.048991596638655462` | `0.001101303490033937` | `44.485100` | 2026-12-22 13:12:53 PST | 0.00000595 | 0.0000002975 | LOW CONFIDENCE (eta_beyond_24h) |
| 17 | `0xbdf71cbb6853c1ed8658907a71e7c60559ee937d` | `1.030030030030030030` | `0.000654511552257710` | `45.881588` | 2026-12-22 14:36:41 PST | 0.00001998 | 0.0000009990 | LOW CONFIDENCE (eta_beyond_24h) |
| 18 | `0xe426e3dfd7d11a87c1674e4146dc9bfedb87569d` | `1.000216552927066750` | `0.000004167512216821` | `51.962157` | 2026-12-22 20:41:31 PST | 468.09611199 | 23.4048055995 | LOW CONFIDENCE (fall_tiny, eta_beyond_24h) |
| 19 | `0x2b7e10e416b91c54e6742c6c83c278553df28c90` | `1.023445945945945945` | `0.000445876189366263` | `52.583982` | 2026-12-22 21:18:49 PST | 0.00002072 | 0.0000010360 | LOW CONFIDENCE (eta_beyond_24h) |
| 20 | `0x2ce8733ed62473d31e4f0f40b5b36d37c4989791` | `1.001879269019582768` | `0.000032966305472494` | `57.005751` | 2026-12-23 01:44:08 PST | 103.99819066 | 5.1999095330 | LOW CONFIDENCE (fall_tiny, eta_beyond_24h) |
| 21 | `0x7beafe6ea85d5672b85254ad3f7f60a35b610d2f` | `1.032111642273374487` | `0.000558025161688484` | `57.545151` | 2026-12-23 02:16:30 PST | 0.06721110 | 0.0033605550 | LOW CONFIDENCE (eta_beyond_24h) |
| 22 | `0xa4faa145aea9990d3025417c82826aab034fa68f` | `1.036910133843212237` | `0.000523540737942924` | `70.500977` | 2026-12-23 15:13:51 PST | 0.00002615 | 0.0000013075 | LOW CONFIDENCE (eta_beyond_24h) |
| 23 | `0xb17f3fcd75e92ef534052cf6cd3ae1f123b3db04` | `1.029523293607800650` | `0.000366770808871423` | `80.495210` | 2026-12-24 01:13:30 PST | 0.00004615 | 0.0000023075 | LOW CONFIDENCE (eta_beyond_24h) |
| 24 | `0xfc8f13e3822abb556f5ca2dbeacca6a8b6c023ea` | `1.011140488525324636` | `0.000133297906575887` | `83.575870` | 2026-12-24 04:18:20 PST | 0.11021619 | 0.0055108095 | LOW CONFIDENCE (eta_beyond_24h) |
| 25 | `0x225c0265c2ae1acae7de7120342e34ceb9ac5536` | `1.001564283282194772` | `0.000016288101219731` | `96.038406` | 2026-12-24 16:46:05 PST | 0.96930116 | 0.0484650580 | LOW CONFIDENCE (fall_tiny, eta_beyond_24h) |

## 5. Five Biggest Bonuses Among the Top 25

| Address | Debt USD | 5% bonus USD | Fall per hour | ETA hours | ETA clock (America/Los_Angeles) | Rank |
| --- | ---: | ---: | ---: | ---: | --- | ---: |
| `0xe426e3dfd7d11a87c1674e4146dc9bfedb87569d` | 468.09611199 | 23.4048055995 | `0.000004167512216821` | `51.962157` | 2026-12-22 20:41:31 PST | 18 |
| `0x2ce8733ed62473d31e4f0f40b5b36d37c4989791` | 103.99819066 | 5.1999095330 | `0.000032966305472494` | `57.005751` | 2026-12-23 01:44:08 PST | 20 |
| `0xdaa95a36d6cbd4e58a89253d3a19e26b067960c7` | 29.16279394 | 1.4581396970 | `0.000772509159039024` | `25.798512` | 2026-12-21 18:31:42 PST | 10 |
| `0xd611d10cf51552227cab601a3788a6be52d53ae0` | 19.17776704 | 0.9588883520 | `0.000022741969039208` | `13.015096` | 2026-12-21 05:44:41 PST | 7 |
| `0xbe61575c6f483d32909ea63c2d69ba45abb96455` | 14.20640589 | 0.7103202945 | `0.004446663162749391` | `9.833950` | 2026-12-21 02:33:49 PST | 4 |

## 6. Nearest Big Accounts by Debt

| Prefix | Address | Status | Health start | Health now | Measured fall per hour | ETA hours | ETA clock (America/Los_Angeles) | Debt USD | 5% bonus USD |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| 0xdA43ccE1 | `0xda43cce1263c1b8c8bfacf517fc7dd19d7dd41bd` | FALLING | `1.016838008026299609` | `1.016829800847110236` | 0.000013490563533619 | 1247.523930 | 2027-02-10 16:15:13 PST | 16329836.00327946 | 816491.8001639730 |
| 0xCA6869 | not in watch-near | NOT IN WATCH-NEAR | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| 0xee282645 | `0xee2826453a4fd5afeb7ceffeef3ffa2320081268` | FALLING | `1.019955170279328333` | `1.019951222354489385` | 0.000006489407582905 | 3074.428921 | 2027-04-27 20:09:31 PDT | 15840363.56689589 | 792018.1783447945 |
| 0xBA20c11a | `0xba20c11a14c7f41589785cd6fc1809b03bd58ecb` | NOT FALLING | `1.020940285298189562` | `1.020940818819660415` | NOT FALLING (change 0.000000533521470853 over the window) | n/a | n/a | 42191192.15364748 | 2109559.6076823740 |
| 0x32073633 | `0x3207363359ca0c11d11073ad48301e8c958b7910` | FALLING | `1.022539522744285914` | `1.022537790929859373` | 0.000002846672652150 | 7917.240119 | 2027-11-15 13:58:12 PST | 68514055.27443489 | 3425702.7637217445 |

`0xCA6869` is not one of the `2,593` accounts in `data/liquidation-scout/watch-near.json`; it is only in the older `data/liquidation-scout/watchlist.json` read at block `26645822`, so these two reads give it no measured fall and no ETA. `0xBA20c11a` rose over the window and is marked `NOT FALLING`. The three falling big accounts have tiny falls and very long ETAs, so all three are LOW CONFIDENCE.

## 7. Full Output

The complete joined rows, top lists and big-account rows are in [data/discovery/crossing-eta-2026-12-20.json](../../data/discovery/crossing-eta-2026-12-20.json). The calculation is `src/crossing-eta.ts`; the report writer is `scripts/crossing-eta.ts`; the guards are `tests/crossing-eta.test.ts`.
