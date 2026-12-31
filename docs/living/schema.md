<!-- living-doc: doc=schema edition=037123b8b846 commit=78bf7e67 date=2026-12-31 -->
# Schema — tables, columns, triggers, migrations and version

Purpose: List every SQL table, column, view, trigger, index, owning script and the schema version derived from the real SQL files.

Edition: commit 78bf7e67 | date 2026-12-31 | edition 037123b8b846

Schema version: package version 0.3.0, keeper schema digest b7506dc79818 (first 12 hex of SHA-256 of `db/schema.sql`), Cloud Brain Durable Object migration tag `v1` in `cloud-brain/wrangler.toml`.

The keeper never opens a database connection for a decision. `db/schema.sql` is a mirror written by `scripts/db-sync.ts` after the local audit chain verifies; `npm run db:migrate` applies `db/schema.sql` (dry run by default, `-- --confirm` applies it in one transaction).

## Tables and columns

**What this means:** This section records facts read from this build so a reader can check them without opening code.

| File | Table | Columns |
| --- | --- | --- |
| `db/error_log_v1.sql` | `public.error_log` | id bigserial primary key; ts timestamptz not null default now(); project text not null check (length(trim(project)) > 0); subject text not null check (length(trim(subject)) > 0); detail jsonb not null default '{}'::jsonb; source text not null check (length(trim(source)) > 0); read_at_pt text not null; signature text not null; solomon_feedback_ref text |
| `db/error_log_v1.sql` | `public.cell_log` | id bigserial primary key; ts timestamptz not null default now(); project text not null; kind text not null; subject text not null; detail jsonb not null default '{}'::jsonb; source text not null; read_at_pt text not null; status text not null default 'new'; signature text not null; solomon_feedback_ref text |
| `db/log_accountability_v1.sql` | `public.known_issues` | id bigserial primary key; signature text not null unique; source text not null; title text not null; detail jsonb not null default '{}'::jsonb; first_seen timestamptz not null default now(); last_seen timestamptz not null default now(); fixed_at timestamptz; fix_ref text; proof text; solomon_feedback_ref text |
| `db/log_accountability_v1.sql` | `public.vp_reports` | id bigserial primary key; report_key text not null unique; read_at timestamptz not null; source text not null; open_issues jsonb not null; new_issues jsonb not null default '[]'::jsonb; failed_reads jsonb not null default '[]'::jsonb; solomon_link jsonb not null default '{}'::jsonb; summary jsonb not null default '{}'::jsonb |
| `db/outcome_logs_v1.sql` | `public.success_log` | id bigserial primary key; what text not null; proof text not null; source text not null; read_at_pt text not null; detail jsonb not null default '{}'::jsonb; created_at timestamptz not null default now() |
| `db/outcome_logs_v1.sql` | `public.money_ledger` | id bigserial primary key; chain text not null; route text not null; lender text not null; tx_hash text not null; read_at_pt text not null; detail jsonb not null default '{}'::jsonb; created_at timestamptz not null default now() |
| `db/public-fee-ledger.sql` | `public.fee_ledger` | id bigint not null default nextval('public.fee_ledger_id_seq'::regclass); project text not null; chain text not null; kind text not null; tx_hash text; trade_hash text; native_amount numeric not null; native_symbol text not null; usd_at_time numeric; price_source text; tax_year integer; deductible boolean not null default true; detail jsonb not null default '{}'::jsonb; ts timestamptz not null default now() |
| `db/public-notify-push.sql` | (no table in file) | — |
| `db/schema.sql` | `keeper.audit_lines` | seq bigint primary key; ts timestamptz not null; prev text not null check (prev ~ '^[0-9a-f]{64}$'); hash text not null unique check (hash ~ '^[0-9a-f]{64}$'); event jsonb not null; ingested_at timestamptz not null default now() |
| `db/schema.sql` | `keeper.executions` | tx_hash text primary key check (tx_hash ~ '^0x[0-9a-f]{64}$'); seq bigint not null references keeper.audit_lines (seq) on delete restrict; ts timestamptz not null; block bigint not null check (block >= 0); borrower text not null check (borrower ~ '^0x[0-9a-f]{40}$'); payout_verified boolean; ingested_at timestamptz not null default now() |
| `db/schema.sql` | `keeper.ingest_cursor` | id smallint primary key default 1 check (id = 1); last_seq bigint not null check (last_seq >= 0); last_hash text not null check (last_hash ~ '^[0-9a-f]{64}$'); updated_at timestamptz not null default now() |
| `db/schema.sql` | `keeper.audit_archives` | id bigserial primary key; first_seq bigint not null; last_seq bigint not null; line_count integer not null check (line_count >= 0); sha256 text not null unique check (sha256 ~ '^[0-9a-f]{64}$'); body bytea not null; created_at timestamptz not null default now() |
| `db/schema.sql` | `keeper.policy_snapshots` | id bigserial primary key; captured_at timestamptz not null default now(); day date not null; consecutive_failures integer not null check (consecutive_failures >= 0); race_losses integer not null check (race_losses >= 0); halted boolean not null; last_send_at timestamptz |
| `db/schema.sql` | `keeper.findings` | id bigserial primary key; observed_at timestamptz not null default now(); subject text not null check (length(subject) between 1 and 120); detail jsonb not null default '{}'::jsonb |
| `db/schema.sql` | `keeper.adjustments` | id bigserial primary key; proposed_at timestamptz not null default now(); from_value numeric not null; to_value numeric not null; rationale text not null check (length(rationale) between 10 and 500); applied_at timestamptz; applied_by text |
| `db/shared_ledger_v1.sql` | `public.project_events` | id bigserial primary key; source_project text not null; kind text not null; payload jsonb not null default '{}'::jsonb; ts timestamptz not null default now() |
| `db/shared_ledger_v1.sql` | `public.shared_project_registry` | project text primary key; role text not null; writes text[] not null default '{}'; reads text[] not null default '{}' |
| `db/shared_ledger_v1.sql` | `public.shared_lessons` | id bigserial primary key; project text not null; cause text not null check (length(trim(cause)) > 0); lesson text not null check (length(trim(lesson)) > 0); payload jsonb not null default '{}'::jsonb; source text not null; read_at_pt text not null; ts timestamptz not null default now() |
| `db/shared_ledger_v1.sql` | `public.shared_rules` | rule_key text primary key; rule text not null; version integer not null default 1; cause text not null; lesson text not null; source_event_id bigint; updated_at timestamptz not null default now() |
| `db/shared_ledger_v1.sql` | `public.shared_indicators` | indicator_key text primary key; value jsonb not null; source text not null; read_at_pt text not null; updated_at timestamptz not null default now() |
| `db/shared_ledger_v1.sql` | `public.shared_rule_citations` | id bigserial primary key; project text not null; rule_key text not null references public.shared_rules(rule_key); read_at_pt text not null; action_ref text not null; ts timestamptz not null default now() |
| `db/shared_runbook_v1.sql` | `public.shared_runbook` | project text not null default 'aave-keeper-base'; version text not null; section text not null; content text not null; hash text not null; source text not null; read_at_pt text not null; updated_at timestamptz not null default now() |
| `db/terminal_pickup_v1.sql` | `public.terminal_commands` | id bigserial primary key; device text not null default 'laptop'; command text not null; note text; created_at timestamptz not null default now(); picked_at timestamptz; finished_at timestamptz; exit_code integer |
| `db/terminal_pickup_v1.sql` | `public.terminal_output` | id bigserial primary key; command_id bigint not null references public.terminal_commands(id) on delete cascade; device text not null; exit_code integer; output text not null; truncated boolean not null default false; device_block text; started_at timestamptz not null; finished_at timestamptz not null; duration_ms integer |
| `db/terminal_pickup_v1.sql` | `public.terminal_heartbeats` | id bigserial primary key; device text not null; at timestamptz not null default now(); device_block text not null; picked_total bigint not null default 0 |
| `cloud-brain/schema/brain_memory.sql` | `public.brain_memory` | id bigserial primary key; dedupe_key text not null unique; payload jsonb not null; created_at timestamptz not null default now() |

## Views, triggers and indexes

**What this means:** This section records facts read from this build so a reader can check them without opening code.

| File | Views | Triggers | Indexes |
| --- | --- | --- | --- |
| `db/error_log_v1.sql` | — | — | error_log_signature_idx, error_log_status_idx, error_log_ts_idx |
| `db/log_accountability_v1.sql` | — | — | — |
| `db/outcome_logs_v1.sql` | — | — | money_ledger_state_idx, success_log_kind_idx |
| `db/public-fee-ledger.sql` | — | notify_fee_ins | fee_ledger_project_ts_idx, fee_ledger_year_idx |
| `db/public-notify-push.sql` | — | — | — |
| `db/schema.sql` | keeper.v_candidates, keeper.v_sends, keeper.v_skips | — | adjustments_status_idx, audit_lines_event_idx, audit_lines_ts_idx, executions_block_idx, executions_ts_idx, findings_observed_idx, findings_open_idx, policy_snapshots_captured_idx |
| `db/shared_ledger_v1.sql` | — | — | project_events_source_kind_idx |
| `db/shared_runbook_v1.sql` | — | — | — |
| `db/terminal_pickup_v1.sql` | public.terminal_latest | — | — |
| `cloud-brain/schema/brain_memory.sql` | — | — | brain_memory_kind_created_idx |

## Migrations and owning scripts

**What this means:** This section records facts read from this build so a reader can check them without opening code.

| SQL file | Tables | Scripts that reference this file |
| --- | --- | --- |
| `db/error_log_v1.sql` | public.error_log, public.cell_log | none |
| `db/log_accountability_v1.sql` | public.known_issues, public.vp_reports | `scripts/phone-sql.mjs`, `scripts/process-order-check.mjs` |
| `db/outcome_logs_v1.sql` | public.success_log, public.money_ledger | `scripts/phone-sql.mjs`, `scripts/process-order-check.mjs` |
| `db/public-fee-ledger.sql` | public.fee_ledger | `scripts/process-order-check.mjs` |
| `db/public-notify-push.sql` | — | `scripts/process-order-check.mjs` |
| `db/schema.sql` | keeper.audit_lines, keeper.executions, keeper.ingest_cursor, keeper.audit_archives, keeper.policy_snapshots, keeper.findings, keeper.adjustments | `scripts/db-migrate.ts`, `scripts/living-docs.ts`, `scripts/process-order-check.mjs` |
| `db/shared_ledger_v1.sql` | public.project_events, public.shared_project_registry, public.shared_lessons, public.shared_rules, public.shared_indicators, public.shared_rule_citations | `scripts/phone-sql.mjs`, `scripts/process-order-check.mjs` |
| `db/shared_runbook_v1.sql` | public.shared_runbook | `scripts/phone-sql.mjs`, `scripts/process-order-check.mjs` |
| `db/terminal_pickup_v1.sql` | public.terminal_commands, public.terminal_output, public.terminal_heartbeats | none |
| `cloud-brain/schema/brain_memory.sql` | public.brain_memory | `scripts/living-docs.ts`, `scripts/status.mjs` |

Schema version rule: `db/schema.sql` has no numeric version column or table. The digest above changes when the file changes, so this page and its edition header move with it. The only Durable Object migration declared is `v1` (new SQLite class `BrainState`) in `cloud-brain/wrangler.toml`.
