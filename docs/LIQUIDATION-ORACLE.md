# Liquidation oracle: predict, track, score

[← docs map](INDEX.md)

The always-on liquidation oracle extends the existing Aave V3 keeper and
`scripts/liquidation-watch.mjs`. It reads the fixed watchlist on Ethereum
mainnet, Base and Arbitrum One at one pinned block per chain, predicts accounts
before health reaches 1.00, records real drops and liquidations, and scores
every drop in Supabase. It holds no signer key, signs nothing and sends no
transaction.

## What is reused

- `config/scout-targets.json` supplies the confirmed Aave V3 pool, RPC call
  hosts and token list for each of the three EVM chains.
- `scripts/liquidation-scout.mjs` writes the chain watchlists:
  `data/liquidation-scout/watchlist.json` (Ethereum),
  `data/liquidation-scout/watchlist-base.json` (Base) and
  `data/liquidation-scout/watchlist-arbitrum.json` (Arbitrum).
- `src/health-exact.ts` formats health to 18 decimals and PT times.
- `src/supabase.ts` writes rows through PostgREST with `Content-Profile: keeper`.
- The phone keeper supervisor and systemd always-on pattern are reused.

## What is added

| File | Role |
| --- | --- |
| `src/liquidation-oracle.ts` | Pure rules: trend, prediction, confidence, drop crossing, scorecard, miss feedback, accuracy report. |
| `scripts/liquidation-oracle.ts` | Live runner across Ethereum, Base and Arbitrum, Supabase writes, loop mode and accuracy report. |
| `db/liquidation_oracle_v1.sql` | Durable `keeper` schema tables and indexes. |
| `tests/liquidation-oracle.test.ts` | Rule, refusal, scorecard and miss-feedback regression tests. |
| `deploy/systemd/aave-keeper-liquidation-oracle.service` | Restart-always service running the loop. |
| `deploy/termux/install-autostart.sh` | Now also starts the oracle loop under PM2. |

## Durable tables (`keeper` schema)

Defined in `db/liquidation_oracle_v1.sql` and created in Supabase project
`cgahfflzotplqsanetbb`, schema `keeper`:

| Table | Key columns |
| --- | --- |
| `keeper.liquidation_reads` | chain, account, block, read time PT, health, debt, collateral, failed |
| `keeper.liquidation_predictions` | chain, account, block, time PT, health, debt, mixes, trend, estimated drop time, confidence, rule |
| `keeper.liquidation_drops` | chain, account, block, time PT, event key, kind, health, tx, log index, collateral/debt asset, liquidator |
| `keeper.liquidation_scorecard` | drop id, prediction id, score, predicted and actual drop time, lead hours, miss reason |
| `keeper.liquidation_oracle_cursor` | chain, last scanned block, updated time |
| `keeper.liquidation_indicators` | chain, computed time, window, counts, account/liquidator mixes, asset mixes, hour distribution, adjustments, rule |
| `keeper.liquidation_backfill_cursor` | chain, scanned block range, status, updated time |

All writes go through `service_role` with the `keeper` profile; there is no
local scorecard file.

## Prediction rule

A prediction row is written for an account with debt greater than zero when all
of these hold at the pinned block:

- health is above 1.00 and below the danger zone (default 1.05);
- at least two usable reads exist in the last 24 hours, at least 1 minute apart;
- health is falling, and the fall per hour is at least 0.0002.

The estimate is linear: `estimated_hours_to_drop = (health - 1) / fall_per_hour`.
Confidence is a stated formula from sample count (0.25), window length (0.35),
fall size (0.25) and proximity to 1.00 (0.15), bounded 0 to 1.

Stored in `keeper.liquidation_predictions`: chain, chain ID, account, block,
read time, PT time, exact 18-decimal health, debt USD, collateral USD,
collateral mix, debt mix, trend per hour, trend window hours, samples,
estimated hours to drop, estimated drop time (UTC and PT), confidence and rule
version.

## Tracking rule

`keeper.liquidation_drops` stores real events:

- `crossed_below_one`: a fresh read is strictly below 1.00 and the prior read
  was at or above 1.00, or this is the first read below 1.00.
- `liquidated`: a `LiquidationCall` log on the Aave V3 pool, scanned from the
  durable per-chain cursor in `keeper.liquidation_oracle_cursor`.

Each row has a unique `event_key` with chain, account, block and log identity,
so a restart cannot double count. Each row carries block and PT time. A failed
read is FAILED and logged, never zero.

## Scorecard rule

Every drop is matched to the latest earlier prediction for the same chain and
account with a lower block. Timing within `max(0.5 h, 25% of predicted hours)`
is `HIT`; earlier is `EARLY`; later is `LATE`; no prior prediction is `MISS`.
The scorecard lives only in `keeper.liquidation_scorecard` in Supabase project
`cgahfflzotplqsanetbb`, so it survives restarts and local state loss.

A MISS is stored with its reason: `jump_from_above_zone`, `not_falling`,
`trend_too_small`, `window_too_short`, `insufficient_samples`, `no_prior_read`,
`already_below_one`. Every MISS feeds back into the rule:

- a jump or outside-zone miss widens the danger zone by 0.01 up to 1.10;
- a slow-trend miss halves the fall floor down to 0.00001;
- a short-history miss lengthens the history window by 12 hours up to 72.

The effective rule version is stored on every later prediction.

## Always on

The loop is one process:

```bash
npm run liquidations:oracle -- --loop
```

It cycles the three chains every 60 seconds by default
(`LIQUIDATION_ORACLE_INTERVAL_MS`). A failed chain or cycle is logged and does
not stop the loop. `npm run liquidations:oracle` runs one pass and exits 1 if
any chain is degraded. `npm run liquidations:oracle -- --report` prints the
accuracy report from Supabase without chain reads.

Historical drops are backfilled with `npm run liquidations:backfill`
(`--chain`, `--days`, `--from-block`, `--to-block`); it scans `LiquidationCall`
logs, writes `liquidated` drop rows with block and PT time, scores every
unscored drop, and stores per-chain indicators in
`keeper.liquidation_indicators`. Re-running is safe: `event_key` is unique.
Each chain's progress is stored in `keeper.liquidation_backfill_cursor`
(`from_block`, last scanned `to_block`, `status`). A re-run resumes at
`to_block + 1` and does not re-scan the whole range; `--from-block` restarts at
that block. A scan that aborts is marked `failed` at its last scanned block, so
the next run resumes there too. RPC reads try every configured call host with
retries, and a refused log range is split in half down to 10 blocks before the
chain is marked failed.

Per-chain indicators (counts, account and liquidator mixes, collateral and debt
asset mixes, hour-of-day distribution) are recomputed on every oracle run and
stored in `keeper.liquidation_indicators`. They feed back into the prediction
rule through `src/liquidation-indicators.ts`: a high liquidation count widens
the danger zone, a dense window lowers the fall floor, and ten or more
drops lengthen the history window. Each change is named in the rule version.

On a systemd host, enable `deploy/systemd/aave-keeper-liquidation-oracle.service`
(`Restart=always`, `StartLimitIntervalSec=0`). On the phone,
`deploy/termux/install-autostart.sh` starts the same loop under PM2 as
`aave-keeper-liquidation-oracle`.

## Live state at 2027-01-01 18:21 PST

Read by `npm run liquidations:oracle` and Supabase queries at
2027-01-01 18:21:53 PST (`2027-01-02T02:21:53Z`):

- Ethereum: 122 checked, 122 read, 0 failed.
- Base: 8 checked, 8 read, 0 failed.
- Arbitrum: 10 checked, 10 read, 0 failed, 1 danger prediction.
- Danger list size: 1. Account `0x954b9cfb8055fcfcc74b2252d4b2b9827dfb44bb` on
  Arbitrum at block 538823433, health `1.0386271378514007`, debt
  `125119.50241476` USD, collateral mix `WETH`, debt mix `WETH` and `USDC`,
  fall `0.0003415459509156` per hour over `0.17333` hours (4 samples),
  estimated drop in `113.094996` hours at `2027-01-06 11:27:35 PST`,
  confidence `0.2539` (low).
- Durable Supabase counts: reads 352, predictions 3, drops 6, scorecard 6,
  cursor 3 (one per chain, last blocks Ethereum 26761533, Base 78330154,
  Arbitrum 538823433).
- Scorecard: n=6, HIT=0, EARLY=0, LATE=0, MISS=6, all `no_prior_read` (the first
  run's liquidation logs had no earlier read for those accounts).
- Misses do not widen the rule yet because `no_prior_read` has no trend input.
- Report-only mode (`--report`) prints `danger list: NOT READ (report only; no
  chain read)` and never zero when it did not read a chain.

## Limits

- Predictions cover the fixed watchlists (debt at least $100,000 and health
  under 1.10 at the scout block); liquidation logs cover every Aave V3 account
  on the three pools.
- The estimate assumes the measured fall continues; a repayment, supply change
  or price reversal changes health.
- Watchlists are refreshed by the scout commands:
  `npm run scout:mainnet`, `npm run scout:base`, `npm run scout:arbitrum`.
- The systemd unit is not installed in the cloud workspace; a host must install
  and enable it.
