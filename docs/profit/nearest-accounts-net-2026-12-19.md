# Nearest accounts net after all fees at block 26,666,546 - 19 December 2026

[← docs map](../INDEX.md)

Read-only re-measurement (m186) of the best net after all fees for the two
nearest accounts, `0x19647b0e6f6e3776378dac18047148d324472e02` and
`0x08fc17a6a79c74cc6b59868fc503f4f228454e8f`, with a fresh Uniswap V3
QuoterV2 round-trip quote taken in this run at one pinned mainnet block. Both
accounts hold wstETH collateral and owe WETH, so the allowlisted wstETH/WETH
0.01% pool is their exit. No key was read for signing, no transaction was
sent, no database row was written, and no money path, swap path, keeper code or
test was changed.

**Correction, 2026-12-19 (m191).** The one-way swap fee was printed as half of
  the round-trip loss cut to two decimals (1.0450 and 1.0700 bps). It is now
  the full-precision value measured from the same quote amounts at the same
  block, 1.0460475 and 1.0745465 bps, as verified in
  [docs/audit/m188-nearest-net-verify-2026-12-19.md](../audit/m188-nearest-net-verify-2026-12-19.md).
  The net after all fees is corrected from $39,829.23 to $39,829.14 for
  `0x1964...72e02` and from $64,449.64 to $64,448.98 for `0x08fc...54e8f`. The
  block, host, n and read times are unchanged.

## What was read, n, window, source and time

Every input used below, with its sample size `n`, its window, its source and
its read time in California time (PST = UTC−8) and UTC. Head block 26,666,546
was stamped 2026-12-19 11:36:23 PST (19:36:23 UTC), hash
`0x57f7fb006c44bf1c8f4a36f5f63025185ccccf7def008b71a62a2120ada94f66`. The
probe started at 11:36:25.113 PST and finished at 11:36:32.128 PST
(19:36:25.113 to 19:36:32.128 UTC).

| Read | n | Window | Source | Block | Time (California) | Time (UTC) |
| --- | --- | --- | --- | --- | --- | --- |
| 95-account watch (`watchlist.json`, 95 borrowers) | 95 checked, 95 read, 0 failed, 23 at or under 1.02, 0 at or below 1.00 | one block | `https://ethereum-rpc.publicnode.com` | 26,666,546 | 2026-12-19 11:36:25 to 11:36:32 PST | 2026-12-19 19:36:25 to 19:36:32 UTC |
| Target account health, debt and collateral mix (both targets, 3 collateral reserves and WETH debt each) | 2 accounts, 8 reserve reads, 0 failed | block 26,666,546 | pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` and data provider `0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD` via `https://ethereum-rpc.publicnode.com` | 26,666,546 | 2026-12-19 11:36:25 to 11:36:32 PST | 2026-12-19 19:36:25 to 19:36:32 UTC |
| Gas price (spot `eth_gasPrice`) and tip (`eth_maxPriorityFeePerGas`) | 1 each | head block | `https://ethereum-rpc.publicnode.com` | 26,666,546 | 2026-12-19 11:36:25 PST | 2026-12-19 19:36:25 UTC |
| Base fee sample (`eth_feeHistory`, 20 blocks) | 21 base-fee entries | blocks 26,666,527 to 26,666,546 (about 4 minutes) | `https://ethereum-rpc.publicnode.com` | 26,666,527 to 26,666,546 | 2026-12-19 11:36:25 PST | 2026-12-19 19:36:25 UTC |
| ETH/USD and collateral prices (Aave oracle) | 4 prices (WETH, wstETH, weETH, cbETH) | head block | oracle `0x54586bE62E3c3580375aE3723C145253060Ca0C2` via `https://ethereum-rpc.publicnode.com` | 26,666,546 | 2026-12-19 11:36:25 PST | 2026-12-19 19:36:25 UTC |
| Reserve config and collateral bonus (wstETH, weETH, cbETH) | 3 reserves | head block | data provider `0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD` via `https://ethereum-rpc.publicnode.com` | 26,666,546 | 2026-12-19 11:36:25 PST | 2026-12-19 19:36:25 UTC |
| Balancer flash fee and Vault WETH capacity | 1 each | head block | Vault `0xBA12222222228d8Ba445958a75a0704d566BF2C8`, collector `0xce88686553686DA562CE7Cea497CE749DA109f9F`, WETH `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` | 26,666,546 | 2026-12-19 11:36:25 PST | 2026-12-19 19:36:25 UTC |
| Contract state (`paused`, `minProfitBps`, `owner`, `operator`, `swapTargetAllowed`) and mainnet path allowlist (9 paths) | 5 state reads, 9 path reads | head block | contract `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` via `https://ethereum-rpc.publicnode.com` | 26,666,546 | 2026-12-19 11:36:25 PST | 2026-12-19 19:36:25 UTC |
| wstETH/WETH pools at all three fee tiers (`getPool`, WETH balance, wstETH balance, `liquidity`, `slot0`, `fee()`) | 3 pools, 15 reads | head block | Uniswap V3 factory `0x1F98431c8aD98523631AE4a59f267346ea31F984` and pool contracts via `https://ethereum-rpc.publicnode.com` | 26,666,546 | 2026-12-19 11:36:25 PST | 2026-12-19 19:36:25 UTC |
| Fresh round-trip swap quotes (Uniswap V3 QuoterV2 `0x61fFE014bA17989E743c5F6cB21bF9697530B21e`, wstETH → WETH → wstETH, fee 100) | 2 accounts, 1 round trip each (4 quote calls), 0 failed | block 26,666,546 | QuoterV2 via `https://ethereum-rpc.publicnode.com` | 26,666,546 | 2026-12-19 11:36:25 to 11:36:32 PST | 2026-12-19 19:36:25 to 19:36:32 UTC |
| Owner and operator ETH balances and nonces | 2 accounts | block 26,666,546 | `https://ethereum-rpc.publicnode.com` | 26,666,546 | 2026-12-19 11:36:25 PST | 2026-12-19 19:36:25 UTC |
| Second-provider cross-check: 4 oracle prices, 5 contract state values, 9 path allowlist reads, target account data and wstETH/WETH reserve data, 2 round-trip quotes (4 calls), Vault WETH balance, owner and operator balances, `estimateFeesPerGas` | 0 mismatches | block 26,666,546 | `https://eth.drpc.org` | 26,666,546 | 2026-12-19 11:36:25 to 11:36:32 PST | 2026-12-19 19:36:25 to 19:36:32 UTC |
| Second-provider pool state re-read of the wstETH/WETH 0.01% pool (raw WETH wei, wstETH wei, `liquidity`, `sqrtPriceX96`, `tick`, `fee()`) | 6 values, 0 mismatches | block 26,666,546 | both hosts, read side by side | 26,666,546 | 2026-12-19 11:37:45 PST | 2026-12-19 19:37:45 UTC |
| Gas used by one mainnet repay | 1 simulated repay | one call at block 26,654,592 | `https://cloudflare-eth.com`, recorded in `m100_mainnet_result.json` (`gas_price.gas_units` 1,169,527) | 26,654,592 | 2026-12-17 19:37:14 PST | 2026-12-18 03:37:14 UTC |

The second provider `https://eth.drpc.org` allows batches of up to 3 calls on
its free plan, so its cross-check calls were sent in chunks of 3. Every read
succeeded: 0 watch failures, 0 reserve detail failures, 0 quote failures and 0
cross-check mismatches. No value below is a zero for a failed read.

The watch at block 26,666,546 read all 95 accounts with 0 failures: 23 at or
under health 1.02 and **0 at or below health 1.00**. The two nearest overall at
this block are the two targets of this task:

| Rank | Account | Health | Raw health factor | Debt (USD) |
| ---: | --- | ---: | ---: | ---: |
| 1 | `0x19647b0e6f6e3776378dac18047148d324472e02` | 1.000677 | 1000677974132345966 | $1,698,830.55 |
| 2 | `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | 1.000686 | 1000686146348705875 | $2,749,113.00 |
| 3 | `0xe83f596297dc4ebbd97e7e17843716103cddbdf6` | 1.000766 | | $3,436,797.07 |

## The two accounts

Both targets hold only wstETH as collateral and owe only WETH, at a variable
rate, with 0.0000% liquidity rate on wstETH. Source
`https://ethereum-rpc.publicnode.com`, block 26,666,546, read 2026-12-19
11:36:25 to 11:36:32 PST (19:36:25 to 19:36:32 UTC). The second provider
`https://eth.drpc.org` returned the same health factor, collateral base, debt
base, wstETH balance and WETH variable debt for both accounts at the same
block (0 mismatches).

| Account | Health | Health raw | WETH debt (USD) | WETH debt (units) | wstETH collateral (USD) | wstETH collateral (units) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | 1.000677 | 1000677974132345966 | $1,698,830.55 | 1,098.3484186143598 | $1,789,455.07 | 923.6983059021504 |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | 1.000686 | 1000686146348705875 | $2,749,113.00 | 1,777.389690026635 | $2,895,788.73 | 1,494.7763620412456 |

## The wstETH/WETH pools read

All three wstETH/WETH fee-tier pools read at block 26,666,546, source
`https://ethereum-rpc.publicnode.com`, read 2026-12-19 11:36:25 PST
(19:36:25 UTC). Only the 0.01% pool is allowed by the contract; the 0.05% and
0.30% pools are not allowed on both providers and were not used for any net.

| Pair | Fee tier | Pool | On-chain `fee()` | Allowed | WETH side (USD) | wstETH side (USD) | wstETH units | Tick | Liquidity | Depth ceiling (50% of WETH side) |
| --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| wstETH/WETH | 0.01% | `0x109830a1AAaD605BbF02a9dFA7B0B92EC2FB7dAa` | 100 | true | $3,855,031.27 | $8,712,620.27 | 4,497.364985582423 | 2242 | 111,678,024,828,620,768,289,929,612 | $1,927,515.63 |
| wstETH/WETH | 0.05% | `0xD340B57AAcDD10F96FC1CF10e15921936F41E29c` | 500 | false | $212,189.36 | $235,592.33 | 121.61033735868155 | 2245 | 33,628,438,418,788,650,770,155 | not used |
| wstETH/WETH | 0.30% | `0xC12aF0C4AA39D3061c56cD3CB19f5e62dEeaeBdE` | 3000 | false | $191.45 | $2.18 | 0.001125364598109717 | 2159 | 17,749,789,600,432,264,882 | not used |

The 0.01% pool holds 2,492.401307551499927088 WETH and
4,497.364985582423034782 wstETH, with `sqrtPriceX96`
88626888542923334482858655228. A side-by-side re-read of that pool from
`https://ethereum-rpc.publicnode.com` and `https://eth.drpc.org` at block
26,666,546 on 2026-12-19 11:37:45 PST (19:37:45 UTC) returned identical raw
values for the WETH balance, wstETH balance, `liquidity`, `sqrtPriceX96`,
`tick` and `fee()` (0 mismatches).

Balancer Vault capacity: 1,241.603492194502780479 WETH = $1,920,405.14 at
$1,546.71370735 per WETH; the second provider returned the same raw balance.
Flash fee 0 bps.

Contract and allowlist at block 26,666,546, source
`https://ethereum-rpc.publicnode.com`, read 2026-12-19 11:36:25 PST
(19:36:25 UTC); the second provider agrees on all values:

- `paused` false, `minProfitBps` 10, `owner()`
  `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, `operator()`
  `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`,
  `swapTargetAllowed(SwapRouter02 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45)`
  true.
- wstETH→WETH 0.01% `allowedPath` true; 0.05% false; 0.30% false (both
  providers). weETH→WETH 0.01% true, 0.05% and 0.30% false. cbETH→WETH 0.01%
  and 0.05% true, 0.30% false.
- Owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` holds
  0.000182879385719561 ETH, nonce 19. Operator
  `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` holds 0.00688166998509984 ETH,
  nonce 2. Both hosts return the same raw wei balances.

## Method and values

- **Sizing:** for each account the first-call repay is the smallest of Aave's
  50% close factor above health 0.95, the $5,000,000 policy per-trade cap, the
  keeper's depth ceiling (50% of the WETH side of the pool used, never below
  the $10,000 ticket while the pool holds it; `DEPTH_SHARE_BPS` default 5,000
  in `src/config.ts`, `sizeTrade` and `exitDepthUsd` in `src/market.ts`), the
  Balancer Vault WETH capacity, and the seized collateral fitting the position
  at a 5% bonus. For `0x1964…72e02` the limits are $849,415.28 (50% close
  factor), $5,000,000, $1,927,515.63 (depth ceiling), $1,920,405.14 (Vault) and
  $1,704,242.93 (collateral at 5% bonus). For `0x08fc…54e8f` they are
  $1,374,556.50 (50% close factor), $5,000,000, $1,927,515.63, $1,920,405.14
  and $2,757,894.03. The 50% close factor binds for both.
- **Swap fee:** one fresh `quoteExactInputSingle` from wstETH to WETH, then
  one from WETH back to wstETH with the first output, at block 26,666,546 and
  fee tier 100. Loss bps is `(wstETH in − wstETH back) / wstETH in × 10,000`;
  the one-way swap fee is half that, as in
  [swap-fee-2026-12-19.md](swap-fee-2026-12-19.md). Both round trips are
  valid: the reverse leg is not capped, because each wstETH amount in is far
  below the 4,497.36 wstETH the pool holds. The forward-versus-mid cross-check
  uses the pool `slot0` price and agrees within 0.005 bps.
- **Fresh quotes, both providers, same block:**
  - `0x1964…72e02`: 460.382402708671861546 wstETH in, 576.030021823965754390
    WETH out, 460.286086301972485596 wstETH back. Round-trip loss 2.092095 bps;
    one-way swap fee **1.0460475 bps**; forward versus mid 1.046105 bps.
  - `0x08fc…54e8f`: 745.008525688412760246 wstETH in, 932.151297336847149170
    WETH out, 744.848416363802182348 wstETH back. Round-trip loss 2.149093 bps;
    one-way swap fee **1.0745465 bps**; forward versus mid 1.074609 bps.
  - `https://eth.drpc.org` returned the identical amount in, WETH out and
    wstETH back for both accounts at block 26,666,546 (0 mismatches).
- **Network fee:** spot gas price 0.046395445 gwei (n=1 at block 26,666,546).
  The 20-block base fee sample (21 entries, blocks 26,666,527 to 26,666,546)
  has median 0.054966475 gwei, min 0.042899918 gwei, max 0.059793950 gwei.
  `estimateFeesPerGas` gives max fee 0.05567413 gwei and tip 0.00000202 gwei
  on both hosts. Spot gas is used for the liquidation net, as in m173 and
  m180. ETH/USD $1,546.71370735 (Aave oracle, n=1; both hosts agree). Gas cost
  of one repay = 1,169,527 gas × 0.046395445 gwei × $1,546.71370735 =
  **$0.083926**. **Floor:** gas (zero line) = **$0.093926**.
- **Other values:** wstETH $1,937.27222386, weETH $1,718.36228687, cbETH
  $1,774.06193448 (n=1 each at the same block; both hosts agree on all four
  oracle prices). Live liquidation bonus wstETH 6.00% (wstETH reserve read:
  liquidation threshold 82%, bonus 10,600 bps); weETH 7.00%, cbETH 7.50%. The
  5% bonus asked for is applied to the debt repaid. Slippage reserve 30 bps
  (`SLIPPAGE_BPS` default 30 in `src/config.ts`). Contract floor
  `minProfitBps` 10. Flash fee 0 bps.
- **Net formula:** net = 5% bonus − swap fee − 30 bps slippage − network fee −
  flash fee (0). Bonus USD = repay × 500 / 10,000; slippage USD = repay × 30 /
  10,000; swap fee USD = seized collateral USD × one-way fee bps / 10,000,
  where seized collateral USD = repay × 1.05.

## Net per account against the floor

All values at block 26,666,546, source `https://ethereum-rpc.publicnode.com`,
read 2026-12-19 11:36:25 to 11:36:32 PST (19:36:25 to 19:36:32 UTC). Gas is
$0.083926 and the floor is $0.093926 for both accounts.

| Account | Health | Pool | Fee tier | 50% close factor repay (USD) | Seized collateral (USD) | One-way swap fee (bps) | Bonus at 5% (USD) | Swap fee (USD) | Slippage 30 bps (USD) | Gas (USD) | Net after all fees (USD) | Floor (USD) | Above floor (USD) | Clears floor |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | 1.000677 | `0x109830a1AAaD605BbF02a9dFA7B0B92EC2FB7dAa` | 0.01% | $849,415.28 | $891,886.04 | 1.0460475 | $42,470.76 | $93.30 | $2,548.25 | $0.083926 | **$39,829.14** | $0.093926 | **+$39,829.04** | yes |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | 1.000686 | `0x109830a1AAaD605BbF02a9dFA7B0B92EC2FB7dAa` | 0.01% | $1,374,556.50 | $1,443,284.32 | 1.0745465 | $68,727.82 | $155.09 | $4,123.67 | $0.083926 | **$64,448.98** | $0.093926 | **+$64,448.89** | yes |

Both accounts clear the floor by a wide margin: net is 424,048.9 times the
floor for `0x1964…72e02` and 686,169.1 times the floor for `0x08fc…54e8f`, so
both are send candidates on net after all fees. The net values are computed at
the 50% close-factor first call with the 5% bonus, 30 bps slippage reserve,
fresh swap quote and spot gas; they are not realized profit.

## What still blocks a real send

1. **Health is above 1.00, so neither account is liquidatable at this block.**
   Health is 1.000677 and 1.000686, and 0 of the 95 tracked accounts are at or
   below 1.00. A send now would not be a valid liquidation. With debt and all
   other prices still, a wstETH price fall of about 0.0678% brings
   `0x1964…72e02` to health 1.00 and about 0.0686% brings `0x08fc…54e8f` to
   health 1.00.
2. **Phone signer key.** The last readiness run in
   [mainnet-gap-2026-12-19.md](mainnet-gap-2026-12-19.md) (block 26,664,059,
   2026-12-19 03:18:01 to 03:18:03 PST, source
   `https://ethereum-rpc.publicnode.com` via `scripts/preflight.ts`) reported
   `READINESS: FAIL 35/40 (policy a9214d25a13e)`. The keeper signer resolves
   to the old operator `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0`, while
   `operator()` read in this run at block 26,666,546 is
   `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`. Every send from the loaded
   signer would revert. Readiness was not re-run in m186 because preflight
   loads the signer secret and this task does not read secrets; the operator
   address is re-read on chain above.
3. **Funding.** Operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` holds
   0.00688166998509984 ETH at block 26,666,546 (both hosts), which is
   $10.64 at $1,546.71370735 per ETH. That is above the 0.005 ETH finish
   floor in [READINESS.md](../READINESS.md), so owner funding is 0 wei, but it
   is 0.11811833001490016 ETH short of the 0.125 ETH worst-case one-send cost
   named in READINESS.md (2,500,000 gas at 50 gwei). At the spot gas price of
   this block the gas cost of one repay is $0.083926. The owner
   `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` holds
   0.000182879385719561 ETH.

No transaction was sent. No key was read or printed. No database row was
written. No money path changed.
