-- The daily AI limits move from each function's constant into `public.quota_limits`, read by a
-- 3-argument `consume_quota` (the functions stop passing a limit) and by `quota_status`, which tells
-- the app how many uses are left today (docs/database.md#publicusage_counters).

-- public.quota_limits -----------------------------------------------------------------------------

-- A table, not constants in SQL: the owner can tune a limit from the SQL editor without a deploy, as
-- with app_config. The values are the functions' former constants.
create table public.quota_limits (
  kind public.quota_kind primary key,
  daily_limit integer not null,
  constraint quota_limits_daily_limit_check check (daily_limit >= 1)
);

comment on table public.quota_limits is
  'Each AI quota kind''s daily limit per user. Read only by consume_quota() and quota_status() '
  '(security definer); no client grants. The owner changes a limit in the SQL editor.';

insert into public.quota_limits (kind, daily_limit) values
  ('extraction', 100),
  ('rating', 50),
  ('lucky', 10),
  ('for_you', 1),
  ('trip', 5),
  ('buy_check', 5),
  ('stylist', 20);

alter table public.quota_limits enable row level security;

revoke all on public.quota_limits from anon, authenticated;

-- public.quota_day() ------------------------------------------------------------------------------

-- The day a counter counts on: the app's local day when it is within one day of UTC (every time zone
-- is), else, or with no day (extraction runs from a trigger), the UTC day.
create function public.quota_day(p_day date)
returns date
language sql
stable
set search_path = ''
as $$
  select case
    when p_day between (now() at time zone 'utc')::date - 1 and (now() at time zone 'utc')::date + 1 then p_day
    else (now() at time zone 'utc')::date
  end
$$;

revoke execute on function public.quota_day(date) from public, anon, authenticated;

-- public.consume_quota(uuid, quota_kind, date) ----------------------------------------------------

create function public.consume_quota(p_user_id uuid, p_kind public.quota_kind, p_day date default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer;
  v_written boolean;
begin
  select daily_limit into v_limit from public.quota_limits where kind = p_kind;
  if v_limit is null then
    return false;
  end if;

  insert into public.usage_counters (user_id, day, kind, count)
  values (p_user_id, public.quota_day(p_day), p_kind, 1)
  on conflict (user_id, day, kind) do update
    set count = public.usage_counters.count + 1
    where public.usage_counters.count < v_limit
  returning true into v_written;

  return coalesce(v_written, false);
end;
$$;

comment on function public.consume_quota(uuid, public.quota_kind, date) is
  'Spends one use of p_kind for p_user_id on quota_day(p_day) when under quota_limits.daily_limit; '
  'false when spent or when the kind has no limit. Service role only.';

revoke execute on function public.consume_quota(uuid, public.quota_kind, date) from public, anon, authenticated;
grant execute on function public.consume_quota(uuid, public.quota_kind, date) to service_role;

-- NOTE: the limit-taking consume_quota overloads stay for functions deployed before this migration; drop them in the next migration once every function is redeployed.

-- public.quota_status() ---------------------------------------------------------------------------

-- security definer: usage_counters and quota_limits have no client grants. Only the caller's rows.
create function public.quota_status(p_local_day date)
returns table (kind public.quota_kind, used integer, daily_limit integer, resets_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with days as (
    select
      (now() at time zone 'utc')::date as utc_day,
      public.quota_day(p_local_day) as counted_day
  )
  select
    l.kind,
    coalesce(c.count, 0),
    l.daily_limit,
    -- Null: the counter is the caller's local day and resets at their midnight.
    case
      when l.kind = 'extraction' or d.counted_day is distinct from p_local_day
        then (d.utc_day + 1)::timestamp at time zone 'utc'
    end
  from public.quota_limits l
  cross join days d
  left join public.usage_counters c
    on c.user_id = (select auth.uid())
   and c.kind = l.kind
   and c.day = case when l.kind = 'extraction' then d.utc_day else d.counted_day end
  order by l.kind
$$;

comment on function public.quota_status(date) is
  'The caller''s uses of each quota kind on p_local_day (the UTC day for extraction, or when p_local_day '
  'is over a day from UTC), the stored limit, and resets_at: null at the caller''s local midnight, else '
  'the next UTC midnight. Authenticated only.';

revoke execute on function public.quota_status(date) from public, anon;
grant execute on function public.quota_status(date) to authenticated;
