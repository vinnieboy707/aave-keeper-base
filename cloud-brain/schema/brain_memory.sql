-- PURPOSE: Honeycomb Cloud Brain shared memory (Supabase project cgahfflzotplqsanetbb).
-- Honeycomb Cloud Brain shared memory (Supabase project cgahfflzotplqsanetbb).
-- One table for decisions, predictions, outcomes and lessons. De-duplicated by
-- dedupe_key. The brain never writes money tables.
--
-- Run once in the Supabase SQL editor. No anon policies: the Worker uses the
-- service role key, which never leaves Worker secrets.

create table if not exists public.brain_memory (
  id bigserial primary key,
  dedupe_key text not null unique,
  kind text not null check (kind in ('decision', 'prediction', 'outcome', 'lesson')),
  payload jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists brain_memory_kind_created_idx
  on public.brain_memory (kind, created_at desc);

alter table public.brain_memory enable row level security;

-- No policies are created on purpose: anon/authenticated clients cannot read
-- or write. The service role bypasses RLS.
