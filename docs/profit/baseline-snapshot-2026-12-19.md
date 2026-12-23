# Profit baseline snapshot for 23 hot accounts at block 26,667,356 - 19 December 2026

[← docs map](../INDEX.md)

Read-only baseline snapshot (m196) at one pinned mainnet block for the 23 hot
tracked accounts (health at or under 1.02). For each account it records
today's best measured net after all fees through the exits the contract allows
on chain today, the floor (gas cost plus $0.01), the gap between net and the
floor, health and debt. No key was read for signing, no transaction was sent,
no database row was written, and no money path, swap path, keeper code, flag
or test was changed.

**No money has moved yet, so the profit ledger is empty. This snapshot is the
starting line for the first real send.** The keeper's on-disk ledger file
`state/ledger.jsonl` is absent (0 entries), checked 2026-12-19 14:28:04 PST
(22:28:04 UTC). No transaction was sent in this run, and 0 of 95 tracked
accounts is at or below health 1.00 at this block. Every net value below is a
quoted expectation, not realized profit. The ledger stays empty until the
first confirmed real liquidation.

## Answer in brief

- **23 hot accounts at block 26,667,356, all 23 with a scored net and all 23
  above the floor.** Total debt across the 23 accounts is **$121,252,956.40**.
  Total best measured net after all fees is **$1,056,088.79**. Total gap (net
  minus floor) summed across the 23 accounts is **$1,056,086.02**.
- **The floor is $0.120344 for every account at this block.** Gas cost is
  $0.110344 (1,169,527 gas at 0.060682159 gwei and $1,554.81335153 per WETH)
  and the dollar floor is gas (zero line) = $0.120344207. Every row clears it.
- **Smallest gap: +$5,453.48** at
  `0xb9ab2491935fba03920cd66c206aa98a25c501f2`, health 1.001223, debt
  $233,343.79, best net $5,453.60 through weETH/WETH 0.01%.
- **Largest gap: +$90,418.58**, tied by four accounts:
  `0xe37ef305844d71d67b75b2c364b70a802fec9e5d`,
  `0xaaf5feaa9e5694b2b293e67558e2da8ea4b1fb13`,
  `0x2de2ee9153e603a5ca98d6fbfde23e00a44a4a12` and
  `0xca686974913389d42f3c5f61010503daccdb487a`. Each has best net $90,418.70
  through wstETH/WETH 0.01% at repay $1,928,561.25, where Balancer Vault WETH
  capacity binds.
- **Best exit today:** 16 accounts use weETH/WETH 0.01% (all allowed on chain)
  and 7 accounts use wstETH/WETH 0.01% (all allowed on chain). The allowed
  cbETH/WETH 0.01% and 0.05% paths were measured and are lower for the only
  account that holds cbETH. The deeper weETH/WETH 0.05% pool is not allowed on
  chain at this block (`allowedPath` false on both hosts), so it is excluded
  from today's best measured net.
- **No account can be liquidated at this block.** Health ranges from 1.000671
  to 1.019925 and 0 of 95 tracked accounts is at or below 1.00.

## What was read, n, window, source and time

Every input used below, with its sample size `n`, its window, its source and
its read time in California time (PST = UTC-8) and UTC. Head block 26,667,356
was stamped 2026-12-19 14:18:59 PST (22:18:59 UTC), hash
`0xe64b5c0b96b10287cbfbfe47db09f5c8e9ed975a013d6f255ed1f441996f5d3f`.
The probe started at 14:19:11.704 PST and finished at 14:23:08.535 PST
(22:19:11.704 to 22:23:08.535 UTC). The independent second-method check ran
from 14:26:10.295 to 14:26:29.685 PST (22:26:10.295 to 22:26:29.685 UTC).

| Read | n | Window | Source | Block | Time (California) | Time (UTC) |
| --- | --- | --- | --- | --- | --- | --- |
| 95-account watch (`watchlist.json`, 95 borrowers), both hosts | 95 checked, 95 read, 0 failed, 23 at or under 1.02, 0 at or below 1.00, 0 mismatches | one block | `https://ethereum-rpc.publicnode.com` primary, `https://eth.drpc.org` fallback | 26,667,356 | 2026-12-19 14:19:11 to 14:23:08 PST | 2026-12-19 22:19:11 to 22:23:08 UTC |
| Hot account detail: wstETH, weETH, cbETH collateral and WETH debt reserves, both hosts | 23 hot accounts, 4 reserves each (92 calls per host), 0 failed, 0 mismatches | block 26,667,356 | Aave pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` and data provider `0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD` via both hosts | 26,667,356 | 2026-12-19 14:19:11 to 14:23:08 PST | 2026-12-19 22:19:11 to 22:23:08 UTC |
| Gas price (spot `eth_gasPrice`), tip (`eth_maxPriorityFeePerGas`) and `estimateFeesPerGas`, both hosts | 1 each | head block | both hosts | 26,667,356 | 2026-12-19 14:19:11 PST | 2026-12-19 22:19:11 UTC |
| Base fee sample (`eth_feeHistory`, 20 blocks) | 21 base-fee entries | blocks 26,667,337 to 26,667,357 (about 4 minutes) | `https://ethereum-rpc.publicnode.com` | 26,667,337 to 26,667,357 | 2026-12-19 14:19:11 PST | 2026-12-19 22:19:11 UTC |
| ETH/USD and collateral prices (Aave oracle), both hosts | 4 prices (WETH, wstETH, weETH, cbETH), 0 mismatches | head block | oracle `0x54586bE62E3c3580375aE3723C145253060Ca0C2` via both hosts | 26,667,356 | 2026-12-19 14:19:11 to 14:23:08 PST | 2026-12-19 22:19:11 to 22:23:08 UTC |
| Reserve config and live collateral bonus (wstETH, weETH, cbETH), both hosts | 3 reserves, 0 mismatches | head block | data provider via both hosts | 26,667,356 | 2026-12-19 14:19:11 to 14:23:08 PST | 2026-12-19 22:19:11 to 22:23:08 UTC |
| Balancer flash fee and Vault WETH capacity, both hosts | 1 each, 0 mismatches | head block | Vault `0xBA12222222228d8Ba445958a75a0704d566BF2C8`, collector `0xce88686553686DA562CE7Cea497CE749DA109f9F`, WETH `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` via both hosts | 26,667,356 | 2026-12-19 14:19:11 to 14:23:08 PST | 2026-12-19 22:19:11 to 22:23:08 UTC |
| Contract state (`paused`, `minProfitBps`, `owner`, `operator`, `swapTargetAllowed`) and mainnet path allowlist (9 paths), both hosts | 5 state reads and 9 path reads per host, 0 mismatches | head block | contract `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` via both hosts | 26,667,356 | 2026-12-19 14:19:11 to 14:23:08 PST | 2026-12-19 22:19:11 to 22:23:08 UTC |
| wstETH, weETH and cbETH pools at all three fee tiers (`getPool`, WETH balance, collateral balance, `liquidity`, `slot0`, `fee()`), both hosts | 9 pools, 45 state reads per host, 0 failed, 0 mismatches | head block | Uniswap V3 factory `0x1F98431c8aD98523631AE4a59f267346ea31F984` and pool contracts via both hosts | 26,667,356 | 2026-12-19 14:19:11 to 14:23:08 PST | 2026-12-19 22:19:11 to 22:23:08 UTC |
| Fresh round-trip quotes for all 30 allowed candidate paths (Uniswap V3 QuoterV2 `0x61fFE014bA17989E743c5F6cB21bF9697530B21e`, collateral to WETH to collateral), primary and fallback | 23 accounts, 30 candidate paths, 60 round trips (120 quote calls), 0 failed, 0 mismatches | block 26,667,356 | QuoterV2 via both hosts | 26,667,356 | 2026-12-19 14:19:11 to 14:23:08 PST | 2026-12-19 22:19:11 to 22:23:08 UTC |
| Independent node check: fresh block, prices, reserves, Vault, contract, allowlist, 4 pools, 23 account health/debt reads, reserve balances, 30 primary quotes and 23 fallback best-path quotes | 0 failures, 0 mismatches; max difference 0 on repay, one-way fee bps and net | block 26,667,356 | `https://ethereum-rpc.publicnode.com` and `https://ethereum.publicnode.com` | 26,667,356 | 2026-12-19 14:26:10 to 14:26:29 PST | 2026-12-19 22:26:10 to 22:26:29 UTC |
| Gas used by one mainnet repay | 1 simulated repay | one call at block 26,654,592 | `https://cloudflare-eth.com`, recorded in `m100_mainnet_result.json` (`gas_price.gas_units` 1,169,527) | 26,654,592 | 2026-12-17 19:37:14 PST | 2026-12-18 03:37:14 UTC |
| Profit ledger file check (`state/ledger.jsonl`) | absent, 0 entries | working tree at check time | local repository | not chain data | 2026-12-19 14:28:04 PST | 2026-12-19 22:28:04 UTC |

The second provider `https://eth.drpc.org` allows batches of up to 3 calls on
its free plan, so its calls were sent in chunks of 3. Every probe read
succeeded: 0 watch failures, 0 detail failures, 0 pool failures, 0 quote
failures and 0 cross-check mismatches. The independent check re-read the same
pinned block on two publicnode hosts and recomputed every candidate; it
returned 0 mismatches and 0 failures. No value below is a zero for a failed
read.

## Values used

- **Block:** 26,667,356, stamped 2026-12-19 14:18:59 PST (22:18:59 UTC),
  hash `0xe64b5c0b96b10287cbfbfe47db09f5c8e9ed975a013d6f255ed1f441996f5d3f`.
- **Prices (n=1 each at the pinned block, both hosts agree):** WETH
  $1,554.81335153, wstETH $1,947.41709787, weETH $1,727.39788615, cbETH
  $1,783.35212849. Live liquidation bonuses read from the data provider are
  wstETH 6.00%, weETH 7.00%, cbETH 7.50%; this snapshot uses the conservative
  5% bonus asked for.
- **Gas:** spot price 0.060682159 gwei (n=1 at block 26,667,356). The 20-block
  base fee sample (21 entries, blocks 26,667,337 to 26,667,357) has median
  0.063589205 gwei, min 0.058117575 gwei and max 0.069709504 gwei.
  `estimateFeesPerGas` gives max fee 0.071431107 gwei and tip 0.000001641 gwei
  on both hosts. Spot gas is used for the net, as in m173, m180, m186 and
  m193. Gas cost of one repay = 1,169,527 gas x 0.060682159 gwei x
  $1,554.81335153 = **$0.110344**. **Floor:** gas (zero line) = **$0.120344**.
- **Flash fee:** 0 bps (Balancer V2 collector read 0 on both hosts).
- **Balancer Vault capacity:** 1,240.381199840364353351 WETH =
  **$1,928,561.25** at $1,554.81335153 per WETH; same raw balance on both
  hosts.
- **Contract and allowlist (both hosts agree):** `paused` false,
  `minProfitBps` 10, `owner()` `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`,
  `operator()` `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`,
  `swapTargetAllowed(SwapRouter02 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45)`
  true. Allowed paths: wstETH 0.01% true (0.05% and 0.30% false); weETH 0.01%
  true (0.05% and 0.30% false); cbETH 0.01% and 0.05% true (0.30% false).
- **Slippage reserve:** 30 bps (`SLIPPAGE_BPS` default 30 in `src/config.ts`).
- **Net formula:** net = 5% bonus minus swap fee minus 30 bps slippage minus
  network fee minus flash fee (0). Bonus USD = repay x 500 / 10,000; slippage
  USD = repay x 30 / 10,000; swap fee USD = seized collateral USD x one-way fee
  bps / 10,000, where seized collateral USD = repay x 1.05. Gap = net minus
  floor.

## Sizing and swap-fee method

For each of the 23 hot accounts, all held collateral reserves with
`usageAsCollateralEnabled` true and a positive aToken balance were read, and
each on-chain allowed path for that collateral was priced. The first-call
repay for each candidate is the smallest of Aave's 50% close factor above
health 0.95, the $5,000,000 policy per-trade cap, the keeper's depth ceiling
(50% of the WETH side of the pool used, never below the $10,000 ticket while
the pool holds it), the Balancer Vault WETH capacity, and the seized collateral
fitting the position at a 5% bonus. The best measured net is the highest net
among the fresh quotes for that account.

The swap fee for each candidate is a fresh `quoteExactInputSingle` from the
collateral to WETH, then one from WETH back to the collateral with the first
output, at block 26,667,356. Where the reverse leg is not capped, the loss in
bps is `(collateral in - collateral back) / collateral in x 10,000` and the
one-way fee is half that. Where the reverse leg is capped by the pool's
collateral balance (seized amount at or above the pool inventory), the
round-trip loss is a pool inventory cap, not a fee, and the one-way fee is the
forward QuoterV2 quote measured against the pool `slot0` mid price: fee plus
price impact. At this block all 7 wstETH best-path quotes are round-trip
halved; among the 16 weETH best-path quotes, 5 are round-trip halved and 11
are forward versus pool mid with the reverse leg capped by the 420.223052
weETH held by the allowed 0.01% pool.

Every candidate was quoted on both hosts. The independent check re-read the
raw quote fields and recomputed the nets from the raw amounts and fresh pool
state; all 30 primary quotes matched raw value for raw value, all 23 best-path
fallback quotes matched, and the four pools, allowlist, Vault capacity, prices
and account reads matched with 0 mismatches.

## Pools read at block 26,667,356

All pools read at block 26,667,356 from
`https://ethereum-rpc.publicnode.com`, read 2026-12-19 14:19:11 to 14:23:08 PST
(22:19:11 to 22:23:08 UTC); `https://eth.drpc.org` returned identical raw
values for all 9 pools. Depth ceiling is 50% of the WETH side, raised to the
$10,000 ticket when the WETH side is at least $10,000. Only allowed pools were
used for a net.

| Pair | Fee tier | Pool | On-chain `fee()` | Allowed | WETH side (USD) | Collateral side (USD) | Collateral units | Tick | Depth ceiling (USD) |
| --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| wstETH/WETH | 0.01% | `0x109830a1AAaD605BbF02a9dFA7B0B92EC2FB7dAa` | 100 | true | $4,436,733.34 | $8,196,260.04 | 4208.785085360375 | 2242 | $2,218,366.67 |
| wstETH/WETH | 0.05% | `0xD340B57AAcDD10F96FC1CF10e15921936F41E29c` | 500 | false | $213,300.52 | $236,826.05 | 121.61033735868155 | 2245 | $106,650.26 |
| wstETH/WETH | 0.30% | `0xC12aF0C4AA39D3061c56cD3CB19f5e62dEeaeBdE` | 3000 | false | $192.46 | $2.19 | 0.001125364598109717 | 2159 | $96.23 |
| weETH/WETH | 0.01% | `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93` | 100 | true | $2,461,524.82 | $725,892.41 | 420.2230521126315 | -1043 | $1,230,762.41 |
| weETH/WETH | 0.05% | `0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3` | 500 | false | $5,834,105.80 | $1,705,955.62 | 987.5869546425347 | -1042 | $2,917,052.90 |
| weETH/WETH | 0.30% | `0x6f5C74e2170cfD6F5B7829F4742Dc54CEC42eA07` | 3000 | false | $5.55 | $0.49 | 0.000284708058005527 | -1008 | $2.78 |
| cbETH/WETH | 0.01% | `0x177622E79aCECe98C39F6E12fa78aC7Fc8a8bf62` | 100 | true | $14,105.82 | $340.96 | 0.19118957000495207 | 1336 | $10,000.00 |
| cbETH/WETH | 0.05% | `0x840DEEef2f115Cf50DA625F7368C24af6fE74410` | 500 | true | $73,714.17 | $23,256.63 | 13.040964934128999 | 1340 | $36,857.09 |
| cbETH/WETH | 0.30% | `0xBea615376D1184F3670a341b70F6f45D9D0fBAAd` | 3000 | false | $114.79 | $7.03 | 0.003944525290091409 | 1295 | $57.39 |

## Baseline table for the 23 hot accounts

All values at block 26,667,356, source
`https://ethereum-rpc.publicnode.com` with `https://eth.drpc.org` cross-check,
read 2026-12-19 14:19:11 to 14:23:08 PST (22:19:11 to 22:23:08 UTC). Gas is
$0.110344 and the floor is gas (zero line) = **$0.120344** for every row. Gap is
best measured net minus floor. The best measured net is not realized profit.
All 23 rows clear the floor.

| Account | Health | Debt (USD) | Best exit | Binds | First-call repay (USD) | One-way fee (bps) | Net after all fees (USD) | Floor (USD) | Gap (USD) | Clears floor |
| --- | ---: | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | 1.000671 | $1,707,737.19 | wstETH 0.01% | 50% close factor | $853,868.59 | 1.0460 | $40,037.93 | $0.120344 | +$40,037.81 | yes |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | 1.000680 | $2,763,526.05 | wstETH 0.01% | 50% close factor | $1,381,763.03 | 1.0745 | $64,786.85 | $0.120344 | +$64,786.73 | yes |
| `0xe83f596297dc4ebbd97e7e17843716103cddbdf6` | 1.000782 | $3,454,815.52 | weETH 0.01% | weETH depth ceiling (50% of WETH side) | $1,230,762.41 | 16.1567 | $55,757.79 | $0.120344 | +$55,757.67 | yes |
| `0x47f6604c7e2a5ae066b9272dfd693dac5ca65292` | 1.000783 | $1,750,522.92 | weETH 0.01% | 50% close factor | $875,261.46 | 11.7835 | $40,054.25 | $0.120344 | +$40,054.13 | yes |
| `0x6ddb8eac7ad4f906d6de85a2faa9018eeeb9cadc` | 1.000822 | $1,556,498.73 | weETH 0.01% | 50% close factor | $778,249.36 | 10.5894 | $35,712.28 | $0.120344 | +$35,712.16 | yes |
| `0x25d84ad48ec789cf91b2d0b288cdbbd1a9819191` | 1.000843 | $1,772,657.23 | weETH 0.01% | 50% close factor | $886,328.62 | 11.9197 | $40,548.03 | $0.120344 | +$40,547.91 | yes |
| `0x35cc2deae6c2f9f36ab9c3715e86c1733f5d8804` | 1.000847 | $1,704,820.65 | weETH 0.01% | 50% close factor | $852,410.33 | 11.5023 | $39,033.69 | $0.120344 | +$39,033.57 | yes |
| `0xafbf278e06d2269aba2a4898afbab2ecb2584924` | 1.000850 | $1,267,239.38 | weETH 0.01% | 50% close factor | $633,619.69 | 8.8014 | $29,194.46 | $0.120344 | +$29,194.34 | yes |
| `0x4998ff53c34e25495c21652be7ce63b0e40b0995` | 1.000853 | $1,623,523.61 | weETH 0.01% | 50% close factor | $811,761.80 | 11.0019 | $37,214.94 | $0.120344 | +$37,214.82 | yes |
| `0xd37505ca07d60a1d0e7a129efb245bb693034e89` | 1.000889 | $1,891,931.97 | weETH 0.01% | 50% close factor | $945,965.99 | 12.6536 | $43,203.46 | $0.120344 | +$43,203.34 | yes |
| `0x1b5799899fce13c8ea3e22f1d825dbd22f3f7881` | 1.000925 | $3,974,356.61 | weETH 0.01% | weETH depth ceiling (50% of WETH side) | $1,230,762.41 | 16.1567 | $55,757.79 | $0.120344 | +$55,757.67 | yes |
| `0x91cfacede08eceb5c809baf8c8062bd7cc7f0faa` | 1.001184 | $991,608.85 | wstETH 0.01% | 50% close factor | $495,804.42 | 1.0267 | $23,249.25 | $0.120344 | +$23,249.13 | yes |
| `0xb9ab2491935fba03920cd66c206aa98a25c501f2` | 1.001223 | $233,343.79 | weETH 0.01% | 50% close factor | $116,671.90 | 2.4383 | $5,453.60 | $0.120344 | +$5,453.48 | yes |
| `0x1a557354c5b8d7df38ea914209e416dc7065b158` | 1.001372 | $1,848,291.22 | weETH 0.01% | 50% close factor | $924,145.61 | 12.3851 | $42,232.94 | $0.120344 | +$42,232.82 | yes |
| `0xe264b8fc58aede758399adb3859418bc598cf8ee` | 1.001451 | $778,982.32 | weETH 0.01% | 50% close factor | $389,491.16 | 5.7985 | $18,068.84 | $0.120344 | +$18,068.72 | yes |
| `0x525fa73b7ae1d048aeeb339fab32f5e6f79e47f2` | 1.001577 | $243,042.41 | weETH 0.01% | 50% close factor | $121,521.20 | 2.4981 | $5,679.51 | $0.120344 | +$5,679.39 | yes |
| `0xba482cae263659b3226c919b9229a27c76217d7d` | 1.002034 | $296,035.62 | weETH 0.01% | 50% close factor | $148,017.81 | 2.8246 | $6,912.83 | $0.120344 | +$6,912.71 | yes |
| `0xe37ef305844d71d67b75b2c364b70a802fec9e5d` | 1.011278 | $5,200,137.45 | wstETH 0.01% | Balancer Vault capacity | $1,928,561.25 | 1.1041 | $90,418.70 | $0.120344 | +$90,418.58 | yes |
| `0xaaf5feaa9e5694b2b293e67558e2da8ea4b1fb13` | 1.011429 | $7,975,477.30 | wstETH 0.01% | Balancer Vault capacity | $1,928,561.25 | 1.1041 | $90,418.70 | $0.120344 | +$90,418.58 | yes |
| `0x2de2ee9153e603a5ca98d6fbfde23e00a44a4a12` | 1.014086 | $7,195,335.87 | wstETH 0.01% | Balancer Vault capacity | $1,928,561.25 | 1.1041 | $90,418.70 | $0.120344 | +$90,418.58 | yes |
| `0xbc812f5b591decb7289ca6d6dd569977bceea9e7` | 1.015120 | $4,132,807.25 | weETH 0.01% | weETH depth ceiling (50% of WETH side) | $1,230,762.41 | 16.1567 | $55,757.79 | $0.120344 | +$55,757.67 | yes |
| `0xca686974913389d42f3c5f61010503daccdb487a` | 1.018793 | $52,800,581.66 | wstETH 0.01% | Balancer Vault capacity | $1,928,561.25 | 1.1041 | $90,418.70 | $0.120344 | +$90,418.58 | yes |
| `0xee2826453a4fd5afeb7ceffeef3ffa2320081268` | 1.019925 | $16,089,682.83 | weETH 0.01% | weETH depth ceiling (50% of WETH side) | $1,230,762.41 | 16.1567 | $55,757.79 | $0.120344 | +$55,757.67 | yes |

Totals across the 23 rows: debt **$121,252,956.40**, best measured net
**$1,056,088.79**, floor sum $2.77 (23 x $0.120344207), gap sum
**$1,056,086.02**. All 23 clear the floor.

## Other allowed paths measured (not selected)

Five accounts held more than one collateral path that needed comparison or
had a small balance on a second collateral. All are included in the 30 quoted
candidates. Alternative nets at the same block, source and read time:

| Account | Best path and net (USD) | Other allowed path and net (USD) |
| --- | --- | --- |
| `0xe264b8fc58aede758399adb3859418bc598cf8ee` | weETH 0.01%: $18,068.84 | wstETH 0.01% on 0.0002 USD dust: -$0.11 |
| `0x525fa73b7ae1d048aeeb339fab32f5e6f79e47f2` | weETH 0.01%: $5,679.51 | wstETH 0.01% on 0.0037 USD dust: -$0.11 |
| `0xaaf5feaa9e5694b2b293e67558e2da8ea4b1fb13` | wstETH 0.01%: $90,418.70 | weETH 0.01%: $55,757.79 |
| `0x2de2ee9153e603a5ca98d6fbfde23e00a44a4a12` | wstETH 0.01%: $90,418.70 | weETH 0.01%: $55,757.79 |
| `0xca686974913389d42f3c5f61010503daccdb487a` | wstETH 0.01%: $90,418.70 | weETH 0.01%: $55,757.79; cbETH 0.01%: $442.08; cbETH 0.05%: -$523.02 |

The deeper weETH/WETH 0.05% pool `0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3`
holds $5,834,105.80 of WETH and is **not allowed** on chain at this block
(`allowedPath` false on both hosts). The `WEETH_DEEPER_POOL` flag is off by
default, so no net in this snapshot uses that pool. The separate wstETH/WETH
0.05% pool is also not allowed on chain.

## What still blocks the first real send

No money has moved yet, so the profit ledger is empty and this snapshot is the
starting line for the first real send. Two blockers remain outside this
read-only snapshot:

1. **No liquidatable borrower.** 0 of 95 tracked accounts is at or below
   health 1.00 at block 26,667,356. The nearest is
   `0x19647b0e6f6e3776378dac18047148d324472e02` at health 1.000671. A send
   now would not be a valid liquidation.
2. **Live operator signer key and readiness.** The last recorded readiness run
   in [mainnet-gap-2026-12-19.md](mainnet-gap-2026-12-19.md) at block
   26,664,059 (2026-12-19 03:18:01 to 03:18:03 PST) reported
   `READINESS: FAIL 35/40 (policy a9214d25a13e)`, because the keeper signer
   resolves to the old operator `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0`
   while `operator()` read at block 26,667,356 is
   `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`. Readiness was not re-run here
   because preflight loads the signer secret and this task does not read
   secrets.

What is needed from Chenzo:

- Load the live operator key for
  `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` on the phone with a hidden
  prompt and run `keeper status` until `READINESS: PASS 40/40` with no FAIL and
  no WARN. Do not put the key in chat or a file.
- Wait for a tracked borrower to fall to health 1.00 or below on a fresh read
  with two confirmations and every safety gate green.
- Optional only, not required for the first send: if Chenzo wants future
  snapshots to include the deeper weETH/WETH 0.05% pool, the owner must send
  `setPathAllowed(weETH -> WETH 0.05%, true)` and `WEETH_DEEPER_POOL` must be
  turned on after the path is allowed. That path is not allowed today and is
  excluded from today's best measured net.
