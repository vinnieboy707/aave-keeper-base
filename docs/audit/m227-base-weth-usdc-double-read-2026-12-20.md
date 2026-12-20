# m227 Base WETH>USDC 0.05% double fresh read (2026-12-20)

[← docs map](../INDEX.md)

Read-only quoting by Freebuff for Chenzo (m227). No transaction was signed or
sent, no key or secret was read or printed, no money moved, no live Supabase or
other state write was made, and no cap, policy, code or state file was changed.
Repository commit at read time: `13a899696387c4396c8d87a28eebead4cc053c6a` on main. All California times
are America/Los_Angeles (PST, UTC-8 on this date). Every value names its block,
host and read time. Failed reads in these two reads: **0**. Second-host check:
all quote, oracle, pool and L1 values matched; the read 2 gas price differed
between hosts (primary 6,109,436 wei, second 6,117,030 wei), and the primary gas price read in read 2 is the one used.
The two reads are at blocks 72,947,419 and 72,947,539, 120 blocks apart, with
21.014 seconds of wait between the end of read 1 and the start of read 2.

Context from m223 (commit `13a899696387c4396c8d87a28eebead4cc053c6a`): at Base
block 72,916,800, 05:35:51 PT, WETH>USDC 0.05% at $500 cleared with net
$0.05367268827615636491256957 and floor $0.01077212020852464060543848. This bite
is a second and third fresh read of the same route at the same $500 size and the
same method.

## 1. Route, size, source and floor

- Route: Base WETH>USDC 0.05%, the same route as row 29 of m223.
- Size: $500. The exact WETH input is `floor(500 * 1e18 * 1e8 / WETH Aave oracle raw)`, the same rule as m223.
- Quote venue and contract: Uniswap V3 WETH/USDC 0.05% pool `0xd0b53d9277642d899df5c87a3966a349a798f224` (fee 500; factory `0x33128a8fC17869897dcE68Ed026d694621f6FDfD` `getPool` returned this address at both blocks), quoted through Uniswap V3 QuoterV2 `0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a` with `quoteExactInput(bytes path, uint256 amountIn)` on the packed path WETH `0x4200000000000000000000000000000000000006`, fee 500, USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`. Each read also repeated the single-hop `quoteExactInputSingle` at the same block and got the same amount out.
- Flash venue: Balancer V2 Vault `0xBA12222222228d8Ba445958a75a0704d566BF2C8`, fee collector `0xce88686553686da562ce7cea497ce749da109f9f`, flash fee raw 0 on both reads.
- Oracle: Aave V3 oracle `0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156`, `getAssetPrice` at 8 decimals, read at the same block for WETH and USDC in each read.
- Hosts: primary `base-rpc.publicnode.com`, second `mainnet.base.org`. Every quote, both oracle prices, pool slot0 and the L1 fee were repeated at the same block on the second host and matched. Gas price on read 1 matched on both hosts. Gas price on read 2 was read from the primary at 2026-12-20 07:18:03 PT and is used in that read's gas fee; the second host read a slightly higher value at its own head and is recorded, not hidden.
- Floor quoted from the code: `src/profit-floor.ts:7-8` says "It is `netUsd >= gasCostUsd + minProfitOverGasUsd`, where `netUsd` is already after gas, the L1 fee, slippage and pool fees." `src/profit-floor.ts:17` sets `DEFAULT_MIN_PROFIT_OVER_GAS_USD = 0.01`, `src/profit-floor.ts:23` sets `EPSILON_USD = 1e-9`, `src/profit-floor.ts:41` returns `gasCostUsd + minProfitOverGasUsd`, and `src/profit-floor.ts:71` refuses when `netUsd + EPSILON_USD < floorUsd`. `src/policy.ts:406-407` sets `gasCostUsd: opp.gasUsd + (opp.l1FeeUsd ?? 0)`, and `policy.json:6` has `"minProfitOverGasUsd": 0.01`. In this document `gasCostUsd` is gas plus L1, so the test applied to each read is `net + 1e-9 >= gas + L1 + 0.01`.

## 2. Read 1

- Block **72,947,419**, hash `0x5bfb997533d162a6786f249ba1585078d00d83eca5c3df8462cf054fb1840cce`, block time 2026-12-20 07:17:39 PT, read started 2026-12-20 07:17:39 PT and finished 2026-12-20 07:17:42 PT on base-rpc.publicnode.com at block 72,947,419. mainnet.base.org returned the same block hash.
- Exact input: **327,673,680,163,413,860 wei WETH** = 0.32767368016341386 WETH. Formula `floor(500 * 1e18 * 1e8 / WETH oracle raw)` = `floor(500 * 1e18 * 1e8 / 152590833585)` at WETH oracle raw `152590833585` ($1525.90833585), Aave oracle `0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156`, block 72,947,419, base-rpc.publicnode.com, read 2026-12-20 07:17:39 PT; mainnet.base.org returned the same raw price at 2026-12-20 07:17:39 PT. Input USD = `327673680163413860 * 152590833585 / 1e26` = **499.999999999999999167424881**.
- Exact output: **500,780,344 raw USDC** (6 decimals) = 500.780344 USDC from `quoteExactInput` on the packed path WETH, fee 500, USDC. Quote contract Uniswap V3 QuoterV2 `0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a`, pool `0xd0b53d9277642d899df5c87a3966a349a798f224`, block 72,947,419, base-rpc.publicnode.com, read 2026-12-20 07:17:40 PT; mainnet.base.org returned 500,780,344 at 2026-12-20 07:17:41 PT (match). The single-hop `quoteExactInputSingle` at the same block on base-rpc.publicnode.com returned 500,780,344 (match; gas estimate 81,672 against 81,673 for the path call). USDC oracle raw `99992274` ($0.99992274), read 2026-12-20 07:17:39 PT, mainnet.base.org matched. Quoted output USD = `500780344 * 99992274 / 1e14` = **500.74165371062256**.
- Pool state: token0 WETH `0x4200000000000000000000000000000000000006`, token1 USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`, fee 500, tick -202996, liquidity 403438024185957576, sqrtPriceX96 `3098117861673053444313513`, block 72,947,419, base-rpc.publicnode.com, read 2026-12-20 07:17:40 PT; mainnet.base.org sqrtPriceX96 matched. Hop mid raw output = `floor(327673680163413860 * 3098117861673053444313513^2 / 2^192)` = 501,046,765 raw USDC. Hop mid output USD = `501046765 * 99992274 / 1e14` = **501.0080541269361**.
- Gas price used: **6,000,000 wei** = 0.006 gwei, `eth_gasPrice` on base-rpc.publicnode.com in this read, block 72,947,419, read 2026-12-20 07:17:39 PT; mainnet.base.org returned 6,000,000 wei at the same read. Gas units: **81,673** from QuoterV2 `gasEstimate` in this read. Gas USD = `81673 * 6000000 * 152590833585 / 1e26` = **0.0007477530690832623**.
- L1 fee: **820,207,791 wei** from `getL1Fee` on a 160-byte representative payload, GasPriceOracle `0x420000000000000000000000000000000000000F`, block 72,947,419, base-rpc.publicnode.com, read 2026-12-20 07:17:41 PT; mainnet.base.org returned 820,207,791 wei (match). L1 USD = `820207791 * 152590833585 / 1e26` = **0.00000125156190541601460735**.
- Balancer V2 flash fee: collector `0xce88686553686da562ce7cea497ce749da109f9f`, `getFlashLoanFeePercentage()` raw `0`, block 72,947,419, base-rpc.publicnode.com, read 2026-12-20 07:17:41 PT; mainnet.base.org returned `0` (match). Flash fee USD = input USD x `0 / 1e18` = **0**.

| Term | Formula | Exact USD |
| --- | --- | ---: |
| Gap over hop mid | hop mid output USD - input USD = 501.0080541269361 - 499.999999999999999167424881 | **1.008054126936100832575119** |
| Swap execution cost (pool fee and price impact vs hop mid) | hop mid output USD - quoted output USD = 501.0080541269361 - 500.74165371062256 | **0.26640041631354** |
| Balancer flash fee | input USD x 0 / 1e18 | **0** |
| Per-leg fees | swap execution cost + flash fee | **0.26640041631354** |
| Gas fee | 81673 x 6000000 wei x 152590833585 / 1e26 | **0.0007477530690832623** |
| L1 fee | 820207791 wei x 152590833585 / 1e26 | **0.00000125156190541601460735** |
| Network fee | gas fee + L1 fee = 0.0007477530690832623 + 0.00000125156190541601460735 | **0.00074900463098867831460735** |
| Net | gap - per-leg fees - network fee = 1.008054126936100832575119 - 0.26640041631354 - 0.00074900463098867831460735 | **0.74090470599157215426051165** |
| Floor | gas fee + L1 fee + 0.01 = 0.0007477530690832623 + 0.00000125156190541601460735 + 0.01 | **0.01074900463098867831460735** |

- Equation: 1.008054126936100832575119 - 0.26640041631354 - 0.00074900463098867831460735 = **0.74090470599157215426051165**.
- Cross-check through the quoted output: quoted gap = quoted output USD - input USD = 500.74165371062256 - 499.999999999999999167424881 = 0.741653710622560832575119; net = 0.741653710622560832575119 - 0 - 0.00074900463098867831460735 = 0.74090470599157215426051165. Identical: yes.
- Floor test: `netUsd + 1e-9 >= gasUsd + l1FeeUsd + 0.01` is `0.74090470599157215426051165 + 1e-9 >= 0.01074900463098867831460735`. **CLEARS** with margin over floor **0.7301557013605834759459043**.
- Exact fractions from the integer reads: net `14818094119831443085210233/20000000000000000000000000`; floor `214980092619773566292147/20000000000000000000000000`.

## 3. Wait between reads

Read 1 finished at 2026-12-20 07:17:42 PT on base-rpc.publicnode.com. The wait started at
2026-12-20 07:17:42 PT and ended at 2026-12-20 07:18:03 PT, 21.014 seconds
after read 1 finished (at least 20 seconds). Read 2 started at
2026-12-20 07:18:03 PT on a new block, 120 blocks after read 1. No value from read 1
is reused in read 2: read 2 took its own block, WETH and USDC oracle prices,
pool state, QuoterV2 quote, gas price, L1 fee and flash fee.

## 4. Read 2

- Block **72,947,539**, hash `0xb178e280dad04515ad3f4b4e4a6e90c5f50e04bf9ee0bd1615848e21d3baf5a8`, block time 2026-12-20 07:18:03 PT, read started 2026-12-20 07:18:03 PT and finished 2026-12-20 07:18:05 PT on base-rpc.publicnode.com at block 72,947,539. mainnet.base.org returned the same block hash.
- Exact input: **327,673,680,163,413,860 wei WETH** = 0.32767368016341386 WETH. Formula `floor(500 * 1e18 * 1e8 / WETH oracle raw)` = `floor(500 * 1e18 * 1e8 / 152590833585)` at WETH oracle raw `152590833585` ($1525.90833585), Aave oracle `0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156`, block 72,947,539, base-rpc.publicnode.com, read 2026-12-20 07:18:03 PT; mainnet.base.org returned the same raw price at 2026-12-20 07:18:03 PT. Input USD = `327673680163413860 * 152590833585 / 1e26` = **499.999999999999999167424881**.
- Exact output: **501,726,485 raw USDC** (6 decimals) = 501.726485 USDC from `quoteExactInput` on the packed path WETH, fee 500, USDC. Quote contract Uniswap V3 QuoterV2 `0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a`, pool `0xd0b53d9277642d899df5c87a3966a349a798f224`, block 72,947,539, base-rpc.publicnode.com, read 2026-12-20 07:18:04 PT; mainnet.base.org returned 501,726,485 at 2026-12-20 07:18:04 PT (match). The single-hop `quoteExactInputSingle` at the same block on base-rpc.publicnode.com returned 501,726,485 (match; gas estimate 72,981 against 72,982 for the path call). USDC oracle raw `99992274` ($0.99992274), read 2026-12-20 07:18:03 PT, mainnet.base.org matched. Quoted output USD = `501726485 * 99992274 / 1e14` = **501.6877216117689**.
- Pool state: token0 WETH `0x4200000000000000000000000000000000000006`, token1 USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`, fee 500, tick -202978, liquidity 407267833332567824, sqrtPriceX96 `3101042751853476496868324`, block 72,947,539, base-rpc.publicnode.com, read 2026-12-20 07:18:04 PT; mainnet.base.org sqrtPriceX96 matched. Hop mid raw output = `floor(327673680163413860 * 3101042751853476496868324^2 / 2^192)` = 501,993,274 raw USDC. Hop mid output USD = `501993274 * 99992274 / 1e14` = **501.95448999965076**.
- Gas price used: **6,109,436 wei** = 0.006109436 gwei, `eth_gasPrice` on base-rpc.publicnode.com in this read, block 72,947,539, read 2026-12-20 07:18:03 PT; mainnet.base.org returned 6,117,030 wei at the same read. Gas units: **72,982** from QuoterV2 `gasEstimate` in this read. Gas USD = `72982 * 6109436 * 152590833585 / 1e26` = **0.0006803702664334165263492**.
- L1 fee: **735,506,261 wei** from `getL1Fee` on a 160-byte representative payload, GasPriceOracle `0x420000000000000000000000000000000000000F`, block 72,947,539, base-rpc.publicnode.com, read 2026-12-20 07:18:05 PT; mainnet.base.org returned 735,506,261 wei (match). L1 USD = `735506261 * 152590833585 / 1e26` = **0.00000112231513472976575685**.
- Balancer V2 flash fee: collector `0xce88686553686da562ce7cea497ce749da109f9f`, `getFlashLoanFeePercentage()` raw `0`, block 72,947,539, base-rpc.publicnode.com, read 2026-12-20 07:18:05 PT; mainnet.base.org returned `0` (match). Flash fee USD = input USD x `0 / 1e18` = **0**.

| Term | Formula | Exact USD |
| --- | --- | ---: |
| Gap over hop mid | hop mid output USD - input USD = 501.95448999965076 - 499.999999999999999167424881 | **1.954489999650760832575119** |
| Swap execution cost (pool fee and price impact vs hop mid) | hop mid output USD - quoted output USD = 501.95448999965076 - 501.6877216117689 | **0.26676838788186** |
| Balancer flash fee | input USD x 0 / 1e18 | **0** |
| Per-leg fees | swap execution cost + flash fee | **0.26676838788186** |
| Gas fee | 72982 x 6109436 wei x 152590833585 / 1e26 | **0.0006803702664334165263492** |
| L1 fee | 735506261 wei x 152590833585 / 1e26 | **0.00000112231513472976575685** |
| Network fee | gas fee + L1 fee = 0.0006803702664334165263492 + 0.00000112231513472976575685 | **0.00068149258156814629210605** |
| Net | gap - per-leg fees - network fee = 1.954489999650760832575119 - 0.26676838788186 - 0.00068149258156814629210605 | **1.68704011918733268628301295** |
| Floor | gas fee + L1 fee + 0.01 = 0.0006803702664334165263492 + 0.00000112231513472976575685 + 0.01 | **0.01068149258156814629210605** |

- Equation: 1.954489999650760832575119 - 0.26676838788186 - 0.00068149258156814629210605 = **1.68704011918733268628301295**.
- Cross-check through the quoted output: quoted gap = quoted output USD - input USD = 501.6877216117689 - 499.999999999999999167424881 = 1.687721611768900832575119; net = 1.687721611768900832575119 - 0 - 0.00068149258156814629210605 = 1.68704011918733268628301295. Identical: yes.
- Floor test: `netUsd + 1e-9 >= gasUsd + l1FeeUsd + 0.01` is `1.68704011918733268628301295 + 1e-9 >= 0.01068149258156814629210605`. **CLEARS** with margin over floor **1.6763586266057645399909069**.
- Exact fractions from the integer reads: net `33740802383746653725660259/20000000000000000000000000`; floor `213629851631362925842121/20000000000000000000000000`.

## 5. Comparison and held-or-failed verdict

| Read | Block | Quote read PT | Input wei WETH | Output raw USDC | Gap USD | Per-leg fees USD | Network fee USD | Net USD | Floor USD | Verdict |
| ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | 72,947,419 | 2026-12-20 07:17:40 PT | 327673680163413860 | 500780344 | 1.008054126936100832575119 | 0.26640041631354 | 0.00074900463098867831460735 | 0.74090470599157215426051165 | 0.01074900463098867831460735 | CLEARS |
| 2 | 72,947,539 | 2026-12-20 07:18:04 PT | 327673680163413860 | 501726485 | 1.954489999650760832575119 | 0.26676838788186 | 0.00068149258156814629210605 | 1.68704011918733268628301295 | 0.01068149258156814629210605 | CLEARS |

**Held twice at the floor test.** Both reads clear the floor. Read 1 net is
**0.74090470599157215426051165** and read 2 net is **1.68704011918733268628301295**. The
smaller of the two nets, and the honest number for this bite, is
**0.74090470599157215426051165** from read 1, with margin over its floor
**0.7301557013605834759459043**. Neither read failed, so no term killed either read.

- The read 2 net is 0.9461354131957605320225013 higher than read 1.
- The input amount is the same in both reads because the WETH oracle raw price
  was 152590833585 on both reads. The USDC oracle raw price was also
  the same, 99992274. The pool state moved: sqrtPriceX96 went from
  `3098117861673053444313513` (tick -202996) to
  `3101042751853476496868324` (tick -202978), and
  liquidity went from 403438024185957576 to 407267833332567824.
- The biggest cost in both reads is the swap execution cost (pool fee and price
  impact vs hop mid): 0.26640041631354 in read 1 and
  0.26676838788186 in read 2. The network fee is
  0.00074900463098867831460735 in read 1 and 0.00068149258156814629210605 in read 2.
  The flash fee is 0 on both. The L1 fee is 0.00000125156190541601460735 and
  0.00000112231513472976575685. The gap over hop mid is positive in both reads, driven by
  the WETH/USDC 0.05% pool mid sitting above the Aave oracle.

## 6. Is two in a row enough to call this replayable?

**No. Two in a row is not enough to call this a replayable route. It is still a
two-read candidate, not a proven replayable route.**

- These are two quotes 21 seconds and 120 blocks apart, not two
  executed trades. Each read starts from a different untouched pool state. They
  do not show that a second trade still pays after a first trade has moved the
  pool, and they do not show that two payments can happen back to back.
- The edge is not a fixed fee or rebate. It is the WETH/USDC 0.05% pool mid
  sitting above the Aave oracle. In m223 at 05:35:51 PT the same route at $500
  cleared with net $0.05367268827615636491256957. In these reads the gap over hop
  mid is 1.008054126936100832575119 (about 20.2 bps of the $500 size) and
  1.954489999650760832575119 (about 39.1 bps), and net is
  0.74090470599157215426051165 and 1.68704011918733268628301295. That edge can shrink or flip
  within one block.
- QuoterV2 is a read-only quote, not a full transaction simulation. It does not
  run the Balancer flash loan, token transfers, other traders or any state
  change. The L1 fee uses a 160-byte representative payload, not a signed
  transaction. On read 2 the two hosts also disagreed on the gas price at their
  own heads (6,109,436 wei against 6,117,030 wei), and the
  primary value was used.
- Two clears are a useful signal, and this bite rejects the claim that the m223
  number was a one-off failure. They do not prove repeatability. Any send still
  needs a fresh quote, the floor test on that quote, and a vote before any send.
- No proposal, vote, transaction or order is made or implied by this document.

## 7. Limits

- Read-only quoting at two pinned Base blocks, 21.014 seconds apart. The quote
  is not a full transaction simulation and does not guarantee the pool state
  holds at the next block or at inclusion.
- The $500 size is set at the Aave oracle WETH price read in each read, so the
  input in wei can differ between reads. Here the WETH oracle price was unchanged
  and the input wei was identical.
- Gas units come from the QuoterV2 `gasEstimate` in that same read (81,673 in
  read 1, 72,982 in read 2). They are swap-only estimates, not a measured
  batched transaction.
- Gas price is `eth_gasPrice` from the primary host in that read. On read 2 the
  second host returned 6,117,030 wei against 6,109,436 wei on the
  primary; the primary value was used. This difference is small in USD but is
  reported as read.
- L1 fee uses `getL1Fee` on a 160-byte representative payload, not a signed
  transaction.
- No key, secret, signer, phone, production state, attempt ledger or Supabase
  row was read or written. No send or write path was called.

## 8. Checks run for this report

Run in `repo-m169` on 2026-12-20 07:21:50 PT after this report and the `docs/INDEX.md` row were written:

- `npm run check:docs` exit 0: `docs OK: 77 documents, links, anchors, fences, headings, phone commands, deploy rollbacks and npm scripts agree`.
- `npm run check:index` exit 0: `docs index OK: 118 entry(ies) resolve, 40 audit/profit doc(s) listed`.
- `npm run typecheck` exit 0: all three `tsc` commands completed with no output.
- `git diff --check` exit 0.
- Scan of this file for em dash and en dash characters: 0 occurrences.
