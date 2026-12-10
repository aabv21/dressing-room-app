-- Saved outfits' name and occasion: their checks, save_outfit() and update_saved_outfit() storing
-- them (the old signatures gone), and a rename that reaches only the caller's own saved outfits.
begin;

create extension if not exists pgtap with schema extensions;

select plan(30);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'names-a@example.com', crypt('password', gen_salt('bf')), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'names-b@example.com', crypt('password', gen_salt('bf')), '{}', '{}');

insert into public.garments (id, user_id, category, status)
values
  ('aaaaaaaa-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 't_shirt', 'available'),
  ('aaaaaaaa-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'jeans', 'available'),
  ('aaaaaaaa-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'sneakers', 'available'),
  ('bbbbbbbb-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 't_shirt', 'available'),
  ('bbbbbbbb-0000-0000-0000-000000000002', '22222222-2222-2222-2222-222222222222', 'jeans', 'available');

select ok(to_regprocedure('public.save_outfit(uuid[], smallint)') is null, 'the 2-argument save_outfit is gone');
select ok(to_regprocedure('public.update_saved_outfit(uuid, uuid[], smallint)') is null, 'the 3-argument update_saved_outfit is gone');

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

-- save_outfit() --------------------------------------------------------------------------------------

select set_config(
  'pgtap.named_id',
  public.save_outfit(
    array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002']::uuid[],
    80::smallint,
    'Friday dinner',
    'going_out'::public.occasion
  )::text,
  true
);

select is(
  (select (name, occasion, score)::text from public.outfits where id = current_setting('pgtap.named_id')::uuid),
  '("Friday dinner",going_out,80)',
  'save_outfit stores the name and the occasion with the score'
);

select set_config(
  'pgtap.plain_id',
  public.save_outfit(array['aaaaaaaa-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000003']::uuid[], 61::smallint)::text,
  true
);

select is(
  (select (name, occasion)::text from public.outfits where id = current_setting('pgtap.plain_id')::uuid),
  '(,)',
  'an older caller''s ids and score alone save with no name and no occasion'
);

select lives_ok(
  format(
    $$ select public.save_outfit(array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000003']::uuid[], null, %L) $$,
    repeat('n', 40)
  ),
  'a 40-character name is saved'
);

select throws_ok(
  format(
    $$ select public.save_outfit(array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000003']::uuid[], null, %L) $$,
    repeat('n', 41)
  ),
  '23514',
  null,
  'a 41-character name is refused'
);

select throws_ok(
  $$ select public.save_outfit(array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000003']::uuid[], null, '') $$,
  '23514',
  null,
  'an empty name is refused (the app sends null)'
);

select throws_ok(
  $$ select public.save_outfit(array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000003']::uuid[], null, '   ') $$,
  '23514',
  null,
  'a name of spaces only is refused'
);

select throws_ok(
  $$ select public.save_outfit(array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000003']::uuid[], null, ' Brunch') $$,
  '23514',
  null,
  'a name with a leading space is refused (the app trims it)'
);

select throws_ok(
  $$ select public.save_outfit(array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000003']::uuid[], null, E'Brunch\n') $$,
  '23514',
  null,
  'a name ending in a newline is refused'
);

-- update_saved_outfit() -------------------------------------------------------------------------------

select is(
  public.update_saved_outfit(
    current_setting('pgtap.named_id')::uuid,
    array['aaaaaaaa-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000002']::uuid[],
    72::smallint
  ),
  current_setting('pgtap.named_id')::uuid,
  'Save changes without a name or an occasion answers the same id'
);

select is(
  (select (name, occasion, score)::text from public.outfits where id = current_setting('pgtap.named_id')::uuid),
  '("Friday dinner",going_out,72)',
  'and keeps the name and the occasion'
);

select public.update_saved_outfit(
  current_setting('pgtap.named_id')::uuid,
  array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002']::uuid[],
  75::smallint,
  'Brunch',
  'home'::public.occasion
);

select is(
  (select (name, occasion, score)::text from public.outfits where id = current_setting('pgtap.named_id')::uuid),
  '(Brunch,home,75)',
  'Save changes with a name and an occasion replaces them'
);

-- Renaming -------------------------------------------------------------------------------------------

with changed as (
  update public.outfits set name = 'Monday office', occasion = 'office'
  where id = current_setting('pgtap.plain_id')::uuid
  returning 1
)
select is((select count(*)::int from changed), 1, 'the owner renames and retags a saved outfit');

select is(
  (select (name, occasion)::text from public.outfits where id = current_setting('pgtap.plain_id')::uuid),
  '("Monday office",office)',
  'the new name and occasion are stored'
);

with changed as (
  update public.outfits set name = null, occasion = null where id = current_setting('pgtap.plain_id')::uuid returning 1
)
select is((select count(*)::int from changed), 1, 'clearing the name and the occasion is a rename too');

select throws_ok(
  format($$ update public.outfits set name = %L where id = %L::uuid $$, repeat('n', 41), current_setting('pgtap.plain_id')),
  '23514',
  null,
  'a rename past 40 characters is refused'
);

select throws_ok(
  format($$ update public.outfits set name = E'\tMonday' where id = %L::uuid $$, current_setting('pgtap.plain_id')),
  '23514',
  null,
  'a rename starting with a tab is refused'
);

select throws_ok(
  format($$ update public.outfits set score = 1 where id = %L::uuid $$, current_setting('pgtap.plain_id')),
  '42501',
  null,
  'the score is not the client''s to update'
);

select throws_ok(
  format($$ update public.outfits set saved_at = null where id = %L::uuid $$, current_setting('pgtap.plain_id')),
  '42501',
  null,
  'nor is saved_at'
);

select public.log_wear(
  'dddddddd-0000-0000-0000-000000000001'::uuid,
  array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002']::uuid[],
  current_date
);

with changed as (
  update public.outfits set name = 'Worn'
  where id = (select outfit_id from public.wears where id = 'dddddddd-0000-0000-0000-000000000001')
  returning 1
)
select is((select count(*)::int from changed), 0, 'a worn outfit (never saved) is not renamed');

select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);

with changed as (
  update public.outfits set name = 'Mine' where id = current_setting('pgtap.named_id')::uuid returning 1
)
select is((select count(*)::int from changed), 0, 'B''s rename of A''s saved outfit reaches no row');

select set_config('request.jwt.claims', '', true);
reset role;

select is(
  (select name from public.outfits where id = current_setting('pgtap.named_id')::uuid),
  'Brunch',
  'and A''s name is untouched'
);

set local role anon;

select throws_ok(
  format($$ update public.outfits set name = 'x' where id = %L::uuid $$, current_setting('pgtap.named_id')),
  '42501',
  null,
  'anon cannot rename'
);

reset role;

-- Grants and the shape of the functions -----------------------------------------------------------------

select ok(
  has_function_privilege('authenticated', 'public.save_outfit(uuid[], smallint, text, public.occasion)', 'execute')
    and not has_function_privilege('anon', 'public.save_outfit(uuid[], smallint, text, public.occasion)', 'execute'),
  'save_outfit is for authenticated only'
);

select ok(
  has_function_privilege('authenticated', 'public.update_saved_outfit(uuid, uuid[], smallint, text, public.occasion)', 'execute')
    and not has_function_privilege('anon', 'public.update_saved_outfit(uuid, uuid[], smallint, text, public.occasion)', 'execute'),
  'update_saved_outfit is for authenticated only'
);

select is(
  (select bool_or(prosecdef) from pg_proc where oid in (
    'public.save_outfit(uuid[], smallint, text, public.occasion)'::regprocedure,
    'public.update_saved_outfit(uuid, uuid[], smallint, text, public.occasion)'::regprocedure
  )),
  false,
  'both stay security invoker, under the caller''s own policies'
);

select ok(
  has_column_privilege('authenticated', 'public.outfits', 'name', 'update')
    and has_column_privilege('authenticated', 'public.outfits', 'occasion', 'update')
    and not has_column_privilege('authenticated', 'public.outfits', 'score', 'update'),
  'only name and occasion are updatable by a client'
);

select policies_are(
  'public',
  'outfits',
  array['outfits_select_own', 'outfits_insert_own', 'outfits_delete_saved_own', 'outfits_update_saved_own'],
  'outfits keeps its policies plus the saved-outfit update'
);

select col_type_is('public', 'outfits', 'occasion', 'public', 'occasion', 'outfits.occasion uses the occasion enum');

select * from finish();
rollback;
