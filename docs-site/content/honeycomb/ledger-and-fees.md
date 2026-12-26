## Only a fill counts

Real news is only one of three things: a new trade intent row, an intent leaving `proposed`, or a new `fee_ledger` row. A profit claim from an intent row is not proof. Say plainly whether money moved: `sent` plus a fee row is yes; anything else is no. (Source: `vinnieboy707/honeycomb` `docs/skills/R2-honeycomb-ops.md`, read 2026-12-25 22:06 PST.)

## The fee ledger door

`supabase/sql/fee_ledger_door.sql` writes `public.fee_ledger_write(row jsonb)`. It is service-role only, has ten named refusals and writes one row per `(tx_hash, kind)` with `on conflict do nothing`, so a retry never writes a fee twice. (Source: `docs/QUEUE.md` Q-042 at commit `03765d7`, read 2026-12-25 22:06 PST.)

`honeycomb/fees.py` is the caller and repeats every check before the row goes on the wire. `scripts/fee_consistency.py` is read-only: a sent or filled intent needs a fee row with the same `trade_hash`, and every fee row needs `0x` and 64 hex. (Source: `docs/QUEUE.md`, `scripts/fee_consistency.py`, read 2026-12-25 22:06 PST.)

The fee ledger door was applied on 2026-12-12 according to Q-042, and a live call with a row that had no `tx_hash` answered `ok false code missing_tx_hash` and left `fee_ledger` at 0 rows. (Source: `docs/QUEUE.md`, read 2026-12-25 22:06 PST.)

## Known defect in the fee check

The head `READINESS.md` (2026-12-19) found `fees.validate` accepted `nan` and `inf` as amounts, and `dispatch_trade.decide` let a NaN fee estimate past the `no_fee_estimate` gate. That is open as R-COR-5 in that file. Do not treat fee validation as fixed until it has a test and a red proof. (Source: `READINESS.md` at commit `03765d7`, read 2026-12-25 22:06 PST.)

## Push alerts

The push path is documented as live and is not rebuilt here: `notify_push` and three triggers (`notify_trade_intent_ins`, `notify_trade_intent_upd`, `notify_fee_ins`) on the topic the owner named. Readiness reads the function from the live OpenAPI document and the triggers from `config/live_catalog.json`. (Source: `docs/QUEUE.md` Q-042, read 2026-12-25 22:06 PST.)

## Shared ledger tables

Honeycomb writes `project_events`, `shared_lessons`, `project_instructions`, `council_proposals`, `council_votes`, `shared_rules`, `shared_indicators` and `brain_memory`, and reads the shared rules, runbook, registry, lessons and citations. The shared ledger map in aave-keeper-base shows the full triangle. (Source: `docs/SHARED-LEDGER.md` in aave-keeper-base, read 2026-12-25 22:06 PST.)

## Checks

| Command | What it does | Source |
| --- | --- | --- |
| `python3 scripts/fee_consistency.py` | The fee record against itself; read-only | `scripts/fee_consistency.py`, read 2026-12-25 22:06 PST |
| `python3 scripts/supabase_audit.py` | Asks the database what it has and writes it down | `scripts/supabase_audit.py`, read 2026-12-25 22:06 PST |
| `python3 scripts/supabase_migrate.py check --dsn http` | Checks which SQL files the database has | `scripts/supabase_migrate.py`, read 2026-12-25 22:06 PST |
