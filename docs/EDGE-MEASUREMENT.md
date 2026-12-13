# Edge measurement — what the chain says about winning a liquidation

> **Log-completeness caveat.** Every figure below comes from `eth_getLogs` calls
> limited to 1,000 blocks. Wide ranges are not safe on public endpoints: a
> 40,000-block call to the same provider returned **partial results with no
> error**, which produced a 7-day scan counting 3,799 events and a 30-day scan
> counting 4,414 — fewer events over a longer window, which is impossible. Those
> runs are discarded. The numbers here cover three days, were produced
> independently by two providers that agree block-for-block on the count, and
> say nothing about any period older than the window below. A rate quoted off a
> wider range is not a measurement.

## What was measured

- **Window:** blocks `65 952 426`–`67 248 426`, 4–7 December 2026 (72 h).
- **Events:** 3,278 `LiquidationCall` logs on the Aave V3 Base pool
  `0xA238…d1c5`.
- **Reconciliation:** `gateway.tenderly.co/public/base` and
  `base-rpc.publicnode.com` returned the same total and the same per-day split —
  **1,925 / 1,335 / 18** — read in independent 1,000-block windows.
- **Sample:** every 9th event (365) enriched with its transaction receipt, its
  block's `baseFeePerGas`, the collateral's `liquidationBonus` and the oracle
  price, so the tip and the gas cost are the winner's actual numbers rather than
  an estimate.
- **Bias to read first:** 3,260 of 3,278 events fall in two cascade days. The gas
  and tip levels below are *cascade* levels. The ratios were stable against two
  earlier, differently-broken samples (latency share 47 % and 51 %; cap-and-floor
  18.4 % and 16.7 %), which is the only reason to trust them at all.

## The three numbers

| Measure | Share of events | Share of bonus value |
| --- | --- | --- |
| Won at a tip ≤ 1.5 gwei (a latency win) | 51.2 % | **8.0 %** |
| Won at a tip ≤ 15 gwei | 84.4 % | 58.2 % |
| Gas cost within the `$25` per-trade cap | 65.8 % | 18.4 % |
| Clears both the `$25` cap and the 500 bps floor | **16.7 %** | 10.8 % |

The `$25` figures are the caps **in force when this was measured**. `maxGasUsd`
is now `$60` and `maxPriorityFeeGwei` is `15` (7 December 2026, `policy.json`), so
the middle two rows describe a smaller slice than the policy now admits: any
event whose worst-case gas is between $25 and $60 moves into the addressable
set, and that band was not re-measured here.

The floor row moves differently. It measured **v1**, whose 500 bps floor is a
share of the seized collateral. The live v4 contract prices the floor at **10 bps
of the debt repaid** (chain read 13 Dec 2026), and v3 and v2 hold 10 as well, so the
58.4 % a v1 floor rejected by construction is not floor-locked by the contract
the keeper calls today. The 16.7 % is a v1 number and is kept as one.

Median debt $559, p75 $1,789. Gas paid by the winner: median $2.24, p75 $63.79,
p90 $112.42. Collateral mix: 224 events at 500 bps, 133 at 600, 7 at 750, 1 at
850.

## The shelf at 15 gwei

The tip the winner paid, in whole gwei, over 365 sampled wins:

| Tip (gwei) | 0 | 1 | 2 | 3–7 | 15 | 16–19 | 20 | above 20 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Events | 155 | 32 | 15 | 18 | **77** | 17 | 21 | 20 |

p50 is 1.28 gwei and p75 is **exactly 15.00**. That is not a smooth market: it is
two regimes with a hard edge. Below the shelf, 155 of 365 winners paid a tip that
rounds to zero — those are races won by arriving first, not by paying more. At the
shelf, a cluster of bids sits on one number, which is what a competitive clearing
level looks like when several bots solve the same gas calculation.

## Cascade timing

Mean arrival is 45.5 events per hour. The busiest hours were 105 (5 Dec 12:00),
86 (4 Dec 22:00) and 53 (4 Dec 23:00). Displacement is real but narrow: the top
three hours hold 7.4 % of the window's events in 4.2 % of its time. Cascades are
when the value moves, and they are also when tips are at their highest — the two
effects work against each other.

## What this says

**Being early is the cheap slice.** Half of all wins happen at a tip that rounds
to zero, and together they carry 8 % of the bonus. Arriving first wins you the
small, uncontested liquidations.

**The money is bought with gas.** 84 % of wins clear at ≤ 15 gwei and carry 58 %
of the value; the shelf itself is where the contested liquidations settle. At
2.5 M gas, 15 gwei costs **$55.79** at ETH $1,487.68 — more than twice the `$25`
`maxGasUsd` cap that was in force when this was measured. The policy now allows
`$60` and a 15 gwei tip, so it no longer forbids that bid; whether the keeper
*reaches* the auction is a latency question, answered no at ~14.5 blocks in
[PROFIT-AUDIT-REAL.md](PROFIT-AUDIT-REAL.md#3-how-many-of-those-events-could-this-keeper-have-won).

**And on v1 the floor removed most of what is left.** 58 % of sampled events
carry a 500 bps bonus, which against v1's 500 bps floor on seized collateral is a
−25 bps margin: it reverts by construction. Only 16.7 % of events cleared both
the cap and that floor. *(The live contract is v4 since 11 Dec 2026, block
69,192,819, and prices the floor at 10 bps of the debt repaid, as do v3 and v2 —
chain read 13 Dec 2026 — so this class clears it; the 16.7 % has not been
re-measured against any of the three.)*

Measured, dated, and bounded by the window: this is a market where the keeper is
competitive only on the 8 % of value that is uncontested. That is a strategy
statement, not a bug. Changing it is a decision for the owner of
[`policy.json`](../policy.json) — the caps and the contract's floor are money
limits and were deliberately left untouched here.

## Where the numbers come from

The scan is read-only: `eth_getLogs` in 1,000-block windows, `eth_getTransactionReceipt`
and `eth_getBlockByNumber` per sampled event, and `eth_call` for the oracle price
and reserve configuration. No transaction was signed and nothing was deployed.
The wider profitability picture this sits inside is in
[PROFIT-AUDIT-REAL.md](PROFIT-AUDIT-REAL.md); the limits themselves are described
in [POLICY.md](POLICY.md).
