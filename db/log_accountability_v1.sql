-- PURPOSE: Log accountability tables for Supabase project cgahfflzotplqsanetbb.
-- Log accountability tables for Supabase project cgahfflzotplqsanetbb.
-- Run this SQL in the Supabase SQL editor before the writer can post rows.
-- This is an add-only migration. It does not mute, delete or hide any row.

create table if not exists public.known_issues (
  id bigserial primary key,
  signature text not null unique,
  source text not null,
  severity text not null check (severity in ('info', 'warn', 'error', 'critical')),
  status text not null default 'open' check (status in ('open', 'fixing', 'fixed', 'verified')),
  title text not null,
  detail jsonb not null default '{}'::jsonb,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  fixed_at timestamptz,
  fix_ref text,
  proof text,
  solomon_feedback_ref text
);

comment on table public.known_issues is
  'Fix tracker for every issue seen in the log tables. A row is never a silencer: open rows stay open until a fix proof is recorded.';

create table if not exists public.vp_reports (
  id bigserial primary key,
  report_key text not null unique,
  read_at timestamptz not null,
  source text not null,
  status text not null check (status in ('PASS', 'FAILED')),
  open_issues jsonb not null,
  new_issues jsonb not null default '[]'::jsonb,
  failed_reads jsonb not null default '[]'::jsonb,
  solomon_link jsonb not null default '{}'::jsonb,
  summary jsonb not null default '{}'::jsonb
);

comment on table public.vp_reports is
  'Every VP report lists every open known issue on every run. A failed source read is stored as FAILED and never as an empty report.';

alter table public.known_issues enable row level security;
alter table public.vp_reports enable row level security;
revoke all on public.known_issues from anon, authenticated;
revoke all on public.vp_reports from anon, authenticated;
