# Log accountability

Project: Supabase `cgahfflzotplqsanetbb`. Read date: 2026-12-21 PT. No Supabase
key was present in this workspace, so the live catalog could not be read
(`check:queue-floor` exits 1 with the missing URL and key line). The table below
comes from committed SQL and code only. A row is LIVE when the writer and the
checker both exist, PARTIAL when one exists, and NOT BUILT when the checker loop
is absent.

| Table | Writer in repo | Checker in repo | Schedule or trigger | Loop back to fix | Status and evidence |
| --- | --- | --- | --- | --- | --- |
| `public.project_events` | `src/loop.ts` `emit` | None before this pass | Keeper event writes | No | PARTIAL: writer exists, no checker reads new rows into a tracker |
| `public.project_instructions` | Shared external projects; not in this repo | `src/loop.ts` `readInstructions` | Keeper reads on start | No | PARTIAL: reader exists, no fix loop |
| `public.queue_rows` | External queue writer | `scripts/queue-floor-check.mjs` | Manual `npm run check:queue-floor` | No | PARTIAL: read-only checker, no scheduled repair |
| `public.fee_ledger` | `src/supabase.ts` `writePublicFeeLedger`, `src/fee-ledger.ts` | `scripts/supabase-sync.ts`, `scripts/audit-verify.ts` | After a confirmed send and manual sync | No | PARTIAL: write and read exist, no issue tracker loop |
| `public.brain_memory` | `cloud-brain/src/memory.ts` | None | Cloud Brain requests | No | NOT BUILT: writer only |
| `public.terminal_commands`, `public.terminal_output`, `public.terminal_heartbeats` | `scripts/terminal-pickup.mjs` | Same script status path | Phone and laptop pickup | No | PARTIAL: write and read, no fix loop |
| `public.notify_push` | `db/public-notify-push.sql` | None | Push send | No | NOT BUILT: SQL only for the checker side |
| `keeper.audit_lines`, `keeper.executions`, `keeper.ingest_cursor`, `keeper.audit_archives`, `keeper.policy_snapshots`, `keeper.findings`, `keeper.adjustments` | `scripts/db-sync.ts` after audit verify | `scripts/audit-verify.ts`, `scripts/ledger-verify.ts` | After each verified local log and manual sync | No | PARTIAL: mirror and verifiers, no loop to a fix |
| `public.known_issues` | `src/accountability.ts` new writer | `src/accountability.ts` new checker | Each accountability pass | Yes: status, `fix_ref`, `proof` | NOT BUILT live table: SQL in `db/log_accountability_v1.sql` and code exist; Chenzo must run the SQL |
| `public.vp_reports` | `src/accountability.ts` new writer | `src/accountability.ts` new checker | Each accountability pass | Yes: every open issue links to `known_issues` | NOT BUILT live table: SQL and code exist; Chenzo must run the SQL |

## What this pass built

- `db/log_accountability_v1.sql` adds `public.known_issues` and
  `public.vp_reports`, with row level security and no `anon`/`authenticated`
  access.
- `src/accountability.ts` reads `known_issues` and a source log table, merges
  pre-existing and new issue rows by signature, writes `known_issues`, then
  writes a `vp_reports` row.
- No row is muted and no dedupe suppresses a new report. A fixed issue seen
  again reopens. A row can leave open only with both `fix_ref` and `proof`.
- Every VP report lists every open or fixing issue on every run.
- A failed read returns `{ ok: false, reason }` and stores a `FAILED` report. It
  is never zero issues and never an empty success.
- Solomon has no code in this repo (`grep -i solomon` finds none). The feedback
  link is explicit data: `vp_reports.open_issues[].id` points to
  `known_issues.id`, and feedback lands in `known_issues.fix_ref`, `proof` and
  `solomon_feedback_ref`.

## Proof

`tests/accountability.test.ts` proves the merge, reopen, fix-proof refusal,
every-open-issue VP report, `FAILED` read reporting and missing URL refusal.
