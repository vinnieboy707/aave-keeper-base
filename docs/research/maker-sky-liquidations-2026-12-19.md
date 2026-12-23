# Maker/Sky vault liquidations as the next venue — research, 19 December 2026

[← docs map](../INDEX.md)

Read-only research. No private key was read, nothing was signed, nothing was sent
and no money moved. Every number below carries its source and date; the source
register gives the URL for each code, and on-chain numbers also carry the block,
the read time in California time (PST = UTC−8) and the UTC read time.

## Source register

| Code | Source | URL | Date read |
| --- | --- | --- | --- |
| S1 | Sky Protocol Docs — Collateral Liquidation | <https://developers.sky.money/protocol/vaults/collateral-liquidation> | 2026-12-19 |
| S2 | Maker Protocol Technical Docs — Liquidation 2.0 Module | <https://docs.makerdao.com/smart-contract-modules/dog-and-clipper-detailed-documentation> | 2026-12-19 |
| S3 | Maker Protocol Technical Docs — The Auctions of the Maker Protocol | <https://docs.makerdao.com/keepers/the-auctions-of-the-maker-protocol> | 2026-12-19 |
| S4 | Maker Protocol Technical Docs — Auction Keeper Bot Setup Guide | <https://docs.makerdao.com/keepers/auction-keepers/auction-keeper-bot-setup-guide> | 2026-12-19 |
| S5 | Sky Governance Manual — Liquidation Ratio (`mat`) | <https://github.com/sky-ecosystem/governance-manual/blob/main/parameter-index/vault-risk/param-liquidation-ratio.md> | 2026-12-19 |
| S6 | Sky Governance Manual — Liquidation Penalty (`chop`) | <https://github.com/sky-ecosystem/governance-manual/blob/main/parameter-index/vault-risk/param-liquidation-penalty.md> | 2026-12-19 |
| S7 | Sky `dog.sol` source (Liquidation 2.0) | <https://raw.githubusercontent.com/sky-ecosystem/dss/liq-2.0/src/dog.sol> | 2026-12-19 |
| S8 | Sky `clip.sol` source (auction module) | <https://raw.githubusercontent.com/sky-ecosystem/dss/liq-2.0/src/clip.sol> | 2026-12-19 |
| S9 | Sky Chainlog, mainnet active addresses | <https://chainlog.skyeco.com/api/mainnet/active.json> | 2026-12-19 |
| S10 | On-chain state read, block 26,664,899 | <https://ethereum-rpc.publicnode.com> | 2026-12-19 06:06:42 PST (14:06:42 UTC) |
| S11 | `Bark` event scan, blocks 26,465,015–26,665,014 | <https://rpc.flashbots.net> and gap fill at <https://rpc.mevblocker.io> | 2026-12-19 06:29:42 PST (14:29:42 UTC); gaps 06:43:20 PST (14:43:20 UTC) |
| S12 | Transaction receipts and block times for the scanned events | <https://rpc.mevblocker.io> | 2026-12-19 06:30–06:43 PST (14:30–14:43 UTC) |
| S13 | `CDP_MANAGER.cdpi()` read, block 26,665,034 | <https://ethereum-rpc.publicnode.com> | 2026-12-19 06:33:42 PST (14:33:42 UTC) |

**S11 read-time note (m308, 2026-12-23).** The S11 row keeps the original read
times (06:29:42 and 06:43:20 PST) recorded on 2026-12-19. The m167 finding 8
re-read could not confirm those clock times from a second source; the re-scan
read 42 chunks through flashbots and 58 through mevblocker. The corrected body
above is the finding; the source-row times stay as first recorded and are not a
second-method proof.

Chainlog S9 maps the names used here: `MCD_DOG` `0x135954d155898D42C90D2a57824C690e0c7BEf1B`,
`MCD_VAT` `0x35D1b3F3D7966A1DFe207aa4514C12a259A0492B`, `MCD_SPOT`
`0x65C79fcB50Ca1594B025960e539eD7A9a6D434A3`, `ILK_REGISTRY`
`0x5a464C28D19848f44199D003BeF5ecc87d090F87` and `CHANGELOG` `0xdA0Ab1e0017DEbCd72Be8599041a2aa3bA7e740F`
(retrieved 2026-12-19).

## 1. What the public docs establish

### Liquidation ratio and penalty

- **Liquidation ratio (`mat`, per vault type).** A vault of a given `ilk` becomes
  unsafe when its collateral value divided by its debt falls below that vault
  type's `mat`; each vault type has its own `mat`, set by governance (S5, read
  2026-12-19). S5's own worked example uses a 150% ratio as an illustration, not
  as a current value (S5, read 2026-12-19). On chain the ratio is stored in
  `Spotter.ilks(ilk).mat` (S5, read 2026-12-19); `Dog.bark` checks the unsafe
  condition `ink * spot < art * rate` before it liquidates (S7, read 2026-12-19).
- **Liquidation penalty (`chop`, per vault type).** `chop` is the fee the vault
  owner pays on liquidation; it is expressed as a multiplier and added to the
  debt the auction must raise, so `chop = 1.13` means 13% (S1, S2 and S6, read
  2026-12-19). S1 and S2 give the worked example of a 1,000 DAI debt targeting
  1,130 DAI; S6's own worked example is 100 DAI to 113 DAI, the same 13% ratio
  (S6, read 2026-12-19). The examples are illustrative; the live values are in
  section 2. S6 says the
  penalty should stay above the sum of the keeper rewards `tip` and `chip`
  (S6, read 2026-12-19).

### Auction rules

Maker/Sky collateral liquidation is Liquidation 2.0: a Dutch auction that
settles instantly, with no lock-up while a bid waits (S2, read 2026-12-19). The
main rules from S1, S2, S7 and S8 (all read 2026-12-19) are:

- **Start (`Dog.bark`).** A keeper calls `bark(ilk, urn, kpr)`; the call takes
  all of the vault's debt unless the global `Hole` or the per-ilk `hole` limit
  forces a partial liquidation. It moves the collateral into the ilk's Clipper,
  adds the debt plus penalty to `Dirt` and `ilk.dirt`, calls `Clipper.kick`, and
  emits `Bark`. `kpr` is the address paid the keeper incentive (S1, S2, S7).
  The call reverts when the vault is not unsafe, when `Dirt >= Hole` or
  `ilk.dirt >= ilk.hole`, or when a partial liquidation would start a dusty
  auction. When a partial liquidation would leave the vault dusty, `bark` sets
  `dart = art` and liquidates the whole vault instead of reverting (S7, read
  2026-12-19).
- **Start price and the oracle delay.** `Clipper.kick` sets the starting price
  `top` from the Oracle Security Module (OSM) price multiplied by `buf`
  (S1, S2, S8). S1 and S2 state that the OSM price is between one and two hours
  delayed relative to the market (read 2026-12-19). S2's worked example uses
  `buf` 1.20 (a 20% uplift) and an OSM price of 1,000 to give a start price of
  1,200; that is an example, not a live value (S2, read 2026-12-19).
- **Price decline.** The Clipper's `calc` contract prices the auction by elapsed
  time. The live auction ilks use `StairstepExponentialDecrease` with `cut`
  0.99 and a `step` in seconds, so the price drops 1% every step (S1, S2, S8;
  live values in section 2, S10 read 2026-12-19).
- **Reset (`Clipper.redo`).** An auction must be reset when more than `tail`
  seconds have passed since it started, or when the current price has fallen
  below `cusp` times `top` (S1, S2, S8). `redo` resets `tic` and `top` and pays
  the same `tip` plus `chip` reward to `kpr`, unless the remaining `tab` or
  `lot * price` is below `chost` (S2, S8, read 2026-12-19).
- **Purchase (`Clipper.take`).** A buyer specifies `amt` (the most collateral to
  buy), `max` (the highest DAI price per collateral accepted), `who` (collateral
  receiver) and `data` (S1, S2). The auction never sells more collateral than
  needed to raise `tab`; excess collateral returns to the vault owner. A partial
  buy that would leave the vault with less than `chost` is adjusted; a partial
  buy is blocked only when the remaining `tab` is at or below `chost`, and a
  purchase that clears the remaining lot or tab can still succeed (S2, S8, read
  2026-12-19). If `data` is
  non-empty and `who` is neither the Dog nor the Vat, the Clipper calls
  `clipperCall(msg.sender, owe, slice, data)` on `who`; this is the
  `clipperCallee` pattern that lets a contract source DAI in the same
  transaction and return it to the Clipper (S1, S2, S8).
- **Circuit breaker.** Each Clipper has a four-stage breaker: `0` all actions
  allowed, `1` no new liquidations (`kick`), `2` no `kick` or `redo`, `3` no
  `kick`, `redo` or `take` (S1, S2, S8). S2's example `Hole` of 10,000,000 DAI
  and `tip` of 100 DAI are examples, not live values (S2, read 2026-12-19).

### Who can call what

| Function | Who can call it | Conditions | Source and date |
| --- | --- | --- | --- |
| `Dog.bark(ilk, urn, kpr)` | Anyone | `Dog.live == 1`, vault unsafe, room in `Hole` and `ilk.hole`, not dusty | S1, S2, S7 (read 2026-12-19) |
| `Clipper.kick(tab, lot, usr, kpr)` | Only the Dog or an authorised address | Breaker below 1; a keeper does not call it directly, it calls `Dog.bark` | S1, S2, S8 (read 2026-12-19) |
| `Clipper.take(id, amt, max, who, data)` | Anyone | Breaker below 3; auction live; not due for reset; `max >= price` | S1, S2, S8 (read 2026-12-19) |
| `Clipper.redo(id, kpr)` | Anyone | Breaker below 2; elapsed above `tail` or price below `cusp` | S1, S2, S8 (read 2026-12-19) |
| `Clipper.yank(id)` | Authorised governance or shutdown path only | Emergency shutdown or governance action | S2, S8 (read 2026-12-19) |

S3 adds that anyone can monitor Vaults and trigger liquidation once the ratio
is breached, and that keepers are the external actors who do this (S3, read
2026-12-19). S7 confirms that `bark` has no `auth` modifier, and S8 confirms
that `take` and `redo` have no `auth` modifier while `kick` and `yank` do (S7
and S8, read 2026-12-19).

### Gas and keeper requirements

- **No trading capital is required to buy collateral, only gas.** S1 and S2
  state that flash lending of collateral removes any capital requirement for
  bidders except gas: a participant with zero DAI can buy by directing the sale
  of the collateral into other protocols in exchange for DAI in the same
  transaction (S1, S2, read 2026-12-19).
- **Keeper wallet security.** With the `clipperCallee` pattern a keeper need
  only hold enough ETH to execute transactions that orchestrate `Clipper.take`;
  the callee contract returns DAI to `msg.sender` in the same transaction. If
  the keeper acts as an ordinary EOA, DAI and collateral are exposed (S1, S2,
  read 2026-12-19).
- **Maker's auction-keeper guide.** The setup guide needs an RPC endpoint, a
  keystore and password, a bidding model, and a DAI target in the Vat
  (`--vat-dai-target`); the guide configures a separate keeper per collateral
  for `flip` and one each for `flap` and `flop` and never names `clip`, and
  `--from-block` tells it where to start building the list of urns from Vat
  logs (S4, read 2026-12-19; the guide is a legacy Kovan walkthrough).
  The guide warns that some keeper actions spend gas without a bid: approvals,
  biting a vault, and starting an auction (S4, read 2026-12-19).
- **Front-running.** S2 states that in Liquidation 2.0 a keeper with no capital
  faces substantial front-running risk from general front-running bots; it
  advises an authorised proxy contract, some of the keeper's own capital, or a
  more aggressive gas price (S2, read 2026-12-19).

## 2. Live parameters at block 26,664,899

Source and read time for every number in this section and the two tables below:
on-chain read S10, block 26,664,899, block time 2026-12-19 06:06:35 PST
(14:06:35 UTC), read 2026-12-19 06:06:42 PST (14:06:42 UTC), from
<https://ethereum-rpc.publicnode.com>. Parameter meanings are from S1, S2 and
S8 (read 2026-12-19). Values are decoded from `Spotter.ilks`, `Dog.ilks`,
`Vat.ilks` and each Clipper's public getters; amounts are rounded to whole DAI
where noted.

Global state: `IlkRegistry.count()` = 32 vault types; `Dog.Hole` = 150,000,000
DAI; `Dog.Dirt` = 0 DAI (no active auctions); `Dog.live` = 1; `Vat.live` = 1
(S10, block 26,664,899, 2026-12-19 06:06:42 PST). Gas price returned by
`eth_gasPrice` at the same read = 0.149950742 gwei; base fee in the block =
0.149950732 gwei (S10, 2026-12-19 06:06:42 PST).

### 2.1 Vault types with a Clipper auction module

| Vault type | `mat` (liquidation ratio) | `chop` (penalty) | `dust` (DAI) | Debt (DAI) | Debt ceiling (DAI) | Clipper | Breaker `stopped` |
| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: |
| ETH-A | 145% | 1.13 (13%) | 7,500 | 150,105,227 | 0 | `0xc679…F270` | 0 |
| ETH-B | 130% | 1.13 (13%) | 25,000 | 1,212,444 | 0 | `0x71eb…e06F` | 0 |
| ETH-C | 170% | 1.13 (13%) | 3,500 | 177,700,706 | 0 | `0xc2b1…bc47` | 0 |
| WBTC-A | 150% | 1.00 (0%) | 7,500 | 579,026 | 0 | `0x0227…6e2C` | 0 |
| WBTC-B | 150% | 1.00 (0%) | 25,000 | 0 | 0 | `0xe306…4a22` | 0 |
| WBTC-C | 175% | 1.00 (0%) | 3,500 | 950,566 | 0 | `0x39F2…61D1` | 0 |
| WSTETH-A | 150% | 1.13 (13%) | 7,500 | 3,872,541 | 0 | `0x49A3…457A` | 0 |
| WSTETH-B | 175% | 1.13 (13%) | 3,500 | 2,063,488 | 0 | `0x3ea6…494A` | 0 |
| LSEV2-SKY-A | 120% | 1.13 (13%) | 30,000 | 81,104,134 | 0 | `0x836F…A399` | 3 |
| DIRECT-AAVEV2-DAI | 100% | 1.13 (13%) | 0 | 0 | 0 | `0xa93b…212E` | 3 |
| GUNIV3DAIUSDC1-A | 1000% | 1.00 (0%) | 15,000 | 0 | 0 | `0x5048…6C9e` | 0 |
| GUNIV3DAIUSDC2-A | 1000% | 1.00 (0%) | 15,000 | 0 | 0 | `0xB55d…cc06` | 0 |
| UNIV2DAIUSDC-A | 1000% | 1.00 (0%) | 15,000 | 0 | 0 | `0x9B33…b309` | 0 |

`Debt (DAI)` is true debt `Art × rate` rounded to whole DAI at block
26,664,899; the m167 audit table lists `Art`, `rate` and the exact true debt for
the 12 rows where `rate > 1`. An earlier draft printed `Art` alone in those 12
rows. Every Clipper-backed vault type has a zero debt ceiling at this block (S10,
block 26,664,899, 2026-12-19 06:06:42 PST); existing debt remains liquidatable.
`chop` for WBTC-A/B/C is 1.00 (0%) and their Clipper tip and chip are 0 at this
read (see table 2.3), while the 4–5 December WBTC kick events still paid DAI
rewards (section 4), so the historical rewards do not match today's WBTC
parameters.

### 2.2 Vault types without a Clipper auction module

These 19 `ilk`s have no Clipper at this block (S10, block 26,664,899,
2026-12-19 06:06:42 PST); `chop` is not defined for them (`Dog.ilks` returns
zero). They are allocator, RWA, PSM, direct and teleport credit lines, not
Dutch-auction collateral vaults.

| Vault type | `mat` (liquidation ratio) | Debt (DAI) | Debt ceiling (DAI) |
| --- | ---: | ---: | ---: |
| ALLOCATOR-SPARK-A | 100% | 2,183,090,745 | 3,815,855,757 |
| ALLOCATOR-GROVE-A | 100% | 130,004,281 | 279,879,281 |
| ALLOCATOR-PRYSM-A | 100% | 45,015,851 | 185,015,851 |
| ALLOCATOR-BLOOM-A | 100% | 1,436,355,460 | 1,930,287,271 |
| ALLOCATOR-OBEX-A | 100% | 227,252,930 | 277,252,930 |
| ALLOCATOR-NOVA-A | 100% | 0 | 0 |
| ALLOCATOR-INTERVAL-A | 100% | 0 | 10,000,000 |
| ALLOCATOR-PATTERN-A | 100% | 0 | 50,000,000 |
| RWA001-A | 100% | 0 | 0 |
| RWA002-A | 100% | 25,374,838 | 50,000,000 |
| RWA004-A | 110% | 1,468,187 | 0 |
| RWA005-A | 105% | 2,792,008 | 0 |
| RWA009-A | 100% | 49,615,061 | 100,000,000 |
| DIRECT-SPK-AAVE-LIDO-USDS | 100% | 0 | 0 |
| DIRECT-SPARK-DAI | 100% | 0 | 0 |
| DIRECT-SPARK-MORPHO-DAI | 100% | 0 | 0 |
| DIRECT-COMPV2-DAI | 100% | 0 | 0 |
| LITE-PSM-USDC-A | 100% | 4,299,745,265 | 5,063,997,005 |
| TELEPORT-FW-A | 0% | 0 | 2,100,000 |

### 2.3 Clipper auction parameters

| Vault type | `buf` (start price × OSM) | Price `cut` every `step` | `tail` (seconds) | `cusp` | `tip` (DAI) | `chip` | `hole` (DAI) | Kicks ever | `chost` (DAI) |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| ETH-A | 1.10 | 0.99 every 90 s | 7,200 | 0.45 | 250 | 0.1% | 40,000,000 | 944 | 8,475 |
| ETH-B | 1.10 | 0.99 every 60 s | 4,800 | 0.45 | 250 | 0.1% | 15,000,000 | 112 | 28,250 |
| ETH-C | 1.10 | 0.99 every 90 s | 7,200 | 0.45 | 250 | 0.1% | 35,000,000 | 303 | 3,955 |
| WBTC-A | 1.10 | 0.99 every 90 s | 7,200 | 0.45 | 0 | 0% | 10,000,000 | 268 | 7,500 |
| WBTC-B | 1.10 | 0.99 every 60 s | 4,800 | 0.45 | 0 | 0% | 5,000,000 | 17 | 25,000 |
| WBTC-C | 1.10 | 0.99 every 90 s | 7,200 | 0.45 | 0 | 0% | 10,000,000 | 21 | 3,500 |
| WSTETH-A | 1.10 | 0.99 every 90 s | 7,200 | 0.45 | 250 | 0.1% | 30,000,000 | 66 | 8,475 |
| WSTETH-B | 1.10 | 0.99 every 90 s | 7,200 | 0.45 | 250 | 0.1% | 20,000,000 | 21 | 3,955 |
| LSEV2-SKY-A | 1.20 | 0.99 every 60 s | 6,000 | 0.40 | 300 | 0.1% | 250,000 | 0 | 33,900 |
| DIRECT-AAVEV2-DAI | 1.05 | 0.999 every 120 s | 13,200 | 0.90 | 300 | 0.1% | 0 | 0 | 0 |
| GUNIV3DAIUSDC1-A | 1.02 | 0.999 every 60 s | 3,300 | 0.95 | 0 | 0% | 5,000,000 | 7 | 15,000 |
| GUNIV3DAIUSDC2-A | 1.02 | 0.999 every 60 s | 3,300 | 0.95 | 0 | 0% | 5,000,000 | 32 | 15,000 |
| UNIV2DAIUSDC-A | 1.05 | 0.999 every 120 s | 13,200 | 0.90 | 0 | 0% | 400,000 | 8 | 15,000 |

All values in section 2.3 are from S10, block 26,664,899, read 2026-12-19
06:06:42 PST (14:06:42 UTC). `chip` 0.1% means `chip = 0.001 × tab`; the
per-kick incentive is `tip + chip × tab` (S8, read 2026-12-19).

## 3. Gas and monitoring requirements, measured

- **Monitoring surface.** `CDP_MANAGER.cdpi()` returned 32,023 at block
  26,665,034, read 2026-12-19 06:33:42 PST (14:33:42 UTC), source
  <https://ethereum-rpc.publicnode.com> (S13). A new keeper has to find unsafe
  vaults among the vaults that still hold debt; the old auction-keeper builds
  its urn list from Vat logs starting at `--from-block` (S4, read 2026-12-19).
  At the state read there were 0 active auctions (`Dog.Dirt` = 0 DAI, S10,
  2026-12-19 06:06:42 PST).
- **Live gas cost.** At block 26,664,899 the gas price was 0.149950742 gwei and
  the ETH-A `Vat.spot` was 1,077.972413793103448 DAI per WETH, which times the
  145% `mat` gives an OSM ETH price of 1,563.06 DAI (S10, 2026-12-19 06:06:42
  PST). At that gas price, a 1,092,249-gas bark transaction costs 0.0001638 ETH
  ≈ 0.256 DAI; a 1,328,508-gas take transaction costs 0.0001992 ETH ≈ 0.311
  DAI (gas figures are the measured December transactions in section 4; ETH
  price and gas price are from S10 at the time above).
- **Measured example on 3 December 2026.** The transaction
  `0xfb342501036a3009c0855ef7caf6ef29ce9a878b7878ebec5aade85536bf7a75` at block
  26,550,070 (2026-12-03 06:00:11 PST, 14:00:11 UTC) used 1,092,249 gas at
  5.688997089 gwei = 0.006213801 ETH; at the ETH OSM price in its own ETH-A kick
  (`top` 1,654.743 DAI divided by `buf` 1.10 = 1,504.31 DAI) that is about 9.35
  DAI (S11, S12, read 2026-12-19 06:30–06:43 PST). The take transaction
  `0xcef7ceb5314ead0a3371fc1b705895e304d00e8aa18925db009a983805ba1acf` at block
  26,550,115 (2026-12-03 06:09:11 PST, 14:09:11 UTC) used 1,328,508 gas at
  6.2225 gwei = 0.008267 ETH ≈ 12.44 DAI at the same OSM ETH price (S12, read
  2026-12-19 06:31 PST). That take came 45 blocks (9 minutes) after the kick and
  bought ETH-A auction id 938 at 1,557.9077 DAI per ETH when the kick `top` was
  1,654.743 DAI and OSM price 1,504.31 DAI (S11, S12, read 2026-12-19 06:30–06:43
  PST).
- **Keeper requirements (docs).** A bidder needs ETH for gas; the
  `clipperCallee` pattern removes the need to hold DAI or collateral in the
  keeper account (S1, S2, read 2026-12-19). Without a proxy, an EOA keeper
  exposes DAI and collateral (S1, S2, read 2026-12-19). Front-running risk for
  no-capital keepers is substantial and the docs recommend an authorised proxy
  contract, some own capital, or aggressive gas (S2, read 2026-12-19). The
  legacy auction-keeper guide requires an RPC host, keystore/password, a
  bidding model, `--vat-dai-target` DAI in the Vat, a separate process per ilk,
  and warns that approvals, biting and starting auctions spend gas even when no
  bid follows (S4, read 2026-12-19).

## 4. What happened over 200,000 blocks

**Window and source.** Blocks 26,465,015–26,665,014: block 26,465,015 is
2026-11-21 09:37:11 PST (17:37:11 UTC) and block 26,665,014 is 2026-12-19
06:29:35 PST (14:29:35 UTC), a span of 27.9 days. The `Bark` event scan read
through <https://rpc.flashbots.net> in 2,000-block chunks, and the m167 audit
re-scan at 2026-12-19 07:24:30–07:29:10 PST read 42 chunks through flashbots
and 58 chunks through <https://rpc.mevblocker.io> after flashbots returned
pruned history and HTTP 429; all 100 chunks were covered and the event result
matched. The original claim that 7 of the 100 chunks failed could not be
reproduced (m167 audit, section 5 finding 8). Receipts, kick events and block
times were read through <https://rpc.mevblocker.io> at 2026-12-19
06:30–06:43 PST (14:30–14:43 UTC) (S11, S12).

**Result.** 23 `Bark` events in 10 transactions, from 8 different sender
addresses, paid 6,994.67 DAI in kick incentives (the `coin` field of the 23
`Kick` events). Total gas across the 10 transactions was 0.289575 ETH, about
411.77 DAI when valued at each transaction's ETH OSM price (the nearest ETH
OSM price was used for transactions with no ETH ilk), leaving about 6,582.90
DAI of bark incentive before any other cost, over 27.9 days (S11, S12,
2026-12-19 06:30–06:43 PST).

| Block | Time (PST) | Caller | Barks | Coin (DAI) | Gas used | Gas price (gwei) | Gas (ETH) |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: |
| 26,549,173 | 2026-12-03 03:00:11 | `0x4bd3…b355` | 3 (ETH-C ×3) | 847.37 | 1,073,960 | 4.329 | 0.004649 |
| 26,550,070 | 2026-12-03 06:00:11 | `0x5168…982f` | 2 (ETH-A, WSTETH-B) | 566.66 | 1,092,249 | 5.689 | 0.006214 |
| 26,555,751 | 2026-12-04 01:00:11 | `0xb044…8486` | 1 (WBTC-C) | 310.22 | 646,749 | 0.406 | 0.000263 |
| 26,559,941 | 2026-12-04 15:00:11 | `0xe15a…f16a` | 1 (ETH-A) | 274.65 | 693,969 | 134.876 | 0.093600 |
| 26,560,241 | 2026-12-04 16:00:11 | `0x3bf8…5e68` | 1 (WSTETH-A) | 312.48 | 1,191,259 | 48.950 | 0.058313 |
| 26,560,241 | 2026-12-04 16:00:11 | `0x7306…040c` | 3 (ETH-B, ETH-A, ETH-C) | 933.92 | 1,365,087 | 49.000 | 0.066890 |
| 26,560,541 | 2026-12-04 17:00:11 | `0x3bf8…5e68` | 1 (WBTC-C) | 288.91 | 691,493 | 29.670 | 0.020517 |
| 26,564,433 | 2026-12-05 06:00:11 | `0xb5d4…41dd` | 4 (WSTETH-B, ETH-A, WBTC-B, ETH-A) | 1,619.63 | 1,561,025 | 10.570 | 0.016499 |
| 26,564,433 | 2026-12-05 06:00:11 | `0x7306…040c` | 6 (ETH-B, ETH-C ×3, ETH-A ×2) | 1,585.65 | 1,934,206 | 10.620 | 0.020541 |
| 26,564,732 | 2026-12-05 07:00:11 | `0xe97f…48cc` | 1 (WSTETH-B) | 255.19 | 648,066 | 3.226 | 0.002091 |
| **Total** | | **8 senders** | **23** | **6,994.67** | | | **0.289575** |

Every row of the table is from S11 and S12, read 2026-12-19 06:30–06:43 PST
(14:30–14:43 UTC); PST = UTC−8. Callers in full: `0x4bd355458b34ff51a80f3b21e40cf006f162b355`,
`0x5168763828548020027232e15668d1cfebbe982f`,
`0xb044294bfe2deeb6191f47a76cef92bc6808c486`,
`0xe15aa18ec20a2bd677e3dae67256f5cbe2c6f16a`,
`0x3bf88fcc6ef008df2b2d2bafee3a529652bf5e68`,
`0x7306cea36a616e5f7ea5f219b44a2d3ebb6b040c`,
`0xb5d44d62cea7feac65c9107b8e7d1461dc0c41dd`,
`0xe97f9383f4c31f1b4473bbcb3b64b634476648cc`.

What the shape of these events shows (all from S11, S12, read 2026-12-19
06:30–06:43 PST):

- **Clustered in 3 days, zero in the other ~25 days.** 5 barks fell on
  2026-12-03 PST, 7 on 2026-12-04 PST and 11 on 2026-12-05 PST; the window
  contains no other `Bark` event.
- **Timed to the oracle update.** All 10 transactions are in blocks timestamped
  11 seconds past an hour in UTC (`HH:00:11`): 11:00:11, 14:00:11, 09:00:11,
  23:00:11, 00:00:11, 01:00:11, 14:00:11 and 15:00:11 on those dates. That is
  the pattern of keepers firing right after an hourly OSM update, not of random
  monitoring.
- **Eight distinct senders, concentrated in two.** Keeper `0x7306…040c` took
  2,519.57 DAI (36.0%), `0xb5d4…41dd` took 1,619.63 DAI (23.2%), and the two
  together took 4,139.20 DAI (59.2%) of the 6,994.67 DAI; the other six split
  the rest. Equal share across all eight would be 874.33 DAI each.
- **The race is bid up.** One transaction paid 134.876 gwei for a single
  274.65 DAI kick reward: 0.093600 ETH gas ≈ 140 DAI at the 1,495.72 DAI OSM ETH
  price in that transaction, leaving about 135 DAI before other costs. Another
  paid 49.000 gwei for 933.92 DAI of rewards; the cheapest transactions paid
  0.406–5.689 gwei.
- **Auction example from the window.** On the ETH-A kick at block 26,550,070
  (2026-12-03 06:00:11 PST), `top` was 1,654.743 DAI per ETH, `tab` 53,144.47
  DAI, `lot` 45.014119628 ETH and the keeper reward `coin` 303.14 DAI (250 tip
  plus 0.1% of 53,144.47). The take at block 26,550,115 (06:09:11 PST) paid
  1,557.9077 DAI per ETH, about 5.85% below `top` after 6 steps of 1% (6 × 90 s
  = 9 minutes), and left 10.901395734 ETH to return to the vault owner (S11,
  S12, read 2026-12-19 06:30–06:43 PST).

## 5. Answer: is there a keeper edge for Chenzo, yes or no, and why

**No. There is no keeper edge for Chenzo's current keeper in Maker/Sky vault
liquidations today.**

Why, in plain terms:

1. **The only no-capital action is already an automated race.** Calling
   `Dog.bark` needs no DAI, only ETH gas, and currently pays 250 DAI plus 0.1%
   of `tab` on ETH-A/B/C and WSTETH-A/B; WBTC, GUNI and UNI show zero tip and
   chip at the current read (S10, 2026-12-19 06:06:42 PST). The 23 measured
   kicks paid 255.07 to 547.46 DAI each (S11, S12, 2026-12-19 06:30–06:43 PST).
   In the 27.9-day window, 23 barks in 10 transactions
   paid 6,994.67 DAI to 8 senders, and all 10 transactions landed in blocks
   stamped `:00:11` UTC, immediately after hourly OSM updates (S11, S12,
   2026-12-19 06:30–06:43 PST). One keeper paid 134.876 gwei — about 140 DAI of
   gas — to win a single 274.65 DAI reward (S12, 2026-12-19 06:30–06:43 PST).
   This repo has no measured latency, private order flow or data edge against
   that field.
2. **The other side needs a new contract and capital.** Buying collateral
   (`Clipper.take`) needs a `clipperCallee` contract or DAI/collateral capital
   in the EOA, plus a Dutch-auction price model and protection against
   front-running; S2 calls front-running risk substantial for zero-capital
   keepers (S1, S2, read 2026-12-19). This repository's only contract is
   `FlashLiquidator.sol` for Aave V3, and its readiness read on this day was
   FAIL 35/40 with the loaded signer not matching the live operator
   ([mainnet gap](../profit/mainnet-gap-2026-12-19.md), section 2, read
   2026-12-19 03:18 PST). Building, auditing and funding a second mainnet
   contract is not a small safe test.
3. **The reward is lumpy and small after costs.** The whole 27.9-day market for
   bark incentives was 6,994.67 DAI, about 411.77 DAI of measured gas, about
   6,582.90 DAI net across 8 keepers, and it all occurred in a 3-day cluster
   with zero rewards for the following ~14 days (S11, S12, 2026-12-19
   06:30–06:43 PST). Even a top share does not cover a new audited integration
   with a measured edge; equal share across the 8 winners is 874.33 DAI for
   27.9 days (S11, S12, 2026-12-19 06:30–06:43 PST).
4. **No payback claim is possible.** Because the existing keeper has no Sky
   code, no working mainnet signer and no timing measurement against these
   winners, any expected share would be invented. The honest answer is no edge
   today. The cheapest thing that could change the answer is a read-only
   timing check: log which vaults are unsafe at each hourly OSM update and
   compare with the block of the winning `Bark`; it costs no gas and pays
   nothing by itself, and should only be followed by a funded test if it proves
   Chenzo sees eligible vaults before the winners do.
