-- PURPOSE: Keeper records mirror (Postgres / Supabase).
-- Keeper records mirror (Postgres / Supabase).
--
-- This schema is a mirror, never a dependency of a decision. The authority is
-- the local hash-chained log in `logs/audit.jsonl`: the keeper never opens a
-- database connection, and `scripts/db-sync.ts` copies the chain here only
-- after the whole file verifies. A filing can then be queried from a second
-- machine without trusting the host that produced it.
--
-- Idempotent: safe to re-run. Nothing here drops or truncates.

create schema if not exists keeper;

comment on schema keeper is
  'Durable mirror of the Aave keeper audit chain. Written only by scripts/db-sync.ts after the local chain verifies.';

create table if not exists keeper.audit_lines (
  seq         bigint primary key,
  ts          timestamptz not null,
  prev        text not null check (prev ~ '^[0-9a-f]{64}$'),
  hash        text not null unique check (hash ~ '^[0-9a-f]{64}$'),
  event       jsonb not null,
  ingested_at timestamptz not null default now()
);

comment on table keeper.audit_lines is
  'One row per audit line. prev and hash are copied verbatim so the chain can be re-verified on this side.';

create index if not exists audit_lines_ts_idx on keeper.audit_lines (ts);
create index if not exists audit_lines_event_idx on keeper.audit_lines ((event ->> 'event'));

create table if not exists keeper.executions (
  tx_hash         text primary key check (tx_hash ~ '^0x[0-9a-f]{64}$'),
  seq             bigint not null references keeper.audit_lines (seq) on delete restrict,
  ts              timestamptz not null,
  block           bigint not null check (block >= 0),
  borrower        text not null check (borrower ~ '^0x[0-9a-f]{40}$'),
  gas_used        numeric(38, 0) not null check (gas_used >= 0),
  payout_verified boolean,
  profit_raw      numeric(78, 0),
  ingested_at     timestamptz not null default now()
);

comment on table keeper.executions is
  'One row per confirmed liquidation, keyed by transaction hash so a resumed keeper cannot count the same execution twice.';

create index if not exists executions_block_idx on keeper.executions (block);
create index if not exists executions_ts_idx on keeper.executions (ts);

create table if not exists keeper.ingest_cursor (
  id         smallint primary key default 1 check (id = 1),
  last_seq   bigint not null check (last_seq >= 0),
  last_hash  text not null check (last_hash ~ '^[0-9a-f]{64}$'),
  updated_at timestamptz not null default now()
);

comment on table keeper.ingest_cursor is
  'The last seq and hash the mirror has seen. A mismatch with the local chain is a refusal, not a re-sync.';

create table if not exists keeper.audit_archives (
  id         bigserial primary key,
  first_seq  bigint not null,
  last_seq   bigint not null,
  line_count integer not null check (line_count >= 0),
  sha256     text not null unique check (sha256 ~ '^[0-9a-f]{64}$'),
  body       bytea not null,
  created_at timestamptz not null default now(),
  check (last_seq >= first_seq)
);

comment on table keeper.audit_archives is
  'Byte-exact copies of a sealed audit file, one row per distinct digest. Off-host storage that can be re-verified from its own sha256.';

-- Defense in depth. The mirror is read with the database password over a
-- direct connection; PostgREST does not expose this schema, and RLS with no
-- policy denies anon/authenticated even if it were exposed by mistake.
create table if not exists keeper.policy_snapshots (
  id                   bigserial primary key,
  captured_at          timestamptz not null default now(),
  day                  date not null,
  repaid_usd_today     numeric(20, 8) not null check (repaid_usd_today >= 0),
  gas_usd_today        numeric(20, 8) not null check (gas_usd_today >= 0),
  consecutive_failures integer not null check (consecutive_failures >= 0),
  race_losses          integer not null check (race_losses >= 0),
  halted               boolean not null,
  last_send_at         timestamptz
);

comment on table keeper.policy_snapshots is
  'The keeper state file as read at each sync: the daily budget and breaker position over time.';

create index if not exists policy_snapshots_captured_idx on keeper.policy_snapshots (captured_at desc);

create table if not exists keeper.findings (
  id          bigserial primary key,
  observed_at timestamptz not null default now(),
  code        text not null check (code ~ '^[a-z][a-z0-9_]{2,60}$'),
  severity    text not null check (severity in ('info', 'warn', 'error', 'critical')),
  subject     text not null check (length(subject) between 1 and 120),
  detail      jsonb not null default '{}'::jsonb,
  status      text not null default 'open' check (status in ('open', 'acknowledged', 'resolved'))
);

comment on table keeper.findings is
  'Deterministic monitor output. One open row per code+subject; a resolved finding is never reopened silently.';

create unique index if not exists findings_open_idx on keeper.findings (code, subject) where status = 'open';
create index if not exists findings_observed_idx on keeper.findings (observed_at desc);

create table if not exists keeper.adjustments (
  id          bigserial primary key,
  proposed_at timestamptz not null default now(),
  source      text not null check (source in ('monitor', 'ai', 'operator')),
  knob        text not null check (knob ~ '^[A-Z][A-Z0-9_]{2,40}$'),
  from_value  numeric not null,
  to_value    numeric not null,
  rationale   text not null check (length(rationale) between 10 and 500),
  status      text not null default 'proposed' check (status in ('proposed', 'approved', 'rejected', 'applied')),
  applied_at  timestamptz,
  applied_by  text,
  check (status <> 'applied' or (applied_at is not null and applied_by is not null))
);

comment on table keeper.adjustments is
  'A proposed change to one bounded operational knob. Only an operator can move one to applied; the AI can only insert proposed.';

create index if not exists adjustments_status_idx on keeper.adjustments (status, proposed_at desc);

-- Filing views over the chain. security_invoker keeps the base tables' RLS in
-- force for whoever queries them.
create or replace view keeper.v_candidates with (security_invoker = true) as
select seq, ts, event ->> 'user' as borrower,
       (event ->> 'netUsd')::numeric as net_usd,
       (event ->> 'debtUsd')::numeric as debt_usd,
       event ->> 'rule' as rule
from keeper.audit_lines where event ->> 'event' = 'candidate';

create or replace view keeper.v_skips with (security_invoker = true) as
select seq, ts, event ->> 'user' as borrower, event ->> 'rule' as rule, event ->> 'reason' as reason
from keeper.audit_lines where event ->> 'event' = 'skip';

create or replace view keeper.v_sends with (security_invoker = true) as
select seq, ts, event ->> 'user' as borrower, event ->> 'via' as via,
       (event ->> 'debtUsd')::numeric as debt_usd,
       (event ->> 'tipGwei')::numeric as tip_gwei,
       (event ->> 'maxFeeGwei')::numeric as max_fee_gwei
from keeper.audit_lines where event ->> 'event' = 'send';

alter table keeper.audit_lines    enable row level security;
alter table keeper.executions     enable row level security;
alter table keeper.ingest_cursor  enable row level security;
alter table keeper.audit_archives enable row level security;
alter table keeper.policy_snapshots enable row level security;
alter table keeper.findings         enable row level security;
alter table keeper.adjustments      enable row level security;

do $$
declare role_name text;
begin
  foreach role_name in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      execute format('revoke all on schema keeper from %I', role_name);
      execute format('revoke all on all tables in schema keeper from %I', role_name);
      execute format('revoke all on all sequences in schema keeper from %I', role_name);
    end if;
  end loop;
end $$;
