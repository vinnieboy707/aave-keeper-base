# Per-chain arbitrage playbooks

Grounded only in each chain's own scout venues and flash lenders, the measured venue matrix (`data/venue-matrix-2026-12-28.json`, read 2026-12-27 18:02:49 PST), the live cross-chain scan (2026-12-28 21:25:32 PST) and the named bottleneck studies. Module: `src/arbitrage-playbooks.ts`; validator: `validateArbitragePlaybooks`. Minimum size follows KuCoin: $500 required, $1,000 recommended on low-fee chains (read 2026-12-28 22:49 PST).

| Chain | Profit type | Venues | Lenders | Minimum size | Measured best net | Gaps |
| --- | --- | --- | --- | --- | --- | --- |
| Ethereum mainnet | Big-ticket liquidations; deep flash-loan arbitrage; large cross-chain routes where mainnet liquidity matters | Uniswap V3/V4, Curve, Balancer V2, 1inch, PancakeSwap V3, SushiSwap | 15 working lenders: Aave V3 (simple/batch), Balancer V2/V3 Vault, Morpho Blue, Uniswap V3/V4, Euler V2, Spark, Uniswap V2, Maker/Sky, PancakeSwap V2/V3, DODO, Fluid | $500 / $1,000 recommended | $100 -$0.325998; $1,000 -$3.152318; $10,000 -$32.116922 (same-chain best) | FAILED: all measured nets negative; V4 PoolKey, Curve route and Balancer pool id not read; inventory money and signature needed |
| Base | Small and medium cycles; Aerodrome Slipstream against Uniswap V3/V4; low-priority Base trades | Uniswap V3/V4, Aerodrome V2/Slipstream, PancakeSwap V3, BaseSwap, SushiSwap | 9 working lenders: Aave V3 (simple/batch), Balancer V2/V3 Vault, Morpho Blue, Uniswap V3/V4, Euler V2, Uniswap V2 | $500 / $1,000 recommended | $100 -$0.305912; $1,000 -$3.440596; $10,000 -$53.184905 (same-chain best) | FAILED: all measured nets negative; V4 PoolKey, Aerodrome V2 pairs, Base SushiSwap factory and BaseSwap fee not read; no live Base bridge quote; inventory money and signature needed |
| Arbitrum | Only time-sensitive routes where Arbitrum ordering matters; Camelot V3 cycles | Uniswap V3/V4, PancakeSwap V3, Camelot V2/V3, Balancer V2, Curve, SushiSwap | 5 working lenders: Aave V3 (simple/batch), Balancer V2/V3 Vault, Uniswap V3 | $500 / $1,000 recommended | $100 -$0.326698; $1,000 -$3.217426; $10,000 -$33.070505 (same-chain best); mev-scout: about $142/day total, median $0.00 net per trade (read 2026-12-28 21:24 PT, no URL in repo) | FAILED: all measured nets negative and median trade net $0.00; Camelot V2 fee and V4 PoolManager candidate not read; inventory money and signature needed |
| Solana | Inventory-style cycles and CEX-DEX gaps as separate options; Jupiter-routed flash cycles blocked | Jupiter Swap, Raydium, Orca Whirlpool (Raydium and Orca only as Jupiter route legs so far) | None: no Solana flash lender exists in the repo | $500 / $1,000 recommended | BLOCKED: no flash lender and no common same-asset price pair; Jupiter 1 SOL -> 60.190736 USDC at 2026-12-28 21:25:32 PST | FAILED: no flash lender; no second SOL/USDC price leg; `SOL_RPC` absent; inventory-style and CEX-DEX need Chenzo decision and funds |
| Optimism Velodrome | Documented only; outside scanner | Velodrome V2/Slipstream | None configured | $500 / $1,000 recommended | OUTSIDE_SCANNER: no measured net invented; SpreadScan sample gas 0.00 gwei, $0.000 swap | FAILED: outside the scanner; no lender; adding Optimism is a Chenzo decision |

## Base gas bounds

- Chenzo cited Base gas at about $0.005 per attempt.
- Last live scan measured $0.00081953 per swap at 87,191 gas, about $0.00164 for a two-swap cycle.
- Both figures are carried with their bounds; neither makes the currently negative measured nets positive.

## Bottlenecks and where a small bot can still win

- Bitquery (verified 2026-12-12; window 11 Nov–10 Dec 2026): about 81% of gross profit to block builders, bots keep 9%; 3,047 ETH before costs, 263 ETH kept; Titan 93% of builder profit and 51% of blocks.
- Dagstuhl AFT 2025 (6 Oct 2025): top 3 CEX-DEX searchers about 73% ($170.8M of $233.8M), 19 searchers, 7,203,560 arbitrages over 19 months.
- Flashbots Collective (3 Nov 2026): Base leaders pay flat 15 gwei priority (about 76% of profit), about 2,000 deals/day (2,079 and 2,108) with 0 and 3 reverts; 0 of 3,199 opportunities of $1 or more survived block end.
- Small-bot edges: **quiet pools**, **small gaps under $10**, **low-priority Base trades**. Each must still clear the KuCoin $500 minimum, the 1.5x breakeven gate and the Hummingbot pre-check; no profit claim.

## Base backrun question

**NO: our stack cannot see a pending Base swap and land in the next block.** The stack listens only to `newHeads` and Aave `logs` and polls blocks; it has no `newPendingTransactions`, pending block read, Flashblocks listener or pending swap listener. `docs/FRONT-RUNNING.md` records Base 2 s blocks and no public pending pool. Live probe 2026-12-28 22:51:36 PST: publicnode pending equalled latest (12 txs); drpc returned pending at latest+1 with 15 txs once, and the stack never asks. A 5–8 ms public stream still lost every time and 0 of 3,199 $1+ opportunities survived block end (Flashbots Collective 2026-11-03). Ranked **BELOW_LIQUIDATIONS**.

## Remaining by type

- key: `ZEROEX_API_KEY`, `ACROSS_API_KEY`, `SOL_RPC`, Allium key for raw Torres events.
- money: inventory on each chain for inventory-style routes.
- signature: real bridging/sending.
- decision: Solana flash lender and options, CEX-DEX/funding-rate scope, Optimism scope, opening the send gate.
- outside live fact: V4 PoolKey, Curve/Balancer ids, Base SushiSwap factory, Aerodrome V2 pairs, Camelot V2 fee, BaseSwap fee, second same-asset Solana/EVM price leg, positive live net route.
