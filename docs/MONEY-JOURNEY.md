# Money journey: the path a dollar takes

Read date: 2026-12-21 PT. Code model: `src/money-journey.ts` (`MONEY_JOURNEY`,
`stageChangeAlert`, `missedOpportunityAlert`). Test: `tests/money-journey.test.ts`.
Status counts: **1 BUILT, 6 PARTIAL, 0 NOT BUILT**. Live Supabase tables
`success_log`, `money_ledger`, `known_issues` and `vp_reports` still need the SQL
from this batch run by Chenzo.

| Stage | What happens | Code file and function | Table it writes | Alert | Test | Status |
| --- | --- | --- | --- | --- | --- | --- |
| S1 discovery | Read health, find accounts under 1.00 | `src/ws-watch.ts`, `src/triggers.ts` | `public.project_events` | `src/alerts.ts` `sendAlert` | `tests/startup.test.ts`, `tests/watch-mainnet-output.test.ts` | BUILT |
| S2 solidifying | Real size, bonus, debt, gas, net, lender, floor, fresh quote | `src/sizing.ts` `sizeTrade`, `src/liquidation-math.ts` `sizeLiquidation`, `src/policy.ts` `evaluate`, `src/profit-floor.ts`, `src/v3-math.ts` `quotePath`, `contracts/UniversalExecutor.sol` `chooseLender` | `public.attempt_fee_ledger` (attempt) | `src/alerts.ts` `sendAlert` | `tests/policy.test.ts`, `tests/route-plan.test.ts` | PARTIAL |
| S3 approval | Council vote, owner/operator auth, caps, simulate pass | `src/policy.ts` `evaluate`, `src/caps.ts`, `src/first-send-rehearsal.ts`; council vote check `src/end-to-end.ts` `checkCouncilVote`; live gate `src/supabase.ts` `readCouncilTradeApproval` wired in `src/index.ts` | `public.council_proposals`, `public.council_votes`; `public.project_events` | `src/alerts.ts` `sendAlert` | `tests/policy.test.ts`, `tests/end-to-end.test.ts`, `tests/supabase.test.ts` | PARTIAL |
| S4 execution | One tx: flash loan, liquidation, swap, repay | `src/execute.ts` `sendAndCharge`, `contracts/UniversalExecutor.sol` `executePlan` | `public.attempt_fee_ledger` | `src/alerts.ts` `sendAlert` | `contracts/test/UniversalExecutor.t.sol`, `tests/first-send-rehearsal.test.ts` | PARTIAL |
| S5 confirmation | Tx mined, receipt ok | `src/execute.ts` `sendAndCharge` receipt wait, `src/outcome-logs.ts` `writeSuccess` | `public.success_log` | `src/alerts.ts` `sendAlert` | `tests/outcome-logs.test.ts`, `tests/execute.test.ts` | PARTIAL |
| S6 proof the money is mine | Owner balance before and after, profit to owner, fee ledger row, gas subtracted, explorer link | `src/payout.ts` `verifyPayout`, `src/fee-ledger.ts` `writeSendFeeLedger`; owner balance before and after `src/end-to-end.ts` `readOwnerBalanceBeforeAndAfter`/`proveOwnerProfit` | `public.fee_ledger` | `src/alerts.ts` `sendAlert` | `tests/payout.test.ts`, `tests/end-to-end.test.ts` | PARTIAL |
| S7 log and learn | Success log, money log, indicator stats, replay winners | `src/outcome-logs.ts` `writeSuccess`/`writeMoney`, `src/replay.ts` `ReplayBook`, `scripts/replay.ts` | `public.success_log`, `public.money_ledger`, `public.attempt_fee_ledger` | `src/alerts.ts` `sendAlert` | `tests/outcome-logs.test.ts`, `tests/replay.test.ts`, `tests/replay-loop.test.ts` | PARTIAL |

## S1 discovery

Health is read from the chain and the head stream. Accounts under health 1.00
enter the candidate list. Part built: the watch and trigger path. Table:
`public.project_events` through `src/loop.ts` `emit`. Alert:
`src/alerts.ts` `sendAlert` on a new candidate or a read failure. A failed read
is reported FAILED and never as zero accounts. Status BUILT.

## S2 solidifying

The candidate is sized with real debt, bonus, gas and swap quote, then charged
fees. The lender with the best real net is chosen. The profit floor is checked:
net after gas and swap cost must be above zero (`minProfitOverGasUsd` is 0; the
positive floor was removed in m321), and net must be known, never negative or
unknown. A stale quote is skipped and logged.
Part built: `sizeTrade`, `sizeLiquidation`, `evaluate`, the floor and
`chooseLender`. The fresh-quote gate and lender order are added in Part 3.
Status PARTIAL.

## S3 approval

Owner and operator roles are checked, policy caps are applied, and the
`simulate` call must pass before a send. Part built: policy limits, caps and
the first-send rehearsal simulation. The live council gate reads the newest
passed, unsuperseded `public.council_proposals` trade for the chain and target
contract and verifies its votes from `public.council_votes`; a missing proposal,
target mismatch, veto, short quorum, no vote or failed read refuses the send.
Status PARTIAL until a matching live proposal is passed and a live send runs.

## S4 execution

One transaction runs flash loan, liquidation, swap and repay through
`UniversalExecutor.executePlan`; the keeper path is `src/execute.ts`
`sendAndCharge`. The contract and its local and fork tests exist; no live send
has been made. Status PARTIAL.

## S5 confirmation

The transaction must be mined and the receipt must be ok before any success
row is written. A revert is a failed attempt with a cause, not a win. Status
PARTIAL because the live success log table is not applied yet.

## S6 proof the money is mine

Profit counts only after this pass: read the owner balance before and after,
confirm the owner received the profit, write the fee ledger row, subtract gas and
record the explorer link. `verifyPayout` checks the payout event and the owner
delta, `buildPayoutRow`/`writePayoutRow` write `state/payout-ledger.jsonl`, and
`writeSendFeeLedger` writes `public.fee_ledger`. Status stays PARTIAL until a
live receipt and a `PROVEN` row exist. Until this passes the amount is expected,
not counted profit.

## S7 log and learn

Every success, win, sent trade, passed check, deploy and config change writes a
`public.success_log` row with proof, source and Pacific read time. Every cent
moved or expected writes a `public.money_ledger` row. Indicator stats and
`ReplayBook` replay winners with fresh quotes. The tables are NOT BUILT live
until the SQL runs. Status PARTIAL.

## Alerts at every stage change

`stageChangeAlert` in `src/money-journey.ts` builds an alert for every stage
move, including forward moves, with subject, source and Pacific read time. A
blank subject, source or time is refused.

## Missed-opportunity alert

`missedOpportunityAlert` in `src/money-journey.ts` requires all of: the missed
profit, the reason, the cost, the owner of the fix and the next step to capture
it. A blank field is refused, so a partial alert is never sent. The message
carries the source and Pacific read time.
