-- PURPOSE: Committed DDL for Supabase `public.fee_ledger` (project cgahfflzotplqsanetbb).
-- Committed DDL for Supabase `public.fee_ledger` (project cgahfflzotplqsanetbb).
--
-- Read from the live database on 17 December 2026 with read-only catalog
-- queries. This file lets the table be rebuilt from the repository alone.
--
-- Idempotent: safe to re-run. Nothing here drops or truncates.
--
-- The live table has the notification trigger `notify_fee_ins` calling
-- `public.tg_notify_fee()`. That function is committed here with its live
-- definition. It calls the shared Honeycomb function `public.notify_push()`,
-- committed in `db/public-notify-push.sql` with its live definition. Apply
-- `db/public-notify-push.sql` first: this file fails loudly when
-- `public.notify_push` is missing instead of creating the table without its
-- trigger.

create sequence if not exists public.fee_ledger_id_seq
  as bigint
  start with 1
  increment by 1
  minvalue 1
  maxvalue 9223372036854775807
  no cycle
  cache 1;

create table if not exists public.fee_ledger (
  id            bigint not null default nextval('public.fee_ledger_id_seq'::regclass),
  project       text not null,
  chain         text not null,
  kind          text not null,
  tx_hash       text,
  trade_hash    text,
  native_amount numeric not null,
  native_symbol text not null,
  usd_at_time   numeric,
  price_source  text,
  tax_year      integer,
  deductible    boolean not null default true,
  detail        jsonb not null default '{}'::jsonb,
  ts            timestamptz not null default now(),
  constraint fee_ledger_pkey primary key (id),
  constraint fee_ledger_project_check check (project = any (array['chronos', 'block_recovery', 'honeycomb', 'relay'])),
  constraint fee_ledger_kind_check check (kind = any (array['gas', 'swap_fee', 'flash_loan_fee', 'bridge_fee', 'withdrawal_fee', 'slippage', 'other'])),
  constraint fee_ledger_tx_hash_kind_key unique (tx_hash, kind)
);

alter sequence public.fee_ledger_id_seq owned by public.fee_ledger.id;

create index if not exists fee_ledger_project_ts_idx on public.fee_ledger (project, ts desc);
create index if not exists fee_ledger_year_idx on public.fee_ledger (tax_year, kind);

create or replace function public.tg_notify_fee()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$ begin perform public.notify_push('Cost ledger row written', 'Project ' || coalesce(new.project,'?') || ' | ' || coalesce(new.kind,'?') || ' | ' || coalesce(new.native_amount::text,'?') || ' ' || coalesce(new.native_symbol,'?') || ' | tx ' || left(coalesce(new.tx_hash,'none'),10), 'high'); return new; end; $function$;

alter table public.fee_ledger enable row level security;

do $$
begin
  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'tg_notify_fee'
  ) then
    raise exception 'public.tg_notify_fee() is missing; apply db/public-fee-ledger.sql from the top';
  end if;
  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'notify_push'
  ) then
    raise exception 'public.notify_push(text, text, text) is missing; apply db/public-notify-push.sql before db/public-fee-ledger.sql';
  end if;
  if not exists (
    select 1
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'fee_ledger' and t.tgname = 'notify_fee_ins'
  ) then
    execute 'create trigger notify_fee_ins after insert on public.fee_ledger for each row execute function public.tg_notify_fee()';
  end if;
end $$;
