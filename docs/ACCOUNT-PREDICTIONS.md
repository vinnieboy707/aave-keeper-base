# Account predictions and acceptance

[← docs map](INDEX.md)

The keeper scores the debt accounts in its current watch data, orders seven
indicators from the back-log study, and applies one multi-trigger acceptance
rule before a send. The study and snapshot are `jobs/backlog-indicators.md`,
`jobs/account-predictions.json` and `plans/multi-trigger-liquidation.md` from
17 December 2026 (05:44–05:47 UTC). This path holds no key and signs nothing.

## Score and tiers

`data/prediction-config.json` holds the weights and thresholds; `src/account-predictions.ts`
loads it, reads `data/liquidation-scout/watchlist.json`, and computes every
debt account in one batch. Zero-debt accounts are excluded.

| Input | Weight | Percentile direction |
| --- | --- | --- |
| Health gap (`healthFactor - 1`) | 0.55 | lower gap is worse |
| Carry-only days to 1.00 | 0.25 | fewer days is worse |
| Debt USD | 0.20 | larger debt is worse |

The percentile is the cross-sectional mid-rank `(n - rank + 0.5) / n * 100`
when lower is worse and `(rank - 0.5) / n * 100` when higher is worse. Ties
share the average rank. The score is rounded to two decimals. The 92-account
snapshot reproduces every score and tier in `tests/account-predictions.test.ts`.

| Tier | Health factor |
| --- | --- |
| `critical` | under 1.01 |
| `high` | 1.01 to under 1.02 |
| `medium` | 1.02 to under 1.05 |
| `low` | 1.05 and above |

Carry-only days use `(healthFactor - 1) * 365 / netAnnual`. The current
watchlist has no netAnnual field, so it uses the snapshot median
`defaultNetAnnual` 1.9621808689168064%.

## Indicator order

The order is fixed in the config and validated by `loadPredictionConfig`.
Changing it fails the prediction tests.

1. `health_gap` — health factor minus 1.00.
2. `oracle_gap_two_pools` — two-pool oracle gap against the configured threshold; any bad pool read is refused, and a single-pool gap is refused (ignored).
3. `carry_days_to_1` — carry-only days until health reaches 1.00.
4. `debt_usd` — debt size in USD.
5. `collateral_debt_mix` — flags the key spreads `weETH/WETH` and `wstETH/WETH`.
6. `health_velocity_24h` — health velocity over at least 24 hours; anything shorter is ignored.
7. `triggers_1.05_1.02_1.00` — warn at 1.05, arm at 1.02, decide at or below 1.00.

Ignored inputs are `health_velocity_under_24h`, `single_pool_oracle_gap` and
old engine alerts or watchdog warnings as trade signals. The keeper logs a
prediction summary at start, feeds the tier and score into `health_warning`
alerts, and feeds the arm level 1.02 into the head triggers.

## Multi-trigger acceptance rule

`evaluateAcceptance` accepts only when all three groups pass:

- **Mandatory:** health is at or below 1.00 on a fresh chain read.
- **Confirmations:** at least 2 of these independent triggers agree:
  `oracle_gap_two_pools`, `collateral_price_drop`, `rival_liquidation`,
  `crossing_block`, `health_velocity_24h_negative`.
- **Safety gates:** fresh quote under 15 minutes, net profit above the floor,
  gas OK, caps OK, operator funded, contract not paused, signer matches
  operator.

When every check passes the decision is `accepted: true`, so automation may
send without a manual click. Any failure returns `accepted: false` with every
refusal code in order, never a quiet skip. No contract, key or live send is
touched by this module.
