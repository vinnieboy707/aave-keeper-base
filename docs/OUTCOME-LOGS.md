# Success logs and money ledger

Read date: 2026-12-21 PT. The live Supabase catalog in project
`cgahfflzotplqsanetbb` could not be read because no Supabase key is present in
this workspace. Both new tables are NOT BUILT live: SQL and code exist, and
Chenzo must run `db/outcome_logs_v1.sql` in the Supabase SQL editor.

| Table | Writer | Checker | Status |
| --- | --- | --- | --- |
| `public.success_log` | `src/outcome-logs.ts` `writeSuccess` | `buildSuccessRow` validation; read the table with `success_log.kind` and `created_at` | NOT BUILT live: SQL and code built |
| `public.money_ledger` | `src/outcome-logs.ts` `writeMoney` | `buildMoneyRow` net check and SQL `check (net_usd = gross_usd - fees_usd - gas_usd)` | NOT BUILT live: SQL and code built |

## Success rows

Every win, sent trade, passed check, deploy and config change gets one row:
`kind`, `what`, `proof`, `source`, `read_at_pt`, `detail`. A blank proof or
source is refused. A detail key that looks like a private key, seed, mnemonic
or signed raw transaction is refused. The time is stored in Pacific time
(`America/Los_Angeles`, PST or PDT).

## Money ledger

One row for every cent that moves or is expected to move: `chain`, `route`,
`lender`, `size_usd`, `gross_usd`, `fees_usd`, `gas_usd`, `net_usd`, `tx_hash`,
`state`, `read_at_pt`. Amounts are checked as integer micro-dollars so
`net_usd = gross_usd - fees_usd - gas_usd` holds exactly. `state` is `expected`,
`pending`, `confirmed` or `failed`. A confirmed row needs a real 32-byte `0x`
transaction hash; an expected row uses `expected:<ref>`.

## Profit report

`profitReportEvery100(trades, readAt)` returns a report when the sent-trade
count is a positive multiple of 100 (100, 200, 300, ...) and refuses with a
named `not due` reason otherwise. The report sums every sent trade, including
expected, pending and failed rows, and counts winners and losers.

## Strict mode

A missing URL, missing key, unreachable host or non-2xx response returns
`{ ok: false, reason: "FAILED ..." }`. It is never a silent success and never an
empty zero report. `tests/outcome-logs.test.ts` proves each rule.
