# Shared ledger: one Supabase for all projects

Read date: 2026-12-30 17:46-17:53 PST. Project: `cgahfflzotplqsanetbb`. Code:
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

- Shared bus: `public.project_events` (live writers populate `project`, `kind`, `severity`, `subject`, `detail`/`payload`, `ts`; `source_project` exists on the table and is `NULL` on current rows).
- Shared memory: `public.brain_memory` (not yet created in live Supabase; `cloud-brain/schema/brain_memory.sql` awaits Chenzo).
- Shared runbook: `public.shared_runbook` through `npm run runbook:sync`.
- Learning: `public.shared_lessons`, `public.shared_rules`, `public.shared_indicators`, `public.shared_rule_citations`.
- Registry: `public.shared_project_registry`.

## Learn together

- `recordLesson` requires project, outcome win or loss, cause, lesson, source and Pacific read time. A blank cause or lesson is refused.
- `aggregateLearning` updates one shared rule per project, outcome and cause and raises the rule version on a new lesson. It updates win and loss indicators.
- `citeRules` returns FAILED when a project tries to act with no shared rule read. A citation carries project, rule key, Pacific read time and action ref.
- `checkLedgerContract` fails when a write is never read or a read was never written. The test proves both failures.
- `reconcileLedgerAndRelay` compares a live Supabase and Cloudflare relay snapshot against `SHARED_TABLES`, `public.loop_projects` vs `public.project_events`, and `RELAY_EXPECTED_ROUTES`, refusing unreadable empty snapshots or non-Pacific timestamps.

## Live state (verified 2026-12-30 17:46-17:53 PST)

Source: read-only SQL against Supabase project `cgahfflzotplqsanetbb` (`information_schema.tables`, `public.project_events`, `public.shared_runbook`, `public.loop_projects`, `public.loop_health`, `public.queue_rows`, `public.relay_devices`, `public.label_health`, `public.fee_ledger`, `public.error_log`, `public.cloud_watch_state`, `keeper.*`) and unauthenticated HTTP probes against `https://honeycomb-relay.chronos707.workers.dev` on 2026-12-30 17:46-17:53 PST. No secret value was read or printed and no write was made.

- **Applied (7 of 8 `SHARED_TABLES` exist in `public`):** `public.project_events` (31,154 rows: `block_recovery` 26,431, `chronos` 4,718, `relay` 3, `honeycomb` 2), `public.shared_runbook` (9 `aave-keeper-base` rows, updated `2026-12-26 21:21:33 PST`), `public.shared_project_registry` (0 rows), `public.shared_lessons` (0 rows), `public.shared_rules` (0 rows), `public.shared_indicators` (0 rows), `public.shared_rule_citations` (0 rows). Also verified at 0 rows: `public.fee_ledger`, `public.error_log`, `public.cloud_watch_state`, `public.known_issues`, `public.money_ledger`, and all 7 tables in schema `keeper`.
- **Missing table (1 of 8):** `public.brain_memory` does not exist yet in `cgahfflzotplqsanetbb` (`cloud-brain/schema/brain_memory.sql` requires Chenzo to apply SQL).
- **Loop project drift:** `public.loop_projects` monitors `keeper` (0 rows in `public.project_events`, so `public.loop_health` shows `keeper` as `quiet` with `last_event = NULL`), while `src/loop.ts` (`LOOP_PROJECT = 'block_recovery'`) wrote 26,431 rows under `block_recovery` including fatal `stopped` event `id=30758` at `2026-12-30 11:08:19 PST` (all Borrow-log RPC hosts in cooldown / HTTP 429).
- **Queue and device state:** `public.queue_rows` holds 1,497 rows (`done`: 1,366, `queued`: 130, `next`: 1 = `q01-keeper-repoint`). `public.relay_devices` has 4 active rows (`phone-a`, `phone-b`, `laptop`, `cloud`), all with `last_seen = NULL`. `public.label_health` reports `drift` (`tables_total = 81`, `expected_rows = 41`, `drift_rows = 40`, `unlabelled = 20`).
- **Cloudflare relay routes (probed 2026-12-30 17:46-17:53 PST):** `GET /health` returned `200 {"ok":true}`; `GET /keeper`, `POST /keeper`, `GET /keeper/history`, and `GET /notes` returned `401 {"ok":false,"error":"bad or missing token"}` (live and auth-gated); `GET /errors`, `GET /price`, `POST /price`, `GET /agent`, and `POST /agent` returned `404 {"ok":false,"error":"not found"}` (built in repo/sibling, awaiting Chenzo's Cloudflare deploy with `CLOUDFLARE_API_TOKEN`).
