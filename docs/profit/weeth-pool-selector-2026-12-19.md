# Selector rule for the deeper weETH/WETH 0.05% pool at block 26,666,174 - 19 December 2026

[← docs map](../INDEX.md)

Read-only measurement and selector rule for the deeper weETH/WETH 0.05% pool
`0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3` against the allowlisted weETH/WETH
0.01% pool `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93` at a fresh mainnet
block. This task (m180) gives the net after all fees through both pools for
every hot account that holds weETH, states the plain condition for choosing the
0.05% pool, and adds a test that fails if the rule picks the 0.05% pool on an
account where it loses net. No key was read for signing, no transaction was
sent, no database row was written, and no money path, swap path or keeper code
was changed.

## What was read, n, window, source and time

Every input used below, with its sample size `n`, its window, its source and
its read time in California time (PST = UTC−8) and UTC. Head block 26,666,174
was stamped 2026-12-19 10:21:59 PST (18:21:59 UTC). The probe started at
10:22:11.383 PST and finished at 10:23:22.481 PST (18:22:11.383 to 18:23:22.481
UTC).

| Read | n | Window | Source | Block | Time (California) | Time (UTC) |
| --- | --- | --- | --- | --- | --- | --- |
| 95-account watch (`watchlist.json`, 95 borrowers) | 95 checked, 95 read, 0 failed, 23 at or under 1.02, 0 at or below 1.00 | one block | `https://ethereum-rpc.publicnode.com` | 26,666,174 | 2026-12-19 10:22:11 PST | 2026-12-19 18:22:11 UTC |
| Account detail (collateral and debt mix, liquidity rate) | 23 hot accounts, 4 reserves each (92 calls), 0 failed | block 26,666,174 | `https://ethereum-rpc.publicnode.com` | 26,666,174 | 2026-12-19 10:22:11 to 10:23:22 PST | 2026-12-19 18:22:11 to 18:23:22 UTC |
| Gas price (spot `eth_gasPrice`) | 1 | head block | `https://ethereum-rpc.publicnode.com` | 26,666,174 | 2026-12-19 10:22:11 PST | 2026-12-19 18:22:11 UTC |
| Base fee sample (`eth_feeHistory`, 20 blocks) | 21 base-fee entries | blocks 26,666,155 to 26,666,174 (about 4 minutes) | `https://ethereum-rpc.publicnode.com` | 26,666,155 to 26,666,174 | 2026-12-19 10:22:11 PST | 2026-12-19 18:22:11 UTC |
| ETH/USD and collateral prices (Aave oracle) | 4 prices (WETH, wstETH, weETH, cbETH) | head block | oracle `0x54586bE62E3c3580375aE3723C145253060Ca0C2` via `https://ethereum-rpc.publicnode.com` | 26,666,174 | 2026-12-19 10:22:11 PST | 2026-12-19 18:22:11 UTC |
| Reserve config and collateral bonus (wstETH, weETH, cbETH) | 3 reserves | head block | data provider `0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD` via `https://ethereum-rpc.publicnode.com` | 26,666,174 | 2026-12-19 10:22:11 PST | 2026-12-19 18:22:11 UTC |
| Balancer flash fee | 1 | head block | Vault collector `0xce88686553686DA562CE7Cea497CE749DA109f9F` via `https://ethereum-rpc.publicnode.com` | 26,666,174 | 2026-12-19 10:22:11 PST | 2026-12-19 18:22:11 UTC |
| Contract state and mainnet path allowlist (each path bytes, hash, `allowedPath`) | 1 state read, 9 path reads | head block | contract `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` via `https://ethereum-rpc.publicnode.com` | 26,666,174 | 2026-12-19 10:22:11 PST | 2026-12-19 18:22:11 UTC |
| weETH/WETH pools (0.01%, 0.05%, 0.30% fee tiers): WETH balance, weETH balance, `liquidity`, `slot0`, `fee` | 3 pools read (2 compared); 0 failed | head block | Uniswap V3 factory `0x1F98431c8aD98523631AE4a59f267346ea31F984` and pool contracts via `https://ethereum-rpc.publicnode.com` | 26,666,174 | 2026-12-19 10:22:11 PST | 2026-12-19 18:22:11 UTC |
| Round-trip swap quotes (Uniswap V3 QuoterV2 `0x61fFE014bA17989E743c5F6cB21bF9697530B21e`) | 19 hot accounts with weETH collateral, 3 quote sets each (0.01% at 0.01%-sized amount, 0.05% at same amount, 0.05% at 0.05%-sized amount): 57 round trips, 114 quote calls, 0 failed | block 26,666,174 | QuoterV2 via `https://ethereum-rpc.publicnode.com` | 26,666,174 | 2026-12-19 10:22:11 to 10:23:22 PST | 2026-12-19 18:22:11 to 18:23:22 UTC |
| Second-provider cross-check of prices, contract state, allowlist, both weETH pools, quotes and owner transaction reads | 4 prices, 5 contract values, 9 paths, 2 pools, 6 target round trips (12 calls), owner balance and nonce, gas estimate, `estimateFeesPerGas`; 0 mismatches | block 26,666,174 | `https://eth.drpc.org` | 26,666,174 | 2026-12-19 10:22:11 to 10:23:22 PST | 2026-12-19 18:22:11 to 18:23:22 UTC |
| Gas used by one mainnet repay | 1 simulated repay | one call at block 26,654,592 | `https://cloudflare-eth.com`, recorded in `m100_mainnet_result.json` (`gas_price.gas_units` 1,169,527) | 26,654,592 | 2026-12-17 19:37:14 PST | 2026-12-18 03:37:14 UTC |

The second provider `https://eth.drpc.org` allows batches of up to 3 calls on
its free plan, so its cross-check calls were sent in chunks of 3. An earlier
fallback attempt with `https://cloudflare-eth.com` returned HTTP 429 on a batch
after retries during the probe window and was not used for any value here.
Every failed read is listed as failed and not as a zero: 0 watch failures, 0
detail failures, 0 quote failures and 0 mismatches.

The watch at block 26,666,174 read all 95 accounts with 0 failures: 23 at or
under health 1.02 and **0 at or below health 1.00**.

## Nearest accounts that hold weETH

The nearest two accounts overall at this block are wstETH accounts:

- `0x19647b0e6f6e3776378dac18047148d324472e02`, health 1.000680, wstETH
  collateral $1,784,146.56 against $1,693,786.16 WETH debt, first-call repay
  $846,893.08 through wstETH 0.01%.
- `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f`, health 1.000688, wstETH
  collateral $2,887,198.22 against $2,740,949.97 WETH debt, first-call repay
  $1,370,474.98 through wstETH 0.01%.

Neither holds weETH, so the weETH/WETH 0.05% pool cannot serve them. The
selector must never choose it for them.

The nearest two accounts that hold weETH (the two target rows in bold in the
table below) are:

| Account | Health | Debt (USD) | weETH collateral (USD) | weETH units | Debt asset |
| --- | ---: | ---: | ---: | ---: | --- |
| `0xe83f596297dc4ebbd97e7e17843716103cddbdf6` | 1.000769 | $3,426,592.08 | $3,609,714.21 | 2,106.92 | WETH |
| `0x47f6604c7e2a5ae066b9272dfd693dac5ca65292` | 1.000771 | $1,736,222.37 | $1,829,011.73 | 1,067.56 | WETH |

Of the 23 hot accounts, 19 hold weETH collateral: 16 are weETH-only and 3 are
mixed (`0xaaf5…fb13`, `0x2de2…4a12`, `0xca68…487a`). Each mixed account also
holds wstETH, and its best allowed first-call exit is wstETH 0.01% (repay
$1,766,572.94 each), so the weETH pool is not its exit; its weETH quote rows in
the table below are context only, quoted at the same first-call repay sized in
weETH.

## The two weETH/WETH pools

Both pools read at block 26,666,174, source
`https://ethereum-rpc.publicnode.com`, read 2026-12-19 10:22:11 PST
(18:22:11 UTC). The second provider `https://eth.drpc.org` returned the same
WETH balance, weETH balance, `liquidity`, `sqrtPriceX96`, `slot0` tick and
`fee()` for both pools at the same block.

| Pair | Fee tier | Pool | On-chain `fee()` | Allowed | WETH side (USD) | weETH side (USD) | weETH units | Tick | Liquidity | Depth ceiling (50% of WETH side) |
| --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| weETH/WETH | 0.01% | `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93` | 100 | true | $2,442,042.62 | $719,347.45 | 419.87 | -1043 | 519,117,980,724,812,657,131,062 | $1,221,021.31 |
| weETH/WETH | 0.05% | `0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3` | 500 | **false** | $5,786,496.28 | $1,691,998.15 | 987.59 | -1042 | 1,151,854,451,583,096,908,412,940 | $2,893,248.14 |

The 0.05% pool holds 2.37 times the WETH of the allowed 0.01% pool and 2.35
times the weETH. Its depth ceiling, $2,893,248.14, is above the Balancer Vault
WETH capacity $1,915,081.43 at this block, so for the largest weETH accounts
the Vault capacity binds before the 0.05% pool depth. The weETH/WETH 0.30% pool
`0x6f5C74e2170cfD6F5B7829F4742Dc54CEC42eA07` holds $5.51 of WETH and is not
relevant.

Balancer Vault capacity: 1,241.845540404080659084 WETH = $1,915,081.43 at
$1,542.1253 per WETH. Flash fee 0 bps.

Contract and allowlist at block 26,666,174, source
`https://ethereum-rpc.publicnode.com`, read 2026-12-19 10:22:11 PST
(18:22:11 UTC); second provider `https://eth.drpc.org` agrees on all values:

- `paused` false, `minProfitBps` 10, `owner()`
  `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, `operator()`
  `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`,
  `swapTargetAllowed(SwapRouter02 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45)`
  true.
- weETH→WETH 0.01% `allowedPath` true, 0.05% false, 0.30% false (both
  providers). The 0.05% path is the packed 43 bytes
  `0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee0001f4c02aaa39b223fe8d0a0e5c4f27ead9083c756cc2`,
  with `keccak256(path)` =
  `0x5296d07cd11429d2b68bb34ec385f534f0ec32268b828a10fb28a208aba50a9e`.
- wstETH→WETH 0.01% true (0.05% and 0.30% false); cbETH→WETH 0.01% and 0.05%
  true (0.30% false).

## Method and values

- **Pool comparison and sizing:** for each account the first-call repay is the
  smallest of Aave's 50% close factor above health 0.95, the $5,000,000 policy
  per-trade cap, the keeper's depth ceiling (50% of the WETH side of the pool
  used, never below the $10,000 ticket while the pool holds it;
  `DEPTH_SHARE_BPS` default 5,000 in `src/config.ts`, `sizeTrade` and
  `exitDepthUsd` in `src/market.ts`), the Balancer Vault WETH capacity, and the
  seized collateral fitting the position at a 5% bonus. The allowed 0.01% pool
  uses the 0.01% pool's WETH side. The 0.05% case uses the 0.05% pool's WETH
  side, which is what the keeper would read from the route it resolves
  (`exitDepthUsd` reads the last hop's pool). Two comparisons are shown:
  **same size** keeps the 0.01%-sized repay so only the swap fee and price
  impact change; **re-sized** lets the deeper pool raise the first call.
- **Swap fee:** one `quoteExactInputSingle` from weETH to WETH, then one from
  WETH back to weETH with the first output, at the pinned block and the given
  fee tier (100 or 500). Loss bps is
  `(weETH in − weETH back) / weETH in × 10,000`; the one-way swap fee is half
  that, as in [swap-fee-2026-12-19.md](swap-fee-2026-12-19.md). Where the
  reverse leg is capped by the pool's weETH balance (seized amount at or above
  the pool's weETH inventory), the round-trip loss is a pool inventory cap, not
  a fee, and the swap fee is the forward QuoterV2 quote measured against the
  pool `slot0` mid price: fee plus price impact, with no oracle basis.
- **Round-trip cross-check:** across all 28 valid 0.05% round-trip quotes at
  this block (16 same-size and 12 re-sized), round-trip / 2 agrees with
  forward-versus-mid within 0.01 bps; on the 5 valid 0.01% round trips it
  agrees within 0.005 bps. The 0.01% baseline for both targets is reverse-capped,
  so its fee is forward-versus-mid. The 0.05% re-sized quote for `0xe83f…bdf6`
  (1,050.02 weETH) is also reverse-capped against the 987.59 weETH the 0.05%
  pool holds, so its fee is forward-versus-mid. The second provider returned
  the exact same 12 calls (amount in, WETH out, weETH back) for the two target
  accounts at the same block: 0 mismatches.
- **Range of the one-way swap fee:** weETH 0.01% baseline 2.4350 to 22.9100 bps
  across 19 accounts with weETH collateral; weETH 0.05% at the same size
  5.6450 to 14.8800 bps; 0.05% re-sized 5.6450 to 15.7100 bps.
- **Network fee:** spot gas price 0.17010767 gwei (n=1 at block 26,666,174).
  The 20-block base fee sample (21 entries, blocks 26,666,155 to 26,666,174)
  has median 0.227240412 gwei, min 0.161380092 gwei, max 0.300022141 gwei.
  Spot is used for the liquidation net. ETH/USD $1,542.1253 (Aave oracle,
  n=1). Gas cost of one repay = 1,169,527 gas × 0.17010767 gwei × $1,542.1253 =
  **$0.306799**. **Floor:** gas (zero line) = **$0.316799**.
- **Other values:** weETH $1,713.26467501, wstETH $1,931.52520418, cbETH
  $1,768.79908669 (n=1 each at the same block; the second provider agrees on
  all four oracle prices). Live liquidation bonus weETH 7.00%, wstETH 6.00%,
  cbETH 7.50%; the 5% bonus asked for is applied to the debt repaid. Slippage
  reserve 30 bps is an operator assumption dated 2026-12-21 (`SLIPPAGE_BPS`
  default 30 in `src/config.ts`), not a measured figure. Contract floor
  `minProfitBps` 10. Flash fee 0 bps.
- **Net formula:** net = 5% bonus − swap fee − 30 bps slippage − network fee −
  flash fee (0). Bonus USD = repay × 500 / 10,000; slippage USD = repay × 30 /
  10,000; swap fee USD = seized collateral USD × one-way fee bps / 10,000,
  where seized collateral USD = repay × 1.05.

## Net per account through both pools

All values at block 26,666,174, source
`https://ethereum-rpc.publicnode.com`, read 2026-12-19 10:22:11 to 10:23:22 PST
(18:22:11 to 18:23:22 UTC); second provider `https://eth.drpc.org` matches the
two target accounts' quotes (0 mismatches), both weETH pools, all prices and
the contract reads. Gas is $0.306799 and the floor is $0.316799 for every row.
`Extra same size` is the 0.05% net minus the 0.01% net at the same repay;
`Extra re-sized` is the 0.05% net at the 0.05%-pool first call minus the 0.01%
baseline net. The two nearest weETH accounts are in bold.

| Account | Health | 0.01% repay (USD) | 0.01% net (USD) | 0.05% same-size net (USD) | 0.05% re-sized repay (USD) | 0.05% re-sized net (USD) | Extra same size (USD) | Extra re-sized (USD) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **`0xe83f…bdf6`** | 1.000769 | $1,221,021.31 | $55,315.87 | $55,872.29 | $1,713,296.04 | $77,899.92 | +$556.42 | +$22,584.06 |
| **`0x47f6…5292`** | 1.000771 | $868,111.18 | $39,727.15 | $39,903.07 | $868,111.18 | $39,903.07 | +$175.92 | +$175.92 |
| `0x6ddb…cadec` | 1.000810 | $771,891.61 | $35,421.10 | $35,523.63 | $771,891.61 | $35,523.63 | +$102.53 | +$102.53 |
| `0x25d8…9191` | 1.000831 | $879,087.93 | $40,217.48 | $40,402.09 | $879,087.93 | $40,402.09 | +$184.61 | +$184.61 |
| `0x35cc…8804` | 1.000834 | $845,446.73 | $38,714.81 | $38,872.38 | $845,446.73 | $38,872.38 | +$157.57 | +$157.57 |
| `0xafbf…4924` | 1.000838 | $628,443.46 | $28,955.85 | $28,974.99 | $628,443.46 | $28,974.99 | +$19.14 | +$19.14 |
| `0x4998…0995` | 1.000840 | $805,130.27 | $36,910.89 | $37,037.70 | $805,130.27 | $37,037.70 | +$126.81 | +$126.81 |
| `0xd375…4e89` | 1.000877 | $938,238.10 | $42,850.67 | $43,088.09 | $938,238.10 | $43,088.09 | +$237.42 | +$237.42 |
| `0x1b57…7881` | 1.000912 | $1,221,021.31 | $55,315.87 | $55,872.29 | $1,915,081.43 | $86,849.50 | +$556.42 | +$31,533.63 |
| `0xb9ab…01f2` | 1.001210 | $115,718.77 | $5,408.89 | $5,369.89 | $115,718.77 | $5,369.89 | **-$39.00** | **-$39.00** |
| `0x1a55…b158` | 1.001359 | $916,595.98 | $41,888.22 | $42,105.73 | $916,595.98 | $42,105.73 | +$217.51 | +$217.51 |
| `0xe264…f8ee` | 1.001438 | $386,309.29 | $17,921.17 | $17,866.01 | $386,309.29 | $17,866.01 | **-$55.16** | **-$55.16** |
| `0x525f…47f2` | 1.001564 | $120,528.46 | $5,632.96 | $5,592.77 | $120,528.46 | $5,592.77 | **-$40.18** | **-$40.18** |
| `0xba48…7d7d` | 1.002022 | $146,808.61 | $6,856.23 | $6,809.98 | $146,808.61 | $6,809.98 | **-$46.24** | **-$46.24** |
| `0xaaf5…fb13` | 1.011426 | $1,766,572.94 | $78,779.04 | $80,268.53 | $1,915,081.43 | $86,849.50 | +$1,489.49 | +$8,070.46 |
| `0x2de2…4a12` | 1.014079 | $1,766,572.94 | $78,779.04 | $80,268.53 | $1,915,081.43 | $86,849.50 | +$1,489.49 | +$8,070.46 |
| `0xbc81…a9e7` | 1.015107 | $1,221,021.31 | $55,315.87 | $55,872.29 | $1,915,081.43 | $86,849.50 | +$556.42 | +$31,533.63 |
| `0xca68…487a` | 1.018787 | $1,766,572.94 | $78,779.04 | $80,268.53 | $1,915,081.43 | $86,849.50 | +$1,489.49 | +$8,070.46 |
| `0xee28…1268` | 1.019912 | $1,221,021.31 | $55,315.87 | $55,872.29 | $1,915,081.43 | $86,849.50 | +$556.42 | +$31,533.63 |

Full addresses for the short forms: `0xe83f596297dc4ebbd97e7e17843716103cddbdf6`,
`0x47f6604c7e2a5ae066b9272dfd693dac5ca65292`,
`0x6ddb8eac7ad4f906d6de85a2faa9018eeeb9cadc`,
`0x25d84ad48ec789cf91b2d0b288cdbbd1a9819191`,
`0x35cc2deae6c2f9f36ab9c3715e86c1733f5d8804`,
`0xafbf278e06d2269aba2a4898afbab2ecb2584924`,
`0x4998ff53c34e25495c21652be7ce63b0e40b0995`,
`0xd37505ca07d60a1d0e7a129efb245bb693034e89`,
`0x1b5799899fce13c8ea3e22f1d825dbd22f3f7881`,
`0xb9ab2491935fba03920cd66c206aa98a25c501f2`,
`0x1a557354c5b8d7df38ea914209e416dc7065b158`,
`0xe264b8fc58aede758399adb3859418bc598cf8ee`,
`0x525fa73b7ae1d048aeeb339fab32f5e6f79e47f2`,
`0xba482cae263659b3226c919b9229a27c76217d7d`,
`0xaaf5feaa9e5694b2b293e67558e2da8ea4b1fb13`,
`0x2de2ee9153e603a5ca98d6fbfde23e00a44a4a12`,
`0xbc812f5b591decb7289ca6d6dd569977bceea9e7`,
`0xca686974913389d42f3c5f61010503daccdb487a`,
`0xee2826453a4fd5afeb7ceffeef3ffa2320081268`.

The two nearest weETH accounts in detail (same block, source and read time):

| Account | Pool used | First-call repay (USD) | Binds | Seized weETH | Swap fee (bps) | Swap fee method | Swap fee (USD) | 5% bonus (USD) | 30 bps slippage (USD) | Network fee (USD) | Net after fees (USD) | Extra net vs allowed 0.01% (USD) |
| --- | --- | ---: | --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `0xe83f…bdf6` | allowed 0.01% | $1,221,021.31 | weETH 0.01% depth | 748.32 | 16.1600 | forward vs mid (reverse capped) | $2,071.83 | $61,051.07 | $3,663.06 | $0.306799 | $55,315.87 | baseline |
| `0xe83f…bdf6` | 0.05%, same size | $1,221,021.31 | weETH 0.01% depth | 748.32 | 11.8200 | round-trip halved (RT 23.6400, mid 11.8300) | $1,515.41 | $61,051.07 | $3,663.06 | $0.306799 | $55,872.29 | **+$556.42** |
| `0xe83f…bdf6` | 0.05%, re-sized | $1,713,296.04 | 50% close factor | 1,050.02 | 14.5900 | forward vs mid (reverse capped) | $2,624.68 | $85,664.80 | $5,139.89 | $0.306799 | $77,899.92 | **+$22,584.06** |
| `0x47f6…5292` | allowed 0.01% | $868,111.18 | 50% close factor | 532.03 | 11.7800 | forward vs mid (reverse capped) | $1,073.77 | $43,405.56 | $2,604.33 | $0.306799 | $39,727.15 | baseline |
| `0x47f6…5292` | 0.05%, same size and re-sized | $868,111.18 | 50% close factor | 532.03 | 9.8500 | round-trip halved (RT 19.7000, mid 9.8600) | $897.84 | $43,405.56 | $2,604.33 | $0.306799 | $39,903.07 | **+$175.92** |

Notes on the two targets:

- **`0xe83f…bdf6`:** extra net +$22,584.06 per liquidation when the 0.05% pool
  is used and the keeper re-sizes to it; +$556.42 if the size is held at the
  current 0.01% first call. Of the re-sized extra, $556.42 is the lower swap fee
  at the same size and $22,027.64 is the larger first call the deeper pool
  allows: repay rises from $1,221,021.31 to $1,713,296.04 (the 50% close factor
  binds instead of the 0.01% pool depth). The 0.05% re-sized swap quote is
  1,050.02 weETH in, above the 987.59 weETH the pool holds; the reverse leg
  returns 986.45 weETH (the pool inventory cap), so the fee is the forward
  quote against mid (14.5900 bps) and not a round trip.
- **`0x47f6…5292`:** extra net +$175.92 per liquidation. The 50% close factor
  binds at the same repay in both pools ($868,111.18), so the whole extra is
  the lower swap fee: 11.7800 bps at 0.01% (forward against mid) falls to
  9.8500 bps at 0.05% (round-trip halved; forward against mid is 9.8600 bps).

Context across the other weETH holders at the same block and source: the 0.05%
pool adds net on 15 of the 19 hot accounts with weETH collateral. It **loses
net on 4 of the 16 weETH-only accounts** at every first-call size, because the
50% close factor binds in both pools and the 0.05% pool's 5 bps fee is above
the 0.01% pool's 1 bp fee plus its small price impact:

| Losing account | Health | 0.01% net (USD) | 0.05% net (USD) | Extra net (USD) | 0.01% fee (bps) | 0.05% fee (bps) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `0xb9ab…01f2` | 1.001210 | $5,408.89 | $5,369.89 | -$39.00 | 2.4350 | 5.6450 |
| `0x525f…47f2` | 1.001564 | $5,632.96 | $5,592.77 | -$40.18 | 2.4950 | 5.6700 |
| `0xba48…7d7d` | 1.002022 | $6,856.23 | $6,809.98 | -$46.24 | 2.8200 | 5.8200 |
| `0xe264…f8ee` | 1.001438 | $17,921.17 | $17,866.01 | -$55.16 | 5.7950 | 7.1550 |

The smallest winner at this block is `0xafbf…4924`: 0.01% fee 8.8000 bps
against 0.05% fee 8.5100 bps, extra net +$19.14 at repay $628,443.46.

## The selector rule

**Plain condition:** the keeper may use the deeper weETH/WETH 0.05% pool for an
account **only when** the fresh QuoterV2 quotes at the pinned block for both
pools succeed **and** the net after all fees through the 0.05% pool at the
0.05%-pool first-call size is **strictly greater** than the net through the
allowlisted 0.01% pool at the 0.01%-pool first-call size **and** that net
clears the floor (net after gas at least gas cost $0.306799 + $0.01 =
$0.316799). In every other case the keeper uses the allowlisted 0.01% pool.

In one sentence: **use the 0.05% weETH/WETH pool only when its quoted net after
all fees is higher than the 0.01% pool's quoted net for that account and clears
the floor; never use it when the quote fails, the nets tie, or its net is
lower.**

Which accounts the deeper pool **may** be used for at this block:

- Accounts that hold weETH as the seizable collateral the keeper will sell (the
  weETH exit is selected) and whose fresh quotes satisfy the condition above.
- At block 26,666,174: the 12 weETH-only hot accounts where extra net is
  positive: `0xe83f…bdf6`, `0x47f6…5292`, `0x6ddb…cadec`, `0x25d8…9191`,
  `0x35cc…8804`, `0xafbf…4924`, `0x4998…0995`, `0xd375…4e89`,
  `0x1b57…7881`, `0x1a55…b158`, `0xbc81…a9e7`, `0xee28…1268`.
- The 3 mixed accounts (`0xaaf5…fb13`, `0x2de2…4a12`, `0xca68…487a`) hold
  weETH, but their best allowed exit at this block is wstETH 0.01%; the weETH
  selector applies to them only if the weETH exit is the one selected.

Which accounts the deeper pool **must never** be used for:

- Accounts that do not hold weETH collateral, including the two nearest
  overall accounts `0x19647…2e02` and `0x08fc…4e8f` (wstETH accounts); the
  weETH pool cannot serve them.
- The 4 small weETH-only accounts where the 0.05% net is lower at this block:
  `0xb9ab…01f2` (-$39.00), `0x525f…47f2` (-$40.18), `0xba48…7d7d` (-$46.24)
  and `0xe264…f8ee` (-$55.16).
- Any account where either quote fails (a failed read is not a win), where the
  nets tie, or where the 0.05% net is below the 0.01% net or below the floor.

The rule is a per-account net comparison, not a fixed size threshold, address
list or blanket replacement for the 0.01% pool. At this block the crossover
for the small trades sits between a 0.01%-pool one-way fee of 5.7950 bps (loses
$55.16) and 8.8000 bps (wins $19.14); the 15 winning accounts and the four
losing accounts are listed above with the measured nets.

## The test and the red then green proof

A test is added to `tests/flash.test.ts` (offline, no network): it carries the
19 measured rows at block 26,666,174 as a fixture (source
`https://ethereum-rpc.publicnode.com`, read 2026-12-19 10:22:11 to 10:23:22
PST; nets rounded to 2 decimals in the fixture), implements the plain condition
as `selectWeethPool`, and asserts:

- the selector never picks the deeper pool on an account where it loses net
  (the four losing accounts, exact address set);
- a rule that always picks the deeper pool fails the guard on exactly those
  four losing accounts;
- the selector picks the deeper pool on the two nearest weETH accounts and all
  15 winners;
- the selector stays on the allowlisted pool on a tie, below the floor, or a
  missing quote;
- the two nearest overall wstETH accounts are not in the weETH measurement, so
  the selector does not apply to them.

Run with `node --import tsx --test tests/flash.test.ts`.

**Red proof.** The selector body was temporarily changed to always pick the
deeper pool (`return '0.05%';`), the test file was run, and the suite failed as
required; the body was then restored from the saved copy (SHA-256 checked) and
the suite passed. The two runs were at 2026-12-19 10:31:01 PST (18:31:01 UTC)
for red and 10:31:02 PST (18:31:02 UTC) for green.

| Run | Command | Result | Evidence |
| --- | --- | --- | --- |
| Red (selector always returns 0.05%) | `node --import tsx --test tests/flash.test.ts` | FAIL, exit 1, tests 19, pass 17, fail 2 | `✖ the weETH selector never picks the deeper pool on an account where it loses net`; `AssertionError [ERR_ASSERTION]: 0xb9ab2491935fba03920cd66c206aa98a25c501f2 loses net on the deeper pool`; the tie and floor guard failed with actual `0.05%`, expected `0.01%` |
| Green (selector restored) | `node --import tsx --test tests/flash.test.ts` | PASS, exit 0, tests 19, pass 19, fail 0 | all 5 weETH selector tests pass, including the four-account loser set and the two nearest weETH accounts |

At the time of m180 this was a guard only. m185 wired the rule into the
keeper behind the off-by-default `WEETH_DEEPER_POOL` flag: `selectWeethPoolPath`
is the exported rule, `PathAllowlist.chooseForAccount` calls it per account,
`MarketReader` prices both pools when the flag is on, and `SWAP_PATHS` has the
`weETH → WETH, 0.05%` row after the 0.01% row. With the flag off the deeper
label is filtered out and today's runs are unchanged. The wiring and its
fake-chain tests are recorded in `docs/CHANGELOG.md` under m185.

## What remains open

1. **Owner key (needs Chenzo):** the 0.05% path is still `allowedPath` false on
   both providers at block 26,666,174. The exact owner transaction
   (`setPathAllowed(0xcd5fe…56cc2, true)`, owner
   `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, nonce 19, gas 47,090,
   max fee 0.204128493 gwei, cost $0.014824 at this block) is in
   [weeth-005-pool-case-2026-12-19.md](weeth-005-pool-case-2026-12-19.md).
   The owner key must be used from the phone store or hidden prompt, never in
   chat or a file.
2. **Keeper path list and flag (wired in m185, off by default):** `SWAP_PATHS`
   in `src/flash.ts` now has `weETH → WETH, 0.05%` (fee 500) after the
   `weETH → WETH, 0.01%` row, and `PathAllowlist.chooseForAccount` uses the
   selector when both pools are allowed and the flag is on. The code is behind
   `WEETH_DEEPER_POOL`, default `false`, so nothing changes for today's runs
   until Chenzo turns it on after the owner allows the path on chain. See
   `docs/CHANGELOG.md` m185 and `spec/keeper.spec.json` version 36.
3. **A tracked borrower below health 1.00:** 0 of 95 accounts is at or below
   health 1.00 at block 26,666,174 (nearest 1.000680).

## Can any account pay today?

**No account can pay today.** 0 of 95 tracked accounts is at or below health
1.00 on the fresh read at block 26,666,174. Every hot account's first call
would clear the $0.316799 floor at its first-call size with the allowed pools.
The 0.05% selector would choose the 0.05% pool on the two nearest weETH
accounts (extra net +$22,584.06 and +$175.92 per liquidation) and stay on the
allowlisted 0.01% pool on the four small accounts; it does not change the
health blocker, and the owner key and turning `WEETH_DEEPER_POOL` on are still
needed before the keeper can use the 0.05% pool.
