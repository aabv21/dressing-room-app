-- The diary, Build and the garment detail (docs/database.md): past days and the laundry, no future wear,
-- the outfit photo column, garments' brand, size and notes, and changing a saved outfit in place.

-- public.laundry_day() ----------------------------------------------------------------------------

-- NOTE: no time zone is stored, so a wash before 12 h + the UTC offset doesn't stop a past day counting; upgrade: a profile time zone (as quota_local_day names) once users live east of the Americas.
create function public.laundry_day(p_at timestamptz)
returns date
language sql
immutable
set search_path = ''
as $$
  select ((p_at at time zone 'utc') - interval '12 hours')::date
$$;

comment on function public.laundry_day(timestamptz) is
  'The earliest calendar day an instant falls on anywhere (UTC-12). A wear dated before it was worn '
  'before the wash in every time zone; a wear dated today never is.';

revoke execute on function public.laundry_day(timestamptz) from public, anon, authenticated;

-- public.maintain_wear_counts(): a past day before the last wash doesn't count ---------------------

-- The insert and the delete share one test, so a delete lowers the count exactly when the insert raised it.
create or replace function public.maintain_wear_counts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    with worn as (
      select g.id,
             new.worn_on >= public.laundry_day(greatest(g.count_from, coalesce(g.washed_at, '-infinity'::timestamptz))) as counted
      from public.garments g
      where g.user_id = new.user_id
        and g.id in (
          select oi.garment_id from public.outfit_items oi where oi.outfit_id = new.outfit_id
        )
    )
    update public.garments g
    set wear_count = g.wear_count + 1,
        last_worn_at = greatest(
          coalesce(g.last_worn_at, new.worn_on::timestamp at time zone 'UTC'),
          new.worn_on::timestamp at time zone 'UTC'
        ),
        wears_since_wash = g.wears_since_wash + worn.counted::int,
        status = case
          when worn.counted and g.status = 'available'
            and g.wears_since_wash + 1 >= public.wears_before_wash(new.user_id, g.category)
            then 'laundry'::public.garment_status
          else g.status
        end,
        laundry_wear_id = case
          when worn.counted and g.status = 'available'
            and g.wears_since_wash + 1 >= public.wears_before_wash(new.user_id, g.category)
            then new.id
          else g.laundry_wear_id
        end
    from worn
    where g.id = worn.id;

    return new;
  end if;

  if tg_op = 'DELETE' then
    -- A wear from before the count began or the last wash was never in it. A garment this wear moved
    -- and still in the laundry goes back to available; clearing the move tells track_laundry() it's no wash.
    update public.garments g
    set wear_count = greatest(g.wear_count - 1, 0),
        last_worn_at = (
          select max(w.worn_on)::timestamp at time zone 'UTC'
          from public.wears w
          join public.outfit_items oi on oi.outfit_id = w.outfit_id
          where oi.garment_id = g.id and w.id <> old.id and w.user_id = old.user_id
        ),
        wears_since_wash = case
          when old.created_at >= greatest(g.count_from, coalesce(g.washed_at, '-infinity'::timestamptz))
            and old.worn_on >= public.laundry_day(greatest(g.count_from, coalesce(g.washed_at, '-infinity'::timestamptz)))
            then greatest(g.wears_since_wash - 1, 0)
          else g.wears_since_wash
        end,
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
  'Keeps garments.wear_count/last_worn_at/wears_since_wash in sync with public.wears. A wear counts '
  'toward wears_since_wash only when worn_on is on or after laundry_day() of the later of count_from and '
  'washed_at, and then moves an available garment to the laundry at wears_before_wash() (recording the '
  'wear in laundry_wear_id). On delete it lowers the counts (wears_since_wash only for a wear the insert '
  'counted and created after the last wash) and takes back the move that wear made. Scoped to g.user_id '
  'as defense in depth (docs/database.md#wear-count-maintenance-trigger).';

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
