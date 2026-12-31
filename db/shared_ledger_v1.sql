-- PURPOSE: Shared ledger for Supabase project cgahfflzotplqsanetbb. Add-only.
-- Shared ledger for Supabase project cgahfflzotplqsanetbb. Add-only.
-- Run in the Supabase SQL editor before live writes. No dedupe and no mute.

create table if not exists public.project_events (
  id bigserial primary key,
  source_project text not null,
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  ts timestamptz not null default now()
);
alter table public.project_events add column if not exists source_project text;
alter table public.project_events add column if not exists kind text;
alter table public.project_events add column if not exists payload jsonb default '{}'::jsonb;
alter table public.project_events add column if not exists ts timestamptz default now();
create index if not exists project_events_source_kind_idx on public.project_events (source_project, kind, ts desc);

create table if not exists public.shared_project_registry (
  project text primary key,
  role text not null,
  writes text[] not null default '{}',
  reads text[] not null default '{}',
  status text not null check (status in ('LIVE', 'PARTIAL', 'NOT BUILT', 'FAILED'))
);

create table if not exists public.shared_lessons (
  id bigserial primary key,
  project text not null,
  outcome text not null check (outcome in ('win', 'loss')),
  cause text not null check (length(trim(cause)) > 0),
  lesson text not null check (length(trim(lesson)) > 0),
  payload jsonb not null default '{}'::jsonb,
  source text not null,
  read_at_pt text not null,
  ts timestamptz not null default now()
);

create table if not exists public.shared_rules (
  rule_key text primary key,
  rule text not null,
  version integer not null default 1,
  cause text not null,
  lesson text not null,
  source_event_id bigint,
  updated_at timestamptz not null default now()
);

create table if not exists public.shared_indicators (
  indicator_key text primary key,
  value jsonb not null,
  source text not null,
  read_at_pt text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.shared_rule_citations (
  id bigserial primary key,
  project text not null,
  rule_key text not null references public.shared_rules(rule_key),
  read_at_pt text not null,
  action_ref text not null,
  ts timestamptz not null default now()
);

alter table public.project_events enable row level security;
alter table public.shared_project_registry enable row level security;
alter table public.shared_lessons enable row level security;
alter table public.shared_rules enable row level security;
alter table public.shared_indicators enable row level security;
alter table public.shared_rule_citations enable row level security;
revoke all on public.project_events, public.shared_project_registry, public.shared_lessons, public.shared_rules, public.shared_indicators, public.shared_rule_citations from anon, authenticated;
