-- Crash reports from the app, kept in this project instead of a third-party service: `client_errors` and
-- `client_error_drops`, written only through `report_client_error()`, and their 30-day cleanup.

-- public.client_errors -----------------------------------------------------------------------------

-- One row per report. `user_id` is null for a signed-out caller. No client reads it: the owner does,
-- with `pnpm errors` (docs/owner-runbook.md).
create table public.client_errors (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete cascade,
  message text not null,
  stack text,
  route text,
  app_version text,
  update_id text,
  platform text,
  created_at timestamptz not null default now(),
  constraint client_errors_message_length check (char_length(message) between 1 and 500),
  constraint client_errors_stack_length check (char_length(stack) <= 4000),
  constraint client_errors_route_length check (char_length(route) <= 200),
  constraint client_errors_app_version_length check (char_length(app_version) <= 40),
  constraint client_errors_update_id_length check (char_length(update_id) <= 64),
  constraint client_errors_platform_length check (char_length(platform) <= 40)
);

comment on table public.client_errors is
  'Crash reports from the app (scrubbed of emails and tokens on the phone), kept 30 days. Written '
  'only through report_client_error(); no client grants. The owner reads them with pnpm errors.';

-- The per-user and anon limits filter by caller and hour (an anon caller is `user_id is null`, which a
-- btree index serves); the signed-in ceiling and the daily cleanup filter by time.
create index client_errors_user_id_created_at_idx on public.client_errors (user_id, created_at);
create index client_errors_created_at_idx on public.client_errors (created_at);

alter table public.client_errors enable row level security;

revoke all on public.client_errors from anon, authenticated;

-- public.client_error_drops ------------------------------------------------------------------------

-- Reports a limit turned away, counted per UTC hour and reason, so a full pool shows up in
-- `pnpm errors` instead of looking like a quiet day.
create table public.client_error_drops (
  hour timestamptz not null,
  reason text not null,
  count integer not null,
  primary key (hour, reason),
  constraint client_error_drops_reason_check check (reason in ('anon_cap', 'user_cap', 'global_cap')),
  constraint client_error_drops_count_check check (count > 0)
);

comment on table public.client_error_drops is
  'Crash reports report_client_error() dropped, per UTC hour and reason (anon_cap, user_cap, '
  'global_cap); kept 30 days. No client grants. The owner reads them with pnpm errors.';

alter table public.client_error_drops enable row level security;

revoke all on public.client_error_drops from anon, authenticated;

-- public.report_client_error() ----------------------------------------------------------------------

-- Stores one report for the caller, truncated to the columns' limits, from two pools that can't use up
-- each other: signed-out callers share 30 an hour (nothing a signed-out client sends can tell callers
-- apart without letting an attacker rotate it), and signed-in users get 20 an hour each under a
-- 2,000-an-hour ceiling for all of them together. Each pool is locked before it's counted, so
-- concurrent calls can't pass a cap; a dropped report is counted in client_error_drops. Answers void
-- either way: the app has nothing to do with a refusal, and a spammer learns nothing.
create function public.report_client_error(
  p_message text,
  p_stack text default null,
  p_route text default null,
  p_app_version text default null,
  p_update_id text default null,
  p_platform text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_drop text;
begin
  if p_message is null or btrim(p_message) = '' then
    return;
  end if;

  -- Locks in one order (the user, then the signed-in pool), so two calls never wait on each other.
  if v_user_id is null then
    perform pg_advisory_xact_lock(hashtextextended('client_errors:anon', 0));
    if (select count(*) from public.client_errors
        where user_id is null and created_at > now() - interval '1 hour') >= 30 then
      v_drop := 'anon_cap';
    end if;
  else
    perform pg_advisory_xact_lock(hashtextextended('client_errors:user:' || v_user_id::text, 0));
    if (select count(*) from public.client_errors
        where user_id = v_user_id and created_at > now() - interval '1 hour') >= 20 then
      v_drop := 'user_cap';
    else
      perform pg_advisory_xact_lock(hashtextextended('client_errors:signed_in', 0));
      if (select count(*) from public.client_errors
          where user_id is not null and created_at > now() - interval '1 hour') >= 2000 then
        v_drop := 'global_cap';
      end if;
    end if;
  end if;

  if v_drop is not null then
    insert into public.client_error_drops (hour, reason, count)
    values (date_trunc('hour', now(), 'UTC'), v_drop, 1)
    on conflict (hour, reason) do update set count = public.client_error_drops.count + 1;
    return;
  end if;

  insert into public.client_errors (user_id, message, stack, route, app_version, update_id, platform)
  values (
    v_user_id,
    left(p_message, 500),
    left(p_stack, 4000),
    left(p_route, 200),
    left(p_app_version, 40),
    left(p_update_id, 64),
    left(p_platform, 40)
  );
exception
  -- A deleted account's access token stays valid until it expires; its report has no one to belong to.
  when foreign_key_violation then
    return;
end;
$$;

alter function public.report_client_error(text, text, text, text, text, text) owner to postgres;

comment on function public.report_client_error(text, text, text, text, text, text) is
  'Stores a crash report for the caller (auth.uid(), or none when signed out), truncated: signed-out '
  'callers share 30 an hour; signed-in users get 20 an hour each, 2,000 an hour together. Each drop is '
  'counted in client_error_drops. Void either way.';

revoke execute on function public.report_client_error(text, text, text, text, text, text) from public;
grant execute on function public.report_client_error(text, text, text, text, text, text) to anon, authenticated;

-- public.prune_expired_caches(): crash reports and drop counts over 30 days old ---------------------

-- The other lines are unchanged from 20261125120000_push_notifications.sql.
create or replace function public.prune_expired_caches()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.rating_cache
  where created_at < now() - interval '30 days'
     or (result -> 'degraded' = 'true'::jsonb and created_at < now() - interval '2 hours');

  delete from public.lucky_cache
  where created_at < now() - interval '30 days'
     or (result -> 'degraded' = 'true'::jsonb and created_at < now() - interval '2 hours');

  delete from public.weather_cache
  where hour < now() - interval '2 days';

  delete from public.for_you_cache f
  where f.created_at < now() - interval '8 days'
    and exists (
      select 1 from public.for_you_cache newer
      where newer.user_id = f.user_id and newer.created_at > f.created_at
    );

  delete from public.trip_cache
  where created_at < now() - interval '7 hours';

  delete from public.planned_outfits
  where planned_on < (now() at time zone 'utc')::date - 30;

  delete from public.push_claims
  where expires_at < now();

  delete from public.push_claim_starts
  where started_at < now() - interval '1 hour';

  delete from public.client_errors
  where created_at < now() - interval '30 days';

  delete from public.client_error_drops
  where hour < now() - interval '30 days';

  delete from cron.job_run_details d
  using cron.job j
  where j.jobid = d.jobid
    and j.jobname = 'prune-expired-caches'
    and d.end_time < now() - interval '30 days';
end;
$$;
