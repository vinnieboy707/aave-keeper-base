-- PURPOSE: One error path for Supabase project cgahfflzotplqsanetbb. Add-only.
-- One error path for Supabase project cgahfflzotplqsanetbb. Add-only.
-- Every project writes error rows to public.error_log with this one schema.
-- Where public.error_log does not exist, the shared public.cell_log table uses
-- the same columns (the shape in this file), and the writer falls back to it.
-- Run in the Supabase SQL editor before live writes.

create table if not exists public.error_log (
  id bigserial primary key,
  ts timestamptz not null default now(),
  project text not null check (length(trim(project)) > 0),
  kind text not null check (kind ~ '^[a-z][a-z0-9_]{0,62}$'),
  severity text not null check (severity in ('info', 'warn', 'error', 'critical')),
  subject text not null check (length(trim(subject)) > 0),
  detail jsonb not null default '{}'::jsonb,
  source text not null check (length(trim(source)) > 0),
  read_at_pt text not null,
  status text not null default 'new' check (status in ('new', 'seen', 'closed')),
  signature text not null,
  solomon_feedback_ref text
);

comment on table public.error_log is
  'The one error table for every project. One schema, one writer path (src/error-log.mjs), and Solomon reads new rows for shared_lessons, known_issues and the agent boards.';

create index if not exists error_log_ts_idx on public.error_log (ts desc);
create index if not exists error_log_signature_idx on public.error_log (signature);
create index if not exists error_log_status_idx on public.error_log (status, ts desc);

-- Shared fallback table. Same columns as public.error_log; created only when the
-- shared cell_log is not present yet.
create table if not exists public.cell_log (
  id bigserial primary key,
  ts timestamptz not null default now(),
  project text not null,
  kind text not null,
  severity text not null check (severity in ('info', 'warn', 'error', 'critical')),
  subject text not null,
  detail jsonb not null default '{}'::jsonb,
  source text not null,
  read_at_pt text not null,
  status text not null default 'new',
  signature text not null,
  solomon_feedback_ref text
);

alter table public.error_log enable row level security;
alter table public.cell_log enable row level security;
revoke all on public.error_log from anon, authenticated;
revoke all on public.cell_log from anon, authenticated;
grant select, insert, update on public.error_log to service_role;
grant select, insert, update on public.cell_log to service_role;
