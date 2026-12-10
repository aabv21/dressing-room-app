-- Laundry (docs/database.md#laundry): per-slot "wears before washing" on profiles, a count of wears
-- since the last wash on each garment, the wear trigger moving a garment to the laundry at its
-- slot's threshold, and the reset when it comes back available.

-- public.profiles: the thresholds -----------------------------------------------------------------

-- The defaults live here, as column defaults, so the app never keeps a copy; `add column … default`
-- also fills every existing row. Null means "never". Covered by the existing profile policies.
alter table public.profiles
  add column laundry_auto boolean not null default true,
  add column wash_after_top smallint default 2,
  add column wash_after_bottom smallint default 4,
  add column wash_after_one_piece smallint default 2,
  add column wash_after_outerwear smallint default 8,
  add column wash_after_shoes smallint,
  add column wash_after_bag smallint,
  add column wash_after_headwear smallint,
  add column wash_after_accessory smallint,
  add constraint profiles_wash_after_check check (
    coalesce(wash_after_top, 1) between 1 and 30
    and coalesce(wash_after_bottom, 1) between 1 and 30
    and coalesce(wash_after_one_piece, 1) between 1 and 30
    and coalesce(wash_after_outerwear, 1) between 1 and 30
    and coalesce(wash_after_shoes, 1) between 1 and 30
    and coalesce(wash_after_bag, 1) between 1 and 30
    and coalesce(wash_after_headwear, 1) between 1 and 30
    and coalesce(wash_after_accessory, 1) between 1 and 30
  );

comment on column public.profiles.laundry_auto is
  'Whether a wear moves a garment to the laundry once it reaches its slot''s wash_after_<slot>.';
comment on column public.profiles.wash_after_top is
  'Wears before a top goes to the laundry (1–30; null: never). The other wash_after_<slot> columns are the same per slot.';

-- public.garments: the count, the last wash and the wear that moved it ---------------------------

-- Server-only like wear_count: no column grant, so a client write of any of them raises 42501.
alter table public.garments
  add column wears_since_wash integer not null default 0,
  add column washed_at timestamptz,
  add column laundry_wear_id uuid,
  add column count_from timestamptz not null default now(),
  add constraint garments_wears_since_wash_check check (wears_since_wash >= 0);

comment on column public.garments.wears_since_wash is
  'Wears since the garment last left the laundry for available; kept by maintain_wear_counts() and track_laundry().';
comment on column public.garments.washed_at is
  'When the garment last left the laundry for available (its count reset); null if never.';
comment on column public.garments.count_from is
  'When wears_since_wash began counting: the garment''s creation, or this migration for older rows, '
  'whose earlier wears were never counted.';
comment on column public.garments.laundry_wear_id is
  'The wear that moved the garment to the laundry automatically, while it is still there; deleting that wear moves it back. '
  'No foreign key: the wear trigger reads it after the wear row is gone.';

-- public.garment_slot() / public.wears_before_wash() -----------------------------------------------

-- Mirrors CATEGORY_SLOT in supabase/functions/_shared/catalog.ts; integration/laundry.int.test.ts
-- compares the two for every category.
create function public.garment_slot(p_category public.garment_category)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_category in ('t_shirt', 'blouse', 'shirt', 'polo', 'tank_top', 'sweater', 'hoodie', 'cardigan') then 'top'
    when p_category in ('pants', 'jeans', 'shorts', 'skirt', 'leggings') then 'bottom'
    when p_category in ('dress', 'jumpsuit') then 'one_piece'
    when p_category in ('jacket', 'blazer', 'coat', 'vest') then 'outerwear'
    when p_category in ('sneakers', 'shoes', 'heels', 'flats', 'sandals', 'boots', 'loafers') then 'shoes'
    when p_category = 'bag' then 'bag'
    when p_category = 'hat' then 'headwear'
    when p_category in ('belt', 'scarf', 'tie', 'jewelry', 'sunglasses', 'watch', 'accessory') then 'accessory'
  end
$$;

comment on function public.garment_slot(public.garment_category) is
  'The app catalog''s slot for a category (top, bottom, one_piece, outerwear, shoes, bag, headwear, accessory).';

revoke execute on function public.garment_slot(public.garment_category) from public, anon, authenticated;
grant execute on function public.garment_slot(public.garment_category) to service_role;

create function public.wears_before_wash(p_user_id uuid, p_category public.garment_category)
returns smallint
language sql
stable
set search_path = ''
as $$
  select case public.garment_slot(p_category)
    when 'top' then p.wash_after_top
    when 'bottom' then p.wash_after_bottom
    when 'one_piece' then p.wash_after_one_piece
    when 'outerwear' then p.wash_after_outerwear
    when 'shoes' then p.wash_after_shoes
    when 'bag' then p.wash_after_bag
    when 'headwear' then p.wash_after_headwear
    when 'accessory' then p.wash_after_accessory
  end
  from public.profiles p
  where p.user_id = p_user_id and p.laundry_auto
$$;

comment on function public.wears_before_wash(uuid, public.garment_category) is
  'The user''s threshold for the category''s slot; null when automatic moves are off, the slot is "never" '
  'or the garment has no category.';

revoke execute on function public.wears_before_wash(uuid, public.garment_category) from public, anon, authenticated;

-- public.maintain_wear_counts(): the count and the automatic move ---------------------------------

-- log_wear's insert fires this in its own transaction, so a wear queued offline and sent later
-- moves garments the same way. Only an available garment moves; the move names its wear.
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
        wears_since_wash = g.wears_since_wash + 1,
        status = case
          when g.status = 'available' and g.wears_since_wash + 1 >= public.wears_before_wash(new.user_id, g.category)
            then 'laundry'::public.garment_status
          else g.status
        end,
        laundry_wear_id = case
          when g.status = 'available' and g.wears_since_wash + 1 >= public.wears_before_wash(new.user_id, g.category)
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
  'Keeps garments.wear_count/last_worn_at/wears_since_wash in sync with public.wears, and moves an '
  'available garment to the laundry when its count reaches wears_before_wash() (recording the wear in '
  'laundry_wear_id). On delete it lowers the counts (wears_since_wash only for a wear at or after the '
  'later of count_from and washed_at) and takes back the laundry move that wear made. Scoped to '
  'g.user_id = new/old.user_id as defense in depth; worn_on converted at time zone UTC '
  '(docs/database.md#wear-count-maintenance-trigger).';

-- public.track_laundry(): the reset when a garment leaves the laundry -----------------------------

-- A client can't write laundry_wear_id, so an update that clears it is maintain_wear_counts() taking
-- its own move back, which isn't a wash.
create function public.track_laundry()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'laundry' and new.status = 'available' and new.laundry_wear_id is not distinct from old.laundry_wear_id then
    new.wears_since_wash := 0;
    new.washed_at := now();
  end if;
  if new.status <> 'laundry' then
    new.laundry_wear_id := null;
  end if;
  return new;
end;
$$;

comment on function public.track_laundry() is
  'Before a garment update: laundry -> available resets wears_since_wash and stamps washed_at, unless '
  'the update clears laundry_wear_id (the wear trigger undoing its own move); leaving the laundry clears it.';

revoke execute on function public.track_laundry() from public, anon, authenticated;

create trigger garments_track_laundry
  before update on public.garments
  for each row execute function public.track_laundry();
