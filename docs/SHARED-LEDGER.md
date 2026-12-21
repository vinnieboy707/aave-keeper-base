# Shared ledger: one Supabase for all projects

Read date: 2026-12-21 PT. Project: `cgahfflzotplqsanetbb`. Code:
`src/shared-ledger.ts`. SQL: `db/shared_ledger_v1.sql`. Test:
`tests/shared-ledger.test.ts`.

Honeycomb decides and dispatches. `aave-keeper-base` executes. Every project
reads shared rules and indicators before it acts and cites a rule. Every win or
loss writes a cause and a lesson; the aggregator updates shared rules and
indicators from those lessons.

| Project | Role | Writes | Reads | Status |
| --- | --- | --- | --- | --- |
| aave-keeper-base | Executes liquidations and proves payout | `project_events`, `shared_lessons`, `shared_runbook`, `shared_project_registry`, `success_log`, `money_ledger`, `fee_ledger`, `shared_rule_citations` | `shared_rules`, `shared_indicators`, `project_instructions`, `project_events`, `shared_lessons` | PARTIAL |
| Honeycomb | Decides and dispatches council work | `project_events`, `shared_lessons`, `project_instructions`, `council_proposals`, `council_votes`, `shared_rules`, `shared_indicators` | `project_events`, `brain_memory`, `shared_runbook`, `shared_project_registry`, `shared_lessons`, `shared_rules`, `shared_rule_citations` | PARTIAL |
| chronos-console | Operator console and status | `project_events`, `shared_lessons` | `shared_rules`, `shared_indicators`, `shared_runbook`, `money_ledger`, `fee_ledger`, `success_log`, `council_proposals`, `council_votes` | NOT BUILT |
| chronos-arb-contracts | Arbitrage contracts | `project_events`, `shared_lessons` | `shared_rules`, `shared_indicators`, `shared_runbook` | NOT BUILT |
| property leads | Property lead intake | `project_events`, `shared_lessons` | `shared_rules`, `shared_runbook` | NOT BUILT |
| honeycomb-research | Research and evidence | `project_events`, `shared_lessons`, `brain_memory` | `shared_rules`, `shared_runbook`, `project_events` | NOT BUILT |
| cloud-brain | AI brain, MCP and cron checks | `project_events`, `shared_lessons`, `brain_memory`, `shared_rule_citations` | `shared_rules`, `shared_indicators`, `project_events`, `shared_runbook` | PARTIAL |
| relay | Keeper webhook and status relay | `project_events` | `shared_rules`, `project_instructions` | PARTIAL |

## Shared tables

- Shared bus: `public.project_events` with `source_project`, `kind`, `payload`, `ts`.
- Shared memory: `public.brain_memory`.
- Shared runbook: `public.shared_runbook` through `npm run runbook:sync`.
- Learning: `public.shared_lessons`, `public.shared_rules`, `public.shared_indicators`, `public.shared_rule_citations`.
- Registry: `public.shared_project_registry`.

## Learn together

- `recordLesson` requires project, outcome win or loss, cause, lesson, source and Pacific read time. A blank cause or lesson is refused.
- `aggregateLearning` updates one shared rule per project, outcome and cause and raises the rule version on a new lesson. It updates win and loss indicators.
- `citeRules` returns FAILED when a project tries to act with no shared rule read. A citation carries project, rule key, Pacific read time and action ref.
- `checkLedgerContract` fails when a write is never read or a read was never written. The test proves both failures.

## Status and what is not applied

`db/shared_ledger_v1.sql` is add-only. No Supabase key is present in this
workspace, so the SQL was not applied and no live write or read was made. Status
is FAILED for live application until Chenzo sets `SUPABASE_URL` and
`SUPABASE_SERVICE_KEY` and runs the SQL.
