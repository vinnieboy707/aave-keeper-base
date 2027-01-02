-- PURPOSE: Live shared rate-limit usage table and view for every outbound host and API in Supabase project cgahfflzotplqsanetbb. Add-only.
-- Live shared rate-limit usage for every outbound host and API.
--
-- Written by `npm run rate:budget` (src/rate-budget.ts writeRateBudgetUsageToSupabase)
-- once per run: one row per host per read time. Append-only history; the newest
-- read_at per host is the live state. A missing host key writes nothing and
-- reports NOT WRITTEN, never a zero row.

create table if not exists public.rate_budget_usage (
  id                 bigserial primary key,
  host_id            text not null,
  host               text not null,
  window_seconds     integer not null check (window_seconds > 0),
  limit_value        numeric,
  limit_unit         text not null,
  limit_status       text not null check (limit_status in ('OK', 'OPERATOR_BUDGET', 'NOT_CALLED', 'FAILED')),
  calls_used         integer not null check (calls_used >= 0),
  calls_left         integer not null check (calls_left >= 0),
  reset_at           timestamptz not null,
  last_error         text,
  read_at            timestamptz not null,
  headroom_pct       numeric not null check (headroom_pct >= 0 and headroom_pct < 100),
  state              text not null check (state in ('OK', 'COOLDOWN', 'FAILED')),
  live_state         text not null,
  budget_per_minute  numeric not null check (budget_per_minute >= 0),
  planned_per_minute numeric not null check (planned_per_minute >= 0),
  source_url         text not null,
  source_read_at     text not null,
  locations          jsonb not null default '[]'::jsonb,
  key_env            text,
  needs_chenzo       text
);

comment on table public.rate_budget_usage is
  'One row per outbound host per rate-budget run: host, limit window, calls used, calls left, reset time, last error, headroom, state, read time and every code file:line that calls or lists the host.';

create index if not exists rate_budget_usage_host_read_idx
  on public.rate_budget_usage (host_id, read_at desc);

create index if not exists rate_budget_usage_read_idx
  on public.rate_budget_usage (read_at desc);

-- Newest row per host, with headroom and state for the live table.
create or replace view public.rate_budget_live as
select distinct on (host_id)
  host_id, host, window_seconds, limit_value, limit_unit, limit_status,
  calls_used, calls_left, reset_at, last_error, read_at, headroom_pct,
  state, live_state, budget_per_minute, planned_per_minute, source_url,
  source_read_at, locations, key_env, needs_chenzo
from public.rate_budget_usage
order by host_id, read_at desc, id desc;
