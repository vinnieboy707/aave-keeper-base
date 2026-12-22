# Eyes size sweep — 2026-12-22

Read-only size sweep for the three requested pairs per chain on Ethereum
mainnet and Arbitrum. No signing, no send, no keys: every read was an
`eth_call`/`readContract` or `eth_gasPrice` against a public host. All values
below are live reads at one pinned block per chain; nothing is a stored or
assumed figure.

## 1. Blocks, hosts, gas prices and read times

| Chain | Block | Host | Gas price used | Gas price read (California) | Sweep read (California) |
| --- | --- | --- | --- | --- | --- |
| Ethereum mainnet (chain 1) | `26686435` | `ethereum-rpc.publicnode.com` | `432620787` wei = `0.432620787` gwei | `2026-12-22 06:07 AM PST` (`2026-12-22T14:07:41.560Z`) | `2026-12-22 06:08 AM PST` (`2026-12-22T14:08:02.166Z`) |
| Arbitrum (chain 42161) | `535687040` | `arbitrum-one-rpc.publicnode.com` | `20196000` wei = `0.020196` gwei | `2026-12-22 06:08 AM PST` (`2026-12-22T14:08:02.396Z`) | `2026-12-22 06:08 AM PST` (`2026-12-22T14:08:21.134Z`) |

- Gas price was read live with `eth_gasPrice` (`getGasPrice()`), not from a
  stored constant. Gas in USD uses the live Aave oracle WETH price at the
  pinned block: `1471.58019927 USD` on Ethereum mainnet and `1472.15 USD` on
  Arbitrum.
- Flash-loan premium was read live at the pinned block from
  `FLASHLOAN_PREMIUM_TOTAL()`: `5` bps on both chains.
- No second host was needed: all 60 rows (30 per chain) quoted OK on the first
  host at the pinned block. No row was `FAILED` and none was scored as zero.
- Sweep read time at generation: `2026-12-22 06:07 AM PST`
  (`2026-12-22T14:07:40.862Z`).

## 2. Pairs, venues and formula

All sizes were `$100`, `$500`, `$2000`, `$10000` and `$50000` in both
directions, one row per direction and size. Gross gap, fees, gas, slippage,
net and floor come from the repo's existing read-only quote path
(`createEvmQuoteFn` and `arbOpportunitySource`); no scanner or engine code was
changed.

### Venues

| Chain | Pair | Venue A | Venue B | Source |
| --- | --- | --- | --- | --- |
| Ethereum mainnet | cbETH/WETH | Uniswap V3 0.01% | Uniswap V3 0.05% | recorded pools in `src/eyes.ts` |
| Ethereum mainnet | cbBTC/WETH | Uniswap V3 0.05% | Uniswap V3 0.3% | recorded pools in `src/eyes.ts`; the recorded 1% pool has zero liquidity and its quote reverts, so it is excluded |
| Ethereum mainnet | WETH/USDC | Uniswap V3 0.05% | Uniswap V3 0.3% | 0.05% pool recorded in `src/eyes.ts`; 0.3% pool discovered read-only at block `26686435` with Uniswap V3 factory `getPool(WETH, USDC, 3000)`; highest-liquidity fee tier other than the recorded 0.05% pool at that block |
| Arbitrum | WETH/USDC | Uniswap V3 0.05% | Pancake V3 0.05% | recorded pair in `src/arbitrage.ts` (Pancake pool `fee()` read live as 1 bp) |
| Arbitrum | WETH/USDT | Uniswap V3 0.05% | Uniswap V3 0.3% | no recorded pair in repo; read-only discovery at block `535687040`: USDT token read at 6 decimals with Aave oracle price `0.99890346 USD`; two deepest Uniswap V3 factory `getPool(WETH, USDT, fee)` pools by live `liquidity()` at the block |
| Arbitrum | ARB/WETH | Uniswap V3 0.05% | Uniswap V3 0.3% | no recorded pair in repo; read-only discovery at block `535687040`: ARB token read at 18 decimals with Aave oracle price `0.10032900 USD`; two deepest Uniswap V3 factory `getPool(ARB, WETH, fee)` pools by live `liquidity()` at the block |

All Uniswap V3 legs quote through the Uniswap V3 QuoterV2 (`0x61fF...`), the
same quoter the repo already records for mainnet and Arbitrum. Discovery read
only the Uniswap V3 factory `getPool` and each pool's `liquidity()` at the
pinned block; no new venue was written to config or code.

### Column definitions

- **Gross gap USD** = leg-2 output USD − amount-in USD, using the live
  QuoterV2 outputs at the pinned block. It already reflects quoted pool price
  impact and is negative on every best row below.
- **Venue fees USD** = leg-1 live `fee()` bps × amount-in USD + leg-2 live
  `fee()` bps × leg-1 output USD.
- **Flash fee USD** = amount-in USD × live `FLASHLOAN_PREMIUM_TOTAL()` (5 bps).
- **Gas USD** = sum of both QuoterV2 `gasEstimate` values × live gas price ×
  live WETH USD price from the Aave oracle at the pinned block.
- **Slippage USD** = the engine's configured 30 bps allowance × amount-in USD.
  It is a fixed policy buffer, not a measured price-impact figure.
- **Net USD** = gross gap − venue fees − flash fee − gas − L1 fee − slippage.
  L1 fee is 0 on both chains (neither is an OP-stack chain).
- **Floor USD** = gas USD + `0.01` USD (`minProfitOverGasUsd`). `CLEARS` means
  net USD is at or above this floor. `DOES NOT CLEAR` means net is below it.

## 3. Result in plain words

**No size clears on either chain.** All 60 rows are `DOES NOT CLEAR`; 0 rows
clear. There is no size or venue pair in this sweep where a route is
profitable after both venue fees, flash fee, gas and the 30 bps slippage
allowance.

**Most profitable size on each chain: `$100`.** `$100` gives the least-negative
net and is closest to the floor on both chains even though it still does not
clear.

| Chain | Most profitable size | Best row at that size | Net USD | Floor USD | Distance below floor |
| --- | --- | --- | ---: | ---: | ---: |
| Ethereum mainnet | `$100` | cbETH/WETH, Uniswap V3 0.01% → Uniswap V3 0.05% | `-0.86421467` | `0.15358183` | `-1.01779650` (net is `$1.0178` below the floor) |
| Arbitrum | `$100` | WETH/USDC, Uniswap V3 0.05% → Pancake V3 0.05% | `-0.51513318` | `0.01666679` | `-0.53179997` (net is `$0.5318` below the floor) |

Best row at each size (all pairs compared, both directions):

| Size | Ethereum best net USD (pair, direction) | Arbitrum best net USD (pair, direction) |
| ---: | --- | --- |
| `$100` | `-0.86421467` cbETH/WETH, Uniswap V3 0.01% → 0.05% | `-0.51513318` WETH/USDC, Uniswap V3 0.05% → Pancake V3 0.05% |
| `$500` | `-4.33271752` cbETH/WETH, Uniswap V3 0.01% → 0.05% | `-2.69211347` WETH/USDC, Uniswap V3 0.05% → Pancake V3 0.05% |
| `$2,000` | `-17.52990620` cbETH/WETH, Uniswap V3 0.01% → 0.05% | `-12.89440495` WETH/USDC, Uniswap V3 0.05% → Pancake V3 0.05% |
| `$10,000` | `-93.66836784` WETH/USDC, Uniswap V3 0.05% → 0.3% | `-121.23560570` WETH/USDC, Uniswap V3 0.05% → Pancake V3 0.05% |
| `$50,000` | `-585.62729788` WETH/USDC, Uniswap V3 0.05% → 0.3% | `-1845.37798020` WETH/USDC, Uniswap V3 0.05% → Pancake V3 0.05% |

Even with the 30 bps slippage allowance removed, the best rows would still be
below the floor: mainnet `-0.56421467` USD against a `0.15358183` USD floor,
Arbitrum `-0.21513318` USD against a `0.01666679` USD floor. The negative gross
gap at the live quotes plus the other costs is enough to stop every route.

## 4. Where the loss comes from (best row on each chain)

The question is whether the loss comes mostly from the two venue fees,
slippage, or gas. **Slippage is the largest single cost term on both chains;
gas is second on mainnet and tiny on Arbitrum; venue fees are smaller than
slippage on both.** Remember that slippage here is the fixed 30 bps policy
allowance (`$0.30` at `$100`), while the gross gap is already negative before
that allowance.

### Ethereum mainnet best row: cbETH/WETH, Uniswap V3 0.01% → 0.05%, `$100`

| Component | USD | Share of cost lines (venue + flash + gas + slippage = `$0.55332812`) | Share of total loss vs zero (`$0.86421467`) |
| --- | ---: | ---: | ---: |
| Venue fees both legs | `0.05974629` | `10.8%` | `6.9%` |
| Flash fee (5 bps) | `0.05000000` | `9.0%` | `5.8%` |
| Gas | `0.14358183` | `25.9%` | `16.6%` |
| Slippage allowance (30 bps) | `0.30000000` | `54.2%` | `34.7%` |
| Gross gap (already negative before costs) | `-0.31088655` | — | `36.0%` |
| **Net** | **`-0.86421467`** | | **`100%`** |

Mainnet answer: **slippage allowance `$0.3000` (54.2% of cost lines), then gas
`$0.1436` (25.9%), then venue fees `$0.0597` (10.8%)** and flash fee `$0.0500`
(9.0%). The quoted gross gap was already negative by `$0.3109`.

### Arbitrum best row: WETH/USDC, Uniswap V3 0.05% → Pancake V3 0.05%, `$100`

| Component | USD | Share of cost lines (venue + flash + gas + slippage = `$0.41666779`) | Share of total loss vs zero (`$0.51513318`) |
| --- | ---: | ---: | ---: |
| Venue fees both legs | `0.06000100` | `14.4%` | `11.6%` |
| Flash fee (5 bps) | `0.05000000` | `12.0%` | `9.7%` |
| Gas | `0.00666679` | `1.6%` | `1.3%` |
| Slippage allowance (30 bps) | `0.30000000` | `72.0%` | `58.2%` |
| Gross gap (already negative before costs) | `-0.09846539` | — | `19.1%` |
| **Net** | **`-0.51513318`** | | **`100%`** |

Arbitrum answer: **slippage allowance `$0.3000` (72.0% of cost lines), then
venue fees `$0.0600` (14.4%), then flash fee `$0.0500` (12.0%); gas is only
`$0.0067` (1.6%)**. The quoted gross gap was already negative by `$0.0985`.

## 5. All measured rows

All 60 rows are `OK` quotes and all 60 are `DOES NOT CLEAR`. Every dollar
amount below is USD at the pinned block. Slippage is the 30 bps allowance.
Flash fee is included as its own column because net subtracts it; the floor is
gas + `$0.01`.

### Ethereum mainnet — block `26686435`, host `ethereum-rpc.publicnode.com`

| Pair | Direction | Size | Gross gap USD | Venue fees USD | Flash fee USD | Gas USD | Slippage USD | Net USD | Floor USD | Verdict |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| cbETH/WETH 0.01%-0.05% | Uniswap V3 0.01% → Uniswap V3 0.05% | $100 | -0.31088655 | 0.05974629 | 0.05000000 | 0.14358183 | 0.30000000 | -0.86421467 | 0.15358183 | DOES NOT CLEAR |
| cbETH/WETH 0.01%-0.05% | Uniswap V3 0.05% → Uniswap V3 0.01% | $100 | -0.34253953 | 0.05996692 | 0.05000000 | 0.12450057 | 0.30000000 | -0.87700702 | 0.13450057 | DOES NOT CLEAR |
| cbETH/WETH 0.01%-0.05% | Uniswap V3 0.01% → Uniswap V3 0.05% | $500 | -2.12149948 | 0.29849065 | 0.25000000 | 0.16272739 | 1.50000000 | -4.33271752 | 0.17272739 | DOES NOT CLEAR |
| cbETH/WETH 0.01%-0.05% | Uniswap V3 0.05% → Uniswap V3 0.01% | $500 | -241.46265185 | 0.29980074 | 0.25000000 | 16.58063490 | 1.50000000 | -260.09308749 | 16.59063490 | DOES NOT CLEAR |
| cbETH/WETH 0.01%-0.05% | Uniswap V3 0.01% → Uniswap V3 0.05% | $2,000 | -9.17400819 | 1.19377670 | 1.00000000 | 0.16212131 | 6.00000000 | -17.52990620 | 0.17212131 | DOES NOT CLEAR |
| cbETH/WETH 0.01%-0.05% | Uniswap V3 0.05% → Uniswap V3 0.01% | $2,000 | -1741.46265185 | 1.19869651 | 1.00000000 | 16.58065145 | 6.00000000 | -1766.24199981 | 16.59065145 | DOES NOT CLEAR |
| cbETH/WETH 0.01%-0.05% | Uniswap V3 0.01% → Uniswap V3 0.05% | $10,000 | -53.78580478 | 5.96849428 | 5.00000000 | 0.16274140 | 30.00000000 | -94.91704046 | 0.17274140 | DOES NOT CLEAR |
| cbETH/WETH 0.01%-0.05% | Uniswap V3 0.05% → Uniswap V3 0.01% | $10,000 | -9741.46265185 | 5.98019216 | 5.00000000 | 16.58062726 | 30.00000000 | -9799.02347127 | 16.59062726 | DOES NOT CLEAR |
| cbETH/WETH 0.01%-0.05% | Uniswap V3 0.01% → Uniswap V3 0.05% | $50,000 | -36657.97347932 | 11.67023340 | 25.00000000 | 16.60488819 | 150.00000000 | -36861.24860091 | 16.61488819 | DOES NOT CLEAR |
| cbETH/WETH 0.01%-0.05% | Uniswap V3 0.05% → Uniswap V3 0.01% | $50,000 | -49741.46265185 | 29.59982068 | 25.00000000 | 16.81285050 | 150.00000000 | -49962.87532303 | 16.82285050 | DOES NOT CLEAR |
| cbBTC/WETH 0.05%-0.3% | Uniswap V3 0.05% → Uniswap V3 0.3% | $100 | -16.54680195 | 0.30124680 | 0.04999982 | 0.16279488 | 0.29999894 | -17.36084239 | 0.17279488 | DOES NOT CLEAR |
| cbBTC/WETH 0.05%-0.3% | Uniswap V3 0.3% → Uniswap V3 0.05% | $100 | -57.39711585 | 0.34986876 | 0.04999982 | 1.24066768 | 0.29999894 | -59.33765105 | 1.25066768 | DOES NOT CLEAR |
| cbBTC/WETH 0.05%-0.3% | Uniswap V3 0.05% → Uniswap V3 0.3% | $500 | -87.41006311 | 1.49245489 | 0.24999980 | 0.16282543 | 1.49999878 | -90.81534201 | 0.17282543 | DOES NOT CLEAR |
| cbBTC/WETH 0.05%-0.3% | Uniswap V3 0.3% → Uniswap V3 0.05% | $500 | -457.39706237 | 1.74927634 | 0.24999980 | 1.24065622 | 1.49999878 | -462.13699351 | 1.25065622 | DOES NOT CLEAR |
| cbBTC/WETH 0.05%-0.3% | Uniswap V3 0.05% → Uniswap V3 0.3% | $2,000 | -392.74134475 | 5.84423507 | 0.99999987 | 0.16292348 | 5.99999920 | -405.74850237 | 0.17292348 | DOES NOT CLEAR |
| cbBTC/WETH 0.05%-0.3% | Uniswap V3 0.3% → Uniswap V3 0.05% | $2,000 | -1957.39720175 | 6.99602828 | 0.99999987 | 1.25982852 | 5.99999920 | -1972.65305762 | 1.26982852 | DOES NOT CLEAR |
| cbBTC/WETH 0.05%-0.3% | Uniswap V3 0.05% → Uniswap V3 0.3% | $10,000 | -2921.52625014 | 26.41958271 | 4.99999978 | 0.16761166 | 29.99999871 | -2983.11344300 | 0.17761166 | DOES NOT CLEAR |
| cbBTC/WETH 0.05%-0.3% | Uniswap V3 0.3% → Uniswap V3 0.05% | $10,000 | -9957.39703863 | 34.95755556 | 4.99999978 | 1.27498301 | 29.99999871 | -10028.62957569 | 1.28498301 | DOES NOT CLEAR |
| cbBTC/WETH 0.05%-0.3% | Uniswap V3 0.05% → Uniswap V3 0.3% | $50,000 | -35477.11207537 | 69.18881953 | 24.99999983 | 2.26510761 | 149.99999898 | -35723.56600132 | 2.27510761 | DOES NOT CLEAR |
| cbBTC/WETH 0.05%-0.3% | Uniswap V3 0.3% → Uniswap V3 0.05% | $50,000 | -49957.39712952 | 174.52772482 | 24.99999983 | 1.28960591 | 149.99999898 | -50308.21445906 | 1.29960591 | DOES NOT CLEAR |
| WETH/USDC 0.05%-0.3% | Uniswap V3 0.05% → Uniswap V3 0.3% | $100 | -0.17718207 | 0.35014979 | 0.05000000 | 0.11303794 | 0.30000000 | -0.99036980 | 0.12303794 | DOES NOT CLEAR |
| WETH/USDC 0.05%-0.3% | Uniswap V3 0.3% → Uniswap V3 0.05% | $100 | -0.52338888 | 0.34981348 | 0.05000000 | 0.11833348 | 0.30000000 | -1.34153584 | 0.12833348 | DOES NOT CLEAR |
| WETH/USDC 0.05%-0.3% | Uniswap V3 0.05% → Uniswap V3 0.3% | $500 | -0.89764558 | 1.75071655 | 0.25000000 | 0.11304940 | 1.50000000 | -4.51141153 | 0.12304940 | DOES NOT CLEAR |
| WETH/USDC 0.05%-0.3% | Uniswap V3 0.3% → Uniswap V3 0.05% | $500 | -2.62858588 | 1.74906692 | 0.25000000 | 0.11833730 | 1.50000000 | -6.24599010 | 0.12833730 | DOES NOT CLEAR |
| WETH/USDC 0.05%-0.3% | Uniswap V3 0.05% → Uniswap V3 0.3% | $2,000 | -3.76665899 | 7.00237990 | 1.00000000 | 0.11857858 | 6.00000000 | -17.88761747 | 0.12857858 | DOES NOT CLEAR |
| WETH/USDC 0.05%-0.3% | Uniswap V3 0.3% → Uniswap V3 0.05% | $2,000 | -10.68902895 | 6.99626051 | 1.00000000 | 0.11769175 | 6.00000000 | -24.80298121 | 0.12769175 | DOES NOT CLEAR |
| WETH/USDC 0.05%-0.3% | Uniswap V3 0.05% → Uniswap V3 0.3% | $10,000 | -23.52613795 | 34.99893836 | 5.00000000 | 0.14329153 | 30.00000000 | -93.66836784 | 0.15329153 | DOES NOT CLEAR |
| WETH/USDC 0.05%-0.3% | Uniswap V3 0.3% → Uniswap V3 0.05% | $10,000 | -58.10991207 | 34.98111177 | 5.00000000 | 0.14302032 | 30.00000000 | -128.23404416 | 0.15302032 | DOES NOT CLEAR |
| WETH/USDC 0.05%-0.3% | Uniswap V3 0.05% → Uniswap V3 0.3% | $50,000 | -235.73970558 | 174.66813744 | 25.00000000 | 0.21945486 | 150.00000000 | -585.62729788 | 0.22945486 | DOES NOT CLEAR |
| WETH/USDC 0.05%-0.3% | Uniswap V3 0.3% → Uniswap V3 0.05% | $50,000 | -408.05780002 | 174.90079072 | 25.00000000 | 0.20369302 | 150.00000000 | -758.16228376 | 0.21369302 | DOES NOT CLEAR |

### Arbitrum — block `535687040`, host `arbitrum-one-rpc.publicnode.com`

| Pair | Direction | Size | Gross gap USD | Venue fees USD | Flash fee USD | Gas USD | Slippage USD | Net USD | Floor USD | Verdict |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| WETH/USDC | Uniswap V3 0.05% → Pancake V3 0.05% | $100 | -0.09846539 | 0.06000100 | 0.05000000 | 0.00666679 | 0.30000000 | -0.51513318 | 0.01666679 | DOES NOT CLEAR |
| WETH/USDC | Pancake V3 0.05% → Uniswap V3 0.05% | $100 | -0.11580454 | 0.05999740 | 0.05000000 | 0.00666682 | 0.30000000 | -0.53246876 | 0.01666682 | DOES NOT CLEAR |
| WETH/USDC | Uniswap V3 0.05% → Pancake V3 0.05% | $500 | -0.63544254 | 0.30000438 | 0.25000000 | 0.00666655 | 1.50000000 | -2.69211347 | 0.01666655 | DOES NOT CLEAR |
| WETH/USDC | Pancake V3 0.05% → Uniswap V3 0.05% | $500 | -0.72216760 | 0.29991850 | 0.25000000 | 0.00763628 | 1.50000000 | -2.77972238 | 0.01763628 | DOES NOT CLEAR |
| WETH/USDC | Uniswap V3 0.05% → Pancake V3 0.05% | $2,000 | -4.68565778 | 1.20000803 | 1.00000000 | 0.00873914 | 6.00000000 | -12.89440495 | 0.01873914 | DOES NOT CLEAR |
| WETH/USDC | Pancake V3 0.05% → Uniswap V3 0.05% | $2,000 | -5.03435273 | 1.19864716 | 1.00000000 | 0.00954543 | 6.00000000 | -13.24254532 | 0.01954543 | DOES NOT CLEAR |
| WETH/USDC | Uniswap V3 0.05% → Pancake V3 0.05% | $10,000 | -80.21698758 | 5.99978714 | 5.00000000 | 0.01883098 | 30.00000000 | -121.23560570 | 0.02883098 | DOES NOT CLEAR |
| WETH/USDC | Pancake V3 0.05% → Uniswap V3 0.05% | $10,000 | -82.82862211 | 5.96561656 | 5.00000000 | 0.01726671 | 30.00000000 | -123.81150538 | 0.02726671 | DOES NOT CLEAR |
| WETH/USDC | Uniswap V3 0.05% → Pancake V3 0.05% | $50,000 | -1640.32427575 | 29.99256329 | 25.00000000 | 0.06114116 | 150.00000000 | -1845.37798020 | 0.07114116 | DOES NOT CLEAR |
| WETH/USDC | Pancake V3 0.05% → Uniswap V3 0.05% | $50,000 | -1982.44650993 | 29.07145254 | 25.00000000 | 0.04943975 | 150.00000000 | -2186.56740222 | 0.05943975 | DOES NOT CLEAR |
| WETH/USDT | Uniswap V3 0.05% → Uniswap V3 0.3% | $100 | -0.28534483 | 0.35002520 | 0.05000000 | 0.00617994 | 0.30000000 | -0.99154997 | 0.01617994 | DOES NOT CLEAR |
| WETH/USDT | Uniswap V3 0.3% → Uniswap V3 0.05% | $100 | -0.51628739 | 0.34980051 | 0.05000000 | 0.00618148 | 0.30000000 | -1.22226938 | 0.01618148 | DOES NOT CLEAR |
| WETH/USDT | Uniswap V3 0.05% → Uniswap V3 0.3% | $500 | -2.44631294 | 1.74984250 | 0.25000000 | 0.00796918 | 1.50000000 | -5.95412462 | 0.01796918 | DOES NOT CLEAR |
| WETH/USDT | Uniswap V3 0.3% → Uniswap V3 0.05% | $500 | -3.59834544 | 1.74854014 | 0.25000000 | 0.00704504 | 1.50000000 | -7.10393062 | 0.01704504 | DOES NOT CLEAR |
| WETH/USDT | Uniswap V3 0.05% → Uniswap V3 0.3% | $2,000 | -24.89530428 | 6.99512075 | 1.00000000 | 0.01009659 | 6.00000000 | -38.90052162 | 0.02009659 | DOES NOT CLEAR |
| WETH/USDT | Uniswap V3 0.3% → Uniswap V3 0.05% | $2,000 | -29.54365515 | 6.98726348 | 1.00000000 | 0.01009380 | 6.00000000 | -43.54101243 | 0.02009380 | DOES NOT CLEAR |
| WETH/USDT | Uniswap V3 0.05% → Uniswap V3 0.3% | $10,000 | -494.98592111 | 34.86250648 | 5.00000000 | 0.02353073 | 30.00000000 | -564.87195832 | 0.03353073 | DOES NOT CLEAR |
| WETH/USDT | Uniswap V3 0.3% → Uniswap V3 0.05% | $10,000 | -556.63725935 | 34.74818999 | 5.00000000 | 0.02497250 | 30.00000000 | -626.41042184 | 0.03497250 | DOES NOT CLEAR |
| WETH/USDT | Uniswap V3 0.05% → Uniswap V3 0.3% | $50,000 | -8854.83285759 | 171.42940835 | 25.00000000 | 0.07878038 | 150.00000000 | -9201.34104632 | 0.08878038 | DOES NOT CLEAR |
| WETH/USDT | Uniswap V3 0.3% → Uniswap V3 0.05% | $50,000 | -28578.09111811 | 160.83212661 | 25.00000000 | 0.12379399 | 150.00000000 | -28914.04703871 | 0.13379399 | DOES NOT CLEAR |
| ARB/WETH | Uniswap V3 0.05% → Uniswap V3 0.3% | $100 | -0.34917356 | 0.34982149 | 0.05000000 | 0.00720434 | 0.30000000 | -1.05619939 | 0.01720434 | DOES NOT CLEAR |
| ARB/WETH | Uniswap V3 0.3% → Uniswap V3 0.05% | $100 | -0.54266631 | 0.34975052 | 0.05000000 | 0.00601080 | 0.30000000 | -1.24842763 | 0.01601080 | DOES NOT CLEAR |
| ARB/WETH | Uniswap V3 0.05% → Uniswap V3 0.3% | $500 | -3.61996773 | 1.74900417 | 0.25000000 | 0.00810633 | 1.50000000 | -7.12707823 | 0.01810633 | DOES NOT CLEAR |
| ARB/WETH | Uniswap V3 0.3% → Uniswap V3 0.05% | $500 | -5.05367475 | 1.74759880 | 0.25000000 | 0.00792295 | 1.50000000 | -8.55919650 | 0.01792295 | DOES NOT CLEAR |
| ARB/WETH | Uniswap V3 0.05% → Uniswap V3 0.3% | $2,000 | -37.23593873 | 6.99446811 | 1.00000000 | 0.01096805 | 6.00000000 | -51.24137489 | 0.02096805 | DOES NOT CLEAR |
| ARB/WETH | Uniswap V3 0.3% → Uniswap V3 0.05% | $2,000 | -67.73144963 | 6.96686424 | 1.00000000 | 0.01783527 | 6.00000000 | -81.71614914 | 0.02783527 | DOES NOT CLEAR |
| ARB/WETH | Uniswap V3 0.05% → Uniswap V3 0.3% | $10,000 | -719.83464989 | 34.93116532 | 5.00000000 | 0.02456640 | 30.00000000 | -789.79038161 | 0.03456640 | DOES NOT CLEAR |
| ARB/WETH | Uniswap V3 0.3% → Uniswap V3 0.05% | $10,000 | -1628.85804919 | 34.19337964 | 5.00000000 | 0.03732513 | 30.00000000 | -1698.08875396 | 0.04732513 | DOES NOT CLEAR |
| ARB/WETH | Uniswap V3 0.05% → Uniswap V3 0.3% | $50,000 | -20356.01939027 | 173.67185584 | 25.00000000 | 0.11972461 | 150.00000000 | -20704.81097072 | 0.12972461 | DOES NOT CLEAR |
| ARB/WETH | Uniswap V3 0.3% → Uniswap V3 0.05% | $50,000 | -35493.19501896 | 157.27458113 | 25.00000000 | 0.08081262 | 150.00000000 | -35825.55041271 | 0.09081262 | DOES NOT CLEAR |

## 6. Failed-quote row test and red then green proof

New test in `tests/eyes.test.ts` (11 tests in the file):
`a sweep row with any failed quote is FAILED and is not scored as zero`.

It feeds `eyesRowsFromArbitrage` one pair/size scan with one OK direction and
one direction whose quote failed, then asserts:

- the failed direction is `FAILED` with its reason and no `netUsd`, `gapUsd`,
  `swapFeeUsd`, `gasUsd`, `slippageUsd` or `floorUsd` (`undefined`, never `0`);
- the failed row ranks last and no `FAILED` row carries a figure;
- the table prints `FAILED` in every numeric column and never `0.00000000`;
- the run exit code is `1` when one quote failed;
- an OK route with a non-finite net term also becomes `FAILED` with no figure.

Proof at `2026-12-22 06:13 AM PST` using
`node --import tsx --test --test-name-pattern "a sweep row with any failed quote" tests/eyes.test.ts`:

| Step | Change | Exit code |
| --- | --- | --- |
| Red | `src/eyes.ts` `eyesFailedRow` temporarily changed to return `status: 'OK'`, `verdict: 'DOES NOT CLEAR'`, `netUsd: 0` for a failed quote | `1` (assertion: actual `'OK'`, expected `'FAILED'`) |
| Restore | copied the original `src/eyes.ts` back; `cmp` confirmed identical (`0`) | — |
| Green | original `src/eyes.ts` unchanged | `0` (1 test pass, 0 fail) |

## 7. Repository checks

Run on the final tree at `2026-12-22 06:20 AM PST` (`2026-12-22T14:20:07Z`):

- `npm run lint`: **exit 0** (ESLint, three type checks, config keys, strict
  check, docs check; docs OK: 106 documents).
- `npm run check:stats`: **exit 0** (unit 2317==2317 declared, 207==207 files;
  provenance OK).
- `npm test`: **exit 0** (2359 tests, 2359 pass, 0 fail, 0 cancelled,
  0 skipped).
