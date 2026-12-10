-- Laundry: the per-slot wash thresholds on profiles and their defaults, garment_slot() for every
-- category, the wear trigger counting wears since washing and moving an available garment to the
-- laundry at its slot's threshold (in log_wear's transaction), a deleted wear taking its move back,
-- the reset when a garment leaves the laundry for available, and the client's grants on all of it.
begin;

create extension if not exists pgtap with schema extensions;

select plan(44);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'laundry-a@example.com', crypt('password', gen_salt('bf')), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'laundry-b@example.com', crypt('password', gen_salt('bf')), '{}', '{}'),
  ('33333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'laundry-c@example.com', crypt('password', gen_salt('bf')), '{}', '{}');

-- Defaults ----------------------------------------------------------------------------------------

select is(
  (select array[wash_after_top, wash_after_bottom, wash_after_one_piece, wash_after_outerwear]
   from public.profiles where user_id = '11111111-1111-1111-1111-111111111111'),
  array[2, 4, 2, 8]::smallint[],
  'a new profile washes tops and one-pieces after 2 wears, bottoms after 4 and outerwear after 8'
);

select is(
  (select array[wash_after_shoes, wash_after_bag, wash_after_headwear, wash_after_accessory]
   from public.profiles where user_id = '11111111-1111-1111-1111-111111111111'),
  array[null, null, null, null]::smallint[],
  'shoes, bags, headwear and accessories never go to the laundry by default'
);

select ok(
  (select laundry_auto from public.profiles where user_id = '11111111-1111-1111-1111-111111111111'),
  'moving worn garments to the laundry is on by default'
);

select is(
  (select count(*)::int from unnest(enum_range(null::public.garment_category)) as c where public.garment_slot(c) is null),
  0,
  'every garment category has a slot'
);

select is(
  array[
    public.garment_slot('t_shirt'), public.garment_slot('jeans'), public.garment_slot('dress'),
    public.garment_slot('coat'), public.garment_slot('sneakers'), public.garment_slot('bag'),
    public.garment_slot('hat'), public.garment_slot('belt')
  ],
  array['top', 'bottom', 'one_piece', 'outerwear', 'shoes', 'bag', 'headwear', 'accessory'],
  'garment_slot follows the app catalog''s slots'
);

-- A: a t-shirt, jeans, sneakers and a lent coat. B: a t-shirt and jeans.
insert into public.garments (id, user_id, category, status)
values
  ('aaaaaaaa-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 't_shirt', 'available'),
  ('aaaaaaaa-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'jeans', 'available'),
  ('aaaaaaaa-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'sneakers', 'available'),
  ('aaaaaaaa-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'coat', 'lent'),
  ('bbbbbbbb-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 't_shirt', 'available'),
  ('bbbbbbbb-0000-0000-0000-000000000002', '22222222-2222-2222-2222-222222222222', 'jeans', 'available');

select is(
  (select (wears_since_wash, washed_at, laundry_wear_id)::text from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '(0,,)',
  'a new garment has no wears since washing, no wash and no move'
);

select ok(
  (select count_from = now() from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  'a new garment counts its wears from its creation'
);

-- Counting since November, so the fixed December days below count; a day before count_from's or the
-- last wash's wouldn't (diary_build_detail.test.sql). Wears after a wash here are dated today.
update public.garments set count_from = '2026-11-01', counted_since = '2026-11-01';

-- Wears and the automatic move ----------------------------------------------------------------------

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

select public.log_wear(
  'dddddddd-0000-0000-0000-000000000001'::uuid,
  array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000004']::uuid[],
  '2026-12-01'::date
);

select is(
  (select wears_since_wash from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  1,
  'a wear counts once for each garment in the outfit'
);

select is(
  (select status::text from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  'available',
  'one wear keeps a t-shirt available'
);

select public.log_wear(
  'dddddddd-0000-0000-0000-000000000001'::uuid,
  array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000004']::uuid[],
  '2026-12-01'::date
);

select is(
  (select wears_since_wash from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  1,
  'a retried log_wear with the same wear id counts once'
);

select public.log_wear(
  'dddddddd-0000-0000-0000-000000000002'::uuid,
  array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000004']::uuid[],
  '2026-12-02'::date
);

select is(
  (select (status, wears_since_wash, laundry_wear_id)::text from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '(laundry,2,dddddddd-0000-0000-0000-000000000002)',
  'the second wear sends a t-shirt to the laundry and records the wear that did it'
);

select is(
  (select (status, wears_since_wash, laundry_wear_id)::text from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000002'),
  '(available,2,)',
  'jeans stay available after 2 wears (4 before washing)'
);

select is(
  (select (status, wears_since_wash)::text from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000003'),
  '(available,2)',
  'sneakers count their wears but never go to the laundry by default'
);

select is(
  (select (status, wears_since_wash)::text from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000004'),
  '(lent,2)',
  'a lent coat counts its wears but stays lent: only an available garment moves'
);

update public.garments set status = 'available' where id = 'aaaaaaaa-0000-0000-0000-000000000004';

select is(
  (select (wears_since_wash, washed_at is null)::text from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000004'),
  '(2,t)',
  'lent -> available keeps the count: only leaving the laundry is a wash'
);

-- Undoing the wear that moved it ---------------------------------------------------------------------

delete from public.wears where id = 'dddddddd-0000-0000-0000-000000000002';

select is(
  (select (status, wears_since_wash, washed_at is null, laundry_wear_id is null)::text
   from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '(available,1,t,t)',
  'deleting the wear that moved it puts the t-shirt back, one wear less, with no wash recorded'
);

select is(
  (select wears_since_wash from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000002'),
  1,
  'deleting a wear lowers the count of the garments it never moved too'
);

-- Washing: laundry -> available resets the count -----------------------------------------------------

select public.log_wear(
  'dddddddd-0000-0000-0000-000000000003'::uuid,
  array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002']::uuid[],
  '2026-12-03'::date
);

select is(
  (select status::text from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  'laundry',
  'the t-shirt is back in the laundry after its second wear'
);

-- The earlier wears were logged days before the wash below.
reset role;
update public.wears set created_at = now() - interval '2 days'
where id in ('dddddddd-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000003');
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

update public.garments set status = 'available' where id = 'aaaaaaaa-0000-0000-0000-000000000001';

select is(
  (select (wears_since_wash, washed_at is not null, laundry_wear_id is null)::text
   from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '(0,t,t)',
  'marking a laundry garment available resets its count, stamps the wash and clears the move'
);

select public.log_wear(
  'dddddddd-0000-0000-0000-000000000004'::uuid,
  array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002']::uuid[],
  (now() at time zone 'utc')::date
);

delete from public.wears where id = 'dddddddd-0000-0000-0000-000000000001';

select is(
  (select wears_since_wash from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  1,
  'deleting a wear from before the last wash leaves the count alone'
);

delete from public.wears where id = 'dddddddd-0000-0000-0000-000000000004';

select is(
  (select wears_since_wash from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  0,
  'deleting a wear from after the last wash lowers the count'
);

-- Moving it again, then lending it ------------------------------------------------------------------

select public.log_wear(
  'dddddddd-0000-0000-0000-000000000005'::uuid,
  array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000003']::uuid[],
  (now() at time zone 'utc')::date
);
select public.log_wear(
  'dddddddd-0000-0000-0000-000000000006'::uuid,
  array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000003']::uuid[],
  (now() at time zone 'utc')::date
);

select is(
  (select laundry_wear_id from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  'dddddddd-0000-0000-0000-000000000006'::uuid,
  'two more wears move the washed t-shirt again'
);

update public.garments set status = 'lent' where id = 'aaaaaaaa-0000-0000-0000-000000000001';

select is(
  (select (status, wears_since_wash, laundry_wear_id is null)::text from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '(lent,2,t)',
  'laundry -> lent keeps the count and clears the move'
);

delete from public.wears where id = 'dddddddd-0000-0000-0000-000000000006';

select is(
  (select (status, wears_since_wash)::text from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '(lent,1)',
  'deleting the moving wear after the garment left the laundry only lowers the count'
);

-- The client can't write the counter, the wash or the move ---------------------------------------------

select throws_ok(
  $$ update public.garments set wears_since_wash = 5 where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  '42501', null, 'a client cannot set wears_since_wash'
);

select throws_ok(
  $$ update public.garments set washed_at = now() where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  '42501', null, 'a client cannot set washed_at'
);

select throws_ok(
  $$ update public.garments set laundry_wear_id = null where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  '42501', null, 'a client cannot set laundry_wear_id'
);

-- The thresholds on the profile ------------------------------------------------------------------------

with changed as (
  update public.profiles set wash_after_top = 3, wash_after_shoes = 2
  where user_id = '11111111-1111-1111-1111-111111111111' returning 1
)
select is(count(*)::int, 1, 'a user can change their own thresholds') from changed;

select throws_ok(
  $$ update public.profiles set wash_after_top = 0 where user_id = '11111111-1111-1111-1111-111111111111' $$,
  '23514', null, 'a threshold below 1 is rejected (null means never)'
);

select throws_ok(
  $$ update public.profiles set wash_after_outerwear = 31 where user_id = '11111111-1111-1111-1111-111111111111' $$,
  '23514', null, 'a threshold above 30 is rejected'
);

select public.log_wear(
  'dddddddd-0000-0000-0000-000000000007'::uuid,
  array['aaaaaaaa-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000003']::uuid[],
  '2026-12-07'::date
);

select is(
  (select (status, wears_since_wash)::text from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000003'),
  '(laundry,2)',
  'a threshold the user sets applies from the next wear: shoes reaching 2 go at that wear'
);

-- B: off, then on with its own threshold ------------------------------------------------------------

select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);

with changed as (
  update public.profiles set wash_after_top = 9
  where user_id = '11111111-1111-1111-1111-111111111111' returning 1
)
select is(count(*)::int, 0, 'B cannot change A''s thresholds') from changed;

update public.profiles set laundry_auto = false where user_id = '22222222-2222-2222-2222-222222222222';

select public.log_wear(
  'eeeeeeee-0000-0000-0000-000000000001'::uuid,
  array['bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002']::uuid[],
  '2026-12-01'::date
);
select public.log_wear(
  'eeeeeeee-0000-0000-0000-000000000002'::uuid,
  array['bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002']::uuid[],
  '2026-12-02'::date
);

select is(
  (select (status, wears_since_wash)::text from public.garments where id = 'bbbbbbbb-0000-0000-0000-000000000001'),
  '(available,2)',
  'with automatic moves off the count goes on but nothing moves'
);

update public.profiles set laundry_auto = true, wash_after_bottom = 3 where user_id = '22222222-2222-2222-2222-222222222222';

select public.log_wear(
  'eeeeeeee-0000-0000-0000-000000000003'::uuid,
  array['bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002']::uuid[],
  '2026-12-03'::date
);

select is(
  (select array_agg(status::text order by id) from public.garments where user_id = '22222222-2222-2222-2222-222222222222'),
  array['laundry', 'laundry'],
  'turned back on, the next wear moves every garment past its own threshold'
);

select is(
  (select (status, wears_since_wash)::text from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000002'),
  null,
  'B cannot see A''s garments'
);

-- C: a wash is only ever a client's laundry -> available -------------------------------------------------

reset role;
-- C washes tops after every wear; C's sneakers never go.
update public.profiles set wash_after_top = 1 where user_id = '33333333-3333-3333-3333-333333333333';
insert into public.garments (id, user_id, category, status)
values
  ('cccccccc-0000-0000-0000-000000000001', '33333333-3333-3333-3333-333333333333', 't_shirt', 'available'),
  ('cccccccc-0000-0000-0000-000000000002', '33333333-3333-3333-3333-333333333333', 'jeans', 'available'),
  ('cccccccc-0000-0000-0000-000000000003', '33333333-3333-3333-3333-333333333333', 'sneakers', 'available');
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '33333333-3333-3333-3333-333333333333', 'role', 'authenticated')::text, true);

select public.log_wear(
  'ffffffff-0000-0000-0000-000000000001'::uuid,
  array['cccccccc-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000003']::uuid[],
  (now() at time zone 'utc')::date
);
-- A wear the count can't drop for: created before the garment's count began.
reset role;
update public.wears set created_at = now() - interval '1 day' where id = 'ffffffff-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '33333333-3333-3333-3333-333333333333', 'role', 'authenticated')::text, true);
delete from public.wears where id = 'ffffffff-0000-0000-0000-000000000001';

select is(
  (select (status, wears_since_wash, washed_at is null)::text from public.garments where id = 'cccccccc-0000-0000-0000-000000000001'),
  '(available,1,t)',
  'at threshold 1, deleting the moving wear the count never dropped for takes the move back with no wash'
);

-- Washed by hand, then moved by a wear created (here, backdated) before that wash.
update public.garments set status = 'laundry' where id = 'cccccccc-0000-0000-0000-000000000001';
update public.garments set status = 'available' where id = 'cccccccc-0000-0000-0000-000000000001';
select public.log_wear(
  'ffffffff-0000-0000-0000-000000000002'::uuid,
  array['cccccccc-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000003']::uuid[],
  (now() at time zone 'utc')::date
);
reset role;
update public.wears set created_at = now() - interval '1 day' where id = 'ffffffff-0000-0000-0000-000000000002';
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '33333333-3333-3333-3333-333333333333', 'role', 'authenticated')::text, true);
delete from public.wears where id = 'ffffffff-0000-0000-0000-000000000002';

select is(
  (select (status, wears_since_wash)::text from public.garments where id = 'cccccccc-0000-0000-0000-000000000001'),
  '(available,1)',
  'deleting a moving wear from before the last wash takes the move back without stamping another wash'
);

select public.log_wear(
  'ffffffff-0000-0000-0000-000000000003'::uuid,
  array['cccccccc-0000-0000-0000-000000000002', 'cccccccc-0000-0000-0000-000000000003']::uuid[],
  (now() at time zone 'utc')::date
);
-- Stands for a wear logged before the migration: its count started after it.
reset role;
update public.wears set created_at = now() - interval '1 day' where id = 'ffffffff-0000-0000-0000-000000000003';
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '33333333-3333-3333-3333-333333333333', 'role', 'authenticated')::text, true);
delete from public.wears where id = 'ffffffff-0000-0000-0000-000000000003';

select is(
  (select wears_since_wash from public.garments where id = 'cccccccc-0000-0000-0000-000000000002'),
  1,
  'deleting a wear from before the count began (count_from) leaves the count alone'
);

-- Grants -------------------------------------------------------------------------------------------------

reset role;

select ok(
  not has_function_privilege('anon', 'public.garment_slot(public.garment_category)', 'execute')
    and not has_function_privilege('authenticated', 'public.garment_slot(public.garment_category)', 'execute'),
  'no client role may call garment_slot'
);

select ok(
  has_function_privilege('service_role', 'public.garment_slot(public.garment_category)', 'execute'),
  'service_role may call garment_slot (the catalog drift check)'
);

select ok(
  not has_function_privilege('anon', 'public.wears_before_wash(uuid, public.garment_category)', 'execute')
    and not has_function_privilege('authenticated', 'public.wears_before_wash(uuid, public.garment_category)', 'execute'),
  'no client role may call wears_before_wash'
);

select ok(
  not has_function_privilege('authenticated', 'public.track_laundry()', 'execute'),
  'the laundry reset trigger function is not callable by a client'
);

select ok(
  not has_column_privilege('authenticated', 'public.garments', 'wears_since_wash', 'UPDATE')
    and not has_column_privilege('authenticated', 'public.garments', 'washed_at', 'UPDATE')
    and not has_column_privilege('authenticated', 'public.garments', 'laundry_wear_id', 'UPDATE')
    and not has_column_privilege('authenticated', 'public.garments', 'count_from', 'UPDATE')
    and not has_column_privilege('authenticated', 'public.garments', 'count_from', 'INSERT'),
  'the laundry columns have no client write grant'
);

select ok(
  has_column_privilege('authenticated', 'public.garments', 'wears_since_wash', 'SELECT'),
  'the app reads the laundry columns with the rest of the garment'
);

select * from finish();

rollback;
