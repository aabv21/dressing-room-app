-- Adding a garment from a store link: the `link_import` quota (20 a day, shown by quota_status) and
-- the insert grant that lets the upload queue's commit carry the page's price, brand and name.
begin;

create extension if not exists pgtap with schema extensions;

select plan(13);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-a@example.com', crypt('password', gen_salt('bf')), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-b@example.com', crypt('password', gen_salt('bf')), '{}', '{}');

-- The quota -------------------------------------------------------------------------------------

select is(
  (select daily_limit from public.quota_limits where kind = 'link_import'),
  20,
  'link_import is limited to 20 a day'
);

set local role service_role;

select is(
  (
    select array_agg(public.consume_quota('11111111-1111-1111-1111-111111111111', 'link_import', (now() at time zone 'utc')::date) order by n)
    from generate_series(1, 21) as n
  ),
  array_fill(true, array[20]) || false,
  'twenty store links pass and the twenty-first is refused'
);

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);

select is(
  (select row(used, daily_limit, resets_at)::text from public.quota_status((now() at time zone 'utc')::date) where kind = 'link_import'),
  row(0, 20, null::timestamptz)::text,
  'quota_status lists link_import, counted on the caller''s own local day'
);

select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

select is(
  (select used from public.quota_status((now() at time zone 'utc')::date) where kind = 'link_import'),
  20,
  'the caller sees the store links they spent'
);

-- The insert grant ------------------------------------------------------------------------------

select lives_ok(
  $$ insert into public.garments (id, user_id, price, currency, brand, notes)
     values ('dddddddd-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 129900, 'COP', 'Acme', 'Linen shirt · Navy') $$,
  'the owner inserts a garment with its price, currency, brand and notes'
);

select is(
  (select row(price, currency, brand, notes)::text from public.garments where id = 'dddddddd-0000-0000-0000-000000000001'),
  row(129900.00::numeric(10,2), 'COP', 'Acme', 'Linen shirt · Navy')::text,
  'the prefilled columns are stored as sent'
);

select is(
  (select extraction_status from public.garments where id = 'dddddddd-0000-0000-0000-000000000001'),
  'pending'::public.extraction_status,
  'a prefilled garment still waits for the attribute extraction'
);

select throws_ok(
  $$ insert into public.garments (id, extraction_status) values ('dddddddd-0000-0000-0000-000000000002', 'done') $$,
  '42501',
  null,
  'the extraction state stays outside the insert grant'
);

select throws_ok(
  $$ insert into public.garments (id, price) values ('dddddddd-0000-0000-0000-000000000003', 10) $$,
  '23514',
  null,
  'a price without its currency is refused'
);

select throws_ok(
  $$ insert into public.garments (id, brand) values ('dddddddd-0000-0000-0000-000000000004', repeat('b', 61)) $$,
  '23514',
  null,
  'a brand over 60 characters is refused'
);

select throws_ok(
  $$ insert into public.garments (id, notes) values ('dddddddd-0000-0000-0000-000000000005', repeat('n', 501)) $$,
  '23514',
  null,
  'notes over 500 characters are refused'
);

select throws_ok(
  $$ insert into public.garments (id, user_id, brand) values ('dddddddd-0000-0000-0000-000000000006', '22222222-2222-2222-2222-222222222222', 'Acme') $$,
  '42501',
  null,
  'a prefilled garment for another user is refused'
);

select set_config('request.jwt.claims', '', true);
set local role anon;

select throws_ok(
  $$ insert into public.garments (id, brand) values ('dddddddd-0000-0000-0000-000000000007', 'Acme') $$,
  '42501',
  null,
  'anon can''t insert garments'
);

select * from finish();
rollback;
