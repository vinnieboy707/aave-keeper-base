# Cross-chain arbitrage batch 2 and 3 sources, checks and Base backrun measurement

Read 2026-12-28 PST. No money moves; no transaction is signed or sent. The radar registry now holds 13 sources (4 from batch 1 plus 9 new), 6 FAILED doc reads and 111 hard-number claims, each with URL, California read time and bound. Validator: `validateCrossChainRegistry`.

## Batch 2 sources

| Source | URL | PT read time | Hard numbers |
| --- | --- | --- | --- |
| THORChain "Arbitrageurs" | https://docs.thorchain.org/technical-documentation/understanding-thorchain/roles/trading | 2026-12-28 22:49 PST | Pools set prices by arbitrage, not oracles. Trade closes 40% to 50% of imbalance; $100 -> $40–$50 closes, $50–$60 remains, next $25–$30; infinite cascade claimed drain 20%; $1.20 pool to $1.00 external gives realized $1.10, 833.33 bps slip and 10% vs external. No fee number on the page. |
| DEX Analytics TLDR, Christof Ferreira Torres | https://dexanalytics.org/research/tldr/cross-chain-arbitrage | 2026-12-28 22:49 PST | Simulated profitable paths, Arbitrum/Base/Optimism, Nov 2024; 108.9 MB single-chain and 156.7 MB cross-chain result datasets. |
| KuCoin cross-chain arbitrage | https://www.kucoin.com/knowledge-base/Analysis/what-is-cross-chain-arbitrage-in-crypto | 2026-12-28 22:49 PST | Cost formula: sell minus buy, minus gas on both chains, bridge fee, slippage. $500 to $1,000 minimum on low-fee chains; 20-minute bridge example. |
| ACM POMACS 10.1145/3771566 | https://dl.acm.org/doi/10.1145/3771566 | 2026-12-28 22:49 PST | Peer-reviewed version of arXiv 2501.17335 (same title and dataset): 242,535 arbitrages, $868.64M volume, Sep 2023–Aug 2024, 9 chains, 66.96% inventory at 9 s against 242 s bridge, five largest over half. Recorded `sameWorkAs: arxiv-2501-17335`; not a second study. |

### Torres dataset check

- Free precomputed JSON results: GitHub `tivas-g/Torres_Shared_Sequencing_Arbitrage` (linked from the TLDR) and Drive folder `https://drive.google.com/drive/folders/1JrzFDDcEy-UCH3ZwxrdbJBWMsFsYf5hM`.
- Verified file `results/simulation/cross_chain_profitable_paths/cross_chain_profitable_paths_5.json` downloaded HTTP 200 at 5,905,114 bytes and parsed to 3,199 records at 2026-12-28 22:50 PST. The file is concatenated JSON objects; a raw JSON stream decoder is needed, plain `JSON.parse` fails. Chain legs: base 3,686, arbitrum 5,111, optimism 917; simulated profit sum 103,971.63.
- Gap: `NEEDS_KEY: Allium key required for the raw event/simulation pipeline; not in project secrets`. The free result files do not need that key.

### Applied checks

- **THORChain venue check** (`thorChainSlip`, `thorChainCascade`): validates fraction in [0.40, 0.50], default 0.45 and 6 steps; each step moves pool price by that fraction of the remaining imbalance toward the external price; realized price is the average of before and after; slip is the gap from before. Example: 1.20 -> 1.00 gives realized 1.10, slip 833.3333 bps, 10% vs external. Missing fee keeps `feeStatus: FAILED`, `feeBps: null`, `profitable: false` and a reason that never claims profit.
- **KuCoin cost lines and minimum** (`priceCrossChainRoute`): pricing now returns `costLines` (`grossUsd`, `gasBothChainsUsd`, `bridgeFeeUsd`, `dexFeeUsd`, `slippageUsd`, `netUsd`), `meetsKuCoinMinimum` and `kuCoinMinimumReason`. Shot requires net above zero, gross at least 1.5x breakeven and size at least $500; $1,000 is named as the recommended minimum. A $400 route with positive net is NO SHOT with the minimum reason.

## Batch 3 sources

| Source | URL | PT read time | Hard numbers |
| --- | --- | --- | --- |
| Genesis Arbitrage education | https://genesisarbitrage.com/en/education | 2026-12-28 22:52 PST | Free course, 7 sections, 25 lessons, 56-term glossary, basics to cross-chain and CEX-DEX. |
| Binance Square "What are the common ways of arbitrage?" | https://www.binance.com/en/square/post/3564939853210 | 2026-12-28 22:52 PST | Two methods: DEX-CEX gaps and funding-rate gaps; 8-hour 0.17% funding, 2 SOL position, 0.0034 SOL gap; RPC lag, priority fee and gas eat the gap. |
| SpreadScan CEX-DEX live page | https://spreadscan.com/cex-dex?lang=en | 2026-12-28 22:52 PST | 8 signals in 24 h, average 43.1 min, 30 s refresh, snapshot 2026-12-19 18:00 UTC; DEX source temporarily unavailable (table No data yet). Gas table: ETH 0.07 gwei $0.017 swap/$0.007 transfer; BNB 0.05 gwei $0.003/$0.002; Polygon 280 gwei $0.003/$0.001; Arbitrum 0.02 gwei $0.031/$0.025; Optimism 0.00 gwei $0/$0; Avalanche 7.50 gwei $0.009/$0.003; Base 0.01 gwei $0.002/$0.001; Solana 5000 lamports/sig $0.002/$0.001. |
| Hummingbot ArbitrageExecutor | https://hummingbot.org/strategies/v2-strategies/executors/arbitrage-executor/ | 2026-12-28 22:52 PST | Validate pair, check balances on both venues, execute only above `min_profitability` after costs; example 2 markets, order 50 base asset, `min_profitability` 0.004 = 40 bps. |
| arXiv 2507.08302v1 | https://arxiv.org/html/2507.08302v1 | 2026-12-28 22:52 PST | Over 96.5% of blocks have no arbitrage; opportunity lasts about 1.5 blocks; 44.3-block no-arb duration; 82.971% of arbitrage swaps paid less gas than gross return; 78,980 swap blocks, 8,377 arb blocks, 5,614 arb swaps, 0.3% fee, mode gas 107,176, 65.657% profitable swaps. |

### Applied checks

- **Hummingbot pre-check** (`hummingbotPrecheck`): fails closed on invalid pair, missing or short buy/sell venue balance, missing net, and net at or below `min_profitability` (default 40 bps). Every cross-chain route carries `precheck` and `sendGate: { open: false, mode: SHADOW, sends: false }`; route shot now also requires `precheck.ok`. Live script has no venue balances, so live routes fail the pre-check with the missing-balance reason.
- **SpreadScan shape** (`buildSpreadScanTable`): columns are Pair, CEX price, DEX price, Raw spread (gross), Fee-adjusted spread (after fee), Estimate for $10,000 (all-in), Gas cost, Direction, DEX / Chain, Liquidity, Volume 24h, 24h Δ; 8-chain gas table; status FAILED with empty rows and the DEX-source-down reason. No CEX feed or spread row is invented. Failed doc row `spreadscan-dex-source-down` records the outage.
- **Scan cadence** (`scanCadenceForChain`): max poll is one 1.5-block opportunity lifetime and recommended poll is 0.5 blocks (one third of the lifetime). Ethereum 12 s -> max 18 s / rec 6 s; Base 2 s -> 3 s / 1 s; Arbitrum 0.25 s -> 0.375 s / 0.125 s; Solana 0.4 s -> 0.6 s / 0.2 s. Missing or non-positive block time is FAILED.
- **Future Chenzo items outside EVM flash loans**: CEX-DEX price gaps and funding-rate gaps are listed in `remainingForLive`; no code executes them and they need Chenzo decision/scope.

## Bottlenecks, small-bot edges and Base backrun

Read 2026-12-28 22:54 PST:

- Bitquery (verified 2026-12-12; window 11 Nov–10 Dec 2026): bots give about 81% of gross profit to block builders and keep 9%; 3,047 ETH before costs, 263 ETH kept; Titan took 93% of builder profit and 51% of blocks. https://bitquery.io/investigations/ethereum-block-builders-titan-profit
- Dagstuhl AFT 2025 (6 Oct 2025; 19 months Aug 2023–Mar 2025): three CEX-DEX searchers took $170.8M of $233.8M, about 73%, across 19 searchers and 7,203,560 arbitrages. https://drops.dagstuhl.de/storage/00lipics/lipics-vol354-aft2025/html/LIPIcs.AFT.2025.26/LIPIcs.AFT.2025.26.html
- Flashbots Collective (3 Nov 2026): Base leaders pay flat 15 gwei priority (about 76% of profit), do about 2,000 deals/day (2,079 and 2,108 successful) with 0 and 3 reverts; 100 of 133 sampled deals at trigger+1; 1,974 of about 2,170 deals of $1 or more; about $8,000/day at $10 or more; 0 of 3,199 opportunities of $1 or more survived block end; 10 flashblocks per 2 s block; public-stream 5–8 ms path lost every time. https://collective.flashbots.net/t/who-actually-captures-mev-on-base-after-flashblocks-one-week-of-measurements/6120/1

Small-bot edges: quiet pools, small gaps under $10, low-priority Base trades (each carries its bound in `SMALL_BOT_EDGES`; no profit claim).

Base backrun measurement: **NO, our stack cannot see a pending Base swap and land in the next block.** Only `newHeads` and Aave `logs` subscriptions plus block polling exist; no `newPendingTransactions`, pending block read, Flashblocks listener or pending swap listener. `docs/FRONT-RUNNING.md` says Base has 2 s blocks and no public pending pool. Probe 2026-12-28 22:51:36 PST: `base-rpc.publicnode.com` pending block equalled latest (12 txs); `base.drpc.org` returned pending at latest+1 with 15 txs once, and the stack never asks. Rank: `BELOW_LIQUIDATIONS`.

## Remaining items

- key: `ZEROEX_API_KEY`, `ACROSS_API_KEY`, `SOL_RPC`, Allium key for the raw Torres event pipeline.
- money: inventory balances on each chain for inventory-style execution.
- signature: real bridging/sending.
- decision: Solana flash lender, inventory-style Solana and CEX-DEX/funding-rate scope, Optimism addition, send-gate opening.
- outside live fact: second same-asset SOL/EVM price leg; positive live net route; Uniswap V4 PoolKey, Curve/Balancer ids, Base SushiSwap factory, Aerodrome V2 pairs, Camelot V2 fee, BaseSwap fee; THORChain live pool fee and external price inputs.
