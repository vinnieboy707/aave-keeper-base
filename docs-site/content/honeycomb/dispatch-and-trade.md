## The dispatch gate

`scripts/dispatch_trade.py` reads open and passed trade proposals, asks VP for each one, and writes one append-only dispatch row with the proposal id, the trade hash, the gate code and the time. It then stops there. (Source: `vinnieboy707/honeycomb` `docs/QUEUE.md` Q-034 at commit `03765d7`, read 2026-12-25 22:06 PST.)

The gate refuses a trade with these named codes:

- `chain_not_enabled`
- `no_trade_record`
- `no_fee_estimate`
- `price_moved`
- `too_old`
- `not_passed`

(Source: `docs/QUEUE.md`, `scripts/dispatch_trade.py`, read 2026-12-25 22:06 PST.)

## What it does not do

There is still no signed handoff from the dispatch row to the executor in aave-keeper-base. The queue records that gap as open in Q-034. The gate on proposal 5 returned `price_moved` at live 747.77 against 746.68. (Source: `docs/QUEUE.md`, read 2026-12-25 22:06 PST.)

## Price pacing

`honeycomb/pace.py` brakes and caches outbound price calls: 1.2 to 2.5 seconds between calls; cache lives of 5 minutes for candles, 1 minute for search and 10 minutes for pools; one 429 retry that honours `Retry-After` and never sleeps past the ceiling. A live pass after the fix showed pools calls falling from one per candidate to three, with 8 candidates costing 8 calls and the cache serving 5 on the second pass. (Source: `docs/QUEUE.md`, read 2026-12-25 22:06 PST.)

## Price bounds

`scripts/price_sample.py` samples price sources over the keeper's route tokens and writes them down. `scripts/price_bound.py` turns a sample file into a recommended divergence bound. (Source: `scripts/price_bound.py`, `scripts/price_sample.py`, read 2026-12-25 22:06 PST.)

## Known defect in the dispatch check

The head `READINESS.md` (2026-12-19) found a NaN fee estimate passed the fee check. That is open as R-COR-5. It also found `Council.may_execute` trusted stored state; that is open as R-COR-4. (Source: `READINESS.md` at commit `03765d7`, read 2026-12-25 22:06 PST.)

## Commands

| Command | What it does | Source |
| --- | --- | --- |
| `python3 scripts/dispatch_trade.py` | Hands a passed trade to VP and writes one dispatch row | `scripts/dispatch_trade.py`, read 2026-12-25 22:06 PST |
| `python3 scripts/fee_consistency.py` | Checks the fee record against itself | `scripts/fee_consistency.py`, read 2026-12-25 22:06 PST |
| `python3 scripts/price_sample.py` | Samples price sources over route tokens | `scripts/price_sample.py`, read 2026-12-25 22:06 PST |
| `python3 scripts/price_bound.py` | Recommends a price divergence bound | `scripts/price_bound.py`, read 2026-12-25 22:06 PST |
