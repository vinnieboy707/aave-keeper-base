-- PURPOSE: Shared runbook mirror for Supabase project cgahfflzotplqsanetbb.
-- Shared runbook mirror for Supabase project cgahfflzotplqsanetbb.
-- Add-only migration. Run in the Supabase SQL editor before `npm run runbook:sync`.

create table if not exists public.shared_runbook (
  project text not null default 'aave-keeper-base',
  version text not null,
  section text not null,
  content text not null,
  hash text not null,
  source text not null,
  read_at_pt text not null,
  updated_at timestamptz not null default now(),
  primary key (project, version, section)
);

comment on table public.shared_runbook is
  'Shared source of truth for the locked runbook. One row per project, version and section. Nothing is deleted by sync.';

alter table public.shared_runbook enable row level security;
revoke all on public.shared_runbook from anon, authenticated;
