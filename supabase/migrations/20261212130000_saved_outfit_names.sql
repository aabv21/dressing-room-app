-- Saved outfits get an optional name and the occasion picked in Build or on Rate: both stored by
-- save_outfit() and update_saved_outfit(), and the owner may rename or retag a saved outfit
-- (docs/database.md#publicoutfits-publicoutfit_items-publicwears-plan-4).

-- public.outfits: name and occasion ----------------------------------------------------------------

-- Null when not given: the app trims a name and sends null for a blank one, so a stored name is never
-- '' nor padded with spaces, tabs or line breaks.
alter table public.outfits
  add column name text,
  add column occasion public.occasion,
  add constraint outfits_name_check check (name = btrim(name, E' \t\r\n') and char_length(name) between 1 and 40);

comment on column public.outfits.name is
  'The name the user gave a saved outfit (1–40 characters); null when none. Worn-only outfits have none.';
comment on column public.outfits.occasion is
  'The occasion the outfit was saved for (picked in Build or on Rate); null when none was picked.';

-- 20261108120000_outfits_wears_caches.sql revoked update on outfits outright; only these two come back.
grant update (name, occasion) on public.outfits to authenticated;

create policy "outfits_update_saved_own" on public.outfits
  for update
  to authenticated
  using (user_id = (select auth.uid()) and saved_at is not null)
  with check (user_id = (select auth.uid()) and saved_at is not null);

-- public.save_outfit() -----------------------------------------------------------------------------

-- A new signature, so the old one goes and PostgREST never sees two candidates; older builds calling
-- with p_garment_ids and p_score still resolve to this one through the defaults.
drop function public.save_outfit(uuid[], smallint);

create function public.save_outfit(
  p_garment_ids uuid[],
  p_score smallint default null,
  p_name text default null,
  p_occasion public.occasion default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_outfit_id uuid;
  v_owned_count integer;
begin
  if p_garment_ids is null
     or cardinality(p_garment_ids) < 2
     or cardinality(p_garment_ids) <> (select count(*) from (select distinct unnest(p_garment_ids)) d)
  then
    raise exception using errcode = '22023', message = 'save_outfit requires at least 2 distinct garment ids';
  end if;

  select count(*) into v_owned_count
  from public.garments
  where id = any(p_garment_ids);

  if v_owned_count <> cardinality(p_garment_ids) then
    raise exception using errcode = '42501', message = 'save_outfit: one or more garments are not the caller''s own';
  end if;

  insert into public.outfits (saved_at, score, name, occasion)
  values (now(), p_score, p_name, p_occasion)
  returning id into v_outfit_id;

  insert into public.outfit_items (outfit_id, garment_id)
  select v_outfit_id, g from unnest(p_garment_ids) as g;

  return v_outfit_id;
end;
$$;

comment on function public.save_outfit(uuid[], smallint, text, public.occasion) is
  'Inserts an outfit with saved_at = now(), the given score, name and occasion (or nulls) and its items, '
  'with the same validation as log_wear(). security invoker, so the outfits/outfit_items insert '
  'policies gate it.';

revoke execute on function public.save_outfit(uuid[], smallint, text, public.occasion) from public, anon;
grant execute on function public.save_outfit(uuid[], smallint, text, public.occasion) to authenticated;

-- public.update_saved_outfit() ---------------------------------------------------------------------

drop function public.update_saved_outfit(uuid, uuid[], smallint);

-- Delete and re-insert under the caller's own policies, as before; a null name or occasion keeps the
-- current one (a client clears them by renaming), so an older caller never wipes them.
create function public.update_saved_outfit(
  p_outfit_id uuid,
  p_garment_ids uuid[],
  p_score smallint default null,
  p_name text default null,
  p_occasion public.occasion default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_owned_count integer;
  v_saved_at timestamptz;
  v_created_at timestamptz;
  v_name text;
  v_occasion public.occasion;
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
  returning saved_at, created_at, name, occasion into v_saved_at, v_created_at, v_name, v_occasion;

  if v_saved_at is null then
    raise exception using errcode = 'P0002', message = 'update_saved_outfit: no saved outfit of the caller''s with that id';
  end if;

  insert into public.outfits (id, saved_at, created_at, score, name, occasion)
  values (p_outfit_id, v_saved_at, v_created_at, p_score, coalesce(p_name, v_name), coalesce(p_occasion, v_occasion));

  insert into public.outfit_items (outfit_id, garment_id)
  select p_outfit_id, g from unnest(p_garment_ids) as g;

  return p_outfit_id;
end;
$$;

comment on function public.update_saved_outfit(uuid, uuid[], smallint, text, public.occasion) is
  'Replaces a saved outfit''s pieces and score, keeping its id, saved_at and created_at, and its name and '
  'occasion unless new ones are given. Validates like save_outfit() (22023, 42501); raises P0002 when the '
  'id isn''t one of the caller''s saved, never-worn outfits. security invoker.';

revoke execute on function public.update_saved_outfit(uuid, uuid[], smallint, text, public.occasion) from public, anon;
grant execute on function public.update_saved_outfit(uuid, uuid[], smallint, text, public.occasion) to authenticated;
