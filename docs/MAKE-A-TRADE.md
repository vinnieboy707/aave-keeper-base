# Make a trade happen — 10 December 2026

Measured, read-only, free. Window: blocks 55,468,661–68,428,661 (30 days) on
`base-rpc.publicnode.com`. Script: `npm run make:trade` (`scripts/make-a-trade.ts`).
Nothing was signed, sent or keyed.

**4,383 `LiquidationCall` events from 155 liquidators. $244,578 of bonus inside
the $2,500 per-trade cap that was in force in this window.** Gas is 1,140,000 at
the tip named in each row; swap cost is 7 bps of the seized value.

The $2,500 is the cap at the measurement (`maxDebtToCoverUsd`). `policy.json`
carries `5000000` since the 11 Dec 2026 raise, pinned by `APPROVED_LIMITS` in
`src/readiness.ts`, so the counts below describe what a small ticket could reach,
not the current ceiling. The floor figures are v1's; see §4.

## 1. The floor: it blocks 98% of the month

Counts are per month, because the window is one month. "Clears" means the net
after gas and swap is at least that many bps of the seized value, at least $5,
and the gas is under $60.

| Floor | Clears at a 15 gwei tip | Median net | Clears at a 0.3 gwei tip | Median net |
| --- | --- | --- | --- | --- |
| 500 bps | 82 | $138 | 1,532 | $104 |
| 300 bps | 1,756 | $98 | 2,734 | $87 |
| 200 bps | 2,106 | $95 | 2,734 | $87 |
| 100 bps | 2,230 | $84 | 2,734 | $87 |
| 50 bps | 2,246 | $84 | 2,734 | $87 |

The v1 contract's 500 bps floor is above the whole bonus on the collateral types
that pay 5%, so 98% of the month reverts by arithmetic, not by price. One step
to 300 bps admits 1,674 more events; 100 bps admits 2,148. On the contracts live
today the floor is **1 bps of the debt repaid** (mainnet `minProfitBps`, m355 live read 2026-12-25 11:54 PST at block 26,709,586; the 12 Dec 2026 read was 10), which every row of this table clears — so the column is history,
not a live constraint.

## 2. The speed: the market survives the keeper's 2.9 seconds

A sample of 800 events was read at block +1, +2 and +15. Block +15 is about 3
seconds: this keeper's measured detect-to-send path.

| Still liquidatable | Events | Share | Per month |
| --- | --- | --- | --- |
| Next block (+1) | 38 / 800 | 4.75% | 208 |
| Two blocks (+2) | 38 / 800 | 4.75% | 208 |
| The keeper's +15 | 33 / 800 | 4.13% | 181 |

So the race is lost in the first block for 95% of liquidations, and the 181 that
survive are not a speed problem: another bot did not want them either.

## 3. The venue: Aave only

| Venue | Path in the deployed contract | Verdict |
| --- | --- | --- |
| Aave V3 | `liquidate` → `pool.liquidationCall` | **the only one** |
| Morpho Blue | provider id 3 in the universal `FlashLiquidator` source; not deployed on any chain yet, so not wired to the keeper's send path | owner deploy + `configureUniversal` enable on the chain, no money |
| Compound III | no code at all | 1–2 weeks of work, no money |

Venues other than Aave this contract can take today: **0**. Their numbers are not
measured here; the 7-day counts are 4 Morpho and 40 Compound events with 0
liquidations.

## 4. Recommendation: lower the floor to 100 bps

Ranked by dollars per month at the $2,500 cap, with the arithmetic shown.

| Rank | Change | Work | Winnable events/month | Dollars/month at full capture |
| --- | --- | --- | --- | --- |
| 1 | Floor 500 → 100 bps | One owner transaction, about 5 minutes | 5 → 99 (+94) | **+$9,118** |
| 2 | Morpho through `FlashLiquidator.execute` (provider 3) | after the universal deploy | not measured for free | unknown |
| 3 | Loop inside one block | 1–2 weeks, and a paid stream | +27 at most | about +$2,600, uncertain |

**Arithmetic.** Only the 208 events that survive a block can be won by a keeper
that needs seconds. At 500 bps, 5 of them clear the floor: 5 × $78 = $390/month.
At 100 bps, 99 of them do: 99 × $97 = **$9,603/month**; the change is worth
**+$9,118/month**. At half capture it is +$4,559/month.

Speed is third because 33 of the 38 next-block events were still open at +15
blocks. Getting faster buys the 5 that closed, worth about $390/month, and the
4,175 first-block events need a private stream a free RPC cannot provide.

**The owner call, already made, and read again on 13 Dec 2026:**
`setMinProfitBps(uint256)` holds **10** on the live v4
(`0xb157626af1AFC4438222895540Fad665D97C807d`), the only contract this page names.
On it the floor is a share of the debt repaid, not of the seized collateral, so a
5% bonus clears 10 bps with about 490 bps to spare. The 94-event gain above is a v1
arithmetic result and has not been re-measured against v4. The addresses of the
superseded deployments are in [spec/keeper.spec.json](../spec/keeper.spec.json).

If the owner changes the floor and `PROFIT_FLOOR_BPS` is unset, both the keeper
and `npm run preflight` adopt the chain's `minProfitBps` with no env edit. If
`PROFIT_FLOOR_BPS` is set to a different value, `npm run preflight` reports the
drift as `minProfitBps: on chain N, expected M` and the keeper refuses to start.
That is the check working: set `PROFIT_FLOOR_BPS=N` in the same place
`FLASH_LIQUIDATOR` is set, or delete it to adopt the chain value. The built-in
`DEFAULT_PROFIT_FLOOR_BPS` in `src/config.ts` is 1, the owner's target.

## What is not measured here

- Morpho and Compound liquidation counts: not re-measured; the counts above are
  the owner's 7-day numbers.
- Whether a winnable event stays open for a whole minute: +15 blocks is the
  longest read, and 33 of 38 survived it.
- A capture rate: the dollars assume every winnable event is won. At 50% they
  halve.
