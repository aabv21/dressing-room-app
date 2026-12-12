-- The wishlist (`wishlist_items`: own rows only, the snapshot the only update, 200 per user), the
-- `resale_draft` quota, a sold garment (`sold` on a donated one) and a garment inserted with its
-- attributes (marked done, no extraction request).
begin;

create extension if not exists pgtap with schema extensions;

select plan(47);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-a@example.com', crypt('password', gen_salt('bf')), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-b@example.com', crypt('password', gen_salt('bf')), '{}', '{}');

select has_table('public', 'wishlist_items', 'public.wishlist_items exists');

select has_index('public', 'wishlist_items', 'wishlist_items_user_id_created_at_idx', 'wishlist_items has the list''s index');

select is(
  array(select value::text from unnest(enum_range(null::public.buy_verdict)) as value),
  array['buy', 'think', 'skip'],
  'buy_verdict has the three verdicts'
);

-- B's item exists before A is impersonated, so "A can't touch it" isn't vacuously true.
insert into public.wishlist_items (id, user_id, category, colors, verdict, duplicate_ids, new_outfits)
values ('bbbbbbbb-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'shirt', '{white}', 'think', '{}', 3);

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

-- Own rows -----------------------------------------------------------------------------------------

select lives_ok(
  $$ insert into public.wishlist_items (
       id, user_id, category, colors, pattern, material, formality, seasons, warmth, fit, occasions,
       price, currency, brand, note, verdict, duplicate_ids, new_outfits
     ) values (
       'aaaaaaaa-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'jeans', '{navy}', 'solid',
       'denim', 2, '{autumn,winter}', 2, 'regular', '{university}', 129900, 'COP', 'Acme', 'Wait for the sale',
       'skip', '{cccccccc-0000-0000-0000-000000000001}', 4
     ) $$,
  'A saves an item with its attributes, price, brand, note and the check''s result'
);

select is(
  (select row(category, colors, price, currency, brand, note, verdict, duplicate_ids, new_outfits)::text
   from public.wishlist_items where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  row('jeans'::public.garment_category, '{navy}'::public.garment_color[], 129900.00::numeric(10,2), 'COP', 'Acme',
      'Wait for the sale', 'skip'::public.buy_verdict, '{cccccccc-0000-0000-0000-000000000001}'::uuid[], 4)::text,
  'the item is stored as sent'
);

select isnt(
  (select checked_at from public.wishlist_items where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  null,
  'checked_at is stamped on insert'
);

select is(
  (select count(*)::int from public.wishlist_items),
  1,
  'A sees only their own item'
);

-- RLS filters B's row out of A's update and delete: both succeed and touch nothing.
update public.wishlist_items set new_outfits = 9 where id = 'bbbbbbbb-0000-0000-0000-000000000001';
delete from public.wishlist_items where id = 'bbbbbbbb-0000-0000-0000-000000000001';

reset role;

select is(
  (select new_outfits from public.wishlist_items where id = 'bbbbbbbb-0000-0000-0000-000000000001'),
  3,
  'A''s update didn''t reach B''s item'
);

select is(
  (select count(*)::int from public.wishlist_items where id = 'bbbbbbbb-0000-0000-0000-000000000001'),
  1,
  'A''s delete didn''t reach B''s item'
);

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

select throws_ok(
  $$ insert into public.wishlist_items (user_id, category, verdict, new_outfits)
     values ('22222222-2222-2222-2222-222222222222', 'shirt', 'buy', 1) $$,
  '42501',
  null,
  'A can''t save an item for B'
);

-- Column grants ------------------------------------------------------------------------------------

select lives_ok(
  $$ update public.wishlist_items
     set verdict = 'think', duplicate_ids = '{}', new_outfits = 7, checked_at = now()
     where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  'A rewrites the snapshot after a new check'
);

select lives_ok(
  $$ update public.wishlist_items set price = 99900, currency = 'COP', brand = 'Acme', note = 'x' where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  'A rewrites the price, brand and note, as a retried save does'
);

select throws_ok(
  $$ update public.wishlist_items set category = 'shirt' where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  '42501',
  null,
  'the attributes aren''t editable'
);

select throws_ok(
  $$ insert into public.wishlist_items (category, verdict, new_outfits, checked_at) values ('shirt', 'buy', 1, now()) $$,
  '42501',
  null,
  'checked_at isn''t insertable'
);

select throws_ok(
  $$ insert into public.wishlist_items (category, verdict, new_outfits, created_at) values ('shirt', 'buy', 1, now()) $$,
  '42501',
  null,
  'created_at isn''t insertable'
);

-- Checks -------------------------------------------------------------------------------------------

select throws_ok(
  $$ insert into public.wishlist_items (category, verdict, new_outfits, note) values ('shirt', 'buy', 1, repeat('n', 201)) $$,
  '23514',
  null,
  'a note over 200 characters is refused'
);

select throws_ok(
  $$ insert into public.wishlist_items (category, verdict, new_outfits, price) values ('shirt', 'buy', 1, 10) $$,
  '23514',
  null,
  'a price without its currency is refused'
);

select throws_ok(
  $$ insert into public.wishlist_items (category, verdict, new_outfits, brand) values ('shirt', 'buy', 1, repeat('b', 61)) $$,
  '23514',
  null,
  'a brand over 60 characters is refused'
);

select throws_ok(
  $$ insert into public.wishlist_items (category, verdict, new_outfits, duplicate_ids)
     values ('shirt', 'buy', 1, array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()]) $$,
  '23514',
  null,
  'more than 3 duplicate ids are refused'
);

select throws_ok(
  $$ insert into public.wishlist_items (category, verdict, new_outfits) values ('shirt', 'buy', -1) $$,
  '23514',
  null,
  'a negative outfit count is refused'
);

select throws_ok(
  $$ insert into public.wishlist_items (category, colors, verdict, new_outfits) values ('shirt', '{white,black,navy,red}', 'buy', 1) $$,
  '23514',
  null,
  'more than 3 colors are refused'
);

select throws_ok(
  $$ insert into public.wishlist_items (category, verdict, new_outfits, formality) values ('shirt', 'buy', 1, 6) $$,
  '23514',
  null,
  'a formality outside 1–5 is refused'
);

select throws_ok(
  $$ insert into public.wishlist_items (verdict, new_outfits) values ('buy', 1) $$,
  '23502',
  null,
  'an item needs a category'
);

-- The limit ----------------------------------------------------------------------------------------

reset role;
insert into public.wishlist_items (user_id, category, verdict, new_outfits)
select '11111111-1111-1111-1111-111111111111', 'shirt', 'buy', 1 from generate_series(1, 198);

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

select lives_ok(
  $$ insert into public.wishlist_items (category, verdict, new_outfits) values ('shirt', 'buy', 1) $$,
  'the 200th item is saved'
);

select throws_ok(
  $$ insert into public.wishlist_items (category, verdict, new_outfits) values ('shirt', 'buy', 1) $$,
  '23514',
  null,
  'the 201st item is refused'
);

select is(
  (select count(*)::int from public.wishlist_items),
  200,
  'A has 200 items'
);

select set_config('request.jwt.claims', '', true);
set local role anon;

select throws_ok(
  $$ select count(*) from public.wishlist_items $$,
  '42501',
  null,
  'anon can''t read wishlist_items'
);

reset role;

select ok(
  not has_function_privilege('authenticated', 'public.wishlist_items_limit()', 'execute'),
  'authenticated can''t execute the limit''s trigger function'
);

delete from auth.users where id = '22222222-2222-2222-2222-222222222222';

select is(
  (select count(*)::int from public.wishlist_items where id = 'bbbbbbbb-0000-0000-0000-000000000001'),
  0,
  'deleting a user deletes their wishlist'
);

-- The resale_draft quota ---------------------------------------------------------------------------

select is(
  (select daily_limit from public.quota_limits where kind = 'resale_draft'),
  10,
  'resale_draft is limited to 10 a day'
);

set local role service_role;

select is(
  (
    select array_agg(public.consume_quota('11111111-1111-1111-1111-111111111111', 'resale_draft', (now() at time zone 'utc')::date) order by n)
    from generate_series(1, 11) as n
  ),
  array_fill(true, array[10]) || false,
  'ten drafts pass and the eleventh is refused'
);

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

select is(
  (select row(used, daily_limit, resets_at)::text from public.quota_status((now() at time zone 'utc')::date) where kind = 'resale_draft'),
  row(10, 10, null::timestamptz)::text,
  'quota_status lists resale_draft on the caller''s local day'
);

-- A sold garment -----------------------------------------------------------------------------------

insert into public.garments (id) values ('dddddddd-0000-0000-0000-000000000001');

select is(
  (select sold from public.garments where id = 'dddddddd-0000-0000-0000-000000000001'),
  false,
  'a garment isn''t sold by default'
);

select lives_ok(
  $$ update public.garments set status = 'donated', sold = true where id = 'dddddddd-0000-0000-0000-000000000001' $$,
  'the owner marks a garment sold, as a donated one'
);

select lives_ok(
  $$ update public.garments set status = 'available' where id = 'dddddddd-0000-0000-0000-000000000001' $$,
  'restoring a sold garment needs only the status'
);

select is(
  (select sold from public.garments where id = 'dddddddd-0000-0000-0000-000000000001'),
  false,
  'restoring it clears sold'
);

select throws_ok(
  $$ update public.garments set sold = true where id = 'dddddddd-0000-0000-0000-000000000001' $$,
  '23514',
  null,
  'only a donated garment can be sold'
);

select throws_ok(
  $$ insert into public.garments (id, sold) values ('dddddddd-0000-0000-0000-000000000002', true) $$,
  '23514',
  null,
  'a garment inserted sold must be donated (sold became insertable for imports: closet_import.test.sql)'
);

-- A garment inserted with its attributes --------------------------------------------------------

reset role;
delete from vault.secrets where name in ('extract_attributes_url', 'extract_webhook_secret');
select vault.create_secret('http://example.test/functions/v1/extract-attributes', 'extract_attributes_url');
select vault.create_secret('test-secret', 'extract_webhook_secret');

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

select lives_ok(
  $$ insert into public.garments (id, user_id, category, colors, pattern, material, formality, seasons, warmth, fit, occasions, price, currency, brand)
     values ('dddddddd-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'jeans', '{navy}', 'solid', 'denim', 2,
             '{autumn}', 2, 'regular', '{university}', 129900, 'COP', 'Acme') $$,
  'the owner inserts a garment with its attributes'
);

select is(
  (select row(extraction_status, category, colors, reviewed_at)::text from public.garments where id = 'dddddddd-0000-0000-0000-000000000003'),
  row('done'::public.extraction_status, 'jeans'::public.garment_category, '{navy}'::public.garment_color[], null::timestamptz)::text,
  'a garment inserted with a category is done and still waits for review'
);

select lives_ok(
  $$ insert into public.garments (id) values ('dddddddd-0000-0000-0000-000000000004') $$,
  'the owner inserts a garment with its id only'
);

select is(
  (select extraction_status from public.garments where id = 'dddddddd-0000-0000-0000-000000000004'),
  'pending'::public.extraction_status,
  'a garment without attributes waits for the extraction'
);

select throws_ok(
  $$ insert into public.garments (id, extraction_status) values ('dddddddd-0000-0000-0000-000000000005', 'done') $$,
  '42501',
  null,
  'extraction_status stays outside the insert grant'
);

select throws_ok(
  $$ insert into public.garments (id, category, colors) values ('dddddddd-0000-0000-0000-000000000006', 'shirt', '{white,black,navy,red}') $$,
  '23514',
  null,
  'an inserted garment''s attributes still pass the checks'
);

reset role;

select is(
  array(
    select convert_from(body, 'utf8')::jsonb ->> 'garment_id'
    from net.http_request_queue
    where url = 'http://example.test/functions/v1/extract-attributes'
    order by 1
  ),
  array['dddddddd-0000-0000-0000-000000000004'],
  'only the garment without attributes asks for an extraction'
);

select is(
  (
    select tgtype::int & 66
    from pg_trigger
    where tgrelid = 'public.garments'::regclass and tgname = 'garments_prefilled_extraction'
  ),
  2,
  'the prefilled-extraction trigger runs before the insert'
);

select ok(
  not has_function_privilege('authenticated', 'public.garments_clear_sold()', 'execute')
    and not has_function_privilege('authenticated', 'public.garments_prefilled_extraction()', 'execute'),
  'authenticated can''t execute the new trigger functions'
);

select * from finish();
rollback;
