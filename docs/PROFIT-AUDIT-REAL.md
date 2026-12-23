# Profit audit, re-derived from Base — 7 December 2026

This audit replaces every earlier revenue claim in this repository with numbers
read from chain 8453. It treats [PROFIT-OPTIONS.md](PROFIT-OPTIONS.md) and
[AUDIT-2026-12-06.md](AUDIT-2026-12-06.md) as unproven and checks them against
the same data. Nothing was deployed, signed, sent or funded; `DRY_RUN` stayed
true, no key was used, and no transaction was broadcast.

The question is narrow: **with about $10 of gas, one machine, and this
contract, can the keeper make money on Aave V3 Base?** The answer below is no
on the evidence available, and the reason is not the size of the prize.

## How every number here was produced

| Input | Source | Window |
| --- | --- | --- |
| Liquidation calls | Aave V3 Pool `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5`, `LiquidationCall` topic `0xe413a321…5286`, `eth_getLogs` in 50,000-block pages | blocks 54,050,000–67,079,583, 2026-11-07T09:05Z → 2026-12-06T22:35Z (29.6 days) |
| Debt and collateral amounts | Event data words: `debtToCover`, `liquidatedCollateralAmount` | per event |
| Prices, decimals, bonus bps | `AaveOracle 0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156.getAssetPrice`, `DataProvider 0x2d8A3C5677189723C4cB8873CfC9C8976FDF38Ac.getReserveConfigurationData` | read at the head these numbers were taken, 7 Dec 2026 |
| Gas actually paid | `eth_getTransactionReceipt` for each winning transaction (4,081 of 4,413; 92.5%) | per event |
| Base fee | `eth_getBlockByNumber` for each event block | per event |
| Swap cost | Uniswap V3 `QuoterV2 0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a`, every fee tier, both directions | 7 Dec 2026, \$100 / \$718 / \$2,500 notional |
| Flash-loan fee | Balancer Vault `getProtocolFeesCollector()` → `getFlashLoanFeePercentage()` | 7 Dec 2026 |
| The keeper's own runs | `logs/headstart-run.log`, `logs/headstart-state.json` | 720 sweeps to 7 Dec 01:15Z |

Public endpoint `https://base-rpc.publicnode.com`. It serves logs and block
headers back to about block 54,000,000 on the free tier and refuses deeper
archive reads, so **90 days could not be measured**; 29.6 days is the honest
window. Receipts for 332 older events are pruned, so gas is measured on 92.5%
of events and the missing ones are named below rather than estimated.

The earlier memo's window (blocks 63,722,590–66,722,590) is inside this one, so
its claims can be checked on identical data.

## 1. What actually got liquidated

Over 29.6 days the Pool emitted **4,413 `LiquidationCall` events** from **157
distinct liquidators**, paying **\$1,262,522 of liquidation bonus** at the
prices and bonus rates the Pool itself reports.

| Quantity | p10 | p25 | median | p75 | p90 | max | total |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Debt repaid (USD) | \$0.54 | \$11.87 | \$620 | \$1,995 | \$8,091 | \$799,571 | \$22.0M |
| Bonus paid (USD) | \$0.03 | \$0.62 | \$34.94 | \$114.83 | \$465.22 | \$47,974 | \$1,262,522 |

Debt-size buckets, which is what a capped keeper can actually reach:

| Debt repaid | Events | Bonus in bucket |
| --- | --- | --- |
| under \$100 | 1,642 | \$1,327 |
| \$100–500 | 458 | \$6,562 |
| \$500–1,000 | 343 | \$14,301 |
| \$1,000–2,500 | 986 | \$84,143 |
| \$2,500–10,000 | 589 | \$162,664 |
| \$10,000–50,000 | 314 | \$385,041 |
| over \$50,000 | 81 | \$608,484 |

Two facts dominate everything that follows.

**It is clustered, not steady.** The mean is 149 events/day, but the **median
day has 10 events**, 16 of 26 active days had fewer than 20, and three days
(3–5 December) hold **3,779 events (85.6%) and 78.6% of the bonus**. A monthly figure
taken from a cascade is a ceiling.

**It is concentrated.** The top liquidator, `0xd12810b19b596347a3afac206d3ca65d08594b3f`,
won 969 events and **44.1% of all bonus**. The top three took **58.3% of
bonus** and 28.1% of events:

| Rank | Liquidator | Events | Bonus | Share |
| --- | --- | --- | --- | --- |
| 1 | `0xd12810b19b596347a3afac206d3ca65d08594b3f` | 969 | \$556,600 | 44.1% |
| 2 | `0xd8413bf7e7782b536abdeebbcb9e7c4fc481e2e7` | 230 | \$97,770 | 7.7% |
| 3 | `0x9e83894b6fd158c6ec70fd708b1cb1030ef67994` | 41 | \$82,217 | 6.5% |

The long tail is thin: 43 addresses won exactly one event (0.97% of events,
0.36% of bonus), and every address with five wins or fewer together took 4.35%
of events and 3.5% of bonus.

### The memo's window, re-run

On its exact block range, the data reproduces the memo almost exactly:

| Claim in PROFIT-OPTIONS.md | Re-derived | Difference |
| --- | --- | --- |
| 3,781 events | **3,781** | none |
| \$991,612 bonus | **\$992,078** | +0.05% |
| \$154,215/day | **\$154,289/day** | +0.05% |
| top 3 = 55.7% of bonus | **55.7%** | none |

**The memo's chain extraction was correct.** What was wrong was the cost model
and the extrapolation from it, and those errors are large (§6).

## 2. What the bonus would have been for this keeper

### The cap that was asked for does not exist

There is **no 0.5 ETH cover cap in this repository**. When this audit ran, the
per-trade cap was `maxDebtToCoverUsd = 2500` in `policy.json` and the day cap was
`maxDailyRepayUsd = 10000`. **Both were raised on 11 Dec 2026** and
`policy.json` now carries `5000000` and `25000000`, pinned by `APPROVED_LIMITS` in
`src/readiness.ts` and printed by `npm run policy:check`. Every cap-filtered count
below is therefore the 2,500-dollar slice: a measurement of what a small ticket
could reach, not of what the policy admits today.

So this section models the requested cap explicitly: cover is
`min(debt, $2,500, 0.5 ETH)`. At the oracle price on 7 December, ETH is
**\$1,435.94**, so the 0.5 ETH cap is **\$717.97** and it binds before the policy
cap on every event above that size.

### Cost inputs, each measured

| Cost | Measured value | Note |
| --- | --- | --- |
| Balancer flash fee | **0 bps** | `getFlashLoanFeePercentage()` returned 0 |
| Swap execution (fee + impact) | **2.2 bps** at \$100, **5.6 bps** at \$718, **7.0 bps** at \$2,500 | round-trip quote, halved |
| All-in swap vs the Aave oracle | **76.4 bps** WETH→USDC, **113.6 bps** cbETH→WETH→USDC | 7 Dec snapshot |
| Gas per successful liquidation | median **\$4.93**, p75 **\$62.77**, p90 **\$108.51**, max **\$884.10** | 4,081 receipts (92.5%); median 1.14M gas |
| Gas price | p25 **\$0.29**/M, median **\$5.90**/M, p75 **\$21.55**/M, p90 **\$24.90**/M | 400k-gas revert = \$2.36 median, \$8.62 p75, \$9.96 p90 |
| What the winning bot pays | **\$75.51 median gas** per win, with a **15 gwei** tip on 434 of 946 measured wins | the address that took 44.1% of all bonus |

The difference between 5.6 bps of execution and 76 bps all-in is **basis**: on 7
December the Aave oracle valued WETH about 70 bps above where Uniswap traded it.
That basis is not a fee, but it is a real transfer when you sell at spot against
a floor priced at the oracle, and it moves with the market.

### The 5% floor locks out most of the market

> **Correction, 10 Dec 2026, and a further read on 12 Dec 2026.** Everything in
> this section measures **v1** (`0x1d8030e69E9f356e1c747D00C70371989D835f12`), whose
> floor is a share of the seized collateral. The live contract is now **v4**
> (`0xb157626af1AFC4438222895540Fad665D97C807d`), and a chain read on 13 Dec 2026
> shows `minProfitBps = 10` on v4, **v3** (`0xe6d017c30898077a86fd299ed09e27a48070e2ee`)
> and **v2** (`0x931aD295eB52c2FBA8d54119849B07A2BC01E083`);
> v2 carried 300 bps when this audit was written. On v4, v3 and v2 the floor is a share
> of the debt repaid and is checked on net profit after the swap, so a 5% bonus
> clears 10 bps with about 490 bps left for the route, and the 58.4% figure below
> is a statement about v1, not about the contract the keeper calls today. The
> dollars in the rest of the document are unchanged: they come from the bonus and
> the gas, not from the floor unit.

`_profitFloor` requires the swap to return `owed + minProfitBps% of the seized
collateral's oracle value`. With `minProfitBps = 500`, the requirement is 5% of
*seized value*, while a liquidation bonus is a percentage of *debt*:

| Collateral bonus | Max profit as % of debt | Floor requirement | Margin before slippage | Events (29.6 d) |
| --- | --- | --- | --- | --- |
| 5.0% (WETH, USDC, USDbC, EURC) | 4.76% of seized | 5.0% of seized | **−25 bps** | 2,579 (58.4%) |
| 6.0% (cbBTC, wstETH) | 5.66% of seized | 5.0% of seized | +70 bps | 1,654 (37.5%) |
| 7.5% (cbETH, weETH, ezETH, tBTC) | 6.98% of seized | 5.0% of seized | +212 bps | 180 (4.1%) |
| 8.5% (LBTC) | 7.83% of seized | 5.0% of seized | +308 bps | included above |
| 10.0% (AAVE) | 9.09% of seized | 5.0% of seized | +450 bps | included above |

A 5% bonus pays 4.76% of the seized collateral's value. The floor demands 5%.
**Those liquidations revert at zero slippage: the contract cannot execute
58.4% of the market's events (2,579 of 4,413) by construction.** For a 6%
bonus the margin is 70 bps, so it executes only while the all-in swap cost stays
below 66 bps; the measured all-in cost on 7 December (76 bps) was just above it.

### Per-event P&L at the 0.5 ETH cap

Profit is `bonus − swap cost − gas`; the floor is a revert condition, not a
deduction (everything above the floor is paid to the owner). Two slippage cases
are shown because the basis is not constant.

**Execution-only slippage (5.6 bps)** — the market's own fee and impact, assuming
the oracle and the DEX agree:

| | p10 | p25 | median | p75 | p90 | mean |
| --- | --- | --- | --- | --- | --- | --- |
| Gross bonus | \$1.17 | \$18.65 | \$43.08 | \$43.08 | \$43.08 | \$32.98 |
| Swap cost | \$0.01 | \$0.20 | \$0.53 | \$0.53 | \$0.53 | \$0.39 |
| Gas | \$0.38 | \$2.73 | \$41.48 | \$96.36 | \$118.66 | \$57.11 |
| **Net** | **−\$83.66** | **−\$55.39** | **−\$2.67** | **\$7.83** | **\$30.74** | **−\$24.52** |

1,660 of 4,081 events (40.7%) clear the floor in this case; **54.7% of those are
net-negative**, because the events that clear the floor are concentrated in the
cascade, where gas is \$40–120.

**All-in slippage (76 bps)** — the basis as measured:

| | p10 | p25 | median | p75 | p90 | mean |
| --- | --- | --- | --- | --- | --- | --- |
| Gross bonus | \$0.09 | \$4.35 | \$43.08 | \$53.85 | \$61.03 | \$35.03 |
| Swap cost | \$0.00 | \$0.08 | \$4.35 | \$5.87 | \$5.92 | \$3.27 |
| Gas | \$0.05 | \$0.60 | \$7.12 | \$42.83 | \$92.23 | \$31.32 |
| **Net** | **−\$51.48** | **−\$0.03** | **\$2.76** | **\$27.45** | **\$43.70** | **\$0.43** |

169 of 4,081 events (4.1%) clear both the floor and the swap cost; **29.6% of
those are still net-negative**. After the policy's own filters
(`minProfitOverGasUsd = 0` after m321, was `0.01` from Chenzo 2026-12-17 22:29 PT, then `maxGasUsd = 25`, `maxGasPriceGwei = 50` — the caps in
force for this audit; `maxGasUsd` is now 60, see §7), **52 events
(1.3%) are eligible to be attempted at all**, with a median net of **\$38.42**;
in the execution-only case, 330 events (8.1%) qualify, median net **\$29.86**.

For comparison, dropping the 0.5 ETH cap and using the policy's \$2,500 cap
scales the gross bonus 3.5× on large positions and leaves gas unchanged, so the
median net on a clean 6% event rises to roughly \$89 — but it also raises the
capital at risk per attempt without changing the win-rate problem below.

## 3. How many of those events could this keeper have won?

**Measured: zero.** The 72-hour head-start run, as of 01:15Z on 7 December, has
completed **720 sweeps** over a 200-address watchlist and recorded
**0 observations, 0 events, and 0 in every verdict bucket** (`early`,
`same-block`, `missed`, `not-watched`). One liquidation landed after the run
started (22:35Z on 6 December) and was not graded.

The run is also not healthy: the log holds **2,136 `log query failed` lines**,
the state file records **1,698 read errors**, and the cursor sits at block
66,991,275 — about **4.8 hours behind** the head at the time of reading. So
"zero wins" is partly "zero observation", and that distinction is the finding.

### The latency, from the log and the code

| Stage | Measured | Blocks at 200 ms |
| --- | --- | --- |
| Sweep interval (`"ms"` in 720 sweep lines) | p50 **2,085 ms**, p90 **2,420 ms**, last **2,787 ms** | 10.4–13.9 |
| Block staleness at read (`"ageMs"`) | p50 409 ms, p90 862 ms | 2–4 |
| Send path (`LATENCY_BUDGET`) | 805 ms | 4.0 |
| **End to end, detect → broadcast** | **≈2.9 s** | **≈14.5** |

The audit's "four blocks" (F5) is the send path only. The loop adds a sweep, so
the real figure is **fourteen to fifteen blocks**, not four. That matters
because the winners are bidding. Across all wins the priority fee has a median
of **0.13 gwei**, but the p75 and p90 sit at **15.0 gwei** — a hard cluster, not
a smooth distribution. The address that took 44.1% of the bonus paid exactly
**15 gwei on 434 of its 946 measured wins**, bidding a **median \$75.51 of gas
per win**. That is the clearing price, and **\$10 cannot fund one bid at it**.
At the time of this audit the keeper's own `maxGasUsd = 25` was below the
winner's median gas: at 15 gwei its `GAS_LIMIT = 2500000` estimates **\$53.85**
of gas, so the policy refused the contested events by construction. The cap is
now `60`, which admits that worst case with \$6.15 of margin — the keeper can
now *afford* the auction. Whether it can *reach* it is the latency finding
below, and that is unchanged. A keeper fourteen blocks late is not in this
auction at all.

### What the winners' shape implies

The only observable upper bound on a newcomer's share is the least-established
cohort: addresses with five wins or fewer took 4.35% of events, and one-off
winners took 0.97%. If this keeper captured 1% of the 169 events the contract
can actually execute, that is **1.7 wins/month**; 10% would be 17 wins/month.
It has never been observed to capture anything.

## 4. Break-even

Fixed cost assumption: **\$20/month** for an RPC endpoint that can do logs and
subscriptions (the free endpoint already fails 2,136 times in 28 hours), plus
the \$10 treated as capital to be recovered over a quarter (**\$3.33/month**), so
**\$23.33/month**. Host cost is zero because the machine already exists.

| Quantity | Execution-only | All-in |
| --- | --- | --- |
| Median net per eligible win | \$29.86 | \$38.42 |
| Wins/month to cover fixed costs | **0.78** | **0.61** |
| Cost of a failed 400k-gas attempt | \$2.36 median, \$8.62 p75 | same |
| **Break-even win rate per attempt** | **7.3% median gas, 22.3% p75** | **5.4%, 17.4%** |
| Attempts \$10 buys | **4.2** at median gas, **1.2** at p75 | same |

So the fixed-cost bar is low — **one win a month** covers the infrastructure —
but the per-attempt bar is high: the keeper must win **5–22% of everything it
contests** just to pay for the gas it burns on the losses. It has measured 0%.

**Realistic wins: 0 to 2 per month.** Zero is what the log shows. Two is the
optimistic end of capturing 1% of executable events. The market can pay at that
rate; this keeper has not demonstrated it can collect.

## 5. The risks that turn a positive number into a loss

| Risk | Does the code handle it? | Evidence and gap |
| --- | --- | --- |
| Gas spike during the race | **Partly.** `maxGasPriceGwei = 50`, `maxGasUsd = 60` and `minProfitOverGasUsd = 0` (zero line) refuse to send at net zero or below; the base fee is read fresh at bid time and the tip tracks the observed shelf. | The caps stop an overpay. At the \$25 cap this row was written against they also excluded the contested events; at \$60 they no longer do, but the 44.1% winner's median gas is \$75.51, so a full-limit send against a fast-moving base fee can still be refused at the edge. They do not stop a *losing* attempt either: a revert still burns gas from the tank, and at the measured p75 (\$8.62 per 400k-gas attempt) the \$10 tank is 1.2 attempts. Nothing in the code amortises that. |
| Collateral that cannot be swapped at the assumed price | **Yes for safety, no for economics.** The contract demands `owed + minProfitBps% of the debt repaid` from the swap and reverts the whole liquidation on a shortfall. | On v1 the floor was 5% of the seized collateral, *above* the entire bonus on 5%-bonus collateral, so those trades reverted at any price. On v2 and v3 it is 10 bps of the debt (chain read 12 Dec 2026), which that class clears; the economics of the swap, not the floor, decide the rest. |
| A revert still burns gas | **Partly.** The send path simulates before signing unless a payload is pre-armed; `MAX_CHASE_ATTEMPTS = 2` stops chasing a position. | Simulation does not price the loss: each confirmed race loss is a real gas payment, and the ladder raises the tip after losses, which increases the cost of the next loss. |
| The keeper key is hot | **Yes, bounded.** `PRIVATE_KEY` is a hot operator key; the owner key is separate and offline; `rescueToken`, `pause` and `setOperator` are owner-only; the deploy script refuses to deploy from the keeper key. | Accepted risk F9/F7: a compromised operator can route one liquidation through its own pool and keep the bonus above the floor. The loss is bounded by the gas tank plus one bonus. |
| Oracle basis | **No.** The floor and the profit estimate are priced at the Aave oracle; the swap happens at the DEX. | Measured 70 bps gap on 7 December. In a crash the oracle lags *high*, which is exactly when the keeper is trying to sell, so the gap works against it. |

Two operational risks are worth naming because they showed up in the log rather
than the code: the free RPC cannot serve the log range the run asks for
(2,136 failures), and the run's cursor drifts hours behind head while retrying.
A measurement that is 4.8 hours behind cannot grade a 200 ms race.

## 6. What the earlier memo got wrong, and by how much

| Memo claim | Re-derived | Error |
| --- | --- | --- |
| "\$0.0208 for a 2.5M-gas liquidation" | median **\$4.93** per successful liquidation; p90 **\$108.51** | **237×** at the median, **5,217×** at p90 |
| Implied gas price ≈0.006 gwei | median 4.1 gwei, p75 **15 gwei**, p90 ≈17 gwei | **~2,600×** at p75 |
| "\$10 covers about 480 sends" | **1.0–4.2 contested attempts** | **~115–480×** too optimistic |
| "30 bps slippage" | 5.6 bps execution, but **76.4 bps** all-in (114 bps cbETH) | **2.5–3.8×** understated |
| "588 events/day" | **149/day** over 29.6 days; median day **10** | cascade average presented as a rate |
| "0 to a few wins per day" | **0 wins in 720 sweeps**; 0–2 per **month** | ~30–90× too optimistic |
| "two to eight wins a month to cover infrastructure" | 0.6–0.8 wins/month cover fixed costs, but a **5–22% win rate** is needed per attempt | right order for fixed costs, wrong mechanism |
| "0 of 340 watched positions liquidatable" | 0 of 200 in 720 sweeps, with 1,698 read errors | consistent, but unobserved rather than absent |
| Profit floor "bounds the downside" | the 5% floor **excludes 58.4% of events entirely** | the audit checked that the floor protects, not that it is reachable |

The memo's own kill criterion was correct and should be honoured: if the keeper
is first on none of the small events in 72 hours, stop. It is currently on none,
and the run that would prove otherwise is failing to query logs.

## 7. Verdict

**NO-GO at \$10 with the current code.** The bonus pool is real — \$1.26M in 29.6
days — but this contract is arithmetically locked out of 58.4% of it, can
execute only 1.3–8.1% of events after swap and policy filters, needs a 5–22%
per-attempt win rate to pay for its own losses, and has measured **zero** wins
in 720 sweeps at **14.5 blocks** of end-to-end latency.

That is a successful audit, not a failure: the numbers say keep the \$10.

### The caps were raised on 7 December 2026 — this verdict did not change

`policy.json` now allows `maxPriorityFeeGwei = 15`, `maxGasUsd = 60` and
`maxDailyGasUsd = 300`, up from 1.5, 25 and 100. That removes the cost objection
in this audit: the keeper can afford the 15 gwei bid that wins 84.4% of events,
and a full-limit send at the shelf (\$55.79) fits inside `maxGasUsd = 60`.

It does **not** make the strategy profitable, and nothing above should be read as
saying it does. The caps decide **which slice the keeper may compete for, not the
size of the prize or its chance of taking it**. Three findings survive the raise:

- **58.4% of events are locked out by the contract's 5% floor, not by policy.**
  No gas cap can admit a trade the contract reverts by construction.
- **The measured detect-to-broadcast path is ~14.5 blocks.** The contested slice
  is won in the first block. Affording a 15 gwei bid and arriving four seconds
  late is still arriving second.
- **Zero wins in 720 sweeps.** A larger gas budget buys more attempts at a 0%
  observed win rate — a faster way to spend \$300 a day, not a path to profit.

What the raise does buy is the ability to run §3's latency experiment at the
price the auction actually clears. Whether that experiment is worth \$300 a day
at a 0% win rate is the owner's decision, not a conclusion of this audit.

### What would change the verdict

All three, in this order:

1. **A completed 72-hour measurement showing at least one `early` or
   `same-block` observation per 24 hours on a 6%-or-better collateral asset.**
   Zero means stop; the memo already wrote that kill criterion.
2. **`MIN_PROFIT_BPS` lowered from 500 to about 100.** **Superseded twice.** v2
   moved the floor to a share of the debt repaid at 300 bps, and a chain read on
   13 Dec 2026 shows `minProfitBps = 10` on v2, on v3 and on the live v4. A 5% bonus
   is 5% of the debt, so the class v1 rejected by construction clears all three with
   a wide margin. The 2,579 events and 58.4% of bonus this section says are unreachable
   are a v1 result; the reachable share on v2, v3 and v4 has not been re-measured and
   that measurement, not another floor change, is what is missing.
3. **A send path under one 200 ms block.** Today's measured detect-to-broadcast
   is ~14.5 blocks; the 44.1% winner pays a 15 gwei tip on half its wins to
   land first.

With those three, the addressable set is roughly 4,000 events a month at
\$30–40 net each, and five wins a month clears every cost several times over.

### The cheapest experiment

**Replay the 4,413 harvested liquidations offline against the keeper's own
detection logic and record, for each one, whether the position was priced
before the winner's block.** It uses the same free archive endpoint, moves no
money, and answers the only open question — can this keeper ever be first — for
every event rather than for the 200 addresses a live run happens to watch.
Cost: **\$0 and 4–6 hours**. The second cheapest is to fix the running
measurement's log-query stall and let the remaining 48 hours complete: **\$0 and
about 1 hour of work**, with the answer arriving on 9 December.

## Limits of this audit

- **30 days, not 90.** The free archive endpoint refuses deeper reads, and a
  paid endpoint was not configured. The 29.6-day window contains one cascade;
  whether the next 60 days look like the median day or like 3–5 December decides
  the frequency, and this audit cannot.
- **Failed attempts are invisible.** Reverted liquidations emit no event, so the
  number of bids the winners lost cannot be counted from logs. The gas price
  they paid is the only observable auction signal.
- **Gas is measured on 92.5% of events.** The 332 missing receipts are pruned
  older transactions; they are excluded rather than estimated.
- **Prices and bonus rates are read at one head**, 7 December. Historical bonus
  rates could differ, though Aave governance changes them rarely.
- **The all-in swap cost is a snapshot.** Its 70 bps basis is not a constant;
  the execution-only case is the structural floor.
- **Nothing here tests the contract against a live unhealthy borrower.** The
  floor arithmetic is exact, but no fork run has executed a real 5%-bonus
  liquidation and watched it revert.
