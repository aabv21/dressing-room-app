-- The diary, Build and the garment detail (docs/database.md): the user's time zone, past days and the laundry,
-- no future wear, outfit photos, garments' brand, size and notes, and changing a saved outfit in place.

-- public.profiles: the time zone --------------------------------------------------------------------

alter table public.profiles add column timezone text;

comment on column public.profiles.timezone is
  'The phone''s IANA time zone (e.g. Europe/Madrid), which the app stores when it changes; null until then. '
  'Decides which calendar day a wash falls on. Covered by the existing profile policies.';

-- A trigger, not a CHECK: reading pg_timezone_names takes tens of milliseconds, which only a write of
-- the zone should pay.
create function public.check_timezone()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = new.timezone) then
    raise exception using errcode = '23514', message = 'profiles.timezone is not a time zone Postgres lists';
  end if;
  return new;
end;
$$;

comment on function public.check_timezone() is 'Refuses (23514) a profiles.timezone that pg_timezone_names doesn''t list.';

revoke execute on function public.check_timezone() from public, anon, authenticated;

create trigger profiles_check_timezone
  before insert or update of timezone on public.profiles
  for each row when (new.timezone is not null)
  execute function public.check_timezone();

create function public.user_day(p_user_id uuid, p_at timestamptz)
returns date
language sql
stable
set search_path = ''
as $$
  select (
    p_at at time zone coalesce((select p.timezone from public.profiles p where p.user_id = p_user_id), 'Etc/GMT+12')
  )::date
$$;

comment on function public.user_day(uuid, timestamptz) is
  'The calendar day an instant falls on in the user''s stored time zone. With none stored, its day at UTC-12 '
  '(Etc/GMT+12), the earliest anywhere, so a wear dated today is never before it.';

revoke execute on function public.user_day(uuid, timestamptz) from public, anon, authenticated;

-- public.garments: the day a count starts -----------------------------------------------------------

-- Stored, not derived: a wear is compared with the same day when it's logged and when it's deleted,
-- whatever the user's zone is by then. The default only keeps the column optional on insert (the trigger
-- below sets it). Filled by the type change, which rewrites the rows without firing their triggers.
alter table public.garments add column counted_since date;
alter table public.garments
  alter column counted_since type date using (greatest(count_from, washed_at) at time zone 'Etc/GMT+12')::date,
  alter column counted_since set default (now() at time zone 'Etc/GMT+12')::date;
alter table public.garments alter column counted_since set not null;

comment on column public.garments.counted_since is
  'The user''s calendar day wears_since_wash counts from: the last wash''s, else the one counting began on '
  '(user_day() at that moment). A wear dated earlier adds nothing to the count. Server-only, like the count.';

create function public.start_wash_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.counted_since := public.user_day(new.user_id, greatest(new.count_from, new.washed_at));
  return new;
end;
$$;

comment on function public.start_wash_count() is 'Before a garment insert: counted_since is the owner''s day. security definer to call user_day().';

revoke execute on function public.start_wash_count() from public, anon, authenticated;

create trigger garments_start_wash_count
  before insert on public.garments
  for each row execute function public.start_wash_count();

-- Replaces wave 7a's: a wash also stores its day, and is stamped with clock_timestamp(). A before-update
-- trigger runs once the row is locked, so the stamp is later than every wear already counted on it.
create or replace function public.track_laundry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'laundry' and new.status = 'available' and new.laundry_wear_id is not distinct from old.laundry_wear_id then
    new.wears_since_wash := 0;
    new.washed_at := clock_timestamp();
    new.counted_since := public.user_day(new.user_id, new.washed_at);
  end if;
  if new.status <> 'laundry' then
    new.laundry_wear_id := null;
  end if;
  return new;
end;
$$;

comment on function public.track_laundry() is
  'Before a garment update: laundry -> available resets wears_since_wash and stamps washed_at and counted_since, '
  'unless the update clears laundry_wear_id (the wear trigger undoing its own move); leaving the laundry clears it. '
  'security definer to call user_day().';

-- public.maintain_wear_counts(): a past day before the last wash doesn't count ---------------------

-- When a wear was logged, on the same clock as a wash; now() would be its transaction's start.
alter table public.wears alter column created_at set default clock_timestamp();

create function public.counts_since_wash(w public.wears, g public.garments)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select w.worn_on >= g.counted_since and w.created_at >= greatest(g.count_from, g.washed_at)
$$;

comment on function public.counts_since_wash(public.wears, public.garments) is
  'Whether a wear is in the garment''s wears_since_wash: worn on or after counted_since, and logged after the '
  'last wash (or after counting began), which tells apart a wear and a wash on the same day.';

revoke execute on function public.counts_since_wash(public.wears, public.garments) from public, anon, authenticated;

-- One test for the insert and the delete, on stored values only, so a delete lowers the count exactly
-- when the insert raised it. Each update reads g itself: waiting on a concurrent wash, Postgres evaluates
-- it again on the row the wash left, which a CTE read beforehand would miss.
create or replace function public.maintain_wear_counts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.garments g
    set wear_count = g.wear_count + 1,
        last_worn_at = greatest(
          coalesce(g.last_worn_at, new.worn_on::timestamp at time zone 'UTC'),
          new.worn_on::timestamp at time zone 'UTC'
        ),
        wears_since_wash = g.wears_since_wash + public.counts_since_wash(new, g)::int,
        status = case
          when public.counts_since_wash(new, g) and g.status = 'available'
            and g.wears_since_wash + 1 >= public.wears_before_wash(new.user_id, g.category)
            then 'laundry'::public.garment_status
          else g.status
        end,
        laundry_wear_id = case
          when public.counts_since_wash(new, g) and g.status = 'available'
            and g.wears_since_wash + 1 >= public.wears_before_wash(new.user_id, g.category)
            then new.id
          else g.laundry_wear_id
        end
    where g.user_id = new.user_id
      and g.id in (
        select oi.garment_id from public.outfit_items oi where oi.outfit_id = new.outfit_id
      );

    return new;
  end if;

  if tg_op = 'DELETE' then
    -- A garment this wear moved and still in the laundry goes back to available; clearing the move
    -- tells track_laundry() it's no wash.
    update public.garments g
    set wear_count = greatest(g.wear_count - 1, 0),
        last_worn_at = (
          select max(w.worn_on)::timestamp at time zone 'UTC'
          from public.wears w
          join public.outfit_items oi on oi.outfit_id = w.outfit_id
          where oi.garment_id = g.id and w.id <> old.id and w.user_id = old.user_id
        ),
        wears_since_wash = greatest(g.wears_since_wash - public.counts_since_wash(old, g)::int, 0),
        status = case
          when g.laundry_wear_id = old.id and g.status = 'laundry' then 'available'::public.garment_status
          else g.status
        end,
        laundry_wear_id = case when g.laundry_wear_id = old.id then null else g.laundry_wear_id end
    where g.user_id = old.user_id
      and g.id in (
        select oi.garment_id from public.outfit_items oi where oi.outfit_id = old.outfit_id
      );

    return old;
  end if;

  return null;
end;
$$;

comment on function public.maintain_wear_counts() is
  'Keeps garments.wear_count/last_worn_at/wears_since_wash in sync with public.wears. A wear is in '
  'wears_since_wash when counts_since_wash() says so, on insert and on delete alike; on insert it then moves an '
  'available garment to the laundry at wears_before_wash() (recording the wear in laundry_wear_id), and on '
  'delete it takes back the move that wear made. Scoped to g.user_id as defense in depth '
  '(docs/database.md#wear-count-maintenance-trigger).';

-- public.wears: never in the future, and the outfit photo -----------------------------------------

-- A day of slack: tomorrow in UTC is still today east of it (UTC+14).
alter table public.wears
  add column photo_updated_at timestamptz,
  add constraint wears_worn_on_not_future check (worn_on <= (created_at at time zone 'utc')::date + 1);

comment on column public.wears.photo_updated_at is
  'When the outfit photo ({user_id}/wears/{id}/full|thumb.webp in the garments bucket) was last attached; '
  'null when the wear has none. Also the photo''s cache key.';

-- 20261108120000_outfits_wears_caches.sql revoked update on wears outright; only the photo comes back.
grant update (photo_updated_at) on public.wears to authenticated;

create policy "wears_update_own" on public.wears
  for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- public.garments: brand, size and notes -------------------------------------------------------------

-- Null when not given: the app stores a cleared field as null, never ''.
alter table public.garments
  add column brand text,
  add column size text,
  add column notes text,
  add constraint garments_brand_check check (char_length(brand) between 1 and 60),
  add constraint garments_size_check check (char_length(size) between 1 and 20),
  add constraint garments_notes_check check (char_length(notes) between 1 and 500);

comment on column public.garments.brand is 'The brand the user typed (1–60 characters); null when not given.';
comment on column public.garments.size is 'The size on the label (1–20 characters); null when not given.';
comment on column public.garments.notes is 'The user''s own notes (1–500 characters); null when none. Never sent to an AI provider.';

-- Same column-grant pattern as status, suggest and price.
grant update (brand, size, notes) on public.garments to authenticated;

-- public.update_saved_outfit() ----------------------------------------------------------------------

-- Delete and re-insert under the caller's own policies (only a saved, never-worn outfit may be deleted),
-- so outfits and outfit_items need no update or delete grant; the id, saved_at and created_at stay.
create function public.update_saved_outfit(p_outfit_id uuid, p_garment_ids uuid[], p_score smallint default null)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_owned_count integer;
  v_saved_at timestamptz;
  v_created_at timestamptz;
begin
  if p_garment_ids is null
     or cardinality(p_garment_ids) < 2
     or cardinality(p_garment_ids) <> (select count(*) from (select distinct unnest(p_garment_ids)) d)
  then
    raise exception using errcode = '22023', message = 'update_saved_outfit requires at least 2 distinct garment ids';
  end if;

  select count(*) into v_owned_count
  from public.garments
  where id = any(p_garment_ids);

  if v_owned_count <> cardinality(p_garment_ids) then
    raise exception using errcode = '42501', message = 'update_saved_outfit: one or more garments are not the caller''s own';
  end if;

  delete from public.outfits
  where id = p_outfit_id and saved_at is not null
  returning saved_at, created_at into v_saved_at, v_created_at;

  if v_saved_at is null then
    raise exception using errcode = 'P0002', message = 'update_saved_outfit: no saved outfit of the caller''s with that id';
  end if;

  insert into public.outfits (id, saved_at, created_at, score)
  values (p_outfit_id, v_saved_at, v_created_at, p_score);

  insert into public.outfit_items (outfit_id, garment_id)
  select p_outfit_id, g from unnest(p_garment_ids) as g;

  return p_outfit_id;
end;
$$;

comment on function public.update_saved_outfit(uuid, uuid[], smallint) is
  'Replaces a saved outfit''s pieces and score, keeping its id, saved_at and created_at. Validates like '
  'save_outfit() (22023, 42501); raises P0002 when the id isn''t one of the caller''s saved, never-worn '
  'outfits. security invoker, so the outfits/outfit_items policies gate it.';

revoke execute on function public.update_saved_outfit(uuid, uuid[], smallint) from public, anon;
grant execute on function public.update_saved_outfit(uuid, uuid[], smallint) to authenticated;
