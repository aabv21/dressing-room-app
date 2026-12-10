-- The diary, Build and the garment detail: a past-day wear counts toward the laundry only from the
-- day of the last wash (laundry_day()), never moves a lent garment and keeps the latest last_worn_at;
-- no wear is dated in the future; a wear's photo column is the one a client may update; brand, size
-- and notes with their limits and grants; update_saved_outfit() and who may call it.
begin;

create extension if not exists pgtap with schema extensions;

select plan(51);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'diary-a@example.com', crypt('password', gen_salt('bf')), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'diary-b@example.com', crypt('password', gen_salt('bf')), '{}', '{}');

-- laundry_day() ---------------------------------------------------------------------------------------

select is(
  public.laundry_day('2026-12-09 06:00+00'::timestamptz),
  '2026-12-08'::date,
  'laundry_day is the earliest calendar day an instant falls on anywhere (UTC-12): 06:00 UTC is still the 8th'
);

select is(
  public.laundry_day('2026-12-09 13:00+00'::timestamptz),
  '2026-12-09'::date,
  'from 12:00 UTC on, the instant is that day everywhere it has begun'
);

-- A's closet: everything counting since November, the t-shirt washed on Dec 5 (15:00 UTC).
insert into public.garments (id, user_id, category, status, count_from, washed_at)
values
  ('aaaaaaaa-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 't_shirt', 'available', '2026-11-01', '2026-12-05 15:00+00'),
  ('aaaaaaaa-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'jeans', 'available', '2026-11-01', null),
  ('aaaaaaaa-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'sneakers', 'available', '2026-11-01', null),
  ('aaaaaaaa-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'shirt', 'lent', '2026-11-01', null),
  ('aaaaaaaa-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'polo', 'available', default, null),
  ('aaaaaaaa-0000-0000-0000-000000000006', '11111111-1111-1111-1111-111111111111', 'blouse', 'available', '2026-11-01', now()),
  ('bbbbbbbb-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 't_shirt', 'available', default, null),
  ('bbbbbbbb-0000-0000-0000-000000000002', '22222222-2222-2222-2222-222222222222', 'jeans', 'available', default, null);

-- One wear short of its threshold (tops: 2), while lent.
update public.garments set wears_since_wash = 1 where id = 'aaaaaaaa-0000-0000-0000-000000000004';

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

-- A past day and the laundry -------------------------------------------------------------------------

select public.log_wear(
  'dddddddd-0000-0000-0000-000000000001'::uuid,
  array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002']::uuid[],
  '2026-12-04'::date
);

select is(
  (select (wear_count, wears_since_wash, status)::text from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '(1,0,available)',
  'a wear for a day before the last wash adds a wear but nothing toward the laundry'
);

select is(
  (select wears_since_wash from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000002'),
  1,
  'the same past day counts for a piece never washed since its count began'
);

select public.log_wear(
  'dddddddd-0000-0000-0000-000000000002'::uuid,
  array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002']::uuid[],
  '2026-12-05'::date
);

select is(
  (select (wears_since_wash, status)::text from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '(1,available)',
  'a wear on the day of the wash counts (it may have been worn after washing)'
);

select public.log_wear(
  'dddddddd-0000-0000-0000-000000000003'::uuid,
  array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002']::uuid[],
  '2026-12-06'::date
);

select is(
  (select (wears_since_wash, status, laundry_wear_id)::text from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '(2,laundry,dddddddd-0000-0000-0000-000000000003)',
  'past days after the wash count and move the t-shirt at its threshold'
);

delete from public.wears where id = 'dddddddd-0000-0000-0000-000000000001';

select is(
  (select (wear_count, wears_since_wash, status)::text from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '(2,2,laundry)',
  'deleting the skipped past day lowers the wears but leaves the count since washing'
);

select is(
  (select wears_since_wash from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000002'),
  2,
  'deleting it lowers the count of the piece it did count for'
);

select public.log_wear(
  'dddddddd-0000-0000-0000-000000000004'::uuid,
  array['aaaaaaaa-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000003']::uuid[],
  '2026-12-02'::date
);

select is(
  (select last_worn_at from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000002'),
  '2026-12-06 00:00+00'::timestamptz,
  'a backdated wear never moves last_worn_at back'
);

select is(
  (select last_worn_at from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000003'),
  '2026-12-02 00:00+00'::timestamptz,
  'a backdated wear is the last worn day of a piece with no later one'
);

select public.log_wear(
  'dddddddd-0000-0000-0000-000000000005'::uuid,
  array['aaaaaaaa-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000002']::uuid[],
  '2026-12-07'::date
);

select is(
  (select (wears_since_wash, status)::text from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000004'),
  '(2,lent)',
  'a past day reaching a lent shirt''s threshold counts but leaves it lent'
);

select public.log_wear(
  'dddddddd-0000-0000-0000-000000000006'::uuid,
  array['aaaaaaaa-0000-0000-0000-000000000005', 'aaaaaaaa-0000-0000-0000-000000000003']::uuid[],
  '2026-12-03'::date
);

select is(
  (select (wear_count, wears_since_wash)::text from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000005'),
  '(1,0)',
  'a past day before the garment''s count began (count_from) adds a wear but no count'
);

select public.log_wear(
  'dddddddd-0000-0000-0000-000000000007'::uuid,
  array['aaaaaaaa-0000-0000-0000-000000000006', 'aaaaaaaa-0000-0000-0000-000000000003']::uuid[],
  (now() at time zone 'utc')::date
);

select is(
  (select wears_since_wash from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000006'),
  1,
  'today''s wear after a wash today always counts'
);

-- Never in the future ----------------------------------------------------------------------------------

select throws_ok(
  format(
    $$ select public.log_wear(gen_random_uuid(), array['aaaaaaaa-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000003']::uuid[], %L::date) $$,
    (now() at time zone 'utc')::date + 2
  ),
  '23514',
  null,
  'a wear dated two days after today (UTC) is rejected'
);

select lives_ok(
  format(
    $$ select public.log_wear('dddddddd-0000-0000-0000-000000000008'::uuid, array['aaaaaaaa-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000003']::uuid[], %L::date) $$,
    (now() at time zone 'utc')::date + 1
  ),
  'tomorrow in UTC is still today east of it, so it''s allowed'
);

-- The wear's photo -------------------------------------------------------------------------------------

with changed as (
  update public.wears set photo_updated_at = now() where id = 'dddddddd-0000-0000-0000-000000000002' returning photo_updated_at
)
select is((select count(*)::int from changed where photo_updated_at is not null), 1, 'A can mark a photo on A''s wear');

with changed as (
  update public.wears set photo_updated_at = null where id = 'dddddddd-0000-0000-0000-000000000002' returning photo_updated_at
)
select is((select count(*)::int from changed where photo_updated_at is null), 1, 'A can clear it');

select throws_ok(
  $$ update public.wears set worn_on = '2026-12-01' where id = 'dddddddd-0000-0000-0000-000000000002' $$,
  '42501',
  null,
  'a client cannot change a wear''s day'
);

select throws_ok(
  $$ update public.wears set occasion = 'office' where id = 'dddddddd-0000-0000-0000-000000000002' $$,
  '42501',
  null,
  'a client cannot change a wear''s occasion'
);

select ok(
  has_column_privilege('authenticated', 'public.wears', 'photo_updated_at', 'UPDATE')
    and not has_column_privilege('anon', 'public.wears', 'photo_updated_at', 'UPDATE'),
  'only a signed-in user may update wears.photo_updated_at'
);

select ok(
  not has_column_privilege('authenticated', 'public.wears', 'score', 'UPDATE')
    and not has_column_privilege('authenticated', 'public.wears', 'outfit_id', 'UPDATE')
    and not has_column_privilege('authenticated', 'public.wears', 'user_id', 'UPDATE')
    and not has_column_privilege('authenticated', 'public.wears', 'created_at', 'UPDATE'),
  'no other wear column is client-writable'
);

-- Brand, size and notes ---------------------------------------------------------------------------------

select lives_ok(
  format(
    $$ update public.garments set brand = %L, size = %L, notes = %L where id = 'aaaaaaaa-0000-0000-0000-000000000002' $$,
    repeat('b', 60), repeat('s', 20), repeat('n', 500)
  ),
  'brand up to 60, size up to 20 and notes up to 500 characters are kept'
);

select is(
  (select (char_length(brand), char_length(size), char_length(notes))::text from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000002'),
  '(60,20,500)',
  'the three fields are stored'
);

select throws_ok(
  format($$ update public.garments set brand = %L where id = 'aaaaaaaa-0000-0000-0000-000000000002' $$, repeat('b', 61)),
  '23514', null, 'a brand over 60 characters is rejected'
);

select throws_ok(
  format($$ update public.garments set size = %L where id = 'aaaaaaaa-0000-0000-0000-000000000002' $$, repeat('s', 21)),
  '23514', null, 'a size over 20 characters is rejected'
);

select throws_ok(
  format($$ update public.garments set notes = %L where id = 'aaaaaaaa-0000-0000-0000-000000000002' $$, repeat('n', 501)),
  '23514', null, 'notes over 500 characters are rejected'
);

select throws_ok(
  $$ update public.garments set brand = '' where id = 'aaaaaaaa-0000-0000-0000-000000000002' $$,
  '23514', null, 'an empty brand is rejected (no brand is null)'
);

select throws_ok(
  $$ update public.garments set size = '' where id = 'aaaaaaaa-0000-0000-0000-000000000002' $$,
  '23514', null, 'an empty size is rejected'
);

select throws_ok(
  $$ update public.garments set notes = '' where id = 'aaaaaaaa-0000-0000-0000-000000000002' $$,
  '23514', null, 'empty notes are rejected'
);

select lives_ok(
  $$ update public.garments set brand = null, size = null, notes = null where id = 'aaaaaaaa-0000-0000-0000-000000000002' $$,
  'clearing all three stores null'
);

select ok(
  has_column_privilege('authenticated', 'public.garments', 'brand', 'UPDATE')
    and has_column_privilege('authenticated', 'public.garments', 'size', 'UPDATE')
    and has_column_privilege('authenticated', 'public.garments', 'notes', 'UPDATE'),
  'a signed-in user may update brand, size and notes'
);

select ok(
  not has_column_privilege('anon', 'public.garments', 'brand', 'UPDATE')
    and not has_column_privilege('anon', 'public.garments', 'size', 'UPDATE')
    and not has_column_privilege('anon', 'public.garments', 'notes', 'UPDATE')
    and not has_column_privilege('authenticated', 'public.garments', 'notes', 'INSERT'),
  'anon may not write them, and a garment is still inserted with its id only'
);

-- Save changes to a saved outfit --------------------------------------------------------------------------

select set_config(
  'pgtap.saved_id',
  public.save_outfit(array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002']::uuid[], 70::smallint)::text,
  true
);

reset role;
-- Saved and created a week ago, so a re-insert stamping now() would show.
update public.outfits set saved_at = now() - interval '7 days', created_at = now() - interval '7 days'
where id = current_setting('pgtap.saved_id')::uuid;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

select is(
  public.update_saved_outfit(
    current_setting('pgtap.saved_id')::uuid,
    array['aaaaaaaa-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000004']::uuid[],
    77::smallint
  ),
  current_setting('pgtap.saved_id')::uuid,
  'update_saved_outfit answers the same outfit id'
);

select is(
  (select array_agg(garment_id order by garment_id) from public.outfit_items where outfit_id = current_setting('pgtap.saved_id')::uuid),
  array['aaaaaaaa-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000004']::uuid[],
  'the saved outfit now holds the new pieces only'
);

select is(
  (select (score, saved_at < now() - interval '6 days', created_at < now() - interval '6 days')::text
   from public.outfits where id = current_setting('pgtap.saved_id')::uuid),
  '(77,t,t)',
  'it takes the new score and keeps its saved and created times (its place in Saved)'
);

select is(
  (select count(*)::int from public.outfits where saved_at is not null),
  1,
  'saving changes adds no second saved outfit'
);

select throws_ok(
  format(
    $$ select public.update_saved_outfit(%L::uuid, array['aaaaaaaa-0000-0000-0000-000000000001']::uuid[]) $$,
    current_setting('pgtap.saved_id')
  ),
  '22023', null, 'one piece is not an outfit'
);

select throws_ok(
  format(
    $$ select public.update_saved_outfit(%L::uuid, array['aaaaaaaa-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001']::uuid[]) $$,
    current_setting('pgtap.saved_id')
  ),
  '42501', null, 'a piece of someone else''s is refused'
);

select throws_ok(
  $$ select public.update_saved_outfit(
       (select outfit_id from public.wears where id = 'dddddddd-0000-0000-0000-000000000002'),
       array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002']::uuid[]) $$,
  'P0002', null, 'a worn outfit is not a saved one to change'
);

select throws_ok(
  $$ select public.update_saved_outfit(gen_random_uuid(), array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002']::uuid[]) $$,
  'P0002', null, 'an outfit that doesn''t exist (deleted elsewhere) is refused'
);

select is(
  (select count(*)::int from public.outfits where saved_at is not null),
  1,
  'a refused change saves nothing new'
);

-- B: none of A's -------------------------------------------------------------------------------------------

select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);

select throws_ok(
  format(
    $$ select public.update_saved_outfit(%L::uuid, array['bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002']::uuid[]) $$,
    current_setting('pgtap.saved_id')
  ),
  'P0002', null, 'B cannot change A''s saved outfit, even with B''s own pieces'
);

with changed as (
  update public.wears set photo_updated_at = now() where id = 'dddddddd-0000-0000-0000-000000000002' returning 1
)
select is((select count(*)::int from changed), 0, 'B''s update of A''s wear photo reaches no row');

with changed as (
  update public.garments set notes = 'mine' where id = 'aaaaaaaa-0000-0000-0000-000000000002' returning 1
)
select is((select count(*)::int from changed), 0, 'B''s update of A''s notes reaches no row');

reset role;

select is(
  (select array_agg(garment_id order by garment_id) from public.outfit_items where outfit_id = current_setting('pgtap.saved_id')::uuid),
  array['aaaaaaaa-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000004']::uuid[],
  'A''s saved outfit is untouched by B''s attempt'
);

select is(
  (select (photo_updated_at is null, notes is null)::text
   from public.wears w join public.garments g on g.id = 'aaaaaaaa-0000-0000-0000-000000000002'
   where w.id = 'dddddddd-0000-0000-0000-000000000002'),
  '(t,t)',
  'A''s wear photo and notes are untouched by B'
);

-- Grants ----------------------------------------------------------------------------------------------------

select ok(
  has_function_privilege('authenticated', 'public.update_saved_outfit(uuid, uuid[], smallint)', 'execute')
    and not has_function_privilege('anon', 'public.update_saved_outfit(uuid, uuid[], smallint)', 'execute'),
  'only a signed-in user may call update_saved_outfit'
);

select is(
  (select prosecdef from pg_proc where oid = 'public.update_saved_outfit(uuid, uuid[], smallint)'::regprocedure),
  false,
  'update_saved_outfit runs as the caller, so the outfits policies gate it'
);

select ok(
  not has_function_privilege('anon', 'public.laundry_day(timestamptz)', 'execute')
    and not has_function_privilege('authenticated', 'public.laundry_day(timestamptz)', 'execute'),
  'no client role may call laundry_day'
);

select policies_are(
  'public', 'wears',
  array['wears_select_own', 'wears_insert_own', 'wears_delete_own', 'wears_update_own'],
  'wears has its select, insert and delete policies plus the photo update one'
);

select ok(
  exists (select 1 from pg_constraint where conrelid = 'public.wears'::regclass and conname = 'wears_worn_on_not_future'),
  'wears has its "never in the future" check'
);

select * from finish();

rollback;
