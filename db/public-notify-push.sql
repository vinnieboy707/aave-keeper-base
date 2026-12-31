-- PURPOSE: Committed SQL for the shared Honeycomb function `public.notify_push(text, text, text)`.
-- Committed SQL for the shared Honeycomb function `public.notify_push(text, text, text)`.
--
-- Read from the live Supabase project cgahfflzotplqsanetbb on 17 December 2026.
-- `public.tg_notify_fee()` in `db/public-fee-ledger.sql` calls this function on
-- every inserted fee-ledger row, and this function posts the notification to
-- ntfy through `net.http_post` from the pg_net extension.
--
-- Apply this file before `db/public-fee-ledger.sql`. The fee-ledger DDL fails
-- loudly when `public.notify_push` is missing, so the trigger can never be
-- dropped by a rebuild that silently skipped its dependency.
--
-- Idempotent: safe to re-run. Nothing here drops or truncates.

do $$
begin
  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'net' and p.proname = 'http_post'
  ) then
    raise exception 'net.http_post is missing; enable the pg_net extension before applying db/public-notify-push.sql';
  end if;
end $$;

create or replace function public.notify_push(
  p_title text,
  p_body text,
  p_priority text default 'default'
)
returns bigint
language plpgsql
security definer
set search_path to 'public', 'net'
as $function$ declare req_id bigint; prio int; begin prio := case p_priority when 'urgent' then 5 when 'high' then 4 when 'low' then 2 else 3 end; req_id := net.http_post( url := 'https://ntfy.sh', headers := jsonb_build_object('Content-Type', 'application/json'), body := jsonb_build_object('topic', 'chenzo-keeper-7f3a91bd', 'title', p_title, 'message', p_body, 'priority', prio, 'tags', jsonb_build_array('moneybag')), timeout_milliseconds := 5000 ); return req_id; end; $function$;
