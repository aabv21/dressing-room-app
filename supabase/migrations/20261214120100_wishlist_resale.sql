-- The wishlist, the resale helper's daily limit, a sold garment, and a garment inserted with its
-- attributes (docs/database.md#publicwishlist_items, docs/database.md#publicgarments).

-- public.quota_limits: resale_draft ---------------------------------------------------------------

-- One short Claude call per draft; 10 a day covers clearing out a closet, not a listing service.
insert into public.quota_limits (kind, daily_limit) values ('resale_draft', 10);

-- public.wishlist_items ---------------------------------------------------------------------------

create type public.buy_verdict as enum ('buy', 'think', 'skip');

create table public.wishlist_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,

  -- What the check read from the photo, typed like the garment it may become.
  category public.garment_category not null,
  colors public.garment_color[] not null default '{}',
  pattern public.garment_pattern,
  material public.garment_material,
  formality smallint,
  seasons public.season[] not null default '{}',
  warmth smallint,
  fit public.garment_fit,
  occasions public.occasion[] not null default '{}',

  price numeric(10,2),
  currency text,
  brand text,
  note text,

  -- The check's result as last computed. No foreign key is possible on an array: a garment deleted
  -- since keeps its id here, and the app shows only the pieces still in the closet.
  verdict public.buy_verdict not null,
  duplicate_ids uuid[] not null default '{}',
  new_outfits integer not null,
  checked_at timestamptz not null default now(),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint wishlist_items_colors_check check (cardinality(colors) <= 3),
  constraint wishlist_items_formality_check check (formality between 1 and 5),
  constraint wishlist_items_warmth_check check (warmth between 1 and 3),
  constraint wishlist_items_price_check check (price >= 0),
  constraint wishlist_items_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint wishlist_items_price_currency_check check ((price is null) = (currency is null)),
  constraint wishlist_items_brand_check check (char_length(brand) between 1 and 60),
  constraint wishlist_items_note_check check (char_length(note) between 1 and 200),
  constraint wishlist_items_duplicate_ids_check check (cardinality(duplicate_ids) <= 3),
  constraint wishlist_items_new_outfits_check check (new_outfits >= 0)
);

comment on table public.wishlist_items is
  'A piece the user checked with "Should I buy it?" and saved, with the check''s last result. Its photo '
  'is {user_id}/wishlist/{id}/{full,thumb}.webp in the garments bucket. Nothing is stored unless the '
  'user saves it; "I bought it" turns it into a garment and removes it.';

-- The list reads the newest first; the limit counts per user.
create index wishlist_items_user_id_created_at_idx on public.wishlist_items (user_id, created_at desc);

alter table public.wishlist_items enable row level security;

create policy "wishlist_items_select_own" on public.wishlist_items
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "wishlist_items_insert_own" on public.wishlist_items
  for insert
  to authenticated
  with check (user_id = (select auth.uid()));

create policy "wishlist_items_update_own" on public.wishlist_items
  for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "wishlist_items_delete_own" on public.wishlist_items
  for delete
  to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.wishlist_items from anon;

-- The save writes the item, and its retry may find the row already there with older values; a new
-- check rewrites only the result. The server's clock stamps checked_at and the row's times.
revoke insert, update, truncate, trigger, references on public.wishlist_items from authenticated;

grant insert (
  id, user_id, category, colors, pattern, material, formality, seasons, warmth, fit, occasions,
  price, currency, brand, note, verdict, duplicate_ids, new_outfits
) on public.wishlist_items to authenticated;

grant update (price, currency, brand, note, verdict, duplicate_ids, new_outfits, checked_at) on public.wishlist_items to authenticated;

create trigger wishlist_items_set_updated_at
  before update on public.wishlist_items
  for each row execute function public.set_updated_at();

create trigger wishlist_items_keep_created_at
  before update on public.wishlist_items
  for each row execute function public.keep_created_at();

-- At most 200 items per user. The lock per user serializes two concurrent saves, so they can't both
-- pass the count.
create function public.wishlist_items_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Refuse another user's row before counting, so the limit's error never reveals their count.
  if (select auth.uid()) is not null and new.user_id <> (select auth.uid()) then
    raise exception using errcode = '42501', message = 'wishlist_items: a row for another user';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('wishlist_items:' || new.user_id::text, 0));
  if (select count(*) from public.wishlist_items where user_id = new.user_id) >= 200 then
    raise exception using errcode = '23514', message = 'wishlist_items: at most 200 items per user';
  end if;
  return new;
end;
$$;

comment on function public.wishlist_items_limit() is
  'Refuses a 201st wishlist item for a user (23514). Fired before each wishlist_items insert.';

revoke execute on function public.wishlist_items_limit() from public, anon, authenticated;

create trigger wishlist_items_limit
  before insert on public.wishlist_items
  for each row execute function public.wishlist_items_limit();

-- public.garments: sold ---------------------------------------------------------------------------

-- A sold piece is a donated one with this flag, so every rule that drops a donated garment (suggestions,
-- Unused, counts, review, the push claim) drops it too, and no deployed function meets a new status.
alter table public.garments
  add column sold boolean not null default false,
  add constraint garments_sold_check check (not sold or status = 'donated');

comment on column public.garments.sold is
  'True when the user marked the garment sold; only on a donated garment. Cleared by '
  'garments_clear_sold when the status leaves donated (a Restore).';

grant update (sold) on public.garments to authenticated;

create function public.garments_clear_sold()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.sold := false;
  return new;
end;
$$;

revoke execute on function public.garments_clear_sold() from public, anon, authenticated;

-- A Restore (or an older app's status write) sends only the status, so the flag can't outlive it.
create trigger garments_clear_sold
  before update of status on public.garments
  for each row
  when (old.status = 'donated' and new.status <> 'donated')
  execute function public.garments_clear_sold();

-- public.garments: inserted with its attributes ---------------------------------------------------

-- "I bought it" turns a wishlist item into a garment with the attributes its check already read. The
-- checks still apply, RLS still pins user_id, and Review still asks the user to confirm them.
grant insert (category, colors, pattern, material, formality, seasons, warmth, fit, occasions)
  on public.garments to authenticated;

create function public.garments_prefilled_extraction()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.extraction_status := 'done';
  return new;
end;
$$;

revoke execute on function public.garments_prefilled_extraction() from public, anon, authenticated;

-- A garment that arrives with a category needs no reading, so it never asks for one.
create trigger garments_prefilled_extraction
  before insert on public.garments
  for each row
  when (new.category is not null)
  execute function public.garments_prefilled_extraction();

drop trigger garments_request_extraction on public.garments;

create trigger garments_request_extraction
  after insert on public.garments
  for each row
  when (new.extraction_status = 'pending')
  execute function public.request_garment_extraction();
