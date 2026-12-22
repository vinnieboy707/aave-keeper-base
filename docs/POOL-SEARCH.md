# The flash universe and the pool board

Two questions decide whether a liquidation can be taken: **can the debt be
borrowed in the size it needs**, and **can the collateral be sold somewhere the
edge has not already been arbitraged away**. This document is the measurement
behind both. Nothing here signs, sends or spends; every number is read from Base.

## The universe (`npm run universe`)

`src/flash-universe.ts` owns the shape; `scripts/universe.ts` does the reads and
writes `state/flash-universe.json`. Every provider carries the call that proved
it, its fee, and the full list of assets it can lend with the size available in
each.

| Provider | Address | Fee | How the assets and sizes were read |
| --- | --- | --- | --- |
| Aave V3 Pool | `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5` | 5 bps (`FLASHLOAN_PREMIUM_TOTAL`) | `getReservesList()`, then per reserve `aToken.totalSupply() − variableDebtToken.totalSupply()` |
| Balancer V2 Vault | `0xBA12222222228d8Ba445958a75a0704d566BF2C8` | 0 bps (`getFlashLoanFeePercentage` on the collector) | `balanceOf(token, vault)`: the Vault lends from its own balance |
| Morpho Blue | `0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb` | 0 | `balanceOf(token, singleton)` |
| Uniswap V3 pools | found by `getPool(tokenA, tokenB, fee)` | the pool fee (1/5/30/100 bps) | `balanceOf(token, pool)` |
| Uniswap V4 PoolManager (excluded, quote-only) | `0x498581fF718922c3f8e6A244956aF099B2652b2b` | 0 (flash accounting) | not in the executable universe: recorded as excluded because the contract has no V4 flash provider id |

Two calls are worth naming because they answer questions the docs do not:
Aave charges **5 bps**, not zero, and the Aave `flashLoan` multi-asset entry
point shares the same premium as `flashLoanSimple`, so it is one provider with
one fee. Uniswap V4 is not an executable flash provider: the contract has no V4
flash provider id (`contracts/FlashLiquidator.sol:741-751`), so the discovery
script records the PoolManager as excluded and never emits a `uniswap-v4`
provider entry. It stays quote-only until the contract gains such an id.

Selection is deliberately plain: only providers that can lend the **whole amount**
are candidates, ordered by fee and then by size. `chooseProvider` returns
`no-provider-offers-asset` when nothing lends it and `no-provider-with-size` when
something does but not enough; every rejected provider carries `asset-not-offered`,
`size-too-small` (with both numbers) or `fee-above-cap`.

The universe is a measurement, so it goes stale: `state/flash-universe.json`
records its block and a digest, and the keeper is expected to name both. Re-run
`npm run universe` when balances have moved enough to matter.

## The board (`npm run pools`)

The scan is **stratified**, not a full walk: a contiguous 6 h ending at head plus
three 1 h spans at 24 h, 48 h and 72 h back — 9 h sampled out of 72, at four times
of day, with the block ranges printed so the coverage can be checked. A full walk
is 130 `eth_getLogs` per pool and the public endpoint answers in about a second;
a scan that cannot finish is worth nothing. The block window is a flag
(`--window-blocks`, default 1,000) because the cap belongs to the endpoint, and
reads go through a fixed worker pool with a token-bucket limit, exponential
backoff, and a `failedWindows` count that is reported rather than read as zero
swaps.

Liquidity is the wrong ranking. The deepest pool is the one every bot reads first,
and an edge there is gone before a transaction is built. The board ranks by
**neglect**, measured over a window (72 hours by default):

| Input | Measured from | Why it matters |
| --- | --- | --- |
| Swaps per hour | `Swap` logs | the cheapest signal of attention |
| Distinct traders | `tx.from` of up to 40 sampled swaps | the `Swap` sender is the router, so it says nothing |
| Last swap above $100 | event amounts × Aave oracle, then the block timestamp | a pool nobody moves size through is where an edge survives |
| Depth | pool token balances, priced by the Aave oracle | a quiet pool that cannot absorb the trade is empty, not quiet |
| Fee vs neighbour | the cheapest other fee tier on the same pair | a dearer pool with less flow is the spare |
| Known winner touched | `data/winners.txt` ∩ sampled `tx.from` | those addresses are the orderflow this keeper cannot beat |

The score is 0–100, higher is quieter: `rate` up to 40 (log scale, so 1 vs 10
swaps/hour matters more than 100 vs 110), `diversity` up to 20 (strangers per
swap — a pool only a market maker trades is inventory, not opportunity),
`staleness` up to 20 (time since the last $100 swap, saturating at a day), `fee`
up to 10, and a **−60 penalty** when a known winner traded there.

Three exclusions, each named in the output:

- **`contested`** — winner-touched, or more than 120 swaps/hour. Dropped, not
  ranked low.
- **`illiquid`** — depth below $25,000.
- **quiet but unranked** — pools below the scan depth ($5,000 of token balances)
  are reported with their depth and never given a flow number they do not have.
  A pool that cannot absorb the smallest trade the keeper would consider has no
  flow worth spending 130 log reads to measure.

Divergence is a log return between pools on the same pair, in bps, measured from
each pool's own `sqrtPriceX96` at the end of the window and normalised so both
quote the same direction. Log returns are used because a plain ratio makes a
0.2 % gap read as 20.02 bps one way and 19.98 the other, which would turn
arithmetic into an asymmetry.

### Coverage, stated plainly

- Pools are every pair among the **discovered assets** (the Aave reserve list) at
  the factory's four fee tiers. The factory holds thousands of pools in assets
  this keeper can never be paid in; scanning them costs days and yields no route.
- Flow is measured on **Uniswap V3** only — that is where the keeper's swap leg
  executes today. V4 pools are discovered for flash liquidity but not scored for
  competition.
- `eth_getLogs` is read in 1,000-block windows because the public endpoint returns
  partial results past that; a 72-hour window is 130 reads per pool, read eight
  at a time.
- Distinct traders are a **sample** of up to 40 swaps per pool, not every swap.

## The rolling book (`src/pool-book.ts`) and the spread z-score (`src/dislocation.ts`)

A snapshot says what a pool did today; the keeper needs what it is doing now
against what it usually does. `PoolBook` keeps a bounded event ring per pool and
computes 1 m / 5 m / 1 h / 24 h windows from it: swaps, volume, imbalance, price
velocity in bps/min, realised volatility in bps, and blocks and milliseconds since
the last swap above $100. A gap in the stream and a venue that stops are first
class: an empty window still reports `gapMs` from its newest event, so a silent
RPC never looks like a quiet pool. Memory is capped at 512 events per pool and
128 pools — about 65k events, roughly 8 MB, and the same order of magnitude on
disk.

`SpreadBook` keeps at most 240 observations per pair and reports the spread's
z-score against its own recent mean and standard deviation. The states are named
because each one otherwise looks like a signal: `warming` (too few samples),
`stale-venue` (no recent observation), `noise` (standard deviation under 2 bps, or
z inside ±3), `dislocated`. The signal then has to clear the same cost gate, so a
three-sigma gap smaller than its fees is `edge-below-cost`.

## The cost gate (`src/route-plan.ts`)

Arithmetic in bps of the debt, so it does not depend on the notional:

```text
costBps       = flashFee + poolFee + slippage + gasBps
netBps        = bonusBps − costBps
floorMargin   = bonusBps − poolFee − slippage − floorBpsOfDebt
```

`floorMargin < 0` is `floor-unreachable`: the contract's own floor is a revert
condition, and no amount of gas saving fixes it. `netBps ≤ 0` is
`cost-above-bonus`. Gas is converted with `gasUsd / debtUsd × 10 000`, so the same
gate rejects a $300 trade at $55.79 of gas and passes a $2,000 one.

`planRoutes` multiplies providers by quiet pools and keeps every pair that clears
all three checks, ranked by net. Rejections keep their stage and rule:

| Rule | Stage | Meaning |
| --- | --- | --- |
| `gas-above-per-trade-cap` | gate | worst-case gas exceeds `maxGasUsd` before any pool is considered |
| `asset-not-offered`, `size-too-small`, `fee-above-cap` | provider | the flash leg |
| `pool-contested`, `pool-illiquid`, `pool-too-shallow` | pool | the swap leg |
| `floor-unreachable`, `cost-above-bonus` | gate | the arithmetic |

## What the sample said (block 67,296,474, 9 h sampled)

- 117 pools exist among discovered assets; 24 have at least $5,000 of depth; 18
  survive the ranking as quiet and funded; **6** show at least 10 bps of
  divergence from their pair's reference pool; **14 of 18** clear the cost gate
  at a $2,000 debt.
- The book signal fired 1,470 times and cleared the gate every time. That is not
  selectivity: the rule's threshold and the gate are both loose enough that more
  than half the sampled swaps qualify — **it is decoration, and it is not wired**.
- The spread z-score fired 29 times out of ~4,900 evaluations (0.6 %), with
  `noise` 4,593 and `edge-below-cost` 208. Selective, but **0 of 29 fired on a
  known winner**.
- That zero does not convict the signal: none of the three addresses in
  `data/winners.txt` appears among the sampled `tx.from` at all, so this sample
  cannot say whether the z-score finds winners. It says the test was not
  exercised. Until a sample contains a winner, the signal stays instrumentation.

## The route executor (`contracts/FlashLiquidator.sol`)

A route is one provider and up to four legs. The provider is chosen by the
planner — cheapest that can cover the size — and the contract is told which one;
it never guesses. Repayment is the fee the provider quotes during the callback,
not a constant: Aave's `premium`, Balancer's `feeAmounts[0]`, a V3 pool's
`fee0`/`fee1`, zero for Morpho. Aave is the one provider that pulls after the
callback returns, so it gets an allowance; every other provider is paid inside
the callback.

The bounds are measured once, on the final balance: `minOut` is the asset the
route must return with the borrowed principal excluded, and `minProfitUsd` is
converted through the Aave oracle and added to the fee. Per-leg slippage is zero
on purpose — a leg through a thin pool is fine if the route as a whole delivers.

Refusals are named and tested: `UnknownProvider`, `AssetNotOffered` (read from the
provider's own size, not a list), `AmountAboveProviderSize` (with both numbers),
`TooManyLegs` (four), `BadLegs`, `BadPool` (a V3 pool the factory does not map to
that pair and fee), `DynamicFeeUnsupported`, `UnsupportedHook`, `BadRoute`,
`NotProfitable`, `DeadlineExpired`, `Paused`, `NotOperator`, `NotProvider`,
`NotPending`.

The fork suite runs against the real Base Aave Pool, Balancer Vault, Morpho Blue,
V3 factory and V4 PoolManager. No V4 pool exists for these assets at `hooks = 0`
on Base — that is what `npm run universe` found — so the V4 test seeds a real
pool at `(WETH, USDC, 500, 10, no hooks)` through the live PoolManager and trades
through it; the manager, swap, settle and take are the real contracts, only the
liquidity is the test's. Measured `execute` gas in the fork trace: **595,498** for
the two-leg Aave route, **491,821** for the same legs financed by Balancer,
**714,004** for the three-hop, and **579,600** for the Aave route with a V4 leg.
The Aave premium is 5 bps and the accounting around it costs ~104k gas more than
Balancer's zero-fee path on the same two legs.

`fixtures/route.json` holds the canonical `abi.encode(route)` and calldata.
`tests/route-encode.test.ts` re-derives it from the fixture's fields,
`contracts/test/RouteExecutor.fork.t.sol` decodes it and re-encodes its own
struct, and `planRoutes` attaches the same calldata to every route it keeps when
the caller supplies an execution context. Drift fails a test, not a trade.

## Every path (`npm run paths`)

`npm run pools` measures pools. `npm run paths` prices **routes**: every cycle of
2–4 hops in the swap graph among the discovered assets, over every V3 fee tier.
The graph is 120 directed edges at the sampled block; three-hop enumeration is
868 cycles. Each hop is priced locally from `slot0` and in-range liquidity
(`src/v3-math.ts`, Uniswap's SqrtPriceMath), so the whole graph costs one batch of
reads instead of one call per path. The top candidates are then confirmed against
the on-chain QuoterV2, and only a route the quoter agrees with is reported.

Two filters keep the confirmation budget for real trades: a two-hop round trip
through one pool is skipped before pricing (it pays the same fee twice), and a hop
that claims more than 5 % price improvement is dropped as a quote crossing ticks
with no liquidity behind it — 806 of the 868 cycles were that at the sampled
block. The command reports `implausible`, `quoterRejected` and the best confirmed
route; `--until-profit` rescans on an interval and exits on the first pass with a
positive net.

The local quote is exact to the wei when the swap stays in range — pinned against
QuoterV2 at block 67,319,435 — and wrong when it crosses, which is why the quoter,
not the arithmetic, is what a route is reported from. At $1,000 notional and
block 67,321,198 nothing confirmed a profit: the best confirmed route lost 9,071
bps, because the thin stable pools the graph includes cannot absorb $1,000. The
command is the search; the answer today is "no", with the number.

## The feed (`npm run feed`)

`src/event-feed.ts` subscribes per pool and feeds the same book and spread
tracker the scan does, with per-pool exponential reconnect (250 ms to 30 s),
`degraded` while retrying, and `stale` when a pool has been silent past 60 s.
`scripts/feed.ts` takes the pools from the board that diverge by at least 10 bps
(six at the sampled block), requires a keyed endpoint, and prints one health
line every five seconds: `feed ok: 6 pools, 2,890 events, stalest 1.2s`.

## What is wired, and what is not

The decision path is wired: the universe, the board and the gate are the same
modules the tests pin, and the keeper already reads the contract's profit floor at
boot and enforces the policy caps at the signing boundary. The rolling book and
the z-score are **not** wired: they are measured, tested offline, and reported by
`npm run pools`, but nothing in the send path consults them, because the sample
above did not show either earning it.

What is **not** wired is the keeper's send path: it still calls the original
single-source `liquidate`, because `RouteExecutor` has no deployment address yet
and nothing here is signed. The planner now emits the `execute` calldata and the
fork suite proves that calldata executes, so switching the keeper over is a
deployment address and one call site, not a design change. The feed is a script,
not a keeper loop. Read the ranked routes as the
search space that has been measured, not as trades the current contract can place.
