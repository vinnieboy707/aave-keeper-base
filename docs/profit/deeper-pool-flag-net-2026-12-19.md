# Deeper pool flag and full-send net for the two nearest accounts at block 26,667,058 - 19 December 2026

[← docs map](../INDEX.md)

Read-only pricing (m193) of the full first-call send for the two nearest
accounts, `0x19647b0e6f6e3776378dac18047148d324472e02` and
`0x08fc17a6a79c74cc6b59868fc503f4f228454e8f`, at one pinned mainnet block.
This run tests the new `WEETH_DEEPER_POOL` flag (default false, commit
`b6e8d99`) against the allowlisted exit for these accounts. No key was read
for signing, no transaction was sent, no database row was written, and no
money path, swap path, keeper code, flag or test was changed.

## Answer in brief

- **Both targets hold wstETH collateral and owe WETH. Neither holds any
  weETH.** The pool behind `WEETH_DEEPER_POOL` is weETH/WETH 0.05%
  `0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3`. It cannot serve either
  account. The net through that pool is **not applicable (N/A)**, because
  there is no weETH collateral to seize and no wstETH path through that pool.
  This is not a failed read.
- **Turning `WEETH_DEEPER_POOL` on changes the net by $0.00 for both accounts
  today.** It does not raise it and does not lower it. The net stays the
  allowlisted wstETH/WETH 0.01% net: **$40,167.72** for
  `0x19647b0e6f6e3776378dac18047148d324472e02` and **$64,996.87** for
  `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f`.
- **The separate wstETH/WETH 0.05% pool is worse today.** It is not part of
  `WEETH_DEEPER_POOL` and is not allowed on chain. At the same repay its net
  is -$645,350.17 and -$1,176,544.81. Re-sized to its own depth ceiling its
  net is $4,752.65 for both accounts, which is $35,415.06 and $60,244.22
  below the allowlisted net.
- **The owner transaction for `WEETH_DEEPER_POOL` would gain $0.00 on these
  two accounts.** It needs the owner key for
  `setPathAllowed(weETH → WETH 0.05%, true)`, sends 0 wei, uses 47,090 gas
  and costs $0.005902 at the pinned max fee. The owner balance covers it.
  It can help weETH accounts only, not these wstETH accounts.

## What was read, n, window, source and time

Every input used below, with its sample size `n`, its window, its source and
its read time in California time (PST = UTC−8) and UTC. Head block
26,667,058 was stamped 2026-12-19 13:19:23 PST (21:19:23 UTC), hash
`0x786c40d4345b980357fa0c1c896bca1f3b443b5bd510ced44abf8db8982c8622`.
The probe started at 13:19:34.338 PST and finished at 13:19:48.159 PST
(21:19:34.338 to 21:19:48.159 UTC).

| Read | n | Window | Source | Block | Time (California) | Time (UTC) |
| --- | --- | --- | --- | --- | --- | --- |
| 95-account watch (`watchlist.json`, 95 borrowers) | 95 checked, 95 read, 0 failed, 23 at or under 1.02, 0 at or below 1.00 | one block | `https://ethereum-rpc.publicnode.com` | 26,667,058 | 2026-12-19 13:19:34 to 13:19:48 PST | 2026-12-19 21:19:34 to 21:19:48 UTC |
| Target account health, debt and collateral mix (both targets, wstETH, weETH, cbETH and WETH reserves) | 2 accounts, 8 reserve reads, 0 failed | block 26,667,058 | pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` and data provider `0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD` via `https://ethereum-rpc.publicnode.com` | 26,667,058 | 2026-12-19 13:19:34 to 13:19:48 PST | 2026-12-19 21:19:34 to 21:19:48 UTC |
| Gas price (spot `eth_gasPrice`) and tip (`eth_maxPriorityFeePerGas`) | 1 each | head read | `https://ethereum-rpc.publicnode.com` | 26,667,058 | 2026-12-19 13:19:34 PST | 2026-12-19 21:19:34 UTC |
| Base fee sample (`eth_feeHistory`, 20 blocks) | 21 base-fee entries | blocks 26,667,039 to 26,667,059 (about 4 minutes; latest advanced one block during the probe) | `https://ethereum-rpc.publicnode.com` | 26,667,039 to 26,667,059 | 2026-12-19 13:19:34 PST | 2026-12-19 21:19:34 UTC |
| ETH/USD and collateral prices (Aave oracle) | 4 prices (WETH, wstETH, weETH, cbETH) | head block | oracle `0x54586bE62E3c3580375aE3723C145253060Ca0C2` via `https://ethereum-rpc.publicnode.com` | 26,667,058 | 2026-12-19 13:19:34 PST | 2026-12-19 21:19:34 UTC |
| Reserve config and collateral bonus (wstETH, weETH, cbETH) | 3 reserves | head block | data provider `0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD` via `https://ethereum-rpc.publicnode.com` | 26,667,058 | 2026-12-19 13:19:34 PST | 2026-12-19 21:19:34 UTC |
| Balancer flash fee and Vault WETH capacity | 1 each | head block | Vault `0xBA12222222228d8Ba445958a75a0704d566BF2C8`, collector `0xce88686553686DA562CE7Cea497CE749DA109f9F`, WETH `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` | 26,667,058 | 2026-12-19 13:19:34 PST | 2026-12-19 21:19:34 UTC |
| Contract state (`paused`, `minProfitBps`, `owner`, `operator`, `swapTargetAllowed`) and mainnet path allowlist (9 paths) | 5 state reads, 9 path reads | head block | contract `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` via `https://ethereum-rpc.publicnode.com` | 26,667,058 | 2026-12-19 13:19:34 PST | 2026-12-19 21:19:34 UTC |
| wstETH/WETH pools at all three fee tiers and weETH/WETH pools at 0.01% and 0.05% (`getPool`, both token balances, `liquidity`, `slot0`, `fee()`) | 5 pools, 25 state reads, 0 failed | head block | Uniswap V3 factory `0x1F98431c8aD98523631AE4a59f267346ea31F984` and pool contracts via `https://ethereum-rpc.publicnode.com` | 26,667,058 | 2026-12-19 13:19:34 to 13:19:48 PST | 2026-12-19 21:19:34 to 21:19:48 UTC |
| Fresh round-trip swap quotes (Uniswap V3 QuoterV2 `0x61fFE014bA17989E743c5F6cB21bF9697530B21e`, wstETH to WETH to wstETH): wstETH 0.01% at 0.01%-sized repay, wstETH 0.05% at the same repay, wstETH 0.05% at 0.05%-sized repay | 2 accounts, 3 quote sets each (6 round trips, 12 quote calls per host), 0 failed | block 26,667,058 | QuoterV2 via `https://ethereum-rpc.publicnode.com` | 26,667,058 | 2026-12-19 13:19:34 to 13:19:48 PST | 2026-12-19 21:19:34 to 21:19:48 UTC |
| Quotes through the weETH/WETH 0.05% pool behind `WEETH_DEEPER_POOL` | 0 applicable, 2 accounts hold 0 weETH | block 26,667,058 | Aave data provider via `https://ethereum-rpc.publicnode.com` | 26,667,058 | 2026-12-19 13:19:34 to 13:19:48 PST | 2026-12-19 21:19:34 to 21:19:48 UTC |
| Owner transaction gas estimate and static calls for `setPathAllowed` of the weETH 500 and wstETH 500 paths | 2 paths, `eth_estimateGas` on both hosts, 6 `eth_call` checks from owner, operator and random address | block 26,667,058 | `https://ethereum-rpc.publicnode.com` and `https://eth.drpc.org` | 26,667,058 | 2026-12-19 13:19:34 to 13:19:48 PST | 2026-12-19 21:19:34 to 21:19:48 UTC |
| Owner and operator ETH balances and nonces | 2 accounts | block 26,667,058 | both hosts | 26,667,058 | 2026-12-19 13:19:34 to 13:19:48 PST | 2026-12-19 21:19:34 to 21:19:48 UTC |
| Second-provider cross-check: 4 prices, 3 reserve configs, 4 pools, 9 paths, contract state, Vault WETH, target reserves, all 6 quote sets, owner and operator balances, `estimateFeesPerGas` | 0 mismatches; target fallback matches on both accounts; all 6 quote sets exact on both hosts | block 26,667,058 | `https://eth.drpc.org` | 26,667,058 | 2026-12-19 13:19:34 to 13:19:48 PST | 2026-12-19 21:19:34 to 21:19:48 UTC |
| Independent node check of 3 pools (wstETH 0.01%, wstETH 0.05%, weETH 0.05%) raw values and owner transaction calls | 3 pools x 5 raw values x 2 hosts, 0 host mismatches, 0 mismatches against the probe; static owner calls 0x, operator and random revert `0x30cd7471`; `eth_estimateGas` 47,090 on both hosts | block 26,667,058 | `https://ethereum-rpc.publicnode.com` and `https://eth.drpc.org` | 26,667,058 | 2026-12-19 13:21:07 to 13:21:08 PST | 2026-12-19 21:21:07 to 21:21:08 UTC |
| Gas used by one mainnet repay | 1 simulated repay | one call at block 26,654,592 | `https://cloudflare-eth.com`, recorded in `m100_mainnet_result.json` (`gas_price.gas_units` 1,169,527) | 26,654,592 | 2026-12-17 19:37:14 PST | 2026-12-18 03:37:14 UTC |

The second provider `https://eth.drpc.org` allows batches of up to 3 calls on
its free plan, so its calls were sent in chunks of 3. Every read succeeded:
0 watch failures, 0 reserve detail failures, 0 quote failures and 0
cross-check mismatches. No value below is a zero for a failed read.

## The two accounts

Both targets hold only wstETH as collateral and owe only WETH. Both have a
weETH aToken balance of **0 wei** and a cbETH aToken balance of **0 wei**,
read from the data provider on both hosts at block 26,667,058. wstETH
liquidity rate is 0.0000%. Source
`https://ethereum-rpc.publicnode.com`, read 2026-12-19 13:19:34 to 13:19:48
PST (21:19:34 to 21:19:48 UTC); the second provider returns identical health,
collateral and debt raw values for both accounts (0 mismatches).

| Account | Health | Health raw | WETH debt (USD) | WETH debt (units) | wstETH collateral (USD) | wstETH collateral (units) | weETH collateral (wei) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | 1.000674 | 1000674113412554706 | $1,713,273.52 | 1,098.3526561726562 | $1,804,661.54 | 923.6983059021504 | 0 |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | 1.000682 | 1000682285597389232 | $2,772,485.16 | 1,777.3965474065876 | $2,920,396.61 | 1,494.7763620412456 | 0 |

The 95-account watch at block 26,667,058 read all 95 accounts with 0
failures: 23 at or under health 1.02 and **0 at or below health 1.00**. The
nearest five at this block are:

| Rank | Account | Health | Debt (USD) |
| ---: | --- | ---: | ---: |
| 1 | `0x19647b0e6f6e3776378dac18047148d324472e02` | 1.000674 | $1,713,273.52 |
| 2 | `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | 1.000682 | $2,772,485.16 |
| 3 | `0xe83f596297dc4ebbd97e7e17843716103cddbdf6` | 1.000784 | $3,466,015.72 |
| 4 | `0x47f6604c7e2a5ae066b9272dfd693dac5ca65292` | 1.000785 | $1,756,197.96 |
| 5 | `0x6ddb8eac7ad4f906d6de85a2faa9018eeeb9cadc` | 1.000825 | $1,561,544.76 |

## The pools read

All five pools were read at block 26,667,058, source
`https://ethereum-rpc.publicnode.com`, read 2026-12-19 13:19:34 to 13:19:48
PST (21:19:34 to 21:19:48 UTC). The second provider
`https://eth.drpc.org` returned the same raw balances, `liquidity`,
`sqrtPriceX96`, `tick` and `fee()` for the wstETH 0.01%, wstETH 0.05%,
weETH 0.01% and weETH 0.05% pools (0 mismatches). The independent re-read at
13:21:07 PST also matched all three pools it checked (wstETH 0.01%, wstETH
0.05%, weETH 0.05%) raw value for raw value on both hosts.

| Pair | Fee tier | Pool | On-chain `fee()` | Allowed | WETH side (USD) | Collateral side (USD) | Collateral units | Tick | Liquidity | Depth ceiling (50% of WETH side) |
| --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| wstETH/WETH | 0.01% | `0x109830a1AAaD605BbF02a9dFA7B0B92EC2FB7dAa` | 100 | true | $4,450,786.69 | $8,223,190.21 | 4,208.959250062098 | 2242 | 111,678,024,828,620,768,289,929,612 | $2,225,393.34 |
| wstETH/WETH | 0.05% | `0xD340B57AAcDD10F96FC1CF10e15921936F41E29c` | 500 | false | $213,992.50 | $237,594.35 | 121.61033735868155 | 2245 | 33,628,438,418,788,650,770,155 | $106,996.25 |
| wstETH/WETH | 0.30% | `0xC12aF0C4AA39D3061c56cD3CB19f5e62dEeaeBdE` | 3000 | false | $193.08 | $2.20 | 0.001125364598109717 | 2159 | 17,749,789,600,432,264,882 | $96.54 |
| weETH/WETH | 0.01% | `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93` | 100 | true | $2,469,597.47 | $728,160.13 | 420.17274256889965 | -1043 | 519,117,980,724,812,657,131,062 | $1,234,798.74 |
| weETH/WETH | 0.05% | `0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3` | 500 | false | $5,853,032.52 | $1,711,489.99 | 987.5869546425347 | -1042 | 1,151,854,451,583,096,908,412,940 | $2,926,516.26 |

The wstETH/WETH 0.01% pool holds 2,853.3292142207197 WETH and
4,208.959250062098 wstETH, with `sqrtPriceX96`
88627144571751018401498330189. The wstETH/WETH 0.05% pool holds
137.1872213278434 WETH and 121.61033735868155 wstETH, with `sqrtPriceX96`
88642144437382813310215267401. The weETH/WETH 0.05% pool, the one behind
`WEETH_DEEPER_POOL`, holds 3,752.2869182900736 WETH and 987.5869546425347
weETH, with `sqrtPriceX96` 75206424618884059367749868044. The wstETH/WETH
0.30% pool holds $193.08 of WETH and is not relevant.

Balancer Vault capacity: 1,240.874616810720008751 WETH = $1,935,587.45 at
$1,559.8574 per WETH; the second provider returned the same raw balance.
Flash fee 0 bps. Collector
`0xce88686553686DA562CE7Cea497CE749DA109f9F`.

## Contract and allowlist

At block 26,667,058, source `https://ethereum-rpc.publicnode.com`, read
2026-12-19 13:19:34 to 13:19:48 PST (21:19:34 to 21:19:48 UTC); the second
provider agrees on all values:

- `paused` false, `minProfitBps` 10, `owner()`
  `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, `operator()`
  `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`,
  `swapTargetAllowed(SwapRouter02 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45)`
  true.
- wstETH to WETH `allowedPath`: 0.01% true, 0.05% false, 0.30% false.
- weETH to WETH `allowedPath`: 0.01% true, 0.05% false, 0.30% false.
- cbETH to WETH `allowedPath`: 0.01% true, 0.05% true, 0.30% false.
- The weETH 0.05% path is the packed 43 bytes
  `0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee0001f4c02aaa39b223fe8d0a0e5c4f27ead9083c756cc2`,
  with `keccak256(path)` =
  `0x5296d07cd11429d2b68bb34ec385f534f0ec32268b828a10fb28a208aba50a9e`.
- The wstETH 0.05% path is the packed 43 bytes
  `0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca00001f4c02aaa39b223fe8d0a0e5c4f27ead9083c756cc2`,
  with `keccak256(path)` =
  `0x91395e1923345d5d7b93fee5e25ce101a3d32368a18321f88e5dc73ca03b637e`.
- Owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` holds
  0.000182879385719561 ETH, nonce 19. Operator
  `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` holds 0.00688166998509984 ETH,
  nonce 2. Both hosts return the same raw wei balances.

## Method and values

- **Sizing:** for each account the first-call repay is the smallest of Aave's
  50% close factor above health 0.95, the $5,000,000 policy per-trade cap,
  the keeper's depth ceiling (50% of the WETH side of the pool used, never
  below the $10,000 ticket while the pool holds it; `DEPTH_SHARE_BPS` default
  5,000 in `src/config.ts`, `sizeTrade` and `exitDepthUsd` in
  `src/market.ts`), the Balancer Vault WETH capacity, and the seized
  collateral fitting the position at a 5% bonus. For the allowlisted
  wstETH/WETH 0.01% pool the limits for `0x1964...72e02` are $856,636.76
  (50% close factor), $5,000,000, $2,225,393.34 (depth ceiling),
  $1,935,587.45 (Vault) and $1,718,725.27 (collateral at 5% bonus). For
  `0x08fc...54e8f` they are $1,386,242.58 (50% close factor), $5,000,000,
  $2,225,393.34, $1,935,587.45 and $2,781,330.11. The 50% close factor binds
  for both.
- **wstETH 0.05% comparison:** **same size** keeps the 0.01%-sized repay so
  only the swap fee and price impact change; **re-sized** lets the 0.05%
  pool's depth ceiling set the first call. Re-sized, the 0.05% depth ceiling
  of $106,996.25 binds for both accounts, far below the 50% close factor.
- **The weETH/WETH 0.05% pool behind `WEETH_DEEPER_POOL`:** not applicable to
  either target. Both accounts hold 0 weETH collateral and only wstETH
  collateral. The keeper's selector applies only when the allowlisted pair
  label is `weETH → WETH, 0.01%` (`src/flash.ts:354` and
  `src/market.ts:1581-1591`). An offline check in this run with
  `WEETH_DEEPER_POOL` on and all paths allowed returned
  `wstETH → WETH, 0.01%` for both target accounts and `weETH → WETH, 0.05%`
  for a weETH test account. No wstETH quote was sent through the weETH pool,
  because there is no such allowed route and no weETH collateral to sell.
- **Swap fee:** one fresh `quoteExactInputSingle` from wstETH to WETH, then
  one from WETH back to wstETH with the first output, at block 26,667,058
  and the given fee tier (100 or 500). Loss bps is
  `(wstETH in - wstETH back) / wstETH in x 10,000`; the one-way swap fee is
  half that, as in [swap-fee-2026-12-19.md](swap-fee-2026-12-19.md). Where
  the reverse leg is capped by the pool's wstETH inventory (same-size 0.05%
  quotes), the round-trip loss is a pool inventory cap, not a fee, and the
  swap fee is the forward QuoterV2 quote measured against the pool `slot0`
  mid price: fee plus price impact, with no oracle basis. The re-sized 0.05%
  round trips are not capped, and the forward-versus-mid cross-check is
  shown beside the round-trip value.
- **Fresh quotes, both providers, same block:**
  - `0x1964...72e02`, 0.01%: 460.384178918757299925 wstETH in,
    576.035572332239751503 WETH out, 460.287862111820207424 wstETH back.
    Round-trip loss 2.09209636 bps; one-way swap fee **1.04604818 bps**;
    forward versus mid 1.04610531 bps (agree 0.00005713 bps).
  - `0x08fc...54e8f`, 0.01%: 745.011400019945085660 wstETH in,
    932.160279339459975427 WETH out, 744.851290002621480472 wstETH back.
    Round-trip loss 2.14909486 bps; one-way swap fee **1.07454743 bps**;
    forward versus mid 1.07460917 bps (agree 0.00006174 bps).
  - `0x1964...72e02`, 0.05% same size: 460.384178918757299925 wstETH in,
    137.018251379202414850 WETH out, 108.995719425965259809 wstETH back.
    Reverse capped against the pool's 121.6103 wstETH inventory; forward
    versus mid **7,622.41151048 bps** (round-trip loss 7,632.50510297 bps is
    a pool inventory cap, not a fee).
  - `0x08fc...54e8f`, 0.05% same size: 745.011400019945085660 wstETH in,
    137.018251379202414850 WETH out, 108.995719425965259809 wstETH back.
    Reverse capped; forward versus mid **8,530.75520116 bps** (round-trip
    loss 8,536.99259604 bps is a pool inventory cap, not a fee).
  - Both accounts, 0.05% re-sized: 57.5032307649254 wstETH in,
    71.80182789687788 WETH out, 57.22064408266249 wstETH back. Round-trip
    loss 49.14274876 bps; one-way swap fee **24.57137438 bps**; forward
    versus mid 24.79305870 bps (agree 0.22168432 bps).
  - `https://eth.drpc.org` returned the identical amount in, WETH out and
    wstETH back for all 6 quote sets at block 26,667,058 (0 mismatches).
- **Network fee:** spot gas price 0.066955701 gwei (wei 66,955,701, n=1 at
  the head read). The 20-block base fee sample (21 entries, blocks
  26,667,039 to 26,667,059) has median 0.050814956 gwei, min 0.042305692
  gwei, max 0.071121174 gwei. `estimateFeesPerGas` gives max fee
  0.080346464 gwei and tip 0.000001885 gwei on both hosts. Spot gas is used
  for the liquidation net, as in m173, m180 and m186. ETH/USD $1,559.8574
  (Aave oracle, n=1; both hosts agree). Gas cost of one repay = 1,169,527
  gas x 0.066955701 gwei x $1,559.8574 = **$0.122147**. **Floor:** gas +
  $0.01 = **$0.132147**.

- **Other values:** wstETH $1,953.73481197, weETH $1,733.00182482, cbETH
  $1,789.13759114 (n=1 each at the same block; both hosts agree on all four
  oracle prices). Live liquidation bonus wstETH 6.00% (reserve read:
  liquidation threshold 82%, bonus 10,600 bps); weETH 7.00%, cbETH 7.50%.
  The 5% bonus asked for is applied to the debt repaid. Slippage reserve
  30 bps (`SLIPPAGE_BPS` default 30 in `src/config.ts`). Contract floor
  `minProfitBps` 10. Flash fee 0 bps.
- **Net formula:** net = 5% bonus - swap fee - 30 bps slippage - network fee
  - flash fee (0). Bonus USD = repay x 500 / 10,000; slippage USD = repay x
  30 / 10,000; swap fee USD = seized collateral USD x one-way fee bps /
  10,000, where seized collateral USD = repay x 1.05.

## Net per account and per pool

All values at block 26,667,058, source
`https://ethereum-rpc.publicnode.com`, read 2026-12-19 13:19:34 to 13:19:48
PST (21:19:34 to 21:19:48 UTC). Gas is $0.122147 and the floor is $0.132147
for every row. `weETH 0.05% (flag)` is the pool behind `WEETH_DEEPER_POOL`;
`wstETH 0.05%` is the separate same-pair pool that the flag does not touch.
`Re-sized` means the 0.05%-pool depth ceiling sets the first call.

| Account | Pool | Fee tier | Allowed | Repay (USD) | Binds | Swap fee (bps) | Method | Bonus at 5% (USD) | Swap fee (USD) | Slippage 30 bps (USD) | Gas (USD) | Net after all fees (USD) | Floor (USD) | Above floor (USD) | Clears floor |
| --- | --- | ---: | --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | `0x109830a1AAaD605BbF02a9dFA7B0B92EC2FB7dAa` | 0.01% | yes | $856,636.76 | 50% close factor | 1.04604818 | round-trip halved | $42,831.84 | $94.09 | $2,569.91 | $0.122147 | **$40,167.72** | $0.132147 | **+$40,167.58** | yes |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | `0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3` | 0.05% | false | N/A | not applicable: 0 weETH collateral | N/A | no route for wstETH through weETH/WETH pool | N/A | N/A | N/A | N/A | **N/A** | N/A | N/A | N/A |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | `0xD340B57AAcDD10F96FC1CF10e15921936F41E29c` | 0.05% | false | $856,636.76 | same repay as 0.01% | 7622.41151048 | forward vs mid (reverse capped) | $42,831.84 | $685,611.98 | $2,569.91 | $0.122147 | **-$645,350.17** | $0.132147 | **-$645,350.31** | no |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | `0xD340B57AAcDD10F96FC1CF10e15921936F41E29c` | 0.05% | false | $106,996.25 | wstETH 0.05% depth ceiling | 24.57137438 | round-trip halved | $5,349.81 | $276.05 | $320.99 | $0.122147 | **$4,752.65** | $0.132147 | **+$4,752.52** | yes |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | `0x109830a1AAaD605BbF02a9dFA7B0B92EC2FB7dAa` | 0.01% | yes | $1,386,242.58 | 50% close factor | 1.07454743 | round-trip halved | $69,312.13 | $156.41 | $4,158.73 | $0.122147 | **$64,996.87** | $0.132147 | **+$64,996.74** | yes |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | `0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3` | 0.05% | false | N/A | not applicable: 0 weETH collateral | N/A | no route for wstETH through weETH/WETH pool | N/A | N/A | N/A | N/A | **N/A** | N/A | N/A | N/A |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | `0xD340B57AAcDD10F96FC1CF10e15921936F41E29c` | 0.05% | false | $1,386,242.58 | same repay as 0.01% | 8530.75520116 | forward vs mid (reverse capped) | $69,312.13 | $1,241,698.09 | $4,158.73 | $0.122147 | **-$1,176,544.81** | $0.132147 | **-$1,176,544.94** | no |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | `0xD340B57AAcDD10F96FC1CF10e15921936F41E29c` | 0.05% | false | $106,996.25 | wstETH 0.05% depth ceiling | 24.57137438 | round-trip halved | $5,349.81 | $276.05 | $320.99 | $0.122147 | **$4,752.65** | $0.132147 | **+$4,752.52** | yes |

The allowlisted wstETH/WETH 0.01% net is 303,962.4 times the floor for
`0x1964...72e02` and 491,852.9 times the floor for `0x08fc...54e8f`. Both
are send candidates on net after all fees, but neither is liquidatable at
this block because health is above 1.00 for both.

For the separate wstETH/WETH 0.05% pool, same-size net is $685,517.89 below
the allowlisted net for `0x1964...72e02` and $1,241,541.68 below it for
`0x08fc...54e8f`; the same-size sale is far above the pool's $213,992.50
WETH side. Re-sized net is $35,415.06 and $60,244.22 below the allowlisted
net. Allowing or wiring that pool would lower the net today.

## Turning `WEETH_DEEPER_POOL` on

**Plain answer: turning the flag on neither raises nor lowers the net for
either account today. The change is $0.00 for both.**

- `0x19647b0e6f6e3776378dac18047148d324472e02`: net stays **$40,167.72**
  (change $0.00).
- `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f`: net stays **$64,996.87**
  (change $0.00).

Why: the flag adds only the `weETH → WETH, 0.05%` path
(`src/flash.ts:108`, `src/flash.ts:221`, `src/config.ts:700`). The selector
runs only when the allowlisted pair label is `weETH → WETH, 0.01%`
(`src/flash.ts:354`, `src/market.ts:1581-1591`). Both targets have
`wstETH → WETH, 0.01%` as their allowlisted exit and hold 0 weETH, so the
flag never changes their route. An offline check in this run with
`WEETH_DEEPER_POOL` on and all paths allowed returned `wstETH → WETH, 0.01%`
for both targets. The flag does not add a wstETH/WETH 0.05% path.

## The owner transaction and what it would gain

### The `WEETH_DEEPER_POOL` owner transaction

`setPathAllowed` is owner-only. The exact call is:

| Field | Value |
| --- | --- |
| Chain ID | 1 (Ethereum mainnet) |
| From | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` (contract `owner()`) |
| To | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` (FlashLiquidator) |
| Nonce | 19 (read at block 26,667,058; both hosts agree) |
| Value | 0 wei |
| Gas limit | 47,090 (owner `eth_estimateGas`; both hosts agree; 0xb7f2) |
| Max fee per gas | 80,346,464 wei = 0.080346464 gwei (`estimateFeesPerGas`; both hosts agree) |
| Max priority fee per gas | 1,885 wei = 0.000001885 gwei (`estimateFeesPerGas`; both hosts agree) |
| Function | `setPathAllowed(bytes path, bool allowed)` (selector `0x24b4bc43`) |
| `path` | `0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee0001f4c02aaa39b223fe8d0a0e5c4f27ead9083c756cc2` |
| `allowed` | `true` |
| `keccak256(path)` | `0x5296d07cd11429d2b68bb34ec385f534f0ec32268b828a10fb28a208aba50a9e` |
| Calldata | `0x24b4bc4300000000000000000000000000000000000000000000000000000000000000400000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000002bcd5fe23c85820f7b72d0926fc9b05b43e359b7ee0001f4c02aaa39b223fe8d0a0e5c4f27ead9083c756cc2000000000000000000000000000000000000000000` |

Static check at pinned block 26,667,058, source
`https://ethereum-rpc.publicnode.com`, read 2026-12-19 13:21:07 to 13:21:08
PST (21:21:07 to 21:21:08 UTC): `eth_call` from the owner returns `0x`; the
same call from the operator and from
`0x0000000000000000000000000000000000000001` both revert with `0x30cd7471`,
`NotOwner()`. The owner key for `0xbdf5...407a` is required; the operator
key cannot do this job.

Gas cost:

- At the pinned max fee: 47,090 gas x 0.080346464 gwei =
  0.00000378351498976 ETH = **$0.005902** at $1,559.8574 per ETH.
- At spot gas: 47,090 gas x 0.066955701 gwei =
  0.00000315294396009 ETH = **$0.004918**.
- Owner balance: 0.000182879385719561 ETH = **$0.285266**. It covers the
  pinned max-fee cost about 48.3 times. No funding transaction is needed for
  the owner.

What it would gain: **$0.00 on `0x19647b0e6f6e3776378dac18047148d324472e02`
and $0.00 on `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f`**, because neither
account holds weETH. It can only help accounts whose collateral is weETH and
whose quoted 0.05% net beats their allowlisted 0.01% net. For context, the
prior m180 measurement at block 26,666,174, read 2026-12-19 10:22:11 to
10:23:22 PST (18:22:11 to 18:23:22 UTC), source
`https://ethereum-rpc.publicnode.com`, recorded extra net on the two nearest
weETH accounts: `0xe83f596297dc4ebbd97e7e17843716103cddbdf6` +$22,584.06
(re-sized) and `0x47f6604c7e2a5ae066b9272dfd693dac5ca65292` +$175.92
([weeth-pool-selector-2026-12-19.md](weeth-pool-selector-2026-12-19.md)).
That is a prior block and not a fresh quote for m193. Those two accounts are
again the nearest weETH accounts at block 26,667,058 (health 1.000784 and
1.000785), but they are not the two accounts priced in this task.

### The separate wstETH/WETH 0.05% pool

Allowing that pool is a different owner transaction:
`setPathAllowed` with path
`0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca00001f4c02aaa39b223fe8d0a0e5c4f27ead9083c756cc2`
and hash
`0x91395e1923345d5d7b93fee5e25ce101a3d32368a18321f88e5dc73ca03b637e`.
It has the same 47,090 gas estimate and the same $0.005902 max-fee cost.
The owner call alone would not let the keeper use it: `SWAP_PATHS` has no
`wstETH → WETH, 0.05%` entry, and `WEETH_DEEPER_POOL` only adds the weETH
path. A keeper code change would also be needed. Its measured gain today is
negative: -$35,415.06 for `0x1964...72e02` and -$60,244.22 for
`0x08fc...54e8f` per liquidation at the re-sized first call, and much worse
at the same size.

## What still blocks a real send

1. **Health is above 1.00 for both accounts.** Health is 1.000674 and
   1.000682, and 0 of the 95 tracked accounts is at or below 1.00. Neither
   account is liquidatable at this block. A send now would not be a valid
   liquidation.
2. **Phone signer key.** The last readiness run in
   [mainnet-gap-2026-12-19.md](mainnet-gap-2026-12-19.md) (block 26,664,059,
   2026-12-19 03:18:01 to 03:18:03 PST, source
   `https://ethereum-rpc.publicnode.com` via `scripts/preflight.ts`) reported
   `READINESS: FAIL 35/40 (policy a9214d25a13e)`. The keeper signer resolves
   to the old operator `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0`, while
   `operator()` at block 26,667,058 is
   `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`. Readiness was not re-run in
   m193 because preflight loads the signer secret and this task does not
   read secrets.
3. **Funding context.** Operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`
   holds 0.00688166998509984 ETH at block 26,667,058 (both hosts), which is
   $10.73 at $1,559.8574 per ETH. That is above the 0.005 ETH finish floor
   in [READINESS.md](../READINESS.md), but it is 0.11811833001490016 ETH
   short of the 0.125 ETH worst-case one-send cost named in READINESS.md.
   The owner transaction above is paid by the owner, whose balance covers
   its $0.005902 cost.

No transaction was sent. No key was read or printed. No database row was
written. No money path, flag or code changed.
