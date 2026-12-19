# m167 independent verification — Maker/Sky liquidation research (2026-12-19)

Verifier: Freebuff (verify agent, m167). This was a read-only verification. No
private key, keystore password, token or other secret value was read, printed or
stored. No transaction was signed or sent, nothing was deployed, and no money
moved. This audit added only this proof document and the m167 ledger item; it
changed no code, tests or research text.

All California times below are America/Los_Angeles (PST, UTC−8 on this date).
The UTC time is shown where a source gives it. Page-fetch times are the nearest
terminal clock in the same response; the web tool does not stamp seconds.

Strict mode: every failed read is named in section 6. No failed read is used as
a zero or as an empty result.

## Hashes and reads

| Item | Hash or value | Source and California read time |
| --- | --- | --- |
| Commit under test | `4531016fcb5729ee41a626bb7c8468223f1be4aa` (`docs: research Maker/Sky vault liquidations as next venue`, commit time 2026-12-19T14:56:10Z / 06:56:10 PST) | `git show -s --format='%H %cI %s' 4531016` in fresh clone, read 2026-12-19 07:37:55 PST |
| Research file | `docs/research/maker-sky-liquidations-2026-12-19.md`, sha256 `21fb96b3078c2b5abbd37ce9c770775be8008ee537c16fc198530057c97cd7da` | `sha256sum` in fresh clone, read 2026-12-19 07:37:55 PST |
| Doc state block | 26,664,899, hash `0xd251ae3c62c17767b18dd5d460dd0e1289b25115520fedd8acff722b47f818de`, block time 2026-12-19 14:06:35 UTC / 06:06:35 PST | `eth_getBlockByNumber` from `https://rpc.mevblocker.io`, read 2026-12-19 07:12:32 PST |
| Fresh latest block | 26,665,227, hash `0x51d6f3d79ac093ad51db27190978f3663fd79c053bcd85025de7b550ffc9099b`, block time 2026-12-19 15:12:23 UTC / 07:12:23 PST | `eth_getBlockByNumber` from `https://rpc.mevblocker.io`, read 2026-12-19 07:13:05 PST |
| Event window start | Block 26,465,015, hash `0x23863464565e3711a3aaa08582be268ce9086b995edcabaf6b8a8cccb5cda6aa`, time 2026-11-21 17:37:11 UTC / 09:37:11 PST | `eth_getBlockByNumber` from `https://rpc.mevblocker.io`, read 2026-12-19 07:13 PST |
| Event window end | Block 26,665,014, hash `0x07cba72941edd6c67d264a02f5fa4b67573508077e1b77ae73d98711970ad320`, time 2026-12-19 14:29:35 UTC / 06:29:35 PST | `eth_getBlockByNumber` from `https://rpc.mevblocker.io`, read 2026-12-19 07:13 PST |

The fresh clone is `/workspace/chats/998b87db2f5c8c9cca6b0ce4/m167-verify-aave`,
remote `https://github.com/vinnieboy707/aave-keeper-base.git`. Its parent `main`
at clone time was `4531016`; the requested head `937c8d4` is an ancestor. The
chain read used a second provider (`rpc.mevblocker.io`, plus
`eth.drpc.org` spot checks); the research doc used `publicnode`. The
`publicnode` archive read failed first; see section 6.

## 1. Public pages opened (S1–S9)

All pages below were opened by the verifier on 2026-12-19. The doc's source
register date (2026-12-19) matches. Numbers quoted in this section carry the
page code and the verifier read time in the same row.

| Code | URL | Page date | Verifier read time (PST) | Result |
| --- | --- | --- | --- | --- |
| S1 | <https://developers.sky.money/protocol/vaults/collateral-liquidation> | no page date shown | 2026-12-19 07:14 | Confirms flash lending except gas; instant settlement; OSM delay **between one and two hours**; `buf = 1.2` gives 1,200 from 1,000; `cut = 0.99` is 1% per `step`; `chip = 0.02` is 2%; `tip = 100` DAI; `Hole = 10,000,000` DAI; `chop = 1.13` on 1,000 DAI gives 1,130 DAI; breaker stages 0–3; `clipperCallee` wallet note; `take`/`redo` and `chost` warning. All match the doc. |
| S2 | <https://docs.makerdao.com/smart-contract-modules/dog-and-clipper-detailed-documentation> | no page date shown | 2026-12-19 07:14 | Confirms instant settlement; flash lending except gas; OSM delay **between one and two hours**; `buf = 1.2` gives 1,200 from 1,000; `tip = 100` DAI example; `Hole = 10,000,000` DAI example; `chop = 1.13` on 1,000 DAI gives 1,130 DAI; `redo` rule; `chost` rule; four-stage breaker; `kick`/`yank` authenticated; `take`/`redo` external; substantial front-running warning for zero-capital keepers and the proxy/capital/gas advice. All match the doc. |
| S3 | <https://docs.makerdao.com/keepers/the-auctions-of-the-maker-protocol> | no page date shown | 2026-12-19 07:37 | Confirms anyone can monitor Vaults and trigger liquidation when the ratio is breached, and that Keepers are external actors. Matches the doc. |
| S4 | <https://docs.makerdao.com/keepers/auction-keepers/auction-keeper-bot-setup-guide> | legacy Kovan guide; no page date shown | 2026-12-19 07:10 | Confirms RPC host, keystore and password, bidding model, `--vat-dai-target`, `--from-block`, separate keeper per collateral (`flip`) plus `flap`/`flop` keepers, legacy Kovan walkthrough, and gas spent on approvals, biting a CDP, and starting `flap`/`flop` or `kick` auctions. **Finding:** the page contains no `clip` or `clipper` wording; see section 5. |
| S5 | <https://github.com/sky-ecosystem/governance-manual/blob/main/parameter-index/vault-risk/param-liquidation-ratio.md> | page last reviewed **2022-11-04** | 2026-12-19 07:37 | Confirms `mat`, containing contract `MCD_SPOT`, the illustrative ETH-A 150% example (1 ETH at $1,000, 500 DAI, liquidation below $750), and that each vault type has its own ratio. The 150% is an example, not a live value. Matches the doc. |
| S6 | <https://github.com/sky-ecosystem/governance-manual/blob/main/parameter-index/vault-risk/param-liquidation-penalty.md> | page last reviewed **2022-11-04** | 2026-12-19 07:10 | Confirms `chop`, 13% example, and that penalty should stay higher than `tip + chip`. **Note:** S6's own example is 100 DAI debt → 113 DAI, not 1,000 → 1,130; the 1,000 → 1,130 example is on S1 and S2. Same 13% ratio. |
| S7 | <https://raw.githubusercontent.com/sky-ecosystem/dss/liq-2.0/src/dog.sol> | `liq-2.0` branch source, no date | 2026-12-19 07:10 | Confirms `bark` has no `auth`; unsafe condition `spot > 0 && ink * spot < art * rate`; `Hole > Dirt && milk.hole > milk.dirt`; `tab = due * chop / WAD`; `Bark` event; partial-liquidation/dust logic. **Finding:** dusty-leftover branch does not revert; see section 5. |
| S8 | <https://raw.githubusercontent.com/sky-ecosystem/dss/liq-2.0/src/clip.sol> | `liq-2.0` branch source, no date | 2026-12-19 07:14 | Confirms `kick` auth + `isStopped(1)`, `redo` and `take` without auth with `isStopped(2)`/`isStopped(3)`, `yank` auth; `top = rmul(getFeedPrice(), buf)`; `coin = tip + wmul(tab, chip)`; redo incentive only when `tab >= chost && lot * feedPrice >= chost`; `take` `max >= price`, no-reset check, `chost` adjustment/revert; `clipperCall` only when `data.length > 0 && who != vat && who != dog`; `status` uses `elapsed > tail || rdiv(price, top) < cusp`. Matches the doc. S8 does **not** contain `bark`; S7 confirms `bark` has no auth. |
| S9 | <https://chainlog.skyeco.com/api/mainnet/active.json> | active mainnet file, read 2026-12-19 07:14 | 2026-12-19 07:14 | Confirms `MCD_DOG` `0x135954d155898D42C90D2a57824C690e0c7BEf1B`, `MCD_VAT` `0x35D1b3F3D7966A1DFE207aa4514C12a259A0492B`, `MCD_SPOT` `0x65C79fcB50Ca1594B025960e539eD7A9a6D434A3`, `ILK_REGISTRY` `0x5a464C28D19848f44199D003BeF5ecc87d090F87`, `CHANGELOG` `0xdA0Ab1e0017DEbCd72Be8599041a2aa3bA7e740F`, `CDP_MANAGER` `0x5ef30b9986345249bc32d8928B7ee64DE9435E39`. All match the doc. |

## 2. Chain state: doc block and fresh latest read

Doc block numbers below were read from `https://rpc.mevblocker.io` at block
26,664,899 on 2026-12-19 07:12:32 PST (07:12:03–07:13:06 PST script window).
The same calls were repeated on `https://eth.drpc.org` at the same block; the
seven spot checks returned the same values (read 2026-12-19 07:12–07:13 PST):
`Dog.Hole`, `Dog.Dirt`, `IlkRegistry.count`, `CDP_MANAGER.cdpi()` at block
26,665,034, and ETH-A `Spotter.ilks`, `Vat.ilks`, `Dog.ilks` and Clipper `buf`.
The fresh state was read from `https://rpc.mevblocker.io` at block 26,665,227
on 2026-12-19 07:13:05 PST. `eth_gasPrice` was read on both providers in the
same 07:12–07:13 PST window.

| Quantity | Doc at block 26,664,899 | Verified at block 26,664,899 (read 07:12:32 PST) | Fresh at block 26,665,227 (read 07:13:05 PST) |
| --- | ---: | ---: | ---: |
| `IlkRegistry.count()` | 32 | 32 | 32 |
| `Dog.Hole` | 150,000,000 DAI | 150,000,000 DAI | 150,000,000 DAI |
| `Dog.Dirt` | 0 DAI | 0 DAI | 0 DAI |
| `Dog.live` | 1 | 1 | 1 |
| `Vat.live` | 1 | 1 | 1 |
| `CDP_MANAGER.cdpi()` | 32,023 at block 26,665,034 | 32,023 at block 26,665,034 (block time 06:33:35 PST; drpc same) | 32,023 at block 26,665,227 |
| Base fee | 0.149950732 gwei | 149,950,732 wei = 0.149950732 gwei | 127,675,159 wei = 0.127675159 gwei |
| `eth_gasPrice` | 0.149950742 gwei | Not reproducible at an old block; both providers now return 0.136791046 gwei | 0.136791046 gwei (mevblocker and drpc agree) |
| Clipper-backed / non-Clipper ilks | 13 / 19 | 13 / 19 | 13 / 19 |
| ETH-A `Vat.spot` / `mat` / OSM | 1,077.972413793103448 DAI/WETH / 145% / 1,563.06 DAI | 1,077.972413793103448 (`1077972413793103448275862068965` ray) / `1450000000000000000000000000` ray / 1,563.06 DAI | Clipper parameters unchanged; see below |

The doc's ETH-A OSM figure is exact arithmetic: `1,077.972413793103448 × 1.45
= 1,563.06` DAI (source values above, read 07:12:32 PST; arithmetic checked
07:37 PST).

### Tables 2.1, 2.2 and 2.3

A parser compared all 32 rows (13 in table 2.1, 19 in table 2.2) and all 13
Clipper rows in table 2.3 against the decoded chain values. Every value
matched the doc **except the `Debt (DAI)` column** in 12 of 32 rows. The doc's
`Debt` value equals `Vat.ilks(ilk).Art / 1e18` (whole DAI), not true DAI debt.
True DAI debt is `Art × rate / 1e27`; `rate` is above 1 for 12 rows. All other
values matched: `mat`, `chop`, `dust`, debt ceilings (`line`), Clipper address
prefix/suffix, breaker `stopped`, `buf`, `cut`, `step`, `tail`, `cusp`, `tip`,
`chip`, `hole`, `kicks` and `chost`. In particular WBTC-A/B/C show `chop`
1.00 (0%), `tip` 0 and `chip` 0%; ETH-A/B/C and WSTETH-A/B show `tip` 250 and
`chip` 0.1%; LSEV2-SKY-A and DIRECT-AAVEV2-DAI show `stopped` 3; all 13
Clipper-backed ilks have debt ceiling 0; `Dog.ilks` for the 19 non-Clipper
ilks returns `chop = 0`. Source and read time for all these numbers:
`https://rpc.mevblocker.io`, block 26,664,899, read 2026-12-19 07:12:32 PST
(drpc spot checks same window).

| Vault type | Doc `Debt` (DAI) | `Art` (DAI) | `rate` | True debt `Art × rate` (DAI) | Understatement (DAI) |
| --- | ---: | ---: | ---: | ---: | ---: |
| ETH-A | 106,533,866 | 106,533,866.168 | 1.408991 | 150,105,227.433 | 43,571,361.433 |
| ETH-B | 813,185 | 813,184.929 | 1.490981 | 1,212,443.677 | 399,258.677 |
| ETH-C | 136,030,599 | 136,030,599.235 | 1.306329 | 177,700,705.708 | 41,670,106.708 |
| WBTC-A | 370,155 | 370,154.930 | 1.564279 | 579,025.715 | 208,870.715 |
| WBTC-C | 653,232 | 653,231.653 | 1.455174 | 950,565.529 | 297,333.529 |
| WSTETH-A | 2,811,851 | 2,811,850.648 | 1.377221 | 3,872,541.110 | 1,060,690.110 |
| WSTETH-B | 1,558,473 | 1,558,473.253 | 1.324045 | 2,063,487.986 | 505,014.986 |
| LSEV2-SKY-A | 66,536,873 | 66,536,872.790 | 1.218935 | 81,104,133.922 | 14,567,260.922 |
| ALLOCATOR-SPARK-A | 2,088,461,570 | 2,088,461,569.500 | 1.045310 | 2,183,090,745.216 | 94,629,175.716 |
| RWA002-A | 18,686,893 | 18,686,893.462 | 1.357895 | 25,374,838.433 | 6,687,945.433 |
| RWA004-A | 1,311,693 | 1,311,693.203 | 1.119307 | 1,468,186.748 | 156,493.748 |
| RWA005-A | 2,455,787 | 2,455,786.617 | 1.136910 | 2,792,008.036 | 336,221.036 |

The other 20 rows have `rate = 1` (or zero debt), so the doc's figure matches
true debt there. This table is from the same block 26,664,899 read at 07:12:32
PST. It does not change the no-edge answer in section 4, because no edge claim
uses the total-debt column, but the `Debt` heading and numbers are wrong for
12 rows.

Fresh latest state at block 26,665,227 (read 07:13:05 PST) matches the doc's
block-26,664,899 state for every row except `ALLOCATOR-SPARK-A`, whose `Art`
rose from `2,088,461,569.500` to `2,089,190,434.326` DAI (raw
`2088461569500349827780723274` → `2089190434326204031295557957`). All 13
Clipper rows and their parameters were unchanged. `Dog.Dirt` was still 0, so
there were no active auctions at the fresh read. Block 26,665,227's base fee
and current gas price are in the table above.

## 3. Event window read independently

The verifier scanned `Bark` logs from `Dog` `0x135954d155898D42C90D2a57824C690e0c7BEf1B`
(topic `0x85258d09e1e4ef299ff3fc11e74af99563f022d21f3f940db982229dc2a3358c`)
over all 100 chunks of 2,000 blocks from 26,465,015 through 26,665,014. The
scan ran 2026-12-19 07:24:30–07:29:10 PST. It used `https://rpc.flashbots.net`
first, retried after `pruned history` and HTTP 429 responses, and read 58
chunks through `https://rpc.mevblocker.io`. All 100 chunks returned a
successful read. There were 23 `Bark` logs in 10 transactions, matching the
research doc's counts. Receipts, block headers, `Kick` and `Take` logs were
read through `https://rpc.mevblocker.io` at 07:31–07:32 PST; ETH OSM prices
were taken from each transaction's ETH kick `top / buf` (buf 1.10) and, for
transactions with no ETH ilk, the nearest ETH kick price. The corrected total
gas value is 411.773 DAI and net is 6,582.901 DAI, matching the doc's 411.77
and 6,582.90.

The window spans 27.8697 days (start 26,465,015 at 09:37:11 PST 2026-11-21 to
end 26,665,014 at 06:29:35 PST 2026-12-19; read 07:13 PST). The last Bark was
13.9788 days before the window end (source: block headers and transactions
below, read 07:32 PST).

All 10 transaction rows matched the doc's table on block, PST time, caller
prefix, Bark count, ilk list, coin, gas used, gas price and gas ETH (source:
same `Bark`, `Kick`, receipt and block read at 07:32 PST):

| Block | Time (PST) | Caller | Barks | Coin (DAI) | Gas used | Gas price (gwei) | Gas (ETH) |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: |
| 26,549,173 | 2026-12-03 03:00:11 | `0x4bd3…b355` | 3 (ETH-C ×3) | 847.37 | 1,073,960 | 4.328826 | 0.004649 |
| 26,550,070 | 2026-12-03 06:00:11 | `0x5168…982f` | 2 (ETH-A, WSTETH-B) | 566.66 | 1,092,249 | 5.688997 | 0.006214 |
| 26,555,751 | 2026-12-04 01:00:11 | `0xb044…8486` | 1 (WBTC-C) | 310.22 | 646,749 | 0.406286 | 0.000263 |
| 26,559,941 | 2026-12-04 15:00:11 | `0xe15a…f16a` | 1 (ETH-A) | 274.65 | 693,969 | 134.876003 | 0.093600 |
| 26,560,241 | 2026-12-04 16:00:11 | `0x3bf8…5e68` | 1 (WSTETH-A) | 312.48 | 1,191,259 | 48.950440 | 0.058313 |
| 26,560,241 | 2026-12-04 16:00:11 | `0x7306…040c` | 3 (ETH-B, ETH-A, ETH-C) | 933.92 | 1,365,087 | 49.000439 | 0.066890 |
| 26,560,541 | 2026-12-04 17:00:11 | `0x3bf8…5e68` | 1 (WBTC-C) | 288.91 | 691,493 | 29.670007 | 0.020517 |
| 26,564,433 | 2026-12-05 06:00:11 | `0xb5d4…41dd` | 4 (WSTETH-B, ETH-A, WBTC-B, ETH-A) | 1,619.63 | 1,561,025 | 10.569644 | 0.016499 |
| 26,564,433 | 2026-12-05 06:00:11 | `0x7306…040c` | 6 (ETH-B, ETH-C ×3, ETH-A ×2) | 1,585.65 | 1,934,206 | 10.619644 | 0.020541 |
| 26,564,732 | 2026-12-05 07:00:11 | `0xe97f…48cc` | 1 (WSTETH-B) | 255.19 | 648,066 | 3.225884 | 0.002091 |
| **Total** | | **8 senders** | **23** | **6,994.67** | | | **0.289575** |

Transaction hashes (read 07:32 PST; same sources): `0x7ba2dcf0…e6a61` at
26,549,173; `0xfb342501…bf7a75` at 26,550,070; `0xe06b2889…ac8d03` at
26,555,751; `0x35a7aec3…46588` at 26,559,941; `0x28fa2285…6be5b` at
26,560,241 (0x7306); `0xe3f53c5a…d783c` at 26,560,241 (0x3bf8);
`0xe81b19b0…d363b` at 26,560,541; `0x094bf868…213f3` at 26,564,433
(0x7306); `0x37a8cc2d…90058` at 26,564,433 (0xb5d4); `0xb3a06200…acf0c` at
26,564,732. Full hashes are in the `Bark` logs and receipts of this read.

The derived doc claims match:

- **Totals.** 23 Barks, 10 transactions, 8 senders, 6,994.674 DAI coin
  (`Kick` `coin` field), 0.289575 ETH gas, 411.773 DAI gas value, 6,582.901 DAI
  net. Doc: 6,994.67, 0.289575, 411.77, 6,582.90. Source and read time:
  mevblocker receipts/logs and blocks, read 07:32 PST.
- **Per day (PST).** 2026-12-03: 5 Barks in 2 transactions; 2026-12-04: 7
  Barks in 5 transactions; 2026-12-05: 11 Barks in 3 transactions; zero in
  the other window days. Source: same 07:32 PST read. Doc matches.
- **Timing.** Every one of the 10 block timestamps has `timestamp mod 3600 =
  11` seconds (all at `HH:00:11` UTC): 11:00:11, 14:00:11, 09:00:11, 23:00:11,
  00:00:11 (twice), 01:00:11, 14:00:11 (twice), 15:00:11. Source: block
  headers read 07:13 and 07:32 PST. Doc matches.
- **Senders.** `0x7306…040c` has 2 transactions and 9 Barks, 2,519.565 DAI
  (36.02% of total); `0xb5d4…41dd` has 1 transaction and 4 Barks, 1,619.626
  DAI (23.16%); together 4,139.191 DAI (59.18%). Equal share across 8 senders
  is 874.334 DAI. Doc: 36.0%, 23.2%, 59.2%, 874.33. Source: same 07:32 PST
  read. Matches.
- **Kick reward range.** 23 `Kick` coins range from 255.069 to 547.464 DAI.
  Doc: 255.07 to 547.46. Source: same 07:32 PST read.
- **High-gas race.** Transaction at block 26,559,941 paid 134.876003 gwei,
  0.093600 ETH = 139.999 DAI at the 1,495.72 DAI ETH OSM price; reward was
  274.651 DAI, leaving 134.652 DAI before other costs. Doc: ~140 DAI gas,
  ~135 DAI left. Source: 07:32 PST read.
- **Kick/take example.** Block 26,550,070 ETH-A auction id 938: `top` 1,654.743
  DAI, `tab` 53,144.475 DAI, `lot` 45.014119628 ETH, `coin` 303.144 DAI
  (250 + 0.1% of tab), OSM 1,504.312 DAI/ETH. The take at block 26,550,115
  (45 blocks, 540 s, 9 minutes later) paid 1,557.907687 DAI/ETH for id 938,
  5.852% below `top`; `1,654.743 × 0.99^6 = 1,557.907687` matches the six
  90-second steps, and the remaining `lot` was 10.901395734 ETH. Source:
  07:32 PST read (the same take transaction also bought WSTETH-B id 19;
  that does not affect the cited ETH-A figures). Doc matches.
- **WBTC rewards.** The WBTC-C kicks at blocks 26,555,751 and 26,560,541
  paid 310.223 and 288.910 DAI despite the current WBTC tip/chip being 0.
  Source: 07:32 PST read. Doc matches.

A first valuation pass using `Vat.spot × mat` from the ETH-A ilk gave 412.03
DAI gas and 6,582.65 DAI net. It was wrong for block 26,549,173, where the
ETH-C kick `top / 1.1 = 1,524.08` DAI, while ETH-A `Vat.spot × mat` gave
1,575.68 DAI; the transaction's own ETH-C kick gives the OSM price used. With
each ETH transaction valued at its ETH kick OSM, and the nearest ETH kick OSM
for the non-ETH transaction at block 26,555,751, the total is 411.773 DAI,
matching the doc. Source: same logs/blocks, read 07:32 PST.

## 4. Logic check: edge answer, smallest safe test cost and payback

**Does the `No` answer follow?** Yes, as a conservative decision from the
verified numbers and the current repository state, with one limit. The
verified facts support `No`:

- The only zero-capital action is `Dog.bark`. Current ETH/WSTETH Clippers pay
  250 DAI tip plus 0.1% of `tab`; WBTC/GUNI/UNI pay 0 tip and 0 chip at block
  26,664,899 (read 07:12:32 PST).
- The measured market is small and lumpy: 23 Barks in 10 transactions in 27.87
  days, all in a 3-day cluster, zero for the following 13.98 days, and
  6,994.67 DAI gross before 411.77 DAI gas (read 07:32 PST). The top two
  senders take 59.18%; equal share is 874.33 DAI for 27.9 days.
- The race is automated and timed: all 10 transactions landed at `HH:00:11`
  UTC after hourly OSM updates, and one paid 134.876 gwei (~140 DAI gas) for a
  274.65 DAI reward (read 07:32 PST).
- The repository has no Sky/Maker code or measured timing edge, and its
  readiness read is FAIL 35/40 with the loaded signer not matching the live
  operator ([mainnet gap](../profit/mainnet-gap-2026-12-19.md), read
  2026-12-19 03:18 PST; fresh repository scan found `contracts/` has only
  `FlashLiquidator.sol` as its source contract file and `src/` has no Sky/Maker
  liquidation code, scan read 2026-12-19 07:30–07:38 PST).
- The `take` side needs a `clipperCallee` contract or capital, a price model
  and front-running protection. S2 calls front-running risk substantial for a
  zero-capital keeper (S2, read 07:14 PST). Building, auditing and funding a
  second mainnet contract is not a small safe test.

Limit: 23 Barks in one 3-day cluster is a small sample. It does not prove that
no edge can ever exist; it supports `No edge today` when combined with the
absence of Sky code, a working signer, latency data and a price model. The
doc's wording (`today`, `current keeper`) is consistent with that limit.

**Is the smallest safe test cost and payback stated?** Partly. The doc states
the smallest next step: a read-only timing check that logs which vaults are
unsafe at each hourly OSM update and compares that with the winning `Bark`
block. It says this costs no gas and pays nothing by itself. It also says a
funded test should run only if that check shows Chenzo sees eligible vaults
before the winners. The doc does **not** state a funded-test cost or a payback
amount; it says no payback claim is possible because the repo has no Sky code,
no working mainnet signer and no timing measurement. That is honest, but the
task's requested funded-test cost/payback pair is absent by design. The stated
read-only test cost is zero gas and its payback is zero by itself.

## 5. Claims not confirmed or findings

1. **`Debt (DAI)` column in tables 2.1 and 2.2 (12 of 32 rows).** The number is
   `Vat.ilks.Art` rounded to whole DAI, not true debt `Art × rate / 1e27`.
   Examples: ETH-A shows 106,533,866 DAI but true debt is 150,105,227 DAI;
   ALLOCATOR-SPARK-A shows 2,088,461,570 but true debt is 2,183,090,745 DAI.
   All 12 rows are listed in section 2. Source: chain read at block 26,664,899,
   07:12:32 PST.
2. **Exact `eth_gasPrice` 0.149950742 gwei at block 26,664,899.** The block's
   base fee 0.149950732 gwei is confirmed. `eth_gasPrice` is a head-only call
   and now returns 0.136791046 gwei on two providers; the 0.149950742 gwei
   historical value could not be reproduced. The doc's gas examples do round
   to 0.256 DAI (bark) and 0.311 DAI (take) when 0.149950742 gwei is used
   (arithmetic checked 07:37 PST).
3. **S4 `clip` wording.** The doc says S4 says a separate keeper is configured
   per ilk for `clip` or `flip`. S4 says separate keeper per collateral for
   `flip` and one each for `flap` and `flop`; it never says `clip`. The S4
   citation does not support `clip` (S4, read 07:10 PST).
4. **S7 dusty-leftover behavior.** The doc says `bark` reverts when a partial
   liquidation would leave a dusty vault. In S7 `dog.sol`, if the leftover
   vault would be dusty, `bark` sets `dart = art` and liquidates the whole
   vault; it does not revert. It reverts only when the resulting partial
   auction would be dusty (`Dog/dusty-auction-from-partial-liquidation`).
   Source: S7, read 07:10 PST.
5. **S8 `bark` auth attribution.** The doc says S8 confirms `bark`, `take`
   and `redo` have no `auth`. S8 is `clip.sol` and has no `bark` function; S7
   `dog.sol` confirms `bark` has no `auth`. Source: S7 and S8, read 07:10 and
   07:14 PST.
6. **S6 example pair.** S6's own worked example is 100 DAI debt → 113 DAI,
   not 1,000 → 1,130; the 1,000 → 1,130 pair is on S1 and S2. The 13% ratio
   matches, but the citation grouping can be read as attributing the 1,000 →
   1,130 pair to S6. Source: S6, read 07:10 PST.
7. **`take` partial-purchase wording.** S8 only blocks a partial purchase when
   `tab <= chost` (or adjusts it when `tab > chost`); a purchase that clears
   the remaining lot or tab can still succeed. The doc's sentence "`take`
   reverts if the remaining `tab` is below `chost`" is broader than the code.
   Source: S8, read 07:14 PST.
8. **S11 chunk-failure detail.** The doc says 7 of 100 scan chunks failed on
   flashbots and were re-read through mevblocker at 06:43:20 PST. The fresh
   scan did not reproduce that count: flashbots returned `pruned history` and
   HTTP 429 under load, and 58 of 100 chunks were read through mevblocker; all
   100 chunks were covered and the event result matched. The old 7/100 count
   and the stated read times (S11 06:29:42 and 06:43:20 PST, S12 06:30–06:43
   PST, S10 06:06:42 PST, S13 06:33:42 PST) cannot be independently confirmed
   as timestamps. Their block values and event counts are confirmed.
9. **Other numeric checks.** No other numeric mismatch was found in tables
   2.1–2.3, the globals, the 10-row event table, sender shares, day counts,
   timing, the high-gas example, the kick/take example, or the S1–S3 and
   S5–S9 numeric examples.

## 6. Read failures met and resolved

Strict mode: these reads failed and were not used as zero or empty:

- **Publicnode archive at 2026-12-19 07:07:16 PST.** `eth_call` at block
  26,664,899 returned HTTP 403:
  `Archive requests require a personal token. Get one at: https://www.allnodes.com/publicnode`.
  Resolved by using `https://rpc.mevblocker.io` (archive) and
  `https://eth.drpc.org` (spot checks) for the same block. No failed value was
  recorded as zero.
- **drpc batch limit.** A first script sent batches of 25 calls to drpc and
  received HTTP 400: `Batch of more than 3 requests are not allowed on free
  plan`. Resolved by using mevblocker batches and drpc single calls; drpc
  spot checks all succeeded.
- **Flashbots during the event scan.** Flashbots returned
  `{"code":4444,"message":"pruned history unavailable"}` and HTTP 429
  `over rate limit` on some retries. Retries succeeded for 42 chunks and
  mevblocker read 58 chunks. All 100 chunks succeeded; no chunk was left
  uncovered.
- **OSM `peek()`.** A verifier attempt to call `peek()` on the ETH OSM contract
  returned `OSM/contract-not-whitelisted`. It was not needed: the ETH OSM price
  was read from each ETH kick `top / buf` and from `Vat.spot × Spotter.mat`
  for the doc state, both of which matched the cited numbers.

## 7. What this proof leaves for Chenzo

No transaction, key use or funding is needed for this verification. If Chenzo
wants the research doc used as a published citation, the doc should fix the
12 `Debt` rows, the S4 `clip` wording, the S7 dusty branch, the S8 `bark`
attribution and the S6 example citation. The no-edge answer and the zero-gas
read-only timing test remain supported by the verified numbers.
