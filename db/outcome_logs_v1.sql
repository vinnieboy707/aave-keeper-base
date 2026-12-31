-- PURPOSE: Success log and money ledger for Supabase project cgahfflzotplqsanetbb.
-- Success log and money ledger for Supabase project cgahfflzotplqsanetbb.
-- Add-only migration. Run in the Supabase SQL editor before writers post rows.

create table if not exists public.success_log (
  id bigserial primary key,
  kind text not null check (kind in ('win', 'sent_trade', 'passed_check', 'deploy', 'config_change')),
  what text not null,
  proof text not null,
  source text not null,
  read_at_pt text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

comment on table public.success_log is
  'One success row for every win, sent trade, passed check, deploy and config change, with proof, source and Pacific read time.';

create table if not exists public.money_ledger (
  id bigserial primary key,
  chain text not null,
  route text not null,
  lender text not null,
  size_usd numeric(20,6) not null check (size_usd >= 0),
  gross_usd numeric(20,6) not null,
  fees_usd numeric(20,6) not null check (fees_usd >= 0),
  gas_usd numeric(20,6) not null check (gas_usd >= 0),
  net_usd numeric(20,6) not null,
  tx_hash text not null,
  state text not null check (state in ('expected', 'pending', 'confirmed', 'failed')),
  read_at_pt text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (net_usd = gross_usd - fees_usd - gas_usd)
);

comment on table public.money_ledger is
  'One row for every cent that moves or is expected to move; net must equal gross minus fees minus gas.';

create index if not exists money_ledger_state_idx on public.money_ledger (state, created_at desc);
create index if not exists success_log_kind_idx on public.success_log (kind, created_at desc);

alter table public.success_log enable row level security;
alter table public.money_ledger enable row level security;
revoke all on public.success_log from anon, authenticated;
revoke all on public.money_ledger from anon, authenticated;
