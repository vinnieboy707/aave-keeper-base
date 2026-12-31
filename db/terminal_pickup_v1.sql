-- PURPOSE: Terminal pickup box v1 (Supabase project cgahfflzotplqsanetbb).
-- Terminal pickup box v1 (Supabase project cgahfflzotplqsanetbb).
--
-- Buffy queues one command for a named device in public.terminal_commands.
-- scripts/terminal-pickup.mjs on that device claims one queued row through
-- public.terminal_claim(text), runs it, writes public.terminal_output and
-- public.terminal_heartbeats, and marks the command done, timeout, failed or
-- refused. public.terminal_latest joins each command to its newest output.
--
-- The tables have row level security on and no policies: only the service
-- role reads or writes them.

create table if not exists public.terminal_commands (
  id bigserial primary key,
  device text not null default 'laptop',
  command text not null,
  note text,
  status text not null default 'queued' check (status in ('queued','running','done','refused','timeout','failed')),
  created_at timestamptz not null default now(),
  picked_at timestamptz,
  finished_at timestamptz,
  exit_code integer
);

create table if not exists public.terminal_output (
  id bigserial primary key,
  command_id bigint not null references public.terminal_commands(id) on delete cascade,
  device text not null,
  exit_code integer,
  output text not null,
  truncated boolean not null default false,
  device_block text,
  started_at timestamptz not null,
  finished_at timestamptz not null,
  duration_ms integer
);

create table if not exists public.terminal_heartbeats (
  id bigserial primary key,
  device text not null,
  at timestamptz not null default now(),
  device_block text not null,
  picked_total bigint not null default 0
);

create or replace function public.terminal_claim(p_device text) returns setof public.terminal_commands language sql as $$ update public.terminal_commands set status = 'running', picked_at = now() where id = (select id from public.terminal_commands where device = p_device and status = 'queued' order by id for update skip locked limit 1) returning *; $$;

revoke all on function public.terminal_claim(text) from public, anon, authenticated;
grant execute on function public.terminal_claim(text) to service_role;

create or replace view public.terminal_latest as select c.id, c.device, c.command, c.note, c.status, c.created_at, c.picked_at, c.finished_at, c.exit_code, o.output, o.truncated, o.duration_ms, o.device_block from public.terminal_commands c left join lateral (select * from public.terminal_output o where o.command_id = c.id order by o.id desc limit 1) o on true order by c.id desc;

alter table public.terminal_commands enable row level security;
alter table public.terminal_output enable row level security;
alter table public.terminal_heartbeats enable row level security;

revoke all on public.terminal_latest from public, anon, authenticated;
grant select on public.terminal_latest to service_role;
grant select, insert, update on public.terminal_commands to service_role;
grant select, insert on public.terminal_output to service_role;
grant select, insert on public.terminal_heartbeats to service_role;
grant usage, select on sequence public.terminal_commands_id_seq to service_role;
grant usage, select on sequence public.terminal_output_id_seq to service_role;
grant usage, select on sequence public.terminal_heartbeats_id_seq to service_role;
