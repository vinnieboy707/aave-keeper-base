# The roll — one report per 100 executions

The keeper sends every 100th execution to the configured alert channel, and the
same report is readable on demand. Nothing in the report is estimated: every
number comes from the audit chain the keeper already writes.

```bash
npm run report                    # current roll, lifetime summary, last window
npm run report -- --window 101-200
npm run report -- --json
```

## What counts as an execution

A `sent` audit line with a transaction hash. A scan is not an execution. A dry
run signs nothing and writes no `sent` line, so it cannot move the roll. A send
that produced no hash (the send path returned without a transaction) is voided
in the ledger and never counted.

## When the report is built

After the receipt for the 100th execution resolves, not before. Success, revert
and gas come from the receipt; profit and the flash fee come from the contract's
`Liquidated` event. Building earlier would print guesses for the last trade.

The report is built and delivered off the send path. A send never waits for the
channel. A failed delivery is logged, written to `state/roll.json` and retried on
the next send; `note()` resolves even when every channel is down.

## What a window contains

| Field | Source |
| --- | --- |
| `transactions 101-200` | position in the `sent` sequence |
| window start and end | timestamps of the first and last `sent` line |
| sent | `sent` lines in the window |
| succeeded / reverted / no receipt | `trade` lines joined by transaction hash |
| gross USD | profit + flash fee, before gas |
| gas USD | `gasUsed × effectiveGasPrice` at the confirmation ETH price |
| flash premium USD | the `flashFee` in the `Liquidated` event, at the recorded debt price |
| net USD | profit − gas |
| floor | the contract's `minProfitBps`, read at report time |
| best and worst | net after fees summed per route key `user:debt:collateral`, with n = priced trades on that route |
| median gas per send | median of the actual `gasUsed` values |
| skipped | `skip` lines in the window, grouped by cause |
| open positions | `not recorded at last quote`; the audit chain carries no open-position mark |
| decision | `keep going` when the window net after fees is positive, else `stop` |

Skip groups: **profit floor** (`minProfitOverGasUsd`, `minBonusBps`, (old logs: `minNetProfitUsd`),
`floor-unreachable`, `cost-above-bonus`, `contest`), **gas ceiling** (`maxGasUsd`,
`maxGasPriceGwei`, `gas-above-per-trade-cap`), **daily cap** (`maxDailyRepayUsd`,
`maxDailyGasUsd`, `maxDebtToCoverUsd`), **sanctions** (`sanctionedBorrower`,
`sanctionsUnavailable`), and **other** for every remaining rule.

A window with no sends prints `No transactions were sent in this window.` — not a
table of zeros.

Skip counts are skip *decisions written to the chain*. A position that stays
liquidatable is logged once per repeat window (`cfg.decisionLogRepeatMs`), not
once per 250 ms tick, so these are decisions rather than polls. Counting ticks
would report the same refusal thousands of times and say nothing new.

## The lifetime summary

`npm run report` prints: total sent, win rate, total net USD, average net per
send, best day by net, the current caps from `policy.json`, the current floor
from the contract, the operator wallet's ETH balance on Base, and how many days
that balance buys at the measured median gas per send and the measured send rate.

A field the records cannot support prints `not recorded`. That includes: no
receipt for a send, no `trade` line, an unreadable oracle price at confirmation,
fewer than two sends for a send rate, or an unreachable RPC for the balance.

## Why USD is exact

Amounts are kept as integers. USD is an 8-decimal integer, the same base unit
Aave's oracle answers in; gas is wei, converted with the ETH price recorded at
confirmation. There is no floating-point total anywhere in the report.

The debt USD value and the raw debt used to repay are both recorded on the send,
so profit in debt units is converted with the ratio the keeper itself recorded.
No new price is invented at report time.

## One repair this needed

The audit chain's `hash` field is the chain link, so an event that also used
`hash` for its transaction hash lost it: the line kept the link, not the
transaction. Trade-bearing events now write `txHash`, and the readers accept
`txHash` first, `hash` second. Lines written before this change keep the old
behaviour, so a window built only from them reports `no receipt` rather than a
guessed success.

## Where the queue lives

`state/roll.json`: `crossed` (windows closed), `reported` (delivered) and
`pending` (built but not delivered). `AUDIT_LOG` and `ROLL_STATE_FILE` override
the paths.

The order is the guarantee:

1. Build the window text from the audit chain. If the read fails, the window is
   queued with no text and is **not** marked crossed.
2. Write `crossed` and the queued text in one save.
3. Deliver. A failure leaves the entry queued.

So a window cannot be skipped between the marker and the send. On restart the
keeper queues every window at or below `crossed` that is not in `reported`, and
flushes that queue before the tick loop. A queued entry without text is rebuilt
from the chain. A window that was never crossed is not reported, because there is
no evidence that it was due.

## Writing the fee ledger

The keeper writes `public.fee_ledger` automatically after each confirmed
successful trade. In `src/keeper.ts`, `confirm` writes the `trade` audit line
and then calls `writeSendFeeLedger` from `src/fee-ledger.ts` with the `sent`
line hash and timestamp and the trade record it just wrote. The module builds
the two rows per trade with `buildPublicFeeLedgerRowsForTrade`:
`kind = 'gas'` and `kind = 'flash_loan_fee'`, under `project = 'block_recovery'`
and the configured chain name `chainEntry(cfg.chainId).name` (`ethereum` on chain 1,
`base` on chain 8453). The `detail` object holds the full built row: route, size
USD, gas USD, flash fee USD and net USD as exact 8-decimal integer strings. The
write runs off the tick path; a clean stop waits for it through `pending`.

The write uses the `public` schema profile and `resolution=ignore-duplicates`,
so a retry cannot duplicate a `(tx_hash, kind)` row. A failed or short write
throws in `writePublicFeeLedger`; `writeSendFeeLedger` returns `ok: false` with
the first error line, and the keeper logs the error and sends an alert. It
never throws into the send path, blocks confirmation or halts the keeper.
There is no silent success and no zero-row fallback.

`npm run supabase:sync` also reads the verified trade records with
`readRollData` and converts every complete successful trade through
`buildFeeLedgerRow`, using `CHAIN_ID` (default `8453`) for the row chain name. It
remains the idempotent retry and backfill for any row a keeper write missed; a
failed or short write throws with the row count and HTTP status, and the sync
exits non-zero before it moves the cursor.

On insert, the live `notify_fee_ins` trigger calls `public.tg_notify_fee()`
(committed in `db/public-fee-ledger.sql`), which calls
`public.notify_push(text, text, text)` (committed in
`db/public-notify-push.sql`, which uses `net.http_post` from pg_net). Apply
`db/public-notify-push.sql` first: the fee-ledger DDL fails loudly if the
notify function is missing.
