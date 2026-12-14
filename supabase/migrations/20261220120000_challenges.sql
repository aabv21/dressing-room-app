-- Personal challenges (docs/database.md#publicchallenges): one open at a time per user, written by the app
-- through PostgREST under RLS and these column grants. Progress is computed on the phone, never stored.

create type public.challenge_kind as enum (
  'log_days',
  'rewear_forgotten',
  'distinct_outfits',
  'every_shoe',
  'top_rated_again',
  'let_go',
  'color_variety',
  'closet_share'
);

comment on type public.challenge_kind is
  'The challenge catalog; each kind''s rule lives in the app (src/challenges/challengeRules.ts).';

create table public.challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind public.challenge_kind not null,
  -- A count, or a percent for closet_share; each kind's own bounds are the app's.
  target smallint not null,
  starts_on date not null,
  ends_on date not null,
  paused_at timestamptz,
  completed_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  constraint challenges_target_check check (target between 1 and 100),
  -- The app picks at most 92 days; resuming after a pause moves the end later, up to 182 days in all.
  constraint challenges_dates_check check (ends_on >= starts_on and ends_on - starts_on <= 182),
  constraint challenges_closed_once_check check (completed_at is null or ended_at is null),
  constraint challenges_paused_open_check check (paused_at is null or (completed_at is null and ended_at is null))
);

comment on table public.challenges is
  'A personal challenge: a kind, a target and a window the user picked. Open while neither completed_at '
  'nor ended_at is set; at most one open per user. Progress is computed by the app from wears and garments.';

-- One open challenge per user: a second open insert raises 23505, which the app reads as "another phone
-- started one".
create unique index challenges_one_open_key on public.challenges (user_id)
  where completed_at is null and ended_at is null;

-- The app reads the newest one.
create index challenges_user_id_created_at_idx on public.challenges (user_id, created_at desc);

alter table public.challenges enable row level security;

create policy "challenges_select_own" on public.challenges
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "challenges_insert_own" on public.challenges
  for insert
  to authenticated
  with check (user_id = (select auth.uid()));

create policy "challenges_update_own" on public.challenges
  for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.challenges from anon;

-- A challenge is started, paused, resumed (which moves its end), completed or ended; its kind, target and
-- start never change, and it's never deleted (the account's deletion cascades). The revokes make those
-- writes raise 42501 instead of matching zero rows.
revoke insert, update, delete, truncate, trigger, references on public.challenges from authenticated;

grant insert (id, kind, target, starts_on, ends_on) on public.challenges to authenticated;

grant update (ends_on, paused_at, completed_at, ended_at) on public.challenges to authenticated;

-- The writes the grants allow, held to what the app does: a closed challenge stays closed, the stamps are the
-- server's clock, and the end moves only when a paused challenge resumes, by the days it rested (a day of slack
-- for the user's time zone). Only a client's write is held to it; the server's own writes aren't.
create function public.challenges_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (old.completed_at is not null and new.completed_at is null) or (old.ended_at is not null and new.ended_at is null) then
    raise exception using errcode = '23514', message = 'challenges: a closed challenge stays closed';
  end if;
  if (select auth.uid()) is null then
    return new;
  end if;
  if new.completed_at is distinct from old.completed_at and new.completed_at is not null then
    new.completed_at := now();
  end if;
  if new.ended_at is distinct from old.ended_at and new.ended_at is not null then
    new.ended_at := now();
  end if;
  if new.paused_at is distinct from old.paused_at and new.paused_at is not null then
    new.paused_at := now();
  end if;
  if new.ends_on <> old.ends_on and not (
    old.paused_at is not null
    and new.paused_at is null
    and new.ends_on > old.ends_on
    and new.ends_on - old.ends_on <= (now() at time zone 'utc')::date - (old.paused_at at time zone 'utc')::date + 1
  ) then
    raise exception using errcode = '23514', message = 'challenges: the end moves only on a resume, by the days it rested';
  end if;
  return new;
end;
$$;

comment on function public.challenges_guard() is
  'Before each challenges update: no reopening (23514); for a client, server-clock stamps and an end that moves '
  'only on a resume, by at most the days it rested plus one (23514).';

revoke execute on function public.challenges_guard() from public, anon, authenticated;

create trigger challenges_guard
  before update on public.challenges
  for each row execute function public.challenges_guard();
