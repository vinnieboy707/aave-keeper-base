# Backlogged arbitrage winners: what other accounts found that our scanner does not (29 December 2026)

Plain-language research. Read-only, no keys, no money, no signatures, no sends. The send gate stayed `SHADOW`, `open:false`, `sends:false`.

## What we read and when

- **Ethereum mainnet:** blocks **26,733,715–26,734,714** (1,000 blocks), swap logs read from `https://eth.drpc.org` at **2026-12-29 00:15:46 PST** (`2026-12-29T08:15:46Z`). 58,256 swap logs; 7,984 transactions with two or more swap logs; receipts fetched in full.
- **Base:** blocks **76,707,864–76,708,863** (1,000 blocks), swap logs read from `https://base.drpc.org` at **2026-12-29 00:15:46 PST**. 6,222 swap logs; 497 candidate transactions/receipts. One missing 100-block chunk (76,708,564–76,708,663) was retried at **2026-12-29 00:23:46 PST** and merged (53 extra candidates).
- **Arbitrum One:** blocks **537,688,410–537,689,409** (1,000 blocks), swap logs read from `https://arb1.arbitrum.io/rpc` at **2026-12-29 00:15:46 PST**. 1,103 swap logs; 36 candidate transactions/receipts.
- **Valuation:** Aave V3 oracle `getAssetPrice` at **2026-12-29 00:29:18 PST**, at latest blocks Ethereum 26,734,782 (WETH **$1,552.06**), Base 76,712,915 (WETH **$1,556.11921795**), Arbitrum 537,692,350 (WETH **$1,557.74**). USDC, USDT, DAI and USDbC were valued at **$1** as a marked fallback. Token symbols and decimals came from Aave reserve reads and on-chain token metadata.
- **Pool/factory metadata:** read through `ethereum-rpc.publicnode.com` batch calls around **2026-12-29 00:23–00:28 PST**. Oracle and price reads came from the three hosts named above at 00:29:18 PST.
- **Evidence address code reads:** `https://eth.drpc.org` at pinned block **26,734,908** (block hash `0x798f0e58cf9e5136155df18971db55aace9a723452e1d9ab245816c70c30e9e6`, block time 2026-12-29 00:54:23 PST), read **2026-12-29 00:54:32 PST**.

### Host refusals recorded as FAILED

- `https://ethereum-rpc.publicnode.com` topic-only `eth_getLogs` refused with code **-32701** (an address filter is required). Its archive `eth_getCode` at block 26,734,782 refused with HTTP **403: Archive requests require a personal token**. Publicnode batch reads worked for receipts and some metadata at recent blocks.
- `https://eth.drpc.org` free tier limits `eth_getLogs` with an address filter to 100 blocks (code **35**) and batch calls to 3 requests.
- `https://mainnet.gateway.tenderly.co` returned rate-limit/429 responses during bulk log reads.
- `https://arb1.arbitrum.io/rpc` supplied Arbitrum logs and receipts; publicnode Arbitrum receipt reads refused with **403: Archive requests require a personal token**. No Arbitrum host failure was hidden.

## Method, in simple terms

We searched the swap events of seven common decentralized-exchange event formats: Uniswap V3, Uniswap V2, Solidly-style pools, Uniswap V4, Balancer V2, and old/new Curve swaps. For every transaction with at least two swap logs, we pulled the receipt and decoded token amounts in and out.

A **winner** here means a successful transaction whose decoded swaps form a **closed loop**: the same token starts and ends the trade, the loop's profit token ends positive, and every other decoded token net is approximately zero. We then subtracted the transaction's gas cost and the native ETH sent with the transaction (`tx.value`), valued with the Aave oracle above, and kept trades with net profit above **$0.10** and below **$45,000**. We limited rows to 12 or fewer swaps and at most one material token net (so a real closed cycle, not a large multi-token route).

This definition is deliberately strict. It cannot prove profit from a single swap, a trade that holds inventory, or a sandwich whose two sides sit in separate transactions. Those are marked as not measured/FAILED below, not counted as zero opportunity.

## Result: what we found

- **Ethereum closed-cycle winners:** **35** successful transactions, total net profit **$18,777.20**, median net profit **$3.95**, median trade size (largest decoded leg) **$56.48**, total of largest legs **$9,144.24**. Source: swap logs from `eth.drpc.org` read 2026-12-29 00:15:46 PST; receipts from `ethereum-rpc.publicnode.com`/`eth.drpc.org`; valuation oracle read 2026-12-29 00:29:18 PST. Profit is after gas and native value.
- **Base verified closed-cycle winners:** **0**. 11 positive rows use Uniswap V4/unknown events and failed the decoded closed-cycle check; they are FAILED/unverified. Example: tx `0xb142111eb059312661a7bfb27b710cd6cf8d31222082156431e240fdbc762788` at block 76,708,639 showed net USDC **$935.68** across 5 swaps with 1 V4 swap, V3 swaps and missing unknown-pool events, but it is not a closed decoded cycle. Swap logs `base.drpc.org` 2026-12-29 00:15:46 PST; oracle `base.drpc.org` 00:29:18 PST.
- **Arbitrum verified closed-cycle winners:** **0**. One positive row (`0x1257836e...`) was a user swap with native ETH input, not a cycle. Logs `arb1.arbitrum.io/rpc` 2026-12-29 00:15:46 PST; oracle `arb1.arbitrum.io/rpc` 00:29:18 PST.
- **Aave V3 liquidations:** **0** `LiquidationCall` logs across all three windows (hosts `eth.drpc.org`, `base.drpc.org`, `arb1.arbitrum.io/rpc`, chunked 100 blocks, 0 failed chunks, read 2026-12-29 00:15–00:20 PST). Other liquidation protocols were not checked and stay FAILED-NOT-MEASURED.
- **Sandwiches:** **0** closed-cycle rows wrapped a user trade on both sides; separate-transaction sandwiches cannot be proven from this sample and are **FAILED-NOT-MEASURED**.
- **CEX-DEX and across-chain:** not measured; **unknown**, not zero.

### Groups (Ethereum, 35 winners; source `data/arb-backlog-winners-2026-12-29.json`; trade logs `eth.drpc.org` 2026-12-29 00:15:46 PST, valuation 00:29:18 PST)

| Group | Count | Total profit USD | Median profit USD | Median trade size USD | Notes |
|---|---:|---:|---:|---:|---|
| Backrun of an earlier swap (all) | 31 | 18,763.15 | 3.95 | 63.57 | 13 two-pool + 18 multi-hop (3+ pools) |
| — Two-pool backrun | 13 | — | — | — | count only; group total above includes both backrun shapes |
| — Multi-hop backrun (3+ pools) | 18 | — | — | — | count only; group total above includes both backrun shapes |
| Same-chain two-pool arb, no observed trigger | 2 | 8.62 | 6.13 | 12.45 | tx `0x8127e5f3...` block 26,734,165 and one other |
| Multi-hop (3+ pools), no observed trigger | 2 | 5.43 | 4.42 | 70.32 | tx `0x504cd95e...` block 26,734,427 and one other |
| Sandwich | 0 | — | — | — | same-tx sample; separate-tx sandwiches FAILED-NOT-MEASURED |
| CEX-DEX style | unknown | unknown | unknown | unknown | needs CEX price data and key; FAILED-NOT-MEASURED |
| Across chains | unknown | unknown | unknown | unknown | needs inventory/bridge data; FAILED-NOT-MEASURED |
| Liquidations (Aave V3) | 0 | — | — | — | 0 `LiquidationCall` logs; other protocols FAILED-NOT-MEASURED |

### Structure, pools, venues and fees

- **20 of 35** winners used **3 or more pools**; **15 of 35** used two pools.
- **29 of 35** used a venue other than Uniswap V3; **34 of 35** traded a pair other than WETH/USDC; **19 of 35** used a fee tier other than 500 or 3000. Counts from the 35 decoded rows, trade logs `eth.drpc.org` read 2026-12-29 00:15:46 PST, pool metadata read 00:23–00:28 PST.
- Across V3 swaps the fee tier occurrences were: **100: 18, 203: 4, 222: 2, 500: 5, 3000: 16, 5000: 3, 10000: 13**. The 203/222 values came from factories that are not confirmed and stay FAILED as venue fee tiers.
- **Confirmed winner pools** (factory in the repo, pool metadata read 2026-12-29 00:23–00:28 PST):
  - **Uniswap V3** factory `0x1f98431c8ad98523631ae4a59f267346ea31f984`: **31 pools**, **27 pairs**, fee tiers observed 100, 500, 3000, 10000.
  - **Uniswap V2** factory `0x5c69bee701ef814a2b6a3edd4b1652cb9cc5aa6f`: **21 pools**, **21 pairs**. Factory confirmed; fee is the standard 0.30% for this factory but the exact fee field was not read for every pool, so fee rows are marked **FAILED** and left out.
  - **SushiSwap V2** factory `0xc0aee478e3658e2610c5f7a4a2e1777ce9e4f2ac`: **4 pools**, **4 pairs**. Factory confirmed; fee field not read per pool, fee rows **FAILED**.
  - **Uniswap V4** PoolManager is confirmed in `config/scout-targets.json` (`0x000000000004444c5dc75cb358380d2e3de08a90`), and **1** V4 swap was detected, but its PoolKey tokens and fee were not decoded: **FAILED (PoolKey)** and left out of pair/venue tables.
- **Unconfirmed venues:** 15 of 35 winners touched pools from **seven factories** not confirmed in the repo or docs (`0xd9ce49ca...`, `0x11593413...`, `0xf4fd2e6c...`, `0xa7028337...`, `0x1dfd3696...`, `0x44b7fbd4...`, `0x5aef44ed...`). Venue names and fees are **FAILED (venue id)** and left out. The full factory list is in the JSON data file.
- Curve and Balancer logs were in the scan, but their pool ids/coins were not decoded in the winning rows; they stay **FAILED (pool id/coins)** and are not named as confirmed venues here.

### Top trades (full 35-row table below)

1. **`0xf96486b907ae18422131ff4b2d1ad8fc84a03077bfbe115489e5f6de6acb4302`**, block **26,734,651**, winner `0x97a4..7305`, **8 pools**, **backrun in the same block**, venues Uniswap V2 + FAILED venue + Uniswap V3 + Uniswap V4, size **$2,825.88**, net profit **$17,732.57**, gas **0.0688 gwei**, priority **0 gwei**. This single trade is 94.4% of the total USD and touches V4/unconfirmed pools, so treat it as observed net with a V4/undecoded-leg caveat; the **$3.95 median** is the better picture of a normal winner. Source: `eth.drpc.org` logs 2026-12-29 00:15:46 PST; oracle 00:29:18 PST.
2. **`0xde5c2df8a7196ec9daf866a8cceda65d61e33e703cc1c2b03716ee6b5e1184e3`**, block **26,734,238**, winner `0xe455..28bd`, **5 pools**, backrun same block, size **$786.68**, net **$794.42**, gas 0.0603 gwei, priority 0.01 gwei.
3. **`0xb45b3e379629297f95b8efe371abed31f67ff8e5cd921b8611abe5ac4b65213e`**, block **26,734,150**, winner `0x132b..86d6`, **5 pools**, backrun same block, size **$839.26**, net **$71.08**, gas 0.0748 gwei, priority 0 gwei.

## How the winners identified these (what the trades prove and do not prove)

- **Reacting to a price move from another user swap (backrun): PROVEN for 31 of 35.** In these rows an opposite-direction swap on the same pool happened in the same block or the block immediately before, and the winner traded the pool in the other direction. This is direct evidence that the winner observed a price change caused by another transaction and took the other side. It does **not** prove whether the winner saw a **pending swap in the public mempool**, received **private order flow**, used a **builder bundle**, or ran a **faster block listener**. Those signal sources are **UNKNOWN** from on-chain data alone.
- **Trades with no opposite prior swap (4 of 35: two two-pool, two multi-hop): UNKNOWN signal.** No earlier opposite swap was seen in the same or previous block. These could be a stale pool price, a CEX price move, an oracle signal, or an inventory trade. The transactions do not prove which one.
- **Pools, pairs, venues and fee tiers our scanner does not test: PROVEN coverage gap.** 34/35 were outside WETH/USDC, 29/35 outside Uniswap V3, 19/35 outside fee tiers 500/3000, 20/35 were 3+ pools, and 15/35 involved unconfirmed venues. These are not missing signals; they are missing venues, pairs, fee tiers, pool lists or route depth.
- **CEX-DEX / stale oracle / cross-chain / sandwich:** the transaction sample does not support a count. CEX prices were not read (no key), separate-tx sandwiches need a different detector (single-swap transactions paired by ordering), and no bridge or inventory state was followed. Mark all **UNKNOWN / FAILED-NOT-MEASURED**.

## Scanner comparison: what our scanner sees today

Read from `src/arbitrage.ts` and `scripts/arbitrage-scan.ts` on 2026-12-29:

- Quote pairs are **WETH/USDC only**, on **Base and Arbitrum**, Uniswap V3 **500** against Aerodrome/PancakeSwap quote venues. Executable pairs are **WETH/USDC** Uniswap V3 **500 and 3000** on Ethereum, Base and Arbitrum. Every route is a fixed **two-leg** route.
- **0 of 35** Ethereum winners are visible to this scanner. The gaps: **34** pair-not-WETH/USDC, **29** venue-not-Uniswap-V3, **19** fee-tier outside 500/3000, **20** multi-hop 3+ pools, **15** with an unconfirmed venue, **31** backruns.
- **Needs only a pool/pair/venue list or route builder:** confirmed Uniswap V3 pools (31 pools / 27 pairs, fees 100/500/3000/10000), confirmed Uniswap V2 pools (21 pools / 21 pairs) and confirmed SushiSwap V2 pools (4 pools / 4 pairs). All three factories are already in the repo. A scanner that builds paths over 3+ pools could quote these routes; it does not need a new signal.
- **Needs a signal we do not have:** the 31 backruns need a pending-swap stream, Flashblocks, a faster block listener, or private order flow. Adding pool addresses to a static quote loop does not provide that signal.
- **Needs a key, money, signature or live fact:** CEX-DEX needs a CEX price source/API key; separate-tx sandwich detection needs pending/order-flow data; V4 needs PoolKey decoding (factory/manager known, pair/fee not); seven unknown venues need their factory ids/names/fees from a live fact or Chenzo's docs; Curve/Balancer winners need pool id/coin decoding; across-chain needs inventory and bridge facts; execution needs money and a signature; the send gate remains closed.

## What changed in the repo

- Added `src/arb-backlog-gaps.ts`, a read-only rule module with `SCANNER_COVERAGE`, nine `BACKLOG_GAP_FLAGS` (`OUTSIDE_SCANNER_CHAIN`, `PAIR_NOT_WETH_USDC`, `VENUE_NOT_UNISWAP_V3`, `FEE_TIER_NOT_500_OR_3000`, `MULTI_HOP_3_PLUS_POOLS`, `BACKRUN_AFTER_USER_SWAP`, `SANDWICH`, `UNCONFIRMED_VENUE`, `SCANNER_CANNOT_SEE`), `classifyBacklogTrade`, `scannerCanSeeTrade`, ten embedded real winner samples, the 35-row summary, confirmed venues and the seven FAILED factories.
- Wired the rule validator and a one-line backlog summary into `scripts/arbitrage-scan.ts` (read-only; no send path added).
- Added `data/arb-backlog-winners-2026-12-29.json` (schema `arb-backlog-winners/1`) with all 35 decoded rows, pool details, venues, pairs, fee tiers, backrun references, gas/priority, size, net profit, windows, valuation and summaries.
- Added `tests/arb-backlog-gaps.test.ts` (8 tests). Red/green proofs: four mutation proofs, rows 517–520 in `docs/TEST-RED-PROOFS.md`; unit baseline updated to **3,299 tests in 296 files**.
- Added 191 evidence addresses to `data/address-provenance.json` with an `eth_getCode` chain read at pinned block 26,734,908 (2026-12-29 00:54:32 PST).

## Every row can be checked here

Full tx hash, block, winner short form, pool count, venues, pairs, size, net profit, gas, priority fee and group/trigger. The JSON file has every pool address, factory, fee and transfer amount for each row, plus all summary fields. Pair labels use a short token prefix when no symbol was read; the JSON holds the full token address.

| # | Tx hash | Block | Winner | Pools | Venues | Pairs | Size USD | Profit USD | Gas gwei | Priority gwei | Group (trigger) |
|---|---|---:|---|---:|---|---|---:|---:|---:|---:|---|
| 1 | `0xf96486b907ae18422131ff4b2d1ad8fc84a03077bfbe115489e5f6de6acb4302` | 26734651 | `0x97a4..7305` | 8 | Uniswap V2, FAILED, Uniswap V3, Uniswap V4 | 0x9813037e/WETH, FAILED V4 pair, 0x9813037e/USDC, USDC/WETH | 2825.88 | 17732.57 | 0.0688 | 0 | backrun same block |
| 2 | `0xde5c2df8a7196ec9daf866a8cceda65d61e33e703cc1c2b03716ee6b5e1184e3` | 26734238 | `0xe455..28bd` | 5 | FAILED, Uniswap V3, Uniswap V4 | USDC/WETH, 0x28a062b8/USDC, 0x28a062b8/USDT, WETH/USDT, FAILED V4 pair | 786.68 | 794.42 | 0.0603 | 0.01 | backrun same block |
| 3 | `0xb45b3e379629297f95b8efe371abed31f67ff8e5cd921b8611abe5ac4b65213e` | 26734150 | `0x132b..86d6` | 5 | Uniswap V2, Uniswap V3, FAILED | 0xa9d54f37/WETH, 0xa9d54f37/USDT, WETH/USDT | 839.26 | 71.08 | 0.0748 | 0 | backrun same block |
| 4 | `0xe349664ab3c882e9cc085e1d77159407709aca2953dfc9e53dd17b5db60e742b` | 26734160 | `0x9c59..957e` | 3 | Uniswap V2 | 0x0e29e5ab/WETH, 0x0e29e5ab/?, ?/WETH | 265.89 | 24.04 | 0.0703 | 0 | backrun same block |
| 5 | `0x4b3b91a77591708f65d8a10f2cc72b8ebae3562636e5b4b4f1ee4784d7f86344` | 26734176 | `0x1069..e977` | 3 | Uniswap V2, Uniswap V3 | 0x4f640f25/WETH, 0x4f640f25/USDC, USDC/WETH | 173.12 | 19.10 | 0.0815 | 0 | backrun same block |
| 6 | `0xfeb138800766d263c44b14aaf09e5a50c31638ff0059a5505b206e30ad2c9b1d` | 26734175 | `0x1302..50ac` | 2 | Uniswap V2, Uniswap V3 | 0xb0415d55/WETH | 494.37 | 17.11 | 0.0832 | 0.0006 | backrun same block |
| 7 | `0xbc18bf94ad8354328d915da3505aa6a697bc5e52e1289cc5f3cdbbb0bd24a086` | 26734427 | `0x7976..8e4c` | 3 | Uniswap V2, Uniswap V3 | 0x08d32b0d/WETH, 0x08d32b0d/USDT, WETH/USDT | 14.84 | 11.50 | 0.1145 | 0 | backrun same block |
| 8 | `0x66713ab5f4a43fa17f5b9c9580418f5b1142343a36dcfe463a68b9cbdab68fdd` | 26734427 | `0x7b0c..bf39` | 3 | FAILED, Uniswap V2 | WETH/USDT, 0x08d32b0d/USDT, 0x08d32b0d/WETH | 5.02 | 11.41 | 0.1145 | 0 | backrun same block |
| 9 | `0x17d08b55138c00ee20c5292bbe6ec2985af7678248cdf2f2d49cd5b1ba5d2d0f` | 26733946 | `0xae19..f5b6` | 3 | Uniswap V3 | 0x57232820/WETH, 0x507096e1/0x57232820, 0x507096e1/WETH | 128.01 | 11.26 | 0.0709 | n/a | backrun same block |
| 10 | `0xc9341b65795c57b04270d62540a49538c952462275255f9732c6d67cf2f13e88` | 26734165 | `0xb473..33d5` | 3 | SushiSwap V2, Uniswap V2, Uniswap V3 | 0x1c992231/USDC, 0x1c992231/WETH, USDC/WETH | 129.36 | 10.68 | 0.0715 | 0 | backrun prev block |
| 11 | `0x423af3034692a4d801d30d4259b5198c22768a10093edc6f639b87367682bda2` | 26734427 | `0xe1c0..97d5` | 3 | Uniswap V3, Uniswap V2 | WETH/USDT, 0x08d32b0d/USDT, 0x08d32b0d/WETH | 0.87 | 10.40 | 0.1145 | 0 | backrun same block |
| 12 | `0x202bef017267ccde6e56cc72c5beeb6a86dde923dc9a9bb1a5f28d9d750d8f1b` | 26734683 | `0x95ac..a47e` | 3 | Uniswap V2 | 0x616254b3/WETH, 0x616254b3/0xb29dc170, 0xb29dc170/WETH | 67.37 | 10.20 | 47.5692 | 47.4171 | backrun prev block |
| 13 | `0xe9d340056c8fdfe277e560029e440f92e43bb6569894d7eed46bf5a58b4af736` | 26734165 | `0xeb3a..d45b` | 2 | FAILED, Uniswap V2 | 0x957c7fa1/WETH | 18.74 | 8.93 | 0.0715 | 0 | backrun same block |
| 14 | `0x8127e5f3e7c24c42e644be0a78bde2d33bbec649dc1c5edcd96703129f9bfab4` | 26734165 | `0x500a..c403` | 2 | Uniswap V2, FAILED | 0x957c7fa1/WETH | 5.38 | 6.13 | 0.0715 | 0 | two-pool |
| 15 | `0x504cd95e2ca9f633f0f024b9920c59b22faa7e9eb48b2b2610e2fbaec22aa0fc` | 26734427 | `0xe1c0..97d5` | 3 | Uniswap V3, Uniswap V2 | WETH/USDT, 0x08d32b0d/USDT, 0x08d32b0d/WETH | 0.87 | 4.42 | 0.1145 | 0 | multi-hop (3+ pools) |
| 16 | `0x03489d994c460242436be1ae33223d920ced4abae3e02cd2acac5da8b549f81a` | 26734428 | `0x1260..3052` | 3 | Uniswap V3 | 0x5cf04716/WETH, 0x5cf04716/USDT, WETH/USDT | 51.52 | 4.37 | 0.1164 | 0 | backrun same block |
| 17 | `0xda44ef694f35f545c4169d3f17d8f1a7660a1beedfdf28d6d06c5c614254f6af` | 26734291 | `0xe055..939f` | 3 | Uniswap V3 | DAI/USDC, USDC/WETH, DAI/WETH | 1289.83 | 3.98 | 0.05 | 0 | backrun same block |
| 18 | `0xaf4bfe1076a6d065abbf746b8a48a06e29aeb99dce9dee24ba912e3c38f0f03c` | 26734017 | `0xe629..516a` | 2 | Uniswap V3 | 0x1487bd70/WETH | 102.34 | 3.95 | 0.0889 | n/a | backrun same block |
| 19 | `0x9d536181c65cd0ddc929d806222f8067ac81a63af1998c5f75143e09293b11c9` | 26733986 | `0xd8ae..84ef` | 4 | Uniswap V3 | 0x5c47902c/0xd645250e, 0x5c47902c/0xf19308f9, WETH/0xf19308f9, WETH/0xd645250e | 173.40 | 2.64 | 0.0703 | 0 | backrun same block |
| 20 | `0xdf0bab0216ad29e7d0dd22f9cb1838940238e98284e6ab2fa7556f149339f6b0` | 26734041 | `0xa061..f2de` | 3 | Uniswap V2, Uniswap V3 | 0x32b77729/WETH, 0x1487bd70/0x32b77729, 0x1487bd70/WETH | 56.48 | 2.53 | 0.1028 | n/a | backrun same block |
| 21 | `0x98347be6e8805186f1fac5f565c339be7d8d8285bc1d08c0cae7bb36008ee686` | 26734166 | `0xeb3a..d45b` | 2 | Uniswap V2, FAILED | 0x957c7fa1/WETH | 12.45 | 2.49 | 0.0804 | 0 | two-pool |
| 22 | `0xd83612f4886fd0a155e1edb84aa47f7b906367232d23c1d6793ba56d75133246` | 26734657 | `0xb27d..f5ba` | 2 | Uniswap V2, Uniswap V3 | 0x8400d94a/WETH | 73.19 | 2.36 | 0.0754 | 0 | backrun same block |
| 23 | `0xd27ae1f832ead19dce2633de03545bbd6da5f1bcfe3b82e8bcafefb1a913cefa` | 26734324 | `0x7538..e3bc` | 2 | Uniswap V2, SushiSwap V2 | 0x607f4c5b/WETH | 63.57 | 2.03 | 0.0466 | 0 | backrun same block |
| 24 | `0x23180fba2dd8e622b853594ef11fa30b8662ff0db9a1a84a72c7a0f456200a07` | 26734059 | `0xd735..a480` | 2 | Uniswap V2, FAILED | WETH/0xfccd6fbc | 5.27 | 1.09 | 0.0865 | 0 | backrun same block |
| 25 | `0xf171d91ea0d23e97ccc0b09174de70f2bcd13742f69915249634537c34ed1bcb` | 26734690 | `0xa9ea..f1b5` | 5 | FAILED, Uniswap V3 | 0x00da8466/WETH, 0x00da8466/0xc8bd181a, 0xa19f5264/0xc8bd181a, USDC/0xa19f5264, USDC/WETH | 12.56 | 1.03 | 0.1248 | 0 | backrun same block |
| 26 | `0x5d44708e2a0d38e86232d642f0e8a655c23d7c2ef3d5825908054e79ed32eca6` | 26734185 | `0xeb3a..d45b` | 2 | Uniswap V2, FAILED | 0x957c7fa1/WETH | 10.15 | 1.03 | 0.0828 | 0.01 | backrun same block |
| 27 | `0x22d27559f4be2af200df5eab868c049b982cc0cf61b1b71af5e670f457cfed27` | 26733899 | `0xc965..8078` | 3 | Uniswap V3, SushiSwap V2, Uniswap V2 | USDC/WETH, 0x84ca8bc7/USDC, 0x84ca8bc7/WETH | 70.32 | 1.01 | 0.0497 | 0 | multi-hop (3+ pools) |
| 28 | `0x3db1bc33ab4adb492873c6c609da682ca9153e6c8e885ad6fc9cdaab87ce0b03` | 26734074 | `0xd735..a480` | 2 | FAILED, Uniswap V2 | WETH/0xfccd6fbc | 4.72 | 0.97 | 0.0725 | n/a | backrun same block |
| 29 | `0xe042022f1b7327ef575d9596fd23acd3b69cd31fee028a2000146369f92f8d3f` | 26734428 | `0x7973..af3e` | 3 | FAILED, Uniswap V2 | WETH/USDT, 0x08d32b0d/USDT, 0x08d32b0d/WETH | 2.65 | 0.82 | 0.1164 | n/a | backrun same block |
| 30 | `0x4c6d3e1832d4e5f2d990027e74d2afe23dd69bff5589ed778146c32401144d84` | 26734524 | `0x913f..9aac` | 2 | SushiSwap V2, Uniswap V3 | 0x14169461/WETH | 7.95 | 0.67 | 0.0483 | n/a | backrun same block |
| 31 | `0xdd5895b79055902a5de5c6f3a4ce853f165c5ff0fb7b38abf835ef44a0381fca` | 26734657 | `0xc619..9d51` | 2 | FAILED, Uniswap V3 | USDC/WETH | 1339.22 | 0.66 | 0.0754 | n/a | backrun same block |
| 32 | `0x6de9fd9f35e50b1e382e3ded4b69128e0bdd136b6e6904ac162b4930200cb697` | 26734166 | `0xeb3a..d45b` | 2 | Uniswap V2, FAILED | 0x957c7fa1/WETH | 5.39 | 0.65 | 0.0804 | n/a | backrun same block |
| 33 | `0x213d59e42d5242060be3986d93e7f922c3ae6b39db8431ad9d30f032faf7b7f9` | 26734024 | `0xd0a0..d515` | 2 | FAILED, Uniswap V2 | WETH/0xfccd6fbc | 4.73 | 0.58 | 0.1177 | n/a | backrun same block |
| 34 | `0xd82ad420b1534ae0fd37d50e71122722ba00df5abb00316cc986408f18a21548` | 26734150 | `0x404e..4196` | 2 | Uniswap V3, Uniswap V2 | 0xa9d54f37/WETH | 66.70 | 0.55 | 0.0749 | n/a | backrun same block |
| 35 | `0xe69df65c965684de662cbe2114ce2c98bbb66b9b61e08a756860bddaaafafbe3` | 26733946 | `0xae19..f5b6` | 6 | Uniswap V3 | 0x57232820/WETH, 0x507096e1/0x57232820, 0x57232820/USDT, WETH/USDT, 0x507096e1/USDT | 36.13 | 0.54 | 0.0699 | n/a | backrun same block |


## Remaining items (each needs only Chenzo or an outside live fact)

| Item | What is needed | Class |
|---|---|---|
| Seven unconfirmed winner factories/venues and their fee tiers | Factory names/ids/fees not in repo/docs; tell me or confirm them from a live source | Key/decision or outside live fact |
| Uniswap V4 PoolKey tokens/fees for winner pools | Need V4 PoolKey decode or Chenzo's venue list; PoolManager is confirmed but pair/fee is FAILED | Decision or outside live fact |
| Curve/Balancer winner pool ids/coins | Need pool id/coin decode (logs captured, not decoded this pass) | Decision or outside live fact |
| CEX-DEX price source and counts | CEX price API/key plus historical CEX prices for the window | Key and decision |
| Pending swap / private order flow / mempool / Flashblocks access | Paid or authorised stream/API; public on-chain data cannot prove the signal source | Key or outside live fact |
| Separate-transaction sandwich detector | Needs pending/order-flow data and a decision to build a single-swap pairing detector | Decision (and key for data) |
| Add confirmed Uniswap V2, SushiSwap V2 and extra Uniswap V3 fees/pairs to live routing | Decision to widen route registry beyond WETH/USDC two-leg; pool/factory facts are already confirmed | Decision |
| Across-chain and inventory strategies | Inventory/money, bridge facts and a decision on scope | Money, decision and outside live fact |
| Execution of any backrun or multi-hop trade | Real signing/send, funds for gas/inventory, and the send gate opened; currently SHADOW, open:false, sends:false | Money and signature |
| Curve/Balancer/other liquidations and non-Aave liquidation counts | Live protocol event decode across the windows (0 Aave V3 logs is the only measured fact) | Outside live fact |

## Checks

Targeted: `node --import tsx --test tests/arb-backlog-gaps.test.ts` exit **0** (8 pass, 0 fail). The four mutation proofs are in rows 517–520 (red exit 1, restored byte-identical sha256 `d04774b6...`, green exit 0). Full `env -u OPERATOR_ADDRESS npm run verify` exit **0** at 2026-12-29 09:15 UTC, 3,299 unit tests in 296 files; `node .agents/handoff.mjs wrapup --agent freebuff` result is recorded in the handoff and CHANGELOG. The send gate was not opened and no key, money, signature or send was used.
