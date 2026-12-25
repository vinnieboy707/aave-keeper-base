# Profit options — measured on Base, 6 December 2026

Three tracks were measured against this chain, read-only, for someone with about
$10 of starting capital and one machine. Every number below comes from a query or
a quote taken during this audit; none of it is a vendor claim. Where a number is
an assumption rather than a measurement, it says so.

Measurement window for liquidation data: Aave V3 on Base, blocks 63,722,590 to
66,722,590 (6.43 days, ending 6 December 2026), 3,781 `Liquidated` events.

Two figures below are policy values of that date, not of today. The "$2,500 cap"
is `maxDebtToCoverUsd`, which `policy.json` now sets to `5000000` (raised 11 Dec
2026, pinned by `APPROVED_LIMITS` in `src/readiness.ts`). The "5% floor" is v1's
`minProfitBps`; the live mainnet contract holds **1 bps of the debt repaid** (m355 live read 2026-12-25 11:54 PST at block 26,709,586; the 13 Dec 2026 read was 10, and Base v4/v3/v2 hold 10 as well). The measurements stand; the constraints they describe do not.

## What was measured, and how

| Quantity | Method | Result |
| --- | --- | --- |
| Liquidation frequency and size | `Liquidated` logs over 6.43 days, debt and bonus priced at the event | 3,781 events, 588/day, 120 distinct liquidators |
| Bonus pool | Sum of the bonus leg of each event | $991,612 total, $154,215/day |
| Bonus inside the $2,500 cap | Same events, filtered by debt repaid | 2,983 events (464/day), $14,402/day (9.3% of bonus) |
| Concentration | Bonus share by liquidator address | Top 3 of 120 = 47.4% of events, 55.7% of bonus |
| DEX spread at $10 | 32 round-trip quotes on the Base pools this repo routes through, including the USDbC pool | 0 of 32 positive; median −2.61 bps; best −1.14 bps |
| Gas | Live base fee on 8453 | $0.0025 for a ~300k-gas two-hop, $0.0208 for a 2.5M-gas liquidation |
| Block time | Counted blocks against wall clock | 200 ms (200 blocks in 40 s; 20 in 4 s) |
| Lead/data demand | Published prices and usage of the services that sell this data | See track C |

Two limits on the data. Six days is one regime: 87% of the bonus in the window
came from a single three-day cascade, and the last 8.8 hours had zero
liquidations, so a monthly figure extrapolated from it is a ceiling, not a
forecast. And quotes are not fills: a 32-sample spread survey measures what the
pools advertise, not what survives a priority-fee auction.

## Track A — the keeper as the primary earner

**Capital needed.** $10 is a gas tank, not trading capital: the contract flash
borrows the repay, so the only capital at risk is gas. Deployment measured
1,582,037 gas ≈ $0.0264 for both transactions. At $0.0208 per 2.5M-gas
liquidation, $10 covers about 480 sends, or about one day of attempting every
small candidate the chain produces.

**Expected edge.** The bonus pool the policy can reach is $14,402/day across 464
events, median bonus $6.60. That is the entire addressable market for this bot,
and 120 liquidators already compete for it, with the top three taking 55.7% of
all bonus. A new entrant's realistic share is set by latency, not by capital: the
send path's own budget is 805 ms, which on a 200 ms chain is four blocks. Every
contested race is lost to anyone on a websocket subscription. The honest range is
therefore **0 to a few wins per day**, and only on positions nobody faster wanted:

| Wins/month | Gross at $6.60 median | After ~$0.02 gas and 30 bps operator slippage assumption (2026-12-21) | Note |
| --- | --- | --- | --- |
| 0 | $0 | $0 | What four-block latency predicts |
| 17 | $112 | ≈$100 | 0.12% of small events |
| 160 | $1,056 | ≈$1,000 | 1.2% of small events, i.e. beating most of the field |

**Break-even.** Gas is not the constraint — one $6.60 win pays for 300
liquidations. The break-even is the monthly infrastructure cost: a competitive
RPC/websocket endpoint plus a host, roughly $10–50/month (not measured here,
because none is configured). That needs two to eight wins a month just to cover
infrastructure, and the current live scan finds **0 of 340 watched positions
liquidatable**, so today the expected rate is zero until the market moves.

**How it fails.** Adverse selection. You win exactly the liquidations that were
not worth winning to a faster bot: small bonus, thin collateral, or a position
that reverts. The measured distribution supports this — the median small event
pays $6.60, while the mean is pulled up by a handful of large positions the cap
excludes. The second failure is regulatory/operational drift: 588 events/day is
a real market, and the incumbents have spent more than $10 on latency.

**Rating: 4/10.** The only track with a real, measured pool of money and no
capital requirement, but the edge is latency and this system does not have it.

## Track B — flash-loan arbitrage on Base

**Capital needed.** Effectively $0 of inventory (Balancer flash loan + Uniswap
router are already wired); gas only, $0.0025 per two-hop attempt at the measured
base fee.

**Expected edge. Negative.** Across 32 quoted round trips at $10 notional, **zero
were profitable before fees**. The median round trip lost 2.61 bps (−$0.0051);
the best sample lost 1.14 bps (−$0.0022); the USDbC/USDC pool lost 13.03 bps. Add
$0.0025 of gas and even the best sample is about −4.7 bps all-in. To break even at
$10 you need a spread wider than roughly +5 bps; none was observed, and $10 is
below the granularity at which those spreads appear.

Priority-fee competition only makes this worse, and it is not the reason the
track fails: the spreads are already negative before any tip is added. A
human-scale bot does not win this; it pays gas to lose. Even a perfect
zero-latency bot would need a positive spread to exist first, and on the pairs
this repo touches none did in 32 consecutive samples.

**How it fails.** Structurally: DEX prices on Base are arbitraged to inside the
fee, and the residual is captured by searchers who pay for orderflow. The failure
mode is not a bad day — it is a deterministic loss per attempt, multiplied by how
often you attempt.

**Rating: 1/10.** Measured negative before costs. Do not build this.

## Track C — selling liquidation/MEV leads or data

**Capital needed.** A host and a data pipeline, roughly $20–100/month, plus the
work to produce something nobody else publishes.

**Is there demand?** Yes for aggregates, no for leads. The services that sell in
this space sell post-trade history on a subscription: Aavescan at $99/$299 per
month, Dune at $75/$399. The only marketplace listing for a pre-liquidation
tracker found in this survey had 3 users and 0 monthly revenue. Per-call
micropayments exist (x402: Advalorem charges $0.50/call), and the x402 Bazaar
carried about $634/day across 27,681 resources at the time of the survey — a mean
of $0.023 per resource per day, which is a distribution problem, not a
technology one. The orderflow side is closed: SVR is permissioned, and its bids
converge to about 100% of the value, so there is no margin to resell. Resale of
RPC or MEV-protected orderflow is prohibited by the terms of MEV Blocker,
Flashbots, Alchemy and Coinbase, so a derived feed business risks losing the
accounts it depends on.

**How it fails.** No buyer for "pending-liquidatable" data — the people who would
pay for it are the 120 liquidators, and the top three already have better data
than a $10 operation can produce. The viable version of this track is not leads
but a differentiated *historical* dataset with distribution, which is a content
business competing with Dune's $75 tier.

**Rating: 2/10.** Real willingness to pay exists one layer away (analytics), but
nothing measured suggests a new entrant clears its costs.

## A fourth track?

Nothing measured beat the three. The only other positive-expectation option is
supplying the $10 to Aave and earning the supply rate, which at single-digit APY
is cents per month — a benchmark, not a track. Yield farming, points and airdrop
farming were not measured and are not recommended on the evidence available.

## Ranking

| Rank | Track | Capital | Measured edge | Biggest failure | Rating |
| --- | --- | --- | --- | --- | --- |
| 1 | Keeper (A) | $10 gas + ~$10–50/mo infra | $14,402/day addressable bonus, but 4-block latency | Adverse selection: only uncontested scraps are won | 4/10 |
| 2 | Data/leads (C) | ~$20–100/mo | Incumbents charge $75–399/mo; no lead market observed | No buyer for leads; resale terms | 2/10 |
| 3 | Flash arb (B) | $0 inventory + gas | 0/32 positive spreads, best −1.14 bps | Negative before fees; deterministic loss | 1/10 |

## Recommendation

**Put the next effort into track A, and spend it on a measurement rather than on
capital.**

First concrete step: run the keeper in `DRY_RUN` for 72 hours with a paid-or-public
RPC and log, for every `Liquidated` event in the window, whether this keeper had
the position priced before the winning transaction's block. That is a head-start
measurement, not a P&L guess: it answers the only question that decides track A —
whether four-block latency ever wins — and it costs nothing but time.

The run checkpoints itself, so the 72 hours do not need one uninterrupted process:
`npm run headstart:go` starts it and continues the same clock after the host goes
away, in four-hour chunks. `npm run status` prints how much of the window is left
and which command to run next. The state file, not the process, holds the start
time, log cursor, watchlist, borrower index, observations and counters; a chunked
run therefore keeps the same 72-hour window and does not double-count events the
journal already has. What chunking cannot fix is downtime: a liquidation that
lands while nothing is running is seen only after the fact and grades as `missed`
or `not-watched`, and each resume appends its gap in minutes to the journal so the
window can be checked for holes. Keep chunks long (hours, not minutes) and the
gaps short, or the measurement flatters the wrong conclusion.

Kill criterion, written before the run: if the keeper is first on **none** of the
small ($2,500-capped) events in 72 hours, stop. Do not buy a websocket endpoint,
do not deploy, keep the $10. If it is first on even a handful, the next step is a
subscription RPC and a re-cut hot path, in that order — not more capital.

## In plain words

The audit found one way the keeper was leaving most of the money on the table
(it refused every position bigger than $2,500 instead of taking a $2,500 slice),
one way a stranger could have shut it down for free (a dust transfer that broke
the swap), one leftover approval worth cleaning, and one real secret-leak path
that would have mattered the moment a keyed RPC was added. Those are fixed and
committed with tests. What is not fixed is speed: the budget says four tenths of
a block, the chain says four blocks, and that is the whole story of this bot's
prospects.

So: keep the keeper, but do not fund it yet. Run it for three days in dry run and
count how often it is first. If it is never first, the honest answer is that $10
and one machine do not buy a share of a 200 ms auction, and the best use of the
$10 is to keep it. The arbitrage track is measurably a losing trade, and the data
track sells into a market that already has cheaper, better-fed incumbents.
