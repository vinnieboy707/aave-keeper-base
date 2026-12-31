# All-venues, all-combinations, doc-compliant flash-lender live scan (2026-12-30)

- Target commit: `372678b6` (`origin/main`)
- Branch: `freebuff/all-venues-lenders-scan-2026-12-30`
- Mode: **Read-only** (`DRY_RUN=true`, `sends:false`). No key value was read or printed, nothing was signed, no transaction was sent, no money moved, and no contract was changed.
- Live scan window (California time, `America/Los_Angeles`): **`2026-12-30 21:41:55 PST` to `2026-12-30 21:50:13 PST`** (`2026-12-31T05:41:55Z` to `05:50:13Z`).
- Result: **0 positive-net routes** after all costs across Ethereum, Base, Arbitrum One, Solana, Uniswap V4, cross-chain simultaneous checks, and live Aave V3 liquidation watchlists.

---

## 1. Master Counts

| Metric | Ethereum (1) | Base (8453) | Arbitrum One (42161) | Solana (`mainnet-beta`) | Cross-Chain / Other | Total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Pinned block / finalized slot | `26,748,259` | `77,527,806` | `538,270,370` | slot `488,080,997` | Eth `26,748,286` / Arb `538,271,065` (recheck) | 4 live chains (+ Optimism documented outside scanner) |
| Block / read time (PST) | `2026-12-30 21:44:35 PST` | `2026-12-30 21:45:36 PST` | `2026-12-30 21:46:34 PST` | `2026-12-30 21:42:38–21:43:11 PST` | `2026-12-30 21:48:50–21:50:13 PST` | `21:41:55–21:50:13 PST` |
| RPC host (primary) | `ethereum-rpc.publicnode.com` / `mainnet.gateway.tenderly.co` | `base-rpc.publicnode.com` | `arbitrum-one-rpc.publicnode.com` | `api.mainnet-beta.solana.com` | `app.across.to`, `lite-api.jup.ag`, `api.jup.ag` | — |
| ETH / SOL price (USD) | `$1,646.773090` | `$1,647.624090` | `$1,646.391726` | `$61.132405` | — | — |
| Live gas / network fee | `0.055602 gwei` | `0.006002 gwei` | `0.020066 gwei` | `$0.000306` (`5,000` lamports, `0` priority) | — | — |
| Live L1 data fee | `$0.000000` | `$0.000001` (`GasPriceOracle`) | `$0.050000` (repo fallback C03) | n/a | — | — |
| Venues in registry | 9 | 10 | 9 | 6 (+3 lending) | 1 (Optimism Velodrome) | 27 registry swap venues + 3 Solana lending |
| Venues queried live on-chain | 7 (incl. V4) | 8 (incl. V4) | 7 | 6 (via Jupiter) | Across API | 28 live venue feeds |
| Pools discovered (active TVL >= `$200`) | 299 (142) | 335 (124) | 470 (149) | Jupiter-routed | — | **1,104 (415 active)** |
| Flash lenders audited (eligible live) | 18 (14) | 18 (9) | 18 (5) | 3 lending (0 flash) | — | **18 EVM ids + 0 Solana** |
| Token pairs scanned | 105 | 105 | 105 | 10 | 10 shared assets × 6 dirs | **325 single-chain pairs** |
| 2-leg cross-venue / fee-tier combos | 1,088 | 1,728 | 1,576 | 56 | 52 | **4,500** |
| 3-leg triangular combos | 8,450 | 10,784 | 40,514 | 4 | — | **59,752** |
| 4-leg multi-hop combos | 55,256 | 118,997 | 67,356 | — | — | **241,609** |
| Multi-pool depth split combos | 20 | 20 | 22 | — | — | **62** |
| Total route combinations enumerated | 64,814 | 131,529 | 109,468 | 66 | 52 (+6 recheck) | **305,935** |
| Lender × route evaluations | 21,024 | 32,544 | 29,808 | 66 (0 eligible lender) | — | **83,442** |
| Aave V3 borrowers checked live | 97 (`0` HF < 1.0) | 3 (`0` HF < 1.0) | 2 (`0` HF < 1.0) | n/a | — | **102 (`0` liquidatable)** |
| Live quotes read | 1,442 (+10 V4) | 1,344 (+6 V4) | 1,521 | 122 | 12 Across + 15 recheck | **4,472** |
| Failed reads (`FAILED`, never zero) | 0 | 1 | 37 | 12 | 4 Across + 2 DAI Across + 3 Balancer API | **59** |
| **Positive-net routes found** | **0** | **0** | **0** | **0** | **0** (simultaneous) | **0** |

---

## 2. Venue & Exchange Inventory (from repo registry + live reads)

Sources: `src/scout-radar.ts`, `scripts/venue-lender-matrix.ts`, `scripts/venue-matrix.ts`, `config/scout-targets.json`, `config/solana/chain.json`, plus live `eth_call` / `eth_getCode` / Jupiter reads at `2026-12-30 21:42–21:50 PST`.

| Chain | Venue / Exchange | Tiers / Model | Repo Doc Source & Read Time (PT) | Live Scan Status (`2026-12-30 21:42–21:50 PST`) |
| --- | --- | --- | --- | --- |
| Ethereum | Uniswap V3 | `0.01%, 0.05%, 0.30%, 1.00%` | `developers.uniswap.org/.../fees` (`2026-12-23 15:36:25 PST`) | **QUOTED LIVE** at block `26,748,259` via QuoterV2 |
| Ethereum | PancakeSwap V3 | `0.01%, 0.05%, 0.25%, 1.00%` | `developer.pancakeswap.finance/.../addresses` (`2026-12-24 03:18:00 PST`) | **QUOTED LIVE** at block `26,748,259` via QuoterV2 |
| Ethereum | Uniswap V2 | `0.30%` constant product | `developers.uniswap.org/.../flash-swaps` (`2026-12-24 05:06:49 PST`) | **QUOTED LIVE** at block `26,748,259` via reserves |
| Ethereum | SushiSwap V2 | `0.30%` constant product | `docs.sushi.com/amm/introduction` (`2026-12-28 17:25 PST`) | **QUOTED LIVE** at block `26,748,259` via reserves |
| Ethereum | PancakeSwap V2 | `0.25%` constant product | `docs.pancake.xyz/trade/pancake-exchange/trade` (`2026-12-24 05:06:52 PST`) | **QUOTED LIVE** at block `26,748,259` via reserves |
| Ethereum | Curve StableSwap NG | Dynamic pool fee (`fee()`) | `docs.curve.finance/developer/deployments` (`2026-12-28 17:25 PST`) | **QUOTED LIVE** at block `26,748,259` (`find_pool_for_coins` + `get_dy`) |
| Ethereum | Uniswap V4 | `PoolManager` + V4 Quoter (`6,118 B`) | `developers.uniswap.org/.../deployments` (`2026-12-28 17:26 PST`) | **QUOTED LIVE** for zero-hook `ETH/USDC 0.01%/0.05%/0.30%` at blocks `26,748,259` & `26,748,286`; arbitrary hooked PoolKeys remain unenumerated (`live-fact`) |
| Ethereum | Balancer V2 (swap) | Per-pool `swapFeePercentage` | `docs-v2.balancer.fi/.../flash-loans.html` (`2026-12-28 17:26 PST`) | **FAILED-READ**: `api.balancer.fi/pools/1` returned `fetch failed` at `21:44:37 PST`; no pool IDs in repo |
| Ethereum | 1inch Classic Swap | Aggregator API | `business.1inch.com/.../swap` (`2026-12-28 17:26 PST`) | **BLOCKED**: `ONEINCH_API` marked dead in `src/api-routes.ts` |
| Base | Uniswap V3 | `0.01%, 0.05%, 0.30%, 1.00%` | `developers.uniswap.org/.../fees` (`2026-12-23 15:36:25 PST`) | **QUOTED LIVE** at block `77,527,806` via QuoterV2 |
| Base | PancakeSwap V3 | `0.01%, 0.05%, 0.25%, 1.00%` | `developer.pancakeswap.finance/.../addresses` (`2026-12-24 03:18:00 PST`) | **QUOTED LIVE** at block `77,527,806` via QuoterV2 |
| Base | Aerodrome Slipstream | `ts = 1, 50, 100, 200, 2000` (live `fee()`) | `aerodrome.finance/security` (`2026-12-24 03:21:00 PST`) | **QUOTED LIVE** at block `77,527,806` via Slipstream Quoter |
| Base | Aerodrome V2 | Volatile & stable (`getAmountOut`) | `aerodrome.finance/docs` (`2026-12-28 17:25 PST`) | **QUOTED LIVE** at block `77,527,806` via `pair.getAmountOut` |
| Base | Uniswap V2 | `0.30%` constant product | `config/scout-targets.json` (`2026-12-25 22:50:25 PST`) | **QUOTED LIVE** at block `77,527,806` via reserves |
| Base | PancakeSwap V2 | `0.25%` constant product | `config/chains/base.json` (`2026-12-21`) | **QUOTED LIVE** at block `77,527,806` via reserves |
| Base | BaseSwap V2 | `router.getAmountsOut` (doc fee unknown) | `docs.eco.com/.../baseswap` (`2026-12-24 03:18:00 PST`) | **QUOTED LIVE** at block `77,527,806` via router; official doc fee still `UNKNOWN` |
| Base | Uniswap V4 | `PoolManager` + V4 Quoter (`5,820 B`) | `developers.uniswap.org/.../deployments` (`2026-12-28 17:26 PST`) | **QUOTED LIVE** for zero-hook `ETH/USDC 0.01%/0.05%/0.30%` at block `77,527,806`; arbitrary PoolKeys unenumerated |
| Base | SushiSwap V2 / Curve / Balancer V2 / 1inch | — | `src/scout-radar.ts` (`2026-12-28 17:25–17:26 PST`) | **BLOCKED / FAILED-READ**: no verified Base SushiSwap factory or Curve routes in repo; `api.balancer.fi/pools/8453` failed (`21:44:37 PST`); `ONEINCH_API` dead |
| Arbitrum | Uniswap V3 | `0.01%, 0.05%, 0.30%, 1.00%` | `developers.uniswap.org/.../fees` (`2026-12-23 15:36:25 PST`) | **QUOTED LIVE** at block `538,270,370` via QuoterV2 |
| Arbitrum | PancakeSwap V3 | `0.01%, 0.05%, 0.25%, 1.00%` | `developer.pancakeswap.finance/.../addresses` (`2026-12-24 03:18:00 PST`) | **QUOTED LIVE** at block `538,270,370` via QuoterV2 |
| Arbitrum | Camelot V3 | Algebra dynamic fee (`globalState`) | `docs.camelot.exchange/.../one-mainnet` (`2026-12-28 17:26 PST`) | **QUOTED LIVE** at block `538,270,370` via Algebra Quoter |
| Arbitrum | Camelot V2 | Directional pair fee (`getAmountOut`) | `docs.camelot.exchange/.../one-mainnet` (`2026-12-28 17:26 PST`) | **QUOTED LIVE** at block `538,270,370` via `pair.getAmountOut` |
| Arbitrum | SushiSwap V2 | `0.30%` constant product | `docs.sushi.com/api/supported-chains` (`2026-12-28 17:26 PST`) | **QUOTED LIVE** at block `538,270,370` via reserves |
| Arbitrum | Ramses V2 Classic | Solidly volatile & stable (`getAmountOut`) | `ramses.xyz/docs/contract-addresses` (`2026-12-24 03:17:00 PST`) | **QUOTED LIVE** at block `538,270,370` via `pair.getAmountOut` |
| Arbitrum | Curve StableSwap NG | Dynamic pool fee (`get_dy`) | `docs.curve.finance/developer/deployments` (`2026-12-28 17:25 PST`) | **QUOTED LIVE** at block `538,270,370` (`find_pool_for_coins` + `get_dy`) |
| Arbitrum | Uniswap V4 / Balancer V2 / 1inch | — | `config/scout-targets.json` (`2026-12-25 22:46:14 PST`) | **BLOCKED / FAILED-READ**: Arbitrum V4 PoolManager is unconfirmed candidate; `api.balancer.fi/pools/42161` failed (`21:44:37 PST`); `ONEINCH_API` dead |
| Optimism | Velodrome V2 / Slipstream | Concentrated + dynamic fees | `velodrome.finance/docs` (`2026-12-28 17:26 PST`) | **OUTSIDE_SCANNER**: Optimism (chain 10) has no Aave oracle or chain config in repo |
| Solana | Jupiter V2 + Lite V1 (`Raydium`, `Raydium CLMM`, `Whirlpool`, `Meteora`, `Meteora DLMM`, `Phoenix`) | Aggregated + per-DEX `dexes=` | `developers.jup.ag/docs/swap` (`2026-12-22 02:30 PST`), `docs.raydium.io`, `docs.orca.so` (`2026-12-28 17:26 PST`) | **QUOTED LIVE** at slot `488,080,997` (`21:42:38–21:43:11 PST`); `Phoenix` returned **FAILED** (`NO_ROUTES_FOUND`) |

---

## 3. Flash Lender Compliance Inventory (All 18 EVM Provider IDs + Solana)

**Universal nesting/combining rule (`data/flash-lender-charts.json`, built `2026-12-26`):** Every provider id 1–18 has `combine: "not_stated"` — no lender document states that flash loans may be nested or combined across lenders. This scan strictly enforces **single-lender only** and caps every loan at `min(live_lender_balance, $5,000,000 policy maxDebtToCoverUsd)` (for Maker DssFlash, `min(maxFlashLoan(DAI), $5,000,000)`). All fees and balances below were read live at the chain's pinned block (`Eth 26,748,259`, `Base 77,527,806`, `Arb 538,270,370`, `2026-12-30 21:44–21:47 PST`).

| ID | Flash Lender | Doc Status | Callback & Repayment (Same Asset) | Chains Enabled (Doc + Config) | Live Fee (bps) | Top Live Capacity (USD at Pinned Block) | Compliance / Rejection Note |
| ---: | --- | --- | --- | --- | --- | --- | --- |
| 1 | Aave V3 (`flashLoanSimple`) | `DOCUMENTED` | `executeOperation` — approval pull (`_pulls=true`), revoke after | Eth, Base, Arb | `5` (live `FLASHLOAN_PREMIUM_TOTAL` on all 3) | Eth `weETH $2.31B`; Base `cbBTC $172.6M`; Arb `WBTC $189.2M` | Eligible on Eth, Base, Arb |
| 2 | Balancer V2 Vault | `DOCUMENTED` | `receiveFlashLoan` — transfer `amounts + feeAmounts` | Eth, Base, Arb | `0` (live `getFlashLoanFeePercentage` on all 3) | Eth `WETH $1.99M`; Base `USDC $55.7k`; Arb `WETH $170.9k` | Eligible on Eth, Base, Arb |
| 3 | Morpho Blue | `DOCUMENTED` | `onMorphoFlashLoan` — approval pull (`_pulls=true`), revoke after | Eth, Base | `0` (doc: `flashFee` is zero, read `2026-12-25 21:01 PST`) | Eth `wstETH $467.8M`; Base `cbBTC $2.02B, USDC $181.0M` | **Rejected on Arbitrum**: candidate only, not enabled in `config/chains/arbitrum.json` |
| 4 | Uniswap V3 pool | `DOCUMENTED` | `uniswapV3FlashCallback` — transfer `amount + fee0/fee1` | Eth, Base, Arb | `1 / 5 / 30 / 100` (live `pool.fee()`) | Eth `WETH $51.0M`; Base `WETH $41.7M`; Arb `WETH $16.0M` | Eligible per allowlisted factory pool |
| 5 | Compound V3 Comet | `NOT_A_LENDER` | ERC-3156 slot only; Comet has no `flashLoan` | none (Eth/Base code has no flashLoan) | `N/A` | — | **REJECTED everywhere**: `NOT_A_LENDER` (`docs.compound.xyz` read `2026-12-24 05:06:45 PST`) |
| 6 | Euler V2 EVault | `DOCUMENTED` | `onFlashLoan(bytes)` — transfer back to vault | Eth, Base | `0` (live `hookConfig()=(0x0,0)` verified on Eth & Base) | Eth `WETH $189.8k`; Base `WETH $40.8k` | Unhooked vaults only; hooked vaults refused (unknown hook fee); disabled on Arb |
| 7 | Spark Pool | `DOCUMENTED` | `executeOperation` batch — approval pull (`_pulls=true`) | Eth | `0` (live `FLASHLOAN_PREMIUM_TOTAL` at `26,748,259`) | Eth `wstETH $2.34B, WETH $269.4M` | Ethereum only |
| 8 | Uniswap V2 pair | `DOCUMENTED` | `uniswapV2Call` — transfer `amount + 30.09 bps` | Eth, Base | `30.09` (`U05-1`, read `2026-12-23 15:35:57 PST`) | Eth `WETH $8.34M`; Base `WETH $555.5k` | Disabled on Arb; exceeds keeper policy `maxFlashFeeBps=10` |
| 9 | Equalizer | **`FAILED_DOC_ENTRY`** | ERC-3156 slot only | none | `UNKNOWN` | — | **REJECTED everywhere**: docs state no flash-loan rule/fee/cap (`L09-1`); no deployment on any chain |
| 10 | dYdX Solo Margin | **`FAILED_DOC_ENTRY` / `REFUSED`** | `callFunction` (reverts `UnsupportedProvider(10)`) | none (closing) | `UNKNOWN` | — | **REJECTED everywhere**: contract reverts `UnsupportedProvider(10)`; docs cover v4 only; Solo markets closing |
| 11 | Maker / Sky DssFlash | `DOCUMENTED` | ERC-3156 `onFlashLoan` — approval pull (`initiator == address(this)`) | Eth (**DAI only**) | `0` (live `flashFee(DAI, 1e18) = 0`) | Eth `DAI $500,000,000` (`maxFlashLoan(DAI)`) | Ethereum **DAI only**; capped at `$5M` policy cap |
| 12 | Aave V3 (`flashLoan` batch) | `DOCUMENTED` | `executeOperation` batch — approval pull (`_pulls=true`) | Eth, Base, Arb | `5` (live `FLASHLOAN_PREMIUM_TOTAL`) | Same Aave aToken pools as id 1 | Eligible on Eth, Base, Arb |
| 13 | Balancer V3 Vault | `DOCUMENTED` (fee gap noted) | `onBalancerV3FlashLoan` — transfer then `settle` | Eth, Base, Arb | `0` (`docs.balancer.fi/.../protocol-fees.html`, `2026-12-25 21:01 PST`) | Eth `rETH $160.5k`; Base `USDC $4.3k`; Arb `rETH $20.8k` | Flash-loans page lacks numeric fee; protocol-fees page states disabled |
| 14 | Uniswap V4 PoolManager | `DOCUMENTED` | `unlockCallback` — `sync`, transfer, `settle` | Eth, Base | `0` (OZ Core Audit, `2026-12-25 21:01 PST`) | Eth `USDT $55.0M`; Base `USDC $14.7M` | **Rejected on Arbitrum**: candidate only, not enabled |
| 15 | PancakeSwap V2 pair | **`PARTIAL_DOC`** | `pancakeCall` (fork code; not on vendor page) | Eth | `25` (`L13-1`, read `2026-12-23 15:35:58 PST`) | Eth `WBTC $172.1k, WETH $171.9k` | Partial doc (fee only); Eth only; exceeds `maxFlashFeeBps=10` |
| 16 | PancakeSwap V3 pool | **`PARTIAL_DOC`** | `pancakeV3FlashCallback` (fork code; not on page) | Eth | `1 / 5 / 25 / 100` (live `pool.fee()`) | Eth `USDT $9.43M, USDC $8.19M` | Partial doc (fee tiers only); Eth only |
| 17 | DODO pool | `DOCUMENTED` (`UNKNOWN_FEE`) | `DVM/DPP/DSPFlashLoanCall` — transfer | Eth | `UNKNOWN` (variable preview tx fee) | Probed on Eth | **REJECTED**: variable preview fee cannot be fixed (`docs/LENDER-PAIR-RULES.md`) |
| 18 | Fluid / Instadapp | **`PARTIAL_DOC`** | `executeOperation` — transfer (`_pulls=false`), route 9 | Eth | `5` (live `calculateFeeBPS(9, live)` at `26,748,259`) | Eth `cbBTC $580` (sub-`$1,000` balance) | Partial doc (callback only); Eth only; aggregator balance < `$1,000` |
| Sol | Kamino / marginfi / Save | **UNINTEGRATED / BLOCKED** | Same-tx Solana instructions | Solana | `UNKNOWN` (none integrated) | Kamino executable confirmed at slot `488,080,997` | `marginfi` 0-fee is **non-CPI-callable**; `Save` warns against flash-loan liquidations; Kamino layout `UNVERIFIED_S02_HTTP_410`; `marginfi` & `Save` program IDs missing |

---

## 4. Top 20 Routes by Net Across All Chains (Full Cost Breakdown)

Ranked across **all chains and all route types** by best verified net across `$100`, `$1,000`, and depth-optimal **`V*`** (where marginal pool price equals target price, derived from live `(sqrtPriceX96, L, fee)` / `(r0, r1, fee)` and verified by exact chained on-chain quotes at the same pinned block). Identity checked on every EVM row: `execGross = spotGap - swapFees - slippage(size)`, `net = execGross - flashFee - gas - L1Fee`.

| Rank | Chain (Block/Slot) | Type | Path & Venues | Best Size | Spot Gap | Swap Fees | Slippage (Impact) | Exec Gross | Compliant Lender (Fee) | Gas | L1 Fee | **Best Net (USD)** | Net @ `$100` | Net @ `$1,000` | `V*` (USD) | Read Time (PST) |
| ---: | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | Solana (`488,080,997`) | Jup V1 agg (requoted) | `USDC->USDT->USDC` (`Manifest => Manifest`) | `$100.00` | embedded | embedded | embedded | `+$0.000095` | `NONE_INTEGRATED` (`$0` inv) | `$0.000306` | n/a | **`-$0.000211`** | `-$0.000211` | `-$0.003896` (`Deriverse`) | n/a | `21:42:40` |
| 2 | Base (`77,527,806`) | 2-leg cross-venue | `WETH->USDC->WETH` (`Aerodrome Slipstream ts=1 => UniV3 0.01%`) | `V* $2.42` | `+$0.002238` | `$0.000436` | `$0.000902` | `+$0.000899` | Morpho Blue id 3 (`$0`, `0 bps`) | `$0.003774` | `$0.000001` | **`-$0.002875`** | `-$1.440170` | `-$221.770582` | `$2.424398` | `21:45:37` |
| 3 | Base (`77,527,806`) | 2-leg cross-venue | `USDC->WETH->USDC` (`UniV3 0.01% => Aerodrome Slipstream ts=1`) | `V* $2.42` | `+$0.002235` | `$0.000436` | `$0.000902` | `+$0.000898` | Morpho Blue id 3 (`$0`, `0 bps`) | `$0.003774` | `$0.000001` | **`-$0.002877`** | `-$1.441545` | `-$221.928426` | `$2.421844` | `21:45:37` |
| 4 | Base (`77,527,806`) | 2-leg cross-venue | `WETH->USDC->WETH` (`Aerodrome Slipstream ts=1 => PancakeV3 0.01%`) | `V* $2.62` | `+$0.002569` | `$0.000472` | `$0.001050` | `+$0.001047` | Morpho Blue id 3 (`$0`, `0 bps`) | `$0.004106` | `$0.000001` | **`-$0.003060`** | `-$1.425816` | `-$221.135806` | `$2.624057` | `21:45:37` |
| 5 | Base (`77,527,806`) | 2-leg cross-venue | `USDC->WETH->USDC` (`PancakeV3 0.01% => Aerodrome Slipstream ts=1`) | `V* $2.62` | `+$0.002566` | `$0.000472` | `$0.001049` | `+$0.001046` | Morpho Blue id 3 (`$0`, `0 bps`) | `$0.004106` | `$0.000001` | **`-$0.003061`** | `-$1.427355` | `-$221.919478` | `$2.621133` | `21:45:37` |
| 6 | Solana (`488,080,997`) | Jup V1 agg | `USDC->USDT->USDC` (`Deriverse => Deriverse`) | `$1,000.00` | embedded | embedded | embedded | `-$0.003590` | `NONE_INTEGRATED` | `$0.000306` | n/a | **`-$0.003896`** | `-$0.000211` | `-$0.003896` | n/a | `21:42:40` |
| 7 | Base (`77,527,806`) | 2-leg fee-tier | `USDC->WETH->USDC` (`Aerodrome Slipstream ts=100 => ts=1`) | `V* $1.92` | `+$0.001633` | `$0.000508` | `$0.000563` | `+$0.000562` | Morpho Blue id 3 (`$0`, `0 bps`) | `$0.004779` | `$0.000001` | **`-$0.004218`** | `-$1.452445` | `-$221.923901` | `$1.918187` | `21:45:37` |
| 8 | Base (`77,527,806`) | 2-leg fee-tier | `WETH->USDC->WETH` (`Aerodrome Slipstream ts=1 => ts=100`) | `V* $1.92` | `+$0.001635` | `$0.000509` | `$0.000565` | `+$0.000561` | Morpho Blue id 3 (`$0`, `0 bps`) | `$0.004779` | `$0.000001` | **`-$0.004219`** | `-$1.451322` | `-$221.565839` | `$1.919916` | `21:45:37` |
| 9 | Base (`77,527,806`) | 2-leg cross-venue | `cbBTC->USDC->cbBTC` (`Aerodrome Slipstream ts=2000 => PancakeV3 0.01%`) | `V* $1.80` | `+$0.001223` | `$0.000772` | `$0.000963` | `-$0.000512` | Morpho Blue id 3 (`$0`, `0 bps`) | `$0.003804` | `$0.000001` | **`-$0.004317`** | `-$0.671830` | `-$72.166868` | `$1.796600` | `21:45:37` |
| 10 | Base (`77,527,806`) | 2-leg cross-venue | `USDC->cbBTC->USDC` (`PancakeV3 0.01% => Aerodrome Slipstream ts=2000`) | `V* $1.80` | `+$0.001223` | `$0.000772` | `$0.001019` | `-$0.000569` | Morpho Blue id 3 (`$0`, `0 bps`) | `$0.003804` | `$0.000001` | **`-$0.004374`** | `-$0.672197` | `-$72.202929` | `$1.795943` | `21:45:37` |
| 11 | Solana (`488,080,997`) | Jup V1 agg | `USDC->SOL->USDC` (`Manifest => Deriverse`) | `$100.00` | embedded | embedded | embedded | `-$0.004709` | `NONE_INTEGRATED` | `$0.000306` | n/a | **`-$0.005015`** | `-$0.005015` | — | n/a | `21:42:38` |
| 12 | Solana (`488,080,997`) | 3-leg triangular | `USDC->USDT->SOL->USDC` (`Manifest => Manifest+BisonFi => BisonFi`) | `$100.00` | embedded | embedded | embedded | `-$0.006692` | `NONE_INTEGRATED` | `$0.000306` | n/a | **`-$0.006998`** | `-$0.006998` | — | n/a | `21:43:11` |
| 13 | Base (`77,527,806`) | 2-leg cross-venue | `tBTC->cbBTC->tBTC` (`UniV3 0.01% => Aerodrome Slipstream ts=1`) | `$100.00` | `+$0.012600` | `$0.022500` | `$0.000824` | `-$0.010725` | Uniswap V4 PM id 14 (`$0`, `0 bps`) | `$0.003371` | `$0.000001` | **`-$0.014097`** | `-$0.014097` | `-$0.116482` | `$0.00` | `21:45:37` |
| 14 | Base (`77,527,806`) | 2-leg cross-venue | `cbBTC->tBTC->cbBTC` (`Aerodrome Slipstream ts=1 => UniV3 0.01%`) | `$100.00` | `+$0.012600` | `$0.022500` | `$0.000850` | `-$0.010750` | Morpho Blue id 3 (`$0`, `0 bps`) | `$0.003411` | `$0.000001` | **`-$0.014161`** | `-$0.014161` | `-$0.116904` | `$0.00` | `21:45:37` |
| 15 | Base (`77,527,806`) | 2-leg cross-venue | `tBTC->cbBTC->tBTC` (`PancakeV3 0.01% => Aerodrome Slipstream ts=1`) | `$100.00` | `+$0.008299` | `$0.022500` | `$0.001140` | `-$0.015341` | Uniswap V4 PM id 14 (`$0`, `0 bps`) | `$0.003481` | `$0.000001` | **`-$0.018822`** | `-$0.018822` | `-$0.191670` | `$0.00` | `21:45:37` |
| 16 | Base (`77,527,806`) | 2-leg cross-venue | `cbBTC->tBTC->cbBTC` (`Aerodrome Slipstream ts=1 => PancakeV3 0.01%`) | `$100.00` | `+$0.008299` | `$0.022500` | `$0.001156` | `-$0.015357` | Morpho Blue id 3 (`$0`, `0 bps`) | `$0.003649` | `$0.000001` | **`-$0.019007`** | `-$0.019007` | `-$0.191945` | `$0.00` | `21:45:37` |
| 17 | Base (`77,527,806`) | 2-leg cross-venue | `cbBTC->tBTC->cbBTC` (`PancakeV3 0.01% => UniV3 0.01%`) | `$100.00` | `+$0.004301` | `$0.020000` | `$0.000681` | `-$0.016381` | Morpho Blue id 3 (`$0`, `0 bps`) | `$0.003185` | `$0.000001` | **`-$0.019566`** | `-$0.019566` | `-$0.203765` | `$0.00` | `21:45:37` |
| 18 | Base (`77,527,806`) | 2-leg cross-venue | `tBTC->cbBTC->tBTC` (`UniV3 0.01% => PancakeV3 0.01%`) | `$100.00` | `+$0.004301` | `$0.020000` | `$0.001048` | `-$0.016748` | Uniswap V4 PM id 14 (`$0`, `0 bps`) | `$0.003101` | `$0.000001` | **`-$0.019850`** | `-$0.019850` | `-$0.203192` | `$0.00` | `21:45:37` |
| 19 | Base (`77,527,806`) | 2-leg cross-venue | `EURC->USDC->EURC` (`UniV3 0.05% => Aerodrome Slipstream ts=1`) | `$100.00` | `+$0.041968` | `$0.057000` | `$0.001537` | `-$0.016569` | Morpho Blue id 3 (`$0`, `0 bps`) | `$0.003658` | `$0.000001` | **`-$0.020228`** | `-$0.020228` | `-$0.306484` | `$0.00` | `21:45:37` |
| 20 | Ethereum (`26,748,259`) | 2-leg cross-venue | `WETH->LINK->WETH` (`UniV3 0.05% => PancakeV3 0.25%`) | `V* $3.22` | `+$0.012358` | `$0.009670` | `$0.001358` | `+$0.001330` | Morpho Blue id 3 (`$0`, `0 bps`) | `$0.027378` | `$0.000000` | **`-$0.026048`** | `-$1.204743` | `-$112.406733` | `$3.223376` | `21:44:39` |

*(Note: Base rows 2–8 and Ethereum row 20 are genuine gross-positive resting stubs at their exact depth-optimal `V*` (`$1.80–$3.22`), where active in-range tick liquidity exhausts far below `$100` — proving mathematically why peak extractable gross (`$0.0006–$0.0013`) sits strictly below gas (`$0.0038–$0.0274`). At `$100` and `$1,000`, every single route is negative even before gas.)*

---

## 5. Best Route Per Chain, Route Type, Uniswap V4, Cross-Chain & Aave Liquidations

### Best route per chain (atomic single-chain + Solana)

| Chain | Pinned Block / Slot | Best Route | Best Size | Exec Gross | Flash Lender (Fee) | Gas + L1 | **Best Net (USD)** | Net @ `$100` | Net @ `$1,000` |
| --- | --- | --- | --- | ---: | --- | ---: | ---: | ---: | ---: |
| **Ethereum (1)** | `26,748,259` | `WETH->LINK->WETH` (`UniV3 0.05% => PancakeV3 0.25%`) | `V* = $3.22` | `+$0.001330` | Morpho Blue id 3 (`0 bps`) | `$0.027378` | **`-$0.026048`** | `-$1.204743` | `-$112.406733` |
| **Base (8453)** | `77,527,806` | `WETH->USDC->WETH` (`Aerodrome Slipstream ts=1 => UniV3 0.01%`) | `V* = $2.42` | `+$0.000899` | Morpho Blue id 3 (`0 bps`) | `$0.003775` | **`-$0.002875`** | `-$1.440170` | `-$221.770582` |
| **Arbitrum (42161)** | `538,270,370` | `AAVE->WETH->AAVE` (`UniV3 0.05% => PancakeV3 0.05%`) | `V* = $17.22` | `+$0.003116` | UniV3 pool id 4 (`1 bps`) / Bal V2 (`0 bps` reverse `WETH->AAVE->WETH` net `-$0.058317`) | `$0.061420` (incl. `$0.05` C03 L1 fallback; `-$0.008304` excluding fallback) | **`-$0.058304`** | `-$0.139850` | `-$10.190791` |
| **Solana** | slot `488,080,997` | `USDC->USDT->USDC` (`Manifest => Manifest`, requoted) | `$100` | `+$0.000095` | `NONE_INTEGRATED` | `$0.000306` | **`-$0.000211`** | `-$0.000211` | `-$0.003896` |

### Best route by route type (3-leg triangles, 4-leg multi-hop, multi-pool splits, Uniswap V4)

- **3-leg triangular (Ethereum, `26,748,259`)**: `USDC -> USDT -> DAI -> USDC` (`UniV3 0.01% => UniV3 0.01% => UniV3 0.01%`), `$100` gross `-$0.001527`, Morpho Blue `0 bps`, gas `$0.033566`, net **`-$0.035092`** (`-$0.049245` at `$1,000`).
- **3-leg triangular (Arbitrum, `538,270,370`)**: `DAI -> USDC -> USDC.e -> DAI` (`UniV3 0.01% => Camelot V2 => PancakeV3 0.01%`), `$100` gross `-$0.016180`, Balancer V2 `0 bps`, gas `$0.013980`, L1 `$0.05`, net **`-$0.080160`** (`-$11.171453` at `$1,000`).
- **3-leg triangular (Solana, `488,080,997`)**: `USDC -> USDT -> SOL -> USDC` (`Manifest => Manifest+BisonFi => BisonFi`), `$100` gross `-$0.006692`, fee `$0.000306`, net **`-$0.006998`**.
- **Multi-pool depth split (Arbitrum, `538,270,370`)**: `USDC -> USDC.e -> USDC` (`[UniV3 0.01% + PancakeV3 0.01%] => [Camelot V2]`), `$100` gross `-$0.012546`, Balancer V2 `0 bps`, gas `$0.014801`, L1 `$0.05`, net **`-$0.077347`** (`-$11.038775` at `$1,000`).
- **Uniswap V4 live cross-venue check (Ethereum, `26,748,286`, `21:50:12–21:50:13 PST`)**: V4 Quoter (`6,118 B`) vs UniV3 `0.05%` on `ETH/USDC`:
  - `V4 0.01% (hooks=0) => UniV3 0.05%`: `$100` gross **`-$0.078869`**, `$1,000` gross **`-$2.383147`**.
  - `UniV3 0.05% => V4 0.01% (hooks=0)`: `$100` gross **`-$0.081606`**, `$1,000` gross **`-$2.409666`**.
  - Base V4 Quoter (`5,820 B` at `77,527,806`) also quoted `ETH/USDC 0.05%/0.30%/0.01% (hooks=0)` with negative round-trip spreads.
- **Cross-chain simultaneous verification (`21:49:59–21:50:10 PST`, Eth `26,748,286` + Arb `538,271,065`)**:
  - An initial non-simultaneous comparison (`21:44:39` Eth vs `21:46:34` Arb using a `USDC` Across quote) flagged `$1,000 DAI eth->arb` at `+$0.014026`. Re-quoting both chains simultaneously (<1s) with exact token bridges **disproved** it: `$100` gross `+$0.001151` (< `$0.06` gas+L1), `$1,000` gross **`-$0.011224`**, `$10,000` gross **`-$1.163522`**; live Across returned `HTTP 400 ROUTE_NOT_ENABLED` for `DAI eth->arb` and `HTTP 400 LOW_BRIDGE_LIQUIDITY` for `USDC arb->eth` (and `base->eth`). Verified positive cross-chain routes: **0**.

### Aave V3 liquidation paths already in the repo (live at pinned blocks)

| Chain | Block | Borrowers Checked | Liquidatable (`HF < 1.0`) | Closest Healthy Account (Shadow Benchmark Only — `NOT_LIQUIDATABLE`) |
| --- | ---: | ---: | ---: | --- |
| **Ethereum** | `26,748,259` | 97 (`data/liquidation-scout/watchlist.json`, 81 with active debt) | **0** | `0xe83f59…ddbdf6` `HF = 1.000913`, debt `$3.66M` `WETH`, collateral `$3.86M` `weETH` (700 bps bonus); shadow 50% cover `$1.83M` via Morpho Blue (`0 bps`) + `UniV3 0.05%` would net `$122,729.73` **only if HF drops < 1.0** (`executableNow: false`) |
| **Base** | `77,527,806` | 3 (recent 2,000-block `Borrow` logs) | **0** | `0x1Bf616…860540` `HF = 1.322940`, debt `$345.68` `USDC`, collateral `$541.37` `WETH` (500 bps bonus); shadow net `$8.40` (`executableNow: false`) |
| **Arbitrum** | `538,270,370` | 2 (recent 4,000-block `Borrow` logs) | **0** | `0xb6D7b5…FE1821` `HF = 1.156278`, debt `$26,202.41` `USDC`, collateral `$36,068.19` `WETH` (500 bps bonus); shadow net `$640.11` (`executableNow: false`) |

---

## 6. Blockers: Missing Lender Docs, Missing Keys & Remaining Items (Needs Chenzo / Live Fact)

Per the repository completeness rule (`m353`), every remaining blocker below needs only Chenzo's key, money, signature, decision, or an outside live fact:

| Blocker | Category | Exact Name / Detail | Needs |
| --- | --- | --- | --- |
| Live positive market dislocation or `HF < 1.0` Aave borrower | Outside market state | 0 positive resting-state arb routes and 0 liquidatable Aave borrowers across all 4 chains at `2026-12-30 21:42–21:50 PST` | `live-fact` |
| Equalizer flash-loan doc & deployment (provider id 9) | Missing lender doc | `FAILED_DOC_ENTRY`: `docs.equalizer.exchange` states no flash-loan rule/fee/cap and has no deployment on Ethereum/Base/Arbitrum | `live-fact` |
| dYdX Solo Margin doc & live market (provider id 10) | Missing lender doc / refused | `FAILED_DOC_ENTRY`: `docs.dydx.xyz` covers v4 only; Solo markets closing; `FlashLiquidator` reverts `UnsupportedProvider(10)` | `live-fact` |
| DODO flash-loan fixed fee (provider id 17) | Missing fixed fee | Variable preview transaction fee depends on pool state; rejected until per-pool preview fee is measured | `live-fact` |
| Partial lender docs (ids 15, 16, 18) | Partial vendor docs | PancakeSwap V2 (`15`) & V3 (`16`) docs omit flash callback signatures; Fluid (`18`) docs omit numeric fee bps (live route-9 fee `5 bps` read on-chain) | `live-fact` |
| Balancer V2 swap pool IDs | Unreachable external API | `https://api.balancer.fi/pools/{1,8453,42161}` returned `fetch failed` at `21:44:37 PST` | `live-fact` |
| Unquoted venue live facts | Missing pool keys / addresses | Arbitrary hooked Uniswap V4 PoolKeys; Arbitrum V4 PoolManager & Morpho candidate confirmation; Base SushiSwap V2 factory; BaseSwap official numeric fee; Optimism Velodrome chain config | `live-fact` / `chenzo-decision` |
| Missing / dead API & RPC keys | Missing keys | `ONEINCH_API` (marked dead in `src/api-routes.ts`), `SOL_RPC` (not set in env; public fallback used for read-only scan), `ETHERSCAN_API_KEY`, `COINMARKETCAP_API_KEY`, `CRYPTOCOMPARE_API_KEY`, `ZEROEX_API_KEY`, `ACROSS_API_KEY`, `BASE_WS_RPC_URL` / `WS_RPC_URL`, `ALERT_WEBHOOK_URL` / `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` | `chenzo-key` |
| Solana flash lender & liquidation program | Unverified addresses + deploy | `marginfi` and `Save` mainnet program IDs missing; Kamino instruction layout `UNVERIFIED_S02_HTTP_410`; `marginfi` 0-fee flash loan is non-CPI-callable; needs Rust/Anchor build + deploy wallet | `chenzo-decision` / `chenzo-money` / `chenzo-key` |
| Multi-venue executor contract, allowlist & send gate | Execution path | Deployed `FlashLiquidator` validates only Uniswap V3 `SwapRouter02`; cross-venue execution requires contract deploy, owner allowlist signatures, funded operator ETH, and explicit `--confirm` | `chenzo-decision` / `chenzo-money` / `chenzo-signature` |
